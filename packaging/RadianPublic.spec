# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller onedir build for Radian Public: dist/Radian Public/Radian Public.exe."""

import fnmatch
from pathlib import Path

ROOT = Path(SPECPATH).resolve().parent
VRFKIT = ROOT / "vendor" / "vrfkit"
if not (VRFKIT / "vrfkit.exe").is_file():
    raise SystemExit("vendor/vrfkit/vrfkit.exe is missing: run tools\\build_vrfkit.bat first (Review needs it).")

a = Analysis(
    [str(ROOT / "packaging" / "launch.py")],
    pathex=[str(ROOT)],
    binaries=[],
    datas=[
        (str(ROOT / "ui"), "ui"),
        # Review's replay reader (vrfkit, Apache-2.0) with its LICENSE and NOTICE.md.
        (str(VRFKIT), "vrfkit"),
    ],
    hiddenimports=[
        "radian_public", "radian_public.__main__", "radian_public.content", "radian_public.engine",
        "radian_public.history", "radian_public.live", "radian_public.paths", "radian_public.players",
        "radian_public.replays", "radian_public.riot", "radian_public.scoreboard", "radian_public.snapshot",
        "radian_public.window",
        "PySide6.QtWebEngineWidgets", "PySide6.QtWebEngineCore",
        "numpy", "pyarrow", "pyarrow.parquet", "pyarrow.compute",
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=["tkinter", "pytest", "unittest",
              # pyarrow parts Review never uses (network service, cloud storage, query plans).
              "pyarrow.flight", "pyarrow._flight", "pyarrow._s3fs", "pyarrow.substrait",
              "pyarrow._substrait", "pyarrow.tests"],
    noarchive=False,
)

# Trim pyarrow: Flight, S3 and Substrait libraries, and headers/sources only needed to build against it.
_PA_DROP = ("arrow_flight*", "_flight*", "arrow_s3*", "_s3fs*", "arrow_substrait*", "_substrait*",
            "*.lib", "*.pxd", "*.pxi", "*.pyx", "*.h", "*.cc")


def _keep(entry):
    parts = str(entry[0]).replace("\\", "/").split("/")
    if parts[0] != "pyarrow":
        return True
    if len(parts) > 2 and parts[1] in ("include", "tests", "src"):
        return False
    return not any(fnmatch.fnmatch(parts[-1], pat) for pat in _PA_DROP)


a.binaries = [e for e in a.binaries if _keep(e)]
a.datas = [e for e in a.datas if _keep(e)]

pyz = PYZ(a.pure, a.zipped_data)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="Radian Public",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=False,
    console=False,
    disable_windowed_traceback=False,
    icon=str(ROOT / "assets" / "Radian Public.ico"),
    version=str(ROOT / "packaging" / "version_info.txt"),
    manifest=str(ROOT / "packaging" / "Radian Public.manifest"),
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    upx_exclude=[],
    name="Radian Public",
)
