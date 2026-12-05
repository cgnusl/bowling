'use strict';
/* Uctan uca akis testi: node tools/e2e.js */
const WebSocket = require('ws');
const URL = process.env.URL || 'ws://127.0.0.1:8080/ws';

function client() {
  const ws = new WebSocket(URL);
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    const i = waiters.findIndex(w => w.match(m));
    if (i >= 0) { const w = waiters.splice(i, 1)[0]; w.resolve(m); }
    else inbox.push(m);
  });
  return {
    ws,
    send: o => ws.send(JSON.stringify(o)),
    open: () => new Promise(r => ws.on('open', r)),
    next: (match, timeout = 3000) => new Promise((resolve, reject) => {
      const i = inbox.findIndex(match);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
      const to = setTimeout(() => reject(new Error('timeout')), timeout);
      waiters.push({ match, resolve: m => { clearTimeout(to); resolve(m); } });
    }),
    dump: () => inbox.slice(),
  };
}

(async () => {
  const host = client();
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');
  console.log('oda:', room.code);

  const phone = client();
  await phone.open();
  phone.send({ t: 'join', code: room.code, name: 'Ali' });
  const joined = await phone.next(m => m.t === 'joined' || m.t === 'joinError');
  console.log('katildi:', joined.t, joined.name || joined.error);

  const lobby = await host.next(m => m.t === 'lobby' && m.players.length === 1);
  console.log('lobi oyuncu:', lobby.players.map(p => p.name).join(','));

  host.send({ t: 'start' });
  const st1 = await host.next(m => m.t === 'state' && m.phase === 'turn');
  console.log('basladi, sira:', st1.current, 'frame', st1.frameNo);

  phone.send({ t: 'aim', power: 0.8, angle: 0.1, spin: 0.2 });
  const aimState = await host.next(m => m.t === 'state' && m.aim);
  console.log('aim gorunur:', !!aimState.aim, aimState.aim && aimState.aim.power);

  phone.send({ t: 'throw', power: 0.85, angle: 0.18, spin: 0 });
  const rolled = await host.next(m => m.t === 'state' && m.phase === 'roll', 3000);
  console.log('atis basladi, top aktif:', rolled.ball.active);

  let result = await host.next(m => m.t === 'state' && m.phase === 'turn', 9000);
  console.log('1. atis sonuc, faz:', result.phase, 'skorlar:', JSON.stringify(result.players.map(p => p.rolls)));

  // ikinci atis
  phone.send({ t: 'throw', power: 0.9, angle: -0.15, spin: 0.4 });
  result = await host.next(m => m.t === 'state' && m.phase === 'turn', 12000);
  console.log('2. atis sonuc, faz:', result.phase, 'rolls:', JSON.stringify(result.players.map(p => p.rolls)), 'frame:', result.frameNo);

  // hizli oyun: 2 frame daha
  for (let i = 0; i < 6; i++) {
    phone.send({ t: 'throw', power: 0.85, angle: (Math.random() - 0.5) * 0.3, spin: Math.random() - 0.5 });
    try {
      result = await host.next(m => m.t === 'state' && (m.phase === 'turn' || m.phase === 'over'), 15000);
    } catch (e) { console.log('bekleme zaman asimi'); break; }
    if (result.phase === 'over') break;
    console.log('  atis', i + 3, 'rolls:', JSON.stringify(result.players.map(p => p.rolls)), 'frame:', result.frameNo);
  }

  console.log('SON durum faz:', result.phase);
  host.ws.close(); phone.ws.close();
  setTimeout(() => process.exit(0), 200);
})().catch(e => { console.error('HATA:', e.message); process.exit(1); });
