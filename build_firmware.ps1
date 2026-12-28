param(
    [string]$Sdk = 'C:\ncs\v2.9.3',
    [string]$Toolchain = 'C:\ncs\toolchains\b620d30767',
    [string]$SigningKey = '',
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'build-candidate')
)
$ErrorActionPreference = 'Stop'
$repository = $PSScriptRoot
$source = Join-Path $repository 'firmware'
$sourceManifest = @(Get-ChildItem -LiteralPath $source -File -Recurse | ForEach-Object {
    [ordered]@{path=$_.FullName.Substring($source.Length + 1).Replace('\','/'); sha256=(Get-FileHash -LiteralPath $_.FullName).Hash}
})
$stage = Join-Path $env:TEMP ('xiao-eeg-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $stage | Out-Null
Copy-Item -LiteralPath $source -Destination (Join-Path $stage 'app') -Recurse
$environment = Get-Content -LiteralPath (Join-Path $Toolchain 'environment.json') -Raw | ConvertFrom-Json
foreach ($entry in $environment.env_vars) {
    $value = if ($entry.type -eq 'relative_paths') {
        ($entry.values | ForEach-Object { Join-Path $Toolchain $_ }) -join [IO.Path]::PathSeparator
    } else { $entry.value }
    if ($entry.existing_value_treatment -eq 'prepend_to') {
        $value += [IO.Path]::PathSeparator + [Environment]::GetEnvironmentVariable($entry.key, 'Process')
    }
    [Environment]::SetEnvironmentVariable($entry.key, $value, 'Process')
}
$env:ZEPHYR_BASE = Join-Path $Sdk 'zephyr'
$env:PYTHONUTF8 = '1'
$env:PYTHONHOME = Join-Path $Toolchain 'opt\bin'
$env:GIT_CONFIG_COUNT = '2'
$env:GIT_CONFIG_KEY_0 = 'safe.directory'
$env:GIT_CONFIG_VALUE_0 = (Join-Path $Sdk 'zephyr').Replace('\','/')
$env:GIT_CONFIG_KEY_1 = 'safe.directory'
$env:GIT_CONFIG_VALUE_1 = (Join-Path $Sdk 'nrf').Replace('\','/')
# The bundled Git predates GIT_CONFIG_COUNT; scope trust to this SDK's repositories.
$sdkRepos = Get-ChildItem -LiteralPath $Sdk -Directory -Filter .git -Recurse -Depth 4 -Force
$env:GIT_CONFIG_PARAMETERS = ($sdkRepos | ForEach-Object { "'safe.directory=$($_.Parent.FullName.Replace('\','/'))'" }) -join ' '
$env:GIT_CONFIG_GLOBAL = Join-Path $stage 'gitconfig'
@('[safe]') + @($sdkRepos | ForEach-Object { "`tdirectory = $($_.Parent.FullName.Replace('\','/'))" }) | Set-Content -LiteralPath $env:GIT_CONFIG_GLOBAL -Encoding ascii
$python = Join-Path $Toolchain 'opt\bin\python.exe'
if (!$SigningKey) {
    $keyDir = Join-Path $repository '.local-keys'
    New-Item -ItemType Directory -Force -Path $keyDir | Out-Null
    $SigningKey = Join-Path $keyDir 'xiao-development.pem'
}
if (!(Test-Path -LiteralPath $SigningKey -PathType Leaf)) {
    throw 'Existing v1.1.0 signing key required; refusing to generate or replace a key.'
}
$SigningKey = (Resolve-Path -LiteralPath $SigningKey).Path
# Verify continuity against the existing published 1.1.0 image before building.
$referenceImage = Join-Path $repository 'docs\firmware\xiao-update.bin'
$referenceHash = '16877BFE1062235AF5AFAB52571342D26F1382933EF2B64A6A5AECD33B1C79D7'
if ((Get-FileHash -LiteralPath $referenceImage).Hash -ne $referenceHash) { throw 'Unexpected v1.1.0 reference image; stop and review.' }
& $python (Join-Path $Sdk 'bootloader\mcuboot\scripts\imgtool.py') verify -k $SigningKey $referenceImage
if ($LASTEXITCODE -ne 0) { throw 'Signing key does not verify the existing v1.1.0 image. Stop.' }
$releasePath = [IO.Path]::GetFullPath((Join-Path $repository 'docs\firmware'))
if ([IO.Path]::GetFullPath($OutputDirectory).TrimEnd('\') -eq $releasePath.TrimEnd('\')) { throw 'Candidate must not overwrite the published release.' }
$build = Join-Path $stage 'build'
$boardRoot = (Join-Path $stage 'app').Replace('\','/')
# Stage the key to avoid SDK command-line handling of spaces/non-ASCII paths.
$stageKey = Join-Path $stage 'signing.pem'
Copy-Item -LiteralPath $SigningKey -Destination $stageKey
Add-Content -LiteralPath (Join-Path $stage 'app\sysbuild.conf') -Value ('SB_CONFIG_BOOT_SIGNATURE_KEY_FILE="' + $stageKey.Replace('\','/') + '"')
Push-Location $Sdk
try {
    & $python -m west build --sysbuild -b xiao_eeg/nrf54l15/cpuapp -s (Join-Path $stage 'app') -d $build -- "-DBOARD_ROOT=$boardRoot" "-DUSER_CACHE_DIR=$boardRoot/.cache" "-Dmcuboot_USER_CACHE_DIR=$boardRoot/.cache" "-Dapp_USER_CACHE_DIR=$boardRoot/.cache"
    if ($LASTEXITCODE -ne 0) { throw "Build failed; diagnostics retained at $stage" }
} finally {
    Pop-Location
    Remove-Item -LiteralPath $stageKey -ErrorAction SilentlyContinue
}
foreach ($entry in $sourceManifest) {
    if ((Get-FileHash -LiteralPath (Join-Path $source $entry.path)).Hash -ne $entry.sha256) { throw "Source changed during build: $($entry.path). Rebuild before publishing." }
}
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$appConfig = Get-Content -LiteralPath (Join-Path $build 'app\zephyr\.config') -Raw
$bootConfig = Get-Content -LiteralPath (Join-Path $build 'mcuboot\zephyr\.config') -Raw
foreach ($symbol in @('CONFIG_MCUMGR', 'CONFIG_MCUMGR_TRANSPORT_BT', 'CONFIG_MCUMGR_GRP_IMG', 'CONFIG_MCUMGR_SMP_COMMAND_STATUS_HOOKS', 'CONFIG_UART_INTERRUPT_DRIVEN')) {
    if ($appConfig -notmatch "(?m)^$symbol=y`r?$") { throw "Required application feature missing: $symbol" }
}
foreach ($symbol in @('CONFIG_BOOT_SIGNATURE_TYPE_ECDSA_P256', 'CONFIG_BOOT_VALIDATE_SLOT0', 'CONFIG_BOOT_SWAP_USING_MOVE', 'CONFIG_FPROTECT')) {
    if ($bootConfig -notmatch "(?m)^$symbol=y`r?$") { throw "Required bootloader feature missing: $symbol" }
}
& $python (Join-Path $Sdk 'bootloader\mcuboot\scripts\imgtool.py') verify -k $SigningKey (Join-Path $build 'app\zephyr\zephyr.signed.bin')
if ($LASTEXITCODE -ne 0) { throw 'Signed image verification failed.' }
Copy-Item -LiteralPath (Join-Path $build 'merged.hex') -Destination (Join-Path $OutputDirectory 'xiao-initial.hex')
Copy-Item -LiteralPath (Join-Path $build 'app\zephyr\zephyr.signed.bin') -Destination (Join-Path $OutputDirectory 'xiao-update.bin')
[ordered]@{
    board = 'xiao_eeg/nrf54l15/cpuapp'
    sdk = (Split-Path $Sdk -Leaf)
    version = (Get-Content (Join-Path $source 'VERSION') -Raw)
    build_utc = [DateTime]::UtcNow.ToString('o')
    initial = 'xiao-initial.hex'
    dfu = 'xiao-update.bin'
    dfu_sha256 = (Get-FileHash (Join-Path $OutputDirectory 'xiao-update.bin')).Hash
    initial_sha256 = (Get-FileHash (Join-Path $OutputDirectory 'xiao-initial.hex')).Hash
    sources = $sourceManifest
    validation = 'Compiled only; hardware acquisition and DFU not yet verified.'
} | ConvertTo-Json -Depth 5 | Set-Content (Join-Path $OutputDirectory 'manifest.json') -Encoding utf8
Write-Output "Output: $OutputDirectory"
Write-Output "Build: $build"
