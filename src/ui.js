import { SPECIES, SPECIES_IDS, CAPACITY, fmt } from './game/species.js';
import { arkProfile } from './game/math.js';
import { audio } from './audio.js';

const $ = (id) => document.getElementById(id);
const START_BAL = 100000;

export function createUI(icons, handlers) {
  const ui = { load: [], balance: START_BAL };
  try { ui.load = JSON.parse(localStorage.getItem('ark.load') || '[]').filter((id) => SPECIES[id]).slice(0, CAPACITY); const b = +localStorage.getItem('ark.balance'); if (b > 0) ui.balance = b; } catch (e) { /* private mode */ }
  if (!ui.load.length) ui.load = ['sheep', 'sheep', 'cow', 'monkey', 'giraffe'];
  const save = () => { try { localStorage.setItem('ark.load', JSON.stringify(ui.load)); localStorage.setItem('ark.balance', String(ui.balance)); } catch (e) { /* ignore */ } };

  // ----- menu -----
  const cards = {};
  for (const id of SPECIES_IDS) {
    const sp = SPECIES[id], el = document.createElement('button'); el.className = 'acard ' + (sp.wild ? 'wild' : 'calm');
    el.innerHTML = `<img src="${icons[id]}" alt=""><div class="nm">${sp.name}</div><div class="vl">${fmt(sp.value).replace('.00', '')}</div><span class="tp">${sp.wild ? '⚡' : '🛡'}</span><span class="ct">0</span><span class="mn">−</span>`;
    el.addEventListener('click', (e) => {
      audio.init();
      if (e.target.classList.contains('mn')) { const i = ui.load.lastIndexOf(id); if (i >= 0) { ui.load.splice(i, 1); audio.play('remove'); } }
      else if (ui.load.length >= CAPACITY) { audio.play('deny'); return; }
      else { ui.load.push(id); audio.play('add'); audio.play(id, { volume: 0.5, delay: 0.05 }); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
      refresh();
    });
    $('cards').appendChild(el); cards[id] = el;
  }
  function refresh() {
    const p = arkProfile(ui.load);
    for (const id of SPECIES_IDS) { const c = p.counts[id] || 0, el = cards[id]; el.classList.toggle('has', c > 0); el.classList.toggle('pair', c >= 2); el.querySelector('.ct').textContent = c >= 2 ? `${c} 🌈` : c; }
    $('stake').textContent = fmt(p.stake); $('pairs').textContent = p.pairs ? `${p.pairs} 🌈` : '0'; $('cap').textContent = `${ui.load.length}/${CAPACITY}`;
    $('ride').style.left = (ui.load.length ? p.wild * 100 : 50) + '%';
    $('bal').textContent = fmt(ui.balance);
    const broke = ui.balance < 100;
    $('play').disabled = !broke && (!ui.load.length || p.stake > ui.balance);
    $('play').textContent = broke ? 'TOP UP CREDITS' : 'SET SAIL';
    save();
  }
  $('clear').onclick = () => { ui.load = []; audio.play('remove'); refresh(); };
  $('play').onclick = () => {
    audio.init();
    if (ui.balance < 100) { ui.balance = START_BAL; audio.play('coin'); refresh(); return; }
    const p = arkProfile(ui.load); if (!ui.load.length || p.stake > ui.balance) { audio.play('deny'); return; }
    ui.balance -= p.stake; refresh(); audio.play('start'); handlers.play(ui.load.slice());
  };
  $('mute').onclick = () => { audio.init(); audio.setMuted(!audio.isMuted()); $('mute').textContent = audio.isMuted() ? '🔇' : '🔊'; };
  $('mute').textContent = audio.isMuted() ? '🔇' : '🔊';
  $('helpBtn').onclick = () => { audio.init(); audio.play('click'); $('help').hidden = false; };
  $('helpClose').onclick = () => { audio.play('click'); $('help').hidden = true; };
  $('again2').onclick = () => { audio.play('click'); $('result').hidden = true; handlers.menu(); };
  $('again').onclick = () => { $('result').hidden = true; const p = arkProfile(ui.load); if (p.stake > ui.balance) { handlers.menu(); return; } ui.balance -= p.stake; refresh(); audio.play('start'); handlers.play(ui.load.slice()); };

  // ----- HUD -----
  let chips = [], shown = 0, lastTick = 0;
  ui.hudStart = (plan) => {
    $('hud').hidden = false; $('chips').innerHTML = ''; $('toasts').innerHTML = ''; shown = plan.stake;
    chips = plan.animals.map((a) => { const el = document.createElement('div'); el.className = 'chip' + (a.pair >= 0 ? ' paired' : ''); el.innerHTML = `<img src="${icons[a.id]}" alt="">${fmt(a.value).replace('.00', '')}`; $('chips').appendChild(el); return el; });
  };
  ui.hudHide = () => { $('hud').hidden = true; };
  ui.hudTick = (value, mult, storm, now) => {
    const d = value - shown; shown = Math.abs(d) < 1 ? value : shown + d * 0.25;
    $('hudVal').textContent = fmt(shown); $('hudMult').textContent = '×' + (mult >= 100 ? mult.toFixed(0) : mult.toFixed(2)); $('hudStorm').style.width = (storm * 100).toFixed(0) + '%';
    if (d > 2 && now - lastTick > 0.09) { lastTick = now; audio.play('tick', { volume: 0.35 }); }
  };
  const flash = (cls) => { const v = $('hudVal'); v.classList.remove('up', 'down'); void v.offsetWidth; v.classList.add(cls); };
  ui.toast = (text, kind = '') => { const el = document.createElement('div'); el.className = 'toast ' + kind; el.textContent = text; $('toasts').appendChild(el); setTimeout(() => el.remove(), 2300); while ($('toasts').children.length > 3) $('toasts').firstChild.remove(); if (kind === 'bonus' || kind === 'pair') flash('up'); };
  ui.loss = (a) => { chips[a.idx]?.classList.add('lost'); ui.toast(`${SPECIES[a.id].name} overboard!  −${fmt(a.value).replace('.00', '')}`, 'loss'); flash('down'); };
  ui.crate = (amt) => { ui.toast(`Golden crate +${fmt(amt)}`, 'crate'); flash('up'); };
  ui.pairs = (pairs) => { for (const [a, b] of pairs) { chips[a]?.classList.add('win'); chips[b]?.classList.add('win'); } };

  // ----- result -----
  ui.result = (plan) => {
    ui.balance += plan.target; refresh();
    const T = plan.target, lostV = plan.animals.filter((a) => a.lostAt >= 0).reduce((s, a) => s + a.value, 0);
    $('rTitle').textContent = ['SHIPWRECKED!', 'ROUGH LANDING', 'SAFE ON DRY LAND', 'SAFE HARBOUR!', 'RAINBOW JACKPOT!'][plan.tier];
    const rw = $('rWin'); rw.classList.toggle('zero', T === 0);
    $('rSub').textContent = T === 0 ? 'Everyone swam home safely. Try again!' : `${(T / plan.stake).toFixed(2)}× your ${fmt(plan.stake)} stake`;
    const jumps = plan.events.filter((e) => e.jump > 1).map((e) => `×${e.jump}`).concat(plan.rainbowJump > 1 ? [`🌈×${plan.rainbowJump}`] : []);
    const lines = [['Stake', fmt(plan.stake), '']];
    if (lostV) lines.push(['Overboard', '−' + fmt(lostV), 'neg']);
    if (T > 0) { lines.push(['Storm growth', '×' + plan.gCont.toFixed(2), 'pos']); if (jumps.length) lines.push(['Bonuses', jumps.join(' '), 'pos']); if (plan.pairsLanded.length) lines.push(['Two by Two', `${plan.pairsLanded.length} pair${plan.pairsLanded.length > 1 ? 's' : ''} ×2`, 'pos']); if (plan.flat) lines.push(['Golden crates', '+' + fmt(plan.flat), 'pos']); }
    $('rLines').innerHTML = lines.map(([a, b, c]) => `<div><span>${a}</span><span class="${c}">${b}</span></div>`).join('');
    $('again').disabled = arkProfile(ui.load).stake > ui.balance;
    $('result').hidden = false;
    const t0 = performance.now(), dur = T === 0 ? 1 : Math.min(2600, 900 + plan.tier * 500);
    const step = (now) => { const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); rw.textContent = fmt(Math.round(T * e)); if (k < 1 && !$('result').hidden) { if (Math.random() < 0.5) audio.play('tick', { volume: 0.3, pitch: 1 + e }); requestAnimationFrame(step); } else rw.textContent = fmt(T); };
    requestAnimationFrame(step);
    audio.play(T === 0 ? 'lose' : plan.tier >= 4 ? 'winMega' : plan.tier >= 3 ? 'winBig' : T >= plan.stake ? 'winSmall' : 'coin');
  };
  ui.setPlaying = (on) => document.body.classList.toggle('playing', on);
  ui.setCine = (on) => document.body.classList.toggle('cine', on);
  refresh();
  return ui;
}
