# Reads text aloud with a Windows voice into a WAV file, and writes when each word is spoken as JSON.
# The text comes from a file, so nothing in it is ever run as a command.
param(
  [Parameter(Mandatory = $true)][string]$TextFile,
  [Parameter(Mandatory = $true)][string]$Out,
  [Parameter(Mandatory = $true)][string]$Timings,
  [string]$Voice = '',
  [int]$Rate = 0
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$text = [IO.File]::ReadAllText($TextFile, [Text.Encoding]::UTF8)
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  if ($Voice) { $synth.SelectVoice($Voice) }
  $synth.Rate = [Math]::Max(-10, [Math]::Min(10, $Rate))
  $words = New-Object System.Collections.Generic.List[object]
  $synth.add_SpeakProgress({
    param($sender, $e)
    $words.Add([pscustomobject]@{ text = $e.Text; start = $e.AudioPosition.TotalSeconds; at = $e.CharacterPosition })
  })
  $synth.SetOutputToWaveFile($Out)
  $synth.Speak($text)
  $synth.SetOutputToNull()
  $words | ConvertTo-Json -Compress | Set-Content -Path $Timings -Encoding UTF8
} finally {
  $synth.Dispose()
}
