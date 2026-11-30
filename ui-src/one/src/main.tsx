/*
 * Radian One — a full tracker: dashboard, match history, live lobby intel.
 * Stack: React 19 + D3 (scales/shapes) + hand-written CSS.
 */
import "./one.css";
import { Component, StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, Fragment, type CSSProperties, type ReactNode, type PointerEvent as RPointerEvent } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import { RecapButton, WrappedBanner } from "./recap";
import { ReviewPage } from "./review";
import { scaleLinear } from "d3-scale";
import { area, line, curveMonotoneX } from "d3-shape";
import {
  agentImg, killWeapon, byDay, matchDetail, cardImg, cardWide, command, featureOn, forceScene, subscribeErrors, forcedScene, hasAgent, inApp, isHovering, isLocked, isRoundMode, kdOf, loadArt, artNow,
  mapBanner, mapSplash, myMatches, openProfile, parseKda, rankColor, rankFromValue, rankFull, rankImg, rankLarge, rankShort, rankValue,
  rankTier, refresh, riotId, roleIcon, roleOf, sceneOf, scoreParts, signed, subscribe, 
  type ActSummary, type Board, type Debrief, type PeopleRow, type BoardPlayer, type Match, type Player, type Scene, type Snapshot, type TrendPoint, type Watch,
  type WintradeDetail, type WintradeGame,
} from "../../lib/api";

/* ------------------------------------------------------------ hooks */

function useSnap() {
  const [state, setState] = useState<{ snap: Snapshot | null; link: "ok" | "lost" }>({ snap: null, link: "ok" });
  const [err, setErr] = useState<{ msg: string; misses: number }>({ msg: "", misses: 0 });
  useEffect(() => subscribe((snap, link) => setState({ snap, link })), []);
  useEffect(() => subscribeErrors((msg, misses) => setErr({ msg, misses })), []);
  return { ...state, loadError: err.msg, misses: err.misses };
}

function useNow(on: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [on]);
  return now;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Animates a number up to its value once. */
function Count({ value, digits = 0, suffix = "" }: { value: number | null | undefined; digits?: number; suffix?: string }) {
  const [shown, setShown] = useState(0);
  const target = value ?? 0;
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const from = shown;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - p, 3);
      setShown(from + (target - from) * e);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  if (value == null) return <>—</>;
  return <>{shown.toFixed(digits)}{suffix}</>;
}

/* ------------------------------------------------------------- images */

/** Tries each source in turn; renders nothing if all fail. */
function Img({ srcs, className, alt = "", width, height, onGone }: { srcs: (string | null | undefined)[]; className?: string; alt?: string; width?: number; height?: number; onGone?: (gone: boolean) => void }) {
  const list = srcs.filter(Boolean) as string[];
  const [i, setI] = useState(0);
  useEffect(() => setI(0), [list.join("|")]);
  const gone = i >= list.length;
  useEffect(() => { onGone?.(gone); }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (gone) return null;
  return <img src={list[i]} alt={alt} width={width} height={height} className={className} onError={() => setI((n) => n + 1)} />;
}

/** Stand-in emblem for players without a rank this act. */
function UnrankedMark({ size }: { size: number }) {
  return (
    <svg className="emblem emblem-unranked" width={size} height={size} viewBox="0 0 64 64" role="img" aria-label="Unranked">
      <path d="M32 4 56 18v28L32 60 8 46V18z" fill="rgba(255,255,255,.03)" stroke="currentColor" strokeWidth="2.5" strokeDasharray="5 4" strokeLinejoin="round" />
      <path d="M32 16 45 24v16l-13 8-13-8V24z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" opacity=".55" />
      <path d="M27.5 28.5a4.5 4.5 0 1 1 6.4 4.1c-1.2.6-1.9 1.5-1.9 2.8V36" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="32" cy="41" r="1.7" fill="currentColor" />
    </svg>
  );
}

function Emblem({ name, size }: { name: string; size: number }) {
  if (rankValue(name) < 0) return <UnrankedMark size={size} />;
  return <Img srcs={[size > 48 ? rankLarge(name) : null, rankImg(name)]} width={size} height={size} className="emblem" />;
}

/** Rank emblem, or the first letter of the name when the rank isn't known. */
function Badge({ rank, name, size }: { rank: string; name: string; size: number }) {
  if (rankValue(rank) >= 0) return <Emblem name={rank} size={size} />;
  return <span className="initial" style={{ width: size, height: size, fontSize: Math.round(size * 0.45) }}>{(name || "?").trim().charAt(0).toUpperCase()}</span>;
}


const CURRENCY: Record<string, string> = {
  vp: "https://media.valorant-api.com/currencies/85ad13f7-3d1b-5128-9eb2-7cd8ee0b5741/displayicon.png",
  rp: "https://media.valorant-api.com/currencies/e59aa87c-4cbf-517a-5983-6e81511be9b7/displayicon.png",
  kc: "https://media.valorant-api.com/currencies/85ca954a-41f2-ce94-9b45-8ca3dd39a00d/displayicon.png",
};

/* ------------------------------------------------------------- icons */

const I = {
  review: <><circle cx="10" cy="10" r="7" /><path d="M8.5 7.2v5.6l4.5-2.8z" /></>,
  home: <path d="M3 10.5 10 4l7 6.5V17a1 1 0 0 1-1 1h-4v-5H8v5H4a1 1 0 0 1-1-1z" />,
  live: <><circle cx="10" cy="10" r="2.5" /><path d="M5.5 5.5a6.4 6.4 0 0 0 0 9M14.5 5.5a6.4 6.4 0 0 1 0 9M3 3a10 10 0 0 0 0 14M17 3a10 10 0 0 1 0 14" /></>,
  matches: <><rect x="3" y="4" width="14" height="3" rx="1" /><rect x="3" y="9" width="14" height="3" rx="1" /><rect x="3" y="14" width="14" height="3" rx="1" /></>,
  people: <><circle cx="8" cy="7" r="3" /><path d="M2.5 17c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" /><path d="M13 4.2a3 3 0 0 1 0 5.6M15.5 12.8c1 .6 1.7 1.9 2 4.2" /></>,
  search: <><circle cx="9" cy="9" r="5" /><path d="m13 13 4 4" /></>,
  settings: <><circle cx="10" cy="10" r="2.6" /><path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" /></>,
  update: <><path d="M10 3v10M5.5 8.5 10 13l4.5-4.5" /><path d="M4 17h12" /></>,
  vote: <><rect x="3" y="9" width="14" height="8" rx="1.5" /><path d="M7 9V4.5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1V9" /><path d="m8.4 6.4 1.2 1.2 2.2-2.2" /><path d="M6 13h8" /></>,
};
function Icon({ name, size = 20 }: { name: keyof typeof I; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">{I[name]}</svg>;
}

/* ---------------------------------------------------------------- logo */

/** Radian's mark, drawn to match assets/Radian.png (the taskbar icon): graphite ring, steel needle in the gap. */
function Logo({ size = 38, plate = true, className = "" }: { size?: number; plate?: boolean; className?: string }) {
  return (
    <svg className={`logo ${className}`} width={size} height={size} viewBox={plate ? "0 0 32 32" : "5 5 22 22"} aria-label="Radian">
      {plate ? <rect width="32" height="32" rx="8" fill="#0f0f10" /> : null}
      <path className="logo-ring" d="M 22.92 12.98 A 7.4 7.4 0 1 1 19.01 8.84" fill="none" stroke="#4a4f5a" strokeWidth="1.6" pathLength={100} />
      <g className="logo-needle"><polygon points="14.6,17 20.6,10 22,11.5" fill="#6a8fa3" /></g>
    </svg>
  );
}

/* ------------------------------------------------------------- tooltip */

type TipState = { text: ReactNode; x: number; top: number; bottom: number; wide?: boolean; cls?: string } | null;
let showTip: (t: TipState) => void = () => {};

/** Hover text for anything; drawn in one fixed layer so tables can't clip it. */
function Tip({ text, wide, block, cls, onHover, children }: { text: ReactNode; wide?: boolean; block?: boolean; cls?: string; onHover?: (on: boolean) => void; children: ReactNode }) {
  return (
    <span className={`tip-host ${block ? "block" : ""}`}
      onMouseEnter={(e) => { const r = e.currentTarget.getBoundingClientRect(); showTip({ text, wide, cls, x: r.left + r.width / 2, top: r.top, bottom: r.bottom }); onHover?.(true); }}
      onMouseLeave={() => { showTip(null); onHover?.(false); }}>
      {children}
    </span>
  );
}

function TipLayer() {
  const [tip, setTip] = useState<TipState>(null);
  useEffect(() => { showTip = setTip; return () => { showTip = () => {}; }; }, []);
  useEffect(() => { const hide = () => setTip(null); window.addEventListener("scroll", hide, true); return () => window.removeEventListener("scroll", hide, true); }, []);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  // Above the target when it fits, otherwise below; always inside the window.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!tip || !el) { setPos(null); return; }
    const h = el.offsetHeight, w = el.offsetWidth;
    const above = tip.top - 8 - h;
    const top = above >= 8 ? above : Math.max(8, Math.min(tip.bottom + 8, window.innerHeight - h - 8));
    setPos({ top, left: Math.max(8, Math.min(window.innerWidth - w - 8, tip.x - w / 2)) });
  }, [tip]);
  if (!tip) return null;
  return <div ref={ref} className={`tip ${tip.wide ? "wide" : ""} ${tip.cls || ""}`} style={pos ? pos : { top: 0, left: 0, visibility: "hidden" }}>{tip.text}</div>;
}

/* ------------------------------------------------------------- expand */

/** One open item at a time, with a short closing phase so the panel can animate shut. */
function useExpand() {
  const [open, setOpen] = useState("");
  const [closing, setClosing] = useState("");
  const timer = useRef(0);
  const toggle = (key: string) => {
    window.clearTimeout(timer.current);
    if (open === key) {
      setClosing(key); setOpen("");
      timer.current = window.setTimeout(() => setClosing(""), 220);
    } else {
      if (open) { setClosing(open); timer.current = window.setTimeout(() => setClosing(""), 220); }
      setOpen(key);
    }
  };
  return { open, closing, toggle };
}

function Expand({ shut, children }: { shut: boolean; children: ReactNode }) {
  return <div className={`expand ${shut ? "shut" : ""}`}><div>{children}</div></div>;
}

/* ---------------------------------------------------------------- copy */

async function copyText(text: string) {
  if (inApp) {
    try { const r = await command("copy", { text }); if (r.ok) return true; } catch { /* fall through */ }
  }
  try { await navigator.clipboard.writeText(text); return true; } catch { /* fall through */ }
  const area = document.createElement("textarea");
  area.value = text; document.body.appendChild(area); area.select();
  const ok = document.execCommand("copy"); area.remove();
  return ok;
}

/** Copy button drawn from two bordered boxes (no icon). */
function CopyBoxes({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Tip text={done ? "Copied" : `Copy ${text}`}>
      <button type="button" className={`cbox ${done ? "done" : ""}`} aria-label={`Copy ${text}`}
        onClick={(e) => {
          e.stopPropagation();
          void copyText(text).then((ok) => { if (!ok) return; setDone(true); window.setTimeout(() => setDone(false), 1400); });
        }}>
        <span className="cbox-back" aria-hidden /><span className="cbox-front" aria-hidden />
      </button>
    </Tip>
  );
}

function CopyName({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Tip text={done ? "Copied" : `Copy ${text}`}>
      <button className={`copy ${done ? "done" : ""}`} aria-label={`Copy ${text}`}
        onClick={(e) => {
          e.stopPropagation();
          const r = e.currentTarget.getBoundingClientRect();
          void copyText(text).then((ok) => {
            if (!ok) return;
            setDone(true);
            showTip({ text: `Copied ${text}`, x: r.left + r.width / 2, top: r.top, bottom: r.bottom });
            window.setTimeout(() => setDone(false), 1400);
          });
        }}>
        {done
          ? <svg width="13" height="13" viewBox="0 0 14 14"><path d="M2.5 7.5 5.5 10.5 11.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          : <svg width="13" height="13" viewBox="0 0 14 14"><rect x="4.5" y="4.5" width="7.5" height="7.5" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.4" /><path d="M9.5 2.5H3.6c-.6 0-1.1.5-1.1 1.1v5.9" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" /></svg>}
      </button>
    </Tip>
  );
}

/* ------------------------------------------------------------- helpers */

function act(s: Snapshot) {
  return s.actRecord && "complete" in s.actRecord ? s.actRecord : null;
}
function pctNum(t: string | undefined) {
  const n = parseFloat(t || "");
  return Number.isFinite(n) ? n : null;
}
const toneOf = (v: number | null | undefined, good: number, bad: number) => (v == null ? "" : v >= good ? "up" : v <= bad ? "down" : "");

function myCard(s: Snapshot): string {
  const self = s.live.ally.find((p) => p.self && p.card);
  try {
    if (self?.card) window.localStorage.setItem("radian.one.card", self.card);
    return self?.card || window.localStorage.getItem("radian.one.card") || "";
  } catch {
    return self?.card || "";
  }
}

/* --------------------------------------------------------------- home */

const IMMORTAL = 21; // rankValue of Immortal 1: RR keeps counting from here up

/** Peak can't be lower than where you are now. Empty when Radian doesn't know it. */
function peakOf(s: Snapshot) {
  const cur = rankValue(s.you.rank), pk = rankValue(s.you.peak);
  if (pk < 0) return "";
  return pk < cur ? s.you.rank : s.you.peak;
}

/* ------------------------------------------------- classic home (in the vote) */

function Hero({ s, updating }: { s: Snapshot; updating?: boolean }) {
  const a = act(s);
  const color = rankColor(s.you.rank);
  const card = myCard(s);
  const wr = pctNum(a?.winRate);
  const v = rankValue(s.you.rank);
  const immortal = v >= IMMORTAL;
  const nextRank = v < 0 || immortal ? "" : rankFromValue(v + 1);
  const peak = peakOf(s);
  return (
    <section className="hero" style={{ ["--rc" as string]: color }}>
      {card ? <div className="hero-art" style={{ backgroundImage: `url(${cardWide(card)})` }} /> : null}
      <div className="hero-glow" />
      <div className="hero-id">
        <div className="hero-emblem"><Emblem name={s.you.rank} size={120} /></div>
        <div className="hero-who">
          <div className="hero-name">{s.you.name}<span>#{s.you.tag}</span></div>
          <div className="hero-rank" style={{ color }}>{v < 0 ? "Unranked" : rankFull(s.you.rank)}</div>
          {v >= 0 && !immortal ? (
            <div className="rr-track" title={`${s.you.rr} / 100 RR`}>
              {Array.from({ length: 10 }, (_, i) => <i key={i} className={s.you.rr >= (i + 1) * 10 ? "on" : s.you.rr > i * 10 ? "part" : ""} style={s.you.rr > i * 10 && s.you.rr < (i + 1) * 10 ? { ["--p" as string]: `${(s.you.rr - i * 10) * 10}%` } : undefined} />)}
            </div>
          ) : <div className="rr-gap" />}
          <div className="hero-sub">
            {v >= 0 ? <><b><Count value={s.you.rr} /></b> RR{nextRank ? <> · {Math.max(0, 100 - s.you.rr)} to {rankShort(nextRank)}</> : null}</> : null}
            {peak ? <><span className="dotsep" />Peak <b style={{ color: rankColor(peak) }}>{rankFull(peak)}</b></> : null}
            {s.you.level ? <><span className="dotsep" />Level {s.you.level}</> : null}
          </div>
        </div>
      </div>
      <div className="hero-stats">
        <div className="ring-stat">
          <svg viewBox="0 0 80 80" width="92" height="92">
            <circle cx="40" cy="40" r="34" className="ring-bg" />
            <circle cx="40" cy="40" r="34" className={`ring-fg ${toneOf(wr, 50.0001, 49.9999)}`} strokeDasharray={2 * Math.PI * 34} strokeDashoffset={2 * Math.PI * 34 * (1 - (wr ?? 0) / 100)} transform="rotate(-90 40 40)" />
          </svg>
          <div><b><Count value={wr} suffix="%" /></b><span>Win rate</span></div>
        </div>
        <div className="hstat"><b className={toneOf(pctNum(a?.kd), 1.1, 0.9)}><Count value={pctNum(a?.kd)} digits={2} /></b><span>K/D</span></div>
        <div className="hstat"><b><Count value={pctNum(a?.hs)} suffix="%" /></b><span>Headshot</span></div>
        <div className="hstat"><b><Count value={pctNum(a?.acs)} /></b><span>ACS</span></div>
        <div className="hstat"><b>{a ? <><em className="up">{a.wins}</em><i className="sl">–</i><em className="down">{a.losses}</em></> : "—"}</b><span>{a ? `${a.games} games` : "Record"}</span></div>
        {featureOn(s, "recap") ? <RecapButton s={s} /> : null}
        <div className={`hero-cap ${updating ? "busy" : ""}`}>{updating ? "Updating after your last game" : a?.complete ? "This act · ranked" : a ? `Loading act ${a.found}/${a.games}` : "This act"}</div>
      </div>
    </section>
  );
}

/** One number per game: tier steps of 100 below Immortal, raw RR from Immortal up (Riot keeps counting there). */
function climb(p: TrendPoint) {
  const v = rankValue(p.rank);
  if (v < 0) return null;
  return v >= IMMORTAL ? IMMORTAL * 100 + p.rr : v * 100 + Math.max(0, Math.min(99, p.rr));
}

function RankChart({ points: raw }: { points: TrendPoint[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState(-1);
  const points = raw.filter((p) => climb(p) != null);
  const h = 220, padL = 70, padR = 18, padT = 14, padB = 22;
  if (points.length < 2) return <div className="chart-empty">Play a few ranked games to see your climb.</div>;
  const vals = points.map((p) => climb(p)!);
  const top = Math.max(...vals), bottom = Math.min(...vals);
  const immortal = bottom >= IMMORTAL * 100;
  const range = top - bottom;
  const step = immortal ? (range > 300 ? 100 : range > 120 ? 50 : 25) : 100;
  const lo = Math.floor((bottom - 4) / step) * step;
  const hi = Math.max(lo + step, Math.ceil((top + 4) / step) * step);
  const x = scaleLinear().domain([0, points.length - 1]).range([padL, Math.max(padL + 10, w - padR)]);
  const y = scaleLinear().domain([lo, hi]).range([h - padB, padT]);
  const bands: { from: number; to: number; label: string; color: string }[] = [];
  for (let t = lo; t < hi; t += step) {
    if (t >= IMMORTAL * 100) bands.push({ from: t, to: t + step, label: `${t - IMMORTAL * 100} RR`, color: rankColor("Immortal 1") });
    else { const name = rankFromValue(t / 100); bands.push({ from: t, to: t + step, label: rankShort(name), color: rankColor(name) }); }
  }
  const last = points[points.length - 1];
  const color = rankColor(last.rank);
  const path = line<number>().x((_, i) => x(i)).y((v) => y(v)).curve(curveMonotoneX)(vals) || "";
  const fill = area<number>().x((_, i) => x(i)).y0(h - padB).y1((v) => y(v)).curve(curveMonotoneX)(vals) || "";
  const hp = hover >= 0 ? points[hover] : null;
  return (
    <div ref={ref} className="chart" onMouseLeave={() => setHover(-1)}
      onMouseMove={(e) => {
        const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect();
        const i = Math.round(x.invert(e.clientX - r.left));
        setHover(Math.max(0, Math.min(points.length - 1, i)));
      }}>
      {w ? (
        <svg width={w} height={h}>
          <defs>
            <linearGradient id="rc-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.22" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient>
          </defs>
          {immortal ? <text x={padL - 10} y={y(hi)} textAnchor="end" dominantBaseline="middle" fill={rankColor("Immortal 1")} className="tier-label">{hi - IMMORTAL * 100} RR</text> : null}
          {bands.map((b, i) => (
            <g key={b.from}>
              <rect x={padL} width={w - padL - padR} y={y(b.to)} height={y(b.from) - y(b.to)} fill={i % 2 ? "rgba(255,255,255,0.018)" : "transparent"} />
              <line x1={padL} x2={w - padR} y1={y(b.from)} y2={y(b.from)} stroke="rgba(255,255,255,0.06)" />
              <text x={padL - 10} y={immortal ? y(b.from) : (y(b.from) + y(b.to)) / 2} textAnchor="end" dominantBaseline="middle" fill={b.color} className="tier-label">{b.label}</text>
            </g>
          ))}
          <path d={fill} fill="url(#rc-fill)" />
          <path d={path} fill="none" stroke={color} strokeWidth="2.5" />
          {points.map((p, i) => <circle key={i} cx={x(i)} cy={y(vals[i])} r={i === hover ? 5 : 3} fill={p.delta >= 0 ? "#39e2a0" : "#ff6170"} stroke="#111112" strokeWidth="2" />)}
          {hp ? <line x1={x(hover)} x2={x(hover)} y1={padT} y2={h - padB} stroke="rgba(255,255,255,0.2)" strokeDasharray="3 3" /> : null}
        </svg>
      ) : null}
      {hp ? (
        <div className="chart-tip" style={{ left: Math.min(w - 170, Math.max(0, x(hover) - 85)) }}>
          <b style={{ color: rankColor(hp.rank) }}>{rankFull(hp.rank)}</b> · {hp.rr} RR <span className={hp.delta >= 0 ? "up" : "down"}>{signed(hp.delta)}</span>
        </div>
      ) : null}
    </div>
  );
}

function Session({ s }: { s: Snapshot }) {
  const cur = s.compare?.current;
  const prev = (s.compare?.sessions || []).find((x) => !x.current && x.games > 0);
  const shown = cur && cur.games ? cur : prev;
  const days = (s.compare?.days || []).slice(0, 7).reverse();
  const max = Math.max(20, ...days.map((d) => Math.abs(d.rr)));
  return (
    <div className="card session">
      <div className="card-head"><h3>{shown === cur ? "This session" : "Last session"}</h3><span className="muted">{shown?.hint?.split("·").pop()?.trim() || ""}</span></div>
      {shown ? (
        <div className="session-main">
          <div className={`session-rr ${shown.rr > 0 ? "up" : shown.rr < 0 ? "down" : ""}`}>{signed(shown.rr)}<small>RR</small></div>
          <div className="session-figs">
            <div><b>{shown.wins}–{shown.losses}</b><span>W–L</span></div>
            <div><b>{shown.kd || "—"}</b><span>K/D</span></div>
            <div><b className={s.streak.kind === "W" ? "up" : s.streak.kind === "L" ? "down" : ""}>{s.streak.kind ? `${s.streak.kind}${s.streak.count}` : "—"}</b><span>Streak</span></div>
          </div>
        </div>
      ) : <div className="session-none">No games yet</div>}
      <div className="session-results">{(shown?.results || []).map((r, i) => <i key={i} className={r}>{r}</i>)}</div>
      <div className="week">
        {days.map((d) => (
          <div key={d.id} className="week-day" title={`${d.label}: ${d.wins}–${d.losses}`}>
            <b className={d.rr > 0 ? "up" : d.rr < 0 ? "down" : ""}>{d.rr ? signed(d.rr) : "0"}</b>
            <div className="week-bar"><i className={d.rr >= 0 ? "up" : "down"} style={{ height: `${(Math.abs(d.rr) / max) * 100}%` }} /></div>
            <span>{/^\d{4}-\d\d-\d\d$/.test(d.id) ? new Date(`${d.id}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" }) : d.label.slice(0, 3)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Agents({ s }: { s: Snapshot }) {
  const a = act(s);
  const list = (a?.agents?.length ? a.agents : s.agents).slice(0, 5);
  const total = Math.max(1, (a?.games ?? 0) || list.reduce((n, x) => n + x.games, 0));
  return (
    <div className="card">
      <div className="card-head"><h3>Agents</h3><span className="muted">this act</span></div>
      <div className="agents">
        {list.map((x) => {
          const wr = pctNum(x.winRate);
          return (
            <div key={x.name} className="agent-row">
              <img src={agentImg(x.name)} alt="" width={44} height={44} />
              <div className="agent-name"><b>{x.name}</b><span>{roleOf(x.name)} · {x.games} games · {Math.round((x.games / total) * 100)}% pick</span></div>
              <div className="agent-wr-wrap"><span className={`agent-wr ${toneOf(wr, 55, 46)}`}>{x.winRate}</span><div className="agent-bar"><i className={toneOf(wr, 55, 46)} style={{ width: `${wr ?? 0}%` }} /></div><small>win rate</small></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Maps({ s }: { s: Snapshot }) {
  const a = act(s);
  const list = (a?.maps?.length ? a.maps : s.maps).slice(0, 8);
  return (
    <div className="card">
      <div className="card-head"><h3>Maps</h3><span className="muted">win rate</span></div>
      <div className="maps">
        {list.map((m) => {
          const v = pctNum(m.winRate) ?? 0;
          return (
            <div key={m.name} className="map-tile">
              <Img srcs={[mapBanner(m.name)]} className="map-img" />
              <div className="map-shade" />
              <b>{m.name}</b>
              <span className={toneOf(v, 55, 46)}>{m.winRate}</span>
              <div className="map-bar"><i className={toneOf(v, 55, 46)} style={{ width: `${v}%` }} /></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ClassicHome({ s, go, updating }: { s: Snapshot; go: (p: Page) => void; updating?: boolean }) {
  const a = act(s);
  const trend = a?.trend?.length ? a.trend : s.trend;
  const scene = sceneOf(s);
  return (
    <div className="page">
      {scene !== "idle" ? (
        <button className="live-banner" onClick={() => go("live")}>
          <span className="pulse" /> {scene === "lobby" ? "Your party is in the lobby" : scene === "select" ? `Agent select on ${s.live.map}` : `Live on ${s.live.map}`}<b>Open Live →</b>
        </button>
      ) : null}
      <Hero s={s} updating={updating} />
      <div className="row-2-1">
        <div className="card">
          <div className="card-head"><h3>Rank progress</h3><span className="muted">{trend.length} ranked games</span></div>
          <RankChart points={trend} />
        </div>
        <Session s={s} />
      </div>
      <div className="row-1-1">
        <Agents s={s} />
        <Maps s={s} />
      </div>
      <div className="card flush">
        <div className="card-head pad"><h3>Recent matches</h3><button className="link" onClick={() => go("matches")}>All matches →</button></div>
        <MatchList matches={myMatches(s).slice(0, 5)} />
      </div>
    </div>
  );
}

/* --------------------------------------------------------- new home */

/* Ranked games, newest first, for the signed-in account. */
function rankedGames(s: Snapshot): Match[] {
  return myMatches(s).filter((m) => /competitive/i.test(m.mode) && (m.result === "W" || m.result === "L" || m.result === "D"));
}
function kdaOf(m: Match): { k: number; d: number; a: number } | null {
  const [k, d, a] = (m.kda || "").split("/").map((n) => parseInt(n, 10));
  return Number.isFinite(k) && Number.isFinite(d) ? { k, d, a: Number.isFinite(a) ? a : 0 } : null;
}
function kdText(m: Match): string {
  const x = kdaOf(m);
  return x ? (x.d ? (x.k / x.d).toFixed(2) : x.k.toFixed(2)) : "—";
}
function formOf(games: Match[]) {
  const decided = games.filter((m) => m.result !== "D");
  const wins = games.filter((m) => m.result === "W").length;
  let k = 0, d = 0, hs = 0, hsN = 0, acs = 0, acsN = 0;
  for (const m of games) {
    const x = kdaOf(m);
    if (x) { k += x.k; d += x.d; }
    if (m.hs) { hs += m.hs; hsN += 1; }
    if (m.acs != null) { acs += m.acs; acsN += 1; }
  }
  return {
    games: games.length,
    wr: decided.length ? (wins / decided.length) * 100 : null,
    kd: d ? k / d : null,
    hs: hsN ? hs / hsN : null,
    acs: acsN ? acs / acsN : null,
  };
}
const LOW_SAMPLE = 10;

function useArt() {
  const [, bump] = useState(0);
  useEffect(() => { void loadArt().then(() => bump((n) => n + 1)); }, []);
  return artNow();
}

/** "▲ 4" style comparison; nothing when either side is missing. */
function Delta({ now, base, digits = 0, unit = "", label }: { now: number | null; base: number | null; digits?: number; unit?: string; label: string }) {
  if (now == null || base == null) return <span className="hm-sub">{label}</span>;
  const diff = now - base;
  const shown = Math.abs(diff).toFixed(digits);
  if (Number(shown) === 0) return <span className="hm-sub">{label} · level</span>;
  return <span className={`hm-sub ${diff > 0 ? "up" : "down"}`}>{diff > 0 ? "▲" : "▼"} {shown}{unit} {label}</span>;
}

function HomeHero({ s, go, updating }: { s: Snapshot; go: (p: Page) => void; updating?: boolean }) {
  const a = act(s);
  const art = useArt();
  const v = rankValue(s.you.rank);
  const immortal = v >= IMMORTAL;
  const nextRank = v < 0 || immortal ? "" : rankFromValue(v + 1);
  const peak = peakOf(s);
  const color = rankColor(s.you.rank);
  const scene = sceneOf(s);
  const top = (a?.agents?.length ? a.agents : s.agents)[0]?.name || "";
  const key = top.toLowerCase().replace(/[^a-z0-9]/g, "");
  const portrait = art?.agents[key]?.portrait || "";
  const card = myCard(s);
  const games = rankedGames(s);
  const last10 = formOf(games.slice(0, 10));
  const gains = (a?.trend?.length ? a.trend : s.trend).map((p) => p.delta).filter((d) => d > 0);
  const perWin = gains.length ? gains.reduce((n, d) => n + d, 0) / gains.length : 0;
  const toNext = nextRank ? Math.max(0, 100 - s.you.rr) : 0;
  const wins = perWin ? Math.max(1, Math.ceil(toNext / perWin)) : 0;
  const wr = pctNum(a?.winRate), kd = pctNum(a?.kd), hs = pctNum(a?.hs), acs = pctNum(a?.acs);
  const unranked = v < 0;
  const rankLoading = !!s.public && !s.you.rank;   // Radian Public: your rank hasn't come back from Riot yet
  const actGames = a?.games ?? 0;
  // Unranked: this act's ranked games so far, oldest first.
  const placed = unranked ? games.slice(0, Math.min(actGames, 10)).reverse() : [];
  return (
    <section className={`hm-hero ${unranked ? "unranked" : ""}`} style={{ ["--rc" as string]: unranked ? "#8fa3c7" : color }}>
      <div className="hm-glow" aria-hidden />
      {portrait ? <Img srcs={[portrait]} className="hm-agent" alt="" />
        : card ? <div className="hm-card" style={{ backgroundImage: `url(${cardWide(card)})` }} aria-hidden /> : null}
      <div className="hm-hero-top">
        {scene !== "idle" ? (
          <button type="button" className={`hm-live ${scene}`} onClick={() => go("live")}>
            <span className="hm-live-dot" aria-hidden />
            <span className="hm-live-state">{scene === "lobby" ? "Party in lobby" : scene === "select" ? <>Agent select<em>{s.live.map}</em></> : <>In game<em>{s.live.map}</em></>}</span>
            <span className="hm-live-go">Open Live<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
          </button>
        ) : null}
        {featureOn(s, "recap") ? <RecapButton s={s} /> : null}
      </div>
      <div className="hm-id">
        <span className="hm-kicker">
          {s.you.level ? `Level ${s.you.level}` : ""}{peak ? `${s.you.level ? " · " : ""}Peak ${rankFull(peak)}` : ""}
          {updating ? <em> · updating after your last game</em> : null}
        </span>
        <div className="hm-rankline">
          <Emblem name={s.you.rank} size={88} />
          <h1 className="hm-rank">{rankLoading ? <span className="skel" style={{ display: "inline-block", width: 260, height: 52 }} /> : unranked ? "Unranked" : rankFull(s.you.rank)}</h1>
        </div>
        {!unranked ? (
          <div className="hm-rr">
            <b><Count value={s.you.rr} /><small> RR</small></b>
            {nextRank ? <span>{toNext} to {rankFull(nextRank)}{wins ? ` · about ${wins} win${wins === 1 ? "" : "s"}` : ""}</span> : <span>{s.you.name}<i>#{s.you.tag}</i></span>}
          </div>
        ) : (
          <div className="hm-place">
            <p>
              {rankLoading ? <>Loading your rank from Riot…</> : actGames
                ? <>You've played <b>{actGames} ranked game{actGames === 1 ? "" : "s"}</b> this act ({a?.wins ?? 0}W {a?.losses ?? 0}L). Your rank shows here as soon as Riot places you.</>
                : <>No ranked games this act yet. Play ranked and your rank shows here as soon as Riot places you.</>}
            </p>
            {placed.length ? (
              <div className="hm-pips" aria-label="This act's ranked games, oldest first">
                {placed.map((m, i) => <i key={m.id || i} className={m.result} title={`${m.result === "W" ? "Win" : m.result === "L" ? "Loss" : "Draw"} on ${m.map}`}>{m.result}</i>)}
              </div>
            ) : null}
          </div>
        )}
        {nextRank ? <div className="hm-bar" role="progressbar" aria-label={`${s.you.rr} of 100 RR`} aria-valuenow={s.you.rr} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.min(100, s.you.rr)}%` }} /></div> : null}
      </div>
      {unranked && !actGames ? null : <div className="hm-stats">
        <div><span className="hm-k">Win rate</span><b><Count value={wr} suffix="%" /></b><Delta now={last10.games >= 5 ? last10.wr : null} base={wr} unit="%" label="last 10" /></div>
        <div><span className="hm-k">K/D</span><b><Count value={kd} digits={2} /></b><Delta now={last10.games >= 5 ? last10.kd : null} base={kd} digits={2} label="last 10" /></div>
        <div><span className="hm-k">Headshot</span><b><Count value={hs} suffix="%" /></b><Delta now={last10.games >= 5 ? last10.hs : null} base={hs} unit="%" label="last 10" /></div>
        <div><span className="hm-k">ACS</span><b><Count value={acs} /></b><Delta now={last10.games >= 5 ? last10.acs : null} base={acs} label="last 10" /></div>
        <div><span className="hm-k">Record</span><b>{a ? `${a.wins}–${a.losses}` : "—"}</b><span className="hm-sub">{a ? (a.complete ? `${a.games} games this act` : `loading ${a.found} of ${a.games}`) : "this act"}</span></div>
      </div>}
    </section>
  );
}

/* ------------------------------------------------------- climb forecast */

/**
 * Where your RR is heading at your current pace. Uses only your last 20 ranked
 * games' RR changes (no requests). The range is about two in three outcomes.
 */
export function climbForecast(rrs: number[], rr: number, tierValue: number) {
  const xs = rrs.filter((v) => Number.isFinite(v)).slice(0, 20);
  if (xs.length < 5) return null;
  const n = xs.length;
  const avg = xs.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - avg) ** 2, 0) / n);
  const gains = xs.filter((v) => v > 0), losses = xs.filter((v) => v < 0);
  const gain = gains.length ? gains.reduce((a, b) => a + b, 0) / gains.length : 0;
  const loss = losses.length ? -losses.reduce((a, b) => a + b, 0) / losses.length : 0;
  const ahead = tierValue < IMMORTAL;
  const need = ahead ? Math.max(1, 100 - rr) : 0;
  const games = ahead && avg > 0.5 ? Math.ceil(need / avg) : null;
  // Riot gives more for a win and takes less for a loss when your hidden MMR sits above your rank.
  const gap = gains.length >= 2 && losses.length >= 2 ? gain - loss : null;
  const mmr: "above" | "below" | "level" | null = gap == null ? null : gap >= 4 ? "above" : gap <= -4 ? "below" : "level";
  const horizon = 20;
  return {
    n, avg, sd, gain, loss, need, games, mmr, horizon,
    in20: Math.round(avg * horizon),
    lo: Math.round(avg * horizon - sd * Math.sqrt(horizon)),
    hi: Math.round(avg * horizon + sd * Math.sqrt(horizon)),
    past: xs.slice().reverse(),
  };
}

function ClimbForecast({ s }: { s: Snapshot }) {
  const games = rankedGames(s).filter((m) => m.rr != null);
  const tier = rankValue(s.you.rank);
  if (tier < 0) return null;
  const f = climbForecast(games.map((m) => m.rr as number), s.you.rr, tier);
  if (!f) return null;
  const next = tier < IMMORTAL ? rankFromValue(tier + 1) : "";
  // Chart: RR relative to now. Past games to the left, the next 20 to the right.
  const W = 520, H = 150, P = 10;
  const pts = [...f.past.map((_, i) => -f.past.slice(i).reduce((a, b) => a + b, 0)), 0];
  const fut = Array.from({ length: f.horizon + 1 }, (_, i) => ({ mid: f.avg * i, lo: f.avg * i - f.sd * Math.sqrt(i), hi: f.avg * i + f.sd * Math.sqrt(i) }));
  const all = [...pts, ...fut.map((x) => x.lo), ...fut.map((x) => x.hi), next ? f.need : 0];
  const y = scaleLinear().domain([Math.min(...all) - 5, Math.max(...all) + 5]).range([H - P, P]);
  const x = scaleLinear().domain([-(pts.length - 1), f.horizon]).range([P, W - P]);
  const pastPath = line<number>().x((_, i) => x(i - (pts.length - 1))).y((v) => y(v)).curve(curveMonotoneX)(pts) || "";
  const midPath = line<{ mid: number }>().x((_, i) => x(i)).y((v) => y(v.mid))(fut) || "";
  const band = area<{ lo: number; hi: number }>().x((_, i) => x(i)).y0((v) => y(v.lo)).y1((v) => y(v.hi))(fut) || "";
  const pace = f.avg >= 0 ? `+${f.avg.toFixed(1)}` : f.avg.toFixed(1);
  const headline = next
    ? f.games != null ? <>{rankFull(next)} in about <b>{f.games} game{f.games === 1 ? "" : "s"}</b></> : <>Not climbing at this pace</>
    : <>{f.in20 >= 0 ? "+" : ""}{f.in20} RR over the next 20 games</>;
  const mmrText = f.mmr === "above" ? `Wins give you ${Math.round(f.gain)} and losses take ${Math.round(f.loss)}, so your hidden MMR is probably above your rank. Riot tends to move you up faster.`
    : f.mmr === "below" ? `Wins give you ${Math.round(f.gain)} and losses take ${Math.round(f.loss)}, so your hidden MMR is probably below your rank. Winning streaks fix this.`
    : f.mmr === "level" ? `Wins give you ${Math.round(f.gain)} and losses take ${Math.round(f.loss)}, so your hidden MMR is probably close to your rank.`
    : "";
  return (
    <section className="hm-card-sec cf" aria-label="Climb forecast">
      <div className="hm-head"><h2>Climb forecast</h2><span>From your last {f.n} ranked games</span></div>
      <div className="cf-body">
        <div className="cf-text">
          <p className="cf-headline">{headline}</p>
          <dl className="cf-facts">
            <div><dt>Pace</dt><dd className={f.avg >= 0 ? "up" : "down"}>{pace} RR a game</dd></div>
            <div><dt>In 20 games</dt><dd>{f.lo >= 0 ? "+" : ""}{f.lo} to {f.hi >= 0 ? "+" : ""}{f.hi} RR</dd></div>
            {next ? <div><dt>To {rankShort(next)}</dt><dd>{f.need} RR</dd></div> : null}
          </dl>
          {mmrText ? <p className="cf-mmr"><span className="cf-tag">Estimate</span>{mmrText}</p> : null}
        </div>
        <svg className="cf-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`RR over your last ${f.n} games and the likely range over the next 20`}>
          <line x1={x(0)} x2={x(0)} y1={P} y2={H - P} className="cf-now" />
          {next ? <><line x1={P} x2={W - P} y1={y(f.need)} y2={y(f.need)} className="cf-goal" /><text x={W - P} y={y(f.need) - 5} textAnchor="end" className="cf-goal-t">{rankShort(next)}</text></> : null}
          <path d={band} className="cf-band" />
          <path d={midPath} className="cf-mid" />
          <path d={pastPath} className="cf-past" />
          <circle cx={x(0)} cy={y(0)} r={3.5} className="cf-dot" />
          <text x={x(0) + 6} y={H - P - 2} className="cf-axis">now</text>
        </svg>
      </div>
    </section>
  );
}

function LastTen({ s, go }: { s: Snapshot; go: (p: Page) => void }) {
  const games = rankedGames(s).slice(0, 10);
  const f = formOf(games);
  const cur = s.compare?.current;
  return (
    <section className="hm-sec" aria-label="Last 10 ranked games">
      <div className="hm-head">
        <h2>Last {games.length || 10}</h2>
        {games.length ? <span>{games.filter((m) => m.result === "W").length}W {games.filter((m) => m.result === "L").length}L{cur?.games ? ` · this session ${cur.wins}W ${cur.losses}L, ${signed(cur.rr)} RR` : ""}</span> : null}
        <button type="button" className="hm-link" onClick={() => go("matches")}>All matches ›</button>
      </div>
      {games.length ? (
        <div className="hm-ten">
          {games.map((m, i) => (
            <button type="button" key={m.id || i} className={`hm-game ${m.result}`} onClick={() => go("matches")}
              title={`${m.result === "W" ? "Win" : m.result === "L" ? "Loss" : "Draw"} on ${m.map} as ${m.agent}, ${m.score}, ${m.kda}${m.acs != null ? `, ACS ${m.acs}` : ""}`}>
              <span className="hm-gtop">
                <span className="hm-res">{m.result}</span>
                <span className="hm-gagent"><img src={agentImg(m.agent)} alt={m.agent} width={32} height={32} /></span>
              </span>
              <span className="hm-gmap">{m.map}</span>
              <span className="hm-gscore">{m.score}</span>
              <span className="hm-gkd" title={`K/D ${kdText(m)}`}><b>{m.kda.replace(/\//g, " / ")}</b></span>
              <span className={`hm-grr ${m.rr == null ? "" : m.rr > 0 ? "up" : m.rr < 0 ? "down" : ""}`}>{m.rr != null ? <>{signed(m.rr)} <small>RR</small></> : <small>no RR</small>}</span>
            </button>
          ))}
        </div>
      ) : <div className="card muted pad">No ranked games yet. Your last 10 show up here.</div>}
    </section>
  );
}

type Insight = {
  key: string; tone: "down" | "up" | "info"; title: string; body: string;
  stat?: string; statLabel?: string;
  /** Agent picture, a person's initial, or a symbol on the left. */
  agent?: string; person?: string; glyph?: "pause" | "map" | "info";
};

type Tally = { n: number; w: number; l: number; wr: number | null };
function tally(games: Match[]): Tally {
  const w = games.filter((m) => m.result === "W").length, l = games.filter((m) => m.result === "L").length;
  return { n: games.length, w, l, wr: w + l ? (w / (w + l)) * 100 : null };
}
const pct = (x: number | null) => (x == null ? "—" : `${Math.round(x)}%`);
function groupBy(games: Match[], key: (m: Match) => string | string[] | null): Map<string, Match[]> {
  const out = new Map<string, Match[]>();
  for (const m of games) {
    const k = key(m);
    for (const one of k == null ? [] : Array.isArray(k) ? k : [k]) {
      if (!one || one === "—") continue;
      out.set(one, [...(out.get(one) || []), m]);
    }
  }
  return out;
}

const SITTING_GAP_S = 2 * 3600;

/* ------------------------------------------------------------ play insights */

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PARTS = [
  { label: "Mornings", short: "mornings", phrase: "in the mornings", from: 6, to: 12 },
  { label: "Afternoons", short: "afternoons", phrase: "in the afternoons", from: 12, to: 17 },
  { label: "Evenings", short: "evenings", phrase: "in the evenings", from: 17, to: 22 },
  { label: "Late at night", short: "late night", phrase: "late at night", from: 22, to: 26 },
  { label: "After 2 AM", short: "after 2 AM", phrase: "after 2 AM", from: 2, to: 6 },
];
function partOf(hour: number) {
  const h = hour < 2 ? hour + 24 : hour;
  return PARTS.findIndex((p) => h >= p.from && h < p.to);
}
const dayOf = (ts: number) => (new Date(ts * 1000).getDay() + 6) % 7; // Monday first

/** The time of day you win the most at (6+ games), or null. */
function bestTimeOf(games: Match[]) {
  const by = PARTS.map(() => [] as Match[]);
  for (const m of games) by[partOf(new Date(m.ts! * 1000).getHours())]?.push(m);
  const rows = by.map((g, i) => ({ ...PARTS[i], t: tally(g) })).filter((x) => x.t.n >= 6 && x.t.wr != null);
  return rows.length >= 2 ? rows.reduce((a, b) => (b.t.wr! > a.t.wr! ? b : a)) : null;
}

/** Sittings: games less than SITTING_GAP_S apart, oldest game first in each. */
function sittingsOf(games: Match[]): Match[][] {
  const timed = games.filter((m) => m.ts).slice().sort((a, b) => a.ts! - b.ts!);
  const out: Match[][] = [];
  for (const m of timed) {
    const cur = out[out.length - 1];
    if (cur && m.ts! - cur[cur.length - 1].ts! <= SITTING_GAP_S) cur.push(m);
    else out.push([m]);
  }
  return out;
}

function PlayInsights({ games }: { games: Match[] }) {
  const decided = games.filter((m) => m.ts && (m.result === "W" || m.result === "L"));
  if (decided.length < 10) {
    return <div className="dr-empty"><b>Not enough games yet</b><span>Insights need 10 or more games with a start time. Radian records it for every game it sees.</span></div>;
  }
  const base = tally(decided).wr!;
  // Day × time of day.
  const cells = DAYS.map(() => PARTS.map(() => [] as Match[]));
  for (const m of decided) {
    const d = new Date(m.ts! * 1000);
    const pi = partOf(d.getHours());
    if (pi >= 0) cells[dayOf(m.ts!)][pi].push(m);
  }
  // Game number in a sitting (only games that count: wins and losses).
  const sits = sittingsOf(games.filter((m) => m.ts));
  const nth = [1, 2, 3, 4, 5].map(() => [] as Match[]);
  for (const sit of sits) {
    let i = 0;
    for (const m of sit) {
      if (m.result !== "W" && m.result !== "L") continue;
      nth[Math.min(4, i)].push(m);
      i += 1;
    }
  }
  // Warm-up: the first ranked game of a sitting, after a non-ranked game or straight in.
  const warm: Match[] = [], cold: Match[] = [];
  for (const sit of sits) {
    const first = sit.findIndex((m) => /competitive/i.test(m.mode));
    if (first < 0) continue;
    const g = sit[first];
    if (g.result !== "W" && g.result !== "L") continue;
    (first > 0 ? warm : cold).push(g);
  }
  const tw = tally(warm), tc = tally(cold);
  // After a win vs after a loss, in the same sitting.
  const afterW: Match[] = [], afterL: Match[] = [];
  for (const sit of sits) for (let i = 1; i < sit.length; i++) {
    if (sit[i].result !== "W" && sit[i].result !== "L") continue;
    if (sit[i - 1].result === "W") afterW.push(sit[i]);
    else if (sit[i - 1].result === "L") afterL.push(sit[i]);
  }
  const ta = tally(afterW), tl = tally(afterL);
  const tone = (t: Tally) => (t.n < 3 || t.wr == null ? "few" : t.wr >= base + 8 ? "up" : t.wr <= base - 8 ? "down" : "");
  const best = bestTimeOf(decided);
  const nthT = nth.map(tally);
  const peak = nthT.reduce((bi, t, i) => (t.n >= 5 && t.wr != null && (nthT[bi].wr == null || t.wr > nthT[bi].wr!) ? i : bi), 0);
  return (
    <div className="pi">
      <section className="pi-card pi-grid-card">
        <div className="pi-head"><h3>When you win</h3><span>Win rate by day and time, from {decided.length} games. Faded squares have fewer than 3 games.</span></div>
        <div className="pi-grid" style={{ gridTemplateColumns: `90px repeat(${DAYS.length}, 1fr)` }}>
          <span />{DAYS.map((d) => <span key={d} className="pi-day">{d}</span>)}
          {PARTS.map((p, pi) => (
            <Fragment key={p.label}>
              <span className="pi-part">{p.label}</span>
              {DAYS.map((d, di) => {
                const t = tally(cells[di][pi]);
                const cls = tone(t);
                return (
                  <span key={d} className={`pi-cell ${cls}`} title={t.n ? `${d} ${p.short}: ${t.w}–${t.l} (${pct(t.wr)})` : `${d} ${p.short}: no games`}>
                    {t.n ? <><b>{pct(t.wr)}</b><small>{t.n}</small></> : null}
                  </span>
                );
              })}
            </Fragment>
          ))}
        </div>
        {best ? <p className="pi-sum">Best: <b>{best.phrase}</b>, {best.t.w}–{best.t.l} ({pct(best.t.wr)}). Overall you win {pct(base)}.</p> : null}
      </section>
      <section className="pi-card">
        <div className="pi-head"><h3>Game number in a sitting</h3><span>Games less than 2 hours apart count as one sitting.</span></div>
        <div className="pi-bars">
          {nthT.map((t, i) => (
            <div key={i} className={`pi-bar ${tone(t)}`}>
              <span className="pi-bar-v">{t.n ? pct(t.wr) : "—"}</span>
              <span className="pi-bar-track"><i style={{ height: `${t.wr ?? 0}%` }} /></span>
              <span className="pi-bar-l">{i === 4 ? "5th+" : ["1st", "2nd", "3rd", "4th"][i]}<small>{t.n} games</small></span>
            </div>
          ))}
        </div>
        {nthT[peak].n >= 5 ? <p className="pi-sum">You do best in your {peak === 4 ? "5th game or later" : `${["1st", "2nd", "3rd", "4th"][peak]} game`} of a sitting ({pct(nthT[peak].wr)}).</p> : null}
      </section>
      <section className="pi-card">
        <div className="pi-head"><h3>Warm-up and momentum</h3><span>Your first ranked game of a sitting, and the game after a win or a loss.</span></div>
        <dl className="pi-pairs">
          <div className={tone(tw)}><dt>First ranked game after warming up</dt><dd>{tw.n ? pct(tw.wr) : "—"}<small>{tw.w}–{tw.l}</small></dd></div>
          <div className={tone(tc)}><dt>First ranked game, straight in</dt><dd>{tc.n ? pct(tc.wr) : "—"}<small>{tc.w}–{tc.l}</small></dd></div>
          <div className={tone(ta)}><dt>Game after a win</dt><dd>{ta.n ? pct(ta.wr) : "—"}<small>{ta.w}–{ta.l}</small></dd></div>
          <div className={tone(tl)}><dt>Game after a loss</dt><dd>{tl.n ? pct(tl.wr) : "—"}<small>{tl.w}–{tl.l}</small></dd></div>
        </dl>
        {tw.n >= 4 && tc.n >= 4 && tw.wr != null && tc.wr != null && Math.abs(tw.wr - tc.wr) >= 10
          ? <p className="pi-sum">{tw.wr > tc.wr ? "A warm-up game first helps: " : "Warming up doesn't seem to help: "}{pct(tw.wr)} after one, {pct(tc.wr)} without.</p>
          : <p className="pi-sum">Warm-up means any unrated, Swiftplay or Deathmatch game earlier in the same sitting.</p>}
      </section>
    </div>
  );
}

/** Advice from your ranked games: what to pick, who to play with, when to stop. */
function insightsOf(s: Snapshot): Insight[] {
  const games = rankedGames(s);
  const all = tally(games);
  const base = all.wr;
  const out: Insight[] = [];
  if (base == null || games.length < 8) {
    return [{ key: "none", tone: "info", glyph: "info", title: "Play a few more ranked games", body: "Once Radian has seen 8 or more of your ranked games, it shows which agents and maps win you the most, who you win with, and when to take a break." }];
  }

  // 1. Who you win with. Only games where Radian recorded your party count.
  const known = games.filter((m) => Array.isArray(m.party));
  const names = new Map<string, string>();
  for (const m of known) for (const p of m.party || []) if (p.id && p.name && !names.has(p.id)) names.set(p.id, p.name); // newest name first
  const byMate = groupBy(known, (m) => (m.party || []).map((p) => p.id));
  const mates = [...byMate.entries()].map(([id, g]) => ({ id, name: names.get(id) || "", t: tally(g), without: tally(known.filter((m) => !(m.party || []).some((p) => p.id === id))) }))
    .filter((x) => x.name && x.t.n >= 5 && x.t.wr != null && x.without.n >= 5 && x.without.wr != null);
  const bestMate = mates.length ? mates.reduce((a, b) => (b.t.wr! - b.without.wr! > a.t.wr! - a.without.wr! ? b : a)) : null;
  if (bestMate && bestMate.t.wr! - bestMate.without.wr! >= 10) {
    out.push({
      key: "duo", tone: "up", person: bestMate.name,
      title: `Queue with ${bestMate.name}`,
      body: `You've won ${bestMate.t.w} of ${bestMate.t.n} games with ${bestMate.name} (${pct(bestMate.t.wr)}). Without them you win ${pct(bestMate.without.wr)}.`,
      stat: pct(bestMate.t.wr), statLabel: "together",
    });
  }

  // 2. Your best agent on a map: something to lock in when that map comes up.
  const byCombo = groupBy(games, (m) => (m.agent && m.map && m.agent !== "—" && m.map !== "—" ? `${m.agent}|${m.map}` : null));
  const combos = [...byCombo.entries()].map(([k, g]) => { const [agent, map] = k.split("|"); return { agent, map, t: tally(g) }; })
    .filter((c) => c.t.n >= 4 && c.t.w >= 3 && c.t.wr != null && c.t.wr >= base + 15);
  const combo = combos.length ? combos.reduce((a, b) => (b.t.wr! * Math.sqrt(b.t.n) > a.t.wr! * Math.sqrt(a.t.n) ? b : a)) : null;
  if (combo) {
    out.push({
      key: "combo", tone: "up", agent: combo.agent,
      title: `Lock ${combo.agent} on ${combo.map}`,
      body: `You've won ${combo.t.w} of ${combo.t.n} games as ${combo.agent} on ${combo.map}. That's your best agent and map pairing, so pick it when ${combo.map} comes up.`,
      stat: `${combo.t.w}–${combo.t.l}`, statLabel: "record",
    });
  }

  // 3. Your weakest map, and what to change there.
  const byMap = groupBy(games, (m) => m.map);
  const maps = [...byMap.entries()].map(([map, g]) => ({ map, g, t: tally(g) })).filter((x) => x.t.n >= 6 && x.t.wr != null);
  const weak = maps.length ? maps.reduce((a, b) => (b.t.wr! < a.t.wr! ? b : a)) : null;
  if (weak && weak.t.wr! <= base - 10 && weak.map !== combo?.map) {
    const agents = [...groupBy(weak.g, (m) => m.agent).entries()].map(([agent, g]) => ({ agent, t: tally(g) }));
    const most = agents.reduce((a, b) => (b.t.n > a.t.n ? b : a));
    const better = agents.filter((x) => x.agent !== most.agent && x.t.n >= 3 && x.t.wr != null && x.t.wr >= weak.t.wr! + 15)
      .sort((a, b) => b.t.wr! - a.t.wr!)[0];
    // Your best agent elsewhere, if you haven't tried it much here.
    const overallBest = [...groupBy(games, (m) => m.agent).entries()].map(([agent, g]) => ({ agent, t: tally(g) }))
      .filter((x) => x.t.n >= 8 && x.t.wr != null).sort((a, b) => b.t.wr! - a.t.wr!)[0];
    if (better) {
      out.push({
        key: "map", tone: "down", agent: better.agent,
        title: `On ${weak.map}, play ${better.agent}`,
        body: `You win ${pct(weak.t.wr)} of your ${weak.t.n} games on ${weak.map}, mostly as ${most.agent} (${most.t.w}–${most.t.l}). As ${better.agent} there you're ${better.t.w}–${better.t.l}.`,
        stat: pct(weak.t.wr), statLabel: `on ${weak.map}`,
      });
    } else if (most.t.n >= 4 && most.t.wr != null && most.t.wr <= base - 10 && overallBest && overallBest.agent !== most.agent) {
      out.push({
        key: "map", tone: "down", glyph: "map",
        title: `Try ${overallBest.agent} on ${weak.map}`,
        body: `You're ${most.t.w}–${most.t.l} as ${most.agent} on ${weak.map}. ${overallBest.agent} is your best agent overall (${pct(overallBest.t.wr)} over ${overallBest.t.n} games) and worth a go there.`,
        stat: pct(weak.t.wr), statLabel: `on ${weak.map}`,
      });
    } else {
      out.push({
        key: "map", tone: "down", glyph: "map",
        title: `${weak.map} is costing you RR`,
        body: `You win ${pct(weak.t.wr)} of your ${weak.t.n} games there, against ${pct(base)} overall. Learn one or two setups for your agent, or try a different agent there.`,
        stat: pct(weak.t.wr), statLabel: `on ${weak.map}`,
      });
    }
  }

  // 4. Tilt: the game right after two losses in a row in the same sitting.
  const timed = games.filter((m) => m.ts).slice().sort((a, b) => a.ts! - b.ts!);
  const after: Match[] = [];
  for (let i = 2; i < timed.length; i++) {
    const [a, b, c] = [timed[i - 2], timed[i - 1], timed[i]];
    if (a.result === "L" && b.result === "L" && b.ts! - a.ts! <= SITTING_GAP_S && c.ts! - b.ts! <= SITTING_GAP_S) after.push(c);
  }
  const tilt = tally(after);
  if (tilt.n >= 5 && tilt.wr != null && tilt.wr <= base - 12) {
    out.push({
      key: "tilt", tone: "down", glyph: "pause",
      title: "Take a break after two losses",
      body: `When you queue again straight after losing two in a row, you've won ${tilt.w} of ${tilt.n} (${pct(tilt.wr)}). Normally you win ${pct(base)}.`,
      stat: pct(tilt.wr), statLabel: "after 2 losses",
    });
  }

  // 5. When you play best (time of day), from games with a start time.
  const best = bestTimeOf(games.filter((m) => m.ts));
  if (best && best.t.wr! >= base + 12) {
    out.push({
      key: "time", tone: "up", glyph: "info",
      title: `Play ${best.phrase}`,
      body: `You've won ${best.t.w} of ${best.t.n} ranked games ${best.phrase} (${pct(best.t.wr)}), against ${pct(base)} overall. Matches → Insights shows every day and time.`,
      stat: pct(best.t.wr), statLabel: best.short,
    });
  }

  // 6. Fallbacks, so there's always something useful.
  if (out.length < 3) {
    const agents = [...groupBy(games, (m) => m.agent).entries()].map(([agent, g]) => ({ agent, t: tally(g), kd: formOf(g).kd }))
      .filter((x) => x.t.n >= 5 && x.t.wr != null);
    const top = agents.length >= 2 ? agents.reduce((a, b) => (b.t.wr! > a.t.wr! ? b : a)) : null;
    if (top && top.t.wr! >= base + 5 && top.agent !== combo?.agent) {
      out.push({
        key: "agent", tone: "up", agent: top.agent,
        title: `${top.agent} wins you the most`,
        body: `You've won ${top.t.w} of ${top.t.n} games as ${top.agent} (${pct(top.t.wr)}), against ${pct(base)} overall${top.kd != null ? `, with a ${top.kd.toFixed(2)} K/D` : ""}. Pick it when you can.`,
        stat: pct(top.t.wr), statLabel: `as ${top.agent}`,
      });
    }
  }
  if (out.length < 3) {
    const last = tally(games.slice(0, 10));
    if (last.n >= 10 && last.wr != null && last.wr <= base - 15) out.push({ key: "form", tone: "down", glyph: "pause", title: "You're in a rough patch", body: `You've won ${last.w} of your last 10, against ${pct(base)} normally. Shorter sessions or a day off often help more than grinding.`, stat: `${last.w}/10`, statLabel: "last 10" });
  }
  if (!out.length) out.push({ key: "even", tone: "info", glyph: "info", title: "No weak spots stand out", body: `Your results are about the same across your agents, maps and teammates (${pct(base)} overall). Keep playing what you play.` });
  return out.slice(0, 4);
}

function InsightIcon({ x }: { x: Insight }) {
  if (x.agent) return <span className={`hm-ico pic ${x.tone}`} aria-hidden><img src={agentImg(x.agent)} alt="" width={34} height={34} /></span>;
  if (x.person) return <span className={`hm-ico person ${x.tone}`} aria-hidden>{x.person.trim().charAt(0).toUpperCase()}</span>;
  const g = x.glyph || "info";
  return (
    <span className={`hm-ico ${x.tone}`} aria-hidden>
      {g === "pause" ? <svg width="14" height="14" viewBox="0 0 14 14"><rect x="3" y="2" width="3" height="10" rx="1" fill="currentColor" /><rect x="8" y="2" width="3" height="10" rx="1" fill="currentColor" /></svg>
        : g === "map" ? <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"><path d="M1.5 3.5 5.5 2l5 1.5 4-1.5v10.5l-4 1.5-5-1.5-4 1.5z" /><path d="M5.5 2v10.5M10.5 3.5V14" /></svg>
        : "i"}
    </span>
  );
}

function WorkOn({ s }: { s: Snapshot }) {
  const list = insightsOf(s);
  return (
    <section className="hm-card-sec" aria-label="How to win more">
      <div className="hm-head"><h2>How to win more</h2></div>
      {list.map((x) => (
        <article key={x.key} className={`hm-insight ${x.tone}`}>
          <InsightIcon x={x} />
          <div><b>{x.title}</b><span>{x.body}</span></div>
          {x.stat ? <strong className={`hm-istat ${x.tone}`}>{x.stat}{x.statLabel ? <small>{x.statLabel}</small> : null}</strong> : null}
        </article>
      ))}
    </section>
  );
}

function ThisSession({ s }: { s: Snapshot }) {
  // Radian works out the session from the gaps between your games, and says
  // which games are in it, so the totals and the list always match.
  const ps = s.playSession;
  const cur = s.compare?.current;
  const prev = (s.compare?.sessions || []).find((x) => !x.current && x.games > 0);
  const shown = ps ? ps : cur && cur.games ? cur : prev;
  const isNow = ps ? ps.current : shown === cur;
  const when = ps ? ps.hint : shown?.hint?.split("·").pop()?.trim() || "";
  const sessionGames = ps
    ? ps.ids.map((id) => myMatches(s).find((m) => m.id === id)).filter((m): m is Match => !!m).slice(0, 6)
    : shown ? rankedGames(s).slice(0, Math.min(shown.games, 6)) : [];
  return (
    <section className="hm-card-sec" aria-label={isNow ? "This session" : "Last session"}>
      <div className="hm-head"><h2>{isNow ? "This session" : "Last session"}</h2>{shown ? <span>{when} · {shown.games} game{shown.games === 1 ? "" : "s"}</span> : null}</div>
      {shown ? (
        <>
          <div className="hm-tiles">
            <div><span className="hm-k">RR</span><b className={shown.rr > 0 ? "up" : shown.rr < 0 ? "down" : ""}>{shown.rr > 0 ? "▲ " : shown.rr < 0 ? "▼ " : ""}{signed(shown.rr)}</b></div>
            <div><span className="hm-k">Record</span><b>{shown.wins}–{shown.losses}</b></div>
            <div><span className="hm-k">K/D</span><b>{shown.kd || "—"}</b></div>
            <div><span className="hm-k">Streak</span><b className={s.streak.kind === "W" ? "up" : s.streak.kind === "L" ? "down" : ""}>{s.streak.kind ? `${s.streak.kind}${s.streak.count}` : "—"}</b></div>
          </div>
          {sessionGames.length ? (
            <div className="hm-sgames" aria-label="Games">
              {sessionGames.map((m, i) => (
                <div key={m.id || i} className={`hm-sgame ${m.result}`}>
                  <i>{m.result}</i>
                  <img src={agentImg(m.agent)} alt="" width={28} height={28} />
                  <span className="hm-sg-map"><b>{m.map}</b><small>{m.agent} · {m.when}</small></span>
                  <span className="hm-sg-score">{m.score}</span>
                  <span className="hm-sg-kd">{m.kda}<small>K/D {kdText(m)}</small></span>
                  <span className={`hm-sg-rr ${m.rr == null ? "" : m.rr > 0 ? "up" : m.rr < 0 ? "down" : ""}`}>{m.rr != null ? `${signed(m.rr)} RR` : "—"}</span>
                </div>
              ))}
            </div>
          ) : <div className="hm-results" aria-label="Results">{(shown.results || []).map((r, i) => <i key={i} className={r}>{r}</i>)}</div>}
        </>
      ) : <p className="hm-empty">No games yet. Your first one shows up here.</p>}
    </section>
  );
}

type RateRow = { name: string; wr: number | null; games: number; kd: number | null };

/** Agents or maps with a win rate and how many games it's from. */
function rateRows(s: Snapshot, kind: "agents" | "maps"): RateRow[] {
  const a = act(s);
  const list: { name: string; winRate: string; games?: number }[] = (kind === "agents" ? (a?.agents?.length ? a.agents : s.agents) : (a?.maps?.length ? a.maps : s.maps)) || [];
  // Older Radian builds sent maps without a game count: count them from your ranked games.
  const by = new Map<string, Match[]>();
  for (const m of rankedGames(s)) { const k = kind === "agents" ? m.agent : m.map; by.set(k, [...(by.get(k) || []), m]); }
  return list.map((x) => ({ name: x.name, wr: pctNum(x.winRate), games: x.games ?? by.get(x.name)?.length ?? 0, kd: formOf(by.get(x.name) || []).kd }));
}

function RateList({ s, kind }: { s: Snapshot; kind: "agents" | "maps" }) {
  const rows = rateRows(s, kind);
  const avg = pctNum(act(s)?.winRate) ?? pctNum(s.stats.winRate);
  const solid = rows.filter((r) => r.games >= LOW_SAMPLE && r.wr != null);
  const best = solid.length >= 2 ? solid.reduce((x, y) => (y.wr! > x.wr! ? y : x)) : null;
  const worst = solid.length >= 2 ? solid.reduce((x, y) => (y.wr! < x.wr! ? y : x)) : null;
  const gap = best && worst ? Math.round(best.wr! - worst.wr!) : 0;
  return (
    <section className="hm-card-sec" aria-label={kind === "agents" ? "Agents" : "Maps"}>
      <div className="hm-head"><h2>{kind === "agents" ? "Agents" : "Maps"}</h2>
        <span>{kind === "maps" && best && worst && gap >= 5 ? `${best.name}: ${gap}% higher win rate than ${worst.name}` : `this act${avg != null ? ` · line = your ${Math.round(avg)}%` : ""}`}</span></div>
      {rows.length ? rows.map((r) => {
        const few = r.games < LOW_SAMPLE;
        const tone = few || r.wr == null || avg == null ? "" : r === best ? "up" : r === worst ? "down" : "";
        return (
          <div key={r.name} className={`hm-rate ${few ? "few" : ""}`} title={few ? `Only ${r.games} games: not enough to judge` : undefined}>
            <span className="hm-rname">
              {kind === "agents"
                ? <span className="hm-rpic"><img src={agentImg(r.name)} alt="" width={36} height={36} /></span>
                : <span className="hm-rpic map"><span aria-hidden>{r.name.slice(0, 3)}</span><Img srcs={[mapBanner(r.name)]} alt="" /></span>}
              <span className="hm-rtext">
                <span className="hm-rtitle">{r.name}{r === best ? <em className="up">Best</em> : r === worst ? <em className="down">Worst</em> : few ? <em>Few games</em> : null}</span>
                <small>{[
                  kind === "agents" ? roleOf(r.name) : "",
                  r.wr != null && r.games ? `${Math.round((r.wr / 100) * r.games)}W ${r.games - Math.round((r.wr / 100) * r.games)}L` : "",
                  r.kd != null ? `K/D ${r.kd.toFixed(2)}` : "",
                ].filter(Boolean).join(" · ")}</small>
              </span>
            </span>
            <span className="hm-track">
              <i className={tone} style={{ width: `${r.wr ?? 0}%` }} />
              {avg != null ? <span className="hm-avg" style={{ left: `${avg}%` }} aria-hidden /> : null}
            </span>
            <b className={tone}>{r.wr != null ? `${Math.round(r.wr)}%` : "—"}</b>
            <span className="hm-n">{r.games ? `${r.games} g` : ""}</span>
          </div>
        );
      }) : <p className="hm-empty">Play a few ranked games to see this.</p>}
    </section>
  );
}

function Home({ s, go, updating }: { s: Snapshot; go: (p: Page) => void; updating?: boolean }) {
  return (
    <div className="page hm">
      <WrappedBanner s={s} />
      <HomeHero s={s} go={go} updating={updating} />
      <LastTen s={s} go={go} />
      <ClimbForecast s={s} />
      <div className="hm-row">
        <WorkOn s={s} />
        <ThisSession s={s} />
      </div>
      <div className="hm-row">
        <RateList s={s} kind="agents" />
        <RateList s={s} kind="maps" />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ matches */

const isDM = (m: Match) => m.mode === "Deathmatch";

function MatchRow({ m, open, closing, onToggle }: { m: Match; open?: boolean; closing?: boolean; onToggle?: () => void }) {
  const { k, d, a } = parseKda(m.kda);
  const kd = kdOf(m);
  const sp = scoreParts(m);
  const round = isRoundMode(m);
  const dm = isDM(m);
  const label = dm ? "Deathmatch" : m.result === "W" ? "Victory" : m.result === "L" ? "Defeat" : "Draw";
  const hs = m.hs ? m.hs : round ? 0 : null;
  return (
    <>
      <button className={`mrow ${dm ? "N" : m.result} ${open ? "open" : ""}`} data-id={m.id} onClick={onToggle} disabled={!onToggle || !m.id}>
        <Img srcs={[mapBanner(m.map)]} className="mrow-art" />
        <div className="mrow-res"><b>{label}</b><span>{dm && sp ? <><em>{sp[0]}</em><i> / {sp[1]}</i></> : sp ? <><em>{sp[0]}</em>–{sp[1]}</> : m.score}</span></div>
        <img className="mrow-agent" src={agentImg(m.agent)} alt={m.agent} title={m.agent} width={46} height={46} />
        <div className="mrow-map"><b>{m.map}</b><span>{m.mode} · {m.day === "Today" ? m.when : `${m.day}, ${m.when}`}</span>
          {m.party && m.party.length ? <span className="mrow-party" title={`Queued with ${m.party.map((x) => x.name).join(", ")}`}><i aria-hidden />with {m.party.map((x) => x.name || "someone").slice(0, 2).join(", ")}{m.party.length > 2 ? ` +${m.party.length - 2}` : ""}</span>
            : m.party ? <span className="mrow-party solo">Solo queue</span> : null}
        </div>
        <div className="mrow-stat"><b>{k}<i> / </i>{d}<i> / </i>{a}</b><span className={toneOf(kd, 1.15, 0.9)}>{kd.toFixed(2)} K/D</span></div>
        <div className="mrow-stat"><b>{round && m.acs ? m.acs : "—"}</b><span>ACS</span>{round && m.acs ? <div className="acs-bar"><i style={{ width: `${Math.min(100, (m.acs / 350) * 100)}%` }} /></div> : null}</div>
        <div className="mrow-stat"><b>{hs != null ? `${hs}%` : "—"}</b><span>Headshot</span></div>
        <div className={`mrow-rr ${(m.rr ?? 0) > 0 ? "up" : (m.rr ?? 0) < 0 ? "down" : ""}`}>
          <span>{m.rr == null || m.rr === 0 ? <span className="muted">—</span> : <>{signed(m.rr)}<small>RR</small></>}</span>
          {m.rankAfter ? <span className="mrow-rank" title={`${m.rankAfter}, ${m.rrAfter ?? 0} RR after this game`}><b style={{ color: rankColor(m.rankAfter) }}>{rankShort(m.rankAfter)}</b> {m.rrAfter ?? 0} RR</span> : null}
        </div>
        <span className="mrow-chev">{m.id ? <svg width="14" height="14" viewBox="0 0 14 14"><path d="M4 5.5 7 8.5l3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}</span>
      </button>
      {m.id && (open || closing) ? <Expand shut={!open}><MatchDetail id={m.id} who={[(m as Match & { account?: string }).account || "", ME]} /></Expand> : null}
    </>
  );
}

/** A list of match rows; clicking one opens its scoreboard underneath. */
function MatchList({ matches }: { matches: Match[] }) {
  const { open, closing, toggle } = useExpand();
  return <div className="mlist">{matches.map((m, i) => <MatchRow key={m.id || i} m={m} open={!!m.id && open === m.id} closing={!!m.id && closing === m.id} onToggle={() => m.id && toggle(m.id)} />)}</div>;
}

/** Riot ID of the signed-in account, set by App. */
let ME = "";
/** Radian Public: no notes, aliases, watchlist or history-with-you. */
let PUBLIC = false;
/** Rivals you keep losing to, by puuid: set by App from the snapshot. */
let NEMESIS: Record<string, PeopleRow> = {};
const isNemesis = (r: PeopleRow) => r.games >= 3 && r.losses >= r.wins + 2;

/**
 * Older saved scoreboards were read without knowing who you are: both teams say "Enemy team" and
 * no round is marked won or lost. Work it out from your name and the kills, plants and defuses.
 */
function normalise(b: Board, who: string[]): Board {
  const ids = who.map((x) => x.toLowerCase()).filter(Boolean);
  const isMe = (p: BoardPlayer) => p.self || ids.includes(`${p.name}#${p.tag}`.toLowerCase());
  let mine = b.teams.findIndex((t) => t.players.some(isMe));
  if (mine < 0) mine = 0;
  const teams = b.teams.map((t) => ({ ...t, players: t.players.map((p) => ({ ...p, self: isMe(p) })) }));
  if (teams.length === 2) {
    teams[mine] = { ...teams[mine], label: "Your team" };
    teams[1 - mine] = { ...teams[1 - mine], label: "Enemy team" };
  }
  let rounds = b.rounds;
  if (teams.length === 2 && rounds.length && rounds.every((r) => r.us == null)) {
    const team = new Map<string, number>();
    teams.forEach((t, i) => t.players.forEach((p) => team.set(p.name, i)));
    // Who attacks in each half: whoever planted in that half.
    const half = (n: number) => (n <= 12 ? 0 : n <= 24 ? 1 : n % 2);
    const attackers: (number | undefined)[] = [undefined, undefined];
    for (const r of rounds) if (r.plant && team.has(r.plant) && attackers[half(r.n)] == null) attackers[half(r.n)] = team.get(r.plant);
    if (attackers[0] == null && attackers[1] != null) attackers[0] = 1 - attackers[1]!;
    if (attackers[1] == null && attackers[0] != null) attackers[1] = 1 - attackers[0]!;
    rounds = rounds.map((r) => {
      let winner: number | undefined;
      const atk = attackers[half(r.n)];
      if (r.end === "Defuse" && team.has(r.defuse)) winner = team.get(r.defuse);
      else if (r.end === "Detonate" && team.has(r.plant)) winner = team.get(r.plant);
      else if (r.end === "Time" && atk != null) winner = 1 - atk;
      else {
        const dead = [0, 0];
        for (const k of r.kills) { const t = team.get(k.victim); if (t != null) dead[t] += 1; }
        const size = [teams[0].players.length, teams[1].players.length];
        if (dead[0] >= size[0] && dead[1] < size[1]) winner = 1;
        else if (dead[1] >= size[1] && dead[0] < size[0]) winner = 0;
      }
      return { ...r, us: winner == null ? null : winner === mine };
    });
  }
  const order = teams.length === 2 && mine === 1 ? [teams[1], teams[0]] : teams;
  return { ...b, teams: order, rounds };
}

/** Grey blocks in the shape of the scoreboard while it loads. */
function DetailSkeleton() {
  return (
    <div className="skel-detail">
      <div className="skel-row"><i className="skel" style={{ width: 32, height: 32, borderRadius: 8 }} /><i className="skel" style={{ width: 90 }} /><i className="skel" style={{ width: 110 }} /></div>
      <div className="skel-row">{Array.from({ length: 22 }, (_, i) => <i key={i} className="skel" style={{ width: 36, height: 38 }} />)}</div>
      {[0, 1].map((t) => (
        <div key={t} className="skel-team">
          <i className="skel" style={{ width: 120, height: 14 }} />
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="skel-row"><i className="skel" style={{ width: 32, height: 32, borderRadius: 8 }} /><i className="skel" style={{ width: 140 }} /><i className="skel grow" /></div>)}
        </div>
      ))}
    </div>
  );
}

function MatchDetail({ id, who }: { id: string; who: string[] }) {
  const [state, setState] = useState<{ board?: Board; msg: string; done: boolean }>({ msg: "Loading scoreboard…", done: false });
  useEffect(() => {
    let alive = true, tries = 0, timer = 0;
    const ask = async () => {
      tries += 1;
      try {
        const r = await matchDetail(id);
        if (!alive) return;
        if (r.board) {
          setState({ board: r.board, msg: "", done: true });
          // Riot's match data has no names; Radian looks them up right after. Ask again while they arrive.
          const unnamed = r.board.teams.some((t) => t.players.some((p) => !p.name || p.name === "?????"));
          if (unnamed && tries < 8) timer = window.setTimeout(ask, 2500);
        }
        else if (r.pending && tries < 60) { setState({ msg: r.message || "Loading scoreboard…", done: false }); timer = window.setTimeout(ask, 900); }
        else setState({ msg: r.message || "Could not load this match.", done: true });
      } catch {
        if (alive) setState({ msg: "Could not load this match.", done: true });
      }
    };
    void ask();
    return () => { alive = false; window.clearTimeout(timer); };
  }, [id]);
  const b = useMemo(() => (state.board ? normalise(state.board, who) : undefined), [state.board, who.join("|")]);
  const { snap } = useSnap();
  const marks = useMemo(() => boardMarks(snap), [snap]);
  const [act, setAct] = useState("");
  useArt();
  if (!b && !state.done) return <div className="detail" aria-busy="true" aria-label={state.msg}><DetailSkeleton /></div>;
  if (!b) return <div className="detail"><div className="detail-msg">{state.msg}</div></div>;
  const all = b.teams.flatMap((t) => t.players);
  const bestAcs = Math.max(...all.map((p) => p.acs ?? 0));
  const twoTeams = b.teams.length === 2;
  return (
    <div className="detail">
      <YourGame b={b} />
      {b.rounds.length > 1 ? <Rounds b={b} /> : null}
      {b.teams.map((t, i) => (
        <div key={i} className={`dteam ${twoTeams ? (i === 0 ? "ally" : "enemy") : ""}`}>
          <div className="dhead">
            <span className="dteam-name">{t.label}{t.rounds != null && twoTeams ? <b className={t.won ? "up" : t.won === false ? "down" : ""}>{t.rounds}</b> : null}</span>
            <span className="dcols"><span>ACS</span><span>K</span><span>D</span><span>A</span><span>+/−</span><span>K/D</span><span>ADR</span><span>HS</span><span>KAST</span><span>FK</span><span>FD</span><span>Multi</span></span>
          </div>
          {t.players.map((p) => {
            const k = `${p.name}#${p.tag}`;
            const mark = marks.get(k.toLowerCase());
            return (
              <Fragment key={k}>
                <BoardRow p={p} best={p.acs != null && p.acs === bestAcs} mark={mark} open={act === k} onToggle={p.self || !p.tag || PUBLIC ? undefined : () => setAct(act === k ? "" : k)} />
                {act === k ? <div className="dacts"><RowActions p={boardPlayer(p, mark)} board /></div> : null}
              </Fragment>
            );
          })}
        </div>
      ))}
      {b.partial ? <div className="detail-msg">Only your row is saved for this game{b.note ? ` (${b.note})` : ""}.</div> : null}
    </div>
  );
}

type BoardMark = { flags: { f: string; mine: boolean }[]; note: string; priv: string; alias: string };
/** Your flags, notes and alias, plus community flags, keyed by name#tag (lower case). */
function boardMarks(snap: Snapshot | null) {
  const out = new Map<string, BoardMark>();
  const get = (w: Watch) => {
    const k = riotId(w).toLowerCase();
    if (!out.has(k)) out.set(k, { flags: [], note: "", priv: "", alias: "" });
    return out.get(k)!;
  };
  for (const w of snap?.watch || []) {
    if (!w.name || !w.tag) continue;
    const m = get(w);
    for (const f of flagsOf(w)) if (!m.flags.some((x) => x.f === f)) m.flags.push({ f, mine: true });
    m.note = w.note || ""; m.priv = w.privateNote || ""; m.alias = w.alias || "";
  }
  for (const w of snap?.community || []) {
    if (!w.name || !w.tag) continue;
    const m = get(w);
    for (const f of flagsOf(w)) if (!m.flags.some((x) => x.f === f)) m.flags.push({ f, mine: false });
  }
  return out;
}

function BoardMarks({ m }: { m?: BoardMark }) {
  if (!m || (!m.flags.length && !m.note && !m.priv && !m.alias)) return null;
  return (
    <span className="dmarks">
      {m.alias ? <span className="dm-alias">{m.alias}</span> : null}
      {m.flags.map(({ f, mine }) => (
        <Tip key={f} text={mine ? `You flagged them as ${FLAG_LABEL[f] || f}.` : `Flagged as ${FLAG_LABEL[f] || f} on the community watchlist.`}>
          <span className={`dm-flag ${f === "Cheater" ? "bad" : "warn"}`} tabIndex={0}>{FLAG_LABEL[f] || f}</span>
        </Tip>
      ))}
      {m.note ? <Tip wide text={<span><b>Note with your flag</b><br />{m.note}</span>}><span className="dm-note" tabIndex={0}><em>Note:</em> {m.note}</span></Tip> : null}
      {m.priv ? <Tip wide text={<span><b>Private note</b><br />{m.priv}</span>}><span className="dm-note" tabIndex={0}><em>Private note:</em> {m.priv}</span></Tip> : null}
    </span>
  );
}

/** How you did in this game, next to everyone else in it. */
function YourGame({ b }: { b: Board }) {
  const all = b.teams.flatMap((t) => t.players);
  const me = all.find((p) => p.self);
  if (!me || all.length < 4) return null;
  const myTeam = b.teams.find((t) => t.players.includes(me))?.players || [];
  const byAcs = [...all].filter((p) => p.acs != null).sort((x, y) => (y.acs || 0) - (x.acs || 0));
  const place = byAcs.indexOf(me) + 1;
  const teamTop = [...myTeam].sort((x, y) => (y.acs || 0) - (x.acs || 0))[0] === me;
  const best = b.rounds.map((r) => ({ n: r.n, k: r.kills.filter((k) => k.killer === me.name).length })).sort((x, y) => y.k - x.k)[0];
  const multi = [5, 4, 3].map((n) => [n, me.mk?.[String(n)] || 0] as const).filter(([, c]) => c > 0);
  const chips: { t: string; c?: string; tip: string }[] = [];
  if (place === 1) chips.push({ t: "Match MVP", c: "gold", tip: "Highest ACS in the lobby." });
  else if (teamTop && me.acs != null) chips.push({ t: "Team MVP", c: "silver", tip: "Highest ACS on your team." });
  if (place > 0) chips.push({ t: `#${place} of ${byAcs.length} by ACS`, tip: `${me.acs} ACS. Lobby best was ${byAcs[0]?.acs}.` });
  if (me.fb) chips.push({ t: `${me.fb} first blood${me.fb === 1 ? "" : "s"}`, tip: `First kill of the round ${me.fb} time${me.fb === 1 ? "" : "s"}${me.fd ? `, died first ${me.fd} time${me.fd === 1 ? "" : "s"}` : ""}.` });
  for (const [n, c] of multi) chips.push({ t: `${c > 1 ? `${c}× ` : ""}${n === 5 ? "Ace" : `${n}K`}`, c: n === 5 ? "gold" : "", tip: `${n} kills in one round${c > 1 ? `, ${c} times` : ""}.` });
  if (best && best.k >= 2) chips.push({ t: `Best round: ${best.k} kills in round ${best.n}`, tip: "Click that round below to see it." });
  if (!chips.length) return null;
  return (
    <div className="yg">
      <img src={agentImg(me.agent)} alt="" width={30} height={30} />
      <span className="yg-k"><b>{me.k}</b>/<b>{me.d}</b>/<b>{me.a}</b></span>
      {chips.map((c) => <Tip key={c.t} text={c.tip}><span className={`yg-chip ${c.c || ""}`} tabIndex={0}>{c.t}</span></Tip>)}
    </div>
  );
}

/** A scoreboard row as a player, so the watchlist, note and alias tools work after the game. */
function boardPlayer(p: BoardPlayer, m?: BoardMark): Player {
  return { name: p.name, tag: p.tag, id: p.puuid || "", agent: p.agent, alias: m?.alias || "", note: m?.note || "", privateNote: m?.priv || "" } as unknown as Player;
}

function BoardRow({ p, best, mark, open, onToggle }: { p: BoardPlayer; best: boolean; mark?: BoardMark; open: boolean; onToggle?: () => void }) {
  const pm = p.k - p.d;
  const multi = [5, 4, 3].map((n) => [n, p.mk?.[String(n)] || 0] as const).filter(([, c]) => c > 0);
  return (
    <div className={`drow ${p.self ? "self" : ""} ${mark && (mark.flags.length || mark.note || mark.priv || mark.alias) ? "marked" : ""} ${onToggle ? "can-act" : ""} ${open ? "open" : ""}`}
      onClick={onToggle} title={onToggle ? "Click to flag them, add a note or an alias" : undefined}>
      <img src={agentImg(p.agent)} alt={p.agent} title={p.agent} width={34} height={34} />
      <span className="dwho-cell">
        <span className="dwho-line">
          <button className="dwho" onClick={(e) => { e.stopPropagation(); openProfile("tracker", p.name, p.tag); }} title="Open on Tracker.gg">
            <span className="dwho-id"><b>{p.name}</b>{p.tag ? <span>#{p.tag}</span> : null}</span>
          </button>
          {p.name && p.tag ? <CopyBoxes text={`${p.name}#${p.tag}`} /> : null}
          {onToggle ? <span className={`dact-hint ${open ? "on" : ""}`} aria-hidden>{open ? "Close" : "Flag · note · alias"}</span> : null}
          <small style={{ color: rankColor(p.rank) }}>{p.rank ? rankShort(p.rank) : ""}</small>
        </span>
        <BoardMarks m={mark} />
      </span>
      <span className="dcols">
        <b className={best ? "best" : ""}>{p.acs ?? "—"}</b>
        <b>{p.k}</b><b className="dim">{p.d}</b><b className="dim">{p.a}</b>
        <b className={pm > 0 ? "up" : pm < 0 ? "down" : ""}>{pm > 0 ? `+${pm}` : pm}</b>
        <b className={toneOf(p.kd, 1.15, 0.9)}>{p.kd != null ? p.kd.toFixed(2) : "—"}</b>
        <b>{p.adr ?? "—"}</b>
        <b>{p.hs != null ? `${Math.round(p.hs)}%` : "—"}</b>
        <b>{p.kast != null ? `${Math.round(p.kast)}%` : "—"}</b>
        <b>{p.fb ?? "—"}</b><b className="dim">{p.fd ?? "—"}</b>
        <b className="mk">{multi.length ? multi.map(([n, c]) => <i key={n} className={`k${n}`}>{c > 1 ? `${c}×` : ""}{n}K</i>) : <span className="dim">—</span>}</b>
      </span>
    </div>
  );
}

const ROUND_END: Record<string, { glyph: string; text: string }> = {
  Elim: { glyph: "✕", text: "Eliminated" }, Defuse: { glyph: "◆", text: "Spike defused" }, Detonate: { glyph: "✹", text: "Spike detonated" },
  Time: { glyph: "◷", text: "Time ran out" }, Surrender: { glyph: "⚑", text: "Surrendered" },
};
const clock = (ms?: number | null) => { const t = Math.max(0, Math.round((ms || 0) / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };

/** Every round as a tile; click one for what happened in it. */
function Rounds({ b }: { b: Board }) {
  const rounds = b.rounds;
  const [sel, setSel] = useState<number | null>(null);
  const two = b.teams.length === 2;
  const me = b.teams.flatMap((t) => t.players).find((p) => p.self)?.name || "";
  const score: [number, number][] = [];
  let us = 0, them = 0;
  for (const r of rounds) { if (r.us === true) us += 1; else if (r.us === false) them += 1; score.push([us, them]); }
  const mine = (r: Board["rounds"][number]) => (me ? r.kills.filter((k) => k.killer === me).length : 0);
  const pick = sel != null ? rounds.find((r) => r.n === sel) : undefined;
  return (
    <div className="rov">
      <div className="rov-head">
        <span>Rounds</span>
        <span className="rov-legend">{Object.entries(ROUND_END).slice(0, 4).map(([k, v]) => <span key={k}><i>{v.glyph}</i>{v.text}</span>)}{me ? <span><em className="pip" />Your kills</span> : null}</span>
      </div>
      <div className="rounds" role="tablist" aria-label="Rounds">
        {rounds.map((r, i) => {
          const k = mine(r);
          const sc = score[i];
          return (
            <Fragment key={r.n}>
              {i === 12 ? <span className="half" title={`Sides swap · ${score[11]?.[0] ?? 0}–${score[11]?.[1] ?? 0} at half time`}><b>{score[11]?.[0] ?? 0}–{score[11]?.[1] ?? 0}</b></span> : null}
              {i === 24 ? <span className="half ot">OT</span> : null}
              <button type="button" role="tab" aria-selected={sel === r.n} className={`rd ${r.us ? "w" : r.us === false ? "l" : ""} ${sel === r.n ? "sel" : ""}`}
                title={`Round ${r.n}: ${r.us ? "won" : r.us === false ? "lost" : "—"}${r.end ? ` · ${ROUND_END[r.end]?.text || r.end}` : ""} · ${sc[0]}–${sc[1]}`}
                onClick={() => setSel(sel === r.n ? null : r.n)}>
                <i>{ROUND_END[r.end]?.glyph || ""}</i><small>{r.n}</small>
                <span className="pips" aria-label={k ? `You got ${k} kill${k === 1 ? "" : "s"}` : undefined}>{Array.from({ length: Math.min(k, 5) }, (_, j) => <em key={j} className="pip" />)}</span>
              </button>
            </Fragment>
          );
        })}
      </div>
      {pick ? <RoundTimeline r={pick} b={b} score={score[rounds.indexOf(pick)]} two={two} onClose={() => setSel(null)} /> : <span className="rov-hint">Click a round to see who killed who.</span>}
    </div>
  );
}

function RoundTimeline({ r, b, score, two, onClose }: { r: Board["rounds"][number]; b: Board; score: [number, number]; two: boolean; onClose: () => void }) {
  const who = new Map<string, { p: BoardPlayer; side: "ally" | "enemy" | "" }>();
  b.teams.forEach((t, i) => t.players.forEach((p) => who.set(p.name, { p, side: two ? (i === 0 ? "ally" : "enemy") : "" })));
  const person = (name: string, dead = false) => {
    const w = who.get(name);
    return (
      <span className={`tl-p ${w?.side || ""} ${w?.p.self ? "me" : ""} ${dead ? "dead" : ""}`}>
        {w?.p.agent ? <img src={agentImg(w.p.agent)} alt="" width={22} height={22} /> : null}
        <b>{name}</b>
      </span>
    );
  };
  type Ev = { t: number; el: ReactNode; key: string };
  const evs: Ev[] = r.kills.map((k, i) => {
    const w = killWeapon(k.weapon);
    return {
      t: k.t, key: `k${i}`,
      el: (
        <>
          {person(k.killer)}
          <span className={`tl-gun ${w.ability ? "ability" : ""}`} title={w.name}>
            {w.icon ? <Img srcs={[w.icon]} alt="" /> : null}<small>{w.name}</small>
          </span>
          <span className="tl-v">{person(k.victim, true)}{i === 0 ? <em className="tl-tag">First blood</em> : null}</span>
        </>
      ),
    };
  });
  if (r.plant) evs.push({ t: r.plant_at ?? Number.MAX_SAFE_INTEGER - 1, key: "plant", el: <span className="tl-spike"><i>◆</i>Spike planted{r.site ? ` on ${r.site}` : ""} by {person(r.plant)}</span> });
  if (r.defuse) evs.push({ t: r.defuse_at ?? Number.MAX_SAFE_INTEGER, key: "defuse", el: <span className="tl-spike def"><i>◆</i>Spike defused by {person(r.defuse)}</span> });
  evs.sort((x, y) => x.t - y.t);
  const timed = evs.some((e) => e.t > 0 && e.t < Number.MAX_SAFE_INTEGER - 1);
  return (
    <div className={`tl ${r.us ? "w" : r.us === false ? "l" : ""}`}>
      <div className="tl-head">
        <b>Round {r.n}</b>
        <span className="tl-res">{r.us ? "Won" : r.us === false ? "Lost" : ""}</span>
        <span>{ROUND_END[r.end]?.text || r.end}</span>
        <span className="tl-score">{score[0]}–{score[1]}</span>
        <button type="button" className="tl-close" onClick={onClose} aria-label="Close round">×</button>
      </div>
      {evs.length ? (
        <ol className={timed ? "" : "untimed"}>
          {evs.map((e) => <li key={e.key}>{timed ? <time>{e.t < Number.MAX_SAFE_INTEGER - 1 ? clock(e.t) : ""}</time> : null}{e.el}</li>)}
          {r.end === "Detonate" ? <li>{timed ? <time /> : null}<span className="tl-spike boom"><i>✹</i>Spike detonated</span></li> : null}
          {r.end === "Time" ? <li>{timed ? <time /> : null}<span className="tl-spike">Time ran out</span></li> : null}
        </ol>
      ) : <span className="rov-hint">No kill details were saved for this round.</span>}
    </div>
  );
}

const FILTERS = ["All", "Competitive", "Unrated", "Swiftplay", "Other"] as const;
type Filter = (typeof FILTERS)[number];
const MAIN_MODES = ["Competitive", "Unrated", "Swiftplay"];

type Tally = { w: number; l: number; n: number };
const tallyOf = (ms: Match[]): Tally => ({ w: ms.filter((m) => m.result === "W").length, l: ms.filter((m) => m.result === "L").length, n: ms.length });
const wrOf = (t: Tally) => (t.w + t.l ? Math.round((t.w / (t.w + t.l)) * 100) : null);
function statsOf(ms: Match[]) {
  const kills = ms.reduce((n, m) => n + parseKda(m.kda).k, 0), deaths = ms.reduce((n, m) => n + parseKda(m.kda).d, 0);
  const r = ms.filter((m) => isRoundMode(m) && m.acs);
  const h = ms.filter((m) => m.hs > 0);
  return {
    kd: deaths ? kills / deaths : null,
    acs: r.length ? r.reduce((n, m) => n + (m.acs || 0), 0) / r.length : null,
    hs: h.length ? h.reduce((n, m) => n + m.hs, 0) / h.length : null,
  };
}
/** Best of a group (map or agent): highest win rate with at least 3 decided games. */
function bestBy(ms: Match[], key: (m: Match) => string) {
  const g = new Map<string, Match[]>();
  for (const m of ms) { const k = key(m); if (k && k !== "—") g.set(k, [...(g.get(k) || []), m]); }
  const rows = [...g.entries()].map(([k, list]) => ({ k, t: tallyOf(list) })).filter((r) => r.t.w + r.t.l >= 3);
  rows.sort((x, y) => (wrOf(y.t)! - wrOf(x.t)!) || (y.t.n - x.t.n));
  const most = [...g.entries()].map(([k, list]) => ({ k, t: tallyOf(list) })).sort((x, y) => y.t.n - x.t.n)[0];
  return { best: rows[0], most };
}

/** Running RR over the shown games, oldest to newest, with a hover readout. */
function RrChart({ games }: { games: Match[] }) {
  const pts = useMemo(() => {
    const chron = [...games].reverse().filter((m) => m.rr != null && m.mode === "Competitive");
    let sum = 0;
    return chron.map((m) => { sum += m.rr || 0; return { m, sum }; });
  }, [games]);
  const [hi, setHi] = useState<number | null>(null);
  if (pts.length < 2) return <div className="rrc empty">RR shows here after a few competitive games.</div>;
  const W = 600, H = 150, pad = 8;
  const vals = [0, ...pts.map((p) => p.sum)];
  const lo = Math.min(...vals), top = Math.max(...vals), span = top - lo || 1;
  const x = (i: number) => pad + (i / (pts.length - 1)) * (W - pad * 2);
  const y = (v: number) => pad + (1 - (v - lo) / span) * (H - pad * 2);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.sum).toFixed(1)}`).join(" ");
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${y(lo)} L${x(0).toFixed(1)},${y(lo)} Z`;
  const net = pts[pts.length - 1].sum;
  const p = hi != null ? pts[hi] : null;
  const latest = [...pts].reverse().find((q) => q.m.rankAfter)?.m;
  const multi = new Set(pts.map((q) => q.m.accountId || "")).size > 1;
  const move = (e: RPointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width * W - pad) / (W - pad * 2) * (pts.length - 1));
    setHi(Math.max(0, Math.min(pts.length - 1, i)));
  };
  return (
    <div className="rrc">
      <div className="rrc-head">
        <span>RR over {pts.length} competitive games</span>
        <span className="rrc-now">
          {latest ? <span className="rrc-rank" title={multi ? `After your latest game, on ${latest.account || "that account"}` : "After your latest game"}><Emblem name={latest.rankAfter || ""} size={26} /><span><b style={{ color: rankColor(latest.rankAfter || "") }}>{latest.rankAfter}</b><small>{latest.rrAfter ?? 0} RR now</small></span></span> : null}
          <span className="rrc-net"><b className={net > 0 ? "up" : net < 0 ? "down" : ""}>{signed(net)} RR</b><small>gained here</small></span>
        </span>
      </div>
      <div className="rrc-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onPointerMove={move} onPointerLeave={() => setHi(null)} role="img" aria-label={`Running RR, ${signed(net)} overall`}>
          <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} className="zero" />
          <path d={area} className={`area ${net >= 0 ? "up" : "down"}`} />
          <path d={line} className={`ln ${net >= 0 ? "up" : "down"}`} vectorEffect="non-scaling-stroke" />
          {p ? <line x1={x(hi!)} x2={x(hi!)} y1={pad} y2={H - pad} className="cross" vectorEffect="non-scaling-stroke" /> : null}
        </svg>
        {p ? <span className="rrc-dot" style={{ left: `${(x(hi!) / W) * 100}%`, top: `${(y(p.sum) / H) * 100}%` }} /> : null}
        {p ? (
          <span className={`rrc-tip ${hi! > pts.length / 2 ? "left" : ""}`} style={{ left: `${(x(hi!) / W) * 100}%` }}>
            <b>{p.m.map}</b> <span className={p.m.result === "W" ? "up" : p.m.result === "L" ? "down" : ""}>{p.m.score}</span>
            <span>{p.m.day}, {p.m.when}</span>
            <span><b className={(p.m.rr || 0) > 0 ? "up" : (p.m.rr || 0) < 0 ? "down" : ""}>{signed(p.m.rr || 0)}</b> · running {signed(p.sum)}</span>
            {p.m.rankAfter ? <span>After: <b style={{ color: rankColor(p.m.rankAfter) }}>{p.m.rankAfter}</b> · {p.m.rrAfter ?? 0} RR</span> : null}
            {multi && p.m.account ? <span>On {p.m.account}</span> : null}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function MatchesHero({ games, oneMap = false, oneAgent = false }: { games: Match[]; oneMap?: boolean; oneAgent?: boolean }) {
  const scored = games.filter((m) => !isDM(m));
  const t = tallyOf(scored);
  const wr = wrOf(t);
  const st = statsOf(games);
  const recent = statsOf(games.slice(0, 10)), before = statsOf(games.slice(10));
  // Streak from the newest game back.
  let streak = 0; const s0 = scored[0]?.result;
  for (const m of scored) { if (m.result === s0 && (s0 === "W" || s0 === "L")) streak++; else break; }
  const form = scored.slice(0, 20).reverse();
  const maps = bestBy(scored, (m) => m.map), agents = bestBy(scored, (m) => m.agent);
  const known = scored.filter((m) => Array.isArray(m.party));
  const party = tallyOf(known.filter((m) => m.party!.length)), solo = tallyOf(known.filter((m) => !m.party!.length));
  const delta = (now: number | null, then: number | null, dp: number, unit = "") => {
    if (now == null || then == null || games.length < 15) return null;
    const d = now - then;
    if (Math.abs(d) < (dp ? 0.01 : 1)) return <em className="flat">same as before</em>;
    return <em className={d > 0 ? "up" : "down"}>{d > 0 ? "▲" : "▼"} {Math.abs(d).toFixed(dp)}{unit} last 10</em>;
  };
  return (
    <div className="mh">
      <div className="mh-main">
        <div className="mh-rec">
          <span className="mh-big"><em className="up">{t.w}</em><i>–</i><em className="down">{t.l}</em></span>
          <span className="mh-sub"><b className={toneOf(wr, 55, 45)}>{wr != null ? `${wr}%` : "—"}</b> win rate over {games.length} game{games.length === 1 ? "" : "s"}</span>
          {streak >= 2 ? <span className={`mh-streak ${s0 === "W" ? "up" : "down"}`}>{streak} {s0 === "W" ? "wins" : "losses"} in a row</span> : null}
        </div>
        {form.length ? (
          <div className="mh-form" aria-label="Last results, oldest to newest">
            {form.map((m, i) => <Tip key={m.id || i} text={`${m.map} · ${m.score} · ${m.day}, ${m.when}`}><i className={m.result} /></Tip>)}
            <span>Last {form.length}, newest on the right</span>
          </div>
        ) : null}
        <div className="mh-stats">
          <span><b className={toneOf(st.kd, 1.1, 0.9)}>{st.kd != null ? st.kd.toFixed(2) : "—"}</b><small>K/D</small>{delta(recent.kd, before.kd, 2)}</span>
          <span><b>{st.acs != null ? Math.round(st.acs) : "—"}</b><small>ACS</small>{delta(recent.acs, before.acs, 0)}</span>
          <span><b>{st.hs != null ? `${Math.round(st.hs)}%` : "—"}</b><small>Headshot</small>{delta(recent.hs, before.hs, 0, "%")}</span>
        </div>
      </div>
      <RrChart games={games} />
      <div className="mh-facts">
        {maps.best && !oneMap ? <span className="mh-fact"><Img srcs={[mapBanner(maps.best.k)]} className="mh-fact-art" /><small>Best map</small><b>{maps.best.k}</b><em>{wrOf(maps.best.t)}% · {maps.best.t.w}–{maps.best.t.l}</em></span> : null}
        {agents.best && !oneAgent ? <span className="mh-fact"><img src={agentImg(agents.best.k)} alt="" width={34} height={34} /><small>Best agent</small><b>{agents.best.k}</b><em>{wrOf(agents.best.t)}% · {agents.best.t.w}–{agents.best.t.l}</em></span> : null}
        {maps.most && !oneMap ? <span className="mh-fact"><Img srcs={[mapBanner(maps.most.k)]} className="mh-fact-art" /><small>Most played</small><b>{maps.most.k}</b><em>{maps.most.t.n} games · {wrOf(maps.most.t) ?? "—"}%</em></span> : null}
        {party.n && solo.n ? <span className="mh-fact noimg"><small>Party vs solo</small><b><span className={toneOf(wrOf(party), 55, 45)}>{wrOf(party)}%</span> <i>vs</i> <span className={toneOf(wrOf(solo), 55, 45)}>{wrOf(solo)}%</span></b><em>{party.w}–{party.l} with a party · {solo.w}–{solo.l} solo</em></span> : null}
      </div>
    </div>
  );
}

function Matches({ s }: { s: Snapshot }) {
  const [f, setF] = useState<Filter>("All");
  const [map, setMap] = useState("");
  const [agent, setAgent] = useState("");
  const [res, setRes] = useState<"" | "W" | "L">("");
  const all = myMatches(s);
  const count = (x: Filter) => x === "All" ? all.length : x === "Other" ? all.filter((m) => !MAIN_MODES.includes(m.mode)).length : all.filter((m) => m.mode === x).length;
  const byMode = all.filter((m) => f === "All" || (f === "Other" ? !MAIN_MODES.includes(m.mode) : m.mode === f));
  const maps = [...new Set(byMode.map((m) => m.map).filter(Boolean))].sort();
  const agents = [...new Set(byMode.map((m) => m.agent).filter((a) => a && a !== "—"))].sort();
  const games = byMode.filter((m) => (!map || m.map === map) && (!agent || m.agent === agent) && (!res || m.result === res));
  const narrowed = !!(map || agent || res);
  const [view, setView] = useState<"games" | "insights">("games");
  return (
    <div className="page">
      <div className="mfilters">
        <div className="mview" role="group" aria-label="Matches view">
          <button type="button" className={view === "games" ? "on" : ""} aria-pressed={view === "games"} onClick={() => setView("games")}>Games</button>
          <button type="button" className={view === "insights" ? "on" : ""} aria-pressed={view === "insights"} onClick={() => setView("insights")}>Insights</button>
        </div>
        <div className="filters">{FILTERS.filter((x) => x === "All" || count(x) > 0).map((x) => <button key={x} className={f === x ? "on" : ""} onClick={() => setF(x)}>{x}<span>{count(x)}</span></button>)}</div>
        <div className="mpick">
          <label className={map ? "on" : ""}><span>Map</span><select value={map} onChange={(e) => setMap(e.target.value)}><option value="">Any</option>{maps.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className={agent ? "on" : ""}><span>Agent</span><select value={agent} onChange={(e) => setAgent(e.target.value)}><option value="">Any</option>{agents.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className={res ? "on" : ""}><span>Result</span><select value={res} onChange={(e) => setRes(e.target.value as "" | "W" | "L")}><option value="">Any</option><option value="W">Wins</option><option value="L">Losses</option></select></label>
          {narrowed ? <button type="button" className="mclear" onClick={() => { setMap(""); setAgent(""); setRes(""); }}>Clear</button> : null}
        </div>
      </div>
      {view === "insights" ? <PlayInsights games={games} /> : null}
      {view === "games" && games.length ? <MatchesHero games={games} oneMap={!!map} oneAgent={!!agent} /> : null}
      {view === "games" && games.length ? byDay(games).map((d) => {
        const ds = statsOf(d.games);
        return (
          <div key={d.day} className="card flush day">
            <div className="day-head">
              <b>{d.day}</b>
              <span className="day-rec"><em className="up">{d.wins}W</em> <em className="down">{d.losses}L</em></span>
              <span className="day-form" aria-hidden>{[...d.games].reverse().map((m, i) => <i key={i} className={isDM(m) ? "N" : m.result} />)}</span>
              {ds.kd != null ? <span className="muted">{ds.kd.toFixed(2)} K/D</span> : null}
              {(() => { const e = d.games.find((m) => m.rankAfter); return e ? <span className="day-end" title="Your rank after the day's last competitive game">Ended <b style={{ color: rankColor(e.rankAfter || "") }}>{rankShort(e.rankAfter || "")}</b> {e.rrAfter ?? 0} RR</span> : null; })()}
              {d.rr ? <span className={`day-rr ${d.rr >= 0 ? "up" : "down"}`}>{signed(d.rr)} RR</span> : null}
            </div>
            <MatchList matches={d.games} />
          </div>
        );
      }) : view === "games" ? <div className="card muted pad">{narrowed ? "No games match those filters." : "No games in this mode yet."}</div> : null}
    </div>
  );
}

/* --------------------------------------------------------------- live */

const PARTY_COLORS = ["#8f9bff", "#e48cff", "#ffc35c"];

function orderByParty(players: Player[]) {
  const groups = new Map<number, Player[]>();
  const order: Player[] = [];
  for (const p of players) {
    const k = p.partyIndex || 0;
    if (!k) { order.push(p); continue; }
    if (!groups.has(k)) { groups.set(k, []); order.push(p); }
    groups.get(k)!.push(p);
  }
  const out: Player[] = [];
  for (const p of order) {
    const k = p.partyIndex || 0;
    if (!k) out.push(p);
    else if (groups.get(k)![0] === p) out.push(...groups.get(k)!);
  }
  return out;
}

function avg(ps: Player[], key: "kd" | "hs" | "wr" | "level") {
  const v = ps.map((p) => p[key]).filter((x): x is number => typeof x === "number");
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}
function avgRank(ps: Player[]) {
  const v = ps.map((p) => rankValue(p.rank)).filter((x) => x >= 0);
  return v.length ? rankFromValue(Math.round(v.reduce((a, b) => a + b, 0) / v.length)) : "";
}

type Tops = { kd: number; hs: number; wr: number };

function TeamTable({ side, title, players, everyone, tops, pregame }: { side: "ally" | "enemy"; title: string; players: Player[]; everyone: Player[]; tops: Tops; pregame?: boolean }) {
  const { open, closing, toggle } = useExpand();
  const hl = useLinkHl();
  const rows = orderByParty(players);
  const ar = avgRank(players);
  return (
    <div className={`team ${side}`}>
      <div className="team-head">
        <span className="team-title">{title}</span>
        {ar ? <span className="team-chip"><Emblem name={ar} size={20} />{rankShort(ar)}</span> : null}
        <span className="team-chip">K/D <b>{avg(players, "kd")?.toFixed(2) ?? "—"}</b></span>
        <span className="team-chip">HS <b>{avg(players, "hs") != null ? `${Math.round(avg(players, "hs")!)}%` : "—"}</b></span>
        <span className="team-chip">Win <b>{avg(players, "wr") != null ? `${Math.round(avg(players, "wr")!)}%` : "—"}</b></span>
        {pregame ? <span className="team-chip">{players.filter(isLocked).length}/{players.length} locked{players.some(isHovering) ? <i className="hov-n"> · {players.filter(isHovering).length} hovering</i> : null}</span> : null}
      </div>
      <div className="trow thead">
        <span /><span>Player</span><span>Rank</span><span className="tpeak">Peak</span><span className="n tlvl">Lvl</span><span className="n">K/D</span><span className="n">HS</span><span className="n">Win</span><span>{PUBLIC ? "" : "Notes"}</span>
      </div>
      {rows.map((p, i) => {
        const key = p.id || riotId(p);
        const k = p.partyIndex || 0;
        const color = k ? PARTY_COLORS[(k - 1) % 3] : "";
        const first = k > 0 && rows[i - 1]?.partyIndex !== k;
        const last = k > 0 && rows[i + 1]?.partyIndex !== k;
        const size = k ? rows.filter((r) => r.partyIndex === k).length : 0;
        const mine = k > 0 && rows.some((r) => r.self && r.partyIndex === k);
        const loading = p.statsLoaded === false;
        // Unranked with nothing to show: say so instead of empty or forever-loading bars.
        const noGames = noRankedGames(p);
        return (
          <Fragment key={key}>
            <div className={`trow ${p.self ? "self" : ""} ${open === key ? "open" : ""} ${k ? "in-party" : ""} ${first ? "p-first" : ""} ${last ? "p-last" : ""} ${hl && p.id && hl.includes(p.id) ? "wt-hl" : ""}`} style={k ? { ["--pc" as string]: color } : undefined} onClick={PUBLIC && !p.wintrade?.detail ? undefined : () => toggle(key)}>
              <span className={`tagent ${pregame && isHovering(p) ? "hovering" : ""} ${pregame && isLocked(p) ? "locked" : ""}`}>{hasAgent(p) ? <img src={agentImg(p.agent)} alt={p.agent} title={pregame && isHovering(p) ? `Hovering ${p.agent}, not locked` : p.agent} width={42} height={42} /> : <span className="picking">?</span>}{pregame && isLocked(p) ? <i className="lock-badge" aria-hidden>✓</i> : null}</span>
              <span className="tplayer">
                <b>{p.name}</b><span className="tname-end">{p.tag ? <span className="ttag">#{p.tag}</span> : null}{p.alias ? <i className="alias" title="Your alias for this player"><svg width="10" height="10" viewBox="0 0 12 12" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"><path d="M1.5 1.5h4.2l4.8 4.8-4.2 4.2-4.8-4.8z" /><circle cx="4" cy="4" r=".9" fill="currentColor" stroke="none" /></svg>{p.alias}</i> : null}{p.name && p.tag ? <CopyName text={riotId(p)} /> : null}</span>
                <span className="tsub">
                  {pregame
                    ? isLocked(p) ? <em className="st lock">✓ {p.agent}<span>locked</span></em>
                      : isHovering(p) ? <em className="st hover">{p.agent}<span>hovering</span></em>
                      : <em className="st pick">Picking…</em>
                    : hasAgent(p) ? <em className="st">{p.agent}<span>{roleOf(p.agent)}</span></em> : null}
                  {k ? <em className="ptag">{mine ? "Your party" : `Party of ${size}`}</em> : null}
                </span>
              </span>
              <span className={`trank ${isUnranked(p) ? "unr" : ""}`}><Emblem name={isUnranked(p) ? "" : p.rank} size={32} /><span><b style={{ color: isUnranked(p) ? undefined : rankColor(p.rank) }}>{isUnranked(p) ? "Unranked" : rankFull(p.rank)}</b><small>{isUnranked(p) ? "No rank this act" : `${p.rr} RR`}{p.rrDelta != null ? <em className={p.rrDelta >= 0 ? "up" : "down"}> {signed(p.rrDelta)}</em> : null}{p.leaderboard ? ` · #${p.leaderboard}` : ""}</small></span></span>
              <span className="tpeak">{rankValue(p.peak || "") >= 0 ? <Emblem name={p.peak!} size={22} /> : <i className="tpeak-none" aria-hidden />}<span><b style={{ color: rankColor(p.peak || "") }}>{rankValue(p.peak || "") >= 0 ? rankShort(p.peak!) : "—"}</b><small>{rankValue(p.peak || "") >= 0 ? p.peakWhen || "" : ""}</small></span></span>
              <span className="n tlvl">{p.levelHidden ? "?" : p.level ?? "—"}</span>
              {noGames ? <span className="tnogames"><i aria-hidden />No recent ranked games</span> : loading ? (
                <span className="tloading"><span>Loading stats…</span><span className="tbar"><i className="loading" /></span></span>
              ) : (
                <>
                  <Stat v={p.kd} text={p.kd?.toFixed(2)} max={2} top={p.kd != null && p.kd === tops.kd} tone={toneOf(p.kd, 1.15, 0.9)} loading={loading} />
                  <Stat v={p.hs} text={p.hs != null ? `${Math.round(p.hs)}%` : undefined} max={40} top={p.hs != null && p.hs === tops.hs} tone={toneOf(p.hs, 26, 16)} loading={loading} />
                  <span className="tstat-wrap">
                    <Stat v={p.wr} text={p.wr != null ? `${Math.round(p.wr)}%` : undefined} max={100} top={p.wr != null && (p.games || 0) >= 20 && p.wr === tops.wr} tone={toneOf(p.wr, 55, 45)} loading={loading} sub={p.games != null ? `${p.games}g` : undefined} />
                    <Form recent={p.recent} />
                  </span>
                </>
              )}
              <span className="tnotes">{notes(p, everyone).map((n) => <NoteTag key={n.t} n={n} />)}</span>
            </div>
            {open === key || closing === key ? (
              <Expand shut={open !== key}>
                {p.wintrade?.detail ? <div className="wt-inline"><WintradeCard p={p} partner={everyone.find((o) => o.id && o.id === p.wintrade?.partnerId)} /></div> : null}
                <RowActions p={p} />
              </Expand>
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}

/** No rank this act, whether the server says so or the rank just isn't there. */
function isUnranked(p: Player): boolean {
  return !!p.unranked || rankValue(p.rank) < 0;
}

/** Unranked and no K/D, headshot or win rate to show: nothing to load, so don't pretend to. */
function noRankedGames(p: Player): boolean {
  return (!!p.unranked || rankValue(p.rank) < 0) && p.kd == null && p.hs == null && p.wr == null && !(p.recent || []).length;
}

/** "4 ranked games" this act for an unranked player; "Not placed" when the count isn't known. */
function placedText(p: Player, long = false): string {
  if (p.games == null) return long ? "Not placed this act" : "Not placed";
  return `${p.games} ranked game${p.games === 1 ? "" : "s"}${long ? " this act" : ""}`;
}

function Form({ recent }: { recent?: string[] }) {
  const last = (recent || []).slice(0, 10);
  if (!last.length) return null;
  const w = last.filter((r) => r === "W").length, l = last.filter((r) => r === "L").length;
  return (
    <Tip text={`Last ${last.length} ranked: ${w}W ${l}L (newest on the right)`}>
      <span className="form">{[...last].reverse().map((r, i) => <i key={i} className={r} />)}</span>
    </Tip>
  );
}

function Stat({ v, text, max, top, tone, loading, sub }: { v: number | null | undefined; text?: string; max: number; top: boolean; tone: string; loading: boolean; sub?: string }) {
  if (loading) return <span className="tstat"><b className="muted">…</b><span className="tbar"><i className="loading" /></span></span>;
  return (
    <span className="tstat">
      <b className={tone}>{text ?? "—"}{top ? <Tip text="Best in the lobby for this stat"><sup className="star">★</sup></Tip> : null}{sub ? <small>{sub}</small> : null}</b>
      <span className="tbar"><i className={tone} style={{ width: `${v == null ? 0 : Math.min(100, (v / max) * 100)}%` }} /></span>
    </span>
  );
}

type Note = { t: string; c: string; kind: "flag" | "spot" | "info"; tip: ReactNode; card?: boolean; link?: [string, string] };

const FLAG_TEXT: Record<string, [string, string]> = {
  Cheater: ["Cheater", "Flagged as a cheater on your watchlist or the community list."],
  Thrower: ["Thrower", "Flagged as a thrower on your watchlist or the community list."],
  Wintrader: ["Win-trader", "Flagged as a win-trader on your watchlist or the community list."],
};

/**
 * Three kinds, three looks: flags (someone marked this player, solid),
 * spotted (Radian noticed something this match, outlined), and history with you (plain).
 */
function notes(p: Player, everyone: Player[] = []): Note[] {
  const out: Note[] = [];
  for (const f of p.flags || []) {
    const [t, tip] = FLAG_TEXT[f] || [f, `Tagged "${f}" on your watchlist.`];
    out.push({ t, c: f === "Cheater" ? "bad" : "warn", kind: "flag", tip });
  }
  const nem = p.id && !p.self ? NEMESIS[p.id] : undefined;
  if (nem) {
    out.push({ t: "Nemesis", c: "warn", kind: "spot",
      tip: `You've played against them ${nem.games} times and won ${nem.wins}.${nem.died != null ? ` They killed you ${nem.died} times; you got them ${nem.killed ?? 0}.` : ""}` });
  }
  if (p.wintrade) {
    const high = p.wintrade.tier === "high";
    const partner = everyone.find((o) => o.id && o.id === p.wintrade?.partnerId);
    const evidence = cleanEvidence((p.wintrade.evidence || []).length ? p.wintrade.evidence : [p.wintrade.reason]);
    // The other end of a pair flag carries no evidence of its own: show the partner's.
    const mirror = !p.wintrade.detail ? wtMirror(p, everyone) : undefined;
    const tip = p.wintrade.detail
      ? <WintradeCard p={p} partner={partner} />
      : mirror ? <WintradeCard p={mirror} partner={p} />
      : `${p.wintrade.with ? `Linked to ${p.wintrade.with}. ` : ""}${evidence.join(" ") || "Their recent games with another player look one-sided."}`;
    // Once the game has loaded, a partner who isn't in it makes this about
    // their past games, not this match: say so on the tag too.
    const away = p.wintrade.detail?.here === "away";
    out.push({ t: away ? "Win-trade history" : high ? "Win-trading likely" : "Win-trading possible", c: away ? "" : high ? "bad" : "warn", kind: "spot", tip,
      card: !!(p.wintrade.detail || mirror), link: partner?.id ? [p.id || "", partner.id] : undefined });
  }
  // The other end of a teammate's flag: the player they may be losing for.
  for (const o of everyone) {
    if (!o.wintrade || !p.id || o.wintrade.partnerId !== p.id || o.id === p.id) continue;
    if (p.wintrade?.partnerId === o.id) continue; // a pair flag already shows on this row
    const high = o.wintrade.tier === "high";
    out.push({ t: `Linked to ${shortName(o)}`, c: high ? "bad" : "warn", kind: "spot",
      tip: o.wintrade.detail ? <WintradeCard p={o} partner={p} /> : `${o.name} may be losing games for this player.`,
      card: !!o.wintrade.detail, link: [o.id || "", p.id] });
  }
  if (p.smurf) out.push({ t: "Low level, high K/D", c: "warn", kind: "spot", tip: `Account level ${p.level ?? "?"} with a ${p.kd?.toFixed(2) ?? "?"} K/D this act. Could be a smurf or a new account.` });
  if (p.note) out.push({ t: "Watchlist note", c: "", kind: "info", tip: p.note });
  if (p.privateNote) out.push({ t: "Private note", c: "", kind: "info", tip: p.privateNote });
  if ((p.seen || 0) > 0) out.push({ t: `Met ${p.seen}×`, c: "", kind: "info", tip: `In ${p.seen} of your earlier matches${p.seenLast ? `, most recently ${p.seenLast}` : ""}.` });
  if ((p.h2hWins || 0) + (p.h2hLosses || 0)) out.push({ t: `You ${p.h2hWins}–${p.h2hLosses} vs`, c: "", kind: "info", tip: `Your record in matches against them: ${p.h2hWins} won, ${p.h2hLosses} lost.` });
  return out;
}

function NoteTag({ n }: { n: Note }) {
  return (
    <Tip text={n.tip} wide={n.card} cls={n.card ? "wt-tip" : ""} onHover={n.link ? (on) => setLinkHl(on ? n.link! : null) : undefined}>
      <span className={`tg ${n.c} ${n.kind} ${n.link ? "linked" : ""}`}>
        {n.kind === "flag" ? <svg width="9" height="10" viewBox="0 0 9 10"><path d="M1 9.5V.8M1 1h6.2L5.8 3.2 7.2 5.4H1" fill="currentColor" stroke="currentColor" strokeWidth="1" strokeLinejoin="round" /></svg> : null}
        {n.kind === "spot" ? <svg width="10" height="10" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3.8" fill="none" stroke="currentColor" strokeWidth="1.2" /><circle cx="5" cy="5" r="1.3" fill="currentColor" /></svg> : null}
        {n.t}
      </span>
    </Tip>
  );
}

/* ---------------------------------------------------------- win-trade */

/** The two rows of a flagged pair, lit while either chip is hovered. */
let linkHl: [string, string] | null = null;
const linkSubs = new Set<() => void>();
function setLinkHl(v: [string, string] | null) { linkHl = v; linkSubs.forEach((f) => f()); }
function useLinkHl() {
  return useSyncExternalStore((f: () => void) => { linkSubs.add(f); return () => { linkSubs.delete(f); }; }, () => linkHl);
}

function shortName(p: Player) {
  return p.name && p.name !== "Hidden" ? p.name : p.agent || "a teammate";
}

function ago(ms: number) {
  if (!ms) return "";
  const min = Math.max(0, (Date.now() - ms) / 60000);
  if (min < 60) return `${Math.max(1, Math.round(min))}m ago`;
  if (min < 36 * 60) return `${Math.round(min / 60)}h ago`;
  return `${Math.round(min / 1440)}d ago`;
}

const num = (v: unknown) => (typeof v === "number" ? v : 0);
const fmt = (v: number) => v.toLocaleString("en-US");

/** One check: what was looked at, whether it was seen, and the numbers behind it. */
function checkRows(d: WintradeDetail, who: string): { on: boolean; label: string; value: string }[] {
  const c = d.checks || {};
  const rows: { on: boolean; label: string; value: string }[] = [];
  const party = c.party;
  if (party) {
    if (d.source === "pair") {
      rows.push({ on: party.on, label: party.on ? `Queued with ${who}, then on opposite teams` : `Queued with ${who}`, value: party.games ? `${num(party.games)} game${num(party.games) === 1 ? "" : "s"}` : "Never" });
    } else if (party.on) {
      rows.push({ on: true, label: `In a party with ${who} before losing to them`, value: party.at ? ago(num(party.at)) : "Yes" });
    } else {
      rows.push({ on: false, label: party.after ? `In a party with ${who} only after playing them` : `In a party with ${who}`, value: party.after ? "Doesn't count" : "Not seen" });
    }
  }
  const won = c.won;
  if (won && num(won.of)) rows.push({ on: won.on, label: won.on ? `Lost every game against ${who}` : `Games lost against ${who}`, value: `${num(won.lost)} of ${num(won.of)}` });
  const rep = c.repeat;
  if (rep) rows.push({ on: rep.on, label: `Played against ${who} more than once`, value: num(rep.seen) ? `${num(rep.games)} of last ${num(rep.seen)}` : `${num(rep.games)} game${num(rep.games) === 1 ? "" : "s"}` });
  const dmg = c.damage;
  if (dmg && (num(dmg.taken) || num(dmg.given))) rows.push({ on: dmg.on, label: "One-sided damage", value: `took ${fmt(num(dmg.taken))} · dealt ${fmt(num(dmg.given))}` });
  const pad = c.padding;
  if (pad && num(pad.total)) rows.push({ on: pad.on, label: "Kills piled into rounds already lost", value: `${num(pad.lost)} of ${num(pad.total)} kills` });
  const thr = c.throw;
  if (thr) rows.push({ on: thr.on, label: "Far below the lobby, or AFK", value: thr.on ? `${num(thr.games)} game${num(thr.games) === 1 ? "" : "s"}` : "No" });
  const fights = c.fights;
  if (fights && (num(fights.mine) || num(fights.theirs))) rows.push({ on: fights.on, label: `Fights with ${who}`, value: `won ${num(fights.mine)} · lost ${num(fights.theirs)}` });
  return rows;
}

/** Columns shown in the games list: map and K/D/A only when Radian has them (the pair check doesn't). */
function gameCols(hasMap: boolean, hasStats: boolean) {
  return ["54px", hasMap ? "minmax(52px, 1fr)" : "", "62px", "66px", hasStats ? "66px 76px" : "", "minmax(92px, 1fr)"].filter(Boolean).join(" ");
}

function GameLine({ g, who, hasMap, hasStats }: { g: WintradeGame; who: string; hasMap: boolean; hasStats: boolean }) {
  const rel = g.rel === "against" ? "Against" : g.rel === "party" ? "Party" : "Same team";
  const kda = g.k != null ? `${g.k}/${g.d}/${g.a}` : "";
  const low = g.acs != null && g.lobbyAcs ? g.acs < g.lobbyAcs * 0.7 : false;
  return (
    <div className="wt-game" style={{ gridTemplateColumns: gameCols(hasMap, hasStats) }}>
      <span className="wt-when">{ago(g.start)}</span>
      {hasMap ? <span className="wt-map">{g.map || "—"}</span> : null}
      <span className={`wt-rel rel-${g.rel}`}>{rel}</span>
      <span className={`wt-res ${g.result}`}>{g.result}{g.score ? ` ${g.score.replace("-", "–")}` : ""}</span>
      {hasStats ? <span className="wt-kda">{kda}</span> : null}
      {hasStats ? <span className={`wt-acs ${low ? "low" : ""}`}>{g.acs != null ? <>{g.acs}<small>{g.lobbyAcs ? ` / ${g.lobbyAcs}` : ""}</small></> : ""}</span> : null}
      <span className="wt-dmg" title={g.dmgTo != null ? `Damage to ${who} / from ${who}` : g.killsTo != null ? `Kills on ${who} / by ${who}` : ""}>
        {g.dmgTo != null ? <>{fmt(g.dmgTo)}<small> / {fmt(num(g.dmgFrom))}</small></> : g.killsTo != null ? <>{g.killsTo}<small> / {num(g.killsFrom)}</small></> : ""}
      </span>
    </div>
  );
}

/** Plain reasons for a win-trade flag: when they queued together, how games against each other went, then the check's own findings. */
function wtWhy(w: NonNullable<Player["wintrade"]>, d: WintradeDetail, who: string, me: string): string[] {
  const out: string[] = [];
  const games = d.games || [];
  const party = games.filter((g) => g.rel === "party").sort((a, b) => b.start - a.start);
  const vs = games.filter((g) => g.rel === "against");
  const res = (g: WintradeGame) => (g.result === "W" ? "won" : g.result === "L" ? "lost" : "drew") + (g.score ? ` ${g.score.replace("-", "–")}` : "");
  if (party.length) {
    const last = party[0];
    const when = `${ago(last.start)}${last.map ? ` on ${last.map}` : ""} (${res(last)})`;
    const times = party.length === 1 ? when : `${party.length} times, most recently ${when}`;
    out.push(d.here === "enemy" ? `${me} queued with ${who} ${times}, and now they're on opposite teams.` : `${me} queued with ${who} ${times}.`);
  }
  if (vs.length) {
    const lost = vs.filter((g) => g.result === "L").length;
    out.push(`${me} played against ${who} ${vs.length === 1 ? "once" : `${vs.length} times`} recently and lost ${vs.length === 1 ? (lost ? "it" : "nothing") : `${lost} of them`}.`);
  }
  for (const t of cleanEvidence(w.evidence || [])) {
    if (/on the other team (in this game|again)/i.test(t)) continue;
    if (party.length && /^In a party with /i.test(t)) continue; // said above, with more detail
    if (vs.length && /^Played against /i.test(t)) continue;
    if (!out.includes(t)) out.push(t);
  }
  return out;
}

/** Evidence lines without repeats or the "Flagged by Radian …:" headings. */
function cleanEvidence(list: (string | undefined)[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let other = false;
  for (const raw of list) {
    const t = String(raw || "").trim();
    if (!t || /^Flagged by Radian/i.test(t)) continue;
    const key = t.toLowerCase().replace(/[.\s]+$/, "");
    if (seen.has(key)) continue;
    if (/on the other team (in this game|again)/i.test(t)) { if (other) continue; other = true; }
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** The teammate whose check flagged this player (so the evidence lives on their row). */
function wtMirror(p: Player, everyone: Player[]): Player | undefined {
  return everyone.find((o) => o !== p && o.wintrade?.detail && !!p.id && o.wintrade.partnerId === p.id);
}

/** For the details panel: the reasons behind a "Win-trading …" or "Linked to …" note, spelled out. */
function wtNoteWhy(n: Note, p: Player, everyone: Player[]): string[] {
  const empty = { games: [], checks: {}, source: "", here: "" } as unknown as WintradeDetail;
  if (/^Win-trad/.test(n.t) && p.wintrade) {
    const w = p.wintrade;
    const mirror = !w.detail ? wtMirror(p, everyone) : undefined;
    if (mirror?.wintrade) return wtWhy(mirror.wintrade, mirror.wintrade.detail || empty, shortName(p), shortName(mirror));
    const partner = everyone.find((o) => o.id && o.id === w.partnerId);
    const who = (w.with ? w.with.split("#")[0] : partner ? shortName(partner) : "") || "the other player";
    const why = wtWhy(w, w.detail || empty, who, shortName(p));
    return why.length ? why : cleanEvidence([...(w.evidence || []), w.reason]);
  }
  if (/^Linked to /.test(n.t)) {
    const o = everyone.find((x) => x.wintrade?.partnerId && x.wintrade.partnerId === p.id && x.id !== p.id);
    if (o?.wintrade) return wtWhy(o.wintrade, o.wintrade.detail || empty, shortName(p), shortName(o));
  }
  return [];
}

/** Everything the win-trade check found about one teammate and the player they may be losing for. */
function WintradeCard({ p, partner }: { p: Player; partner?: Player }) {
  const w = p.wintrade!;
  const d = w.detail!;
  const high = w.tier === "high";
  const full = w.with || (partner ? riotId(partner) : "");
  const who = (w.with ? w.with.split("#")[0] : partner ? shortName(partner) : "") || "the other player";
  const me = shortName(p);
  const checks = checkRows(d, who);
  const seen = checks.filter((c) => c.on).length;
  const why = wtWhy(w, d, who, me);
  const games = d.games || [];
  const showDmg = games.some((g) => g.dmgTo != null || g.killsTo != null);
  const dmgHead = games.some((g) => g.dmgTo != null) ? "Dmg to / from" : "Kills to / from";
  const hasMap = games.some((g) => !!g.map);
  const hasStats = games.some((g) => g.k != null);
  return (
    <div className={`wt-card ${high ? "high" : "low"}`}>
      <div className="wt-top">
        <span className={`wt-level ${high ? "high" : "low"}`}>{high ? "Likely" : "Possible"}</span>
        {seen ? <span className="wt-signs">{seen} of {checks.length} signs</span> : null}
      </div>
      {d.here === "away"
        ? <p className="wt-lead"><b>{me}</b> may have lost games for <b>{full || who}</b> recently.</p>
        : <p className="wt-lead"><b>{me}</b> may be losing games for <b>{full || who}</b>.</p>}
      {d.here === "away" ? <p className="wt-away">{who} isn&apos;t in this game. This comes from {me}&apos;s recent matches.</p> : null}
      {d.here === "enemy" && partner ? <p className="wt-here">{who} is on the enemy team in this game{partner.agent ? `, playing ${partner.agent}` : ""}.</p> : null}
      {d.here === "enemy" && !partner ? <p className="wt-here">{who} is on the enemy team in this game.</p> : null}
      {why.length ? (
        <div className="wt-why">
          <span>Why</span>
          <ul>{why.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      ) : null}
      {d.remembered != null ? <p className="wt-note">Radian first flagged this {d.remembered === 0 ? "earlier today" : `${d.remembered} day${d.remembered === 1 ? "" : "s"} ago`}{seen ? "" : ". Nothing new showed up in today's check"}.</p> : null}
      {checks.length ? <span className="wt-sub">What Radian checks</span> : null}
      <div className="wt-checks">
        {checks.map((c) => (
          <div key={c.label} className={`wt-check ${c.on ? "on" : ""}`}>
            <i aria-hidden />
            <span>{c.label}</span>
            <b>{c.value}</b>
          </div>
        ))}
      </div>
      {games.length ? (
        <div className="wt-games">
          <div className="wt-game head" style={{ gridTemplateColumns: gameCols(hasMap, hasStats) }}>
            <span>When</span>{hasMap ? <span>Map</span> : null}<span /><span>Result</span>{hasStats ? <><span>K/D/A</span><span>ACS / lobby</span></> : null}<span>{showDmg ? dmgHead : ""}</span>
          </div>
          {games.map((g, i) => <GameLine key={`${g.start}-${i}`} g={g} who={who} hasMap={hasMap} hasStats={hasStats} />)}
        </div>
      ) : null}
      <p className="wt-foot">Possible: one pattern worth knowing about. Likely: several together. Results{hasStats ? " and K/D/A" : ""} are {me}'s.</p>
    </div>
  );
}

/** The sites' own icons, loaded from them (their tab icon), with the name as a fallback. */
const SITE: Record<"tracker" | "vtl", { name: string; icons: string[] }> = {
  tracker: { name: "Tracker.gg", icons: ["../_shared/sites/tracker.png", "https://tracker.gg/apple-touch-icon.png", "https://tracker.gg/favicon.ico", "https://www.google.com/s2/favicons?domain=tracker.gg&sz=64"] },
  vtl: { name: "VTL", icons: ["../_shared/sites/vtl.png", "https://www.vtl.lol/apple-touch-icon.png", "https://www.vtl.lol/favicon.ico", "https://www.google.com/s2/favicons?domain=vtl.lol&sz=64"] },
};
function SiteLink({ site, p, label = false }: { site: "tracker" | "vtl"; p: Player; label?: boolean }) {
  const [gone, setGone] = useState(false);
  const s = SITE[site];
  return (
    <Tip text={`Open ${p.name || "them"} on ${s.name}`}>
      <button type="button" className={`site-link ${gone ? "text" : ""}`} aria-label={`Open on ${s.name}`} disabled={!p.name || !p.tag}
        onClick={(e) => { e.stopPropagation(); openProfile(site, p.name, p.tag); }}>
        {!gone ? <Img srcs={s.icons} alt="" width={18} height={18} onGone={setGone} /> : null}
        {gone || label ? <span>{s.name}</span> : null}
      </button>
    </Tip>
  );
}


/** A note only you see. Stays on this PC. */
function PrivateNoteEdit({ p }: { p: Player }) {
  const [text, setText] = useState(p.privateNote || "");
  const [base, setBase] = useState(p.privateNote || "");
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  if ((p.privateNote || "") !== base) { setBase(p.privateNote || ""); if (text === base) setText(p.privateNote || ""); }
  const dirty = text.trim() !== (p.privateNote || "").trim();
  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    try { const r = await command("private", { name: riotId(p), puuid: p.id || "", text: text.trim() }); setBad(r.ok === false); setMsg(r.message || "Saved."); refresh(); }
    finally { setBusy(false); }
  };
  return (
    <form className="pn-edit" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <textarea value={text} onChange={(e) => { setText(e.target.value); setMsg(""); }} placeholder="Anything you want to remember about them" maxLength={500} rows={2} aria-label="Private note" />
      {dirty ? <button className="primary" disabled={busy}>{busy ? "Saving…" : "Save note"}</button> : msg ? <span className={`rp-msg ${bad ? "err" : ""}`}>{msg}</span> : null}
    </form>
  );
}

/** Your name for a player. Only on this PC; separate from flags and notes. */
function AliasEdit({ p, inline = false }: { p: Player; inline?: boolean }) {
  const [alias, setAlias] = useState(p.alias || "");
  const [base, setBase] = useState(p.alias || "");
  const [msg, setMsg] = useState("");
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  if ((p.alias || "") !== base) { setBase(p.alias || ""); if (alias === base) setAlias(p.alias || ""); }
  const dirty = alias.trim() !== (p.alias || "").trim();
  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    try {
      const r = await command("alias", { name: riotId(p), puuid: p.id || "", alias: alias.trim() });
      setBad(r.ok === false); setMsg(r.message || (r.ok === false ? "Couldn't save the alias." : "Saved.")); refresh();
    }
    finally { setBusy(false); }
  };
  return (
    <form className={`alias-edit ${inline ? "inline" : ""}`} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <input value={alias} onChange={(e) => { setAlias(e.target.value); setMsg(""); }} placeholder={p.alias ? "Remove the alias" : "What you call them"} maxLength={80} aria-label="Alias" />
      <button className={dirty ? "primary" : ""} disabled={busy || !dirty || !p.name || !p.tag}>{busy ? "Saving…" : alias.trim() || !p.alias ? "Save alias" : "Remove"}</button>
      {msg ? <span className={bad ? "err" : "ok"}>{msg}</span> : null}
    </form>
  );
}

function RowActions({ p, drawer = false, board = false }: { p: Player; drawer?: boolean; board?: boolean }) {
  const { snap } = useSnap();
  // Your own flags on this player (p.flags also has the community's).
  const mine = useMemo(() => {
    const w = (snap?.watch || []).find((x) => (p.id && x.puuid === p.id) || riotId(x).toLowerCase() === riotId(p).toLowerCase());
    return w ? FLAG_NAMES.filter((f) => flagsOf(w).includes(f)) : [];
  }, [snap, p.id, p.name, p.tag]);
  const onList = !!(snap?.watch || []).find((x) => (p.id && x.puuid === p.id) || riotId(x).toLowerCase() === riotId(p).toLowerCase());
  const savedKey = mine.join(",");
  const [flags, setFlags] = useState<string[]>(mine);
  const [base, setBase] = useState(savedKey);
  const [note, setNote] = useState(p.note || "");
  const [priv, setPriv] = useState(p.privateNote || "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  // Follow saved changes made elsewhere, unless you're mid-edit.
  if (savedKey !== base) {
    setBase(savedKey);
    if (flags.join(",") === base) setFlags(mine);
  }
  const flagsDirty = flags.join(",") !== savedKey;
  const noteDirty = note.trim() !== (p.note || "").trim();
  const privDirty = priv.trim() !== (p.privateNote || "").trim();
  const dirty = flagsDirty || noteDirty || privDirty;
  const toggle = (f: string) => {
    setMsg("");
    setFlags((now) => FLAG_NAMES.filter((x) => (x === f ? !now.includes(f) : now.includes(x))));
  };
  const run = (op: string, params: Record<string, string>) => command(op, params).then((r) => r.message || "Saved.");
  /** Nothing reaches your watchlist or the public list until Save. The private note never leaves this PC. */
  const save = async () => {
    if (busy) return;
    if (!dirty) { setMsg("Nothing changed."); return; }
    setBusy(true);
    try {
      const done: string[] = [];
      if (privDirty) done.push(await run("private", { name: riotId(p), puuid: p.id || "", text: priv.trim() }));
      if (flagsDirty || noteDirty) {
        const n = note.trim();
        if (p.id) {
          if (!flags.length && !n && !(p.alias || "").trim() && !priv.trim() && onList) done.push(await run("remove", { puuid: p.id }));
          else if (flags.length || n || onList) done.push(await run("edit", { puuid: p.id, name: riotId(p), note: n, tag: flags.join(",") }));
        } else if (flags.length || n) {
          done.push(await run("add", { name: riotId(p), note: n, tag: flags.join(",") }));
        } else {
          done.push("Can't change this player yet. Try again once the match loads.");
        }
      }
      setMsg(done[done.length - 1] || "Saved.");
      refresh();
    } finally {
      setBusy(false);
    }
  };
  const flagButtons = FLAG_NAMES.map((f) => {
    const on = flags.includes(f);
    const saved = mine.includes(f);
    const tip = on
      ? saved ? `You reported them as ${FLAG_LABEL[f]}. Click to remove it, then Save.` : `Will report them as ${FLAG_LABEL[f]} when you Save.`
      : saved ? `Will remove ${FLAG_LABEL[f]} when you Save.` : `Report them as ${FLAG_LABEL[f]}. Nothing is sent until you Save.`;
    return (
      <button key={f} type="button" aria-pressed={on} title={tip}
        className={`flag ${on ? `on ${f === "Cheater" ? "bad" : "warn"}` : ""} ${on !== saved ? "changed" : ""}`}
        onClick={() => toggle(f)}>{on ? "✓ " : ""}{FLAG_LABEL[f]}</button>
    );
  });
  const status = msg ? <span className="ok">{msg}</span> : dirty ? <span className="unsaved">Not saved yet</span> : null;
  if (drawer) {
    return (
      <form className="row-actions flag-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="ff-flags">{flagButtons}</div>
        <label className="ff-field"><span>Note with your flag <em>Sent to the community watchlist</em></span>
          <input value={note} onChange={(e) => { setNote(e.target.value); setMsg(""); }} placeholder="What did they do?" maxLength={300} />
        </label>
        <label className="ff-field private"><span>Private note <em>Only you see this. Never sent.</em></span>
          <textarea value={priv} onChange={(e) => { setPriv(e.target.value); setMsg(""); }} placeholder="Anything you want to remember about them" maxLength={500} rows={3} />
        </label>
        <div className="ff-foot"><button className={dirty ? "primary" : ""} disabled={busy}>{busy ? "Saving…" : "Save"}</button>{status}</div>
      </form>
    );
  }
  const watch = async () => {
    if (busy) return;
    setBusy(true);
    try { setMsg(await run("add", { name: riotId(p), note: note.trim(), tag: flags.join(",") })); refresh(); }
    finally { setBusy(false); }
  };
  return (
    <div className="row-actions">
      <SiteLink site="tracker" p={p} />
      <SiteLink site="vtl" p={p} />
      <span className="sep" />
      {board ? (onList ? <span className="on-list">On your watchlist</span>
        : <button type="button" className="watch-add" disabled={busy} onClick={() => void watch()} title="Get a heads-up when you're in a lobby with them again">+ Add to watchlist</button>) : null}
      {board ? <span className="sep" /> : null}
      {flagButtons}
      <span className="sep" />
      <form className="row-edit" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <input className="row-note" value={note} onChange={(e) => { setNote(e.target.value); setMsg(""); }} placeholder="Note with your flag" maxLength={300}
          title="Sent to the community watchlist with your flag." />
        <input className="row-private" value={priv} onChange={(e) => { setPriv(e.target.value); setMsg(""); }} placeholder="Private note" maxLength={500}
          title="Only you see this. It stays on this PC and is never sent." />
        <button className={dirty ? "primary" : ""} disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
      {status}
      <span className="sep" />
      <AliasEdit p={p} inline />
    </div>
  );
}

function LiveHeader({ s }: { s: Snapshot }) {
  const live = s.live;
  const scene = sceneOf(s);
  const [noArt, setNoArt] = useState(false);
  return (
    <header className={`live-head ${noArt ? "no-art" : ""}`}>
      {noArt && live.map ? <span className="live-ghost" aria-hidden>{live.map}</span> : null}
      <Img srcs={[mapSplash(live.map)]} className="live-splash" onGone={setNoArt} />
      <div className="live-shade" />
      <div className="live-info">
        <span className={`phase ${scene}`}><i />{scene === "ingame" ? "Live" : "Agent select"}</span>
        <h1>{live.map || live.title}</h1>
        <div className="live-meta">
          {live.side ? <span className={`side ${live.side}`}>{live.side === "ATK" ? "Attacking first" : "Defending first"}</span> : null}
          <span>{live.mode}</span><span>{live.server}</span>
        </div>
      </div>
      {live.enemy.length && !live.ffa ? <Versus s={s} /> : null}
    </header>
  );
}

/* -------------------------------------------------------- win chance */

const logit = (p: number) => Math.log(p / (1 - p));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
// Model weights (log-odds). Not fitted to outcomes yet: chosen so one division
// of average rank or a clearly better set of win rates moves the line by
// roughly 5–15 points, which is in line with how lopsided ranked lobbies play.
const W = { winrate: 0.35, recent: 0.25, rank: 0.45, kd: 0.3, hs: 0.0015 };
const PRIOR_GAMES = 40; // act win rates are pulled toward 50% as if 40 more games were played at 50%
const PRIOR_RECENT = 8; // recent form (last 10) is pulled toward 50% as if 8 more games were played at 50%

/* Team composition. 173k ranked matches (metabot.gg, Nov 2026) show the usual
   shapes — 2 duelists / 1 initiator / 1 sentinel / 1 controller, or a second
   controller in place of a duelist — win at the same rate (~52%), so shape
   alone barely matters. What costs games is a missing role, above all no
   smokes, or a pile of duelists. These are those gaps, in log-odds. */
type Roles = { D: number; I: number; S: number; C: number };
const ROLE_KEY: Record<string, keyof Roles> = { Duelist: "D", Initiator: "I", Sentinel: "S", Controller: "C" };
const ROLE_WORD: Record<keyof Roles, [string, string]> = { D: ["duelist", "duelists"], I: ["initiator", "initiators"], S: ["sentinel", "sentinels"], C: ["controller", "controllers"] };
// Maps where Viper is close to a must-pick: her wall splits the long sightlines.
const VIPER_MAPS = new Set(["breeze", "icebox"]);

function compOf(team: Player[], map: string) {
  const agents = team.map((p) => p.agent).filter((a) => a && roleOf(a));
  if (agents.length < team.length || agents.length < 5) return null; // still picking
  const n: Roles = { D: 0, I: 0, S: 0, C: 0 };
  for (const a of agents) n[ROLE_KEY[roleOf(a)]] += 1;
  const gaps: [string, number][] = [];
  if (!n.C) gaps.push(["no controller", -0.25]);
  if (n.C >= 3) gaps.push([`${n.C} controllers`, -0.1 * (n.C - 2)]);
  if (n.D >= 3) gaps.push([`${n.D} duelists`, -0.08 * (n.D - 2)]);
  if (!n.D) gaps.push(["no duelist", -0.05]);
  if (!n.I) gaps.push(["no initiator", -0.1]);
  if (!n.S) gaps.push(["no sentinel", -0.08]);
  const m = (map || "").toLowerCase();
  if (VIPER_MAPS.has(m) && !agents.some((a) => a.toLowerCase() === "viper")) gaps.push([`no Viper on ${map}`, -0.05]);
  const shape = (Object.keys(n) as (keyof Roles)[]).filter((k) => n[k]).map((k) => `${n[k]} ${ROLE_WORD[k][n[k] === 1 ? 0 : 1]}`).join(" · ");
  return { n, shape, gaps, logit: gaps.reduce((t, [, v]) => t + v, 0) };
}

/** A player's share of one factor, in log-odds toward their own team (null: no data). */
type Part = { p: Player; value: string; logit: number | null };
type Side = { rows: Part[]; total: number; summary: string; notes?: string[] };
type Factor = { key: string; label: string; logit: number; about: string; ally: Side; enemy: Side };

const toPts = (x: number) => Math.round((sigmoid(x) - 0.5) * 100);
const who = (p: Player) => (p.self ? "You" : p.alias || p.name);
const lastTen = (p: Player) => (p.recent || []).filter((r) => r === "W" || r === "L").slice(0, 10);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Win chance for your team from the lobby's stats; null until both teams are known. */
function winChance(ally: Player[], enemy: Player[], map = "") {
  if (!ally.length || !enemy.length) return null;
  const all = [...ally, ...enemy];
  const kdOk = (p: Player) => typeof p.kd === "number" && p.kd > 0 && p.statsLoaded !== false;
  const hsOk = (p: Player) => typeof p.hs === "number" && p.statsLoaded !== false;
  const wrOk = (p: Player) => typeof p.wr === "number" && (p.games || 0) > 0;
  const kdBase = mean(all.filter(kdOk).map((p) => Math.log(p.kd!))) ?? 0;
  const hsBase = mean(all.filter(hsOk).map((p) => p.hs!)) ?? 0;
  const rating = (p: Player) => {
    const v = rankValue(p.rank);
    if (v < 0 || p.unranked) return null;
    return v >= IMMORTAL ? IMMORTAL * 100 + (p.rr || 0) : v * 100 + Math.min(99, p.rr || 0);
  };
  const rateMean = mean(all.map(rating).filter((x): x is number => x != null)) ?? 0;

  const side = (ps: Player[], part: (p: Player) => number | null, value: (p: Player) => string, summary: string): Side => {
    const rows = ps.map((p) => ({ p, value: value(p), logit: part(p) }));
    return { rows, total: rows.reduce((t, r) => t + (r.logit || 0), 0), summary };
  };
  const both = (label: string, key: string, about: string, part: (p: Player) => number | null, value: (p: Player) => string, summary: (ps: Player[]) => string): Factor => {
    const A = side(ally, part, value, summary(ally)), E = side(enemy, part, value, summary(enemy));
    return { key, label, about, logit: A.total - E.total, ally: A, enemy: E };
  };

  const wrPart = (p: Player) => {
    if (!wrOk(p)) return null;
    const n = p.games!;
    return W.winrate * logit(((p.wr! / 100) * n + PRIOR_GAMES / 2) / (n + PRIOR_GAMES));
  };
  const rfPart = (p: Player) => {
    const l = lastTen(p);
    if (l.length < 3) return null;
    const w = l.filter((r) => r === "W").length;
    return W.recent * logit((w + PRIOR_RECENT / 2) / (l.length + PRIOR_RECENT));
  };
  const rankPart = (ps: Player[]) => {
    const known = ps.filter((p) => rating(p) != null).length;
    return (p: Player) => { const r = rating(p); return r == null || !known ? null : (W.rank * (r - rateMean)) / 100 / known; };
  };
  const rankSummary = (ps: Player[]) => { const m = mean(ps.map(rating).filter((x): x is number => x != null)); return m == null ? "Rank unknown" : `Average ${rankShort(rankFromValue(Math.floor(m / 100)))}${m >= IMMORTAL * 100 ? ` · ${Math.round(m - IMMORTAL * 100)} RR` : ""}`; };
  const wrSummary = (ps: Player[]) => { const k = ps.filter(wrOk); const g = k.reduce((n, p) => n + p.games!, 0); const w = k.reduce((n, p) => n + (p.wr! / 100) * p.games!, 0); return g ? `${Math.round((w / g) * 100)}% over ${g} games` : "No act stats yet"; };
  const rfSummary = (ps: Player[]) => { const l = ps.flatMap(lastTen); const w = l.filter((r) => r === "W").length; return l.length ? `${w}–${l.length - w} across recent games` : "Not loaded yet"; };
  const kdSummary = (ps: Player[]) => { const m = mean(ps.filter(kdOk).map((p) => p.kd!)); return m == null ? "Not loaded yet" : `Average ${m.toFixed(2)}`; };
  const hsSummary = (ps: Player[]) => { const m = mean(ps.filter(hsOk).map((p) => p.hs!)); return m == null ? "Not loaded yet" : `Average ${Math.round(m)}%`; };

  const factors: Factor[] = [
    both("Act win rate", "winrate", "Each player's win rate this act. Players with few games are pulled toward 50%, so 3 wins from 3 games counts for little.",
      wrPart, (p) => (wrOk(p) ? `${p.wr}% · ${p.games}g` : "—"), wrSummary),
    both("Recent form", "recent", "Each player's last 10 ranked games this act, pulled toward 50% so one streak doesn't decide it.",
      rfPart, (p) => { const l = lastTen(p); if (l.length < 3) return "—"; const w = l.filter((r) => r === "W").length; return `${w}–${l.length - w}`; }, rfSummary),
    (() => {
      const A = side(ally, rankPart(ally), (p) => (rating(p) == null ? "—" : `${rankShort(p.rank)}${rankValue(p.rank) >= IMMORTAL ? ` ${p.rr} RR` : ""}`), rankSummary(ally));
      const E = side(enemy, rankPart(enemy), (p) => (rating(p) == null ? "—" : `${rankShort(p.rank)}${rankValue(p.rank) >= IMMORTAL ? ` ${p.rr} RR` : ""}`), rankSummary(enemy));
      return { key: "rank", label: "Rank", about: "Average rank, counted in RR. Matchmaking already evens out hidden rating, so a small gap means little.", logit: A.total - E.total, ally: A, enemy: E };
    })(),
    (() => {
      const ac = compOf(ally, map), ec = compOf(enemy, map);
      const mk = (ps: Player[], c: ReturnType<typeof compOf>): Side => ({
        rows: ps.map((p) => ({ p, value: roleOf(p.agent) ? `${p.agent} · ${roleOf(p.agent)}` : "Picking", logit: null })),
        total: c?.logit || 0,
        summary: c ? c.shape : "Agents not all known",
        notes: c ? (c.gaps.length ? c.gaps.map(([g, v]) => `${g[0].toUpperCase()}${g.slice(1)}: −${-toPts(v)}%`) : ["Standard comp, no gaps"]) : [],
      });
      return { key: "comp", label: "Comp", about: "Only gaps count: no controller, no initiator or sentinel, or 3+ duelists. The usual 2-1-1-1 and double-controller comps win at the same rate.", logit: (ac?.logit || 0) - (ec?.logit || 0), ally: mk(ally, ac), enemy: mk(enemy, ec) };
    })(),
    both("K/D", "kd", "K/D this act compared with the lobby average.", (p) => (kdOk(p) ? W.kd * (Math.log(p.kd!) - kdBase) : null), (p) => (kdOk(p) ? p.kd!.toFixed(2) : "—"), kdSummary),
    both("Headshots", "hs", "Headshot % compared with the lobby average. Counts very little: aim alone doesn't win games.", (p) => (hsOk(p) ? W.hs * (p.hs! - hsBase) : null), (p) => (hsOk(p) ? `${p.hs}%` : "—"), hsSummary),
  ];
  const total = factors.reduce((n, f) => n + f.logit, 0);
  const players = all.length;
  const known = all.filter(wrOk).length;
  const avgGames = known ? all.filter(wrOk).reduce((n, p) => n + p.games!, 0) / known : 0;
  const confidence = known < players * 0.6 ? "Low" : avgGames < 40 ? "Medium" : "High";
  return { p: sigmoid(total), factors, known, players, avgGames, confidence };
}

const fmtPart = (x: number | null) => {
  if (x == null) return "";
  const v = x * 25; // log-odds near 50% → win-chance points
  if (Math.abs(v) < 0.5) return "0";
  return `${v > 0 ? "+" : "−"}${Math.abs(v) < 10 ? Math.abs(v).toFixed(1) : Math.round(Math.abs(v))}`;
};

function FactorTip({ f }: { f: Factor }) {
  const pts = toPts(f.logit);
  const verdict = pts === 0 ? "Even" : pts > 0 ? `Your team is better · +${pts}%` : `Enemy team is better · +${-pts}% to them`;
  return (
    <div className="ftip">
      <div className="ftip-head"><b>{f.label}</b><span className={pts > 0 ? "ally" : pts < 0 ? "enemy" : ""}>{verdict}</span></div>
      <p>{f.about}</p>
      <div className="ftip-cols">
        {(["ally", "enemy"] as const).map((k) => {
          const sd = f[k];
          const rows = [...sd.rows].sort((x, y) => (y.logit ?? -99) - (x.logit ?? -99));
          const best = f.key === "comp" ? null : rows.find((r) => r.logit != null && r.logit > 0.004);
          return (
            <div key={k} className={`ftip-side ${k} ${(k === "ally" ? pts > 0 : pts < 0) ? "won" : ""}`}>
              <div className="ftip-sh"><span>{k === "ally" ? "Your team" : "Enemy team"}</span><em>{sd.summary}</em></div>
              {sd.notes?.map((n) => <div key={n} className="ftip-note">{n}</div>)}
              {rows.map((r, i) => (
                <div key={r.p.id || `${r.p.name}${i}`} className={`ftip-row ${r.p.self ? "mine" : ""} ${best === r ? "top" : ""}`}>
                  <span className="fn">{who(r.p)}</span><span className="v">{r.value}</span>
                  <span className={`d ${r.logit == null ? "" : r.logit * 25 >= 0.5 ? "up" : r.logit * 25 <= -0.5 ? "down" : ""}`}>{fmtPart(r.logit)}</span>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {f.key !== "comp" ? <div className="ftip-foot">+ helps that player's team, − holds it back. Numbers are win-chance points.</div> : null}
    </div>
  );
}

function SumTip({ w }: { w: NonNullable<ReturnType<typeof winChance>> }) {
  const pct = Math.round(w.p * 100);
  return (
    <div className="ftip">
      <div className="ftip-head"><b>How {pct}% is worked out</b><span>{pct >= 50 ? "Your team favoured" : "Enemy team favoured"}</span></div>
      <p>Starts at 50%, then each factor moves it toward the team that's better at it.</p>
      <div className="ftip-sum">
        {w.factors.map((f) => { const p = toPts(f.logit); return <div key={f.key}><span>{f.label}</span><b className={p > 0 ? "up" : p < 0 ? "down" : ""}>{p > 0 ? `+${p} you` : p < 0 ? `+${-p} enemy` : "even"}</b></div>; })}
      </div>
      <div className="ftip-foot">Data: {w.known} of {w.players} players have act stats{w.known ? `, ${Math.round(w.avgGames)} games each on average` : ""}. {w.confidence === "Low" ? "Too little to go on yet, treat this as a rough guess." : w.confidence === "Medium" ? "Fair amount of data, still a rough guide." : "Enough games behind it to be a fair estimate."} Not a guarantee: one good player can swing any game.</div>
    </div>
  );
}

function WinChance({ w }: { w: NonNullable<ReturnType<typeof winChance>> }) {
  const pct = Math.round(w.p * 100);
  const lead = pct >= 50 ? "ally" : "enemy";
  const shown = [...w.factors].filter((f) => toPts(f.logit) !== 0).sort((x, y) => Math.abs(y.logit) - Math.abs(x.logit));
  return (
    <div className="wchance">
      <div className="wc-top">
        <b className={`wc-num ally ${lead === "ally" ? "lead" : ""}`}>{pct}%</b>
        <Tip wide text={<SumTip w={w} />}>
          <span className="wc-label">Win chance<em className={`conf ${w.confidence.toLowerCase()}`}>{w.known}/{w.players} players</em></span>
        </Tip>
        <b className={`wc-num enemy ${lead === "enemy" ? "lead" : ""}`}>{100 - pct}%</b>
      </div>
      <div className="wc-bar"><i style={{ width: `${w.p * 100}%` }} /></div>
      <div className="wc-factors">
        {shown.length ? shown.map((f) => {
          const pts = toPts(f.logit);
          return <Tip key={f.key} wide text={<FactorTip f={f} />}><span className={`wc-f ${pts > 0 ? "up" : "down"}`}>{f.label} {pts > 0 ? `+${pts}%` : `−${-pts}%`}</span></Tip>;
        }) : <span className="wc-f">Teams look even</span>}
      </div>
    </div>
  );
}

function Versus({ s }: { s: Snapshot }) {
  const a = s.live.ally, e = s.live.enemy;
  const w = winChance(a, e, s.live.map);
  const byKey = (k: string) => w?.factors.find((f) => f.key === k);
  const rows: [string, string, number | null, number | null, (v: number) => string][] = [
    ["Rank", "rank", rankValue(avgRank(a)), rankValue(avgRank(e)), (v) => rankShort(rankFromValue(v))],
    ["K/D", "kd", avg(a, "kd"), avg(e, "kd"), (v) => v.toFixed(2)],
    ["HS", "hs", avg(a, "hs"), avg(e, "hs"), (v) => `${Math.round(v)}%`],
    ["Win", "winrate", avg(a, "wr"), avg(e, "wr"), (v) => `${Math.round(v)}%`],
  ];
  return (
    <div className="versus">
      <div className="vs-head"><span className="ally">Your team</span><span className="enemy">Enemy team</span></div>
      {w && featureOn(s, "winChance") ? <WinChance w={w} /> : null}
      {rows.map(([l, k, x, y, f]) => {
        const share = x == null || y == null || x < 0 || y < 0 ? 50 : (x / ((x + y) || 1)) * 100;
        const fac = byKey(k);
        const row = (
          <div className="vs-row">
            <b className={x != null && y != null && x > y ? "lead" : ""}>{x == null || x < 0 ? "—" : f(x)}</b>
            <div><span>{l}</span><div className="vs-bar"><i style={{ width: `${share}%` }} /></div></div>
            <b className={x != null && y != null && y > x ? "lead e" : ""}>{y == null || y < 0 ? "—" : f(y)}</b>
          </div>
        );
        return fac ? <Tip key={l} wide block text={<FactorTip f={fac} />}>{row}</Tip> : <Fragment key={l}>{row}</Fragment>;
      })}
    </div>
  );
}

const cardTall = (id?: string) => (id ? `https://media.valorant-api.com/playercards/${encodeURIComponent(id)}/largeart.png` : "");

/** Player title text ("Disruption", "Slay"...) from valorant-api, cached; "" offline. */
const titleCache: Record<string, string | Promise<string>> = {};
function useTitle(id?: string) {
  const [text, setText] = useState(() => (id && typeof titleCache[id] === "string" ? (titleCache[id] as string) : ""));
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const hit = titleCache[id];
    const p = typeof hit === "string" ? Promise.resolve(hit) : hit || (titleCache[id] = fetch(`https://valorant-api.com/v1/playertitles/${encodeURIComponent(id)}`).then((r) => r.json()).then((j) => { const t = String(j?.data?.titleText || ""); titleCache[id] = t; return t; }).catch(() => { titleCache[id] = ""; return ""; }));
    void p.then((t) => { if (alive) setText(t); });
    return () => { alive = false; };
  }, [id]);
  return text;
}

function TallCard({ p, leader, i }: { p: Player; leader: boolean; i: number }) {
  const title = useTitle(p.titleId);
  return (
    <div className={`tcard ${p.self ? "you" : ""} ${isUnranked(p) ? "unr" : ""}`} style={{ animationDelay: `${i * 60}ms` }}>
      <div className="tcard-art">
        <span className="tcard-ghost"><Emblem name={isUnranked(p) ? "" : p.rank} size={132} /></span>
        {p.card ? <Img srcs={[cardTall(p.card), cardWide(p.card), cardImg(p.card)]} /> : null}
      </div>
      <div className="tcard-shade" />
      {leader ? <Tip text="Party leader"><span className="tcard-crown"><svg width="14" height="12" viewBox="0 0 14 12"><path d="M1 10.5h12L12 3 9 6 7 1.5 5 6 2 3z" fill="currentColor" /></svg></span></Tip> : null}
      <div className="tcard-foot">
        {isUnranked(p) ? <UnrankedMark size={34} /> : <Badge rank={p.rank} name={p.name} size={34} />}
        <b className="tcard-name">{p.name}</b>
        {p.tag ? <span className="tcard-tag">#{p.tag}</span> : null}
        {title ? <span className="tcard-title">{title}</span> : null}
        {noRankedGames(p) ? (
          <div className="tcard-stats none"><b>Unranked</b><span>No ranked games this act</span></div>
        ) : (
          <div className="tcard-stats">
            <div className={isUnranked(p) ? "unr" : ""}><b style={{ color: isUnranked(p) ? undefined : rankColor(p.rank) }}>{isUnranked(p) ? "Unranked" : rankShort(p.rank)}</b><span>{isUnranked(p) ? "No rank" : `${p.rr} RR`}</span></div>
            <div><b className={toneOf(p.kd, 1.15, 0.9)}>{p.kd != null ? p.kd.toFixed(2) : "—"}</b><span>K/D</span></div>
            <div><b className={toneOf(p.wr, 55, 45)}>{p.wr != null ? `${Math.round(p.wr)}%` : "—"}</b><span>Win</span></div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Debrief: a short read on the game you just played. Everything comes from Riot's data on disk. */
function DebriefCard({ s, d, row: withRow = true }: { s: Snapshot; d: Debrief; row?: boolean }) {
  const res = d.draw ? "Draw" : d.won ? "Win" : d.won === false ? "Loss" : "Game";
  const cls = d.draw ? "draw" : d.won ? "win" : d.won === false ? "loss" : "";
  const row = myMatches(s).find((m) => m.id === d.id);
  const art = d.agent ? agentImg(d.agent) : "";
  return (
    <section className={`card flush db ${cls}`} aria-label="Debrief of your last game">
      <div className="db-top">
        {art ? <Img srcs={[art]} className="db-agent" alt="" width={56} height={56} /> : null}
        <div className="db-title">
          <h3>Debrief</h3>
          <p><b className="db-res">{res}</b><span>on {d.map || "—"}</span><span className="db-score">{d.score}</span>{d.rr != null ? <span className={`db-rr ${d.rr > 0 ? "up" : d.rr < 0 ? "down" : ""}`}>{d.rr > 0 ? "+" : ""}{d.rr} RR</span> : null}</p>
          <small className="muted">{[d.agent, d.kda, d.place ? `${d.place} by score` : "", d.ago].filter(Boolean).join(", ")}</small>
        </div>
        {d.rounds.length ? (
          <div className="db-rounds">
            <div className="db-strip" aria-label={`Rounds: ${d.rounds.join("")}`}>
              {d.rounds.map((r, i) => <i key={i} className={`${r}${d.half && i === d.half ? " half" : ""}`} title={`Round ${i + 1}: ${r === "W" ? "won" : r === "L" ? "lost" : "draw"}`} />)}
            </div>
            {d.sides ? <small className="muted">Attack {d.sides.attack}, defence {d.sides.defence}</small> : null}
          </div>
        ) : null}
      </div>
      <div className="db-stats">
        {d.stats.map((x) => (
          <div key={x.label} className={x.tone}>
            <span>{x.label}</span>
            <b>{x.value}</b>
            {x.avg ? <small>usually {x.avg}</small> : <small>&nbsp;</small>}
          </div>
        ))}
      </div>
      {d.points.length || d.duel.killed || d.duel.by ? (
        <div className="db-body">
          <ul className="db-points">
            {d.points.map((p, i) => <li key={i} className={p.tone}>{p.text}</li>)}
            {!d.points.length ? <li>A steady game: nothing stood out either way.</li> : null}
          </ul>
          {d.duel.killed || d.duel.by ? (
            <div className="db-duel">
              {d.duel.killed ? <p><span className="muted">You got</span> <b>{d.duel.killed.name}</b> <span className="muted">{d.duel.killed.n}×</span></p> : null}
              {d.duel.by ? <p><b>{d.duel.by.name}</b> <span className="muted">got you {d.duel.by.n}×</span></p> : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {withRow && row ? <MatchList matches={[row]} /> : null}
    </section>
  );
}

function Lobby({ s }: { s: Snapshot }) {
  const lobby = s.live.lobby!;
  const now = useNow(true);
  const t = lobby.since ? Math.max(0, Math.floor(now / 1000 - lobby.since)) : 0;
  const clock = t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}` : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
  const party = s.live.ally;
  const mode = lobby.queue || "Lobby";
  const inMode = myMatches(s).filter((m) => m.mode.toLowerCase() === mode.toLowerCase()).slice(0, 20);
  const recent = inMode.length ? inMode : myMatches(s).slice(0, 20);
  const w = recent.filter((m) => m.result === "W").length, l = recent.filter((m) => m.result === "L").length;
  const k = recent.reduce((n, m) => n + parseKda(m.kda).k, 0), d = recent.reduce((n, m) => n + parseKda(m.kda).d, 0);
  const wr = w + l ? Math.round((w / (w + l)) * 100) : null;
  const left = lobby.bundle ? Math.max(0, lobby.bundle.ends - now / 1000) : 0;
  const leftText = left > 86400 ? `${Math.floor(left / 86400)}d ${Math.floor((left % 86400) / 3600)}h left` : `${Math.floor(left / 3600)}h ${Math.floor((left % 3600) / 60)}m left`;
  return (
    <div className="page lobby-page">
      <div className="lobby-mainc">
        <div className={`lobby-head ${lobby.queueing ? "on" : ""}`}>
          <h1>{mode}</h1>
          <span className="lobby-chip"><i />{lobby.queueing ? "Searching" : "In lobby"}<b>{lobby.queueing ? clock : `${party.length}/5`}</b></span>
          {lobby.queueing ? <div className="lobby-sweep"><i /></div> : null}
        </div>
        <div className="tcards">
          {Array.from({ length: 5 }, (_, i) => {
            const p = party[i];
            return p ? <TallCard key={p.id || i} p={p} i={i} leader={p.id === lobby.owner} /> : <div key={`e${i}`} className="tcard empty"><span>+</span><small>Open slot</small></div>;
          })}
        </div>
        {s.debrief ? <DebriefCard s={s} d={s.debrief} row={false} /> : (
          <div className="card flush">
            <div className="card-head pad"><h3>Recent matches</h3></div>
            <MatchList matches={myMatches(s).slice(0, 5)} />
          </div>
        )}
      </div>
      <aside className="lobby-side">
        {lobby.wallet ? (
          <section>
            <h4>Wallet</h4>
            <div className="wallet3">
              {(["vp", "rp", "kc"] as const).map((key) => (
                <div key={key}><Img srcs={[CURRENCY[key]]} width={22} height={22} /><b>{lobby.wallet![key].toLocaleString()}</b><span>{{ vp: "VP", rp: "RAD", kc: "KC" }[key]}</span></div>
              ))}
            </div>
          </section>
        ) : null}
        <section>
          <h4>{inMode.length ? `Your last ${inMode.length} ${mode}` : recent.length ? `Your last ${recent.length} games` : "Your form"}</h4>
          {recent.length ? (
            <div className="form-box">
              <div className="form-grid">
                <div><b><em className="up">{w}</em><i className="sl">–</i><em className="down">{l}</em></b><span>Record</span></div>
                <div><b className={toneOf(wr, 55, 45)}>{wr != null ? `${wr}%` : "—"}</b><span>Win rate</span></div>
                <div><b className={toneOf(d ? k / d : null, 1.1, 0.9)}>{d ? (k / d).toFixed(2) : "—"}</b><span>K/D</span></div>
              </div>
              <div className="lf-strip">{recent.slice(0, 12).reverse().map((m, i) => <i key={i} className={m.result} title={`${m.map} ${m.score}`} />)}</div>
            </div>
          ) : <div className="form-box muted">No games yet.</div>}
        </section>
        {lobby.bundle ? (
          <section>
            <h4>Featured bundle</h4>
            <div className="bundle-card">
              <div className="bundle-art">{lobby.bundle.image ? <Img srcs={[lobby.bundle.image]} /> : null}</div>
              <div className="bundle-meta">
                <b>{lobby.bundle.name}</b>
                <span><Img srcs={[CURRENCY.vp]} width={14} height={14} /><em>{lobby.bundle.price.toLocaleString()}</em>{leftText}</span>
              </div>
            </div>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

function Live({ s }: { s: Snapshot }) {
  // Layout: the final pick once the Live vote is decided, else your own switch, else your vote.
  const lv = voteFor(s, "live");
  const [own, setOwn] = useState(() => pref("liveLayout", ""));
  const scene = sceneOf(s);
  const live = s.live;
  if (scene === "lobby") return <Lobby s={s} />;
  if (scene === "idle") {
    const last = myMatches(s)[0];
    return (
      <div className="page">
        <div className="idle">
          <div className="idle-ring"><Icon name="live" size={34} /></div>
          <h2>Not in a match</h2>
          <p className="muted">Live fills in as soon as you join a lobby or agent select starts.</p>
        </div>
        {s.debrief ? <DebriefCard s={s} d={s.debrief} /> : last ? <div className="card flush"><div className="card-head pad"><h3>Last match</h3></div><MatchList matches={[last]} /></div> : null}
      </div>
    );
  }
  const pregame = scene === "select";
  const everyone = [...live.ally, ...live.enemy];
  const top = (k: "kd" | "hs" | "wr") => Math.max(...everyone.map((p) => p[k] ?? -1));
  // Win-rate star only among players with 20+ games: 3 wins from 5 isn't "best".
  const wrTop = Math.max(-1, ...everyone.filter((p) => (p.games || 0) >= 20).map((p) => p.wr ?? -1));
  const tops = { kd: top("kd"), hs: top("hs"), wr: wrTop };
  // Roles count locked agents; hovers show separately so a comp isn't counted before it's real.
  const roles = ["Duelist", "Initiator", "Controller", "Sentinel"].map((r) => [
    r,
    live.ally.filter((p) => isLocked(p) && roleOf(p.agent) === r).length,
    live.ally.filter((p) => isHovering(p) && roleOf(p.agent) === r).length,
  ] as const);
  const layout = lv?.winner || own || lv?.choice || "cards";
  const setLayout = (v: string) => { setPref("liveLayout", v); setOwn(v); };
  const switcher = lv?.winner ? null : (
    <div className="lc-switch" role="group" aria-label="Live layout">
      <button type="button" className={layout === "cards" ? "on" : ""} aria-pressed={layout === "cards"} onClick={() => setLayout("cards")}>Cards</button>
      <button type="button" className={layout === "table" ? "on" : ""} aria-pressed={layout === "table"} onClick={() => setLayout("table")}>Table</button>
    </div>
  );
  if (layout === "cards") return <div className="page live lc-wrap"><Lineup s={s} pregame={pregame} switcher={switcher} /></div>;
  return (
    <div className="page live">
      {switcher}
      <LiveHeader s={s} />
      {pregame ? <div className="roles">{roles.map(([r, n, h]) => <span key={r} className={n || h ? "" : "zero"} title={h ? `${n} locked, ${h} hovering` : `${n} locked`}><b>{n}</b>{r}{h ? <i className="hov-n">+{h} hovering</i> : null}</span>)}</div> : null}
      {live.ffa ? <TeamTable side="enemy" title="Players" players={ffaOrder(everyone)} everyone={everyone} tops={tops} /> : <>
      <TeamTable side="ally" title="Your team" players={live.ally} everyone={[...live.ally, ...live.enemy]} tops={tops} pregame={pregame} />
      {live.enemy.length ? <TeamTable side="enemy" title="Enemy team" players={live.enemy} everyone={[...live.ally, ...live.enemy]} tops={tops} /> : <div className="enemy-hidden">Enemy team appears when the match loads</div>}
      </>}
    </div>
  );
}


/* ------------------------------------------------------------ live: pick assist */

const ROLES = ["Duelist", "Initiator", "Controller", "Sentinel"] as const;

/**
 * Agent select: what your team is missing, your own record on this map by agent,
 * and what your teammates usually play. Uses data Radian already has.
 */
function PickAssist({ s }: { s: Snapshot }) {
  const live = s.live;
  const map = live.map || "";
  const locked = live.ally.filter((p) => isLocked(p));
  const have = new Set(locked.map((p) => roleOf(p.agent)));
  const missing = ROLES.filter((r) => !have.has(r));
  const mine = myMatches(s).filter((m) => m.map === map && m.mode !== "Deathmatch" && (m.result === "W" || m.result === "L"));
  const byAgent = new Map<string, { games: number; wins: number; k: number; d: number }>();
  for (const m of mine) {
    const a = byAgent.get(m.agent) || { games: 0, wins: 0, k: 0, d: 0 };
    const x = parseKda(m.kda);
    a.games += 1; a.wins += m.result === "W" ? 1 : 0; a.k += x.k; a.d += x.d;
    byAgent.set(m.agent, a);
  }
  const takenByOthers = new Set(live.ally.filter((p) => !p.self && isLocked(p)).map((p) => p.agent));
  const picks = [...byAgent.entries()]
    .filter(([a]) => !takenByOthers.has(a))
    .map(([agent, a]) => ({ agent, ...a, wr: Math.round((a.wins / a.games) * 100), role: roleOf(agent) }))
    .sort((x, y) => Number(missing.includes(y.role as typeof ROLES[number])) - Number(missing.includes(x.role as typeof ROLES[number])) || y.games - x.games || y.wr - x.wr)
    .slice(0, 5);
  const mates = live.ally.filter((p) => !p.self && (p.mains || []).length);
  return (
    <section className="pa" aria-label="Pick assist">
      <div className="pa-col">
        <h3>Team needs</h3>
        {missing.length ? (
          <div className="pa-roles">{missing.map((r) => <span key={r} className="pa-role"><RoleIcon role={r} size={14} />{r}</span>)}</div>
        ) : <p className="pa-none">Every role is covered.</p>}
        <p className="pa-note">Counts locked agents only.</p>
      </div>
      <div className="pa-col wide">
        <h3>Your agents on {map || "this map"}</h3>
        {picks.length ? (
          <div className="pa-picks">
            {picks.map((p) => (
              <div key={p.agent} className="pa-pick">
                <img src={agentImg(p.agent)} alt="" width={36} height={36} />
                <span className="pa-pick-name"><b>{p.agent}</b><small><RoleIcon role={p.role} size={11} />{p.role}{missing.includes(p.role as typeof ROLES[number]) ? <em>fills a gap</em> : null}</small></span>
                <span className="pa-pick-num"><b className={p.wr >= 55 ? "up" : p.wr <= 45 ? "down" : ""}>{p.wr}%</b><small>{p.wins}–{p.games - p.wins}</small></span>
                <span className="pa-pick-num"><b>{p.d ? (p.k / p.d).toFixed(2) : p.k}</b><small>K/D</small></span>
              </div>
            ))}
          </div>
        ) : <p className="pa-none">{mine.length ? "Your agents here are already taken." : `No games on ${map || "this map"} yet.`}</p>}
      </div>
      <div className="pa-col">
        <h3>Teammates usually play</h3>
        {mates.length ? mates.map((p) => (
          <div key={p.id || p.name} className="pa-mate">
            <b>{p.name || "Teammate"}</b>
            <span>{(p.mains || []).map((m) => <span key={m.agent} title={`${m.games} games this act, ${m.wins} won`}><img src={agentImg(m.agent)} alt="" width={20} height={20} />{m.agent}</span>)}</span>
          </div>
        )) : <p className="pa-none">Shows once your teammates' stats load.</p>}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ live: lineup */

/** Role icons, drawn so they don't depend on Riot's art. */
const ROLE_ICON: Record<string, ReactNode> = {
  Duelist: <path d="M5 19L19 5M14 5h5v5" />,
  Sentinel: <path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z" />,
  Initiator: <><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" /></>,
  Controller: <><circle cx="12" cy="12" r="8" /><path d="M4 12h16" /></>,
};
const ROLE_COLOR: Record<string, string> = { Duelist: "#ff9f5a", Sentinel: "#62d6a3", Initiator: "#e6c35a", Controller: "#9a8cff" };
/** Riot's role icon, with a drawn stand-in while it loads or if it can't. */
function RoleIcon({ role, size = 12 }: { role: string; size?: number }) {
  const [gone, setGone] = useState(false);
  const d = ROLE_ICON[role];
  if (!d) return null;
  if (!gone) return <Img srcs={roleIcon(role)} className="role-ic" alt={role} width={size} height={size} onGone={setGone} />;
  return <svg className="role-ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={ROLE_COLOR[role]} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={role}>{d}</svg>;
}
/** Deathmatch: you first, then everyone by rank. */
const ffaOrder = (ps: Player[]) => [...ps].sort((a, b) => Number(!!b.self) - Number(!!a.self) || rankValue(b.rank) - rankValue(a.rank));
const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
const lcKey = (p: Player, side: string, i: number) => p.id || riotId(p) || `${side}${i}`;
const lcAgent = (p: Player) => (p.agent && p.agent !== "—" ? p.agent : "");
const lcForm = (p: Player) => [...(p.recent || [])].slice(0, 10).reverse();
/** The warning a card shows, most serious first. Red ones mark the card. */
function lcWarnings(p: Player, everyone: Player[]) {
  const ns = notes(p, everyone);
  const rank = (n: Note) => (n.kind === "flag" ? 0 : n.c === "bad" ? 1 : n.c === "warn" ? 2 : 9);
  return ns.filter((n) => rank(n) < 9).sort((a, b) => rank(a) - rank(b));
}
const lcWarnColor = (n: Note) => (n.kind === "flag" ? "#ff5a6a" : n.c === "bad" ? "#ff7a85" : "#ffc35a");
/** Your history with this player: how often they've been in your games, and your record. */
function lcPast(p: Player, side: "ally" | "enemy") {
  const seen = p.seen || 0, w = p.h2hWins || 0, l = p.h2hLosses || 0;
  if (p.self || (!seen && !(w + l))) return null;
  const together = side === "ally";
  const games = w + l;
  const rec = games ? `${w}–${l}` : "";
  const recLabel = together ? "together" : "vs them";
  const tone = !games ? "" : w > l ? "up" : w < l ? "down" : "";
  const tip = [
    seen ? `In ${seen} of your earlier games${p.seenLast ? `, most recently ${p.seenLast}` : ""}.` : "",
    games ? (together ? `On the same team as you: ${w} won, ${l} lost.` : `Against you: you won ${w}, lost ${l}.`) : "",
  ].filter(Boolean).join(" ");
  return { seen, w, l, games, rec, recLabel, tone, tip, together };
}
const isPastNote = (n: Note) => n.kind === "info" && (/^Met \d+×$/.test(n.t) || /^You \d+–\d+ vs$/.test(n.t));
function lcScore(p: Player) {
  if (isUnranked(p)) return null;
  const v = rankValue(p.rank);
  return v < 0 ? null : v + (v >= IMMORTAL ? Math.min(2.9, (p.rr || 0) / 200) : Math.min(99, p.rr || 0) / 100);
}

function LcStrip({ p }: { p: Player }) {
  const f = lcForm(p);
  if (!f.length) return <span className="lc-strip none" aria-hidden />;
  return <span className="lc-strip" aria-label={`Last ${f.length}: ${f.join("")}`}>{f.map((r, i) => <i key={i} className={r} />)}</span>;
}

/** The notes section at the bottom of a card: warnings (hover for why), then your history with them. */
function LcNotes({ p, side, everyone }: { p: Player; side: "ally" | "enemy"; everyone: Player[] }) {
  const ws = lcWarnings(p, everyone).filter((n) => n.kind !== "flag");
  // Grey notes too, like "Win-trade history" (a partner who isn't in this game).
  const other = notes(p, everyone).filter((n) => (n.kind === "info" || (n.kind === "spot" && !n.c)) && !isPastNote(n));
  const past = lcPast(p, side);
  const all = [...ws, ...other];
  const room = past ? 2 : 3;
  const shown = all.slice(0, room);
  const more = all.length - shown.length;
  return (
    <div className="lc-notes" aria-label="Notes">
      {shown.map((n) => (
        <Tip key={n.t} wide text={n.tip}>
          <span className={`lc-note ${n.kind === "info" || !n.c ? "info" : ""}`} style={n.kind === "info" || !n.c ? undefined : { color: lcWarnColor(n) }}><i />{n.t}{more > 0 && n === shown[shown.length - 1] ? <em className="lc-more">+{more}</em> : null}</span>
        </Tip>
      ))}
      {past ? (
        <Tip wide text={past.tip}>
          <span className="lc-past">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5M12 7v5l3 2" /></svg>
            <span>{past.seen ? <><span className="lc-long">In {past.seen} of your games</span><span className="lc-short">{past.seen} past games</span></> : "Played before"}</span>
            {past.games ? <b className={past.tone}>{past.rec}<small> {past.recLabel}</small></b> : null}
          </span>
        </Tip>
      ) : null}
      {!shown.length && !past && !PUBLIC ? <span className="lc-note none">No notes</span> : null}
    </div>
  );
}

function LcCard({ p, side, best, linked, pc, partyLabel, open, onOpen, everyone, pregame }: { p: Player; side: "ally" | "enemy"; best: boolean; linked: boolean; pc: string; partyLabel: string; open: boolean; onOpen: () => void; everyone: Player[]; pregame: boolean }) {
  const role = roleOf(p.agent);
  const ws = lcWarnings(p, everyone);
  const flagged = !!ws[0] && ws[0].kind === "flag";
  const flags = ws.filter((n) => n.kind === "flag").map((n) => n.t);
  const unr = isUnranked(p);
  const noGames = noRankedGames(p);
  const loading = p.statsLoaded === false && !noGames;
  const picking = pregame && !hasAgent(p);
  const hovering = pregame && isHovering(p);
  const frame = open ? "#eef1f6" : flagged ? "#ff5a6aaa" : pc ? `${pc}a6` : p.self ? "#3fd0e699" : "rgba(255,255,255,.09)";
  const num = (label: string, v: string, tone: string, star = false) => (
    <span className="lc-num"><span>{label}</span><span><b className={tone}>{v}</b>{star ? <svg width="9" height="9" viewBox="0 0 24 24" fill="#f2c14e" aria-label="Best on team" role="img"><path d="M12 2l3 7 7 .6-5.4 4.6L18.2 22 12 18l-6.2 4 1.6-7.8L2 9.6 9 9z" /></svg> : null}</span></span>
  );
  return (
    <button type="button" className={`lc ${pc ? "in-party" : ""}`} style={pc ? { ["--pc" as string]: pc } : undefined} onClick={onOpen} aria-label={`Details for ${p.name || "player"}`} aria-expanded={open}>
      <div className="lc-frame" style={{ background: frame }}>
        <article className="lc-card">
          {flags.length ? <span className="lc-ribbon" aria-label={`Flagged: ${flags.join(", ")}`}><svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M5 2h2v20H5zM8 3h11l-2.5 4.5L19 12H8z" /></svg>{flags.join(" · ")}</span> : null}
          <div className={`lc-banner ${side} ${flags.length ? "flagged" : ""}`} style={{ ["--role" as string]: ROLE_COLOR[role] || "#7a8499" }}>
            {p.card ? <Img srcs={[cardWide(p.card)]} className="lc-cardart" alt="" /> : null}
            <span className={`lc-face ${side}`} aria-hidden>{picking || !lcAgent(p) ? <span>?</span> : <Img srcs={[agentImg(p.agent)]} alt="" />}</span>
            <span className="lc-agent"><b className={(lcAgent(p) || "").length >= 8 ? "long" : ""}>{picking ? "Picking…" : lcAgent(p) || "—"}</b><span>{role ? <><RoleIcon role={role} size={13} />{role}</> : "No agent yet"}{hovering ? <em> · hovering</em> : null}</span></span>
            {p.self ? <span className="lc-you">YOU</span> : null}
          </div>
          <div className={`lc-body ${p.alias ? "has-alias" : ""}`}>
            <span className="lc-who"><span className="lc-name">{pc ? <i className="lc-dot" title={partyLabel} /> : null}<b>{p.name || "Unknown"}</b>{p.tag ? <span>#{p.tag}</span> : null}</span>
            {p.alias ? <span className={`lc-alias ${pc ? "dotted" : ""}`} title="Your alias">{p.alias}</span> : null}</span>
            <span className="lc-rank"><Emblem name={unr ? "" : p.rank} size={34} /><span>
              <b style={{ color: unr ? "#a9b8d4" : rankColor(p.rank) }}>{unr ? "Unranked" : <><span className="lc-long">{rankFull(p.rank)}</span><span className="lc-short">{rankShort(p.rank)}</span></>}</b>
              <small title={unr ? placedText(p, true) : undefined}>{unr ? placedText(p) : <>{p.rr} RR{p.rrDelta ? <em className={p.rrDelta > 0 ? "up" : "down"}> {signed(p.rrDelta)}</em> : null}</>}</small>
            </span>
            {p.peak && rankValue(p.peak) >= 0 ? (
              <span className="lc-pk" title={`Peak rank: ${rankFull(p.peak)}${p.peakWhen ? `, reached in ${p.peakWhen}` : ""}`}>
                <small>Peak</small>
                <b style={{ color: rankColor(p.peak) }}>{rankShort(p.peak)}</b>
                {p.peakWhen ? <small>{p.peakWhen}</small> : null}
              </span>
            ) : null}
            </span>
            <span className="lc-stats">
              {noGames ? <span className="lc-wait">No recent ranked games</span>
                : loading ? <>{["K/D", "HS", "Win"].map((k) => <span key={k} className="lc-num skel-num" aria-label={`${k} loading`}><span>{k}</span><span><i className="skel" /></span></span>)}</>
                : <>{num("K/D", p.kd != null ? p.kd.toFixed(2) : "—", toneOf(p.kd, 1.15, 0.9), best)}{num("HS", p.hs != null ? `${Math.round(p.hs)}%` : "—", toneOf(p.hs, 26, 16))}{num("Win", p.wr != null ? `${Math.round(p.wr)}%` : "—", toneOf(p.wr, 55, 45))}</>}
            </span>
            <LcStrip p={p} />
          </div>
          <LcNotes p={p} side={side} everyone={everyone} />
        </article>
      </div>
      {linked ? <span className="lc-link" aria-hidden /> : null}
    </button>
  );
}

const LC_PARTY = ["#b48cff", "#ff8fd6"];
const LC_STACK: Record<number, string> = { 2: "duo", 3: "trio", 4: "4-stack", 5: "full stack" };
/** Runs of cards in the same party (2 or more), in row order. */
function lcParties(rows: Player[]) {
  const out: { k: number; start: number; n: number; mine: boolean; color: string; label: string }[] = [];
  rows.forEach((p, i) => {
    const k = p.partyIndex || 0;
    if (!k) return;
    const g = out[out.length - 1];
    if (g && g.k === k && g.start + g.n === i) g.n++;
    else out.push({ k, start: i, n: 1, mine: false, color: "", label: "" });
    if (p.self) out[out.length - 1].mine = true;
  });
  return out.filter((g) => g.n >= 2).map((g, j) => {
    const size = LC_STACK[g.n] || `${g.n}-stack`;
    return { ...g, color: LC_PARTY[j % LC_PARTY.length], label: g.mine ? `Your ${size}` : size[0].toUpperCase() + size.slice(1) };
  });
}

function LcRow({ rows, side, open, setOpen, everyone, pregame }: { rows: Player[]; side: "ally" | "enemy"; open: string; setOpen: (k: string) => void; everyone: Player[]; pregame: boolean }) {
  const best = Math.max(-1, ...rows.map((p) => (p.statsLoaded === false || noRankedGames(p) ? -1 : p.kd ?? -1)));
  const parties = lcParties(rows);
  const partyAt = (i: number) => parties.find((g) => i >= g.start && i < g.start + g.n);
  return (
    <div className="lc-rowwrap">
      {parties.length ? (
        <div className="lc-parties">
          {parties.map((g) => (
            <span key={g.k} className="lc-party" style={{ gridColumn: `${g.start + 1} / span ${g.n}`, ["--pc" as string]: g.color }}>
              <i /><b><svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="9" cy="8" r="3.6" /><path d="M2.5 20c0-3.6 2.9-6.3 6.5-6.3s6.5 2.7 6.5 6.3z" /><circle cx="16.5" cy="8.6" r="3" opacity=".7" /><path d="M15.6 13.8c3.4-.2 6 2.3 6 5.6v.6h-4.3c0-2.5-.6-4.5-1.7-6.2z" opacity=".7" /></svg>{g.label}</b><i />
            </span>
          ))}
        </div>
      ) : null}
      <div className="lc-row">
        {rows.map((p, i) => {
          const k = lcKey(p, side, i);
          const g = partyAt(i);
          return <LcCard key={k} p={p} side={side} best={best > 0 && p.kd === best} linked={!!g && i < g.start + g.n - 1}
            pc={g ? g.color : ""} partyLabel={g ? `${g.label}: queued together` : ""}
            open={open === k} onOpen={() => setOpen(open === k ? "" : k)} everyone={everyone} pregame={pregame} />;
        })}
      </div>
    </div>
  );
}

function LcLabel({ title, side, players }: { title: string; side: "ally" | "enemy"; players: Player[] }) {
  const roles = ["Duelist", "Initiator", "Controller", "Sentinel"].map((r) => [r, players.filter((p) => roleOf(p.agent) === r).length] as const).filter(([, n]) => n);
  return (
    <span className="lc-label">
      <h2 className={side}>{title}</h2>
      <span className="lc-comp" aria-label={roles.map(([r, n]) => `${n} ${r}${n === 1 ? "" : "s"}`).join(", ")}>{roles.map(([r, n]) => <Tip key={r} text={`${n} ${r}${n === 1 ? "" : "s"}`}><span className="lc-role"><RoleIcon role={r} size={14} />{n}</span></Tip>)}</span>
    </span>
  );
}

/** Team against team on each stat, with the biggest edges behind the win chance. */
function LcCompare({ ally, enemy }: { ally: Player[]; enemy: Player[] }) {
  if (!enemy.length) return <div className="lc-compare wait">Team comparison shows when the enemy team loads</div>;
  const clamp = (x: number) => Math.max(8, Math.min(92, x));
  const ranked = (ps: Player[]) => ps.map(lcScore).filter((v): v is number => v != null);
  const ra = ranked(ally), re = ranked(enemy);
  const ar = avgRank(ally), er = avgRank(enemy);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);
  const rd = ra.length && re.length ? mean(ra)! - mean(re)! : null;
  const kdA = avg(ally, "kd"), kdE = avg(enemy, "kd"), hsA = avg(ally, "hs"), hsE = avg(enemy, "hs"), wrA = avg(ally, "wr"), wrE = avg(enemy, "wr");
  const rows: { label: string; a: string; e: string; share: number | null }[] = [
    { label: "Rank", a: ar ? rankShort(ar) : "—", e: er ? rankShort(er) : "—", share: rd == null ? null : clamp(50 + rd * 8) },
    { label: "K/D", a: kdA != null ? kdA.toFixed(2) : "—", e: kdE != null ? kdE.toFixed(2) : "—", share: kdA != null && kdE != null ? clamp(50 + (kdA - kdE) * 100) : null },
    { label: "HS", a: hsA != null ? `${Math.round(hsA)}%` : "—", e: hsE != null ? `${Math.round(hsE)}%` : "—", share: hsA != null && hsE != null ? clamp(50 + (hsA - hsE) * 4) : null },
    { label: "Win", a: wrA != null ? `${Math.round(wrA)}%` : "—", e: wrE != null ? `${Math.round(wrE)}%` : "—", share: wrA != null && wrE != null ? clamp(50 + (wrA - wrE) * 3) : null },
  ];
  return (
    <Tip wide block text={<H2HTip ally={ally} enemy={enemy} />}>
    <div className="lc-compare" tabIndex={0} aria-label="Team against team. Hover for the full head-to-head">
      {rows.map((r) => (
        <span key={r.label} className="lc-cmp-team">
          <span><b className="ally">{r.a}</b><span>{r.label}</span><b className="enemy">{r.e}</b></span>
          <span className="lc-split" aria-hidden>{r.share != null ? <><i className="ally" style={{ width: `${r.share}%` }} /><i className="enemy" /></> : <i className="none" />}</span>
        </span>
      ))}
    </div>
    </Tip>
  );
}

/** Why one team's win chance is what it is, from that team's side: what helps them first, then what holds them back. */
function SideWinTip({ w, side }: { w: NonNullable<ReturnType<typeof winChance>>; side: "ally" | "enemy" }) {
  const sign = side === "ally" ? 1 : -1;
  const pct = side === "ally" ? Math.round(w.p * 100) : 100 - Math.round(w.p * 100);
  const rows = w.factors.map((f) => ({ key: f.key, label: f.label, pts: toPts(f.logit) * sign })).sort((a, b) => b.pts - a.pts);
  const helps = rows.filter((r) => r.pts > 0), hurts = rows.filter((r) => r.pts < 0).reverse();
  const who = side === "ally" ? "your team" : "the enemy team";
  const word = (l: string) => (/[A-Z].*[A-Z/]/.test(l) ? l : l.toLowerCase()); // K/D stays K/D
  const names = (rs: typeof rows) => rs.slice(0, 2).map((r) => word(r.label)).join(" and ");
  return (
    <div className={`ftip side-tip ${side}`}>
      <div className="ftip-head"><b>{side === "ally" ? "Your" : "Their"} {pct}% chance to win</b><span>{pct > 50 ? "Favoured" : pct < 50 ? "Underdogs" : "Even"}</span></div>
      <p>
        {helps.length ? <>Helping {who} most: <b>{names(helps)}</b>. </> : null}
        {hurts.length ? <>Holding {side === "ally" ? "you" : "them"} back: <b>{names(hurts)}</b>.</> : null}
        {!helps.length && !hurts.length ? "Both teams are level on everything Radian counts." : null}
      </p>
      <div className="ftip-sum">
        {rows.map((r) => <div key={r.key}><span>{r.label}</span><b className={r.pts > 0 ? "up" : r.pts < 0 ? "down" : ""}>{r.pts > 0 ? `+${r.pts}%` : r.pts < 0 ? `−${-r.pts}%` : "even"}</b></div>)}
      </div>
      <div className="ftip-foot">Starts at 50%. Each line is how much it moves {side === "ally" ? "your" : "their"} chance. Data: {w.known} of {w.players} players have act stats{w.known ? `, ${Math.round(w.avgGames)} games each on average` : ""}. Not a guarantee: one good player can swing any game.</div>
    </div>
  );
}

/** The head-to-head behind the middle panel: every team stat side by side, and who's ahead. */
function H2HTip({ ally, enemy }: { ally: Player[]; enemy: Player[] }) {
  const ranked = (ps: Player[]) => ps.map(lcScore).filter((v): v is number => v != null);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);
  const ra = mean(ranked(ally)), re = mean(ranked(enemy));
  const form = (ps: Player[]) => { const f = ps.flatMap((p) => luFormOf(p)); return f.length ? Math.round((f.filter((r) => r === "W").length / f.length) * 100) : null; };
  const stack = (ps: Player[]) => { const m = new Map<number, number>(); ps.forEach((p) => { if (p.partyIndex) m.set(p.partyIndex, (m.get(p.partyIndex) || 0) + 1); }); const n = Math.max(0, ...m.values()); return n >= 2 ? `${n}-stack` : "Solo"; };
  const flagged = (ps: Player[]) => ps.filter((p) => (p.flags || []).length).length;
  const best = (ps: Player[]) => { const c = ps.filter((p) => p.kd != null && p.statsLoaded !== false && !noRankedGames(p)); return c.length ? c.reduce((a, b) => (b.kd! > a.kd! ? b : a)) : null; };
  const lead = (a: number | null, e: number | null, fmt: (d: number) => string, hiGood = true) => {
    if (a == null || e == null) return <em>—</em>;
    const d = a - e;
    if (Math.abs(d) < 1e-9 || fmt(Math.abs(d)) === fmt(0)) return <em>Even</em>;
    const you = hiGood ? d > 0 : d < 0;
    return <em className={you ? "up" : "down"}>{you ? "You" : "Them"} +{fmt(Math.abs(d))}</em>;
  };
  const num = (v: number | null, f: (x: number) => string) => (v == null ? "—" : f(v));
  const kdA = avg(ally, "kd"), kdE = avg(enemy, "kd"), hsA = avg(ally, "hs"), hsE = avg(enemy, "hs"), wrA = avg(ally, "wr"), wrE = avg(enemy, "wr"), fA = form(ally), fE = form(enemy);
  const ar = avgRank(ally), er = avgRank(enemy);
  const ba = best(ally), be = best(enemy);
  const row = (label: string, a: ReactNode, e: ReactNode, who: ReactNode) => <div className="h2h-row"><span>{label}</span><b className="ally">{a}</b><b className="enemy">{e}</b>{who}</div>;
  return (
    <div className="ftip h2h">
      <div className="ftip-head"><b>Head-to-head</b><span>Team averages</span></div>
      <div className="h2h-row head"><span /><b className="ally">You</b><b className="enemy">Them</b><em>Ahead</em></div>
      {row("Rank", ar ? rankShort(ar) : "—", er ? rankShort(er) : "—", lead(ra, re, (d) => `${Math.round(d)} div`))}
      {row("K/D", num(kdA, (x) => x.toFixed(2)), num(kdE, (x) => x.toFixed(2)), lead(kdA, kdE, (d) => d.toFixed(2)))}
      {row("Headshots", num(hsA, (x) => `${Math.round(x)}%`), num(hsE, (x) => `${Math.round(x)}%`), lead(hsA, hsE, (d) => `${Math.round(d)}%`))}
      {row("Act win rate", num(wrA, (x) => `${Math.round(x)}%`), num(wrE, (x) => `${Math.round(x)}%`), lead(wrA, wrE, (d) => `${Math.round(d)}%`))}
      {row("Last 10 wins", num(fA, (x) => `${x}%`), num(fE, (x) => `${x}%`), lead(fA, fE, (d) => `${Math.round(d)}%`))}
      {row("Biggest party", stack(ally), stack(enemy), <em />)}
      {row("Flagged", String(flagged(ally)), String(flagged(enemy)), <em />)}
      {row("Best K/D", ba ? `${lcAgent(ba) || ba.name} ${ba.kd!.toFixed(2)}` : "—", be ? `${lcAgent(be) || be.name} ${be.kd!.toFixed(2)}` : "—", lead(ba?.kd ?? null, be?.kd ?? null, (d) => d.toFixed(2)))}
      <div className="ftip-foot">Averages leave out players whose stats haven't loaded or who have no ranked games this act.</div>
    </div>
  );
}
const luFormOf = (p: Player) => [...(p.recent || [])].slice(0, 10);

function LcCmp({ label, v, text, max, lob, hi, lo, kd = false }: { label: string; v: number | null | undefined; text: string; max: number; lob: number | null; hi: number; lo: number; kd?: boolean }) {
  if (v == null) return null;
  const tone = toneOf(v, hi, lo);
  const gap = lob == null ? null : kd ? Math.round((v - lob) * 100) / 100 : Math.round(v - lob);
  const diff = gap == null ? "" : gap === 0 ? "same as lobby" : `${gap > 0 ? "+" : "−"}${kd ? Math.abs(gap).toFixed(2) : `${Math.abs(gap)}%`} vs lobby`;
  return (
    <div className="lc-cmp">
      <span><span>{label}</span><span><b className={tone}>{text}</b> <span>{diff}</span></span></span>
      <span className="lc-cmp-bar" aria-hidden><i className={tone} style={{ width: `${Math.min(100, (v / max) * 100)}%` }} />{lob != null ? <i className="lob" style={{ left: `${Math.min(100, (lob / max) * 100)}%` }} /> : null}</span>
    </div>
  );
}

function LcDrawer({ p, side, everyone, onClose, onStep }: { p: Player; side: "ally" | "enemy"; everyone: Player[]; onClose: () => void; onStep: (d: number) => void }) {
  const role = roleOf(p.agent);
  const ns = notes(p, everyone);
  const past = lcPast(p, side);
  const shownNotes = ns.filter((n) => !isPastNote(n));
  const partner = everyone.find((o) => o.id && o.id === p.wintrade?.partnerId);
  const boxRef = useRef<HTMLElement | null>(null);
  // Clicking anywhere outside the panel closes it. Cards are left to their own
  // click, which switches player (or closes it when it's the same card).
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t || !t.isConnected || boxRef.current?.contains(t) || t.closest(".lc")) return;
      onClose();
    };
    document.addEventListener("pointerdown", down, true);
    return () => document.removeEventListener("pointerdown", down, true);
  }, [onClose]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onStep(1);
      else if (e.key === "ArrowLeft") onStep(-1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose, onStep]);
  const noteColor = (n: Note) => (n.kind === "flag" || n.c === "bad" ? "#ff7a85" : n.c === "warn" ? "#ffc35a" : "#b4bccb");
  const mirror = p.wintrade && !p.wintrade.detail ? wtMirror(p, everyone) : undefined;
  const wt = p.wintrade?.detail ? { p, partner } : mirror ? { p: mirror, partner: p } : null;
  const partyWith = side === "ally" && !p.self && everyone.some((o) => o.self && o.partyIndex === p.partyIndex) ? "you" : "a teammate";
  return createPortal(
    <aside ref={boxRef} className="lc-drawer" aria-label={`${p.name} details`}>
      <div className={`lc-d-head ${side}`} style={{ ["--role" as string]: ROLE_COLOR[role] || "#7a8499" }}>
        {p.card ? <Img srcs={[cardWide(p.card)]} className="lc-cardart" alt="" /> : null}
        <button type="button" className="lc-close" onClick={onClose} aria-label="Close"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        <span className="lc-d-title">{lcAgent(p) ? <span className={`lc-face big ${side}`} aria-hidden><Img srcs={[agentImg(p.agent)]} alt="" /></span> : null}<b>{lcAgent(p) || "No agent yet"}</b></span>
        <span>{role ? <><RoleIcon role={role} size={14} />{role} · </> : null}{side === "ally" ? "Your team" : "Enemy team"}</span>
      </div>
      <div className="lc-d-body">
        <div className="lc-d-name">
          <span><b>{p.name || "Unknown"}</b>{p.tag ? <span>#{p.tag}</span> : null}{p.name && p.tag ? <CopyBoxes text={riotId(p)} /> : null}{p.name && p.tag ? <span className="lc-d-sites"><SiteLink site="tracker" p={p} /><SiteLink site="vtl" p={p} /></span> : null}</span>
          {p.alias ? <span className="lc-d-alias" title="Your alias">{p.alias}</span> : null}
          <span className="lc-d-meta"><span>{p.levelHidden ? "Level hidden" : p.level ? `Level ${p.level}` : ""}</span>{p.partyIndex ? <span className="lc-d-party"><i />Queued with {partyWith}</span> : null}</span>
        </div>
        <div className="lc-d-panel">
          <div className="lc-d-rank"><Emblem name={isUnranked(p) ? "" : p.rank} size={44} /><span>
            <b style={{ color: isUnranked(p) ? "#a9b8d4" : rankColor(p.rank) }}>{isUnranked(p) ? "Unranked" : rankFull(p.rank)}</b>
            <small>{isUnranked(p) ? placedText(p, true) : `${p.rr} RR`}{p.peak ? ` · peak ${rankShort(p.peak)}${p.peakWhen ? ` (${p.peakWhen})` : ""}` : ""}{p.leaderboard ? ` · #${p.leaderboard}` : ""}</small>
          </span></div>
          <div className="lc-d-stats">
            {noRankedGames(p) ? <p>No recent ranked games, so there are no stats yet.</p>
              : p.statsLoaded === false ? <p>Their K/D, headshots and win rate are still loading.</p>
              : <>
                <LcCmp label="K/D" v={p.kd} text={p.kd?.toFixed(2) || ""} max={2} lob={avg(everyone, "kd")} hi={1.15} lo={0.9} kd />
                <LcCmp label="Headshots" v={p.hs} text={`${Math.round(p.hs || 0)}%`} max={40} lob={avg(everyone, "hs")} hi={26} lo={16} />
                <LcCmp label={p.games ? `Win rate · ${p.games} games` : (p.recent || []).length ? `Win rate · last ${(p.recent || []).length}` : "Win rate"} v={p.wr} text={`${Math.round(p.wr || 0)}%`} max={100} lob={avg(everyone, "wr")} hi={55} lo={45} />
              </>}
          </div>
          <div className="lc-d-last"><span>{PUBLIC ? `Last ${lcForm(p).length || ""}`.trim() : "Last 10"}</span>{lcForm(p).length ? <LcStrip p={p} /> : <em>No recent ranked games</em>}</div>
        </div>
        
        {PUBLIC ? null : <><div className="lc-d-sec">
          <span className="lc-d-h">Notes</span>
          <ul>{shownNotes.length ? shownNotes.map((n) => {
            const why = wtNoteWhy(n, p, everyone);
            return (
              <li key={n.t}>
                <Tip wide text={n.tip}><span className="lc-d-note"><i style={{ background: noteColor(n) }} />{n.t}<em>{!why.length && n.tip && typeof n.tip === "string" ? n.tip : ""}</em></span></Tip>
                {why.length ? <ul className="lc-d-why">{why.map((t) => <li key={t}>{t}</li>)}</ul> : null}
              </li>
            );
          }) : <li className="lc-d-quiet">Nothing noted about this player.</li>}</ul>
          {wt ? <details className="lc-d-more"><summary>Full win-trade check</summary><WintradeCard p={wt.p} partner={wt.partner} /></details> : null}
        </div>
        <div className="lc-d-sec">
          <span className="lc-d-h">History with you</span>
          {past ? (
            <div className="lc-d-past">
              {past.games ? <div className="lc-d-rec">
                <b className={past.tone}>{past.w}<span>–</span>{past.l}</b>
                <span><span>{past.together ? "Your record on the same team" : "Your record against them"}</span><small>{past.w} won · {past.l} lost</small></span>
              </div> : null}
              {past.games ? <span className="lc-d-recbar" aria-hidden><i className="w" style={{ flex: past.w || 0.001 }} /><i className="l" style={{ flex: past.l || 0.001 }} /></span> : null}
              <span className="lc-d-quiet">{past.seen ? `In ${past.seen} of your earlier games${p.seenLast ? `, most recently ${p.seenLast}` : ""}.` : "You've played them before."}</span>
            </div>
          ) : <span className="lc-d-quiet">{p.self ? "This is you." : "First time you've played with them."}</span>}
        </div></>}
        {!p.self && !PUBLIC ? (
          <div className="lc-d-sec">
            <span className="lc-d-h">Only you see these</span>
            <div className="lc-d-field"><span>Alias</span><AliasEdit p={p} /></div>
            <div className="lc-d-field"><span>Private note</span><PrivateNoteEdit p={p} /></div>
          </div>
        ) : null}
      </div>
    </aside>,
    document.body,
  );
}

function Lineup({ s, pregame, switcher }: { s: Snapshot; pregame: boolean; switcher: ReactNode }) {
  const live = { ...s.live, ally: orderByParty(s.live.ally), enemy: orderByParty(s.live.enemy) };
  const everyone = [...live.ally, ...live.enemy];
  const [open, setOpen] = useState("");
  const order = [...live.ally.map((p, i) => ({ p, side: "ally" as const, k: lcKey(p, "ally", i) })), ...live.enemy.map((p, i) => ({ p, side: "enemy" as const, k: lcKey(p, "enemy", i) }))];
  const picked = order.find((o) => o.k === open) || null;
  const w = live.enemy.length ? winChance(live.ally, live.enemy, live.map) : null;
  const pct = w && featureOn(s, "winChance") ? Math.round(w.p * 100) : null;
  const scene = sceneOf(s);
  const aAvg = avgRank(live.ally), eAvg = avgRank(live.enemy);
  const lead = pct == null ? 0 : pct > 50 ? 1 : pct < 50 ? -1 : 0;
  const edges = w && lead ? w.factors.map((f) => ({ label: f.label.toLowerCase(), pts: toPts(f.logit) * lead })).filter((f) => f.pts > 0).sort((x, y) => y.pts - x.pts).slice(0, 2) : [];
  const edgeText = (side: number) => (lead === side && edges.length ? <span className="lc-edge">{edges.map((e) => `${e.label} +${e.pts}`).join(" · ")}</span> : null);
  const step = useCallback((d: number) => setOpen((cur) => {
    const i = order.findIndex((o) => o.k === cur);
    return order.length ? order[(i + d + order.length) % order.length].k : "";
  }), [order.map((o) => o.k).join("|")]);
  const close = useCallback(() => setOpen(""), []);
  // Opening a player widens the Radian window by the panel's width, so the cards keep
  // their size; the page makes room for the panel (.lc-drawer-open in the CSS).
  const panelOpen = !!picked;
  useLayoutEffect(() => {
    if (!panelOpen) return;
    document.body.classList.add("lc-drawer-open");
    void win("panel-open-400");
    return () => {
      document.body.classList.remove("lc-drawer-open");
      void win("panel-close");
    };
  }, [panelOpen]);
  // Size steps for the cards. Done in script because Radian's built-in browser
  // doesn't support CSS container queries, and the details panel changes the width.
  const pageRef = useRef<HTMLDivElement | null>(null);
  const [steps, setSteps] = useState("");
  useLayoutEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      setSteps([1259, 1159, 1110, 900].filter((n) => w <= n).map((n) => `w${n}`).join(" "));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className={`lc-page ${steps}`} ref={pageRef}>
      <section className="lc-top" aria-label="Match">
        <span className="lc-map">{live.map || live.title}</span>
        <span className="lc-chips">
          <span className={`lc-chip live ${scene}`}><i />{scene === "ingame" ? "Live" : "Agent select"}</span>
          {live.side ? <span className="lc-chip side"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{live.side === "ATK" ? <path d="M5 12h14M13 6l6 6-6 6" /> : <path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z" />}</svg>{live.side === "ATK" ? "Attacking first" : "Defending first"}</span> : null}
          {live.mode ? <span className="lc-chip">{live.mode}</span> : null}
          {live.server ? <span className="lc-chip">{live.server}</span> : null}
        </span>
        {switcher}
      </section>
      {s.live.ffa ? <>
        <section className="lc-mid ffa" aria-label="Players">
          <span className="lc-side ally"><LcLabel title={`Players · ${everyone.length}`} side="ally" players={everyone} /></span>
        </section>
        {chunk(ffaOrder(everyone), 5).map((rows, i) => (
          <LcRow key={i} rows={rows} side="enemy" open={open} setOpen={setOpen} everyone={everyone} pregame={false} />
        ))}
      </> : <>
      <LcRow rows={live.ally} side="ally" open={open} setOpen={setOpen} everyone={everyone} pregame={pregame} />
      <section className="lc-mid" aria-label="Win chance">
        <span className="lc-side ally"><LcLabel title="Your team" side="ally" players={live.ally} />
          {pct != null && w ? <span className="lc-pct"><b className="ally">{pct}%</b><Tip wide text={<SideWinTip w={w} side="ally" />}><span className="lc-towin" tabIndex={0} aria-label={`${pct}% chance to win. How it's worked out`}>to win</span></Tip>{edgeText(1)}</span> : <span className="lc-pct"><span>{aAvg ? `${rankShort(aAvg)} avg` : ""}</span></span>}</span>
        <LcCompare ally={live.ally} enemy={live.enemy} />
        <span className="lc-side enemy"><LcLabel title="Enemy team" side="enemy" players={live.enemy} />
          {live.enemy.length && pct != null && w ? <span className="lc-pct">{edgeText(-1)}<Tip wide text={<SideWinTip w={w} side="enemy" />}><span className="lc-towin" tabIndex={0} aria-label={`${100 - pct}% chance the enemy wins. How it's worked out`}>to win</span></Tip><b className="enemy">{100 - pct}%</b></span>
            : <span className="lc-pct"><span>{live.enemy.length ? (eAvg ? `${rankShort(eAvg)} avg` : "") : "Shows when the match loads"}</span></span>}</span>
      </section>
      {live.enemy.length ? <LcRow rows={live.enemy} side="enemy" open={open} setOpen={setOpen} everyone={everyone} pregame={false} />
        : pregame ? <PickAssist s={s} /> : <div className="lc-hidden">The enemy team appears when the match loads</div>}
      </>}
      {picked ? <LcDrawer key={picked.k} p={picked.p} side={picked.side} everyone={everyone} onClose={close} onStep={step} /> : null}
    </div>
  );
}

/* -------------------------------------------------------------- people */







const FLAG_NAMES = ["Cheater", "Wintrader", "Thrower"] as const;
const FLAG_LABEL: Record<string, string> = { Cheater: "Cheater", Wintrader: "Win-trader", Thrower: "Thrower" };
const flagsOf = (w: Watch) => (w.flags?.length ? w.flags : w.flag ? [w.flag] : []).filter((f) => FLAG_NAMES.includes(f as never));




/* ------------------------------------------------------------ palette */

function Palette({ s, onClose }: { s: Snapshot; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const items = useMemo(() => {
    const seen = new Set<string>();
    const out: { name: string; tag: string; where: string; rank: string }[] = [];
    const add = (name: string, tag: string, where: string, rank: string) => {
      const k = `${name}#${tag}`.toLowerCase();
      if (!name || seen.has(k)) return;
      seen.add(k);
      out.push({ name, tag, where, rank });
    };
    for (const p of s.live.ally) add(p.name, p.tag, "Your team", p.rank);
    for (const p of s.live.enemy) add(p.name, p.tag, "Enemy team", p.rank);
    for (const w of s.watch) add(w.name, w.tag, w.alias && !w.flag ? `Alias · ${w.alias}` : `Watchlist${flagsOf(w).length ? ` · ${flagsOf(w).map((f) => FLAG_LABEL[f]).join(", ")}` : ""}`, w.rank);
    for (const w of s.community) add(w.name, w.tag, `Community · ${flagsOf(w).map((f) => FLAG_LABEL[f]).join(", ")}`, w.rank);
    const t = q.trim().toLowerCase();
    return t ? out.filter((x) => `${x.name}#${x.tag} ${x.where}`.toLowerCase().includes(t)) : out;
  }, [s, q]);
  useEffect(() => setSel(0), [q]);
  const pick = (i: number, site: "tracker" | "vtl" = "tracker") => { const x = items[i]; if (x) { openProfile(site, x.name, x.tag); onClose(); } };
  return (
    <div className="palette-wrap" onClick={onClose}>
      <div className="palette" onClick={(e) => e.stopPropagation()}>
        <div className="palette-in"><Icon name="search" size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search players in your match"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((n) => Math.min(items.length - 1, n + 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setSel((n) => Math.max(0, n - 1)); }
            if (e.key === "Enter") pick(sel, e.shiftKey ? "vtl" : "tracker");
            if (e.key === "Escape") onClose();
          }} /><kbd>Esc</kbd></div>
        <div className="palette-list">
          {items.slice(0, 40).map((x, i) => (
            <button key={`${x.name}#${x.tag}`} className={i === sel ? "on" : ""} onMouseEnter={() => setSel(i)} onClick={() => pick(i)}>
              <Badge rank={x.rank} name={x.name} size={22} /><b>{x.name}<span>#{x.tag}</span></b><small>{x.where}</small>
            </button>
          ))}
          {!items.length ? <div className="muted pad">No players found.</div> : null}
        </div>
        <div className="palette-foot"><span><kbd>Enter</kbd> Tracker.gg</span><span><kbd>Shift</kbd>+<kbd>Enter</kbd> VTL</span></div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ settings */

type Settings = {
  launchMinimized: boolean; wintrade: boolean; notifications: boolean; discordRpc: boolean; streamer: boolean; reveal: boolean;
  phoneAlert?: boolean; phoneTopic?: string; phoneDoneFor?: string; phoneDebrief?: boolean;
  share: boolean; shareUrl: string;
  update: string; updateReady: boolean; updateBusy: boolean; accent?: string;
  updateProgress?: UpdateProgress | null; justUpdated?: string; whatsNew?: WhatsNewData | null;
};

/** Changelog entries since the version this PC last opened (shown once on Home after an update). */
type WhatsNewData = { version: string; from: string; entries: { version: string; items: string[] }[]; more: number };

type UpdateProgress = {
  phase: "countdown" | "waiting" | "download" | "install" | "relaunch" | "manual" | "error";
  pct?: number; done?: number; total?: number; eta?: number | null; version?: string; message?: string;
  /** countdown: when it runs out (ms since 1970), how long it is, and the release notes. */
  ends?: number; seconds?: number; notes?: string;
};
const settingsOf = (s: Snapshot) => s.settings as unknown as Settings;

export const ACCENT = "#f4f4f5";
const ACCENTS = ["#f4f4f5", "#ff4655", "#45d4ff", "#7fb0d4", "#a78bfa", "#f472b6", "#2dd4bf", "#4ade80", "#facc15", "#fb923c"];
const cleanHex = (v: unknown) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : "");

/** Dark text on light accents (yellow, silver…), white on the rest. */
function onAccent(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.4 ? "#0a0a0b" : "#fff";
}

function applyAccent(hex: string) {
  const c = cleanHex(hex) || ACCENT;
  document.documentElement.style.setProperty("--red", c);
  document.documentElement.style.setProperty("--on-accent", onAccent(c));
  try { window.localStorage.setItem("radian.one.accent", c); } catch { /* storage off */ }
}
try { const first = window.localStorage.getItem("radian.one.accent"); if (first) applyAccent(first); } catch { /* storage off */ }

function pref(key: string, fallback: string) {
  try { return window.localStorage.getItem(`radian.one.${key}`) ?? fallback; } catch { return fallback; }
}
function setPref(key: string, value: string) {
  try { window.localStorage.setItem(`radian.one.${key}`, value); } catch { /* storage off */ }
}





function Toggle({ title, hint, on, set }: { title: string; hint: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <div className="srow">
      <div><b>{title}</b><span>{hint}</span></div>
      <button type="button" role="switch" aria-checked={on} aria-label={title} className={`switch ${on ? "on" : ""}`} onClick={() => set(!on)}><i /></button>
    </div>
  );
}



function SettingsPage({ s }: { s: Snapshot }) {
  const remote = settingsOf(s);
  const [local, setLocal] = useState<Partial<Settings>>({});
  const v = { ...remote, ...local };
  const [autoLive, setAutoLive] = useState(pref("autoLive", "1") === "1");
  const [intro, setIntro] = useState(pref("matchIntro", "1") === "1");
  const accent = cleanHex(remote.accent) || ACCENT;
  useEffect(() => { setLocal({}); }, [s.settings]);

  const save = (k: string, value: string, patch?: Partial<Settings>) => {
    if (patch) setLocal((cur) => ({ ...cur, ...patch }));
    void command("set", { key: k, value }).then(() => refresh());
  };
  const flip = (k: keyof Settings) => (on: boolean) => save(k, on ? "1" : "0", { [k]: on } as Partial<Settings>);



  return (
    <div className="page settings">
      <div className="card">
        <div className="card-head"><h3>Appearance</h3></div>
        <div className="srow">
          <div><b>Accent colour</b><span>Buttons, the selected page and highlights.</span></div>
          <div className="swatches">
            {ACCENTS.map((c) => <button key={c} type="button" aria-label={c} className={`swatch ${accent === c ? "on" : ""}`} style={{ ["--c" as string]: c }} onClick={() => { applyAccent(c); save("accent", c === ACCENT ? "" : c); }} />)}
            <label className={`swatch pick ${ACCENTS.includes(accent) ? "" : "on"}`} style={{ ["--c" as string]: ACCENTS.includes(accent) ? "transparent" : accent }} title="Any colour">
              <input type="color" value={accent} onChange={(e) => { applyAccent(e.target.value); save("accent", e.target.value); }} />+
            </label>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>General</h3></div>
        <Toggle title="Open Live when a match starts" hint="Jumps to Live in agent select." on={autoLive} set={(on) => { setAutoLive(on); setPref("autoLive", on ? "1" : "0"); }} />
        <Toggle title="Match found animation" hint="Shows the map for a few seconds while your team's ranks load." on={intro} set={(on) => { setIntro(on); setPref("matchIntro", on ? "1" : "0"); }} />
      </div>

      <div className="card">
        <div className="card-head"><h3>Live game</h3></div>
        <Toggle title="Streamer mode" hint="Hides player names on the Live page." on={!!v.streamer} set={flip("streamer")} />
      </div>

      <p className="set-about">
        Radian Public reads your ranks, games and replays from the VALORANT client on this PC. No accounts and no
        sign-up. Radian Public {s.version}.
      </p>
    </div>
  );
}


/** The Feedback button that floats in the bottom right of every page. */
/* ------------------------------------------------- match found intro */

/*
 * Two moments, because Riot only gives out each team when it's known:
 *  - "found": agent select starts. Your team's names, ranks and stats load in.
 *  - "versus": the game starts loading. Now the enemy team is known, so both
 *    teams load in side by side and it holds until they're done.
 * Each always runs long enough to read, leaves as soon as everything is in,
 * and never holds you back past its limit. Click or Esc skips.
 */
const INTRO = {
  found: { min: 3000, max: 6500 },
  versus: { min: 3200, max: 11000 },
  out: 650,
};
const ALLY_C = "#3fd0e6";
const ENEMY_C = "#ff4d5e";

function useTick(on: boolean, ms = 60) {
  const [t, setT] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    const id = window.setInterval(() => setT(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [on, ms]);
  return t;
}

type Loaded = { name: boolean; rank: boolean; stats: boolean; all: boolean };
function loadedOf(p: Player): Loaded {
  const name = !!p.name && p.name !== "—";
  const rank = !!p.unranked || rankValue(p.rank) >= 0;
  const stats = p.statsLoaded !== false || noRankedGames(p);
  return { name, rank, stats, all: name && rank && stats };
}
function teamDone(team: Player[]) {
  return team.length > 0 && team.every((p) => loadedOf(p).all);
}
const GLYPHS = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#$%&*";
/** Scrambled letters while a name loads; once it's in, it resolves left to right. */
function Decode({ text, ready, now, seed }: { text: string; ready: boolean; now: number; seed: number }) {
  const at = useRef(0);
  if (ready && !at.current) at.current = now;
  if (!ready) at.current = 0;
  const len = ready ? text.length : 6 + (seed % 4);
  const shown = ready ? Math.min(len, Math.floor((now - at.current) / 28)) : 0;
  let out = "";
  for (let i = 0; i < len; i++) {
    out += i < shown ? text[i] : GLYPHS[(Math.floor(now / 70) * 7 + i * 13 + seed * 31) % GLYPHS.length];
  }
  return <span className={`mi-decode ${ready && shown >= len ? "set" : ""}`}>{out}</span>;
}

function IntroPlayer({ p, i, side, now }: { p: Player; i: number; side: "ally" | "enemy"; now: number }) {
  const l = loadedOf(p);
  return (
    <div className={`mi-p ${side} ${l.all ? "ok" : ""}`} style={{ ["--i" as string]: i }}>
      <span className="mi-p-agent">{hasAgent(p) ? <img src={agentImg(p.agent)} alt="" /> : <i>?</i>}</span>
      <span className="mi-p-text">
        <b><Decode text={p.name || ""} ready={l.name} now={now} seed={i + (side === "enemy" ? 5 : 0)} /></b>
        <small>{l.rank ? (p.unranked || rankValue(p.rank) < 0 ? "Unranked" : rankShort(p.rank)) : <span className="mi-dots"><i /><i /><i /></span>}</small>
      </span>
      <span className="mi-p-rank">{l.rank ? <Emblem name={p.unranked ? "" : p.rank} size={30} /> : <span className="mi-ring" />}</span>
    </div>
  );
}

function MatchIntro({ s, ready }: { s: Snapshot; ready: boolean }) {
  const scene = sceneOf(s);
  const prev = useRef<Scene>(scene);
  const [run, setRun] = useState<{ kind: "found" | "versus"; at: number; leaving: boolean } | null>(null);
  const now = useTick(!!run);
  const [splashOk, setSplashOk] = useState(true);
  useEffect(() => {
    const was = prev.current;
    prev.current = scene;
    if (!ready || pref("matchIntro", "1") !== "1") return;
    if (scene === "select" && (was === "idle" || was === "lobby")) { setSplashOk(true); setRun({ kind: "found", at: Date.now(), leaving: false }); }
    else if (scene === "ingame" && was === "select") { setSplashOk(true); setRun({ kind: "versus", at: Date.now(), leaving: false }); }
    else if (scene === "idle" || scene === "lobby") setRun(null); // dodged or remade
  }, [scene, ready]);
  const kind = run?.kind || "found";
  const ally = s.live.ally, enemy = s.live.enemy;
  const done = kind === "found" ? teamDone(ally) : teamDone(ally) && teamDone(enemy);
  const age = run ? now - run.at : 0;
  useEffect(() => {
    if (!run || run.leaving) return;
    if ((age >= INTRO[run.kind].min && done) || age >= INTRO[run.kind].max) setRun({ ...run, leaving: true });
  }, [run, age, done]);
  useEffect(() => {
    if (!run?.leaving) return;
    const t = window.setTimeout(() => setRun(null), INTRO.out);
    return () => window.clearTimeout(t);
  }, [run?.leaving]);
  useEffect(() => {
    if (!run) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setRun((r) => (r ? { ...r, leaving: true } : r)); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [!!run]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!run) return null;
  const map = s.live.map || "";
  const splash = map ? mapSplash(map) : "";
  const skip = () => setRun({ ...run, leaving: true });
  const bg = splash && splashOk ? <img className="mi-map" src={splash} alt="" onError={() => setSplashOk(false)} /> : <div className="mi-map mi-map-none" />;
  const loadedN = (kind === "found" ? ally : [...ally, ...enemy]).filter((p) => loadedOf(p).all).length;
  const totalN = kind === "found" ? Math.max(ally.length, 5) : Math.max(ally.length, 5) + Math.max(enemy.length, 5);
  const status = done ? "Ready" : `Loading ${kind === "found" ? "your team" : "both teams"} · ${loadedN}/${totalN}`;
  const style = { ["--mi-out" as string]: `${INTRO.out}ms`, ["--ally" as string]: ALLY_C, ["--enemy" as string]: ENEMY_C };

  if (kind === "versus") {
    const slots = (team: Player[], side: "ally" | "enemy") =>
      Array.from({ length: Math.max(team.length, 5) }, (_, i) => team[i]
        ? <IntroPlayer key={team[i].id || i} p={team[i]} i={i} side={side} now={now} />
        : <div key={`e${i}`} className={`mi-p ${side} empty`} style={{ ["--i" as string]: i }}><span className="mi-p-agent"><i>?</i></span><span className="mi-p-text"><b><Decode text="" ready={false} now={now} seed={i + 9} /></b></span></div>);
    return (
      <div className={`mi vs ${run.leaving ? "out" : ""}`} role="status" aria-live="polite" onClick={skip} style={style}>
        <div className="mi-half left">{bg}<div className="mi-tint" /></div>
        <div className="mi-half right">{bg}<div className="mi-tint" /></div>
        <div className="mi-seam" aria-hidden />
        <div className="mi-vs-top"><span>{map || "Loading"}</span>{s.live.mode ? <em>{s.live.mode}</em> : null}</div>
        <div className="mi-team left"><h2>Your team</h2>{slots(ally, "ally")}</div>
        <div className="mi-team right"><h2>Enemy team</h2>{slots(enemy, "enemy")}</div>
        <div className="mi-vs" aria-hidden><span>VS</span><i /></div>
        <div className={`mi-status ${done ? "done" : ""}`}><i />{status}<small>Click to skip</small></div>
        <div className="mi-time" aria-hidden><i style={{ animationDuration: `${INTRO.versus.max}ms` }} /></div>
      </div>
    );
  }

  return (
    <div className={`mi found ${run.leaving ? "out" : ""}`} role="status" aria-live="polite" onClick={skip} style={style}>
      {bg}
      <div className="mi-shade" />
      <div className="mi-flash" aria-hidden />
      <div className="mi-bar top" aria-hidden />
      <div className="mi-bar bottom" aria-hidden />
      <div className="mi-body">
        <span className="mi-kicker"><i />Match found</span>
        <h1 className="mi-name" aria-label={map || "Loading map"}>
          {(map || "Loading").split("").map((c, i) => <span key={i} style={{ ["--c" as string]: i }}>{c === " " ? " " : c}</span>)}
        </h1>
        <div className="mi-meta">
          {s.live.mode ? <span>{s.live.mode}</span> : null}
          {s.live.server ? <span>{s.live.server}</span> : null}
        </div>
        <div className="mi-squad">
          {Array.from({ length: Math.max(ally.length, 5) }, (_, i) => ally[i]
            ? <IntroPlayer key={ally[i].id || i} p={ally[i]} i={i} side="ally" now={now} />
            : <div key={`e${i}`} className="mi-p ally empty" style={{ ["--i" as string]: i }}><span className="mi-p-agent"><i>+</i></span></div>)}
        </div>
        <div className={`mi-status ${done ? "done" : ""}`}><i />{status}<small>Click to skip</small></div>
      </div>
      <div className="mi-time" aria-hidden><i style={{ animationDuration: `${INTRO.found.max}ms` }} /></div>
    </div>
  );
}

/* ----------------------------------------------------------- UI votes */

type Vote = NonNullable<Snapshot["vote"]>;

/** Every vote Radian knows about (older Radians only send the Home one). */
function votesOf(s: Snapshot): Vote[] {
  return s.votes?.length ? s.votes : s.vote ? [s.vote] : [];
}
const voteFor = (s: Snapshot, poll: string) => votesOf(s).find((v) => v.poll === poll) || null;

/** The Home layout to show: the final pick once there is one, else what you voted for. */
function homeStyle(s: Snapshot): string {
  const v = voteFor(s, "home");
  return v?.winner || v?.choice || "new";
}












/* ------------------------------------------------------- window chrome */

/** Desktop window chrome. `?chrome` shows it in a browser preview too. */
const desktop = inApp || new URLSearchParams(window.location.search).has("chrome");

function win(action: string) {
  if (!inApp) return Promise.resolve(null);
  return fetch(`${window.location.origin}/__win/${action}`, { cache: "no-store" }).then((r) => r.text()).catch(() => null);
}

function useMaximized() {
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!inApp) return;
    let t = 0;
    const check = () => { window.clearTimeout(t); t = window.setTimeout(() => void win("state").then((txt) => { try { setMax(!!txt && JSON.parse(txt).maximized === true); } catch { setMax(false); } }), 120); };
    check();
    window.addEventListener("resize", check);
    return () => { window.removeEventListener("resize", check); window.clearTimeout(t); };
  }, []);
  return max;
}

/** Drag the window from any empty part of the title bar; double-click maximizes. */
function dragStart(e: React.MouseEvent) {
  if (!inApp || e.button !== 0) return;
  if ((e.target as HTMLElement).closest("button, input, a, select, label, .no-drag")) return;
  void win("drag");
}

function WindowButtons({ max }: { max: boolean }) {
  if (!desktop) return null;
  return (
    <div className="wins no-drag">
      <button aria-label="Minimize" onClick={() => void win("minimize")}><svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" /></svg></button>
      {max ? <button aria-label="Restore" onClick={() => void win("maximize")}><svg width="10" height="10" viewBox="0 0 10 10"><path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" fill="none" stroke="currentColor" /></svg></button> : null}
      <button className="close" aria-label="Close" onClick={() => void win("close")}><svg width="10" height="10" viewBox="0 0 10 10"><path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" /></svg></button>
    </div>
  );
}

function WindowButtonsFloat() {
  return <div className="wins-float"><WindowButtons max={false} /></div>;
}

/** Invisible strips along the window edges for resizing a frameless window. */
function ResizeEdges({ max }: { max: boolean }) {
  if (!desktop || max) return null;
  const edges = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];
  return <>{edges.map((ed) => <div key={ed} className={`edge edge-${ed}`} onMouseDown={(e) => { if (e.button === 0) { e.preventDefault(); void win(`resize-${ed}`); } }} />)}</>;
}

/* ------------------------------------------------------- after a game */

/* -------------------------------------------------------- update screen */

const mb = (n?: number) => `${((n || 0) / 1048576).toFixed(1)} MB`;

function timeLeft(sec?: number | null): string {
  if (sec == null || !Number.isFinite(sec)) return "Working out time left…";
  if (sec < 5) return "Almost done";
  if (sec < 60) return `About ${Math.ceil(sec / 5) * 5} seconds left`;
  const m = Math.round(sec / 60);
  return `About ${m} minute${m === 1 ? "" : "s"} left`;
}

/** Takes over the window while an update downloads and installs, then while Radian restarts. */
function UpdateScreen({ p }: { p: UpdateProgress }) {
  const pct = Math.max(0, Math.min(100, p.pct || 0));
  const failed = p.phase === "error" || p.phase === "manual";
  const title =
    p.phase === "relaunch" ? "Restarting Radian"
    : p.phase === "manual" ? "Update installed"
    : p.phase === "error" ? "The update didn't finish"
    : `Updating to Radian ${p.version || ""}`.trim();
  const detail =
    p.phase === "download" ? (p.total ? `${mb(p.done)} of ${mb(p.total)}` : "Starting the download…")
    : p.phase === "install" ? "Installing the new version…"
    : p.phase === "relaunch" ? "Radian closes and opens again by itself in a few seconds."
    : p.message || "";
  return (
    <div className="upd" role="dialog" aria-modal="true" aria-labelledby="upd-title">
      <div className="upd-card">
        <Logo size={64} className={failed ? "" : "spin"} />
        <h1 id="upd-title">{title}</h1>
        {!failed ? (
          <>
            <div className="upd-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
              <i style={{ width: `${pct}%` }} />
            </div>
            <div className="upd-meta">
              <b>{Math.floor(pct)}%</b>
              <span>{detail}</span>
              <span>{p.phase === "relaunch" ? "" : timeLeft(p.eta)}</span>
            </div>
            <p className="upd-note">{p.phase === "relaunch" ? "" : "Keep Radian open. It reopens by itself when the update is done."}</p>
          </>
        ) : (
          <>
            <p className="upd-fail">{detail}</p>
            <div className="upd-actions">
              <button onClick={() => void command("update_dismiss").then(() => refresh())}>Close</button>
              {p.phase === "error" ? <button className="primary" onClick={() => void command("update").then(() => refresh())}>Try again</button> : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * "Update detected": the Radian dial empties over five seconds while its
 * needle sweeps down to zero, then Radian installs by itself.
 */
function UpdateCountdown({ p }: { p: UpdateProgress }) {
  const total = Math.max(1, p.seconds || 5) * 1000;
  const ends = p.ends || Date.now() + total;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, ends - now);
  const secs = Math.ceil(left / 1000);
  // The dial: a 300° arc like the logo's, open at the bottom. The CSS animation
  // runs for exactly the time left, so it stays smooth between state updates.
  const R = 92;
  const C = 2 * Math.PI * R;
  const arc = (300 / 360) * C;
  // Fixed when the screen opens: changing these mid-animation would make it jump.
  const style = useMemo(() => {
    const l = Math.max(0, ends - Date.now());
    const done = 1 - l / total;
    return { "--left": `${l}ms`, "--from": `${done * arc}`, "--arc": `${arc}`, "--turn": `${done * -300}deg` } as CSSProperties;
  }, [ends, total, arc]);
  const notes = (p.notes || "").split(/\r?\n/).map((l) => l.replace(/^[-*•]\s*/, "").trim()).filter(Boolean).slice(0, 3);
  return (
    <div className="upd upd-count" role="alertdialog" aria-modal="true" aria-labelledby="upd-title" aria-describedby="upd-when">
      <div className="upd-card">
        <div className="count-dial" style={style} key={ends}>
          <svg viewBox="0 0 220 220" aria-hidden>
            <circle className="count-track" cx="110" cy="110" r={R} strokeDasharray={`${arc} ${C}`} />
            <circle className="count-arc" cx="110" cy="110" r={R} strokeDasharray={`${arc} ${C}`} />
            <g className="count-needle"><polygon points="104,116 110,40 116,116" /></g>
            <circle className="count-hub" cx="110" cy="110" r="7" />
          </svg>
          <b className="count-num" key={secs} aria-live="assertive">{left > 0 ? secs : ""}</b>
        </div>
        <h1 id="upd-title">Update detected</h1>
        <p className="count-ver">Radian {p.version || ""}</p>
        {notes.length ? (
          <ul className="count-notes">
            {notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        ) : null}
        <p id="upd-when" className="upd-note">
          {left > 0 ? `Installing in ${secs} second${secs === 1 ? "" : "s"}. Radian closes, updates and opens again by itself.` : "Starting the update…"}
        </p>
        <div className="upd-actions">
          <button className="primary" disabled={left <= 0} onClick={() => void command("update").then(() => refresh())}>Install now</button>
        </div>
      </div>
    </div>
  );
}

/** In agent select or a game: a thin note instead of a screen, so nothing gets in the way. */
function UpdateWaiting({ p }: { p: UpdateProgress }) {
  return (
    <div className="upd-wait" role="status">
      <i aria-hidden />
      <span><b>Radian {p.version || ""} is ready.</b> {p.message || "It installs as soon as this match ends."}</span>
    </div>
  );
}

/** A short note when Radian has just reopened after an update. */
/** Split a changelog line into a bold lead-in (its first sentence) and the rest. */
function leadOf(item: string): [string, string] {
  if (item.length < 90) return [item, ""];
  const m = item.match(/^(.{12,110}?[.:])\s+(.*)$/);
  // No short first sentence: leave the whole thing plain rather than bolding a paragraph.
  return m ? [m[1], m[2]] : ["", item];
}

function WhatsNew({ data }: { data: WhatsNewData }) {
  const [gone, setGone] = useState("");
  const close = () => { setGone(data.version); void command("whats_new_seen").then(() => refresh()); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  if (gone === data.version) return null;
  const many = data.entries.length > 1;
  return (
    <div className="wn-veil" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="wn-card" role="dialog" aria-modal="true" aria-labelledby="wn-title">
        <div className="wn-head">
          <Logo size={40} />
          <div>
            <h2 id="wn-title">What's new</h2>
            <span>{data.from ? `Updated from ${data.from} to ${data.version}` : `Radian ${data.version}`}</span>
          </div>
        </div>
        <div className="wn-body">
          {data.entries.map((e) => (
            <section key={e.version}>
              {many ? <h3>{e.version === data.version ? `${e.version}, this update` : e.version}</h3> : null}
              <ul>
                {e.items.map((it, i) => {
                  const [lead, rest] = leadOf(it);
                  return <li key={i}>{lead ? <b>{lead}</b> : null}{lead && rest ? " " : ""}{rest}</li>;
                })}
              </ul>
            </section>
          ))}
          {data.more ? <p className="wn-more">And {data.more} older {data.more === 1 ? "update" : "updates"}.</p> : null}
        </div>
        <div className="wn-foot">
          <button className="primary" autoFocus onClick={close}>Got it</button>
        </div>
      </div>
    </div>
  );
}

function JustUpdated({ version }: { version: string }) {
  const shown = useRef("");
  useEffect(() => {
    if (!version || shown.current === version) return;
    shown.current = version;
    window.setTimeout(() => pushToast({ text: `Updated to Radian ${version}`, tone: "up" }), 400);
  }, [version]);
  return null;
}

type Toast = { id: number; text: string; tone: string };
let pushToast: (t: Omit<Toast, "id">) => void = () => {};

function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    pushToast = (t) => {
      const id = Date.now() + Math.random();
      setList((cur) => [...cur.slice(-2), { ...t, id }]);
      window.setTimeout(() => setList((cur) => cur.filter((x) => x.id !== id)), 5200);
    };
    return () => { pushToast = () => {}; };
  }, []);
  return <div className="toasts">{list.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.text}</div>)}</div>;
}

/**
 * After a competitive game Radian re-reads your act. While it does, its summary
 * says "incomplete" and has no K/D, agents or maps. Keep showing the last full
 * one (with the new rank and RR) until the fresh one lands, instead of blanking Home.
 */
function useSteadySnap(snap: Snapshot | null) {
  const lastFull = useRef<Record<string, ActSummary>>({});
  const newest = useRef<Record<string, string>>({});
  // A new competitive game showed up in your matches: say so once.
  const latest = snap ? myMatches(snap).find((m) => m.mode === "Competitive") : undefined;
  const who = snap ? snap.you.accountId || snap.you.name || "" : "";
  useEffect(() => {
    if (!latest?.id) return;
    const seen = newest.current[who];
    if (seen && seen !== latest.id) {
      const res = latest.result === "W" ? "Victory" : latest.result === "L" ? "Defeat" : "Draw";
      pushToast({ text: `${res} on ${latest.map}${latest.rr ? ` · ${signed(latest.rr)} RR` : ""}. Home is updating.`, tone: latest.result === "W" ? "up" : latest.result === "L" ? "down" : "" });
    }
    newest.current[who] = latest.id;
  }, [latest?.id, who]);
  return useMemo(() => {
    if (!snap) return { snap, updating: false };
    const rec = snap.actRecord && "complete" in snap.actRecord ? (snap.actRecord as ActSummary) : null;
    if (rec?.complete) {
      lastFull.current[who] = rec;
      return { snap, updating: false };
    }
    const prev = lastFull.current[who];
    if (rec && prev) {
      // New rank, RR and RR trend (it already has the new game); last full K/D, agents and maps.
      const steady: ActSummary = {
        ...prev,
        rank: rec.rank || prev.rank, rankShort: rec.rankShort || prev.rankShort, rating: rec.rating ?? prev.rating,
        trend: rec.trend?.length ? rec.trend : prev.trend,
        // Riot's own act totals are already current.
        games: rec.games || prev.games, wins: rec.games ? rec.wins : prev.wins, losses: rec.games ? rec.losses : prev.losses,
        winRate: rec.games && rec.winRate && rec.winRate !== "—" ? rec.winRate : prev.winRate,
      };
      return { snap: { ...snap, actRecord: steady }, updating: true };
    }
    return { snap, updating: !!rec };
  }, [snap, who]);
}

/* -------------------------------------------------------------- splash */

const SPLASH_MIN_MS = 1700;


/** Radian is running but can't build what the window shows, and there's nothing older to fall back on. */
function LoadFailed({ error }: { error: string }) {
  return (
    <div className="crash load-failed" onMouseDown={dragStart}>
      <div className="mark"><Logo size={38} /></div>
      <h2>Radian couldn't load</h2>
      <p className="muted">{error}</p>
      <p className="muted small">It keeps trying by itself. This often clears once a match ends or Riot's servers settle.</p>
      <div className="crash-actions">
        <button className="primary" onClick={() => refresh()}>Try again</button>
      </div>
    </div>
  );
}

function Splash({ status, leaving }: { status: string; leaving?: boolean }) {
  return (
    <div className={`splash ${leaving ? "out" : ""}`} onMouseDown={dragStart}>
      <div className="splash-mark">
        <i className="ping" /><i className="ping two" /><i className="ping three" />
        <Logo size={116} plate={false} className="anim" />
      </div>
      <div className="splash-word">{"RADIAN".split("").map((ch, i) => <span key={i} style={{ animationDelay: `${520 + i * 55}ms` }}>{ch}</span>)}</div>
      <div className="splash-bar"><i /></div>
      <div className="splash-status" key={status}>{status}</div>
    </div>
  );
}

/* --------------------------------------------------------------- shell */

type Page = "home" | "live" | "matches" | "review" | "settings";
const PAGES: { id: Page; label: string; icon: keyof typeof I }[] = [
  { id: "home", label: "Home", icon: "home" }, { id: "live", label: "Live", icon: "live" },
  { id: "matches", label: "Matches", icon: "matches" }, { id: "review", label: "Review", icon: "review" },
];

function App() {
  const { snap: raw, link, loadError, misses } = useSnap();
  const { snap, updating } = useSteadySnap(raw);
  const [page, setPage] = useState<Page>("home");
  const [palette, setPalette] = useState(false);
  const max = useMaximized();
  const [splash, setSplash] = useState<"on" | "leaving" | "off">("on");
  // No right-click menu (it offers Copy / Select all), except in text boxes.
  useEffect(() => {
    if (!inApp) return;
    const block = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && t.closest("input, textarea")) return;
      e.preventDefault();
    };
    window.addEventListener("contextmenu", block);
    return () => window.removeEventListener("contextmenu", block);
  }, []);
  const born = useRef(performance.now());
  const waited = useNow(splash === "on");
  useEffect(() => {
    if (!snap || splash !== "on") return;
    const t = window.setTimeout(() => setSplash("leaving"), Math.max(0, SPLASH_MIN_MS - (performance.now() - born.current)));
    return () => window.clearTimeout(t);
  }, [snap, splash]);
  useEffect(() => {
    if (splash !== "leaving") return;
    const t = window.setTimeout(() => setSplash("off"), 520);
    return () => window.clearTimeout(t);
  }, [splash]);
  const status = snap ? (splash === "on" ? "Loading your matches" : "Ready") : waited - (performance.timeOrigin + born.current) > 5000 ? "Waiting for Radian's tracker" : "Starting Radian";
  const accent = snap ? (snap.settings as { accent?: string }).accent : undefined;
  useEffect(() => { if (accent !== undefined) applyAccent(accent || ACCENT); }, [accent]);
  const scene = snap ? sceneOf(snap) : "idle";
  const prev = useRef<Scene>("idle");
  useEffect(() => { void loadArt(); }, []);
  useEffect(() => {
    if ((scene === "select" || scene === "ingame") && prev.current !== scene && prev.current !== "ingame" && pref("autoLive", "1") === "1") setPage("live");
    prev.current = scene;
  }, [scene]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((v) => !v); return; }
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "SELECT") return;
      const n = Number(e.key);
      if (n >= 1 && n <= PAGES.length) setPage(PAGES[n - 1].id);
      if (e.key === "5") setPage("settings");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Same slots in both returns, so the splash keeps animating when data arrives.
  if (!snap && loadError && misses >= 3) return <>{null}<LoadFailed error={loadError} />{desktop ? <WindowButtonsFloat /> : null}</>;
  if (!snap) return <>{null}<Splash status={status} />{desktop ? <WindowButtonsFloat /> : null}</>;
  ME = snap.you.name ? `${snap.you.name}#${snap.you.tag}` : "";
  PUBLIC = !!snap.public;
  NEMESIS = Object.fromEntries((snap.people?.rivals || []).filter(isNemesis).map((r) => [r.id, r]));
  const st = settingsOf(snap);
  const titles: Record<Page, string> = { home: "Home", live: "Live", matches: "Matches", review: "Review", settings: "Settings" };
  return (
    <>
    <div className={`shell ${desktop ? "desk" : ""} ${max ? "max" : ""}`}>
      <nav className="rail" onMouseDown={dragStart}>
        <div className="mark"><Logo size={38} /></div>
        {PAGES.map((p, i) => (
          <button key={p.id} className={page === p.id ? "on" : ""} onClick={() => setPage(p.id)} title={`${p.label} (${i + 1})`}>
            <Icon name={p.icon} />
            <span>{p.label}</span>
            {p.id === "live" && scene !== "idle" ? <i className={`live-dot ${scene}`} /> : null}
          </button>
        ))}
        <div className="rail-gap" />
        {st.updateReady ? <button className="update" onClick={() => void command("update").then(() => refresh())} title="Install the update"><Icon name="update" /><span>Update</span></button> : null}
        <button className={page === "settings" ? "on" : ""} onClick={() => setPage("settings")} title="Settings (5)"><Icon name="settings" /><span>Settings</span></button>
        <span className={`conn ${link}`} title={link === "ok" ? (inApp ? "Connected to Radian Public" : "Sample data") : "Lost connection"} />
      </nav>
      <div className="main">
        <header className="topbar" onMouseDown={dragStart}>
          <h2>{titles[page]}</h2>
          <button className="search" onClick={() => setPalette(true)}><Icon name="search" size={16} /><span>Search players</span><kbd>Ctrl K</kbd></button>
          <div className="me"><Emblem name={snap.you.rank} size={24} /><b>{snap.you.name}</b><span>#{snap.you.tag}</span></div>
          <WindowButtons max={max} />
        </header>
        {link === "lost" ? <div className="lost">{loadError ? `Radian couldn't refresh (${loadError}). Showing the last data it sent, retrying…` : "Can't reach Radian right now. Showing the last data it sent, retrying…"}<button onClick={() => refresh()}>Retry</button></div> : null}
        {snap.public && snap.connected === false ? (
          <div className="lost" role="status">Can&apos;t reach VALORANT: {snap.error || "the Riot client isn't running"}. Open VALORANT and Radian Public connects by itself.</div>
        ) : null}
        {snap.public && snap.connected !== false && snap.history?.loading ? (
          <div className="lost hist-load" role="status">
            <span>Reading your recent games · {snap.history.done || 0} of {snap.history.total || 0}</span>
            <i aria-hidden><b style={{ width: `${Math.round(((snap.history.done || 0) / Math.max(1, snap.history.total || 1)) * 100)}%` }} /></i>
          </div>
        ) : null}
        <div className="scroll" key={page}>
          <Guard key={page}>
            {page === "home" ? (homeStyle(snap) === "classic" ? <ClassicHome s={snap} go={setPage} updating={updating} /> : <Home s={snap} go={setPage} updating={updating} />) : null}
            {page === "live" ? <Live s={snap} /> : null}
            {page === "matches" ? <Matches s={snap} /> : null}
            {page === "review" ? <ReviewPage s={snap} /> : null}
            {page === "settings" ? <SettingsPage s={snap} /> : null}
          </Guard>
        </div>
      </div>
      {palette ? <Palette s={snap} onClose={() => setPalette(false)} /> : null}
      <TipLayer />
      <Toasts />
      <MatchIntro s={snap} ready={splash === "off"} />
      {!inApp ? <div className="sample">Sample {(["idle", "lobby", "select", "ingame"] as Scene[]).map((sc) => <button key={sc} onClick={() => forceScene(sc)}>{sc}</button>)}</div> : null}
    </div>
      {st.updateProgress?.phase === "countdown" ? <UpdateCountdown p={st.updateProgress} />
        : st.updateProgress?.phase === "waiting" ? <UpdateWaiting p={st.updateProgress} />
        : st.updateProgress?.phase ? <UpdateScreen p={st.updateProgress} /> : null}
      {st.whatsNew && page === "home" && splash === "off" && !st.updateProgress?.phase ? <WhatsNew data={st.whatsNew} /> : <JustUpdated version={st.whatsNew ? "" : st.justUpdated || ""} />}
      {splash !== "off" ? <Splash status={status} leaving={splash === "leaving"} /> : null}
      {null}
    </>
  );
}


class Guard extends Component<{ children: ReactNode }, { error: string }> {
  state = { error: "" };
  static getDerivedStateFromError(e: unknown) { return { error: e instanceof Error ? e.message : String(e) }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <div className="mark"><Logo size={38} /></div>
        <h2>Something on this page broke</h2>
        <p className="muted">{this.state.error}</p>
        <div className="crash-actions">
          <button className="primary" onClick={() => { forceScene(null); this.setState({ error: "" }); }}>Reload page</button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById("app")!).render(<StrictMode><Guard><App /></Guard></StrictMode>);

export type { ReactNode };
