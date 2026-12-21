param(
  [string]$PackagePath = '',
  [switch]$CheckAndApply,
  [switch]$Quiet
)

$ErrorActionPreference = 'Stop'
$App = $PSScriptRoot
$ConfigPath = Join-Path $App 'update.json'
$VersionPath = Join-Path $App 'version.json'

function Refresh-Shortcuts {
  $Root = Split-Path $App -Parent
  $InstalledRoot = Join-Path $env:LOCALAPPDATA 'Programs\marksm'
  if ([IO.Path]::GetFullPath($Root).TrimEnd('\') -ine [IO.Path]::GetFullPath($InstalledRoot).TrimEnd('\')) { return }
  $Start = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\marksm'
  $Desktop = [Environment]::GetFolderPath('Desktop')
  $Shell = New-Object -ComObject WScript.Shell
  foreach ($entry in @(
    @{ Path = (Join-Path $Desktop 'marksm.lnk'); Target = (Join-Path $Root 'Start marksm.cmd'); Icon = (Join-Path $App 'assets\marksm.ico'); Description = 'Start marksm video clip maker' },
    @{ Path = (Join-Path $Start 'marksm.lnk'); Target = (Join-Path $Root 'Start marksm.cmd'); Icon = (Join-Path $App 'assets\marksm.ico'); Description = 'Start marksm video clip maker' },
    @{ Path = (Join-Path $Desktop 'Update marksm.lnk'); Target = (Join-Path $Root 'Update marksm.cmd'); Icon = (Join-Path $App 'assets\marksm-update.ico'); Description = 'Check GitHub for marksm updates' },
    @{ Path = (Join-Path $Start 'Update marksm.lnk'); Target = (Join-Path $Root 'Update marksm.cmd'); Icon = (Join-Path $App 'assets\marksm-update.ico'); Description = 'Check GitHub for marksm updates' }
  )) {
    if (-not (Test-Path -LiteralPath $entry.Target)) { continue }
    $Shortcut = $Shell.CreateShortcut($entry.Path)
    $Shortcut.TargetPath = $entry.Target
    $Shortcut.WorkingDirectory = $Root
    $Shortcut.Description = $entry.Description
    if (Test-Path -LiteralPath $entry.Icon) { $Shortcut.IconLocation = "$($entry.Icon),0" }
    $Shortcut.Save()
  }
}

function Get-LatestRelease {
  if (-not (Test-Path -LiteralPath $ConfigPath)) { return $null }
  $Config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
  if (-not $Config.githubRepo -or $Config.githubRepo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { return $null }
  $Tag = if ($Config.releaseTag) { [Uri]::EscapeDataString([string]$Config.releaseTag) } else { '' }
  $Api = if ($Tag) { "https://api.github.com/repos/$($Config.githubRepo)/releases/tags/$Tag" } else { "https://api.github.com/repos/$($Config.githubRepo)/releases/latest" }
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
  $Work = Join-Path $env:TEMP ("marksm-update-" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $Work | Out-Null
  try {
    Expand-Archive -LiteralPath $Zip -DestinationPath $Work
    $Package = Join-Path $Work 'marksm\app'
    if (-not (Test-Path (Join-Path $Package 'server\index.js')) -or -not (Test-Path (Join-Path $Package 'dist\index.html')) -or -not (Test-Path (Join-Path $Package 'version.json'))) {
      throw 'That ZIP is not a valid marksm Windows release.'
    }
    # Preserve this installation's configured release source when updating an existing install.
    $SavedUpdateConfig = if (Test-Path -LiteralPath $ConfigPath) { Get-Content -LiteralPath $ConfigPath -Raw } else { $null }
    Copy-Item -Path (Join-Path $Package '*') -Destination $App -Recurse -Force
    if ($SavedUpdateConfig) { Set-Content -LiteralPath $ConfigPath -Value $SavedUpdateConfig -Encoding UTF8 }
    Refresh-Shortcuts
  } finally {
    if (Test-Path -LiteralPath $Work) { Remove-Item -LiteralPath $Work -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

function Check-AndApply {
  try {
    $Release = Get-LatestRelease
    if (-not $Release) { return $false }
    $Config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json
    if ($Config.releaseTag) {
      $Asset = $Release.assets | Where-Object { $_.name -eq 'marksm-windows.zip' } | Select-Object -First 1
      if (-not $Asset -or $Asset.digest -notmatch '^sha256:([a-fA-F0-9]{64})$') { return $false }
      $StatePath = Join-Path $App 'release-state.json'
      $State = if (Test-Path -LiteralPath $StatePath) { Get-Content -LiteralPath $StatePath -Raw | ConvertFrom-Json } else { $null }
      if ($State -and $State.digest -eq $Asset.digest) { return $false }
      $ExpectedHash = $Matches[1]
    } else {
    $RemoteVersion = ([string]$Release.tag_name).TrimStart('v')
    if ($RemoteVersion -notmatch '^\d+\.\d+\.\d+$') { return $false }
    $Local = if (Test-Path -LiteralPath $VersionPath) { Get-Content -LiteralPath $VersionPath -Raw | ConvertFrom-Json } else { @{ version = '0.0.0' } }
    if ([version]$RemoteVersion -le [version]$Local.version) { return $false }
    $Asset = $Release.assets | Where-Object { $_.name -eq 'marksm-windows.zip' } | Select-Object -First 1
    if (-not $Asset -or $Asset.digest -notmatch '^sha256:([a-fA-F0-9]{64})$') { return $false }
    $ExpectedHash = $Matches[1]
    }
    $Zip = Join-Path $env:TEMP ("marksm-release-" + [guid]::NewGuid().ToString('N') + '.zip')
    Invoke-WebRequest -Uri $Asset.browser_download_url -OutFile $Zip -TimeoutSec 60
    try {
      Apply-Package $Zip $ExpectedHash
      if ($Config.releaseTag) { @{ tag = [string]$Release.tag_name; digest = [string]$Asset.digest } | ConvertTo-Json | Set-Content -LiteralPath $StatePath -Encoding UTF8 }
    } finally { Remove-Item -LiteralPath $Zip -Force -ErrorAction SilentlyContinue }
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
  [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'marksm update failed', 'OK', 'Error') | Out-Null
  exit 1
}
