param([Parameter(Mandatory)][int]$AppPid,[Parameter(Mandatory)][string]$Root,[Parameter(Mandatory)][string]$Destination,[ValidateSet('save','cancel','decline')][string]$Mode='save')
$ErrorActionPreference='Stop'
# Control only the native dialog belonging to the exact isolated test process.
$base=[IO.Path]::GetFullPath($Root);$temp=[IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\');$dest=[IO.Path]::GetFullPath($Destination)
if(([IO.Path]::GetDirectoryName($base) -ne $temp -and [IO.Path]::GetDirectoryName($base) -ne (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Temp')) -or [IO.Path]::GetFileName($base) -notlike 'huekit-smoke-*' -or [IO.Path]::GetDirectoryName($dest) -ne (Join-Path $base 'exports') -or ![IO.Path]::GetFileName($dest).EndsWith('.pdf')){throw 'Refusing to operate outside the isolated synthetic workspace.'}
Add-Type -AssemblyName UIAutomationClient;Add-Type -AssemblyName UIAutomationTypes
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class InvoiceDialogFixtureNative {
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h,int id);
  [DllImport("user32.dll",SetLastError=true)] public static extern bool PostMessage(IntPtr h,uint msg,IntPtr w,IntPtr l);
}
"@
function Window([string]$title,[int]$wait=12000){
 $end=[DateTime]::UtcNow.AddMilliseconds($wait);$pidCondition=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ProcessIdProperty,$AppPid)
 do{ $wins=[Windows.Automation.AutomationElement]::RootElement.FindAll([Windows.Automation.TreeScope]::Children,$pidCondition)
 foreach($w in $wins){if($w.Current.Name -eq $title -and $w.Current.ClassName -eq '#32770'){return $w}
 # The overwrite confirmation can be an owned child window.
 $nameCondition=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty,$title)
 $child=$w.FindFirst([Windows.Automation.TreeScope]::Descendants,$nameCondition)
 if($child -and $child.Current.ProcessId -eq $AppPid -and $child.Current.ClassName -eq '#32770'){return $child}}
 Start-Sleep -Milliseconds 100 }while([DateTime]::UtcNow -lt $end);throw "No $title in isolated HueKit process"
}
function ClickId($w,[int]$id){
 $h=[IntPtr]$w.Current.NativeWindowHandle;$button=[InvoiceDialogFixtureNative]::GetDlgItem($h,$id)
 if(!$h -or ![InvoiceDialogFixtureNative]::PostMessage($h,0x111,[IntPtr]$id,$button)){throw 'Could not activate isolated dialog control.'}
}
$picker=Window 'Save invoice or receipt PDF'
if($Mode -eq 'cancel'){ClickId $picker 2;exit 0}
$cond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Edit)
$edits=$picker.FindAll([Windows.Automation.TreeScope]::Descendants,$cond)
$edit=@($edits|Where-Object {$_.Current.AutomationId -eq '1001'})|Select-Object -First 1
if(!$edit){$edit=@($edits|Where-Object {$_.Current.Name -match '^File name'})|Select-Object -First 1}
if(!$edit){throw 'No File name editor in the isolated native dialog.'}
$v=$edit.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern);$v.SetValue($dest)
if($v.Current.Value -ne $dest){throw 'Dialog did not accept synthetic destination.'}
ClickId $picker 1
if($Mode -eq 'decline'){
  $confirm=Window 'Confirm Save As' 6000
 $buttonCond=New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::ControlTypeProperty,[Windows.Automation.ControlType]::Button)
 $buttons=$confirm.FindAll([Windows.Automation.TreeScope]::Descendants,$buttonCond)
 $no=@($buttons|Where-Object {$_.Current.Name.Trim('&') -eq 'No'})|Select-Object -First 1
 if(!$no){throw ('No decline button found on the isolated overwrite confirmation: '+(($buttons|ForEach-Object {$_.Current.Name}) -join ', '))}
 $no.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()
 Start-Sleep -Milliseconds 700;
 $w=Window 'Save invoice or receipt PDF';
 $end=[DateTime]::UtcNow.AddSeconds(4);do{if($w.Current.IsEnabled){break};Start-Sleep -Milliseconds 120}while([DateTime]::UtcNow -lt $end);
 if(!$w.Current.IsEnabled){throw 'Overwrite confirmation is still active; refusing to continue.'};ClickId $w 2
}
