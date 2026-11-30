"""Radian Public's window: frameless, fixed size, the UI draws its own title bar.

Serves the UI from the ui folder at app://radian/ and answers /__api/state,
/__api/do and /__win/* (minimize, close, drag, the Live player panel).
"""
from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import parse_qs

from PySide6.QtCore import QBuffer, QByteArray, QFile, QIODevice, QObject, Qt, QUrl, Signal
from PySide6.QtGui import QColor
from PySide6.QtWebEngineCore import (QWebEngineSettings, QWebEngineUrlRequestJob, QWebEngineUrlScheme,
                                     QWebEngineUrlSchemeHandler)
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import QApplication, QMainWindow

from . import APP_NAME
from .paths import log, ui_dir

SCHEME = b"app"
TYPES = {".html": b"text/html", ".js": b"text/javascript", ".css": b"text/css", ".svg": b"image/svg+xml",
         ".png": b"image/png", ".webp": b"image/webp", ".json": b"application/json", ".woff2": b"font/woff2"}
WIDTH, HEIGHT = 1440, 900


def register_scheme() -> None:
    scheme = QWebEngineUrlScheme(SCHEME)
    scheme.setSyntax(QWebEngineUrlScheme.Syntax.Host)
    scheme.setFlags(QWebEngineUrlScheme.Flag.SecureScheme | QWebEngineUrlScheme.Flag.LocalScheme
                    | QWebEngineUrlScheme.Flag.LocalAccessAllowed | QWebEngineUrlScheme.Flag.CorsEnabled
                    | QWebEngineUrlScheme.Flag.FetchApiAllowed)
    QWebEngineUrlScheme.registerScheme(scheme)


class Actions(QObject):
    requested = Signal(str)

    def __init__(self, window: QMainWindow):
        super().__init__()
        self.window = window
        self.grown = 0
        self.requested.connect(self.run, Qt.ConnectionType.QueuedConnection)

    def run(self, action: str) -> None:
        w = self.window
        if action == "minimize":
            w.showMinimized()
        elif action == "close":
            w.close()
        elif action == "drag":
            handle = w.windowHandle()
            if handle is not None:
                handle.startSystemMove()
        elif action.startswith("panel-open-"):
            try:
                extra = max(0, min(800, int(action.removeprefix("panel-open-"))))
            except ValueError:
                return
            if self.grown or not extra:
                return
            screen = w.screen() or QApplication.primaryScreen()
            avail = screen.availableGeometry() if screen else None
            g = w.geometry()
            width = g.width() + extra
            if avail is not None:
                width = min(width, avail.width())
            self.grown = width - g.width()
            x = g.x()
            if avail is not None and x + width > avail.right():
                x = max(avail.left(), avail.right() - width)
            w.setFixedSize(width, g.height())
            w.move(x, g.y())
        elif action == "panel-close" and self.grown:
            g = w.geometry()
            w.setFixedSize(g.width() - self.grown, g.height())
            self.grown = 0

    def state(self) -> dict:
        return {"maximized": False, "panelGrow": self.grown}


class Handler(QWebEngineUrlSchemeHandler):
    def __init__(self, root: Path, actions: Actions):
        super().__init__()
        self.root = root.resolve()
        self.actions = actions
        self.keep: list = []

    def _reply(self, job, mime: bytes, data: bytes) -> None:
        buf = QBuffer()
        buf.setData(data)
        buf.open(QIODevice.OpenModeFlag.ReadOnly)
        self.keep = (self.keep + [buf])[-32:]
        job.reply(mime, buf)

    def requestStarted(self, job: QWebEngineUrlRequestJob) -> None:  # noqa: N802
        url = job.requestUrl()
        rel = url.path().lstrip("/") or "One/index.html"
        if rel == "__win/state":
            return self._reply(job, b"application/json", json.dumps(self.actions.state()).encode())
        if rel.startswith("__win/"):
            self.actions.requested.emit(rel.removeprefix("__win/"))
            return self._reply(job, b"text/plain", b"ok")
        if rel in ("__api/state", "__api/do"):
            from . import snapshot
            try:
                if rel == "__api/state":
                    payload = snapshot.build()
                else:
                    args = {k: (v[0] if v else "") for k, v in parse_qs(url.query()).items()}
                    payload = snapshot.apply(str(args.get("op") or ""), args)
            except Exception as e:
                import traceback
                log(f"{rel} failed:\n{traceback.format_exc()}")
                payload = {"ok": False, "ready": False, "message": str(e)}
            return self._reply(job, b"application/json", json.dumps(payload).encode())
        target = (self.root / rel).resolve()
        try:
            target.relative_to(self.root)
        except ValueError:
            return job.fail(QWebEngineUrlRequestJob.Error.UrlInvalid)
        if not target.is_file():
            return job.fail(QWebEngineUrlRequestJob.Error.UrlNotFound)
        f = QFile(str(target))
        if not f.open(QIODevice.OpenModeFlag.ReadOnly):
            return job.fail(QWebEngineUrlRequestJob.Error.RequestFailed)
        self.keep = (self.keep + [f])[-32:]
        job.reply(QByteArray(TYPES.get(target.suffix.lower(), b"application/octet-stream")), f)


class Window(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle(APP_NAME)
        self.setWindowFlags(Qt.WindowType.Window | Qt.WindowType.FramelessWindowHint)
        width, height = WIDTH, HEIGHT
        screen = QApplication.primaryScreen()
        if screen is not None:
            avail = screen.availableGeometry()
            width, height = min(width, max(1180, avail.width() - 40)), min(height, max(700, avail.height() - 40))
        self.setFixedSize(width, height)
        self.setStyleSheet("QMainWindow { background: #0a0a0b; }")
        view = QWebEngineView()
        self.actions = Actions(self)
        self.handler = Handler(ui_dir(), self.actions)
        view.page().profile().installUrlSchemeHandler(SCHEME, self.handler)
        view.page().setBackgroundColor(QColor("#0a0a0b"))
        view.setContextMenuPolicy(Qt.ContextMenuPolicy.NoContextMenu)
        view.settings().setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, True)
        self.setCentralWidget(view)
        view.load(QUrl("app://radian/One/index.html"))
