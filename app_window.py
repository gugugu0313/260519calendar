"""Calendar 桌面入口：后台起 uvicorn，再用 pywebview 调系统 WebView2 开原生窗口。

- 不打包浏览器：pywebview 在 Windows 调用系统自带的 Edge WebView2 运行时。
- 双击 exe（PyInstaller 打包后）即起服务并弹出无标签栏/收藏栏的原生窗口。
"""
import socket
import threading
import time

import uvicorn
import webview

from main import app

HOST = "127.0.0.1"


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
    port = _free_port()

    config = uvicorn.Config(app, host=HOST, port=port, log_level="warning")
    server = uvicorn.Server(config)
    # 非主线程运行 uvicorn：禁用信号处理器
    server.install_signal_handlers = lambda: None

    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    if not _wait_until_up(port):
        raise RuntimeError("服务启动超时，无法打开窗口")

    webview.create_window(
        "Calendar",
        f"http://{HOST}:{port}",
        width=1280,
        height=820,
    )
    webview.start()  # 窗口关闭后返回，daemon 线程随进程退出


if __name__ == "__main__":
    main()
