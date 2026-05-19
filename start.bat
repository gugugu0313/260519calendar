@echo off
cd /d "%~dp0"
echo Starting Calendar on http://localhost:8000
"C:\Users\yangj\miniconda3\envs\py310\python.exe" -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload
pause
