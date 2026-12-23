<#
  Custom release command: bumps version, publishes PBI-QA-Suite.exe to GitHub Releases,
  and pushes version.py to GitHub so Web & Desktop users see the update banner.

  Usage:
    .\scripts\push_exe.ps1 2.0.2
    .\scripts\push_exe.ps1 2.0.2 -Notes "Bug fixes and performance improvements"
#>
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [string]$Version,
    [string]$Notes = "Desktop Heavy release",
    [string]$ExePath = "",
    [string]$Repo = "vtabsquare/Power-QA-Application-Heavy-Version"
)

$ErrorActionPreference = "Stop"
$Version = $Version.TrimStart("v", "V")
$Tag = "v$Version"
$Root = Split-Path -Parent $PSScriptRoot
$Parent = Split-Path -Parent $Root

if (-not $ExePath) {
    $candidates = @(
        (Join-Path $Root "dist\BI-QA-Pro.exe"),
        (Join-Path $Parent "PowerBI-QATesting-Application\dist\BI-QA-Pro.exe"),
        (Join-Path $Root "dist\PBI-QA-Suite.exe"),
        (Join-Path $Parent "PowerBI-QATesting-Application\dist\PBI-QA-Suite.exe")
    )
    $ExePath = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
}

if (-not $ExePath -or -not (Test-Path $ExePath)) {
    throw "PBI-QA-Suite.exe not found. Pass -ExePath '<path>' or build the desktop app first."
}

$Gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $Gh) { $Gh = "C:\Program Files\GitHub CLI\gh.exe" }
if (-not (Test-Path $Gh)) { throw "GitHub CLI (gh.exe) not found." }

# 1. Update backend/version.py
$versionFile = Join-Path $Root "backend\version.py"
$content = Get-Content $versionFile -Raw
$updated = [regex]::Replace($content, '__version__\s*=\s*"[^"]+"', "__version__ = `"$Version`"")
Set-Content -Path $versionFile -Value $updated -NoNewline

# 2. Publish GitHub Release with .exe
Write-Host "Publishing $Tag ($ExePath) to $Repo..."
& $Gh release create $Tag $ExePath --repo $Repo --title "PBI QA Suite Desktop $Tag" --notes $Notes
if ($LASTEXITCODE -ne 0) { throw "gh release create failed." }

# 3. Commit and push version.py
Push-Location $Root
try {
    git add backend/version.py
    git commit -m "Release $Tag"
    git push origin main
    if ($LASTEXITCODE -ne 0) { throw "git push failed." }
} finally {
    Pop-Location
}

Write-Host "Done! $Tag is live on GitHub Releases and pushed to main."
