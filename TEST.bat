@echo off
rem Runs the Radian Public tests.
cd /d "%~dp0"
".venv\Scripts\python.exe" -m unittest discover -s tests -v
pause
