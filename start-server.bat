@echo off
title BatchiT Backend Server
color 0A
echo ========================================================
echo               BatchiT Server Launcher
echo ========================================================
echo.
echo Checking IP Address...
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4 Address"') do (
    echo [Local IP]: %%a
)
echo.
if exist "%~dp0server\src\server.js" (
    cd /d "%~dp0server"
) else (
    cd /d "%~dp0BatchiT\server"
)
echo Starting Backend Server with auto-restart on port 5000...
echo Keep this window OPEN while testing locally!
echo.
:loop
node src/server.js
echo.
echo [%date% %time%] Server exited. Restarting in 3 seconds...
timeout /t 3 /nobreak > nul
goto loop
