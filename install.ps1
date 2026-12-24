[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
$ProgressPreference = "SilentlyContinue"

$ReleaseUrl = "https://github.com/Azhar457/9router/releases/latest/download/9router-plinian-latest.tgz"
$MinNode = [Version]"20.18.1"

function Find-Node {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Path }

  $candidates = @()
  if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles "nodejs\node.exe") }
  if (${env:ProgramFiles(x86)}) { $candidates += (Join-Path ${env:ProgramFiles(x86)} "nodejs\node.exe") }
  if ($env:LOCALAPPDATA) { $candidates += (Join-Path $env:LOCALAPPDATA "Programs\nodejs\node.exe") }
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  return $null
}

$nodeExe = Find-Node
if (-not $nodeExe) {
  if (Get-Command winget.exe -ErrorAction SilentlyContinue) {
    Write-Host "==> Node.js not found. Installing Node.js LTS with winget..."
    try {
      & winget install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
    } catch {
      Write-Host "winget install failed: $($_.Exception.Message)" -ForegroundColor Yellow
    }
    $nodeExe = Find-Node
  }
}

if (-not $nodeExe) {
  throw "Node.js $MinNode or newer is required. Install it from https://nodejs.org/ (or run 'winget install OpenJS.NodeJS.LTS'), open a new PowerShell window, and run this installer again."
}

$env:PATH = "$(Split-Path -Parent $nodeExe);$env:PATH"

$nodeVersion = & $nodeExe --version 2>$null
if ($LASTEXITCODE -ne 0 -or -not $nodeVersion) {
  throw "Node.js was found at $nodeExe but failed to run."
}
if ($nodeVersion -is [array]) { $nodeVersion = $nodeVersion[0] }
$nodeVersion = "$nodeVersion".Trim()
$parsedVersion = $null
if (-not [Version]::TryParse(($nodeVersion -replace '^v', ''), [ref]$parsedVersion)) {
  throw "Could not parse Node.js version: $nodeVersion"
}
if ($parsedVersion -lt $MinNode) {
  throw "Node.js $nodeVersion is too old. Install Node.js $MinNode or newer from https://nodejs.org/ (or run 'winget upgrade OpenJS.NodeJS.LTS') and run this installer again."
}

$npmCmd = Join-Path (Split-Path -Parent $nodeExe) "npm.cmd"
if (-not (Test-Path -LiteralPath $npmCmd)) {
  $foundNpm = Get-Command npm.cmd -ErrorAction SilentlyContinue
  if (-not $foundNpm) {
    throw "npm.cmd was not found next to $nodeExe. Reinstall Node.js from https://nodejs.org/ and try again."
  }
  $npmCmd = $foundNpm.Path
}

$tgz = Join-Path ([IO.Path]::GetTempPath()) "9router-plinian-latest.tgz"
Remove-Item -LiteralPath $tgz -Force -ErrorAction SilentlyContinue

Write-Host "==> Downloading the latest 9router-plinian release..."
if (Get-Command curl.exe -ErrorAction SilentlyContinue) {
  & curl.exe -fsSL $ReleaseUrl -o $tgz
  if ($LASTEXITCODE -ne 0) {
    throw "Download failed (curl exit code $LASTEXITCODE): $ReleaseUrl"
  }
} else {
  Invoke-WebRequest -UseBasicParsing -Uri $ReleaseUrl -OutFile $tgz
}
if (-not (Test-Path -LiteralPath $tgz) -or (Get-Item -LiteralPath $tgz).Length -lt 1MB) {
  throw "The downloaded release file is missing or incomplete: $tgz"
}

Write-Host "==> Installing 9router-plinian globally (this can take a minute)..."
& $npmCmd install -g $tgz --prefer-online
if ($LASTEXITCODE -ne 0) {
  throw "Install failed. If 9router is running, quit it from the system-tray icon first, then run this installer again. If npm blocked lifecycle scripts, run: npm config set allow-scripts=9router-plinian --location=user"
}

Write-Host ""
Write-Host "9router-plinian is installed." -ForegroundColor Green
Write-Host "Start it with: 9router-plinian"
Write-Host "Dashboard: http://localhost:20128"
