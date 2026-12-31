// Monte-Carlo check: RTP per loadout, and that every plan settles to its target.
import { makePlan, settle } from '../src/game/plan.js';
import { buildPath } from '../src/game/path.js';
import { TABLES } from '../src/game/math.js';
const N = +(process.argv[2] || 200000);
const arks = {
  'calm mix': ['sheep', 'cow', 'panda', 'elephant'],
  'wild mix': ['penguin', 'monkey', 'lion', 'giraffe'],
  'one giraffe': ['giraffe'],
  'one sheep': ['sheep'],
  'pairs x4': ['sheep', 'sheep', 'lion', 'lion', 'giraffe', 'giraffe', 'cow', 'cow'],
  'full 10': ['sheep', 'penguin', 'cow', 'cow', 'monkey', 'panda', 'lion', 'giraffe', 'giraffe', 'elephant'],
};
for (const [k, t] of Object.entries(TABLES)) console.log(k, t.map(([m, p]) => `${m.toFixed(2)}x:${(p * 100).toFixed(2)}%`).join('  '));
for (const [name, ids] of Object.entries(arks)) {
  let paid = 0, staked = 0, hits = 0, wins = 0, maxM = 0, bad = 0, secs = 0; const tiers = [0, 0, 0, 0, 0];
  for (let i = 0; i < N; i++) {
    const p = makePlan(ids, (i * 2654435761 + 12345) >>> 0);
    paid += p.target; staked += p.stake; if (p.target > 0) hits++; if (p.target > p.stake) wins++;
    maxM = Math.max(maxM, p.M); tiers[p.tier]++; secs += p.seconds;
    if (Math.abs(settle(p) - p.target) > 1e-6 || (p.target > 0 && p.gCont < 1.0001) || p.animals.some((a) => !(p.mask >> a.idx & 1) && a.lostAt < 0)) bad++;
    if (i < 300) buildPath(p);
  }
  console.log(`${name.padEnd(12)} RTP ${(100 * paid / staked).toFixed(2)}%  hit ${(100 * hits / N).toFixed(1)}%  win>stake ${(100 * wins / N).toFixed(1)}%  max ${maxM.toFixed(0)}x  avg ${(secs / N).toFixed(0)}s  tiers ${tiers.map((t) => (100 * t / N).toFixed(1)).join('/')}  bad ${bad}`);
}
