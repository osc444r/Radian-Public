"""What Radian Public knows about a player: rank, peak, and their last few ranked games.

Per player: one rank request and one recent-games request (cached for 10 minutes),
plus details for their last 3 games (cached on disk forever: a finished match
never changes). Names come from Riot's name service; players with Hide Name on
show as their agent.
"""
from __future__ import annotations

import gzip
import json
import os
import threading
import time

from . import content
from .paths import data_dir, read_json, write_json

RECENT = 5          # last ranked games shown per player
DETAILED = 3        # of those, how many to read in full (K/D, headshots)
TTL = 600

_lock = threading.Lock()
_cache: dict = {}
_names: dict = {}


KEEP_FILES = 3000  # saved matches (~35 KB each); the least recently used go first


VISIBLE_KEEP = 300   # matches remembered


def remember_visible(match_id: str, puuids: list) -> None:
    """Who in this match wasn't hiding their name, seen live. Their names can show on its scoreboard later;
    a finished match's data doesn't say who hid, so players not seen live stay as their agent."""
    if not match_id or not puuids:
        return
    with _lock:
        data = read_json("visible.json", {})
        if sorted(data.get(match_id) or []) == sorted(puuids):
            return
        data[match_id] = sorted(set(puuids))
        if len(data) > VISIBLE_KEEP:
            for k in list(data)[:len(data) - VISIBLE_KEEP]:
                data.pop(k, None)
        write_json("visible.json", data)


def visible(match_id: str) -> set:
    return set(read_json("visible.json", {}).get(match_id) or [])


def reset() -> None:
    """Forget everything read for the last account (names stay: they're the same for everyone)."""
    with _lock:
        _cache.clear()


def prune() -> None:
    try:
        files = sorted((data_dir() / "matches").glob("*.json.gz"), key=lambda f: f.stat().st_mtime)
        for f in files[:-KEEP_FILES]:
            f.unlink()
    except Exception:
        pass


def _match_path(mid: str):
    folder = data_dir() / "matches"
    folder.mkdir(exist_ok=True)
    return folder / f"{''.join(c for c in mid if c.isalnum() or c == '-')}.json.gz"


def match_details(riot, mid: str):
    """Riot's match details, read once and kept on this PC."""
    path = _match_path(mid)
    try:
        with gzip.open(path, "rt", encoding="utf-8") as f:
            data = json.load(f)
        try:
            os.utime(path)       # recently used: kept when old matches are cleared out
        except OSError:
            pass
        return data
    except Exception:
        pass
    if riot is None:
        return None
    data = riot.get("pd", f"/match-details/v1/matches/{mid}")
    if isinstance(data, dict) and data.get("matchInfo", {}).get("isCompleted", True) is not False and data.get("players"):
        slim = {"matchInfo": data.get("matchInfo"), "players": data.get("players"), "teams": data.get("teams"),
                "roundResults": data.get("roundResults")}
        try:
            with gzip.open(path, "wt", encoding="utf-8") as f:
                json.dump(slim, f, separators=(",", ":"))
        except Exception:
            pass
        return slim
    return None


def names(riot, puuids: list[str]) -> dict:
    """{puuid: (name, tag)} for players not cached yet. One request for up to 50."""
    want = [p for p in puuids if p and p not in _names]
    if want and riot is not None:
        # One request for everyone's names: allowed through a hold, so names show as soon as a match loads.
        data = riot.get("pd", "/name-service/v2/players", "PUT", want[:50], urgent=True) or []
        for row in data if isinstance(data, list) else []:
            if isinstance(row, dict) and row.get("Subject"):
                _names[str(row["Subject"]).lower()] = (str(row.get("GameName") or ""), str(row.get("TagLine") or ""))
    return {p: _names.get(p, ("", "")) for p in puuids}


def rank(riot, puuid: str, act_id: str) -> dict | None:
    """None when Riot didn't answer (try again later); a player who hasn't played ranked still gets a dict."""
    data = riot.get("pd", f"/mmr/v1/players/{puuid}")
    if data is None:
        return None
    seasons = (((data.get("QueueSkills") or {}).get("competitive") or {}).get("SeasonalInfoBySeasonID") or {})
    cur = seasons.get(act_id) or {}
    tier, rr = int(cur.get("CompetitiveTier") or 0), int(cur.get("RankedRating") or 0)
    if not tier:
        latest = data.get("LatestCompetitiveUpdate") or {}
        if latest.get("SeasonID") == act_id:
            tier, rr = int(latest.get("TierAfterUpdate") or 0), int(latest.get("RankedRatingAfterUpdate") or 0)
    peak, peak_act = 0, ""
    for sid, info in seasons.items():
        for t in (info.get("WinsByTier") or {}).keys():
            try:
                tier_now = content.tier_in_act(int(t), sid)
            except ValueError:
                continue
            if tier_now > peak:
                peak, peak_act = tier_now, sid
    games = int(cur.get("NumberOfGames") or 0)
    wins = int(cur.get("NumberOfWins") or 0)
    return {"tier": tier, "rr": rr, "peak": peak, "peakAct": content.act_label(peak_act), "games": games, "wins": wins,
            "leaderboard": int(cur.get("LeaderboardRank") or 0)}


def recent(riot, puuid: str) -> list | None:
    data = riot.get("pd", f"/mmr/v1/players/{puuid}/competitiveupdates?startIndex=0&endIndex={RECENT}&queue=competitive")
    if data is None:
        return None
    out = []
    for m in data.get("Matches") or []:
        earned = m.get("RankedRatingEarned")
        out.append({"id": m.get("MatchID"), "rr": earned, "start": m.get("MatchStartTime"),
                    "map": content.map_name(m.get("MapID"))})
    return out


def detail_stats(riot, puuid: str, games: list, count: int = DETAILED, strict: bool = True) -> dict:
    """K/D, headshot %, ACS, results and agents over the last few games (read in full).
    Raises LookupError when Riot didn't send one of them, so it's tried again later."""
    k = d = head = shots = score = rounds = 0
    results, agents = [], {}
    for g in games[:count]:
        if not g.get("id"):
            continue
        m = match_details(riot, g["id"])
        if not m:
            if strict:
                raise LookupError(g["id"])
            continue
        me = next((p for p in m.get("players") or [] if str(p.get("subject") or "").lower() == puuid), None)
        if not me:
            continue
        st = me.get("stats") or {}
        k += int(st.get("kills") or 0)
        d += int(st.get("deaths") or 0)
        score += int(st.get("score") or 0)
        rounds += int(st.get("roundsPlayed") or 0)
        for rnd in m.get("roundResults") or []:
            for ps in rnd.get("playerStats") or []:
                if str(ps.get("subject") or "").lower() != puuid:
                    continue
                for dmg in ps.get("damage") or []:
                    head += int(dmg.get("headshots") or 0)
                    shots += int(dmg.get("headshots") or 0) + int(dmg.get("bodyshots") or 0) + int(dmg.get("legshots") or 0)
        team = me.get("teamId")
        won = next((t.get("won") for t in m.get("teams") or [] if t.get("teamId") == team), None)
        results.append("W" if won else "L" if won is False else "D")
        a = content.agent(me.get("characterId"))
        if a:
            agents[a] = agents.get(a, 0) + 1
    return {
        "kd": round(k / d, 2) if d else (float(k) if k else None),
        "hs": round(head / shots * 100) if shots else None,
        "acs": round(score / rounds) if rounds else None,
        "detailed": len(results),
        "mains": [{"agent": a, "games": n, "wins": 0} for a, n in sorted(agents.items(), key=lambda kv: -kv[1])],
    }


RANK, RECENT_GAMES, FULL = 1, 2, 3   # how much of a player's card has been read
RETRY = 20                          # seconds before asking Riot again after it didn't answer


def forget(puuid: str) -> None:
    """Read this player again next time (your own card, refreshed in the menus)."""
    with _lock:
        hit = _cache.get(puuid)
        if hit:
            hit["at"] = 0.0


def known(puuid: str) -> dict:
    """What's been read for this player so far: {"level", "data"}."""
    with _lock:
        hit = _cache.get(puuid)
        if hit and time.time() - hit["at"] < TTL:
            return hit
    return {"level": 0, "data": {}, "at": 0.0, "failed": 0.0}


def profile(riot, puuid: str, act_id: str, level: int = FULL, detailed: int = DETAILED) -> dict | None:
    """Reads a player's card up to `level`, one step at a time. Cached for 10 minutes.
    Returns the card, or None when nothing new was read (already done, or Riot didn't answer)."""
    hit = known(puuid)
    if hit["level"] >= level or time.time() - hit.get("failed", 0.0) < RETRY:
        return None
    data = dict(hit["data"])
    have = hit["level"]
    games = data.get("_games")
    try:
        if have < RANK:
            r = rank(riot, puuid, act_id)
            if r is None:
                raise LookupError
            data.update(r)
            have = RANK
        if have < RECENT_GAMES and level >= RECENT_GAMES:
            games = recent(riot, puuid)
            if games is None:
                raise LookupError
            data["_games"] = games
            data["recent"] = ["W" if (g["rr"] or 0) > 0 else "L" if (g["rr"] or 0) < 0 else "D" for g in games]
            data["rrDelta"] = games[0]["rr"] if games else None
            have = RECENT_GAMES
        if have < FULL and level >= FULL:
            # After 3 tries, use the games Riot did send rather than asking forever.
            data.update(detail_stats(riot, puuid, games or [], detailed, strict=hit.get("fails", 0) < 3))
            have = FULL
        failed, fails = 0.0, 0
    except LookupError:
        failed, fails = time.time(), hit.get("fails", 0) + 1
    with _lock:
        _cache[puuid] = {"at": hit["at"] if hit["level"] and have == hit["level"] else time.time(),
                         "level": have, "data": data, "failed": failed, "fails": fails}
    return {k: v for k, v in data.items() if k != "_games"} if have > hit["level"] else None
