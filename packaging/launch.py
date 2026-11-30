"""Entry point for the packaged app (PyInstaller): same as python -m radian_public."""
import sys

from radian_public.__main__ import main

if __name__ == "__main__":
    sys.exit(main())
