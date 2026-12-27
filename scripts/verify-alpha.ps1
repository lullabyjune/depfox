param([string]$Destination = '.depfox')

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$dest = New-Item -ItemType Directory -Force -Path $Destination
pnpm --filter depfox pack --pack-destination $dest.FullName
$version = (Get-Content packages/cli/package.json -Raw | ConvertFrom-Json).version
$archive = Join-Path $dest.FullName "depfox-$version.tgz"
Get-FileHash -LiteralPath $archive -Algorithm SHA256 | Format-List
$install = Join-Path $env:TEMP ('depfox-install-' + [guid]::NewGuid())
Write-Output $install
npm.cmd install --prefix $install --offline --ignore-scripts --no-audit --no-fund $archive
node scripts/verify-package.mjs $install
$previous = $env:DEPFOX_CLI
try {
    $env:DEPFOX_CLI = Join-Path $install 'node_modules/depfox/dist/depfox.js'
    pnpm test:integration
    pnpm test:coverage
    pnpm test:corpus
    pnpm test:enterprise
    pnpm realworld
} finally {
    $env:DEPFOX_CLI = $previous
}
