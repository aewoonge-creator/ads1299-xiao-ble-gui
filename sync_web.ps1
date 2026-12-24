$ErrorActionPreference='Stop'
$repo=$PSScriptRoot
$output=Join-Path $repo 'docs/firmware'
$manifest=Get-Content -LiteralPath (Join-Path $output 'manifest.json') -Raw | ConvertFrom-Json
foreach($item in $manifest.sources){
    $file=Join-Path (Join-Path $repo 'firmware') $item.path
    if((Get-FileHash -LiteralPath $file).Hash -ne $item.sha256){throw "Rebuild firmware first: $($item.path) differs from manifest"}
}
if((Get-FileHash -LiteralPath (Join-Path $output $manifest.initial)).Hash -ne $manifest.initial_sha256){throw 'Initial HEX hash mismatch'}
if((Get-FileHash -LiteralPath (Join-Path $output $manifest.dfu)).Hash -ne $manifest.dfu_sha256){throw 'DFU BIN hash mismatch'}
Copy-Item -Path (Join-Path $repo 'web/*') -Destination (Join-Path $repo 'docs') -Recurse -Force
foreach($file in @('SETUP.md','FEATURES.md','VALIDATION.md')){Copy-Item -LiteralPath (Join-Path $repo $file) -Destination (Join-Path $repo 'docs')}
# Retain old download URLs, but always serve the current complete MCUboot image.
Copy-Item -LiteralPath (Join-Path $output 'xiao-initial.hex') -Destination (Join-Path $output 'ads1299-xiao-nrf54l15.hex')
Copy-Item -LiteralPath (Join-Path $output 'xiao-initial.hex') -Destination (Join-Path $repo 'bin/ads1299-xiao-nrf54l15.hex')
Write-Output 'Verified firmware/source hashes; synchronized web and Pages assets.'
