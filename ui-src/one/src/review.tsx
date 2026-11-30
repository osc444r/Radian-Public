/* Review: VALORANT's replays on this PC as a 2D replay (Auto sync reads them in the background). */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { abilityArt, agentImg, command, gearArt, killWeapon, loadArt, mapBanner, mapSplash, refresh, replayData, type Replay, type ReplayItem, type ReplayList, type ReplayRound, type Snapshot } from "../../lib/api";

const ALLY = "#3fd0e6", ENEMY = "#ff5a6a";
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const day = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
function ago(ms: number) {
  const m = Math.max(0, Math.round((Date.now() - ms) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}
const queueName = (q: string) => ({ competitive: "Competitive", unrated: "Unrated", swiftplay: "Swiftplay", premier: "Premier", deathmatch: "Deathmatch", hurm: "Team Deathmatch", spikerush: "Spike Rush" } as Record<string, string>)[q] || (q ? q[0].toUpperCase() + q.slice(1) : "");

export function ReviewPage({ s }: { s: Snapshot }) {
  const [open, setOpen] = useState("");
  const list = s.replays;
  if (open) return <ReplayViewer id={open} item={list?.items.find((i) => i.id === open)} onBack={() => setOpen("")} />;
  return <ReplayListView list={list} onOpen={setOpen} />;
}

/* ------------------------------------------------------------------ list */

function ReplayListView({ list, onOpen }: { list: ReplayList | null | undefined; onOpen: (id: string) => void }) {
  const [msg, setMsg] = useState("");
  const check = async () => { const r = await command("replay_sync"); setMsg(r.message || ""); refresh(); };
  const items = list?.items || [];
  const status = !list ? "" : list.syncing ? "Reading a new replay…" : list.lastSync ? `Up to date · checked ${ago(list.lastSync)}` : "Starting…";
  return (
    <div className="page rv-page">
      <section className="rv-head">
        <div>
          <h2>Replays</h2>
          <p>Matches you've downloaded a replay for in VALORANT. Auto sync reads new ones in the background, never while you're playing.</p>
        </div>
        {list?.reader ? <span className="rv-sync"><i className={list.syncing ? "busy" : ""} />{msg || status}<button type="button" onClick={check}>Check now</button></span> : null}
      </section>
      {!list ? <div className="dr-empty"><b>Loading…</b></div>
        : !list.reader ? <div className="dr-empty"><b>The replay reader is missing</b><span>This copy of Radian Public was built without it. Downloading the latest version fixes it.</span></div>
        : !items.length ? (
          <div className="dr-empty rv-empty">
            <b>No replays yet</b>
            <span>In VALORANT, open a match from your match history and download its replay. It shows up here within a minute. VALORANT keeps only your most recent replays, so older ones drop off here too.</span>
          </div>
        ) : (
          <div className="rv-grid">
            {items.map((it) => <ReplayCard key={it.id} it={it} onOpen={onOpen} />)}
          </div>
        )}
    </div>
  );
}

/** Map art from valorant-api; renders nothing until one loads (Radian's browser only shows remote images in <img>). */
function Art({ srcs, className }: { srcs: string[]; className: string }) {
  const list = srcs.filter(Boolean);
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [list.join("|")]);
  if (i >= list.length) return null;
  return <img src={list[i]} alt="" className={className} draggable={false} onError={() => setI((n) => n + 1)} />;
}

const STATE: Record<ReplayItem["state"], string> = { ready: "Ready", reading: "Reading", waiting: "Not read yet", failed: "Can't read" };

function ReplayCard({ it, onOpen }: { it: ReplayItem; onOpen: (id: string) => void }) {
  const res = it.won === true ? "win" : it.won === false ? (it.us != null && it.us === it.them ? "draw" : "loss") : "";
  const score = it.us != null && it.them != null;
  const meta = it.k != null ? `${it.k} / ${it.d} / ${it.a}` : "";
  const tip = it.state === "failed" ? it.reason : it.state === "waiting" ? "Not read yet: opens in a few seconds" : `Watch ${it.map || "this match"}`;
  return (
    <button type="button" className={`rv-card ${it.state} ${res}`} disabled={it.state === "failed"} onClick={() => onOpen(it.id)} title={tip}>
      <Art srcs={[mapSplash(it.map), mapBanner(it.map)]} className="rv-art" />
      <span className="rv-shade" />
      <span className="rv-top">
        <span className="rv-when">{[queueName(it.queue), day(it.start)].filter(Boolean).join(" · ")}</span>
        <span className={`rv-state ${it.state}`}><i />{STATE[it.state]}</span>
      </span>
      <span className="rv-play-ic" aria-hidden><svg width="18" height="18" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg></span>
      <span className="rv-bottom">
        <span className="rv-left">
          <b className="rv-mapname">{it.map || "Replay"}</b>
          <span className="rv-meta">
            {it.agent ? <img src={agentImg(it.agent)} alt="" width={22} height={22} /> : null}
            {it.agent ? <span className="rv-agent">{it.agent}</span> : null}
            {meta ? <span>{meta}</span> : !it.agent ? <span>Not in your match history</span> : null}
          </span>
        </span>
        {score || res ? (
          <span className={`rv-score ${res}`}>
            <small>{res === "win" ? "Victory" : res === "loss" ? "Defeat" : res === "draw" ? "Draw" : ""}</small>
            {score ? <b>{it.us}<i>:</i>{it.them}</b> : null}
          </span>
        ) : null}
      </span>
      {it.state === "failed" ? <span className="rv-why">{it.reason}</span> : null}
    </button>
  );
}

/* ------------------------------------------------------------------ viewer */

type Track = { t: number[]; u: number[]; v: number[]; a: number[] };
type Pos = { u: number; v: number; a: number };

function prepRound(r: ReplayRound): Record<number, Track> {
  const out: Record<number, Track> = {};
  for (const [k, flat] of Object.entries(r.tracks)) {
    const tr: Track = { t: [], u: [], v: [], a: [] };
    for (let i = 0; i + 3 < flat.length; i += 4) { tr.t.push(flat[i]); tr.u.push(flat[i + 1]); tr.v.push(flat[i + 2]); tr.a.push(flat[i + 3]); }
    out[Number(k)] = tr;
  }
  return out;
}

/** Where a player is at a tick (fractional), eased between samples. */
function posAt(tr: Track | undefined, tick: number): Pos | null {
  if (!tr || !tr.t.length || tick < tr.t[0] - 8) return null;
  let lo = 0, hi = tr.t.length - 1;
  if (tick >= tr.t[hi]) return { u: tr.u[hi], v: tr.v[hi], a: tr.a[hi] };
  if (tick <= tr.t[0]) return { u: tr.u[0], v: tr.v[0], a: tr.a[0] };
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (tr.t[mid] <= tick) lo = mid; else hi = mid; }
  const gap = tr.t[hi] - tr.t[lo];
  if (gap > 8) return { u: tr.u[lo], v: tr.v[lo], a: tr.a[lo] };          // a jump (teleport, respawn): don't slide
  const f = (tick - tr.t[lo]) / gap;
  let da = tr.a[hi] - tr.a[lo];
  if (da > 180) da -= 360; else if (da < -180) da += 360;
  return { u: tr.u[lo] + (tr.u[hi] - tr.u[lo]) * f, v: tr.v[lo] + (tr.v[hi] - tr.v[lo]) * f, a: tr.a[lo] + da * f };
}

const SPEEDS = [1, 2, 4];

type Outcome = "elim" | "defuse" | "boom" | "time" | "surrender" | "";
function outcomeOf(r: ReplayRound): Outcome {
  const x = (r.result || "").toLowerCase();
  if (!x) return "";
  if (/defus/.test(x)) return "defuse";
  if (/detonat|explod/.test(x)) return "boom";
  if (/surrender/.test(x)) return "surrender";
  if (/elimin/.test(x)) return "elim";
  return "time";
}

/** How a round ended: elimination, spike defused, spike detonated, time ran out, surrender. */
function OutcomeIcon({ o }: { o: Outcome }) {
  const common = { width: 16, height: 16, viewBox: "0 0 24 24", "aria-hidden": true };
  if (o === "elim") return <svg {...common} fill="currentColor"><path d="M12 2C7 2 3.5 5.6 3.5 10.3c0 2.7 1.2 4.6 3 5.8V19a1 1 0 0 0 1 1h1.6v-2h1.6v2h2.6v-2h1.6v2h1.6a1 1 0 0 0 1-1v-2.9c1.8-1.2 3-3.1 3-5.8C20.5 5.6 17 2 12 2Zm-3.4 11.2a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm6.8 0a2 2 0 1 1 0-4 2 2 0 0 1 0 4Z" /></svg>;
  if (o === "defuse") return <svg {...common} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round"><path d="M12 3 20 12 12 21 4 12Z" /><path d="m8.6 12.2 2.3 2.3 4.6-4.8" strokeLinecap="round" /></svg>;
  if (o === "boom") return <svg {...common} fill="currentColor"><path d="M12 1.5 14 7.7l5.6-3-2.7 5.8 5.6 1.5-5.6 1.6 2.7 5.7-5.6-3L12 22.5l-2-6.2-5.6 3 2.7-5.7L1.5 12l5.6-1.5L4.4 4.7l5.6 3Z" /></svg>;
  if (o === "time") return <svg {...common} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9.5 2.5h5" /></svg>;
  if (o === "surrender") return <svg {...common} fill="currentColor"><path d="M5 2h2v20H5zM8 3h11l-3 4.5L19 12H8z" /></svg>;
  return <svg {...common} fill="currentColor"><circle cx="12" cy="12" r="3" /></svg>;
}

function ReplayViewer({ id, item, onBack }: { id: string; item?: ReplayItem; onBack: () => void }) {
  const [state, setState] = useState<{ replay?: Replay; msg: string; done: boolean }>({ msg: "Reading this replay…", done: false });
  useEffect(() => {
    let alive = true, tries = 0, timer = 0;
    const ask = async () => {
      tries += 1;
      try {
        const r = await replayData(id);
        if (!alive) return;
        if (r.replay) setState({ replay: r.replay, msg: "", done: true });
        else if (r.pending && tries < 120) { setState({ msg: r.message || "Reading this replay…", done: false }); timer = window.setTimeout(ask, 800); }
        else setState({ msg: r.message || "Couldn't open this replay.", done: true });
      } catch {
        if (alive) setState({ msg: "Couldn't open this replay.", done: true });
      }
    };
    void ask();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [id]);
  if (!state.replay) {
    return (
      <div className="page rv-page">
        <button type="button" className="rv-back" onClick={onBack} aria-label="Back to replays" title="Back to replays">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <div className={`dr-empty ${state.done ? "" : "rv-loading"}`}><b>{state.msg}</b>{!state.done ? <span>Big replays take a few seconds the first time. After that they open straight away.</span> : null}</div>
      </div>
    );
  }
  return <Player replay={state.replay} item={item} onBack={onBack} />;
}

/* ------------------------------------------------------------------ in-game clock */

const ROUND_MS = 100_000;          // 1:40 of round time after the barriers drop
const SPIKE_MS = 45_000;           // VALORANT's spike timer
type Phase = "buy" | "live" | "planted" | "over";

/** What VALORANT's own timer showed at this moment of the round. */
function gameClock(r: ReplayRound, t: number): { phase: Phase; left: number; label: string } {
  const sp = r.spike || {};
  const be = r.buyEnd ?? null;
  const end = r.over ?? r.len;
  if (sp.defused != null && t >= sp.defused) return { phase: "over", left: 0, label: "Spike defused" };
  if (sp.exploded != null && t >= sp.exploded) return { phase: "over", left: 0, label: "Spike detonated" };
  if (t >= end) return { phase: "over", left: 0, label: "Round over" };
  if (be != null && t < be) return { phase: "buy", left: be - t, label: "Buy phase" };
  if (sp.planted != null && t >= sp.planted) {
    const boom = sp.exploded ?? sp.planted + SPIKE_MS;
    return { phase: "planted", left: Math.max(0, boom - t), label: "Spike planted" };
  }
  if (be == null) return { phase: "live", left: 0, label: "" };
  return { phase: "live", left: Math.max(0, ROUND_MS - (t - be)), label: "Round" };
}
const cd = (ms: number) => { const s = Math.ceil(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };

/* ------------------------------------------------------------------ spike icons */

function SpikeGlyph({ kind, size = 18 }: { kind: "planted" | "defused" | "boom"; size?: number }) {
  if (kind === "boom") {
    return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden><path d="M12 1.5 14 7.7l5.6-3-2.7 5.8 5.6 1.5-5.6 1.6 2.7 5.7-5.6-3L12 22.5l-2-6.2-5.6 3 2.7-5.7L1.5 12l5.6-1.5L4.4 4.7l5.6 3Z" fill="currentColor" /></svg>;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      {/* the spike: a diamond core with its four prongs */}
      <path d="M12 2.5 15 9l-3 13-3-13Z" fill="currentColor" opacity={kind === "defused" ? 0.45 : 1} />
      <path d="M4 9.5 9 9l3 3.5L9 15l-5-.5ZM20 9.5 15 9l-3 3.5 3 2.5 5-.5Z" fill="currentColor" opacity={kind === "defused" ? 0.35 : 0.75} />
      {kind === "defused" ? <path d="m7 13.5 3.2 3.2L17.5 9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /> : null}
    </svg>
  );
}

/* ------------------------------------------------------------------ viewer options and drawings */

type Opts = { icon: number; cone: number; util: boolean; names: boolean; rotate: boolean; dead: "fade" | "show" | "hide" };
const OPTS_KEY = "radian.replay.opts";
const ZOOM_MAX = 4;
const DEAD_FULL = 2500;   // ms a dead player's marker stays as it was
const DEAD_FADE = 1500;   // ms it takes to fade down
const DEFAULT_OPTS: Opts = { icon: 1, cone: 1, util: true, names: false, rotate: true, dead: "fade" };
function loadOpts(): Opts {
  try { return { ...DEFAULT_OPTS, ...JSON.parse(localStorage.getItem(OPTS_KEY) || "{}") }; } catch { return DEFAULT_OPTS; }
}

type Tool = "" | "pen" | "arrow" | "circle" | "erase";
type Stroke = { k: "pen" | "arrow" | "circle"; c: string; w: number; p: number[] };
const DRAW_COLORS = ["#f4f4f5", "#ffc35a", "#3fd0e6", "#ff5a6a", "#3ee6a8", "#b48cff"];
const drawKey = (id: string) => `radian.replay.draw.${id}`;
function loadDrawings(id: string): Stroke[] {
  try { const v = JSON.parse(localStorage.getItem(drawKey(id)) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; }
}

function strokePath(s: Stroke): string {
  const p = s.p;
  if (s.k === "pen") return p.length >= 2 ? `M${p[0]} ${p[1]}` + Array.from({ length: (p.length - 2) / 2 }, (_, i) => ` L${p[2 + i * 2]} ${p[3 + i * 2]}`).join("") : "";
  return "";
}

function StrokeShape({ s, onErase }: { s: Stroke; onErase?: () => void }) {
  const common = { stroke: s.c, strokeWidth: s.w, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const, onPointerDown: onErase ? (e: React.PointerEvent) => { e.stopPropagation(); onErase(); } : undefined, className: onErase ? "rv-erasable" : "" };
  if (s.k === "pen") return <path d={strokePath(s)} {...common} />;
  const [x1, y1, x2, y2] = s.p;
  if (s.k === "circle") return <circle cx={x1} cy={y1} r={Math.hypot(x2 - x1, y2 - y1)} {...common} fill={`${s.c}22`} />;
  const ang = Math.atan2(y2 - y1, x2 - x1), h = 18 + s.w * 2;
  const hx1 = x2 - h * Math.cos(ang - 0.45), hy1 = y2 - h * Math.sin(ang - 0.45);
  const hx2 = x2 - h * Math.cos(ang + 0.45), hy2 = y2 - h * Math.sin(ang + 0.45);
  return <g {...common}><line x1={x1} y1={y1} x2={x2} y2={y2} /><path d={`M${hx1} ${hy1} L${x2} ${y2} L${hx2} ${hy2}`} /></g>;
}

/* ------------------------------------------------------------------ the player */

function Player({ replay, item, onBack }: { replay: Replay; item?: ReplayItem; onBack: () => void }) {
  const rounds = replay.rounds;
  const [ri, setRi] = useState(0);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [opts, setOptsState] = useState<Opts>(loadOpts);
  const setOpts = (o: Partial<Opts>) => setOptsState((x) => { const n = { ...x, ...o }; try { localStorage.setItem(OPTS_KEY, JSON.stringify(n)); } catch { /* storage off */ } return n; });
  const [showOpts, setShowOpts] = useState(false);
  const [follow, setFollow] = useState<number | null>(null);
  const [tab, setTab] = useState<"round" | "loadouts" | "player">("round");
  const [tool, setTool] = useState<Tool>("");
  const [color, setColor] = useState(DRAW_COLORS[1]);
  const [strokes, setStrokesState] = useState<Stroke[]>(() => loadDrawings(replay.id));
  const setStrokes = (next: Stroke[]) => { setStrokesState(next); try { localStorage.setItem(drawKey(replay.id), JSON.stringify(next)); } catch { /* storage off */ } };
  const [draft, setDraft] = useState<Stroke | null>(null);
  const [, bump] = useState(0);
  useEffect(() => { void loadArt().then(() => bump((n) => n + 1)); }, []);

  const round = rounds[ri];
  const tracks = useMemo(() => prepRound(round), [round]);
  const ms = replay.sampleMs || 125;
  const tick = t / ms;
  const my = replay.myTeam || "";
  const players = replay.players;
  const teamColor = (team?: string) => (my ? (team === my ? ALLY : ENEMY) : team === "Blue" ? ALLY : ENEMY);
  const sideOf = (i: number) => (my ? (players[i]?.team === my ? "ally" : "enemy") : players[i]?.team === "Blue" ? "ally" : "enemy");
  const won = (r: ReplayRound) => (r.win ? (my ? r.win === my : null) : null);
  const deaths = useMemo(() => {
    const d = new Map<number, number>();
    for (const [kt, , victim] of round.kills) if (victim >= 0 && !d.has(victim)) d.set(victim, kt);
    return d;
  }, [round]);
  const attack = my ? (my === "Red") === round.redAttacks : null;

  // Playback.
  useEffect(() => {
    if (!playing) return;
    let raf = 0, last = performance.now();
    const step = (now: number) => {
      const dt = now - last; last = now;
      setT((x) => {
        const nx = x + dt * speed;
        if (nx >= round.len) { setPlaying(false); return round.len; }
        return nx;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, round.len]);
  const goRound = useCallback((i: number) => { setRi(Math.max(0, Math.min(rounds.length - 1, i))); setT(0); }, [rounds.length]);
  const toggle = useCallback(() => { if (t >= round.len) setT(0); setPlaying((p) => !p); }, [t, round.len]);

  // (zoom controls are filled in below, once the map size is known)
  // Keys: space play/pause, ←/→ 5 s, [ / ] round, Esc stops following / drawing.
  const keyRef = useRef({ toggle, goRound, ri, len: round.len });
  keyRef.current = { toggle, goRound, ri, len: round.len };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && ((el.tagName === "INPUT" && (el as HTMLInputElement).type !== "range") || el.tagName === "TEXTAREA")) return;
      const c = keyRef.current;
      if (e.key === " ") { e.preventDefault(); c.toggle(); }
      else if (e.key === "ArrowRight") setT((x) => Math.min(c.len, x + 5000));
      else if (e.key === "ArrowLeft") setT((x) => Math.max(0, x - 5000));
      else if (e.key === "]") c.goRound(c.ri + 1);
      else if (e.key === "[") c.goRound(c.ri - 1);
      else if (e.key === "Escape") { setFollow(null); setTool(""); }
      else if (e.key === "+" || e.key === "=") zoomRef.current.by(1.25);
      else if (e.key === "-" || e.key === "_") zoomRef.current.by(1 / 1.25);
      else if (e.key === "0") zoomRef.current.reset();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  // Map size, for following (the camera is a CSS transform in pixels).
  const mapRef = useRef<HTMLDivElement | null>(null);
  const [mapPx, setMapPx] = useState(600);
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setMapPx(el.clientWidth || 600));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pos = players.map((_, i) => posAt(tracks[i], tick));
  const deadAt = (i: number) => { const d = deaths.get(i); return d != null && d <= t ? d : null; };
  const sp = round.spike || {};
  const planted = sp.planted != null && sp.planted <= t;
  const clockNow = gameClock(round, t);
  const nameOf = (i: number) => (i < 0 ? "Spike" : players[i]?.name || players[i]?.agent || "Player");
  const resultWord = (r: ReplayRound) => {
    const w = won(r);
    const how = /defus/i.test(r.result || "") ? "spike defused" : /detonat|exploded/i.test(r.result || "") ? "spike detonated" : /elimin/i.test(r.result || "") ? "elimination" : /surrender/i.test(r.result || "") ? "surrender" : "time ran out";
    return w == null ? "" : `${w ? "Won" : "Lost"} · ${how}`;
  };
  const decided = rounds.filter((r) => won(r) != null);
  const us = item?.us ?? (decided.length ? decided.filter((r) => won(r)).length : null);
  const them = item?.them ?? (decided.length ? decided.filter((r) => won(r) === false).length : null);
  const res = item?.won === true || (item?.won == null && us != null && them != null && us > them) ? "win"
    : item?.won === false || (item?.won == null && us != null && them != null && us < them) ? (us === them ? "draw" : "loss") : us != null && us === them ? "draw" : "";
  const sub = [queueName(replay.summary?.queue || item?.queue || ""), item ? day(item.start) : replay.summary?.start ? day(replay.summary.start) : ""].filter(Boolean).join(" · ");
  const scoreBefore = rounds.slice(0, ri).reduce((acc, r) => { const w = won(r); if (w === true) acc.ally += 1; else if (w === false) acc.enemy += 1; return acc; }, { ally: 0, enemy: 0 });
  const roster = (side: "ally" | "enemy") => players.map((p, i) => ({ p, i })).filter(({ i }) => sideOf(i) === side);
  const alive = (side: "ally" | "enemy") => roster(side).filter(({ i }) => deadAt(i) == null).length;
  const lastKill = round.kills.reduce((n, [kt], j) => (kt <= t ? j : n), -1);
  const casts = round.casts || [];
  const heldNow = (i: number) => {
    const seq = round.held?.[String(i)] || [];
    let w = "";
    for (const [ht, nm] of seq) { if (ht > t) break; if (nm) w = nm; }
    return w;
  };
  const k = (n?: number) => (n == null ? "—" : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
  const ecoWord = (n?: number) => (n == null ? "" : n >= 18000 ? "Full buy" : n >= 9000 ? "Half buy" : "Eco");
  const load = round.loadout || {};
  const otherTeam = Object.keys(load).find((x) => x !== my) || "";

  // Camera: follow a player, optionally turning the map so they face up.
  const fp = follow != null && deadAt(follow) == null ? pos[follow] : follow != null ? posAt(tracks[follow], (deaths.get(follow) || 0) / ms) : null;
  // Turn the shortest way from the last angle, so the map never spins round when the aim wraps.
  const rotRef = useRef(0);
  let rot = 0;
  if (fp && opts.rotate) {
    const want = -90 - fp.a;
    rot = want + 360 * Math.round((rotRef.current - want) / 360);
  }
  rotRef.current = rot;
  const S = mapPx;
  // Zoom: 1 = the whole map. Following adds a little so the player's surroundings fill the view.
  const [z, setZ] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [panning, setPanning] = useState(false);
  const clampPan = (x: number, y: number, zz: number) => ({ x: Math.min(0, Math.max(S - S * zz, x)), y: Math.min(0, Math.max(S - S * zz, y)) });
  const zoomAt = (next: number, px: number, py: number) => {
    const z2 = Math.min(ZOOM_MAX, Math.max(1, next));
    setPan((pn) => clampPan(px - (px - pn.x) * (z2 / z), py - (py - pn.y) * (z2 / z), z2));
    setZ(z2);
  };
  const zoomRef = useRef({ by: (_f: number) => {}, reset: () => {} });
  zoomRef.current = { by: (f: number) => zoomAt(z * f, S / 2, S / 2), reset: () => { setZ(1); setPan({ x: 0, y: 0 }); } };
  const cam = fp
    ? `translate(${S / 2}px, ${S / 2}px) rotate(${rot}deg) scale(${z + 0.7}) translate(${-(fp.u / 1000) * S}px, ${-(fp.v / 1000) * S}px)`
    : z > 1 ? `translate(${pan.x}px, ${pan.y}px) scale(${z})` : "none";
  // Scroll to zoom (towards the pointer); drag to move around when zoomed in.
  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      wheelRef.current(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);
  const wheelRef = useRef((_f: number, _x: number, _y: number) => {});
  wheelRef.current = (f: number, x: number, y: number) => zoomAt(z * f, fp ? S / 2 : x, fp ? S / 2 : y);
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);
  const onMapDown = (e: React.PointerEvent) => {
    if (tool || fp || z <= 1 || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false };
  };
  const onMapMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) { d.moved = true; setPanning(true); (e.currentTarget as Element).setPointerCapture?.(e.pointerId); }
    setPan(clampPan(d.px + dx, d.py + dy, z));
  };
  const onMapUp = () => { if (drag.current) { setPanning(false); window.setTimeout(() => { drag.current = null; }, 0); } };

  // Drawing: pointer -> map coordinates (works while the camera is turned).
  const svgRef = useRef<SVGSVGElement | null>(null);
  const toMap = (e: React.PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return [0, 0];
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM();
    const q = m ? pt.matrixTransform(m.inverse()) : pt;
    return [Math.round(q.x), Math.round(q.y)];
  };
  const onDown = (e: React.PointerEvent) => {
    if (!tool || tool === "erase") return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const [x, y] = toMap(e);
    setDraft({ k: tool, c: color, w: tool === "pen" ? 5 : 6, p: [x, y, x, y] });
  };
  const onMove = (e: React.PointerEvent) => {
    if (!draft) return;
    const [x, y] = toMap(e);
    setDraft((d) => (!d ? d : d.k === "pen" ? { ...d, p: [...d.p, x, y] } : { ...d, p: [d.p[0], d.p[1], x, y] }));
  };
  const onUp = () => {
    if (!draft) return;
    const big = draft.k === "pen" ? draft.p.length > 6 : Math.hypot(draft.p[2] - draft.p[0], draft.p[3] - draft.p[1]) > 8;
    if (big) setStrokes([...strokes, draft]);
    setDraft(null);
  };

  const iconR = 30 * opts.icon;
  const cone = 1.0 * opts.cone;
  const recentKills = round.kills.filter(([kt]) => kt <= t && t - kt < 6000).slice(-5);
  const fresh = round.kills.filter(([kt]) => kt <= t && t - kt < 1500);

  // Timeline segments (VALORANT phases).
  const L = round.len || 1;
  const be = round.buyEnd ?? null;
  const endPlay = round.over ?? L;
  const plantEnd = sp.defused ?? sp.exploded ?? endPlay;
  const seg = (a: number, b: number) => ({ left: `${(Math.max(0, a) / L) * 100}%`, width: `${(Math.max(0, Math.min(L, b) - Math.max(0, a)) / L) * 100}%` });
  const pct = (Math.min(t, L) / L) * 100;
  const segs = (
    <>
      {be != null ? <span className="rv-seg buy" style={seg(0, be)} /> : null}
      <span className="rv-seg live" style={seg(be ?? 0, sp.planted ?? endPlay)} />
      {sp.planted != null ? <span className="rv-seg planted" style={seg(sp.planted, plantEnd)} /> : null}
      <span className="rv-seg post" style={seg(sp.planted != null ? plantEnd : endPlay, L)} />
    </>
  );

  const followed = follow != null ? players[follow] : null;
  const fCasts = follow != null ? casts.filter((c) => c[1] === follow) : [];
  const fKills = follow != null ? round.kills.filter((kl) => kl[1] === follow) : [];
  const fDeath = follow != null ? round.kills.find((kl) => kl[2] === follow) : undefined;
  // When it happened, counted from the start of the round (barriers down = 0:00). Buy phase says "Buy".
  const inGame = (ms2: number) => {
    const b = round.buyEnd;
    if (b != null && ms2 < b) return "Buy";
    const s2 = Math.max(0, Math.floor((ms2 - (b ?? 0)) / 1000));
    return `${Math.floor(s2 / 60)}:${String(s2 % 60).padStart(2, "0")}`;
  };
  const jump = (at: number) => { setPlaying(false); setT(Math.min(round.len, Math.max(0, at))); };

  return (
    <div className="page rv-page rv-play">
      <header className="rv-hero">
        <button type="button" className="rv-back" onClick={onBack} aria-label="Back to replays" title="Back to replays">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
        </button>
        <div className="rv-hero-name">
          <h2>{replay.map.name || "Replay"}</h2>
          {sub ? <span>{sub}</span> : null}
        </div>
        {us != null && them != null ? (
          <div className={`rv-hero-score ${res}`}>
            <small>{res === "win" ? "Victory" : res === "loss" ? "Defeat" : res === "draw" ? "Draw" : "Score"}</small>
            <b>{us}<i>:</i>{them}</b>
          </div>
        ) : null}
      </header>

      <nav className="rv-roundbar" aria-label="Rounds">
        <div className="rv-rb-score ally"><b>{scoreBefore.ally}</b><span>Your team</span></div>
        <div className="rv-rb-tiles">
          {rounds.map((r, i) => {
            const w = won(r);
            const swap = i > 0 && r.redAttacks !== rounds[i - 1].redAttacks;
            return (
              <button key={i} type="button" onClick={() => goRound(i)} title={`Round ${r.n + 1}${resultWord(r) ? `: ${resultWord(r)}` : ""}`}
                className={`rv-rt ${w === true ? "win" : w === false ? "loss" : ""} ${i === ri ? "on" : ""} ${swap ? "swap" : ""}`} aria-current={i === ri ? "true" : undefined}>
                <OutcomeIcon o={outcomeOf(r)} />
                <span>{r.n + 1}</span>
              </button>
            );
          })}
        </div>
        <div className="rv-rb-score enemy"><b>{scoreBefore.enemy}</b><span>Enemy</span></div>
      </nav>

      <div className="rv-main">
        <section className={`rv-stage ${tool ? "drawing" : ""}`} aria-label="Minimap">
          <div className={`rv-map ${z > 1 && !fp && !tool ? "zoomed" : ""} ${panning ? "panning" : ""}`} ref={mapRef}
            onPointerDown={onMapDown} onPointerMove={onMapMove} onPointerUp={onMapUp} onPointerCancel={onMapUp}
            onClickCapture={(e) => { if (drag.current?.moved) { e.stopPropagation(); e.preventDefault(); } }}>
            <div className={`rv-cam ${fp ? "following" : ""} ${panning ? "panning" : ""}`} style={{ transform: cam }}>
              {replay.map.icon ? <img src={replay.map.icon} alt="" draggable={false} /> : null}
              <svg ref={svgRef} viewBox="0 0 1000 1000" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}>
                <defs><clipPath id="rv-face"><circle r={iconR - 4} /></clipPath></defs>
                {/* utility used: where the player stood when they used it */}
                {opts.util ? casts.filter((c) => c[3] != null && c[0] <= t && t - c[0] < (c[2] === "X" ? 9000 : 6000)).map((c, j) => {
                  const p = players[c[1]];
                  const a = abilityArt(p?.agent || "", c[2]);
                  const r = 15 * opts.icon;
                  const fade = 1 - (t - c[0]) / (c[2] === "X" ? 9000 : 6000);
                  return (
                    <g key={`u${j}`} transform={`translate(${c[3]} ${c[4]}) rotate(${-rot})`} className="rv-util" style={{ opacity: 0.35 + fade * 0.65 }}>
                      <circle r={r} fill="#0b0b0c" stroke={teamColor(p?.team)} strokeWidth="3" />
                      {a.icon ? <image href={a.icon} x={-r * 0.7} y={-r * 0.7} width={r * 1.4} height={r * 1.4} /> : <text y="5" textAnchor="middle">{c[2]}</text>}
                      <title>{nameOf(c[1])}: {a.name} ({c[2]})</title>
                    </g>
                  );
                }) : null}
                {/* the spike */}
                {planted && round.plantAt ? (() => {
                  const state = sp.exploded != null && sp.exploded <= t ? "boom" : sp.defused != null && sp.defused <= t ? "defused" : "planted";
                  return (
                    <g transform={`translate(${round.plantAt[0]} ${round.plantAt[1]}) rotate(${-rot})`} className={`rv-spike ${state}`}>
                      {state === "boom" ? <circle r="120" className="rv-blast" /> : null}
                      <circle r="26" className="rv-spike-disc" />
                      <g transform="translate(-16 -16)"><SpikeGlyph kind={state as "planted" | "defused" | "boom"} size={32} /></g>
                    </g>
                  );
                })() : null}
                {/* kills: a line from killer to victim */}
                {fresh.map(([kt, killer, victim]) => {
                  const a = posAt(tracks[killer], kt / ms), b = posAt(tracks[victim], kt / ms);
                  if (!a || !b) return null;
                  return <line key={`${kt}-${victim}`} x1={a.u} y1={a.v} x2={b.u} y2={b.v} className="rv-shot" stroke={teamColor(players[killer]?.team)} style={{ opacity: 1 - (t - kt) / 1500 }} />;
                })}
                {players.map((p, i) => {
                  const dead = deadAt(i);
                  if (dead == null) return null;
                  const at = posAt(tracks[i], dead / ms);
                  if (!at) return null;
                  const col = teamColor(p.team);
                  const age = t - dead;
                  // Fade: the full marker for 2.5 s, then it shrinks to a faint cross. Hide: gone after 4 s.
                  const f = follow === i || opts.dead === "show" ? 0 : Math.min(1, Math.max(0, (age - DEAD_FULL) / DEAD_FADE));
                  if (opts.dead === "hide" && f >= 1) return null;
                  const scale = opts.dead === "hide" ? 1 : 1 - 0.55 * f;
                  const opacity = opts.dead === "hide" ? 1 - f : 1 - 0.65 * f;
                  const r = iconR * 0.55;
                  return (
                    <g key={p.id} transform={`translate(${at.u} ${at.v}) rotate(${-rot}) scale(${scale})`} className="rv-dead" style={{ opacity }}>
                      {age < 1200 ? <circle r={iconR * (1 + age / 600)} className="rv-hit" stroke={col} style={{ opacity: 1 - age / 1200 }} /> : null}
                      {f < 1 ? <circle r={iconR * 0.72} fill="#0b0b0c" stroke="#3a3a3d" strokeWidth="3" style={{ opacity: 1 - f }} /> : null}
                      {f < 1 && p.agent ? <image href={agentImg(p.agent)} x={-iconR * 0.6} y={-iconR * 0.6} width={iconR * 1.2} height={iconR * 1.2} className="rv-dead-face" style={{ opacity: 0.35 * (1 - f) }} /> : null}
                      <path d={`M${-r} ${-r}L${r} ${r}M${r} ${-r}L${-r} ${r}`} stroke={col} />
                      <title>{nameOf(i)} (dead)</title>
                    </g>
                  );
                })}
                {players.map((p, i) => {
                  if (deadAt(i) != null) return null;
                  const at = pos[i];
                  if (!at) return null;
                  const col = teamColor(p.team);
                  const killing = fresh.some(([, killer]) => killer === i);
                  return (
                    <g key={p.id} transform={`translate(${at.u} ${at.v})`} className={`rv-p ${p.self ? "self" : ""} ${follow === i ? "followed" : ""}`}
                      onClick={() => { if (!tool) { setFollow(follow === i ? null : i); setTab("player"); } }}>
                      {opts.cone > 0 ? <path d={`M0 0 L${84 * cone * opts.icon} ${-43 * cone * opts.icon} A${94 * cone * opts.icon} ${94 * cone * opts.icon} 0 0 1 ${84 * cone * opts.icon} ${43 * cone * opts.icon} Z`} transform={`rotate(${at.a})`} fill={col} className="rv-cone" /> : null}
                      {killing ? <circle r={iconR * 1.45} className="rv-killer" stroke={col} /> : null}
                      <g transform={`rotate(${-rot})`}>
                        <circle r={iconR} fill="#0b0b0c" stroke={col} strokeWidth={5} />
                        {p.agent ? <image href={agentImg(p.agent)} x={-(iconR - 4)} y={-(iconR - 4)} width={(iconR - 4) * 2} height={(iconR - 4) * 2} clipPath="url(#rv-face)" /> : <text y="7" textAnchor="middle">{(p.agent || "?")[0]}</text>}
                        {p.self ? <circle r={iconR + 8} className="rv-you" /> : null}
                        {opts.names ? <text y={iconR + 26} textAnchor="middle" className="rv-name">{nameOf(i)}</text> : null}
                      </g>
                      <title>{nameOf(i)}{p.agent ? ` (${p.agent})` : ""}: click to follow</title>
                    </g>
                  );
                })}
                {/* drawings */}
                <g className="rv-drawings">
                  {strokes.map((s2, j) => <StrokeShape key={j} s={s2} onErase={tool === "erase" ? () => setStrokes(strokes.filter((_, x) => x !== j)) : undefined} />)}
                  {draft ? <StrokeShape s={draft} /> : null}
                </g>
              </svg>
            </div>
          </div>

          {/* in-game timer */}
          <div className={`rv-gclock ${clockNow.phase}`}>
            {clockNow.phase === "planted" ? <SpikeGlyph kind="planted" size={22} /> : clockNow.phase === "over" && sp.defused != null && t >= sp.defused ? <SpikeGlyph kind="defused" size={22} /> : clockNow.phase === "over" && sp.exploded != null && t >= sp.exploded ? <SpikeGlyph kind="boom" size={22} /> : null}
            <b>{clockNow.phase === "over" ? "" : cd(clockNow.left)}</b>
            <span>{clockNow.label}{clockNow.phase === "planted" && round.site ? ` · ${round.site}` : ""}</span>
          </div>

          {/* kill feed, like the game's */}
          <ol className="rv-mfeed" aria-label="Recent kills">
            {recentKills.map(([kt, killer, victim, weapon], j) => {
              const kp = players[killer], vp = players[victim];
              const w = killWeapon(weapon || "");
              return (
                <li key={`${kt}-${j}`} className={`${sideOf(killer)} ${t - kt < 1500 ? "new" : ""}`}>
                  {kp?.agent ? <img src={agentImg(kp.agent)} alt="" /> : null}<b>{nameOf(killer)}</b>
                  {w.icon ? <img className={`rv-gun ${w.ability ? "ab" : ""}`} src={w.icon} alt={w.name} title={w.name} /> : <em>{w.name || "killed"}</em>}
                  <b className="victim">{nameOf(victim)}</b>{vp?.agent ? <img src={agentImg(vp.agent)} alt="" /> : null}
                </li>
              );
            })}
          </ol>

          {/* drawing tools + view options */}
          <div className="rv-tools" role="toolbar" aria-label="Draw on the map">
            {([["pen", "Draw", "M4 20l4-1 11-11-3-3L5 16l-1 4Z"], ["arrow", "Arrow", "M5 19 19 5M10 5h9v9"], ["circle", "Circle", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z"], ["erase", "Erase a drawing", "M7 20h10M5 14l6-6 6 6-4 4H9Z"]] as const).map(([k2, label, d]) => (
              <button key={k2} type="button" className={tool === k2 ? "on" : ""} onClick={() => setTool(tool === k2 ? "" : k2)} title={label} aria-pressed={tool === k2}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
              </button>
            ))}
            {tool && tool !== "erase" ? <span className="rv-colors">{DRAW_COLORS.map((c) => <button key={c} type="button" className={color === c ? "on" : ""} style={{ background: c }} onClick={() => setColor(c)} aria-label={`Colour ${c}`} />)}</span> : null}
            <button type="button" onClick={() => setStrokes(strokes.slice(0, -1))} disabled={!strokes.length} title="Undo">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
            </button>
            <button type="button" onClick={() => setStrokes([])} disabled={!strokes.length} title="Clear all drawings">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>

          <div className="rv-viewbtns">
            <div className="rv-zoom" title="Zoom (scroll on the map, + and -)">
              <button type="button" onClick={() => zoomRef.current.by(1 / 1.25)} disabled={z <= 1} aria-label="Zoom out">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 12h12" /></svg>
              </button>
              <input type="range" min={1} max={ZOOM_MAX} step={0.05} value={z} onChange={(e) => zoomAt(Number(e.target.value), S / 2, S / 2)} aria-label="Zoom" />
              <button type="button" onClick={() => zoomRef.current.by(1.25)} disabled={z >= ZOOM_MAX} aria-label="Zoom in">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M6 12h12M12 6v12" /></svg>
              </button>
              <button type="button" className="rv-zoomval" onClick={() => zoomRef.current.reset()} title="Reset zoom (0)">{Math.round(z * 100)}%</button>
            </div>
            {follow != null ? <button type="button" className="rv-chipbtn on" onClick={() => setFollow(null)} title="Stop following (Esc)">Following {nameOf(follow)} ×</button> : null}
            <button type="button" className={`rv-chipbtn ${showOpts ? "on" : ""}`} onClick={() => setShowOpts((x) => !x)} aria-expanded={showOpts}>View</button>
            {showOpts ? (
              <div className="rv-opts" role="dialog" aria-label="View options">
                <label><span>Player icons</span><input type="range" min={0.6} max={1.8} step={0.1} value={opts.icon} onChange={(e) => setOpts({ icon: Number(e.target.value) })} /><b>{Math.round(opts.icon * 100)}%</b></label>
                <label><span>View lines</span><input type="range" min={0} max={2.5} step={0.1} value={opts.cone} onChange={(e) => setOpts({ cone: Number(e.target.value) })} /><b>{opts.cone ? `${Math.round(opts.cone * 100)}%` : "Off"}</b></label>
                <label className="chk"><input type="checkbox" checked={opts.util} onChange={(e) => setOpts({ util: e.target.checked })} /><span>Show utility used</span></label>
                <label className="chk"><input type="checkbox" checked={opts.names} onChange={(e) => setOpts({ names: e.target.checked })} /><span>Show names</span></label>
                <label className="chk"><input type="checkbox" checked={opts.rotate} onChange={(e) => setOpts({ rotate: e.target.checked })} /><span>Turn the map when following</span></label>
                <div className="rv-seg3" role="radiogroup" aria-label="Dead players">
                  <span>Dead players</span>
                  <div>{(["fade", "show", "hide"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={opts.dead === m} className={opts.dead === m ? "on" : ""} onClick={() => setOpts({ dead: m })}>{m === "fade" ? "Fade" : m === "show" ? "Keep" : "Hide"}</button>)}</div>
                </div>
                <button type="button" className="rv-reset" onClick={() => setOpts(DEFAULT_OPTS)}>Reset</button>
              </div>
            ) : null}
          </div>
        </section>

        <aside className="rv-side">
          <div className="rv-rhead">
            <div>
              <h3>Round {round.n + 1}</h3>
              <span>{attack != null ? (attack ? "Attack" : "Defence") : ""}</span>
            </div>
            {won(round) != null ? <span className={`rv-outcome ${won(round) ? "win" : "loss"}`}>{resultWord(round)}</span> : null}
          </div>

          <div className="rv-alive" aria-label="Players alive">
            <div className="rv-alive-top">
              <span>Your team</span>
              <b className="rv-vs"><span className="ally">{alive("ally")}</span><i>v</i><span className="enemy">{alive("enemy")}</span></b>
              <span>Enemy</span>
            </div>
            {(["ally", "enemy"] as const).map((side) => (
              <div key={side} className={`rv-faces ${side}`}>
                {roster(side).map(({ p, i }) => (
                  <button type="button" key={p.id} className={`${deadAt(i) != null ? "dead" : ""} ${follow === i ? "on" : ""}`} title={`${nameOf(i)}: follow`} onClick={() => { setFollow(follow === i ? null : i); setTab("player"); }}>
                    {p.agent ? <img src={agentImg(p.agent)} alt="" /> : null}
                  </button>
                ))}
              </div>
            ))}
          </div>

          <div className="rv-tabs" role="tablist">
            {(["round", "loadouts", "player"] as const).map((x) => (
              <button key={x} type="button" role="tab" aria-selected={tab === x} className={tab === x ? "on" : ""} onClick={() => setTab(x)}>{x === "round" ? "Kills" : x === "loadouts" ? "Loadouts" : "Player"}</button>
            ))}
          </div>

          {tab === "round" ? (
            <div className="rv-sec">
              <ol className="rv-feed">
                {round.kills.map(([kt, killer, victim, weapon], j) => {
                  const kp = players[killer], vp = players[victim];
                  const w = killWeapon(weapon || "");
                  return (
                    <li key={j} className={`${kt <= t ? "past" : ""} ${j === lastKill ? "now" : ""}`}>
                      <button type="button" onClick={() => jump(kt)} title="Jump to this kill">
                        <span className="rv-kt">{inGame(kt)}</span>
                        <span className={`rv-kp ${sideOf(killer)}`}>{kp?.agent ? <img src={agentImg(kp.agent)} alt="" /> : null}</span>
                        <b className={sideOf(killer)}>{nameOf(killer)}</b>
                        {w.icon ? <img className={`rv-gun ${w.ability ? "ab" : ""}`} src={w.icon} alt={w.name} title={w.name} /> : <em className="rv-gunname">{w.name}</em>}
                        <span className={`rv-kp ${sideOf(victim)}`}>{vp?.agent ? <img src={agentImg(vp.agent)} alt="" /> : null}</span>
                        <b className={`victim ${sideOf(victim)}`}>{nameOf(victim)}</b>
                      </button>
                    </li>
                  );
                })}
                {!round.kills.length ? <li className="rv-none">No kills this round.</li> : null}
              </ol>
              {Object.keys(load).length ? (
                <div className="rv-eco">
                  <h4>Economy</h4>
                  <div><span>Your team</span><b>{ecoWord(load[my])} · {k(load[my])}</b></div>
                  <div><span>Enemy team</span><b className="enemy">{ecoWord(load[otherTeam])} · {k(load[otherTeam])}</b></div>
                </div>
              ) : null}
            </div>
          ) : null}

          {tab === "loadouts" ? (
            <div className="rv-sec rv-loadouts">
              {(["ally", "enemy"] as const).map((side) => (
                <div key={side} className={`rv-lteam ${side}`}>
                  <h4>{side === "ally" ? "Your team" : "Enemy team"}<span>{k(side === "ally" ? load[my] : load[otherTeam])}</span></h4>
                  {roster(side).map(({ p, i }) => {
                    const e = round.eco?.[String(i)];
                    const gun = e ? killWeapon(e[2]) : null;
                    const armour = e && e[3] ? gearArt(e[3]) : null;
                    const used = casts.filter((c) => c[1] === i);
                    const count = (key: string) => used.filter((c) => c[2] === key).length;
                    return (
                      <div key={p.id} className="rv-lrow">
                        {p.agent ? <img className="rv-lface" src={agentImg(p.agent)} alt="" /> : <span className="rv-lface" />}
                        <span className="rv-lname"><b>{nameOf(i)}</b><small>{e ? `${k(e[0])} loadout · spent ${k(e[1])}` : "—"}</small></span>
                        <span className="rv-lgear">
                          {gun?.icon ? <img className="rv-gun" src={gun.icon} alt={gun.name} title={gun.name} /> : <em>{gun?.name || ""}</em>}
                          {armour ? (armour.icon ? <img className="rv-armour" src={armour.icon} alt={armour.name} title={armour.name} /> : <em>{armour.name}</em>) : <em className="muted">No armour</em>}
                        </span>
                        <span className="rv-lutil" title="Utility used this round">
                          {(["C", "Q", "E", "X"] as const).map((key) => { const a = abilityArt(p.agent || "", key); const n = count(key); return <span key={key} className={n ? "" : "none"} title={`${a.name} (${key}): used ${n}×`}>{a.icon ? <img src={a.icon} alt="" /> : key}{n > 1 ? <i>{n}</i> : null}</span>; })}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))}
              <p className="rv-note">Utility shows what each player used this round. Riot's data doesn't reliably say what was bought.</p>
            </div>
          ) : null}

          {tab === "player" ? (
            followed ? (
              <div className="rv-sec rv-follow">
                <div className="rv-fhead">
                  {followed.agent ? <img src={agentImg(followed.agent)} alt="" /> : null}
                  <span><b className={sideOf(follow!)}>{nameOf(follow!)}</b><small>{followed.name ? followed.agent : "Name hidden"}{deadAt(follow!) != null ? " · dead" : ""}</small></span>
                </div>
                <div className="rv-fnow">
                  <span>Holding</span>
                  {(() => { const h = heldNow(follow!); const w = killWeapon(h); return h ? (w.icon && !w.ability ? <img className="rv-gun big" src={w.icon} alt={h} title={h} /> : <b>{h === "Ability" ? "An ability" : h}</b>) : <b className="muted">—</b>; })()}
                </div>
                <h4>This round</h4>
                <ol className="rv-ftl">
                  {[
                    ...fCasts.map((c) => ({ at: c[0], kind: "cast" as const, c })),
                    ...fKills.map((kl) => ({ at: kl[0], kind: "kill" as const, kl })),
                    ...(fDeath ? [{ at: fDeath[0], kind: "death" as const, kl: fDeath }] : []),
                  ].sort((a, b) => a.at - b.at).map((ev, j) => {
                    if (ev.kind === "cast") {
                      const a = abilityArt(followed.agent || "", ev.c[2]);
                      return <li key={j} className={ev.at <= t ? "past" : ""}><button type="button" onClick={() => jump(ev.at)}><span className="rv-kt">{inGame(ev.at)}</span>{a.icon ? <img className="rv-abil" src={a.icon} alt="" /> : null}<span>Used <b>{a.name}</b> ({ev.c[2]})</span></button></li>;
                    }
                    const w = killWeapon(ev.kl[3] || "");
                    const other = ev.kind === "kill" ? ev.kl[2] : ev.kl[1];
                    return <li key={j} className={`${ev.at <= t ? "past" : ""} ${ev.kind}`}><button type="button" onClick={() => jump(ev.at)}><span className="rv-kt">{inGame(ev.at)}</span>{w.icon ? <img className="rv-gun" src={w.icon} alt="" /> : null}<span>{ev.kind === "kill" ? <>Killed <b>{nameOf(other)}</b></> : <>Killed by <b>{nameOf(other)}</b></>}{w.name ? ` · ${w.name}` : ""}</span></button></li>;
                  })}
                  {!fCasts.length && !fKills.length && !fDeath ? <li className="rv-none">Nothing recorded this round.</li> : null}
                </ol>
                {round.eco?.[String(follow!)] ? (() => { const e = round.eco![String(follow!)]; const g = killWeapon(e[2]); const a = e[3] ? gearArt(e[3]) : null; return <p className="rv-fbuy">Bought into the round with <b>{g.name || "—"}</b>{a ? <>, <b>{a.name}</b></> : null}: {k(e[0])} loadout, {k(e[1])} spent.</p>; })() : null}
              </div>
            ) : <div className="rv-none rv-pick">Click a player on the map (or a face above) to follow them: the map follows them, and this shows their gun and what they did.</div>
          ) : null}
        </aside>
      </div>

      <section className="rv-controls" aria-label="Playback">
        <div className="rv-transport">
          <button type="button" className="rv-ic" onClick={() => goRound(ri - 1)} disabled={ri === 0} aria-label="Previous round" title="Previous round ([)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h2.5v14H6zM20 5v14L9.5 12z" /></svg>
          </button>
          <button type="button" className="rv-playbtn" onClick={toggle} aria-label={playing ? "Pause" : "Play"} title="Play / pause (space)">
            {playing
              ? <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" /></svg>
              : <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>}
          </button>
          <button type="button" className="rv-ic" onClick={() => goRound(ri + 1)} disabled={ri === rounds.length - 1} aria-label="Next round" title="Next round (])">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M15.5 5H18v14h-2.5zM4 5v14l10.5-7z" /></svg>
          </button>
          <button type="button" className="rv-speed" onClick={() => setSpeed((x) => SPEEDS[(SPEEDS.indexOf(x) + 1) % SPEEDS.length])} title="Playback speed">{speed}×</button>
          <div className="rv-track">
            <div className="rv-rail">
              {segs}
              <div className="rv-played" style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}>{segs}</div>
            </div>
            {round.kills.map(([kt, killer], j) => <i key={j} className={`rv-tick ${sideOf(killer)}`} style={{ left: `${(kt / L) * 100}%` }} />)}
            {sp.planted != null ? <span className="rv-tmark planted" style={{ left: `${(sp.planted / L) * 100}%` }} title="Spike planted"><SpikeGlyph kind="planted" size={14} /></span> : null}
            {sp.defused != null ? <span className="rv-tmark defused" style={{ left: `${(sp.defused / L) * 100}%` }} title="Spike defused"><SpikeGlyph kind="defused" size={14} /></span> : null}
            {sp.exploded != null ? <span className="rv-tmark boom" style={{ left: `${(sp.exploded / L) * 100}%` }} title="Spike detonated"><SpikeGlyph kind="boom" size={14} /></span> : null}
            <span className="rv-thumb" style={{ left: `${pct}%` }} />
            <input type="range" min={0} max={L} step={ms} value={Math.min(t, L)} onChange={(e) => { setT(Number(e.target.value)); }} aria-label="Time in round" />
          </div>
          <span className={`rv-time ${clockNow.phase}`}>{clockNow.phase === "over" ? clockNow.label : `${cd(clockNow.left)}`}<i>{clockNow.phase === "buy" ? " buy" : clockNow.phase === "planted" ? " spike" : ""}</i></span>
        </div>
      </section>
    </div>
  );
}
