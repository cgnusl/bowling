'use strict';
/* Uctan uca gorsel test: gercek tablet sayfasi + 2 telefon, tam oyun, ekranlar */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const CHROME = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(process.env.TEMP || '.', 'opencode', 'nb_shot');
const PORT = 9000 + ((process.pid + 313) % 800);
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

function phone() {
  const ws = new WebSocket('ws://127.0.0.1:8080/ws');
  const inbox = [];
  const waiters = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    const i = waiters.findIndex(w => w.match(m));
    if (i >= 0) { const w = waiters.splice(i, 1)[0]; w.resolve(m); }
    else inbox.push(m);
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
  const child = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--enable-unsafe-swiftshader',
    '--use-gl=angle', '--use-angle=swiftshader', '--hide-scrollbars', '--mute-audio', '--ignore-certificate-errors', '--allow-insecure-localhost',
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(OUT, 'profile_over_' + process.pid)}`,
    '--window-size=1280,800', 'about:blank',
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
    if (r.result && r.result.exceptionDetails) return { err: r.result.exceptionDetails.exception };
    return r.result && r.result.result ? r.result.result.value : null;
  };
  const shot = async (name) => {
    const s = await cmd('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(s.result.data, 'base64'));
    console.log('ekran:', name);
  };

  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Page.navigate', { url: 'http://127.0.0.1:8080/' });

  // modul yuklenmesi + WebGL acilisi yavas olabilir: oda kodunu bekle
  let code = null;
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    code = await ev("document.getElementById('roomCode').textContent");
    if (code && /^\d{4}$/.test(code)) break;
    code = null;
  }
  console.log('oda:', code);
  if (!code) { console.log('oda acilmadi'); process.exit(1); }
  await sleep(800);

  const p1 = phone(), p2 = phone();
  await Promise.all([p1.open(), p2.open()]);
  p1.send({ t: 'join', code, name: 'Ali' });
  p2.send({ t: 'join', code, name: 'Veli' });
  const j1 = await p1.next(m => m.t === 'joined');
  const j2 = await p2.next(m => m.t === 'joined');
  await sleep(600);
  await shot('flow_lobby');

  await ev("document.getElementById('btnStart').click(); 'ok'");
  await sleep(1500);

  const phones = { [j1.playerId]: p1, [j2.playerId]: p2 };
  const t0 = Date.now();
  let shots = 0;
  let lastPhase = '';

  while (Date.now() - t0 < 240000) {
    const st = await ev('window.state ? {phase: window.state.phase, current: window.state.current, frameNo: window.state.frameNo} : null');
    if (!st) { await sleep(150); continue; }
    if (st.phase === 'over') break;
    if (st.phase !== 'turn') { await sleep(120); continue; }
    const ph = phones[st.current];
    if (!ph) { await sleep(150); continue; }
    const side = Math.random() < 0.5 ? -1 : 1;
    ph.send({ t: 'throw', power: 0.8 + Math.random() * 0.15, angle: side * (0.1 + Math.random() * 0.1), spin: side * Math.random() * 0.25 });
    shots++;
    await sleep(140);

    // birkac ara ekran
    if (shots === 2) {
      let guard = 0;
      while (guard++ < 60) {
        const ph = await ev('window.state && window.state.phase');
        if (ph === 'settle' || ph === 'result') break;
        await sleep(80);
      }
      await sleep(420);
      await shot('flow_roll');
    }
    if (st.frameNo === 5 && lastPhase !== 'frame5') { lastPhase = 'frame5'; await sleep(900); await shot('flow_frame5'); }
  }

  const fin = await ev('window.state ? {phase: window.state.phase, players: window.state.players.map(p => ({n: p.name, t: p.frames[9] && p.frames[9].total}))} : null');
  console.log('atislar:', shots, 'son:', JSON.stringify(fin));
  await sleep(1800);
  await shot('flow_over');
  const over = await ev("JSON.stringify({overShown: !document.getElementById('gameover').classList.contains('hidden'), winner: document.getElementById('winnerText').textContent})");
  console.log('oyun sonu ekrani:', over);
  if (logs.length) console.log('--- konsol ---\n' + logs.slice(0, 12).join('\n'));

  cdp.close(); child.kill(); p1.ws.close(); p2.ws.close();
  setTimeout(() => process.exit(0), 300);
})().catch(e => { console.error('HATA', e); process.exit(1); });
