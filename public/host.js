/* NEON BOWL · tablet istemcisi
   - Three.js ile 3D koridor
   - Sunucudan gelen fizik durumunu yumusak sekilde cizer
   - Telefon kumandalarindan gelen atislari gosterir
*/
import * as THREE from './vendor/three.module.min.js';

const $ = (id) => document.getElementById(id);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;

/* ================================================================== */
/*  Ag                                                                 */
/* ================================================================== */
let ws = null;
let online = false;
let room = null;
let state = null;
let localPlayerId = null;
let reconnectTry = 0;
let savedCode = null;
try { savedCode = sessionStorage.getItem('nb_host_code') || null; } catch (e) {}

const netDot = $('netDot');
const pingEl = $('ping');

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);

  ws.addEventListener('open', () => {
    online = true;
    reconnectTry = 0;
    netDot.classList.remove('bad');
    $('connLost').classList.add('hidden');
    ws.send(JSON.stringify({ t: 'host', code: savedCode || undefined }));
    const queued = outbox.splice(0, outbox.length);
    for (const m of queued) ws.send(JSON.stringify(m));
    pingLoop();
    unlockAudio();
  });

  ws.addEventListener('close', () => {
    online = false;
    netDot.classList.add('bad');
    $('connLost').classList.remove('hidden');
    if (reconnectTry < 40) {
      const wait = Math.min(8000, 400 * Math.pow(1.4, reconnectTry++));
      setTimeout(connect, wait);
    } else {
      setTimeout(() => location.reload(), 1500);
    }
  });

  ws.addEventListener('error', () => {});
  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    handleMessage(msg);
  });
}

connect();

let outbox = [];
function send(obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
  else if (ws.readyState === 0 && obj.t !== 'ping') outbox.push(obj);
}

function pingLoop() {
  send({ t: 'ping', ts: performance.now() });
  setTimeout(pingLoop, 2000);
}

async function requestWakeLock() {
  try { await navigator.wakeLock.request('screen'); } catch (e) { }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') requestWakeLock(); });
requestWakeLock();

const COLORS = { purple: '#a24bff', cyan: '#3ee8ff', green: '#b6ff3e', magenta: '#ff3fa4' };

/* ================================================================== */
/*  Arayuz                                                             */
/* ================================================================== */
const ui = {
  lobby: $('lobby'),
  scoreboard: $('scoreboard'),
  turnHud: $('turnHud'),
  powerHud: $('powerHud'),
  aimHint: $('aimHint'),
  gameover: $('gameover'),
  flash: $('flash'),
  flashText: $('flashText'),
  qrBox: $('qrBox'),
  joinUrl: $('joinUrl'),
  bigCode: $('bigCode'),
  roomCode: $('roomCode'),
  lobbyPlayers: $('lobbyPlayers'),
  btnStart: $('btnStart'),
  btnLocal: $('btnLocal'),
  btnPause: $('btnPause'),
  btnPauseText: $('btnPauseText'),
  pauseOverlay: $('pauseOverlay'),
  boardRows: $('boardRows'),
  framesHead: $('framesHead'),
};

let lastBoardKey = '';
let lastRollCount = 0;
let gameOverShown = false;
let lastPhase = 'lobby';

function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

function toast(text, ms = 1600) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), ms);
}

function flash(text) {
  ui.flashText.textContent = text;
  ui.flash.classList.remove('show');
  void ui.flash.offsetWidth;
  ui.flash.classList.add('show');
  clearTimeout(flash._t);
  flash._t = setTimeout(() => ui.flash.classList.remove('show'), 1550);
}

function renderLobbyPlayers(players, canStart) {
  const box = ui.lobbyPlayers;
  const key = JSON.stringify(players || []);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.innerHTML = '';
  (players || []).forEach(p => {
    const chip = document.createElement('div');
    chip.className = 'p-chip' + (p.local ? ' local' : '');
    chip.innerHTML = `<i style="--c:${p.color}"></i><span></span>`;
    chip.querySelector('span').textContent = p.name + (p.local ? ' · bu ekran' : '');
    box.appendChild(chip);
  });
  ui.btnStart.disabled = !canStart;
}

function renderLobby(msg) {
  ui.lobby.classList.remove('hidden');
  ui.scoreboard.classList.add('hidden');
  ui.turnHud.classList.add('hidden');
  ui.powerHud.classList.add('hidden');
  ui.aimHint.classList.add('hidden');
  ui.gameover.classList.add('hidden');
  ui.pauseOverlay.classList.add('hidden');
  ui.btnPause.classList.add('hidden');
  gameOverShown = false;
  if (msg.code) { setText(ui.bigCode, msg.code.split('').join(' ')); setText(ui.roomCode, msg.code); }
  if (msg.joinUrl) setText(ui.joinUrl, msg.joinUrl);
  if (msg.qr) ui.qrBox.innerHTML = msg.qr;
  renderLobbyPlayers(msg.players || [], (msg.players || []).length > 0);
  if (msg.players) {
    localPlayerId = (msg.players.find(p => p.local) || {}).id || null;
    ui.btnLocal.textContent = localPlayerId ? 'Bu ekrandaki oyuncuyu çıkar' : 'Bu ekrandan oyna';
  }
}

ui.btnStart.addEventListener('click', () => { unlockAudio(); send({ t: 'start' }); });
ui.btnLocal.addEventListener('click', () => {
  unlockAudio();
  if (localPlayerId) send({ t: 'removeLocal' });
  else send({ t: 'addLocal' });
});
$('btnAgain').addEventListener('click', () => { send({ t: 'rematch' }); });
$('btnNewPlayers').addEventListener('click', () => { send({ t: 'reset' }); });
$('btnSkip').addEventListener('click', () => { send({ t: 'skip' }); });

ui.btnPause.addEventListener('click', () => {
  if (!state) return;
  send({ t: state.paused ? 'resume' : 'pause' });
});
$('btnResume').addEventListener('click', () => send({ t: 'resume' }));
$('btnEndGame').addEventListener('click', () => send({ t: 'endGame' }));
$('btnToLobby').addEventListener('click', () => send({ t: 'reset' }));

function setPausedUI(paused) {
  const inGame = state && state.phase !== 'lobby' && state.phase !== 'over';
  ui.btnPause.classList.toggle('hidden', !inGame);
  ui.btnPause.classList.toggle('on', !!paused);
  ui.btnPauseText.textContent = paused ? 'Devam Et' : 'Duraklat';
  ui.pauseOverlay.classList.toggle('hidden', !paused);
  if (paused) {
    ui.aimHint.classList.add('hidden');
    ui.powerHud.classList.add('hidden');
  }
}

/* ------------------------- skor tablosu ------------------------- */
function buildHead() {
  if (ui.framesHead.childElementCount) return;
  for (let i = 1; i <= 10; i++) {
    const d = document.createElement('div');
    d.textContent = i === 10 ? '10' : String(i);
    ui.framesHead.appendChild(d);
  }
  const t = document.createElement('div');
  t.textContent = 'TOPLAM';
  t.style.fontSize = '8px';
  ui.framesHead.appendChild(t);
}

function markHTML(rolls, idx, frameIndex) {
  const v = rolls[idx];
  if (v === undefined) return '<span></span>';
  if (v === 10) return '<span class="x">X</span>';
  if (v === 0) return '<span class="zero">–</span>';
  return `<span>${v}</span>`;
}

function frameCell(frames, f, currentFrame, active) {
  const fr = frames[f] || { rolls: [], total: null };
  const rolls = fr.rolls || [];
  let marks = '';
  if (f === 9) {
    const a = rolls[0], b = rolls[1], c = rolls[2];
    marks += markHTML(rolls, 0);
    if (b !== undefined) marks += (a !== 10 && a + b === 10) ? '<span class="sp">/</span>' : markHTML(rolls, 1);
    if (c !== undefined) marks += (b !== 10 && b + c === 10 && a === 10) ? '<span class="sp">/</span>' : markHTML(rolls, 2);
  } else {
    const a = rolls[0], b = rolls[1];
    if (a !== undefined) marks += markHTML(rolls, 0);
    if (b !== undefined) marks += (a !== 10 && a + b === 10) ? '<span class="sp">/</span>' : markHTML(rolls, 1);
  }
  const cur = active && f === currentFrame;
  const strike = rolls[0] === 10;
  return `<div class="frame${cur ? ' current' : ''}${strike ? ' strike-f' : ''}">
      <div class="marks">${marks}</div>
      ${fr.total !== null && fr.total !== undefined ? `<div class="f-score">${fr.total}</div>` : ''}
    </div>`;
}

function totalOf(frames) {
  for (let i = 9; i >= 0; i--) if (frames[i] && frames[i].total !== null && frames[i].total !== undefined) return frames[i].total;
  return 0;
}

function hasTotal(frames) {
  return frames && frames.some(f => f && f.total !== null && f.total !== undefined);
}

function renderBoard(st) {
  buildHead();
  const hkey = JSON.stringify({ p: st.players.map(p => p.rolls), f: st.frame, c: st.turnIdx, ph: st.phase });
  if (hkey === lastBoardKey) {
    // sadece aktif cerceve isaretlerini guncelle
    return;
  }
  lastBoardKey = hkey;
  ui.boardRows.innerHTML = '';
  st.players.forEach((p, i) => {
    const active = st.phase !== 'over' && i === st.turnIdx;
    const frames = p.frames || [];
    const row = document.createElement('div');
    row.className = 'player-row' + (active ? ' active' : '');
    row.innerHTML = `
      <div class="p-info"><i style="--c:${p.color}"></i><span class="p-name"></span></div>
      <div class="p-frames"></div>`;
    row.querySelector('.p-name').textContent = p.name;
    const holder = row.querySelector('.p-frames');
    for (let f = 0; f < 10; f++) holder.insertAdjacentHTML('beforeend', frameCell(frames, f, st.frame, active));
    holder.insertAdjacentHTML('beforeend',
      `<div class="frame total"><div class="f-score">${hasTotal(frames) ? totalOf(frames) : '—'}</div></div>`);
    ui.boardRows.appendChild(row);
  });
}

function updateHud(st) {
  const cur = st.players.find(p => p.id === st.current);
  if (cur) {
    setText($('turnName'), cur.name);
    $('turnDot').style.setProperty('--c', cur.color);
    const ballLabel = st.ballNo === 0 ? '1. ATIŞ' : st.ballNo === 1 ? '2. ATIŞ' : '3. ATIŞ';
    setText($('turnSub'), `${st.frameNo}. FRAME · ${ballLabel}`);
  }
  const skip = $('btnSkip');
  if (skip) {
    const offline = st.phase === 'turn' && cur && cur.connected === false;
    skip.classList.toggle('hidden', !offline);
  }
  const myTurn = localPlayerId && st.current === localPlayerId && st.phase === 'turn';
  ui.aimHint.classList.toggle('hidden', !(st.phase === 'turn') || myTurn || !!st.aim || st.paused);

  const aiming = st.aim && st.phase === 'turn' && !st.paused;
  if (aiming) {
    ui.powerHud.classList.remove('hidden');
    $('powerFill').style.width = Math.round(st.aim.power * 100) + '%';
    setText($('powerNum'), Math.round(st.aim.power * 100));
  } else if (st.phase !== 'roll') {
    ui.powerHud.classList.add('hidden');
  }
}

/* ---------------------------- mesajlar ---------------------------- */
function handleMessage(msg) {
  switch (msg.t) {
    case 'room':
      room = msg;
      savedCode = msg.code;
      try { sessionStorage.setItem('nb_host_code', msg.code); } catch (e) {}
      if (msg.resumed) $('connLost').classList.add('hidden');
      setText(ui.roomCode, msg.code);
      setText(ui.bigCode, msg.code.split('').join(' '));
      setText(ui.joinUrl, msg.joinUrl);
      if (msg.qr) ui.qrBox.innerHTML = msg.qr;
      break;
    case 'lobby':
      renderLobby(msg);
      break;
    case 'qr':
      ui.qrBox.innerHTML = msg.svg;
      break;
    case 'state':
      onState(msg);
      break;
    case 'throwStart':
      onThrowStart();
      break;
    case 'gameover':
      showGameOver();
      break;
    case 'pong': {
      const rtt = Math.max(0, Math.round(performance.now() - msg.ts));
      setText(pingEl, rtt + ' ms');
      break;
    }
    case 'notice':
      toast(msg.text);
      break;
    case 'closed':
      break;
    default:
      break;
  }
}

function onState(st) {
  window.state = st;
  window.room = room;
  const prev = state;
  state = st;

  if (st.phase === 'lobby') {
    if (lastPhase !== 'lobby') { lastBoardKey = ''; }
    lastPhase = 'lobby';
    renderLobby({ players: st.players.map(p => ({ id: p.id, name: p.name, color: p.color, local: p.local })) });
    return;
  }

  ui.lobby.classList.add('hidden');
  ui.scoreboard.classList.remove('hidden');
  ui.turnHud.classList.remove('hidden');
  if (st.phase !== 'over') {
    ui.gameover.classList.add('hidden');
    gameOverShown = false;
  }

  renderBoard(st);
  updateHud(st);
  handleEvents(st.events || []);
  handleLastShot(prev, st);
  lastPhase = st.phase;
  setPausedUI(st.paused);

  // yeni atis basladiysa kamerayi tetikle
  if (prev && prev.phase !== 'roll' && st.phase === 'roll') onThrowStart();
  if (prev && prev.phase !== 'lobby' && st.phase === 'lobby') lastBoardKey = '';
  if (st.phase === 'over' && !gameOverShown) showGameOver();
}

function handleEvents(events) {
  for (const ev of events) {
    switch (ev.name) {
      case 'strike':
        flash('STRIKE!');
        sfx.strike();
        confettiBurst(1.4);
        break;
      case 'spare':
        flash('SPARE!');
        sfx.spare();
        confettiBurst(0.7);
        break;
      case 'gutter':
        toast('Oluk! Top kanala kaçtı', 1500);
        sfx.gutter();
        break;
      case 'pin':
        sfx.pin(ev.force || 0.5);
        break;
      case 'throw':
        sfx.throw();
        break;
      case 'gameover':
        showGameOver();
        break;
      case 'start':
        toast('Oyun başladı · iyi şanslar!', 2000);
        break;
      default:
        break;
    }
  }
}

function handleLastShot(prev, st) {
  if (!st.lastShot) { lastRollCount = 0; return; }
  if (st.lastShot.index !== lastRollCount) {
    lastRollCount = st.lastShot.index;
    if (st.phase !== 'roll' && st.phase !== 'settle') {
      // sonuc bildirimi
      if (st.lastShot.pins === 10) toast('10 kuka! Harika!', 1400);
      else if (st.lastShot.pins === 0) toast('Kuka devrilmedi', 1200);
    }
  }
}

function showGameOver() {
  if (gameOverShown) return;
  gameOverShown = true;
  if (!state) return;
  const ps = state.players.map(p => ({ ...p, total: totalOf(p.frames || []) }));
  const max = Math.max(...ps.map(p => p.total), 0);
  const winners = ps.filter(p => p.total === max);
  setText($('winnerText'), winners.length > 1 ? 'Berabere!' : `${winners[0].name} kazandı!`);
  const rows = $('finalRows');
  rows.innerHTML = '';
  ps.sort((a, b) => b.total - a.total).forEach(p => {
    const row = document.createElement('div');
    row.className = 'final-row' + (p.total === max ? ' win' : '');
    row.innerHTML = `<span class="fn"><i style="--c:${p.color}"></i><span class="n"></span></span><span class="fs">${p.total}</span>`;
    row.querySelector('.n').textContent = p.name;
    rows.appendChild(row);
  });
  ui.gameover.classList.remove('hidden');
  ui.pauseOverlay.classList.add('hidden');
  ui.btnPause.classList.add('hidden');
  sfx.fanfare();
}

/* ================================================================== */
/*  Ses                                                                */
/* ================================================================== */
const sfx = (() => {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let rollSrc = null, rollGain = null;
  let lastPin = 0;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.75;
      master.connect(ctx.destination);
      const len = ctx.sampleRate * 1.2;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function noise(dur, freq, q, gain, type = 'bandpass', delay = 0) {
    if (!ensure()) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = type; flt.frequency.value = freq; flt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    src.connect(flt).connect(g).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  function tone(freq, dur, gain, type = 'sine', delay = 0, slideTo = null) {
    if (!ensure()) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
    o.connect(g).connect(master);
    o.start(t0); o.stop(t0 + dur + 0.03);
  }

  return {
    unlock() { ensure(); },
    pin(force) {
      const now = performance.now();
      if (now - lastPin < 35) return;
      lastPin = now;
      const g = 0.12 + force * 0.3;
      noise(0.09, 1400 + Math.random() * 900, 1.1, g);
      tone(380 + Math.random() * 220, 0.055, g * 0.4, 'triangle');
    },
    throw() {
      if (!ensure()) return;
      noise(0.32, 300, 0.7, 0.22, 'lowpass');
      // yuvarlanma
      try {
        if (rollSrc) rollSrc.stop();
        rollSrc = ctx.createBufferSource();
        rollSrc.buffer = noiseBuf; rollSrc.loop = true;
        const flt = ctx.createBiquadFilter();
        flt.type = 'lowpass'; flt.frequency.value = 240; flt.Q.value = 0.8;
        rollGain = ctx.createGain();
        rollGain.gain.setValueAtTime(0.0001, ctx.currentTime);
        rollGain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.12);
        rollGain.gain.exponentialRampToValueAtTime(0.02, ctx.currentTime + 2.4);
        rollSrc.connect(flt).connect(rollGain).connect(master);
        rollSrc.start();
        setTimeout(() => { try { rollSrc.stop(); } catch (e) {} }, 2600);
      } catch (e) {}
    },
    gutter() { noise(0.3, 500, 1.4, 0.14); },
    strike() {
      noise(0.55, 1100, 0.6, 0.5, 'bandpass');
      tone(523, 0.16, 0.18, 'triangle', 0.02);
      tone(659, 0.16, 0.18, 'triangle', 0.14);
      tone(784, 0.22, 0.2, 'triangle', 0.26);
      tone(1046, 0.4, 0.18, 'triangle', 0.38);
    },
    spare() {
      noise(0.35, 1000, 0.7, 0.3);
      tone(587, 0.12, 0.16, 'triangle', 0.02);
      tone(880, 0.25, 0.16, 'triangle', 0.14);
    },
    fanfare() {
      [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.5, 0.16, 'triangle', i * 0.12));
    },
  };
})();

function unlockAudio() { try { sfx.unlock(); } catch (e) {} }
['pointerdown', 'keydown'].forEach(ev => window.addEventListener(ev, unlockAudio, { once: true }));

/* ================================================================== */
/*  Three.js sahnesi                                                   */
/* ================================================================== */
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07030e);
scene.fog = new THREE.FogExp2(0x0a0416, 0.014);

const camera = new THREE.PerspectiveCamera(33, window.innerWidth / window.innerHeight, 0.05, 80);const CAM_BASE = new THREE.Vector3(0, 1.1, -3.2);
camera.position.copy(CAM_BASE);
const camTarget = new THREE.Vector3(0, 0.44, 10.2);
camera.lookAt(camTarget);

const LANE = { half: 0.5334, head: 15.0, row: 0.264, spacing: 0.3048, pinR: 0.062 };
const PIN_POS = [];
(() => {
  for (let row = 0; row < 4; row++)
    for (let i = 0; i <= row; i++)
      PIN_POS.push({ x: (i - row / 2) * LANE.spacing, z: LANE.head + row * LANE.row });
})();

/* ---------------------------- dokular ---------------------------- */
function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 1024;
  const g = c.getContext('2d');
  const base = g.createLinearGradient(0, 0, 512, 0);
  base.addColorStop(0, '#b98755');
  base.addColorStop(0.5, '#e8cba0');
  base.addColorStop(1, '#b98755');
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 1024);

  const boards = 39;
  const bw = 512 / boards;
  for (let i = 0; i < boards; i++) {
    const t = i / boards;
    const shade = 0.82 + Math.random() * 0.3;
    g.fillStyle = `rgba(${Math.round(150 * shade)},${Math.round(105 * shade)},${Math.round(60 * shade)},0.32)`;
    g.fillRect(i * bw, 0, bw - 1, 1024);
    g.fillStyle = 'rgba(60,30,10,0.5)';
    g.fillRect(i * bw, 0, 1, 1024);
    // damar
    g.strokeStyle = `rgba(120,75,40,${0.06 + Math.random() * 0.08})`;
    g.lineWidth = 1;
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      const x = i * bw + Math.random() * bw;
      g.moveTo(x, 0);
      g.bezierCurveTo(x + 4, 340, x - 5, 680, x + 2, 1024);
      g.stroke();
    }
  }
  // parlama
  const sh = g.createLinearGradient(0, 0, 512, 0);
  sh.addColorStop(0, 'rgba(255,240,220,0)');
  sh.addColorStop(0.42, 'rgba(255,245,225,0.14)');
  sh.addColorStop(0.5, 'rgba(255,250,240,0.2)');
  sh.addColorStop(0.58, 'rgba(255,245,225,0.14)');
  sh.addColorStop(1, 'rgba(255,240,220,0)');
  g.fillStyle = sh; g.fillRect(0, 0, 512, 1024);

  // hedef oklari (foul line yakininda)
  const arrowY = 1024 * 0.30;
  for (let i = -3; i <= 3; i++) {
    const x = 256 + i * 52;
    g.fillStyle = 'rgba(90,45,20,0.55)';
    g.beginPath();
    g.moveTo(x - 10, arrowY - 14);
    g.lineTo(x + 10, arrowY - 14);
    g.lineTo(x, arrowY + 16);
    g.closePath();
    g.fill();
  }
  // foul line
  g.fillStyle = 'rgba(40,15,5,0.75)';
  g.fillRect(0, 1024 - 8, 512, 8);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.65)');
  grad.addColorStop(0.6, 'rgba(255,255,255,0.16)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}
const GLOW_TEX = glowTexture();

function backWallTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#3a1470');
  bg.addColorStop(0.45, '#220a45');
  bg.addColorStop(1, '#0d041c');
  g.fillStyle = bg; g.fillRect(0, 0, 1024, 512);

  // arka neon cizgiler
  for (let i = 0; i < 22; i++) {
    g.fillStyle = `rgba(${120 + Math.random() * 80},${40 + Math.random() * 80},255,${0.03 + Math.random() * 0.05})`;
    const x = Math.random() * 1024;
    g.fillRect(x, 0, 1 + Math.random() * 3, 512);
  }

  // baslik
  g.textAlign = 'center';
  g.font = '900 112px "Segoe UI", sans-serif';
  g.shadowColor = '#ff3fa4';
  g.shadowBlur = 46;
  g.fillStyle = '#ffd9f3';
  g.fillText('NEON', 512, 150);
  g.shadowColor = '#3ee8ff';
  g.fillStyle = '#d9f9ff';
  g.font = '900 88px "Segoe UI", sans-serif';
  g.fillText('BOWL', 512, 248);

  g.shadowBlur = 24;
  g.font = '700 24px "Segoe UI", sans-serif';
  g.shadowColor = '#b6ff3e';
  g.fillStyle = '#dcffa6';
  g.fillText('S T R I K E   Z O N E', 512, 316);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function neonSignTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 320;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 1024, 320);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 168px "Segoe UI", sans-serif';
  g.shadowColor = '#ff3fa4';
  g.shadowBlur = 48;
  g.fillStyle = '#ffe6f7';
  g.fillText('NEON', 512, 120);
  g.shadowColor = '#3ee8ff';
  g.shadowBlur = 48;
  g.fillStyle = '#e2fbff';
  g.font = '900 132px "Segoe UI", sans-serif';
  g.fillText('BOWL', 512, 250);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function neonPanelTexture(hueA, hueB, label) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 384;
  const g = c.getContext('2d');
  g.fillStyle = '#0b0318';
  g.fillRect(0, 0, 256, 384);
  const grad = g.createLinearGradient(0, 0, 0, 384);
  grad.addColorStop(0, hueA);
  grad.addColorStop(1, hueB);
  g.globalAlpha = 0.75;
  g.fillStyle = grad;
  g.fillRect(12, 12, 232, 360);
  g.globalAlpha = 1;
  g.strokeStyle = 'rgba(255,255,255,0.65)';
  g.lineWidth = 4;
  g.shadowColor = hueB;
  g.shadowBlur = 22;
  g.strokeRect(12, 12, 232, 360);

  // kuka silueti
  g.fillStyle = 'rgba(255,255,255,0.92)';
  g.beginPath();
  g.ellipse(128, 250, 34, 74, 0, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(128, 128, 30, 0, Math.PI * 2);
  g.fill();
  g.fillRect(116, 160, 24, 40);

  g.shadowBlur = 0;
  g.fillStyle = 'rgba(10,2,20,0.75)';
  g.font = '800 22px "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.fillText(label, 128, 350);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ---------------------------- koridor ---------------------------- */
const laneGroup = new THREE.Group();
scene.add(laneGroup);

const LANE_LEN = 20.4;          // pist uzunlugu (kameranin altina kadar)
const LANE_Z0 = -3.6;           // pistin baslangici
const LANE_ZC = LANE_Z0 + LANE_LEN / 2;

// genel zemin (karanlik bos alanlari doldurur)
const groundMat = new THREE.MeshStandardMaterial({ color: 0x0a0414, roughness: 0.95, metalness: 0.1 });
const ground = new THREE.Mesh(new THREE.PlaneGeometry(30, 40), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.set(0, -0.09, 6);
ground.receiveShadow = true;
scene.add(ground);

const laneTex = woodTexture();
laneTex.wrapS = THREE.ClampToEdgeWrapping;
laneTex.wrapT = THREE.ClampToEdgeWrapping;

const laneMat = new THREE.MeshStandardMaterial({
  map: laneTex, roughness: 0.3, metalness: 0.12, color: 0xc9b6d8,
});
const lane = new THREE.Mesh(new THREE.PlaneGeometry(LANE.half * 2, LANE_LEN), laneMat);
lane.rotation.x = -Math.PI / 2;
lane.receiveShadow = true;
lane.position.set(0, 0, LANE_ZC);
laneGroup.add(lane);

// pist kenar cizgileri (ahsap uzerinde ince koyu serit)
for (const s of [-1, 1]) {
  const edge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.022, LANE_LEN),
    new THREE.MeshBasicMaterial({ color: 0x2a0f3a, transparent: true, opacity: 0.85 })
  );
  edge.rotation.x = -Math.PI / 2;
  edge.position.set(s * (LANE.half - 0.012), 0.0015, LANE_ZC);
  laneGroup.add(edge);
}

// yaklasma alani
const approachMat = new THREE.MeshStandardMaterial({ color: 0x23112e, roughness: 0.5, metalness: 0.3 });
const approach = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 3.2), approachMat);
approach.rotation.x = -Math.PI / 2;
approach.position.set(0, -0.004, -2.0);
approach.receiveShadow = true;
laneGroup.add(approach);

// oluklar
const gutterMat = new THREE.MeshStandardMaterial({ color: 0x120822, roughness: 0.3, metalness: 0.55 });
for (const s of [-1, 1]) {
  const gt = new THREE.Mesh(new THREE.PlaneGeometry(0.3, LANE_LEN + 0.6), gutterMat);
  gt.rotation.x = -Math.PI / 2;
  gt.position.set(s * (LANE.half + 0.15), -0.05, LANE_ZC + 0.2);
  gt.receiveShadow = true;
  laneGroup.add(gt);

  // oluk duvari (pist ile ayni seviyede ince bordur)
  const kerb = new THREE.Mesh(
    new THREE.BoxGeometry(0.035, 0.075, LANE_LEN + 0.6),
    new THREE.MeshStandardMaterial({ color: 0x1c0b30, roughness: 0.35, metalness: 0.6, emissive: s > 0 ? 0x0a2a44 : 0x2a0a3c, emissiveIntensity: 0.8 })
  );
  kerb.position.set(s * (LANE.half + 0.017), 0.0, LANE_ZC + 0.2);
  laneGroup.add(kerb);

  // oluk ici neon
  const line = new THREE.Mesh(
    new THREE.BoxGeometry(0.012, 0.012, LANE_LEN),
    new THREE.MeshBasicMaterial({ color: s > 0 ? 0x3ee8ff : 0xff3fa4 })
  );
  line.position.set(s * (LANE.half + 0.31), 0.012, LANE_ZC);
  laneGroup.add(line);
}

// koridor kenar neonlari
for (const s of [-1, 1]) {
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(0.028, 0.012, LANE_LEN),
    new THREE.MeshBasicMaterial({ color: s > 0 ? 0x39d6ff : 0xb159ff })
  );
  strip.position.set(s * (LANE.half + 0.04), 0.012, LANE_ZC);
  laneGroup.add(strip);
}

// yan duvarlar + isik bantlari
const wallMat = new THREE.MeshStandardMaterial({ color: 0x1b0d30, roughness: 0.8, metalness: 0.25, emissive: 0x0d0520, emissiveIntensity: 0.7 });
for (const s of [-1, 1]) {
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(22, 3.4), wallMat);
  wall.rotation.y = s > 0 ? -Math.PI / 2 : Math.PI / 2;
  wall.position.set(s * 2.3, 1.7, 6.6);
  laneGroup.add(wall);

  // zemine yakin ana neon bant
  const tube = new THREE.Mesh(
    new THREE.BoxGeometry(0.022, 0.022, 22),
    new THREE.MeshBasicMaterial({ color: s > 0 ? 0x3ee8ff : 0xff3fa4 })
  );
  tube.position.set(s * 2.28, 0.34, 6.6);
  laneGroup.add(tube);

  // ikinci bant, daha sonuk
  const tube2 = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.014, 22),
    new THREE.MeshBasicMaterial({ color: s > 0 ? 0x2a6bff : 0x7a2bff, transparent: true, opacity: 0.75 })
  );
  tube2.position.set(s * 2.28, 1.55, 6.6);
  laneGroup.add(tube2);

  // dikey aksanlar
  for (let i = 0; i < 4; i++) {
    const v = new THREE.Mesh(
      new THREE.BoxGeometry(0.014, 0.9, 0.014),
      new THREE.MeshBasicMaterial({ color: s > 0 ? 0x3ee8ff : 0xff3fa4, transparent: true, opacity: 0.55 })
    );
    v.position.set(s * 2.28, 1.1, -1.2 + i * 5.2);
    laneGroup.add(v);
  }

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: GLOW_TEX, color: s > 0 ? 0x2ec9ff : 0x9a44ff, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  glow.scale.set(1.2, 5.5, 1);
  glow.position.set(s * 2.26, 0.75, 5.5);
  laneGroup.add(glow);

  // duvar isiklari
  const pl = new THREE.PointLight(s > 0 ? 0x2fc9ff : 0xb44bff, 14, 11, 2);
  pl.position.set(s * 1.7, 0.9, 4);
  laneGroup.add(pl);
  const pl2 = new THREE.PointLight(s > 0 ? 0xff3fa4 : 0x3ee8ff, 10, 9, 2);
  pl2.position.set(s * 1.8, 0.75, 12.5);
  laneGroup.add(pl2);
}

// tavan
const ceil = new THREE.Mesh(new THREE.PlaneGeometry(7, 26), new THREE.MeshStandardMaterial({ color: 0x0f0720, roughness: 1, emissive: 0x14082a, emissiveIntensity: 0.6 }));
ceil.rotation.x = Math.PI / 2;
ceil.position.set(0, 3.3, 6.5);
scene.add(ceil);

for (let i = 0; i < 5; i++) {
  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 0.03, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })
  );
  bar.position.set(0, 3.26, -1 + i * 3.6);
  scene.add(bar);
}

// pit / kuka arkasi
// pit (kuka arkasi cukur) - piste gomulu karanlik alan
const pitFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(2.5, 1.9),
  new THREE.MeshStandardMaterial({ color: 0x05010a, roughness: 1, metalness: 0 })
);
pitFloor.rotation.x = -Math.PI / 2;
pitFloor.position.set(0, -0.42, 16.85);
laneGroup.add(pitFloor);

// pit ici hafif neon parlaklik
const pitGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: GLOW_TEX, color: 0x7a3bff, transparent: true, opacity: 0.22,
  blending: THREE.AdditiveBlending, depthWrite: false,
}));
pitGlow.scale.set(3.2, 1.1, 1);
pitGlow.position.set(0, -0.15, 16.7);
laneGroup.add(pitGlow);



// arka duvar (neon tabela)
const wallBack = new THREE.Mesh(
  new THREE.PlaneGeometry(5.6, 2.35),
  new THREE.MeshBasicMaterial({ map: backWallTexture() })
);
wallBack.position.set(0, 1.2, 17.9);
wallBack.rotation.y = Math.PI;
laneGroup.add(wallBack);

// kuka ustu isik (sadece kukalari aydinlatir)
const pinLight = new THREE.PointLight(0xffe8ff, 16, 6, 2);
pinLight.position.set(0, 2.4, 14.9);
laneGroup.add(pinLight);


// neon paneller (kuka arkasindaki tabelalar)
const panels = [
  { x: -1.02, a: '#6a2bff', b: '#ff3fa4', label: 'POWER' },
  { x: -0.34, a: '#1d7bff', b: '#3ee8ff', label: 'SPIN' },
  { x: 0.34, a: '#ff2f9b', b: '#ffd93d', label: 'STRIKE' },
  { x: 1.02, a: '#2bffd0', b: '#6a2bff', label: 'NEON' },
];
for (const p of panels) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(0.46, 0.7),
    new THREE.MeshBasicMaterial({ map: neonPanelTexture(p.a, p.b, p.label) })
  );
  m.position.set(p.x * 0.86, 0.72, 17.55);
  m.rotation.y = Math.PI;
  laneGroup.add(m);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: GLOW_TEX, color: new THREE.Color(p.b), transparent: true, opacity: 0.34,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  halo.scale.set(1.2, 1.3, 1);
  halo.position.set(p.x * 0.86, 0.72, 17.4);
  laneGroup.add(halo);
}

// isiklar
scene.add(new THREE.HemisphereLight(0x7e58ff, 0x140826, 1.05));
const dir = new THREE.DirectionalLight(0xffe9ff, 1.35);
dir.position.set(2.4, 6.5, 4);
dir.castShadow = true;
dir.shadow.mapSize.set(2048, 2048);
dir.shadow.camera.near = 0.5;
dir.shadow.camera.far = 32;
dir.shadow.camera.left = -5;
dir.shadow.camera.right = 5;
dir.shadow.camera.top = 6;
dir.shadow.camera.bottom = -2;
dir.shadow.bias = -0.0006;
dir.target.position.set(0, 0, 10);
scene.add(dir, dir.target);

const pinSpot = new THREE.SpotLight(0xffe9ff, 42, 17, 0.72, 1.0, 1.3);
pinSpot.position.set(0, 4.4, 11.0);
pinSpot.target.position.set(0, 0, 15.1);
pinSpot.castShadow = true;
pinSpot.shadow.mapSize.set(1024, 1024);
scene.add(pinSpot, pinSpot.target);

const frontSpot = new THREE.SpotLight(0xb98cff, 45, 14, 0.7, 0.9, 2);
frontSpot.position.set(0, 3.2, -3.2);
frontSpot.target.position.set(0, 0, 2);
scene.add(frontSpot, frontSpot.target);

/* ---------------------------- kukalar ---------------------------- */
function pinGeometry() {
  const pts = [];
  const prof = [
    [0.0, 0.0], [0.028, 0.0], [0.038, 0.012], [0.052, 0.035],
    [0.058, 0.075], [0.0605, 0.115], [0.058, 0.16], [0.052, 0.205],
    [0.042, 0.245], [0.032, 0.278], [0.0285, 0.30], [0.0285, 0.318],
    [0.036, 0.335], [0.042, 0.352], [0.040, 0.366], [0.030, 0.376],
    [0.017, 0.381], [0.0, 0.382],
  ];
  for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
  const geo = new THREE.LatheGeometry(pts, 24);
  geo.computeVertexNormals();
  return geo;
}
const PIN_GEO = pinGeometry();
const PIN_MAT = new THREE.MeshPhysicalMaterial({
  color: 0xfff6ff, roughness: 0.24, metalness: 0.0,
  clearcoat: 0.7, clearcoatRoughness: 0.22, emissive: 0x2e1c3e, emissiveIntensity: 0.3,
});
const RING_MAT = new THREE.MeshStandardMaterial({ color: 0xff2f5f, roughness: 0.4, emissive: 0x8a0020, emissiveIntensity: 0.6 });
const RING_MAT2 = new THREE.MeshStandardMaterial({ color: 0xff7a2f, roughness: 0.4, emissive: 0x6a2200, emissiveIntensity: 0.4 });

const pinMeshes = [];
for (let i = 0; i < 10; i++) {
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(PIN_GEO, PIN_MAT);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  const ring1 = new THREE.Mesh(new THREE.CylinderGeometry(0.0305, 0.0305, 0.018, 20, 1, true), RING_MAT);
  ring1.position.y = 0.292;
  group.add(ring1);
  const ring2 = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.012, 20, 1, true), RING_MAT2);
  ring2.position.y = 0.322;
  group.add(ring2);

  const pos = PIN_POS[i];
  group.position.set(pos.x, 0, pos.z);
  scene.add(group);
  pinMeshes.push({ group, fall: 0, down: false, dead: false });
}

/* ---------------------------- top ---------------------------- */
const ballGroup = new THREE.Group();
const ballMat = new THREE.MeshPhysicalMaterial({
  color: 0x8a2bff, roughness: 0.12, metalness: 0.05,
  clearcoat: 1, clearcoatRoughness: 0.06,
  emissive: 0x3d0a86, emissiveIntensity: 0.55,
});
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.109, 40, 32), ballMat);
ballMesh.castShadow = true;
ballGroup.add(ballMesh);

const holeMat = new THREE.MeshStandardMaterial({ color: 0x120420, roughness: 0.9 });
for (const [hx, hy, hz] of [[-0.032, 0.082, 0.038], [0.03, 0.086, 0.03], [0, 0.095, -0.02]]) {
  const hole = new THREE.Mesh(new THREE.SphereGeometry(0.016, 12, 10), holeMat);
  hole.position.set(hx, hy, hz);
  ballGroup.add(hole);
}

const ballGlow = new THREE.Sprite(new THREE.SpriteMaterial({
  map: GLOW_TEX, color: 0xa855ff, transparent: true, opacity: 0.55,
  blending: THREE.AdditiveBlending, depthWrite: false,
}));
ballGlow.scale.set(0.9, 0.9, 1);
ballGlow.position.y = -0.02;
ballGroup.add(ballGlow);

// top golgesi
const ballShadow = new THREE.Mesh(
  new THREE.CircleGeometry(0.15, 24),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.45, depthWrite: false })
);
ballShadow.rotation.x = -Math.PI / 2;
ballShadow.position.y = 0.002;
scene.add(ballShadow);

ballGroup.position.set(0, 0.109, 0.15);
scene.add(ballGroup);

/* ---------------------------- nisan cizgisi ---------------------------- */
const aimGroup = new THREE.Group();
scene.add(aimGroup);

const aimDotGeo = new THREE.CircleGeometry(0.032, 16);
const aimDots = [];
for (let i = 0; i < 22; i++) {
  const m = new THREE.Mesh(aimDotGeo, new THREE.MeshBasicMaterial({
    color: 0xe2b8ff, transparent: true, opacity: 0.55, depthWrite: false,
  }));
  m.rotation.x = -Math.PI / 2;
  m.visible = false;
  aimGroup.add(m);
  aimDots.push(m);
}

const aimRing = new THREE.Mesh(
  new THREE.RingGeometry(0.10, 0.135, 32),
  new THREE.MeshBasicMaterial({ color: 0xff6bc4, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
);
aimRing.rotation.x = -Math.PI / 2;
aimRing.visible = false;
aimGroup.add(aimRing);

/* ---------------------------- konfeti ---------------------------- */
const confetti = (() => {
  const N = 260;
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.09, map: GLOW_TEX, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.95,
  });
  const points = new THREE.Points(geo, mat);
  points.visible = false;
  scene.add(points);
  const vel = new Float32Array(N * 3);
  let life = 0;
  const palette = [new THREE.Color(0xff3fa4), new THREE.Color(0x3ee8ff), new THREE.Color(0xffd93d), new THREE.Color(0xb6ff3e), new THREE.Color(0xa24bff)];

  return {
    burst(power) {
      life = 2.2;
      points.visible = true;
      for (let i = 0; i < N; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 0.9;
        pos[i * 3 + 1] = 0.4 + Math.random() * 0.4;
        pos[i * 3 + 2] = 18.9 + (Math.random() - 0.5) * 0.4;
        const a = Math.random() * Math.PI * 2;
        const sp = (1.2 + Math.random() * 3.2) * power;
        vel[i * 3] = Math.cos(a) * sp * 0.55;
        vel[i * 3 + 1] = 1.4 + Math.random() * 3.4 * power;
        vel[i * 3 + 2] = Math.sin(a) * sp * 0.35 - 0.4;
        const c = palette[(Math.random() * palette.length) | 0];
        col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
    update(dt) {
      if (life <= 0) return;
      life -= dt;
      if (life <= 0) { points.visible = false; return; }
      const opacity = Math.min(1, life * 1.6);
      mat.opacity = opacity;
      for (let i = 0; i < N; i++) {
        vel[i * 3 + 1] -= 4.2 * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < 0.02) { pos[i * 3 + 1] = 0.02; vel[i * 3 + 1] *= -0.35; }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
})();

function confettiBurst(power) { confetti.burst(power); }

/* ---------------------------- yumusak takip ---------------------------- */
const smooth = {
  ball: new THREE.Vector3(0, 0.109, 0.15),
  ballActive: false,
  rollT: 0,
  shake: 0,
  camZ: CAM_BASE.z,
};

function onThrowStart() {
  smooth.rollT = 0;
  aimGroup.visible = false;
}

/* ---------------------------- yol tahmini ---------------------------- */
function predict(angle, power, spin) {
  // ekran yonu: kamera +Z'ye baktigi icin dunya -X = ekranin SAGI
  let z = 0.15, x = -angle * 0.115;
  let vx = -angle * 0.235 - spin * 0.05;
  let vz = 7.0 + power * 3.8;
  const h = 1 / 60;
  const out = [{ x, z }];
  for (let i = 0; i < 260 && z < 14.7; i++) {
    z += vz * h;
    const ramp = clamp((z - 5.6) / 8.6, 0, 1);
    vx -= spin * 0.85 * ramp * h;
    vx *= 1 - 0.25 * h;
    x += vx * h;
    const sp = Math.hypot(vx, vz);
    if (sp > 0) {
      const ns = Math.max(0, sp - 0.22 * h);
      vx = (vx / sp) * ns;
      vz = (vz / sp) * ns;
    }
    if (Math.abs(x) > LANE.half - 0.05) { out.push({ x, z }); break; }
    if (z - out[out.length - 1].z > 0.5) out.push({ x, z });
  }
  return out;
}

function updateAim(aim) {
  if (!aim || !state || state.phase !== 'turn') { aimGroup.visible = false; return; }
  const path = predict(aim.angle, aim.power, aim.spin);
  aimGroup.visible = true;
  const n = Math.min(aimDots.length, path.length);
  for (let i = 0; i < aimDots.length; i++) {
    const d = aimDots[i];
    if (i < n) {
      d.visible = true;
      d.position.set(path[i].x, 0.006, path[i].z);
      const t = i / Math.max(1, n - 1);
      d.material.opacity = 0.14 + (1 - t) * 0.5;
      d.scale.setScalar(0.7 + (i % 2) * 0.35);
    } else d.visible = false;
  }
  const end = path[path.length - 1];
  aimRing.visible = true;
  aimRing.position.set(end.x, 0.008, end.z);
  aimRing.material.opacity = 0.5 + Math.sin(performance.now() * 0.006) * 0.25;
}

/* ================================================================== */
/*  Tablet uzerinden oynama (yerel oyuncu)                            */
/* ================================================================== */
const drag = { active: false, sx: 0, sy: 0, x: 0, y: 0, startT: 0, lastSend: 0 };

canvas.addEventListener('pointerdown', (e) => {
  if (!state || state.phase !== 'turn' || !localPlayerId || state.current !== localPlayerId) return;
  drag.active = true;
  drag.sx = e.clientX; drag.sy = e.clientY;
  drag.x = e.clientX; drag.y = e.clientY;
  drag.startT = performance.now();
  canvas.setPointerCapture(e.pointerId);
  unlockAudio();
});

canvas.addEventListener('pointermove', (e) => {
  if (!drag.active) return;
  drag.x = e.clientX; drag.y = e.clientY;
  const now = performance.now();
  if (now - drag.lastSend > 55) {
    drag.lastSend = now;
    const vals = readDrag();
    if (vals) {
      send({ t: 'aim', ...vals });
      updateAim(vals);
    }
  }
});

canvas.addEventListener('pointerup', (e) => {
  if (!drag.active) return;
  drag.active = false;
  const vals = readDrag();
  if (vals) {
    send({ t: 'throw', ...vals });
    sfx.throw();
    updateAim(null);
    aimGroup.visible = false;
  } else {
    send({ t: 'clearAim' });
    aimGroup.visible = false;
  }
});

function readDrag() {
  const dy = drag.sy - drag.y;
  const dx = drag.x - drag.sx;
  const h = window.innerHeight;
  if (dy < h * 0.06) return null;
  return {
    power: clamp(dy / (h * 0.55), 0, 1),
    angle: clamp(dx / (h * 0.62), -1, 1),
    spin: 0,
  };
}

/* ================================================================== */
/*  Döngü                                                             */
/* ================================================================== */
let lastTime = performance.now() / 1000;
let shakeSeed = 0;

function animate() {
  requestAnimationFrame(animate);
  const now = performance.now() / 1000;
  const dt = Math.min(0.05, now - lastTime);
  lastTime = now;

  if (state) {
    updateScene(state, dt, now);
  } else {
    // lobi: kamera hafif sallanir
    camera.position.x = Math.sin(now * 0.35) * 0.04;
    camera.position.y = CAM_BASE.y + Math.sin(now * 0.8) * 0.012;
    camera.lookAt(camTarget);
  }

  updateKeyboardAim(dt);
  confetti.update(dt);
  renderer.render(scene, camera);
}

function placePinVisual(p, i, dt, now) {
  const vis = pinMeshes[i];
  if (!p.down && vis.down) {
    vis.fall = 0;
    vis.group.quaternion.identity();
  }
  vis.down = p.down;
  const targetFall = p.down ? clamp(p.fall, 0, 1) : 0;
  vis.fall = lerp(vis.fall, targetFall, Math.min(1, dt * 14));
  if (!p.down && vis.fall < 0.5) vis.fall = 0;

  const g = vis.group;
  g.position.x = lerp(g.position.x, p.x, Math.min(1, dt * 22));
  g.position.z = lerp(g.position.z, p.z, Math.min(1, dt * 22));

  // oluge giden / supurulen kuka yumusakca kaybolsun
  vis.fade = lerp(vis.fade === undefined ? 1 : vis.fade, p.swept ? 0 : 1, Math.min(1, dt * 5));
  const sc = Math.max(0.001, vis.fade);
  g.scale.setScalar(sc);
  g.visible = vis.fade > 0.02;

  if (p.down) {
    const len = Math.hypot(p.fx, p.fz) || 1;
    const dx = p.fx / len, dz = p.fz / len;
    const axis = new THREE.Vector3(dz, 0, -dx).normalize();
    const angle = vis.fall * (Math.PI / 2) * 0.98;
    g.quaternion.setFromAxisAngle(axis, angle);
    g.position.y = vis.fall * 0.035;
  } else if (vis.fall > 0) {
    g.quaternion.identity();
    g.position.y = 0;
  } else {
    g.quaternion.identity();
    g.position.y = 0;
  }
}

function updateScene(st, dt, now) {
  const ball = st.ball;
  const target = new THREE.Vector3(ball.x, 0.109, ball.z);

  const rolling = st.phase === 'roll' || (st.phase === 'settle' && ball.active);
  if (rolling) {
    smooth.ball.lerp(target, Math.min(1, dt * 20));
    smooth.rollT += dt;
  } else if (st.phase === 'turn' || st.phase === 'lobby') {
    smooth.ball.lerp(new THREE.Vector3(ball.x, 0.109, ball.z), Math.min(1, dt * 8));
  } else {
    smooth.ball.lerp(target, Math.min(1, dt * 12));
  }

  ballGroup.position.copy(smooth.ball);
  if (ball.active) {
    const dz = ball.z - (smooth.lastBallZ === undefined ? ball.z : smooth.lastBallZ);
    ballMesh.rotation.x -= dz / 0.109;
  }
  smooth.lastBallZ = ball.z;
  ballShadow.position.set(smooth.ball.x, 0.003, smooth.ball.z);
  const ballVisible = st.phase !== 'over';
  ballGroup.visible = ballVisible;
  ballShadow.visible = ballVisible;
  ballGlow.material.opacity = ball.active ? 0.75 : 0.42;

  for (let i = 0; i < 10; i++) placePinVisual(st.pins[i], i, dt, now);

  // nisan
  if (st.aim && st.phase === 'turn') {
    updateAim(st.aim);
  } else if (!drag.active && !keyAim.charging) {
    aimGroup.visible = false;
  }

  // kamera
  const activeBall = rolling && ball.active;
  const settleCam = st.phase === 'settle' || st.phase === 'result';
  let targetZ = CAM_BASE.z, targetY = CAM_BASE.y, targetLookZ = 10.2, targetLookY = 0.44;
  if (activeBall) {
    targetZ = clamp(ball.z - 3.6, CAM_BASE.z, 9.6);
    targetY = CAM_BASE.y + 0.02;
    targetLookZ = Math.min(ball.z + 4.5, 14.9);
    targetLookY = 0.36;
  } else if (settleCam) {
    // kuka devrilirken pim destesine yaklas
    targetZ = 12.35;
    targetY = 0.86;
    targetLookZ = 15.1;
    targetLookY = 0.42;
  }
  const ease = activeBall ? 2.6 : (settleCam ? 1.5 : 1.9);
  smooth.camZ = lerp(smooth.camZ, targetZ, 1 - Math.exp(-dt * ease));
  smooth.camY = lerp(smooth.camY === undefined ? CAM_BASE.y : smooth.camY, targetY, 1 - Math.exp(-dt * ease));
  smooth.lookZ = lerp(smooth.lookZ === undefined ? 10.2 : smooth.lookZ, targetLookZ, 1 - Math.exp(-dt * ease));
  smooth.lookY = lerp(smooth.lookY === undefined ? 0.44 : smooth.lookY, targetLookY, 1 - Math.exp(-dt * ease));

  const sway = Math.sin(now * 0.6) * 0.025;
  camera.position.z = smooth.camZ;
  camera.position.y = smooth.camY + Math.sin(now * 0.9) * 0.01;
  camera.position.x = lerp(camera.position.x, activeBall ? ball.x * 0.55 : sway, 1 - Math.exp(-dt * 2.2));

  // carpan kuka sarsintisi
  const hit = st.events && st.events.some(e => e.name === 'pin');
  if (hit) smooth.shake = Math.min(1, smooth.shake + 0.35);
  if (smooth.shake > 0.001) {
    smooth.shake = Math.max(0, smooth.shake - dt * 2.2);
    shakeSeed += dt * 60;
    camera.position.x += Math.sin(shakeSeed * 7.3) * 0.012 * smooth.shake;
    camera.position.y += Math.sin(shakeSeed * 9.1) * 0.006 * smooth.shake;
  }

  const look = new THREE.Vector3(ball.x * (activeBall ? 0.5 : 0.06), smooth.lookY, smooth.lookZ);
  camera.lookAt(look);
}

// klavye ile oynama (masaustu testi / tek basina oynamak icin)
const keys = { left: false, right: false };
const keyAim = { power: 0, angle: 0, spin: 0, charging: false, dir: 0, t0: 0 };

window.addEventListener('keydown', (e) => {
  if (state && state.paused) return;
  if (!localPlayerId || !state || state.phase !== 'turn' || state.current !== localPlayerId) return;
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') { keys.left = true; e.preventDefault(); }
  if (e.code === 'ArrowRight' || e.code === 'KeyD') { keys.right = true; e.preventDefault(); }
  if (e.code === 'Space' && !keyAim.charging) {
    e.preventDefault();
    keyAim.charging = true;
    keyAim.t0 = performance.now();
    keyAim.dir = Math.random() < 0.5 ? -1 : 1;
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'ArrowLeft' || e.code === 'KeyA') keys.left = false;
  if (e.code === 'ArrowRight' || e.code === 'KeyD') keys.right = false;
  if (e.code === 'Space' && keyAim.charging) {
    keyAim.charging = false;
    const power = keyAim.power;
    if (power > 0.12) {
      const vals = { power, angle: keyAim.angle, spin: 0 };
      send({ t: 'throw', ...vals });
      sfx.throw();
      aimGroup.visible = false;
    } else {
      send({ t: 'aim', power: 0, angle: 0, spin: 0 });
    }
  }
});

function updateKeyboardAim(dt) {
  if (!keyAim.charging) return;
  if (!state || state.paused || state.phase !== 'turn' || state.current !== localPlayerId) { keyAim.charging = false; return; }
  keyAim.power = Math.min(1, (performance.now() - keyAim.t0) / 1400);
  const drift = Math.sin((performance.now() - keyAim.t0) / 420) * 0.22;
  keyAim.angle = clamp(drift + (keys.right ? 0.1 : 0) - (keys.left ? 0.1 : 0), -1, 1);
  const vals = { power: keyAim.power, angle: keyAim.angle, spin: 0 };
  updateAim(vals);
  const now = performance.now();
  if (now - (keyAim.lastSend || 0) > 70) {
    keyAim.lastSend = now;
    send({ t: 'aim', ...vals });
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// sahneyi hemen ciz
renderer.render(scene, camera);
animate();



