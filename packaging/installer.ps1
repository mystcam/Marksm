$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms

$Source = $PSScriptRoot
$Install = Join-Path $env:LOCALAPPDATA 'Programs\marksm'
if (-not (Test-Path (Join-Path $Source 'app\server\index.js')) -or -not (Test-Path (Join-Path $Source 'app\dist\index.html'))) {
  [System.Windows.Forms.MessageBox]::Show('Extract the marksm ZIP first, then run Install marksm.cmd from the extracted folder.', 'marksm install', 'OK', 'Error') | Out-Null
  exit 1
}

try {
  New-Item -ItemType Directory -Path $Install -Force | Out-Null
  # Overlay the app and keep downloaded engines, saved reels and settings on later installs.
  $ExistingUpdateConfig = Join-Path $Install 'app\update.json'
  $SavedUpdateConfig = if (Test-Path -LiteralPath $ExistingUpdateConfig) { Get-Content -LiteralPath $ExistingUpdateConfig -Raw } else { $null }
  Copy-Item -Path (Join-Path $Source '*') -Destination $Install -Recurse -Force
  if ($SavedUpdateConfig) { Set-Content -LiteralPath $ExistingUpdateConfig -Value $SavedUpdateConfig -Encoding UTF8 }

  $Desktop = [Environment]::GetFolderPath('Desktop')
  $StartMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\marksm'
  New-Item -ItemType Directory -Path $StartMenu -Force | Out-Null
  $Shell = New-Object -ComObject WScript.Shell
  foreach ($ShortcutPath in @((Join-Path $Desktop 'marksm.lnk'), (Join-Path $StartMenu 'marksm.lnk'))) {
    $Shortcut = $Shell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = Join-Path $Install 'Start marksm.cmd'
    $Shortcut.WorkingDirectory = $Install
    $Shortcut.Description = 'Start marksm video clip maker'
    $Shortcut.Save()
  }
  foreach ($ShortcutPath in @((Join-Path $Desktop 'Update marksm.lnk'), (Join-Path $StartMenu 'Update marksm.lnk'))) {
    $Shortcut = $Shell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = Join-Path $Install 'Update marksm.cmd'
    $Shortcut.WorkingDirectory = $Install
    $Shortcut.Description = 'Update marksm while keeping your videos and settings'
    $Shortcut.Save()
  }

  $Answer = [System.Windows.Forms.MessageBox]::Show("Installed to $Install`n`nShortcuts are on your desktop and in the Start menu. Start marksm now?", 'marksm installed', 'YesNo', 'Information')
  if ($Answer -eq [System.Windows.Forms.DialogResult]::Yes) {
    Start-Process -FilePath (Join-Path $Install 'Start marksm.cmd') -WorkingDirectory $Install
  }
} catch {
  [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'marksm install failed', 'OK', 'Error') | Out-Null
  exit 1
}
