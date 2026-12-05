// Browser layer for the Core Prototype: placeholder Canvas graphics, input, lifecycle, local record.
import { forcedLane, type Lane } from './core/field';
import { command, newRun, tick, type Run } from './core/run';

const W = 360, H = 640, ROW_H = 72, RB_Y = 460;
const LANE_X: Record<Lane, number> = { LEFT: 120, RIGHT: 240 };
const params = new URLSearchParams(location.search);
const FIXED_SEED = params.get('seed');
const DEBUG = params.has('debug');

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

// --- record (works without storage) ---
let best = 0;
try { best = Number(localStorage.getItem('juke.bestYards')) || 0; } catch {}
const saveBest = () => { try { localStorage.setItem('juke.bestYards', String(best)); } catch {} };

// --- active clock: µs, frozen while paused/hidden ---
let activeBase = 0;
let runningSince: number | null = null; // performance.now() ms
const activeAt = (ms: number) =>
  runningSince === null ? activeBase : activeBase + Math.max(0, Math.round((ms - runningSince) * 1000));

type Phase = 'title' | 'play' | 'paused' | 'over';
let phase: Phase = 'title';
let run: Run | null = null;
let overAt = 0;
let newBest = false;
let camRow = 0, rbX = LANE_X.LEFT;

function start() {
  const seed = FIXED_SEED ?? crypto.getRandomValues(new Uint32Array(2)).join('-');
  run = newRun(seed);
  activeBase = 0;
  runningSince = performance.now();
  camRow = 0; rbX = LANE_X.LEFT;
  phase = 'play'; // the start tap itself is not a step
}

function finish() {
  phase = 'over';
  overAt = performance.now();
  runningSince = null;
  newBest = run!.yards > best;
  if (newBest) { best = run!.yards; saveBest(); }
  navigator.vibrate?.(80);
}

function pause() {
  if (phase !== 'play') return;
  activeBase = activeAt(performance.now());
  runningSince = null;
  if (tick(run!, activeBase)) return finish();
  phase = 'paused';
}

function input(lane: Lane, ms: number) {
  if (phase === 'title') return start();
  if (phase === 'paused') { runningSince = performance.now(); phase = 'play'; return; }
  if (phase === 'over') { if (performance.now() - overAt > 350) start(); return; }
  const r = run!;
  const res = command(r, lane, Math.max(activeAt(ms), r.t));
  if (res === 'tackled' || res === 'caught') finish();
}

// --- input: canvas halves on pointerdown, arrows on keyboard ---
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  input(e.clientX - rect.left < rect.width / 2 ? 'LEFT' : 'RIGHT', e.timeStamp);
});
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const lane = e.key === 'ArrowLeft' ? 'LEFT' : e.key === 'ArrowRight' ? 'RIGHT' : null;
  if (lane) input(lane, e.timeStamp);
  else if ((e.key === ' ' || e.key === 'Enter') && phase !== 'play') input('LEFT', e.timeStamp);
});
for (const ev of ['contextmenu', 'dblclick', 'gesturestart']) document.addEventListener(ev, (e) => e.preventDefault());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('blur', pause);

// --- layout: fit 9:16, integer scale when possible ---
function fit() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  const k = s >= 1 ? Math.floor(s * devicePixelRatio) / devicePixelRatio : s;
  canvas.style.width = `${W * k}px`;
  canvas.style.height = `${H * k}px`;
}
addEventListener('resize', fit);
fit();

// --- render ---
function text(s: string, x: number, y: number, size: number, color = '#fff', align: CanvasTextAlign = 'center') {
  ctx.font = `bold ${size}px monospace`;
  ctx.textAlign = align;
  ctx.fillStyle = '#000';
  ctx.fillText(s, x + 2, y + 2);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

const rowY = (r: number) => RB_Y - (r - camRow) * ROW_H;

function drawField(r: Run) {
  ctx.fillStyle = '#2f7d32';
  ctx.fillRect(0, 0, W, H);
  const first = Math.floor(camRow) - 3, last = Math.ceil(camRow) + 8;
  for (let i = first; i <= last; i++) {
    const y = rowY(i);
    const field = r.cfg.rowsPerField;
    if (i > 0 && i % field === 0) {
      ctx.fillStyle = '#1f5fa8';
      ctx.fillRect(30, y - ROW_H / 2, W - 60, ROW_H);
      text('END ZONE', W / 2, y + 8, 22);
    } else if (i % 2 === 0) {
      ctx.fillStyle = '#2a7330';
      ctx.fillRect(30, y - ROW_H / 2, W - 60, ROW_H);
    }
    // yard line between rows, number every 10 yards
    const ly = y + ROW_H / 2;
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.fillRect(30, ly - 1, W - 60, 2);
    for (const hx of [150, 210]) ctx.fillRect(hx - 4, ly - ROW_H / 2, 8, 2);
    const yardInField = ((i % field) + field) % field * r.cfg.yardsPerStep;
    if (yardInField % 10 === 0 && yardInField !== 0) {
      const n = yardInField <= 50 ? yardInField : 100 - yardInField;
      text(String(n), 52, ly - 6, 14, 'rgba(255,255,255,.8)');
      text(String(n), W - 52, ly - 6, 14, 'rgba(255,255,255,.8)');
    }
  }
  // sidelines + stands
  ctx.fillStyle = '#fff';
  ctx.fillRect(28, 0, 3, H);
  ctx.fillRect(W - 31, 0, 3, H);
  ctx.fillStyle = '#3b3b48';
  ctx.fillRect(0, 0, 26, H);
  ctx.fillRect(W - 26, 0, 26, H);
}

function drawPlayer(x: number, y: number, body: string, w: number, h: number, num?: string) {
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.fillRect(x - w / 2 + 3, y - h / 2 + 5, w, h);
  ctx.fillStyle = body;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
  ctx.fillStyle = '#ddd'; // helmet
  ctx.fillRect(x - 7, y - h / 2 - 6, 14, 12);
  if (num) text(num, x, y + 6, 12);
}

function drawDefenders(r: Run) {
  for (let i = r.row + 1; i <= Math.ceil(camRow) + 7; i++) {
    const safe = forcedLane(r.field.at(i));
    if (!safe) continue;
    const lane: Lane = safe === 'LEFT' ? 'RIGHT' : 'LEFT';
    drawPlayer(LANE_X[lane], rowY(i), '#b3261e', 48, 34, '9');
  }
}

let lastFrame = performance.now();
function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = now - lastFrame;
  lastFrame = now;
  if (phase === 'play' && tick(run!, activeAt(now))) finish();

  if (!run) {
    ctx.fillStyle = '#2f7d32';
    ctx.fillRect(0, 0, W, H);
    text('JUKE!', W / 2, 250, 64, '#ffd54a');
    text(`BEST ${best} YDS`, W / 2, 320, 18);
    if (Math.floor(now / 500) % 2 === 0) text('TAP TO PLAY', W / 2, 420, 22);
    text('← / → or tap halves', W / 2, 600, 12, 'rgba(255,255,255,.7)');
    return;
  }

  const r = run;
  const k = 1 - Math.exp(-dt / 40); // smooth camera, frame-rate independent
  camRow += (r.row - camRow) * k;
  rbX += (LANE_X[r.lane] - rbX) * k;

  drawField(r);
  drawDefenders(r);

  const tackled = r.over?.cause === 'TACKLED' ? r.over : null;
  if (tackled) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.strokeRect(LANE_X[tackled.lane] - 30, rowY(tackled.row) - 26, 60, 52);
  }
  drawPlayer(rbX, RB_Y, '#1e4fb3', 28, 36, '22');
  ctx.fillStyle = '#7a4a1e'; // ball
  ctx.fillRect(rbX + 10, RB_Y - 2, 8, 6);

  // pursuer: closer as distance drops
  const d = r.distance / 1e6;
  drawPlayer(rbX, RB_Y + 30 + d * 7, '#6b1410', 34, 34, '55');

  // HUD
  text(`${r.yards}`, W / 2, 48, 36, '#ffd54a');
  text('YDS', W / 2, 66, 12);
  text(`BEST ${best}`, W - 36, 24, 12, '#fff', 'right');
  const frac = d / r.cfg.maxDistance;
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.fillRect(36, 14, 80, 10);
  ctx.fillStyle = frac < 0.3 ? '#ff5252' : frac < 0.6 ? '#ffd54a' : '#7cf07c';
  ctx.fillRect(36, 14, 80 * frac, 10);
  text('PURSUER', 36, 38, 10, '#fff', 'left');

  if (DEBUG) {
    text(`seed ${r.field.seed}`, 36, H - 40, 10, '#fff', 'left');
    text(`row ${r.row} D ${d.toFixed(2)} t ${(r.t / 1000).toFixed(0)}ms`, 36, H - 24, 10, '#fff', 'left');
  }

  if (phase === 'paused') {
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.fillRect(0, 0, W, H);
    text('PAUSED', W / 2, 300, 36);
    text('TAP TO RESUME', W / 2, 350, 16);
  }
  if (phase === 'over') {
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.fillRect(0, 0, W, H);
    text(r.over!.cause, W / 2, 220, 44, '#ff5252');
    text(`${r.yards} YDS`, W / 2, 300, 36, '#ffd54a');
    text(newBest ? 'NEW BEST!' : `BEST ${best}`, W / 2, 340, 18);
    if (performance.now() - overAt > 350) text('TAP TO RETRY', W / 2, 440, 22);
  }
}
requestAnimationFrame(frame);
