// Schematic Editor setup: one file that holds the release zip. It unpacks the zip into a folder of its own under %TEMP%
// and runs installer\install.ps1 from it, as Install.cmd does: for this Windows user, without administrator rights.
// Its options go on to install.ps1 (for example -NoDesktopShortcut). Built by tools/make_release.py with the C#
// compiler of the .NET Framework that Windows has (C# 5: no string interpolation, no ?.).
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;

static class Setup
{
    static int Main(string[] args)
    {
        Assembly me = Assembly.GetExecutingAssembly();
        string version = me.GetName().Version.ToString(3);
        try { Console.Title = "Schematic Editor " + version + " setup"; } catch (IOException) { }
        Console.WriteLine("Schematic Editor " + version + " setup");
        // Ctrl+C stops the installer (it shares this console), and this program then clears its folder in %TEMP%. A
        // setup whose window was closed could not: the next one clears what is left a day later.
        Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e) { e.Cancel = true; };
        ClearLeftovers();
        string tmp = Path.Combine(Path.GetTempPath(), Prefix + Guid.NewGuid().ToString("N").Substring(0, 12));
        int code;
        try
        {
            Directory.CreateDirectory(tmp);
            string zip = Path.Combine(tmp, "package.zip");
            using (Stream s = me.GetManifestResourceStream("package.zip"))
            {
                if (s == null) throw new InvalidOperationException("this setup holds no editor (package.zip is missing)");
                using (FileStream f = File.Create(zip)) s.CopyTo(f);
            }
            string pkg = Path.Combine(tmp, "pkg");
            ZipFile.ExtractToDirectory(zip, pkg);
            string script = Path.Combine(pkg, "installer", "install.ps1");
            string ps = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "WindowsPowerShell", "v1.0", "powershell.exe");
            StringBuilder line = new StringBuilder("-NoProfile -ExecutionPolicy Bypass -File " + Quote(script));
            foreach (string a in args) line.Append(' ').Append(Quote(a));
            ProcessStartInfo psi = new ProcessStartInfo(ps, line.ToString());
            psi.UseShellExecute = false;        // the installer writes its progress into this console window
            using (Process p = Process.Start(psi))
            {
                p.WaitForExit();
                code = p.ExitCode;
            }
        }
        catch (Exception e)
        {
            Console.WriteLine();
            Console.WriteLine("ERROR: " + e.Message);
            code = 1;
        }
        finally
        {
            try { Directory.Delete(tmp, true); } catch (Exception) { }
        }
        if (code != 0)
        {
            Console.WriteLine();
            string log = LogOf(args);
            Console.WriteLine("The installation failed; see the messages above." + (log != null ? " Log: " + log : ""));
            if (!Console.IsInputRedirected)
            {
                Console.WriteLine("Press Enter to close.");
                Console.ReadLine();
            }
        }
        return code;
    }

    const string Prefix = "SchematicEditor-setup-";

    // Folders in %TEMP% of a setup that was stopped before it could clear its own, a day old or more (a younger one may
    // be a setup running now).
    static void ClearLeftovers()
    {
        try
        {
            foreach (string d in Directory.GetDirectories(Path.GetTempPath(), Prefix + "*"))
            {
                try { if (Directory.GetLastWriteTimeUtc(d) < DateTime.UtcNow.AddDays(-1)) Directory.Delete(d, true); }
                catch (Exception) { }
            }
        }
        catch (Exception) { }
    }

    // The log install.ps1 writes: install.log in the folder it installs to (-Root, or its default), or null when there
    // is none (it failed before it started its log).
    static string LogOf(string[] args)
    {
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Amca", "SchematicEditor");
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i];
            int colon = a.IndexOf(':');
            string name = (colon > 0 ? a.Substring(0, colon) : a).ToLowerInvariant();
            // PowerShell takes -Root, -Root:<folder> and any start of it down to -R
            if (name.Length < 2 || !"-root".StartsWith(name, StringComparison.Ordinal)) continue;
            if (colon > 0) root = a.Substring(colon + 1);
            else if (i + 1 < args.Length) root = args[i + 1];
        }
        try
        {
            string log = Path.Combine(Path.GetFullPath(root), "install.log");
            return File.Exists(log) ? log : null;
        }
        catch (Exception) { return null; }
    }

    // An argument as Windows programs read it back: in quotes when it has a space, a tab or a quote, with each quote
    // and the backslashes before it escaped.
    static string Quote(string a)
    {
        if (a.Length > 0 && a.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return a;
        StringBuilder sb = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in a)
        {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') { sb.Append('\\', slashes * 2 + 1).Append('"'); slashes = 0; continue; }
            sb.Append('\\', slashes).Append(c);
            slashes = 0;
        }
        sb.Append('\\', slashes * 2).Append('"');
        return sb.ToString();
    }
}
