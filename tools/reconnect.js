'use strict';
/* Baglanti kopma / yeniden baglanma / sira atlama testi */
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
  const host = client();
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');

  let p1 = client();
  await p1.open();
  p1.send({ t: 'join', code: room.code, name: 'Ali' });
  const j1 = await p1.next(m => m.t === 'joined');
  console.log('katildi:', j1.name);

  host.send({ t: 'start' });
  await host.next(m => m.t === 'state' && m.phase === 'turn');
  console.log('oyun basladi');

  // telefonu kopar (sira beklerken)
  p1.ws.close();
  const offline = await host.next(m => m.t === 'state' && m.players.some(p => p.connected === false), 6000);
  console.log('tablet goruyor - baglanti koptu:', offline.players.map(p => `${p.name}:${p.connected}`).join(','));

  // ayni kimlikle yeniden baglan
  p1 = client();
  await p1.open();
  p1.send({ t: 'join', code: room.code, name: 'Ali', playerId: j1.playerId });
  const re = await p1.next(m => m.t === 'joined' || m.t === 'joinError');
  console.log('yeniden baglandi:', re.t, re.rejoined === true ? '(ayni oyuncu)' : re.error);

  const back = await host.next(m => m.t === 'state' && m.players.every(p => p.connected !== false), 6000);
  console.log('durum geri geldi:', back.players.map(p => p.name).join(','));

  // atis hala yapilabiliyor mu
  p1.send({ t: 'throw', power: 0.9, angle: 0.18, spin: 0 });
  const roll = await host.next(m => m.t === 'state' && m.phase === 'roll', 5000);
  console.log('atis kabul edildi:', roll.ball.active);
  await host.next(m => m.t === 'state' && m.phase === 'turn', 12000);

  // sirada kopar, tablet atlar
  p1.ws.close();
  await host.next(m => m.t === 'state' && m.phase === 'turn' && m.players.some(p => p.connected === false), 6000);
  host.send({ t: 'skip' });
  const after = await host.next(m => m.t === 'state' && m.phase === 'turn' && m.players.some(p => p.rolls.length > 0), 6000);
  console.log('atla sonrasi rolls:', JSON.stringify(after.players.map(p => p.rolls)));

  host.ws.close();
  setTimeout(() => process.exit(0), 200);
})().catch(e => { console.error('HATA', e.message); process.exit(1); });

