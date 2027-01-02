# The Windows half of scripts/windows-window-check.mjs (S-034f): what only
# Windows can say about the desktop version's Edge window. Reads one JSON
# command per line on standard input and answers each with one JSON line, so
# the check doesn't wait for PowerShell to start again at every question.
# Windows PowerShell 5.1 (on every Windows 11); plain ASCII on purpose, since
# 5.1 reads a file without a byte-order mark in the computer's old code page.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class Desk {
  public delegate bool Each(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Rect r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  public static List<IntPtr> Visible() {
    var all = new List<IntPtr>();
    EnumWindows((h, l) => { if (IsWindowVisible(h)) all.Add(h); return true; }, IntPtr.Zero);
    return all;
  }
  // A click on the icon lets its program come to the front; a message alone doesn't.
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(uint p);
  public static void Allow(uint pid) {
    keybd_event(0xFF, 0, 0, UIntPtr.Zero); keybd_event(0xFF, 0, 2, UIntPtr.Zero);
    AllowSetForegroundWindow(pid);
  }
  // Hidden ones too: the icon beside the clock listens in one (S-3790).
  public static List<IntPtr> Of(uint pid) {
    var all = new List<IntPtr>();
    EnumWindows((h, l) => { if (Pid(h) == pid) all.Add(h); return true; }, IntPtr.Zero);
    return all;
  }
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr OpenInputDesktop(uint f, bool i, uint a);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformation(IntPtr h, int i, StringBuilder s, int n, out int need);
  [DllImport("user32.dll")] static extern bool CloseDesktop(IntPtr h);
  // The desktop that takes the mouse and keyboard: "Default", or "Winlogon" when the screen is locked.
  public static string InputDesktop() {
    var d = OpenInputDesktop(0, false, 1);
    if (d == IntPtr.Zero) return "none, error " + Marshal.GetLastWin32Error();
    var s = new StringBuilder(256); int need;
    GetUserObjectInformation(d, 2, s, 512, out need); CloseDesktop(d);
    return s.ToString();
  }
  public static string Title(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  public static string Class(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static void Click(int x, int y, bool right) {
    SetCursorPos(x, y); System.Threading.Thread.Sleep(80);
    mouse_event(right ? 0x08u : 0x02u, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(40);
    mouse_event(right ? 0x10u : 0x04u, 0, 0, 0, UIntPtr.Zero);
  }
  public static void AltF4() {
    keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x73, 0, 0, UIntPtr.Zero);
    System.Threading.Thread.Sleep(40);
    keybd_event(0x73, 0, 2, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
  }
}
'@

$Everything = [System.Windows.Automation.Condition]::TrueCondition
$Below = [System.Windows.Automation.TreeScope]::Descendants

function Get-Elements($root) { $root.FindAll($Below, $Everything) }

# Brings the window to the front by clicking its title bar, as a person would.
function Select-Window([IntPtr]$h) {
  [void][Desk]::SetForegroundWindow($h)
  if ([Desk]::GetForegroundWindow() -ne $h) {
    $r = New-Object Desk+Rect
    [void][Desk]::GetWindowRect($h, [ref]$r)
    [Desk]::Click($r.L + 200, $r.T + 14, $false)
    Start-Sleep -Milliseconds 200
  }
  return ([Desk]::GetForegroundWindow() -eq $h)
}

function Get-Middle($element) {
  # Nothing until it is drawn: its place is then no number, and a click there
  # was "Cannot convert value NaN" (S-3830). The caller looks again.
  $b = $element.Current.BoundingRectangle
  if ($b.IsEmpty -or [double]::IsNaN($b.X + $b.Width) -or [double]::IsInfinity($b.X + $b.Width) -or
      [double]::IsNaN($b.Y + $b.Height) -or [double]::IsInfinity($b.Y + $b.Height)) { return $null }
  return @([int]($b.X + $b.Width / 2), [int]($b.Y + $b.Height / 2))
}

function Invoke-Command2($c) {
  switch ($c.do) {
    'edge' {
      return @(Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" |
        ForEach-Object { @{ pid = [int]$_.ProcessId; parent = [int]$_.ParentProcessId; command = [string]$_.CommandLine } })
    }
    'windows' {
      return @([Desk]::Visible() | ForEach-Object {
          @{ handle = $_.ToInt64(); pid = [int][Desk]::Pid($_); title = [Desk]::Title($_); class = [Desk]::Class($_) } })
    }
    'desk' {
      # What is on the screen, front first, for a step that went wrong.
      $front = [Desk]::GetForegroundWindow()
      $all = @([Desk]::Visible() | ForEach-Object {
          $r = New-Object Desk+Rect
          [void][Desk]::GetWindowRect($_, [ref]$r)
          $owner = (Get-Process -Id ([Desk]::Pid($_)) -ErrorAction SilentlyContinue).ProcessName
          "$owner | $([Desk]::Class($_)) | $([Desk]::Title($_)) | $($r.L),$($r.T) to $($r.R),$($r.B)" })
      return @{ input = [Desk]::InputDesktop(); front = "$([Desk]::Class($front)) | $([Desk]::Title($front))"; windows = $all }
    }
    'text' {
      $root = [System.Windows.Automation.AutomationElement]::FromHandle([IntPtr][long]$c.handle)
      # Only what a person sees: an app window keeps a hidden address bar.
      return @(Get-Elements $root | ForEach-Object {
          try {
            $c2 = $_.Current
            $b = $c2.BoundingRectangle
            if ($c2.Name -and -not $c2.IsOffscreen -and $b.Width -gt 1 -and $b.Height -gt 1) { $c2.Name }
          } catch { } })
    }
    'close-button' {
      # The X itself: the window's own title-bar button named Close, clicked with the mouse.
      $h = [IntPtr][long]$c.handle
      if (-not (Select-Window $h)) {
        # Something covers the screen: what the X sends the window (WM_SYSCOMMAND, SC_CLOSE).
        [void][Desk]::PostMessage($h, 0x0112, [IntPtr]0xF060, [IntPtr]::Zero)
        return 'message'
      }
      $root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
      foreach ($e in (Get-Elements $root)) {
        if ($e.Current.Name -eq 'Close' -and $e.Current.ControlType -eq [System.Windows.Automation.ControlType]::Button) {
          $at = Get-Middle $e
          if ($null -eq $at) { continue }
          [Desk]::Click($at[0], $at[1], $false)
          return 'click'
        }
      }
      return 'none'
    }
    'alt-f4' {
      if (-not (Select-Window ([IntPtr][long]$c.handle))) { return $false }
      [Desk]::AltF4()
      return $true
    }
    'taskbar' {
      # Right-click the window's taskbar button, then "Close window".
      $bar = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst(
        [System.Windows.Automation.TreeScope]::Children,
        (New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ClassNameProperty, 'Shell_TrayWnd')))
      if ($null -eq $bar) { return @{ done = $false; why = 'no taskbar' } }
      $names = @()
      $button = $null
      foreach ($e in (Get-Elements $bar)) {
        $names += $e.Current.Name
        if ($null -eq $button -and $e.Current.Name -match $c.name) { $button = $e }
      }
      if ($null -eq $button) { return @{ done = $false; why = 'no taskbar button'; names = $names } }
      $buttonName = $button.Current.Name
      $at = Get-Middle $button
      for ($i = 0; $null -eq $at -and $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 300
        $at = Get-Middle $button
      }
      if ($null -eq $at) { return @{ done = $false; why = 'the taskbar button has no place'; names = $names } }
      [Desk]::Click($at[0], $at[1], $true)
      $seen = @()
      for ($i = 0; $i -lt 20; $i++) {
        Start-Sleep -Milliseconds 300
        $seen = @()
        # The menu is the front window, and not in Windows's list of ordinary ones.
        foreach ($h in @([Desk]::GetForegroundWindow()) + @([Desk]::Visible())) {
          if ([Desk]::Class($h) -eq 'Chrome_WidgetWin_1') { continue }
          try { $root = [System.Windows.Automation.AutomationElement]::FromHandle($h) } catch { continue }
          foreach ($e in (Get-Elements $root)) {
            try { $name = $e.Current.Name } catch { continue }
            $seen += $name
            if ($name -match '^Close( all)? windows?$') {
              $at = Get-Middle $e
              if ($null -eq $at) { continue }
              [Desk]::Click($at[0], $at[1], $false)
              return @{ done = $true; button = $buttonName; names = @($name) }
            }
          }
        }
      }
      $open = @([Desk]::Visible() | ForEach-Object { "$([Desk]::Class($_)) $([Desk]::Title($_))" })
      return @{ done = $false; why = 'no Close window in the menu'; names = $seen; open = $open }
    }
    'tray' {
      # What Windows sends the icon when it's clicked (S-3790): left opens
      # Oculus; right shows its menu, where "Stop Oculus" is then pressed.
      $tray = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
        Where-Object { $_.CommandLine -match 'oculus-tray\.ps1' -and $_.CommandLine -notmatch 'OnlyOpen' })
      if ($c.press -eq 'count') { return $tray.Count }
      if ($tray.Count -ne 1) { return "$($tray.Count) icons" }
      $id = [uint32]$tray[0].ProcessId
      [Desk]::Allow($id)
      $up = if ($c.press -eq 'open') { 0x0202 } else { 0x0205 }
      foreach ($h in [Desk]::Of($id)) {
        if ([Desk]::Class($h) -like 'WindowsForms10.*') { [void][Desk]::PostMessage($h, 0x0800, [IntPtr]::Zero, [IntPtr]$up) }
      }
      if ($c.press -eq 'open') { return 'done' }
      # The menu's rows aren't named to UI Automation: its last one is pressed,
      # by the messages a mouse sends, which also work under a page over the screen.
      for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Milliseconds 100
        foreach ($h in [Desk]::Visible()) {
          if ([Desk]::Pid($h) -ne $id -or [Desk]::Class($h) -notlike 'WindowsForms10.*') { continue }
          $r = New-Object Desk+Rect
          [void][Desk]::GetWindowRect($h, [ref]$r)
          $at = [IntPtr]((($r.B - $r.T - 12) -shl 16) -bor 40)
          foreach ($m in 0x0200, 0x0201, 0x0202) {
            [void][Desk]::PostMessage($h, $m, [IntPtr][int]($m -eq 0x0201), $at)
            Start-Sleep -Milliseconds 100
          }
          return 'done'
        }
      }
      return 'the icon showed no menu'
    }
    'picture' {
      $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $bitmap = New-Object System.Drawing.Bitmap $b.Width, $b.Height
      $g = [System.Drawing.Graphics]::FromImage($bitmap)
      $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
      $bitmap.Save([string]$c.file)
      $g.Dispose(); $bitmap.Dispose()
      return $true
    }
    default { throw "unknown command $($c.do)" }
  }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try { $answer = @{ ok = $true; value = (Invoke-Command2 (ConvertFrom-Json $line)) } }
  catch { $answer = @{ ok = $false; error = [string]$_ } }
  [Console]::Out.WriteLine((ConvertTo-Json $answer -Compress -Depth 6))
  [Console]::Out.Flush()
}
