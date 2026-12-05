'use strict';
/* Gorsel test: kuka panosu + tablet duraklatma (ayni oda) */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const CHROME = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(process.env.TEMP || '.', 'opencode', 'nb_shot');
const PORT = 9200 + (process.pid % 500);
const sleep = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

function getJson(p, port) {
  return new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port, path: p }, r => {
      let b = ''; r.on('data', d => b += d);
      r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

async function openPage(url, profile, width, height, port) {
  const DEBUG_PORT = port;
  const child = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader',
    '--ignore-certificate-errors', '--allow-insecure-localhost',
    '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', '--mute-audio',
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${path.join(OUT, profile + '_' + process.pid)}`,
    `--window-size=${width},${height}`, 'about:blank',
  ], { stdio: 'ignore' });

  let list = null;
  for (let i = 0; i < 50; i++) { await sleep(350); try { list = await getJson('/json/list', DEBUG_PORT); if (list && list.length) break; } catch (e) {} }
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
  // 1) tablet odayi acar
  const tablet = await openPage('http://127.0.0.1:8080/', 'prof_tab2', 1280, 800, PORT);
  await sleep(3000);
  let code = '----';
  for (let i = 0; i < 12 && !/^\d{4}$/.test(code); i++) {
    await sleep(800);
    code = String(await tablet.ev("document.getElementById('roomCode').textContent.trim()") || '').trim();
  }
  console.log('tablet odasi:', code, 'url:', await tablet.ev('location.href'));
  if (!/^\d{4}$/.test(code)) throw new Error('oda kodu alinamadi');

  // 2) telefon ayni odaya katilir
  const phone = await openPage(`https://127.0.0.1:8440/t?oda=${code}`, 'prof_ph2', 390, 844, PORT + 1);
  await sleep(2600);
  await phone.ev(`document.getElementById('nameInput').value='Kuka';
    document.getElementById('codeInput').value='${code}';
    document.getElementById('joinForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true})); 'ok'`);
  await sleep(1700);
  console.log('telefon katildi:', await phone.ev("document.getElementById('meName').textContent"));

  await tablet.ev("document.getElementById('btnStart').click(); 'ok'");
  await sleep(1900);
  console.log('telefon sira:', await phone.ev("document.getElementById('turnEyebrow').textContent"));

  // nisan: hafif saga + guclu atis -> kukalari devir
  await phone.ev("document.getElementById('btnSensor').click(); 'ok'");
  await sleep(500);
  await phone.ev(`window.__fireMotion = (type, obj) => { const e = new Event(type); Object.assign(e, obj); window.dispatchEvent(e); }; 'ok'`);
  await phone.ev("window.__fireMotion('deviceorientation', { alpha: 0, beta: 40, gamma: 26, absolute: false }); 'ok'");
  await sleep(500);

  await phone.ev(`(function(){
    const seq = [ [0,0,0], [22,7,5], [31,11,7], [15,5,4], [3,1,1], [0,0,0] ];
    seq.forEach((v,i)=>setTimeout(()=>window.__fireMotion('devicemotion', {
      acceleration: { x: v[0], y: v[1], z: v[2] },
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 }, interval: 16 }), i*18));
    return 'ok';
  })()`);
  await sleep(1400);
  await phone.shot('v2_rolling');

  // kukalar otursun
  await sleep(5000);
  const ts = await tablet.ev("(() => { const s = window.state; return s ? JSON.stringify({phase:s.phase, frame:s.frameNo, standing:s.pins.filter(p=>!p.down).length}) : 'yok'; })()");
  console.log('tablet:', ts);
  await phone.shot('v2_pins_after');
  await tablet.shot('v2_tablet_game');

  // 3) duraklat
  await tablet.ev("document.getElementById('btnPause').click(); 'ok'");
  await sleep(900);
  console.log('telefon baslik:', await phone.ev("document.getElementById('turnTitle').textContent"));
  console.log('telefon eyebrow:', await phone.ev("document.getElementById('turnEyebrow').textContent"));
  console.log('tablet overlay acik:', await tablet.ev("!document.getElementById('pauseOverlay').classList.contains('hidden')"));
  await tablet.shot('v2_tablet_paused');
  await phone.shot('v2_phone_paused');

  // 4) devam
  await tablet.ev("document.getElementById('btnResume').click(); 'ok'");
  await sleep(800);
  console.log('devam -> overlay kapali:', await tablet.ev("document.getElementById('pauseOverlay').classList.contains('hidden')"));

  const errs = [].concat(phone.logs, tablet.logs);
  if (errs.length) console.log('--- konsol ---\n' + errs.slice(0, 8).join('\n'));

  phone.cdp.close(); phone.child.kill();
  tablet.cdp.close(); tablet.child.kill();
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('HATA', e); process.exit(1); });
