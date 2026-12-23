<# Run the desktop app from source, logging in through the local Web Lite.
   Start scripts\run_web_lite.ps1 first. Uses its own data in .local\desktop, so the history of
   an installed desktop app is not touched. -Build rebuilds the screens first. #>
param([switch]$Build, [string]$WebAppUrl = "http://localhost:5001")
. "$PSScriptRoot\_common.ps1"
$env:PBI_QA_DESKTOP = "1"
$env:PBI_QA_DATA_DIR = Join-Path $Root ".local\desktop"
$env:WEB_APP_URL = $WebAppUrl
& $Py desktop.py
