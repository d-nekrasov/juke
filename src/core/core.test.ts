import { describe, expect, it } from 'vitest';
import { CONFIG } from './config';
import { Field, forcedLane, type Lane } from './field';
import { rng } from './rng';
import { command, newRun, tick, type Run } from './run';

const ms = (x: number) => x * 1000;
const safe = (run: Run): Lane => forcedLane(run.field.at(run.row + 1)) ?? 'LEFT';
const unsafe = (run: Run): Lane | null => {
  const f = forcedLane(run.field.at(run.row + 1));
  return f && (f === 'LEFT' ? 'RIGHT' : 'LEFT');
};

describe('rng', () => {
  it('matches reference sequence', () => {
    const r = rng('juke');
    const first = Array.from({ length: 4 }, () => Math.floor(r() * 2 ** 32));
    expect(first).toEqual(REF_JUKE);
  });
});

describe('grid', () => {
  it('tutorial: same-side and other-side taps advance one row and 5 yards', () => {
    const run = newRun('s');
    expect(command(run, 'LEFT', ms(0))).toBe('step'); // row1 EMPTY, straight
    expect(command(run, 'LEFT', ms(200))).toBe('step'); // row2 STATIC_RIGHT → left safe
    expect(command(run, 'RIGHT', ms(400))).toBe('step'); // row3 STATIC_LEFT → diagonal right
    expect([run.row, run.yards, run.lane]).toEqual([3, 15, 'RIGHT']);
  });

  it('dangerous cell ends the run without counting the step', () => {
    const run = newRun('s');
    command(run, 'LEFT', 0);
    expect(command(run, 'RIGHT', ms(200))).toBe('tackled'); // DL on the right of row 2
    expect(run.over).toMatchObject({ cause: 'TACKLED', row: 2, lane: 'RIGHT' });
    expect([run.row, run.yards]).toEqual([1, 5]);
    expect(command(run, 'LEFT', ms(400))).toBe('ignored'); // terminal is final
  });
});

describe('input bounds', () => {
  it('99 ms ignored, 100 ms accepted, early tap does not move the reference', () => {
    const run = newRun('s');
    command(run, 'LEFT', ms(0));
    expect(command(run, 'LEFT', ms(99))).toBe('ignored');
    expect(command(run, 'LEFT', ms(100))).toBe('step');
  });

  it('two commands with the same timestamp move at most once', () => {
    const run = newRun('s');
    command(run, 'LEFT', 0);
    expect(command(run, 'LEFT', ms(500))).toBe('step');
    expect(command(run, 'RIGHT', ms(500))).toBe('ignored');
    expect(run.row).toBe(2);
  });
});

describe('pursuit', () => {
  it('D=10, V=8 with no input: CAUGHT at exactly 1250 ms', () => {
    const run = newRun('s');
    expect(tick(run, ms(1249))).toBe(false);
    expect(tick(run, ms(2000))).toBe(true);
    expect(run.over).toMatchObject({ cause: 'CAUGHT', t: ms(1250) });
  });

  it('safe step at 1249 ms is in time, at 1250 ms too late', () => {
    expect(command(newRun('s'), 'LEFT', ms(1249))).toBe('step');
    expect(command(newRun('s'), 'LEFT', ms(1250))).toBe('caught');
  });

  it('distance is capped at 20 yards', () => {
    const run = newRun('s');
    for (let i = 0; i < 10; i++) command(run, safe(run), ms(i * 100));
    expect(run.distance).toBeLessThanOrEqual(CONFIG.maxDistance * 1e6);
    expect(run.distance).toBeGreaterThan(19e6);
  });

  it('collision with positive distance is TACKLED', () => {
    const run = newRun('s');
    command(run, 'LEFT', 0);
    command(run, 'RIGHT', ms(1000));
    expect(run.over?.cause).toBe('TACKLED');
  });
});

describe('determinism', () => {
  it('same commands with different frame splits give identical results', () => {
    const play = (frameMs: number) => {
      const run = newRun('frames');
      const taps = [0, 180, 420, 1300, 1450, 1700, 2900, 3100];
      let f = 0;
      for (const t of taps) {
        for (; f < t; f += frameMs) tick(run, ms(f));
        command(run, safe(run), ms(t));
      }
      for (; f < 10_000; f += frameMs) tick(run, ms(f));
      const { field, cfg, ...state } = run;
      return state;
    };
    expect(play(7)).toEqual(play(16));
    expect(play(33)).toEqual(play(16));
  });
});

describe('generation', () => {
  it('1000 seeds to 1200 yards: end zones, safe exits, forced series ≤ 4, buffer depth', () => {
    const rows = 1200 / CONFIG.yardsPerStep;
    for (let s = 0; s < 1000; s++) {
      const run = newRun(`seed-${s}`);
      for (let i = 0; i < rows && !run.over; i++) {
        expect(run.field.rows.length - 1 - run.row).toBeGreaterThanOrEqual(CONFIG.bufferRows);
        expect(command(run, safe(run), ms(i * 250))).toBe('step');
      }
      const f = run.field.rows;
      expect(f.slice(1, 5)).toEqual(['EMPTY', 'STATIC_RIGHT', 'STATIC_LEFT', 'EMPTY']);
      let side: Lane | null = null, n = 0;
      for (let r = 1; r < f.length; r++) {
        if (r % CONFIG.rowsPerField === 0) expect(f[r]).toBe('EMPTY');
        const l = forcedLane(f[r]);
        n = l === null ? 0 : l === side ? n + 1 : 1;
        side = l;
        expect(n).toBeLessThanOrEqual(CONFIG.maxForcedRun);
      }
    }
  });

  it('same seed gives the same field regardless of route and consumption pace', () => {
    const a = new Field('route');
    a.at(300);
    const b = newRun('route');
    for (let i = 0; i < 40 && !b.over; i++) command(b, safe(b), ms(i * 150));
    b.field.at(300);
    expect(b.field.rows.slice(0, 301)).toEqual(a.rows.slice(0, 301));
    expect(new Field('other').at(300) && new Field('other').rows).not.toEqual(a.rows);
  });

  it('every static row has exactly one dangerous lane', () => {
    const run = newRun('x');
    for (let i = 0; i < 100; i++) {
      const bad = unsafe(run);
      if (bad) expect(bad).not.toBe(safe(run));
      command(run, safe(run), ms(i * 200));
    }
  });
});

// Regression pin for cyrb128 → sfc32 (15 discarded). Changing it invalidates saved seeds.
const REF_JUKE = [1343151174, 98934435, 1890621356, 3829645766];
