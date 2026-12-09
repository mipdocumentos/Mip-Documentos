@echo off
REM ------------------------------------------------------------------
REM  MIP DOCUMENTOS - diagnostico rapido no Windows
REM
REM  Mostra: versao do Node, dependencias, .env, sessao, servico e /health.
REM ------------------------------------------------------------------
setlocal enabledelayedexpansion

cd /d "%~dp0..\.."
set SERVICO=MipDocumentosWhatsApp
if not "%~1"=="" set SERVICO=%~1

echo.
echo  === MIP DOCUMENTOS - bot de WhatsApp ===
echo.

echo  [Node]
where node >nul 2>&1
if errorlevel 1 (
  echo    ^! Node.js nao encontrado no PATH
) else (
  for /f "delims=" %%v in ('node --version') do echo    versao: %%v
)

echo.
echo  [Dependencias]
if exist "node_modules\@whiskeysockets\baileys" (
  echo    Baileys: instalado
) else (
  echo    ^! Baileys: em falta ^(npm install^)
)
if exist "node_modules\qrcode" (
  echo    qrcode:  instalado
) else (
  echo    qrcode:  em falta ^(QR no painel indisponivel^)
)

echo.
echo  [Configuracao]
if exist ".env" (
  echo    .env: presente
) else (
  echo    ^! .env: em falta ^(copie de .env.example^)
)

echo.
echo  [Sessao do WhatsApp]
if exist "sessao\creds.json" (
  echo    credenciais: presentes
  node src\index.js --sessao
) else (
  echo    ^! sem sessao - execute ligar-whatsapp.cmd
)

echo.
echo  [Servico do Windows]
sc query "%SERVICO%" >nul 2>&1
if errorlevel 1 (
  echo    ^! servico %SERVICO% nao instalado
) else (
  for /f "tokens=4" %%s in ('sc query "%SERVICO%" ^| findstr /i "STATE"') do echo    estado: %%s
)

echo.
echo  [Ligacao HTTP]
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://localhost:3001/health' -TimeoutSec 5; '    pronto: ' + $r.pronto + ' | canal: ' + $r.canal + ' | grupo: ' + $r.grupo } catch { '    ! sem resposta em http://localhost:3001/health' }"

echo.
pause
