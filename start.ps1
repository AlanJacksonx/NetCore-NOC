<#
.SYNOPSIS
    Inicializador automático à prova de falhas do NetCore NOC v4.0 — Hyperion Edition.
.DESCRIPTION
    1. Encerra forçadamente qualquer processo ocupando as portas 8000 ou 5173.
    2. Cria/atualiza o ambiente virtual Python (backend\.venv) e instala requirements.txt.
    3. Instala dependências do frontend (npm install) se node_modules não existir.
    4. Inicia o backend FastAPI/Uvicorn (8000) e o frontend Vite (5173).
#>

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"
$VenvDir = Join-Path $BackendDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$RequirementsFile = Join-Path $BackendDir "requirements.txt"
$NodeModulesDir = Join-Path $FrontendDir "node_modules"

Write-Host ""
Write-Host "===========================================================================" -ForegroundColor Cyan
Write-Host "  NetCore NOC v7.0 — Sentinel SOC & Anomaly Defense Edition (NOC Local)" -ForegroundColor Cyan
Write-Host "===========================================================================" -ForegroundColor Cyan
Write-Host ""

# 0. Encerramento forçado de processos ocupando portas 8000 e 5173
Write-Host "[0/3] Verificando e liberando portas 8000 e 5173..." -ForegroundColor Yellow
try {
    Get-NetTCPConnection -LocalPort 8000,5173 -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique |
        Where-Object { $_ -and $_ -gt 4 } |
        ForEach-Object {
            $p = Get-Process -Id $_ -ErrorAction SilentlyContinue
            $name = if ($p) { $p.ProcessName } else { "PID $_" }
            Write-Host "      Encerrando processo antigo: $name (PID $_)" -ForegroundColor DarkYellow
            Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
        }
} catch {
    foreach ($port in @(8000, 5173)) {
        $lines = netstat -ano | Select-String ":$port\s+.*LISTENING\s+(\d+)"
        foreach ($m in $lines) {
            $procId = $m.Matches[0].Groups[1].Value
            if ($procId -and [int]$procId -gt 4) {
                Stop-Process -Id ([int]$procId) -Force -ErrorAction SilentlyContinue
            }
        }
    }
}
Start-Sleep -Milliseconds 500

# 1. Localizar Python
function Resolve-PythonCommand {
    foreach ($cmd in @("python", "py")) {
        $found = Get-Command $cmd -ErrorAction SilentlyContinue
        if ($found) {
            try {
                if ($cmd -eq "py") {
                    & py -3 --version | Out-Null
                    if ($LASTEXITCODE -eq 0) { return @("py", "-3") }
                } else {
                    & python --version | Out-Null
                    if ($LASTEXITCODE -eq 0) { return @("python") }
                }
            } catch {
                continue
            }
        }
    }
    throw "Python 3.10+ nao encontrado no PATH. Instale Python e tente novamente."
}

# 2. Preparar Backend (.venv + requirements.txt)
if (-not (Test-Path $VenvPython)) {
    Write-Host "[1/3] Criando ambiente virtual Python em backend\.venv..." -ForegroundColor Yellow
    $pyCmd = Resolve-PythonCommand
    if ($pyCmd.Count -eq 2) {
        & $pyCmd[0] $pyCmd[1] -m venv $VenvDir
    } else {
        & $pyCmd[0] -m venv $VenvDir
    }
    if ($LASTEXITCODE -ne 0) { throw "Falha ao criar o ambiente virtual Python." }

    Write-Host "[1/3] Instalando dependencias Python (requirements.txt)..." -ForegroundColor Yellow
    & $VenvPython -m pip install --upgrade pip
    & $VenvPython -m pip install -r $RequirementsFile
    if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependencias do backend." }
} else {
    Write-Host "[1/3] Ambiente virtual Python detectado em backend\.venv." -ForegroundColor Green
    & $VenvPython -c "import psutil, fastapi, aiosqlite, httpx, dns" 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[1/3] Sincronizando dependencias Python (requirements.txt)..." -ForegroundColor Yellow
        & $VenvPython -m pip install -r $RequirementsFile
    }
}

# 3. Preparar Frontend (npm install)
if (-not (Test-Path $NodeModulesDir)) {
    Write-Host "[2/3] Instalando dependencias do frontend (npm install)..." -ForegroundColor Yellow
    Push-Location $FrontendDir
    try {
        npm install
        if ($LASTEXITCODE -ne 0) { throw "Falha ao instalar dependencias do frontend." }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "[2/3] Dependencias do frontend detectadas em frontend\node_modules." -ForegroundColor Green
}

# 4. Iniciar Backend (8000) e Frontend (5173)
Write-Host "[3/3] Iniciando servicos NetCore NOC v4.0..." -ForegroundColor Cyan

$backendProc = Start-Process `
    -FilePath $VenvPython `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" `
    -WorkingDirectory $BackendDir `
    -PassThru

# Aguarda o Backend responder na porta 8000 antes de iniciar o Vite (evita ECONNRESET no boot)
Write-Host "      Aguardando Backend FastAPI inicializar na porta 8000..." -ForegroundColor DarkGray
for ($i = 0; $i -lt 20; $i++) {
    try {
        $resp = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/health" -TimeoutSec 1 -ErrorAction Stop
        if ($resp.status -eq "ok") {
            Write-Host "      Backend v$($resp.version) pronto!" -ForegroundColor Green
            break
        }
    } catch {
        Start-Sleep -Milliseconds 400
    }
}

$frontendProc = Start-Process `
    -FilePath "cmd.exe" `
    -ArgumentList "/c", "npm run dev" `
    -WorkingDirectory $FrontendDir `
    -PassThru

Write-Host ""
Write-Host "Servicos NetCore NOC v4.0 iniciados com sucesso!" -ForegroundColor Green
Write-Host "  -> Frontend NOC : http://127.0.0.1:5173" -ForegroundColor Cyan
Write-Host "  -> Backend API  : http://127.0.0.1:8000/docs" -ForegroundColor Cyan
Write-Host ""
Write-Host "Pressione Ctrl+C nesta janela para encerrar o Backend e o Frontend." -ForegroundColor DarkGray

try {
    while (-not $backendProc.HasExited -and -not $frontendProc.HasExited) {
        Start-Sleep -Seconds 1
    }
} finally {
    Write-Host ""
    Write-Host "Encerrando servicos NetCore NOC..." -ForegroundColor Yellow
    if ($backendProc -and -not $backendProc.HasExited) {
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($frontendProc -and -not $frontendProc.HasExited) {
        Stop-Process -Id $frontendProc.Id -Force -ErrorAction SilentlyContinue
    }
    Write-Host "Servicos encerrados." -ForegroundColor Green
}
