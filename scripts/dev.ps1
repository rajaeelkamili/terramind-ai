# Local development without Docker (Windows PowerShell). Starts the API and the web app.
#   powershell -ExecutionPolicy Bypass -File scripts/dev.ps1
$root = Split-Path -Parent $PSScriptRoot
Start-Process -WorkingDirectory "$root\backend" -FilePath python -ArgumentList "-m","uvicorn","app.main:create_app","--factory","--port","8000","--reload"
Start-Process -WorkingDirectory "$root\frontend" -FilePath npm.cmd -ArgumentList "run","dev"
Write-Host "API  http://localhost:8000/api/docs"
Write-Host "Web  http://localhost:5173"
