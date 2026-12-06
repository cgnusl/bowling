/* NEON BOWL · telefon kumanda */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  const els = {
    joinScreen: $('joinScreen'),
    playScreen: $('playScreen'),
    overScreen: $('overScreen'),
    closedScreen: $('closedScreen'),
    joinForm: $('joinForm'),
    nameInput: $('nameInput'),
    codeInput: $('codeInput'),
    joinBtn: $('joinBtn'),
    joinError: $('joinError'),
    meDot: $('meDot'),
    meName: $('meName'),
    roomCode: $('roomCode'),
    turnCard: $('turnCard'),
    turnEyebrow: $('turnEyebrow'),
    turnTitle: $('turnTitle'),
    turnMeta: $('turnMeta'),
    turnBarFill: $('turnBarFill'),
    scoreStrip: $('scoreStrip'),
    pad: $('pad'),
    mini: $('mini'),
    meterFill: $('meterFill'),
    meterNum: $('meterNum'),
    ball: $('ball'),
    padLock: $('padLock'),
    lockText: $('lockText'),
    padHint: $('padHint'),
    resultPop: $('resultPop'),
    resultPins: $('resultPins'),
    btnSensor: $('btnSensor'),
    sensorBtnText: $('sensorBtnText'),
    sensorState: $('sensorState'),
    overTitle: $('overTitle'),
    overScores: $('overScores'),
    footPing: $('footPing'),
    netDot: $('netDot'),
  };

  const qs = new URLSearchParams(location.search);
  const presetCode = qs.get('oda') || qs.get('code') || '';
  if (presetCode) els.codeInput.value = presetCode.replace(/\D/g, '').slice(0, 4);
  try { els.nameInput.value = localStorage.getItem('nb_name') || ''; } catch (e) {}

  let ws = null;
  let connected = false;
  let joined = false;
  let myId = null;
  let myName = '';
  let myColor = '#a24bff';
  let game = null;
  let lastResultKey = '';
  let lastPinSig = '';
  let wasMyTurn = false;
  let isDragging = false;
  let lastAimSent = 0;
  let lastPing = 0;
  let closed = false;
  let storedPid = null;
  let storedCode = null;
  try {
    storedPid = sessionStorage.getItem('nb_pid') || null;
    storedCode = sessionStorage.getItem('nb_code') || null;
  } catch (e) {}
  const hasStored = !!(storedPid && storedCode && storedCode === (presetCode || storedCode));

  /* ---------------- soket ---------------- */
  function connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    ws = new WebSocket(`${proto}://${location.host}/ws`);

    ws.addEventListener('open', () => {
      connected = true;
      els.netDot.classList.remove('bad');
      pingLoop();
      if (pendingJoin) {
        const p = pendingJoin;
        pendingJoin = null;
        send({ t: 'join', code: p.code, name: p.name, playerId: p.playerId || undefined });
      } else if (autoRejoin) {
        autoRejoin = false;
        send({ t: 'join', code: storedCode, name: els.nameInput.value.trim() || 'Oyuncu', playerId: storedPid });
      }
    });

    ws.addEventListener('close', () => {
      connected = false;
      els.netDot.classList.add('bad');
      if (!closed && joined) {
        setTimeout(() => location.reload(), 2500);
      }
    });

    ws.addEventListener('message', (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      onMessage(m);
    });
  }

  let pendingJoin = null;
  let autoRejoin = hasStored;

  function send(obj) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj));
  }

  function pingLoop() {
    lastPing = performance.now();
    send({ t: 'ping', ts: lastPing });
    setTimeout(pingLoop, 2500);
  }

  /* ---------------- katılma ---------------- */
  els.codeInput.addEventListener('input', () => {
    els.codeInput.value = els.codeInput.value.replace(/\D/g, '').slice(0, 4);
  });

  els.joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = els.codeInput.value.trim();
    const name = els.nameInput.value.trim();
    els.joinError.textContent = '';
    if (code.length !== 4) { els.joinError.textContent = '4 haneli oda kodunu gir.'; return; }
    if (!name) { els.joinError.textContent = 'İsmini yaz.'; return; }
    try { localStorage.setItem('nb_name', name); } catch (e) {}
    els.joinBtn.disabled = true;
    els.joinBtn.textContent = 'Bağlanıyor…';
    const pid = (storedPid && storedCode === code) ? storedPid : undefined;
    if (connected) send({ t: 'join', code, name, playerId: pid });
    else pendingJoin = { code, name, playerId: pid };
    setTimeout(() => {
      if (!joined) {
        els.joinBtn.disabled = false;
        els.joinBtn.textContent = 'Odaya Katıl';
        if (!els.joinError.textContent) els.joinError.textContent = 'Sunucuya ulaşılamadı. Wi-Fi bağlantısını kontrol et.';
      }
    }, 6000);
  });

  /* ---------------- mesajlar ---------------- */
  function onMessage(m) {
    switch (m.t) {
      case 'joined': {
        joined = true;
        myId = m.playerId;
        myName = m.name;
        myColor = m.color;
        storedPid = m.playerId;
        storedCode = m.code;
        try {
          sessionStorage.setItem('nb_pid', m.playerId);
          sessionStorage.setItem('nb_code', m.code);
        } catch (e) {}
        document.body.style.setProperty('--c', myColor);
        els.meName.textContent = m.name;
        els.meDot.style.setProperty('--c', m.color);
        els.roomCode.textContent = m.code;
        els.joinScreen.classList.add('hidden');
        els.playScreen.classList.remove('hidden');
        setTimeout(fitCanvas, 60);
        setTimeout(fitCanvas, 400);
        els.joinError.textContent = '';
        els.joinBtn.disabled = false;
        els.joinBtn.textContent = 'Odaya Katıl';
        uiPlayers(m.players || []);
        break;
      }
      case 'joinError': {
        els.joinError.textContent = m.error || 'Katılamadın.';
        els.joinBtn.disabled = false;
        els.joinBtn.textContent = 'Odaya Katıl';
        // eski oturum gecersizse temizle
        if (storedPid) {
          storedPid = null;
          try { sessionStorage.removeItem('nb_pid'); } catch (e) {}
        }
        break;
      }
      case 'lobbyPlayers':
        uiPlayers(m.players || []);
        break;
      case 'started':
        els.padLock.classList.remove('hidden');
        break;
      case 'game':
        game = m;
        updateGame();
        if (m.phase === 'roll' || m.phase === 'settle') drawMini(null);
        break;
      case 'paused':
        if (game) { game.paused = !!m.paused; updateGame(); drawMini(null); }
        break;
      case 'roomReset':
        lastResultKey = '';
        lastPinSig = '';
        setTimeout(fitCanvas, 60);
        els.overScreen.classList.add('hidden');
        els.playScreen.classList.remove('hidden');
        els.padLock.classList.remove('hidden');
        game = null;
        els.scoreStrip.innerHTML = '';
        els.scoreStrip.dataset.sig = '';
        els.turnEyebrow.textContent = 'LOBİ';
        els.turnTitle.textContent = 'Yeni oyun hazırlanıyor…';
        els.turnMeta.textContent = 'Tablet ekranına bak';
        els.turnBarFill.style.width = '0%';
        els.lockText.textContent = 'Bekleniyor';
        els.resultPop.classList.remove('show');
        els.ball.style.transform = '';
        els.ball.style.opacity = '';
        break;
      case 'gameover':
        // game mesajindaki 'over' durumu da yakalar
        break;
      case 'thrown':
        vibrate(35);
        break;
      case 'pong': {
        const rtt = Math.round(performance.now() - m.ts);
        els.footPing.textContent = rtt + ' ms';
        break;
      }
      case 'hostAway':
        els.lockText.textContent = 'Tablet bağlantısı koptu…';
        els.padLock.classList.remove('hidden');
        els.pad.classList.remove('ready');
        break;
      case 'hostBack':
        els.lockText.textContent = 'Sıra: ' + ((game && game.players.find(p => p.id === game.current) || {}).name || '—');
        break;
      case 'closed':
        closed = true;
        els.playScreen.classList.add('hidden');
        els.overScreen.classList.add('hidden');
        els.closedScreen.classList.remove('hidden');
        break;
      default:
        break;
    }
  }

  function uiPlayers(players) {
    if (!players.length) return;
    const mine = players.find(p => p.id === myId);
    if (mine) {
      els.meName.textContent = mine.name;
      els.meDot.style.setProperty('--c', mine.color);
    }
  }

  /* ---------------- oyun arayüzü ---------------- */
  function totalOf(frames) {
    if (!frames) return 0;
    for (let i = 9; i >= 0; i--) if (frames[i] && frames[i].total !== null && frames[i].total !== undefined) return frames[i].total;
    return 0;
  }

  function updateGame() {
    if (!game) return;
    const cur = game.players.find(p => p.id === game.current);
    const paused = !!game.paused;
    const myTurn = game.phase === 'turn' && game.current === myId && !paused;
    const over = game.phase === 'over';

    els.playScreen.classList.toggle('hidden', over);
    els.overScreen.classList.toggle('hidden', !over);
    if (over) { renderOver(); return; }

    // skor şeridi
    const sig = game.players.map(p => `${p.id}:${totalOf(p.frames)}`).join('|') + '#' + game.current;
    if (els.scoreStrip.dataset.sig !== sig) {
      els.scoreStrip.dataset.sig = sig;
      els.scoreStrip.innerHTML = '';
      game.players.forEach(p => {
        const d = document.createElement('div');
        d.className = 'sc' + (p.id === game.current ? ' cur' : '');
        d.innerHTML = `<i style="--c:${p.color}"></i><span></span><b>${totalOf(p.frames)}</b>`;
        d.querySelector('span').textContent = p.name;
        els.scoreStrip.appendChild(d);
      });
    }

    const ballLabel = game.ballNo === 0 ? '1. ATIŞ' : game.ballNo === 1 ? '2. ATIŞ' : '3. ATIŞ';
    els.turnCard.classList.toggle('mine', myTurn);
    if (over) {
      els.turnEyebrow.textContent = 'BİTTİ';
    } else if (paused) {
      els.turnEyebrow.textContent = 'DURAKLATILDI';
      els.turnTitle.textContent = 'Mola';
      els.turnMeta.textContent = 'Devam etmek için tablet ekranına bak';
    } else if (myTurn) {
      els.turnEyebrow.textContent = 'SIRA SENDE';
      els.turnTitle.textContent = 'Topu savur!';
      els.turnMeta.textContent = `${game.frameNo}. FRAME · ${ballLabel}`;
    } else if (game.phase === 'roll' || game.phase === 'settle' || game.phase === 'result') {
      els.turnEyebrow.textContent = 'ATIŞ YAPILDI';
      els.turnTitle.textContent = cur ? cur.name : '—';
      els.turnMeta.textContent = 'Kukalar düşüyor…';
    } else {
      els.turnEyebrow.textContent = 'SIRA';
      els.turnTitle.textContent = cur ? cur.name : '—';
      els.turnMeta.textContent = `${game.frameNo}. FRAME · ${ballLabel}`;
    }

    const progress = clamp(((game.frameNo - 1) + (game.ballNo || 0) / 2) / 10, 0, 1);
    els.turnBarFill.style.width = (progress * 100).toFixed(1) + '%';

    const rollingPhase = game.phase === 'roll' || game.phase === 'settle' || game.phase === 'result';
    const mineRolling = rollingPhase && game.current === myId && !paused;
    els.pad.classList.toggle('rolling', mineRolling);
    els.padHint.style.opacity = mineRolling ? '0' : '';
    els.ball.style.opacity = mineRolling ? '0' : '';
    els.pad.classList.toggle('locked', !myTurn);
    els.pad.classList.toggle('ready', myTurn);
    els.padLock.classList.toggle('hidden', myTurn);
    if (!myTurn) {
      if (over) els.lockText.textContent = '';
      else if (paused) els.lockText.textContent = 'Duraklatıldı';
      else if (mineRolling) els.lockText.textContent = 'Top pistte…';
      else els.lockText.textContent = 'Sıra: ' + (cur ? cur.name : '—');
      els.padHint.style.opacity = '';
      els.ball.style.transform = '';
      els.meterFill.style.height = '0%';
      els.meterNum.textContent = '0';
    }

    if (myTurn && !wasMyTurn) {
      vibrate([50, 40, 110]);
      fitCanvas();
      drawMini(null);
    }
    wasMyTurn = myTurn;

    // sonuç balonu
    if (game.lastShot && game.lastShot.playerId === myId) {
      const key = game.lastShot.playerId + ':' + game.lastShot.index + ':' + game.lastShot.rolls.join(',');
      if (key !== lastResultKey) {
        lastResultKey = key;
        showResult(game.lastShot.pins);
      }
    }
    // kuka durumu degistiyse mini pisti tazele
    const pinSig = game.pins ? game.pins.map(p => (p.down ? '1' : '0')).join('') + (paused ? 'P' : '') : '';
    if (pinSig !== lastPinSig) {
      lastPinSig = pinSig;
      if (!isDragging) drawMini(null);
    }
  }

  function renderOver() {
    if (!game) return;
    const ps = game.players.map(p => ({ ...p, total: totalOf(p.frames) }));
    const max = Math.max(...ps.map(p => p.total), 0);
    const winners = ps.filter(p => p.total === max);
    const me = ps.find(p => p.id === myId);
    els.overTitle.textContent = winners.some(w => w.id === myId)
      ? (winners.length > 1 ? 'Berabere!' : 'Kazandın! 🎉')
      : (winners.length > 1 ? 'Berabere' : `${winners[0] ? winners[0].name : ''} kazandı`);
    els.overScores.innerHTML = '';
    ps.sort((a, b) => b.total - a.total).forEach(p => {
      const row = document.createElement('div');
      row.className = 'over-row' + (p.total === max ? ' win' : '');
      row.innerHTML = `<span class="on"><i style="--c:${p.color}"></i><span></span></span><span class="os">${p.total}</span>`;
      row.querySelector('.on span').textContent = p.name;
      els.overScores.appendChild(row);
    });
    if (me && winners.some(w => w.id === myId)) vibrate([60, 60, 60, 60, 160]);
  }

  function showResult(pins) {
    const el = els.resultPop;
    els.resultPins.textContent = pins === 10 ? 'STRIKE' : String(pins);
    el.classList.toggle('strike', pins === 10);
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    vibrate(pins === 10 ? [30, 40, 30, 40, 120] : 45);
  }

  function vibrate(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
  }

  /* ---------------- savurma ---------------- */
  const gesture = {
    active: false,
    id: null,
    startX: 0, startY: 0,
    x: 0, y: 0,
    startT: 0,
    lastT: 0,
    lastX: 0,
    vx: 0,
    vxEarly: 0,
    vxLate: 0,
    moves: [],
    power: 0, angle: 0, spin: 0,
  };

  function padRect() { return els.pad.getBoundingClientRect(); }

  function computeGesture() {
    const r = padRect();
    const dy = gesture.startY - gesture.y;
    const dx = gesture.x - gesture.startX;
    const power = clamp(dy / (r.height * 0.62), 0, 1);
    const angle = clamp(dx / (r.width * 0.55), -1, 1);
    const spin = clamp((gesture.vxLate - gesture.vxEarly) * 0.55, -1, 1);
    gesture.power = power;
    gesture.angle = angle;
    gesture.spin = spin;
    return { power, angle, spin };
  }

  function onDown(e) {
    if (!canThrowNow()) return;
    if (isDragging) return;
    isDragging = true;
    const r = padRect();
    gesture.active = true;
    gesture.id = e.pointerId;
    gesture.startX = e.clientX - r.left;
    gesture.startY = e.clientY - r.top;
    gesture.x = gesture.startX;
    gesture.y = gesture.startY;
    gesture.startT = performance.now();
    gesture.lastT = gesture.startT;
    gesture.lastX = gesture.startX;
    gesture.vx = 0;
    gesture.vxEarly = 0;
    gesture.vxLate = 0;
    gesture.moves = [{ t: gesture.startT, x: gesture.startX, y: gesture.startY }];
    gesture.power = 0; gesture.angle = 0; gesture.spin = 0;
    els.pad.classList.add('dragging');
    try { els.pad.setPointerCapture(e.pointerId); } catch (err) {}
    vibrate(12);
    drawMini({ power: 0, angle: 0, spin: 0 });
  }

  function onMove(e) {
    if (!isDragging || e.pointerId !== gesture.id) return;
    const r = padRect();
    const now = performance.now();
    const nx = e.clientX - r.left;
    const ny = e.clientY - r.top;
    const dt = Math.max(1, now - gesture.lastT);
    const instVx = (nx - gesture.lastX) / dt;
    gesture.vx = gesture.vx * 0.6 + instVx * 0.4;
    gesture.lastT = now;
    gesture.lastX = nx;
    gesture.x = nx;
    gesture.y = ny;
    gesture.moves.push({ t: now, x: nx, y: ny });
    if (gesture.moves.length > 24) gesture.moves.shift();

    const elapsed = now - gesture.startT;
    if (elapsed < 110) gesture.vxEarly = gesture.vxEarly * 0.7 + instVx * 0.3;
    if (elapsed > 110) gesture.vxLate = gesture.vxLate * 0.7 + instVx * 0.3;

    const g = computeGesture();
    updateDragUI(g);
    drawMini(g);
    if (now - lastAimSent > 60) {
      lastAimSent = now;
      send({ t: 'aim', ...g });
    }
  }

  function onUp(e) {
    if (!isDragging || (e && e.pointerId !== gesture.id)) return;
    isDragging = false;
    gesture.active = false;
    els.pad.classList.remove('dragging');
    const g = computeGesture();
    const wasThrow = g.power > 0.16;

    if (wasThrow) {
      send({ t: 'throw', ...g });
      vibrate(30);
      launchBallVisual(g.power);
      els.padHint.style.opacity = '';
    } else {
      send({ t: 'clearAim' });
      els.ball.style.transform = '';
      els.meterFill.style.height = '0%';
      els.meterNum.textContent = '0';
    }
    computeGesture();
    drawMini(null);
    setTimeout(() => {
      els.meterFill.style.height = '0%';
      els.meterNum.textContent = '0';
    }, wasThrow ? 500 : 0);
  }

  function updateDragUI(g) {
    const r = padRect();
    const dy = gesture.startY - gesture.y;
    const lift = clamp(dy * 0.42, 0, r.height * 0.5);
    els.ball.style.transform = `translateY(${-lift}px) scale(${1 + g.power * 0.16}) rotate(${g.angle * 18}deg)`;
    els.meterFill.style.height = (g.power * 100).toFixed(0) + '%';
    els.meterNum.textContent = Math.round(g.power * 100);
  }

  function launchBallVisual(power) {
    els.ball.style.transition = 'transform 0.35s ease-in, opacity 0.35s';
    els.ball.style.transform = `translateY(${-120 - power * 60}px) scale(0.22) rotate(${(power - 0.5) * 30}deg)`;
    els.ball.style.opacity = '0.18';
    setTimeout(() => {
      els.ball.style.transition = '';
      els.ball.style.transform = '';
      els.ball.style.opacity = '';
    }, 620);
  }

  /* ---------------- hareket sensörü (sallayarak atma) ---------------- */
  const motion = {
    enabled: false,
    listening: false,
    supported: typeof window.DeviceMotionEvent !== 'undefined',
    sawSample: false,
    tilt: 0,          // -1..1  (sağa yatırma = +)
    tiltSmooth: 0,
    tiltZero: null,   // telefonun doğal tutuş açısı
    tiltAvailable: false,
    lastTiltSend: 0,
    lastTiltValue: null,
    // ivme ölçümü
    gravity: { x: 0, y: 0, z: 9.81 },
    gravityReady: false,
    // sallama algılama
    swing: null,      // { startT, peak, lastT }
    swingTimer: 0,
    cooldownUntil: 0,
    liveMag: 0,
  };

  function canThrowNow() {
    return !!game && !game.paused && game.phase === 'turn' && game.current === myId;
  }

  function setSensorUI(state, text) {
    if (!els.sensorState) return;
    els.sensorState.textContent = text;
    els.sensorState.classList.toggle('on', state === 'on');
    els.sensorState.classList.toggle('err', state === 'err');
    if (els.btnSensor) els.btnSensor.classList.toggle('on', state === 'on');
    if (els.sensorBtnText) els.sensorBtnText.textContent = state === 'on' ? 'Sallama açık' : 'Sallayarak at';
    if (els.pad) els.pad.classList.toggle('sensor-on', state === 'on');
    if (els.padHint && state === 'on') {
      const b = els.padHint.querySelector('b');
      if (b) b.textContent = 'Salla veya yukarı savur';
    } else if (els.padHint) {
      const b = els.padHint.querySelector('b');
      if (b) b.textContent = 'Yukarı doğru savur';
    }
  }

  function resetShakeUI() {
    els.pad.classList.remove('shaking');
    els.meterFill.style.height = '0%';
    els.meterNum.textContent = '0';
  }

  function armSwingTimer() {
    clearTimeout(motion.swingTimer);
    motion.swingTimer = setTimeout(() => finalizeSwing(), 180);
  }

  function finalizeSwing() {
    clearTimeout(motion.swingTimer);
    const sw = motion.swing;
    motion.swing = null;
    els.pad.classList.remove('shaking');
    if (!sw) return;

    const peak = sw.peak;
    const elapsed = performance.now() - sw.startT;
    const START = 6.0;

    // çok zayıf hareket: atış sayılmaz
    if (peak < START + 2.4 || (elapsed < 45 && peak < START + 9)) {
      resetShakeUI();
      return;
    }
    const power = clamp(0.18 + (peak - START) / 24, 0.18, 1);
    doSensorThrow(power);
  }

  async function enableMotion() {
    if (motion.enabled) return;
    if (typeof window.DeviceMotionEvent === 'undefined') {
      setSensorUI('err', 'sensör yok');
      return;
    }
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') {
      setSensorUI('err', 'HTTPS gerekli');
      return;
    }
    try {
      // iOS 13+: kullanıcı hareketinden sonra izin ister
      if (typeof DeviceMotionEvent.requestPermission === 'function') {
        const res = await DeviceMotionEvent.requestPermission();
        if (res !== 'granted') { setSensorUI('err', 'izin verilmedi'); return; }
      }
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try { await DeviceOrientationEvent.requestPermission(); } catch (e) {}
      }
    } catch (e) {
      setSensorUI('err', 'izin hatası');
      return;
    }

    if (!motion.listening) {
      window.addEventListener('devicemotion', onMotion, { passive: true });
      window.addEventListener('deviceorientation', onOrient, { passive: true });
      motion.listening = true;
      // ekran dönerse yatay/dikey ekseni yeniden kalibre et
      const orient = window.screen && window.screen.orientation;
      if (orient && orient.addEventListener) orient.addEventListener('change', () => { motion.tiltZero = null; });
      window.addEventListener('orientationchange', () => { motion.tiltZero = null; });
    }

    motion.enabled = true;
    motion.sawSample = false;
    motion.tiltZero = null;
    motion.tiltAvailable = false;
    motion.tiltSmooth = 0;
    motion.gravityReady = false;
    motion.swing = null;
    motion.lastTiltValue = null;
    motion.cooldownUntil = performance.now() + 500;  // açılış sarsıntısı atış sayılmasın
    setSensorUI('on', 'hazır · salla');
    vibrate(25);

    // veri gelmiyor mu? (masaüstü tarayıcı)
    setTimeout(() => {
      if (motion.enabled && !motion.sawSample) setSensorUI('err', 'sensör verisi yok');
    }, 2200);
  }

  function onOrient(e) {
    if (!motion.enabled) return;
    const screenAngle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    let gamma;
    if (Math.abs(screenAngle) === 90) {
      // yatay tutuluyorsa beta kullanılır (ekran yönüne göre işaret)
      gamma = (typeof e.beta === 'number' ? e.beta : 0) * (screenAngle > 0 ? 1 : -1);
    } else {
      gamma = e.gamma;
    }
    if (typeof gamma !== 'number' || isNaN(gamma)) return;

    // ilk örnek telefonun doğal tutuş açısıdır -> sıfır noktası
    if (motion.tiltZero === null) motion.tiltZero = gamma;
    motion.tiltAvailable = true;
    motion.tilt = clamp((gamma - motion.tiltZero) / 16, -1, 1);
  }

  // eğim -> nişan açısı (ölü bölge + hafif kazanç; kenar kukalara erişim için)
  function aimAngle() {
    let t = clamp(motion.tiltSmooth || 0, -1, 1);
    const dead = 0.05;
    if (Math.abs(t) < dead) return 0;
    t = Math.sign(t) * (Math.abs(t) - dead) / (1 - dead);
    return clamp(t * 1.12, -1, 1);
  }

  function onMotion(e) {
    if (!motion.enabled) return;
    motion.sawSample = true;

    const inc = e.accelerationIncludingGravity;
    const lin = e.acceleration;
    let ax = 0, ay = 0, az = 0;

    if (lin && (lin.x !== null || lin.y !== null || lin.z !== null)) {
      ax = lin.x || 0; ay = lin.y || 0; az = lin.z || 0;
    } else if (inc && (inc.x !== null || inc.y !== null || inc.z !== null)) {
      // yerçekimini yavaş bir alçak geçirenle takip edip ivmeden çıkar
      if (!motion.gravityReady) {
        motion.gravity.x = inc.x || 0;
        motion.gravity.y = inc.y || 0;
        motion.gravity.z = inc.z || 0;
        motion.gravityReady = true;
        return;
      }
      const g = motion.gravity;
      g.x = g.x * 0.8 + (inc.x || 0) * 0.2;
      g.y = g.y * 0.8 + (inc.y || 0) * 0.2;
      g.z = g.z * 0.8 + (inc.z || 0) * 0.2;
      ax = (inc.x || 0) - g.x;
      ay = (inc.y || 0) - g.y;
      az = (inc.z || 0) - g.z;
    } else {
      return;
    }

    const mag = Math.hypot(ax, ay, az);
    if (!isFinite(mag)) return;
    motion.liveMag = motion.liveMag * 0.5 + mag * 0.5;

    const now = performance.now();

    if (!canThrowNow()) {
      if (motion.swing) {
        motion.swing = null;
        clearTimeout(motion.swingTimer);
        resetShakeUI();
      }
      return;
    }
    if (now < motion.cooldownUntil) return;

    const START = 6.0;      // sallama başlangıcı (m/s²)
    const END = 2.6;        // sallama bitti
    if (!motion.swing) {
      if (mag >= START) {
        motion.swing = { startT: now, peak: mag, lastT: now };
        els.pad.classList.add('shaking');
        armSwingTimer();
      }
      return;
    }

    // devam eden sallama
    if (mag > motion.swing.peak) motion.swing.peak = mag;
    if (mag > END) motion.swing.lastT = now;
    armSwingTimer();

    // canlı güç göstergesi: sallarken ne kadar güçlü olduğunu göster
    const preview = clamp((motion.swing.peak - START) / 20, 0, 1);
    els.meterFill.style.height = (preview * 100).toFixed(0) + '%';
    els.meterNum.textContent = Math.round(preview * 100);

    const idle = now - motion.swing.lastT;
    const elapsed = now - motion.swing.startT;
    if (idle > 90 || elapsed > 480) finalizeSwing();
  }

  function doSensorThrow(power) {
    if (!canThrowNow() || isDragging) return;
    const tilt = aimAngle();
    const payload = { power, angle: tilt, spin: tilt * 0.3 };
    send({ t: 'throw', ...payload });
    motion.cooldownUntil = performance.now() + 1000;
    vibrate([28, 30, 45]);
    launchBallVisual(power);
    els.meterFill.style.height = (power * 100).toFixed(0) + '%';
    els.meterNum.textContent = Math.round(power * 100);
    els.padHint.style.opacity = '';
    drawMini(null);
    setTimeout(() => {
      els.meterFill.style.height = '0%';
      els.meterNum.textContent = '0';
    }, 700);
  }

  if (els.btnSensor) {
    els.btnSensor.addEventListener('click', (e) => {
      e.preventDefault();
      if (motion.enabled) {
        // kapat
        motion.enabled = false;
        motion.swing = null;
        clearTimeout(motion.swingTimer);
        resetShakeUI();
        setSensorUI('off', 'kapalı');
        els.ball.style.transform = '';
        send({ t: 'clearAim' });
      } else {
        enableMotion();
      }
    });
  }

  // eğimle nişan: sıra bendeyse mini pistte yönü göster
  function updateTiltAim() {
    if (!motion.enabled || !motion.tiltAvailable) return;
    motion.tiltSmooth += (motion.tilt - motion.tiltSmooth) * 0.25;
    if (!canThrowNow() || isDragging || motion.swing) return;

    const now = performance.now();
    if (now - motion.lastTiltSend < 80) return;

    const tilt = aimAngle();

    // gereksiz ağ trafiğini azalt: değer değişmediyse seyrek gönder
    if (motion.lastTiltValue !== null &&
        Math.abs(tilt - motion.lastTiltValue) < 0.008 &&
        now - motion.lastTiltSend < 240) return;

    motion.lastTiltSend = now;
    motion.lastTiltValue = tilt;
    const vals = { power: 0.82, angle: tilt, spin: tilt * 0.3 };
    send({ t: 'aim', ...vals });
    drawMini(vals);
    els.ball.style.transform = `translateX(${tilt * 26}px) rotate(${tilt * 10}deg)`;
  }
  setInterval(updateTiltAim, 40);


  for (const ev of ['pointerdown']) els.pad.addEventListener(ev, onDown);
  for (const ev of ['pointermove']) els.pad.addEventListener(ev, onMove);
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) els.pad.addEventListener(ev, onUp);

  // pad disinda birakirsa da atis sayilsin
  window.addEventListener('pointerup', (e) => { if (isDragging) onUp(e); });

  /* ---------------- mini koridor cizimi ---------------- */
  const ctx = els.mini.getContext('2d');

  function fitCanvas() {
    const r = els.mini.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    els.mini.width = Math.max(1, Math.round(r.width * dpr));
    els.mini.height = Math.max(1, Math.round(r.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMini(null);
  }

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
      if (Math.abs(x) > 0.48) break;
      if (z - out[out.length - 1].z > 0.6) out.push({ x, z });
    }
    return out;
  }

  const PINS = [
    [0, 15.0],
    [-0.1524, 15.264], [0.1524, 15.264],
    [-0.3048, 15.528], [0, 15.528], [0.3048, 15.528],
    [-0.4572, 15.792], [-0.1524, 15.792], [0.1524, 15.792], [0.4572, 15.792],
  ];

  function livePins() {
    if (game && Array.isArray(game.pins) && game.pins.length === 10) return game.pins;
    return PINS.map(([x, z], i) => ({ n: i + 1, x, z, down: false, fall: 0, swept: false }));
  }

  function drawMini(g) {
    const w = els.mini.clientWidth;
    const h = els.mini.clientHeight;
    if (w < 4 || h < 4) return;
    ctx.clearRect(0, 0, w, h);

    const cx = w / 2;
    const pins = livePins();
    const standing = pins.filter(p => !p.down).length;

    /* -------- üst: kuka panosu (gerçek üçgen dizilim, büyük) -------- */
    const headY = 12;
    const deckTop = 22;
    const deckH = Math.max(78, Math.min(126, h * 0.30));
    const deckBottom = deckTop + deckH;
    const rowGap = deckH * 0.26;
    const colGap = Math.min(w * 0.125, rowGap * 0.92);
    const pinR = clamp(Math.min(colGap * 0.46, rowGap * 0.42), 4.2, 9.5);
    const deckCY = deckTop + deckH * 0.54;
    const deckCX = cx;

    // pano zemini
    const deckGrad = ctx.createLinearGradient(0, deckTop, 0, deckBottom);
    deckGrad.addColorStop(0, 'rgba(162, 75, 255, 0.10)');
    deckGrad.addColorStop(1, 'rgba(62, 232, 255, 0.05)');
    ctx.beginPath();
    roundRect(ctx, deckCX - colGap * 2.5, deckTop, colGap * 5, deckH, 10);
    ctx.fillStyle = deckGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(162, 75, 255, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // kuka noktalari: 1-2-3-4 dizilim (1 numarali kuka en onde = panonun altinda)
    const rows = [1, 2, 3, 4];
    let idx = 0;
    for (let r = 0; r < rows.length; r++) {
      const count = rows[r];
      const py = deckCY + (1.5 - r) * rowGap;
      for (let i = 0; i < count; i++) {
        // dunya -X = ekranin sagi; panoyu tabletle ayni yonde goster
        const px = deckCX - (i - (count - 1) / 2) * colGap;
        const pin = pins[idx++];
        const down = pin && pin.down;
        if (!pin) continue;

        if (down) {
          // düşen kuka: soluk + kırmızı çarpı
          ctx.beginPath();
          ctx.arc(px, py, pinR * 0.9, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 63, 130, 0.13)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(255, 120, 165, 0.55)';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.strokeStyle = 'rgba(255, 140, 180, 0.95)';
          ctx.lineWidth = 1.8;
          const q = pinR * 0.52;
          ctx.beginPath();
          ctx.moveTo(px - q, py - q); ctx.lineTo(px + q, py + q);
          ctx.moveTo(px + q, py - q); ctx.lineTo(px - q, py + q);
          ctx.stroke();
        } else {
          // ayakta kuka: beyaz gövde + kırmızı boyun halkası
          const pg = ctx.createRadialGradient(px - pinR * 0.35, py - pinR * 0.4, pinR * 0.15, px, py, pinR);
          pg.addColorStop(0, '#ffffff');
          pg.addColorStop(0.72, '#f4ecff');
          pg.addColorStop(1, '#c9b2e8');
          ctx.beginPath();
          ctx.arc(px, py, pinR, 0, Math.PI * 2);
          ctx.fillStyle = pg;
          ctx.shadowColor = 'rgba(255, 245, 255, 0.75)';
          ctx.shadowBlur = 7;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.beginPath();
          ctx.arc(px, py, pinR, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(120, 40, 200, 0.35)';
          ctx.lineWidth = 1;
          ctx.stroke();
          if (pin.n === 1) {
            ctx.beginPath();
            ctx.arc(px, py, pinR * 0.34, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(162, 75, 255, 0.4)';
            ctx.fill();
          }
        }
      }
    }

    // başlık
    ctx.font = '800 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = g ? 'rgba(217, 166, 255, 0.9)' : 'rgba(217, 200, 235, 0.75)';
    let head = `${standing} AYAKTA · ${10 - standing} DÜŞTÜ`;
    if (game && game.paused) head = `DURAKLATILDI · ${standing} AYAKTA`;
    else if (g) {
      const dir = g.angle > 0.12 ? '  SAĞ ›' : g.angle < -0.12 ? '‹ SOL  ' : '';
      head = `NİŞAN${dir} · ${Math.round(g.power * 100)}%`;
    }
    ctx.fillText(head, cx, headY);

    /* -------- alt: pist ve top yolu -------- */
    const top = deckBottom + 8;
    const bottom = h - 16;
    if (bottom - top < 30) return;

    const laneLen = 17.6;
    const halfNear = Math.min(w * 0.40, 145);
    const halfFar = Math.min(w * 0.14, 46);
    const halfAt = (t) => halfNear + (halfFar - halfNear) * t;
    const mapX = (x, t) => cx - (x / 0.5334) * halfAt(t);
    const mapZ = (z) => bottom - (clamp(z, 0, laneLen) / laneLen) * (bottom - top);
    const tOf = (z) => clamp(z, 0, laneLen) / laneLen;

    // koridor dolgusu
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, 'rgba(196, 160, 255, 0.05)');
    grad.addColorStop(1, 'rgba(150, 90, 255, 0.16)');
    ctx.beginPath();
    ctx.moveTo(cx - halfNear, bottom);
    ctx.lineTo(cx + halfNear, bottom);
    ctx.lineTo(cx + halfFar, top);
    ctx.lineTo(cx - halfFar, top);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // ahşap şeritler
    ctx.save();
    ctx.clip();
    for (let i = -7; i <= 7; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + (i / 7) * halfNear, bottom);
      ctx.lineTo(cx + (i / 7) * halfFar, top);
      ctx.strokeStyle = 'rgba(255, 235, 205, 0.055)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
    ctx.restore();

    // neon kenarlar
    ctx.lineWidth = 1.4;
    ctx.shadowBlur = 8;
    ctx.strokeStyle = 'rgba(62, 232, 255, 0.65)';
    ctx.shadowColor = 'rgba(62, 232, 255, 0.8)';
    ctx.beginPath();
    ctx.moveTo(cx - halfNear, bottom);
    ctx.lineTo(cx - halfFar, top);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 63, 164, 0.65)';
    ctx.shadowColor = 'rgba(255, 63, 164, 0.8)';
    ctx.beginPath();
    ctx.moveTo(cx + halfNear, bottom);
    ctx.lineTo(cx + halfFar, top);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // hedef oku: pano ile pisti birbirine bagla
    ctx.beginPath();
    ctx.moveTo(cx - halfFar * 0.5, top);
    ctx.lineTo(cx, top - 6);
    ctx.lineTo(cx + halfFar * 0.5, top);
    ctx.strokeStyle = 'rgba(162, 75, 255, 0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // nisan çizgisi
    if (g) {
      const path = predict(Math.max(g.angle, -1), Math.max(g.power, 0.04), g.spin || 0);
      ctx.beginPath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(217, 166, 255, 0.9)';
      ctx.shadowColor = '#a24bff';
      ctx.shadowBlur = 10;
      path.forEach((pt, i) => {
        const t = tOf(pt.z);
        const px = mapX(pt.x, t);
        const py = mapZ(pt.z);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.shadowBlur = 0;

      const last = path[path.length - 1];
      const lx = mapX(last.x, tOf(last.z));
      const ly = mapZ(last.z);
      ctx.beginPath();
      ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 63, 164, 0.95)';
      ctx.shadowColor = '#ff3fa4';
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // pistteki top
    if (!g && game && game.ball && game.ball.active && game.ball.z > 0.2) {
      const bt = tOf(game.ball.z);
      const bx = mapX(game.ball.x, bt);
      const by = mapZ(game.ball.z);
      const br = 3 + bt * 4.4;
      const bg2 = ctx.createRadialGradient(bx - br * 0.3, by - br * 0.3, 0.5, bx, by, br);
      bg2.addColorStop(0, '#e6c6ff');
      bg2.addColorStop(0.5, '#9b3cff');
      bg2.addColorStop(1, '#3a0a7a');
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fillStyle = bg2;
      ctx.shadowColor = '#a24bff';
      ctx.shadowBlur = 12;
      ctx.fill();
      ctx.shadowBlur = 0;
    }

    // alt bilgi
    ctx.font = '700 8px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 247, 255, 0.55)';
    ctx.fillText('● ayakta', 6, h - 4);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255, 130, 175, 0.75)';
    ctx.fillText('✕ düşen', w - 6, h - 4);
  }

  function roundRect(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  window.addEventListener('resize', () => { fitCanvas(); });
  fitCanvas();
  setTimeout(fitCanvas, 250);

  connect();
})();

