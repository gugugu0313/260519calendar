@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo === 构建 Calendar.exe（单文件，调用系统 WebView2，不打包浏览器）===

set ENV=C:\Users\yangj\miniconda3\envs\py310
set PY="%ENV%\python.exe"

rem 关键：把 conda 的 Library\bin 加入 PATH，PyInstaller 才能解析
rem _ctypes(ffi)/_ssl(libcrypto,libssl)/_sqlite3(sqlite3) 等依赖 DLL
set PATH=%ENV%\Library\bin;%ENV%\DLLs;%PATH%

echo [1/2] 安装依赖 pywebview / pyinstaller ...
%PY% -m pip install --quiet pywebview pyinstaller

echo [2/2] PyInstaller 打包 ...
%PY% -m PyInstaller --noconfirm --onefile --noconsole --name Calendar ^
  --add-data "static;static" ^
  --add-binary "%ENV%\Library\bin\ffi.dll;." ^
  --add-binary "%ENV%\Library\bin\ffi-8.dll;." ^
  --collect-all uvicorn ^
  --collect-all webview ^
  --collect-submodules anyio ^
  --collect-submodules fastapi ^
  app_window.py

echo.
echo 完成。产物：dist\Calendar.exe（双击运行；数据文件 calendar.db 在 exe 同目录持久保存）
pause
