/* Act recap: a shareable card in the style of a trading PnL screenshot.
   Drawn on a canvas so the preview is exactly the image that gets copied or saved. */
import { useEffect, useRef, useState } from "react";
import { command, featureOn, inApp, loadArt, myMatches, rankColor, rankFull, rankImg, type ActSummary, type Snapshot } from "../../lib/api";

export type Recap = NonNullable<ActSummary["recap"]>;

type CardData = {
  recap: Recap;
  act: ActSummary;
  name: string;
  tag: string;
  rank: string;
  rr: number;
  agent: string;
};

const W = 1600;
const H = 900;
const COND = '"Bahnschrift SemiCondensed", "Bahnschrift", "DIN Condensed", "Segoe UI", sans-serif';
const UI = '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
const UP = "#39e2a0";
const DOWN = "#ff4655";
const FLAT = "#c9d1dc";
const LOGO_RING = "M 22.92 12.98 A 7.4 7.4 0 1 1 19.01 8.84";

function loadImage(src: string, cors: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    if (cors) img.crossOrigin = "anonymous"; // no CORS header means no image, never a tainted canvas
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function agentPortrait(agent: string): Promise<HTMLImageElement | null> {
  const key = agent.toLowerCase().replace(/[^a-z0-9]/g, "");
  try {
    const art = await loadArt();
    const remote = art.agents[key]?.portrait;
    const img = remote ? await loadImage(remote, true) : null;
    if (img && img.height >= 400) return img;
  } catch {
    /* offline */
  }
  return null; // the bundled busts are too small for a card this size
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, size: number, family: string, max: number): number {
  let s = size;
  ctx.font = `${weight} ${s}px ${family}`;
  while (ctx.measureText(text).width > max && s > 40) {
    s -= 6;
    ctx.font = `${weight} ${s}px ${family}`;
  }
  return s;
}

export async function drawRecap(canvas: HTMLCanvasElement, d: CardData, showName: boolean): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = W;
  canvas.height = H;
  const { recap, act } = d;
  const tone = recap.rrNet > 0 ? UP : recap.rrNet < 0 ? DOWN : FLAT;
  const [portrait, startIcon, nowIcon] = await Promise.all([
    agentPortrait(d.agent),
    loadImage(recap.start ? rankImg(recap.start) : "", false),
    loadImage(d.rank ? rankImg(d.rank) : "", false),
  ]);

  // Base and glows.
  ctx.fillStyle = "#050608";
  ctx.fillRect(0, 0, W, H);
  let g: CanvasGradient;

  // Agent portrait on the right, fading into the card. Without one, a large faint dial.
  let fadeFrom = 760;
  if (portrait) {
    const h = 1080;
    const w = (portrait.width / portrait.height) * h;
    const x0 = Math.max(620, 1200 - w / 2);
    fadeFrom = 700; // portraits have empty margins: fade a fixed band so the character's edge always blends
    ctx.save();
    ctx.globalAlpha = 0.95;
    ctx.drawImage(portrait, x0, H - h + 150, w, h);
    ctx.restore();
  } else {
    ctx.save();
    ctx.translate(1240, 450);
    ctx.scale(22, 22);
    ctx.translate(-16, -16);
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.2;
    ctx.stroke(new Path2D(LOGO_RING));
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = tone;
    ctx.fill(new Path2D("M14.6 17 L20.6 10 L22 11.5 Z"));
    ctx.restore();
  }
  if (portrait) {
    g = ctx.createLinearGradient(fadeFrom, 0, fadeFrom + 420, 0);
    g.addColorStop(0, "rgba(5,6,8,1)");
    g.addColorStop(1, "rgba(5,6,8,0)");
    ctx.fillStyle = g;
    ctx.fillRect(fadeFrom, 0, 420, H);
  }
  g = ctx.createRadialGradient(1180, 420, 40, 1180, 420, 640);
  g.addColorStop(0, hexA(tone, 0.2));
  g.addColorStop(1, hexA(tone, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  g = ctx.createLinearGradient(0, H - 260, 0, H);
  g.addColorStop(0, "rgba(5,6,8,0)");
  g.addColorStop(1, "rgba(5,6,8,0.95)");
  ctx.fillStyle = g;
  ctx.fillRect(0, H - 260, W, 260);

  // Glow behind the big number, plus a faint grid for texture.
  g = ctx.createRadialGradient(360, 380, 10, 360, 380, 560);
  g.addColorStop(0, hexA(tone, 0.3));
  g.addColorStop(1, hexA(tone, 0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1100, H);
  ctx.strokeStyle = "rgba(255,255,255,0.025)";
  ctx.lineWidth = 1;
  for (let x = 0; x < 1100; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, H);
    ctx.stroke();
  }

  // Header: logo, wordmark, act.
  ctx.save();
  ctx.translate(80, 58);
  ctx.scale(2, 2);
  ctx.fillStyle = "#0d0f14";
  ctx.beginPath();
  ctx.roundRect(0, 0, 32, 32, 8);
  ctx.fill();
  ctx.strokeStyle = "#5a606c";
  ctx.lineWidth = 1.6;
  ctx.stroke(new Path2D(LOGO_RING));
  ctx.fillStyle = tone;
  ctx.fill(new Path2D("M14.6 17 L20.6 10 L22 11.5 Z"));
  ctx.restore();
  ctx.fillStyle = "#f2f3f6";
  ctx.font = `700 34px ${COND}`;
  ctx.letterSpacing = "6px";
  ctx.textBaseline = "middle";
  ctx.fillText("RADIAN", 160, 92);
  ctx.letterSpacing = "0px";
  ctx.textAlign = "right";
  ctx.font = `600 26px ${COND}`;
  ctx.fillStyle = "rgba(242,243,246,0.85)";
  ctx.shadowColor = "rgba(0,0,0,0.8)";
  ctx.shadowBlur = 12;
  ctx.fillText(`${recap.label} recap`, W - 80, 92);
  ctx.shadowBlur = 0;
  ctx.textAlign = "left";

  // The number.
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#9aa1ad";
  ctx.font = `600 28px ${UI}`;
  ctx.fillText("RR this act", 80, 268);
  const big = `${recap.rrNet > 0 ? "+" : recap.rrNet < 0 ? "−" : ""}${Math.abs(recap.rrNet)} RR`;
  const size = fitFont(ctx, big, 700, 220, COND, 900);
  g = ctx.createLinearGradient(0, 300, 0, 300 + size);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.35, tone);
  g.addColorStop(1, tone);
  ctx.fillStyle = g;
  ctx.shadowColor = hexA(tone, 0.55);
  ctx.shadowBlur = 50;
  ctx.fillText(big, 72, 280 + size * 0.86);
  ctx.shadowBlur = 0;

  // Rank journey.
  const y = 590;
  let x = 80;
  const rankStep = (icon: HTMLImageElement | null, name: string, rr: number) => {
    if (icon) {
      ctx.drawImage(icon, x, y - 40, 56, 56);
      x += 68;
    }
    ctx.fillStyle = rankColor(name);
    ctx.font = `700 36px ${COND}`;
    const label = rankFull(name);
    ctx.fillText(label, x, y);
    x += ctx.measureText(label).width + 12;
    ctx.fillStyle = "#7d8592";
    ctx.font = `500 24px ${UI}`;
    const rrText = `${rr} RR`;
    ctx.fillText(rrText, x, y);
    x += ctx.measureText(rrText).width;
  };
  if (recap.start && recap.start !== d.rank) {
    rankStep(startIcon, recap.start, recap.startRr);
    ctx.fillStyle = "#636977";
    ctx.font = `600 34px ${UI}`;
    ctx.fillText("→", x + 22, y - 2);
    x += 82;
  }
  if (d.rank) rankStep(nowIcon, d.rank, d.rr);
  if (recap.peak) {
    ctx.fillStyle = "#7d8592";
    ctx.font = `500 24px ${UI}`;
    const lead = "Peak this act  ";
    ctx.fillText(lead, 80, y + 50);
    const lw = ctx.measureText(lead).width;
    ctx.fillStyle = rankColor(recap.peak);
    ctx.font = `700 26px ${COND}`;
    ctx.fillText(`${rankFull(recap.peak)} ${recap.peakRr} RR`, 80 + lw, y + 50);
  }

  // Stats.
  const stats: [string, string, string][] = [
    ["Win rate", act.winRate, `${act.wins}W ${act.losses}L`],
    ["K/D", act.kd, ""],
    ["Headshot", act.hs, ""],
    ["ACS", act.acs, ""],
    ["Games", String(act.games), ""],
  ];
  let sx = 80;
  for (const [label, value, sub] of stats) {
    ctx.fillStyle = "#7d8592";
    ctx.font = `500 22px ${UI}`;
    ctx.fillText(label, sx, 712);
    let w = ctx.measureText(label).width;
    ctx.fillStyle = "#f2f3f6";
    ctx.font = `700 48px ${COND}`;
    ctx.fillText(value, sx, 764);
    const vw = ctx.measureText(value).width;
    w = Math.max(w, vw);
    if (sub) {
      ctx.fillStyle = "#7d8592";
      ctx.font = `600 20px ${UI}`;
      ctx.fillText(sub, sx + vw + 10, 764);
      w = Math.max(w, vw + 10 + ctx.measureText(sub).width);
    }
    sx += Math.max(150, w + 56);
  }

  // Footer: who, best game, streak.
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  ctx.fillRect(80, 800, W - 160, 1);
  ctx.textBaseline = "middle";
  if (showName && d.name) {
    ctx.fillStyle = "#f2f3f6";
    ctx.font = `700 28px ${UI}`;
    ctx.fillText(d.name, 80, 850);
    const nw = ctx.measureText(d.name).width;
    ctx.fillStyle = "#7d8592";
    ctx.font = `500 26px ${UI}`;
    ctx.fillText(`#${d.tag}`, 80 + nw + 4, 850);
  }
  const bits: string[] = [];
  if (recap.best) {
    const where = [recap.best.agent, recap.best.map ? `on ${recap.best.map}` : ""].filter(Boolean).join(" ");
    bits.push(`Best game: ${recap.best.acs} ACS${where ? `, ${where}` : ""} (${recap.best.k}/${recap.best.d})`);
  }
  if (recap.streak >= 2) bits.push(`Longest win streak: ${recap.streak}`);
  ctx.textAlign = "right";
  ctx.fillStyle = "#aeb4bf";
  ctx.font = `500 24px ${UI}`;
  ctx.fillText(bits.join("     "), W - 80, 850);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

/* ------------------------------------------------------------ act wrapped: slides 2 and 3 */

export type WrapData = {
  label: string;
  name: string; tag: string;
  agents: { name: string; games: number; winRate: string }[];
  maps: { name: string; winRate: string; games?: number }[];
  duo: { name: string; games: number; wins: number; losses: number } | null;
  nemesis: { name: string; games: number; wins: number; losses: number } | null;
  time: { phrase: string; wins: number; games: number } | null;
  games: number;
};

function frame(ctx: CanvasRenderingContext2D, title: string, kicker: string, label: string) {
  ctx.fillStyle = "#050506";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,255,255,0.045)";
  for (let y = 0; y < H; y += 8) for (let x = (y / 8) % 2 ? 4 : 0; x < W; x += 8) ctx.fillRect(x, y, 1.2, 1.2);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "rgba(5,5,6,0.2)"); g.addColorStop(1, "rgba(5,5,6,0.92)");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(80, 58); ctx.scale(2, 2);
  ctx.fillStyle = "#111113"; ctx.beginPath(); ctx.roundRect(0, 0, 32, 32, 8); ctx.fill();
  ctx.strokeStyle = "#5a5a62"; ctx.lineWidth = 1.6; ctx.stroke(new Path2D(LOGO_RING));
  ctx.fillStyle = "#f4f4f5"; ctx.fill(new Path2D("M14.6 17 L20.6 10 L22 11.5 Z"));
  ctx.restore();
  ctx.textBaseline = "middle"; ctx.fillStyle = "#f4f4f5"; ctx.font = `700 34px ${COND}`;
  ctx.letterSpacing = "6px"; ctx.fillText("RADIAN", 160, 92); ctx.letterSpacing = "0px";
  ctx.textAlign = "right"; ctx.font = `600 26px ${UI}`; ctx.fillStyle = "rgba(244,244,245,0.75)";
  ctx.fillText(`${label} wrapped`, W - 80, 92); ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = "#8b8b94"; ctx.font = `600 28px ${UI}`; ctx.fillText(kicker, 80, 226);
  ctx.fillStyle = "#f4f4f5"; ctx.font = `700 92px ${UI}`; ctx.letterSpacing = "-2px"; ctx.fillText(title, 72, 316); ctx.letterSpacing = "0px";
}

function wrTone(wr: string) {
  const n = parseFloat(wr);
  return Number.isFinite(n) ? (n >= 55 ? UP : n <= 45 ? DOWN : "#f4f4f5") : "#f4f4f5";
}

export async function drawAgentsSlide(canvas: HTMLCanvasElement, d: WrapData): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = W; canvas.height = H;
  const top = d.agents.slice(0, 3);
  // Full-size portraits only: the bundled busts look blurry this big, so offline the cards go without.
  const pics = await Promise.all(top.map((a) => agentPortrait(a.name)));
  frame(ctx, top[0] ? `${top[0].name} carried your act` : "Your agents", "Your agents this act", d.label);
  const colW = 440, x0 = 80, y0 = 380;
  top.forEach((a, i) => {
    const x = x0 + i * (colW + 30);
    ctx.fillStyle = "#111113"; ctx.beginPath(); ctx.roundRect(x, y0, colW, 300, 20); ctx.fill();
    const img = pics[i];
    if (img) {
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y0, colW, 300, 20); ctx.clip();
      const h = 420, w = (img.width / img.height) * h;
      ctx.globalAlpha = 0.9; ctx.drawImage(img, x + colW - w * 0.78, y0 - 40, w, h);
      const g = ctx.createLinearGradient(x, 0, x + colW, 0);
      g.addColorStop(0, "rgba(17,17,19,1)"); g.addColorStop(0.55, "rgba(17,17,19,0.6)"); g.addColorStop(1, "rgba(17,17,19,0)");
      ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(x, y0, colW, 300);
      ctx.restore();
    }
    ctx.fillStyle = "#8b8b94"; ctx.font = `600 24px ${UI}`; ctx.fillText(`#${i + 1}`, x + 32, y0 + 56);
    ctx.fillStyle = "#f4f4f5"; ctx.font = `700 52px ${UI}`; ctx.fillText(a.name, x + 32, y0 + 120);
    ctx.fillStyle = wrTone(a.winRate); ctx.font = `700 64px ${COND}`; ctx.fillText(a.winRate, x + 32, y0 + 220);
    ctx.fillStyle = "#8b8b94"; ctx.font = `500 24px ${UI}`; ctx.fillText(`win rate · ${a.games} game${a.games === 1 ? "" : "s"}`, x + 32, y0 + 262);
  });
  const maps = d.maps.filter((m) => (m.games ?? 0) >= 3);
  if (maps.length >= 2) {
    const num = (m: { winRate: string }) => parseFloat(m.winRate) || 0;
    const best = maps.reduce((a, b) => (num(b) > num(a) ? b : a));
    const worst = maps.reduce((a, b) => (num(b) < num(a) ? b : a));
    ctx.font = `500 28px ${UI}`; ctx.fillStyle = "#a3a3ab";
    const line = `Best map ${best.name} (${best.winRate}) · Toughest ${worst.name} (${worst.winRate})`;
    ctx.fillText(line, 80, 790);
  }
  if (d.name) { ctx.textAlign = "right"; ctx.fillStyle = "#6b6b74"; ctx.font = `500 24px ${UI}`; ctx.fillText(`${d.name}#${d.tag}`, W - 80, 790); ctx.textAlign = "left"; }
}

export async function drawPeopleSlide(canvas: HTMLCanvasElement, d: WrapData): Promise<void> {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  canvas.width = W; canvas.height = H;
  frame(ctx, "Who and when", `${d.games} games this act`, d.label);
  const tiles: [string, string, string, string][] = [];
  if (d.duo) tiles.push(["Best duo", d.duo.name, `${d.duo.wins}–${d.duo.losses} together`, d.duo.wins >= d.duo.losses ? UP : DOWN]);
  if (d.nemesis) tiles.push(["Nemesis", d.nemesis.name, `you went ${d.nemesis.wins}–${d.nemesis.losses} against them`, DOWN]);
  if (d.time) tiles.push(["You win most", d.time.phrase, `${d.time.wins} of ${d.time.games} games`, UP]);
  if (!tiles.length) tiles.push(["This act", `${d.games} games`, "Play with friends and Radian fills this in", "#f4f4f5"]);
  const tw = (W - 160 - (tiles.length - 1) * 30) / tiles.length;
  tiles.forEach(([k, big, sub, tone], i) => {
    const x = 80 + i * (tw + 30), y = 390;
    ctx.fillStyle = "#111113"; ctx.beginPath(); ctx.roundRect(x, y, tw, 280, 20); ctx.fill();
    ctx.fillStyle = tone; ctx.fillRect(x + 32, y + 36, 40, 4);
    ctx.fillStyle = "#8b8b94"; ctx.font = `600 26px ${UI}`; ctx.fillText(k, x + 32, y + 92);
    const size = fitFont(ctx, big, 700, 60, UI, tw - 64);
    ctx.fillStyle = "#f4f4f5"; ctx.font = `700 ${size}px ${UI}`; ctx.fillText(big, x + 32, y + 168);
    ctx.fillStyle = "#a3a3ab"; ctx.font = `500 24px ${UI}`; ctx.fillText(sub, x + 32, y + 222);
  });
  if (d.name) { ctx.textAlign = "right"; ctx.fillStyle = "#6b6b74"; ctx.font = `500 24px ${UI}`; ctx.fillText(`${d.name}#${d.tag}`, W - 80, 790); ctx.textAlign = "left"; }
}

const PARTS = [
  { phrase: "in the mornings", from: 6, to: 12 },
  { phrase: "in the afternoons", from: 12, to: 17 },
  { phrase: "in the evenings", from: 17, to: 22 },
  { phrase: "late at night", from: 22, to: 26 },
  { phrase: "after 2 AM", from: 2, to: 6 },
];

/** Everything slides 2 and 3 need, from the snapshot. */
export function wrapData(s: Snapshot, act: ActSummary): WrapData {
  const recap = act.recap!;
  const ranked = myMatches(s).filter((m) => /competitive/i.test(m.mode) && m.ts && (m.result === "W" || m.result === "L"));
  const by = PARTS.map(() => ({ w: 0, n: 0 }));
  for (const m of ranked) {
    const h0 = new Date(m.ts! * 1000).getHours(); const h = h0 < 2 ? h0 + 24 : h0;
    const i = PARTS.findIndex((p) => h >= p.from && h < p.to);
    if (i >= 0) { by[i].n += 1; by[i].w += m.result === "W" ? 1 : 0; }
  }
  const best = by.map((b, i) => ({ ...b, i })).filter((b) => b.n >= 6).sort((a, b) => b.w / b.n - a.w / a.n)[0];
  const duo = (s.people?.duos || []).filter((r) => r.games >= 3 && r.name !== "?????").sort((a, b) => b.games - a.games)[0];
  const nem = (s.people?.rivals || []).filter((r) => r.games >= 3 && r.losses > r.wins && r.name !== "?????").sort((a, b) => (b.losses - b.wins) - (a.losses - a.wins))[0];
  return {
    label: recap.label, name: s.you.name, tag: s.you.tag,
    agents: act.agents, maps: act.maps, games: act.games,
    duo: duo ? { name: duo.name, games: duo.games, wins: duo.wins, losses: duo.losses } : null,
    nemesis: nem ? { name: nem.name, games: nem.games, wins: nem.wins, losses: nem.losses } : null,
    time: best ? { phrase: PARTS[best.i].phrase, wins: best.w, games: best.n } : null,
  };
}

/* ------------------------------------------------------------ saving */

async function sendImage(canvas: HTMLCanvasElement, mode: "save" | "copy", name: string): Promise<string> {
  const data = canvas.toDataURL("image/png").split(",")[1] || "";
  const id = Math.random().toString(36).slice(2, 10);
  const size = 60_000;
  const n = Math.ceil(data.length / size);
  let last: { ok?: boolean; message?: string } = {};
  for (let i = 0; i < n; i++) {
    last = await command("image", { id, i: String(i), n: String(n), mode, name, data: data.slice(i * size, (i + 1) * size) });
    if (last.ok === false) break;
  }
  return last.message || "";
}

async function copyImage(canvas: HTMLCanvasElement, name: string): Promise<string> {
  try {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    if (blob && "ClipboardItem" in window) {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      return "Copied. Paste it into Discord.";
    }
  } catch {
    /* fall back to Radian copying it */
  }
  if (!inApp) return "Copying needs the Radian app.";
  return (await sendImage(canvas, "copy", name)) || "Copied. Paste it into Discord.";
}

export function RecapButton({ s }: { s: Snapshot }) {
  const [open, setOpen] = useState(false);
  const a = s.actRecord && "complete" in s.actRecord ? s.actRecord : null;
  if (!a?.complete || !a.recap || a.games < 1 || !featureOn(s, "recap")) return null;
  return (
    <>
      <button type="button" className="hero-share" onClick={() => setOpen(true)}>
        <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M8 2v8M4.5 5.5 8 2l3.5 3.5M3 9.5V13h10V9.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Act wrapped
      </button>
      {open ? <RecapDialog s={s} act={a} close={() => setOpen(false)} /> : null}
    </>
  );
}

function RecapDialog({ s, act, close }: { s: Snapshot; act: ActSummary; close: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [showName, setShowName] = useState(true);
  const [slide, setSlide] = useState(0);
  const wrap = wrapData(s, act);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const recap = act.recap!;
  const fileName = `Radian ${recap.label.replace(/[·]/g, "").replace(/\s+/g, " ").trim()} wrapped ${slide + 1}`;

  useEffect(() => {
    if (!canvas.current) return;
    const who = showName ? { name: s.you.name, tag: s.you.tag } : { name: "", tag: "" };
    if (slide === 1) { void drawAgentsSlide(canvas.current, { ...wrap, ...who }); return; }
    if (slide === 2) { void drawPeopleSlide(canvas.current, { ...wrap, ...who }); return; }
    void drawRecap(canvas.current, {
      recap,
      act,
      name: s.you.name,
      tag: s.you.tag,
      rank: s.you.rank,
      rr: s.you.rr,
      agent: act.agents[0]?.name || recap.best?.agent || "",
    }, showName);
  }, [showName, slide, recap, act, s.you.name, s.you.tag, s.you.rank, s.you.rr]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") setSlide((x) => Math.min(2, x + 1));
      if (e.key === "ArrowLeft") setSlide((x) => Math.max(0, x - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const run = async (fn: () => Promise<string>) => {
    if (!canvas.current || busy) return;
    setBusy(true);
    setNote("");
    try {
      setNote(await fn());
    } catch {
      setNote("That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="recap-veil" onClick={close} role="dialog" aria-modal="true" aria-label="Your act, wrapped">
      <div className="recap-box" onClick={(e) => e.stopPropagation()}>
        <div className="recap-head">
          <h3>Your act, wrapped</h3>
          <div className="recap-tabs" role="tablist">
            {["RR and rank", "Agents and maps", "Who and when"].map((t, i) => (
              <button key={t} type="button" role="tab" aria-selected={slide === i} className={slide === i ? "on" : ""} onClick={() => setSlide(i)}>{t}</button>
            ))}
          </div>
          <button type="button" className="recap-x" onClick={close} aria-label="Close">×</button>
        </div>
        <canvas ref={canvas} className="recap-canvas" width={W} height={H} />
        <div className="recap-foot">
          <label className="recap-toggle">
            <input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />
            <span>Show my Riot name</span>
          </label>
          {note ? <span className="recap-note">{note}</span> : null}
          <button type="button" disabled={busy} onClick={() => void run(() => copyImage(canvas.current!, fileName))}>Copy image</button>
          <button type="button" className="primary" disabled={busy || !inApp} title={inApp ? "" : "Saving needs the Radian app"} onClick={() => void run(() => sendImage(canvas.current!, "save", fileName))}>
            {busy ? "Working…" : "Save image"}
          </button>
        </div>
      </div>
    </div>
  );
}

/** On Home in the last week of an act: "Your act, wrapped" is ready. */
export function WrappedBanner({ s }: { s: Snapshot }) {
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => { try { return window.localStorage.getItem("radian.one.wrapSeen") || ""; } catch { return ""; } });
  const a = s.actRecord && "complete" in s.actRecord ? s.actRecord : null;
  if (!a?.complete || !a.recap || a.games < 5 || !featureOn(s, "recap") || !a.endsAt) return null;
  const left = a.endsAt - Date.now();
  const days = Math.ceil(left / 86_400_000);
  if (left <= 0 || days > 7 || hidden === a.recap.label) return null;
  const hide = () => { try { window.localStorage.setItem("radian.one.wrapSeen", a.recap!.label); } catch { /* storage off */ } setHidden(a.recap!.label); };
  return (
    <>
      <section className="wrap-banner" aria-label="Act wrapped">
        <div><b>{a.recap.label} ends in {days} day{days === 1 ? "" : "s"}.</b><span>Your act, wrapped: RR, agents, maps and who you won with, ready to share.</span></div>
        <button type="button" className="primary" onClick={() => setOpen(true)}>Open</button>
        <button type="button" className="wrap-x" onClick={hide} aria-label="Hide until next act">×</button>
      </section>
      {open ? <RecapDialog s={s} act={a} close={() => setOpen(false)} /> : null}
    </>
  );
}
