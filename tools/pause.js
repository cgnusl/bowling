'use strict';
/* Duraklat / bitir / canli kuka verisi protokol testi */
const WebSocket = require('ws');
const BASE = process.env.BASE || 'ws://127.0.0.1:8080/ws';

function client() {
  const ws = new WebSocket(BASE);
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(String(raw));
    const i = waiters.findIndex(w => w.match(m));
    if (i >= 0) { const w = waiters.splice(i, 1)[0]; w.resolve(m); }
    else inbox.push(m);
  });
  return {
    ws,
    send: o => ws.send(JSON.stringify(o)),
    open: () => new Promise((r, j) => { ws.once('open', r); ws.once('error', j); }),
    next: (match, timeout = 6000) => new Promise((resolve, reject) => {
      const i = inbox.findIndex(match);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
      const to = setTimeout(() => reject(new Error('timeout')), timeout);
      waiters.push({ match, resolve: m => { clearTimeout(to); resolve(m); } });
    }),
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const host = client();
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');
  console.log('oda:', room.code);

  const ctl = client();
  await ctl.open();
  ctl.send({ t: 'join', code: room.code, name: 'Test' });
  const joined = await ctl.next(m => m.t === 'joined');
  console.log('katildi:', joined.name, joined.playerId);

  host.send({ t: 'start' });
  await ctl.next(m => m.t === 'started');
  const g1 = await ctl.next(m => m.t === 'game');
  console.log('basladi faz:', g1.phase, 'kuka sayisi:', g1.pins && g1.pins.length,
    'ayakta:', g1.pins.filter(p => !p.down).length);

  // sallama atisi gibi bir atis yap
  host.send({ t: 'pause' });
  const pausedHost = await host.next(m => m.t === 'state' && m.paused === true);
  const pausedCtl = await ctl.next(m => m.t === 'paused' && m.paused === true);
  console.log('duraklatildi -> host:', pausedHost.paused, 'telefon:', pausedCtl.paused);

  // duraklatilmisken atis reddedilmeli
  ctl.send({ t: 'throw', power: 0.8, angle: 0, spin: 0 });
  let rejected = true;
  const thrown = await ctl.next(m => m.t === 'game' && m.phase === 'roll', 1200).catch(() => null);
  if (thrown) rejected = false;
  console.log('duraklatilmisken atis reddedildi:', rejected);

  host.send({ t: 'resume' });
  const resumed = await host.next(m => m.t === 'state' && m.paused === false);
  console.log('devam etti:', resumed.paused === false);

  ctl.send({ t: 'throw', power: 0.9, angle: 0.3, spin: 0 });
  await ctl.next(m => m.t === 'thrown');
  const rolling = await ctl.next(m => m.t === 'game' && m.phase === 'roll');
  console.log('atis basladi, faz:', rolling.phase, 'top aktif:', rolling.ball.active);

  // atisin oturmasi icin bekle, sonra bitir
  await sleep(4200);
  host.send({ t: 'endGame' });
  const over = await ctl.next(m => m.t === 'game' && m.phase === 'over', 6000);
  console.log('elle bitirildi, faz:', over.phase);
  const overEvents = await host.next(m => m.t === 'state' && m.phase === 'over', 3000);
  console.log('tablet de bitti:', overEvents.phase === 'over');

  ctl.ws.close(); host.ws.close();
  setTimeout(() => process.exit(0), 200);
})().catch(e => { console.error('HATA', e); process.exit(1); });
