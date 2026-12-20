#Requires -Version 5.1
<#
.SYNOPSIS
  Registers Vellum PDF in Windows Explorer's right-click "Open with" menu for .pdf files
  (per-user HKCU registry — no Administrator/UAC elevation required).
#>
param(
    [string]$ExecutablePath = ""
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$IconPath = Join-Path $Root "apps\desktop\build\icon.ico"

# Resolve best executable automatically: installed app -> built unpacked exe -> workspace Electron fallback
if (-not $ExecutablePath) {
    $Candidates = @(
        (Join-Path $env:LOCALAPPDATA "Programs\Vellum PDF\Vellum PDF.exe"),
        (Join-Path $Root "apps\desktop\release\win-unpacked\Vellum PDF.exe")
    )
    foreach ($c in $Candidates) {
        if (Test-Path $c) {
            $ExecutablePath = $c
            break
        }
    }
}

$OpenCommand = ""
$DefaultIcon = ""

if ($ExecutablePath -and (Test-Path $ExecutablePath)) {
    $ResolvedExe = (Resolve-Path $ExecutablePath).Path
    $OpenCommand = "`"$ResolvedExe`" `"%1`""
    $DefaultIcon = "`"$ResolvedExe`",0"
    Write-Host "Registering standalone executable: $ResolvedExe" -ForegroundColor Cyan
} else {
    $ElectronExe = Join-Path $Root "apps\desktop\node_modules\electron\dist\electron.exe"
    $DesktopDir = Join-Path $Root "apps\desktop"
    if (-not (Test-Path $ElectronExe)) {
        throw "Neither packaged Vellum PDF.exe nor workspace Electron binary was found. Run .\scripts\build-win.ps1 or .\scripts\setup.ps1 first."
    }
    $OpenCommand = "`"$ElectronExe`" `"$DesktopDir`" `"%1`""
    $DefaultIcon = if (Test-Path $IconPath) { "`"$IconPath`"" } else { "`"$ElectronExe`",0" }
    Write-Host "Registering workspace Electron desktop build: $ElectronExe" -ForegroundColor Yellow
}

$ProgId = "VellumPDF.Document"
$AppKeyName = "Vellum PDF.exe"

# 1. Register ProgID under HKCU\Software\Classes\VellumPDF.Document
$ProgIdKey = "HKCU:\Software\Classes\$ProgId"
New-Item -Path "$ProgIdKey\DefaultIcon" -Force | Out-Null
New-Item -Path "$ProgIdKey\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $ProgIdKey -Name "(Default)" -Value "Vellum PDF Document"
Set-ItemProperty -Path $ProgIdKey -Name "FriendlyTypeName" -Value "PDF Document (Vellum PDF)"
Set-ItemProperty -Path "$ProgIdKey\DefaultIcon" -Name "(Default)" -Value $DefaultIcon
Set-ItemProperty -Path "$ProgIdKey\shell\open" -Name "FriendlyAppName" -Value "Vellum PDF"
Set-ItemProperty -Path "$ProgIdKey\shell\open" -Name "Icon" -Value $DefaultIcon
Set-ItemProperty -Path "$ProgIdKey\shell\open\command" -Name "(Default)" -Value $OpenCommand

# 2. Register Application entry under HKCU\Software\Classes\Applications\Vellum PDF.exe
$AppKey = "HKCU:\Software\Classes\Applications\$AppKeyName"
New-Item -Path "$AppKey\DefaultIcon" -Force | Out-Null
New-Item -Path "$AppKey\SupportedTypes" -Force | Out-Null
New-Item -Path "$AppKey\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $AppKey -Name "FriendlyAppName" -Value "Vellum PDF"
Set-ItemProperty -Path "$AppKey\DefaultIcon" -Name "(Default)" -Value $DefaultIcon
Set-ItemProperty -Path "$AppKey\SupportedTypes" -Name ".pdf" -Value ""
Set-ItemProperty -Path "$AppKey\shell\open\command" -Name "(Default)" -Value $OpenCommand

# 3. Attach Vellum PDF to .pdf OpenWithProgids (adds to Windows right-click -> "Open with")
$OpenWithKey = "HKCU:\Software\Classes\.pdf\OpenWithProgids"
New-Item -Path $OpenWithKey -Force | Out-Null
New-ItemProperty -Path $OpenWithKey -Name $ProgId -Value ([byte[]]@()) -PropertyType Binary -Force | Out-Null

# 4. Notify Windows Shell immediately so Explorer refreshes "Open with" without restarting
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellNotify {
    [DllImport("shell32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@ -ErrorAction SilentlyContinue
[ShellNotify]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host "`nRegistered! Right-click any .pdf file in Windows Explorer -> Open with -> Vellum PDF." -ForegroundColor Green
