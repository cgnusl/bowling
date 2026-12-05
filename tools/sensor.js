'use strict';
/* Sallayarak atma testi: sensör olaylarini taklit eder (CDP) */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const CHROME = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(process.env.TEMP || '.', 'opencode', 'nb_shot');
const PORT = 9000 + (process.pid % 800);
const W = 390, H = 844;
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

function getJson(p) {
  return new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, r => {
      let b = ''; r.on('data', d => b += d);
      r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

function hostClient() {
  const ws = new WebSocket('ws://127.0.0.1:8080/ws');
  const inbox = []; const waiters = [];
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
  const host = hostClient();
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');
  console.log('oda:', room.code);

  const child = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader',
    '--ignore-certificate-errors', '--allow-insecure-localhost',
    '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', '--mute-audio',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(OUT, 'prof_sensor_' + process.pid)}`,
    `--window-size=${W},${H}`, 'about:blank',
  ], { stdio: 'ignore' });

  let list = null;
  for (let i = 0; i < 40; i++) { await sleep(400); try { list = await getJson('/json/list'); break; } catch (e) {} }
  const target = list.find(t => t.type === 'page');
  const cdp = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
  let id = 0; const pending = new Map(); const logs = [];
  cdp.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : ''));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('ERR ' + m.params.args.map(a => a.value || '').join(' '));
  });
  await new Promise(r => cdp.on('open', r));
  const cmd = (method, params) => new Promise(res => { const i = ++id; pending.set(i, res); cdp.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => {
    const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) return { err: (r.result.exceptionDetails.exception || {}).description };
    return r.result && r.result.result ? r.result.result.value : null;
  };
  const shot = async (name) => {
    const s = await cmd('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.result.data, 'base64'));
    console.log('ekran:', name);
  };

  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
  await cmd('Page.navigate', { url: `https://127.0.0.1:8440/t?oda=${room.code}` });
  await sleep(2500);

  await ev(`document.getElementById('nameInput').value='Sallayan';
    document.getElementById('codeInput').value='${room.code}';
    document.getElementById('joinForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true})); 'ok'`);
  await sleep(1500);
  console.log('katildi:', await ev("document.getElementById('meName').textContent"));

  host.send({ t: 'start' });
  await sleep(1600);
  console.log('sira bende:', await ev("document.getElementById('turnEyebrow').textContent"));

  // sensörü aç (headless'ta izin fonksiyonu yok -> dogrudan)
  await ev("document.getElementById('btnSensor').click(); 'clicked'");
  await sleep(700);
  console.log('sensör durumu:', await ev("document.getElementById('sensorState').textContent"));
  await shot('sensor_on');

  // sağa yatırma (gamma pozitif) + sallama
  await ev(`(function(){
    const fire = (type, obj) => {
      const e = new Event(type);
      Object.assign(e, obj);
      window.dispatchEvent(e);
    };
    window.__fireMotion = fire;
    return 'hazir';
  })()`);

  // eğim: sağa yatır
  await ev(`window.__fireMotion('deviceorientation', { alpha: 0, beta: 40, gamma: 22, absolute: false }); 'tilt'`);
  await sleep(500);
  await shot('sensor_tilt');
  console.log('aim gonderildi mi (yön):', await ev("(function(){const c=document.querySelector('.mini');return c? 'canvas var':'yok';})()"));

  // sallama: yüksek ivme serisi
  await ev(`(function(){
    const seq = [ [0,0,0], [18,6,4], [26,9,6], [12,4,3], [2,1,1], [0,0,0] ];
    seq.forEach((v,i)=>setTimeout(()=>{
      window.__fireMotion('devicemotion', {
        acceleration: { x: v[0], y: v[1], z: v[2] },
        accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
        interval: 16,
      });
    }, i*18));
    return 'sallandi';
  })()`);
  await sleep(1400);
  await shot('sensor_thrown');

  const st = await ev("JSON.stringify({phase: window.__phase})");
  const hostState = await host.next(m => m.t === 'state' && (m.phase === 'roll' || m.phase === 'settle'), 6000).catch(() => null);
  if (hostState) {
    console.log('SALLAMA ATIS OLDU -> faz:', hostState.phase, 'top aktif:', hostState.ball.active, 'top x:', hostState.ball.x);
  } else {
    const cur = await host.next(m => m.t === 'state', 3000).catch(() => null);
    console.log('atis gelmedi. faz:', cur && cur.phase, 'top:', cur && JSON.stringify(cur.ball));
  }
  await sleep(3500);
  const after = await host.next(m => m.t === 'state' && m.phase === 'turn', 10000).catch(() => null);
  console.log('sonuc rolls:', after && JSON.stringify(after.players.map(p => p.rolls)));

  if (logs.length) console.log('--- konsol ---\n' + logs.slice(0, 10).join('\n'));
  cdp.close(); child.kill(); host.ws.close();
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('HATA', e); process.exit(1); });
