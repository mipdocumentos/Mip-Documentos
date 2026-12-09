@echo off
REM ------------------------------------------------------------------
REM  MIP DOCUMENTOS - bot de WhatsApp (arranque manual no Windows)
REM
REM  Duplo clique para correr. A janela fica aberta com os logs.
REM  Para uso permanente use o Servico do Windows (ver README).
REM ------------------------------------------------------------------
setlocal

cd /d "%~dp0..\.."

if not exist "node_modules\@whiskeysockets\baileys" (
  echo.
  echo  [!] Dependencias em falta. A executar "npm install"...
  echo.
  call npm install --omit=dev
  if errorlevel 1 goto erro
)

if not exist ".env" (
  echo.
  echo  [!] Falta o ficheiro .env
  echo      Copie .env.example para .env e preencha os valores.
  echo.
  pause
  exit /b 1
)

echo.
echo  MIP DOCUMENTOS - bot de WhatsApp
echo  Painel: http://localhost:3001   ^(Ctrl+C para parar^)
echo.
node src\index.js
if errorlevel 1 goto erro
exit /b 0

:erro
echo.
echo  [!] O bot terminou com erro. Veja as mensagens acima.
pause
exit /b 1
