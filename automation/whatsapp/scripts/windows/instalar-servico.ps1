<#
.SYNOPSIS
    Instala o bot de WhatsApp do MIP DOCUMENTOS como Serviço do Windows.

.DESCRIPTION
    Usa Node.js nativo + Baileys, sem Docker. Cria um serviço que arranca com o
    servidor e reinicia sozinho se o processo terminar.

    A conta do serviço (por omissão a conta do utilizador actual) precisa de
    acesso à pasta do projecto e à pasta da sessão do WhatsApp.

.PARAMETER NomeServico
    Nome do serviço no Windows. Por omissão: MipDocumentosWhatsApp.

.PARAMETER Pasta
    Pasta do bot (onde está o package.json). Por omissão, a pasta pai deste script.

.PARAMETER NodeExe
    Caminho do node.exe. Por omissão procura no PATH.

.PARAMETER Conta
    Conta do serviço, ex.: "DOMINIO\mipbot". Se omitido, usa a conta actual.

.EXAMPLE
    .\instalar-servico.ps1

.EXAMPLE
    .\instalar-servico.ps1 -Conta "SRV01\mipbot" -NomeServico "MipWhatsApp"
#>
[CmdletBinding()]
param(
    [string]$NomeServico = 'MipDocumentosWhatsApp',
    [string]$Pasta = '',
    [string]$NodeExe = '',
    [string]$Conta = ''
)

$ErrorActionPreference = 'Stop'

function Test-Administrador {
    $ident = [Security.Principal.WindowsIdentity]::GetCurrent()
    $principal = New-Object Security.Principal.WindowsPrincipal($ident)
    return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Administrador)) {
    throw 'Execute este script numa janela do PowerShell aberta como Administrador.'
}

# ---------- Pasta e ficheiros ----------
if ([string]::IsNullOrWhiteSpace($Pasta)) {
    $Pasta = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
}
$Pasta = (Resolve-Path $Pasta).Path
$Entrada = Join-Path $Pasta 'src\index.js'
if (-not (Test-Path $Entrada)) {
    throw "Não encontrei $Entrada. Indique a pasta do bot com -Pasta."
}

$EnvFile = Join-Path $Pasta '.env'
if (-not (Test-Path $EnvFile)) {
    throw "Falta o ficheiro $EnvFile. Copie .env.example para .env e preencha os valores antes de instalar o serviço."
}

if (-not (Test-Path (Join-Path $Pasta 'node_modules\@whiskeysockets\baileys'))) {
    throw "Dependências em falta. Execute primeiro: cd `"$Pasta`"; npm install"
}

# ---------- Node ----------
if ([string]::IsNullOrWhiteSpace($NodeExe)) {
    $cmd = Get-Command node -ErrorAction SilentlyContinue
    if (-not $cmd) { throw 'Node.js não encontrado no PATH. Instale o Node 20 ou 22 LTS e tente novamente.' }
    $NodeExe = $cmd.Source
}
$NodeExe = (Resolve-Path $NodeExe).Path
$versao = (& $NodeExe --version).Trim()
$maior = [int](($versao.TrimStart('v').Split('.'))[0])
if ($maior -lt 20) { throw "É necessário Node.js 20 ou superior (encontrado $versao)." }

# ---------- Pastas persistentes ----------
foreach ($sub in @('sessao', 'dados', 'logs')) {
    $p = Join-Path $Pasta $sub
    if (-not (Test-Path $p)) { New-Item -ItemType Directory -Path $p | Out-Null }
}

# ---------- Serviço ----------
$existente = Get-Service -Name $NomeServico -ErrorAction SilentlyContinue
if ($existente) {
    Write-Host "O serviço $NomeServico já existe. A actualizar a configuração..." -ForegroundColor Yellow
    if ($existente.Status -ne 'Stopped') {
        Stop-Service -Name $NomeServico -Force
        (Get-Service $NomeServico).WaitForStatus('Stopped', '00:00:30')
    }
    sc.exe delete $NomeServico | Out-Null
    Start-Sleep -Seconds 2
}

# `sc.exe create` com binPath entre aspas: node.exe "src\index.js"
$binPath = "`"$NodeExe`" `"$Entrada`""
Write-Host "A criar o serviço $NomeServico..." -ForegroundColor Cyan

if ([string]::IsNullOrWhiteSpace($Conta)) {
    sc.exe create $NomeServico start= auto DisplayName= "MIP DOCUMENTOS - Bot WhatsApp" binPath= $binPath obj= "LocalSystem" | Out-Null
} else {
    $senha = Read-Host -Prompt "Password da conta $Conta" -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($senha)
    try {
        $texto = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
        sc.exe create $NomeServico start= auto DisplayName= "MIP DOCUMENTOS - Bot WhatsApp" binPath= $binPath obj= "$Conta" password= "$texto" | Out-Null
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
        $texto = $null
    }
}

sc.exe description $NomeServico "Envia ao grupo da empresa os alertas de vencimento e os relatorios de actualizacao de documentos." | Out-Null
# Reiniciar automaticamente 1 minuto depois de uma falha (1ª e 2ª tentativa).
sc.exe failure $NomeServico reset= 86400 actions= restart/60000/restart/60000/restart/300000 | Out-Null
# Não parar o bot quando o servidor encerra sem aviso.
sc.exe config $NomeServico depend= Tcpip/Afd | Out-Null

# O bot lê o .env da sua própria pasta, independentemente do cwd do serviço.
Write-Host "A iniciar o serviço..." -ForegroundColor Cyan
Start-Service -Name $NomeServico
Start-Sleep -Seconds 3

$estado = (Get-Service $NomeServico).Status
if ($estado -ne 'Running') {
    throw "O serviço não arrancou (estado: $estado). Ver logs em $Pasta\logs ou em Event Viewer → Windows Logs → Application."
}

Write-Host ""
Write-Host "✅ Serviço $NomeServico instalado e em execução como $Conta$(if ([string]::IsNullOrWhiteSpace($Conta)) { ' (LocalSystem)' })." -ForegroundColor Green
Write-Host ""
Write-Host "Próximos passos:" -ForegroundColor Cyan
Write-Host "  1. Ligar o WhatsApp (uma vez):"
Write-Host "     cd `"$Pasta`""
Write-Host "     npm run pareamento -- --numero 258841234567   (ou: npm run qr)"
Write-Host "  2. Descobrir o JID do grupo:  npm run grupos"
Write-Host "  3. Guardar em .env:           WHATSAPP_GRUPO_JID=1203...@g.us"
Write-Host "  4. Reiniciar o serviço:       Restart-Service $NomeServico"
Write-Host "  5. Painel de controlo:        http://localhost:3001"
Write-Host ""
Write-Host "Logs:  $Pasta\logs\bot-AAAA-MM-DD.log"
Write-Host "       Get-Content `"$Pasta\logs\bot-$(Get-Date -Format yyyy-MM-dd).log`" -Tail 50 -Wait"
Write-Host "Eventos do serviço:  Get-WinEvent -LogName System -MaxEvents 20 | Where-Object { $_.ProviderName -like '*Service*' }"
