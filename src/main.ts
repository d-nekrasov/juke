// Browser layer: placeholder Canvas graphics, input, lifecycle, local records.
import { other, type Lane } from './core/field';
import { command, lbState, newRun, tick, type Run } from './core/run';

const W = 360, H = 640, ROW_H = 72, RB_Y = 460;
const LANE_X: Record<Lane, number> = { LEFT: 120, RIGHT: 240 };
const params = new URLSearchParams(location.search);
const FIXED_SEED = params.get('seed');
const DEBUG = params.has('debug');
const START_ROW = Math.max(0, Math.floor(Number(params.get('from') ?? 0) / 5)); // debug: ?from=600 yards

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ctx = canvas.getContext('2d')!;

// --- records (work without storage) ---
const best = { yards: 0, score: 0 };
try { Object.assign(best, JSON.parse(localStorage.getItem('juke.best') ?? '{}')); } catch {}
const saveBest = () => { try { localStorage.setItem('juke.best', JSON.stringify(best)); } catch {} };
const fmtScore = (half: number) => `${Math.floor(half / 2)}${half % 2 ? '.5' : ''}`;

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
let camRow = 0, rbX = LANE_X.LEFT;
let popups: { text: string; color: string; x: number; y: number; t0: number; size: number }[] = [];

function start() {
  const seed = FIXED_SEED ?? crypto.getRandomValues(new Uint32Array(2)).join('-');
  run = newRun(seed, undefined, START_ROW);
  activeBase = 0;
  runningSince = performance.now();
  camRow = run.row; rbX = LANE_X.LEFT; popups = [];
  phase = 'play'; // the start tap itself is not a step
}

function finish() {
  const r = run!;
  phase = 'over';
  overAt = performance.now();
  runningSince = null;
  const counts = START_ROW === 0; // debug starts never touch records
  newBest = { yards: counts && r.yards > best.yards, score: counts && r.score > best.score };
  if (newBest.yards) best.yards = r.yards;
  if (newBest.score) best.score = r.score;
  saveBest();
  navigator.vibrate?.(80);
}

function pause() {
  if (phase !== 'play') return;
  activeBase = activeAt(performance.now());
  runningSince = null;
  if (tick(run!, activeBase)) return finish();
  phase = 'paused';
}

function popup(text: string, color: string, x: number, y: number, size = 22) {
  popups.push({ text, color, x, y, t0: performance.now(), size });
}

function input(lane: Lane, ms: number) {
  if (phase === 'title') return start();
  if (phase === 'paused') { runningSince = performance.now(); phase = 'play'; return; }
  if (phase === 'over') { if (performance.now() - overAt > 350) start(); return; }
  const r = run!;
  const res = command(r, lane, Math.max(activeAt(ms), r.t));
  if (res === 'tackled' || res === 'caught') return finish();
  if (res !== 'step') return;
  const ev = r.last!;
  if (ev.juke) { popup('JUKE!', '#ffd54a', LANE_X[r.lane], RB_Y - 50, 26); navigator.vibrate?.(30); }
  if (ev.block) popup('BLOCK +10', '#9ad7ff', LANE_X[r.lane], RB_Y - 50, 16);
  if (ev.touchdown) popup('TOUCHDOWN!', '#ffd54a', W / 2, 130, 34);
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
  const field = r.cfg.rowsPerField;
  for (let i = Math.floor(camRow) - 3; i <= Math.ceil(camRow) + 8; i++) {
    const y = rowY(i);
    if (i > 0 && i % field === 0) {
      ctx.fillStyle = '#1f5fa8';
      ctx.fillRect(30, y - ROW_H / 2, W - 60, ROW_H);
      text('END ZONE', W / 2, y + 8, 22);
    } else if (i % 2 === 0) {
      ctx.fillStyle = '#2a7330';
      ctx.fillRect(30, y - ROW_H / 2, W - 60, ROW_H);
    }
    const ly = y + ROW_H / 2;
    ctx.fillStyle = 'rgba(255,255,255,.8)';
    ctx.fillRect(30, ly - 1, W - 60, 2);
    for (const hx of [150, 210]) ctx.fillRect(hx - 4, ly - ROW_H / 2, 8, 2);
    const yardInField = (((i % field) + field) % field) * r.cfg.yardsPerStep;
    if (yardInField % 10 === 0 && yardInField !== 0) {
      const n = yardInField <= 50 ? yardInField : 100 - yardInField;
      text(String(n), 52, ly - 6, 14, 'rgba(255,255,255,.8)');
      text(String(n), W - 52, ly - 6, 14, 'rgba(255,255,255,.8)');
    }
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(28, 0, 3, H);
  ctx.fillRect(W - 31, 0, 3, H);
  ctx.fillStyle = '#3b3b48';
  ctx.fillRect(0, 0, 26, H);
  ctx.fillRect(W - 26, 0, 26, H);
}

function drawPlayer(x: number, y: number, body: string, w: number, h: number, num?: string, helmet = '#ddd') {
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.fillRect(x - w / 2 + 3, y - h / 2 + 5, w, h);
  ctx.fillStyle = body;
  ctx.fillRect(x - w / 2, y - h / 2, w, h);
  ctx.fillStyle = helmet;
  ctx.fillRect(x - 7, y - h / 2 - 6, 14, 12);
  if (num) text(num, x, y + 6, 12);
}

/** Downward chevrons on a cell: attack signal readable without colour. */
function chevrons(x: number, y: number, color: string, up = false) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  for (const dy of [-10, 6]) {
    const s = up ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(x - 14, y + dy - 6 * s);
    ctx.lineTo(x, y + dy + 6 * s);
    ctx.lineTo(x + 14, y + dy - 6 * s);
    ctx.stroke();
  }
}

const DL_COLOR = '#b3261e', LB_COLOR = '#e8731a', ALLY_COLOR = '#f2f2f2';

function drawRow(r: Run, i: number) {
  const cell = r.field.at(i), y = rowY(i);
  switch (cell) {
    case 'STATIC_LEFT': return drawPlayer(LANE_X.LEFT, y, DL_COLOR, 48, 34, '9');
    case 'STATIC_RIGHT': return drawPlayer(LANE_X.RIGHT, y, DL_COLOR, 48, 34, '9');
    case 'BLOCK_LEFT':
    case 'BLOCK_RIGHT': {
      const open: Lane = cell === 'BLOCK_LEFT' ? 'LEFT' : 'RIGHT';
      drawPlayer(LANE_X[other(open)], y, DL_COLOR, 48, 34, '9');
      drawPlayer(LANE_X[open] + 10, y - 8, '#7a2a24', 44, 30, '9'); // pushed-back DL
      drawPlayer(LANE_X[open] - 6, y + 14, ALLY_COLOR, 30, 28, '64', '#1e4fb3'); // ally engaging
      ctx.fillStyle = '#1e4fb3';
      ctx.fillRect(LANE_X[open] - 13, y + 8, 14, 3);
      return chevrons(LANE_X[open] - 34, y, '#7cf07c', true);
    }
    case 'DYNAMIC': {
      const st = lbState(r, i);
      const atk = r.attack[i];
      const x = st === 'COMMITTED' ? W / 2 + (LANE_X[atk] - W / 2) * 0.7 : W / 2;
      if (st === 'COMMITTED') {
        ctx.fillStyle = 'rgba(255,82,82,.35)';
        ctx.fillRect(LANE_X[atk] - 40, y - ROW_H / 2 + 2, 80, ROW_H - 4);
        chevrons(LANE_X[atk], y + 2, '#fff');
      }
      drawPlayer(x, y - 8, LB_COLOR, 34, 30, '52');
      if (st === 'READING') text('?', x + 22, y - 22, 18, '#ffd54a');
      return;
    }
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
    text(`BEST ${best.yards} YDS`, W / 2, 320, 18);
    text(`BEST SCORE ${fmtScore(best.score)}`, W / 2, 346, 14);
    if (Math.floor(now / 500) % 2 === 0) text('TAP TO PLAY', W / 2, 420, 22);
    text('← / → or tap halves', W / 2, 600, 12, 'rgba(255,255,255,.7)');
    return;
  }

  const r = run;
  const k = 1 - Math.exp(-dt / 40); // smooth camera, frame-rate independent
  camRow += (r.row - camRow) * k;
  rbX += (LANE_X[r.lane] - rbX) * k;

  drawField(r);
  for (let i = r.row + 1; i <= Math.ceil(camRow) + 7; i++) drawRow(r, i);

  const tackled = r.over?.cause === 'TACKLED' ? r.over : null;
  if (tackled) {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.strokeRect(LANE_X[tackled.lane] - 30, rowY(tackled.row) - 26, 60, 52);
  }
  drawPlayer(rbX, RB_Y, '#1e4fb3', 28, 36, '22');
  ctx.fillStyle = '#7a4a1e';
  ctx.fillRect(rbX + 10, RB_Y - 2, 8, 6);

  const d = r.distance / 1e6;
  drawPlayer(rbX, RB_Y + 30 + d * 7, '#6b1410', 34, 34, '55');

  // popups: rise and fade, never over the next rows' defenders for long
  popups = popups.filter((p) => now - p.t0 < 700);
  for (const p of popups) {
    const a = (now - p.t0) / 700;
    ctx.globalAlpha = 1 - a;
    text(p.text, p.x, p.y - a * 30, p.size, p.color);
    ctx.globalAlpha = 1;
  }

  // HUD
  const mult = r.cfg.multipliers.find(([min]) => r.streak >= min)![1] / 2;
  text(`${r.yards}`, W / 2, 48, 36, '#ffd54a');
  text('YDS', W / 2, 66, 12);
  text(`BEST ${best.yards}`, W - 36, 24, 12, '#fff', 'right');
  text(`TD ${r.touchdowns}`, W - 36, 42, 12, '#fff', 'right');
  text(fmtScore(r.score), W - 36, 60, 12, '#fff', 'right');
  if (mult > 1) text(`×${mult}`, W - 36, 84, 18, '#ffd54a', 'right');
  const frac = d / r.cfg.maxDistance;
  ctx.fillStyle = 'rgba(0,0,0,.5)';
  ctx.fillRect(36, 14, 80, 10);
  ctx.fillStyle = frac < 0.3 ? '#ff5252' : frac < 0.6 ? '#ffd54a' : '#7cf07c';
  ctx.fillRect(36, 14, 80 * frac, 10);
  text('PURSUER', 36, 38, 10, '#fff', 'left');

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
  if (phase === 'over') {
    ctx.fillStyle = 'rgba(0,0,0,.7)';
    ctx.fillRect(0, 0, W, H);
    text(r.over!.cause, W / 2, 180, 44, '#ff5252');
    text(`${r.yards} YDS`, W / 2, 250, 36, '#ffd54a');
    text(`SCORE ${fmtScore(r.score)}`, W / 2, 285, 18);
    text(`TD ${r.touchdowns}  JUKE ${r.jukes}  BLOCK ${r.blocks}  STREAK ${r.maxStreak}`, W / 2, 315, 11);
    text(newBest.yards ? 'NEW BEST YARDS!' : `BEST ${best.yards} YDS`, W / 2, 355, 16, newBest.yards ? '#ffd54a' : '#fff');
    text(newBest.score ? 'NEW BEST SCORE!' : `BEST SCORE ${fmtScore(best.score)}`, W / 2, 378, 14, newBest.score ? '#ffd54a' : '#fff');
    if (performance.now() - overAt > 350) text('TAP TO RETRY', W / 2, 460, 22);
  }
}
requestAnimationFrame(frame);
