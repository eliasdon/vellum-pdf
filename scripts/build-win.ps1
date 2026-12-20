#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$VenvPy = Join-Path $Root "engine\.venv\Scripts\python.exe"

if (-not (Test-Path $VenvPy)) {
    throw "Python venv not found at $VenvPy. Run .\scripts\setup.ps1 first."
}

Write-Host "[1/3] Ensuring PyInstaller is installed in engine venv..." -ForegroundColor Cyan
& $VenvPy -m pip install --quiet pyinstaller

Write-Host "[2/3] Bundling standalone Vellum PDF Engine sidecar (PyInstaller)..." -ForegroundColor Cyan
Push-Location (Join-Path $Root "engine")
try {
    & $VenvPy -m PyInstaller `
        --noconfirm `
        --clean `
        --onedir `
        --console `
        --name vellum-engine `
        --collect-all pymupdf `
        --collect-all spacy `
        --collect-all en_core_web_sm `
        --collect-all rapidocr_onnxruntime `
        --collect-submodules uvicorn `
        --collect-submodules fastapi `
        --collect-submodules starlette `
        --hidden-import multipart `
        --hidden-import python_multipart `
        vellum_engine/main.py
    if ($LASTEXITCODE -ne 0) {
        throw "PyInstaller engine build failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host "[3/3] Building Windows Electron Installer & Portable Executable..." -ForegroundColor Cyan
Push-Location (Join-Path $Root "apps\desktop")
try {
    npm run build:win
    if ($LASTEXITCODE -ne 0) {
        throw "electron-builder Windows build failed with exit code $LASTEXITCODE"
    }
} finally {
    Pop-Location
}

Write-Host "`nWindows build complete! Artifacts in apps\desktop\release\" -ForegroundColor Green
Get-ChildItem (Join-Path $Root "apps\desktop\release") -File | Format-Table Name, @{n='SizeMB';e={[math]::Round($_.Length/1MB,1)}}
