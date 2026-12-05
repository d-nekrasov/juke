// Sprite sheets from public/sprites/<name>.png, cut on a fixed grid (sizes match docs/sprite_prompts.md).
// A missing sheet is simply not drawn: callers fall back to placeholder shapes.

export const SHEETS = {
  rb: { w: 48, h: 64, cols: 4 },
  rb2: { w: 48, h: 64, cols: 4 },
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
  rb2: { truck: [0, 1, 2, 3], clutch: [4, 5, 6], fire: 7 }, // truck ends on the power stride (3)
  dl: { stance: [0, 1], ready: 2, lunge: 3, missed: 4, blocked: 5, down: 6 },
  lb: { wait: [0, 1], read: 2, leanRight: 3, leanLeft: 4, lungeRight: 5, lungeLeft: 6, missed: 7 },
  ally: { ready: 0, drive: [1, 2], pancake: 3 },
  pursuer: { run: [0, 1, 2, 3], dive: [4, 5, 6] },
  fx: { grass: [0, 1, 2, 3], cleat: 4, dust: 5, spark: [6, 7, 8], speed: 9, sweat: 10, chevronDown: 12, chevronUp: 13, question: 14, exclamation: 15, ball: 16, star: 17 },
} as const;

/** Words on logo.png and words2.png: [x, y, w, h], measured from the processed sheets. */
const LOGO_WORDS = {
  logo: [1, 10, 158, 42],
  touchdown: [21, 68, 114, 16],
  juke: [50, 92, 54, 16],
  tackled: [38, 116, 82, 16],
  caught: [44, 140, 70, 16],
  newBest: [27, 164, 102, 16],
} as const;
const WORDS2 = {
  fake: [9, 8, 119, 24],
  clutch: [11, 48, 115, 24],
  truck: [4, 88, 128, 24],
  block: [9, 128, 119, 24],
  go: [29, 164, 79, 32],
  paused: [10, 208, 117, 24],
  cut: [7, 248, 122, 24],
  daily: [10, 288, 116, 24],
  newDailyBest: [7, 328, 122, 24],
} as const;
export const WORDS = { ...LOGO_WORDS, ...WORDS2 };
export type Word = keyof typeof WORDS;

type ImageName = SheetName | 'stands' | 'crowd' | 'endzone' | 'logo' | 'words2';
const images: Partial<Record<ImageName, HTMLImageElement>> = {};
for (const name of [...Object.keys(SHEETS), 'stands', 'crowd', 'endzone', 'logo', 'words2'] as ImageName[]) {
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

export const has = (name: ImageName) => !!images[name];

/** Draw a raw region of an image (no grid). Returns false if the image isn't available. */
export function region(ctx: CanvasRenderingContext2D, name: ImageName, sx: number, sy: number, sw: number, sh: number,
  dx: number, dy: number, dw = sw, dh = sh, flip = false): boolean {
  const img = images[name];
  if (!img) return false;
  if (!flip) ctx.drawImage(img, sx, sy, sw, sh, Math.round(dx), Math.round(dy), dw, dh);
  else {
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(img, sx, sy, sw, sh, -Math.round(dx) - dw, Math.round(dy), dw, dh);
    ctx.restore();
  }
  return true;
}

/** Draw a word from logo.png or words2.png centred at (x, y) with integer-ish scale. */
export function word(ctx: CanvasRenderingContext2D, w: Word, x: number, y: number, scale = 1): boolean {
  const [sx, sy, sw, sh] = WORDS[w];
  return region(ctx, w in WORDS2 ? 'words2' : 'logo', sx, sy, sw, sh, x - (sw * scale) / 2, y - (sh * scale) / 2, sw * scale, sh * scale);
}

/** Pick a looping frame from a list by time. */
export const cycle = (frames: readonly number[], t: number, fps: number) => frames[Math.floor((t * fps) / 1000) % frames.length];
