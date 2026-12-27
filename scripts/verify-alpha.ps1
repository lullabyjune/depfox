param([string]$Destination = '.depfox')

$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$dest = New-Item -ItemType Directory -Force -Path $Destination
$temp = [System.IO.Path]::GetTempPath()
$stage = Join-Path $temp ('depfox-stage-' + [guid]::NewGuid())
node scripts/stage-package.mjs $stage
npm pack $stage --pack-destination $dest.FullName --offline --ignore-scripts
$version = (Get-Content packages/cli/package.json -Raw | ConvertFrom-Json).version
$archive = Join-Path $dest.FullName "depfox-$version.tgz"
Get-FileHash -LiteralPath $archive -Algorithm SHA256 | Format-List
$install = Join-Path $temp ('depfox-install-' + [guid]::NewGuid())
Write-Output $install
npm install --prefix $install --offline --ignore-scripts --no-audit --no-fund $archive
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
