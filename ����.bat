@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 挥手吹雪
where node >nul 2>nul
if %errorlevel%==0 (
  start "" cmd /c "timeout /t 1 /nobreak >nul & start http://localhost:5173"
  node server.mjs
) else (
  echo 未检测到 Node.js，改用 PowerShell 服务器...
  powershell -ExecutionPolicy Bypass -File "%~dp0start-server.ps1"
)
pause
