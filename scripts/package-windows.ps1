$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
Import-Module "$PSHOME\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $PSScriptRoot
$node = @(Get-Command node.exe -CommandType Application)[0].Source
$version = & $node -p 'process.versions.node'
if ((& $node -p 'process.arch') -ne 'x64' -or [version]$version -lt [version]'22.13.0') {
    throw 'Use Node.js 22.13+ for Windows x64.'
}
$signature = Get-AuthenticodeSignature -FilePath $node
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=OpenJS Foundation,') {
    throw 'Expected a signed OpenJS Foundation Node.js binary.'
}

$dist = Join-Path $root 'dist'
[void][IO.Directory]::CreateDirectory($dist)
$output = Join-Path $dist 'Vynk-Windows-x64.zip'
$temporary = Join-Path $dist ([IO.Path]::GetRandomFileName())
$license = [IO.Path]::GetTempFileName()
function Add-VynkFile([string]$source, [string]$destination) {
    [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $source, "Vynk/$destination")
}

try {
    # Only a text notice is downloaded. The executable is the local signed runtime.
    & "$env:SystemRoot\System32\curl.exe" -fsSL --max-time 45 --retry 2 "https://raw.githubusercontent.com/nodejs/node/v$version/LICENSE" -o $license
    if ($LASTEXITCODE -ne 0 -or !(Select-String -LiteralPath $license -SimpleMatch 'Node.js' -Quiet)) {
        throw "Could not obtain the license for Node.js $version."
    }
    $zip = [IO.Compression.ZipFile]::Open($temporary, 'Create')
    try {
        Add-VynkFile $node 'runtime/node.exe'
        Add-VynkFile $license 'runtime/LICENSE.txt'
        foreach ($file in 'Vynk.bat','Stop.bat','vynk.cmd','OKU.txt') {
            Add-VynkFile (Join-Path $PSScriptRoot "windows/$file") $file
        }
        foreach ($file in 'README.md','LICENSE','NOTICE','SECURITY.md') {
            Add-VynkFile (Join-Path $root $file) $file
        }
        $public = Get-Content -LiteralPath (Join-Path $root 'web-files.json') -Raw | ConvertFrom-Json
        $runtime = @('package.json','server.js','vynk.js','mcp-server.js','node-security.js','web-files.json')
        foreach ($file in ($runtime + $public)) {
            Add-VynkFile (Join-Path $root $file) "app/$file"
        }
        foreach ($family in 'geist','instrumentserif','inter','jetbrainsmono','plusjakartasans','spacegrotesk') {
            Add-VynkFile (Join-Path $root "fonts/licenses/$family.txt") "licenses/$family.txt"
        }
    } finally {
        $zip.Dispose()
    }
    Move-Item -LiteralPath $temporary -Destination $output -Force
    Write-Output "Created $output with Node.js $version"
} finally {
    Remove-Item -LiteralPath $temporary,$license -Force -ErrorAction SilentlyContinue
}
