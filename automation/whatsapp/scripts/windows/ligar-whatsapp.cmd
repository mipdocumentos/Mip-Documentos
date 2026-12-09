@echo off
REM ------------------------------------------------------------------
REM  MIP DOCUMENTOS - ligacao inicial do WhatsApp (Windows)
REM
REM  Uso:
REM    ligar-whatsapp.cmd                  -> QR code no terminal
REM    ligar-whatsapp.cmd 258841234567     -> codigo de 8 digitos
REM ------------------------------------------------------------------
setlocal

cd /d "%~dp0..\.."

if not exist ".env" (
  echo  [!] Falta o ficheiro .env ^(copie de .env.example^).
  pause
  exit /b 1
)

if "%~1"=="" (
  echo.
  echo  A abrir o QR code. Leia com:
  echo    WhatsApp ^> Dispositivos ligados ^> Ligar dispositivo
  echo.
  node src\index.js --qr
) else (
  echo.
  echo  A pedir codigo de emparelhamento para %~1...
  echo  Telemovel: WhatsApp ^> Dispositivos ligados ^> Ligar com numero de telefone
  echo.
  node src\index.js --pareamento --numero %~1
)

echo.
pause
