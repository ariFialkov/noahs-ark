// Outcome maths. Every ark draws its result from a mixture of pay tables that are
// each normalised to the same RTP, so any loadout returns RTP on average while the
// *shape* (volatility) of results depends on which animals are aboard.
import { SPECIES } from './species.js';

export const RTP = 0.96;
export const PAIR_FACTOR = 2;       // a bonded pair that lands together pays double
export const MIN_FINAL_MULT = 1.1;  // smallest growth a surviving animal can end on

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const newSeed = () => {
  const a = new Uint32Array(1);
  (globalThis.crypto || { getRandomValues: (x) => { x[0] = Math.random() * 2 ** 32; } }).getRandomValues(a);
  return a[0];
};

// [multiplier, weight]
const RAW = {
  calm: [[0, 24], [0.4, 16], [0.7, 18], [1, 15], [1.5, 12], [2.5, 8], [4, 4.5], [8, 1.8], [20, 0.6], [50, 0.1]],
  wild: [[0, 56], [0.4, 14], [1, 12], [2, 8], [4, 5], [8, 2.6], [16, 1.2], [40, 0.6], [100, 0.25], [300, 0.08], [1000, 0.012]],
  rainbow: [[0, 46], [0.5, 16], [1, 14], [2, 11], [5, 7], [10, 3.6], [25, 1.5], [77, 0.5], [200, 0.1]],
};
function normalise(rows) {
  const w = rows.reduce((s, r) => s + r[1], 0);
  const mean = rows.reduce((s, r) => s + r[0] * r[1], 0) / w;
  const k = RTP / mean;
  return rows.map(([m, p]) => [m * k, p / w]);
}
export const TABLES = Object.fromEntries(Object.entries(RAW).map(([k, v]) => [k, normalise(v)]));

/** Describe an ark: stake, wildness (0..1 by value), bonded pairs. */
export function arkProfile(ids) {
  let stake = 0, wildVal = 0;
  const counts = {};
  for (const id of ids) {
    const sp = SPECIES[id];
    stake += sp.value; if (sp.wild) wildVal += sp.value;
    counts[id] = (counts[id] || 0) + 1;
  }
  const pairs = Object.values(counts).reduce((s, c) => s + (c >> 1), 0);
  const wild = stake ? wildVal / stake : 0;
  const rainbow = Math.min(0.5, pairs * 0.12);
  return { stake, wild, pairs, rainbow, counts };
}

function sample(table, rng) {
  let r = rng();
  for (const [m, p] of table) { if ((r -= p) < 0) return m; }
  return table[table.length - 1][0];
}

/** Draw the round multiplier for an ark. Mean is exactly RTP for every loadout. */
export function drawMultiplier(profile, rng) {
  const r = rng();
  const table = r < profile.rainbow ? TABLES.rainbow : (rng() < profile.wild ? TABLES.wild : TABLES.calm);
  const m = sample(table, rng);
  return m * (0.85 + rng() * 0.3); // mean-preserving jitter
}

/** Unbiased rounding of a real amount of cents to an integer. */
export function roundCents(x, rng) {
  const f = Math.floor(x);
  return f + (rng() < x - f ? 1 : 0);
}
