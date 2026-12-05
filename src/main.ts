// Browser layer: rendering (sprites with placeholder fallback), feedback, audio, input, lifecycle, records.
import { audio, sfx, suspendAudio, unlockAudio } from './audio';
import { CONFIG, type Config } from './core/config';
import { other, type Lane } from './core/field';
import { command, lbAttack, lbState, newRun, tick, type Run } from './core/run';
import { pixelText } from './pixel-text';
import { exportLog, logCount, logRun } from './playtest';
import { FRAMES, cycle, has, region, sprite, word, type Word } from './sprites';

const W = 360, H = 640, ROW_H = 72, RB_Y = 460;
const LANE_X: Record<Lane, number> = { LEFT: 120, RIGHT: 240 };
const INK = '#101a28', PANEL = '#192c42', TRIM = '#455e79';
const WHITE = '#f9f2d4', MUTED = '#adc2d4', GOLD = '#ffc857';
const GRASS = ['#427d39', '#4b8a40'];
const PAINT = '#d9e7ad';
const params = new URLSearchParams(location.search);
const FIXED_SEED = params.get('seed');
const DEBUG = params.has('debug');
const PLAYTEST = params.has('playtest'); // shows the log export button
const START_ROW = Math.max(0, Math.floor(Number(params.get('from') ?? 0) / 5)); // debug: ?from=600 yards

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;
ctx.imageSmoothingEnabled = false;

// --- persistence (works without storage) ---
const load = <T>(k: string, def: T): T => { try { return { ...def, ...JSON.parse(localStorage.getItem(k) ?? '{}') }; } catch { return def; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const best = load('juke.best', { yards: 0, score: 0 });
const settings = load('juke.settings', { sound: true, shake: true });
// Daily: one seed per local calendar day; the best run of the day is kept as a ghost.
// Ghost steps are encoded as activeMs * 2 + (RIGHT ? 1 : 0); step i lands on row i + 1.
const today = () => new Date().toLocaleDateString('sv'); // YYYY-MM-DD
type Daily = { date: string; yards: number; steps: number[]; endMs: number };
let daily = load<Daily>('juke.daily', { date: '', yards: 0, steps: [], endMs: 0 });
const dailyNow = () => (daily.date === today() ? daily : { date: today(), yards: 0, steps: [], endMs: 0 });
audio.on = settings.sound;
const fmtScore = (half: number) => `${Math.floor(half / 2)}${half % 2 ? '.5' : ''}`;
const vibrate = (ms: number) => { if (settings.shake && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(ms); };

// --- active clock: µs, frozen while paused/hidden ---
let activeBase = 0;
let runningSince: number | null = null; // performance.now() ms
const activeAt = (ms: number) =>
  runningSince === null ? activeBase : activeBase + Math.max(0, Math.round((ms - runningSince) * 1000));

type Phase = 'title' | 'play' | 'paused' | 'over';
let phase: Phase = 'title';
let run: Run | null = null;
let overAt = 0;
let newBest = { yards: false, score: false, daily: false };
let mode: 'free' | 'daily' = 'free';
let ghost: Daily | null = null; // frozen copy for the current run
let ghostIdx = 0, ghostX = LANE_X.LEFT;

// --- presentation state (never feeds back into the core) ---
let camRow = 0, rbX = LANE_X.LEFT;
let clutchAt = -1e9, clutchFrom: Lane = 'LEFT', truckAt = -1e9;
let stepAt = -1e9, cutAt = -1e9, cutDir: Lane = 'LEFT', jukeAt = -1e9, tdAt = -1e9, startAt = 0;
let shake = 0, hitStopUntil = 0, pursuerStepAcc = 0, bitRow = -1; // bitRow: LB fake already announced
let stepTimes: number[] = [];
let stepLanes: Lane[] = [];
type Particle = { x: number; wy: number; vx: number; vy: number; life: number; max: number; color: string; size: number };
let particles: Particle[] = [];
let marks: { x: number; wy: number; t0: number }[] = [];
// Short sprite animations from fx.png at a world position (dust, sparks).
let anims: { frames: readonly number[]; x: number; wy: number; t0: number; fps: number }[] = [];
// The defender the RB just beat: knocked down by a truck, or fooled by a juke/fake.
let beat: { row: number; x: number; kind: 'dl' | 'lb' | 'fooled'; t0: number } | null = null;
let popups: { text: string; color: string; x: number; y: number; t0: number; size: number; word?: Word; scale?: number; sub?: string }[] = [];

const rowY = (r: number) => RB_Y - (r - camRow) * ROW_H;
const worldToY = (wy: number) => RB_Y + camRow * ROW_H - wy; // wy = row * ROW_H

function start() {
  const d = dailyNow();
  const seed = mode === 'daily' ? `daily-${d.date}` : FIXED_SEED ?? crypto.getRandomValues(new Uint32Array(2)).join('-');
  run = newRun(seed, undefined, mode === 'daily' ? 0 : START_ROW);
  ghost = mode === 'daily' && d.steps.length ? d : null;
  ghostIdx = 0; ghostX = LANE_X.LEFT;
  activeBase = 0;
  runningSince = performance.now();
  camRow = run.row; rbX = LANE_X.LEFT;
  particles = []; marks = []; popups = []; anims = []; beat = null;
  stepAt = cutAt = jukeAt = tdAt = clutchAt = truckAt = -1e9;
  startAt = performance.now();
  bitRow = -1;
  shake = 0;
  stepTimes = [];
  stepLanes = [];
  sfx.whistle();
  phase = 'play'; // the start tap itself is not a step
}

function finish() {
  const r = run!;
  const now = performance.now();
  phase = 'over';
  overAt = now;
  runningSince = null;
  const counts = mode === 'daily' || START_ROW === 0; // debug starts never touch records
  const d = dailyNow();
  newBest = { yards: counts && r.yards > best.yards, score: counts && r.score > best.score, daily: mode === 'daily' && r.yards > d.yards };
  if (newBest.daily) {
    daily = { date: d.date, yards: r.yards, endMs: Math.round(r.over!.t / 1000),
      steps: stepTimes.map((t, i) => Math.round(t / 1000) * 2 + (stepLanes[i] === 'RIGHT' ? 1 : 0)) };
    save('juke.daily', daily);
  }
  if (newBest.yards) best.yards = r.yards;
  if (newBest.score) best.score = r.score;
  save('juke.best', best);
  logRun(r, stepTimes, START_ROW);
  if (r.over!.cause === 'TACKLED') {
    sfx.tackle();
    kick(10);
    hitStopUntil = now + 90;
    burst(LANE_X[r.over!.lane], (r.over!.row - 0.3) * ROW_H, 18, ['#fff', '#ffd54a']);
    vibrate(120);
  } else {
    sfx.caught();
    kick(6);
    vibrate(80);
  }
  if (newBest.yards || newBest.score || newBest.daily) setTimeout(() => sfx.newBest(), 450);
}

function pause() {
  if (phase !== 'play') return;
  activeBase = activeAt(performance.now());
  runningSince = null;
  suspendAudio();
  if (tick(run!, activeBase)) return finish();
  phase = 'paused';
}

const kick = (amp: number) => { if (settings.shake) shake = Math.max(shake, amp); };
/** `sub` (points) is drawn under the word sprite; without the sprite `text` already carries it. */
function popup(text: string, color: string, x: number, y: number, size = 22, w?: Word, scale = 1, sub?: string) {
  popups.push({ text, color, x, y, t0: performance.now(), size, word: w, scale, sub });
}
function burst(x: number, wy: number, n: number, colors: string[], speed = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = (40 + Math.random() * 90) * speed;
    const max = 250 + Math.random() * 250;
    particles.push({ x, wy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: max, max, color: colors[i % colors.length], size: 2 + (i % 2) });
  }
}

function onStep(r: Run, prevLane: Lane) {
  const now = performance.now();
  const ev = r.last!;
  const feetWy = r.row * ROW_H - 16;
  stepAt = now;
  stepTimes.push(r.lastStepT!);
  stepLanes.push(r.lane);
  sfx.step(r.streak);
  // grass kicked backwards (down-screen), more with momentum
  for (let i = 0; i < 4 + Math.min(r.streak, 20) / 4; i++) {
    const max = 200 + Math.random() * 200;
    particles.push({
      x: LANE_X[r.lane] + (Math.random() - 0.5) * 16, wy: feetWy, vx: (Math.random() - 0.5) * 60,
      vy: -(60 + Math.random() * 80), life: max, max, color: i % 3 ? '#4f9e3a' : '#6b4a2a', size: 2,
    });
  }
  marks.push({ x: LANE_X[r.lane] + (r.row % 2 ? 5 : -5), wy: feetWy, t0: now });
  if (marks.length > 40) marks.shift();
  if (r.lane !== prevLane) {
    cutAt = now; cutDir = r.lane;
    sfx.cut();
    burst(LANE_X[prevLane] + (r.lane === 'RIGHT' ? 10 : -10), feetWy, 6, ['#c9b48a', '#a08860'], 0.6);
    anims.push({ frames: [FRAMES.fx.dust], x: LANE_X[prevLane], wy: feetWy + 8, t0: now, fps: 6 });
  }
  if (ev.juke || ev.fake) {
    jukeAt = now;
    sfx.juke();
    if (ev.fake) popup('FAKE +40', '#ffd54a', LANE_X[r.lane], RB_Y - 60, 22, 'fake', 1, '+40');
    else popup('JUKE!', '#ffd54a', LANE_X[r.lane], RB_Y - 60, 26, 'juke');
    burst(LANE_X[other(r.lane)], r.row * ROW_H, 10, ['#fff', '#ffd54a']);
    anims.push({ frames: FRAMES.fx.spark, x: LANE_X[other(r.lane)], wy: r.row * ROW_H + 20, t0: now, fps: 14 });
    beat = { row: r.row, x: LANE_X[other(r.lane)], kind: 'fooled', t0: now };
    vibrate(30);
  }
  if (ev.clutch) {
    clutchAt = now; clutchFrom = prevLane;
    sfx.juke();
    sfx.block();
    kick(5);
    popup('CLUTCH!', '#9ad7ff', W / 2, RB_Y - 90, 28, 'clutch');
    burst(LANE_X[prevLane], (r.row - 1) * ROW_H, 14, ['#fff', '#9ad7ff']);
    vibrate(40);
  }
  if (ev.truck) {
    truckAt = now;
    sfx.truck();
    kick(8);
    hitStopUntil = now + 60;
    popup('TRUCK!', '#ff9a4a', LANE_X[r.lane], RB_Y - 60, 26, 'truck');
    burst(LANE_X[r.lane], r.row * ROW_H + 10, 16, ['#fff', '#ff9a4a', '#b52742']);
    anims.push({ frames: FRAMES.fx.spark, x: LANE_X[r.lane], wy: r.row * ROW_H + 30, t0: now, fps: 12 });
    beat = { row: r.row, x: LANE_X[r.lane] + (r.lane === 'LEFT' ? -26 : 26), kind: r.field.at(r.row) === 'DYNAMIC' ? 'lb' : 'dl', t0: now };
    vibrate(60);
  }
  if (ev.block) {
    sfx.block();
    kick(3);
    popup('BLOCK +10', '#9ad7ff', LANE_X[r.lane], RB_Y - 56, 16, 'block', 1, '+10');
    burst(LANE_X[r.lane], r.row * ROW_H + 10, 10, ['#fff', '#9ad7ff']);
    anims.push({ frames: FRAMES.fx.spark, x: LANE_X[r.lane] + 6, wy: r.row * ROW_H + 26, t0: now, fps: 14 });
  }
  if (ev.touchdown) {
    tdAt = now;
    sfx.touchdown();
    popup('TOUCHDOWN!', '#ffd54a', W / 2, 140, 34, 'touchdown', 2);
    vibrate(50);
  }
}

// --- input ---
const BUTTONS = {
  sound: { x: 50, y: 500, w: 120, h: 36 }, shake: { x: 190, y: 500, w: 120, h: 36 },
  daily: { x: 50, y: 546, w: 260, h: 36 },
  log: { x: 90, y: 590, w: 180, h: 26 },
};
const hit = (b: { x: number; y: number; w: number; h: number }, x: number, y: number) =>
  x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;

function toggle(k: 'sound' | 'shake') {
  settings[k] = !settings[k];
  audio.on = settings.sound;
  save('juke.settings', settings);
  if (k === 'sound' && settings.sound) sfx.step(0);
}

function input(lane: Lane, ms: number) {
  unlockAudio();
  if (phase === 'title') return start();
  if (phase === 'paused') { runningSince = performance.now(); phase = 'play'; return; }
  if (phase === 'over') { if (performance.now() - overAt > 350) start(); return; }
  const r = run!;
  const prevLane = r.lane;
  const res = command(r, lane, Math.max(activeAt(ms), r.t));
  if (res === 'tackled' || res === 'caught') return finish();
  if (res === 'step') onStep(r, prevLane);
}

canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * W, y = ((e.clientY - rect.top) / rect.height) * H;
  if (phase === 'title') { // settings buttons are not game input
    if (hit(BUTTONS.sound, x, y)) return toggle('sound');
    if (hit(BUTTONS.shake, x, y)) return toggle('shake');
    if (PLAYTEST && hit(BUTTONS.log, x, y)) return void exportLog();
    mode = hit(BUTTONS.daily, x, y) ? 'daily' : 'free';
  }
  input(x < W / 2 ? 'LEFT' : 'RIGHT', e.timeStamp);
});
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const lane = e.key === 'ArrowLeft' ? 'LEFT' : e.key === 'ArrowRight' ? 'RIGHT' : null;
  if (lane) input(lane, e.timeStamp);
  else if ((e.key === ' ' || e.key === 'Enter') && phase !== 'play') input('LEFT', e.timeStamp);
  else if (e.key === 'm' || e.key === 'M') toggle('sound');
});
for (const ev of ['touchend', 'click', 'keydown']) document.addEventListener(ev, unlockAudio, { passive: true });
for (const ev of ['contextmenu', 'dblclick', 'gesturestart']) document.addEventListener(ev, (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', pause);

// --- layout: fit 9:16, integer scale when possible ---
function fit() {
  const cs = getComputedStyle(document.body);
  const px = (v: string) => parseFloat(v) || 0;
  const aw = innerWidth - px(cs.paddingLeft) - px(cs.paddingRight); // minus safe areas
  const ah = innerHeight - px(cs.paddingTop) - px(cs.paddingBottom);
  const s = Math.min(aw / W, ah / H);
  const k = s >= 1 ? Math.floor(s * devicePixelRatio) / devicePixelRatio : s;
  canvas.style.width = `${W * k}px`;
  canvas.style.height = `${H * k}px`;
}
addEventListener('resize', fit);
fit();

// --- drawing helpers ---
function text(s: string, x: number, y: number, size: number, color = WHITE, align: CanvasTextAlign = 'center') {
  pixelText(ctx, s, x, y, size, color, align);
}

function shadow(x: number, y: number, w: number) {
  const left = Math.round(x - w / 2);
  const top = Math.round(y - 4);
  ctx.fillStyle = 'rgba(22,51,29,.42)';
  ctx.fillRect(left, top + 2, w, 4);
  ctx.fillRect(left + 4, top, w - 8, 2);
  ctx.fillRect(left + 4, top + 6, w - 8, 2);
}

/** Placeholder body: jersey, pads, helmet. `lean` shifts the upper body. */
function body(x: number, y: number, jersey: string, w: number, h: number, num: string, helmet: string, lean = 0) {
  const top = y - h;
  ctx.fillStyle = '#222';
  ctx.fillRect(x - w / 2 + 3, y - 10, w / 2 - 5, 10); // legs
  ctx.fillRect(x + 2, y - 10, w / 2 - 5, 10);
  ctx.fillStyle = jersey;
  ctx.fillRect(x - w / 2 + lean, top + 10, w, h - 18);
  ctx.fillStyle = 'rgba(255,255,255,.18)';
  ctx.fillRect(x - w / 2 + lean, top + 10, w, 4); // pads highlight
  ctx.fillStyle = helmet;
  ctx.fillRect(x - 7 + lean * 1.4, top, 14, 13);
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.fillRect(x - 7 + lean * 1.4, top + 9, 14, 2); // face mask hint
  text(num, x + lean, top + h / 2 + 6, 11);
}

/** Two chevrons pointing down (attack) or up (open lane): readable without colour. */
function chevrons(x: number, y: number, color: string, up = false) {
  if (sprite(ctx, 'fx', up ? FRAMES.fx.chevronUp : FRAMES.fx.chevronDown, x, y + 16)) return;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 7;
  const path = (stroke: string) => {
    ctx.strokeStyle = stroke;
    for (const dy of [-10, 6]) {
      const s = up ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(x - 14, y + dy - 6 * s);
      ctx.lineTo(x, y + dy + 6 * s);
      ctx.lineTo(x + 14, y + dy - 6 * s);
      ctx.stroke();
    }
  };
  path('rgba(0,0,0,.6)');
  ctx.lineWidth = 4;
  path(color);
}

// --- world ---
const DL_JERSEY = '#b52742', DEF_HELMET = '#841e37', LB_JERSEY = '#cc3650', HOME_JERSEY = '#265ac0', HOME_HELMET = '#265ac0';

function drawStands(now: number) {
  const cheer = now - tdAt < 1400;
  if (cheer && has('crowd')) {
    const f = 1 + (Math.floor(now / 120) % 3);
    const off = ((camRow * ROW_H) % 64 + 64) % 64;
    for (let y = off - 64; y < H; y += 64) {
      region(ctx, 'crowd', f * 32, 0, 32, 64, -4, y);
      region(ctx, 'crowd', f * 32, 0, 32, 64, W - 28, y, 32, 64, true);
    }
    return;
  }
  if (has('stands')) {
    const off = (((camRow * ROW_H) % 256) + 256) % 256; // scroll with the field
    for (let y = off - 256; y < H; y += 256) {
      region(ctx, 'stands', 0, 0, 32, 256, -4, y);
      region(ctx, 'stands', 32, 0, 32, 256, W - 28, y);
    }
    return;
  }
  const first = Math.floor(camRow) - 4, last = Math.ceil(camRow) + 8;
  for (let i = first; i <= last; i++) {
    const y = rowY(i);
    for (const side of [0, 1]) {
      const x0 = side ? W - 26 : 0;
      ctx.fillStyle = '#3b3b48';
      ctx.fillRect(x0, y - ROW_H / 2, 26, ROW_H);
      // tiny spectators: deterministic per row so they scroll with the field
      for (let s = 0; s < 12; s++) {
        const h = Math.imul(i * 31 + s * 7 + side * 101, 2654435761) >>> 0;
        const sx = x0 + 3 + (s % 3) * 7 + (side ? 2 : 0);
        const jump = cheer && (h & 1) ? -2 - (Math.floor(now / 90 + s) % 2) * 2 : 0;
        const sy = y - ROW_H / 2 + 4 + Math.floor(s / 3) * 17 + jump;
        ctx.fillStyle = ['#1e4fb3', '#f2f2f2', '#1e4fb3', '#9e1b1b', '#e0c090', '#6b4a2a'][h % 6];
        ctx.fillRect(sx, sy + 4, 5, 6);
        ctx.fillStyle = ['#e0c090', '#a0703a', '#6b4a2a', '#f0d0a0'][(h >> 3) % 4];
        ctx.fillRect(sx + 1, sy, 3, 4);
      }
    }
  }
  ctx.fillStyle = '#e8e8e8'; // padded wall
  ctx.fillRect(26, 0, 2, H);
  ctx.fillRect(W - 28, 0, 2, H);
}

function drawField(cfg: Config) {
  ctx.fillStyle = GRASS[0];
  ctx.fillRect(0, 0, W, H);
  const field = cfg.rowsPerField;
  for (let i = Math.floor(camRow) - 4; i <= Math.ceil(camRow) + 8; i++) {
    const y = Math.round(rowY(i));
    const top = y - ROW_H / 2;
    const endzone = i > 0 && i % field === 0;
    if (endzone) {
      if (!region(ctx, 'endzone', 0, 0, 300, 72, 30, top)) {
        ctx.fillStyle = HOME_JERSEY;
        ctx.fillRect(30, top, W - 60, ROW_H);
        text('HOUNDS', W / 2, y + 14, 28);
      }
      continue;
    }
    const yards = (((i % field) + field) % field) * cfg.yardsPerStep;
    const major = yards % 10 === 0;
    ctx.fillStyle = GRASS[Math.floor(yards / 10) % 2];
    ctx.fillRect(30, top, W - 60, ROW_H);
    ctx.fillStyle = PAINT;
    for (const x of [30, 147, 205, W - 38]) ctx.fillRect(x, y - 1, 8, 2);
    if (major) {
      ctx.fillRect(30, top, W - 60, 2);
      if (yards === 0) continue;
      const n = String(Math.min(yards, field * cfg.yardsPerStep - yards));
      pixelText(ctx, n, 58, top + 22, 14, PAINT, 'center', false);
      pixelText(ctx, n, W - 58, top + 22, 14, PAINT, 'center', false);
    }
  }
  ctx.fillStyle = PAINT;
  ctx.fillRect(28, 0, 2, H);
  ctx.fillRect(W - 30, 0, 2, H);
}

function drawDL(x: number, y: number, now: number, state: 'stance' | 'lunge' | 'blocked') {
  shadow(x, y, 36);
  const f = state === 'lunge' ? FRAMES.dl.lunge : state === 'blocked' ? FRAMES.dl.blocked : cycle(FRAMES.dl.stance, now + x * 7, 2);
  if (sprite(ctx, 'dl', f, x, y + 4)) return;
  body(x, y + 4, state === 'blocked' ? '#6e1414' : DL_JERSEY, 46, 46, '9', DEF_HELMET, state === 'blocked' ? 3 : 0);
}

/** The defender the RB just went through or past, drawn on the RB's row until it scrolls away. */
function drawBeaten(r: Run, now: number) {
  if (!beat || beat.row < r.row - 2) return;
  const y = rowY(beat.row) + 18, since = now - beat.t0;
  shadow(beat.x, y, beat.kind === 'dl' ? 36 : 26);
  if (beat.kind === 'dl') {
    if (!sprite(ctx, 'dl', since < 150 ? FRAMES.dl.missed : FRAMES.dl.down, beat.x, y + 4)) return;
    if (since > 150 && since < 1500) sprite(ctx, 'fx', FRAMES.fx.star, beat.x + Math.round(Math.sin(now / 90) * 10), y - 22);
  } else sprite(ctx, 'lb', FRAMES.lb.missed, beat.x, y - 4);
}

function drawRow(r: Run, i: number, now: number) {
  const cell = r.field.at(i), y = rowY(i) + 18;
  const lunging = r.over?.cause === 'TACKLED' && r.over.row === i;
  switch (cell) {
    case 'STATIC_LEFT': return drawDL(LANE_X.LEFT, y, now, lunging ? 'lunge' : 'stance');
    case 'STATIC_RIGHT': return drawDL(LANE_X.RIGHT, y, now, lunging ? 'lunge' : 'stance');
    case 'BLOCK_LEFT':
    case 'BLOCK_RIGHT': {
      const open: Lane = cell === 'BLOCK_LEFT' ? 'LEFT' : 'RIGHT';
      drawDL(LANE_X[other(open)], y, now, lunging ? 'lunge' : 'stance');
      drawDL(LANE_X[open] + 8, y - 12, now, 'blocked');
      const ax = LANE_X[open] - 4, ay = y + 10;
      shadow(ax, ay, 32);
      if (!sprite(ctx, 'ally', cycle(FRAMES.ally.drive, now, 6), ax, ay)) body(ax, ay, '#f2f2f2', 40, 40, '64', HOME_HELMET, 2);
      return chevrons(LANE_X[open] - 38, rowY(i), '#7cf07c', true);
    }
    case 'DYNAMIC': {
      const st = lbState(r, i);
      const lb = lbAttack(r, i);
      const atk = lb?.lane ?? 'LEFT';
      // Hold telegraph: from half the fake hold the committed LB fidgets; then it bites and switches once.
      const hold = st === 'COMMITTED' && r.lastStepT !== null && !r.over ? r.t - r.lastStepT : 0;
      const nervous = !lb?.faked && hold >= r.cfg.fakeHoldUs / 2;
      if (lb?.faked && bitRow !== i) {
        bitRow = i;
        sfx.cut();
        burst(LANE_X[atk], i * ROW_H, 8, ['#fff', '#c9b48a'], 0.7);
      }
      if (st === 'COMMITTED') {
        ctx.fillStyle = 'rgba(255,82,82,.3)';
        ctx.fillRect(LANE_X[atk] - 42, rowY(i) - ROW_H / 2 + 2, 84, ROW_H - 4);
        chevrons(LANE_X[atk], rowY(i) - 4, '#fff');
      }
      const x = (st === 'COMMITTED' ? W / 2 + (LANE_X[atk] - W / 2) * (lunging ? 1 : 0.65) : W / 2)
        + (nervous ? (Math.floor(now / 50) % 2 ? 2 : -2) : 0);
      shadow(x, y - 4, 26);
      const toRight = atk === 'RIGHT';
      const f = lunging ? (toRight ? FRAMES.lb.lungeRight : FRAMES.lb.lungeLeft)
        : st === 'COMMITTED' ? (toRight ? FRAMES.lb.leanRight : FRAMES.lb.leanLeft)
        : st === 'READING' ? FRAMES.lb.read : cycle(FRAMES.lb.wait, now, 3);
      if (!sprite(ctx, 'lb', f, x, y - 4)) body(x, y - 4, LB_JERSEY, 32, 40, '52', DEF_HELMET, st === 'COMMITTED' ? (toRight ? 5 : -5) : 0);
      if (st === 'READING' && !sprite(ctx, 'fx', FRAMES.fx.question, x + 26, y - 30)) text('?', x + 22, y - 44, 18, '#ffd54a');
      if (nervous && Math.floor(now / 100) % 2 && !sprite(ctx, 'fx', FRAMES.fx.exclamation, x + 26, y - 30)) text('!', x + 22, y - 44, 18, '#ff9a4a');
      return;
    }
  }
}

function drawRB(r: Run, now: number) {
  const x = rbX, y = RB_Y + 22;
  const sinceStep = now - stepAt;
  const momentum = Math.min(r.streak, 20) / 20;
  shadow(x, y, 24);
  const over = r.over;
  let f: number, lean = 0, bob = 0, sheet: 'rb' | 'rb2' = 'rb', flip = false;
  const rb2 = has('rb2');
  if (over) {
    f = FRAMES.rb.tackled[Math.min(1, Math.floor((now - overAt) / 120))];
  } else if (rb2 && now - truckAt < 320) {
    sheet = 'rb2';
    f = FRAMES.rb2.truck[Math.floor((now - truckAt) / 80)];
  } else if (rb2 && now - clutchAt < 240) {
    sheet = 'rb2';
    f = FRAMES.rb2.clutch[Math.floor((now - clutchAt) / 80)];
    flip = clutchFrom === 'LEFT'; // drawn dodging to image left
  } else if (now - jukeAt < 240) {
    f = FRAMES.rb.juke[Math.min(2, Math.floor((now - jukeAt) / 80))];
    lean = cutDir === 'RIGHT' ? 6 : -6;
  } else if (now - cutAt < 130) {
    f = cutDir === 'LEFT' ? FRAMES.rb.cutLeft : FRAMES.rb.cutRight;
    lean = cutDir === 'RIGHT' ? 4 : -4;
  } else if (now - tdAt < 450 && stepAt === tdAt) {
    f = cycle(FRAMES.rb.celebrate, now - tdAt, 8);
  } else if (r.row === START_ROW && !over) {
    f = now - startAt < 400 ? FRAMES.rb.handoff : FRAMES.rb.idle;
  } else {
    f = momentum > 0.5 ? cycle([FRAMES.rb.sprint, ...FRAMES.rb.run], now, 14) : cycle(FRAMES.rb.run, now, 8 + momentum * 6);
    // Truck ready: the long stride becomes the "on fire" one, ball high.
    if (rb2 && f === FRAMES.rb.sprint && r.streak >= r.cfg.truckStreak) { sheet = 'rb2'; f = FRAMES.rb2.fire; }
    bob = sinceStep < 200 ? -2 : Math.round(Math.sin(now / 60));
  }
  if (r.streak >= 10 && phase === 'play') {
    ctx.globalAlpha = 0.2;
    sprite(ctx, sheet, f, x, y + bob + 10, flip);
    ctx.globalAlpha = 1;
  }
  // Sweat when the pursuer is breathing down his neck.
  if (!over && r.distance / 1e6 < 4 && Math.floor(now / 200) % 2) sprite(ctx, 'fx', FRAMES.fx.sweat, x + 18, y + bob - 40);
  if (sprite(ctx, sheet, f, x, y + bob, flip)) return;
  if (over) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(over.cause === 'TACKLED' ? 0.5 : -0.4);
    body(0, 0, HOME_JERSEY, 28, 42, '22', HOME_HELMET);
    ctx.restore();
  } else {
    if (now - jukeAt < 240) { ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(x - 18, y - 46, 36, 46); }
    body(x, y + bob, HOME_JERSEY, 28, 42, '22', HOME_HELMET, lean);
  }
  ctx.fillStyle = '#7a4a1e'; // ball tucked
  ctx.fillRect(x + 10 + lean, y - 24 + bob, 8, 6);
  ctx.fillStyle = '#fff';
  ctx.fillRect(x + 13 + lean, y - 22 + bob, 2, 2);
}

/** Best run of the day replayed by active time over the same field. */
function drawGhost(r: Run, now: number, dt: number) {
  const g = ghost;
  if (!g) return;
  const ms = r.t / 1000;
  while (ghostIdx < g.steps.length && g.steps[ghostIdx] / 2 <= ms) ghostIdx++; // ms*2+bit: floor(v/2) == ms
  const row = ghostIdx;
  const lane: Lane = ghostIdx && g.steps[ghostIdx - 1] % 2 ? 'RIGHT' : 'LEFT';
  ghostX += (LANE_X[lane] - ghostX) * (1 - Math.exp(-dt / 30));
  const done = ms >= g.endMs;
  const y = rowY(row) + 22;
  if (y < 90) return text(`▲ GHOST +${(row - r.row) * r.cfg.yardsPerStep}`, W / 2, 96, 12, WHITE);
  if (y > H - 20) return text(`GHOST -${(r.row - row) * r.cfg.yardsPerStep} ▼`, W / 2, H - 12, 12, MUTED);
  ctx.globalAlpha = 0.4;
  const f = done ? FRAMES.rb.tackled[1] : cycle(FRAMES.rb.run, now, 8);
  if (!sprite(ctx, 'rb', f, ghostX, y)) body(ghostX, y, '#fff', 28, 42, '22', '#fff');
  ctx.globalAlpha = 1;
}

function drawPursuer(r: Run, now: number) {
  const d = r.distance / 1e6;
  const caught = r.over?.cause === 'CAUGHT';
  const missed = now - clutchAt < 400; // dives into the lane the RB just left
  const y = caught ? RB_Y + 40 : missed ? RB_Y + 50 : RB_Y + 70 + d * 6;
  const x = missed ? LANE_X[clutchFrom] : rbX;
  shadow(x, y, 24);
  const f = caught ? FRAMES.pursuer.dive[Math.min(2, Math.floor((now - overAt) / 100))]
    : missed ? FRAMES.pursuer.dive[Math.min(2, Math.floor((now - clutchAt) / 100))] : cycle(FRAMES.pursuer.run, now, 10);
  if (!sprite(ctx, 'pursuer', f, x, y)) body(rbX, y, '#7a1414', 30, 42, '55', DEF_HELMET, caught ? 0 : Math.round(Math.sin(now / 50)) * 2);
}

function drawFx(now: number, dt: number, frozen: boolean) {
  for (const m of marks) {
    const a = 1 - (now - m.t0) / 1500;
    if (a <= 0) continue;
    ctx.fillStyle = `rgba(30,60,20,${0.5 * a})`;
    ctx.fillRect(m.x - 2, worldToY(m.wy), 4, 3);
  }
  marks = marks.filter((m) => now - m.t0 < 1500);
  for (const p of particles) {
    if (!frozen) {
      p.x += (p.vx * dt) / 1000;
      p.wy += (p.vy * dt) / 1000;
      p.vy -= (200 * dt) / 1000; // drift
      p.life -= dt;
    }
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(p.x), Math.round(worldToY(p.wy)), p.size, p.size);
  }
  ctx.globalAlpha = 1;
  particles = particles.filter((p) => p.life > 0);
  anims = anims.filter((a) => now - a.t0 < (a.frames.length * 1000) / a.fps);
  for (const a of anims) sprite(ctx, 'fx', a.frames[Math.floor(((now - a.t0) * a.fps) / 1000)], a.x, worldToY(a.wy));
}

function drawSpeedLines(r: Run, now: number) {
  if (r.streak < 5 || phase !== 'play') return;
  const n = r.streak >= 20 ? 10 : r.streak >= 10 ? 7 : 4;
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  for (let i = 0; i < n; i++) {
    const x = 40 + ((i * 97) % 280);
    const y = ((now * 0.9 + i * 137) % (H + 80)) - 40;
    ctx.fillRect(x, y, 2, 24);
  }
}

function panel(x: number, y: number, w: number, h: number) {
  ctx.fillStyle = INK;
  ctx.fillRect(x - 4, y + 4, w + 8, h - 4);
  ctx.fillRect(x, y, w, h + 4);
  ctx.fillStyle = PANEL;
  ctx.fillRect(x, y + 4, w, h - 8);
  ctx.fillStyle = TRIM;
  ctx.fillRect(x, y + 4, w, 2);
}

function action(label: string, y: number) {
  const x = 68, w = W - x * 2;
  ctx.fillStyle = '#9a551e';
  ctx.fillRect(x, y + 4, w, 40);
  ctx.fillStyle = GOLD;
  ctx.fillRect(x, y, w, 38);
  ctx.fillStyle = '#ffe3a2';
  ctx.fillRect(x, y, w, 2);
  pixelText(ctx, label, W / 2, y + 26, 14, INK, 'center', false);
}

function button(b: { x: number; y: number; w: number; h: number }, label: string, on: boolean) {
  panel(b.x, b.y, b.w, b.h);
  text(label, b.x + 12, b.y + 21, 12, WHITE, 'left');
  text(on ? 'ON' : 'OFF', b.x + b.w - 12, b.y + 21, 12, on ? GOLD : MUTED, 'right');
}

function drawTitle(now: number) {
  drawField(CONFIG);
  drawStands(now);
  panel(42, 116, 276, 342);
  if (!word(ctx, 'logo', W / 2, 184, 1.5)) text('JUKE!', W / 2, 207, 42, GOLD);
  ctx.save();
  ctx.translate(W / 2, 283);
  ctx.scale(1.5, 1.5);
  shadow(0, 0, 24);
  if (!sprite(ctx, 'rb', cycle(FRAMES.rb.run, now, 6), 0, 0)) body(0, 0, HOME_JERSEY, 26, 34, '22', HOME_HELMET);
  ctx.restore();
  ctx.fillStyle = TRIM;
  ctx.fillRect(68, 308, 224, 2);
  ctx.fillRect(179, 326, 2, 40);
  text('BEST YARDS', 123, 332, 12, MUTED);
  text('BEST SCORE', 237, 332, 12, MUTED);
  text(String(best.yards), 123, 360, 21, WHITE);
  text(fmtScore(best.score), 237, 360, 21, WHITE);
  action('TAP TO PLAY', 396);
  button(BUTTONS.sound, 'SOUND', settings.sound);
  button(BUTTONS.shake, 'SHAKE', settings.shake);
  const d = dailyNow();
  panel(BUTTONS.daily.x, BUTTONS.daily.y, BUTTONS.daily.w, BUTTONS.daily.h);
  const b = BUTTONS.daily;
  if (word(ctx, 'daily', b.x + 12 + 58, b.y + 18)) text(d.date.slice(5), b.x + 134, b.y + 23, 12, WHITE, 'left');
  else text(`DAILY ${d.date.slice(5)}`, b.x + 12, b.y + 23, 14, GOLD, 'left');
  text(d.yards ? `BEST ${d.yards}` : 'NEW FIELD', BUTTONS.daily.x + BUTTONS.daily.w - 12, BUTTONS.daily.y + 23, 12, d.yards ? WHITE : MUTED, 'right');
  if (PLAYTEST) {
    const b = BUTTONS.log;
    panel(b.x, b.y, b.w, b.h);
    text(`EXPORT LOG (${logCount()})`, b.x + b.w / 2, b.y + 17, 12, MUTED);
  } else text('← / → OR TAP HALVES · M MUTES', W / 2, 612, 12);
}

function drawHud(r: Run, distance: number) {
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, W, 78);
  ctx.fillStyle = PANEL;
  ctx.fillRect(0, 0, W, 72);
  ctx.fillStyle = TRIM;
  ctx.fillRect(0, 72, W, 2);
  ctx.fillRect(121, 13, 2, 47);
  ctx.fillRect(237, 13, 2, 47);

  const yards = String(r.yards);
  text(yards, W / 2, 44, yards.length < 5 ? 35 : yards.length < 7 ? 21 : 14, GOLD);
  text('YDS', W / 2, 60, 12, MUTED);
  text(`BEST ${best.yards}`, W - 16, 20, 12, MUTED, 'right');
  const td = String(r.touchdowns);
  if (region(ctx, 'fx', (FRAMES.fx.ball % 6) * 32, Math.floor(FRAMES.fx.ball / 6) * 32, 32, 32, W - 16 - td.length * 6 - 16, 23, 16, 16))
    text(td, W - 16, 36, 12, WHITE, 'right');
  else text(`TD ${td}`, W - 16, 36, 12, WHITE, 'right');
  text('SCORE', 247, 60, 12, MUTED, 'left');
  const score = fmtScore(r.score);
  text(score, W - 16, 60, score.length <= 5 ? 14 : 12, WHITE, 'right');

  const fraction = distance / r.cfg.maxDistance;
  const fill = fraction < 0.3 ? '#f76155' : fraction < 0.6 ? GOLD : '#9ad668';
  text('PURSUER', 16, 20, 12, MUTED, 'left');
  for (let i = 0; i < 10; i++) {
    const x = 16 + i * 9;
    ctx.fillStyle = INK;
    ctx.fillRect(x, 27, 7, 9);
    const width = Math.min(7, Math.max(0, Math.round((fraction * 10 - i) * 7)));
    ctx.fillStyle = fill;
    ctx.fillRect(x, 27, width, 9);
  }
  const mult = r.cfg.multipliers.find(([min]) => r.streak >= min)![1] / 2;
  if (mult > 1) text(`×${mult}`, 16, 60, 14, GOLD, 'left');
  if (r.streak >= r.cfg.truckStreak) text('TRUCK', 112, 60, 12, '#ff9a4a', 'right'); // one collision survivable
}

// --- frame ---
let lastFrame = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(now - lastFrame, 100);
  lastFrame = now;
  if (phase === 'play' && tick(run!, activeAt(now))) finish();

  if (!run) return drawTitle(now);

  const r = run;
  const frozen = now < hitStopUntil;
  if (!frozen) {
    const k = 1 - Math.exp(-dt / 40); // smooth camera, frame-rate independent
    camRow += (r.row - camRow) * k;
    rbX += (LANE_X[r.lane] - rbX) * (1 - Math.exp(-dt / 30));
    shake *= Math.exp(-dt / 70);
  }

  // pursuer footsteps when close
  const d = r.distance / 1e6;
  if (phase === 'play' && d < 10) {
    pursuerStepAcc += dt;
    if (pursuerStepAcc > 240) { pursuerStepAcc = 0; sfx.pursuer(1 - d / 10); }
  }

  ctx.save();
  if (shake > 0.3) ctx.translate(Math.round((Math.random() - 0.5) * shake), Math.round((Math.random() - 0.5) * shake));
  drawField(r.cfg);
  drawStands(now);
  drawSpeedLines(r, now);
  drawFx(now, dt, frozen);
  for (let i = Math.ceil(camRow) + 7; i > r.row; i--) drawRow(r, i, now); // far to near
  drawBeaten(r, now);
  drawGhost(r, now, dt);
  drawRB(r, now);
  drawPursuer(r, now);
  ctx.restore();

  // Pixel border pulses when the pursuer is close.
  if (phase === 'play' && d < 4) {
    ctx.fillStyle = `rgba(247,97,85,${(1 - d / 4) * (Math.floor(now / 120) % 2 ? 0.9 : 0.5)})`;
    ctx.fillRect(0, H - 140, 4, 140);
    ctx.fillRect(W - 4, H - 140, 4, 140);
    ctx.fillRect(4, H - 4, W - 8, 4);
  }
  // Clutch hint: the pursuer is within reach and this field's clutch is unused.
  if (phase === 'play' && d < r.cfg.clutchUnder && r.clutchField !== Math.floor(r.row / r.cfg.rowsPerField) && Math.floor(now / 120) % 2)
    if (!word(ctx, 'cut', W / 2, RB_Y - 58)) text('← CUT! →', W / 2, RB_Y - 50, 14, '#9ad7ff');

  popups = popups.filter((p) => now - p.t0 < 700);
  for (const p of popups) {
    const a = (now - p.t0) / 700;
    const pop = a < 0.15 ? 1 + (0.15 - a) * 3 : 1;
    ctx.globalAlpha = 1 - a * a;
    if (p.word && word(ctx, p.word, p.x, p.y - a * 30, (p.scale ?? 1) * pop)) {
      if (p.sub) text(p.sub, p.x, p.y - a * 30 + 26, 14, p.color);
    } else text(p.text, p.x, p.y - a * 30, Math.round(p.size * pop), p.color);
    ctx.globalAlpha = 1;
  }

  drawHud(r, d);
  if (now - startAt < 1200 && r.row === START_ROW && !word(ctx, 'go', W / 2, 286, 1.5)) text('GO!', W / 2, 300, 40, '#fff');

  if (DEBUG) {
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = WHITE;
    ctx.fillText(`seed ${r.field.seed}`, 36, H - 56);
    text(`row ${r.row} D ${d.toFixed(2)} V ${r.speed} streak ${r.streak}`, 36, H - 40, 10, '#fff', 'left');
    text(`t ${(r.t / 1000).toFixed(0)}ms freeze→${(r.freezeEnd / 1000).toFixed(0)}`, 36, H - 24, 10, '#fff', 'left');
  }

  if (phase === 'paused') {
    ctx.fillStyle = 'rgba(16,26,40,.64)';
    ctx.fillRect(0, 0, W, H);
    panel(42, 224, 276, 174);
    if (!word(ctx, 'paused', W / 2, 279, 1.5)) text('PAUSED', W / 2, 293, 35, GOLD);
    action('TAP TO RESUME', 330);
  }
  if (phase === 'over' && now - overAt > 250) {
    ctx.fillStyle = 'rgba(16,26,40,.64)';
    ctx.fillRect(0, 0, W, H);
    panel(34, 120, 292, 388);
    if (newBest.yards || newBest.score || newBest.daily) word(ctx, 'newBest', W / 2, 98, 1.5 + (Math.floor(now / 250) % 2) * 0.1);
    if (!word(ctx, r.over!.cause === 'TACKLED' ? 'tackled' : 'caught', W / 2, 171, 1.75)) text(r.over!.cause, W / 2, 183, 35, GOLD);
    text(`${r.yards} YDS`, W / 2, 247, 28, WHITE);
    text(`SCORE ${fmtScore(r.score)}`, W / 2, 277, 14, WHITE);
    ctx.fillStyle = TRIM;
    ctx.fillRect(56, 298, 248, 2);
    text(`TD ${r.touchdowns}  JUKE ${r.jukes}  BLOCK ${r.blocks}  STREAK ${r.maxStreak}`, W / 2, 324, 12, MUTED);
    const extra = [r.fakes && `FAKE ${r.fakes}`, r.clutches && `CLUTCH ${r.clutches}`, r.trucks && `TRUCK ${r.trucks}`].filter(Boolean).join('  ');
    if (extra) text(extra, W / 2, 344, 12, MUTED);
    text(newBest.yards ? 'NEW BEST YARDS!' : `BEST ${best.yards} YDS`, W / 2, 370, 14, newBest.yards ? GOLD : MUTED);
    if (mode === 'daily') {
      const d = dailyNow();
      if (!(newBest.daily && word(ctx, 'newDailyBest', W / 2, 390)))
        text(newBest.daily ? 'NEW DAILY BEST!' : `DAILY BEST ${d.yards} YDS`, W / 2, 394, 14, newBest.daily ? GOLD : MUTED);
    } else text(newBest.score ? 'NEW BEST SCORE!' : `BEST SCORE ${fmtScore(best.score)}`, W / 2, 394, 14, newBest.score ? GOLD : MUTED);
    if (now - overAt > 350) action('TAP TO RETRY', 438);
  }
}
requestAnimationFrame(frame);
