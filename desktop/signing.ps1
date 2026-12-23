#requires -Version 7.2
[CmdletBinding()]
param([ValidateSet('Init','Check','Sign','Build')][string]$Action='Check',[string]$Artifact)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
if(!$IsWindows){throw 'Use PowerShell 7 on the Windows release workstation.'}
$repo=Split-Path $PSScriptRoot -Parent
$vault=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'HueKitUpdaterSigning'
$key=Join-Path $vault 'huekit-updater.key'
$pub=$key+'.pub'
$dp=Join-Path $vault 'password.dpapi'
$who=[Security.Principal.WindowsIdentity]::GetCurrent().User
$system=[Security.Principal.SecurityIdentifier]::new('S-1-5-18')
$cfg=Get-Content -LiteralPath (Join-Path $repo 'src-tauri/tauri.conf.json') -Raw | ConvertFrom-Json -AsHashtable
function Assert-VaultAcl([string]$path){
 $item=Get-Item -Force -LiteralPath $path
 if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Refusing a linked signing file or directory.'}
 $acl=Get-Acl -LiteralPath $path
 if($acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $who.Value){throw 'Signing storage owner is not the current Windows user.'}
 if($item.PSIsContainer -and !$acl.AreAccessRulesProtected){throw 'Signing directory must disable inherited access.'}
 $rules=@($acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
 foreach($r in $rules){if($r.IdentityReference.Value -notin @($who.Value,$system.Value) -or $r.AccessControlType -ne 'Allow'){throw 'Unexpected signing storage access. Review ACLs before continuing.'}}
 foreach($id in @($who.Value,$system.Value)){if(-not ($rules|Where-Object {$_.IdentityReference.Value -eq $id -and ($_.FileSystemRights -band [Security.AccessControl.FileSystemRights]::FullControl) -eq [Security.AccessControl.FileSystemRights]::FullControl})){throw 'Missing signer or SYSTEM access.'}}
}
function Assert-Stored{
 foreach($p in @($vault,$key,$pub,$dp)){Assert-VaultAcl $p}
 if((Get-Item -LiteralPath $key).Length -lt 64 -or (Get-Item -LiteralPath $dp).Length -lt 32){throw 'Signing key or DPAPI file incomplete. Never regenerate over existing storage.'}
}
# Secrets go to the installed official CLI Node binding via a private stdin pipe.
# No password in process argv/environment. Capture and discard all signer output.
function Invoke-Signer([string]$kind,[string]$pass,[string]$file='',[string]$version=''){
 $code=@"
const fs=require('node:fs');const a=JSON.parse(fs.readFileSync(0,'utf8'));const cli=require('@tauri-apps/cli');cli.run(a.kind==='generate'?['signer','generate','--ci','-w',a.key,'-p',a.pass]:['signer','sign','-f',a.key,'-p',a.pass,'--app-version',a.version,a.file],'huekit signer').then(v=>{if(v===false)process.exitCode=1}).catch(()=>{process.exitCode=1});
"@
 $si=[Diagnostics.ProcessStartInfo]::new();$si.FileName=@(Get-Command node.exe -CommandType Application)[0].Source;$si.WorkingDirectory=$repo
 $si.UseShellExecute=$false;$si.CreateNoWindow=$true
 foreach($x in @('NODE_OPTIONS','NAPI_RS_NATIVE_LIBRARY_PATH','TAURI_SIGNING_PRIVATE_KEY','TAURI_SIGNING_PRIVATE_KEY_PATH','TAURI_SIGNING_PRIVATE_KEY_PASSWORD')){$null=$si.Environment.Remove($x)}
 $si.ArgumentList.Add('-e');$si.ArgumentList.Add($code)
 $si.RedirectStandardInput=$true;$si.RedirectStandardOutput=$true;$si.RedirectStandardError=$true
 $proc=[Diagnostics.Process]::Start($si)
 try{
 $out=$proc.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null);$err=$proc.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
 $proc.StandardInput.Write((@{kind=$kind;key=$key;pass=$pass;file=$file;version=$version}|ConvertTo-Json -Compress));$proc.StandardInput.Close()
 $proc.WaitForExit();$null=$out.GetAwaiter().GetResult();$null=$err.GetAwaiter().GetResult()
 if($proc.ExitCode -ne 0){throw 'Tauri signing operation failed. Private output intentionally withheld.'}
 }finally{$proc.Dispose()}
}
if($Action -eq 'Init'){
 if(Test-Path -LiteralPath $vault){
  Assert-VaultAcl $vault
  # The only resumable state is a protected password written before key generation began.
  if((Test-Path -LiteralPath $dp) -and !(Test-Path -LiteralPath $key) -and !(Test-Path -LiteralPath $pub) -and @(Get-ChildItem -LiteralPath $vault -Force).Count -eq 1){
   if($cfg['plugins'] -and $cfg.plugins['updater'] -and $cfg.plugins.updater['pubkey'] -and $cfg.plugins.updater.pubkey -cne 'PENDING_PUBLIC_KEY'){throw 'Existing app key is pinned: recover it instead.'}
   Assert-VaultAcl $dp
   $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($dp),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
   try{Invoke-Signer 'generate' ([Convert]::ToBase64String($raw))}finally{[Array]::Clear($raw,0,$raw.Length)}
  }
  Assert-Stored;Write-Output "Signing identity is initialized. Public verification key: $pub";return
 }
 if ($cfg['plugins'] -and $cfg.plugins['updater'] -and $cfg.plugins.updater['pubkey'] -and $cfg.plugins.updater.pubkey -cne 'PENDING_PUBLIC_KEY'){throw 'A public key is already pinned. Recover or locate its existing private key instead of generating another.'}
 foreach($n in @('TAURI_SIGNING_PRIVATE_KEY','TAURI_SIGNING_PRIVATE_KEY_PATH','TAURI_SIGNING_PRIVATE_KEY_PASSWORD')){if([Environment]::GetEnvironmentVariable($n)){throw 'Existing updater signing environment detected; confirm custody before initializing.'}}
 $legacy=Join-Path $HOME '.tauri';if((Test-Path -LiteralPath $legacy) -and (Get-ChildItem -LiteralPath $legacy -File -Filter '*huekit*')){throw 'Existing HueKit signing files found under .tauri. Review them instead of generating another key.'}
 $acl=[Security.AccessControl.DirectorySecurity]::new();$acl.SetOwner($who);$acl.SetAccessRuleProtection($true,$false)
 foreach($sid in @($who,$system)){$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))}
 [IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($vault),$acl);Assert-VaultAcl $vault
 if(Get-ChildItem -LiteralPath $vault -Force){throw 'Signing directory is not empty.'}
 $raw=[Security.Cryptography.RandomNumberGenerator]::GetBytes(48)
 try{
 $protected=[Security.Cryptography.ProtectedData]::Protect($raw,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 $stream=[IO.File]::Open($dp,'CreateNew','Write','None');try{$stream.Write($protected)}finally{$stream.Dispose()}
 Invoke-Signer 'generate' ([Convert]::ToBase64String($raw))
 }finally{[Array]::Clear($raw,0,$raw.Length)}
 Assert-Stored;Write-Output "Created updater signing identity. Public verification key: $pub";return
}
Assert-Stored
if($Action -eq 'Check'){Write-Output "Signing files and owner/SYSTEM-only ACLs verified. Public verification key: $pub";return}
if(!$cfg.plugins -or !$cfg.plugins.updater -or !$cfg.plugins.updater.pubkey -or $cfg.plugins.updater.pubkey.Trim() -cne [IO.File]::ReadAllText($pub).Trim()){throw 'Refusing to sign: app configuration must pin this exact updater public key.'}
$version=$cfg.version
if($version -notmatch '^\d+\.\d+\.\d+([+-][A-Za-z0-9.+-]+)?$'){throw 'Unexpected desktop version.'}
Push-Location $repo
try{
 $outRoot=[IO.Path]::GetFullPath((Join-Path $repo 'src-tauri/target/release/bundle/nsis'))
 if($Action -eq 'Build'){
 # Build frontend, Rust, and installer without giving any build hook the release password.
 & node.exe node_modules/@tauri-apps/cli/tauri.js build --ci --bundles nsis --config '{"bundle":{"createUpdaterArtifacts":false}}'
 if($LASTEXITCODE -ne 0){throw 'Tauri build failed; nothing signed.'}
 }
 if(!$Artifact){$c=@(Get-ChildItem -LiteralPath $outRoot -Filter "*_${version}_x64-setup.exe");if($c.Count -ne 1){throw 'Expected exactly one version-matching NSIS x64 installer.'};$Artifact=$c[0].FullName}
 $artifactFile=Get-Item -LiteralPath $Artifact
 if($artifactFile.DirectoryName -ine $outRoot -or $artifactFile.Name -notlike "*_${version}_x64-setup.exe" -or ($artifactFile.Attributes -band [IO.FileAttributes]::ReparsePoint)){throw 'Only the current HueKit release NSIS installer from the expected build directory may be signed.'}
 $raw=[Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($dp),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
 try{Invoke-Signer 'sign' ([Convert]::ToBase64String($raw)) $artifactFile.FullName $version}finally{[Array]::Clear($raw,0,$raw.Length)}
 $sig=Get-Item -LiteralPath ($artifactFile.FullName+'.sig');if($sig.Length -lt 64){throw 'Updater signature missing or incomplete.'}
 Write-Output "Signed updater artifact: $($artifactFile.Name); sidecar: $($sig.Name)"
}finally{Pop-Location}
