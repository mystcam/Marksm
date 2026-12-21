@echo off
setlocal
title MarkadeHub - Marksm setup
set "MARKSM_BOOTSTRAP=%~f0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$t = [IO.File]::ReadAllText($env:MARKSM_BOOTSTRAP); $m = '#--MARKSM-' + 'POWERSHELL--'; $i = $t.IndexOf($m); if ($i -lt 0) { exit 1 }; & ([scriptblock]::Create($t.Substring($i + $m.Length)))"
set "MARKSM_EXIT=%errorlevel%"
endlocal & exit /b %MARKSM_EXIT%
exit /b
#--MARKSM-POWERSHELL--
Add-Type -AssemblyName System.Windows.Forms
$ErrorActionPreference = 'Stop'
$repo = 'mystcam/Marksm'
$releaseTag = 'Marksm-Release'
$install = Join-Path $env:LOCALAPPDATA 'Programs\marksm'
$app = Join-Path $install 'app'
$versionFile = Join-Path $app 'version.json'
$temp = Join-Path $env:TEMP ('markadehub-marksm-' + [guid]::NewGuid().ToString('N'))
$started = $false

function Show-Info($Text, $Kind = 'Information') {
  [System.Windows.Forms.MessageBox]::Show($Text, 'MarkadeHub · Marksm', 'OK', $Kind) | Out-Null
}

try {
  try {
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/tags/$releaseTag" -Headers @{ 'User-Agent' = 'MarkadeHub-Marksm' ; Accept = 'application/vnd.github+json' } -TimeoutSec 12
  } catch {
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    if ($status -eq 404) {
      throw "GitHub could not find the public release $repo/$releaseTag (404)."
    }
    throw "GitHub release check failed: $($_.Exception.Message)"
  }
  $remoteVersion = [string]$release.tag_name
  $asset = $release.assets | Where-Object { $_.name -eq 'marksm-windows.zip' } | Select-Object -First 1
  if (-not $asset -or $asset.digest -notmatch '^sha256:([a-fA-F0-9]{64})$') { throw 'The selected GitHub release needs a SHA-256 verified marksm-windows.zip asset.' }
  $releaseStatePath = Join-Path $app 'release-state.json'
  $installedDigest = ''
  if (Test-Path -LiteralPath $releaseStatePath) {
    try { $installedDigest = [string](Get-Content -LiteralPath $releaseStatePath -Raw | ConvertFrom-Json).digest } catch { }
  }
  $localVersion = '0.0.0'
  if (Test-Path -LiteralPath $versionFile) {
    try { $localVersion = [string](Get-Content -LiteralPath $versionFile -Raw | ConvertFrom-Json).version } catch { }
  }
  $needsInstall = -not (Test-Path -LiteralPath (Join-Path $app 'server\index.js')) -or ($installedDigest -ine [string]$asset.digest)

  if ($needsInstall) {
    $expected = ([string]$asset.digest).Substring(7)
    if ($localVersion -eq '0.0.0') {
      $choice = [System.Windows.Forms.MessageBox]::Show("Install Marksm $remoteVersion from MarkadeHub? The app and its tools will download from GitHub.", 'Install MarkadeHub · Marksm', 'YesNo', 'Information')
    } else {
      $choice = [System.Windows.Forms.MessageBox]::Show("Marksm $remoteVersion is available (you have $localVersion). Update now, then open the browser app? Your reels and tools will be kept.", 'MarkadeHub · Marksm update', 'YesNo', 'Information')
    }
    if ($choice -ne [System.Windows.Forms.DialogResult]::Yes) {
      if ($localVersion -eq '0.0.0') { exit 0 }
    } else {
      New-Item -ItemType Directory -Path $temp -Force | Out-Null
      $zip = Join-Path $temp 'marksm-windows.zip'
      Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -TimeoutSec 180
      $actual = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
      if ($actual -ine $expected) { throw 'The downloaded app did not pass GitHub SHA-256 verification.' }
      $unpack = Join-Path $temp 'unpacked'
      Expand-Archive -LiteralPath $zip -DestinationPath $unpack
      $package = Join-Path $unpack 'marksm'
      if (-not (Test-Path (Join-Path $package 'app\server\index.js')) -or -not (Test-Path (Join-Path $package 'Marksm.cmd'))) { throw 'The downloaded ZIP is not a complete Marksm release.' }
      try {
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:8787/api/health' | Out-Null
        Show-Info 'Close the current Marksm window before applying an update. I am opening the version already running.' 'Warning'
        Start-Process 'http://127.0.0.1:8787'
        exit 0
      } catch { }
      $oldConfigPath = Join-Path $app 'update.json'
      $oldConfig = if (Test-Path -LiteralPath $oldConfigPath) { Get-Content -LiteralPath $oldConfigPath -Raw } else { $null }
      New-Item -ItemType Directory -Path $install -Force | Out-Null
      Copy-Item -Path (Join-Path $package '*') -Destination $install -Recurse -Force
      if ($oldConfig) { Set-Content -LiteralPath $oldConfigPath -Value $oldConfig -Encoding UTF8 }
      @{ tag = $releaseTag; digest = [string]$asset.digest } | ConvertTo-Json | Set-Content -LiteralPath $releaseStatePath -Encoding UTF8
      $desktop = [Environment]::GetFolderPath('Desktop')
      $startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\MarkadeHub'
      New-Item -ItemType Directory -Path $startMenu -Force | Out-Null
      $shell = New-Object -ComObject WScript.Shell
      foreach ($shortcutPath in @((Join-Path $desktop 'Marksm.lnk'), (Join-Path $startMenu 'Marksm.lnk'))) {
        $shortcut = $shell.CreateShortcut($shortcutPath)
        $shortcut.TargetPath = Join-Path $install 'Marksm.cmd'
        $shortcut.WorkingDirectory = $install
        $shortcut.Description = 'MarkadeHub Marksm - check GitHub updates and open the video editor'
        $icon = Join-Path $app 'assets\marksm-update.ico'
        if (Test-Path -LiteralPath $icon) { $shortcut.IconLocation = "$icon,0" }
        $shortcut.Save()
      }
      Remove-Item -LiteralPath (Join-Path $desktop 'Update marksm.lnk'),(Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\marksm\Update marksm.lnk') -Force -ErrorAction SilentlyContinue
    }
  }

  if (Test-Path -LiteralPath (Join-Path $app 'launcher.ps1')) {
    $launcher = Join-Path $app 'launcher.ps1'
    $arguments = '-NoLogo -NoProfile -ExecutionPolicy Bypass -File "' + $launcher + '"'
    Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -WorkingDirectory $app
    $started = $true
  } else {
    throw 'Marksm did not install. Run this file again after the first Windows setup.'
  }
} catch {
  Show-Info ("Could not start Marksm: " + $_.Exception.Message) 'Error'
  if (Test-Path -LiteralPath (Join-Path $app 'launcher.ps1')) {
    $launcher = Join-Path $app 'launcher.ps1'
    $arguments = '-NoLogo -NoProfile -ExecutionPolicy Bypass -File "' + $launcher + '"'
    Start-Process -FilePath 'powershell.exe' -ArgumentList $arguments -WorkingDirectory $app
  }
} finally {
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
}
