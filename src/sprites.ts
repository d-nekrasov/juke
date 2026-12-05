// Sprite sheets from public/sprites/<name>.png, cut on a fixed grid (sizes match docs/sprite_prompts.md).
// A missing sheet is simply not drawn: callers fall back to placeholder shapes.

export const SHEETS = {
  rb: { w: 48, h: 64, cols: 4 },
  dl: { w: 56, h: 56, cols: 4 },
  lb: { w: 48, h: 56, cols: 4 },
  ally: { w: 56, h: 56, cols: 4 },
  pursuer: { w: 48, h: 64, cols: 4 },
  fx: { w: 32, h: 32, cols: 6 },
} as const;
export type SheetName = keyof typeof SHEETS;

/** Frame indexes per sheet, row-major, as laid out in the prompts. */
export const FRAMES = {
  rb: { run: [0, 1, 2, 3], idle: 4, handoff: 5, cutLeft: 6, cutRight: 7, juke: [8, 9, 10], sprint: 11, tackled: [12, 13], celebrate: [14, 15] },
  dl: { stance: [0, 1], ready: 2, lunge: 3, missed: 4, blocked: 5, down: 6 },
  lb: { wait: [0, 1], read: 2, leanRight: 3, leanLeft: 4, lungeRight: 5, lungeLeft: 6, missed: 7 },
  ally: { ready: 0, drive: [1, 2], pancake: 3 },
  pursuer: { run: [0, 1, 2, 3], dive: [4, 5, 6] },
  fx: { grass: [0, 1, 2, 3], cleat: 4, dust: 5, spark: [6, 7, 8], speed: 9, chevronDown: 12, chevronUp: 13 },
} as const;

const images: Partial<Record<SheetName, HTMLImageElement>> = {};
for (const name of Object.keys(SHEETS) as SheetName[]) {
  const img = new Image();
  img.onload = () => (images[name] = img);
  img.src = `${import.meta.env.BASE_URL}sprites/${name}.png`;
}

/** Draw a frame centred on x with its baseline at y. Returns false if the sheet isn't available. */
export function sprite(ctx: CanvasRenderingContext2D, name: SheetName, frame: number, x: number, y: number, flip = false): boolean {
  const img = images[name];
  if (!img) return false;
  const { w, h, cols } = SHEETS[name];
  const sx = (frame % cols) * w, sy = Math.floor(frame / cols) * h;
  const dx = Math.round(x - w / 2), dy = Math.round(y - h);
  if (!flip) ctx.drawImage(img, sx, sy, w, h, dx, dy, w, h);
  else {
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, w, h, -dx - w, dy, w, h);
    ctx.restore();
  }
  return true;
}

/** Pick a looping frame from a list by time. */
export const cycle = (frames: readonly number[], t: number, fps: number) => frames[Math.floor((t * fps) / 1000) % frames.length];
