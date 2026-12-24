@echo off
setlocal
title Reel Catcher QA
cd /d "%~dp0"
if not exist "%~dp0RUN-WINDOWS-QA.ps1" goto notextracted
if not exist "%~dp0extension\manifest.json" goto notextracted
where powershell.exe >nul 2>nul
if errorlevel 1 goto nops
rem "Bypass" applies to this one script run only. It changes no setting of this computer.
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0RUN-WINDOWS-QA.ps1" %*
set RESULT=%ERRORLEVEL%
echo.
pause
exit /b %RESULT%
:notextracted
echo.
echo  Some files are missing. This usually means the ZIP was opened but not extracted.
echo  Close this window, right-click the ZIP file, choose "Extract All...",
echo  open the new folder and start RUN-WINDOWS-QA.cmd there.
echo.
pause
exit /b 2
:nops
echo.
echo  Windows PowerShell was not found. It is part of Windows 10 and 11.
echo  On a managed computer it may be switched off; ask whoever manages it.
echo.
pause
exit /b 2
