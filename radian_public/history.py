"""Your recent matches: Riot's match history plus details for each game (read once, kept)."""
from __future__ import annotations

import time
from datetime import datetime

from . import content
from .players import match_details, names

KEEP = 30
# Deathmatch has no rounds and Team Deathmatch counts the whole game as one, so ACS means nothing there.
NO_ACS = {"deathmatch", "hurm"}


def team_score(team: dict):
    """Rounds won; in Team Deathmatch (one long "round") the team's kills, like 100–68."""
    if team.get("numPoints") is not None and int(team.get("roundsPlayed") or 0) <= 1:
        return int(team["numPoints"])
    return team.get("roundsWon")


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def _day(ts: float) -> str:
    d = datetime.fromtimestamp(ts).date()
    today = datetime.now().date()
    if d == today:
        return "Today"
    if (today - d).days == 1:
        return "Yesterday"
    return datetime.fromtimestamp(ts).strftime("%a, %b %d").replace(" 0", " ")


def _clock(ts: float) -> str:
    return datetime.fromtimestamp(ts).strftime("%I:%M %p").lstrip("0")


def summarize(m: dict, puuid: str, rr_by_id: dict) -> dict | None:
    info = m.get("matchInfo") or {}
    players = m.get("players") or []
    me = next((p for p in players if str(p.get("subject") or "").lower() == puuid), None)
    if not me:
        return None
    st = me.get("stats") or {}
    team = me.get("teamId")
    teams = {t.get("teamId"): t for t in m.get("teams") or []}
    ours = teams.get(team) or {}
    theirs = next((t for k, t in teams.items() if k != team), {})
    won = ours.get("won")
    us, them = team_score(ours), team_score(theirs)
    result = "D" if us is not None and us == them else "W" if won else "L" if won is False else "D"
    queue = str(info.get("queueID") or "").lower()
    free_for_all = len(teams) > 2
    if free_for_all:   # deathmatch: everyone is their own team, ranked by kills
        kills = sorted((int((p.get("stats") or {}).get("kills") or 0) for p in players), reverse=True)
        mine_k = int(st.get("kills") or 0)
        place = kills.index(mine_k) + 1 if mine_k in kills else len(kills)
        result = "W" if place == 1 else "L"
    head = shots = 0
    for rnd in m.get("roundResults") or []:
        for ps in rnd.get("playerStats") or []:
            if str(ps.get("subject") or "").lower() != puuid:
                continue
            for d in ps.get("damage") or []:
                head += int(d.get("headshots") or 0)
                shots += int(d.get("headshots") or 0) + int(d.get("bodyshots") or 0) + int(d.get("legshots") or 0)
    rounds = int(st.get("roundsPlayed") or 0)
    ts = int(info.get("gameStartMillis") or 0) / 1000
    mid = str(info.get("matchId") or "")
    rr = rr_by_id.get(mid) or {}
    party_ids = [str(p.get("subject")).lower() for p in players
                 if p.get("partyId") == me.get("partyId") and str(p.get("subject") or "").lower() != puuid]
    if free_for_all:
        score = f"{_ordinal(place)} of {len(players)}"
    else:
        score = f"{us}–{them}" if us is not None and them is not None else "—"
    return {
        "id": mid, "ts": int(ts), "day": _day(ts), "when": _clock(ts),
        "map": content.map_name(info.get("mapId")), "agent": content.agent(me.get("characterId")) or "—",
        "mode": content.queue_name(queue),
        "score": score,
        "kda": f"{int(st.get('kills') or 0)}/{int(st.get('deaths') or 0)}/{int(st.get('assists') or 0)}",
        "acs": round(int(st.get("score") or 0) / rounds) if rounds and queue not in NO_ACS else None,
        "hs": round(head / shots * 100) if shots else 0,
        "rr": rr.get("rr") if queue == "competitive" else None, "result": result, "accountId": puuid,
        "rankAfter": content.tier_name(rr.get("tier")) if rr.get("tier") else "",
        "rrAfter": rr.get("rrAfter"),
        "_party": party_ids,
    }


PAGE = 20  # Riot refuses bigger pages


def _pages(riot, path: str, key: str, want: int) -> list:
    out = []
    for start in range(0, want, PAGE):
        end = min(want, start + PAGE)
        sep = "&" if "?" in path else "?"
        data = riot.get("pd", f"{path}{sep}startIndex={start}&endIndex={end}") or {}
        got = data.get(key) or []
        out += got
        if len(got) < end - start:
            break
    return out


def _finish(riot, out: list) -> list:
    everyone = sorted({p for m in out for p in m.get("_party", [])})
    known = names(riot, everyone) if everyone else {}
    done = []
    for m in out:
        m = dict(m)
        m["party"] = [{"id": p, "name": known.get(p, ("", ""))[0] or "Teammate"} for p in m.pop("_party", [])]
        done.append(m)
    done.sort(key=lambda m: -m["ts"])
    return done


def load(riot, puuid: str, progress=None) -> list:
    """Your last KEEP games, newest first. progress(list) is called as games arrive so the page fills in."""
    hist = _pages(riot, f"/match-history/v1/history/{puuid}", "History", KEEP)
    ids = [h.get("MatchID") for h in hist if h.get("MatchID")]
    upd = _pages(riot, f"/mmr/v1/players/{puuid}/competitiveupdates?queue=competitive", "Matches", KEEP)
    rr_by_id = {u.get("MatchID"): {"rr": u.get("RankedRatingEarned"), "tier": u.get("TierAfterUpdate"),
                                   "rrAfter": u.get("RankedRatingAfterUpdate")} for u in upd}
    from .paths import log
    log(f"match history: Riot listed {len(ids)} games, {len(upd)} ranked updates")
    out = []
    for i, mid in enumerate(ids):
        m = match_details(riot, mid)
        s = summarize(m, puuid, rr_by_id) if m else None
        if s:
            out.append(s)
        if progress and (i < 5 or i % 3 == 2):
            progress([dict(x, party=[]) for x in sorted(out, key=lambda m: -m["ts"])], i + 1, len(ids))
    return _finish(riot, out)
