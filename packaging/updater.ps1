param(
  [string]$PackagePath = '',
  [switch]$CheckAndApply,
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
$App = $PSScriptRoot
$ConfigPath = Join-Path $App 'update.json'
$VersionPath = Join-Path $App 'version.json'
$Temp = $null

function Get-LatestRelease {
  if (-not (Test-Path -LiteralPath $ConfigPath)) { return $null }
  $Config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
  if (-not $Config.githubRepo -or $Config.githubRepo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { return $null }
  $Api = "https://api.github.com/repos/$($Config.githubRepo)/releases/latest"
  Invoke-RestMethod -Uri $Api -Headers @{ 'User-Agent' = 'marksm-windows-updater'; Accept = 'application/vnd.github+json' } -TimeoutSec 6
}

function Apply-Package($Zip, $ExpectedHash = '') {
  if ([IO.Path]::GetExtension($Zip) -ne '.zip' -or -not (Test-Path -LiteralPath $Zip -PathType Leaf)) {
    throw 'That is not a valid marksm update ZIP.'
  }
  if ($ExpectedHash) {
    $ActualHash = (Get-FileHash -LiteralPath $Zip -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($ActualHash -ne $ExpectedHash.ToLowerInvariant()) { throw 'The update ZIP failed its SHA-256 check.' }
  }
  $Temp = Join-Path $env:TEMP ("marksm-update-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $Temp | Out-Null
  Expand-Archive -LiteralPath $Zip -DestinationPath $Temp
  $Package = Join-Path $Temp 'marksm\app'
  if (-not (Test-Path (Join-Path $Package 'server\index.js')) -or -not (Test-Path (Join-Path $Package 'dist\index.html')) -or -not (Test-Path (Join-Path $Package 'version.json'))) {
    throw 'That ZIP is not a valid marksm Windows release.'
  }
  # Keep this device's release source, data, tools, Node runtime and downloaded speech model.
  $UpdateConfig = if (Test-Path -LiteralPath $ConfigPath) { Get-Content -LiteralPath $ConfigPath -Raw } else { '{"githubRepo":""}' }
  Copy-Item -Path (Join-Path $Package '*') -Destination $App -Recurse -Force
  Set-Content -LiteralPath $ConfigPath -Value $UpdateConfig -Encoding UTF8
  Remove-Item -LiteralPath $Temp -Recurse -Force
}

function Check-AndApply {
  try {
    $Release = Get-LatestRelease
    if (-not $Release) { return $false }
    $RemoteVersion = ([string]$Release.tag_name).TrimStart('v')
    if ($RemoteVersion -notmatch '^\d+\.\d+\.\d+$') { return $false }
    $Local = if (Test-Path -LiteralPath $VersionPath) { Get-Content -LiteralPath $VersionPath -Raw | ConvertFrom-Json } else { @{ version = '0.0.0' } }
    if ([version]$RemoteVersion -le [version]$Local.version) { return $false }
    $Asset = $Release.assets | Where-Object { $_.name -eq 'marksm-windows.zip' } | Select-Object -First 1
    if (-not $Asset -or $Asset.digest -notmatch '^sha256:([a-fA-F0-9]{64})$') { return $false }
    $ExpectedHash = $Matches[1]
    $Zip = Join-Path $env:TEMP ("marksm-release-" + [guid]::NewGuid().ToString('N') + '.zip')
    Invoke-WebRequest -Uri $Asset.browser_download_url -OutFile $Zip -TimeoutSec 60
    try { Apply-Package $Zip $ExpectedHash } finally { Remove-Item -LiteralPath $Zip -Force -ErrorAction SilentlyContinue }
    return $true
  } catch {
    if (-not $Quiet) { [System.Windows.Forms.MessageBox]::Show("Could not check for updates: $($_.Exception.Message)", 'marksm update', 'OK', 'Warning') | Out-Null }
    return $false
  }
}

if ($CheckAndApply) {
  Add-Type -AssemblyName System.Windows.Forms
  [void](Check-AndApply)
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
try {
  try {
    Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:8787/api/health' | Out-Null
    throw 'Close marksm first, then check for updates again.'
  } catch { if ($_.Exception.Message -like 'Close marksm first*') { throw } }

  if (-not $PackagePath) {
    if (Check-AndApply) {
      [System.Windows.Forms.MessageBox]::Show('The latest marksm update is installed. Your reels, settings and downloaded tools are preserved.', 'marksm updated', 'OK', 'Information') | Out-Null
      exit 0
    }
    $Dialog = New-Object System.Windows.Forms.OpenFileDialog
    $Dialog.Title = 'Choose a marksm-windows.zip update'
    $Dialog.Filter = 'marksm Windows release (*.zip)|*.zip'
    $Dialog.CheckFileExists = $true
    $Dialog.Multiselect = $false
    if ($Dialog.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) { exit 0 }
    $PackagePath = $Dialog.FileName
  }
  Apply-Package $PackagePath
  [System.Windows.Forms.MessageBox]::Show('marksm is updated. Start it again to use the new version.', 'marksm updated', 'OK', 'Information') | Out-Null
} catch {
  if ($Temp -and (Test-Path -LiteralPath $Temp)) { Remove-Item -LiteralPath $Temp -Recurse -Force -ErrorAction SilentlyContinue }
  [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'marksm update failed', 'OK', 'Error') | Out-Null
  exit 1
}
