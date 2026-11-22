# 常驻窗口探测：从 stdin 读一行指令，向 stdout 输出一行 JSON（所有可见窗口的矩形）
# 由主进程启动一次后反复复用，避免每次拖拽都付 PowerShell 启动成本
Add-Type -ReferencedAssemblies System.Runtime.InteropServices -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public class YYWin32 {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out RECT r, int size);

  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left, Top, Right, Bottom; }

  public static string Dump() {
    StringBuilder sb = new StringBuilder(4096);
    sb.Append("[");
    bool first = true;

    EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
      if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;

      StringBuilder tb = new StringBuilder(512);
      GetWindowText(hWnd, tb, 512);
      string title = tb.ToString();
      if (title.Trim().Length == 0) return true;
      if (title.Contains("\u5143\u5143")) return true; // 排除桌宠自己

      RECT r;
      int hr = DwmGetWindowAttribute(hWnd, 9, out r, Marshal.SizeOf(typeof(RECT)));
      if (hr != 0) { if (!GetWindowRect(hWnd, out r)) return true; }

      int w = r.Right - r.Left;
      int h = r.Bottom - r.Top;
      if (w < 320 || h < 240) return true;

      if (!first) sb.Append(",");
      first = false;
      sb.Append("{\"l\":").Append(r.Left)
        .Append(",\"t\":").Append(r.Top)
        .Append(",\"r\":").Append(r.Right)
        .Append(",\"b\":").Append(r.Bottom)
        .Append(",\"h\":").Append(hWnd.ToInt64())
        .Append(",\"title\":\"").Append(Escape(title)).Append("\"}");
      return true;
    }, IntPtr.Zero);

    sb.Append("]");
    return sb.ToString();
  }

  static string Escape(string s) {
    StringBuilder o = new StringBuilder(s.Length + 8);
    foreach (char c in s) {
      if (c == '"' || c == '\\') { o.Append('\\'); o.Append(c); }
      else if (c < ' ') { o.Append(' '); }
      else { o.Append(c); }
    }
    return o.ToString();
  }
}
"@

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

while ($true) {
  $line = [Console]::ReadLine()
  if ($null -eq $line) { break }
  try {
    $json = [YYWin32]::Dump()
  } catch {
    $json = "[]"
  }
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}
