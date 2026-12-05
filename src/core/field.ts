import { CONFIG, type Config } from './config';
import { rng } from './rng';

export type Lane = 'LEFT' | 'RIGHT';
export type Row = 'EMPTY' | 'STATIC_LEFT' | 'STATIC_RIGHT';

const S: Record<string, Row> = { L: 'STATIC_LEFT', R: 'STATIC_RIGHT' };
// Static family: singles, short same-side series, alternations, side switches (§7.2).
const STATIC_TEMPLATES: Row[][] = ['L', 'R', 'LL', 'RR', 'LLL', 'RRR', 'LR', 'RL', 'LRL', 'RLR', 'LLRR', 'RRLL']
  .map((s) => [...s].map((c) => S[c]));

/** The only safe lane of a static row, or null if both are safe. */
export function forcedLane(row: Row): Lane | null {
  return row === 'STATIC_LEFT' ? 'RIGHT' : row === 'STATIC_RIGHT' ? 'LEFT' : null;
}

/**
 * Path-independent row sequence: rows depend only on seed + config, never on the player's route or timing.
 * Row 0 is the start row, rows 1–4 the tutorial, every 20th row an empty End Zone.
 */
export class Field {
  readonly rows: Row[] = ['EMPTY', 'EMPTY', 'STATIC_RIGHT', 'STATIC_LEFT', 'EMPTY'];
  private next: () => number;
  // Validator state. ponytail: with only EMPTY/STATIC rows every row is reachable from both lanes, so the
  // reachable-state set collapses to one forced-series counter. LB patterns (Gameplay Prototype) need the full set.
  private forced: Lane | null = null;
  private forcedRun = 0;

  constructor(readonly seed: string, readonly cfg: Config = CONFIG) {
    this.next = rng(seed);
  }

  at(r: number): Row {
    while (this.rows.length <= r) this.addPattern();
    return this.rows[r];
  }

  private addPattern() {
    const i = this.rows.length;
    const field = this.cfg.rowsPerField;
    if (i % field === 0) return this.push(['EMPTY']); // End Zone
    const space = field - (i % field);
    const fits = STATIC_TEMPLATES.filter((t) => t.length <= space);
    const tier = [...this.cfg.tiers].reverse().find((t) => this.cfg.yardsPerStep * (i - 1) >= t.from)!;
    const staticW = tier.static + tier.lb + tier.block;

    for (let attempt = 0; attempt < this.cfg.maxRetries; attempt++) {
      const isEmpty = this.next() * (tier.empty + staticW) < tier.empty;
      const pick = this.next();
      if (isEmpty) return this.push(['EMPTY']);
      const t = fits[Math.floor(pick * fits.length)];
      if (this.valid(t)) return this.push(t);
    }
    this.push(['EMPTY']); // safe fallback, resets the forced series
  }

  /** Rejects a candidate that would create a 5th forced choice of the same side in a row. */
  private valid(t: Row[]): boolean {
    let { forced, forcedRun } = this;
    for (const row of t) {
      const f = forcedLane(row);
      forcedRun = f === null ? 0 : f === forced ? forcedRun + 1 : 1;
      forced = f;
      if (forcedRun > this.cfg.maxForcedRun) return false;
    }
    return true;
  }

  private push(t: Row[]) {
    for (const row of t) {
      const f = forcedLane(row);
      this.forcedRun = f === null ? 0 : f === this.forced ? this.forcedRun + 1 : 1;
      this.forced = f;
      this.rows.push(row);
    }
  }
}
