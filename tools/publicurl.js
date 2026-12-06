'use strict';
/* Yayin adresi (alan adi) dogrulama */
const WebSocket = require('ws');
const WS = process.env.WS || 'ws://127.0.0.1:8080/ws';
const ws = new WebSocket(WS);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let got = {};
ws.on('message', raw => {
  const m = JSON.parse(String(raw));
  if (m.t === 'room') got.room = m;
  if (m.t === 'lobby') got.lobby = m;
});
ws.on('open', async () => {
  ws.send(JSON.stringify({ t: 'host' }));
  await sleep(1200);
  console.log('oda      :', got.room && got.room.code);
  console.log('joinUrl  :', got.room && got.room.joinUrl);
  console.log('qr var   :', !!(got.room && got.room.qr && got.room.qr.length > 100));
  console.log('lobide   :', got.lobby && got.lobby.joinUrl);
  const ok = got.room && /^https:\/\/bowling-ydv6\.onrender\.com\/t\?oda=\d{4}$/.test(got.room.joinUrl);
  console.log(ok ? 'SONUC: OK (alan adi)' : 'SONUC: HATALI');
  ws.close();
  setTimeout(() => process.exit(ok ? 0 : 1), 200);
});
ws.on('error', e => { console.error('HATA', e.message); process.exit(1); });
