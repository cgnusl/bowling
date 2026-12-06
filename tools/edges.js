'use strict';
/* En sag / en sol kuka vurulabiliyor mu? */
const WebSocket = require('ws');
const BASE = 'ws://127.0.0.1:8080/ws';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client() {
  const ws = new WebSocket(BASE);
  const inbox = []; const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(String(raw));
    const i = waiters.findIndex(w => w.match(m));
    if (i >= 0) { const w = waiters.splice(i, 1)[0]; w.resolve(m); } else inbox.push(m);
  });
  return {
    ws, send: o => ws.send(JSON.stringify(o)),
    open: () => new Promise(r => ws.on('open', r)),
    next: (match, timeout = 8000) => new Promise((resolve, reject) => {
      const i = inbox.findIndex(match);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
      const to = setTimeout(() => reject(new Error('timeout')), timeout);
      waiters.push({ match, resolve: m => { clearTimeout(to); resolve(m); } });
    }),
    // biriken mesajlari bosalt, eslesen sonuncuyu dondur
    drain: (match) => {
      let last = null;
      for (let i = inbox.length - 1; i >= 0; i--) {
        if (match(inbox[i])) { last = inbox[i]; break; }
      }
      inbox.length = 0;
      return last;
    },
  };
}

async function shot(angle, power) {
  const host = client(); await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');
  const ctl = client(); await ctl.open();
  ctl.send({ t: 'join', code: room.code, name: 'A' });
  await ctl.next(m => m.t === 'joined');
  host.send({ t: 'start' });
  await ctl.next(m => m.t === 'started');
  await sleep(600);
  host.drain(() => true);
  ctl.send({ t: 'throw', power, angle, spin: 0 });
  await ctl.next(m => m.t === 'thrown', 2000).catch(() => null);

  let best = [], lastPhase = '';
  for (let i = 0; i < 60; i++) {
    await sleep(150);
    const m = host.drain(x => x.t === 'state');
    if (!m) continue;
    lastPhase = m.phase;
    const d = m.pins.filter(p => p.down).map(p => p.n);
    if (d.length > best.length) best = d;
    if (m.phase === 'turn' && m.players[0].rolls.length) break;
  }
  const rolls = await host.drain(x => x.t === 'state');
  const res = {
    angle, power, down: best, phase: lastPhase,
    rolls: rolls && rolls.players[0].rolls,
  };
  ctl.ws.close(); host.ws.close();
  return res;
}

(async () => {
  // Ekran yonu: dunya -X = ekranin sagi. 7 numarali kuka EN SAGDA, 10 EN SOLDA.
  const right = await shot(1, 0.9);
  console.log('SAGA tam (angle 1): düsen', JSON.stringify(right.down), 'rolls', JSON.stringify(right.rolls));
  console.log(right.down.includes(7) ? '  -> EN SAGDAKI kuka (7) DUSTU' : '  -> EN SAGDAKI kuka (7) DUSMEDI');

  const left = await shot(-1, 0.9);
  console.log('SOLA tam (angle -1): düsen', JSON.stringify(left.down), 'rolls', JSON.stringify(left.rolls));
  console.log(left.down.includes(10) ? '  -> EN SOLDAKI kuka (10) DUSTU' : '  -> EN SOLDAKI kuka (10) DUSMEDI');

  const midRight = await shot(0.9, 0.6);
  console.log('SAGA 0.9 / orta güç: düsen', JSON.stringify(midRight.down), 'rolls', JSON.stringify(midRight.rolls));
  setTimeout(() => process.exit(0), 200);
})().catch(e => { console.error('HATA', e.message); process.exit(1); });
