"""Review: VALORANT's own replays (.vrf), read with vrfkit and shown as a 2D replay.

VALORANT keeps the replays you download from your match history in
%LOCALAPPDATA%\\VALORANT\\Saved\\Demos, one file per match, named by match id,
and deletes older ones as new ones arrive. Radian Public reads them where they
are (no copies). Auto sync reads each new replay once, in the background and
never while you're playing, and keeps a small version in
%APPDATA%\\Radian Public\\replays so opening it is instant. That cache is dropped
as soon as VALORANT deletes the replay itself.

Names follow Radian Public's rule: you, your party, and players seen live in
that match without Hide Name on. Everyone else shows as their agent.

vrfkit (Apache-2.0, built from source by tools/build_vrfkit.bat into
vendor/vrfkit) does the reading. Every VALORANT patch can need a newer vrfkit;
a replay it can't read is listed with the reason.
"""
from __future__ import annotations

import gzip
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

VERSION = 2                 # cache format; a new one re-reads every replay (2: phases, casts, weapons)
SAMPLE_MS = 125             # positions 8 times a second
SYNC_EVERY = 45             # seconds between Auto sync passes
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
_lock = threading.Lock()
_state = {"thread": None, "reading": "", "last": 0.0, "wake": threading.Event()}


# ------------------------------------------------------------------ places

def demos_dir() -> Path:
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    return Path(base) / "VALORANT" / "Saved" / "Demos"


def cache_dir() -> Path:
    from .paths import data_dir
    path = data_dir() / "replays"
    path.mkdir(parents=True, exist_ok=True)
    return path


def vrfkit_path() -> Path | None:
    """The bundled replay reader, or the one tools/build_vrfkit.bat put in vendor/vrfkit."""
    if getattr(sys, "_MEIPASS", None):
        cands = [Path(sys._MEIPASS) / "vrfkit" / "vrfkit.exe"]
    else:
        root = Path(__file__).resolve().parents[1]
        cands = [root / "vendor" / "vrfkit" / "vrfkit.exe"]
        cands += sorted((root / "third_party").glob("vrfkit-*/target/release/vrfkit.exe"), reverse=True)
    return next((c for c in cands if c.is_file()), None)


def files() -> list[dict]:
    """Replays in VALORANT's folder, newest first."""
    out = []
    try:
        for f in demos_dir().glob("*.vrf"):
            mid = f.stem.lower()
            if not _UUID.match(mid):
                continue
            st = f.stat()
            out.append({"id": mid, "path": f, "size": st.st_size, "mtime": st.st_mtime})
    except OSError:
        pass
    out.sort(key=lambda r: -r["mtime"])
    return out


# ------------------------------------------------------------------ cache index

def _index_path() -> Path:
    return cache_dir() / "index.json"


def _index() -> dict:
    try:
        data = json.loads(_index_path().read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _index_set(mid: str, row: dict | None) -> None:
    with _lock:
        idx = _index()
        if row is None:
            idx.pop(mid, None)
        else:
            idx[mid] = row
        tmp = _index_path().with_name(f"index.{os.getpid()}.tmp")
        tmp.write_text(json.dumps(idx), encoding="utf-8")
        os.replace(tmp, _index_path())


def _cache_path(mid: str) -> Path:
    return cache_dir() / f"{mid}.json.gz"


def _reader_id() -> str:
    """Which reader made a result: a newer vrfkit gets another go at replays the old one failed."""
    exe = vrfkit_path()
    try:
        return f"{VERSION}:{exe.stat().st_size}:{int(exe.stat().st_mtime)}" if exe else ""
    except OSError:
        return ""


# ------------------------------------------------------------------ maps (valorant-api)

def _maps() -> dict:
    """mapUrl -> {name, icon, xMultiplier, ...}, cached for a day."""
    path = cache_dir() / "maps.json"
    try:
        if time.time() - path.stat().st_mtime < 86400:
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    out = {}
    try:
        import requests
        rows = requests.get("https://valorant-api.com/v1/maps", timeout=15).json().get("data") or []
        for m in rows:
            url = str(m.get("mapUrl") or "")
            if url and m.get("xMultiplier") is not None:
                out[url.lower()] = {
                    "name": m.get("displayName") or "", "icon": m.get("displayIcon") or "",
                    "splash": m.get("splash") or "",
                    "xMultiplier": m["xMultiplier"], "yMultiplier": m["yMultiplier"],
                    "xScalarToAdd": m["xScalarToAdd"], "yScalarToAdd": m["yScalarToAdd"],
                }
        if out:
            path.write_text(json.dumps(out), encoding="utf-8")
    except Exception:
        try:
            out = json.loads(path.read_text(encoding="utf-8"))     # stale beats nothing
        except Exception:
            out = {}
    return out


# ------------------------------------------------------------------ weapons, abilities, phases

# Class name of an equippable -> the name valorant-api uses (so the page can show its icon).
# Reference: vrfkit tools/equippable_table.py (fixed set; names are not on the wire).
_GUNS = {
    "BasePistol_C": "Classic", "SawedOffShotgun_C": "Shorty", "AutomaticPistol_C": "Frenzy",
    "LugerPistol_C": "Ghost", "CompactPistol_C": "Bandit", "RevolverPistol_C": "Sheriff",
    "Vector_C": "Stinger", "SubMachineGun_MP5_C": "Spectre", "PumpShotgun_C": "Bucky",
    "AutomaticShotgun_C": "Judge", "AssaultRifle_Burst_C": "Bulldog", "BattleRifle_C": "Warden",
    "DMR_C": "Guardian", "AssaultRifle_ACR_C": "Phantom", "AssaultRifle_AK_C": "Vandal",
    "LeverSniperRifle_C": "Marshal", "BoltSniper_C": "Operator", "DS_Gun_C": "Outlaw",
    "LightMachineGun_C": "Ares", "HeavyMachineGun_C": "Odin", "Ability_Melee_Base_C": "Melee",
    "BombEquippable_C": "Spike", "Equippable_Unarmed_C": "",
}
# AbilityCastsThisRound[].Slot -> key. Worked out from real replays: slot 9 matches the
# ultimate events; 5 is every agent's most-used (the free signature); 4 vs 3 follows
# charges (Phoenix's two-charge Curveball is 4, Fade's two-charge Prowler is 3).
_SLOTS = {3: "C", 4: "Q", 5: "E", 9: "X"}


def _equippable_name(class_path: str) -> str:
    cls = str(class_path or "").rsplit(".", 1)[-1]
    if cls in _GUNS:
        return _GUNS[cls]
    if "/Game/Characters/" in str(class_path):
        return "Ability"
    return ""


def _xy(text) -> tuple[float, float] | None:
    try:
        x, y, _z = (float(v) for v in str(text).strip("() ").split(","))
        return x, y
    except Exception:
        return None


def _read_fields(export_dir: Path, guid_to_idx: dict, subjects: list) -> dict:
    """Round phases, ability casts and held weapons from fields.parquet (one pass)."""
    import re
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    cols = ["time_ms", "actor_net_guid", "field_name", "value_i64", "value_f64", "value_str"]
    t = pq.read_table(export_dir / "fields.parquet", columns=cols)
    names = t.column("field_name").combine_chunks()
    if hasattr(names, "dictionary_decode"):
        names = names.dictionary_decode()
    names = pc.cast(names, "string")
    want = pc.or_(pc.is_in(names, value_set=__import__("pyarrow").array(["MulticastSetPhase.NewPhase", "NewCurrentEquippable"])),
                  pc.starts_with(names, "AbilityCastsThisRound["))
    t = t.set_column(2, "field_name", names).filter(pc.fill_null(want, False))

    phases, equips, snaps = [], {}, {}
    pat = re.compile(r"AbilityCastsThisRound\[(\d+)\]\.([A-Za-z]+)_")
    for r in t.to_pylist():
        name = r["field_name"]
        if name == "MulticastSetPhase.NewPhase":
            phases.append((int(r["time_ms"]), int(r["value_i64"] or 0)))
        elif name == "NewCurrentEquippable":
            i = guid_to_idx.get(int(r["actor_net_guid"] or 0))
            if i is not None and r["value_i64"] is not None:
                equips.setdefault(i, []).append((int(r["time_ms"]), int(r["value_i64"])))
        else:
            m = pat.match(name)
            if m:
                snap = snaps.setdefault((int(r["time_ms"]), int(m.group(1))), {})
                snap[m.group(2)] = r["value_str"] if r["value_str"] is not None else (
                    r["value_i64"] if r["value_i64"] is not None else r["value_f64"])

    # Held weapons: equippable actor -> class -> name.
    classes = {}
    try:
        a = pq.read_table(export_dir / "actors.parquet", columns=["actor_net_guid", "class_path"]).to_pylist()
        for row in a:
            if row["class_path"]:
                classes.setdefault(int(row["actor_net_guid"]), row["class_path"])
    except Exception:
        pass
    held = {}
    for i, rows in equips.items():
        out, last = [], None
        for tm, guid in sorted(rows):
            nm = _equippable_name(classes.get(guid, ""))
            if nm != last:
                out.append((tm, nm))
                last = nm
        held[i] = out

    # Ability casts: the array is re-sent whole, so de-duplicate by cast identity.
    by_subject = {s: i for i, s in enumerate(subjects)}
    casts, seen = [], set()
    for snap in snaps.values():
        if not {"Player", "Slot", "Round", "CastTime"} <= set(snap):
            continue
        key = _SLOTS.get(int(snap["Slot"] or 0))
        who = by_subject.get(str(snap["Player"]).lower())
        if key is None or who is None:
            continue
        ident = (who, int(snap["Round"]), key, round(float(snap["CastTime"]), 2))
        if ident in seen:
            continue
        seen.add(ident)
        casts.append((int(snap["Round"]), who, key, float(snap["CastTime"]), _xy(snap.get("CastLocation"))))
    return {"phases": sorted(phases), "held": held, "casts": casts}


# ------------------------------------------------------------------ reading one replay

class ReplayError(Exception):
    pass


def _run_vrfkit(vrf: Path, out_dir: Path) -> None:
    exe = vrfkit_path()
    if exe is None:
        raise ReplayError("Radian Public's replay reader is missing.")
    flags = 0
    if os.name == "nt":
        flags = 0x08000000 | 0x00004000          # no window, below-normal priority (never slows the game)
    try:
        proc = subprocess.run([str(exe), "export", str(vrf), "--out", str(out_dir)],
                              capture_output=True, text=True, timeout=300, creationflags=flags)
    except subprocess.TimeoutExpired:
        raise ReplayError("Reading this replay took too long.")
    if proc.returncode != 0:
        text = (proc.stderr or proc.stdout or "").strip().splitlines()
        tail = text[-1] if text else f"exit code {proc.returncode}"
        if re.search(r"(?i)unsupported|unregistered|no transform|version", tail):
            raise ReplayError("This replay is from a VALORANT version Radian Public can't read yet.")
        raise ReplayError(f"Couldn't read this replay ({tail[:160]}).")


def _loadouts(manifest: dict) -> dict:
    """subject -> agent uuid, from the replay's own header."""
    out = {}
    for blob in manifest.get("game_specific_data") or []:
        try:
            data = json.loads(blob) if isinstance(blob, str) else blob
        except Exception:
            continue
        rows = data.get("playerLoadouts") if isinstance(data, dict) else None
        for row in rows or []:
            if isinstance(row, dict) and row.get("subject"):
                out[str(row["subject"]).lower()] = str(row.get("characterId") or "").lower()
    return out


def build(export_dir: Path, mid: str) -> dict:
    """A vrfkit export -> the compact replay the Review page plays."""
    import numpy as np
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    manifest = json.loads((export_dir / "manifest.json").read_text(encoding="utf-8"))
    build_name = str(manifest.get("replay_build") or manifest.get("friendly_name") or "")
    map_url = str(((manifest.get("level_names_and_times") or [{}])[0] or {}).get("name") or "")
    geo = _maps().get(map_url.lower())
    if not geo:
        raise ReplayError("Radian Public doesn't know this map's layout yet.")
    xm, ym, xa, ya = (float(geo[k]) for k in ("xMultiplier", "yMultiplier", "xScalarToAdd", "yScalarToAdd"))

    agents = _loadouts(manifest)
    subjects, guid_to_idx = [], {}
    for p in manifest.get("players") or []:
        sub = str(p.get("subject") or "").lower()
        if not sub or sub in subjects:
            continue
        i = len(subjects)
        subjects.append(sub)
        for g in p.get("character_net_guids") or [p.get("character_net_guid")]:
            if g:
                guid_to_idx[int(g)] = i
    if not subjects:
        raise ReplayError("This replay has no players in it.")

    events = pq.read_table(export_dir / "events.parquet", columns=["group", "time1", "word0", "word1"]).to_pylist()
    starts = sorted((int(e["time1"]), int(e["word0"] or 0)) for e in events if e["group"] == "roundStarted")
    duration = int(manifest.get("duration_ms") or 0)
    if not starts:
        raise ReplayError("This replay has no rounds in it.")
    switches = sorted(int(e["time1"]) for e in events if e["group"] == "switchTeams")

    mv = pq.read_table(export_dir / "movement.parquet",
                       columns=["time_ms", "character_net_guid", "pos_x", "pos_y", "pos_z", "yaw"])
    mv = mv.filter(pc.is_in(mv["character_net_guid"], value_set=pa.array(list(guid_to_idx), type=pa.uint32())))
    t_all = mv["time_ms"].to_numpy().astype(np.int64)
    g_all = mv["character_net_guid"].to_numpy().astype(np.int64)
    x_all = mv["pos_x"].to_numpy().astype(np.float64)
    y_all = mv["pos_y"].to_numpy().astype(np.float64)
    z_all = mv["pos_z"].to_numpy().astype(np.float64)
    yaw_all = mv["yaw"].to_numpy().astype(np.float64)
    keep = ~((x_all < -40000) & (z_all < -40000))           # hidden actors park far below the map
    idx_all = np.vectorize(guid_to_idx.get, otypes=[np.int64])(g_all) if g_all.size else g_all
    u_all = y_all * xm + xa                                  # the axes cross (vrfkit docs: Minimap projection)
    v_all = x_all * ym + ya
    rad = np.radians(yaw_all)
    ang_all = np.degrees(np.arctan2(np.cos(rad) * ym, np.sin(rad) * xm))   # facing, on the minimap

    try:
        extra = _read_fields(export_dir, guid_to_idx, subjects)
    except Exception:
        extra = {"phases": [], "held": {}, "casts": []}

    def uv(xy):
        if not xy:
            return None
        return [int(round((xy[1] * xm + xa) * 1000)), int(round((xy[0] * ym + ya) * 1000))]

    rounds = []
    for k, (t0, num) in enumerate(starts):
        t1 = starts[k + 1][0] if k + 1 < len(starts) else (duration or int(t_all.max(initial=t0)))
        sel = keep & (t_all >= t0) & (t_all < t1)
        tracks = {}
        for i in range(len(subjects)):
            s = sel & (idx_all == i)
            if not s.any():
                continue
            bucket = (t_all[s] - t0) // SAMPLE_MS
            # Last sample in each 125 ms bucket.
            last = np.flatnonzero(np.r_[bucket[1:] != bucket[:-1], True])
            b, u, v, a = bucket[last], u_all[s][last], v_all[s][last], ang_all[s][last]
            flat = np.empty(b.size * 4, dtype=np.int64)
            flat[0::4] = b
            flat[1::4] = np.clip(np.rint(u * 1000), -50, 1050)
            flat[2::4] = np.clip(np.rint(v * 1000), -50, 1050)
            flat[3::4] = np.rint(a).astype(np.int64) % 360
            tracks[str(i)] = flat.tolist()
        kills = []
        spike = {}
        for e in events:
            t = int(e["time1"] or 0)
            if not (t0 <= t < t1):
                continue
            if e["group"] == "characterDeath":
                kills.append([t - t0, guid_to_idx.get(int(e["word0"] or 0), -1), guid_to_idx.get(int(e["word1"] or 0), -1)])
            elif e["group"] in ("spikePlanted", "spikeDefused", "spikeExploded"):
                spike[e["group"][5:].lower()] = t - t0
        kills.sort()
        # Phases (VALORANT's own): 4 = barrier drop (buy phase over), 5 = round over.
        buy_end = next((tm - t0 for tm, ph in extra["phases"] if ph == 4 and t0 <= tm < t1), None)
        over = next((tm - t0 for tm, ph in extra["phases"] if ph == 5 and t0 <= tm < t1), None)
        # Ability casts: CastTime counts from the barrier drop.
        casts = []
        for rnd, who, key, sec, xy in extra["casts"]:
            if rnd == int(num):
                casts.append([int((buy_end or 0) + sec * 1000), who, key] + (uv(xy) or []))
        casts.sort()
        # What each player held: what they had at the start, then every change.
        held = {}
        for i, rows in extra["held"].items():
            before = [nm for tm, nm in rows if tm < t0]
            seq = ([[0, before[-1]]] if before else []) + [[tm - t0, nm] for tm, nm in rows if t0 <= tm < t1]
            if seq:
                held[str(i)] = seq
        rounds.append({
            "n": int(num), "len": t1 - t0, "tracks": tracks, "kills": kills, "spike": spike,
            "buyEnd": buy_end, "over": over, "casts": casts, "held": held,
            # Red attacks first; every switchTeams event before this round swaps sides.
            "redAttacks": sum(1 for s in switches if s <= t0) % 2 == 0,
        })

    return {
        "v": VERSION, "id": mid, "build": build_name, "mapUrl": map_url,
        "map": {"name": geo.get("name") or "", "icon": geo.get("icon") or "", "splash": geo.get("splash") or "",
                "xm": xm, "ym": ym, "xa": xa, "ya": ya},
        "players": [{"id": s, "agentId": agents.get(s, "")} for s in subjects],
        "sampleMs": SAMPLE_MS, "rounds": rounds,
    }


def read(mid: str) -> dict:
    """Read one replay now (vrfkit + build), cache it, and return it. Raises ReplayError."""
    mid = str(mid or "").lower()
    src = next((f for f in files() if f["id"] == mid), None)
    if src is None:
        raise ReplayError("VALORANT no longer has this replay.")
    tmp = Path(tempfile.mkdtemp(prefix="vrf-", dir=str(cache_dir())))
    try:
        with _lock:
            _state["reading"] = mid
        _run_vrfkit(src["path"], tmp)
        data = build(tmp, mid)
        with gzip.open(_cache_path(mid), "wt", encoding="utf-8") as f:
            json.dump(data, f, separators=(",", ":"))
        _index_set(mid, {"state": "ok", "build": data["build"], "map": data["map"]["name"],
                         "size": src["size"], "mtime": src["mtime"], "reader": _reader_id()})
        return data
    except ReplayError as exc:
        _index_set(mid, {"state": "failed", "reason": str(exc), "size": src["size"],
                         "mtime": src["mtime"], "reader": _reader_id()})
        raise
    except Exception as exc:
        _index_set(mid, {"state": "failed", "reason": f"Couldn't read this replay ({type(exc).__name__}).",
                         "size": src["size"], "mtime": src["mtime"], "reader": _reader_id()})
        raise ReplayError(f"Couldn't read this replay ({type(exc).__name__}).")
    finally:
        with _lock:
            _state["reading"] = ""
        shutil.rmtree(tmp, ignore_errors=True)


def _cached(mid: str) -> dict | None:
    try:
        with gzip.open(_cache_path(mid), "rt", encoding="utf-8") as f:
            data = json.load(f)
        return data if int(data.get("v") or 0) == VERSION else None
    except Exception:
        return None


def _fresh(row: dict | None, src: dict) -> bool:
    """The cached result still belongs to this file (same size and time)."""
    return bool(row) and row.get("size") == src["size"] and abs(float(row.get("mtime") or 0) - src["mtime"]) < 2


# ------------------------------------------------------------------ for the page

def _weapon(fd: dict, agent: str) -> str:
    """Gun uuid, 'ability:<Agent>:<Slot>', 'Spike', 'Fall' or ''."""
    if not isinstance(fd, dict):
        return ""
    kind = str(fd.get("damageType") or "")
    item = str(fd.get("damageItem") or "")
    if kind in ("Weapon", "Melee"):
        return item.lower()
    if kind == "Ability":
        return f"ability:{agent}:{item}" if item else "ability"
    if kind == "Bomb":
        return "Spike"
    if kind == "Fall":
        return "Fall"
    return item.lower() or kind


def _you() -> tuple[str, object]:
    try:
        from .engine import LOCK, STATE
        with LOCK:
            return str((STATE.get("you") or {}).get("puuid") or "").lower(), STATE.get("_riot")
    except Exception:
        return "", None


def _decorate(data: dict) -> dict:
    """Names, teams, agents, round results, loadouts and kill weapons from Riot's match details
    for the same match (kept on this PC). Names only for players Radian Public may name."""
    from . import content
    from .players import match_details, names
    from .scoreboard import _named

    me, _riot = _you()
    m = match_details(None, data["id"]) or {}
    raw = {str(p.get("subject") or "").lower(): p for p in m.get("players") or []}
    show = set(_named(m, me)) if m and me else ({me} if me else set())
    known = names(None, sorted(show)) if show else {}
    for p in data["players"]:
        v = raw.get(p["id"]) or {}
        nm, tag = known.get(p["id"], ("", "")) if p["id"] in show else ("", "")
        p.update({"name": nm, "tag": tag if nm else "", "team": str(v.get("teamId") or ""),
                  "agent": content.agent(v.get("characterId") or p.get("agentId")) or "",
                  "self": bool(me) and p["id"] == me})
    mine = next((p for p in data["players"] if p["self"]), None)
    data["myTeam"] = (mine or {}).get("team", "")
    rid = {p["id"]: i for i, p in enumerate(data["players"])}
    team_of = {sub: str(v.get("teamId") or "") for sub, v in raw.items()}
    by_n = {}
    for i, rnd in enumerate(m.get("roundResults") or []):
        if isinstance(rnd, dict):
            by_n[int(rnd.get("roundNum") if rnd.get("roundNum") is not None else i)] = rnd
    for r in data["rounds"]:
        v = by_n.get(int(r["n"])) or {}
        r["win"] = str(v.get("winningTeam") or "")
        r["result"] = str(v.get("roundResult") or "")
        spend, eco, pool = {}, {}, {}
        for ps in v.get("playerStats") or []:
            if not isinstance(ps, dict):
                continue
            sub = str(ps.get("subject") or "").lower()
            ec = ps.get("economy") if isinstance(ps.get("economy"), dict) else {}
            if ec:
                t = team_of.get(sub, "")
                spend[t] = spend.get(t, 0) + int(ec.get("loadoutValue") or 0)
                if sub in rid:
                    eco[str(rid[sub])] = [int(ec.get("loadoutValue") or 0), int(ec.get("spent") or 0),
                                          str(ec.get("weapon") or "").lower(), str(ec.get("armor") or "").lower()]
            for k in sorted((k for k in ps.get("kills") or [] if isinstance(k, dict)), key=lambda k: int(k.get("roundTime") or 0)):
                a, b = str(k.get("killer") or "").lower(), str(k.get("victim") or "").lower()
                agent = content.agent((raw.get(a) or {}).get("characterId")) or ""
                pool.setdefault((rid.get(a, -1), rid.get(b, -1)), []).append(_weapon(k.get("finishingDamage") or {}, agent))
        r["loadout"] = spend
        r["eco"] = eco
        # The gun or ability behind each kill, matched by killer and victim in order.
        for kl in r["kills"]:
            got = pool.get((kl[1], kl[2]))
            if len(kl) < 4:
                kl.append(got.pop(0) if got else "")
        loc = v.get("plantLocation") if v.get("bombPlanter") else None
        if isinstance(loc, dict) and (loc.get("x") or loc.get("y")):
            x, y = float(loc.get("x") or 0), float(loc.get("y") or 0)
            mp = data["map"]
            r["plantAt"] = [round((y * mp["xm"] + mp["xa"]) * 1000), round((x * mp["ym"] + mp["ya"]) * 1000)]
            r["site"] = str(v.get("plantSite") or "")
    info = m.get("matchInfo") or {}
    if m:
        data["summary"] = {
            "queue": str(info.get("queueID") or "").lower(), "start": int(info.get("gameStartMillis") or 0),
            "teams": {str(t.get("teamId") or ""): {"won": bool(t.get("won")), "rounds": int(t.get("roundsWon") or 0),
                                                   "points": int(t.get("numPoints") or 0)}
                      for t in m.get("teams") or [] if isinstance(t, dict)}}
    return data


_JOBS: dict = {"busy": set(), "done": {}, "asked": set()}


def _prepare(mid: str, need_read: bool) -> None:
    """Background: read the replay if needed, and fetch Riot's match details and allowed names once."""
    try:
        if need_read:
            read(mid)
        me, riot = _you()
        if riot is not None and mid not in _JOBS["asked"]:
            _JOBS["asked"].add(mid)
            from .players import match_details, names
            from .scoreboard import _named
            m = match_details(riot, mid)
            if m and me:
                names(riot, _named(m, me))
        _JOBS["done"][mid] = None
    except ReplayError as exc:
        _JOBS["done"][mid] = str(exc)
    except Exception as exc:
        _JOBS["done"][mid] = f"Couldn't read this replay ({type(exc).__name__})."
    finally:
        _JOBS["busy"].discard(mid)


def load(mid: str) -> dict:
    """The replay for the viewer: from the cache, or {pending} while it's read in the background."""
    mid = str(mid or "").lower()
    src = next((f for f in files() if f["id"] == mid), None)
    if src is None:
        return {"ok": False, "message": "VALORANT no longer has this replay. It deletes older ones as new ones arrive."}
    if mid in _JOBS["busy"]:
        return {"ok": True, "pending": True, "message": "Reading this replay…"}
    err = _JOBS["done"].pop(mid, None) if mid in _JOBS["done"] else None
    if err:
        return {"ok": False, "message": err}
    data = _cached(mid) if _fresh(_index().get(mid), src) else None
    from .players import _match_path
    need_match = mid not in _JOBS["asked"] and not _match_path(mid).exists() and _you()[1] is not None
    if data is None or need_match:
        _JOBS["busy"].add(mid)
        threading.Thread(target=_prepare, args=(mid, data is None), daemon=True, name="replay-open").start()
        return {"ok": True, "pending": True, "message": "Reading this replay…"}
    return {"ok": True, "replay": _decorate(data)}


_VIEW = {"at": 0.0, "view": None}
_PEEK: dict = {}
_MAP_PATH = re.compile(rb"/Game/Maps/[A-Za-z0-9_]+/[A-Za-z0-9_]+")


def _peek_map(f: dict) -> str:
    """The map's name from the start of the replay file, before it's read (older matches not
    on this PC yet). Only the first 256 KB are looked at."""
    key = (f["id"], f["size"])
    if key in _PEEK:
        return _PEEK[key]
    name = ""
    try:
        with open(f["path"], "rb") as fh:
            hit = _MAP_PATH.search(fh.read(262144))
        if hit:
            url = hit.group(0).decode("ascii")
            try:
                known = json.loads((cache_dir() / "maps.json").read_text(encoding="utf-8"))
            except Exception:
                known = {}
            name = (known.get(url.lower()) or {}).get("name") or ""
            if not name:
                from . import content
                return content.map_name(url)        # not remembered: the real name once maps are cached
    except Exception:
        return ""
    _PEEK[key] = name
    return name


_ROWS: dict = {}


def _row_for(mid: str, me: str) -> dict:
    """Your result in this match, from your match list or Riot's details saved on this PC."""
    try:
        from .engine import LOCK, STATE
        with LOCK:
            hit = next((dict(m) for m in STATE.get("matches") or [] if m.get("id") == mid), None)
    except Exception:
        hit = None
    if hit is None:
        if (mid, me) in _ROWS:
            return _ROWS[(mid, me)]
        try:
            from .history import summarize
            from .players import match_details
            m = match_details(None, mid)
            hit = summarize(m, me, {}) if m and me else None
        except Exception:
            hit = None
        if hit is not None:
            _ROWS[(mid, me)] = hit
    if not hit:
        return {}
    k, d, a = (list(map(int, str(hit.get("kda") or "").split("/"))) + [None] * 3)[:3] if hit.get("kda") else (None, None, None)
    us = them = None
    parts = re.split(r"[–-]", str(hit.get("score") or ""))
    if len(parts) == 2 and all(p.strip().isdigit() for p in parts):
        us, them = int(parts[0]), int(parts[1])
    res = hit.get("result")
    return {"map": hit.get("map", ""), "agent": hit.get("agent", "") if hit.get("agent") != "—" else "",
            "queue": str(hit.get("mode") or "").lower(), "won": True if res == "W" else False if res == "L" else None,
            "us": us, "them": them, "k": k, "d": d, "a": a, "start": int(hit.get("ts") or 0) * 1000}


def view() -> dict:
    """The Review list (cheap: the folder listing, the cache index and your match list)."""
    now = time.time()
    if _VIEW["view"] is not None and now - _VIEW["at"] < 3:
        return _VIEW["view"]
    idx = _index()
    me = _you()[0]
    items = []
    reading = _state["reading"]
    for f in files():
        row = idx.get(f["id"]) if _fresh(idx.get(f["id"]), f) else None
        s = _row_for(f["id"], me)
        if reading == f["id"] or f["id"] in _JOBS["busy"]:
            state = "reading"
        elif row and row.get("state") == "ok":
            state = "ready"
        elif row and row.get("state") == "failed" and row.get("reader") == _reader_id():
            state = "failed"
        else:
            state = "waiting"
        items.append({
            "id": f["id"], "state": state, "reason": (row or {}).get("reason", "") if state == "failed" else "",
            "map": s.get("map") or (row or {}).get("map") or _peek_map(f), "agent": s.get("agent", ""),
            "queue": s.get("queue", ""), "won": s.get("won"), "us": s.get("us"), "them": s.get("them"),
            "k": s.get("k"), "d": s.get("d"), "a": s.get("a"),
            "start": int(s.get("start") or 0) or int(f["mtime"] * 1000), "mb": round(f["size"] / 1048576),
        })
    view_ = {"reader": vrfkit_path() is not None, "folder": demos_dir().is_dir(), "items": items,
             "syncing": bool(reading), "lastSync": int(_state["last"] * 1000)}
    _VIEW.update(at=now, view=view_)
    return view_


# ------------------------------------------------------------------ Auto sync

def _foreground_exe() -> str:
    """File name of the app in front, lower case, or ""."""
    try:
        import ctypes
        from ctypes import wintypes
        user32, kernel32 = ctypes.windll.user32, ctypes.windll.kernel32
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return ""
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        handle = kernel32.OpenProcess(0x1000, False, pid.value)   # PROCESS_QUERY_LIMITED_INFORMATION
        if not handle:
            return ""
        try:
            buf = ctypes.create_unicode_buffer(520)
            size = wintypes.DWORD(len(buf))
            if not kernel32.QueryFullProcessImageNameW(handle, 0, buf, ctypes.byref(size)):
                return ""
            return buf.value.replace("/", "\\").rsplit("\\", 1)[-1].lower()
        finally:
            kernel32.CloseHandle(handle)
    except Exception:
        return ""


def _busy() -> bool:
    """In agent select, in a match, or looking at VALORANT: leave the PC to the game."""
    if _foreground_exe().startswith("valorant"):
        return True
    try:
        from .engine import LOCK, STATE
        with LOCK:
            match = ((STATE.get("live") or {}).get("match") or {})
        return str(match.get("phase") or "") in ("PREGAME", "INGAME")
    except Exception:
        return False


def prune() -> int:
    """Drop cached replays VALORANT has deleted (only real replays are listed)."""
    present = {f["id"] for f in files()}
    gone = [mid for mid in _index() if mid not in present]
    for mid in gone:
        try:
            _cache_path(mid).unlink()
        except OSError:
            pass
        _index_set(mid, None)
    for tmp in cache_dir().glob("vrf-*"):
        if tmp.is_dir() and time.time() - tmp.stat().st_mtime > 3600:
            shutil.rmtree(tmp, ignore_errors=True)
    return len(gone)


def sync_once() -> str:
    """Read the newest replay that hasn't been read yet. Returns its id, or ""."""
    if vrfkit_path() is None or not demos_dir().is_dir():
        return ""
    prune()
    idx, reader = _index(), _reader_id()
    for f in files():
        row = idx.get(f["id"])
        if _fresh(row, f) and (row.get("state") == "ok" or row.get("reader") == reader):
            continue
        if _busy():
            return ""
        try:
            read(f["id"])
        except ReplayError:
            pass
        _VIEW["view"] = None
        return f["id"]
    return ""


def wake() -> None:
    """Check for new replays now (the Review page's "Check now")."""
    _state["wake"].set()


def start_sync() -> None:
    """Auto sync, once per process: a quiet background reader for new replays."""
    with _lock:
        t = _state["thread"]
        if t is not None and t.is_alive():
            return

        def run() -> None:
            time.sleep(20)                       # let Radian finish starting up first
            while True:
                try:
                    did = sync_once()
                    _state["last"] = time.time()
                except Exception:
                    did = ""
                # Straight on to the next one while there's a backlog, otherwise wait.
                _state["wake"].wait(2 if did else SYNC_EVERY)
                _state["wake"].clear()

        _state["thread"] = threading.Thread(target=run, daemon=True, name="replay-sync")
        _state["thread"].start()

