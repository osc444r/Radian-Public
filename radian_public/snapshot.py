"""The JSON the window's UI reads (/__api/state) and the actions it sends (/__api/do).

Screens for features Radian Public doesn't have get empty values (no community
list, no win-trade data, no votes).
"""
from __future__ import annotations

import webbrowser
from urllib.parse import quote

from .engine import FREE_FOR_ALL
from . import VERSION, content
from .engine import LOCK, STATE
from .paths import read_json, write_json


def _empty_team() -> dict:
    return {"avgRank": "", "avgKd": None, "parties": [], "partyCount": 0, "seen": 0, "smurfs": []}


def _team(rows: list) -> dict:
    out = _empty_team()
    tiers = [content.TIERS.index(r["rank"]) for r in rows if r["rank"] in content.TIERS and content.TIERS.index(r["rank"]) >= 3]
    kds = [r["kd"] for r in rows if isinstance(r.get("kd"), (int, float))]
    if tiers:
        out["avgRank"] = content.tier_short(round(sum(tiers) / len(tiers)))
    if kds:
        out["avgKd"] = round(sum(kds) / len(kds), 2)
    parties = {}
    for r in rows:
        if r["partyIndex"]:
            parties.setdefault(r["partyIndex"], []).append(r["id"])
    out["parties"] = [ids for ids in parties.values() if len(ids) > 1]
    out["partyCount"] = len(out["parties"])
    return out


def _row(p: dict, prof: dict, name: tuple, me: str, party_index: int, detailed: bool = True,
         my_party: bool = False) -> dict:
    # Hide Name is per match: someone who showed their name in an earlier game and hides it now shows as their agent.
    hidden = not name[0] or (p.get("incognito") and p["id"] != me and not my_party)
    tier = int(prof.get("tier") or 0)
    games, wins = int(prof.get("games") or 0), int(prof.get("wins") or 0)
    recent = prof.get("recent") or []
    decided = [r for r in recent if r in ("W", "L")]
    # No ranked games this act but some before: win rate from those recent games (the card says
    # "0 ranked games" this act, so it's clear where the numbers come from).
    wr = round(wins / games * 100) if games else (round(decided.count("W") / len(decided) * 100) if decided else None)
    return {
        "id": p["id"], "name": name[0] if not hidden else (p.get("agent") or "Hidden player"),
        "tag": name[1] if not hidden else "", "agent": p.get("agent") or "—",
        "agentState": p.get("agent_state") or "",
        "rank": content.tier_name(tier) or ("Unranked" if prof else ""), "rankShort": content.tier_short(tier),
        "rr": int(prof.get("rr") or 0), "rrDelta": prof.get("rrDelta"),
        "leaderboard": int(prof.get("leaderboard") or 0),
        "party": "", "partyIndex": party_index, "self": p["id"] == me,
        "peak": content.tier_short(prof.get("peak")) if prof.get("peak") else "",
        "peakWhen": prof.get("peakAct") or "",
        "level": None if p.get("level_hidden") else p.get("level"), "levelHidden": bool(p.get("level_hidden")),
        "kd": prof.get("kd"), "hs": prof.get("hs"),
        "wr": wr, "games": games if prof else None,
        "recent": prof.get("recent") or [], "mains": prof.get("mains") or [],
        "statsLoaded": bool(prof.get("full")) or (not detailed and "recent" in prof), "unranked": bool(prof) and not tier,
        "card": p.get("card", ""), "titleId": p.get("title", ""),
        "flags": [], "note": "", "privateNote": "",
    }


def _aggregate(matches: list, key: str) -> list:
    groups: dict = {}
    for m in matches:
        if m["result"] in ("W", "L"):
            g = groups.setdefault(m[key], [0, 0])
            g[0] += 1
            g[1] += 1 if m["result"] == "W" else 0
    return [{"name": k, "games": n, "winRate": f"{round(w / n * 100)}%"} for k, (n, w) in
            sorted(groups.items(), key=lambda kv: -kv[1][0]) if k and k != "—"]


def _roles(matches: list) -> list:
    """Share of your ranked games on each role: [{name, pct: "45%"}]."""
    counts: dict = {}
    for m in matches:
        r = content.role(m.get("agent", ""))
        if r:
            counts[r] = counts.get(r, 0) + 1
    total = sum(counts.values())
    return [{"name": k, "pct": f"{round(n / total * 100)}%"} for k, n in sorted(counts.items(), key=lambda kv: -kv[1])]


def _act_record(matches: list, mine: dict, you: dict) -> dict | None:
    """This act: games and wins straight from Riot's rank data (exact), the rest from the act's games in your history."""
    start = str(you.get("actStart") or "")
    if not start or not mine:
        return None
    from datetime import datetime
    try:
        t0 = datetime.fromisoformat(start.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None
    act = [m for m in matches if m["mode"] == "Competitive" and m["ts"] >= t0]
    decided = [m for m in act if m["result"] in ("W", "L")]
    k = sum(int(m["kda"].split("/")[0]) for m in act)
    d = sum(int(m["kda"].split("/")[1]) for m in act)
    acs = [m["acs"] for m in act if m["acs"] is not None]
    hs = [m["hs"] for m in act if m["hs"]]
    games, wins = int(mine.get("games") or 0), int(mine.get("wins") or 0)
    end = str(you.get("actEnd") or "")
    try:
        ends_at = int(datetime.fromisoformat(end.replace("Z", "+00:00")).timestamp() * 1000) if end else 0
    except ValueError:
        ends_at = 0
    return {
        # Games and wins are exact; K/D and the rest come from the act's games among your last 30.
        "complete": True, "found": len(act), "rank": content.tier_name(mine.get("tier")) or "Unranked",
        "rankShort": content.tier_short(mine.get("tier")), "rating": int(mine.get("rr") or 0),
        "games": games, "wins": wins, "losses": max(0, games - wins), "endsAt": ends_at,
        "winRate": f"{round(wins / games * 100)}%" if games else "—",
        "kd": f"{k / d:.2f}" if d else "—", "acs": str(round(sum(acs) / len(acs))) if acs else "—",
        "hs": f"{round(sum(hs) / len(hs))}%" if hs else "—",
        "agents": _aggregate(act, "agent"), "maps": _aggregate(act, "map"), "roles": _roles(act),
        "trend": [],
    }


def _replays() -> dict | None:
    """Review: VALORANT's replays on this PC, and Auto sync reading new ones in the background."""
    try:
        from . import replays
        replays.start_sync()
        return replays.view()
    except Exception:
        return None


def build() -> dict:
    prefs = read_json("settings.json", {})
    with LOCK:
        st = {k: (dict(v) if isinstance(v, dict) else list(v) if isinstance(v, list) else v) for k, v in STATE.items() if k != "_riot"}
    me = (st.get("you") or {}).get("puuid", "")
    names = st.get("names") or {}
    profiles = st.get("profiles") or {}
    mine = profiles.get(me) or {}
    my_name = names.get(me, ("", ""))
    matches = st.get("matches") or []
    ranked = [m for m in matches if m["mode"] == "Competitive"]
    decided = [m for m in ranked if m["result"] in ("W", "L")]
    wins = sum(1 for m in decided if m["result"] == "W")
    k = sum(int(m["kda"].split("/")[0]) for m in ranked)
    d = sum(int(m["kda"].split("/")[1]) for m in ranked)
    acs = [m["acs"] for m in ranked if m["acs"] is not None]
    hs = [m["hs"] for m in ranked if m["hs"]]
    trend = []
    for m in reversed(ranked):
        if m.get("rankAfter"):
            tier = content.TIERS.index(m["rankAfter"]) if m["rankAfter"] in content.TIERS else 0
            trend.append({"rank": content.tier_short(tier), "rr": int(m.get("rrAfter") or 0),
                          "delta": int(m.get("rr") or 0), "score": tier * 100 + int(m.get("rrAfter") or 0)})

    lv = st.get("live") or {}
    match = lv.get("match")
    lobby_raw = lv.get("party")
    pres = lv.get("presence") or {}
    party_of = pres.get("party_of") or {}
    source = match or lobby_raw or {}
    parties: dict = {}
    for p in source.get("players") or []:
        pid = party_of.get(p["id"], "")
        if pid:
            parties.setdefault(pid, []).append(p["id"])
    idx = {pid: i + 1 for i, (pid, ids) in enumerate(x for x in parties.items() if len(x[1]) > 1)}
    rows = {"ally": [], "enemy": []}
    mine_party = pres.get("party") or ""
    detailed = True
    ffa = str(source.get("queue") or "").lower() in FREE_FOR_ALL
    for p in source.get("players") or []:
        rows["ally" if p.get("team") != "enemy" else "enemy"].append(
            _row(p, profiles.get(p["id"]) or {}, names.get(p["id"], ("", "")), me, idx.get(party_of.get(p["id"], ""), 0),
                 detailed, bool(mine_party) and party_of.get(p["id"]) == mine_party))
    my_level = next((p.get("level") for p in source.get("players") or [] if p["id"] == me and not p.get("level_hidden")), 0)
    phase = (match or {}).get("phase", "")
    lobby = None
    if not match and lobby_raw:
        lobby = {"queue": content.queue_name(lobby_raw.get("queue")), "queueing": bool(lobby_raw.get("queueing")),
                 "since": lobby_raw.get("since") or 0,
                 "owner": next((p["id"] for p in lobby_raw.get("players") or [] if p.get("owner")), ""),
                 "wallet": None, "bundle": None}
    live_map = (match or {}).get("map", "")
    return {
        "ready": True, "sample": False, "version": VERSION, "public": True,
        "connected": bool(st.get("connected")), "error": st.get("error", ""),
        "history": st.get("history") or {},
        "you": {
            "name": my_name[0], "tag": my_name[1], "accountId": me,
            "rank": content.tier_name(mine.get("tier")) or ("Unranked" if mine else ""), "rankShort": content.tier_short(mine.get("tier")),
            "rr": int(mine.get("rr") or 0), "peak": content.tier_name(mine.get("peak")), "peakShort": content.tier_short(mine.get("peak")),
            "peakRr": 0, "level": my_level or (st.get("you") or {}).get("level", 0),
            "region": str((st.get("you") or {}).get("region") or "").upper(),
        },
        "actRecord": _act_record(matches, mine, st.get("you") or {}),
        "matches": [dict(m) for m in matches],
        "trend": trend,
        "stats": {"wins": wins, "losses": len(decided) - wins, "draws": len(ranked) - len(decided), "games": len(ranked),
                  "winRate": f"{round(wins / len(decided) * 100)}%" if decided else "—",
                  "acs": str(round(sum(acs) / len(acs))) if acs else "—",
                  "kd": f"{k / d:.2f}" if d else "—", "hs": f"{round(sum(hs) / len(hs))}%" if hs else "—",
                  "rr": sum(int(m.get("rr") or 0) for m in ranked)},
        "agents": _aggregate(ranked, "agent"), "maps": _aggregate(ranked, "map"),
        "roles": _roles(ranked),
        "streak": {"kind": "", "count": 0, "rr8": 0},
        "live": {
            "title": live_map, "meta": "", "map": live_map, "mode": content.queue_name((match or {}).get("queue", "")) if match else "",
            "server": (match or {}).get("server", ""), "phase": phase, "side": "" if ffa else (match or {}).get("side", ""),
            "summary": {"lobbyKd": _team(rows["ally"] + (rows["enemy"] if phase == "INGAME" else []))["avgKd"],
                        "ally": _team(rows["ally"]), "enemy": _team(rows["enemy"]) if phase == "INGAME" else _empty_team()},
            "ally": rows["ally"], "enemy": rows["enemy"] if phase == "INGAME" else [], "lobby": lobby,
            "ffa": bool(match) and ffa,
        },
        "watch": [], "community": [], "vote": None, "votes": [], "people": None, "debrief": None,
        "replays": _replays(),
        "settings": {
            "launchMinimized": bool(prefs.get("launch_minimized")), "notifications": False, "discordRpc": False,
            "streamer": bool(prefs.get("streamer")), "weapon": "Vandal",
            "update": f"Radian Public {VERSION}", "updateReady": False, "updateBusy": False,
            "accent": str(prefs.get("accent") or ""),
        },
        # Features Radian Public doesn't have.
        "license": {"ok": True, "state": "ok", "features": {
            "feedback": False, "liveLinks": False, "recap": False,
            # A win chance means nothing in a free-for-all.
            "winChance": str(source.get("queue") or "").lower() not in FREE_FOR_ALL}},
    }


def apply(op: str, args: dict) -> dict:
    if op == "set":
        prefs = read_json("settings.json", {})
        key, value = str(args.get("key") or ""), str(args.get("value") or "")
        names = {"launchMinimized": "launch_minimized", "streamer": "streamer", "accent": "accent"}
        if key not in names:
            return {"ok": False, "message": "That setting isn't in Radian Public."}
        prefs[names[key]] = value if key == "accent" else value in ("1", "true", "on")
        ok = write_json("settings.json", prefs)
        return {"ok": ok, "message": "Saved." if ok else "Could not save settings."}
    if op == "open":
        name, tag, site = str(args.get("name") or ""), str(args.get("tag") or ""), str(args.get("site") or "tracker")
        if not name or not tag:
            return {"ok": False, "message": "No profile to open."}
        url = (f"https://tracker.gg/valorant/profile/riot/{quote(name + '#' + tag)}/overview" if site == "tracker"
               else f"https://www.vtl.lol/player/{quote(name)}-{quote(tag)}")
        webbrowser.open(url)
        return {"ok": True}
    if op == "detail":
        from .scoreboard import board
        return board(str(args.get("id") or ""))
    if op == "replay":
        from . import replays
        mid = str(args.get("id") or "").lower()
        if not mid:
            return {"ok": False, "message": "No replay picked."}
        return replays.load(mid)
    if op == "replay_sync":
        from . import replays
        replays.wake()
        return {"ok": True, "message": "Checking for new replays."}
    return {"ok": False, "message": "That isn't in Radian Public."}
