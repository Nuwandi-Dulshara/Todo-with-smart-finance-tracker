param([switch]$SmokeTest)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'
$python = Join-Path $backend '.venv\Scripts\python.exe'
$processes = @()
$oldDebug = $env:DEBUG

function Wait-Url([string]$Url, $Process) {
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        if ($Process.HasExited) { throw "Server stopped. Check the .log files in the project folder." }
        try {
            $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            if ($response.StatusCode -eq 200) { return }
        } catch { }
        Start-Sleep -Seconds 1
    }
    throw "Server did not become ready: $Url. Check the .log files."
}

try {
    Set-Location $root
    foreach ($command in @('docker', 'node', 'npm.cmd')) {
        if (-not (Get-Command $command -ErrorAction SilentlyContinue)) {
            throw "Missing $command. Install Docker Desktop and Node.js, then try again."
        }
    }
    foreach ($file in @('backend\.env', 'infrastructure\.env')) {
        if (-not (Test-Path (Join-Path $root $file))) {
            throw "Missing $file. Follow backend/README.md to configure it first."
        }
    }
    foreach ($port in @(8000, 5173)) {
        $listener = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
        if ($listener) { throw "Port $port is already in use. Close the existing app server and try again." }
    }

    Write-Host 'Starting PostgreSQL and Redis...'
    & docker compose --env-file infrastructure/.env -f infrastructure/compose.yaml up -d --wait --wait-timeout 60
    if ($LASTEXITCODE -ne 0) { throw 'Could not start Docker services. Open Docker Desktop and try again.' }

    if (-not (Test-Path $python)) {
        & python -m venv (Join-Path $backend '.venv')
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the Python environment. Install Python first.' }
        & $python -m pip install -r (Join-Path $backend 'requirements.txt')
        if ($LASTEXITCODE -ne 0) { throw 'Backend dependency installation failed.' }
    }
    if (-not (Test-Path (Join-Path $frontend 'node_modules'))) {
        Set-Location $frontend
        & npm.cmd ci
        if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
    }

    # Ignore unrelated DEBUG values inherited from the Windows environment.
    $env:DEBUG = 'false'
    Set-Location $backend
    Write-Host 'Applying database migrations...'
    & $python -m alembic upgrade head
    if ($LASTEXITCODE -ne 0) { throw 'Database migration failed. Check DATABASE_URL in backend/.env.' }

    $api = Start-Process -FilePath $python -ArgumentList '-m uvicorn app.main:app --host 127.0.0.1 --port 8000' -WorkingDirectory $backend -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $root 'backend.log') -RedirectStandardError (Join-Path $root 'backend-error.log')
    $processes += $api
    Wait-Url 'http://127.0.0.1:8000/api/v1/health' $api

    $web = Start-Process -FilePath (Get-Command node).Source -ArgumentList 'node_modules/vite/bin/vite.js --host localhost --port 5173 --strictPort' -WorkingDirectory $frontend -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $root 'frontend.log') -RedirectStandardError (Join-Path $root 'frontend-error.log')
    $processes += $web
    Wait-Url 'http://localhost:5173' $web
    Wait-Url 'http://localhost:5173/api/v1/health' $web

    Write-Host 'Organix AI is ready: http://localhost:5173' -ForegroundColor Green
    if (-not $SmokeTest) {
        Start-Process 'http://localhost:5173'
        Write-Host 'Keep this window open. Press Ctrl+C to stop the backend and frontend.'
        while (-not $api.HasExited -and -not $web.HasExited) { Start-Sleep -Seconds 1 }
        throw 'A server stopped unexpectedly. Check the .log files.'
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    foreach ($process in $processes) {
        if (-not $process.HasExited) { & taskkill.exe /PID $process.Id /T /F 2>$null | Out-Null }
    }
    $env:DEBUG = $oldDebug
    Set-Location $root
}
