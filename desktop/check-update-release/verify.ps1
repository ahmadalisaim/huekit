param(
  [Parameter(Mandatory=$true)][ValidatePattern('^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$')][string]$FromVersion,
  [string]$ArtifactDirectory
)
$ErrorActionPreference='Stop'
$root=(Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if ($ArtifactDirectory) {
  $dir=(Resolve-Path -LiteralPath $ArtifactDirectory).Path
} else {
  $dir=Join-Path ([IO.Path]::GetTempPath()) ('huekit-public-release-'+[Guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $dir | Out-Null
}
function Fetch([string]$uri,[string]$out,[long]$maxBytes) {
  & curl.exe --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-filesize $maxBytes --max-time 180 --output $out $uri
  if ($LASTEXITCODE -ne 0) { throw "Download failed: $uri" }
}
$manifest=Join-Path $dir 'latest.json'
if (!$ArtifactDirectory) { Fetch 'https://github.com/ahmadalisaim/huekit/releases/latest/download/latest.json' $manifest 262144 }
$m=Get-Content -LiteralPath $manifest -Raw | ConvertFrom-Json
$v=[string]$m.version
if ($v -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') { throw 'Unexpected release version.' }
$name="HueKit_${v}_x64-setup.exe"; $exe=Join-Path $dir $name
$url="https://github.com/ahmadalisaim/huekit/releases/download/desktop-v$v/$name"
if ([string]$m.platforms.'windows-x86_64'.url -cne $url) { throw 'Unexpected download URL. No artifact fetched.' }
if (!$ArtifactDirectory) { Fetch $url $exe 268435456; Fetch ($url+'.sig') ($exe+'.sig') 65536 }
if (!(Test-Path -LiteralPath ($exe+'.sig') -PathType Leaf)) { throw 'A release .sig file is required.' }
$env:CARGO_TARGET_DIR=Join-Path ([IO.Path]::GetTempPath()) 'huekit-public-release-verifier-target'
& cargo run --quiet --locked --manifest-path (Join-Path $PSScriptRoot 'Cargo.toml') -- (Join-Path $root 'src-tauri/tauri.conf.json') $manifest $exe ($exe+'.sig') $FromVersion
if ($LASTEXITCODE -ne 0) { throw 'Release verification failed.' }
Write-Host "Public verification inputs: $dir"
