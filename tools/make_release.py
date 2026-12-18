"""Build the release files: dist/SchematicEditor-X.Y.Z.zip, dist/SchematicEditor-Setup-X.Y.Z.exe and dist/SHA256SUMS.txt.

    python tools/make_release.py              # the version in web/version.js
    python tools/make_release.py --tag v0.1.0 # also checks that the tag matches it (the release workflow does this)
    python tools/make_release.py --exe        # fails if the setup exe cannot be built (the release workflow does this)

The zip holds Install.cmd, installer/ (install, launch, uninstall scripts, icon) and app/ (the editor, web/ without the
developer pages). Same input, same zip: file times are fixed and the order is sorted. Installed editors update from it.

The setup exe is the zip in one program for new PCs (installer/setup/Setup.cs): it unpacks the zip into %TEMP% and runs
installer/install.ps1, as Install.cmd does. It is built on Windows with the C# compiler of the .NET Framework that Windows
has (csc.exe); elsewhere it is left out unless --exe is given. Unlike the zip, it differs from build to build (the
compiler stamps it).
"""
import argparse
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INSTALLER = ["install.ps1", "launch.ps1", "launch.vbs", "edge.ps1", "shelllink.ps1", "uninstall.ps1", "schematic.ico"]
DEV_ONLY = {"check.html"}
STAMP = (2026, 1, 1, 0, 0, 0)


def version() -> str:
    m = re.search(r"SE_VERSION\s*=\s*'(\d+\.\d+\.\d+)'", (ROOT / "web" / "version.js").read_text(encoding="utf-8"))
    if not m:
        sys.exit("no version in web/version.js")
    return m.group(1)


def files() -> list[tuple[str, Path]]:
    out = [("Install.cmd", ROOT / "installer" / "Install.cmd")]
    out += [(f"installer/{n}", ROOT / "installer" / n) for n in INSTALLER]
    web = ROOT / "web"
    for p in sorted(web.rglob("*")):
        if p.is_file() and p.name not in DEV_ONLY:
            out.append(("app/" + p.relative_to(web).as_posix(), p))
    return out


def csc() -> Path | None:
    """The C# compiler of the .NET Framework 4 that Windows has, or None."""
    win = os.environ.get("WINDIR") or os.environ.get("SystemRoot")
    if not win:
        return None
    for fw in ("Framework64", "Framework"):
        p = Path(win) / "Microsoft.NET" / fw / "v4.0.30319" / "csc.exe"
        if p.exists():
            return p
    return None


def build_exe(zpath: Path, exe: Path, v: str) -> None:
    """The setup exe: installer/setup/Setup.cs with the zip inside it, the editor's icon and version."""
    compiler = csc()
    if not compiler:
        raise RuntimeError("no C# compiler (csc.exe of the .NET Framework 4) on this PC")
    src = ROOT / "installer" / "setup"
    with tempfile.TemporaryDirectory() as tmp:
        # csc reads /resource as <file>,<name> and splits file lists at commas: every input goes in by a plain name,
        # from the folder csc runs in, wherever the repository and dist/ are
        shutil.copyfile(zpath, Path(tmp) / "package.zip")
        for f in (src / "Setup.cs", src / "setup.manifest", ROOT / "installer" / "schematic.ico"):
            shutil.copyfile(f, Path(tmp) / f.name)
        info = Path(tmp) / "AssemblyInfo.cs"
        info.write_text(
            "using System.Reflection;\n"
            '[assembly: AssemblyTitle("Schematic Editor setup")]\n'
            '[assembly: AssemblyDescription("Installs Schematic Editor for this Windows user")]\n'
            '[assembly: AssemblyCompany("Amca")]\n'
            '[assembly: AssemblyProduct("Schematic Editor")]\n'
            f'[assembly: AssemblyVersion("{v}.0")]\n'
            f'[assembly: AssemblyFileVersion("{v}.0")]\n'
            f'[assembly: AssemblyInformationalVersion("{v}")]\n',
            encoding="ascii",
        )
        cmd = [
            str(compiler), "/nologo", "/target:exe", "/platform:anycpu", "/optimize+",
            "/out:setup.exe",
            "/win32icon:schematic.ico",
            "/win32manifest:setup.manifest",
            "/resource:package.zip,package.zip",
            "/reference:System.IO.Compression.dll", "/reference:System.IO.Compression.FileSystem.dll",
            "Setup.cs", "AssemblyInfo.cs",
        ]
        r = subprocess.run(cmd, capture_output=True, text=True, cwd=tmp)
        if r.returncode != 0 or not (Path(tmp) / "setup.exe").exists():
            raise RuntimeError("the setup exe did not build:\n" + (r.stdout + r.stderr).strip())
        shutil.copyfile(Path(tmp) / "setup.exe", exe)


def check_ascii(items: list[tuple[str, Path]]) -> None:
    # Windows PowerShell 5.1 reads scripts without a BOM in the ANSI code page: keep them ASCII.
    for name, p in items:
        if p.suffix.lower() in (".ps1", ".cmd", ".vbs"):
            bad = [i for i, b in enumerate(p.read_bytes()) if b > 127]
            if bad:
                sys.exit(f"{name} is not ASCII (byte {bad[0]})")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tag", default="")
    ap.add_argument("--out", default=str(ROOT / "dist"))
    ap.add_argument("--exe", action="store_true", help="fail if the setup exe cannot be built")
    ap.add_argument("--no-exe", action="store_true", help="the zip only")
    a = ap.parse_args()
    v = version()
    if a.tag and a.tag != f"v{v}":
        sys.exit(f"tag {a.tag} does not match web/version.js ({v})")
    items = files()
    for p in (ROOT / "installer" / "setup" / "Setup.cs", ROOT / "installer" / "setup" / "setup.manifest"):
        if p.read_bytes().translate(None, bytes(range(128))):
            sys.exit(f"{p.name} is not ASCII")
    for name, p in items:
        if not p.exists():
            sys.exit(f"missing {p}")
    check_ascii(items)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    (out / "SHA256SUMS.txt").unlink(missing_ok=True)      # none from an earlier build, if this one fails
    zpath = out / f"SchematicEditor-{v}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, p in items:
            info = zipfile.ZipInfo(name, STAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, p.read_bytes())
    built = [zpath]
    exe = out / f"SchematicEditor-Setup-{v}.exe"
    exe.unlink(missing_ok=True)
    if not a.no_exe and (a.exe or csc()):
        try:
            build_exe(zpath, exe, v)
            built.append(exe)
        except RuntimeError as e:
            sys.exit(str(e))
    elif not a.no_exe:
        print("no C# compiler here: the setup exe is left out (it is built on Windows)")
    # the zip's line first: installed editors look for theirs by name
    sums = "".join(f"{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.name}\n" for p in built)
    (out / "SHA256SUMS.txt").write_text(sums, encoding="ascii", newline="\n")
    print(f"{zpath} ({zpath.stat().st_size // 1024} KiB, {len(items)} files)")
    if exe in built:
        print(f"{exe} ({exe.stat().st_size // 1024} KiB)")
    print(sums, end="")


if __name__ == "__main__":
    main()
