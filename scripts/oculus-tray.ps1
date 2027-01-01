# The Oculus icon beside Windows's clock (S-3790): started, hidden, by the
# launcher (packages/api/src/desktop-tray.ts). A click opens Oculus in the
# person's own browser, in front; its menu has that and "Stop Oculus". It
# uses only what Windows has, so nothing more is installed. Windows
# PowerShell 5.1; plain ASCII on purpose, as in windows-window.ps1.
#
# It says "ready", "opened" and "stop" on standard output, one a line, and
# goes when the launcher does.
param(
  [Parameter(Mandatory = $true)][string]$Address,
  [Parameter(Mandatory = $true)][string]$Icon,
  [Parameter(Mandatory = $true)][int]$Launcher,
  # Opens the browser as soon as the icon is there.
  [switch]$OpenNow,
  # Oculus runs already, with its icon: only opens the browser, in front.
  [switch]$OnlyOpen
)
$ErrorActionPreference = 'Stop'
# Only ever this computer's own Oculus.
if ($Address -notmatch '^http://127\.0\.0\.1:\d{4,5}/$') { exit 2 }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class Front {
  public delegate bool Each(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
  static string Text(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  static string Class(IntPtr h) { var s = new StringBuilder(128); GetClassName(h, s, 128); return s.ToString(); }
  // A browser's window whose open tab is Oculus: Edge, Chrome and their kin, and Firefox.
  static bool Ours(IntPtr h) {
    var c = Class(h);
    return IsWindowVisible(h) && (c == "Chrome_WidgetWin_1" || c == "MozillaWindowClass")
      && Text(h).IndexOf("Oculus", StringComparison.Ordinal) >= 0;
  }
  // True once Oculus's browser window is the one in front.
  public static bool Bring() {
    if (Ours(GetForegroundWindow())) return true;
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { if (Ours(h)) { found = h; return false; } return true; }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9);
    // Windows lets a program come forward only just after a key: a key that does nothing (0xFF).
    keybd_event(0xFF, 0, 0, UIntPtr.Zero);
    keybd_event(0xFF, 0, 2, UIntPtr.Zero);
    SetForegroundWindow(found);
    return GetForegroundWindow() == found;
  }
}
'@

function Say([string]$word) {
  try { [Console]::Out.WriteLine($word); [Console]::Out.Flush() } catch { }
}

$script:lookFor = 0
function Open-Oculus {
  # The address is given to Windows, which opens the person's own browser.
  try { Start-Process $Address } catch { }
  $script:lookFor = 40
}
function Stop-Oculus {
  $tray.Visible = $false
  Say 'stop'
  [System.Windows.Forms.Application]::Exit()
}

if ($OnlyOpen) {
  try { Start-Process $Address } catch { exit 1 }
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 250
    if ([Front]::Bring()) { break }
  }
  exit 0
}

$tray = New-Object System.Windows.Forms.NotifyIcon
try { $tray.Icon = New-Object System.Drawing.Icon $Icon } catch { $tray.Icon = [System.Drawing.SystemIcons]::Application }
$tray.Text = 'Oculus is running'
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$open = $menu.Items.Add('Open Oculus')
$open.Font = New-Object System.Drawing.Font $open.Font, ([System.Drawing.FontStyle]::Bold)
$open.add_Click({ Open-Oculus })
[void]$menu.Items.Add('-')
$stop = $menu.Items.Add('Stop Oculus')
$stop.add_Click({ Stop-Oculus })
$tray.ContextMenuStrip = $menu
$tray.add_MouseClick({ if ($_.Button -eq [System.Windows.Forms.MouseButtons]::Left) { Open-Oculus } })
$tray.add_BalloonTipClicked({ Open-Oculus })
$tray.Visible = $true

# Brings the browser forward once its page is up, and goes when the launcher does.
$ticks = 0
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 250
$timer.add_Tick({
  $script:ticks++
  if ($script:lookFor -gt 0) {
    $script:lookFor--
    if ([Front]::Bring()) { $script:lookFor = 0; Say 'opened' }
  }
  if ($script:ticks % 8 -eq 0 -and $null -eq (Get-Process -Id $Launcher -ErrorAction SilentlyContinue)) {
    $tray.Visible = $false
    [System.Windows.Forms.Application]::Exit()
  }
})
$timer.Start()
Say 'ready'
if ($OpenNow) {
  $tray.ShowBalloonTip(6000, 'Oculus is running', 'Click this icon to open it. Right-click it to stop Oculus.', [System.Windows.Forms.ToolTipIcon]::None)
  Open-Oculus
}
[System.Windows.Forms.Application]::Run()
$timer.Stop()
$tray.Dispose()
