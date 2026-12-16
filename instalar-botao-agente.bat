@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao foi encontrado. Instale em https://nodejs.org e rode de novo.
  pause
  exit /b 1
)
wscript.exe "%~dp0agent\instalar-botao.vbs"
