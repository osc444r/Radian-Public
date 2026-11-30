"""The Riot client on this PC: who you are, which region, and Riot's game services.

Everything here is what the VALORANT client itself asks for. Requests are spaced
out and back off when Riot says so, so Radian never competes with the game.
"""
from __future__ import annotations

import base64
import json
import os
import re
import threading
import time
from pathlib import Path

import requests
import urllib3

from .paths import log

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

PLATFORM = base64.b64encode(json.dumps({
    "platformType": "PC", "platformOS": "Windows", "platformOSVersion": "10.0.19042.1.256.64bit",
    "platformChipset": "Unknown",
}).encode()).decode()

# Riot's allowance for ranks and matches (pd) is shared with VALORANT itself, and it's small:
# at most WINDOW_MAX requests in any WINDOW seconds, one every GAP seconds at least. After Riot
# says slow down, the gap doubles (up to MAX_GAP) and only creeps back after a quiet spell.
GAP, MAX_GAP = 1.5, 6.0
GLZ_GAP = 0.25       # live-game requests: their own allowance, never held up by pd
WINDOW, WINDOW_MAX = 30, 18
CALM_AFTER = 120     # seconds without a slow-down before the gap shrinks again
TIMEOUT = 8


class NotRunning(Exception):
    """The Riot client isn't running (or VALORANT isn't signed in)."""


def _lockfile() -> Path:
    return Path(os.environ.get("LOCALAPPDATA", "")) / "Riot Games" / "Riot Client" / "Config" / "lockfile"


def _shooter_log() -> Path:
    return Path(os.environ.get("LOCALAPPDATA", "")) / "VALORANT" / "Saved" / "Logs" / "ShooterGame.log"


def parse_lockfile(text: str) -> dict:
    name, pid, port, password, protocol = text.strip().split(":")[:5]
    return {"port": int(port), "password": password, "protocol": protocol}


def parse_log(text: str) -> dict:
    """Region, shard and client version from VALORANT's own log."""
    out = {}
    m = re.search(r"https://glz-(.+?)-1\.(.+?)\.a\.pvp\.net", text)
    if m:
        out["region"], out["shard"] = m.group(1), m.group(2)
    m = re.search(r"CI server version: (release-[\w.\-]+)", text)
    if m:
        # release-13.10-shipping-18-5893614 -> release-13.10-shipping-18-5893614 (sent as-is)
        out["version"] = m.group(1)
    return out


def _published_version() -> str:
    """VALORANT's current client version from valorant-api.com, for when the game's log doesn't have it."""
    try:
        data = requests.get("https://valorant-api.com/v1/version", timeout=8).json().get("data") or {}
        return str(data.get("riotClientVersion") or "")
    except Exception:
        return ""


class Riot:
    def __init__(self):
        self._lock = threading.Lock()
        self._next = {"pd": 0.0, "glz": 0.0}
        self._until = {"pd": 0.0, "glz": 0.0}
        self._hold_until = 0.0
        self._gap = GAP
        self._limited_at = 0.0
        self._local = None
        self._auth = None
        self._auth_at = 0.0
        self.puuid = ""
        self.switched = False
        self.region = ""
        self.shard = ""
        self.version = ""
        self.sent: list[float] = []

    # ------------------------------------------------------------ local client
    def connect(self) -> None:
        try:
            lock = parse_lockfile(_lockfile().read_text(encoding="utf-8"))
        except Exception as e:
            raise NotRunning("the Riot client isn't running") from e
        self._local = lock
        try:
            info = parse_log(_shooter_log().read_text(encoding="utf-8", errors="ignore"))
        except Exception:
            info = {}
        self.region = info.get("region", self.region)
        self.shard = info.get("shard", self.shard)
        self.version = info.get("version", self.version)
        if not self.version:
            self.version = _published_version()
        self._refresh_auth()

    def local(self, path: str, method: str = "GET"):
        if not self._local:
            self.connect()
        lock = self._local
        url = f"https://127.0.0.1:{lock['port']}{path}"
        auth = base64.b64encode(f"riot:{lock['password']}".encode()).decode()
        try:
            r = requests.request(method, url, headers={"Authorization": f"Basic {auth}"}, verify=False, timeout=TIMEOUT)
        except requests.RequestException as e:
            self._local = None
            raise NotRunning("the Riot client isn't answering") from e
        if r.status_code != 200:
            if r.status_code != 404:
                log(f"local {path.split('?')[0]}: Riot client said {r.status_code} {r.text[:200]}")
            return None
        try:
            return r.json()
        except ValueError:
            return None

    def _refresh_auth(self) -> None:
        tokens = self.local("/entitlements/v1/token")
        if not tokens or not tokens.get("accessToken"):
            raise NotRunning("the Riot client isn't signed in")
        self._auth = tokens
        self._auth_at = time.time()
        puuid = str(tokens.get("subject") or "").lower()
        if self.puuid and puuid != self.puuid:
            self.switched = True   # signed in to a different account: the engine starts over
        self.puuid = puuid

    def _headers(self) -> dict:
        if not self._auth or time.time() - self._auth_at > 300:
            self._refresh_auth()
        return {
            "Authorization": f"Bearer {self._auth['accessToken']}",
            "X-Riot-Entitlements-JWT": self._auth.get("token", ""),
            "X-Riot-ClientPlatform": PLATFORM,
            "X-Riot-ClientVersion": self.version,
        }

    # ------------------------------------------------------------ Riot's servers
    def _url(self, kind: str, path: str) -> str:
        if kind == "pd":
            return f"https://pd.{self.shard}.a.pvp.net{path}"
        return f"https://glz-{self.region}-1.{self.shard}.a.pvp.net{path}"

    def _slot(self, kind: str = "pd", urgent: bool = False) -> bool:
        """Waits for this request's turn. pd (ranks, matches, names) is capped at WINDOW_MAX per WINDOW
        seconds; glz (the live game) is only spaced, so the Live page never waits behind rank lookups."""
        with self._lock:
            now = time.time()
            if now < self._until.get(kind, 0.0):
                return False
            if kind == "pd" and not urgent and now < self._hold_until:
                return False
            if self._gap > GAP and now - self._limited_at > CALM_AFTER:
                self._gap = max(GAP, self._gap * 0.75)
                self._limited_at = now
            nxt = self._next.get(kind, 0.0)
            wait = max(0.0, nxt - now)
            if kind == "pd":
                recent = [t for t in self.sent if t > now + wait - WINDOW]
                if len(recent) >= WINDOW_MAX:
                    wait = max(wait, recent[-WINDOW_MAX] + WINDOW - now)
                self.sent.append(now + wait)
                self.sent = self.sent[-200:]
            self._next[kind] = max(now + wait, nxt) + (self._gap if kind == "pd" else GLZ_GAP)
        if wait:
            time.sleep(wait)
        return True

    def get(self, kind: str, path: str, method: str = "GET", body=None, urgent: bool = False):
        """Riot JSON, or None (not found, rate-limited, or Riot failing)."""
        if not self.shard:
            self.connect()
        lane = "pd" if kind == "pd" else "glz"
        if not self._slot(lane, urgent):
            return None
        try:
            r = requests.request(method, self._url(kind, path), headers=self._headers(), json=body, timeout=TIMEOUT)
        except requests.RequestException as e:
            log(f"{kind} {path} failed: {e}")
            return None
        if r.status_code in (401, 403):
            log(f"{kind} {path.split('?')[0]}: Riot said {r.status_code}, signing in again")
            self._auth = None
            return None
        if r.status_code == 429:
            try:
                wait = int(float(r.headers.get("Retry-After") or 20))
            except ValueError:
                wait = 20
            with self._lock:
                self._until[lane] = time.time() + min(120, max(5, wait))
                if lane == "pd":
                    self._gap = min(MAX_GAP, self._gap * 2)
                    self._limited_at = time.time()
            log(f"Riot rate limit ({kind} {path.split('?')[0]}): waiting {wait}s, then one request every {self._gap:g}s")
            return None
        if r.status_code != 200:
            if r.status_code != 404:
                log(f"{kind} {path.split('?')[0]}: Riot said {r.status_code} {r.text[:200]}")
            return None
        try:
            return r.json()
        except ValueError:
            return None

    def hold(self, seconds: float, why: str) -> None:
        """No rank or match requests for a while (the live game keeps updating). Used while VALORANT
        loads a match and right after one ends: the game is using Riot's allowance then, and asking
        at the same time is what makes Riot pause everything for a minute."""
        with self._lock:
            self._hold_until = max(self._hold_until, time.time() + seconds)
        log(f"holding rank lookups {seconds:g}s: {why}")

    def limited(self) -> bool:
        """True while Riot has asked for a pause on ranks and matches."""
        return time.time() < max(self._until.get("pd", 0.0), self._hold_until)

    def per_minute(self) -> int:
        now = time.time()
        return sum(1 for t in self.sent if now - t < 60)
