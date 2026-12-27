$ErrorActionPreference = "Stop"
$program = Join-Path $PSScriptRoot "Agent Office.exe"
Start-Process -FilePath (Get-Item -LiteralPath $program).FullName
