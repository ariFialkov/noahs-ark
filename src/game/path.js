// Flood-river centreline: straight grid-aligned runs joined by quarter-circle bends.
// Overall travel is monotonic in +Z so the water level can be a pure function of z.
import { CELL } from './plan.js';

const H = { 'Z': [0, 1], '+X': [1, 0], '-X': [-1, 0] };

export function buildPath(plan) {
  const prims = []; // {s0, len, kind:'line'|'arc', x,z, h0:[x,z], h1}
  let x = 0, z = 0, h = H.Z, s = 0;
  const steps = [], rapids = [];
  for (const seg of plan.segs) {
    seg.s0 = s; seg.x0 = x; seg.z0 = z; seg.h = h;
    if (seg.type === 'bend') {
      const h0 = H[seg.from], h1 = H[seg.to], len = CELL * Math.PI / 2;
      prims.push({ s0: s, len, kind: 'arc', x, z, h0, h1 });
      x += (h0[0] + h1[0]) * CELL; z += (h0[1] + h1[1]) * CELL; h = h1; s += len;
      seg.side = Math.sign(h0[0] * h1[1] - h0[1] * h1[0]); // +1 / -1 turn direction
    } else {
      const len = seg.cells * CELL;
      prims.push({ s0: s, len, kind: 'line', x, z, h0: h });
      if (seg.type === 'waterfall') { seg.drop = 26; seg.edge = len * 0.42; steps.push({ z0: z + seg.edge, z1: z + seg.edge + 13, drop: seg.drop }); }
      if (seg.type === 'rapids') { seg.drop = 9; steps.push({ z0: z + 18, z1: z + len - 18, drop: seg.drop }); rapids.push({ z0: z + 6, z1: z + len - 4 }); }
      x += h[0] * len; z += h[1] * len; s += len;
    }
    seg.s1 = s; seg.len = seg.s1 - seg.s0;
  }
  const length = s;
  plan.events.forEach((e, i) => { e.seg = plan.segs.find((g) => g.ev === i); });

  function at(sq, out = {}) {
    let p = prims[0];
    if (sq >= length) p = prims[prims.length - 1];
    else if (sq > 0) { let lo = 0, hi = prims.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (prims[m].s0 <= sq) lo = m; else hi = m - 1; } p = prims[lo]; }
    const d = sq - p.s0;
    if (p.kind === 'line' || d < 0 || d > p.len) {
      let bx = p.x, bz = p.z, hh = p.h0, dd = d;
      if (p.kind === 'arc') { if (d > p.len) { bx += (p.h0[0] + p.h1[0]) * CELL; bz += (p.h0[1] + p.h1[1]) * CELL; hh = p.h1; dd = d - p.len; } }
      out.x = bx + hh[0] * dd; out.z = bz + hh[1] * dd; out.tx = hh[0]; out.tz = hh[1]; out.curv = 0;
    } else {
      const th = d / CELL, c = Math.cos(th), sn = Math.sin(th);
      out.x = p.x + p.h1[0] * CELL * (1 - c) + p.h0[0] * CELL * sn;
      out.z = p.z + p.h1[1] * CELL * (1 - c) + p.h0[1] * CELL * sn;
      out.tx = p.h1[0] * sn + p.h0[0] * c; out.tz = p.h1[1] * sn + p.h0[1] * c;
      out.curv = Math.sign(p.h0[0] * p.h1[1] - p.h0[1] * p.h1[0]) / CELL;
    }
    return out;
  }

  // coarse samples for distance queries
  const samples = [];
  const tmp = {};
  for (let q = -CELL * 2; q <= length + CELL * 2; q += 6) { at(q, tmp); samples.push(tmp.x, tmp.z); }
  function dist(px, pz) {
    let best = Infinity;
    for (let i = 0; i < samples.length; i += 2) { const dx = samples[i] - px, dz = samples[i + 1] - pz; const d = dx * dx + dz * dz; if (d < best) best = d; }
    return Math.sqrt(best);
  }
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const levelAt = (pz) => { let y = 0; for (const st of steps) y -= st.drop * sm(st.z0, st.z1, pz); return y; };
  const rapidAt = (pz) => { let r = 0; for (const rp of rapids) r = Math.max(r, sm(rp.z0, rp.z0 + 30, pz) * (1 - sm(rp.z1 - 20, rp.z1 + 20, pz))); return r; };
  return { length, at, dist, samples, steps, rapids, levelAt, rapidAt };
}
