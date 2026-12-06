'use strict';
/**
 * NEON BOWL - oyun motoru
 * Sunucu tarafi otoriter fizik + standart 10 kuka skorlamasi.
 * Harici bagimlilik yok.
 */

const TICK = 1 / 60;

const CFG = {
  laneHalf: 0.5334,      // koridor yari genisligi (m)
  approach: 4.5,         // atis cizgisinin gerisi
  headPinZ: 15.0,       // 1 numarali kukanin uzakligi (m)
  pinSpacing: 0.3048,    // kuka merkezleri arasi (m)
  rowSpacing: 0.264,
  ballR: 0.109,
  pinR: 0.062,
  ballMass: 7.2,
  pinMass: 1.45,
  pinScatter: 0.7,
  pinRest: 0.92,
  pinFriction: 3.4,
  maxSpeed: 12,
  // Nisan: angle 0..1 -> yana acilma. Tam egimde en dis kuka vurulur, oluge kacmaz.
  aimSide: 0.265,     // yanal hiz katsayisi
  aimOffset: 0.13,    // baslangic yan kaymasi
};

const PIN_LAYOUT = [];
(() => {
  let n = 1;
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i <= row; i++) {
      PIN_LAYOUT.push({
        n: n++,
        x: (i - row / 2) * CFG.pinSpacing,
        z: CFG.headPinZ + row * CFG.rowSpacing,
      });
    }
  }
})();

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function rnd(a, b) { return a + Math.random() * (b - a); }

/* ------------------------------------------------------------------ */
/* Skor tablosu                                                        */
/* ------------------------------------------------------------------ */
function computeFrames(rolls) {
  const frames = [];
  let idx = 0;
  let total = 0;

  for (let f = 0; f < 10; f++) {
    if (idx >= rolls.length) { frames.push({ rolls: [], total: null }); continue; }

    if (f === 9) {
      const rs = rolls.slice(idx, idx + 3);
      const done = rs.length >= 3 || (rs.length >= 2 && rs[0] + rs[1] < 10);
      const sum = rs.reduce((a, b) => a + b, 0);
      frames.push({ rolls: rs, total: done ? total + sum : null });
      break;
    }

    const a = rolls[idx];
    let complete = false;

    if (a === 10) {
      const b = rolls[idx + 1], c = rolls[idx + 2];
      complete = b !== undefined && c !== undefined;
      if (complete) total += 10 + b + c;
      frames.push({ rolls: [10], total: complete ? total : null });
      idx += 1;
    } else if (rolls[idx + 1] === undefined) {
      frames.push({ rolls: [a], total: null });
      idx += 2;
    } else {
      const b = rolls[idx + 1];
      if (a + b === 10) {
        const c = rolls[idx + 2];
        complete = c !== undefined;
        if (complete) total += 10 + c;
        frames.push({ rolls: [a, b], total: complete ? total : null });
      } else {
        total += a + b;
        frames.push({ rolls: [a, b], total });
      }
      idx += 2;
    }
  }
  return frames;
}

/* ------------------------------------------------------------------ */
/* Yardimci                                                           */
/* ------------------------------------------------------------------ */
function makePin(layout) {
  return {
    n: layout.n,
    bx: layout.x,
    bz: layout.z,
    x: layout.x,
    z: layout.z,
    vx: 0,
    vz: 0,
    down: false,
    swept: false,
    fall: 0,      // 0..1 dusme animasyonu
    fx: 0,        // dusme yonu
    fz: 1,
    spin: 0,
    wob: 0,
    moving: false,
  };
}

class Game {
  constructor(room) {
    this.room = room;
    this.players = [];
    this.maxPlayers = 4;
    this.phase = 'lobby';        // lobby | turn | roll | settle | over
    this.paused = false;
    this.turnIdx = 0;
    this.frame = 0;              // 0..9
    this.ballNo = 0;             // 0 = 1. atis, 1 = 2. atis
    this.frameRolls = [];
    this.ball = { x: 0, z: 0, vx: 0, vz: 0, y: 0.11, active: false, gutter: false, spin: 0 };
    this.pins = PIN_LAYOUT.map(makePin);
    this.settleT = 0;
    this.resultT = 0;
    this.pendingNext = null;
    this.events = [];
    this.lastShot = null;
    this.aim = null;
  }

  get currentPlayer() { return this.players[this.turnIdx] || null; }

  addPlayer(name, color, local) {
    if (this.phase !== 'lobby' || this.players.length >= this.maxPlayers) return null;
    const p = {
      id: 'p' + Math.random().toString(36).slice(2, 8),
      name: String(name || 'Oyuncu').slice(0, 12),
      color,
      local: !!local,
      rolls: [],
      frame: 0,
      ballNo: 0,
      finished: false,
      connected: true,
      lastSeen: Date.now(),
    };
    this.players.push(p);
    return p;
  }

  resetToLobby() {
    // baglantisi kopan oyunculari lobiden temizle
    this.players = this.players.filter(p => p.connected !== false || p.local);
    this.phase = 'lobby';
    this.paused = false;
    this.turnIdx = 0;
    this.frame = 0;
    this.ballNo = 0;
    this.frameRolls = [];
    this.pendingNext = null;
    this.resultT = 0;
    this.aim = null;
    this.events.length = 0;
    this.lastShot = null;
    this.resetPins();
    this.resetBall();
    for (const p of this.players) {
      p.rolls = []; p.frame = 0; p.ballNo = 0; p.finished = false;
    }
  }

  start() {
    if (this.players.length === 0) return false;
    this.phase = 'turn';
    this.paused = false;
    this.turnIdx = 0;
    this.frame = 0;
    this.ballNo = 0;
    this.frameRolls = [];
    this.resetPins();
    this.resetBall();
    for (const p of this.players) { p.rolls = []; p.frame = 0; p.ballNo = 0; p.finished = false; }
    this.players[0].frame = 0;
    this.pushEvent('start');
    return true;
  }

  resetPins() {
    this.pins = PIN_LAYOUT.map(makePin);
  }

  resetBall() {
    this.ball = { x: 0, z: 0, vx: 0, vz: 0, y: 0.11, active: false, gutter: false, spin: 0 };
  }

  pushEvent(name, data) {
    this.events.push(Object.assign({ name, t: Date.now() }, data || {}));
    if (this.events.length > 16) this.events.shift();
  }

  canThrow(playerId) {
    if (this.paused || this.phase !== 'turn') return false;
    const p = this.currentPlayer;
    return !!p && p.id === playerId && !p.finished;
  }

  setPaused(on) {
    if (this.phase === 'lobby' || this.phase === 'over') return false;
    this.paused = !!on;
    if (this.paused) this.aim = null;
    return true;
  }

  /** Oyunu oldugu yerde bitir, skorlari goster. */
  endGame() {
    if (this.phase === 'lobby' || this.phase === 'over') return false;
    this.paused = false;
    this.pendingNext = null;
    this.resultT = 0;
    this.aim = null;
    this.ball.active = false;
    this.phase = 'over';
    this.pushEvent('gameover');
    this.room.onGameOver();
    return true;
  }

  throwBall(playerId, input) {
    if (!this.canThrow(playerId)) return false;
    const power = clamp(Number(input.power) || 0, 0, 1);
    const angle = clamp(Number(input.angle) || 0, -1, 1);
    const spin = clamp(Number(input.spin) || 0, -1, 1);

    // taban hiz: 7.0 - 10.8 m/s
    const speed = 7.0 + power * 3.8;
    // Ekran yonu: kamera +Z'ye baktigi icin dunya -X = ekranin SAGI.
    // angle > 0 (saga savurma) topu ekranda saga gondersin.
    const side = -angle * CFG.aimSide;

    this.aim = null;
    this.ball = {
      x: -angle * CFG.aimOffset,
      z: 0.15,
      vx: side - spin * 0.05,
      vz: speed,
      y: 0.11,
      active: true,
      gutter: false,
      spin,
      power,
      angle,
    };
    this.phase = 'roll';
    this.settleT = 0;
    this.events.length = 0;
    this.pushEvent('throw', { power });
    return true;
  }

  update(dt) {
    if (this.paused) return;
    // yuksek hizda kuka kacirmamak icin 4 alt adim (240 Hz)
    const N = 4, h = dt / N;
    for (let i = 0; i < N; i++) {
      if (this.phase === 'roll') this.stepBall(h);
      else if (this.phase === 'settle') this.stepSettle(h);
    }

    if (this.resultT > 0) {
      this.resultT -= dt;
      if (this.resultT <= 0 && this.pendingNext) {
        const fn = this.pendingNext;
        this.pendingNext = null;
        fn();
      }
    }
  }

  stepBall(dt) {
    const b = this.ball;
    b.z += b.vz * dt;

    // kuka bolgesine yaklastikca topun "kancasi" devreye girer
    if (!b.gutter) {
      const hookRamp = clamp((b.z - 5.6) / 8.6, 0, 1);
      b.vx -= b.spin * 0.85 * hookRamp * dt;
      b.vx *= (1 - 0.25 * dt);
    }
    b.x += b.vx * dt;

    // surtunme
    const fr = b.gutter ? 0.55 : 0.22;
    const sp = Math.hypot(b.vx, b.vz);
    if (sp > 0) {
      const ns = Math.max(0, sp - fr * dt);
      b.vx = (b.vx / sp) * ns;
      b.vz = (b.vz / sp) * ns;
    }

    // oluk
    if (Math.abs(b.x) > CFG.laneHalf - 0.03) {
      if (!b.gutter) { b.gutter = true; this.pushEvent('gutter'); }
      b.x = Math.sign(b.x) * (CFG.laneHalf - 0.03);
      b.vx = Math.sign(b.x) * 0.2;
    }

    if (!b.gutter) this.collideBallPins();
    this.stepPins(dt);
    this.collidePins(dt);

    if (b.z > CFG.headPinZ + 1.35 || (b.z > 5 && Math.hypot(b.vx, b.vz) < 0.4)) {
      b.active = false;
      this.endRoll();
    }
  }

  collideBallPins() {
    const b = this.ball;
    for (const pin of this.pins) {
      if (pin.down) continue;
      const dx = pin.x - b.x, dz = pin.z - b.z;
      const dist = Math.hypot(dx, dz);
      const minDist = CFG.ballR + CFG.pinR;
      if (dist >= minDist || dist < 1e-6) continue;

      const nx = dx / dist, nz = dz / dist;
      const rel = (b.vx - pin.vx) * nx + (b.vz - pin.vz) * nz;
      if (rel <= 0) continue;

      const e = 0.3;
      const J = ((1 + e) * rel) / (1 / CFG.ballMass + 1 / CFG.pinMass);
      b.vx -= (J / CFG.ballMass) * nx;
      b.vz -= (J / CFG.ballMass) * nz;
      pin.vx += (J / CFG.pinMass) * nx;
      pin.vz += (J / CFG.pinMass) * nz;

      // hafif rastgele sapma - gercekci dagilim
      pin.vx += rnd(-CFG.pinScatter, CFG.pinScatter);
      pin.vz += rnd(-CFG.pinScatter * 0.55, CFG.pinScatter * 0.55);
      pin.spin = rnd(-6, 6);
      pin.wob = Math.min(1, pin.wob + 0.5);
      pin.moving = true;

      this.pushEvent('pin', { force: clamp(J / 12, 0.2, 1) });
      this.knockCheck(pin);
    }
  }

  collidePins(dt) {
    const arr = this.pins;
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      for (let j = i + 1; j < arr.length; j++) {
        const c = arr[j];
        if (a.down && c.down) continue;
        const ra = CFG.pinR + (a.down ? a.fall * 0.13 : 0);
        const rc = CFG.pinR + (c.down ? c.fall * 0.13 : 0);
        const dx = c.x - a.x, dz = c.z - a.z;
        const dist = Math.hypot(dx, dz);
        const minDist = ra + rc;
        if (dist >= minDist || dist < 1e-6) continue;

        const nx = dx / dist, nz = dz / dist;
        const rel = (a.vx - c.vx) * nx + (a.vz - c.vz) * nz;
        if (rel <= 0) {
          // sadece ayir
          const push = (minDist - dist) / 2;
          a.x -= nx * push; a.z -= nz * push;
          c.x += nx * push; c.z += nz * push;
          this.knockCheck(a);
          this.knockCheck(c);
          continue;
        }
        const e = CFG.pinRest;
        const J = ((1 + e) * rel) / (2 / CFG.pinMass);
        a.vx -= (J / CFG.pinMass) * nx;
        a.vz -= (J / CFG.pinMass) * nz;
        c.vx += (J / CFG.pinMass) * nx;
        c.vz += (J / CFG.pinMass) * nz;

        const push = (minDist - dist) / 2;
        a.x -= nx * push; a.z -= nz * push;
        c.x += nx * push; c.z += nz * push;

        a.wob = Math.min(1, a.wob + 0.4);
        c.wob = Math.min(1, c.wob + 0.4);
        a.moving = c.moving = true;
        this.knockCheck(a);
        this.knockCheck(c);
      }
    }
  }

  knockCheck(pin) {
    if (pin.down) return;
    const sp = Math.hypot(pin.vx, pin.vz);
    const moved = Math.hypot(pin.x - pin.bx, pin.z - pin.bz);
    if (sp > 0.62 || moved > 0.16) {
      pin.down = true;
      pin.fall = 0.0001;
      const len = Math.hypot(pin.vx, pin.vz) || 1;
      pin.fx = pin.vx / len;
      pin.fz = pin.vz / len;
      if (!isFinite(pin.fx) || !isFinite(pin.fz)) { pin.fx = 0; pin.fz = 1; }
      this.pushEvent('fall');
    }
  }

  stepSettle(dt) {
    this.settleT += dt;
    this.stepPins(dt);
    const b = this.ball;
    if (b.active) {
      // topun kalan hareketi
      b.x += b.vx * dt; b.z += b.vz * dt;
      b.vx *= 0.94; b.vz *= 0.94;
      if (b.z > CFG.headPinZ + 2.3) b.active = false;
    }
    let maxSp = 0;
    for (const p of this.pins) maxSp = Math.max(maxSp, Math.hypot(p.vx, p.vz));
    if ((this.settleT > 0.45 && maxSp < 0.12) || this.settleT > 2.1) {
      this.finishRoll();
    }
  }

  stepPins(dt) {
    for (const p of this.pins) {
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 0.001) {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        const ns = Math.max(0, sp - CFG.pinFriction * dt);
        p.vx = (p.vx / sp) * ns;
        p.vz = (p.vz / sp) * ns;
        p.moving = true;
      } else if (p.moving) {
        p.vx = p.vz = 0;
        p.moving = false;
      }
      if (p.down && p.fall < 1) p.fall = Math.min(1, p.fall + dt * 3.6);
      if (!p.down && Math.abs(p.x) > CFG.laneHalf - 0.02) {
        // oluge dusen kuka
        p.down = true; p.fall = 0.2; p.fx = Math.sign(p.x) || 1; p.fz = 0.2;
      }
      if (p.down && Math.abs(p.x) > CFG.laneHalf + 0.24) {
        p.swept = true;
        p.vx = 0; p.vz = 0;
      }
      if (p.wob > 0) p.wob = Math.max(0, p.wob - dt * 2);
    }
  }

  endRoll() {
    this.phase = 'settle';
    this.settleT = 0;
    this.pushEvent('pass');
  }

  standingCount() { return this.pins.filter(p => !p.down).length; }

  /** Oyuncunun kalan atislarini 0 yazip sirayi gecir (baglanti koptu / sure asimi). */
  forfeitTurn(playerId) {
    const p = this.currentPlayer;
    if (!p || p.id !== playerId) return false;
    if (this.phase !== 'turn') return false;
    const isTenth = this.frame === 9;
    let guard = 0;
    while (guard++ < 4) {
      if (!isTenth && this.frameRolls.length >= 2) break;
      if (isTenth) {
        const [a, b] = this.frameRolls;
        if (this.frameRolls.length >= 3) break;
        if (this.frameRolls.length === 2 && a !== 10 && a + b < 10) break;
      }
      this.frameRolls.push(0);
      p.rolls.push(0);
    }
    this.phase = 'result';
    this.resultT = 0.4;
    this.pendingNext = () => this.advancePlayer(true);
    return true;
  }

  finishRoll() {
    const p = this.currentPlayer;
    if (!p) { this.phase = 'turn'; return; }
    const knocked = 10 - this.standingCount();
    const prevKnocked = this.frameRolls.reduce((a, b) => a + b, 0);
    const fallen = Math.max(0, knocked - prevKnocked);
    this.frameRolls.push(fallen);
    p.rolls.push(fallen);
    p.ballNo = this.frameRolls.length;
    this.ballNo = this.frameRolls.length;
    this.lastShot = {
      playerId: p.id,
      pins: fallen,
      total: knocked,
      rolls: this.frameRolls.slice(),
      index: p.rolls.length,
    };

    const isTenth = this.frame === 9;
    const a = this.frameRolls[0];
    const b = this.frameRolls[1];

    if (!isTenth) {
      if (a === 10) {
        this.pushEvent('strike');
        this.scheduleNext(1.35, () => this.advancePlayer(true));
      } else if (this.frameRolls.length === 2) {
        if (a + b === 10) this.pushEvent('spare');
        this.scheduleNext(1.25, () => this.advancePlayer(true));
      } else {
        this.phase = 'turn';
        this.resetBallPositionForNext();
      }
    } else {
      // 10. frame
      if (this.frameRolls.length === 1) {
        if (a === 10) {
          this.pushEvent('strike');
          this.scheduleNext(1.3, () => { this.resetPins(); this.phase = 'turn'; this.ballNo = 1; });
        } else {
          this.phase = 'turn';
          this.ballNo = 1;
          this.resetBallPositionForNext();
        }
      } else if (this.frameRolls.length === 2) {
        const bonus = a === 10 || a + b === 10;
        if (!bonus) {
          this.scheduleNext(1.25, () => this.advancePlayer(true));
        } else {
          if (a === 10 && b !== 10 && a + b < 20) {
            /* kuka yerinde kalir */
          } else {
            this.resetPins();
          }
          this.phase = 'turn';
          this.ballNo = 2;
          this.resetBallPositionForNext();
        }
      } else {
        this.scheduleNext(1.25, () => this.advancePlayer(true));
      }
    }
  }

  resetBallPositionForNext() {
    this.ball = { x: 0, z: 0, vx: 0, vz: 0, y: 0.11, active: false, gutter: false, spin: 0 };
    this.aim = null;
    // ayakta kalan kukalari temiz bir sekilde eski yerlerine al
    for (const p of this.pins) {
      if (!p.down) {
        p.x = p.bx; p.z = p.bz; p.vx = p.vz = 0; p.wob = 0; p.moving = false; p.swept = false;
      }
    }
    this.lastShot = null;
  }

  scheduleNext(delay, fn) {
    this.pendingNext = fn;
    this.resultT = delay;
    this.phase = 'result';
  }

  advancePlayer(resetPins) {
    const p = this.currentPlayer;
    if (resetPins) this.resetPins();
    this.frameRolls = [];
    this.ballNo = 0;
    this.turnIdx++;
    if (this.turnIdx >= this.players.length) {
      this.turnIdx = 0;
      this.frame++;
      if (this.frame > 9) { this.finishGame(); return; }
    }
    // oyunculari sirayla atla (bitenler)
    let guard = 0;
    while (this.currentPlayer && this.currentPlayer.finished && guard++ < 12) {
      this.turnIdx++;
      if (this.turnIdx >= this.players.length) {
        this.turnIdx = 0;
        this.frame++;
        if (this.frame > 9) { this.finishGame(); return; }
      }
    }
    this.phase = 'turn';
    if (this.currentPlayer) this.currentPlayer.frame = this.frame;
    this.resetBallPositionForNext();
  }

  finishGame() {
    this.phase = 'over';
    this.pushEvent('gameover');
    this.room.onGameOver();
  }

  snapshot(withEvents) {
    return {
      t: 'state',
      phase: this.phase,
      paused: this.paused,
      frame: Math.min(this.frame, 9),
      frameNo: Math.min(this.frame, 9) + 1,
      turnIdx: this.turnIdx,
      ballNo: this.ballNo,
      players: this.players.map(p => ({
        id: p.id, name: p.name, color: p.color, local: p.local, rolls: p.rolls,
        frames: computeFrames(p.rolls),
          connected: p.connected,
      })),
      current: this.currentPlayer ? this.currentPlayer.id : null,
      ball: {
        x: +this.ball.x.toFixed(4),
        z: +this.ball.z.toFixed(4),
        y: this.ball.y,
        active: this.ball.active,
        gutter: this.ball.gutter,
      },
      pins: this.pins.map(p => ({
        n: p.n,
        swept: !!p.swept,
        x: +p.x.toFixed(4),
        z: +p.z.toFixed(4),
        down: p.down,
        fall: +p.fall.toFixed(3),
        fx: +p.fx.toFixed(3),
        fz: +p.fz.toFixed(3),
      })),
      lastShot: this.lastShot,
      events: withEvents ? this.events.splice(0, this.events.length) : [],
      aim: this.aim,
    };
  }
}

module.exports = { Game, computeFrames, CFG, PIN_LAYOUT };

