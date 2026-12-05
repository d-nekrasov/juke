// Versioned tunables (GDD §12). Change `version` whenever generation-affecting values change.
export const CONFIG = {
  version: 'core-1',
  yardsPerStep: 5,
  rowsPerField: 20,
  startDistance: 10, // yards
  maxDistance: 20, // yards
  // ponytail: constant speed until difficulty tiers land in the Gameplay Prototype (§5 table).
  pursuerSpeed: 8, // yards/s, integer
  minIntervalUs: 100_000,
  bufferRows: 12,
  maxForcedRun: 4,
  maxRetries: 8,
  // §5 family weights by yards before entering the row. LB/blocker not in Core Prototype → folded into static.
  tiers: [
    { from: 0, empty: 25, static: 75, lb: 0, block: 0 },
    { from: 100, empty: 15, static: 85, lb: 0, block: 0 },
    { from: 300, empty: 10, static: 70, lb: 15, block: 5 },
    { from: 600, empty: 5, static: 60, lb: 25, block: 10 },
    { from: 1000, empty: 5, static: 45, lb: 35, block: 15 },
  ],
};
export type Config = typeof CONFIG;
