// Turns a pre-determined result into a scripted voyage: which animals go overboard
// and where, which bonuses fire, how fast value grows, and how the ark lands.
import { SPECIES, SPECIES_IDS } from './species.js';
import { mulberry32, arkProfile, drawMultiplier, roundCents, PAIR_FACTOR, MIN_FINAL_MULT } from './math.js';

export const CELL = 48;
export const SPEED = 22; // nominal ark speed, units / s
const SEG_CELLS = { rapids: 4, bridge: 2, waterfall: 3, tower: 5 };
const CAP = { bend: 2, rapids: 3, bridge: 2, waterfall: 3, tower: 3 };
const JUMPS = { rapids: [1.5, 2], bridge: [1.5, 2, 3], waterfall: [2, 3, 5], tower: [2, 3, 5, 10] };
export const EVENT_LABEL = { bend: 'HARD TURN', rapids: 'RAPIDS RUN', bridge: 'BRIDGE SMASH', waterfall: 'WATERFALL', tower: 'TIDAL WAVE' };

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
function shuffle(rng, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function effValue(animals, mask) {
  let r = 0;
  for (const a of animals) {
    if (!(mask >> a.idx & 1)) continue;
    r += a.value;
    if (a.pair >= 0 && (mask >> a.pair & 1)) r += a.value * (PAIR_FACTOR - 1);
  }
  return r;
}

function eventSequence(rng, tier, n) {
  const w = { bend: 5, rapids: 4, bridge: 3, waterfall: tier >= 3 ? 3.2 : 1.6, tower: tier >= 3 ? 2.4 : 0.7 };
  const max = { bend: 9, rapids: 2, bridge: 2, waterfall: 2, tower: 1 };
  const cnt = { bend: 0, rapids: 0, bridge: 0, waterfall: 0, tower: 0 };
  const out = []; let heading = 'Z', xRun = 0, side = 1, prev = '';
  while (out.length < n) {
    if (heading === 'X') {
      if (xRun === 0 && cnt.bridge < max.bridge && rng() < 0.3) { out.push({ type: 'bridge' }); cnt.bridge++; xRun++; prev = 'bridge'; continue; }
      out.push({ type: 'bend', from: side > 0 ? '+X' : '-X', to: 'Z' }); heading = 'Z'; prev = 'bend'; continue;
    }
    const opts = Object.keys(w).filter((k) => k !== prev && cnt[k] < max[k]);
    let r = rng() * opts.reduce((s, k) => s + w[k], 0), type = opts[0];
    for (const k of opts) { if ((r -= w[k]) < 0) { type = k; break; } }
    if (tier >= 3 && out.length >= n - 2 && !cnt.waterfall && !cnt.tower) type = rng() < 0.6 ? 'waterfall' : 'tower';
    cnt[type]++; prev = type;
    if (type === 'bend') { side = rng() < 0.5 ? 1 : -1; out.push({ type, from: 'Z', to: side > 0 ? '+X' : '-X' }); heading = 'X'; xRun = 0; }
    else out.push({ type });
  }
  return out;
}

/**
 * @param ids   species ids aboard
 * @param seed  uint32
 * @param opts  { forceM } to override the drawn multiplier (attract mode / tests)
 */
export function makePlan(ids, seed, opts = {}) {
  const rng = mulberry32(seed);
  const profile = arkProfile(ids);
  const stake = profile.stake;
  const animals = ids.map((id, idx) => ({ id, idx, value: SPECIES[id].value, pair: -1, lostAt: -1 }));
  for (const sp of SPECIES_IDS) {
    const g = animals.filter((a) => a.id === sp);
    for (let i = 0; i + 1 < g.length; i += 2) { g[i].pair = g[i + 1].idx; g[i + 1].pair = g[i].idx; }
  }

  // ---- 1. the result ----
  const M0 = opts.forceM != null ? opts.forceM : drawMultiplier(profile, rng);
  let T = roundCents(stake * M0, rng);
  const vmin = Math.min(...animals.map((a) => a.value));
  const minReach = Math.ceil(vmin * MIN_FINAL_MULT);
  if (T > 0 && T < minReach) T = rng() < T / minReach ? minReach : 0; // unbiased snap to a reachable total
  const M = T / stake;
  const tier = T === 0 ? 0 : M < 1 ? 1 : M < 5 ? 2 : M < 30 ? 3 : 4;

  // ---- 2. who survives ----
  const full = (1 << animals.length) - 1;
  let mask = 0;
  if (T > 0) {
    const gStar = rng() < 0.4 ? 0 : (M < 1 ? 1.15 + rng() * 1.1 : Math.max(1.3, M * (1.2 + rng() * 1.3)));
    let best = Infinity;
    for (let m = 1; m <= full; m++) {
      const mult = T / effValue(animals, m);
      if (mult < MIN_FINAL_MULT) continue;
      const score = (gStar === 0 ? -effValue(animals, m) / stake : Math.abs(Math.log(mult / gStar))) + rng() * 0.15;
      if (score < best) { best = score; mask = m; }
    }
  }
  const reff = effValue(animals, mask);
  const lost = shuffle(rng, animals.filter((a) => !(mask >> a.idx & 1)).map((a) => a.idx));

  // ---- 3. flat bonuses (golden crates) ----
  const crateAmts = [];
  let flat = 0;
  if (T > 0) {
    const limit = Math.min(0.25 * T, T - MIN_FINAL_MULT * reff);
    const n = Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) {
      const amt = Math.max(5, Math.round(stake * pick(rng, [0.05, 0.05, 0.1, 0.1, 0.2, 0.5])));
      if (flat + amt <= limit) { flat += amt; crateAmts.push(amt); }
    }
  }
  const multFinal = T > 0 ? (T - flat) / reff : 1;

  // ---- 4. the voyage ----
  const nEv = [2 + Math.floor(rng() * 3), 3 + Math.floor(rng() * 2), 3 + Math.floor(rng() * 3), 5 + Math.floor(rng() * 2), 6 + Math.floor(rng() * 3)][tier];
  const events = eventSequence(rng, tier, opts.events || nEv).map((e) => ({ ...e, losses: [], jump: 1, label: EVENT_LABEL[e.type] }));

  // losses → events
  if (lost.length) {
    const cap = events.map((e) => CAP[e.type]);
    const rest = lost.slice();
    if (tier === 0) { // the last event throws everyone who is left
      const k = Math.max(1, Math.ceil(rest.length / 3));
      events[events.length - 1].losses.push(...rest.splice(0, k)); cap[cap.length - 1] = 0;
    }
    while (rest.length) {
      let tot = cap.reduce((s, c) => s + c, 0);
      if (tot <= 0) { for (let i = 0; i < cap.length; i++) cap[i] = 1; tot = cap.length; }
      let r = rng() * tot, i = 0;
      for (; i < cap.length - 1; i++) { if ((r -= cap[i]) < 0) break; }
      events[i].losses.push(rest.pop()); cap[i]--;
    }
    events.forEach((e, i) => e.losses.forEach((idx) => { animals[idx].lostAt = i; }));
  }

  // segments
  const segs = [{ type: 'street', cells: 3, ev: -1 }];
  events.forEach((e, i) => {
    segs.push({ type: 'street', cells: e.type === 'bridge' || rng() < 0.6 ? 1 : 2, ev: -1 });
    segs.push(e.type === 'bend' ? { type: 'bend', from: e.from, to: e.to, ev: i } : { type: e.type, cells: SEG_CELLS[e.type], ev: i });
  });
  segs.push({ type: 'street', cells: 1, ev: -1 });
  segs.push({ type: 'landing', cells: 3, ev: -1 });
  const length = segs.reduce((s, g) => s + (g.type === 'bend' ? CELL * Math.PI / 2 : g.cells * CELL), 0);
  const seconds = length / SPEED;

  // multiplier bonuses
  let rainbowJump = 1;
  if (T > 0) {
    const natural = Math.exp(0.03 * seconds);
    let need = multFinal / natural;
    const elig = shuffle(rng, events.filter((e) => JUMPS[e.type]));
    if (need < 1.4 && multFinal >= 2.2 && elig.length && rng() < 0.5) elig[0].jump = 1.5;
    for (const e of elig) {
      if (need < 1.4) break;
      const j = JUMPS[e.type].filter((x) => x <= need).pop();
      if (j) { e.jump = j; need /= j; }
    }
    if (need >= 2 && tier >= 3) { rainbowJump = [2, 3, 5, 10, 20, 50, 100].filter((x) => x <= need).pop(); }
  }
  const jumpProd = events.reduce((p, e) => p * e.jump, 1) * rainbowJump;
  const gCont = multFinal / jumpProd;

  // crates go on plain street stretches
  const streets = shuffle(rng, segs.map((g, i) => (g.type === 'street' ? i : -1)).filter((i) => i >= 0));
  const crates = crateAmts.map((amount, i) => ({ seg: streets[i % streets.length], frac: streets[i % streets.length] === 0 ? 0.9 : 0.35 + 0.3 * (i >= streets.length ? 1 : 0), amount }));

  const landing = ['wreck', 'tree', 'hill', 'harbor', 'harbor'][tier];
  const pairsLanded = animals.filter((a) => a.pair > a.idx && (mask >> a.idx & 1) && (mask >> a.pair & 1)).map((a) => [a.idx, a.pair]);

  return {
    seed, ids, animals, profile, stake, target: T, M, tier, mask, reff, flat, multFinal, gCont, rainbowJump,
    events, segs, crates, landing, pairsLanded, length, seconds,
    endStorm: [0.55, 0.45, 0.2, 0, 0][tier],
  };
}

/** What the ledger should read at the very end, recomputed independently (used by tests). */
export function settle(plan) {
  if (plan.target === 0) return 0;
  const mult = plan.gCont * plan.events.reduce((p, e) => p * e.jump, 1) * plan.rainbowJump;
  return plan.reff * mult + plan.flat;
}
