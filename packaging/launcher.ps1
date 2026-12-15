param(
  [int]$Port = 8787,
  [switch]$NoPrompt,
  [switch]$NoBrowser,
  [switch]$SkipSpeechModel
)

$ErrorActionPreference = 'Continue'
$App = $PSScriptRoot
$NodeVersion = '24.22.3'
$Runtime = Join-Path $App 'runtime'
$Node = Join-Path $Runtime 'node\node.exe'
$Manifest = Join-Path $App 'engines\manifest.json'
$YtDlp = Join-Path $App 'engines\bin\yt-dlp.exe'
$Updater = Join-Path $App 'updater.ps1'
$SpeechModel = Join-Path $App 'engines\models\ggml-small-q5_1.bin'
$Url = "http://127.0.0.1:$Port"

function Stop-WithError($Message) {
  Write-Host ''
  Write-Host "marksm could not start: $Message" -ForegroundColor Red
  exit 1
}

function Get-Download($Source, $Destination) {
  & curl.exe -fL --retry 5 --retry-delay 3 -C - -o $Destination $Source
  if ($LASTEXITCODE -ne 0) { Stop-WithError "the download failed: $Source" }
}

# Large files come down faster over several connections. The checksum afterwards proves the result.
function Get-FastDownload($Source, $Destination) {
  $Header = & curl.exe -sIL $Source | Select-String '^content-length:\s*(\d+)' | Select-Object -Last 1
  $Length = if ($Header) { [int64]$Header.Matches[0].Groups[1].Value } else { 0 }
  if ($Length -ge 8MB) {
    $Size = [math]::Ceiling($Length / 6)
    $Arguments = @('-fsSL', '-Z', '--retry', '3', '--retry-delay', '3')
    $Parts = 0..5 | ForEach-Object {
      $Part = "$Destination.$_"
      $Arguments += @('-r', "$($_ * $Size)-$([math]::Min($Length, ($_ + 1) * $Size) - 1)", '-o', $Part, $Source)
      if ($_ -lt 5) { $Arguments += '--next'; $Arguments += @('-fsSL', '--retry', '3', '--retry-delay', '3') }
      $Part
    }
    & curl.exe @Arguments
    if ($LASTEXITCODE -eq 0) {
      $Output = [IO.File]::Create($Destination)
      foreach ($Part in $Parts) {
        $Reader = [IO.File]::OpenRead($Part)
        $Reader.CopyTo($Output)
        $Reader.Dispose()
      }
      $Output.Dispose()
    }
    Remove-Item -Force $Parts -ErrorAction SilentlyContinue
    if ((Test-Path $Destination) -and (Get-Item $Destination).Length -eq $Length) { return }
    Remove-Item -Force $Destination -ErrorAction SilentlyContinue
  }
  Get-Download $Source $Destination
}

function Test-Running {
  try {
    (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "$Url/api/health").StatusCode -eq 200
  } catch {
    $false
  }
}

function Open-App {
  if (-not $NoBrowser) { Start-Process $Url }
}

function Refresh-Shortcuts {
  $InstalledRoot = Join-Path $env:LOCALAPPDATA 'Programs\marksm'
  if ([IO.Path]::GetFullPath($App).TrimEnd('\') -ine [IO.Path]::GetFullPath((Join-Path $InstalledRoot 'app')).TrimEnd('\')) { return }
  $Desktop = [Environment]::GetFolderPath('Desktop')
  $StartMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\MarkadeHub'
  $Shell = New-Object -ComObject WScript.Shell
  foreach ($entry in @(
    @{ Path = (Join-Path $Desktop 'marksm.lnk'); Target = (Join-Path $InstalledRoot 'Marksm.cmd'); Icon = (Join-Path $App 'assets\marksm-update.ico'); Description = 'Start Marksm, check GitHub for updates' },
    @{ Path = (Join-Path $StartMenu 'marksm.lnk'); Target = (Join-Path $InstalledRoot 'Marksm.cmd'); Icon = (Join-Path $App 'assets\marksm-update.ico'); Description = 'Start Marksm, check GitHub for updates' }
  )) {
    if (-not (Test-Path -LiteralPath $entry.Target)) { continue }
    $Shortcut = $Shell.CreateShortcut($entry.Path)
    $Shortcut.TargetPath = $entry.Target
    $Shortcut.WorkingDirectory = $InstalledRoot
    $Shortcut.Description = $entry.Description
    if (Test-Path -LiteralPath $entry.Icon) { $Shortcut.IconLocation = "$($entry.Icon),0" }
    $Shortcut.Save()
  }
  Remove-Item -LiteralPath (Join-Path $Desktop 'Update marksm.lnk'),(Join-Path $StartMenu 'Update marksm.lnk') -Force -ErrorAction SilentlyContinue
}

function Install-Node {
  if (Test-Path $Node) { return }
  Write-Host 'Getting Node.js...'
  New-Item -ItemType Directory -Force $Runtime | Out-Null
  $Name = "node-v$NodeVersion-win-x64"
  $Zip = Join-Path $Runtime "$Name.zip"
  $Sums = Join-Path $Runtime 'SHASUMS256.txt'
  Get-FastDownload "https://nodejs.org/dist/v$NodeVersion/$Name.zip" $Zip
  Get-Download "https://nodejs.org/dist/v$NodeVersion/SHASUMS256.txt" $Sums
  $Expected = (Select-String -Path $Sums -SimpleMatch "  $Name.zip").Line -split '\s+' | Select-Object -First 1
  $Actual = (Get-FileHash $Zip -Algorithm SHA256).Hash.ToLower()
  if ($Expected -ne $Actual) {
    Remove-Item -Force $Zip
    Stop-WithError 'the Node.js download failed its security check.'
  }
  & tar.exe -xf $Zip -C $Runtime
  if ($LASTEXITCODE -ne 0) { Stop-WithError 'Node.js could not be unpacked.' }
  Move-Item (Join-Path $Runtime $Name) (Join-Path $Runtime 'node')
  Remove-Item -Force $Zip, $Sums
}

function Install-Engines {
  if ((Test-Path $Manifest) -and (Test-Path $YtDlp)) {
    # YouTube changes often, so keep the downloader current. Being offline is not an error here.
    Start-Process -FilePath $YtDlp -ArgumentList '-U' -WindowStyle Hidden -Wait
    return
  }
  Write-Host 'Getting the video tools. The first start can take several minutes...'
  & $Node (Join-Path $App 'scripts\setup-engines.js') --no-speech-model
  if ($LASTEXITCODE -ne 0) { Stop-WithError 'the video tools could not be downloaded.' }
}

function Test-VisualCRuntime {
  $System = Join-Path $env:WINDIR 'System32'
  foreach ($File in 'vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll') {
    if (-not (Test-Path (Join-Path $System $File))) { return $false }
  }
  $true
}

function Install-VisualCRuntime {
  if ($NoPrompt -or (Test-VisualCRuntime)) { return }
  Write-Host ''
  Write-Host 'Best-quality captions need the Microsoft Visual C++ Runtime.'
  $Answer = Read-Host 'Install it now? Windows will ask for permission. (Y/N)'
  if ($Answer -notmatch '^[Yy]') { return }
  $Installer = Join-Path $env:TEMP 'marksm-vc-redist-x64.exe'
  Get-Download 'https://aka.ms/vs/17/release/vc_redist.x64.exe' $Installer
  $Signature = Get-AuthenticodeSignature $Installer
  if ($Signature.Status -ne 'Valid' -or $Signature.SignerCertificate.Subject -notmatch 'O=Microsoft Corporation') {
    Remove-Item -Force $Installer
    Write-Host 'The runtime download failed its security check, so it was skipped.' -ForegroundColor Yellow
    return
  }
  try {
    Start-Process -FilePath $Installer -ArgumentList '/install', '/passive', '/norestart' -Verb RunAs -Wait -ErrorAction Stop
  } catch {
    Write-Host 'Skipped the Microsoft runtime. That is fine: captions will come from YouTube.' -ForegroundColor Yellow
  }
  Remove-Item -Force $Installer -ErrorAction SilentlyContinue
}

if (Test-Running) {
  Open-App
  exit 0
}

Install-Node
Install-Engines
Install-VisualCRuntime
Refresh-Shortcuts

$Logs = Join-Path $App 'data\logs'
New-Item -ItemType Directory -Force $Logs | Out-Null
$SpeechJob = $null
# The speech model is only usable with the runtime, so it should not use up the connection without it.
if (-not $SkipSpeechModel -and (Test-VisualCRuntime) -and -not (Test-Path $SpeechModel)) {
  Write-Host 'The speech model will keep downloading in the background.'
  $SpeechJob = Start-Process -FilePath $Node -WorkingDirectory $App -NoNewWindow -PassThru `
    -ArgumentList '"scripts\setup-engines.js" --speech-model-only' `
    -RedirectStandardOutput (Join-Path $Logs 'speech-model.log') `
    -RedirectStandardError (Join-Path $Logs 'speech-model-error.log')
}

$env:HOST = '127.0.0.1'
$env:PORT = "$Port"
$env:JOBS_PER_HOUR_PER_IP = '1000'
$env:JOB_TTL_HOURS = '48'
$Server = Start-Process -FilePath $Node -WorkingDirectory $App -NoNewWindow -PassThru -ArgumentList '"server\index.js"'

try {
  for ($Try = 0; $Try -lt 60 -and -not (Test-Running); $Try++) {
    if ($Server.HasExited) { Stop-WithError 'the app stopped unexpectedly.' }
    Start-Sleep -Seconds 1
  }
  if (-not (Test-Running)) { Stop-WithError 'the app did not respond.' }
  Open-App
  Write-Host ''
  Write-Host "marksm is open at $Url" -ForegroundColor Green
  Write-Host 'Keep this window open while you use it. Close it to stop marksm.'
  $Server.WaitForExit()
} finally {
  foreach ($Process in $Server, $SpeechJob) {
    if ($Process -and -not $Process.HasExited) { Stop-Process -Id $Process.Id -Force -ErrorAction SilentlyContinue }
  }
}
