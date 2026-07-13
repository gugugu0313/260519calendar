"""Calendar 桌面入口：后台起 uvicorn，再用 pywebview 调系统 WebView2 开原生窗口。

- 不打包浏览器：pywebview 在 Windows 调用系统自带的 Edge WebView2 运行时。
- 双击 exe（PyInstaller 打包后）即起服务并弹出无标签栏/收藏栏的原生窗口。
"""
import ctypes
import socket
import threading
import time
from ctypes import wintypes

import uvicorn
import webview

from main import app

HOST = "127.0.0.1"
WIN_TITLE = "Calendar"  # 必须与 create_window 的标题一致，Win32 按它找窗口
WEBVIEW_WINDOW = None


def _user32():
    u = ctypes.windll.user32
    u.FindWindowW.restype = wintypes.HWND
    u.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
    u.SetWindowPos.argtypes = [
        wintypes.HWND, wintypes.HWND,
        ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_uint,
    ]
    u.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    u.SetForegroundWindow.argtypes = [wintypes.HWND]
    u.IsIconic.argtypes = [wintypes.HWND]
    u.IsIconic.restype = wintypes.BOOL
    return u


def _set_window_front(topmost: bool):
    """纯 Win32 把窗口提到最前 / 切换置顶。

    必须绕开 pywebview 的 restore/show/on_top —— 它们经 js_api(bridge 线程)
    触发时会把 EdgeChromium 的 GUI 线程拖死，整程序卡死（已实测复现/定位）。
    Win32 user32 调用无需 GUI 线程、不碰 .NET，从后台线程调安全且快。
    """
    try:
        u = _user32()
        hwnd = u.FindWindowW(None, WIN_TITLE)
        if not hwnd:
            return
        SW_RESTORE = 9
        HWND_TOPMOST = wintypes.HWND(-1)
        HWND_NOTOPMOST = wintypes.HWND(-2)
        SWP_NOMOVE, SWP_NOSIZE, SWP_SHOWWINDOW = 0x0002, 0x0001, 0x0040
        flags = SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW
        # 仅在确实最小化时才还原；最大化/贴边/普通状态一律不动，
        # 否则 SW_RESTORE 会把用户调好的窗口缩回去
        if u.IsIconic(hwnd):
            u.ShowWindow(hwnd, SW_RESTORE)
        u.SetWindowPos(
            hwnd, HWND_TOPMOST if topmost else HWND_NOTOPMOST,
            0, 0, 0, 0, flags,
        )
        if topmost:
            u.SetForegroundWindow(hwnd)
    except Exception:
        pass


class Api:
    """暴露给前端 (window.pywebview.api)：提醒弹出时把窗口抢到最前。

    踩过的三个坑（都会导致整程序卡死）：
    1. 绝不能把 pywebview 的 Window 存成本对象属性 —— pywebview 暴露 js_api
       时遍历实例属性，递归进 window.native（.NET 控件），pythonnet 在
       .Empty.Empty… 上无限递归。
    2. js_api 方法必须立刻返回（窗口操作丢到独立线程）。
    3. 不能用 pywebview 的 restore/show/on_top 操作窗口（经 bridge 触发会
       拖死 GUI 线程）。改用纯 Win32（见 _set_window_front）。
    """

    def reminder_focus(self):
        """提醒弹出：还原+置顶+抢到最前；异步执行，立即返回。"""
        threading.Thread(
            target=_set_window_front, args=(True,), daemon=True
        ).start()
        return True

    def reminder_release(self):
        """提醒关闭：解除置顶；异步执行，立即返回。"""
        threading.Thread(
            target=_set_window_front, args=(False,), daemon=True
        ).start()
        return True

    def choose_database_dir(self):
        """选择数据库保存文件夹，返回文件夹路径；浏览器模式没有此能力。"""
        try:
            win = WEBVIEW_WINDOW or (webview.windows[0] if webview.windows else None)
            if not win:
                return ""
            result = win.create_file_dialog(webview.FOLDER_DIALOG)
            if not result:
                return ""
            return result[0]
        except Exception:
            return ""


def _free_port() -> int:
    """选一个空闲端口，避免与已开的浏览器实例冲突。"""
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((HOST, 0))
        return s.getsockname()[1]


def _wait_until_up(port: int, timeout: float = 15.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection((HOST, port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.15)
    return False


def main():
    global WEBVIEW_WINDOW
    port = _free_port()

    config = uvicorn.Config(app, host=HOST, port=port, log_level="warning")
    server = uvicorn.Server(config)
    # 非主线程运行 uvicorn：禁用信号处理器
    server.install_signal_handlers = lambda: None

    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    if not _wait_until_up(port):
        raise RuntimeError("服务启动超时，无法打开窗口")

    WEBVIEW_WINDOW = webview.create_window(
        "Calendar",
        f"http://{HOST}:{port}",
        width=1280,
        height=820,
        js_api=Api(),
    )
    webview.start()  # 窗口关闭后返回，daemon 线程随进程退出


if __name__ == "__main__":
    main()
