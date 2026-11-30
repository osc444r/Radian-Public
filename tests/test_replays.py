"""Review: VALORANT replays read with vrfkit, shown as a 2D replay."""
import gzip
import json
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import pyarrow as pa
import pyarrow.parquet as pq

from radian_public import content, engine, players, replays

MID = "11111111-2222-3333-4444-555555555555"
GEO = {"/game/maps/ascent/ascent": {"name": "Ascent", "icon": "icon.png", "splash": "",
                                    "xMultiplier": 0.0001, "yMultiplier": -0.0001,
                                    "xScalarToAdd": 0.5, "yScalarToAdd": 0.5}}
SUBJECTS = ["me", "friend", "rand", "e1"]


def fake_export(folder: Path) -> None:
    """A tiny vrfkit export: 4 players (guids 10, 20, 30, 40), 2 rounds, one kill, a plant, a side swap."""
    folder.mkdir(parents=True, exist_ok=True)
    manifest = {
        "replay_build": "++Ares-Core+release-13.10", "duration_ms": 20000,
        "level_names_and_times": [{"name": "/Game/Maps/Ascent/Ascent", "time_ms": 0}],
        "game_specific_data": [json.dumps({"playerLoadouts": [{"subject": "ME", "characterId": "A-JETT"}]})],
        "players": [{"subject": s.upper(), "character_net_guid": 10 * (i + 1), "character_net_guids": [10 * (i + 1)]}
                    for i, s in enumerate(SUBJECTS)],
    }
    (folder / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    events = [
        {"group": "roundStarted", "time1": 0, "word0": 0, "word1": None},
        {"group": "characterDeath", "time1": 4000, "word0": 10, "word1": 40},   # me kills e1
        {"group": "spikePlanted", "time1": 6000, "word0": None, "word1": None},
        {"group": "switchTeams", "time1": 9000, "word0": None, "word1": None},
        {"group": "roundStarted", "time1": 10000, "word0": 1, "word1": None},
    ]
    pq.write_table(pa.Table.from_pylist(events, schema=pa.schema([
        ("group", pa.string()), ("time1", pa.int64()), ("word0", pa.uint32()), ("word1", pa.uint32())])),
        folder / "events.parquet")
    rows = []
    for t in range(0, 20000, 8):
        for i in range(len(SUBJECTS)):
            rows.append({"time_ms": t, "character_net_guid": 10 * (i + 1), "pos_x": 1000.0 * i, "pos_y": float(t // 10),
                         "pos_z": 0.0, "yaw": 90.0})
    rows.append({"time_ms": 500, "character_net_guid": 20, "pos_x": -50000.0, "pos_y": 0.0, "pos_z": -49900.0, "yaw": 0.0})
    pq.write_table(pa.Table.from_pylist(rows, schema=pa.schema([
        ("time_ms", pa.uint32()), ("character_net_guid", pa.uint32()), ("pos_x", pa.float32()),
        ("pos_y", pa.float32()), ("pos_z", pa.float32()), ("yaw", pa.float32())])), folder / "movement.parquet")


def fake_fields(folder: Path) -> None:
    """Round phases, an ability cast (sent twice, like the game) and a weapon pick-up."""
    rows = [(3000, 0, "MulticastSetPhase.NewPhase", 4, None, None), (8000, 0, "MulticastSetPhase.NewPhase", 5, None, None),
            (2000, 10, "NewCurrentEquippable", 500, None, None)]
    for t in (4600, 5200):
        rows += [(t, 1, "AbilityCastsThisRound[0].Player_2_X", None, None, "ME"),
                 (t, 1, "AbilityCastsThisRound[0].Slot_3_X", 9, None, None),
                 (t, 1, "AbilityCastsThisRound[0].Round_4_X", 0, None, None),
                 (t, 1, "AbilityCastsThisRound[0].CastTime_5_X", None, 1.5, None),
                 (t, 1, "AbilityCastsThisRound[0].CastLocation_6_X", None, None, "(100,200,0)")]
    cols = ["time_ms", "actor_net_guid", "field_name", "value_i64", "value_f64", "value_str"]
    table = pa.table({c: [r[i] for r in rows] for i, c in enumerate(cols)}, schema=pa.schema([
        ("time_ms", pa.int64()), ("actor_net_guid", pa.int64()), ("field_name", pa.string()),
        ("value_i64", pa.int64()), ("value_f64", pa.float64()), ("value_str", pa.string())]))
    table = table.set_column(2, "field_name", table.column("field_name").dictionary_encode())
    pq.write_table(table, folder / "fields.parquet")
    pq.write_table(pa.table({"actor_net_guid": pa.array([500], pa.int64()),
                             "class_path": ["/Game/Equippables/Guns/Rifles/AK/AssaultRifle_AK.AssaultRifle_AK_C"]}),
                   folder / "actors.parquet")


def riot_match() -> dict:
    """Riot's match details for the same match: me and friend in a party, rand a stranger, e1 an enemy."""
    ps = [{"subject": s, "teamId": "Red" if s == "e1" else "Blue", "partyId": "pa" if s in ("me", "friend") else s,
           "characterId": "a-jett" if s != "e1" else "a-omen", "stats": {"kills": 1, "deaths": 0, "assists": 0, "score": 300, "roundsPlayed": 2}}
          for s in SUBJECTS]
    rounds = [{"roundNum": 0, "winningTeam": "Blue", "roundResult": "Eliminated", "bombPlanter": "e1", "plantSite": "A",
               "plantLocation": {"x": 1000, "y": 2000},
               "playerStats": [{"subject": "me", "economy": {"loadoutValue": 3900, "spent": 2900, "weapon": "GUN-1", "armor": "ARM-1"},
                                "kills": [{"killer": "me", "victim": "e1", "roundTime": 4000,
                                           "finishingDamage": {"damageType": "Weapon", "damageItem": "GUN-1"}}]},
                               {"subject": "e1", "economy": {"loadoutValue": 800, "spent": 0, "weapon": "", "armor": ""}}]},
              {"roundNum": 1, "winningTeam": "Red", "roundResult": "Bomb detonated", "playerStats": []}]
    return {"matchInfo": {"matchId": MID, "mapId": "/Game/Maps/Ascent/Ascent", "queueID": "competitive", "gameStartMillis": 1_700_000_000_000},
            "players": ps, "roundResults": rounds,
            "teams": [{"teamId": "Blue", "won": True, "roundsWon": 13, "numPoints": 13}, {"teamId": "Red", "won": False, "roundsWon": 9, "numPoints": 9}]}


class ReplayTests(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.old = {k: os.environ.get(k) for k in ("APPDATA", "LOCALAPPDATA")}
        os.environ["APPDATA"] = str(self.tmp / "roaming")
        os.environ["LOCALAPPDATA"] = str(self.tmp / "local")
        replays._VIEW["view"] = None
        replays._JOBS["busy"].clear()
        replays._JOBS["done"].clear()
        replays._JOBS["asked"].clear()
        content._mem.update(at=9e18, data={"agents": {"a-jett": "Jett", "a-omen": "Omen"},
                                           "maps": {"/game/maps/ascent/ascent": "Ascent"}, "seasons": []})
        players._names.clear()
        engine.STATE.update({"_riot": None, "you": {"puuid": "me"}, "matches": [], "live": {}})
        self.maps = mock.patch.object(replays, "_maps", return_value=GEO)
        self.maps.start()

    def tearDown(self):
        self.maps.stop()
        for k, v in self.old.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v

    def _demo(self, mid=MID):
        d = replays.demos_dir()
        d.mkdir(parents=True, exist_ok=True)
        f = d / f"{mid}.vrf"
        f.write_bytes(b"\x00" * 64)
        return f

    def _open(self, mid=MID) -> dict:
        """load() reads in the background: ask again until it's ready, like the page does."""
        for _ in range(200):
            got = replays.load(mid)
            if not got.get("pending"):
                return got
            time.sleep(0.02)
        self.fail("replay never finished reading")

    def test_build_from_an_export(self):
        fake_export(self.tmp / "exp")
        data = replays.build(self.tmp / "exp", MID)
        self.assertEqual((data["map"]["name"], len(data["players"]), len(data["rounds"])), ("Ascent", 4, 2))
        self.assertEqual(data["players"][0], {"id": "me", "agentId": "a-jett"})
        r0, r1 = data["rounds"]
        self.assertEqual(r0["kills"], [[4000, 0, 3]])
        self.assertEqual(r0["spike"], {"planted": 6000})
        self.assertTrue(r0["redAttacks"])
        self.assertFalse(r1["redAttacks"])
        self.assertEqual(r0["tracks"]["0"][0::4], list(range(0, 80)))
        self.assertTrue(all(v == round((1000 * -0.0001 + 0.5) * 1000) for v in r0["tracks"]["1"][2::4]))  # hidden sample left out

    def test_phases_casts_and_weapons(self):
        fake_export(self.tmp / "exp")
        fake_fields(self.tmp / "exp")
        r0, r1 = replays.build(self.tmp / "exp", MID)["rounds"]
        self.assertEqual((r0["buyEnd"], r0["over"]), (3000, 8000))
        self.assertEqual(r0["casts"], [[4500, 0, "X", 520, 490]])
        self.assertEqual(r0["held"], {"0": [[2000, "Vandal"]]})
        self.assertEqual(r1["held"], {"0": [[0, "Vandal"]]})

    def test_hidden_names_stay_hidden(self):
        """You, your party and players seen live without Hide Name are named; everyone else is their agent."""
        with gzip.open(players._match_path(MID), "wt", encoding="utf-8") as f:
            json.dump(riot_match(), f)
        players.remember_visible(MID, ["e1"])
        players._names.update({s: (f"n-{s}", "oce") for s in SUBJECTS})       # Riot's name service knows everyone
        fake_export(self.tmp / "exp")
        data = replays._decorate(replays.build(self.tmp / "exp", MID))
        got = {p["id"]: (p["name"], p["tag"], p["agent"], p["team"]) for p in data["players"]}
        self.assertEqual(got["me"], ("n-me", "oce", "Jett", "Blue"))
        self.assertEqual(got["friend"][0], "n-friend")                      # your party
        self.assertEqual(got["e1"][0], "n-e1")                              # seen live without Hide Name
        self.assertEqual(got["rand"], ("", "", "Jett", "Blue"))             # not seen: no name, the page shows the agent
        self.assertTrue(next(p for p in data["players"] if p["id"] == "me")["self"])
        self.assertEqual(data["myTeam"], "Blue")

    def test_round_results_loadouts_and_kill_weapons(self):
        with gzip.open(players._match_path(MID), "wt", encoding="utf-8") as f:
            json.dump(riot_match(), f)
        fake_export(self.tmp / "exp")
        data = replays._decorate(replays.build(self.tmp / "exp", MID))
        r0 = data["rounds"][0]
        self.assertEqual((r0["win"], r0["result"], r0["site"]), ("Blue", "Eliminated", "A"))
        self.assertEqual(r0["plantAt"], [round((2000 * 0.0001 + 0.5) * 1000), round((1000 * -0.0001 + 0.5) * 1000)])
        self.assertEqual(r0["kills"], [[4000, 0, 3, "gun-1"]])
        self.assertEqual(r0["eco"]["0"], [3900, 2900, "gun-1", "arm-1"])
        self.assertEqual(r0["loadout"], {"Blue": 3900, "Red": 800})
        self.assertEqual(data["summary"]["teams"]["Blue"], {"won": True, "rounds": 13, "points": 13})

    def test_no_riot_data_still_plays(self):
        fake_export(self.tmp / "exp")
        data = replays._decorate(replays.build(self.tmp / "exp", MID))
        self.assertEqual([p["name"] for p in data["players"]], ["", "", "", ""])
        self.assertEqual(data["players"][0]["agent"], "Jett")
        self.assertEqual(data["rounds"][0]["kills"], [[4000, 0, 3, ""]])

    def test_open_reads_in_the_background_and_caches(self):
        self._demo()
        with mock.patch.object(replays, "_run_vrfkit", side_effect=lambda vrf, out: fake_export(out)), \
                mock.patch.object(replays, "vrfkit_path", return_value=Path("vrfkit.exe")):
            self.assertEqual(replays.view()["items"][0]["state"], "waiting")
            first = replays.load(MID)
            self.assertTrue(first.get("pending"))                          # never blocks the window
            got = self._open()
            replays._VIEW["view"] = None
            self.assertEqual(replays.view()["items"][0]["state"], "ready")
        self.assertTrue(got["ok"])
        self.assertEqual(len(got["replay"]["rounds"]), 2)
        self.assertFalse(any(replays.cache_dir().glob("vrf-*")))
        self.assertTrue(str(replays.cache_dir()).startswith(str(self.tmp / "roaming" / "Radian Public")))

    def test_unreadable_replay_is_listed_with_the_reason(self):
        self._demo()

        def fail(vrf, out):
            raise replays.ReplayError("This replay is from a VALORANT version Radian Public can't read yet.")
        with mock.patch.object(replays, "_run_vrfkit", side_effect=fail), \
                mock.patch.object(replays, "vrfkit_path", return_value=Path("vrfkit.exe")):
            got = self._open()
            replays._VIEW["view"] = None
            item = replays.view()["items"][0]
        self.assertFalse(got["ok"])
        self.assertIn("can't read yet", got["message"])
        self.assertEqual(item["state"], "failed")

    def test_deleted_by_valorant_means_gone_from_review(self):
        f = self._demo()
        with mock.patch.object(replays, "_run_vrfkit", side_effect=lambda vrf, out: fake_export(out)), \
                mock.patch.object(replays, "vrfkit_path", return_value=Path("vrfkit.exe")):
            replays.read(MID)
        f.unlink()
        self.assertEqual(replays.prune(), 1)
        replays._VIEW["view"] = None
        self.assertEqual(replays.view()["items"], [])
        self.assertFalse(replays.load(MID)["ok"])

    def test_auto_sync_waits_while_you_play(self):
        self._demo()
        engine.STATE["live"] = {"match": {"phase": "PREGAME"}}
        with mock.patch.object(replays, "_foreground_exe", return_value=""), \
                mock.patch.object(replays, "vrfkit_path", return_value=Path("vrfkit.exe")), \
                mock.patch.object(replays, "read") as read:
            self.assertEqual(replays.sync_once(), "")                     # agent select: leave the PC to the game
            read.assert_not_called()
            engine.STATE["live"] = {}
            self.assertEqual(replays.sync_once(), MID)
            read.assert_called_once_with(MID)

    def test_your_result_on_the_list(self):
        self._demo()
        engine.STATE["matches"] = [{"id": MID, "map": "Ascent", "agent": "Jett", "mode": "Competitive",
                                    "score": "13–9", "kda": "20/11/4", "result": "W", "ts": 1_700_000_000}]
        item = replays.view()["items"][0]
        self.assertEqual((item["map"], item["won"], item["us"], item["them"], item["k"], item["start"]),
                         ("Ascent", True, 13, 9, 20, 1_700_000_000_000))

    def test_map_name_before_the_replay_is_read(self):
        f = self._demo()
        f.write_bytes(b"\x00" * 500 + b"/Game/Maps/Ascent/Ascent" + b"\x00" * 64)
        self.assertEqual(replays._peek_map(replays.files()[0]), "Ascent")

    def test_snapshot_lists_replays_and_opens_one(self):
        from radian_public import snapshot
        with mock.patch.object(replays, "start_sync"):
            self.assertIn("items", snapshot.build()["replays"])
        self.assertFalse(snapshot.apply("replay", {"id": ""})["ok"])
        self.assertTrue(snapshot.apply("replay_sync", {})["ok"])


if __name__ == "__main__":
    unittest.main()
