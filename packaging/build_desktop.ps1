<#
  Build PBI QA Suite for Windows: React build -> PyInstaller --onedir -> secret scan -> Inno Setup.

    powershell -ExecutionPolicy Bypass -File packaging\build_desktop.ps1
    powershell -ExecutionPolicy Bypass -File packaging\build_desktop.ps1 -Python "py -3.13" -SkipInstaller

  Public build values (safe to ship) come from environment variables or frontend/.env:
    VITE_SUPABASE_URL / SUPABASE_URL, VITE_SUPABASE_ANON_KEY / SUPABASE_ANON_KEY, UPDATE_MANIFEST_URL,
    WEB_APP_URL (turns on browser login and the Web Lite link)
  Secrets (DATABASE_URL, CLIENT_SECRET, service-role keys) are never written into the build.
#>
param(
    [string]$Python = "",
    [string]$Version = "",
    [switch]$SkipInstaller
)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

if (-not $Python) {
    if (Get-Command python -ErrorAction SilentlyContinue) {
        $Python = "python"
    } elseif (Get-Command py -ErrorAction SilentlyContinue) {
        $Python = "py -3.12"
    } else {
        throw "No Python runtime found on PATH. Pass -Python '<path-to-python>'."
    }
}
Write-Host "Using Python: $Python"

function Invoke-Py([string]$PyArgs) {
    $cmd = "$Python $PyArgs"
    Write-Host "> $cmd"
    cmd /c $cmd
    if ($LASTEXITCODE -ne 0) { throw "Command failed ($LASTEXITCODE): $cmd" }
}

function Read-DotEnv([string]$Path) {
    $map = @{}
    if (Test-Path $Path) {
        foreach ($line in Get-Content $Path) {
            if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
                $map[$Matches[1]] = $Matches[2].Trim('"').Trim("'")
            }
        }
    }
    return $map
}

if (-not $Version) {
    $Version = (Select-String -Path "backend\version.py" -Pattern '__version__\s*=\s*"([^"]+)"').Matches[0].Groups[1].Value
}
Write-Host "Building PBI QA Suite $Version"

# 1. Frontend (same-origin API: VITE_API_URL must be empty for the desktop build)
Push-Location frontend
$env:VITE_API_URL = ""
if (Test-Path package-lock.json) { npm ci } else { npm install }
if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed" }
Pop-Location

# 2. Public build config (no secrets)
$fe = Read-DotEnv "frontend\.env"
$supabaseUrl = if ($env:SUPABASE_URL) { $env:SUPABASE_URL } elseif ($env:VITE_SUPABASE_URL) { $env:VITE_SUPABASE_URL } else { $fe["VITE_SUPABASE_URL"] }
$supabaseAnon = if ($env:SUPABASE_ANON_KEY) { $env:SUPABASE_ANON_KEY } elseif ($env:VITE_SUPABASE_ANON_KEY) { $env:VITE_SUPABASE_ANON_KEY } else { $fe["VITE_SUPABASE_ANON_KEY"] }
$buildConfig = [ordered]@{
    SUPABASE_URL        = "$supabaseUrl"
    SUPABASE_ANON_KEY   = "$supabaseAnon"
    UPDATE_MANIFEST_URL = "$env:UPDATE_MANIFEST_URL"
    WEB_APP_URL         = "$env:WEB_APP_URL"
    MOCK_SERVICE        = "false"
}
$buildConfig | ConvertTo-Json | Set-Content -Path "backend\build_config.json" -Encoding utf8

# 3. Python deps + PyInstaller (--onedir via the spec)
Invoke-Py "-m pip install --upgrade pip"
Invoke-Py "-m pip install -r requirements-desktop.txt pyinstaller"
Invoke-Py "-m PyInstaller packaging\pbi_qa_suite.spec --noconfirm --clean --distpath dist --workpath build"

# 4. Secret scan of the bundle (fails the build on any hit)
Invoke-Py "packaging\scan_bundle_secrets.py dist\PBI-QA-Suite"

# 5. Installer
if (-not $SkipInstaller) {
    $iscc = (Get-Command iscc.exe -ErrorAction SilentlyContinue).Source
    if (-not $iscc) {
        foreach ($c in @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe")) {
            if (Test-Path $c) { $iscc = $c; break }
        }
    }
    if (-not $iscc) {
        Write-Warning "Inno Setup 6 (ISCC.exe) not found; skipping installer. The app is in dist\PBI-QA-Suite."
    } else {
        & $iscc "/DAppVersion=$Version" "packaging\installer.iss"
        if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed" }
        Write-Host "Installer: dist\installer\PBI-QA-Suite-Setup.exe"
    }
}
Write-Host "Done."
