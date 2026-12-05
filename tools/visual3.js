'use strict';
/* Gorsel test: kuka durumu telefonda + tablet duraklatma ekrani */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const CHROME = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(process.env.TEMP || '.', 'opencode', 'nb_shot');
const PORT = 9100 + (process.pid % 700);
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
  };
}

async function openPage(url, profile, width, height) {
  const child = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader',
    '--ignore-certificate-errors', '--allow-insecure-localhost',
    '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', '--mute-audio',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(OUT, profile + '_' + process.pid)}`,
    `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });

  let list = null;
  for (let i = 0; i < 50; i++) { await sleep(350); try { list = await getJson('/json/list'); if (list && list.length) break; } catch (e) {} }
  const target = list.find(t => t.type === 'page');
  const cdp = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
  let id = 0; const pending = new Map(); const logs = [];
  cdp.on('message', raw => {
    const m = JSON.parse(String(raw));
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
  await cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  await cmd('Page.navigate', { url });
  return { child, cdp, ev, shot, logs, cmd };
}

(async () => {
  const host = hostClient();
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');
  console.log('oda:', room.code);

  const phone = await openPage(`https://127.0.0.1:8440/t?oda=${room.code}`, 'prof_pins', W, H);
  await sleep(2600);

  const tablet = await openPage(`http://127.0.0.1:8080/`, 'prof_tab', 1280, 800);
  await sleep(2500);

  await phone.ev(`document.getElementById('nameInput').value='Kuka';
    document.getElementById('codeInput').value='${room.code}';
    document.getElementById('joinForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true})); 'ok'`);
  await sleep(1600);

  host.send({ t: 'start' });
  await sleep(1800);
  console.log('telefon sira:', await phone.ev("document.getElementById('turnEyebrow').textContent"));

  // sensörü aç (headless'ta requestPermission yok)
  await phone.ev("document.getElementById('btnSensor').click(); 'ok'");
  await sleep(700);
  console.log('sensör:', await phone.ev("document.getElementById('sensorState').textContent"));

  await phone.ev(`window.__fireMotion = (type, obj) => { const e = new Event(type); Object.assign(e, obj); window.dispatchEvent(e); }; 'ok'`);
  // sağa yatır
  await phone.ev("window.__fireMotion('deviceorientation', { alpha: 0, beta: 40, gamma: 24, absolute: false }); 'ok'");
  await sleep(600);

  // salla
  await phone.ev(`(function(){
    const seq = [ [0,0,0], [19,6,4], [27,9,6], [13,4,3], [2,1,1], [0,0,0] ];
    seq.forEach((v,i)=>setTimeout(()=>window.__fireMotion('devicemotion', {
      acceleration: { x: v[0], y: v[1], z: v[2] },
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, interval: 16 }), i*18));
    return 'ok';
  })()`);
  await sleep(1200);
  await phone.shot('pins_rolling');

  // kukalar otursun
  await sleep(4200);
  const ts = await tablet.ev("(() => { const s = window.state; return s ? JSON.stringify({phase:s.phase, standing:s.pins.filter(p=>!p.down).length, down:s.pins.filter(p=>p.down).length}) : 'yok'; })()");
  console.log('tablet durum:', ts);
  const ps = await phone.ev("(() => { const s = window.game; return s && s.pins ? JSON.stringify({standing: s.pins.filter(p=>!p.down).length, down: s.pins.filter(p=>p.down).length}) : 'yok'; })()");
  console.log('telefon pin verisi:', ps || '(global yok - beklenen)');
  await phone.shot('pins_after');
  await tablet.shot('tablet_after');

  // duraklat
  host.send({ t: 'pause' });
  await sleep(1000);
  await tablet.shot('tablet_paused');
  await phone.shot('phone_paused');
  console.log('telefon baslik:', await phone.ev("document.getElementById('turnTitle').textContent"));
  console.log('telefon alt:', await phone.ev("document.getElementById('turnEyebrow').textContent"));

  const errs = [].concat(phone.logs, tablet.logs);
  if (errs.length) console.log('--- konsol ---\n' + errs.slice(0, 8).join('\n'));

  phone.cdp.close(); phone.child.kill();
  tablet.cdp.close(); tablet.child.kill();
  host.send({ t: 'resume' });
  host.ws.close();
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('HATA', e); process.exit(1); });
