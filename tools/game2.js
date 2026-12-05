'use strict';
/* Iki oyunculu tam oyun: oyun sonu ve skorlar */
const WebSocket = require('ws');
const URL = process.env.URL || 'ws://127.0.0.1:8080/ws';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client(onState) {
  const ws = new WebSocket(URL);
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.t === 'state' && onState) onState(m);
    const i = waiters.findIndex(w => w.match(m));
    if (i >= 0) { const w = waiters.splice(i, 1)[0]; w.resolve(m); }
  });
  return {
    ws, send: o => ws.send(JSON.stringify(o)),
    open: () => new Promise(r => ws.on('open', r)),
    next: (match, timeout = 15000) => new Promise((resolve, reject) => {
      const i = inbox.findIndex(match);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
      const to = setTimeout(() => reject(new Error('timeout')), timeout);
      waiters.push({ match, resolve: m => { clearTimeout(to); resolve(m); } });
    }),
  };
}

(async () => {
  let latest = null;
  const host = client(m => { latest = m; });
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');

  const p1 = client(), p2 = client();
  await Promise.all([p1.open(), p2.open()]);
  p1.send({ t: 'join', code: room.code, name: 'Ali' });
  p2.send({ t: 'join', code: room.code, name: 'Veli' });
  const j1 = await p1.next(m => m.t === 'joined');
  const j2 = await p2.next(m => m.t === 'joined');
  console.log('oyuncular:', j1.name, j2.name);

  host.send({ t: 'start' });
  await sleep(800);

  const phones = { [j1.playerId]: p1, [j2.playerId]: p2 };
  let shots = 0;
  const t0 = Date.now();

  while (Date.now() - t0 < 240000) {
    if (!latest) { await sleep(100); continue; }
    if (latest.phase === 'over') break;
    if (latest.phase !== 'turn') { await sleep(120); continue; }

    const phone = phones[latest.current];
    if (!phone) { console.log('bilinmeyen oyuncu'); break; }
    const before = latest;
    const side = Math.random() < 0.5 ? -1 : 1;
    phone.send({ t: 'throw', power: 0.78 + Math.random() * 0.16, angle: side * (0.1 + Math.random() * 0.12), spin: side * Math.random() * 0.3 });
    shots++;
    // durum degisene kadar bekle
    let waited = 0;
    while (latest === before && waited < 8000) { await sleep(60); waited += 60; }
    if (latest === before) { console.log('atis kabul edilmedi (faz:', before.phase, ')'); }
  }

  console.log('atislar:', shots, 'son faz:', latest && latest.phase);
  if (latest) {
    for (const p of latest.players) {
      const last = p.frames[9];
      console.log(`  ${p.name}: ${last && last.total}  (${p.rolls.join(',')})`);
    }
  }
  if (!latest || latest.phase !== 'over') console.log('UYARI: oyun bitmedi');
  host.ws.close(); p1.ws.close(); p2.ws.close();
  setTimeout(() => process.exit(0), 200);
})().catch(e => { console.error('HATA', e.message); process.exit(1); });
