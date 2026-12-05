import { CONFIG, type Config } from './config';
import { Field, forcedLane, type Lane } from './field';

export type Cause = 'TACKLED' | 'CAUGHT';
export type Result = 'step' | 'ignored' | 'tackled' | 'caught';

const MICRO = 1_000_000; // distance is stored in millionths of a yard; speed in yd/s == millionths per µs

export interface Run {
  cfg: Config;
  field: Field;
  row: number;
  lane: Lane;
  yards: number;
  distance: number; // millionths of a yard
  t: number; // active time, integer µs
  lastStepT: number | null;
  over: null | { cause: Cause; t: number; row: number; lane: Lane };
}

export function newRun(seed: string, cfg: Config = CONFIG): Run {
  const field = new Field(seed, cfg);
  field.at(cfg.bufferRows);
  return {
    cfg, field, row: 0, lane: 'LEFT', yards: 0,
    distance: cfg.startDistance * MICRO, t: 0, lastStepT: null, over: null,
  };
}

/** Advance active time. Returns true if this call ended the run with CAUGHT. */
export function tick(run: Run, t: number): boolean {
  if (run.over || t <= run.t) return false;
  const v = run.cfg.pursuerSpeed;
  const left = run.distance - v * (t - run.t);
  if (left > 0) {
    run.distance = left;
    run.t = t;
    return false;
  }
  run.t += Math.ceil(run.distance / v); // first µs with distance ≤ 0
  run.distance = 0;
  run.over = { cause: 'CAUGHT', t: run.t, row: run.row, lane: run.lane };
  return true;
}

/** Process a direction command at active time t (§6). */
export function command(run: Run, lane: Lane, t: number): Result {
  if (run.over) return 'ignored';
  if (tick(run, t)) return 'caught';
  if (run.lastStepT !== null && t - run.lastStepT < run.cfg.minIntervalUs) return 'ignored';

  const target = run.row + 1;
  const row = run.field.at(target);
  if (row !== 'EMPTY' && forcedLane(row) !== lane) {
    run.over = { cause: 'TACKLED', t, row: target, lane };
    return 'tackled';
  }
  run.row = target;
  run.lane = lane;
  run.yards += run.cfg.yardsPerStep;
  run.distance = Math.min(run.distance + run.cfg.yardsPerStep * MICRO, run.cfg.maxDistance * MICRO);
  run.lastStepT = t;
  run.field.at(target + run.cfg.bufferRows);
  return 'step';
}
