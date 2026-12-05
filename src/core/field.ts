import { CONFIG, tierAt, type Config } from './config';
import { rng } from './rng';

export type Lane = 'LEFT' | 'RIGHT';
export type Row = 'EMPTY' | 'STATIC_LEFT' | 'STATIC_RIGHT' | 'DYNAMIC' | 'BLOCK_LEFT' | 'BLOCK_RIGHT';
export const LANES: Lane[] = ['LEFT', 'RIGHT'];
export const other = (l: Lane): Lane => (l === 'LEFT' ? 'RIGHT' : 'LEFT');

/** Is entering `lane` of `row` safe? `attack` is the committed LB lane of a DYNAMIC row. */
export function isSafe(row: Row, lane: Lane, attack: Lane | null = null): boolean {
  switch (row) {
    case 'EMPTY': return true;
    case 'STATIC_LEFT': return lane === 'RIGHT';
    case 'STATIC_RIGHT': return lane === 'LEFT';
    case 'BLOCK_LEFT': return lane === 'LEFT';
    case 'BLOCK_RIGHT': return lane === 'RIGHT';
    case 'DYNAMIC': return lane !== attack;
  }
}

const parse = (s: string): Row[] =>
  [...s].map((c) => ({ E: 'EMPTY', L: 'STATIC_LEFT', R: 'STATIC_RIGHT', D: 'DYNAMIC', A: 'BLOCK_LEFT', B: 'BLOCK_RIGHT' })[c] as Row);

// §7.2 families. LB = two approach rows + DYNAMIC; approaches keep the read lane free at r−1 (Juke always reachable).
const FAMILIES = {
  empty: ['E'],
  static: ['L', 'R', 'LL', 'RR', 'LLL', 'RRR', 'LR', 'RL', 'LRL', 'RLR', 'LLRR', 'RRLL'],
  lb: ['EED', 'LED', 'RED', 'LLD', 'RRD'],
  block: ['A', 'B'],
} as const;
type Family = keyof typeof FAMILIES;
const TEMPLATES = Object.fromEntries(
  Object.entries(FAMILIES).map(([k, v]) => [k, v.map(parse)]),
) as Record<Family, Row[][]>;

/** Validator state at the boundary between patterns. */
export interface VState { lane: Lane; forced: Lane | null; run: number }
const key = (s: VState & { read?: Lane | null }) => `${s.lane}${s.forced}${s.run}${s.read ?? ''}`;

/**
 * Walk every reachable branch of `rows` from every entry state with the core's collision and LB rules.
 * Returns the deduplicated exit states, or null if some branch has no safe move or a 5th forced choice of one side.
 * LB reads the RB lane when RB is two rows short of it; templates keep DYNAMIC at index ≥ 2 so the read is internal.
 */
export function validate(states: VState[], rows: Row[], maxForcedRun = CONFIG.maxForcedRun): VState[] | null {
  let cur = states.map((s) => ({ ...s, read: null as Lane | null }));
  for (let j = 0; j < rows.length; j++) {
    const next = new Map<string, (typeof cur)[number]>();
    for (const s of cur) {
      const safe = LANES.filter((l) => isSafe(rows[j], l, s.read));
      if (!safe.length) return null;
      const read = rows[j + 1] === 'DYNAMIC' ? s.lane : s.read; // RB is at row j−1 = (j+1) − 2
      for (const lane of safe) {
        const forced = safe.length === 1 ? lane : null;
        const run = forced === null ? 0 : forced === s.forced ? s.run + 1 : 1;
        if (run > maxForcedRun) return null;
        const n = { lane, forced, run, read };
        next.set(key(n), n);
      }
    }
    cur = [...next.values()];
  }
  return [...new Map(cur.map(({ read, ...s }) => [key(s), s])).values()];
}

/**
 * Path-independent row sequence: rows depend only on seed + config, never on the player's route or timing.
 * Row 0 is the start row, rows 1–4 the tutorial, every 20th row an empty End Zone.
 */
export class Field {
  readonly rows: Row[] = ['EMPTY'];
  private next: () => number;
  private states: VState[] = [{ lane: 'LEFT', forced: null, run: 0 }];

  constructor(readonly seed: string, readonly cfg: Config = CONFIG) {
    this.next = rng(seed);
    this.commit(parse('ERLE'));
  }

  at(r: number): Row {
    while (this.rows.length <= r) this.addPattern();
    return this.rows[r];
  }

  private addPattern() {
    const i = this.rows.length;
    const { rowsPerField, maxForcedRun } = this.cfg;
    if (i % rowsPerField === 0) return this.commit(['EMPTY']); // End Zone
    const space = rowsPerField - (i % rowsPerField);
    const tier = tierAt(this.cfg, this.cfg.yardsPerStep * (i - 1));
    const options = (Object.keys(TEMPLATES) as Family[])
      .map((f) => ({ w: tier[f], ts: TEMPLATES[f].filter((t) => t.length <= space) }))
      .filter((o) => o.w > 0 && o.ts.length);
    const total = options.reduce((s, o) => s + o.w, 0);

    for (let attempt = 0; attempt < this.cfg.maxRetries; attempt++) {
      let x = this.next() * total; // draw 1: family
      const o = options.find((o) => (x -= o.w) < 0) ?? options[options.length - 1];
      const t = o.ts[Math.floor(this.next() * o.ts.length)]; // draw 2: template
      const exits = validate(this.states, t, maxForcedRun);
      if (exits) return this.commit(t, exits);
    }
    this.commit(['EMPTY']); // safe fallback: both lanes free, resets the forced series
  }

  private commit(t: Row[], exits = validate(this.states, t, this.cfg.maxForcedRun)) {
    if (!exits) throw new Error(`invalid fixed pattern at row ${this.rows.length}`);
    this.rows.push(...t);
    this.states = exits;
  }
}
