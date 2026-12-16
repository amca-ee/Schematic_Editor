<#
  Schematic Editor - taskbar identity helpers (dot-sourced by install.ps1 and launch.ps1).
  Windows groups a window with a pinned shortcut when both carry the same AppUserModelID. The editor runs in an Edge
  app window whose ID Edge chooses; the launcher reads it from the window and writes it into the shortcuts, so the
  pinned icon and the running window are one taskbar button.
  Plain ASCII on purpose (Windows PowerShell 5.1).
#>
if (-not ('SeShell' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class SeShell {
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    public struct PROPERTYKEY { public Guid fmtid; public uint pid; }

    // PROPVARIANT: 16 bytes on 32-bit Windows, 24 on 64-bit; only the VT_LPWSTR case is used here.
    [StructLayout(LayoutKind.Explicit)]
    public struct PROPVARIANT {
        [FieldOffset(0)] public ushort vt;
        [FieldOffset(8)] public IntPtr p;
        [FieldOffset(16)] public IntPtr pad;
    }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int GetAt(uint i, out PROPERTYKEY key);
        [PreserveSig] int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
        [PreserveSig] int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);
        [PreserveSig] int Commit();
    }

    [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPersistFile {
        [PreserveSig] int GetClassID(out Guid cls);
        [PreserveSig] int IsDirty();
        [PreserveSig] int Load([MarshalAs(UnmanagedType.LPWStr)] string file, uint mode);
        [PreserveSig] int Save([MarshalAs(UnmanagedType.LPWStr)] string file, [MarshalAs(UnmanagedType.Bool)] bool remember);
        [PreserveSig] int SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string file);
        [PreserveSig] int GetCurFile(out IntPtr file);
    }

    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    class ShellLink { }

    [DllImport("shell32.dll")]
    static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);
    [DllImport("ole32.dll")]
    static extern int PropVariantClear(ref PROPVARIANT v);

    static PROPERTYKEY AppIdKey() {
        PROPERTYKEY k = new PROPERTYKEY();
        k.fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
        k.pid = 5;
        return k;
    }
    const ushort VT_LPWSTR = 31;

    static string Read(IPropertyStore store) {
        PROPERTYKEY k = AppIdKey();
        PROPVARIANT v;
        if (store.GetValue(ref k, out v) != 0) return null;
        try { return v.vt == VT_LPWSTR ? Marshal.PtrToStringUni(v.p) : null; }
        finally { PropVariantClear(ref v); }
    }

    // The AppUserModelID of a window, or null.
    public static string WindowAppId(IntPtr hwnd) {
        Guid iid = typeof(IPropertyStore).GUID;
        IPropertyStore store;
        if (SHGetPropertyStoreForWindow(hwnd, ref iid, out store) != 0 || store == null) return null;
        try { return Read(store); } finally { Marshal.ReleaseComObject(store); }
    }

    // The AppUserModelID written in a shortcut (.lnk), or null.
    public static string ShortcutAppId(string lnk) {
        ShellLink link = new ShellLink();
        try {
            if (((IPersistFile)link).Load(lnk, 0) != 0) return null;
            return Read((IPropertyStore)link);
        } finally { Marshal.ReleaseComObject(link); }
    }

    // Write an AppUserModelID into a shortcut; true when saved.
    public static bool SetShortcutAppId(string lnk, string id) {
        ShellLink link = new ShellLink();
        try {
            IPersistFile file = (IPersistFile)link;
            if (file.Load(lnk, 2) != 0) return false;                 // STGM_READWRITE
            IPropertyStore store = (IPropertyStore)link;
            PROPERTYKEY k = AppIdKey();
            PROPVARIANT v = new PROPVARIANT();
            v.vt = VT_LPWSTR;
            v.p = Marshal.StringToCoTaskMemUni(id);
            try {
                if (store.SetValue(ref k, ref v) != 0) return false;
                if (store.Commit() != 0) return false;
            } finally { PropVariantClear(ref v); }
            return file.Save(lnk, true) == 0;
        } finally { Marshal.ReleaseComObject(link); }
    }
}
'@
}

# Create or replace a shortcut that starts the launcher without a console window.
function New-SeShortcut([string]$Path, [string]$Root, [string]$AppId) {
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    $ws = New-Object -ComObject WScript.Shell
    $s = $ws.CreateShortcut($Path)
    $s.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
    $s.Arguments = '"' + (Join-Path $Root 'launch.vbs') + '"'
    $s.WorkingDirectory = $Root
    $s.IconLocation = (Join-Path $Root 'schematic.ico') + ',0'
    $s.Description = 'Schematic Editor: power electronics schematics with the upb-lea symbols'
    $s.Save()
    if ($AppId) { [void][SeShell]::SetShortcutAppId($Path, $AppId) }
}

# Every shortcut of the editor: Start menu, desktop, and the taskbar pin if the user made one.
function Get-SeShortcuts([string]$Root) {
    $cfg = Join-Path $Root 'shortcuts.txt'
    $list = @()
    if (Test-Path -LiteralPath $cfg) { $list += Get-Content -LiteralPath $cfg | Where-Object { $_ } }
    $pinned = Join-Path $env:APPDATA 'Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Schematic Editor.lnk'
    $list += $pinned
    return $list | Select-Object -Unique | Where-Object { Test-Path -LiteralPath $_ }
}
