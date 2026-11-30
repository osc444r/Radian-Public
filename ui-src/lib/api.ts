/*
 * Shared data layer for the Radian prototypes.
 *
 * Inside the prototype window (app://radian/...) it polls the same endpoints
 * as the real Companion: /__api/state every 2 s and /__api/do?op=... for
 * actions. Opened any other way (a plain browser), it plays back
 * ../_shared/sample.json so the design can still be looked at.
 */

export type Result = "W" | "L" | "D";

export type Match = {
  id?: string; when: string; day: string; map: string; agent: string; mode: string;
  score: string; kda: string; acs: number | null; hs: number; rr: number | null; result: Result;
  accountId?: string; account?: string;
  /** Start time, Unix seconds (2.6.500+). */
  ts?: number;
  /** Teammates you queued with (2.6.500+); [] solo; null/missing when Radian didn't record it. */
  party?: { id: string; name: string }[] | null;
  /** Your rank and RR right after this game; competitive only. */
  rankAfter?: string; rrAfter?: number | null;
};

export type Player = {
  id?: string; card?: string; titleId?: string; name: string; tag: string; agent: string;
  /** This act's most-played agents (2.7+). */
  mains?: { agent: string; games: number; wins: number }[];
  /** Agent select only: locked in, hovering (not locked), or nothing picked yet. Missing before 2.6.014. */
  agentState?: "locked" | "hover" | "picking" | "";
  /** Your own watchlist note on this player (not community notes). */
  note?: string;
  /** A note only you see. Stays on this PC and is never sent with a flag. */
  privateNote?: string;
  rank: string; rankShort?: string; rr: number; rrDelta?: number | null; leaderboard?: number;
  party: string; partyIndex?: number; self?: boolean; alias?: string; flags?: string[];
  wintrade?: {
    tier: "low" | "high"; with: string; reason: string; evidence: string[];
    /** The other player, when known (2.6.300+). */
    partnerId?: string;
    detail?: WintradeDetail | null;
  } | null;
  level?: number | null; levelHidden?: boolean; peak?: string; peakWhen?: string;
  hs?: number | null; kd?: number | null; wr?: number | null; games?: number | null;
  seen?: number; seenLast?: string; h2hWins?: number; h2hLosses?: number;
  /** Newest competitive results first: "W" / "L" / "D" (up to 10). */
  recent?: string[];
  statsLoaded?: boolean; unranked?: boolean; smurf?: boolean;
};

/** What the win-trade check looked at: each check (fired or not) and the games the two shared. */
export type WintradeCheck = { on: boolean; [k: string]: number | boolean };
export type WintradeGame = {
  start: number; map?: string; rel: "against" | "party" | "with"; result: "W" | "L" | "D"; score?: string;
  k?: number; d?: number; a?: number; acs?: number; lobbyAcs?: number; idle?: number; kw?: number; kl?: number;
  dmgTo?: number; dmgFrom?: number; killsTo?: number; killsFrom?: number;
  them?: { k?: number; d?: number; a?: number; acs?: number };
};
export type WintradeDetail = {
  source: "teammate" | "pair" | ""; here: "enemy" | "ally" | "away" | "";
  checks: Record<string, WintradeCheck>; games: WintradeGame[]; remembered?: number;
};

export type TeamSummary = { avgRank: string; avgKd: number | null; parties: string[][]; partyCount: number; seen: number; smurfs: string[] };
export type TrendPoint = { rank: string; rr: number; delta: number; score: number };
export type StatLine = { id: string; label: string; hint: string; current?: boolean; games: number; wins: number; losses: number; draws: number; wr: string; kd: string; rr: number; results: string[] };
export type Watch = { name: string; tag: string; note: string; flag: "" | "Cheater" | "Wintrader" | "Thrower"; flags?: string[]; saved: boolean; seen: string; rank: string; alias?: string; privateNote?: string; puuid?: string; ts?: number;
  /** How long ago the saved rank was seen ("" when it comes from your current game). */
  rankWhen?: string;
  /** Riot IDs they used before, newest first. */
  oldNames?: string[] };
export type Lobby = {
  queue: string; queueing: boolean; since: number; owner: string;
  wallet: { vp: number; rp: number; kc: number } | null;
  bundle: { name: string; image: string; price: number; ends: number } | null;
};
export type ActSummary = {
  complete: boolean; found: number; rank: string; rankShort: string; rating: number; games: number; wins: number; losses: number;
  /** When the act ends (Unix ms), 0 when unknown. 2.7+. */
  endsAt?: number;
  winRate: string; kd: string; hs: string; acs: string;
  agents: { name: string; games: number; winRate: string }[]; maps: { name: string; winRate: string; games?: number }[];
  roles: { name: string; pct: string }[]; trend: TrendPoint[];
  /** Numbers for the shareable act recap card. Missing before 2.6.004. */
  recap?: {
    label: string; rrNet: number; start: string; startRr: number; peak: string; peakRr: number; streak: number;
    best: { agent: string; map: string; acs: number; k: number; d: number; win: boolean | null } | null;
  } | null;
};

export type Snapshot = {
  /** Radian Public: is the Riot client reachable, and how far it is through reading your games. */
  public?: boolean; connected?: boolean; error?: string;
  history?: { loading?: boolean; done?: number; total?: number; error?: boolean };
  ready: boolean; sample: boolean; version: string;
  you: { name: string; tag: string; rank: string; rankShort: string; rr: number; peak: string; peakShort: string; peakRr: number; level: number; region: string; accountId?: string };
  actRecord?: ActSummary | { wins: number; games: number } | null;
  matches: Match[]; trend: TrendPoint[];
  stats: { wins: number; losses: number; draws: number; games: number; winRate: string; acs: string; kd: string; hs: string; rr: number };
  agents: { name: string; games: number; winRate: string }[];
  maps: { name: string; winRate: string; games?: number }[];
  roles: { name: string; pct: string }[];
  streak: { kind: string; count: number; rr8: number };
  compare: { current: StatLine; sessions: StatLine[]; days: StatLine[]; months: StatLine[]; dayAverage: StatLine } | null;
  clients: { riot: boolean; valorant: boolean };
  /** Radian key state. Missing in sample data and older builds: treat as ok. */
  license?: { state: "ok" | "needs_key" | "blocked" | "checking"; message: string; code?: string; label: string; hint: string; offline: boolean; features?: Record<string, boolean> };
  live: {
    title: string; meta: string; map: string; mode: string; server: string;
    phase: "" | "PREGAME" | "INGAME"; side: "" | "ATK" | "DEF";
    summary: { lobbyKd: number | null; ally: TeamSummary; enemy: TeamSummary };
    ally: Player[]; enemy: Player[]; lobby?: Lobby | null;
    /** Free-for-all (Deathmatch): no teams, everyone in one list. Radian Public. */
    ffa?: boolean;
  };
  watch: Watch[]; community: Watch[];
  /** Your newest run of ranked games without a long break. Missing in sample data and older builds. */
  /** Settings → Network and Performance (2.7+). */
  system?: {
    network: { perMinute?: number; rateLimited?: number; quiet?: number; paused?: { what: string; secs: number }[]; gameFirst?: boolean; held?: number };
    memoryMb: number | null;
    storage: { matches: number; yours: number; mb: number; names: number };
    gameFirst: boolean;
  } | null;
  /** Duos (people you queued with) and Rivals (people you played against most), from the Match Vault. */
  people?: { duos: PeopleRow[]; rivals: PeopleRow[]; games: number } | null;
  /** Review: VALORANT's replays on this PC. */
  replays?: ReplayList | null;
  /** Your last game, read from the Match Vault. Shown on Live for two hours. */
  debrief?: Debrief | null;
  playSession?: { current: boolean; hint: string; ids: string[]; games: number; wins: number; losses: number; draws: number; kd: string; rr: number; results: string[] } | null;
  /** A vote on Radian's look. Missing in sample data and older builds. */
  vote?: { poll: string; title: string; open: boolean; winner: string; choice: string; ask: boolean; options: { id: string; label: string; blurb: string }[] } | null;
  /** Every vote (Home, Live…), 2.6.602+. */
  votes?: { poll: string; title: string; open: boolean; winner: string; choice: string; ask: boolean; options: { id: string; label: string; blurb: string }[] }[];
  settings: Record<string, unknown> & { update?: string };
};

export type Scene = "idle" | "lobby" | "select" | "ingame";

export const inApp = window.location.protocol === "app:";

/** Has the admin left this feature on? Everything is on unless switched off. */
export function featureOn(s: Snapshot | null | undefined, key: string): boolean {
  return s?.license?.features?.[key] !== false;
}

/** Same request the Companion makes. Resolves to {ok, message}. */
export async function command(op: string, params: Record<string, string> = {}): Promise<{ ok?: boolean; message?: string }> {
  if (!inApp) return { ok: true, message: "Preview only: nothing was saved." };
  const query = new URLSearchParams({ op, ...params });
  const res = await fetch(`${window.location.origin}/__api/do?${query}`, { cache: "no-store" });
  return res.json();
}

/** Open a player's Tracker.gg or VTL page in the default browser. */
export function openProfile(site: "tracker" | "vtl", name: string, tag: string) {
  // No profile to open until the name is known (Riot's match data leaves names out).
  if (!name || name === "?????" || !tag) return;
  if (inApp) {
    void command("open", { site, name, tag });
    return;
  }
  const riot = encodeURIComponent(`${name}#${tag}`);
  const url = site === "tracker"
    ? `https://tracker.gg/valorant/profile/riot/${riot}/overview`
    : `https://www.vtl.lol/player/${encodeURIComponent(name)}-${encodeURIComponent(tag)}`;
  window.open(url, "_blank", "noopener");
}

let samples: (Record<Scene, Snapshot> & { board?: Board; boards?: Record<string, Board> }) | null = null;
let forced: Scene | null = null;
const listeners = new Set<(snap: Snapshot, link: "ok" | "lost") => void>();
let last: Snapshot | null = null;
let lastBody = "";
let misses = 0;

async function loadSamples(): Promise<Record<Scene, Snapshot> & { board?: Board; boards?: Record<string, Board> }> {
  if (samples) return samples;
  const res = await fetch(new URL("../_shared/sample.json", window.location.href).toString(), { cache: "no-store" });
  samples = await res.json();
  return samples!;
}

/** Real data overlaid with a sample match, for looking at Live outside a game. */
export async function sampleScene(scene: Scene): Promise<Snapshot> {
  return (await loadSamples())[scene];
}

/** In the app: show the real snapshot, or a sample scene on top of it ("" = real). */
export function forceScene(scene: Scene | null) {
  forced = scene;
  void tick();
}
export function forcedScene() {
  return forced;
}

/** Why Radian couldn't send its data, or "" when the last read worked. */
let loadError = "";
const errorListeners = new Set<(msg: string, misses: number) => void>();
function setLoadError(msg: string) {
  loadError = msg;
  for (const fn of errorListeners) fn(msg, misses);
}
export function subscribeErrors(fn: (msg: string, misses: number) => void): () => void {
  errorListeners.add(fn);
  fn(loadError, misses);
  return () => errorListeners.delete(fn);
}

/** Radian answers with {ok:false, message} when it can't build its data. Never treat that as data. */
function isSnapshot(v: unknown): v is Snapshot {
  const s = v as Partial<Snapshot> | null;
  return !!s && typeof s === "object" && !!s.you && typeof s.you === "object" && Array.isArray(s.matches) && !!s.live && !!s.settings;
}

function emit(snap: Snapshot, link: "ok" | "lost") {
  last = snap;
  for (const fn of listeners) fn(snap, link);
}

async function tick() {
  try {
    if (!inApp) {
      const scene = forced || (new URLSearchParams(window.location.search).get("scene") as Scene) || "ingame";
      emit(await sampleScene(scene), "ok");
      return;
    }
    const res = await fetch(`${window.location.origin}/__api/state`, { cache: "no-store" });
    const body = await res.text();
    const parsed: unknown = body === lastBody && last ? last : JSON.parse(body);
    if (!isSnapshot(parsed)) {
      const msg = (parsed as { message?: string } | null)?.message;
      throw new Error(msg || "Radian sent something the window couldn't read.");
    }
    let snap: Snapshot = parsed;
    misses = 0;
    lastBody = body;
    if (loadError) setLoadError("");
    if (forced) {
      const demo = await sampleScene(forced);
      snap = { ...snap, live: demo.live };
    }
    emit(snap, "ok");
  } catch (e) {
    misses += 1;
    const known = e instanceof Error && !(e instanceof SyntaxError) && e.message !== "Failed to fetch" ? e.message : "";
    setLoadError(known || loadError);
    if (last && misses >= 3) emit(last, "lost");
  }
}

let timer = 0;
export function subscribe(fn: (snap: Snapshot, link: "ok" | "lost") => void): () => void {
  listeners.add(fn);
  if (last) fn(last, "ok");
  if (!timer) {
    // Every 2 seconds, or every second in agent select so locks show quickly.
    const loop = () => {
      const fast = !!last && last.live?.phase === "PREGAME";
      timer = window.setTimeout(() => void tick().finally(loop), fast ? 1000 : 2000);
    };
    timer = -1;
    void tick().finally(loop);
  }
  return () => listeners.delete(fn);
}
export function refresh() {
  void tick();
}

/* ------------------------------------------------------------- helpers */

export function sceneOf(snap: Snapshot): Scene {
  const live = snap.live;
  if (live.phase === "INGAME") return "ingame";
  if (live.phase === "PREGAME") return "select";
  if (live.lobby && live.ally.length) return "lobby";
  return "idle";
}

/** Only the signed-in account's games (same rule as the Companion). */
export function myMatches(snap: Snapshot): Match[] {
  const account = snap.you.accountId || "";
  if (!account) return snap.matches;
  const others = snap.matches.some((m) => m.accountId && m.accountId !== account);
  return snap.matches.filter((m) => (m.accountId ? m.accountId === account : !others));
}

const TIERS = ["iron", "bronze", "silver", "gold", "platinum", "diamond", "ascendant", "immortal", "radiant"];
const SHORT: Record<string, string> = {
  iron: "iron", bronze: "bronze", bron: "bronze", silver: "silver", silv: "silver", gold: "gold",
  platinum: "platinum", plat: "platinum", diamond: "diamond", dia: "diamond", ascendant: "ascendant",
  asc: "ascendant", immortal: "immortal", immo: "immortal", imm: "immortal", radiant: "radiant", rad: "radiant",
};

export function rankTier(name: string): string {
  const head = (name || "").toLowerCase().split(/\s+/)[0] || "";
  return SHORT[head] || "";
}

/** 0 (Iron 1) … 24 (Radiant); -1 when unranked/unknown. */
export function rankValue(name: string): number {
  const tier = rankTier(name);
  if (!tier) return -1;
  const i = TIERS.indexOf(tier);
  if (tier === "radiant") return 24;
  const div = Number((name.match(/(\d)\s*$/) || [])[1] || 1);
  return i * 3 + (div - 1);
}

export function rankFromValue(value: number): string {
  if (value < 0) return "Unranked";
  if (value >= 24) return "Radiant";
  const tier = TIERS[Math.floor(value / 3)];
  return `${tier[0].toUpperCase()}${tier.slice(1)} ${(value % 3) + 1}`;
}

export function rankFull(name: string): string {
  const v = rankValue(name);
  return v < 0 ? (name || "Unranked") : rankFromValue(v);
}

export const RANK_COLOR: Record<string, string> = {
  iron: "#8b8f94", bronze: "#b0805a", silver: "#c3cbd1", gold: "#e8b84a", platinum: "#4fb3c4",
  diamond: "#b58cf0", ascendant: "#3fbf7f", immortal: "#d8566f", radiant: "#ffe08a",
};
export function rankColor(name: string): string {
  return RANK_COLOR[rankTier(name)] || "#8b8f94";
}

export function rankImg(name: string): string {
  const v = rankValue(name);
  if (v < 0) return "";
  const full = rankFromValue(v).toLowerCase().replace(/\s+/g, "-");
  return `../_shared/ranks/${full}.webp`;
}

export function agentImg(name: string): string {
  const slug = (name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return slug ? `../_shared/agents/${slug}.webp` : "";
}

export function hasAgent(p: Player): boolean {
  const a = (p.agent || "").trim();
  return a !== "" && a !== "—" && a !== "Picking";
}

/** Locked in during agent select. Older Radian builds didn't say, so any agent counted. */
export function isLocked(p: Player): boolean {
  if (p.agentState) return p.agentState === "locked" && hasAgent(p);
  return hasAgent(p);
}

/** Looking at an agent in agent select but not locked yet. */
export function isHovering(p: Player): boolean {
  return p.agentState === "hover" && hasAgent(p);
}

export function cardImg(id?: string): string {
  return id ? `https://media.valorant-api.com/playercards/${encodeURIComponent(id)}/smallart.png` : "";
}

export function pct(text: string | number | null | undefined): number | null {
  if (text == null) return null;
  const n = typeof text === "number" ? text : parseFloat(String(text));
  return Number.isFinite(n) ? n : null;
}

export function parseKda(kda: string): { k: number; d: number; a: number } {
  const [k, d, a] = (kda || "").split("/").map((x) => parseInt(x, 10) || 0);
  return { k, d, a };
}

export function signed(n: number | null | undefined): string {
  if (n == null) return "—";
  return n > 0 ? `+${n}` : `${n}`;
}

export function riotId(p: { name: string; tag: string }) {
  return p.tag ? `${p.name}#${p.tag}` : p.name;
}

/* --------------------------------------------- art from valorant-api.com */

type Art = { agents: Record<string, { portrait: string; bust: string; color: string; role: string }>; maps: Record<string, { splash: string; list: string }>; roles: Record<string, string>;
  /** Guns by uuid and by name: kill-feed icon. */ weapons: Record<string, { name: string; icon: string }>;
  /** Agent abilities by name, for kills made with one. */ abilities: Record<string, { name: string; icon: string; agent: string }>;
  /** Armour by uuid (valorant-api gear), for replay loadouts. */ gear?: Record<string, { name: string; icon: string }> };
const artKey = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
/** What a kill was made with: a gun, an ability, or just its name when the art hasn't loaded. */
/** Riot says GrenadeAbility where valorant-api says Grenade. */
function abilitySlot(slot: string): string {
  const s = String(slot || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return s === "grenadeability" ? "grenade" : s;
}

export interface PeopleRow {
  id: string; name: string; tag: string; games: number; wins: number; losses: number; draws: number;
  wr: number | null; last: string; lastMs: number; agents: string[]; map: string;
  /** Rivals only: your kills on them and theirs on you. */
  killed?: number | null; died?: number | null;
}

export interface Debrief {
  id: string; endedMs: number; ago: string; map: string; mode: string; agent: string;
  won: boolean | null; draw: boolean; score: string; kda: string; rr: number | null; place: string;
  stats: { label: string; value: string; avg: string; tone: "" | "up" | "down" }[];
  points: { text: string; tone: "" | "good" | "bad" }[];
  rounds: ("W" | "L" | "D")[]; half: number;
  sides: { attack: string; defence: string } | null;
  duel: { killed?: { name: string; n: number; agent: string }; by?: { name: string; n: number; agent: string } };
  usual: number;
}

/** An agent's ability by key (C, Q, E, X): name and icon from valorant-api. */
export function abilityArt(agent: string, key: string): { name: string; icon: string } {
  const slot = ({ C: "grenade", Q: "ability1", E: "ability2", X: "ultimate" } as Record<string, string>)[key] || "";
  const hit = art?.abilities[`${artKey(agent || "")}|${slot}`];
  return hit ? { name: hit.name, icon: hit.icon } : { name: key ? `${key} ability` : "Ability", icon: "" };
}

/** Armour by uuid: name and icon, or a plain label before the art loads. */
export function gearArt(uuid: string): { name: string; icon: string } {
  const g = art?.gear?.[String(uuid || "").toLowerCase()];
  return g || { name: uuid ? "Armour" : "", icon: "" };
}

/** Abilities Riot reports as a gun uuid (they're not in valorant-api's weapon list). */
const ABILITY_GUNS: Record<string, [string, string, string]> = {
  "856d9a7e-4b06-dc37-15dc-9d809c37cb90": ["Chamber", "ability1", "Headhunter"],
  "39099fb5-4293-def4-1e09-2e9080ce7456": ["Chamber", "ultimate", "Tour De Force"],
};

export function killWeapon(raw: string): { name: string; icon: string; ability: boolean } {
  const a = art;
  const id = String(raw || "").trim();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id);
  const w = a?.weapons[id.toLowerCase()] || a?.weapons[artKey(id)];
  if (w) return { name: w.name, icon: w.icon, ability: false };
  const asGun = ABILITY_GUNS[id.toLowerCase()];
  if (asGun) {
    const hit = a?.abilities[`${artKey(asGun[0])}|${asGun[1]}`];
    return { name: hit?.name || asGun[2], icon: hit?.icon || "", ability: true };
  }
  if (id.startsWith("ability:")) {
    const [, agent, slot] = id.split(":");
    const hit = a?.abilities[`${artKey(agent || "")}|${abilitySlot(slot || "")}`];
    return hit ? { name: hit.name, icon: hit.icon, ability: true } : { name: "Ability", icon: "", ability: true };
  }
  if (id === "Spike") return { name: "Spike", icon: "", ability: false };
  if (id === "Fall") return { name: "Fall damage", icon: "", ability: false };
  const ab = a?.abilities[artKey(id)];
  if (ab) return { name: ab.name, icon: ab.icon, ability: true };
  if (!id || uuid) return { name: "Ability", icon: "", ability: true };
  return { name: id, icon: "", ability: false };
}
let art: Art | null = null;
let artPromise: Promise<Art> | null = null;

/** Full portraits and map splashes. Falls back to the bundled busts offline. */
export function loadArt(): Promise<Art> {
  if (art) return Promise.resolve(art);
  if (artPromise) return artPromise;
  artPromise = (async () => {
    const out: Art = { agents: {}, maps: {}, roles: {}, weapons: {}, abilities: {}, gear: {} };
    try {
      const [ag, mp] = await Promise.all([
        fetch("https://valorant-api.com/v1/agents?isPlayableCharacter=true").then((r) => r.json()),
        fetch("https://valorant-api.com/v1/maps").then((r) => r.json()),
      ]);
      for (const a of ag.data || []) {
        const key = String(a.displayName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        out.agents[key] = {
          portrait: a.fullPortrait || a.bustPortrait || "",
          bust: a.bustPortrait || a.displayIcon || "",
          color: a.backgroundGradientColors?.[0] ? `#${String(a.backgroundGradientColors[0]).slice(0, 6)}` : "",
          role: a.role?.displayName || "",
        };
        if (a.role?.displayName && a.role?.displayIcon) out.roles[a.role.displayName] = a.role.displayIcon;
        for (const ab of a.abilities || []) {
          if (ab?.displayName && ab?.displayIcon) out.abilities[artKey(ab.displayName)] = { name: ab.displayName, icon: ab.displayIcon, agent: a.displayName || "" };
          // Riot's own match data names ability kills by slot: "ability:<Agent>:<Slot>".
          if (ab?.displayName && ab?.slot) out.abilities[`${artKey(a.displayName || "")}|${abilitySlot(ab.slot)}`] = { name: ab.displayName, icon: ab.displayIcon || "", agent: a.displayName || "" };
        }
      }
      for (const m of mp.data || []) {
        const key = String(m.displayName || "").toLowerCase();
        out.maps[key] = { splash: m.splash || "", list: m.listViewIcon || "" };
      }
    } catch {
      /* offline: callers use local art */
    }
    try {
      const wp = await fetch("https://valorant-api.com/v1/weapons").then((r) => r.json());
      for (const w of wp.data || []) {
        const row = { name: String(w.displayName || ""), icon: String(w.killStreamIcon || w.displayIcon || "") };
        if (w.uuid) out.weapons[String(w.uuid).toLowerCase()] = row;
        if (w.displayName) out.weapons[artKey(w.displayName)] = row;
      }
    } catch {
      /* kill feed falls back to weapon names */
    }
    try {
      const gr = await fetch("https://valorant-api.com/v1/gear").then((r) => r.json());
      for (const g of gr.data || []) {
        if (g.uuid) out.gear![String(g.uuid).toLowerCase()] = { name: String(g.displayName || ""), icon: String(g.displayIcon || "") };
      }
    } catch {
      /* loadouts fall back to "Armour" */
    }
    art = out;
    return out;
  })();
  return artPromise;
}

export function artNow(): Art | null {
  return art;
}

/** Riot's own role icons (white on clear), as valorant-api.com serves them. */
const ROLE_ICON_URL: Record<string, string> = {
  Duelist: "https://media.valorant-api.com/agents/roles/dbe8757e-9e92-4ed4-b39f-9dfc589691d4/displayicon.png",
  Initiator: "https://media.valorant-api.com/agents/roles/1b47567f-8f7b-444b-aae3-b0c634622d10/displayicon.png",
  Controller: "https://media.valorant-api.com/agents/roles/4ee40330-ecdd-4f2f-98a8-eb1243428373/displayicon.png",
  Sentinel: "https://media.valorant-api.com/agents/roles/5fc02f99-4091-4486-a531-98459a3e95e9/displayicon.png",
};
export function roleIcon(role: string): string[] {
  return [art?.roles?.[role] || "", ROLE_ICON_URL[role] || ""].filter(Boolean);
}

export const ROLE: Record<string, string> = {
  jett: "Duelist", reyna: "Duelist", raze: "Duelist", phoenix: "Duelist", yoru: "Duelist", neon: "Duelist", iso: "Duelist", waylay: "Duelist", hush: "Duelist",
  sova: "Initiator", breach: "Initiator", skye: "Initiator", kayo: "Initiator", fade: "Initiator", gekko: "Initiator", tejo: "Initiator",
  omen: "Controller", brimstone: "Controller", viper: "Controller", astra: "Controller", harbor: "Controller", clove: "Controller", miks: "Controller",
  sage: "Sentinel", cypher: "Sentinel", killjoy: "Sentinel", chamber: "Sentinel", deadlock: "Sentinel", vyse: "Sentinel", veto: "Sentinel",
};
export function roleOf(agent: string): string {
  const key = (agent || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  // valorant-api's role wins once loaded, so new agents are right without an update.
  return art?.agents[key]?.role || ROLE[key] || "";
}

/** "Ascendant 2" → "Asc 2"; keeps unknown text as is. */
export function rankShort(name: string): string {
  const v = rankValue(name);
  if (v < 0) return name || "Unranked";
  if (v >= 24) return "Radiant";
  const full = rankFromValue(v);
  const [tier, div] = full.split(" ");
  const ab: Record<string, string> = { Iron: "Iron", Bronze: "Brnz", Silver: "Silv", Gold: "Gold", Platinum: "Plat", Diamond: "Dia", Ascendant: "Asc", Immortal: "Imm" };
  return `${ab[tier] || tier} ${div}`;
}

/** Your saved aliases live on watchlist entries. */
export function aliasesOf(snap: Snapshot): Watch[] {
  return snap.watch.filter((w) => !!w.alias);
}

/** Personal watchlist entries (flagged or noted), without alias-only rows. */
export function watchOnly(snap: Snapshot): Watch[] {
  return snap.watch.filter((w) => w.flag || w.note || (!w.alias && !w.privateNote));
}

/* ------------------------------------------------------- match helpers */

const MAP_UUID: Record<string, string> = {
  ascent: "7eaecc1b-4337-bbf6-6ab9-04b8f06b3319", bind: "2c9d57ec-4431-9c5e-2939-8f9ef6dd5cba",
  haven: "2bee0dc9-4ffe-519b-1cbd-7fbe763a6047", split: "d960549e-485c-e861-8d71-aa9d1aed12a2",
  icebox: "e2ad5c54-4114-a870-9641-8ea21279579a", breeze: "2fb9a4fd-47b8-4e7d-a969-74b4046ebd53",
  fracture: "b529448b-4d60-346e-e89e-00a4c527a405", pearl: "fd267378-4d1d-484f-ff52-77821ed10dc2",
  lotus: "2fe4ed3a-450a-948b-6d6b-e89a78e680a9", sunset: "92584fbe-486a-b1b2-9faa-39b0f486b498",
  abyss: "224b0a95-48b9-f703-1bd8-67aca101a61f",
};

/** Wide map banner (valorant-api listViewIcon). "" if unknown; callers hide it on error. */
export function mapBanner(name: string): string {
  const key = (name || "").toLowerCase();
  const fromApi = art?.maps[key]?.list;
  if (fromApi) return fromApi;
  const id = MAP_UUID[key];
  return id ? `https://media.valorant-api.com/maps/${id}/listviewicon.png` : "";
}

/** Round-based modes have a meaningful score split and ACS. */
export function isRoundMode(m: Match): boolean {
  return !/deathmatch|escalation|range/i.test(m.mode || "");
}

export function scoreParts(m: Match): [number, number] | null {
  const parts = (m.score || "").split(/[–-]/).map((x) => parseInt(x, 10));
  return parts.length === 2 && parts.every((x) => Number.isFinite(x)) ? [parts[0], parts[1]] : null;
}

export function kdOf(m: Match): number {
  const { k, d } = parseKda(m.kda);
  return d ? k / d : k;
}

/** Group consecutive matches by their day label. */
export function byDay(ms: Match[]): { day: string; games: Match[]; wins: number; losses: number; rr: number }[] {
  const out: { day: string; games: Match[]; wins: number; losses: number; rr: number }[] = [];
  for (const m of ms) {
    let g = out[out.length - 1];
    if (!g || g.day !== m.day) { g = { day: m.day, games: [], wins: 0, losses: 0, rr: 0 }; out.push(g); }
    g.games.push(m);
    if (m.result === "W") g.wins++;
    if (m.result === "L") g.losses++;
    g.rr += m.rr ?? 0;
  }
  return out;
}

/** Big map splash for headers. */
export function mapSplash(name: string): string {
  const key = (name || "").toLowerCase();
  const fromApi = art?.maps[key]?.splash;
  if (fromApi) return fromApi;
  const id = MAP_UUID[key];
  return id ? `https://media.valorant-api.com/maps/${id}/splash.png` : "";
}

/** 256px rank emblem from valorant-api (local 64px icon is the fallback). */
export function rankLarge(name: string): string {
  const v = rankValue(name);
  if (v < 0) return "";
  return `https://media.valorant-api.com/competitivetiers/03621f52-342b-cf4e-4f86-9350a49c6d04/${v + 3}/largeicon.png`;
}

export function cardWide(id?: string): string {
  return id ? `https://media.valorant-api.com/playercards/${encodeURIComponent(id)}/wideart.png` : "";
}


/* -------------------------------------------------------- match detail */

export type BoardPlayer = {
  name: string; tag: string; puuid?: string; agent: string; rank: string; self: boolean;
  k: number; d: number; a: number; kd: number | null; acs: number | null; score: number | null;
  hs: number | null; adr: number | null; kast: number | null; fb: number | null; fd: number | null;
  mk: Record<string, number>;
};
export type BoardRound = { n: number; us: boolean | null; end: string; site: string; plant: string; defuse: string; plant_at?: number | null; defuse_at?: number | null; kills: { killer: string; victim: string; weapon: string; t: number }[] };
export type Board = {
  map: string; mode: string; score: string; won: boolean | null; draw: boolean; partial: boolean; note: string;
  rounds: BoardRound[]; events: { round: number; text: string }[];
  teams: { label: string; won: boolean | null; rounds: number | null; players: BoardPlayer[] }[];
};
export type DetailReply = { ok?: boolean; pending?: boolean; message?: string; board?: Board };

/** Full scoreboard of one past match. In the app Radian loads it in the background: call again while `pending`. */
export async function matchDetail(id: string): Promise<DetailReply> {
  if (!inApp) {
    const s = await loadSamples();
    const board = (s.boards && s.boards[id]) || s.board;
    return board ? { ok: true, board } : { ok: false, message: "No sample scoreboard." };
  }
  return (await command("detail", { id })) as DetailReply;
}

/** One replay in VALORANT's folder, for the Review list. */
export type ReplayItem = {
  id: string; state: "ready" | "waiting" | "reading" | "failed"; reason: string;
  map: string; agent: string; queue: string; won: boolean | null; us: number | null; them: number | null;
  k: number | null; d: number | null; a: number | null; start: number; mb: number;
};
export type ReplayList = { reader: boolean; folder: boolean; items: ReplayItem[]; syncing: boolean; lastSync: number };

/** A replay as the viewer plays it. Positions are 0..1000 on the minimap, 8 a second. */
export type ReplayRound = {
  n: number; len: number;
  /** player index -> flat [tick, u, v, facing°, tick, u, v, facing°, ...]; a tick is `sampleMs`. */
  tracks: Record<string, number[]>;
  /** [ms into the round, killer index, victim index, weapon: gun uuid / "ability:Agent:Slot" / "Spike" / "Fall"] */
  kills: [number, number, number, string?][];
  /** When the buy phase ended (barrier drop) and the round was over, ms into the round. */
  buyEnd?: number | null; over?: number | null;
  /** Ability casts: [ms into the round, player index, key C/Q/E/X, u, v] (where they stood). */
  casts?: [number, number, string, number?, number?][];
  /** What each player held: player index -> [[ms into the round, weapon name], ...]. */
  held?: Record<string, [number, string][]>;
  /** Per player: [loadout value, credits spent, weapon uuid, armour uuid]. */
  eco?: Record<string, [number, number, string, string]>;
  spike: { planted?: number; defused?: number; exploded?: number };
  redAttacks: boolean;
  win?: string; result?: string; loadout?: Record<string, number>; plantAt?: [number, number]; site?: string;
};
export type ReplayPlayer = { id: string; agentId: string; agent?: string; name?: string; tag?: string; team?: string; self?: boolean };
export type Replay = {
  id: string; build: string; sampleMs: number;
  map: { name: string; icon: string; splash: string };
  players: ReplayPlayer[]; myTeam?: string; rounds: ReplayRound[];
  summary?: { queue: string; start: number; teams: Record<string, { won: boolean; rounds: number }> };
};
export type ReplayReply = { ok?: boolean; pending?: boolean; message?: string; replay?: Replay };

/** One replay for the viewer. In the app Radian reads it in the background: call again while `pending`. */
export async function replayData(id: string): Promise<ReplayReply> {
  if (!inApp) {
    try {
      const res = await fetch("../_shared/sample-replay.json", { cache: "no-store" });
      return { ok: true, replay: (await res.json()) as Replay };
    } catch {
      return { ok: false, message: "No sample replay." };
    }
  }
  return (await command("replay", { id })) as ReplayReply;
}
