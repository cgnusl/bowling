'use strict';
/* CDP ile ekran goruntusu + konsol hatalari: node tools/shot.js */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');

const CHROME = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const OUT = path.join(process.env.TEMP || '.', 'opencode', 'nb_shot');
const PORT = 9000 + (process.pid % 800);
const url = process.argv[2] || 'http://localhost:8080/';
const name = process.argv[3] || 'shot';
const pre = process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) : null;

fs.mkdirSync(OUT, { recursive: true });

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
  const args = [
    '--headless=new', '--no-sandbox', '--disable-gpu-sandbox',
    '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader',
    '--hide-scrollbars', '--mute-audio', '--ignore-certificate-errors', '--allow-insecure-localhost',
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${path.join(OUT, 'profile_' + process.pid)}`,
    pre && pre.width ? `--window-size=${pre.width},${pre.height}` : '--window-size=1280,800',
    'about:blank',
  ];
  const child = spawn(CHROME, args, { stdio: 'ignore' });
  let list = null;
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 400));
    try { list = await getJson('/json/list'); break; } catch (e) {}
  }
  if (!list) { console.log('tarayici baslamadi'); child.kill(); process.exit(1); }
  const target = list.find(t => t.type === 'page');
  const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 64 * 1024 * 1024 });
  let id = 0;
  const pending = new Map();
  const logs = [];
  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled') {
      logs.push(m.params.type + ': ' + m.params.args.map(a => a.value !== undefined ? a.value : (a.description || a.type)).join(' '));
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push('EXC: ' + (d.exception ? d.exception.description : d.text));
    }
    if (m.method === 'Log.entryAdded') logs.push('LOG ' + m.params.entry.level + ': ' + m.params.entry.text);
  });
  await new Promise(r => ws.on('open', r));
  const cmd = (method, params) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  await cmd('Runtime.enable');
  await cmd('Log.enable');
  await cmd('Page.enable');
  if (pre && pre.width) {
    await cmd('Emulation.setDeviceMetricsOverride', { width: pre.width, height: pre.height, deviceScaleFactor: 1, mobile: !!pre.mobile });
  }
  await cmd('Page.navigate', { url });
  await new Promise(r => setTimeout(r, pre && pre.wait ? pre.wait : 4500));

  if (pre && pre.script) {
    const r = await cmd('Runtime.evaluate', { expression: pre.script, awaitPromise: true, returnByValue: true });
    if (r.result && r.result.result && r.result.result.value !== undefined) console.log('eval:', JSON.stringify(r.result.result.value));
    if (r.result && r.result.exceptionDetails) console.log('evalErr:', JSON.stringify(r.result.exceptionDetails));
    await new Promise(r2 => setTimeout(r2, pre.after || 4000));
  }

  if (pre && pre.steps) {
    for (const step of pre.steps) {
      if (step.script) {
        const r = await cmd('Runtime.evaluate', { expression: step.script, awaitPromise: true, returnByValue: true });
        if (r.result && r.result.exceptionDetails) console.log('stepErr:', step.script.slice(0, 40), JSON.stringify(r.result.exceptionDetails.exception || r.result.exceptionDetails));
        else if (r.result && r.result.result && r.result.result.value !== undefined) console.log('step:', r.result.result.value);
      }
      await new Promise(r2 => setTimeout(r2, step.wait || 500));
      if (step.name) {
        const s = await cmd('Page.captureScreenshot', { format: 'png' });
        const f = path.join(OUT, step.name + '.png');
        fs.writeFileSync(f, Buffer.from(s.result.data, 'base64'));
        console.log('kaydedildi:', f);
      }
    }
  }

  const shot = await cmd('Page.captureScreenshot', { format: 'png' });
  const file = path.join(OUT, name + '.png');
  fs.writeFileSync(file, Buffer.from(shot.result.data, 'base64'));
  console.log('kaydedildi:', file);

  const metrics = await cmd('Runtime.evaluate', { expression: 'JSON.stringify({w:innerWidth,h:innerHeight})', returnByValue: true });
  console.log('viewport:', metrics.result.result.value);
  if (logs.length) console.log('\n--- konsol ---\n' + logs.slice(0, 60).join('\n'));
  ws.close();
  child.kill();
  setTimeout(() => process.exit(0), 300);
})();
