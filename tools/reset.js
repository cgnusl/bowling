'use strict';
/* Yeniden oyna akisi: oyun bitince reset -> lobi -> tekrar basla */
const WebSocket = require('ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client(onState) {
  const ws = new WebSocket('ws://127.0.0.1:8080/ws');
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.t === 'state' && onState) onState(m);
    const i = waiters.findIndex(w => w.match(m));
    if (i >= 0) { const w = waiters.splice(i, 1)[0]; w.resolve(m); } else inbox.push(m);
  });
  return {
    ws, send: o => ws.send(JSON.stringify(o)),
    open: () => new Promise(r => ws.on('open', r)),
    next: (match, timeout = 12000) => new Promise((resolve, reject) => {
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

  // 2 telefon + 1 tablet oyuncusu
  const p1 = client(), p2 = client();
  await Promise.all([p1.open(), p2.open()]);
  p1.send({ t: 'join', code: room.code, name: 'Ali' });
  p2.send({ t: 'join', code: room.code, name: 'Veli' });
  const j1 = await p1.next(m => m.t === 'joined');
  await p2.next(m => m.t === 'joined');
  host.send({ t: 'addLocal' });
  await host.next(m => m.t === 'lobby' && m.players.some(p => p.local));

  // hizli bitis: her atisi 10 kuka yapacak sekilde degil, sadece 2 frame oyna
  host.send({ t: 'start' });
  await sleep(700);
  const phones = { [j1.playerId]: p1 };
  for (let i = 0; i < 6; i++) {
    const cur = latest && latest.current;
    const ph = phones[cur] || p2;
    ph.send({ t: 'throw', power: 0.9, angle: 0.18, spin: 0 });
    await sleep(2600);
  }
  console.log('ara faz:', latest && latest.phase, 'frame:', latest && latest.frameNo);

  // reset
  host.send({ t: 'reset' });
  await host.next(m => m.t === 'lobby');
  await sleep(500);
  console.log('reset sonrasi faz:', latest && latest.phase, 'oyuncu sayisi:', latest && latest.players.length,
    'local:', latest && latest.players.filter(p => p.local).length);

  // tekrar baslat
  host.send({ t: 'start' });
  await sleep(1200);
  console.log('yeniden basladi faz:', latest && latest.phase, 'sira:', latest && latest.current, 'frame:', latest && latest.frameNo);
  console.log('roller temiz mi:', latest && latest.players.every(p => p.rolls.length === 0) ? 'EVET' : 'HAYIR');

  host.ws.close(); p1.ws.close(); p2.ws.close();
  setTimeout(() => process.exit(0), 200);
})().catch(e => { console.error('HATA', e.message); process.exit(1); });

