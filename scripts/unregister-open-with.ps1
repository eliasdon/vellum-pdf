#Requires -Version 5.1
<#
.SYNOPSIS
  Removes Vellum PDF from Windows Explorer's per-user "Open with" menu for .pdf files.
#>
$ErrorActionPreference = "Stop"

$ProgId = "VellumPDF.Document"
$AppKeyName = "Vellum PDF.exe"

Remove-ItemProperty -Path "HKCU:\Software\Classes\.pdf\OpenWithProgids" -Name $ProgId -ErrorAction SilentlyContinue
Remove-Item -Path "HKCU:\Software\Classes\$ProgId" -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -Path "HKCU:\Software\Classes\Applications\$AppKeyName" -Recurse -Force -ErrorAction SilentlyContinue

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellNotifyUndo {
    [DllImport("shell32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@ -ErrorAction SilentlyContinue
[ShellNotifyUndo]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)

Write-Host "Removed Vellum PDF from Windows per-user 'Open with' registration." -ForegroundColor Yellow
