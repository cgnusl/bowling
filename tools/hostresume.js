'use strict';
/* Tablet yenileme: oda kodu korunuyor mu? */
const WebSocket = require('ws');
const sleep = ms => new Promise(r => setTimeout(r, ms));

function client() {
  const ws = new WebSocket('ws://127.0.0.1:8080/ws');
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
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
  };
}

(async () => {
  let host = client();
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');
  console.log('oda acildi:', room.code);

  const phone = client();
  await phone.open();
  phone.send({ t: 'join', code: room.code, name: 'Ali' });
  const joined = await phone.next(m => m.t === 'joined');
  console.log('telefon katildi:', joined.name);

  host.send({ t: 'start' });
  await sleep(900);

  // tablet yenilendi
  host.ws.close();
  const away = await phone.next(m => m.t === 'hostAway', 6000);
  console.log('telefon goruyor: tablet koptu');

  await sleep(400);
  host = client();
  await host.open();
  host.send({ t: 'host', code: room.code });
  const back = await host.next(m => m.t === 'room', 6000);
  console.log('yeniden baglandi, ayni kod mu:', back.code === room.code, 'resumed:', !!back.resumed);
  const state = await host.next(m => m.t === 'state', 4000);
  console.log('oyun durumu korundu:', state.phase, 'oyuncu:', state.players.map(p => p.name).join(','));
  await phone.next(m => m.t === 'hostBack', 5000);
  console.log('telefon bilgilendirildi');

  // atis hala calisiyor
  phone.send({ t: 'throw', power: 0.9, angle: 0.18, spin: 0 });
  const roll = await host.next(m => m.t === 'state' && m.phase === 'roll', 5000);
  console.log('atis calisiyor:', roll.ball.active);

  host.ws.close(); phone.ws.close();
  setTimeout(() => process.exit(0), 200);
})().catch(e => { console.error('HATA', e.message); process.exit(1); });
