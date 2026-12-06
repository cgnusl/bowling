'use strict';
/* Motorda hizli atis simulasyonu: hangi acilar kenar kukalari vuruyor? */
const { Game } = require('../engine');

const fakeRoom = { onGameOver() {} };

function shot(angle, power = 0.9, spin = 0) {
  const g = new Game(fakeRoom);
  g.maxPlayers = 4;
  const p = g.addPlayer('A', '#fff', false);
  g.start();
  g.throwBall(p.id, { power, angle, spin });
  let guard = 0;
  while (guard++ < 3000) {
    g.update(1 / 60);
    if (g.phase === 'turn' || g.phase === 'over') break;
  }
  const standing = g.pins.filter(x => !x.down).map(x => x.n);
  const down = g.pins.filter(x => x.down).map(x => x.n);
  return { down, standing };
}

const angles = [0, 0.2, 0.4, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1];
console.log('=== SAG (angle > 0) ===');
for (const a of angles) {
  const r = shot(a);
  console.log(`angle ${a.toFixed(2)}  dustu ${String(r.down.length).padStart(2)}  [${r.down.join(',')}]  ayakta [${r.standing.join(',')}]`);
}
console.log('=== SOL (angle < 0) ===');
for (const a of [-0.2, -0.4, -0.6, -0.75, -0.85, -1]) {
  const r = shot(a);
  console.log(`angle ${a.toFixed(2)}  dustu ${String(r.down.length).padStart(2)}  [${r.down.join(',')}]`);
}
