$ErrorActionPreference = "Stop"

$Version = "2026.12.0"
$Url = "https://github.com/cloudflare/cloudflared/releases/download/$Version/cloudflared-windows-amd64.exe"

$Destination = Join-Path $PSScriptRoot "..\apps\desktop\resources\cloudflared.exe"
$Destination = [System.IO.Path]::GetFullPath($Destination)

$ExpectedHash = "d0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba"

$Directory = Split-Path $Destination -Parent
New-Item -ItemType Directory -Force $Directory | Out-Null

Write-Host "Downloading cloudflared $Version..."

Invoke-WebRequest -Uri $Url -OutFile $Destination

$ActualHash = (Get-FileHash -Path $Destination -Algorithm SHA256).Hash.ToLower()

if ($ActualHash -ne $ExpectedHash) {
    Remove-Item $Destination -Force
    throw "SHA-256 verification failed. The downloaded file was removed."
}

Write-Host "Download and SHA-256 verification successful."
Write-Host "Saved to: $Destination"