// Local playtest log (GDD §12). Stays on the device; exported only by an explicit tap.
import type { Run } from './core/run';

const KEY = 'juke.log';
const MAX_RUNS = 300;

export interface RunLog {
  at: string; seed: string; version: string; startRow: number;
  durationMs: number; yards: number; score: number; cause: string;
  touchdowns: number; jukes: number; fakes: number; blocks: number; trucks: number; clutches: number; maxStreak: number;
  intervalsMs: number[]; // between successful steps, active time
}

function read(): RunLog[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

let count = read().length;
export const logCount = () => count;

export function logRun(r: Run, stepTimesUs: number[], startRow: number) {
  const entry: RunLog = {
    at: new Date().toISOString(), seed: r.field.seed, version: r.cfg.version, startRow,
    durationMs: Math.round(r.over!.t / 1000), yards: r.yards, score: r.score / 2, cause: r.over!.cause,
    touchdowns: r.touchdowns, jukes: r.jukes, fakes: r.fakes, blocks: r.blocks, trucks: r.trucks, clutches: r.clutches, maxStreak: r.maxStreak,
    intervalsMs: stepTimesUs.slice(1).map((t, i) => Math.round((t - stepTimesUs[i]) / 1000)),
  };
  const all = [...read(), entry].slice(-MAX_RUNS);
  try { localStorage.setItem(KEY, JSON.stringify(all)); count = all.length; } catch {}
}

/** Share sheet on phones, download elsewhere. */
export async function exportLog() {
  const file = new File([JSON.stringify(read(), null, 1)], `juke-playtest-${Date.now()}.json`, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file], title: 'JUKE! playtest log' });
  } catch (e) {
    if ((e as Error).name === 'AbortError') return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
