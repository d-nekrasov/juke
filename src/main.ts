// Browser layer: rendering (sprites with placeholder fallback), feedback, audio, input, lifecycle, records.
import { audio, sfx, suspendAudio, unlockAudio } from './audio';
import { other, type Lane } from './core/field';
import { command, lbState, newRun, tick, type Run } from './core/run';
import { exportLog, logCount, logRun } from './playtest';
import { FRAMES, cycle, has, region, sprite, word, type Word } from './sprites';

const W = 360, H = 640, ROW_H = 72, RB_Y = 460;
const LANE_X: Record<Lane, number> = { LEFT: 120, RIGHT: 240 };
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
let newBest = { yards: false, score: false };

// --- presentation state (never feeds back into the core) ---
let camRow = 0, rbX = LANE_X.LEFT;
let stepAt = -1e9, cutAt = -1e9, cutDir: Lane = 'LEFT', jukeAt = -1e9, tdAt = -1e9, startAt = 0;
let shake = 0, hitStopUntil = 0, pursuerStepAcc = 0;
let stepTimes: number[] = [];
type Particle = { x: number; wy: number; vx: number; vy: number; life: number; max: number; color: string; size: number };
let particles: Particle[] = [];
let marks: { x: number; wy: number; t0: number }[] = [];
let popups: { text: string; color: string; x: number; y: number; t0: number; size: number; word?: Word; scale?: number }[] = [];

const rowY = (r: number) => RB_Y - (r - camRow) * ROW_H;
const worldToY = (wy: number) => RB_Y + camRow * ROW_H - wy; // wy = row * ROW_H

function start() {
  const seed = FIXED_SEED ?? crypto.getRandomValues(new Uint32Array(2)).join('-');
  run = newRun(seed, undefined, START_ROW);
  activeBase = 0;
  runningSince = performance.now();
  camRow = run.row; rbX = LANE_X.LEFT;
  particles = []; marks = []; popups = [];
  stepAt = cutAt = jukeAt = tdAt = -1e9;
  startAt = performance.now();
  shake = 0;
  stepTimes = [];
  sfx.whistle();
  phase = 'play'; // the start tap itself is not a step
}

function finish() {
  const r = run!;
  const now = performance.now();
  phase = 'over';
  overAt = now;
  runningSince = null;
  const counts = START_ROW === 0; // debug starts never touch records
  newBest = { yards: counts && r.yards > best.yards, score: counts && r.score > best.score };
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
  if (newBest.yards || newBest.score) setTimeout(() => sfx.newBest(), 450);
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
function popup(text: string, color: string, x: number, y: number, size = 22, w?: Word, scale = 1) {
  popups.push({ text, color, x, y, t0: performance.now(), size, word: w, scale });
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
  }
  if (ev.juke) {
    jukeAt = now;
    sfx.juke();
    popup('JUKE!', '#ffd54a', LANE_X[r.lane], RB_Y - 60, 26, 'juke');
    burst(LANE_X[other(r.lane)], r.row * ROW_H, 10, ['#fff', '#ffd54a']);
    vibrate(30);
  }
  if (ev.block) {
    sfx.block();
    kick(3);
    popup('BLOCK +10', '#9ad7ff', LANE_X[r.lane], RB_Y - 56, 16);
    burst(LANE_X[r.lane], r.row * ROW_H + 10, 10, ['#fff', '#9ad7ff']);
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
  log: { x: 90, y: 546, w: 180, h: 30 },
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
function text(s: string, x: number, y: number, size: number, color = '#fff', align: CanvasTextAlign = 'center') {
  ctx.font = `bold ${size}px monospace`;
  ctx.textAlign = align;
  ctx.fillStyle = '#000';
  ctx.fillText(s, x + 2, y + 2);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function shadow(x: number, y: number, w: number) {
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  ctx.beginPath();
  ctx.ellipse(x, y, w / 2, 5, 0, 0, Math.PI * 2);
  ctx.fill();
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
const DL_JERSEY = '#9e1b1b', DEF_HELMET = '#7a1010', LB_JERSEY = '#c4361f', HOME_JERSEY = '#1e4fb3', HOME_HELMET = '#1e4fb3';

function drawStands(now: number) {
  const cheer = now - tdAt < 1400;
  if (has('stands')) {
    const off = (((camRow * ROW_H) % 256) + 256) % 256; // scroll with the field
    for (let y = off - 256; y < H; y += 256) {
      region(ctx, 'stands', 0, 0, 32, 256, -4, y);
      region(ctx, 'stands', 32, 0, 32, 256, W - 28, y);
    }
    if (cheer) { // crowd reaction over the outer stands
      const f = 1 + (Math.floor(now / 120) % 3);
      const coff = (((camRow * ROW_H) % 64) + 64) % 64;
      for (let y = coff - 64; y < H; y += 64) {
        region(ctx, 'crowd', f * 32, 0, 16, 64, 0, y, 16, 64);
        region(ctx, 'crowd', f * 32, 0, 16, 64, W - 16, y, 16, 64, true);
      }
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

function drawField(r: Run) {
  ctx.fillStyle = '#2f7d32';
  ctx.fillRect(0, 0, W, H);
  const field = r.cfg.rowsPerField;
  for (let i = Math.floor(camRow) - 4; i <= Math.ceil(camRow) + 8; i++) {
    const y = rowY(i);
    if (i > 0 && i % field === 0 && region(ctx, 'endzone', 0, 0, 300, 72, 30, y - ROW_H / 2)) {
      // sprite end zone
    } else if (i > 0 && i % field === 0) {
      ctx.fillStyle = '#1f5fa8';
      ctx.fillRect(30, y - ROW_H / 2, W - 60, ROW_H);
      ctx.fillStyle = 'rgba(255,255,255,.07)';
      for (let s = 0; s < 6; s++) ctx.fillRect(30 + s * 50, y - ROW_H / 2, 25, ROW_H);
      text('HOUNDS', W / 2, y + 10, 26, 'rgba(255,255,255,.9)');
    } else {
      ctx.fillStyle = i % 2 ? '#2f7d32' : '#2a7330'; // mowing stripes
      ctx.fillRect(30, y - ROW_H / 2, W - 60, ROW_H);
    }
    const ly = y + ROW_H / 2;
    ctx.fillStyle = 'rgba(255,255,255,.85)';
    ctx.fillRect(30, ly - 1, W - 60, 2);
    for (const hx of [150, 210]) ctx.fillRect(hx - 4, ly - ROW_H / 2, 8, 2);
    for (const hx of [36, W - 44]) ctx.fillRect(hx, ly - ROW_H / 2, 8, 2);
    const yardInField = (((i % field) + field) % field) * r.cfg.yardsPerStep;
    if (yardInField % 10 === 0 && yardInField !== 0) {
      const n = yardInField <= 50 ? yardInField : 100 - yardInField;
      text(String(n), 56, ly - 6, 14, 'rgba(255,255,255,.85)');
      text(String(n), W - 56, ly - 6, 14, 'rgba(255,255,255,.85)');
    }
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(28, 0, 3, H);
  ctx.fillRect(W - 31, 0, 3, H);
}

function drawDL(x: number, y: number, now: number, state: 'stance' | 'lunge' | 'blocked') {
  shadow(x, y, 44);
  const f = state === 'lunge' ? FRAMES.dl.lunge : state === 'blocked' ? FRAMES.dl.blocked : cycle(FRAMES.dl.stance, now + x * 7, 2);
  if (sprite(ctx, 'dl', f, x, y + 4)) return;
  body(x, y + 4, state === 'blocked' ? '#6e1414' : DL_JERSEY, 46, 46, '9', DEF_HELMET, state === 'blocked' ? 3 : 0);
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
      shadow(ax, ay, 40);
      if (!sprite(ctx, 'ally', cycle(FRAMES.ally.drive, now, 6), ax, ay)) body(ax, ay, '#f2f2f2', 40, 40, '64', HOME_HELMET, 2);
      return chevrons(LANE_X[open] - 38, rowY(i), '#7cf07c', true);
    }
    case 'DYNAMIC': {
      const st = lbState(r, i);
      const atk = r.attack[i];
      if (st === 'COMMITTED') {
        ctx.fillStyle = 'rgba(255,82,82,.3)';
        ctx.fillRect(LANE_X[atk] - 42, rowY(i) - ROW_H / 2 + 2, 84, ROW_H - 4);
        chevrons(LANE_X[atk], rowY(i) - 4, '#fff');
      }
      const x = st === 'COMMITTED' ? W / 2 + (LANE_X[atk] - W / 2) * (lunging ? 1 : 0.65) : W / 2;
      shadow(x, y - 4, 34);
      const toRight = atk === 'RIGHT';
      const f = lunging ? (toRight ? FRAMES.lb.lungeRight : FRAMES.lb.lungeLeft)
        : st === 'COMMITTED' ? (toRight ? FRAMES.lb.leanRight : FRAMES.lb.leanLeft)
        : st === 'READING' ? FRAMES.lb.read : cycle(FRAMES.lb.wait, now, 3);
      if (!sprite(ctx, 'lb', f, x, y - 4)) body(x, y - 4, LB_JERSEY, 32, 40, '52', DEF_HELMET, st === 'COMMITTED' ? (toRight ? 5 : -5) : 0);
      if (st === 'READING') text('?', x + 22, y - 44, 18, '#ffd54a');
      return;
    }
  }
}

function drawRB(r: Run, now: number) {
  const x = rbX, y = RB_Y + 22;
  const sinceStep = now - stepAt;
  const momentum = Math.min(r.streak, 20) / 20;
  // afterimages at high momentum
  if (r.streak >= 10 && phase === 'play') {
    ctx.globalAlpha = 0.18;
    body(x, y + 10, HOME_JERSEY, 28, 42, '', HOME_HELMET);
    ctx.globalAlpha = 1;
  }
  shadow(x, y, 30);
  const over = r.over;
  let f: number, lean = 0, bob = 0;
  if (over) {
    f = FRAMES.rb.tackled[Math.min(1, Math.floor((now - overAt) / 120))];
  } else if (now - jukeAt < 240) {
    f = FRAMES.rb.juke[Math.min(2, Math.floor((now - jukeAt) / 80))];
    lean = cutDir === 'RIGHT' ? 6 : -6;
  } else if (now - cutAt < 130) {
    f = cutDir === 'LEFT' ? FRAMES.rb.cutLeft : FRAMES.rb.cutRight;
    lean = cutDir === 'RIGHT' ? 4 : -4;
  } else if (r.row === START_ROW && !over) {
    f = FRAMES.rb.idle;
  } else {
    f = momentum > 0.5 ? cycle([FRAMES.rb.sprint, ...FRAMES.rb.run], now, 14) : cycle(FRAMES.rb.run, now, 8 + momentum * 6);
    bob = sinceStep < 200 ? -2 : Math.round(Math.sin(now / 60));
  }
  if (sprite(ctx, 'rb', f, x, y + bob)) return;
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

function drawPursuer(r: Run, now: number) {
  const d = r.distance / 1e6;
  const caught = r.over?.cause === 'CAUGHT';
  const y = caught ? RB_Y + 40 : RB_Y + 70 + d * 6;
  shadow(rbX, y, 32);
  const f = caught ? FRAMES.pursuer.dive[Math.min(2, Math.floor((now - overAt) / 100))] : cycle(FRAMES.pursuer.run, now, 10);
  if (!sprite(ctx, 'pursuer', f, rbX, y)) body(rbX, y, '#7a1414', 30, 42, '55', DEF_HELMET, caught ? 0 : Math.round(Math.sin(now / 50)) * 2);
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

function button(b: { x: number; y: number; w: number; h: number }, label: string, on: boolean) {
  ctx.fillStyle = on ? 'rgba(0,0,0,.45)' : 'rgba(0,0,0,.25)';
  ctx.fillRect(b.x, b.y, b.w, b.h);
  ctx.strokeStyle = on ? '#ffd54a' : 'rgba(255,255,255,.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2);
  text(`${label} ${on ? 'ON' : 'OFF'}`, b.x + b.w / 2, b.y + 23, 13, on ? '#fff' : 'rgba(255,255,255,.5)');
}

// --- frame ---
let lastFrame = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(now - lastFrame, 100);
  lastFrame = now;
  if (phase === 'play' && tick(run!, activeAt(now))) finish();

  if (!run) {
    ctx.fillStyle = '#2f7d32';
    ctx.fillRect(0, 0, W, H);
    for (let i = 0; i < 10; i++) { ctx.fillStyle = i % 2 ? '#2f7d32' : '#2a7330'; ctx.fillRect(30, i * ROW_H, W - 60, ROW_H); }
    drawStands(now);
    if (!word(ctx, 'logo', W / 2, 215, 2)) text('JUKE!', W / 2, 230, 64, '#ffd54a');
    text(`BEST ${best.yards} YDS`, W / 2, 300, 18);
    text(`BEST SCORE ${fmtScore(best.score)}`, W / 2, 326, 14);
    if (Math.floor(now / 500) % 2 === 0) text('TAP TO PLAY', W / 2, 420, 22);
    button(BUTTONS.sound, 'SOUND', settings.sound);
    button(BUTTONS.shake, 'SHAKE', settings.shake);
    if (PLAYTEST) {
      const b = BUTTONS.log;
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fillRect(b.x, b.y, b.w, b.h);
      text(`EXPORT LOG (${logCount()})`, b.x + b.w / 2, b.y + 20, 12, '#9ad7ff');
    }
    text('← / → or tap halves · M mutes', W / 2, 600, 11, 'rgba(255,255,255,.7)');
    return;
  }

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
  drawField(r);
  drawStands(now);
  drawSpeedLines(r, now);
  drawFx(now, dt, frozen);
  for (let i = Math.ceil(camRow) + 7; i > r.row; i--) drawRow(r, i, now); // far to near
  drawRB(r, now);
  drawPursuer(r, now);
  ctx.restore();

  // danger vignette
  if (phase === 'play' && d < 4) {
    const a = (1 - d / 4) * (0.35 + 0.15 * Math.sin(now / 80));
    const g = ctx.createLinearGradient(0, H, 0, H - 200);
    g.addColorStop(0, `rgba(255,30,30,${a})`);
    g.addColorStop(1, 'rgba(255,30,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, H - 200, W, 200);
  }

  popups = popups.filter((p) => now - p.t0 < 700);
  for (const p of popups) {
    const a = (now - p.t0) / 700;
    const pop = a < 0.15 ? 1 + (0.15 - a) * 3 : 1;
    ctx.globalAlpha = 1 - a * a;
    if (!(p.word && word(ctx, p.word, p.x, p.y - a * 30, (p.scale ?? 1) * pop)))
      text(p.text, p.x, p.y - a * 30, Math.round(p.size * pop), p.color);
    ctx.globalAlpha = 1;
  }

  // HUD
  const mult = r.cfg.multipliers.find(([min]) => r.streak >= min)![1] / 2;
  ctx.fillStyle = 'rgba(0,0,0,.35)';
  ctx.fillRect(0, 0, W, 92);
  text(`${r.yards}`, W / 2, 50, 38, '#ffd54a');
  text('YDS', W / 2, 70, 12);
  text(`BEST ${best.yards}`, W - 36, 24, 12, '#fff', 'right');
  text(`TD ${r.touchdowns}`, W - 36, 42, 12, '#fff', 'right');
  text(fmtScore(r.score), W - 36, 60, 12, '#fff', 'right');
  if (mult > 1) text(`×${mult}`, W - 36, 84, 18, '#ffd54a', 'right');
  const frac = d / r.cfg.maxDistance;
  ctx.fillStyle = 'rgba(0,0,0,.6)';
  ctx.fillRect(36, 14, 84, 12);
  ctx.fillStyle = frac < 0.3 ? '#ff5252' : frac < 0.6 ? '#ffd54a' : '#7cf07c';
  ctx.fillRect(38, 16, 80 * frac, 8);
  text('PURSUER', 36, 40, 10, '#fff', 'left');
  if (now - startAt < 1200 && r.row === START_ROW) text('GO!', W / 2, 300, 40, '#fff');

  if (DEBUG) {
    text(`seed ${r.field.seed}`, 36, H - 56, 10, '#fff', 'left');
    text(`row ${r.row} D ${d.toFixed(2)} V ${r.speed} streak ${r.streak}`, 36, H - 40, 10, '#fff', 'left');
    text(`t ${(r.t / 1000).toFixed(0)}ms freeze→${(r.freezeEnd / 1000).toFixed(0)}`, 36, H - 24, 10, '#fff', 'left');
  }

  if (phase === 'paused') {
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.fillRect(0, 0, W, H);
    text('PAUSED', W / 2, 300, 36);
    text('TAP TO RESUME', W / 2, 350, 16);
  }
  if (phase === 'over' && now - overAt > 250) {
    ctx.fillStyle = 'rgba(0,0,0,.7)';
    ctx.fillRect(0, 0, W, H);
    if (!word(ctx, r.over!.cause === 'TACKLED' ? 'tackled' : 'caught', W / 2, 165, 2)) text(r.over!.cause, W / 2, 180, 44, '#ff5252');
    text(`${r.yards} YDS`, W / 2, 250, 36, '#ffd54a');
    text(`SCORE ${fmtScore(r.score)}`, W / 2, 285, 18);
    text(`TD ${r.touchdowns}  JUKE ${r.jukes}  BLOCK ${r.blocks}  STREAK ${r.maxStreak}`, W / 2, 315, 11);
    if ((newBest.yards || newBest.score) && Math.floor(now / 300) % 2 === 0) word(ctx, 'newBest', W / 2, 410);
    text(newBest.yards ? 'NEW BEST YARDS!' : `BEST ${best.yards} YDS`, W / 2, 355, 16, newBest.yards ? '#ffd54a' : '#fff');
    text(newBest.score ? 'NEW BEST SCORE!' : `BEST SCORE ${fmtScore(best.score)}`, W / 2, 378, 14, newBest.score ? '#ffd54a' : '#fff');
    if (now - overAt > 350) text('TAP TO RETRY', W / 2, 460, 22);
  }
}
requestAnimationFrame(frame);
