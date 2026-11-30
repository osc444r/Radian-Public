"""Agent, map and season names from valorant-api.com (public game data), cached for a day."""
from __future__ import annotations

import time

import requests

from .paths import read_json, write_json

TIERS = ["Unranked", "Unused 1", "Unused 2",
         "Iron 1", "Iron 2", "Iron 3", "Bronze 1", "Bronze 2", "Bronze 3",
         "Silver 1", "Silver 2", "Silver 3", "Gold 1", "Gold 2", "Gold 3",
         "Platinum 1", "Platinum 2", "Platinum 3", "Diamond 1", "Diamond 2", "Diamond 3",
         "Ascendant 1", "Ascendant 2", "Ascendant 3", "Immortal 1", "Immortal 2", "Immortal 3", "Radiant"]
SHORT = {"Iron": "Iron", "Bronze": "Bronze", "Silver": "Silver", "Gold": "Gold", "Platinum": "Plat",
         "Diamond": "Dia", "Ascendant": "Asc", "Immortal": "Imm", "Radiant": "Radiant"}
QUEUES = {"competitive": "Competitive", "unrated": "Unrated", "swiftplay": "Swiftplay", "spikerush": "Spike Rush",
          "deathmatch": "Deathmatch", "hurm": "Team Deathmatch", "ggteam": "Escalation", "onefa": "Replication",
          "premier": "Premier", "snowball": "Snowball Fight", "": "Custom"}

_mem: dict = {}


def tier_name(tier) -> str:
    try:
        t = int(tier or 0)
    except (TypeError, ValueError):
        return ""
    return TIERS[t] if 3 <= t < len(TIERS) else ""


def tier_short(tier) -> str:
    name = tier_name(tier)
    if not name:
        return ""
    base, _, n = name.partition(" ")
    return f"{SHORT.get(base, base)} {n}".strip()


def queue_name(q: str) -> str:
    q = str(q or "").lower()
    return QUEUES.get(q, q.title() if q else "Custom")


def _load() -> dict:
    # Keep for an hour; if the download failed (no agents), try again after 5 minutes.
    keep = 3600 if (_mem.get("data") or {}).get("agents") else 300
    if _mem.get("at", 0) > time.time() - keep and _mem.get("data"):
        return _mem["data"]
    cached = read_json("content.json", {})
    if (cached.get("at", 0) > time.time() - 86400 and cached.get("agents") and "roles" in cached
            and all("name" in x for x in cached.get("seasons") or [])):
        _mem.update(at=time.time(), data=cached)
        return cached
    data = {"at": time.time(), "agents": {}, "roles": {}, "maps": {}, "seasons": []}
    try:
        ag = requests.get("https://valorant-api.com/v1/agents?isPlayableCharacter=true", timeout=8).json().get("data", [])
        data["agents"] = {a["uuid"].lower(): a["displayName"] for a in ag}
        data["roles"] = {a["displayName"]: ((a.get("role") or {}).get("displayName") or "") for a in ag}
        mp = requests.get("https://valorant-api.com/v1/maps", timeout=8).json().get("data", [])
        data["maps"] = {m["mapUrl"].lower(): m["displayName"] for m in mp if m.get("mapUrl")}
        se = requests.get("https://valorant-api.com/v1/seasons", timeout=8).json().get("data", [])
        data["seasons"] = [{"id": s["uuid"], "type": s.get("type") or "", "start": s.get("startTime") or "",
                            "end": s.get("endTime") or "", "parent": s.get("parentUuid") or "",
                            "name": s.get("displayName") or ""} for s in se]
        write_json("content.json", data)
    except Exception:
        if cached.get("agents"):
            data = cached
    _mem.update(at=time.time(), data=data)
    return data


def role(agent_name: str) -> str:
    return (_load().get("roles") or {}).get(agent_name, "")


# Episode 5 added Ascendant, moving every tier from 21 up by three. Acts before it used the old numbers.
NEW_TIERS_FROM = "2022-06-22"


def tier_in_act(tier: int, act_id: str) -> int:
    """A tier from any act, in today's numbering."""
    start = next((s["start"] for s in _load()["seasons"] if s["id"] == act_id), "")
    if start and start < NEW_TIERS_FROM and tier >= 21:
        return tier + 3
    return tier


_ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6}


def _short(name: str, word: str, letter: str) -> str:
    """"EPISODE 9" -> "E9", "ACT III" -> "A3"; other names ("V25") stay as they are."""
    text = str(name or "").strip().upper()
    if text.startswith(word):
        rest = text[len(word):].strip()
        return f"{letter}{_ROMAN.get(rest, rest)}"
    return text.title() if len(text) > 4 else text


def act_label(act_id: str) -> str:
    """Short name of an act, like "E9 A3", or "" when unknown."""
    seasons = {s["id"]: s for s in _load()["seasons"]}
    act = seasons.get(act_id)
    if not act:
        return ""
    ep = seasons.get(act.get("parent") or "", {})
    a = _short(act.get("name", ""), "ACT", "A")
    e = _short(ep.get("name", ""), "EPISODE", "E")
    return f"{e} {a}".strip()


def agent(uuid: str) -> str:
    return _load()["agents"].get(str(uuid or "").lower(), "")


def map_name(map_id: str) -> str:
    return _load()["maps"].get(str(map_id or "").lower(), "") or str(map_id or "").rstrip("/").rsplit("/", 1)[-1]


def current_act() -> dict:
    """{id, end} of the act running now, or {}."""
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat()
    for s in _load()["seasons"]:
        if "Act" in s["type"] and s["start"] <= now < s["end"]:
            return s
    return {}
