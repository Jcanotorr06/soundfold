# PROTOTYPE. What Windows itself says about the two running players:
#   -What identity : media-control sessions and volume-mixer sessions
#   -What memory   : every process in each app's tree, summed
param([ValidateSet('identity', 'memory')][string]$What = 'identity')
$ErrorActionPreference = 'Stop'
$apps = @{ electron = 'Shell Test Electron.exe'; tauri = 'shell-test-tauri.exe' }

function Get-Tree([string]$exe) {
  $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CreationDate
  $byParent = $all | Group-Object ParentProcessId -AsHashTable
  $ids = @($all | Where-Object Name -eq $exe | ForEach-Object ProcessId)
  $seen = @{}; $queue = [Collections.Queue]::new(); $ids | ForEach-Object { $queue.Enqueue($_) }
  while ($queue.Count) {
    $id = $queue.Dequeue(); if ($seen[[int]$id]) { continue }; $seen[[int]$id] = $true
    foreach ($c in @($byParent[[uint32]$id])) { if ($c) { $queue.Enqueue($c.ProcessId) } }
  }
  $all | Where-Object { $seen[[int]$_.ProcessId] }
}

if ($What -eq 'memory') {
  $perf = Get-CimInstance Win32_PerfRawData_PerfProc_Process -Property IDProcess, WorkingSetPrivate, PrivateBytes
  $byId = @{}; $perf | ForEach-Object { $byId[[int]$_.IDProcess] = $_ }
  foreach ($k in $apps.Keys) {
    $tree = @(Get-Tree $apps[$k]); if (-not $tree) { continue }
    $ws = 0; $pb = 0
    foreach ($p in $tree) { $q = $byId[[int]$p.ProcessId]; $ws += $q.WorkingSetPrivate; $pb += $q.PrivateBytes }
    [pscustomobject]@{ shell = $k; processes = $tree.Count; workingSetPrivateMB = [math]::Round($ws / 1MB, 1); privateBytesMB = [math]::Round($pb / 1MB, 1) }
  }
  return
}

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Wait-Op($op, [type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $task.Wait(); $task.Result }
$manager = Wait-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$names = @{}; (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder').Items() | ForEach-Object { $names[$_.Path] = $_.Name }
'--- media controls (SMTC): app id, and the installed app that id resolves to'
foreach ($s in $manager.GetSessions()) {
  $p = Wait-Op ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  [pscustomobject]@{ appId = $s.SourceAppUserModelId; resolvesTo = $names[$s.SourceAppUserModelId]; title = $p.Title; artist = $p.Artist; hasArtwork = [bool]$p.Thumbnail; status = $s.GetPlaybackInfo().PlaybackStatus } | Format-List | Out-String | ForEach-Object Trim
}

Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DevEnum {}
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")] interface IDevEnum { int A(); [PreserveSig] int GetDefault(int flow, int role, out IDev dev); }
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("D666063F-1587-4E43-81F1-B948E807363F")] interface IDev { [PreserveSig] int Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F")] interface IMgr2 { int A(); int B(); [PreserveSig] int GetSessionEnumerator(out ISessEnum e); }
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8")] interface ISessEnum { [PreserveSig] int GetCount(out int n); [PreserveSig] int GetSession(int i, out ICtl2 s); }
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D")] interface ICtl2 {
  [PreserveSig] int GetState(out int s); [PreserveSig] int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string s); int C([MarshalAs(UnmanagedType.LPWStr)] string s, ref Guid g);
  [PreserveSig] int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string s); int E([MarshalAs(UnmanagedType.LPWStr)] string s, ref Guid g); int F(out Guid g); int G(ref Guid g, ref Guid h); int H(IntPtr p); int I(IntPtr p);
  [PreserveSig] int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s); [PreserveSig] int GetInstanceId([MarshalAs(UnmanagedType.LPWStr)] out string s); [PreserveSig] int GetProcessId(out uint pid); }
public class Mixer { public static List<object[]> List() { var r = new List<object[]>(); IDev d; ((IDevEnum)new DevEnum()).GetDefault(0, 1, out d);
  object o; var iid = typeof(IMgr2).GUID; d.Activate(ref iid, 23, IntPtr.Zero, out o); ISessEnum e; ((IMgr2)o).GetSessionEnumerator(out e); int n; e.GetCount(out n);
  for (int i = 0; i < n; i++) { ICtl2 c; e.GetSession(i, out c); int s; string dn, ic; uint p; c.GetState(out s); c.GetDisplayName(out dn); c.GetIconPath(out ic); c.GetProcessId(out p); r.Add(new object[] { p, s, dn, ic }); } return r; } }
'@
'--- volume mixer: sessions belonging to the two players'
foreach ($k in $apps.Keys) {
  $ids = @(Get-Tree $apps[$k] | ForEach-Object { [int]$_.ProcessId })
  foreach ($m in [Mixer]::List()) {
    if ($ids -notcontains [int]$m[0]) { continue }
    $exe = (Get-Process -Id $m[0]).Path
    [pscustomobject]@{ shell = $k; state = $m[1]; sessionName = $m[2]; sessionIcon = $m[3]; process = $exe; processDescription = (Get-Item $exe).VersionInfo.FileDescription } | Format-List | Out-String | ForEach-Object Trim
  }
}
