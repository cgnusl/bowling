'use strict';
/* aimSide ince ayari (gurultuyu azaltmak icin 3 tekrar) */
const { Game, CFG } = require('../engine');
const fakeRoom = { onGameOver() {} };

function shot(angle, power) {
  const g = new Game(fakeRoom);
  const p = g.addPlayer('A', '#fff', false);
  g.start();
  g.throwBall(p.id, { power, angle, spin: 0 });
  let guard = 0;
  while (guard++ < 4000) {
    g.update(1 / 60);
    if (g.phase === 'turn' || g.phase === 'over') break;
  }
  return { down: g.pins.filter(x => x.down).map(x => x.n), x: g.ball.x };
}

function stats(angle, power) {
  let gutter = 0, edge = 0, total = 0, n = 6;
  for (let i = 0; i < n; i++) {
    const r = shot(angle, power);
    total += r.down.length;
    if (r.down.length === 0) gutter++;
    // sagda en dis kuka 7
    if (r.down.includes(7)) edge++;
  }
  return { gutter, edge, avg: (total / n).toFixed(1), n };
}

const combos = [
  [0.225, 0.11],
  [0.235, 0.115],
  [0.245, 0.12],
  [0.25, 0.12],
];
for (const [side, off] of combos) {
  CFG.aimSide = side; CFG.aimOffset = off;
  const hi = stats(1.0, 0.95);
  const md = stats(1.0, 0.6);
  const mid = stats(0.7, 0.9);
  console.log(`side ${side} off ${off} | a1 p.95 gutter ${hi.gutter}/6 kenar ${hi.edge}/6 ort ${hi.avg} | a1 p.6 gutter ${md.gutter}/6 kenar ${md.edge}/6 ort ${md.avg} | a0.7 ort ${mid.avg}`);
}
