"""The background worker: reads the Riot client every few seconds and keeps STATE current.

Order of work, so live things come first: the game state, then ranks for the
players on screen (your team first), then their last few games, then your own
match history (only in the menus).
"""
from __future__ import annotations

import threading
import time
import traceback

from . import VERSION, content, history, live, players
from .paths import log, read_json
from .riot import NotRunning, Riot

STATE: dict = {"connected": False, "error": "", "live": None, "matches": [], "you": {}, "profiles": {},
               "names": {}, "updated": 0.0, "history": {"loading": False, "done": 0, "total": 0}}
LOCK = threading.Lock()
# Seconds without rank lookups while VALORANT loads a match, and after one ends.
MATCH_LOAD_HOLD, AFTER_MATCH_HOLD = 12, 20
# Free-for-all queues: no teams, everyone in one list.
FREE_FOR_ALL = {"deathmatch"}


class Engine:
    def __init__(self):
        self.riot = Riot()
        self._stop = False
        self._history_at = 0.0
        self._you_at = 0.0
        self._said = ""
        self._last_state = ""
        self._history_busy = False

    def start(self):
        with LOCK:
            STATE["_riot"] = self.riot
        log(f"Radian Public {VERSION} starting")
        threading.Thread(target=players.prune, daemon=True).start()
        threading.Thread(target=self._run, daemon=True, name="radian-public").start()
        threading.Thread(target=self._history_run, daemon=True, name="radian-public-history").start()

    def stop(self):
        self._stop = True

    def _say(self, line: str):
        """Log a line once, until something different happens."""
        if line != self._said:
            self._said = line
            log(line)

    def _run(self):
        while not self._stop:
            try:
                self._tick()
                with LOCK:
                    STATE["connected"], STATE["error"] = True, ""
            except NotRunning as e:
                self._say(f"waiting for VALORANT: {e}")
                with LOCK:
                    STATE["connected"], STATE["error"] = False, str(e)
                time.sleep(5)
            except Exception:  # never die: log and keep going
                self._say("engine error:\n" + traceback.format_exc())
                time.sleep(3)
            time.sleep(2)

    def _history_run(self):
        """Your past games, on their own so they never hold up Live."""
        while not self._stop:
            time.sleep(1)
            riot = self.riot
            with LOCK:
                state = ((STATE.get("live") or {}).get("state")) or ""
                ok = STATE.get("connected")
            if not ok or not riot.puuid or riot.limited():
                continue
            if self._history_at and (state != "MENUS" or time.time() - self._history_at < 120):
                continue
            self._history_at = time.time()
            try:
                def shown(ms, done, total):
                    with LOCK:
                        STATE["history"] = {"loading": done < total, "done": done, "total": total}
                        if len(ms) >= len(STATE["matches"]) or not STATE["matches"]:
                            STATE["matches"] = [{k: v for k, v in m.items() if k != "_party"} for m in ms]
                ms = history.load(riot, riot.puuid, shown)
                with LOCK:
                    if ms or not STATE["matches"]:
                        STATE["matches"] = ms
                    STATE["history"] = {"loading": False, "done": len(ms), "total": len(ms)}
                log(f"match history: {len(ms)} games")
            except NotRunning:
                self._history_at = 0.0
            except Exception:
                log("match history failed:\n" + traceback.format_exc())
                with LOCK:
                    STATE["history"] = {"loading": False, "done": 0, "total": 0, "error": True}
                self._history_at = time.time() - 90  # try again in 30 s

    def _tick(self):
        riot = self.riot
        if riot.switched:
            riot.switched = False
            log(f"signed in to a different account ({riot.puuid[:8]}…): starting over")
            players.reset()
            with LOCK:
                STATE.update({"matches": [], "profiles": {}, "live": None,
                              "history": {"loading": False, "done": 0, "total": 0}})
            self._history_at = self._you_at = 0.0
        if not riot.puuid:
            riot.connect()
            log(f"connected: shard {riot.shard or '?'}, region {riot.region or '?'}, "
                f"client {riot.version or '?'}, account {riot.puuid[:8]}…")
            if not riot.shard:
                log("couldn't find your region in VALORANT's log; open VALORANT once and it will appear")
        act = content.current_act().get("id", "")
        with LOCK:
            STATE["you"] = {"puuid": riot.puuid, "act": act, "actEnd": content.current_act().get("end", ""),
                            "actStart": content.current_act().get("start", ""),
                            "region": riot.region}
        now = live.read(riot)
        if self._last_state in ("INGAME", "PREGAME") and now["state"] == "MENUS":
            self._history_at = 0.0     # a match just ended (or was dodged): show it in Matches
            self._you_at = 0.0         # and your new rank on Home
            if self._last_state == "INGAME":
                riot.hold(AFTER_MATCH_HOLD, "the game is loading your RR")
        if self._last_state and self._last_state != "INGAME" and now["state"] == "INGAME":
            riot.hold(MATCH_LOAD_HOLD, "the game is loading the match")
        self._last_state = now["state"]
        self._say(f"game state: {now['state'] or 'unknown'}")
        match = now.get("match") or now.get("party")
        # Names, except for players hiding theirs (your own party's names always show).
        my_party = now["presence"].get("party")
        party_of = now["presence"].get("party_of") or {}
        show = [p["id"] for p in (match or {}).get("players") or []
                if not p.get("incognito") or p["id"] == riot.puuid or (my_party and party_of.get(p["id"]) == my_party)]
        known = players.names(riot, show + [riot.puuid])
        if now["state"] == "INGAME" and match and match.get("id"):
            players.remember_visible(match["id"], show)
        with LOCK:
            STATE["live"] = now
            STATE["names"].update({k: v for k, v in known.items() if v[0]})
        # You first, so Home has your rank straight away.
        if now["state"] == "MENUS" and time.time() - self._you_at > 120:
            self._you_at = time.time()
            players.forget(riot.puuid)
        self._profile(riot.puuid, act, players.RECENT_GAMES)
        # Then everyone on screen, allies first, one step at a time: every rank, then every
        # player's recent results, then K/D and headshots from their last ranked games (2 in
        # Deathmatch, where there are 13 other players; 3 elsewhere).
        ordered = sorted((match or {}).get("players") or [], key=lambda p: (p.get("team") != "ally", p["id"] != riot.puuid))
        ids = [p["id"] for p in ordered if p["id"]]
        queue = str((match or {}).get("queue") or "").lower()
        detailed = 2 if queue in FREE_FOR_ALL else players.DETAILED
        for level in (players.RANK, players.RECENT_GAMES, players.FULL):
            for pid in ids:
                if riot.limited():
                    return             # Riot asked for a pause: pick up from here next tick
                self._profile(pid, act, level, detailed)
        with LOCK:
            STATE["updated"] = time.time()
            keep = set(ids) | {riot.puuid}
            if len(STATE["profiles"]) > 60:   # only the players on screen are shown
                STATE["profiles"] = {k: v for k, v in STATE["profiles"].items() if k in keep}

    def _profile(self, puuid, act, level, detailed=players.DETAILED):
        data = players.profile(self.riot, puuid, act, level, detailed)
        if data is not None:
            with LOCK:
                STATE["profiles"][puuid] = {**data, "full": level >= players.FULL}


def prefs() -> dict:
    return read_json("settings.json", {})
