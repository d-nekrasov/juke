const glyphs: Record<string, readonly number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30],
  C: [15, 16, 16, 16, 16, 16, 15], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [15, 16, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17],
  I: [14, 4, 4, 4, 4, 4, 14], J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 21, 21, 27, 17], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 2, 4, 8, 31], 3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 16, 30, 1, 1, 30],
  6: [14, 16, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14], 9: [14, 17, 17, 15, 1, 1, 14],
  '!': [4, 4, 4, 4, 4, 0, 4], '?': [14, 17, 1, 2, 4, 0, 4],
  '+': [0, 4, 4, 31, 4, 4, 0], '-': [0, 0, 0, 31, 0, 0, 0],
  '.': [0, 0, 0, 0, 0, 0, 4], ':': [0, 0, 4, 0, 4, 0, 0],
  '·': [0, 0, 0, 4, 0, 0, 0], '/': [1, 1, 2, 4, 8, 16, 16],
  '(': [2, 4, 8, 8, 8, 4, 2], ')': [8, 4, 2, 2, 2, 4, 8],
  '←': [0, 4, 8, 31, 8, 4, 0], '→': [0, 4, 2, 31, 2, 4, 0],
  '×': [0, 17, 10, 4, 10, 17, 0], '_': [0, 0, 0, 0, 0, 0, 31],
  '▲': [0, 4, 14, 31, 0, 0, 0], '▼': [0, 0, 0, 31, 14, 4, 0],
};

/** Draw 5×7 glyphs using an integer pixel size and a bottom-aligned baseline. */
export function pixelText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number,
  color: string, align: CanvasTextAlign = 'center', shadow = true) {
  const scale = Math.max(1, Math.floor(size / 7));
  const letters = Array.from(text.toUpperCase());
  const width = (letters.length * 6 - 1) * scale;
  const left = Math.round(x - (align === 'center' ? width / 2 : align === 'right' ? width : 0));
  const top = Math.round(y - 7 * scale);
  const draw = (ink: string, offset: number) => {
    ctx.fillStyle = ink;
    letters.forEach((letter, i) => {
      glyphs[letter]?.forEach((bits, row) => {
        for (let col = 0; col < 5; col++) {
          if (bits & (16 >> col)) ctx.fillRect(left + (i * 6 + col) * scale + offset, top + row * scale + offset, scale, scale);
        }
      });
    });
  };
  if (shadow) draw('#101a20', scale);
  draw(color, 0);
}
