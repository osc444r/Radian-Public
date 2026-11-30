"""Live game state from the Riot client: lobby, agent select (your team only) and in-game.

A player who turned on Hide Name shows as their agent, unless they're in your
party (the game shows you those names too). The enemy team is read once the
match has loaded.
"""
from __future__ import annotations

import base64
import json
import time

from . import content


def _val(payload: dict, key: str, section: str):
    if key in payload:
        return payload.get(key)
    return (payload.get(section) or {}).get(key)


def presence(riot) -> dict:
    """Your own presence: game state, party and queue."""
    data = riot.local("/chat/v4/presences") or {}
    mine, party_of = {}, {}
    for p in data.get("presences") or []:
        if p.get("product") != "valorant" or not p.get("private"):
            continue
        try:
            priv = json.loads(base64.b64decode(p["private"]))
        except Exception:
            continue
        sub = str(p.get("puuid") or "").lower()
        party_of[sub] = str(_val(priv, "partyId", "partyPresenceData") or "")
        if sub == riot.puuid:
            mine = priv
    return {
        "state": str(_val(mine, "sessionLoopState", "matchPresenceData") or "MENUS"),
        "party": str(_val(mine, "partyId", "partyPresenceData") or ""),
        "queue": str(_val(mine, "queueId", "matchPresenceData") or ""),
        "party_of": party_of,
    }


def _identity(p: dict) -> dict:
    ident = p.get("PlayerIdentity") or {}
    return {
        "incognito": bool(ident.get("Incognito")),
        "level": int(ident.get("AccountLevel") or 0),
        "level_hidden": bool(ident.get("HideAccountLevel")),
        "card": str(ident.get("PlayerCardID") or ""),
        "title": str(ident.get("PlayerTitleID") or ""),
    }


_match_cache: dict = {}
_ids: dict = {}          # {"PREGAME"|"INGAME": match id} while you're in that phase
_party: dict = {"at": 0.0, "data": None}
_phase: dict = {"now": ""}
PARTY_EVERY = 5          # seconds between lobby checks in the menus


def _match_id(riot, phase: str, path: str) -> str:
    """The match id for this phase, asked once per match rather than every tick."""
    if not _ids.get(phase):
        _ids[phase] = str((riot.get("glz", path) or {}).get("MatchID") or "")
    return _ids[phase]


def pregame(riot) -> dict | None:
    mid = _match_id(riot, "PREGAME", f"/pregame/v1/players/{riot.puuid}")
    if not mid:
        return None
    m = riot.get("glz", f"/pregame/v1/matches/{mid}")
    if m is None:          # Riot didn't answer, or the match is gone: ask for the id again, keep what we had
        _ids.pop("PREGAME", None)
        hit = _match_cache.get(mid)
        return hit[1] if hit else None
    team = m.get("AllyTeam") or {}
    players = []
    for p in team.get("Players") or []:
        state = str(p.get("CharacterSelectionState") or "").lower()
        players.append({"id": str(p.get("Subject") or "").lower(), "team": "ally",
                        "agent": content.agent(p.get("CharacterID")) if state in ("locked", "selected") else "",
                        "agent_state": "locked" if state == "locked" else "hover" if state == "selected" else "picking",
                        **_identity(p)})
    side = "ATK" if str(team.get("TeamID") or "") == "Red" else "DEF" if team.get("TeamID") else ""
    out = {"id": mid, "phase": "PREGAME", "map": content.map_name(m.get("MapID")),
           "queue": str(m.get("QueueID") or ""), "side": side, "server": "", "players": players}
    _match_cache[mid] = (time.time(), out)
    return out


def coregame(riot) -> dict | None:
    mid = _match_id(riot, "INGAME", f"/core-game/v1/players/{riot.puuid}")
    if not mid:
        # Riot didn't answer: keep showing the match you're in rather than an empty page.
        last = next(iter(_match_cache.values()), None)
        return last[1] if last and last[1].get("phase") == "INGAME" else None
    hit = _match_cache.get(mid)
    if hit and time.time() - hit[0] < 30:
        return hit[1]
    m = riot.get("glz", f"/core-game/v1/matches/{mid}")
    if m is None:
        _ids.pop("INGAME", None)
        return hit[1] if hit else None
    raw = m.get("Players") or []
    mine = next((str(p.get("TeamID")) for p in raw if str(p.get("Subject") or "").lower() == riot.puuid), "")
    players = [{"id": str(p.get("Subject") or "").lower(),
                "team": "ally" if str(p.get("TeamID")) == mine else "enemy",
                "agent": content.agent(p.get("CharacterID")), "agent_state": "locked", **_identity(p)} for p in raw]
    pod = str(m.get("GamePodID") or "")
    out = {"id": mid, "phase": "INGAME", "map": content.map_name(m.get("MapID")),
           "queue": str((m.get("MatchmakingData") or {}).get("QueueID") or ""),
           "side": "ATK" if mine == "Red" else "DEF" if mine else "",
           "server": pod.split("-")[-2].title() if pod.count("-") >= 2 else "", "players": players}
    if not out["players"] and hit:
        return hit[1]
    _match_cache.clear()
    _match_cache[mid] = (time.time(), out)
    return out


def party(riot) -> dict | None:
    if time.time() - _party["at"] < PARTY_EVERY:
        return _party["data"]
    _party["at"] = time.time()
    got = _read_party(riot)
    if got is not False:          # False: Riot didn't answer this time; keep showing the last lobby
        _party["data"] = got
    return _party["data"]


def _read_party(riot):
    """The lobby, None when you're not in one, or False when Riot didn't answer."""
    me = riot.get("glz", f"/parties/v1/players/{riot.puuid}")
    if me is None:
        return False
    pid = me.get("CurrentPartyID")
    if not pid:
        return None
    p = riot.get("glz", f"/parties/v1/parties/{pid}")
    if p is None:
        return False
    members = [{"id": str(x.get("Subject") or "").lower(), "team": "ally", "agent": "", "agent_state": "",
                "owner": bool(x.get("IsOwner")), **_identity(x)} for x in p.get("Members") or []]
    mm = p.get("MatchmakingData") or {}
    queueing = str(p.get("State") or "").upper() == "MATCHMAKING"
    return {"id": pid, "phase": "", "queue": str(mm.get("QueueID") or ""), "players": members,
            "queueing": queueing, "since": _queue_since(queueing, p.get("QueueEntryTime"))}


_queue = {"seen": 0.0, "logged": False}


def _queue_since(queueing: bool, raw) -> float:
    """When you started queueing. Riot's time when it makes sense; otherwise when Radian Public
    first saw you queueing, so the timer always counts."""
    if not queueing:
        _queue["seen"] = 0.0
        return 0.0
    now = time.time()
    if not _queue["seen"]:
        _queue["seen"] = now
    t = _entry_time(raw)
    if not _queue["logged"]:
        _queue["logged"] = True
        from .paths import log
        log(f"queue time from Riot: {raw!r} -> {round(now - t) if t else 'unreadable'}s ago")
    if t and 0 <= now - t < 3 * 3600:
        return t
    return _queue["seen"]


def _entry_time(raw) -> float:
    """Riot's queue entry time is UTC, written like 2026.11.30-04.12.09."""
    text = str(raw or "").strip()
    if not text or text.startswith("0001"):
        return 0.0
    try:
        import calendar
        from datetime import datetime
        for fmt, n in (("%Y.%m.%d-%H.%M.%S", 19), ("%Y-%m-%dT%H:%M:%S", 19)):
            try:
                return float(calendar.timegm(datetime.strptime(text[:n], fmt).timetuple()))
            except ValueError:
                continue
    except Exception:
        pass
    return 0.0


def read(riot) -> dict:
    """{"state", "match"|None, "party"|None, "presence"}"""
    pres = presence(riot)
    state = pres["state"]
    for phase in list(_ids):
        if phase != state:
            _ids.pop(phase, None)    # left that phase: next match gets a fresh id
    if state != _phase["now"]:
        _phase["now"] = state
        _match_cache.clear()         # never show the last match while the next one loads
    if state != "MENUS":
        _party["at"] = 0.0           # back in the menus: check the lobby straight away
    match = None
    if state == "PREGAME":
        match = pregame(riot)
    elif state == "INGAME":
        match = coregame(riot)
    lobby = party(riot) if state == "MENUS" else None
    return {"state": state, "match": match, "party": lobby, "presence": pres}
