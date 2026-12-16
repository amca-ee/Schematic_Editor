"""Build the release files: dist/SchematicEditor-X.Y.Z.zip and dist/SHA256SUMS.txt.

    python tools/make_release.py              # the version in web/version.js
    python tools/make_release.py --tag v0.1.0 # also checks that the tag matches it (the release workflow does this)

The zip holds Install.cmd, installer/ (install, launch, uninstall scripts, icon) and app/ (the editor, web/ without the
developer pages). Same input, same zip: file times are fixed and the order is sorted.
"""
import argparse
import hashlib
import re
import sys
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
    a = ap.parse_args()
    v = version()
    if a.tag and a.tag != f"v{v}":
        sys.exit(f"tag {a.tag} does not match web/version.js ({v})")
    items = files()
    for name, p in items:
        if not p.exists():
            sys.exit(f"missing {p}")
    check_ascii(items)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    zpath = out / f"SchematicEditor-{v}.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for name, p in items:
            info = zipfile.ZipInfo(name, STAMP)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, p.read_bytes())
    digest = hashlib.sha256(zpath.read_bytes()).hexdigest()
    (out / "SHA256SUMS.txt").write_text(f"{digest}  {zpath.name}\n", encoding="ascii", newline="\n")
    print(f"{zpath} ({zpath.stat().st_size // 1024} KiB, {len(items)} files)\n{digest}  {zpath.name}")


if __name__ == "__main__":
    main()
