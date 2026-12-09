<#
.SYNOPSIS
    Remove o serviço do Windows do bot de WhatsApp do MIP DOCUMENTOS.

.DESCRIPTION
    Para o serviço e remove-o. Por omissão MANTÉM a sessão do WhatsApp
    (pasta sessao/) para não ser preciso ler o QR code outra vez.
    Use -ApagarSessao para remover também as credenciais do dispositivo.

.EXAMPLE
    .\desinstalar-servico.ps1

.EXAMPLE
    .\desinstalar-servico.ps1 -ApagarSessao
#>
[CmdletBinding()]
param(
    [string]$NomeServico = 'MipDocumentosWhatsApp',
    [string]$Pasta = '',
    [switch]$ApagarSessao
)

$ErrorActionPreference = 'Stop'

$ident = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($ident)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Execute este script numa janela do PowerShell aberta como Administrador.'
}

if ([string]::IsNullOrWhiteSpace($Pasta)) {
    $Pasta = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
}

$servico = Get-Service -Name $NomeServico -ErrorAction SilentlyContinue
if (-not $servico) {
    Write-Host "O serviço $NomeServico não existe." -ForegroundColor Yellow
} else {
    if ($servico.Status -ne 'Stopped') {
        Write-Host "A parar o serviço..." -ForegroundColor Cyan
        Stop-Service -Name $NomeServico -Force
        (Get-Service $NomeServico).WaitForStatus('Stopped', '00:00:30')
    }
    sc.exe delete $NomeServico | Out-Null
    Write-Host "✅ Serviço $NomeServico removido." -ForegroundColor Green
}

if ($ApagarSessao) {
    $sessao = Join-Path $Pasta 'sessao'
    if (Test-Path $sessao) {
        Remove-Item -Recurse -Force $sessao
        Write-Host "Sessão do WhatsApp apagada ($sessao)." -ForegroundColor Yellow
    }
} else {
    Write-Host "A sessão do WhatsApp foi mantida em $(Join-Path $Pasta 'sessao')." -ForegroundColor Cyan
}
