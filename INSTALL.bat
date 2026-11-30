@echo off
rem First-time setup: makes a Python environment for Radian Public and installs what it needs.
cd /d "%~dp0"
where py >nul 2>nul && (py -3 -m venv .venv) || (python -m venv .venv)
if errorlevel 1 (echo Python 3.10 or newer is needed: https://www.python.org/downloads/ & pause & exit /b 1)
".venv\Scripts\python.exe" -m pip install --upgrade pip
".venv\Scripts\python.exe" -m pip install -r requirements.txt
echo.
echo Done. Run START.bat to open Radian Public.
pause
