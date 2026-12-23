# Shared by run_web_lite.ps1 and run_desktop.ps1: Python environment and frontend build.
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
$Py = Join-Path $Root ".venv\Scripts\python.exe"
$Ready = Join-Path $Root ".venv\ready"

if (-not (Test-Path $Ready)) {
    Write-Host "First run: preparing Python (a few minutes)..."
    if (-not (Test-Path $Py)) { py -3.13 -m venv .venv }
    if ($LASTEXITCODE -ne 0) { throw "Python 3.13 is needed (py -3.13)." }
    & $Py -m pip install -q -r requirements.txt -r requirements-desktop.txt
    if ($LASTEXITCODE -ne 0) { throw "Installing Python packages failed." }
    New-Item -ItemType File $Ready | Out-Null
}
if ($Build -or -not (Test-Path "frontend\dist\index.html")) {
    Push-Location frontend
    try {
        if (-not (Test-Path node_modules)) { npm ci; if ($LASTEXITCODE -ne 0) { throw "npm ci failed" } }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "Frontend build failed" }
    } finally { Pop-Location }
}
