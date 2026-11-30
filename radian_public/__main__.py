"""Start Radian Public: python -m radian_public"""
import sys


def _log_crashes() -> None:
    import threading
    import traceback

    from .paths import log

    def hook(kind, value, tb):
        log("crash:\n" + "".join(traceback.format_exception(kind, value, tb)))
    sys.excepthook = hook
    threading.excepthook = lambda a: hook(a.exc_type, a.exc_value, a.exc_traceback)


def main() -> int:
    _log_crashes()
    from PySide6.QtWidgets import QApplication

    from .engine import Engine
    from .window import Window, register_scheme

    register_scheme()
    app = QApplication(sys.argv)
    app.setApplicationName("Radian Public")
    engine = Engine()
    engine.start()
    win = Window()
    win.show()
    code = app.exec()
    engine.stop()
    return code


if __name__ == "__main__":
    sys.exit(main())
