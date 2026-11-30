"""A finished match's scoreboard, from Riot's match details kept on this PC.

Names: Riot's match data doesn't say who had Hide Name on. Radian Public names you, your
party, and players it saw in that match live without Hide Name on (remembered in visible.json).
Everyone else shows as their agent.
"""
from __future__ import annotations

import threading

from . import content
from .engine import LOCK, STATE
from .history import NO_ACS, team_score
from .paths import log
from .players import _match_path, match_details, names, visible

_busy: set = set()
_asked: set = set()
_failed: dict = {}


def _named(m: dict, me: str) -> list:
    """Players whose names this scoreboard shows: you, your party, and anyone Radian Public saw
    in this match live without Hide Name on."""
    raw = m.get("players") or []
    mine = next((p for p in raw if str(p.get("subject") or "").lower() == me), {})
    seen = visible(str((m.get("matchInfo") or {}).get("matchId") or ""))
    return [str(p["subject"]).lower() for p in raw if p.get("subject") and mine
            and (p.get("partyId") == mine.get("partyId") or str(p["subject"]).lower() in seen)]


def _fetch(riot, mid: str, me: str) -> None:
    """Reads a match (and your party's names) from Riot in the background, so the window never waits."""
    try:
        import time
        for _ in range(60):          # Riot asked for a pause: wait it out (up to a minute) rather than fail
            if not riot.limited():
                break
            time.sleep(1)
        m = match_details(riot, mid)
        if not m:
            import time
            _failed[mid] = time.time()
        else:
            names(riot, _named(m, me))
    except Exception as e:
        log(f"scoreboard {mid} failed: {e!r}")
    finally:
        _busy.discard(mid)


def board(mid: str) -> dict:
    """The scoreboard if this match is on this PC; otherwise starts reading it and says pending."""
    import time
    if not mid:
        return {"ok": False, "message": "No match picked."}
    with LOCK:
        riot = STATE.get("_riot")
        me = (STATE.get("you") or {}).get("puuid", "")
    if mid in _busy:
        return {"ok": True, "pending": True}
    have = _match_path(mid).exists()
    if not have and not riot:
        return {"ok": False, "message": "Open VALORANT to load this match."}
    if not have and time.time() - _failed.get(mid, 0) < 30:
        return {"ok": False, "message": "Riot didn't send this match. Try again in a moment."}
    missing_names = have and riot and mid not in _asked and any(
        not names(None, [p]).get(p, ("", ""))[0] for p in _named(match_details(None, mid) or {}, me))
    if not have or missing_names:
        _busy.add(mid)
        _asked.add(mid)       # ask for names once per match; if Riot doesn't answer, show agents
        threading.Thread(target=_fetch, args=(riot, mid, me), daemon=True).start()
        return {"ok": True, "pending": True}
    return _build(mid)


def _end(result: str, planted: bool, defused: bool) -> str:
    r = result.lower()
    if "defus" in r or defused:
        return "Defuse"
    if "detonat" in r:
        return "Detonate"
    if "elim" in r:
        return "Elim"
    if "time" in r:
        return "Time"
    return "Plant" if planted else (result or "")


def _build(mid: str) -> dict:
    with LOCK:
        me = (STATE.get("you") or {}).get("puuid", "")
        riot = STATE.get("_riot")
    m = match_details(None, mid)
    if not m:
        return {"ok": False, "message": "This match isn't on this PC yet. It loads with your match history."}
    info = m.get("matchInfo") or {}
    raw = m.get("players") or []
    mine = next((p for p in raw if str(p.get("subject") or "").lower() == me), {})
    my_team, my_party = mine.get("teamId"), mine.get("partyId")
    show = _named(m, me)
    known = names(None, show) if show else {}
    label = {}
    for p in raw:
        sub = str(p.get("subject") or "").lower()
        agent = content.agent(p.get("characterId")) or "Player"
        nm, tag = known.get(sub, ("", "")) if sub in show else ("", "")
        label[sub] = (nm or agent, tag if nm else "")
    rounds_played = {str(p.get("subject") or "").lower(): int((p.get("stats") or {}).get("roundsPlayed") or 0) for p in raw}
    per = {str(p.get("subject") or "").lower(): {"head": 0, "shots": 0, "dmg": 0, "fb": 0, "fd": 0, "kast": 0, "mk": {}} for p in raw}
    rounds_out = []
    for i, rnd in enumerate(m.get("roundResults") or []):
        kills = []
        for ps in rnd.get("playerStats") or []:
            sub = str(ps.get("subject") or "").lower()
            for d in ps.get("damage") or []:
                if sub in per:
                    per[sub]["head"] += int(d.get("headshots") or 0)
                    per[sub]["shots"] += int(d.get("headshots") or 0) + int(d.get("bodyshots") or 0) + int(d.get("legshots") or 0)
                    per[sub]["dmg"] += int(d.get("damage") or 0)
            for k in ps.get("kills") or []:
                kills.append(k)
        kills.sort(key=lambda k: int(k.get("roundTime") or 0))
        counts: dict = {}
        dead, killers, assisters = set(), set(), set()
        for k in kills:
            a, v = str(k.get("killer") or "").lower(), str(k.get("victim") or "").lower()
            counts[a] = counts.get(a, 0) + 1
            dead.add(v)
            killers.add(a)
            assisters.update(str(x).lower() for x in k.get("assistants") or [])
        if kills:
            first = kills[0]
            fa, fv = str(first.get("killer") or "").lower(), str(first.get("victim") or "").lower()
            if fa in per:
                per[fa]["fb"] += 1
            if fv in per:
                per[fv]["fd"] += 1
        for sub, n in counts.items():
            if sub in per and n >= 2:
                per[sub]["mk"][str(min(n, 5))] = per[sub]["mk"].get(str(min(n, 5)), 0) + 1
        for sub in per:
            if sub in killers or sub in assisters or sub not in dead:
                per[sub]["kast"] += 1
        win = rnd.get("winningTeam")
        planted, defused = bool(rnd.get("bombPlanter")), bool(rnd.get("bombDefuser"))
        rounds_out.append({
            "n": i + 1, "us": (win == my_team) if win and my_team else None,
            "end": _end(str(rnd.get("roundResult") or ""), planted, defused), "site": str(rnd.get("plantSite") or ""),
            "plant": label.get(str(rnd.get("bombPlanter") or "").lower(), ("", ""))[0] if planted else "",
            "defuse": label.get(str(rnd.get("bombDefuser") or "").lower(), ("", ""))[0] if defused else "",
            "plant_at": rnd.get("plantRoundTime") if planted else None,
            "defuse_at": rnd.get("defuseRoundTime") if defused else None,
            "kills": [{"killer": label.get(str(k.get("killer") or "").lower(), ("Someone", ""))[0],
                       "victim": label.get(str(k.get("victim") or "").lower(), ("Someone", ""))[0],
                       "weapon": str((k.get("finishingDamage") or {}).get("damageItem") or "").lower(),
                       "t": int(k.get("roundTime") or 0)} for k in kills],
        })
    teams = {t.get("teamId"): t for t in m.get("teams") or []}
    queue = str(info.get("queueID") or "").lower()
    free_for_all = len(teams) > 2
    order = ["all"] if free_for_all else sorted(teams, key=lambda t: t != my_team)
    no_rounds = queue in NO_ACS
    if no_rounds:
        rounds_out = []
    out_teams = []
    for t in order:
        plist = []
        for p in raw:
            if not free_for_all and p.get("teamId") != t:
                continue
            sub = str(p.get("subject") or "").lower()
            st = p.get("stats") or {}
            k, d, a = int(st.get("kills") or 0), int(st.get("deaths") or 0), int(st.get("assists") or 0)
            r = rounds_played.get(sub) or len(rounds_out) or 1
            x = per[sub]
            if no_rounds:     # Deathmatch modes: no rounds, so no ADR, KAST, first bloods or multi-kills
                x = {**x, "fb": None, "fd": None, "mk": {}}
            plist.append({
                "name": label[sub][0], "tag": label[sub][1], "puuid": sub,
                "agent": content.agent(p.get("characterId")) or "—", "rank": content.tier_short(p.get("competitiveTier")) or "—",
                "self": sub == me, "k": k, "d": d, "a": a, "kd": round(k / d, 2) if d else float(k),
                "acs": None if queue in NO_ACS else round(int(st.get("score") or 0) / r), "score": int(st.get("score") or 0),
                "hs": round(x["head"] / x["shots"] * 100) if x["shots"] else None,
                "adr": None if no_rounds else round(x["dmg"] / r),
                "kast": None if no_rounds or not rounds_out else round(x["kast"] / len(rounds_out) * 100),
                "fb": x["fb"], "fd": x["fd"], "mk": x["mk"],
            })
        if free_for_all:
            plist.sort(key=lambda r: (-r["k"], r["d"]))
            out_teams.append({"label": "Players", "won": None, "rounds": None, "players": plist})
            continue
        plist.sort(key=lambda r: -(r["acs"] or r["score"] or 0))
        tm = teams[t]
        out_teams.append({"label": "Your team" if t == my_team else "Enemy team", "won": tm.get("won"),
                          "rounds": team_score(tm), "players": plist})
    us = team_score(teams.get(my_team, {}))
    them = next((team_score(v) for k, v in teams.items() if k != my_team), None)
    draw = us is not None and us == them
    if free_for_all:
        from .history import _ordinal
        ranked = out_teams[0]["players"]
        place = next((i + 1 for i, r in enumerate(ranked) if r["self"]), 0)
        return {"ok": True, "board": {
            "map": content.map_name(info.get("mapId")), "mode": content.queue_name(info.get("queueID")),
            "score": f"{_ordinal(place)} of {len(ranked)}" if place else "—", "won": place == 1 if place else None,
            "draw": False, "partial": False, "note": "", "rounds": [], "events": [], "teams": out_teams}}
    return {"ok": True, "board": {
        "map": content.map_name(info.get("mapId")), "mode": content.queue_name(info.get("queueID")),
        "score": f"{us}–{them}" if us is not None and them is not None else "—",
        "won": None if draw else teams.get(my_team, {}).get("won"), "draw": draw, "partial": False, "note": "",
        "rounds": rounds_out, "events": [], "teams": out_teams,
    }}
