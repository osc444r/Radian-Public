# Radian Public

**A clean, fast VALORANT companion for Windows.** Your rank, your matches, the players in your game, and your
replays on a 2D minimap you can scrub, draw on and follow players through.

![Home](docs/screenshots/home.png)

## Download

1. Download **`Radian-Public-x.y.z.zip`** from the [latest release](https://github.com/osc444r/Radian-Public/releases/latest).
2. Unzip it anywhere (for example your Desktop or `Documents`).
3. Open VALORANT, then run **`Radian Public.exe`** in the `Radian Public` folder.

Windows may say it protected your PC the first time, because the app is new and isn't signed yet. Click
**More info**, then **Run anyway**.

Works on Windows 10 and 11. Nothing to install, no account, no sign-up.

## Features

### Review: your replays as a 2D minimap

Download a replay from your match history in VALORANT and it shows up in Radian Public, ready to watch.

![Review](docs/screenshots/review.png)

- **The real round timer**: buy phase, the 1:40 round clock, and the 45-second spike countdown once it's planted.
  The timeline is split the same way, with icons for spike planted, defused and detonated.
- **Every kill, clearly**: the killer, the gun or ability, and the victim, in a kill feed on the map and a list
  you can click to jump straight to that moment.
- **Utility on the map**: see where each ability was used, with its icon.
- **Follow a player**: click anyone to centre the map on them. It turns with them, like being in their game,
  and shows their gun, everything they used and every kill they got.
- **Loadouts**: both teams' guns, armour, loadout value, credits spent and the utility they used each round.
- **Draw your strats**: pen, arrows and circles in six colours, saved with each replay.
- **Zoom** with the scroll wheel or the slider, and drag to move around.
- **Make it yours**: player icon size, view-cone length, names on the map, and how long the dead stay on screen.

![Follow a player](docs/screenshots/review-follow.png)

![Loadouts](docs/screenshots/review-loadouts.png)

Replays are read in the background and never while you're playing, so your game always comes first.

### Live: everyone in your match

Ranks, peak ranks, recent results, K/D, headshot % and win rate for the players in your game, your party
grouped together, and both teams compared side by side.

![Live](docs/screenshots/live.png)

### Matches: your last 30 games

Every game with its score, K/D/A, ACS, headshot % and RR, a full scoreboard (ACS, ADR, KAST, first kills and
multi-kills), a round-by-round view, and insights like your best maps, best agents and how you do with a party.

![Matches](docs/screenshots/matches.png)

### Home: where you stand

Your rank and RR, how far you are from the next rank, your last 10 games and a climb forecast based on how
you've been playing.

## Your data

- Radian Public reads everything from the VALORANT client running on your PC. There's no account, no server
  and no API key.
- Agent, map and weapon names and pictures come from [valorant-api.com](https://valorant-api.com).
- Your settings, saved matches, replays it has read and its log (`radian-public.log`) are kept in
  `%APPDATA%\Radian Public`. Delete that folder to start fresh.

## For developers

Run from source (Python 3.10 or newer):

1. Run `INSTALL.bat` once, then `START.bat` (or `DEBUG.bat` to see a console window).
2. Review needs the replay reader [vrfkit](https://github.com/yakisoba0728/vrfkit): install
   [Rust](https://rustup.rs/) and run `tools\build_vrfkit.bat`. It builds a pinned, checked version from source
   into `vendor\vrfkit`.

| Folder | What's in it |
|---|---|
| `radian_public/` | The app: reads the VALORANT client (`riot.py`), builds what the window shows (`engine.py`, `snapshot.py`), reads replays (`replays.py`) and opens the window (`window.py`). |
| `ui/` | The built interface the window loads. |
| `ui-src/` | The interface's source. Run `npm install` then `npm run build` inside it to rebuild `ui/One`. |
| `tests/` | Tests against a fake VALORANT client. Run `TEST.bat` or `python -m unittest discover -s tests`. |
| `tools/` | `build_vrfkit.bat`: builds the replay reader. |
| `packaging/` | `publish.ps1` builds `Radian Public.exe` with PyInstaller (`-LocalOnly` to just build and zip). |

## Credits

- [vrfkit](https://github.com/yakisoba0728/vrfkit) (Apache-2.0) reads VALORANT's replay files. Its licence and
  notice ship in the app's `vrfkit` folder.
- [valorant-api.com](https://valorant-api.com) for names and pictures.

Radian Public isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone
officially involved in producing or managing Riot Games properties. Riot Games and all associated properties are
trademarks or registered trademarks of Riot Games, Inc.
