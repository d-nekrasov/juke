import { CONFIG, tierAt, type Config } from './config';
import { Field, isSafe, other, type Lane } from './field';

export type Cause = 'TACKLED' | 'CAUGHT';
export type Result = 'step' | 'ignored' | 'tackled' | 'caught';
export type LBState = 'WAITING' | 'READING' | 'COMMITTED';

const MICRO = 1_000_000; // distance in millionths of a yard; speed in yd/s == millionths per µs

export interface Run {
  cfg: Config;
  field: Field;
  row: number;
  lane: Lane;
  yards: number;
  distance: number; // millionths of a yard
  speed: number; // yd/s of the current tier
  t: number; // active time, integer µs
  lastStepT: number | null;
  freezeEnd: number; // touchdown window: pursuit and tempo do not age before this active µs
  streak: number;
  maxStreak: number;
  score: number; // half points
  touchdowns: number;
  jukes: number;
  fakes: number;
  blocks: number;
  trucks: number;
  clutches: number;
  clutchField: number; // field index of the last clutch
  attack: Record<number, Lane>; // LB read lane by row
  last: { juke: boolean; fake: boolean; clutch: boolean; block: boolean; truck: boolean; touchdown: boolean; points: number } | null;
  over: null | { cause: Cause; t: number; row: number; lane: Lane };
}

/** `startRow` > 0 is a debug shortcut to late patterns; the field is still generated canonically from row 0. */
export function newRun(seed: string, cfg: Config = CONFIG, startRow = 0): Run {
  const field = new Field(seed, cfg);
  const yards = startRow * cfg.yardsPerStep;
  const run: Run = {
    cfg, field, row: startRow, lane: 'LEFT', yards,
    distance: cfg.startDistance * MICRO, speed: tierAt(cfg, yards).speed, t: 0,
    lastStepT: null, freezeEnd: 0, streak: 0, maxStreak: 0, score: 0,
    touchdowns: 0, jukes: 0, fakes: 0, blocks: 0, trucks: 0, clutches: 0, clutchField: -1, attack: {}, last: null, over: null,
  };
  field.at(startRow + cfg.bufferRows);
  readLB(run);
  return run;
}

/** LBs at r − k ≤ 2 remember the RB lane once (also on run start). */
function readLB(run: Run) {
  for (const r of [run.row + 1, run.row + 2])
    if (run.field.at(r) === 'DYNAMIC' && !(r in run.attack)) run.attack[r] = run.lane;
}

export function lbState(run: Run, r: number): LBState {
  const d = r - run.row;
  return d > 2 ? 'WAITING' : d === 2 ? 'READING' : 'COMMITTED';
}

/** Effective attack of the LB in row r at active time t: a COMMITTED LB bites on a long hold and switches sides once. */
export function lbAttack(run: Run, r: number, t = run.t): { lane: Lane; faked: boolean } | null {
  const read = run.attack[r];
  if (read === undefined) return null;
  const faked = r - run.row === 1 && run.lastStepT !== null && t - run.lastStepT >= run.cfg.fakeHoldUs;
  return { lane: faked ? other(read) : read, faked };
}

/** Active time since the last successful step, excluding the touchdown window. */
function tempoElapsed(run: Run, t: number): number {
  const last = run.lastStepT!;
  return t - last - Math.max(0, Math.min(t, run.freezeEnd) - last);
}

/** Advance active time. Returns true if this call ended the run with CAUGHT. */
export function tick(run: Run, t: number): boolean {
  if (run.over || t <= run.t) return false;
  if (run.lastStepT !== null && tempoElapsed(run, t) > run.cfg.streakWindowUs) run.streak = 0;
  const from = Math.max(run.t, run.freezeEnd);
  const left = run.distance - run.speed * Math.max(0, t - from);
  if (left > 0) {
    run.distance = left;
    run.t = t;
    return false;
  }
  run.t = from + Math.ceil(run.distance / run.speed); // first µs with distance ≤ 0
  run.distance = 0;
  run.over = { cause: 'CAUGHT', t: run.t, row: run.row, lane: run.lane };
  return true;
}

/** Process a direction command at active time t (§6). */
export function command(run: Run, lane: Lane, t: number): Result {
  const { cfg } = run;
  if (run.over) return 'ignored';
  if (tick(run, t)) return 'caught';
  if (run.lastStepT !== null && t - run.lastStepT < cfg.minIntervalUs) return 'ignored';

  const target = run.row + 1;
  const cell = run.field.at(target);
  const lb = lbAttack(run, target, t);
  const attack = lb?.lane ?? null;
  const truck = !isSafe(cell, lane, attack);
  // A streak at the threshold survives one collision (tick above already dropped an expired streak).
  if (truck && run.streak < cfg.truckStreak) {
    run.over = { cause: 'TACKLED', t, row: target, lane };
    return 'tackled';
  }
  const fake = !truck && !!lb?.faked;
  const juke = !truck && !fake && cell === 'DYNAMIC' && run.lane === attack;
  const block = !truck && (cell === 'BLOCK_LEFT' || cell === 'BLOCK_RIGHT');
  const fieldNo = Math.floor((target - 1) / cfg.rowsPerField);
  const clutch = !truck && lane !== run.lane && run.distance < cfg.clutchUnder * MICRO && fieldNo !== run.clutchField;

  run.streak = truck ? 0 : run.lastStepT !== null && tempoElapsed(run, t) <= cfg.streakWindowUs ? run.streak + 1 : 0;
  run.maxStreak = Math.max(run.maxStreak, run.streak);
  run.row = target;
  run.lane = lane;
  run.yards += cfg.yardsPerStep;
  if (clutch) run.distance = cfg.clutchDistance * MICRO;
  else if (!truck) run.distance = Math.min(run.distance + cfg.yardsPerStep * MICRO, cfg.maxDistance * MICRO);
  run.lastStepT = t;

  const mult = cfg.multipliers.find(([min]) => run.streak >= min)![1];
  let points = (cfg.points.step + (juke ? cfg.points.juke : 0) + (fake ? cfg.points.fake : 0) + (clutch ? cfg.points.clutch : 0) + (block ? cfg.points.block : 0)) * mult;
  if (juke) run.jukes++;
  if (fake) run.fakes++;
  if (block) run.blocks++;
  if (truck) run.trucks++;
  if (clutch) { run.clutches++; run.clutchField = fieldNo; }
  const touchdown = target % cfg.rowsPerField === 0;
  if (touchdown) {
    run.touchdowns++;
    points += cfg.points.touchdown * 2;
    run.freezeEnd = t + cfg.touchdownFreezeUs;
  }
  run.score += points;
  run.speed = tierAt(cfg, run.yards).speed;
  run.field.at(target + cfg.bufferRows);
  readLB(run);
  run.last = { juke, fake, clutch, block, truck, touchdown, points };
  return 'step';
}
