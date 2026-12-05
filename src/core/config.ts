// Versioned tunables (GDD §12). Change `version` whenever generation- or rule-affecting values change.
export const CONFIG = {
  version: 'gameplay-4',
  yardsPerStep: 5,
  rowsPerField: 20,
  startDistance: 10, // yards
  maxDistance: 20, // yards
  minIntervalUs: 100_000,
  streakWindowUs: 300_000,
  touchdownFreezeUs: 250_000,
  fakeHoldUs: 400_000, // holding this long in front of a COMMITTED LB makes it bite: attack flips once
  clutchUnder: 2, // yards: a cut (lane change) with the pursuer this close makes it miss, once per field
  clutchDistance: 10, // yards after a clutch
  truckStreak: 20, // at this streak a collision is survived: the streak is spent, no distance gained
  bufferRows: 12,
  maxForcedRun: 4,
  maxRetries: 8,
  points: { step: 5, juke: 15, fake: 40, clutch: 25, block: 10, touchdown: 100 },
  // [min streak, multiplier ×2] — score is kept in half points.
  multipliers: [[40, 8], [20, 6], [10, 4], [5, 3], [0, 2]] as const,
  // §5: by yards before entering the row (generation) / yards run so far (pursuer speed, yd/s, integer).
  tiers: [
    { from: 0, empty: 25, static: 75, lb: 0, block: 0, speed: 8 },
    { from: 100, empty: 15, static: 85, lb: 0, block: 0, speed: 10 },
    { from: 300, empty: 10, static: 70, lb: 15, block: 5, speed: 12 },
    { from: 600, empty: 5, static: 60, lb: 25, block: 10, speed: 14 },
    { from: 1000, empty: 5, static: 45, lb: 35, block: 15, speed: 15 },
    { from: 1500, empty: 5, static: 45, lb: 35, block: 15, speed: 16 },
  ],
};
export type Config = typeof CONFIG;

export const tierAt = (cfg: Config, yards: number) => [...cfg.tiers].reverse().find((t) => yards >= t.from)!;
