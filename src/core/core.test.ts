import { describe, expect, it } from 'vitest';
import { CONFIG } from './config';
import { Field, LANES, isSafe, other, validate, type Lane, type Row } from './field';
import { rng } from './rng';
import { command, lbAttack, lbState, newRun, tick, type Run } from './run';

const ms = (x: number) => x * 1000;
const safeLanes = (run: Run) => LANES.filter((l) => isSafe(run.field.at(run.row + 1), l, run.attack[run.row + 1] ?? null));
/** Stay in lane when safe, otherwise switch. */
const safe = (run: Run): Lane => (safeLanes(run).includes(run.lane) ? run.lane : safeLanes(run)[0]);
/** Run with rows 1.. replaced (must be called before row 1's LB read could matter: rows 1–2 stay non-DYNAMIC). */
const scripted = (rows: Row[]) => {
  const run = newRun('s');
  run.field.at(rows.length + 1);
  run.field.rows.splice(1, rows.length, ...rows);
  return run;
};
const E = (n: number): Row[] => Array(n).fill('EMPTY');

describe('rng', () => {
  it('matches reference sequence', () => {
    const r = rng('juke');
    expect(Array.from({ length: 4 }, () => Math.floor(r() * 2 ** 32))).toEqual(REF_JUKE);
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
    expect(command(run, 'RIGHT', ms(200))).toBe('tackled');
    expect(run.over).toMatchObject({ cause: 'TACKLED', row: 2, lane: 'RIGHT' });
    expect([run.row, run.yards, run.score]).toEqual([1, 5, 10]);
    expect(command(run, 'LEFT', ms(400))).toBe('ignored');
  });
});

describe('input bounds', () => {
  it('99 ms ignored, 100 ms accepted, early tap does not move the reference', () => {
    const run = newRun('s');
    command(run, 'LEFT', 0);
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
});

describe('LB and Juke', () => {
  // rows 1,2 EMPTY approach, row 3 DYNAMIC
  const lb = () => scripted([...E(2), 'DYNAMIC', ...E(10)]);

  it('WAITING → READING → COMMITTED, read once, waiting does not change attack', () => {
    const run = lb();
    expect(lbState(run, 3)).toBe('WAITING');
    command(run, 'LEFT', 0);
    expect([lbState(run, 3), run.attack[3]]).toEqual(['READING', 'LEFT']);
    tick(run, ms(900));
    command(run, 'RIGHT', ms(1000));
    expect([lbState(run, 3), run.attack[3]]).toEqual(['COMMITTED', 'LEFT']);
  });

  it('LEFT → LEFT → RIGHT is a Juke worth (5+15)×mult', () => {
    const run = lb();
    command(run, 'LEFT', 0);
    command(run, 'LEFT', ms(300));
    expect(command(run, 'RIGHT', ms(600))).toBe('step');
    expect([run.jukes, run.last?.juke, run.last?.points]).toEqual([1, true, 40]);
  });

  it('LEFT → RIGHT → RIGHT is a plain dodge', () => {
    const run = lb();
    command(run, 'LEFT', 0);
    command(run, 'RIGHT', ms(300));
    expect(command(run, 'RIGHT', ms(600))).toBe('step');
    expect(run.jukes).toBe(0);
  });

  it('LEFT → RIGHT → LEFT is TACKLED', () => {
    const run = lb();
    command(run, 'LEFT', 0);
    command(run, 'RIGHT', ms(300));
    expect(command(run, 'LEFT', ms(600))).toBe('tackled');
  });
});

describe('LB fake', () => {
  const lb = () => scripted([...E(2), 'DYNAMIC', ...E(10)]);

  it('holding 400 ms before a COMMITTED LB flips the attack: straight is a FAKE worth (5+40)×1', () => {
    const run = lb();
    command(run, 'LEFT', 0);
    command(run, 'LEFT', ms(200)); // attack LEFT committed
    expect(lbAttack(run, 3, ms(599))).toEqual({ lane: 'LEFT', faked: false });
    expect(lbAttack(run, 3, ms(600))).toEqual({ lane: 'RIGHT', faked: true });
    expect(command(run, 'LEFT', ms(600))).toBe('step');
    expect([run.fakes, run.jukes, run.streak, run.last?.fake, run.last?.points]).toEqual([1, 0, 0, true, 90]);
  });

  it('after the bite the old safe side tackles', () => {
    const run = lb();
    command(run, 'LEFT', 0);
    command(run, 'LEFT', ms(200));
    expect(command(run, 'RIGHT', ms(600))).toBe('tackled');
  });

  it('a hold in READING does not fake', () => {
    const run = lb();
    command(run, 'LEFT', 0);
    command(run, 'LEFT', ms(500)); // READING held 500 ms, then committed
    expect(command(run, 'RIGHT', ms(700))).toBe('step');
    expect([run.jukes, run.fakes]).toEqual([1, 0]);
  });
});

describe('Blocker', () => {
  it('cleared side is safe and gives BLOCK_USED, the other DL tackles', () => {
    for (const [row, open] of [['BLOCK_LEFT', 'LEFT'], ['BLOCK_RIGHT', 'RIGHT']] as const) {
      const ok = scripted([row, ...E(10)]);
      expect(command(ok, open, 0)).toBe('step');
      expect([ok.blocks, ok.last?.points]).toEqual([1, 30]);
      expect(command(scripted([row, ...E(10)]), other(open), 0)).toBe('tackled');
    }
  });
});

describe('Tempo Streak and score', () => {
  it('first step keeps streak 0; 300 ms continues, 301 ms resets without ending the run', () => {
    const run = scripted(E(20));
    command(run, 'LEFT', 0);
    expect(run.streak).toBe(0);
    command(run, 'LEFT', ms(300));
    expect(run.streak).toBe(1);
    command(run, 'LEFT', ms(601));
    expect([run.streak, run.over]).toEqual([0, null]);
  });

  it('streak expires on the clock too', () => {
    const run = scripted(E(20));
    command(run, 'LEFT', 0);
    command(run, 'LEFT', ms(200));
    tick(run, ms(501));
    expect(run.streak).toBe(0);
  });

  it('×1.5 first applies to the 6th step at 250 ms intervals; half points', () => {
    const run = scripted(E(20));
    for (let i = 0; i < 6; i++) command(run, 'LEFT', ms(i * 250));
    expect(run.streak).toBe(5);
    expect(run.last?.points).toBe(15); // 7.5
    expect(run.score).toBe(5 * 10 + 15); // 32.5
  });

  it('thresholds 5/10/20/40', () => {
    const run = newRun('s');
    run.field.at(80);
    run.field.rows.splice(1, 79, ...E(19), 'EMPTY', ...E(19), 'EMPTY', ...E(19), 'EMPTY', ...E(19));
    const mults: number[] = [];
    for (let i = 0; i <= 40; i++) {
      command(run, 'LEFT', ms(i * 200));
      mults.push(run.last!.touchdown ? run.last!.points - 200 : run.last!.points);
    }
    expect([mults[4], mults[5], mults[9], mults[10], mults[19], mults[20], mults[39], mults[40]])
      .toEqual([10, 15, 15, 20, 20, 30, 30, 40]);
    expect(run.maxStreak).toBe(40);
  });
});

describe('clutch', () => {
  it('a cut with D < 2 resets D to 10 for +25, once per field; straight or second time is a plain step', () => {
    const run = scripted(E(30));
    command(run, 'LEFT', 0); // D 15
    expect(command(run, 'LEFT', ms(1700))).toBe('step'); // D 1.4, straight: no clutch
    expect([run.clutches, run.distance]).toEqual([0, 6_400_000]);
    expect(command(run, 'RIGHT', ms(2400))).toBe('step'); // D 0.8, cut
    expect([run.clutches, run.distance, run.last?.clutch, run.last?.points]).toEqual([1, 10_000_000, true, 60]);
    expect(command(run, 'LEFT', ms(3500))).toBe('step'); // D 1.2, cut, same field
    expect([run.clutches, run.distance]).toEqual([1, 6_200_000]);
  });

  it('available again in the next field', () => {
    const run = scripted(E(30));
    run.clutchField = 0;
    run.row = 20; // past the first end zone
    run.lastStepT = 0;
    tick(run, ms(1100)); // D 10 − 8.8 = 1.2
    expect(command(run, 'RIGHT', ms(1100))).toBe('step');
    expect(run.clutches).toBe(1);
  });
});

describe('truck', () => {
  it('streak 20 survives one collision: 5 yards, no distance, streak spent; the next collision tackles', () => {
    const run = scripted([...E(21), 'STATIC_LEFT', 'EMPTY', 'STATIC_LEFT']);
    for (let i = 0; i <= 20; i++) command(run, 'LEFT', ms(i * 200));
    expect(run.streak).toBe(20);
    tick(run, ms(21 * 200));
    const d0 = run.distance;
    expect(command(run, 'LEFT', ms(21 * 200))).toBe('step'); // into the DL
    expect([run.row, run.yards, run.streak, run.trucks, run.distance]).toEqual([22, 110, 0, 1, d0]);
    expect(run.last).toMatchObject({ truck: true, juke: false, block: false, points: 10 });
    command(run, 'LEFT', ms(23 * 200));
    expect(command(run, 'LEFT', ms(24 * 200))).toBe('tackled');
  });

  it('streak 19 still tackles', () => {
    const run = scripted([...E(20), 'STATIC_LEFT']);
    for (let i = 0; i <= 19; i++) command(run, 'LEFT', ms(i * 200));
    expect(run.streak).toBe(19);
    expect(command(run, 'LEFT', ms(20 * 200))).toBe('tackled');
  });
});

describe('touchdown', () => {
  it('19 steps: 95 yards, no TD; 20th: 100 yards, +100, speed 10; again at 200', () => {
    const run = newRun('s');
    for (let i = 0; i < 19; i++) command(run, safe(run), ms(i * 200));
    expect([run.yards, run.touchdowns, run.speed]).toEqual([95, 0, 8]);
    const before = run.score;
    command(run, safe(run), ms(19 * 200));
    expect([run.yards, run.touchdowns, run.speed, run.last?.touchdown]).toEqual([100, 1, 10, true]);
    expect(run.score - before).toBe(run.last!.points);
    expect(run.last!.points).toBeGreaterThanOrEqual(200 + 10);
    for (let i = 20; i < 40; i++) command(run, safe(run), ms(i * 200));
    expect([run.yards, run.touchdowns, run.speed]).toEqual([200, 2, 10]);
  });

  it('freeze window: tap 100 ms later accepted, D frozen 250 ms, 400 ms interval keeps the streak', () => {
    const run = scripted(E(25));
    for (let i = 0; i < 20; i++) command(run, 'LEFT', ms(i * 200));
    expect(run.touchdowns).toBe(1);
    const t0 = ms(19 * 200), d0 = run.distance, s0 = run.streak;
    tick(run, t0 + ms(250));
    expect(run.distance).toBe(d0);
    expect(command(run, 'LEFT', t0 + ms(400))).toBe('step'); // 150 ms of tempo time
    expect(run.streak).toBe(s0 + 1);
    expect(run.distance).toBe(Math.min(d0 - 10 * ms(150) + 5e6, 20e6));
  });

  it('a step inside the window is accepted at 100 ms', () => {
    const run = scripted(E(25));
    for (let i = 0; i < 20; i++) command(run, 'LEFT', ms(i * 200));
    expect(command(run, 'LEFT', ms(19 * 200 + 100))).toBe('step');
  });
});

describe('determinism', () => {
  it('same commands with different frame splits give identical results', () => {
    const play = (frameMs: number) => {
      const run = newRun('frames', CONFIG, 60);
      const taps = [0, 180, 420, 1300, 1450, 1700, 2000, 2250, 2500, 2700];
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
  const ROWS = 1200 / CONFIG.yardsPerStep;
  const LB_APPROACHES = ['EMPTY,EMPTY', 'STATIC_LEFT,EMPTY', 'STATIC_RIGHT,EMPTY', 'STATIC_LEFT,STATIC_LEFT', 'STATIC_RIGHT,STATIC_RIGHT'];

  it('1000 seeds to 1200 yards: safe route, end zones, buffer, LB approaches, tiers, forced series ≤ 4', () => {
    const seen = new Set<Row>();
    for (let s = 0; s < 1000; s++) {
      const r = rng(`route-${s}`);
      const run = newRun(`seed-${s}`);
      let side: Lane | null = null, n = 0;
      for (let i = 0; i < ROWS; i++) {
        expect(run.field.rows.length - 1 - run.row).toBeGreaterThanOrEqual(CONFIG.bufferRows);
        const opts = safeLanes(run);
        expect(opts.length).toBeGreaterThan(0);
        n = opts.length === 2 ? 0 : opts[0] === side ? n + 1 : 1;
        side = opts.length === 2 ? null : opts[0];
        expect(n).toBeLessThanOrEqual(CONFIG.maxForcedRun);
        expect(command(run, opts[Math.floor(r() * opts.length)], ms(i * 250))).toBe('step');
      }
      const f = run.field.rows;
      expect(f.slice(1, 5)).toEqual(['EMPTY', 'STATIC_RIGHT', 'STATIC_LEFT', 'EMPTY']);
      f.forEach((row, i) => {
        seen.add(row);
        if (i > 0 && i % CONFIG.rowsPerField === 0) expect(row).toBe('EMPTY');
        if (row === 'DYNAMIC') {
          expect(LB_APPROACHES).toContain(`${f[i - 2]},${f[i - 1]}`);
          expect(5 * (i - 3)).toBeGreaterThanOrEqual(300);
          expect(Math.floor((i - 2) / 20)).toBe(Math.floor(i / 20)); // approaches in the same field
        }
        if (row.startsWith('BLOCK')) expect(5 * (i - 1)).toBeGreaterThanOrEqual(300);
      });
    }
    expect(seen).toEqual(new Set(['EMPTY', 'STATIC_LEFT', 'STATIC_RIGHT', 'DYNAMIC', 'BLOCK_LEFT', 'BLOCK_RIGHT']));
  });

  it('same seed gives the same field regardless of route and pace', () => {
    const a = new Field('route');
    a.at(300);
    const b = newRun('route');
    for (let i = 0; i < 40 && !b.over; i++) command(b, safe(b), ms(i * 150));
    b.field.at(300);
    expect(b.field.rows.slice(0, 301)).toEqual(a.rows.slice(0, 301));
    const c = new Field('other');
    c.at(300);
    expect(c.rows).not.toEqual(a.rows);
  });

  it('validator rejects a 5th forced choice and accepts an EMPTY reset', () => {
    const four = [{ lane: 'LEFT' as Lane, forced: 'LEFT' as Lane, run: 4 }];
    expect(validate(four, ['STATIC_RIGHT'])).toBeNull();
    expect(validate(four, ['EMPTY'])).toEqual([
      { lane: 'LEFT', forced: null, run: 0 },
      { lane: 'RIGHT', forced: null, run: 0 },
    ]);
  });

  it('validator follows LB reads: LLD (DL left twice) forces a Juke to LEFT', () => {
    const start = [{ lane: 'RIGHT' as Lane, forced: null, run: 0 }];
    expect(validate(start, ['STATIC_LEFT', 'STATIC_LEFT', 'DYNAMIC'])).toEqual([
      { lane: 'LEFT', forced: 'LEFT', run: 1 },
    ]);
  });
});

// Regression pin for cyrb128 → sfc32 (15 discarded). Changing it invalidates saved seeds.
const REF_JUKE = [1343151174, 98934435, 1890621356, 3829645766];
