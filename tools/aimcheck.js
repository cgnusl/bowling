'use strict';
const { Game, CFG } = require('../engine');
CFG.aimSide = 0.235; CFG.aimOffset = 0.115;
const fakeRoom = { onGameOver() {} };

function shot(angle, power, spin = 0) {
  const g = new Game(fakeRoom);
  const p = g.addPlayer('A', '#fff', false);
  g.start();
  g.throwBall(p.id, { power, angle, spin });
  let guard = 0, best = [];
  while (guard++ < 4000) {
    g.update(1 / 60);
    const d = g.pins.filter(x => x.down).map(x => x.n);
    if (d.length > best.length) best = d;        // kukalar sifirlanmadan onceki en iyi an
    if (g.phase === 'turn' || g.phase === 'over') break;
  }
  return best;
}

console.log('=== SAG ===');
for (const a of [1, 0.9, 0.8, 0.7, 0.5, 0.3, 0.15, 0]) {
  const lo = shot(a, 0.35), hi = shot(a, 0.95);
  console.log(`a ${a.toFixed(2)} | guc .35 -> ${String(lo.length).padStart(2)} [${lo.join(',')}] | guc .95 -> ${String(hi.length).padStart(2)} [${hi.join(',')}]`);
}
console.log('=== SOL ===');
for (const a of [-1, -0.8, -0.5, -0.25]) {
  const lo = shot(a, 0.5), hi = shot(a, 0.95);
  console.log(`a ${a.toFixed(2)} | ${String(lo.length).padStart(2)} [${lo.join(',')}] | ${String(hi.length).padStart(2)} [${hi.join(',')}]`);
}
console.log('=== SPIN (a=0.5 guc .9) ===');
for (const s of [-1, -0.5, 0, 0.5, 1]) {
  const d = shot(0.5, 0.9, s);
  console.log(`spin ${s}: ${String(d.length).padStart(2)} [${d.join(',')}]`);
}
