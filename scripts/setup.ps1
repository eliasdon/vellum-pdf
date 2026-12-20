#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
Write-Host "=== Setting up Vellum PDF Studio in $Root ===" -ForegroundColor Cyan

# 1. Python Engine Virtualenv
$VenvDir = Join-Path $Root "engine\.venv"
$VenvPy = Join-Path $VenvDir "Scripts\python.exe"

if (-not (Test-Path $VenvPy)) {
    Write-Host "[1/4] Creating Python virtual environment..." -ForegroundColor Yellow
    python -m venv $VenvDir
}

Write-Host "[2/4] Installing Python PDF Engine dependencies..." -ForegroundColor Yellow
& $VenvPy -m pip install --upgrade pip
& $VenvPy -m pip install -r (Join-Path $Root "engine\requirements.txt")

Write-Host "[3/4] Downloading offline spaCy English NER model (en_core_web_sm)..." -ForegroundColor Yellow
& $VenvPy -m spacy download en_core_web_sm

# 2. Desktop Electron + React Dependencies
Write-Host "[4/4] Installing Electron & React desktop dependencies..." -ForegroundColor Yellow
Push-Location (Join-Path $Root "apps\desktop")
try {
    npm install
} finally {
    Pop-Location
}

Write-Host "`nSetup complete! Launch Vellum PDF with: npm run dev" -ForegroundColor Green
