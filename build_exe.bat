@echo off
rem ===========================================================================
rem  Build Calendar.exe (single file; uses system WebView2, no bundled browser)
rem  KEEP THIS FILE ASCII-ONLY. cmd reads .bat with the OEM codepage (GBK on
rem  zh-CN Windows); any non-ASCII byte gets mangled and breaks command parsing.
rem ===========================================================================
cd /d "%~dp0"
echo === Building Calendar.exe ===

set "ENV=C:\Users\yangj\miniconda3\envs\py310"
set "PY=%ENV%\python.exe"

rem Put conda Library\bin on PATH so PyInstaller can resolve dependent DLLs
rem (_ctypes->ffi, _ssl->libcrypto/libssl, _sqlite3->sqlite3, ...)
set "PATH=%ENV%\Library\bin;%ENV%\DLLs;%PATH%"

echo [1/2] Installing build deps (pywebview / pyinstaller) ...
"%PY%" -m pip install --quiet pywebview pyinstaller

echo [2/2] Running PyInstaller ...
"%PY%" -m PyInstaller --noconfirm --onefile --noconsole --name Calendar ^
  --add-data "static;static" ^
  --add-binary "%ENV%\Library\bin\ffi.dll;." ^
  --add-binary "%ENV%\Library\bin\ffi-8.dll;." ^
  --collect-all uvicorn ^
  --collect-all webview ^
  --collect-submodules anyio ^
  --collect-submodules fastapi ^
  app_window.py

echo.
echo Done. Output: dist\Calendar.exe (double-click to run; calendar.db is
echo created next to the exe and persists there).
pause
