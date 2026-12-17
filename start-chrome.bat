@echo off
setlocal
cd /d "%~dp0"
title Offline EN to ZH Translator V2
rem Prefer Python 3 when installed; otherwise use built-in Windows PowerShell.
where py >nul 2>nul
if not errorlevel 1 (
    py -3 -c "import sys; sys.exit(0 if sys.version_info >= (3,8) else 1)" >nul 2>nul
    if not errorlevel 1 (
        py -3 "%~dp0server.py"
        if errorlevel 1 pause
        exit /b
    )
)
where python >nul 2>nul
if not errorlevel 1 (
    python -c "import sys; sys.exit(0 if sys.version_info >= (3,8) else 1)" >nul 2>nul
    if not errorlevel 1 (
        python "%~dp0server.py"
        if errorlevel 1 pause
        exit /b
    )
)
rem The process-only execution-policy switch does not alter system policy.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-local.ps1"
if errorlevel 1 (
    echo.
    echo Could not start the local server. If PowerShell is restricted,
    echo use Python 3.8 or newer and run: python server.py
    pause
)
