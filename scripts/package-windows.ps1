param([switch]$SkipBuild)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $projectRoot
try {
    if (-not $SkipBuild) {
        & pnpm icons
        if ($LASTEXITCODE -ne 0) { throw 'Icon generation failed.' }
        & pnpm tauri build --bundles nsis
        if ($LASTEXITCODE -ne 0) { throw 'Release build failed.' }
        & pnpm tauri build --debug --no-bundle
        if ($LASTEXITCODE -ne 0) { throw 'Debug build failed.' }
    }

    $outputRoot = Join-Path $projectRoot 'output'
    $releaseDir = Join-Path $outputRoot 'Termvale-Windows-x64'
    $debugDir = Join-Path $outputRoot 'Termvale-Debug'
    New-Item -ItemType Directory -Path $releaseDir, $debugDir -Force | Out-Null
    $releaseFiles = @((Join-Path $releaseDir 'Termvale.exe'))
    foreach ($entry in @(@('release', $releaseDir), @('debug', $debugDir))) {
        $sourceDir = Join-Path $projectRoot ('target/' + $entry[0])
        Copy-Item -LiteralPath (Join-Path $sourceDir 'Termvale.exe') -Destination $entry[1] -Force
        $webview2Loader = Join-Path $sourceDir 'WebView2Loader.dll'
        if (Test-Path -LiteralPath $webview2Loader) {
            Copy-Item -LiteralPath $webview2Loader -Destination $entry[1] -Force
            if ($entry[0] -eq 'release') {
                $releaseFiles += Join-Path $releaseDir 'WebView2Loader.dll'
            }
        }
    }
    $installer = Get-ChildItem -LiteralPath (Join-Path $projectRoot 'target/release/bundle/nsis') -Filter 'Termvale*_x64-setup.exe' |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $installer) { throw 'Termvale NSIS installer was not generated.' }
    Copy-Item -LiteralPath $installer.FullName -Destination (Join-Path $outputRoot 'Termvale-Windows-x64-Setup.exe') -Force
    Compress-Archive -LiteralPath $releaseFiles -DestinationPath (Join-Path $outputRoot 'Termvale-Windows-x64.zip') -Force
    Get-Item -LiteralPath (Join-Path $releaseDir 'Termvale.exe'), (Join-Path $debugDir 'Termvale.exe'), (Join-Path $outputRoot 'Termvale-Windows-x64-Setup.exe'), (Join-Path $outputRoot 'Termvale-Windows-x64.zip') |
        Select-Object FullName, Length, LastWriteTime
} finally {
    Pop-Location
}
