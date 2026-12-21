param([string]$ReviewDirectory = '')
$ErrorActionPreference = 'Stop'
$Root = Split-Path $PSScriptRoot -Parent
$Version = (Get-Content (Join-Path $Root 'package.json') -Raw | ConvertFrom-Json).version
$Review = Join-Path $Root "release\approval-review\v$Version"
if ($ReviewDirectory) { $Review = [IO.Path]::GetFullPath($ReviewDirectory) }
$Zip = Join-Path $Review 'marksm-windows.zip'
$Output = Join-Path $Review 'MarkadeHub-Marksm-Setup.exe'
$Icon = Join-Path $Root 'packaging\icons\marksm-update.ico'
$Compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $Compiler)) { $Compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if (-not (Test-Path -LiteralPath $Compiler)) { throw 'The Windows .NET Framework compiler is not available.' }
if (-not (Test-Path -LiteralPath $Zip)) {
  New-Item -ItemType Directory -Path $Review -Force | Out-Null
  $env:MARKSM_PACKAGE_OUTPUT = $Zip
  & node (Join-Path $Root 'scripts\package-windows.js')
  if ($LASTEXITCODE -ne 0) { throw 'Windows ZIP packaging failed.' }
}

$Response = Join-Path $env:TEMP 'marksm-installer.rsp'
$Lines = @(
  '/nologo', '/target:winexe', '/optimize+', "/out:`"$Output`"",
  "/win32icon:`"$Icon`"",
  '/reference:System.Windows.Forms.dll', '/reference:System.IO.Compression.dll',
  '/reference:System.IO.Compression.FileSystem.dll',
  "/resource:`"$Zip`",Marksm.package.zip",
  "`"$(Join-Path $PSScriptRoot 'windows-installer.cs')`""
)
Set-Content -LiteralPath $Response -Value $Lines -Encoding Ascii
try {
  & $Compiler "@$Response"
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $Output)) { throw 'The MarkadeHub single-file installer could not be compiled.' }
} finally {
  Remove-Item -LiteralPath $Response -Force -ErrorAction SilentlyContinue
}
Write-Output "Created $Output"
