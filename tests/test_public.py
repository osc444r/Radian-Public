"""Radian Public against a fake Riot client."""
import base64
import json
import os
import tempfile
import unittest

os.environ["APPDATA"] = tempfile.mkdtemp()

from radian_public import content, engine, live, players, riot, snapshot  # noqa: E402

content._mem.update(at=9e18, data={"agents": {"a-jett": "Jett", "a-sova": "Sova", "a-omen": "Omen"},
                                   "maps": {"/game/maps/ascent/ascent": "Ascent"},
                                   "seasons": [{"id": "act1", "type": "EAresSeasonType::Act", "start": "2026-01-01", "end": "9999", "parent": ""}]})


def reset_live():
    live._ids.clear()
    live._match_cache.clear()
    live._party.update(at=0.0, data=None)
    players._cache.clear()
    players._names.clear()


def presence(puuid, state, party):
    priv = {"sessionLoopState": state, "partyId": party, "queueId": "competitive"}
    return {"product": "valorant", "puuid": puuid, "private": base64.b64encode(json.dumps(priv).encode()).decode()}


class FakeRiot:
    puuid = "me"
    switched = False
    region = "ap"

    held = None

    def limited(self):
        return False

    def hold(self, seconds, why):
        self.held = (seconds, why)

    def __init__(self, state="PREGAME"):
        self.state = state
        self.calls = []

    def local(self, path, method="GET"):
        return {"presences": [presence("me", self.state, "p1"), presence("friend", self.state, "p1")]}

    def get(self, kind, path, method="GET", body=None, **kw):
        self.calls.append(path)
        ident = lambda inc: {"Incognito": inc, "AccountLevel": 120, "HideAccountLevel": False}
        if path == "/pregame/v1/players/me":
            return {"MatchID": "pm"}
        if path == "/pregame/v1/matches/pm":
            return {"MapID": "/Game/Maps/Ascent/Ascent", "QueueID": "competitive", "AllyTeam": {"TeamID": "Red", "Players": [
                {"Subject": "me", "CharacterID": "a-jett", "CharacterSelectionState": "locked", "PlayerIdentity": ident(False)},
                {"Subject": "friend", "CharacterID": "a-sova", "CharacterSelectionState": "selected", "PlayerIdentity": ident(True)},
                {"Subject": "stranger", "CharacterID": "a-omen", "CharacterSelectionState": "locked", "PlayerIdentity": ident(True)}]},
                "EnemyTeam": {"Players": [{"Subject": "enemy1"}]}}
        if path == "/core-game/v1/players/me":
            return {"MatchID": "cm"}
        if path == "/core-game/v1/matches/cm":
            return {"MapID": "/Game/Maps/Ascent/Ascent", "GamePodID": "aresriot.aws-syd-1.ap-gp-sydney-1",
                    "MatchmakingData": {"QueueID": "competitive"}, "Players": [
                        {"Subject": "me", "TeamID": "Blue", "CharacterID": "a-jett", "PlayerIdentity": ident(False)},
                        {"Subject": "enemy1", "TeamID": "Red", "CharacterID": "a-omen", "PlayerIdentity": ident(True)},
                        {"Subject": "enemy2", "TeamID": "Red", "CharacterID": "a-sova", "PlayerIdentity": ident(False)}]}
        if path == "/name-service/v2/players":
            return [{"Subject": s, "GameName": f"n-{s}", "TagLine": "oce"} for s in body]
        if path.startswith("/mmr/v1/players/") and path.endswith("competitive"):
            return {"Matches": [{"MatchID": "x", "RankedRatingEarned": 18, "MapID": "/Game/Maps/Ascent/Ascent"},
                                {"MatchID": "y", "RankedRatingEarned": -15}]}
        if path.startswith("/mmr/v1/players/"):
            return {"QueueSkills": {"competitive": {"SeasonalInfoBySeasonID": {"act1": {
                "CompetitiveTier": 22, "RankedRating": 40, "NumberOfGames": 20, "NumberOfWins": 12, "WinsByTier": {"23": 1}}}}}}
        return None


class PublicTests(unittest.TestCase):
    def setUp(self):
        reset_live()
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": []})

    def tick(self, fake):
        e = engine.Engine()
        e.riot = fake
        e._history_at = e._you_at = 9e18
        e._tick()

    def test_lockfile_and_log(self):
        self.assertEqual(riot.parse_lockfile("Riot Client:123:5555:pw:https")["port"], 5555)
        info = riot.parse_log("x https://glz-ap-1.ap.a.pvp.net y CI server version: release-13.10-shipping-18-5893614\n")
        self.assertEqual((info["region"], info["shard"], info["version"]), ("ap", "ap", "release-13.10-shipping-18-5893614"))

    def test_agent_select_has_no_enemy_team_and_keeps_hidden_names(self):
        fake = FakeRiot("PREGAME")
        self.tick(fake)
        s = snapshot.build()
        self.assertEqual(s["live"]["phase"], "PREGAME")
        self.assertEqual(s["live"]["enemy"], [])
        self.assertFalse(any("enemy" in c for c in fake.calls if "name-service" not in c))
        names = {p["id"]: (p["name"], p["tag"]) for p in s["live"]["ally"]}
        self.assertEqual(names["me"], ("n-me", "oce"))
        self.assertEqual(names["friend"], ("n-friend", "oce"))      # hidden, but in your party
        self.assertEqual(names["stranger"], ("Omen", ""))           # hidden: shows as the agent
        me = next(p for p in s["live"]["ally"] if p["self"])
        self.assertEqual((me["rank"], me["rr"], me["peak"], me["recent"][:2]), ("Ascendant 2", 40, "Asc 3", ["W", "L"]))
        self.assertEqual(s["you"]["name"], "n-me")

    def test_in_game_hides_hidden_enemies(self):
        self.tick(FakeRiot("INGAME"))
        s = snapshot.build()
        en = {p["id"]: p["name"] for p in s["live"]["enemy"]}
        self.assertEqual(en, {"enemy1": "Omen", "enemy2": "n-enemy2"})
        self.assertEqual(s["live"]["side"], "DEF")

    def test_snapshot_has_what_the_ui_reads(self):
        s = snapshot.build()
        for key in ("ready", "you", "matches", "trend", "stats", "agents", "maps", "roles", "live", "watch", "community", "settings"):
            self.assertIn(key, s)
        self.assertNotIn("reveal", s["settings"])
        self.assertFalse(snapshot.apply("set", {"key": "reveal", "value": "1"})["ok"])


if __name__ == "__main__":
    unittest.main()


def fake_match():
    ps = []
    for i, (sub, team, party) in enumerate([("me", "Blue", "pa"), ("friend", "Blue", "pa"), ("rand", "Blue", "x"),
                                             ("e1", "Red", "y"), ("e2", "Red", "z")]):
        ps.append({"subject": sub, "teamId": team, "partyId": party, "characterId": "a-jett" if i % 2 else "a-omen",
                   "competitiveTier": 21, "gameName": "", "tagLine": "",
                   "stats": {"kills": 3, "deaths": 2, "assists": 1, "score": 600, "roundsPlayed": 2}})
    rounds = [{"winningTeam": "Blue", "roundResult": "Eliminated", "playerStats": [
        {"subject": "me", "kills": [{"killer": "me", "victim": "e1", "roundTime": 900, "finishingDamage": {"damageItem": "W1"}},
                                    {"killer": "me", "victim": "e2", "roundTime": 1500}],
         "damage": [{"damage": 150, "headshots": 1, "bodyshots": 1, "legshots": 0}]}]},
              {"winningTeam": "Red", "roundResult": "Bomb detonated", "bombPlanter": "e1", "plantSite": "A", "playerStats": []}]
    return {"matchInfo": {"matchId": "m1", "mapId": "/Game/Maps/Ascent/Ascent", "queueID": "competitive",
                          "gameStartMillis": 1_700_000_000_000},
            "players": ps, "roundResults": rounds,
            "teams": [{"teamId": "Blue", "won": True, "roundsWon": 13}, {"teamId": "Red", "won": False, "roundsWon": 9}]}


class HistoryTests(unittest.TestCase):
    def test_summary_and_scoreboard_names(self):
        import gzip
        from radian_public import history, scoreboard
        with gzip.open(players._match_path("m1"), "wt", encoding="utf-8") as f:
            json.dump(fake_match(), f)
        fake = FakeRiot("MENUS")
        s = history.summarize(fake_match(), "me", {"m1": {"rr": 19, "tier": 22, "rrAfter": 59}})
        self.assertEqual((s["result"], s["score"], s["kda"], s["acs"], s["rr"], s["rankAfter"]), ("W", "13–9", "3/2/1", 300, 19, "Ascendant 2"))
        self.assertEqual(s["_party"], ["friend"])
        engine.STATE.update({"_riot": fake, "you": {"puuid": "me"}})
        r = scoreboard.board("m1")
        for _ in range(50):
            if not r.get("pending"):
                break
            import time as _t; _t.sleep(0.05)
            r = scoreboard.board("m1")
        b = r["board"]
        names = {p["puuid"]: p["name"] for t in b["teams"] for p in t["players"]}
        self.assertEqual(names["friend"], "n-friend")       # your party: named
        self.assertEqual(names["rand"], "Omen")             # everyone else: their agent
        self.assertEqual(names["e1"], "Jett")
        r1, r2 = b["rounds"]
        self.assertEqual((r1["us"], [k["victim"] for k in r1["kills"]]), (True, ["Jett", "Omen"]))
        self.assertEqual((r2["end"], r2["plant"], r2["site"]), ("Detonate", "Jett", "A"))
        me = next(p for p in b["teams"][0]["players"] if p["self"])
        self.assertEqual((me["fb"], me["mk"], me["hs"]), (1, {"2": 1}, 50))


class YouTests(unittest.TestCase):
    def test_your_rank_loads_even_when_started_mid_match(self):
        reset_live()
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": []})
        e = engine.Engine(); e.riot = FakeRiot("INGAME"); e._history_at = e._you_at = 9e18; e._tick()
        self.assertEqual(snapshot.build()["you"]["rank"], "Ascendant 2")


class PagedRiot(FakeRiot):
    """Riot refuses pages bigger than 20, like the real one."""
    def get(self, kind, path, method="GET", body=None, **kw):
        import re
        m = re.search(r"startIndex=(\d+)&endIndex=(\d+)", path)
        if m and int(m[2]) - int(m[1]) > 20:
            return None
        if path.startswith("/match-history/v1/history/me"):
            a, b = int(m[1]), int(m[2])
            return {"History": [{"MatchID": f"g{i}"} for i in range(a, min(b, 24))]}
        if path.startswith("/match-details/v1/matches/g"):
            g = fake_match()
            g["matchInfo"]["matchId"] = path.rsplit("/", 1)[1]
            g["matchInfo"]["gameStartMillis"] += int(path.rsplit("g", 1)[1]) * 1000
            return g
        return super().get(kind, path, method, body)


class HistoryPagingTests(unittest.TestCase):
    def test_history_loads_in_pages_and_shows_as_it_goes(self):
        from radian_public import history
        seen = []
        out = history.load(PagedRiot("MENUS"), "me", lambda ms, done, total: seen.append((len(ms), done, total)))
        self.assertEqual(len(out), 24)
        self.assertEqual(out[0]["id"], "g23")               # newest first
        self.assertEqual(seen[0], (1, 1, 24))               # the first game shows straight away
        self.assertEqual(seen[-1][1:], (24, 24))
        self.assertEqual(out[0]["party"], [{"id": "friend", "name": "n-friend"}])


class EngineTests(unittest.TestCase):
    def test_history_thread_fills_matches_and_progress(self):
        import time as _t
        reset_live()
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": [], "connected": False})
        e = engine.Engine(); e.riot = PagedRiot("MENUS")
        e._tick()
        engine.STATE["connected"] = True
        import threading
        threading.Thread(target=e._history_run, daemon=True).start()
        for _ in range(100):
            if len(engine.STATE["matches"]) == 24 and not engine.STATE["history"]["loading"]:
                break
            _t.sleep(0.1)
        e.stop()
        s = snapshot.build()
        self.assertEqual(len(s["matches"]), 24)
        self.assertEqual(s["history"], {"loading": False, "done": 24, "total": 24})
        self.assertEqual(s["you"]["rank"], "Ascendant 2")

    def test_not_running_is_shown(self):
        class Off(FakeRiot):
            puuid = ""
            def connect(self):
                raise riot.NotRunning("the Riot client isn't running")
        e = engine.Engine(); e.riot = Off()
        e._stop = False
        import threading
        t = threading.Thread(target=e._run, daemon=True); t.start()
        import time as _t; _t.sleep(0.3); e.stop()
        s = snapshot.build()
        self.assertFalse(s["connected"])
        self.assertIn("isn't running", s["error"])


class DeathmatchRiot(FakeRiot):
    """14 players, no teams, and Riot doesn't answer the first few rank lookups."""
    def __init__(self):
        super().__init__("INGAME")
        self.misses = 6

    def get(self, kind, path, method="GET", body=None, **kw):
        self.calls.append(path)
        if path == "/core-game/v1/players/me":
            return {"MatchID": "dm"}
        if path == "/core-game/v1/matches/dm":
            ps = [{"Subject": "me" if i == 0 else f"p{i}", "TeamID": "me" if i == 0 else f"p{i}", "CharacterID": "a-jett",
                   "PlayerIdentity": {"Incognito": False}} for i in range(14)]
            return {"MapID": "/Game/Maps/Ascent/Ascent", "MatchmakingData": {"QueueID": "deathmatch"}, "Players": ps}
        if path.startswith("/mmr/v1/players/p") and "competitiveupdates" not in path and self.misses:
            self.misses -= 1
            return None
        return super().get(kind, path, method, body)


class DeathmatchTests(unittest.TestCase):
    def test_missed_ranks_are_retried_and_deathmatch_is_one_list(self):
        live._core_cache = {} if hasattr(live, "_core_cache") else None
        reset_live()
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": []})
        fake = DeathmatchRiot()
        e = engine.Engine(); e.riot = fake; e._you_at = 9e18
        e._tick()
        ranks = lambda: [p["rank"] for p in snapshot.build()["live"]["ally"] + snapshot.build()["live"]["enemy"]]
        self.assertEqual(sum(1 for r in ranks() if r == ""), 6)       # not answered yet: blank, not "Unranked"
        for h in players._cache.values():                               # pretend RETRY seconds passed
            h["failed"] = 0.0
        e._tick()
        self.assertTrue(all(r == "Ascendant 2" for r in ranks()))
        s = snapshot.build()
        self.assertTrue(s["live"]["ffa"])
        self.assertFalse(s["license"]["features"]["winChance"])


class QualityTests(unittest.TestCase):
    def setUp(self):
        reset_live()
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": []})

    def test_name_seen_before_stays_hidden_when_they_hide_it_now(self):
        fake = FakeRiot("PREGAME")
        players._names["stranger"] = ("OldName", "123")       # showed their name in an earlier game
        e = engine.Engine(); e.riot = fake; e._you_at = 9e18
        e._tick()
        engine.STATE["names"]["stranger"] = ("OldName", "123")
        row = next(p for p in snapshot.build()["live"]["ally"] if p["id"] == "stranger")
        self.assertEqual((row["name"], row["tag"]), ("Omen", ""))

    def test_peak_from_before_ascendant_is_renumbered(self):
        content._mem["data"]["seasons"].append({"id": "old", "type": "EAresSeasonType::Act", "start": "2021-01-01",
                                                "end": "2021-03-01", "parent": ""})
        self.assertEqual(content.tier_in_act(21, "old"), 24)     # old Immortal 1
        self.assertEqual(content.tier_in_act(24, "old"), 27)     # old Radiant
        self.assertEqual(content.tier_in_act(21, "act1"), 21)    # Ascendant 1 today
        self.assertEqual(content.tier_in_act(15, "old"), 15)

    def test_deathmatch_history_and_scoreboard(self):
        import gzip
        from radian_public import history, scoreboard
        dm = fake_match()
        dm["matchInfo"].update(matchId="dm1", queueID="deathmatch")
        for p in dm["players"]:
            p["teamId"] = p["subject"]
        dm["players"][0]["stats"]["kills"] = 9
        dm["teams"] = [{"teamId": p["subject"], "won": p["subject"] == "me", "roundsWon": 3} for p in dm["players"]]
        s = history.summarize(dm, "me", {"dm1": {"rr": 5}})
        self.assertEqual((s["result"], s["score"], s["acs"], s["rr"]), ("W", "1st of 5", None, None))
        with gzip.open(players._match_path("dm1"), "wt", encoding="utf-8") as f:
            json.dump(dm, f)
        engine.STATE.update({"_riot": None, "you": {"puuid": "me"}})
        b = scoreboard.board("dm1")["board"]
        self.assertEqual([t["label"] for t in b["teams"]], ["Players"])
        self.assertEqual(b["teams"][0]["players"][0]["self"], True)
        self.assertEqual(b["score"], "1st of 5")

    def test_scoreboard_loads_in_background(self):
        from radian_public import scoreboard
        import time as _t
        class Slow(FakeRiot):
            def get(self, kind, path, method="GET", body=None, **kw):
                if path.startswith("/match-details/v1/matches/bg1"):
                    _t.sleep(0.2)
                    m = fake_match(); m["matchInfo"]["matchId"] = "bg1"; return m
                return super().get(kind, path, method, body)
        engine.STATE.update({"_riot": Slow("MENUS"), "you": {"puuid": "me"}})
        t0 = _t.time()
        self.assertTrue(scoreboard.board("bg1").get("pending"))
        self.assertLess(_t.time() - t0, 0.1)                  # the window didn't wait
        for _ in range(60):
            r = scoreboard.board("bg1")
            if not r.get("pending"):
                break
            _t.sleep(0.05)
        self.assertTrue(r["ok"] and r["board"]["teams"])

    def test_queue_time_is_utc(self):
        import calendar
        self.assertEqual(live._entry_time("2026.11.30-04.12.09"), calendar.timegm((2026, 11, 30, 4, 12, 9)))

    def test_live_game_never_waits_behind_rank_lookups(self):
        clock = [1000.0]
        real_time, real_sleep = riot.time.time, riot.time.sleep
        riot.time.time = lambda: clock[0]
        riot.time.sleep = lambda s: clock.__setitem__(0, clock[0] + s)
        try:
            r = riot.Riot()
            for _ in range(40):
                r._slot("pd")
            before = clock[0]
            r._slot("glz")
            self.assertLess(clock[0] - before, 1)
        finally:
            riot.time.time, riot.time.sleep = real_time, real_sleep

    def test_switching_accounts_starts_over(self):
        e = engine.Engine(); fake = FakeRiot("MENUS"); e.riot = fake; e._history_at = e._you_at = 9e18
        engine.STATE["matches"] = [{"id": "old"}]
        fake.switched = True
        e._tick()
        self.assertEqual(engine.STATE["matches"], [])
        self.assertFalse(fake.switched)

    def test_match_ids_are_asked_once_per_match(self):
        fake = FakeRiot("PREGAME")
        for _ in range(3):
            live.read(fake)
        self.assertEqual(fake.calls.count("/pregame/v1/players/me"), 1)


class ReportTests(unittest.TestCase):
    """The problems reported after the first deathmatch."""
    def setUp(self):
        reset_live()
        live._queue.update(seen=0.0, logged=True)
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": []})

    def test_rank_pause_does_not_stop_the_live_game(self):
        r = riot.Riot()
        r._until["pd"] = 9e18
        self.assertFalse(r._slot("pd"))
        self.assertTrue(r._slot("glz"))

    def test_a_slow_down_doubles_the_gap(self):
        class Resp:
            status_code = 429
            headers = {"Retry-After": "60"}
        r = riot.Riot(); r.shard = "ap"; r._auth = {"accessToken": "x", "token": "y"}; r._auth_at = 9e18
        real = riot.requests.request
        riot.requests.request = lambda *a, **k: Resp()
        try:
            self.assertIsNone(r.get("pd", "/mmr/v1/players/x"))
        finally:
            riot.requests.request = real
        self.assertEqual(r._gap, riot.GAP * 2)
        self.assertTrue(r.limited())

    def test_lobby_stays_when_riot_misses_a_read(self):
        class Flaky(FakeRiot):
            fail = False
            def get(self, kind, path, method="GET", body=None, **kw):
                if self.fail:
                    return None
                if path == "/parties/v1/players/me":
                    return {"CurrentPartyID": "p1"}
                if path == "/parties/v1/parties/p1":
                    return {"State": "MATCHMAKING", "QueueEntryTime": "2026.11.30-04.12.09", "MatchmakingData": {"QueueID": "deathmatch"},
                            "Members": [{"Subject": "me", "IsOwner": True, "PlayerIdentity": {}}]}
                return super().get(kind, path, method, body)
        f = Flaky("MENUS")
        first = live.read(f)["party"]
        self.assertEqual(len(first["players"]), 1)
        f.fail = True
        live._party["at"] = 0.0
        self.assertEqual(live.read(f)["party"], first)

    def test_deathmatch_players_stay_when_riot_misses_a_read(self):
        class Flaky(FakeRiot):
            fail = False
            def get(self, kind, path, method="GET", body=None, **kw):
                return None if self.fail else super().get(kind, path, method, body)
        f = Flaky("INGAME")
        first = live.read(f)["match"]
        self.assertEqual(len(first["players"]), 3)
        f.fail = True
        live._ids.clear(); live._match_cache[first["id"]] = (0, first)    # cache old enough to re-read
        self.assertEqual(len(live.read(f)["match"]["players"]), 3)

    def test_queue_timer_always_counts(self):
        import time as _t
        now = _t.time()
        self.assertAlmostEqual(live._queue_since(True, "garbage"), now, delta=2)       # unreadable: from when we saw it
        live._queue["seen"] = 0.0
        future = _t.strftime("%Y.%m.%d-%H.%M.%S", _t.gmtime(now + 5 * 3600))
        self.assertAlmostEqual(live._queue_since(True, future), now, delta=2)         # in the future: same
        live._queue["seen"] = 0.0
        past = _t.strftime("%Y.%m.%d-%H.%M.%S", _t.gmtime(now - 95))
        self.assertAlmostEqual(now - live._queue_since(True, past), 95, delta=2)     # Riot's own time when it makes sense
        self.assertEqual(live._queue_since(False, past), 0.0)

    def test_kd_retried_when_a_game_did_not_load(self):
        class Gappy(FakeRiot):
            missing = True
            def get(self, kind, path, method="GET", body=None, **kw):
                if "competitiveupdates" in path:
                    return {"Matches": [{"MatchID": "k1", "RankedRatingEarned": 10}]}
                if path == "/match-details/v1/matches/k1":
                    if self.missing:
                        return None
                    m = fake_match(); m["matchInfo"]["matchId"] = "k1"; return m
                return super().get(kind, path, method, body)
        g = Gappy("MENUS")
        first = players.profile(g, "me", "act1", players.FULL)
        self.assertNotIn("kd", first)                                                # rank and recent games, no K/D yet
        self.assertEqual(players.known("me")["level"], players.RECENT_GAMES)        # not marked done
        g.missing = False
        players._cache["me"]["failed"] = 0.0
        self.assertEqual(players.profile(g, "me", "act1", players.FULL)["kd"], 1.5)


class DeathmatchLayoutTests(unittest.TestCase):
    def test_no_side_in_deathmatch(self):
        reset_live()
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": []})
        e = engine.Engine(); e.riot = DeathmatchRiot(); e.riot.misses = 0; e._you_at = 9e18
        e._tick()
        s = snapshot.build()["live"]
        self.assertEqual((s["ffa"], s["side"]), (True, ""))


class HoldTests(unittest.TestCase):
    def test_hold_stops_ranks_not_names_or_live(self):
        r = riot.Riot()
        r.hold(12, "test")
        self.assertTrue(r.limited())
        self.assertFalse(r._slot("pd"))
        self.assertTrue(r._slot("pd", urgent=True))
        self.assertTrue(r._slot("glz"))
        r._until["pd"] = 9e18                       # a real pause from Riot stops names too
        self.assertFalse(r._slot("pd", urgent=True))

    def test_match_load_and_match_end_hold_rank_lookups(self):
        reset_live()
        engine.STATE.update({"profiles": {}, "names": {}, "live": None, "matches": []})
        e = engine.Engine(); fake = FakeRiot("MENUS"); e.riot = fake; e._history_at = e._you_at = 9e18
        e._tick()
        self.assertIsNone(fake.held)
        fake.state = "INGAME"; e._tick()
        self.assertEqual(fake.held[0], engine.MATCH_LOAD_HOLD)
        fake.state = "MENUS"; e._tick()
        self.assertEqual(fake.held[0], engine.AFTER_MATCH_HOLD)


class CardTextTests(unittest.TestCase):
    def test_act_labels(self):
        content._mem["data"]["seasons"] += [
            {"id": "ep9", "type": "EAresSeasonType::Episode", "start": "2024-06-01", "end": "2025-01-01", "parent": "", "name": "EPISODE 9"},
            {"id": "e9a3", "type": "EAresSeasonType::Act", "start": "2024-10-01", "end": "2025-01-01", "parent": "ep9", "name": "ACT III"},
            {"id": "v25", "type": "EAresSeasonType::Episode", "start": "2025-01-01", "end": "2026-01-01", "parent": "", "name": "V25"},
            {"id": "v25a1", "type": "EAresSeasonType::Act", "start": "2025-01-01", "end": "2025-03-01", "parent": "v25", "name": "ACT I"}]
        self.assertEqual(content.act_label("e9a3"), "E9 A3")
        self.assertEqual(content.act_label("v25a1"), "V25 A1")
        self.assertEqual(content.act_label("nope"), "")

    def test_unranked_this_act_uses_recent_games(self):
        row = snapshot._row({"id": "x", "agent": "Sage"}, {"tier": 0, "games": 0, "wins": 0, "recent": ["W", "W", "L", "W", "W"],
                                                           "peak": 22, "peakAct": "E9 A3", "full": True}, ("prada", "zzz"), "me", 0)
        self.assertEqual((row["rank"], row["games"], row["wr"], row["peak"], row["peakWhen"]), ("Unranked", 0, 80, "Asc 2", "E9 A3"))
        placing = snapshot._row({"id": "y"}, {"tier": 0, "games": 4, "wins": 3, "recent": ["W"]}, ("a", "b"), "me", 0)
        self.assertEqual((placing["games"], placing["wr"]), (4, 75))


class ScoreboardNameTests(unittest.TestCase):
    def test_players_seen_unhidden_live_are_named_later(self):
        import gzip, time as _t
        from radian_public import scoreboard
        reset_live()
        m = fake_match(); m["matchInfo"]["matchId"] = "cm"
        with gzip.open(players._match_path("cm"), "wt", encoding="utf-8") as f:
            json.dump(m, f)
        fake = FakeRiot("INGAME")
        e = engine.Engine(); e.riot = fake; e._you_at = e._history_at = 9e18
        e._tick()                                            # live: enemy2 shows their name, enemy1 hides it
        self.assertIn("enemy2", players.visible("cm"))
        self.assertNotIn("enemy1", players.visible("cm"))
        m["players"][3]["subject"], m["players"][4]["subject"] = "enemy1", "enemy2"
        with gzip.open(players._match_path("cm"), "wt", encoding="utf-8") as f:
            json.dump(m, f)
        engine.STATE.update({"_riot": fake, "you": {"puuid": "me"}})
        scoreboard._asked.discard("cm")
        r = scoreboard.board("cm")
        for _ in range(60):
            if not r.get("pending"):
                break
            _t.sleep(0.05); r = scoreboard.board("cm")
        names = {p["puuid"]: p["name"] for t in r["board"]["teams"] for p in t["players"]}
        self.assertEqual(names["enemy2"], "n-enemy2")         # seen live without Hide Name
        self.assertEqual(names["enemy1"], "Jett")              # hid their name: their agent
        self.assertEqual(names["rand"], "Omen")                # never seen live: their agent


class TeamDeathmatchTests(unittest.TestCase):
    def test_score_is_kills_and_no_round_stats(self):
        import gzip
        from radian_public import history, scoreboard
        m = fake_match()
        m["matchInfo"].update(matchId="tdm1", queueID="hurm")
        m["teams"] = [{"teamId": "Blue", "won": True, "roundsWon": 1, "roundsPlayed": 1, "numPoints": 100},
                      {"teamId": "Red", "won": False, "roundsWon": 0, "roundsPlayed": 1, "numPoints": 68}]
        m["roundResults"] = m["roundResults"][:1]
        s = history.summarize(m, "me", {})
        self.assertEqual((s["score"], s["result"], s["acs"]), ("100–68", "W", None))
        with gzip.open(players._match_path("tdm1"), "wt", encoding="utf-8") as f:
            json.dump(m, f)
        engine.STATE.update({"_riot": None, "you": {"puuid": "me"}})
        b = scoreboard._build("tdm1")["board"]
        self.assertEqual((b["score"], b["rounds"], [t["rounds"] for t in b["teams"]]), ("100–68", [], [100, 68]))
        me = next(p for t in b["teams"] for p in t["players"] if p["self"])
        self.assertEqual((me["adr"], me["kast"], me["fb"], me["acs"]), (None, None, None, None))
