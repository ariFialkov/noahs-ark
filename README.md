# Noah's Ark

A cinematic 3D "load the ark, ride the flood" betting-style simulator for mobile and desktop (installable PWA). Everything — models, city, water, weather, sound and music — is generated in code; there are no external art or audio assets.

**Demo credits only. No real money is involved.**

## Run

```bash
npm install
npm run dev      # local dev server
npm run build    # production build in dist/ (static, host anywhere; works offline once visited)
npm run rtp      # Monte-Carlo check of the pay model
```

## How a round works

1. **Load the ark** – each animal has a value; the total is the stake.
2. **The result is drawn first** (`src/game/math.js`), from pay tables normalised to a 96% RTP.
3. **The voyage is scripted to fit it** (`src/game/plan.js`): which animals go overboard and at which event, which multiplier bonuses fire, how fast value grows, where golden crates float and how the ark lands. The city and river are then generated for that script (`src/world/city.js`).
4. **Ledger** – `value = Σ(animals still aboard) × growth × bonuses + crates`, with bonded pairs paying double on landing. It always settles to exactly the drawn result.

### Why the choice of animals matters

* **Calm vs Wild** – the value-weighted mix of temperaments blends a low-volatility and a high-volatility pay table.
* **Two by Two** – every matching pair mixes in a "rainbow" table (more top-end wins) and pays double if both land.

All tables share the same mean, so every ark has the same RTP; choices shape *how* it pays.

## Layout

| Path | What |
| --- | --- |
| `src/game/` | species, pay maths, voyage planner, river path |
| `src/world/` | sky/weather, water shader, city generator, ark model, particles |
| `src/models/animals.js` | procedural animals + Noah |
| `src/sim.js` | ark physics, events, overboard animals, ledger |
| `src/director.js` | camera shots and blending |
| `src/intro.js` | storybook opening and page-rip |
| `src/ui.js`, `src/style.css` | menu, HUD, result |
| `src/audio.js` | synthesised sound and music |
| `public/` | PWA manifest, service worker, icons |

For real-money use the draw must move to a certified server-side RNG; here it runs in the browser.
