param(
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root 'data'
$logFile = Join-Path $dataDir 'launcher.log'
$script:Failed = $false

function Write-LauncherLog([string]$message) {
  try {
    if (-not (Test-Path -LiteralPath $dataDir)) {
      New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
    }
    $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $message
    Add-Content -LiteralPath $logFile -Value $line -Encoding UTF8
  } catch {
    # لا نمنع تشغيل الموقع بسبب فشل كتابة السجل.
  }
}

function Show-LauncherError([string]$message) {
  Write-LauncherLog ('ERROR: ' + $message)
  try {
    Add-Type -AssemblyName System.Windows.Forms -ErrorAction Stop
    [System.Windows.Forms.MessageBox]::Show($message, 'Minhaj', [System.Windows.Forms.MessageBoxButtons]::OK, [System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null
  } catch {
    Write-Error $message
  }
}

function Get-SitePort {
  if ($env:PORT -match '^\d+$') { return [int]$env:PORT }
  $envFile = Join-Path $root '.env'
  if (Test-Path -LiteralPath $envFile) {
    try {
      $match = Select-String -LiteralPath $envFile -Pattern '^PORT=(\d+)\s*$' -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($match) { return [int]$match.Matches[0].Groups[1].Value }
    } catch {
    }
  }
  return 5173
}

function Test-SitePort([int]$port) {
  $client = $null
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $port, $null, $null)
    $connected = $iar.AsyncWaitHandle.WaitOne(700, $false)
    if ($connected) {
      $client.EndConnect($iar)
      return $true
    }
    return $false
  } catch {
    return $false
  } finally {
    if ($client) { $client.Close() }
  }
}

function Get-SiteHealth([int]$port, [int]$timeoutSeconds) {
  try {
    return Invoke-RestMethod -Uri ('http://127.0.0.1:{0}/api/health' -f $port) -TimeoutSec $timeoutSeconds -ErrorAction Stop
  } catch {
    return $null
  }
}

function Find-NodeExecutable {
  $command = Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command -and $command.Source) { return $command.Source }
  $candidates = @()
  if ($env:ProgramFiles) { $candidates += (Join-Path $env:ProgramFiles 'nodejs\node.exe') }
  if (${env:ProgramFiles(x86)}) { $candidates += (Join-Path ${env:ProgramFiles(x86)} 'nodejs\node.exe') }
  foreach ($candidate in $candidates) {
    if ($candidate -and (Test-Path -LiteralPath $candidate)) { return $candidate }
  }
  return $null
}

try {
  $port = Get-SitePort
  Write-LauncherLog "Launcher started (port $port, noBrowser=$NoBrowser)."

  if (-not (Test-SitePort $port)) {
    $node = Find-NodeExecutable
    if (-not $node) {
      Show-LauncherError 'Node.js was not found. Install Node.js 24+ and try again.'
      exit 1
    }
    if (-not (Test-Path -LiteralPath $dataDir)) {
      New-Item -ItemType Directory -Path $dataDir -Force | Out-Null
    }
    $outLog = Join-Path $dataDir 'server.out.log'
    $errLog = Join-Path $dataDir 'server.err.log'
    $serverScript = Join-Path $root 'serve.js'
    if (-not (Test-Path -LiteralPath $serverScript)) {
      Show-LauncherError ('serve.js was not found in ' + $root)
      exit 1
    }
    Write-LauncherLog 'Starting site server hidden.'
    Start-Process -FilePath $node -ArgumentList 'serve.js' -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null

    $deadline = (Get-Date).AddSeconds(90)
    while ((Get-Date) -lt $deadline -and -not (Test-SitePort $port)) {
      Start-Sleep -Milliseconds 500
    }
    if (-not (Test-SitePort $port)) {
      Show-LauncherError ("The site server did not start on port {0}. See data\server.err.log." -f $port)
      exit 1
    }
  } else {
    Write-LauncherLog 'Site server is already running.'
  }

  $health = Get-SiteHealth $port 90
  if ($health) {
    Write-LauncherLog ("Site health OK. examAI={0}; deepseek={1}; visionReady={2}." -f $health.examAI, $health.deepseek.online, $health.deepseek.visionReady)
  } else {
    Write-LauncherLog 'Site health check did not return a response; opening the site anyway.'
  }

  if (-not $NoBrowser) {
    Start-Process ('http://localhost:{0}' -f $port)
  }
  exit 0
} catch {
  Show-LauncherError ('Launcher error: ' + $_.Exception.Message)
  exit 1
}
