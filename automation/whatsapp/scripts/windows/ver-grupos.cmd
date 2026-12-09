@echo off
REM ------------------------------------------------------------------
REM  MIP DOCUMENTOS - lista os grupos do numero ligado (Windows)
REM
REM  Copie o JID do grupo da empresa para WHATSAPP_GRUPO_JID no .env
REM  e reinicie o bot/servico.
REM ------------------------------------------------------------------
setlocal

cd /d "%~dp0..\.."

if not exist "sessao\creds.json" (
  echo  [!] Ainda nao ha sessao ligada.
  echo      Execute primeiro: ligar-whatsapp.cmd
  pause
  exit /b 1
)

node src\index.js --grupos
echo.
pause
