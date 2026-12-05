'use strict';
/* Telefon kumanda testi: node tools/phone.js  (oda acar, oyunu baslatir, ekran alir) */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const CHROME = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(process.env.TEMP || '.', 'opencode', 'nb_shot');
const PORT = 9000 + ((process.pid + 137) % 800);
const W = Number(process.env.W || 390);
const H = Number(process.env.H || 844);
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));

function wsClient(url) {
  const ws = new WebSocket(url);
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
    next: (match, timeout = 4000) => new Promise((resolve, reject) => {
      const i = inbox.findIndex(match);
      if (i >= 0) return resolve(inbox.splice(i, 1)[0]);
      const to = setTimeout(() => reject(new Error('timeout')), timeout);
      waiters.push({ match, resolve: m => { clearTimeout(to); resolve(m); } });
    }),
  };
}

function getJson(p) {
  return new Promise((res, rej) => {
    http.get({ host: '127.0.0.1', port: PORT, path: p }, r => {
      let b = '';
      r.on('data', d => b += d);
      r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
    }).on('error', rej);
  });
}

(async () => {
  const host = wsClient('ws://127.0.0.1:8080/ws');
  await host.open();
  host.send({ t: 'host' });
  const room = await host.next(m => m.t === 'room');
  console.log('oda:', room.code);

  const args = [
    '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader',
    '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', '--mute-audio', '--ignore-certificate-errors', '--allow-insecure-localhost',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(OUT, 'profile_phone_' + process.pid)}`,
    `--window-size=${W},${H}`, 'about:blank',
  ];
  const child = spawn(CHROME, args, { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 40; i++) {
    await sleep(400);
    try { list = await getJson('/json/list'); break; } catch (e) {}
  }
  const target = list.find(t => t.type === 'page');
  const cdp = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
  let id = 0;
  const pending = new Map();
  const logs = [];
  cdp.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') logs.push('EXC ' + (m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text));
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push('ERR ' + m.params.args.map(a => a.value || (a.description || '')).join(' '));
  });
  await new Promise(r => cdp.on('open', r));
  const cmd = (method, params) => new Promise(res => { const i = ++id; pending.set(i, res); cdp.send(JSON.stringify({ id: i, method, params })); });
  const evalJs = async (expr) => {
    const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.exceptionDetails) return 'ERR ' + JSON.stringify(r.result.exceptionDetails.exception);
    return r.result && r.result.result ? r.result.result.value : null;
  };
  const shot = async (name) => {
    const s = await cmd('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.result.data, 'base64'));
    console.log('kaydedildi:', name);
  };

  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true });
  await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cmd('Page.navigate', { url: `http://127.0.0.1:8080/t?oda=${room.code}` });
  await sleep(2200);

  await evalJs(`document.getElementById('nameInput').value='Deniz';
    document.getElementById('codeInput').value='${room.code}';
    document.getElementById('joinForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true})); 'ok'`);
  await sleep(1600);
  await shot('phone_joined');

  host.send({ t: 'start' });
  await sleep(1600);
  await shot('phone_turn');

  // savurma hareketi (dokunma)
  await evalJs(`(function(){
    const pad=document.getElementById('pad');const r=pad.getBoundingClientRect();
    const cx=r.left+r.width*0.5, cy=r.top+r.height*0.78;
    const mk=(t,x,y)=>new PointerEvent(t,{pointerId:1,clientX:x,clientY:y,bubbles:true,cancelable:true,pointerType:'touch',isPrimary:true});
    pad.dispatchEvent(mk('pointerdown',cx,cy));
    for(let i=1;i<=9;i++){ pad.dispatchEvent(mk('pointermove',cx+i*1.5,cy-i*24)); }
    window.__pendingUp = ()=>pad.dispatchEvent(mk('pointerup',cx+14,cy-216));
    return 'aiming';
  })()`);
  await sleep(500);
  await shot('phone_aim');
  await evalJs('window.__pendingUp(); "up"');
  await sleep(1300);
  await shot('phone_result');

  const st = await evalJs(`JSON.stringify({players: [...document.querySelectorAll('#scoreStrip .sc')].map(e=>e.textContent), title: document.getElementById('turnTitle').textContent, lock: !document.getElementById('padLock').classList.contains('hidden'), res: document.getElementById('resultPop').className})`);
  console.log('durum:', st);
  if (logs.length) console.log('--- konsol ---\n' + logs.slice(0, 20).join('\n'));

  cdp.close(); child.kill(); host.ws.close();
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('HATA', e); process.exit(1); });
