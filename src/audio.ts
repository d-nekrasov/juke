// Synthesized retro SFX on WebAudio: no assets, nothing to load. Fails silently without audio support.
let ac: AudioContext | null = null;
let master: GainNode;
let noiseBuf: AudioBuffer;
export const audio = { on: true };

/** Must be called from a user gesture. iOS Safari only counts touchend/click/keydown, not pointerdown. */
export function unlockAudio() {
  try {
    if (!ac) {
      ac = new AudioContext();
      master = ac.createGain();
      master.gain.value = 0.5;
      master.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state !== 'running') {
      void ac.resume();
      // iOS fully unlocks only after something is started inside the gesture.
      const src = ac.createBufferSource();
      src.buffer = ac.createBuffer(1, 1, ac.sampleRate);
      src.connect(ac.destination);
      src.start();
    }
  } catch { ac = null; }
}

export function suspendAudio() { void ac?.suspend(); }

function env(g: GainNode, t: number, vol: number, dur: number) {
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
}

function tone(freq: number, dur: number, opts: { type?: OscillatorType; vol?: number; to?: number; at?: number } = {}) {
  if (!ac || !audio.on) return;
  const t = ac.currentTime + (opts.at ?? 0);
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = opts.type ?? 'square';
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  env(g, t, opts.vol ?? 0.15, dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur);
}

function noise(dur: number, opts: { vol?: number; freq?: number; type?: BiquadFilterType; at?: number; attack?: number } = {}) {
  if (!ac || !audio.on) return;
  const t = ac.currentTime + (opts.at ?? 0);
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf;
  s.loop = true;
  f.type = opts.type ?? 'lowpass';
  f.frequency.value = opts.freq ?? 1000;
  if (opts.attack) {
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(opts.vol ?? 0.2, t + opts.attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  } else env(g, t, opts.vol ?? 0.2, dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random());
  s.stop(t + dur);
}

export const sfx = {
  /** Cleats on grass; pitch rises a little with momentum. */
  step(streak: number) {
    noise(0.05, { vol: 0.25, freq: 900 + Math.min(streak, 40) * 20 });
    tone(110 + Math.min(streak, 40) * 2, 0.05, { type: 'triangle', vol: 0.2, to: 60 });
  },
  cut() { noise(0.07, { vol: 0.12, freq: 2500, type: 'bandpass' }); },
  juke() {
    noise(0.12, { vol: 0.15, freq: 3000, type: 'highpass' });
    tone(660, 0.07, { to: 1320 });
    tone(990, 0.1, { to: 1980, at: 0.06, vol: 0.12 });
  },
  block() {
    tone(140, 0.14, { type: 'sawtooth', vol: 0.18, to: 45 });
    noise(0.1, { vol: 0.3, freq: 500 });
  },
  truck() {
    noise(0.18, { vol: 0.45, freq: 600 });
    tone(120, 0.2, { type: 'sawtooth', vol: 0.22, to: 40 });
    noise(0.6, { vol: 0.14, freq: 1100, type: 'bandpass', at: 0.08, attack: 0.1 }); // crowd ooh
  },
  tackle() {
    noise(0.3, { vol: 0.5, freq: 700 });
    tone(160, 0.3, { type: 'sawtooth', vol: 0.25, to: 35 });
    noise(0.8, { vol: 0.12, freq: 900, type: 'bandpass', at: 0.1, attack: 0.2 }); // crowd groan
  },
  caught() {
    tone(220, 0.25, { type: 'square', vol: 0.15, to: 80 });
    noise(0.25, { vol: 0.4, freq: 600, at: 0.05 });
  },
  touchdown() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, { at: i * 0.08, vol: 0.12 }));
    noise(1.4, { vol: 0.22, freq: 1200, type: 'bandpass', attack: 0.25 }); // crowd roar
  },
  newBest() { [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.1, { at: i * 0.07, vol: 0.1, type: 'triangle' })); },
  whistle() { tone(2300, 0.25, { type: 'sine', vol: 0.12, to: 2100 }); },
  /** Pursuer footsteps: louder as distance shrinks (0..1 = far..close). */
  pursuer(closeness: number) {
    noise(0.06, { vol: 0.05 + closeness * 0.35, freq: 400 + closeness * 400 });
  },
};
