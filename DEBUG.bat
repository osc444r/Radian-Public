@echo off
rem Opens Radian Public with a console window, so any error shows here.
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" call INSTALL.bat
".venv\Scripts\python.exe" -m radian_public
echo.
echo Radian Public closed. Its log is in %APPDATA%\Radian Public\radian-public.log
pause
