"""Where Radian Public keeps its files: %APPDATA%\\Radian Public."""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from . import APP_NAME


def data_dir() -> Path:
    base = os.environ.get("APPDATA") or os.environ.get("LOCALAPPDATA") or str(Path.home())
    path = Path(base) / APP_NAME
    path.mkdir(parents=True, exist_ok=True)
    return path


def ui_dir() -> Path:
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS")) / "ui"
    return Path(__file__).resolve().parents[1] / "ui"


def read_json(name: str, default):
    try:
        return json.loads((data_dir() / name).read_text(encoding="utf-8"))
    except Exception:
        return default


def write_json(name: str, data) -> bool:
    try:
        path = data_dir() / name
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")
        os.replace(tmp, path)
        return True
    except Exception:
        return False


def log(message: str) -> None:
    import time
    try:
        with open(data_dir() / "radian-public.log", "a", encoding="utf-8") as f:
            f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {message}\n")
    except Exception:
        pass
