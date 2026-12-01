# Secure Chat - start everything (Windows)
#
# Run by double-clicking start.bat, or:  powershell -ExecutionPolicy Bypass -File start.ps1
#
#   1. Makes sure Docker Desktop is running (starts it if needed)
#   2. Starts the MongoDB container (creates it on first run)
#   3. First-run setup if missing: backend/.env, npm install, HTTPS certificate
#   4. Opens the backend and the web app in their own windows
#   5. Opens https://localhost:1234 in your browser

param([switch]$NoBrowser)

$ErrorActionPreference = 'Continue'
$Root      = $PSScriptRoot
$Backend   = Join-Path $Root 'backend'
$Web       = Join-Path $Root 'frontend\demo-web'
$CertDir   = Join-Path $Web '.cert'
$Container = 'secure-chat-mongo'

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Ok($msg)   { Write-Host "    $msg" -ForegroundColor Green }
function Info($msg) { Write-Host "    $msg" }
function Fail($msg) { Write-Host "`n[X] $msg" -ForegroundColor Red; exit 1 }

# Run a native command quietly and report success (avoids PowerShell 5.1
# turning stderr output into errors)
function Test-Cmd($cmdline) { cmd /c "$cmdline >nul 2>&1"; return $LASTEXITCODE -eq 0 }

function Test-PortListening($port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

# ---------------------------------------------------------------- 1. Docker
Step 'Checking Docker'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Fail 'Docker is not installed. Install Docker Desktop: https://www.docker.com/products/docker-desktop/'
}
if (-not (Test-Cmd 'docker info')) {
    $candidates = @(
        "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
        "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe"
    )
    $exe = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $exe) { Fail 'Docker Desktop is not running and could not be found. Start it manually, then run this again.' }

    Info 'Docker Desktop is not running - starting it (this can take a minute)...'
    Start-Process $exe
    $deadline = (Get-Date).AddMinutes(3)
    while (-not (Test-Cmd 'docker info')) {
        if ((Get-Date) -gt $deadline) { Fail 'Docker did not start within 3 minutes. Open Docker Desktop, wait until it is running, then try again.' }
        Start-Sleep -Seconds 3
    }
}
Ok 'Docker is running'

# --------------------------------------------------------------- 2. MongoDB
Step 'Starting MongoDB'
$running = (cmd /c "docker inspect -f {{.State.Running}} $Container 2>nul")
if ($LASTEXITCODE -ne 0) {
    Info "Creating container '$Container' (first run - downloads MongoDB, may take a few minutes)..."
    docker run -d --name $Container -p 27017:27017 -v secure-chat-mongo-data:/data/db mongo:7 | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail 'Could not create the MongoDB container. Is port 27017 already used by another MongoDB?' }
} elseif ($running -ne 'true') {
    docker start $Container | Out-Null
    if ($LASTEXITCODE -ne 0) { Fail "Could not start the '$Container' container." }
}
Ok 'MongoDB is running on port 27017'

# ------------------------------------------------------- 3. First-run setup
Step 'Checking project setup'

# backend/.env
$envFile = Join-Path $Backend '.env'
if (-not (Test-Path $envFile)) {
    $bytes = New-Object byte[] 48
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $secret = [Convert]::ToBase64String($bytes) -replace '[+/=]', ''
    (Get-Content (Join-Path $Backend '.env.example')) `
        -replace '^JWT_SECRET=.*', "JWT_SECRET=$secret" |
        Set-Content -Path $envFile -Encoding ascii
    Ok 'Created backend/.env with a random JWT secret'
} else {
    Ok 'backend/.env exists'
}

# npm install
foreach ($dir in @($Backend, $Web)) {
    $name = Split-Path $dir -Leaf
    if (-not (Test-Path (Join-Path $dir 'node_modules'))) {
        Info "Installing packages for $name (first run)..."
        Push-Location $dir
        & npm.cmd install
        $code = $LASTEXITCODE
        Pop-Location
        if ($code -ne 0) { Fail "npm install failed in $dir" }
    }
    Ok "$name packages installed"
}

# HTTPS certificate (needed for the microphone). Covers localhost plus every
# current IPv4 address, and is regenerated when this PC gets a new IP.
$ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
         Where-Object { $_.IPAddress -notlike '169.254.*' } |
         Select-Object -ExpandProperty IPAddress | Sort-Object -Unique)
if ($ips -notcontains '127.0.0.1') { $ips = @('127.0.0.1') + $ips }

$openssl = (Get-Command openssl -ErrorAction SilentlyContinue).Source
if (-not $openssl) {
    $openssl = @("$env:ProgramFiles\Git\usr\bin\openssl.exe", "${env:ProgramFiles(x86)}\Git\usr\bin\openssl.exe") |
               Where-Object { Test-Path $_ } | Select-Object -First 1
}

$certFile = Join-Path $CertDir 'cert.pem'
$keyFile  = Join-Path $CertDir 'key.pem'
$needCert = -not ((Test-Path $certFile) -and (Test-Path $keyFile))
if (-not $needCert -and $openssl) {
    $san = (& $openssl x509 -noout -ext subjectAltName -in $certFile 2>$null) -join ' '
    $missing = $ips | Where-Object { $san -notmatch "IP Address:$([regex]::Escape($_))(\s|,|$)" }
    if ($missing) {
        Info "Network IP changed ($($missing -join ', ')) - regenerating certificate"
        $needCert = $true
    }
}
if ($needCert) {
    if (-not $openssl) { Fail 'openssl not found. Install Git for Windows (it includes openssl), or create the certificate as described in README.md.' }
    New-Item -ItemType Directory -Force -Path $CertDir | Out-Null
    $sanList = (@('DNS:localhost') + ($ips | ForEach-Object { "IP:$_" })) -join ','
    $env:MSYS_NO_PATHCONV = '1'
    & $openssl req -x509 -newkey rsa:2048 -nodes -days 825 `
        -keyout $keyFile -out $certFile `
        -subj '/CN=Secure Chat Dev' -addext "subjectAltName=$sanList" 2>$null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $certFile)) { Fail 'Could not create the HTTPS certificate.' }
    Ok "Created HTTPS certificate for: localhost, $($ips -join ', ')"
    Info 'Your browser will show a certificate warning once - click Advanced -> Proceed.'
    if (Test-PortListening 1234) {
        Info 'NOTE: the web app is already running with the old certificate. Close its window and run this again to use the new one.'
    }
} else {
    Ok 'HTTPS certificate is up to date'
}

# ------------------------------------------------------ 4. Backend + web app
Step 'Starting the backend and web app'

if (Test-PortListening 5000) {
    Ok 'Backend is already running on port 5000 - leaving it as is'
} else {
    Start-Process cmd -ArgumentList '/k', "title Secure Chat - Backend && cd /d `"$Backend`" && npm run dev"
    Ok 'Backend starting in a new window (npm run dev)'
}

if (Test-PortListening 1234) {
    Ok 'Web app is already running on port 1234 - leaving it as is'
} else {
    Start-Process cmd -ArgumentList '/k', "title Secure Chat - Web app && cd /d `"$Web`" && npm start"
    Ok 'Web app starting in a new window (npm start)'
}

Info 'Waiting for both to be ready...'
$deadline = (Get-Date).AddSeconds(90)
while (-not ((Test-PortListening 5000) -and (Test-PortListening 1234))) {
    if ((Get-Date) -gt $deadline) {
        Fail 'Timed out waiting for the servers. Check the "Secure Chat - Backend" and "Secure Chat - Web app" windows for errors.'
    }
    Start-Sleep -Seconds 2
}
Start-Sleep -Seconds 2   # give Parcel a moment to finish its first build

# ------------------------------------------------------------------ 5. Done
Step 'Secure Chat is running'
Write-Host '    On this PC:  ' -NoNewline; Write-Host 'https://localhost:1234' -ForegroundColor Yellow
$lan = $ips | Where-Object { $_ -ne '127.0.0.1' }
if ($lan) {
    Write-Host '    On a phone (same network), one of:'
    foreach ($ip in $lan) { Write-Host "                 https://${ip}:1234" -ForegroundColor Yellow }
}
Write-Host ''
Info 'To stop: close the "Secure Chat - Backend" and "Secure Chat - Web app" windows.'
Info "MongoDB keeps running in Docker; stop it with:  docker stop $Container"

if (-not $NoBrowser) { Start-Process 'https://localhost:1234' }
