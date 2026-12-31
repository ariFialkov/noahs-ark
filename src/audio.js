// Noah's Ark — fully synthesised audio (Web Audio API, no assets).
//
// Public surface: `audio` (see bottom of file). Every method is a safe no-op
// until init() has been called from a user gesture, and stays a no-op if the
// Web Audio API is unavailable. State set before init() (beds, music mode,
// mute) is remembered and applied once the graph exists.

const MUTE_KEY = 'ark.muted';
const R = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const pick = (arr) => arr[(Math.random() * arr.length) | 0];
const clamp01 = (x) => (x > 1 ? 1 : x > 0 ? +x || 0 : 0);
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

// ───────────────────────────── engine construction ─────────────────────────────

function makeNoise(ctx, kind, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const fade = Math.floor(sr * 0.25);
  const buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(n + fade);
    if (kind === 'white') {
      for (let i = 0; i < raw.length; i++) raw[i] = Math.random() * 2 - 1;
    } else if (kind === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < raw.length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    } else {
      let last = 0;
      for (let i = 0; i < raw.length; i++) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
        raw[i] = last * 3.5;
      }
    }
    // Cross-fade the tail into the head so the loop point is seamless.
    const d = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = raw[i];
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      d[i] = raw[i] * k + raw[n + i] * (1 - k);
    }
  }
  return buf;
}

function makeImpulse(ctx, seconds) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * seconds);
  const buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      // Exponential decay, progressively darker tail, short pre-delay ramp.
      const a = 0.55 - 0.47 * t; // one-pole coefficient: bright → dark
      lp += a * ((Math.random() * 2 - 1) - lp);
      const pre = Math.min(1, i / (sr * 0.004));
      d[i] = lp * pre * Math.pow(1 - t, 2.2) * Math.exp(-3.2 * t);
    }
  }
  return buf;
}

function softClipCurve() {
  const n = 2049;
  const c = new Float32Array(n);
  const knee = 0.6, ceil = 0.94;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const ax = Math.abs(x);
    const y = ax <= knee ? ax : knee + (ceil - knee) * Math.tanh((ax - knee) / (ceil - knee));
    c[i] = Math.sign(x) * y;
  }
  return c;
}

function gainNode(ctx, v, dest) {
  const g = ctx.createGain();
  g.gain.value = v;
  if (dest) g.connect(dest);
  return g;
}

function loopNoise(E, kind, dest, rate = 1) {
  const s = E.ctx.createBufferSource();
  s.buffer = E.noise[kind];
  s.loop = true;
  s.playbackRate.value = rate;
  s.connect(dest);
  s.start(0, Math.random() * s.buffer.duration);
  return s;
}

function biquad(ctx, type, f, q, dest) {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = Math.min(f, ctx.sampleRate * 0.45);
  if (q !== undefined) b.Q.value = q;
  if (dest) b.connect(dest);
  return b;
}

function lfo(ctx, rate, depth, param) {
  const o = ctx.createOscillator();
  o.frequency.value = rate;
  const g = gainNode(ctx, depth);
  o.connect(g);
  g.connect(param);
  o.start();
  return o;
}

function buildEngine(ctx) {
  const E = { ctx };
  E.noise = {
    white: makeNoise(ctx, 'white', 2.5),
    pink: makeNoise(ctx, 'pink', 3),
    brown: makeNoise(ctx, 'brown', 3.5),
  };

  // master: pre → compressor → soft clip (safety limiter) → master → mute → out
  E.mute = gainNode(ctx, 1, ctx.destination);
  E.master = gainNode(ctx, 0.9, E.mute);
  const shaper = ctx.createWaveShaper();
  shaper.curve = softClipCurve();
  shaper.connect(E.master);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 14;
  comp.ratio.value = 5;
  comp.attack.value = 0.004;
  comp.release.value = 0.22;
  comp.connect(shaper);
  E.pre = gainNode(ctx, 0.85, comp);

  // reverb send
  const revOut = gainNode(ctx, 0.85, E.pre);
  const conv = ctx.createConvolver();
  conv.buffer = makeImpulse(ctx, 2.6);
  conv.connect(revOut);
  E.revIn = gainNode(ctx, 1, conv);

  // buses
  E.sfx = gainNode(ctx, 0.85, E.pre);
  E.bed = gainNode(ctx, 0.8, E.pre);
  E.music = gainNode(ctx, 0.5, E.pre);
  E.duck = gainNode(ctx, 1, E.music);
  E.musicRev = gainNode(ctx, 0.22, E.revIn);
  E.duck.connect(E.musicRev);

  // ── continuous beds (all gains start at 0) ──
  const B = (E.beds = {});

  // rain: bright hiss + mid patter
  B.rainHiss = gainNode(ctx, 0, E.bed);
  B.rainLp = biquad(ctx, 'lowpass', 5000, 0.5, B.rainHiss);
  loopNoise(E, 'white', biquad(ctx, 'highpass', 1600, 0.5, B.rainLp));
  B.rainPatter = gainNode(ctx, 0, E.bed);
  loopNoise(E, 'pink', biquad(ctx, 'bandpass', 950, 0.5, B.rainPatter), 1.13);

  // wind: band-passed pink noise, gusting
  B.wind = gainNode(ctx, 0, E.bed);
  const gust = gainNode(ctx, 0.6, B.wind);
  lfo(ctx, 0.13, 0.25, gust.gain);
  lfo(ctx, 0.31, 0.14, gust.gain);
  const windBp = biquad(ctx, 'bandpass', 520, 1.4, gust);
  lfo(ctx, 0.09, 190, windBp.frequency);
  lfo(ctx, 0.23, 90, windBp.frequency);
  loopNoise(E, 'pink', windBp, 0.9);
  B.whistle = gainNode(ctx, 0, E.bed);
  const whBp = biquad(ctx, 'bandpass', 1150, 9, B.whistle);
  lfo(ctx, 0.17, 260, whBp.frequency);
  loopNoise(E, 'pink', whBp, 1.2);

  // rolling water rush
  B.water = gainNode(ctx, 0, E.bed);
  const roll = gainNode(ctx, 0.7, B.water);
  lfo(ctx, 0.19, 0.2, roll.gain);
  lfo(ctx, 0.43, 0.1, roll.gain);
  loopNoise(E, 'brown', biquad(ctx, 'lowpass', 520, 0.4, roll));
  loopNoise(E, 'pink', biquad(ctx, 'bandpass', 1400, 0.4, gainNode(ctx, 0.12, roll)), 0.8);

  // whitewater roar (rapids / waterfall)
  B.rush = gainNode(ctx, 0, E.bed);
  loopNoise(E, 'white', biquad(ctx, 'bandpass', 1300, 0.35, gainNode(ctx, 0.5, B.rush)), 0.85);
  loopNoise(E, 'brown', biquad(ctx, 'lowpass', 260, 0.5, gainNode(ctx, 1.1, B.rush)), 1.1);

  // calm: lapping water + warm major pad (birds are scheduled as one-shots)
  B.lap = gainNode(ctx, 0, E.bed);
  const lapMod = gainNode(ctx, 0.5, B.lap);
  lfo(ctx, 0.27, 0.36, lapMod.gain);
  lfo(ctx, 0.11, 0.12, lapMod.gain);
  loopNoise(E, 'pink', biquad(ctx, 'lowpass', 750, 0.6, lapMod), 0.7);
  B.pad = gainNode(ctx, 0, E.bed);
  const padRev = gainNode(ctx, 0.5, E.revIn);
  B.pad.connect(padRev);
  const padLp = biquad(ctx, 'lowpass', 900, 0.3, B.pad);
  const padTrem = gainNode(ctx, 0.8, padLp);
  lfo(ctx, 0.08, 0.2, padTrem.gain);
  for (const [m, det, lvl] of [[48, -4, 0.3], [55, 3, 0.26], [64, -3, 0.2], [67, 5, 0.14], [74, 0, 0.08]]) {
    const o = ctx.createOscillator();
    o.type = m < 60 ? 'triangle' : 'sine';
    o.frequency.value = mtof(m);
    o.detune.value = det;
    o.connect(gainNode(ctx, lvl, padTrem));
    o.start();
  }
  B.birdBus = gainNode(ctx, 1, E.bed);
  const birdRev = gainNode(ctx, 0.35, E.revIn);
  B.birdBus.connect(birdRev);

  // ── music mode buses ──
  E.modes = {};
  for (const name of Object.keys(SEQ)) {
    E.modes[name] = { bus: gainNode(ctx, 0, E.duck), step: 0, next: 0, on: false, until: 0 };
  }
  return E;
}

// bed levels from the three smoothed controls
function applyBeds(E, v, immediate) {
  const t = E.ctx.currentTime;
  const set = (param, val, tc = 0.35) => {
    if (immediate) param.value = val;
    else param.setTargetAtTime(val, t, tc);
  };
  const s = v.storm, c = v.calm, r = v.rush;
  const B = E.beds;
  set(B.rainHiss.gain, 0.2 * Math.pow(s, 1.2));
  set(B.rainLp.frequency, 3500 + 6500 * s);
  set(B.rainPatter.gain, 0.2 * s);
  set(B.wind.gain, 0.3 * Math.pow(s, 1.4));
  set(B.whistle.gain, 0.1 * Math.pow(s, 3));
  set(B.water.gain, 0.32 * Math.pow(s, 0.8));
  set(B.rush.gain, 0.4 * Math.pow(r, 1.2));
  set(B.lap.gain, 0.2 * c, 0.6);
  set(B.pad.gain, 0.085 * c, 0.9);
}

// ───────────────────────────── voice primitives ─────────────────────────────
// A voice context V = { E, ctx, t, p, out, n, end? }. Helpers connect
// source → [formants] → [filter] → envelope → [tremolo] → [pan] → V.out and tear
// everything down when the source ends.

function finish(V, src, o, t0, stopAt, extras, fScale) {
  const c = V.ctx;
  const nodes = [];
  let head = src;
  if (o.fm) {
    const sum = c.createGain();
    for (const [f, q, g] of o.fm) {
      const bp = biquad(c, 'bandpass', f, q);
      const bg = gainNode(c, g, sum);
      src.connect(bp);
      bp.connect(bg);
      extras.push(bp, bg);
    }
    head = sum;
    extras.push(sum);
  }
  const ftype = o.lp ? 'lowpass' : o.hp ? 'highpass' : o.bp ? 'bandpass' : null;
  if (ftype) {
    const max = c.sampleRate * 0.45;
    const fq = (f) => Math.max(20, Math.min(max, f * fScale));
    const fl = c.createBiquadFilter();
    fl.type = ftype;
    fl.Q.value = o.q !== undefined ? o.q : 0.7;
    fl.frequency.setValueAtTime(fq(o.lp || o.hp || o.bp), t0);
    if (o.c2) fl.frequency.exponentialRampToValueAtTime(fq(o.c2), t0 + (o.ct || o.dur));
    if (o.cpts) for (const [dt, f] of o.cpts) fl.frequency.exponentialRampToValueAtTime(fq(f), t0 + dt);
    nodes.push(fl);
  }
  // envelope
  const g = Math.max(1e-5, o.g !== undefined ? o.g : 0.2);
  const a = Math.min(o.a !== undefined ? o.a : 0.005, o.dur * 0.9);
  const env = c.createGain();
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(g, t0 + a);
  if (o.hold) {
    const r = Math.min(o.r !== undefined ? o.r : 0.06, o.dur - a);
    env.gain.setValueAtTime(g, t0 + o.dur - r);
    env.gain.linearRampToValueAtTime(0, t0 + o.dur);
  } else {
    env.gain.exponentialRampToValueAtTime(g * 0.001, t0 + o.dur);
    env.gain.linearRampToValueAtTime(0, t0 + o.dur + 0.02);
  }
  nodes.push(env);
  if (o.trem) {
    const tg = gainNode(c, 1 - o.trem[1] / 2);
    const tl = c.createOscillator();
    tl.type = o.trem[2] || 'sine';
    tl.frequency.value = o.trem[0];
    const td = gainNode(c, o.trem[1] / 2, tg.gain);
    tl.connect(td);
    tl.start(t0);
    tl.stop(stopAt);
    nodes.push(tg);
    extras.push(tl, td);
  }
  if (o.pan && c.createStereoPanner) {
    const pn = c.createStereoPanner();
    pn.pan.value = o.pan;
    nodes.push(pn);
  }
  let prev = head;
  for (const n of nodes) {
    prev.connect(n);
    prev = n;
  }
  prev.connect(V.out);
  V.n++;
  src.onended = () => {
    try {
      src.disconnect();
      for (const n of nodes) n.disconnect();
      for (const n of extras) n.disconnect();
    } catch (e) { /* ignore */ }
    if (--V.n === 0 && V.end) V.end();
  };
  src.start(t0, o._offset || 0);
  src.stop(stopAt);
}

// o: { type, f, f2, ft, fpts:[[dt,f]], det, vib:[rate,cents,delay], at, dur, g, a,
//      hold, r, lp|hp|bp, c2, ct, cpts, q, fm:[[f,q,g]], trem:[rate,depth], pan }
function tone(V, o) {
  const c = V.ctx, p = V.p;
  const t0 = V.t + (o.at || 0);
  const stopAt = t0 + o.dur + 0.04;
  const s = c.createOscillator();
  s.type = o.type || 'sine';
  s.frequency.setValueAtTime(o.f * p, t0);
  if (o.f2) s.frequency.exponentialRampToValueAtTime(o.f2 * p, t0 + (o.ft || o.dur));
  if (o.fpts) for (const [dt, f] of o.fpts) s.frequency.exponentialRampToValueAtTime(f * p, t0 + dt);
  if (o.det) s.detune.setValueAtTime(o.det, t0);
  const extras = [];
  if (o.vib) {
    const l = c.createOscillator();
    l.frequency.value = o.vib[0];
    const lg = c.createGain();
    const vd = o.vib[2] || 0;
    lg.gain.setValueAtTime(vd ? 0 : o.vib[1], t0);
    if (vd) lg.gain.linearRampToValueAtTime(o.vib[1], t0 + vd);
    l.connect(lg);
    lg.connect(s.detune);
    l.start(t0);
    l.stop(stopAt);
    extras.push(l, lg);
  }
  finish(V, s, o, t0, stopAt, extras, 1);
}

// o: { buf:'white'|'pink'|'brown', rate, rate2, at, dur, g, a, hold, r, lp|hp|bp, c2, cpts, q, trem, pan }
function noise(V, o) {
  const c = V.ctx;
  const t0 = V.t + (o.at || 0);
  const stopAt = t0 + o.dur + 0.04;
  const s = c.createBufferSource();
  s.buffer = V.E.noise[o.buf || 'white'];
  s.loop = true;
  const rate = (o.rate || 1) * (0.5 + 0.5 * V.p);
  s.playbackRate.setValueAtTime(rate, t0);
  if (o.rate2) s.playbackRate.exponentialRampToValueAtTime(o.rate2 * (0.5 + 0.5 * V.p), t0 + o.dur);
  o._offset = Math.random() * (s.buffer.duration - 0.1);
  finish(V, s, o, t0, stopAt, [], V.p);
}

// scattered short noise grains (debris, crackle, tearing)
function grains(V, count, t0, t1, o) {
  for (let i = 0; i < count; i++) {
    const k = Math.pow(Math.random(), o.skew || 1);
    noise(V, {
      buf: o.buf || 'white',
      at: t0 + (t1 - t0) * k,
      dur: R(o.d0 || 0.02, o.d1 || 0.06),
      g: R(o.g0, o.g1) * (o.fade ? 1 - 0.7 * k : 1),
      bp: R(o.f0, o.f1),
      q: o.q || 2,
      a: 0.002,
      pan: R(-0.6, 0.6),
    });
  }
}

function creak(V, at, dur, f0, f1, g = 0.25) {
  g *= 2.6;
  const mid = R(0.3, 0.6) * dur;
  tone(V, { type: 'sawtooth', f: f0, fpts: [[mid, (f0 + f1) / 2 * R(0.85, 1.2)], [dur, f1]], at, dur, g, hold: true, a: 0.05, r: dur * 0.3, bp: R(900, 1300), c2: R(1300, 1900), q: 7 });
  tone(V, { type: 'square', f: f0 * 1.007, fpts: [[mid, f1 * 1.1], [dur, f1 * 0.98]], at, dur, g: g * 0.35, hold: true, a: 0.05, r: dur * 0.3, bp: R(2200, 2800), q: 9 });
}

// instrument-ish voices shared by fanfares and music
function brass(V, m, at, dur, g = 0.08, bright = 1) {
  const f = mtof(m);
  for (const det of [-7, 7]) {
    tone(V, { type: 'sawtooth', f: f * 0.985, fpts: [[0.05, f]], det, at, dur, g: g * 0.5, hold: true, a: 0.03, r: Math.min(0.12, dur * 0.4), lp: 500 * bright, cpts: [[0.07, 2600 * bright], [dur, 1300 * bright]], q: 1 });
  }
}

function bell(V, m, at, dur = 1.2, g = 0.06, pan = 0) {
  const f = mtof(m);
  tone(V, { f, at, dur, g, a: 0.003, pan });
  tone(V, { f: f * 2, at, dur: dur * 0.6, g: g * 0.3, a: 0.003, pan });
  tone(V, { f: f * 3.01, at, dur: dur * 0.3, g: g * 0.12, a: 0.002, pan });
}

function pluck(V, m, at, dur = 0.35, g = 0.07, pan = 0) {
  const f = mtof(m);
  tone(V, { type: 'triangle', f, at, dur, g, a: 0.004, lp: 3200, c2: 700, ct: dur * 0.6, q: 1.2, pan });
  tone(V, { type: 'sawtooth', f, at, dur: dur * 0.5, g: g * 0.25, a: 0.004, lp: 2400, c2: 500, q: 0.8, pan });
}

function padNote(V, m, at, dur, g = 0.03, cutoff = 1100, type = 'sawtooth') {
  const f = mtof(m);
  const a = Math.min(0.6, dur * 0.3);
  tone(V, { type, f, det: -6, at, dur, g: g * 0.5, hold: true, a, r: dur * 0.35, lp: cutoff, q: 0.5, pan: -0.3 });
  tone(V, { type, f, det: 7, at, dur, g: g * 0.5, hold: true, a, r: dur * 0.35, lp: cutoff, q: 0.5, pan: 0.3 });
}

function thump(V, at, f0, f1, dur, g) {
  tone(V, { f: f0, f2: f1, ft: dur * 0.5, at, dur, g, a: 0.003 });
}

function taiko(V, at, vel, high) {
  const f = high ? 170 : 105;
  tone(V, { f: f * 1.5, f2: f * 0.55, ft: 0.12, at, dur: high ? 0.22 : 0.38, g: 0.5 * vel, a: 0.002 });
  tone(V, { type: 'triangle', f: f * 2.2, f2: f, ft: 0.05, at, dur: 0.09, g: 0.16 * vel, a: 0.001 });
  noise(V, { buf: 'pink', at, dur: 0.1, g: 0.3 * vel, lp: high ? 1400 : 700, c2: 200, a: 0.001 });
}

function chirp(V, at = 0) {
  const base = R(2400, 4200);
  const n = 2 + ((Math.random() * 4) | 0);
  const pan = R(-0.8, 0.8);
  const g = R(0.02, 0.045);
  const up = Math.random() < 0.6;
  let t = at;
  for (let i = 0; i < n; i++) {
    const d = R(0.05, 0.11);
    const f = base * R(0.9, 1.15);
    tone(V, { f: up ? f : f * 1.3, f2: up ? f * 1.35 : f, at: t, dur: d, g, hold: true, a: 0.012, r: d * 0.5, pan });
    t += d + R(0.02, 0.09);
  }
}

// ───────────────────────────── one-shot definitions ─────────────────────────────
// name: [reverbSend, fn(V)]

function fanfareShimmer(V, t0, t1, count, g = 0.03) {
  const scale = [84, 86, 88, 91, 93, 96, 98, 100, 103];
  for (let i = 0; i < count; i++) bell(V, pick(scale), R(t0, t1), R(0.5, 1.1), g * R(0.6, 1), R(-0.8, 0.8));
}

const SFX = {
  // ── UI ──
  click: [0.04, (V) => {
    tone(V, { f: 1500, f2: 950, dur: 0.05, g: 0.16, a: 0.002 });
    noise(V, { dur: 0.02, g: 0.04, hp: 3500, a: 0.001 });
  }],
  add: [0.12, (V) => {
    tone(V, { f: 430, f2: 900, ft: 0.08, dur: 0.14, g: 0.2, a: 0.004 });
    tone(V, { type: 'triangle', f: 860, f2: 1800, ft: 0.08, dur: 0.1, g: 0.05, a: 0.004 });
  }],
  remove: [0.1, (V) => {
    tone(V, { f: 720, f2: 300, ft: 0.1, dur: 0.15, g: 0.18, a: 0.004 });
    tone(V, { type: 'triangle', f: 1440, f2: 600, ft: 0.1, dur: 0.09, g: 0.04, a: 0.004 });
  }],
  deny: [0.08, (V) => {
    for (const at of [0, 0.12]) {
      tone(V, { type: 'triangle', f: 208, at, dur: 0.15, g: 0.16, a: 0.008, lp: 1000 });
      tone(V, { type: 'triangle', f: 196, at, dur: 0.15, g: 0.16, a: 0.008, lp: 1000 });
    }
  }],
  start: [0.4, (V) => {
    noise(V, { buf: 'pink', dur: 1.3, g: 0.3, hold: true, a: 0.7, r: 0.55, bp: 300, c2: 2600, q: 1 });
    noise(V, { dur: 1.2, g: 0.05, hold: true, a: 0.8, r: 0.35, hp: 4000 });
    thump(V, 0, 90, 40, 0.5, 0.35);
    for (const m of [38, 50, 57, 62]) {
      const f = mtof(m);
      tone(V, { type: 'sawtooth', f, det: R(-6, 6), at: 0.15, dur: 1.7, g: 0.075, hold: true, a: 0.55, r: 0.7, lp: 380, cpts: [[0.7, 1500], [1.7, 600]], q: 0.8, vib: [5, 12, 0.6] });
    }
    bell(V, 86, 0.75, 1.2, 0.035);
  }],

  // ── story / intro ──
  pageTurn: [0.15, (V) => {
    noise(V, { dur: 0.34, g: 0.22, hold: true, a: 0.13, r: 0.18, bp: 1700, c2: 4600, q: 0.8 });
    noise(V, { at: 0.24, dur: 0.07, g: 0.07, hp: 5000, a: 0.004 });
    noise(V, { buf: 'pink', dur: 0.3, g: 0.06, hold: true, a: 0.1, r: 0.15, bp: 500, q: 1 });
  }],
  rip: [0.25, (V) => {
    thump(V, 0, 130, 55, 0.2, 0.3);
    noise(V, { dur: 0.62, g: 0.24, hold: true, a: 0.02, r: 0.12, bp: 2200, c2: 5200, q: 0.6, trem: [47, 0.7, 'sawtooth'] });
    noise(V, { dur: 0.6, g: 0.1, hold: true, a: 0.02, r: 0.1, hp: 6000 });
    grains(V, 34, 0, 0.58, { f0: 1800, f1: 6500, g0: 0.1, g1: 0.32, d0: 0.012, d1: 0.045, q: 1.5 });
    noise(V, { at: 0.56, dur: 0.12, g: 0.25, bp: 3000, q: 0.7, a: 0.003 });
  }],
  doorSlam: [0.65, (V) => {
    thump(V, 0, 100, 36, 0.8, 0.65);
    tone(V, { type: 'triangle', f: 170, f2: 60, dur: 0.28, g: 0.3, a: 0.002 });
    noise(V, { buf: 'pink', dur: 0.4, g: 0.5, lp: 1100, c2: 140, a: 0.002 });
    noise(V, { dur: 0.025, g: 0.2, bp: 2600, q: 1, a: 0.001 });
    noise(V, { buf: 'pink', at: 0.09, dur: 0.14, g: 0.12, bp: 420, q: 3, a: 0.004 });
    noise(V, { buf: 'pink', at: 0.17, dur: 0.1, g: 0.07, bp: 380, q: 3, a: 0.004 });
  }],
  hatch: [0.3, (V) => {
    creak(V, 0, 0.5, 52, 96, 0.22);
    thump(V, 0.5, 150, 65, 0.22, 0.3);
    noise(V, { buf: 'pink', at: 0.5, dur: 0.12, g: 0.22, lp: 1400, c2: 300, a: 0.002 });
    noise(V, { buf: 'pink', at: 0.5, dur: 0.6, g: 0.08, hold: true, a: 0.2, r: 0.35, bp: 600, c2: 1900, q: 0.8 });
  }],

  // ── weather ──
  thunder: [0.5, (V) => {
    const len = R(2.2, 4);
    noise(V, { dur: 0.14, g: 0.5, hp: 1700, a: 0.001 });
    noise(V, { buf: 'pink', dur: 0.3, g: 0.5, bp: 900, c2: 300, q: 0.5, a: 0.001 });
    grains(V, 4 + ((Math.random() * 5) | 0), 0.03, 0.4, { f0: 900, f1: 4200, g0: 0.12, g1: 0.35, d0: 0.02, d1: 0.07, q: 1 });
    noise(V, { buf: 'brown', at: 0.02, dur: len, g: 0.95, lp: 260, c2: 60, a: 0.03 });
    tone(V, { f: 58, f2: 30, at: 0.02, dur: len * 0.6, g: 0.4, a: 0.02, vib: [9, 60] });
    const rolls = 4 + ((Math.random() * 3) | 0);
    for (let i = 0; i < rolls; i++) {
      const at = 0.25 + (len - 1.2) * (i / rolls) + R(0.25);
      const d = R(0.6, 1.3);
      noise(V, { buf: 'brown', at, dur: d, g: R(0.3, 0.6) * (1 - 0.5 * i / rolls), hold: true, a: d * 0.3, r: d * 0.6, lp: R(90, 260), q: 0.6, pan: R(-0.5, 0.5) });
    }
  }],
  thunderFar: [0.75, (V) => {
    const len = R(2.8, 4);
    noise(V, { buf: 'brown', dur: len, g: 0.42, hold: true, a: 0.5, r: len * 0.6, lp: 170, c2: 70, q: 0.5 });
    for (let i = 0; i < 4; i++) {
      const d = R(0.7, 1.3);
      noise(V, { buf: 'brown', at: R(0.1, len - 1.4), dur: d, g: R(0.14, 0.3), hold: true, a: d * 0.35, r: d * 0.6, lp: R(80, 200), pan: R(-0.6, 0.6) });
    }
    tone(V, { f: 48, f2: 34, dur: len * 0.7, g: 0.14, hold: true, a: 0.4, r: 1, vib: [7, 50] });
  }],

  // ── action ──
  splash: [0.2, (V) => {
    thump(V, 0, 190, 70, 0.16, 0.3);
    noise(V, { buf: 'pink', dur: 0.5, g: 0.6, bp: 1300, c2: 450, q: 0.7, a: 0.008 });
    noise(V, { dur: 0.7, g: 0.12, hold: true, a: 0.05, r: 0.6, hp: 3500 });
    grains(V, 6, 0.08, 0.5, { f0: 1500, f1: 4000, g0: 0.02, g1: 0.06, q: 3 });
  }],
  bigSplash: [0.4, (V) => {
    thump(V, 0, 95, 34, 0.7, 0.65);
    noise(V, { buf: 'brown', dur: 1.0, g: 0.8, lp: 900, c2: 180, a: 0.006 });
    noise(V, { buf: 'pink', dur: 1.4, g: 0.36, hold: true, a: 0.06, r: 1.2, bp: 1500, c2: 600, q: 0.6 });
    noise(V, { dur: 1.9, g: 0.1, hold: true, a: 0.25, r: 1.5, hp: 3800 });
    grains(V, 14, 0.2, 1.5, { f0: 1200, f1: 4500, g0: 0.02, g1: 0.07, q: 3, fade: true });
  }],
  smash: [0.3, (V) => {
    tone(V, { type: 'triangle', f: 160, f2: 48, dur: 0.28, g: 0.42, a: 0.002 });
    noise(V, { buf: 'pink', dur: 0.32, g: 0.5, lp: 3200, c2: 350, a: 0.002 });
    grains(V, 7, 0, 0.3, { buf: 'pink', f0: 500, f1: 2400, g0: 0.15, g1: 0.35, d0: 0.02, d1: 0.06, q: 3.5 });
    const base = R(380, 560);
    for (const r of [1, 1.56, 2.31, 3.17]) tone(V, { type: 'triangle', f: base * r, dur: R(0.3, 0.55), g: 0.045, a: 0.002, pan: R(-0.4, 0.4) });
    grains(V, 9, 0.25, 0.95, { f0: 1800, f1: 5200, g0: 0.03, g1: 0.1, d0: 0.01, d1: 0.04, q: 4, fade: true });
  }],
  bigSmash: [0.5, (V) => {
    thump(V, 0, 78, 27, 1.1, 0.75);
    tone(V, { type: 'triangle', f: 150, f2: 40, dur: 0.4, g: 0.4, a: 0.002 });
    noise(V, { buf: 'pink', dur: 0.9, g: 0.6, lp: 2800, c2: 140, a: 0.002 });
    grains(V, 10, 0, 0.5, { buf: 'pink', f0: 400, f1: 2200, g0: 0.15, g1: 0.35, d0: 0.03, d1: 0.08, q: 3 });
    // metallic groan
    tone(V, { type: 'sawtooth', f: 74, fpts: [[0.7, 62], [1.9, 44]], at: 0.15, dur: 1.9, g: 0.5, hold: true, a: 0.25, r: 0.9, bp: 420, c2: 260, q: 6, vib: [6, 40] });
    tone(V, { type: 'sawtooth', f: 111, fpts: [[0.7, 96], [1.9, 67]], at: 0.15, dur: 1.9, g: 0.25, hold: true, a: 0.3, r: 0.9, bp: 980, c2: 620, q: 9 });
    for (const [f, d] of [[311, 1.6], [487, 1.3], [733, 1.0], [1190, 0.7]]) tone(V, { f: f * R(0.97, 1.03), f2: f * 0.93, dur: d, g: 0.05, a: 0.003, pan: R(-0.5, 0.5) });
    // cable twangs
    for (const at of [0.08, 0.36, 0.74]) {
      const f = R(700, 1100);
      tone(V, { type: 'sawtooth', f: f * 1.6, f2: f * 0.45, ft: 0.3, at, dur: 0.42, g: 0.13, a: 0.002, bp: 1500, c2: 700, q: 4, pan: R(-0.6, 0.6) });
      tone(V, { f: f * 0.5, f2: f * 0.2, ft: 0.3, at, dur: 0.35, g: 0.07, a: 0.002 });
    }
    grains(V, 20, 0.4, 2.3, { f0: 1200, f1: 5000, g0: 0.03, g1: 0.1, d0: 0.01, d1: 0.05, q: 4, fade: true });
    noise(V, { buf: 'pink', at: 0.9, dur: 1.5, g: 0.16, hold: true, a: 0.3, r: 1.1, bp: 1200, c2: 500, q: 0.6 });
  }],
  creak: [0.2, (V) => {
    const d = R(0.45, 0.8);
    const up = Math.random() < 0.5;
    creak(V, 0, d, up ? R(45, 60) : R(80, 100), up ? R(80, 105) : R(45, 60), 0.22);
  }],
  whoosh: [0.15, (V) => {
    noise(V, { buf: 'pink', dur: 0.55, g: 0.6, hold: true, a: 0.24, r: 0.28, bp: 400, cpts: [[0.26, 2800], [0.55, 500]], q: 1.3 });
    noise(V, { dur: 0.5, g: 0.09, hold: true, a: 0.24, r: 0.24, hp: 4500 });
  }],
  boing: [0.12, (V) => {
    tone(V, { type: 'triangle', f: 150, f2: 520, dur: 0.5, g: 0.22, a: 0.004, vib: [27, 340] });
    tone(V, { f: 300, f2: 1040, dur: 0.4, g: 0.06, a: 0.004, vib: [27, 340] });
    tone(V, { f: 110, f2: 60, dur: 0.08, g: 0.2, a: 0.002 });
  }],
  fall: [0.25, (V) => {
    tone(V, { f: 1350, f2: 340, dur: 0.82, g: 0.07, hold: true, a: 0.05, r: 0.35, vib: [7, 28] });
    tone(V, { type: 'triangle', f: 2700, f2: 680, dur: 0.8, g: 0.012, hold: true, a: 0.05, r: 0.4 });
  }],
  wave: [0.3, (V) => {
    noise(V, { buf: 'brown', dur: 2.6, g: 0.75, hold: true, a: 1.5, r: 1.0, lp: 260, cpts: [[1.5, 950], [2.6, 220]], q: 0.5 });
    noise(V, { buf: 'pink', dur: 2.6, g: 0.3, hold: true, a: 1.55, r: 0.95, bp: 600, cpts: [[1.6, 1900], [2.6, 500]], q: 0.6 });
    noise(V, { dur: 2.5, g: 0.07, hold: true, a: 1.7, r: 0.7, hp: 3200 });
  }],
  rumble: [0.45, (V) => {
    noise(V, { buf: 'brown', dur: 3.1, g: 0.85, hold: true, a: 0.6, r: 1.4, lp: 200, cpts: [[1.2, 420], [3.1, 110]], q: 0.5 });
    tone(V, { f: 44, f2: 33, dur: 3, g: 0.3, hold: true, a: 0.5, r: 1.3, vib: [11, 80] });
    grains(V, 34, 0.15, 2.7, { buf: 'pink', f0: 180, f1: 1600, g0: 0.08, g1: 0.28, d0: 0.05, d1: 0.2, q: 2 });
    grains(V, 14, 0.5, 2.9, { f0: 1500, f1: 4500, g0: 0.02, g1: 0.07, d0: 0.01, d1: 0.05, q: 4 });
    for (let i = 0; i < 5; i++) thump(V, R(0.2, 2.3), R(70, 100), R(30, 40), R(0.3, 0.5), R(0.2, 0.38));
    noise(V, { buf: 'pink', at: 1.2, dur: 1.9, g: 0.12, hold: true, a: 0.5, r: 1.3, bp: 900, c2: 400, q: 0.5 });
  }],
  landThud: [0.3, (V) => {
    thump(V, 0, 115, 40, 0.5, 0.6);
    tone(V, { type: 'triangle', f: 210, f2: 80, dur: 0.16, g: 0.25, a: 0.002 });
    noise(V, { buf: 'pink', dur: 0.22, g: 0.4, lp: 900, c2: 200, a: 0.002 });
    noise(V, { buf: 'pink', at: 0.12, dur: 0.95, g: 0.3, hold: true, a: 0.1, r: 0.65, bp: 520, c2: 240, q: 2, trem: [31, 0.6, 'sawtooth'] });
    creak(V, 0.15, 0.75, 62, 40, 0.14);
    grains(V, 8, 0.15, 0.9, { f0: 900, f1: 3000, g0: 0.02, g1: 0.07, q: 3, fade: true });
  }],
  slowmoIn: [0.35, (V) => {
    noise(V, { buf: 'pink', dur: 0.95, g: 0.36, hold: true, a: 0.04, r: 0.6, bp: 2600, c2: 180, q: 2 });
    tone(V, { type: 'sawtooth', f: 440, f2: 52, dur: 0.95, g: 0.1, hold: true, a: 0.03, r: 0.5, lp: 1400, c2: 180 });
    tone(V, { f: 130, f2: 38, dur: 1.0, g: 0.28, a: 0.02 });
  }],
  slowmoOut: [0.25, (V) => {
    noise(V, { buf: 'pink', dur: 0.6, g: 0.34, hold: true, a: 0.45, r: 0.12, bp: 200, c2: 3200, q: 2 });
    tone(V, { type: 'sawtooth', f: 60, f2: 520, dur: 0.56, g: 0.08, hold: true, a: 0.42, r: 0.1, lp: 300, c2: 2600 });
    tone(V, { f: 1040, at: 0.52, dur: 0.25, g: 0.04, a: 0.004 });
  }],

  // ── animals ──
  sheep: [0.12, (V) => {
    const f = R(320, 360);
    tone(V, { type: 'sawtooth', f, fpts: [[0.08, f * 1.07], [0.6, f * 0.88]], dur: 0.6, g: 0.5, hold: true, a: 0.04, r: 0.18, vib: [10.5, 75], trem: [10.5, 0.55], fm: [[780, 4, 1], [1250, 5, 0.8], [2700, 6, 0.35]] });
  }],
  penguin: [0.12, (V) => {
    for (const [at, f, d] of [[0, 540, 0.15], [0.19, 470, 0.2]]) {
      tone(V, { type: 'square', f: f * 1.12, f2: f, ft: d, at, dur: d, g: 0.36, hold: true, a: 0.012, r: 0.06, vib: [34, 140], fm: [[1450, 3.5, 1], [2900, 4, 0.5]] });
      noise(V, { at, dur: d, g: 0.035, hold: true, a: 0.01, r: 0.05, bp: 2200, q: 2 });
    }
  }],
  cow: [0.15, (V) => {
    const f = R(98, 116);
    tone(V, { type: 'sawtooth', f, fpts: [[0.18, f * 1.38], [0.5, f * 1.3], [0.8, f * 0.93]], dur: 0.8, g: 0.75, hold: true, a: 0.1, r: 0.28, lp: 450, cpts: [[0.22, 1500], [0.8, 600]], q: 1, fm: [[310, 3.5, 1], [820, 4.5, 0.65], [2300, 6, 0.15]], vib: [5.5, 18, 0.3] });
  }],
  monkey: [0.12, (V) => {
    const k = R(0.92, 1.1);
    for (const [at, f0, f1, d, g] of [[0, 480, 760, 0.1, 0.32], [0.14, 540, 830, 0.1, 0.34], [0.28, 720, 1150, 0.22, 0.4]]) {
      tone(V, { type: 'sawtooth', f: f0 * k, fpts: [[d * 0.55, f1 * k], [d, f1 * k * 0.82]], at, dur: d, g, hold: true, a: 0.01, r: d * 0.45, fm: at > 0.2 ? [[1100, 3, 1], [1900, 4, 0.6]] : [[620, 3, 1], [1400, 4, 0.4]] });
    }
  }],
  panda: [0.15, (V) => {
    const f = R(600, 680);
    tone(V, { type: 'triangle', f, fpts: [[0.1, f * 1.32], [0.34, f * 0.86]], dur: 0.34, g: 0.15, hold: true, a: 0.03, r: 0.14, vib: [15, 45] });
    tone(V, { f: f * 2, fpts: [[0.1, f * 2.64], [0.34, f * 1.72]], dur: 0.3, g: 0.03, hold: true, a: 0.03, r: 0.14 });
    tone(V, { type: 'triangle', f: f * 1.1, f2: f * 0.9, at: 0.38, dur: 0.14, g: 0.08, hold: true, a: 0.02, r: 0.08, vib: [15, 45] });
  }],
  lion: [0.25, (V) => {
    tone(V, { type: 'sawtooth', f: 82, fpts: [[0.18, 118], [0.85, 58]], dur: 0.85, g: 0.6, hold: true, a: 0.09, r: 0.4, vib: [23, 150], trem: [26, 0.6, 'sawtooth'], fm: [[430, 2.2, 1], [1050, 3, 0.5], [2300, 4, 0.12]] });
    noise(V, { buf: 'pink', dur: 0.85, g: 0.3, hold: true, a: 0.1, r: 0.45, lp: 700, cpts: [[0.2, 1500], [0.85, 380]], q: 1.2, trem: [26, 0.75, 'sawtooth'] });
    tone(V, { f: 60, f2: 44, dur: 0.8, g: 0.16, hold: true, a: 0.1, r: 0.4 });
  }],
  giraffe: [0.12, (V) => {
    tone(V, { type: 'triangle', f: 175, fpts: [[0.15, 240], [0.4, 165]], dur: 0.4, g: 0.28, hold: true, a: 0.04, r: 0.12, vib: [6.5, 70], lp: 700 });
    tone(V, { type: 'sawtooth', f: 176, fpts: [[0.15, 241], [0.4, 166]], dur: 0.4, g: 0.25, hold: true, a: 0.04, r: 0.12, fm: [[380, 5, 1], [900, 6, 0.3]] });
    noise(V, { buf: 'pink', at: 0.42, dur: 0.17, g: 0.3, hold: true, a: 0.015, r: 0.08, bp: 850, q: 2, trem: [42, 0.9, 'square'] });
  }],
  elephant: [0.25, (V) => {
    const f = R(350, 400);
    for (const det of [-9, 8]) {
      tone(V, { type: 'sawtooth', f, fpts: [[0.14, f * 1.95], [0.5, f * 2.1], [0.78, f * 1.7]], det, dur: 0.78, g: 0.085, hold: true, a: 0.05, r: 0.16, lp: 900, cpts: [[0.15, 3400], [0.78, 1800]], q: 2.5, vib: [9, 55, 0.25], trem: [47, 0.35] });
    }
    noise(V, { dur: 0.6, g: 0.025, hold: true, a: 0.06, r: 0.3, bp: 2400, q: 1.5 });
  }],

  // ── money ──
  tick: [0, (V) => {
    tone(V, { f: 2100, dur: 0.035, g: 0.05, a: 0.002 });
    tone(V, { type: 'triangle', f: 3150, dur: 0.02, g: 0.02, a: 0.001 });
  }],
  coin: [0.2, (V) => {
    for (const [at, m, d] of [[0, 88, 0.09], [0.075, 95, 0.4]]) {
      tone(V, { f: mtof(m), at, dur: d, g: 0.11, a: 0.003 });
      tone(V, { type: 'square', f: mtof(m), at, dur: d * 0.7, g: 0.018, a: 0.003, lp: 5000 });
      tone(V, { f: mtof(m) * 2.76, at, dur: d * 0.4, g: 0.02, a: 0.002 });
    }
  }],
  bonus: [0.35, (V) => {
    [72, 76, 79, 84, 88].forEach((m, i) => {
      bell(V, m, i * 0.08, 0.4, 0.085, (i - 2) * 0.2);
      tone(V, { type: 'triangle', f: mtof(m), at: i * 0.08, dur: 0.14, g: 0.05, a: 0.004 });
    });
    noise(V, { at: 0.3, dur: 0.4, g: 0.02, hold: true, a: 0.1, r: 0.3, hp: 7000 });
  }],
  loss: [0.15, (V) => {
    tone(V, { type: 'triangle', f: 349, f2: 330, dur: 0.15, g: 0.17, a: 0.006, lp: 1500 });
    tone(V, { type: 'triangle', f: 247, f2: 220, at: 0.13, dur: 0.28, g: 0.17, a: 0.006, lp: 1300 });
    tone(V, { f: 123, f2: 110, at: 0.13, dur: 0.25, g: 0.08, a: 0.006 });
  }],
  pair: [0.5, (V) => {
    [91, 96, 100, 103].forEach((m, i) => bell(V, m, i * 0.045, 0.7, 0.05, (i - 1.5) * 0.3));
    noise(V, { dur: 0.5, g: 0.018, hold: true, a: 0.05, r: 0.4, hp: 8000 });
  }],
  winSmall: [0.35, (V) => {
    [67, 72, 76].forEach((m, i) => brass(V, m, i * 0.09, 0.09, 0.1));
    brass(V, 79, 0.27, 0.5, 0.11);
    brass(V, 72, 0.27, 0.5, 0.06);
    bell(V, 91, 0.27, 0.8, 0.04);
    fanfareShimmer(V, 0.3, 0.7, 4, 0.02);
  }],
  winBig: [0.42, (V) => {
    // da · da-da · daa · daa · DAAA
    for (const [at, d] of [[0, 0.14], [0.18, 0.1], [0.31, 0.1]]) { brass(V, 67, at, d, 0.1); brass(V, 60, at, d, 0.06); }
    brass(V, 72, 0.46, 0.3, 0.1); brass(V, 64, 0.46, 0.3, 0.06);
    brass(V, 76, 0.8, 0.28, 0.1); brass(V, 67, 0.8, 0.28, 0.06);
    for (const [m, g] of [[60, 0.07], [67, 0.07], [72, 0.08], [76, 0.08], [79, 0.1]]) brass(V, m, 1.12, 1.35, g);
    for (const at of [0.46, 1.12]) { taiko(V, at, 0.8, false); tone(V, { type: 'triangle', f: mtof(36), at, dur: 0.9, g: 0.14, a: 0.01, lp: 400 }); }
    taiko(V, 0, 0.5, true);
    noise(V, { at: 1.1, dur: 1.5, g: 0.06, hp: 5000, a: 0.01 });
    fanfareShimmer(V, 1.15, 2.1, 9, 0.028);
  }],
  winMega: [0.5, (V) => {
    for (const [at, d] of [[0, 0.14], [0.17, 0.09], [0.29, 0.09], [0.41, 0.09]]) { brass(V, 67, at, d, 0.1); brass(V, 60, at, d, 0.06); brass(V, 72, at, d, 0.05); }
    for (const [m, g] of [[60, 0.06], [64, 0.07], [72, 0.09]]) brass(V, m, 0.55, 0.5, g);
    // bVI → bVII → I lift
    for (const [m, g] of [[56, 0.06], [63, 0.07], [68, 0.07], [75, 0.09]]) brass(V, m, 1.1, 0.5, g);
    for (const [m, g] of [[58, 0.06], [65, 0.07], [70, 0.07], [77, 0.09]]) brass(V, m, 1.65, 0.5, g);
    for (const [m, g] of [[48, 0.05], [60, 0.06], [67, 0.07], [72, 0.08], [76, 0.08], [79, 0.09], [84, 0.07]]) brass(V, m, 2.2, 1.9, g, 1.15);
    for (const at of [0, 0.55, 1.1, 1.65, 2.2]) { taiko(V, at, at === 2.2 ? 1 : 0.7, false); tone(V, { type: 'triangle', f: mtof(at === 1.1 ? 32 : at === 1.65 ? 34 : 36), at, dur: at === 2.2 ? 1.6 : 0.5, g: 0.14, a: 0.01, lp: 400 }); }
    for (let i = 0; i < 6; i++) taiko(V, 1.9 + i * 0.05, 0.25 + i * 0.08, true); // roll into the final chord
    noise(V, { at: 1.6, dur: 0.6, g: 0.05, hold: true, a: 0.55, r: 0.04, hp: 5000 });
    noise(V, { at: 2.2, dur: 2.0, g: 0.08, hp: 4500, a: 0.01 });
    [84, 88, 91, 96, 100, 103].forEach((m, i) => bell(V, m, 2.25 + i * 0.07, 1.0, 0.04, (i - 2.5) * 0.25));
    fanfareShimmer(V, 2.4, 3.8, 22, 0.028);
    noise(V, { at: 2.3, dur: 1.8, g: 0.02, hold: true, a: 0.6, r: 1.1, hp: 8000 });
  }],
  lose: [0.3, (V) => {
    const notes = [[0, 58, 0.26], [0.28, 57, 0.26], [0.56, 56, 0.26], [0.84, 55, 0.5]];
    for (const [at, m, d] of notes) {
      const f = mtof(m);
      const last = d > 0.3;
      tone(V, { type: 'sawtooth', f, fpts: [[d * 0.5, f], [d, f * (last ? 0.84 : 0.97)]], at, dur: d, g: 0.2, hold: true, a: 0.035, r: last ? 0.25 : 0.07, lp: 380, cpts: [[d * 0.3, 1200], [d, 450]], q: 3, vib: last ? [5.5, 45, 0.15] : undefined });
      tone(V, { f: f / 2, f2: f / 2 * (last ? 0.84 : 0.97), at, dur: d, g: 0.06, hold: true, a: 0.03, r: 0.07 });
    }
  }],
  rainbow: [0.65, (V) => {
    const scale = [72, 74, 76, 79, 81, 84, 86, 88, 91, 93, 96, 98, 100, 103, 105, 108];
    scale.forEach((m, i) => bell(V, m, i * 0.095 + R(0.015), 0.8, 0.04, Math.sin(i * 1.3) * 0.7));
    for (const m of [60, 64, 67, 72]) tone(V, { f: mtof(m), det: R(-5, 5), dur: 2.3, g: 0.035, hold: true, a: 1.2, r: 0.9 });
    noise(V, { dur: 2.1, g: 0.014, hold: true, a: 1.3, r: 0.7, hp: 7000 });
    bell(V, 108, 1.6, 1.2, 0.035);
  }],
  dove: [0.35, (V) => {
    const f = R(450, 500);
    for (const [at, d, k] of [[0, 0.2, 1], [0.26, 0.42, 0.96]]) {
      tone(V, { f: f * k * 0.9, fpts: [[d * 0.35, f * k * 1.15], [d, f * k * 0.92]], at, dur: d, g: 0.15, hold: true, a: 0.04, r: d * 0.45, vib: [19, 28], trem: [19, 0.35], lp: 1100 });
      tone(V, { f: f * k * 1.8, fpts: [[d * 0.35, f * k * 2.3], [d, f * k * 1.84]], at, dur: d, g: 0.02, hold: true, a: 0.04, r: d * 0.45 });
    }
  }],
};

const TICK_MAX = 4;
const TICK_MIN_GAP = 0.03;

function trigger(E, name, t, volume, pitch) {
  const def = SFX[name];
  if (!def) return false;
  const c = E.ctx;
  const out = c.createGain();
  out.gain.value = Math.max(0, volume);
  out.connect(E.sfx);
  let send = null;
  if (def[0] > 0) {
    send = c.createGain();
    send.gain.value = def[0];
    out.connect(send);
    send.connect(E.revIn);
  }
  const V = {
    E, ctx: c, t, p: Math.max(0.05, pitch), out, n: 0,
    end() {
      try { out.disconnect(); if (send) send.disconnect(); } catch (e) { /* ignore */ }
    },
  };
  def[1](V);
  if (V.n === 0) V.end();
  return true;
}

// ───────────────────────────── generative music ─────────────────────────────
// Each mode: { bpm, div (steps per beat), level, step(V, s, d) } where V.t is the
// time of step s and d is the step duration.

const MENU_CH = [
  [38, 57, 62, 66], [37, 57, 61, 64], [35, 54, 59, 62], [31, 55, 59, 62],
  [38, 57, 62, 66], [30, 54, 57, 61], [31, 55, 59, 62], [33, 57, 61, 64],
];
const MENU_MEL = [
  [[0, 78, 6], [8, 76, 4], [12, 74, 4]], [[0, 73, 8], [10, 76, 6]],
  [[0, 74, 6], [8, 71, 8]], [[0, 71, 4], [4, 74, 4], [8, 79, 8]],
  [[0, 78, 6], [8, 81, 8]], [[0, 73, 6], [8, 76, 8]],
  [[0, 74, 4], [4, 76, 4], [8, 79, 6]], [[0, 76, 12]],
];
const MENU_ARP = [0, 1, 2, 3, 2, 1, 2, 1];

const STORM_CH = [
  [38, 62, 65, 69], [38, 62, 65, 69], [34, 58, 62, 65], [36, 60, 64, 67],
  [38, 62, 65, 69], [38, 62, 65, 69], [34, 58, 62, 65], [33, 61, 64, 69],
];
const STORM_DRUM = [1, 0, 0, 0.5, 0, 0, 0.7, 0, 1, 0, 0.5, 0, 0.8, 0, 0.6, 0.4];
const STORM_FILL = [1, 0, 0, 0.5, 0, 0, 0.7, 0, 1, 0, 0.5, 0.5, 0.55, 0.65, 0.8, 1];
const STORM_OST = [0, 0, 1, 0, 2, 0, 1, 2];
const STORM_HORN = [[62, 2], null, [65, 1], [64, 1], [69, 2], null, [65, 1], [64, 1]];
const STORM_HORN2 = [[69, 2], null, [70, 1], [67, 1], [74, 2], null, [70, 1], [73, 1]];

const CALM_CH = [
  [48, 60, 64, 67, 74], [45, 60, 64, 69, 72], [41, 60, 65, 69, 76], [43, 59, 62, 67, 74],
];
const CALM_ARP = [0, 2, 1, 3, 2, 1, 3, 2];

const SEQ = {
  menu: {
    bpm: 100, div: 4, level: 0.85,
    step(V, s, d) {
      const bar = (s >> 4) % 8, i = s & 15, cycle = s >> 7;
      const ch = MENU_CH[bar];
      const barLen = d * 16;
      if (i === 0) {
        for (let k = 1; k < 4; k++) padNote(V, ch[k], 0, barLen + 0.35, 0.1, 1100);
        padNote(V, ch[1] - 12, 0, barLen + 0.35, 0.07, 600, 'triangle');
      }
      if (i === 0 || i === 10) {
        const f = mtof(ch[0]);
        tone(V, { f: f * 2, dur: i ? 0.4 : 0.9, g: 0.13, a: 0.01 });
        tone(V, { f, dur: i ? 0.4 : 0.9, g: 0.1, a: 0.01 });
        tone(V, { type: 'triangle', f: f * 2, dur: i ? 0.3 : 0.6, g: 0.06, a: 0.01, lp: 700 });
      }
      if (i % 2 === 0 && Math.random() > 0.08) {
        const a = MENU_ARP[(i >> 1) % 8];
        const m = (a === 3 ? ch[1] + 12 : ch[1 + a]) + 12;
        pluck(V, m, 0, 0.4, i % 4 === 0 ? 0.13 : 0.1, (i % 8 < 4 ? -1 : 1) * 0.35);
      }
      if (i === 0 || i === 8) thump(V, 0, 95, 46, 0.2, 0.16);
      if (i % 4 === 2) noise(V, { dur: 0.045, g: i === 6 || i === 14 ? 0.035 : 0.022, hp: 6500, a: 0.003 });
      if (i === 4 || i === 12) noise(V, { buf: 'pink', dur: 0.07, g: 0.035, bp: 1800, q: 1, a: 0.002 });
      if (cycle % 2 === 1) {
        for (const [st, m, len] of MENU_MEL[bar]) {
          if (st !== i) continue;
          const dur = len * d;
          tone(V, { type: 'triangle', f: mtof(m), dur, g: 0.11, hold: true, a: 0.03, r: Math.min(0.2, dur * 0.4), lp: 2600, vib: [5, 10, 0.2] });
          tone(V, { f: mtof(m) * 2, dur: dur * 0.6, g: 0.012, a: 0.02 });
        }
      }
    },
  },
  storm: {
    bpm: 126, div: 4, level: 0.95,
    step(V, s, d) {
      const bar = (s >> 4) % 8, i = s & 15, cycle = s >> 7;
      const ch = STORM_CH[bar];
      const barLen = d * 16;
      if (i === 0) {
        const f = mtof(ch[0]);
        tone(V, { type: 'sawtooth', f, det: -8, dur: barLen + 0.2, g: 0.2, hold: true, a: 0.12, r: 0.3, lp: 210, q: 1.5 });
        tone(V, { type: 'sawtooth', f, det: 8, dur: barLen + 0.2, g: 0.2, hold: true, a: 0.12, r: 0.3, lp: 240, q: 1.5 });
        tone(V, { f: f * 2, dur: barLen + 0.2, g: 0.09, hold: true, a: 0.1, r: 0.3 });
        // low string pad for body
        for (let k = 1; k < 4; k++) padNote(V, ch[k] - 12, 0, barLen + 0.25, 0.03, 800);
      }
      const vel = (bar % 4 === 3 ? STORM_FILL : STORM_DRUM)[i];
      if (vel) taiko(V, 0, vel * 0.8, vel < 0.65);
      if (i === 4 || i === 12) noise(V, { buf: 'pink', dur: 0.06, g: 0.05, bp: 2600, q: 1.2, a: 0.001 });
      if (i % 2 === 0) {
        const m = ch[1 + STORM_OST[(i >> 1) % 8]];
        const g = i % 8 === 0 ? 0.075 : 0.05;
        for (const [mm, det, gg] of [[m, -6, g], [m, 7, g], [m - 12, 0, g * 0.7]]) {
          tone(V, { type: 'sawtooth', f: mtof(mm), det, dur: 0.13, g: gg, hold: true, a: 0.012, r: 0.07, lp: 2600, c2: 1300, q: 0.8, pan: det / 20 });
        }
      }
      if (cycle >= 1 && i === 0) {
        const h = (cycle % 2 === 1 ? STORM_HORN : STORM_HORN2)[bar];
        if (h) {
          const dur = h[1] * barLen - 0.05;
          for (const det of [-7, 7]) {
            tone(V, { type: 'sawtooth', f: mtof(h[0]), det, dur, g: 0.05, hold: true, a: 0.14, r: 0.25, lp: 480, cpts: [[0.3, 1300], [dur, 800]], q: 1, vib: [5, 14, 0.5] });
          }
          tone(V, { type: 'sawtooth', f: mtof(h[0] - 12), dur, g: 0.03, hold: true, a: 0.14, r: 0.25, lp: 700 });
        }
      }
      if (bar === 7 && i === 8) noise(V, { dur: d * 8, g: 0.05, hold: true, a: d * 7.6, r: 0.04, hp: 5000 });
      if (bar === 0 && i === 0 && s > 0) noise(V, { dur: 1.6, g: 0.06, hp: 4500, a: 0.004 });
    },
  },
  calm: {
    bpm: 66, div: 2, level: 0.95,
    step(V, s, d) {
      const bar = (s >> 3) % 4, i = s & 7, cycle = s >> 5;
      const ch = CALM_CH[bar];
      const barLen = d * 8;
      if (i === 0) {
        tone(V, { f: mtof(ch[0]), dur: barLen + 1, g: 0.11, hold: true, a: 0.8, r: 1.4 });
        tone(V, { type: 'triangle', f: mtof(ch[0] + 12), dur: barLen + 1, g: 0.035, hold: true, a: 1, r: 1.4, lp: 600 });
        for (let k = 1; k < 4; k++) padNote(V, ch[k], 0, barLen + 1.2, 0.05, 1000, 'triangle');
        tone(V, { f: mtof(ch[4]), dur: barLen + 1, g: 0.012, hold: true, a: 1.4, r: 1.4, vib: [4.5, 8] });
      }
      if (Math.random() > (cycle === 0 && bar < 2 ? 0.5 : 0.22)) {
        const m = ch[1 + CALM_ARP[i]] + 12;
        bell(V, m, R(0.012), 1.7, i === 0 ? 0.06 : 0.045, Math.sin(s * 0.9) * 0.5);
      }
      if (i === 4 && bar === 3) bell(V, ch[4] + 12, 0, 2.2, 0.035, 0.3);
    },
  },
};

const LOOKAHEAD = 0.32;
const FADE_TC = 0.5; // ≈1.5 s to settle

function setMode(E, mode, now, immediate) {
  for (const name of Object.keys(E.modes)) {
    const M = E.modes[name];
    const on = name === mode;
    if (on && !M.on) {
      if (now >= M.until) { M.step = 0; M.next = now + 0.06; }
      M.on = true;
    } else if (!on && M.on) {
      M.on = false;
      M.until = now + 2.2;
    }
    const target = on ? SEQ[name].level : 0;
    if (immediate) M.bus.gain.value = target;
    else {
      M.bus.gain.cancelScheduledValues(now);
      M.bus.gain.setTargetAtTime(target, now, FADE_TC);
    }
  }
}

function runSequencers(E, now, horizon) {
  for (const name of Object.keys(E.modes)) {
    const M = E.modes[name];
    if (!M.on && now >= M.until) continue;
    const def = SEQ[name];
    const d = 60 / def.bpm / def.div;
    if (M.next < now - 0.05) M.next = now + 0.05; // fell behind (tab was hidden): resync
    let guard = 0;
    while (M.next < horizon && guard++ < 4096) {
      def.step({ E, ctx: E.ctx, t: M.next, p: 1, out: M.bus, n: 0 }, M.step, d);
      M.next += d;
      M.step++;
    }
  }
}

// ───────────────────────────── live singleton ─────────────────────────────

let E = null;
let failed = false;
let timer = null;
let listening = false;
let muted = false;
let wantMode = 'none';
let nextBird = 0;
let tickTimes = [];
const beds = { storm: 0, calm: 0, rush: 0 };

try {
  muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
} catch (e) { /* storage unavailable */ }

const hidden = () => typeof document !== 'undefined' && document.hidden;

function resume() {
  if (!E || hidden()) return;
  try {
    const c = E.ctx;
    if (c.state !== 'running' && c.resume) {
      const p = c.resume();
      if (p && p.catch) p.catch(() => {});
    }
  } catch (e) { /* ignore */ }
}

function schedulerTick() {
  if (!E || hidden()) return;
  try {
    const c = E.ctx;
    if (c.state !== 'running') return;
    const now = c.currentTime;
    runSequencers(E, now, now + LOOKAHEAD);
    if (beds.calm > 0.08 && now >= nextBird) {
      chirp({ E, ctx: c, t: now + 0.05, p: 1, out: E.beds.birdBus, n: 0 });
      E.beds.birdBus.gain.setTargetAtTime(Math.min(1, beds.calm * 1.3), now, 0.1);
      nextBird = now + R(0.7, 3.6) / (0.35 + 0.65 * beds.calm);
    }
  } catch (e) { /* never let audio break the game loop */ }
}

function onVisibility() {
  if (!E) return;
  try {
    if (hidden()) {
      if (E.ctx.state === 'running' && E.ctx.suspend) {
        const p = E.ctx.suspend();
        if (p && p.catch) p.catch(() => {});
      }
    } else resume();
  } catch (e) { /* ignore */ }
}

function installListeners() {
  if (listening || typeof document === 'undefined') return;
  listening = true;
  document.addEventListener('visibilitychange', onVisibility);
  // iOS can drop the context into 'interrupted'/'suspended' (calls, tab switches):
  // any later gesture brings it back.
  const opts = { capture: true, passive: true };
  for (const ev of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(ev, resume, opts);
}

function setBed(key, x) {
  beds[key] = clamp01(x);
  if (!E) return;
  try { applyBeds(E, beds, false); } catch (e) { /* ignore */ }
}

export const audio = {
  init() {
    if (failed) return;
    try {
      if (!E) {
        const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
        if (!AC) { failed = true; return; }
        let ctx;
        try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
        E = buildEngine(ctx);
        E.mute.gain.value = muted ? 0 : 1;
        applyBeds(E, beds, true);
        setMode(E, wantMode, ctx.currentTime, false);
        // iOS unlock: start a silent buffer inside the gesture.
        const s = ctx.createBufferSource();
        s.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
        s.connect(ctx.destination);
        s.start(0);
        installListeners();
        timer = setInterval(schedulerTick, 100);
      }
      resume();
    } catch (e) {
      failed = true;
      E = null;
      if (timer) clearInterval(timer);
      timer = null;
    }
  },

  setMuted(m) {
    muted = !!m;
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch (e) { /* ignore */ }
    if (!E) return;
    try { E.mute.gain.setTargetAtTime(muted ? 0 : 1, E.ctx.currentTime, 0.03); } catch (e) { /* ignore */ }
  },
  isMuted() { return muted; },

  setStorm(x) { setBed('storm', x); },
  setCalm(x) { setBed('calm', x); },
  setRush(x) { setBed('rush', x); },

  music(mode) {
    wantMode = SEQ[mode] ? mode : 'none';
    if (!E) return;
    try { setMode(E, wantMode, E.ctx.currentTime, false); } catch (e) { /* ignore */ }
  },

  play(name, opts) {
    if (!E || muted || hidden() || !SFX[name]) return;
    try {
      const o = opts || {};
      const c = E.ctx;
      const t = c.currentTime + 0.012 + Math.max(0, +o.delay || 0);
      if (name === 'tick') {
        tickTimes = tickTimes.filter((x) => x > t - 0.05);
        if (tickTimes.length >= TICK_MAX || (tickTimes.length && t - tickTimes[tickTimes.length - 1] < TICK_MIN_GAP)) return;
        tickTimes.push(t);
      }
      const vol = o.volume === undefined ? 1 : +o.volume;
      const pitch = o.pitch === undefined ? 1 : +o.pitch;
      trigger(E, name, t, Number.isFinite(vol) ? vol : 1, Number.isFinite(pitch) && pitch > 0 ? pitch : 1);
    } catch (e) { /* ignore */ }
  },

  duck(amount = 0.5, seconds = 1.2) {
    if (!E) return;
    try {
      const g = E.duck.gain;
      const now = E.ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setTargetAtTime(1 - clamp01(amount), now, 0.05);
      g.setTargetAtTime(1, now + Math.max(0.1, seconds), 0.3);
    } catch (e) { /* ignore */ }
  },

  // Debug/verification only (not part of the game API): renders a one-shot, a
  // music mode or a bed mix through the full master chain in an
  // OfflineAudioContext and reports levels.
  //   spec: { play?: name, music?: mode, storm?, calm?, rush?, seconds? }
  async _render(spec = {}) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const seconds = spec.seconds || 3;
    const ctx = new OAC(2, Math.ceil(44100 * seconds), 44100);
    const X = buildEngine(ctx);
    applyBeds(X, { storm: clamp01(spec.storm), calm: clamp01(spec.calm), rush: clamp01(spec.rush) }, true);
    if (spec.music && SEQ[spec.music]) {
      setMode(X, spec.music, 0, true);
      runSequencers(X, 0, seconds);
    }
    if (spec.play) trigger(X, spec.play, 0.05, 1, spec.pitch || 1);
    if (spec.calm) for (let t = 0.3; t < seconds; t += 1.1) chirp({ E: X, ctx, t, p: 1, out: X.beds.birdBus, n: 0 });
    const buf = await ctx.startRendering();
    let peak = 0, sum = 0, bad = 0;
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < d.length; i++) {
        const v = d[i];
        if (v !== v) { bad++; continue; }
        const a = v < 0 ? -v : v;
        if (a > peak) peak = a;
        sum += v * v;
      }
    }
    return { peak, rms: Math.sqrt(sum / (buf.length * buf.numberOfChannels)), bad };
  },
  _names: () => Object.keys(SFX),
};
