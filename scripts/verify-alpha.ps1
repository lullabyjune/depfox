param([string]$Destination = '.depfox')

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$dest = New-Item -ItemType Directory -Force -Path $Destination
$temp = [System.IO.Path]::GetTempPath()
$stage = Join-Path $temp ('depfox-stage-' + [guid]::NewGuid())
node scripts/stage-package.mjs $stage
# Scoped packages use different names for the tarball, install path and executable.
$packed = npm pack $stage --pack-destination $dest.FullName --offline --ignore-scripts --json | ConvertFrom-Json
$manifest = Get-Content packages/cli/package.json -Raw | ConvertFrom-Json
if ($packed.name -ne $manifest.name -or $packed.version -ne $manifest.version) {
    throw 'The npm archive does not match the CLI package manifest'
}
$archive = Join-Path $dest.FullName $packed.filename
Get-FileHash -LiteralPath $archive -Algorithm SHA256 | Format-List
$install = Join-Path $temp ('depfox-install-' + [guid]::NewGuid())
Write-Output $install
npm install --prefix $install --offline --ignore-scripts --no-audit --no-fund $archive
node scripts/verify-package.mjs $install
$previous = $env:DEPFOX_CLI
try {
    $env:DEPFOX_CLI = Join-Path $install 'node_modules' $manifest.name $manifest.bin.depfox
    pnpm test:m15
    pnpm test:browser
    pnpm test:integration
    pnpm test:coverage
    pnpm test:corpus
    pnpm test:enterprise
    pnpm realworld
} finally {
    $env:DEPFOX_CLI = $previous
}
