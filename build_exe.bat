@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    call "%~dp0dev_setup.bat" --nopause || exit /b 1
)

call "%~dp0dev_test.bat" --nopause || exit /b 1
set "STAGE=qa\candidate-%RANDOM%-%RANDOM%"
if exist "%STAGE%" exit /b 1
mkdir "%STAGE%" || exit /b 1
echo Building candidate in %STAGE% ...
".venv\Scripts\python.exe" -X utf8 -m PyInstaller --noconfirm --distpath "%STAGE%" AgentGlass.spec > "%STAGE%\build.log" 2>&1
if errorlevel 1 (
    echo [ERROR] Build failed. See "%STAGE%\build.log".
    exit /b 1
)
".venv\Scripts\python.exe" -X utf8 verify_build.py "%STAGE%\AgentGlass.exe" || exit /b 1

if not exist "dist" mkdir "dist" || exit /b 1
".venv\Scripts\python.exe" -c "import os, sys; os.replace(sys.argv[1], sys.argv[2])" "%STAGE%\AgentGlass.exe" "dist\AgentGlass.exe"
if errorlevel 1 (
    echo [ERROR] Cannot replace dist\AgentGlass.exe. Close that instance and retry.
    echo The verified candidate remains at "%STAGE%\AgentGlass.exe".
    exit /b 1
)
echo [OK] Verified dist\AgentGlass.exe
if "%~1"=="" pause
exit /b 0
