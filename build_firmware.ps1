param([string]$Sdk='C:\ncs\v2.9.3',[string]$Toolchain='C:\ncs\toolchains\b620d30767',[string]$BuildDir=(Join-Path $PSScriptRoot 'build'))
$ErrorActionPreference='Stop'
$spec=Get-Content (Join-Path $Toolchain 'environment.json') -Raw | ConvertFrom-Json
foreach($item in $spec.env_vars) {
    $value=if($item.type -eq 'relative_paths'){($item.values | ForEach-Object {Join-Path $Toolchain $_}) -join ';'}else{$item.value}
    if($item.existing_value_treatment -eq 'prepend_to') {$value+=';'+[Environment]::GetEnvironmentVariable($item.key)}
    [Environment]::SetEnvironmentVariable($item.key,$value,'Process')
}
$env:ZEPHYR_BASE=Join-Path $Sdk 'zephyr'
$env:ZEPHYR_TOOLCHAIN_VARIANT='zephyr'
Push-Location $Sdk
try {
    & (Join-Path $Toolchain 'opt\bin\python.exe') -m west build --no-sysbuild -b xiao_nrf54l15/nrf54l15/cpuapp -d $BuildDir (Join-Path $PSScriptRoot 'firmware') -- -DCONFIG_COMPILER_WARNINGS_AS_ERRORS=y "-DBOARD_ROOT=$PSScriptRoot/firmware"
    if($LASTEXITCODE -ne 0){throw 'Firmware build failed'}
} finally {Pop-Location}
