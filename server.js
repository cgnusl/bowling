#!/usr/bin/env node
/**
 * NEON BOWL - tablet + telefon bowling
 *
 *   node server.js              -> http://localhost:8080
 *   PORT=9090 node server.js
 *
 * Tablet/sunucu ekrani : /        (oyun tahtasi + oda kodu)
 * Telefon kumanda      : /t       (odaya katil, savur, at)
 *
 * Gercek zamanli iletisim ayni port uzerinden WebSocket (/ws) ile yapilir.
 * Skor ve fizik sunucuda calisir; tablet sadece cizer.
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const QRCode = require('qrcode');
const { Game } = require('./engine');

const PORT = Number(process.env.PORT || 8080);
const HTTPS_PORT = Number(process.env.HTTPS_PORT || PORT + 360);
const HOST = process.env.HOST || undefined;
const ROOT = path.join(__dirname, 'public');
const CERT_DIR = path.join(__dirname, 'certs');

// Telefonlarin acacagi adres.
// Yayindayken alan adi kullanilir; yerel agda IP'ye donmek icin USE_PUBLIC=0.
// PUBLIC_URL=https://ornek.com seklinde tam adres de verilebilir.
const PUBLIC_DOMAIN = (process.env.PUBLIC_HOST || 'bowling-ydv6.onrender.com').replace(/^https?:\/\//, '').replace(/\/+$/, '');
const PUBLIC_URL = (process.env.PUBLIC_URL || `https://${PUBLIC_DOMAIN}`).replace(/\/+$/, '');
const USE_PUBLIC = process.env.USE_PUBLIC !== '0';
// Render gibi barindiricilarda TLS disarida sonlanir; yerelde sensorler icin kendimiz acariz.
const IS_HOSTED = !!(process.env.RENDER || process.env.RENDER_EXTERNAL_URL);
const SELF_TLS = process.env.SELF_TLS !== '0' && !IS_HOSTED;

let phoneBase = USE_PUBLIC ? PUBLIC_URL : `http://localhost:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

const COLORS = ['#b06bff', '#2fe3c6', '#ffd93d', '#ff5f9e'];

/* ------------------------------------------------------------------ */
/* Yardimcilar                                                         */
/* ------------------------------------------------------------------ */
function lanIP() {
  const nets = os.networkInterfaces();
  let fallback = null;
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (/^169\.254\./.test(net.address)) continue;
      if (/^192\.168\.|^10\.|^172\.(1[6-9]|2\d|3[01])\./.test(net.address)) return net.address;
      if (!fallback) fallback = net.address;
    }
  }
  return fallback || '127.0.0.1';
}

const IP = lanIP();

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(body);
}

/* ------------------------------------------------------------------ */
/* Oda                                                                 */
/* ------------------------------------------------------------------ */
const rooms = new Map();

class Room {
  constructor(code, host) {
    this.code = code;
    this.host = host;
    this.controllers = new Map(); // ws -> playerId
    this.game = new Game(this);
    this.lastBroadcast = 0;
    this.lastClientBroadcast = 0;
    this.joinUrl = `${phoneBase}/t?oda=${code}`;
    this.qr = null;
    this.timer = null;
    this.closed = false;
    this.syncLobby();

    QRCode.toString(this.joinUrl, { type: 'svg', margin: 0, width: 220, color: { dark: '#0b0618', light: '#ffffff' } })
      .then(svg => {
        this.qr = svg;
        this.sendHost({ t: 'qr', svg });
      })
      .catch(() => {});

    this.timer = setInterval(() => this.tick(), 1000 / 60);
  }

  send(ws, obj) {
    if (!ws || ws.readyState !== 1) return;
    try { ws.send(JSON.stringify(obj)); } catch (e) {}
  }

  sendHost(obj) { this.send(this.host, obj); }

  /** Tablet baglantisi koptu: odayi bir sure canli tut, yeniden baglanmayi bekle. */
  detachHost() {
    if (this.closed) return;
    this.host = null;
    this.broadcastControllers({ t: 'hostAway' });
    clearTimeout(this.graceTimer);
    this.graceTimer = setTimeout(() => this.close(), 90000);
  }

  /** Yenilenen tablet sayfasi ayni odaya geri baglanir. */
  rebindHost(ws) {
    clearTimeout(this.graceTimer);
    this.host = ws;
    this.lastBroadcast = 0;
    this.lastClientBroadcast = 0;
    this.sendHost({
      t: 'room',
      code: this.code,
      joinUrl: this.joinUrl,
      ip: IP,
      port: PORT,
      qr: this.qr,
      maxPlayers: this.game.maxPlayers,
      resumed: true,
    });
    this.syncLobby();
    this.broadcastControllers({ t: 'hostBack' });
  }

  broadcastControllers(obj) {
    for (const ws of this.controllers.keys()) this.send(ws, obj);
  }

  syncLobby() {
    this.sendHost({
      t: 'lobby',
      code: this.code,
      joinUrl: this.joinUrl,
      qr: this.qr,
      players: this.game.players.map(p => ({ id: p.id, name: p.name, color: p.color, local: p.local })),
      maxPlayers: this.game.maxPlayers,
      started: this.game.phase !== 'lobby',
    });
  }

  addController(ws, name, rejoinId) {
    if (rejoinId) {
      const existing = this.game.players.find(p => p.id === rejoinId && !p.local);
      if (existing) {
        this.controllers.set(ws, existing.id);
        existing.connected = true;
        existing.lastSeen = Date.now();
        this.syncLobby();
        this.broadcastControllers({ t: 'lobbyPlayers', players: this.lobbyPlayers() });
        return { ok: true, playerId: existing.id, name: existing.name, color: existing.color, rejoined: true };
      }
    }
    if (this.game.phase !== 'lobby') {
      return { error: 'Oyun basladi. Yeni oyuncu icin tablette "Yeniden" tusuna basilmali.' };
    }
    if (this.game.players.length >= this.game.maxPlayers) {
      return { error: 'Oda dolu (en fazla 4 oyuncu).' };
    }
    let clean = String(name || '').replace(/[<>]/g, '').trim().slice(0, 12);
    if (!clean) clean = 'Oyuncu';
    const used = new Set(this.game.players.map(p => p.name.toLowerCase()));
    let finalName = clean, i = 2;
    while (used.has(finalName.toLowerCase())) finalName = clean.slice(0, 10) + ' ' + i++;

    const player = this.game.addPlayer(finalName, COLORS[this.game.players.length % COLORS.length], false);
    if (!player) return { error: 'Odaya katilamadin.' };

    this.controllers.set(ws, player.id);
    this.syncLobby();
    this.broadcastControllers({ t: 'lobbyPlayers', players: this.lobbyPlayers() });
    return { ok: true, playerId: player.id, name: finalName, color: player.color };
  }

  lobbyPlayers() {
    return this.game.players.map(p => ({ id: p.id, name: p.name, color: p.color, local: p.local }));
  }

  removePlayerBySocket(ws) {
    const id = this.controllers.get(ws);
    this.controllers.delete(ws);
    if (!id) return;
    if (this.game.phase === 'lobby') {
      this.game.players = this.game.players.filter(p => p.id !== id);
      this.syncLobby();
      this.broadcastControllers({ t: 'lobbyPlayers', players: this.lobbyPlayers() });
    } else {
      const p = this.game.players.find(pl => pl.id === id);
      if (p) {
        p.connected = false;
        this.sendHost({ t: 'notice', text: `${p.name} ayrildi. Sira gelirse atlayabilirsin.` });
        this.sendHost({ t: 'playerLeft', playerId: p.id, name: p.name });
      }
    }
  }

  start() {
    if (!this.game.start()) return;
    this.sendHost({ t: 'started' });
    this.broadcastControllers({ t: 'started' });
  }

  reset() {
    this.game.resetToLobby();
    this.broadcastControllers({ t: 'roomReset' });
    this.syncLobby();
  }

  tick() {
    if (this.closed) return;
    try { this._tick(); } catch (e) { console.log('TICK HATA', e && e.stack); }
  }

  _tick() {
    this.game.update(1 / 60);
    this.guardOfflineTurn();
    const now = Date.now();
    if (now - this.lastBroadcast > 32) {
      this.lastBroadcast = now;
      const snap = this.game.snapshot(true);
      this.sendHost(snap);
      if (this.game.phase !== 'lobby') this.syncFrameToControllers(snap);
    }
  }

  /** Sirasi gelen telefon baglantisi kopuksa bir sure sonra otomatik atla. */
  guardOfflineTurn() {
    const g = this.game;
    if (g.paused) { this.offlineSince = 0; return; }
    if (g.phase !== 'turn' || !g.currentPlayer) { this.offlineSince = 0; return; }
    if (g.currentPlayer.connected !== false) { this.offlineSince = 0; return; }
    if (!this.offlineSince) { this.offlineSince = Date.now(); return; }
    if (Date.now() - this.offlineSince > 25000) {
      const cur = g.currentPlayer;
      this.offlineSince = 0;
      if (g.forfeitTurn(cur.id)) {
        this.sendHost({ t: 'notice', text: `${cur.name} baglantisi yok, sira atlandi.` });
      }
    }
  }

  syncFrameToControllers(snap) {
    const now = Date.now();
    if (now - this.lastClientBroadcast < 90) return;
    this.lastClientBroadcast = now;
    const compact = {
      t: 'game',
      phase: snap.phase,
      paused: !!snap.paused,
      frameNo: snap.frameNo,
      current: snap.current,
      ballNo: snap.ballNo,
      players: snap.players.map(p => ({
        id: p.id, name: p.name, color: p.color, rolls: p.rolls, frames: p.frames,
      })),
      pins: snap.pins.map(p => ({
        n: p.n, x: p.x, z: p.z, down: p.down, fall: p.fall, swept: p.swept,
      })),
      lastShot: snap.lastShot,
      aim: snap.aim,
      ball: { x: snap.ball.x, z: snap.ball.z, active: snap.ball.active },
    };
    this.broadcastControllers(compact);
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.graceTimer);
    this.broadcastControllers({ t: 'closed' });
    rooms.delete(this.code);
  }

  onGameOver() {
    this.sendHost({ t: 'gameover' });
    this.broadcastControllers({ t: 'gameover' });
  }
}

function newCode() {
  let code;
  do { code = String(Math.floor(1000 + Math.random() * 9000)); } while (rooms.has(code));
  return code;
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */
function handleRequest(req, res) {
  serve(req, res);
}

function serve(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  let pathname = decodeURIComponent(url.pathname);

  if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }

  if (pathname === '/api/info') {
    return sendJson(res, 200, {
      ip: IP,
      port: PORT,
      publicUrl: PUBLIC_URL,
      phoneBase,
      httpsPort: SELF_TLS ? HTTPS_PORT : null,
      url: `http://${IP}:${PORT}`,
      httpsUrl: USE_PUBLIC ? PUBLIC_URL : `https://${IP}:${HTTPS_PORT}`,
      join: `${phoneBase}/t`,
      tls: phoneBase.startsWith('https'),
    });
  }

  if (pathname === '/api/qr') {
    const target = url.searchParams.get('url') || `${phoneBase}/t`;
    QRCode.toString(target, { type: 'svg', margin: 1, width: 240, color: { dark: '#0b0618', light: '#ffffff' } })
      .then(svg => {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store' });
        res.end(svg);
      })
      .catch(err => sendJson(res, 500, { error: String(err) }));
    return;
  }

  if (pathname === '/t' || pathname === '/kumanda' || pathname === '/controller') pathname = '/controller.html';
  if (pathname === '/') pathname = '/index.html';

  const filePath = path.join(ROOT, path.normalize(pathname).replace(/^(\.\.[/\\])+/, ''));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bulunamadi: ' + pathname);
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  });
}

const server = http.createServer(handleRequest);

/* ------------------------------------------------------------------ */
/* WebSocket (http + https ayni sunucu nesnesi uzerinden)              */
/* ------------------------------------------------------------------ */
const wss = new WebSocketServer({ noServer: true });

function handleUpgrade(req, socket, head) {
  let pathname = '';
  try { pathname = new URL(req.url, 'http://x').pathname; } catch (e) {}
  if (pathname !== '/ws') {
    try { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); } catch (e) {}
    try { socket.destroy(); } catch (e) {}
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
}

server.on('upgrade', handleUpgrade);

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.room = null;
  ws.playerId = null;
  ws.role = null;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', raw => {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch (e) { return; }
    if (!msg || typeof msg.t !== 'string') return;

    switch (msg.t) {
      case 'ping':
        ws.send(JSON.stringify({ t: 'pong', ts: msg.ts }));
        break;

      case 'host': {
        if (ws.room) return;
        // yenilenen tablet onceki odayi geri alabilir
        const wanted = String(msg.code || '').trim();
        const parked = wanted ? rooms.get(wanted) : null;
        if (parked && !parked.closed && parked.host === null) {
          parked.rebindHost(ws);
          ws.room = parked;
          ws.role = 'host';
          console.log(`[oda ${parked.code}] tablet yeniden baglandi`);
          break;
        }
        const code = newCode();
        const room = new Room(code, ws);
        rooms.set(code, room);
        ws.room = room;
        ws.role = 'host';
        room.sendHost({
          t: 'room',
          code,
          joinUrl: room.joinUrl,
          ip: IP,
          port: PORT,
          qr: room.qr,
          maxPlayers: room.game.maxPlayers,
        });
        room.syncLobby();
        console.log(`[oda ${code}] acildi -> ${room.joinUrl}`);
        break;
      }

      case 'join': {
        const room = rooms.get(String(msg.code || '').trim());
        if (!room) { ws.send(JSON.stringify({ t: 'joinError', error: 'Oda bulunamadi. Kodu kontrol et.' })); return; }
        if (ws.room) { ws.send(JSON.stringify({ t: 'joinError', error: 'Zaten bir odadasin.' })); return; }
        const result = room.addController(ws, msg.name, msg.playerId);
        if (result.error) { ws.send(JSON.stringify({ t: 'joinError', error: result.error })); return; }
        ws.room = room;
        ws.role = 'controller';
        ws.playerId = result.playerId;
        ws.send(JSON.stringify({
          t: 'joined', playerId: result.playerId, name: result.name, color: result.color,
          code: room.code, players: room.lobbyPlayers(), started: room.game.phase !== 'lobby',
          rejoined: !!result.rejoined,
        }));
        if (!result.rejoined) console.log(`[oda ${room.code}] ${result.name} katildi (${room.controllers.size} telefon)`);
        else console.log(`[oda ${room.code}] ${result.name} yeniden baglandi`);
        break;
      }

      case 'skip': {
        if (!ws.room || ws.role !== 'host') return;
        const g = ws.room.game;
        if (g.currentPlayer) {
          const cur = g.currentPlayer;
          if (g.forfeitTurn(cur.id)) {
            ws.room.sendHost({ t: 'notice', text: `${cur.name} atlandi.` });
          }
        }
        break;
      }

      case 'rename': {
        if (!ws.room || ws.role !== 'controller') return;
        const p = ws.room.game.players.find(pl => pl.id === ws.playerId);
        if (p && ws.room.game.phase === 'lobby') {
          p.name = String(msg.name || p.name).replace(/[<>]/g, '').trim().slice(0, 12) || p.name;
          ws.room.syncLobby();
        }
        break;
      }

      case 'aim': {
        if (!ws.room || !ws.room.game.canThrow(ws.playerId)) return;
        ws.room.game.aim = {
          playerId: ws.playerId,
          power: Math.max(0, Math.min(1, Number(msg.power) || 0)),
          angle: Math.max(-1, Math.min(1, Number(msg.angle) || 0)),
          spin: Math.max(-1, Math.min(1, Number(msg.spin) || 0)),
        };
        break;
      }

      case 'clearAim':
        if (ws.room && ws.room.game && ws.room.game.aim && ws.room.game.aim.playerId === ws.playerId) {
          ws.room.game.aim = null;
        }
        break;

      case 'throw': {
        if (!ws.room) return;
        const room = ws.room;
        let ok = false;
        if (ws.role === 'controller') {
          ok = room.game.throwBall(ws.playerId, msg);
        } else if (ws.role === 'host') {
          const local = room.game.players.find(p => p.local && p.connected);
          if (local) ok = room.game.throwBall(local.id, msg);
        }
        if (ok) {
          // atisi yapan telefona onay
          if (ws.role === 'controller') ws.send(JSON.stringify({ t: 'thrown', power: msg.power }));
          room.sendHost({ t: 'throwStart' });
        }
        break;
      }

      case 'start':
        if (ws.room && ws.role === 'host') ws.room.start();
        break;

      case 'pause':
        if (!ws.room || ws.role !== 'host') return;
        if (ws.room.game.setPaused(true)) {
          ws.room.sendHost(ws.room.game.snapshot(false));
          ws.room.broadcastControllers({ t: 'paused', paused: true });
        }
        break;

      case 'resume':
        if (!ws.room || ws.role !== 'host') return;
        if (ws.room.game.setPaused(false)) {
          ws.room.sendHost(ws.room.game.snapshot(false));
          ws.room.broadcastControllers({ t: 'paused', paused: false });
        }
        break;

      case 'endGame':
        if (ws.room && ws.role === 'host') ws.room.game.endGame();
        break;

      case 'reset':
        if (ws.room && ws.role === 'host') ws.room.reset();
        break;

      case 'rematch':
        if (ws.room && ws.role === 'host') {
          ws.room.reset();
          if (ws.room.game.players.length) ws.room.start();
        }
        break;

      case 'addLocal': {
        if (!ws.room || ws.role !== 'host') return;
        const room = ws.room;
        if (room.game.phase !== 'lobby' || room.game.players.some(p => p.local)) return;
        room.game.addPlayer('Sen', '#ffd93d', true);
        room.syncLobby();
        break;
      }

      case 'removeLocal': {
        if (!ws.room || ws.role !== 'host') return;
        const room = ws.room;
        if (room.game.phase !== 'lobby') return;
        room.game.players = room.game.players.filter(p => !p.local);
        room.syncLobby();
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    if (!ws.room) return;
    const room = ws.room;
    if (ws.role === 'host') {
      console.log(`[oda ${room.code}] tablet baglantisi koptu (90 sn bekleniyor)`);
      room.detachHost();
    } else if (ws.role === 'controller') {
      room.removePlayerBySocket(ws);
    }
    ws.room = null;
  });

  ws.on('error', () => {});
});

const aliveTimer = setInterval(() => {
  wss.clients.forEach(ws => {
    if (ws.isAlive === false) { try { ws.terminate(); } catch (e) {} return; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 30000);

wss.on('close', () => clearInterval(aliveTimer));

/* ------------------------------------------------------------------ */
/* HTTPS (telefon hareket sensorleri icin gerekli)                     */
/* ------------------------------------------------------------------ */
async function ensureCert() {
  try {
    const metaPath = path.join(CERT_DIR, 'meta.json');
    const certPath = path.join(CERT_DIR, 'cert.pem');
    const keyPath = path.join(CERT_DIR, 'key.pem');
    if (fs.existsSync(metaPath) && fs.existsSync(certPath) && fs.existsSync(keyPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta.ip === IP) {
        return { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) };
      }
    }

    let selfsigned;
    try { selfsigned = require('selfsigned'); } catch (e) { return null; }

    const pems = await selfsigned.generate(
      [{ name: 'commonName', value: IP }],
      {
        days: 3650,
        keySize: 2048,
        extensions: [
          { name: 'basicConstraints', cA: false },
          { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
          { name: 'extKeyUsage', serverAuth: true },
          { name: 'subjectAltName', altNames: [
            { type: 7, ip: IP },
            { type: 7, ip: '127.0.0.1' },
            { type: 2, value: 'localhost' },
          ] },
        ],
      }
    );
    fs.mkdirSync(CERT_DIR, { recursive: true });
    fs.writeFileSync(certPath, pems.cert);
    fs.writeFileSync(keyPath, pems.private);
    fs.writeFileSync(metaPath, JSON.stringify({ ip: IP, created: new Date().toISOString() }));
    return { cert: pems.cert, key: pems.private };
  } catch (e) {
    return null;
  }
}

async function main() {
  // Barindiricida TLS disarida sonlanir; yerelde sensorler icin kendinden imzali sertifika acariz.
  const tls = SELF_TLS ? await ensureCert() : null;
  let httpsServer = null;

  if (tls) {
    httpsServer = https.createServer({ cert: tls.cert, key: tls.key }, handleRequest);
    httpsServer.on('upgrade', handleUpgrade);
    httpsServer.on('error', (e) => {
      console.log(`  HTTPS port ${HTTPS_PORT} acilamadi (${e.code}); telefon icin HTTP kullanilacak.`);
      if (!USE_PUBLIC) phoneBase = `http://${IP}:${PORT}`;
    });
  }

  if (!USE_PUBLIC) {
    phoneBase = httpsServer ? `https://${IP}:${HTTPS_PORT}` : `http://${IP}:${PORT}`;
  }

  if (httpsServer) {
    httpsServer.listen(HTTPS_PORT, HOST, () => {
      console.log(`  HTTPS hazir : https://${IP}:${HTTPS_PORT}  (telefon sallama icin)`);
    });
  }

  server.listen(PORT, HOST, () => {
    const addr = server.address();
    console.log('');
    console.log('  NEON BOWL hazir');
    console.log('  -----------------------------');
    console.log(`  Tablet / sunucu : http://localhost:${PORT}  (${addr && addr.address})`);
    console.log(`  Telefon         : ${phoneBase}/t`);
    console.log(`  Ag IP           : ${IP}`);
    if (IS_HOSTED) {
      console.log(`  Yayin adresi    : ${PUBLIC_URL}  (TLS saglayici tarafindan)`);
    } else if (!httpsServer) {
      console.log('  HTTPS yok -> telefonu sallayarak atma calismayabilir (savurma calisir).');
    }
    console.log('');
    if (USE_PUBLIC) {
      console.log('  Telefonlar yayin adresini acar; internet baglantisi gerekir.');
      if (!IS_HOSTED) console.log('  Yerel agda oynamak icin: USE_PUBLIC=0  (ornek: set USE_PUBLIC=0 && node server.js)');
    } else {
      console.log('  Telefon ve tablet ayni Wi-Fi aginda olmali.');
      if (httpsServer) console.log('  Telefonda sertifika uyarisi cikarsa: Gelismis -> Devam et.');
    }
    console.log('  Kapatmak icin Ctrl+C.');
    console.log('');
  });
}

main();
