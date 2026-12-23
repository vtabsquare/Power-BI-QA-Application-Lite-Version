<# Run Web Lite on this PC at http://localhost:5001 (nothing is deployed).
   Uses its own SQLite file in .local\web, never the DATABASE_URL in backend\.env.
   -Build rebuilds the screens first. #>
param([switch]$Build, [int]$Port = 5001, [string]$DownloadUrl = "")
. "$PSScriptRoot\_common.ps1"
$data = Join-Path $Root ".local\web"
New-Item -ItemType Directory -Force $data | Out-Null
$env:PBI_QA_DESKTOP = "false"
$env:PBI_QA_DATA_DIR = $data
$env:DATABASE_URL = "sqlite:///" + ($data -replace "\\", "/") + "/pbi_qa.db"
$env:WEB_MAX_UPLOAD_MB = "25"
$env:QA_MAX_WORKERS = "1"
$env:WEB_APP_URL = "http://localhost:$Port"
$env:LOCAL_BASE_URL = "http://127.0.0.1:$Port"
$env:DESKTOP_DOWNLOAD_URL = $DownloadUrl
Write-Host "Web Lite: http://localhost:$Port  (Ctrl+C to stop)"
& $Py -m flask --app backend.app run --host 127.0.0.1 --port $Port --with-threads
