'use strict';
/**
 * Fizik ve skor testi:  node tools/sim.js
 * Rastgele atislarla 10 frame oynatir, kuka dagilimini ve skoru yazdirir.
 */
const { Game, computeFrames } = require('../engine');

const room = { onGameOver() {} };

function runShot(power, angle, spin) {
  const g = new Game(room);
  g.addPlayer('A', '#fff');
  g.start();
  g.throwBall(g.players[0].id, { power, angle, spin });
  let t = 0;
  while (t < 12 && (g.phase === 'roll' || g.phase === 'settle' || g.phase === 'result')) {
    g.update(1 / 60);
    t += 1 / 60;
  }
  return 10 - g.standingCount();
}

console.log('--- tek atis testi (merkez) ---');
for (const power of [0.2, 0.4, 0.6, 0.8, 1.0]) {
  const results = [];
  for (let i = 0; i < 12; i++) results.push(runShot(power, 0, 0));
  const avg = results.reduce((a, b) => a + b, 0) / results.length;
  console.log(`guc ${power.toFixed(1)}  ->  ${results.join(',')}   ort ${avg.toFixed(1)}`);
}

console.log('\n--- 20 tam oyun ---');
const totals = [];
for (let round = 0; round < 20; round++) {
  const g = new Game(room);
  g.addPlayer('A', '#fff');
  g.addPlayer('B', '#0ff');
  g.start();
  let guard = 0;
  while (g.phase !== 'over' && guard++ < 5000) {
    if (guard % 1 === 0 && g.phase === 'turn') {
      const power = 0.72 + Math.random() * 0.16;
      const angle = (Math.random() - 0.5) * 0.22;
      const spin = (Math.random() - 0.5) * 0.5;
      g.throwBall(g.currentPlayer.id, { power, angle, spin });
    }
    g.update(1 / 60);
  }
  const rows = g.players.map(p => {
    const frames = computeFrames(p.rolls);
    const last = frames[9] ? frames[9].total : null;
    return `${p.name}:${last} (${p.rolls.join(',')})`;
  });
  totals.push(g.players[0].rolls);
  console.log(rows.join('   |   '));
}

console.log('\n--- skor fonksiyonu kontrolu ---');
const cases = [
  [[10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 10], 300],
  [[9, 1, 9, 1, 9, 1, 9, 1, 9, 1, 9, 1, 9, 1, 9, 1, 9, 1, 9, 1, 9], 190],
  [[10, 9, 1, 10, 0, 0, 10, 10, 10, 10, 10, 10, 10, 10], 230],
  [[10, 10, 10, 10, 10, 10, 10, 10, 10, 10, 9, 1], 289],
  [[5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 150],
  [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0],
];
for (const [rolls, expected] of cases) {
  const f = computeFrames(rolls);
  const got = f[f.length - 1].total;
  console.log(got === expected ? 'OK  ' : 'FAIL', got, 'beklenen', expected);
}
