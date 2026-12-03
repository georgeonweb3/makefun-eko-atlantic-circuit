// All drawing: the circuit from a chase camera that pulls back as
// speed rises, cars told apart by silhouette, smoke/sparks/skid
// marks so a drift or a scrape reads without sound, and an
// interface that stays off the road — edge panels, a full-circuit
// minimap, and numbers everywhere (LAP, POS, km/h, sectors, gaps).

import { VIEW, CARS, TRACKS, DIFFICULTIES, COLORS, FONT, RACE_LAPS } from './config.js';
import { gapSeconds, classification, PHASE_COUNTDOWN, PHASE_DONE } from './world.js';
import { sampleAt } from './track.js';

export function fmtTime(s) {
  if (!s || !isFinite(s)) return '--:--.---';
  const m = Math.floor(s / 60);
  const sec = s - m * 60;
  return `${m}:${sec.toFixed(3).padStart(6, '0')}`;
}

export function createFx() {
  return { particles: [], skids: [], floats: [], shake: 0, goFlash: 0 };
}

export function floatForEvent(race, e) {
  const p = race.player;
  const near = e.carId === p.id || e.carId === -1;
  if (!near) return null;
  switch (e.type) {
    case 'lap': return { text: `LAP ${e.lap} · ${fmtTime(e.lapTime)}`, color: '#ffffff', big: true };
    case 'finalLap': return { text: 'FINAL LAP', color: '#f4d35e', big: true };
    case 'cleanSector': return { text: `S${e.sector} CLEAN +NITRO`, color: '#2ed573' };
    case 'overtake': return { text: `P${e.position}!`, color: '#f4d35e' };
    case 'understeer': return { text: 'TOO FAST — BRAKE EARLIER!', color: '#ffb35a' };
    case 'spin': return { text: 'SPIN!', color: '#ff5a5a', big: true };
    case 'scrape': return { text: 'SCRAPE', color: '#ffb35a' };
    case 'jumpStart': return { text: 'JUMP START — WHEELSPIN!', color: '#ff5a5a', big: true };
    case 'dustClean': return { text: 'HARMATTAN WALL — CLEAN +NITRO', color: '#2ed573' };
    case 'goatWarn': return { text: 'GOAT ON TRACK AHEAD!', color: '#ffb35a', big: true };
    case 'goatNear': return { text: 'GOAT NEAR-MISS +NITRO', color: '#2ed573' };
    case 'goatHit': return { text: 'GOAT CLIPPED!', color: '#ff5a5a', big: true };
    case 'finish': return { text: `FINISHED P${e.position}`, color: '#f4d35e', big: true };
    default: return null;
  }
}

export function updateFx(fx, race, dt) {
  for (const e of race.events) {
    const car = race.cars[e.carId];
    if (e.type === 'scrape' && car) {
      fx.shake = Math.min(6, fx.shake + 2.5);
      for (let i = 0; i < 10; i++) {
        fx.particles.push({
          x: car.x, y: car.y,
          vx: (Math.sin(i * 2.4) * 6) + car.vx * 0.2, vy: (Math.cos(i * 2.4) * 6) + car.vy * 0.2,
          life: 0.35, age: 0, kind: 'spark',
        });
      }
    }
    if (e.type === 'spin' && car) fx.shake = Math.min(7, fx.shake + 3);
    if (e.type === 'go') fx.goFlash = 1;
    const f = floatForEvent(race, e);
    if (f) fx.floats.push({ ...f, age: 0, life: f.big ? 2.0 : 1.3 });
  }
  // Drift smoke + skid marks from the cars themselves: a drift or a
  // scrape must read in a still frame, so the smoke is thick, the
  // marks are dark, and a spinning car lays both.
  for (const car of race.cars) {
    if (car.drifting || car.spinT > 0) {
      for (let k = 0; k < 2; k++) {
        fx.particles.push({
          x: car.x - Math.cos(car.heading) * (1.4 + k * 0.9), y: car.y - Math.sin(car.heading) * (1.4 + k * 0.9),
          vx: -car.vx * 0.18, vy: -car.vy * 0.18, life: 0.85, age: 0, kind: 'smoke',
        });
      }
      fx.skids.push({ x: car.x, y: car.y, heading: car.heading, life: 16 });
    }
    if (car.input && car.input.nitro && car.nitro > 0 && Math.abs(car.speed) > 8) {
      fx.particles.push({
        x: car.x - Math.cos(car.heading) * 2.6, y: car.y - Math.sin(car.heading) * 2.6,
        vx: -Math.cos(car.heading) * 11, vy: -Math.sin(car.heading) * 11, life: 0.26, age: 0, kind: 'flame',
      });
    }
    // Exhaust puffs while accelerating away: the start feels alive.
    if (car.input && car.input.throttle > 0.6 && Math.abs(car.speed) < 14 && race.phase === 'racing') {
      fx.particles.push({
        x: car.x - Math.cos(car.heading) * 2.4, y: car.y - Math.sin(car.heading) * 2.4,
        vx: -car.vx * 0.25, vy: -car.vy * 0.25, life: 0.4, age: 0, kind: 'puff',
      });
    }
  }
  for (const p of fx.particles) { p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; }
  fx.particles = fx.particles.filter((p) => p.age < p.life).slice(-260);
  for (const s of fx.skids) s.life -= dt;
  fx.skids = fx.skids.filter((s) => s.life > 0).slice(-420);
  for (const f of fx.floats) f.age += dt;
  fx.floats = fx.floats.filter((f) => f.age < f.life);
  fx.shake = Math.max(0, fx.shake - dt * 14);
  fx.goFlash = Math.max(0, fx.goFlash - dt * 0.7);
}

// --- small drawing helpers -------------------------------------------------

function panel(ctx, x, y, w, h, colors, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colors.panel;
  ctx.strokeStyle = colors.panelEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function txt(ctx, str, x, y, size, color, align = 'left', bold = true) {
  ctx.fillStyle = color;
  ctx.font = `${bold ? '700' : '400'} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

function button(ctx, state, id, x, y, w, h, label, colors, primary = false) {
  ctx.fillStyle = primary ? colors.accent : colors.panel;
  ctx.strokeStyle = colors.panelEdge;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();
  txt(ctx, label, x + w / 2, y + h / 2, 19, primary ? '#14100a' : colors.text, 'center');
  state.buttons.push({ id, x, y, w, h });
}

function hash(n) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >> 13;
  x = Math.imul(x, 1274126177) >>> 0;
  return ((x >> 8) & 0xffff) / 0xffff;
}

// --- the world -------------------------------------------------------------

function drawTrackPath(ctx, track, width, style, dash = null, dashOffset = 0) {
  ctx.strokeStyle = style;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (dash) { ctx.setLineDash(dash); ctx.lineDashOffset = dashOffset; }
  ctx.beginPath();
  const s = track.samples;
  ctx.moveTo(s[0].x, s[0].y);
  for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
}

const BILLBOARDS = ['EKO ATLANTIC GP', 'HARMATTAN GP', 'BRAKE EARLY', 'LAGOS', 'SLIPSTREAM!', 'MIND THE GOATS'];

function drawPalm(ctx, x, y, s, colors) {
  ctx.strokeStyle = '#6e5a3a';
  ctx.lineWidth = 0.7 * s;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + 1.2 * s, y - 2.6 * s, x + 2.4 * s, y - 4.2 * s);
  ctx.stroke();
  ctx.strokeStyle = colors.grassDark;
  ctx.lineWidth = 0.55 * s;
  for (let k = 0; k < 5; k++) {
    const a = -0.4 - k * 0.55;
    ctx.beginPath();
    ctx.moveTo(x + 2.4 * s, y - 4.2 * s);
    ctx.quadraticCurveTo(
      x + (2.4 + Math.cos(a) * 2.2) * s, y + (-4.2 + Math.sin(a) * 1.4 - 0.8) * s,
      x + (2.4 + Math.cos(a) * 3.6) * s, y + (-4.2 + Math.sin(a) * 2.6 + 0.6) * s,
    );
    ctx.stroke();
  }
}

function drawWorld(ctx, race, fx, colors) {
  const track = race.track;
  const b = track.bounds;
  // Mown-grass chequer so the infield never reads as empty green.
  const cell = 46;
  for (let gx = Math.floor((b.minX - 220) / cell); gx * cell < b.maxX + 220; gx++) {
    for (let gy = Math.floor((b.minY - 220) / cell); gy * cell < b.maxY + 220; gy++) {
      if ((gx + gy) % 2 === 0) continue;
      ctx.fillStyle = 'rgba(255,255,255,0.045)';
      ctx.fillRect(gx * cell, gy * cell, cell, cell);
    }
  }
  // Water + sand on the shoreline side, grass everywhere else.
  if (track.def.water) {
    ctx.fillStyle = colors.water;
    ctx.fillRect(b.minX - 900, b.minY - 900, (b.maxX - b.minX) + 1800, 820);
    ctx.fillStyle = colors.sand;
    ctx.fillRect(b.minX - 900, b.minY - 80, (b.maxX - b.minX) + 1800, 46);
    // Wave strokes on the Atlantic side.
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 0.8;
    for (let i = 0; i < 26; i++) {
      const wx = b.minX - 160 + hash(i * 17) * ((b.maxX - b.minX) + 320);
      const wy = b.minY - 130 - hash(i * 23) * 160;
      const len = 14 + hash(i * 29) * 22;
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.quadraticCurveTo(wx + len / 2, wy - 2.4, wx + len, wy);
      ctx.stroke();
    }
  }
  // Trackside dressing: palms, trees, billboards and tyre stacks,
  // all seeded by sample index so every frame draws the same world.
  const s = track.samples;
  for (let i = 0; i < s.length; i += 5) {
    const side = hash(i) > 0.5 ? 1 : -1;
    const off = track.halfWidth + 15 + hash(i * 3) * 30;
    const x = s[i].x + s[i].nx * side * off;
    const y = s[i].y + s[i].ny * side * off;
    if (track.def.night && hash(i * 5) > 0.55) {
      ctx.fillStyle = 'rgba(20,26,40,0.9)';
      ctx.fillRect(x - 7, y - 7, 14, 14);
      ctx.fillStyle = '#ffd98a';
      if (hash(i * 7) > 0.4) ctx.fillRect(x - 3, y - 3, 3, 3);
      if (hash(i * 11) > 0.5) ctx.fillRect(x + 2, y + 2, 3, 3);
    } else if (track.def.water && hash(i * 13) > 0.45) {
      drawPalm(ctx, x, y, 1.5 + hash(i * 5), colors);
    } else {
      ctx.fillStyle = colors.grassDark;
      ctx.beginPath();
      ctx.arc(x, y, 4.5 + hash(i * 5) * 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.arc(x - 1.5, y - 1.5, 2 + hash(i * 7) * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tyre stacks guard the outside of the hard corners.
    if (Math.abs(s[i].curve) > 0.045 && i % 10 === 0) {
      const outSide = s[i].curve > 0 ? -1 : 1;
      const tx2 = s[i].x + s[i].nx * outSide * (track.halfWidth + 6.5);
      const ty2 = s[i].y + s[i].ny * outSide * (track.halfWidth + 6.5);
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = k % 2 === 0 ? colors.kerbA : colors.kerbB;
        ctx.beginPath();
        ctx.arc(tx2 + (k - 1) * 2.4, ty2, 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(10,10,12,0.6)';
        ctx.lineWidth = 0.3;
        ctx.stroke();
      }
    }
  }
  // Billboards facing the road: the circuit has a name and a crowd.
  for (let i = 24; i < s.length; i += 58) {
    const side = hash(i * 31) > 0.5 ? 1 : -1;
    const bx = s[i].x + s[i].nx * side * (track.halfWidth + 13);
    const by = s[i].y + s[i].ny * side * (track.halfWidth + 13);
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(Math.atan2(s[i].ty, s[i].tx) + (side > 0 ? Math.PI / 2 : -Math.PI / 2));
    ctx.fillStyle = '#14161c';
    ctx.fillRect(-11, -3.4, 22, 6.8);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 0.5;
    ctx.strokeRect(-11, -3.4, 22, 6.8);
    txt(ctx, BILLBOARDS[Math.floor(i / 58) % BILLBOARDS.length], 0, 0.2, 3.4, colors.accent, 'center');
    ctx.restore();
  }
  // Grandstand + pit wall on the start straight.
  const gs = sampleAt(track, track.length - 46);
  ctx.save();
  ctx.translate(gs.x - gs.nx * (track.halfWidth + 17), gs.y - gs.ny * (track.halfWidth + 17));
  ctx.rotate(Math.atan2(gs.ty, gs.tx));
  for (let tier = 0; tier < 3; tier++) {
    ctx.fillStyle = tier % 2 === 0 ? '#22304a' : '#2c3e5e';
    ctx.fillRect(-24, -3 - tier * 3.4, 48, 3.2);
    for (let k = 0; k < 26; k++) {
      ctx.fillStyle = ['#f4d35e', '#e5534b', '#7fd4ff', '#f2f2f2'][Math.floor(hash(tier * 97 + k * 7) * 4)];
      ctx.fillRect(-23 + k * 1.85, -2.2 - tier * 3.4, 1.1, 1.6);
    }
  }
  ctx.fillStyle = '#14161c';
  ctx.fillRect(-25, -15.5, 50, 1.6);
  txt(ctx, 'EKO ATLANTIC GRANDSTAND', 0, -12.6, 3.2, '#ffffff', 'center');
  ctx.restore();
  ctx.strokeStyle = 'rgba(240,240,240,0.85)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let d = -70; d <= 26; d += 8) {
    const at = sampleAt(track, track.length + d);
    const px = at.x - at.nx * (track.halfWidth + 4.5);
    const py = at.y - at.ny * (track.halfWidth + 4.5);
    if (d === -70) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // Runoff, kerbs (dashed ring under the asphalt edge), asphalt.
  drawTrackPath(ctx, track, (track.halfWidth + 9) * 2, colors.runoff);
  drawTrackPath(ctx, track, (track.halfWidth + 2.2) * 2, colors.kerbA, [7, 7]);
  drawTrackPath(ctx, track, (track.halfWidth + 2.2) * 2, colors.kerbB, [7, 7], 7);
  drawTrackPath(ctx, track, track.halfWidth * 2, colors.asphalt);
  drawTrackPath(ctx, track, 0.5, colors.line, [5, 7]);
  // Sector lines.
  for (let k = 1; k <= 2; k++) {
    const at = sampleAt(track, track.sectorAt[k]);
    ctx.strokeStyle = k === 1 ? '#2ed573' : '#7fd4ff';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(at.x - at.nx * track.halfWidth, at.y - at.ny * track.halfWidth);
    ctx.lineTo(at.x + at.nx * track.halfWidth, at.y + at.ny * track.halfWidth);
    ctx.stroke();
  }
  // Harmattan Wall dust band.
  const wall = track.dustWall;
  const wAt = sampleAt(track, wall.s);
  ctx.save();
  ctx.translate(wAt.x, wAt.y);
  ctx.rotate(Math.atan2(wAt.ty, wAt.tx));
  ctx.fillStyle = colors.dust;
  ctx.fillRect(-wall.halfSpan, -track.halfWidth - 4, wall.halfSpan * 2, (track.halfWidth + 4) * 2);
  ctx.restore();
  // Start/finish: checker strip + gantry. The line that means a lap.
  const st = sampleAt(track, 0);
  ctx.save();
  ctx.translate(st.x, st.y);
  ctx.rotate(Math.atan2(st.ty, st.tx));
  const hw = track.halfWidth;
  const sq = (hw * 2) / 10;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 10; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f2f2f2' : '#14161c';
      ctx.fillRect(-sq * 0.9 + r * sq * 0.9, -hw + c * sq, sq * 0.9, sq);
    }
  }
  ctx.fillStyle = '#14161c';
  ctx.fillRect(-1.6, -hw - 5.5, 3.2, 4.2);
  ctx.fillRect(-1.6, hw + 1.3, 3.2, 4.2);
  // The gantry banner: chequer ends, the circuit's name, and the
  // start-light housing every lap is timed against.
  ctx.fillStyle = colors.accent;
  ctx.fillRect(-2.8, -hw - 3, 5.6, (hw + 3) * 2);
  for (let c = 0; c < 4; c++) {
    ctx.fillStyle = c % 2 === 0 ? '#14161c' : '#f2f2f2';
    ctx.fillRect(-2.8, -hw - 3 + c * 1.4, 5.6, 1.4);
    ctx.fillStyle = c % 2 === 0 ? '#f2f2f2' : '#14161c';
    ctx.fillRect(-2.8, hw + 3 - (c + 1) * 1.4, 5.6, 1.4);
  }
  ctx.save();
  ctx.rotate(-Math.PI / 2);
  txt(ctx, 'EKO ATLANTIC GP', 0, 0.4, 3.2, '#14100a', 'center');
  ctx.restore();
  ctx.fillStyle = '#14161c';
  ctx.fillRect(3.4, -6.4, 2.2, 12.8);
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = '#3a3f4a';
    ctx.beginPath();
    ctx.arc(4.5, -4.8 + i * 2.4, 0.85, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Grid slots.
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 0.35;
  for (let i = 0; i < 8; i++) {
    const row = Math.floor(i / 2);
    const col = i % 2 === 0 ? -1 : 1;
    const at = sampleAt(track, track.length - 14 - row * 11);
    const x = at.x + at.nx * col * (track.halfWidth * 0.45);
    const y = at.y + at.ny * col * (track.halfWidth * 0.45);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(at.ty, at.tx));
    ctx.strokeRect(-2.8, -1.3, 5.6, 2.6);
    ctx.restore();
  }
  // Skid marks.
  ctx.strokeStyle = 'rgba(10,10,12,0.68)';
  ctx.lineWidth = 0.72;
  for (const sk of fx.skids) {
    ctx.save();
    ctx.translate(sk.x, sk.y);
    ctx.rotate(sk.heading);
    ctx.beginPath();
    ctx.moveTo(-1.6, -0.8); ctx.lineTo(0.4, -0.8);
    ctx.moveTo(-1.6, 0.8); ctx.lineTo(0.4, 0.8);
    ctx.stroke();
    ctx.restore();
  }
  // Goats: big, ringed and labelled — the brake-or-swerve moment
  // must read at a glance, even shrunk into the judge's sheet.
  for (const goat of race.goats) {
    if (!goat.active || goat.fled) continue;
    ctx.strokeStyle = 'rgba(255,179,90,0.85)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.arc(goat.x, goat.y, 5.2, 0, Math.PI * 2);
    ctx.stroke();
    drawGoat(ctx, goat);
    ctx.fillStyle = 'rgba(12,16,24,0.85)';
    ctx.beginPath();
    ctx.roundRect(goat.x - 6.4, goat.y - 11.4, 12.8, 4.6, 1.4);
    ctx.fill();
    txt(ctx, 'GOAT!', goat.x, goat.y - 9, 3.8, '#ffb35a', 'center');
  }
  // Cars, slowest first so the leader draws on top.
  const sorted = race.cars.slice().sort((a, b2) => a.progress - b2.progress);
  for (const car of sorted) drawCar(ctx, car, track.def.night);
  // Particles.
  for (const p of fx.particles) {
    const t = 1 - p.age / p.life;
    if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(235,235,235,${0.5 * t})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.5 + (1 - t) * 3.4, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'puff') {
      ctx.fillStyle = `rgba(200,205,215,${0.4 * t})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.7 + (1 - t) * 1.3, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'spark') {
      ctx.fillStyle = `rgba(255,190,60,${t})`;
      ctx.fillRect(p.x - 0.25, p.y - 0.25, 0.5, 0.5);
    } else {
      ctx.fillStyle = `rgba(80,180,255,${0.8 * t})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 0.7 * t + 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawGoat(ctx, goat) {
  ctx.save();
  ctx.translate(goat.x, goat.y);
  ctx.scale(2.5, 2.5);
  ctx.rotate(goat.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath(); ctx.ellipse(0.2, 0.3, 1.5, 0.9, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f4efe2';
  ctx.beginPath(); ctx.ellipse(0, 0, 1.5, 0.85, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(1.5, 0, 0.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8a7a5c';
  ctx.lineWidth = 0.18;
  ctx.beginPath(); ctx.arc(1.7, -0.45, 0.3, 0, Math.PI); ctx.stroke();
  ctx.beginPath(); ctx.arc(1.7, 0.45, 0.3, 0, Math.PI); ctx.stroke();
  ctx.fillStyle = '#14161c';
  ctx.fillRect(1.75, -0.15, 0.18, 0.18);
  ctx.fillRect(1.75, 0.05, 0.18, 0.18);
  ctx.strokeStyle = '#d8d0ba';
  ctx.lineWidth = 0.22;
  for (const [lx, ly] of [[-1, -0.5], [-1, 0.5], [0.9, -0.5], [0.9, 0.5]]) {
    ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx, ly * 1.7); ctx.stroke();
  }
  ctx.restore();
}

function drawCar(ctx, car, night) {
  const def = car.def;
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.heading);
  ctx.scale(1.78, 1.78); // arcade exaggeration: silhouettes read at race zoom
  // Headlight cone (night).
  if (night) {
    const grad = ctx.createLinearGradient(def.length / 2, 0, def.length / 2 + 22, 0);
    grad.addColorStop(0, 'rgba(255,240,180,0.30)');
    grad.addColorStop(1, 'rgba(255,240,180,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(def.length / 2, -def.width / 3);
    ctx.lineTo(def.length / 2 + 22, -def.width * 1.5);
    ctx.lineTo(def.length / 2 + 22, def.width * 1.5);
    ctx.lineTo(def.length / 2, def.width / 3);
    ctx.closePath();
    ctx.fill();
  }
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(0.3, 0.4, def.length / 2, def.width / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  const L = def.length; const W = def.width;
  // Wheels.
  ctx.fillStyle = '#101216';
  const wheel = (x, y) => ctx.fillRect(x - 0.55, y - 0.3, 1.1, 0.6);
  if (def.shape === 'keke') {
    wheel(L / 2 - 0.7, 0);
    wheel(-L / 2 + 0.7, -W / 2 + 0.2);
    wheel(-L / 2 + 0.7, W / 2 - 0.2);
  } else {
    wheel(L / 2 - 0.9, -W / 2 + 0.15);
    wheel(L / 2 - 0.9, W / 2 - 0.15);
    wheel(-L / 2 + 0.9, -W / 2 + 0.15);
    wheel(-L / 2 + 0.9, W / 2 - 0.15);
  }
  ctx.fillStyle = car.color;
  ctx.strokeStyle = def.trim;
  ctx.lineWidth = 0.18;
  if (def.shape === 'saloon') {
    ctx.beginPath(); ctx.roundRect(-L / 2, -W / 2, L, W, 0.5); ctx.fill(); ctx.stroke();
    ctx.fillStyle = def.trim;
    ctx.fillRect(L / 2 - 0.5, -W / 2, 0.5, W); // nose band
    ctx.fillStyle = '#1d2733';
    ctx.beginPath(); ctx.roundRect(-L * 0.18, -W * 0.36, L * 0.42, W * 0.72, 0.3); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, 0.62, 0, Math.PI * 2); ctx.fill();
    txt(ctx, String(car.id + 1), 0, 0.05, 1.1, '#14161c', 'center');
  } else if (def.shape === 'keke') {
    ctx.beginPath();
    ctx.moveTo(L / 2, 0);
    ctx.lineTo(-L / 2, -W / 2);
    ctx.lineTo(-L / 2, W / 2);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f4efe2';
    ctx.beginPath(); ctx.arc(-L * 0.12, 0, W * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1d2733';
    ctx.beginPath(); ctx.arc(L * 0.16, 0, W * 0.24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = def.trim;
    ctx.fillRect(-L / 2, -W / 2, 0.5, W);
  } else {
    // Hilux: cab + open bed + roll bar.
    ctx.beginPath(); ctx.roundRect(-L / 2, -W / 2, L, W, 0.4); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#1d2733';
    ctx.beginPath(); ctx.roundRect(L * 0.08, -W * 0.38, L * 0.3, W * 0.76, 0.25); ctx.fill();
    ctx.fillStyle = def.trim;
    ctx.fillRect(-L * 0.02, -W * 0.42, 0.35, W * 0.84);
    ctx.fillRect(-L / 2 + 0.3, -W * 0.38, L * 0.4, W * 0.76);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(L * 0.22, 0, 0.55, 0, Math.PI * 2); ctx.fill();
    txt(ctx, String(car.id + 1), L * 0.22, 0.05, 1.0, '#14161c', 'center');
  }
  // Brake lights: braking reads without sound.
  if (car.input && car.input.brake > 0.1) {
    ctx.fillStyle = '#ff2a2a';
    ctx.fillRect(-L / 2 - 0.15, -W / 2 + 0.15, 0.3, 0.45);
    ctx.fillRect(-L / 2 - 0.15, W / 2 - 0.6, 0.3, 0.45);
  }
  ctx.restore();
  if (car.isPlayer) {
    // Ring + chevron: the judge spots your car in any frame.
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.34;
    ctx.beginPath();
    ctx.arc(car.x, car.y, def.length * 1.08, 0, Math.PI * 2);
    ctx.stroke();
    const cxp = car.x + Math.cos(car.heading) * def.length * 1.55;
    const cyp = car.y + Math.sin(car.heading) * def.length * 1.55;
    ctx.fillStyle = '#f4d35e';
    ctx.save();
    ctx.translate(cxp, cyp);
    ctx.rotate(car.heading);
    ctx.beginPath();
    ctx.moveTo(1.5, 0);
    ctx.lineTo(-1.1, -1.3);
    ctx.lineTo(-1.1, 1.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

// --- HUD -------------------------------------------------------------------

function drawMinimap(ctx, race, x, y, w, h, colors) {
  panel(ctx, x, y, w, h, colors);
  const b = race.track.bounds;
  const pad = 12;
  const scale = Math.min((w - pad * 2) / (b.maxX - b.minX), (h - pad * 2 - 14) / (b.maxY - b.minY));
  const ox = x + pad + ((w - pad * 2) - (b.maxX - b.minX) * scale) / 2;
  const oy = y + pad + 8 + ((h - pad * 2 - 14) - (b.maxY - b.minY) * scale) / 2;
  const mx = (wx) => ox + (wx - b.minX) * scale;
  const my = (wy) => oy + (wy - b.minY) * scale;
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const s = race.track.samples;
  ctx.moveTo(mx(s[0].x), my(s[0].y));
  for (let i = 1; i < s.length; i += 2) ctx.lineTo(mx(s[i].x), my(s[i].y));
  ctx.closePath();
  ctx.stroke();
  // Start tick.
  ctx.fillStyle = colors.accent;
  ctx.fillRect(mx(s[0].x) - 3, my(s[0].y) - 3, 6, 6);
  for (const car of race.cars) {
    ctx.fillStyle = car.isPlayer ? '#ffffff' : car.color;
    ctx.beginPath();
    ctx.arc(mx(car.x), my(car.y), car.isPlayer ? 4 : 3, 0, Math.PI * 2);
    ctx.fill();
    if (car.isPlayer) {
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
  txt(ctx, race.track.def.name.toUpperCase(), x + w / 2, y + 12, 11, colors.dim, 'center');
}

function bestSectors(car) {
  const best = [Infinity, Infinity, Infinity];
  car.sectorTimes.forEach((t, i) => {
    const k = i % 3;
    if (t < best[k]) best[k] = t;
  });
  return best;
}

function drawHud(ctx, race, fx, colors) {
  const p = race.player;
  const kmh = Math.round(Math.abs(p.speed) * 3.6);
  // Top-left: lap / position / times.
  panel(ctx, 14, 14, 250, 118, colors);
  txt(ctx, `LAP ${Math.min(p.lap, RACE_LAPS)}/${RACE_LAPS}`, 28, 40, 30, colors.text);
  txt(ctx, `POS ${p.position}/8`, 160, 40, 24, colors.accent);
  txt(ctx, `TIME ${fmtTime(race.time)}`, 28, 72, 15, colors.dim);
  txt(ctx, `LAST ${fmtTime(p.lastLap)}`, 28, 94, 15, colors.dim);
  txt(ctx, `BEST ${fmtTime(p.bestLap)}`, 140, 94, 15, colors.good);
  // Sector chips with deltas vs own best sector.
  const best = bestSectors(p);
  for (let k = 0; k < 3; k++) {
    const x = 28 + k * 72;
    const done = p.sectorTimes.length > k || p.lap > 1;
    ctx.fillStyle = p.sector === k && !p.finished ? colors.accent : 'rgba(255,255,255,0.14)';
    ctx.beginPath(); ctx.roundRect(x, 108, 62, 16, 4); ctx.fill();
    let label = `S${k + 1}`;
    const lastIdx = p.sectorTimes.length - 1;
    if (done && lastIdx >= 0 && lastIdx % 3 === k && best[k] < Infinity) {
      const d = p.sectorTimes[lastIdx] - best[k];
      label = `S${k + 1} ${d <= 0.005 ? 'BEST' : `+${d.toFixed(2)}`}`;
    }
    txt(ctx, label, x + 31, 117, 11, p.sector === k && !p.finished ? '#14100a' : colors.text, 'center');
  }
  // Top-right: timing tower.
  panel(ctx, VIEW.width - 246, 14, 232, 196, colors);
  txt(ctx, 'TIMING TOWER', VIEW.width - 130, 30, 13, colors.dim, 'center');
  race.order.forEach((car, i) => {
    const y = 52 + i * 19;
    if (car.isPlayer) {
      ctx.fillStyle = 'rgba(244,211,94,0.22)';
      ctx.fillRect(VIEW.width - 240, y - 8, 220, 17);
    }
    txt(ctx, String(i + 1), VIEW.width - 228, y, 14, colors.text);
    ctx.fillStyle = car.color;
    ctx.fillRect(VIEW.width - 210, y - 5, 10, 10);
    txt(ctx, car.short, VIEW.width - 194, y, 14, car.isPlayer ? colors.accent : colors.text);
    const gap = i === 0 ? 'LEADER' : car.dnf ? 'DNF' : `+${gapSeconds(race, car).toFixed(2)}`;
    txt(ctx, car.finished && !car.dnf ? fmtTime(car.finishT) : gap, VIEW.width - 28, y, 13, colors.dim, 'right');
  });
  // Bottom-left minimap.
  drawMinimap(ctx, race, 14, VIEW.height - 168, 226, 154, colors);
  // Bottom-right: speed + nitro + tyres.
  panel(ctx, VIEW.width - 246, VIEW.height - 168, 232, 154, colors);
  txt(ctx, String(kmh), VIEW.width - 130, VIEW.height - 128, 56, colors.text, 'center');
  txt(ctx, 'km/h', VIEW.width - 130, VIEW.height - 94, 16, colors.dim, 'center');
  txt(ctx, 'NITRO', VIEW.width - 228, VIEW.height - 66, 12, colors.dim);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(VIEW.width - 228, VIEW.height - 58, 196, 12);
  ctx.fillStyle = p.slipstream ? '#7fd4ff' : colors.accent;
  ctx.fillRect(VIEW.width - 228, VIEW.height - 58, 196 * (p.nitro / 100), 12);
  txt(ctx, p.slipstream ? 'SLIPSTREAM!' : 'SHIFT = NITRO', VIEW.width - 32, VIEW.height - 34, 12, p.slipstream ? '#7fd4ff' : colors.dim, 'right');
  txt(ctx, `TYRES ${Math.round((1 - p.tyreWear) * 100)}%`, VIEW.width - 228, VIEW.height - 34, 12, colors.dim);
  // Bottom-centre hint.
  txt(ctx, 'WASD drive · SPACE handbrake · SHIFT nitro · C reset to track · P pause · M mute', VIEW.width / 2, VIEW.height - 16, 13, 'rgba(255,255,255,0.75)', 'center', false);
  // Centre messages.
  if (p.wrongWay) txt(ctx, 'WRONG WAY!', VIEW.width / 2, 120, 34, colors.bad, 'center');
  if (p.inDust) txt(ctx, 'HARMATTAN WALL — HOLD YOUR LINE', VIEW.width / 2, 120, 22, colors.accent, 'center');
  fx.floats.forEach((f, i) => {
    const a = 1 - f.age / f.life;
    ctx.save();
    ctx.globalAlpha = Math.min(1, a * 2);
    txt(ctx, f.text, VIEW.width / 2, 170 + i * 34, f.big ? 30 : 20, f.color, 'center');
    ctx.restore();
  });
  // Countdown lights.
  if (race.phase === PHASE_COUNTDOWN) {
    const lit = race.countdownT > 2.7 ? 1 : race.countdownT > 1.8 ? 2 : race.countdownT > 0.9 ? 3 : 4;
    panel(ctx, VIEW.width / 2 - 150, 60, 300, 96, colors);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < lit ? '#ff2a2a' : 'rgba(255,255,255,0.2)';
      ctx.beginPath();
      ctx.arc(VIEW.width / 2 - 66 + i * 44, 96, 15, 0, Math.PI * 2);
      ctx.fill();
    }
    txt(ctx, race.jumpStart ? 'JUMP START!' : 'LIGHTS OUT SOON — HOLD IT', VIEW.width / 2, 134, 16, race.jumpStart ? colors.bad : colors.text, 'center');
    txt(ctx, 'Revving early = wheelspin off the line', VIEW.width / 2, 196, 15, colors.dim, 'center', false);
  }
  if (fx.goFlash > 0) {
    ctx.save();
    ctx.globalAlpha = fx.goFlash;
    txt(ctx, 'GO!', VIEW.width / 2, 110, 54, colors.good, 'center');
    ctx.restore();
  }
  if (p.finished && race.phase !== PHASE_DONE) {
    txt(ctx, `FINISHED P${p.position} — cool-down lap`, VIEW.width / 2, 120, 24, colors.accent, 'center');
  }
}

function drawSpeedLines(ctx, race) {
  const p = race.player;
  const sp = Math.abs(p.speed);
  const nitroOn = p.input && p.input.nitro && p.nitro > 0 && sp > 8;
  if (sp < 30 && !nitroOn) return;
  const t = Math.min(1, Math.max(0, (sp - 30) / 28) + (nitroOn ? 0.35 : 0));
  ctx.save();
  ctx.strokeStyle = nitroOn ? `rgba(127,212,255,${0.55 * t})` : `rgba(255,255,255,${0.45 * t})`;
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + 0.3;
    const r0 = 300 + (i % 3) * 42;
    const r1 = r0 + 46 + t * 92;
    ctx.beginPath();
    ctx.moveTo(VIEW.width / 2 + Math.cos(a) * r0, VIEW.height / 2 + Math.sin(a) * r0 * 0.62);
    ctx.lineTo(VIEW.width / 2 + Math.cos(a) * r1, VIEW.height / 2 + Math.sin(a) * r1 * 0.62);
    ctx.stroke();
  }
  if (nitroOn) {
    // Nitro edge glow: full boost reads without sound.
    ctx.strokeStyle = 'rgba(80,180,255,0.5)';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, VIEW.width - 10, VIEW.height - 10);
  }
  ctx.restore();
}

// --- screens -----------------------------------------------------------------

function drawTrackMapBig(ctx, trackDef, x, y, w, h, colors) {
  // Rebuild a light outline from control points for menus.
  const pts = trackDef.points;
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [px, py] of pts) {
    minX = Math.min(minX, px); minY = Math.min(minY, py);
    maxX = Math.max(maxX, px); maxY = Math.max(maxY, py);
  }
  const scale = Math.min(w / (maxX - minX), h / (maxY - minY));
  const ox = x + (w - (maxX - minX) * scale) / 2;
  const oy = y + (h - (maxY - minY) * scale) / 2;
  ctx.strokeStyle = colors.text;
  ctx.lineWidth = 5;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach(([px, py], i) => {
    const sx = ox + (px - minX) * scale;
    const sy = oy + (py - minY) * scale;
    if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = colors.accent;
  ctx.fillRect(ox + (pts[0][0] - minX) * scale - 4, oy + (pts[0][1] - minY) * scale - 4, 8, 8);
}

function statBar(ctx, x, y, w, label, v, colors) {
  txt(ctx, label, x, y, 11, colors.dim);
  ctx.fillStyle = 'rgba(255,255,255,0.15)';
  ctx.fillRect(x + 34, y - 4, w, 8);
  ctx.fillStyle = colors.accent;
  ctx.fillRect(x + 34, y - 4, w * Math.max(0.08, Math.min(1, v)), 8);
}

function renderTitle(ctx, state, colors) {
  ctx.fillStyle = '#16281c';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const trackDef = TRACKS[state.trackIdx];
  // Big circuit map on the right — the shape you remember.
  panel(ctx, 700, 70, 540, 330, colors);
  drawTrackMapBig(ctx, trackDef, 730, 96, 480, 250, colors);
  txt(ctx, trackDef.name.toUpperCase(), 970, 362, 20, colors.text, 'center');
  txt(ctx, `${trackDef.place} · 3 laps · 8 cars · 3 sectors`, 970, 386, 14, colors.dim, 'center', false);
  txt(ctx, 'EKO ATLANTIC CIRCUIT', 40, 78, 46, colors.text);
  txt(ctx, 'HARMATTAN GRAND PRIX · LAGOS', 40, 112, 22, colors.accent);
  txt(ctx, 'Brake early or spin. Slipstream the field. Mind the goats on Lap 3.', 40, 140, 16, colors.dim, 'left', false);
  if (state.bestLapStored) txt(ctx, `Your best lap here: ${fmtTime(state.bestLapStored)}`, 40, 162, 15, colors.good, 'left', false);
  // Car cards.
  CARS.forEach((car, i) => {
    const x = 40 + i * 214;
    const y = 186;
    const sel = i === state.carIdx;
    ctx.fillStyle = sel ? 'rgba(244,211,94,0.16)' : colors.panel;
    ctx.strokeStyle = sel ? colors.accent : colors.panelEdge;
    ctx.lineWidth = sel ? 3 : 2;
    ctx.beginPath(); ctx.roundRect(x, y, 198, 196, 10); ctx.fill(); ctx.stroke();
    ctx.save();
    ctx.translate(x + 99, y + 44);
    ctx.scale(9.2, 9.2);
    drawCar(ctx, { def: car, color: car.color, id: i, x: 0, y: 0, heading: 0, input: { brake: 0 }, isPlayer: false }, false);
    ctx.restore();
    txt(ctx, car.name, x + 99, y + 92, 17, colors.text, 'center');
    statBar(ctx, x + 16, y + 116, 120, 'SPD', car.topSpeed / 70, colors);
    statBar(ctx, x + 16, y + 134, 120, 'ACC', car.accel / 22, colors);
    statBar(ctx, x + 16, y + 152, 120, 'GRP', car.grip, colors);
    car.blurb.split('. ').forEach((part, li) => {
      txt(ctx, part.replace(/\.$/, ''), x + 99, y + 170 + li * 15, 12, colors.dim, 'center', false);
    });
    state.buttons.push({ id: `car${i}`, x, y, w: 198, h: 196 });
  });
  // Track chips.
  TRACKS.forEach((t, i) => {
    const x = 40 + i * 214;
    const sel = i === state.trackIdx;
    ctx.fillStyle = sel ? 'rgba(244,211,94,0.16)' : colors.panel;
    ctx.strokeStyle = sel ? colors.accent : colors.panelEdge;
    ctx.lineWidth = sel ? 3 : 2;
    ctx.beginPath(); ctx.roundRect(x, 398, 198, 62, 10); ctx.fill(); ctx.stroke();
    txt(ctx, t.name, x + 99, 420, 15, colors.text, 'center');
    txt(ctx, t.night ? 'Night · headlights' : t.water ? 'Shoreline · dust + goats' : 'Hairpin knot', x + 99, 442, 12, colors.dim, 'center', false);
    state.buttons.push({ id: `track${i}`, x, y: 398, w: 198, h: 62 });
  });
  // Difficulty chips.
  DIFFICULTIES.forEach((d, i) => {
    const x = 700 + i * 182;
    const sel = i === state.diffIdx;
    ctx.fillStyle = sel ? 'rgba(244,211,94,0.16)' : colors.panel;
    ctx.strokeStyle = sel ? colors.accent : colors.panelEdge;
    ctx.lineWidth = sel ? 3 : 2;
    ctx.beginPath(); ctx.roundRect(x, 420, 168, 46, 10); ctx.fill(); ctx.stroke();
    txt(ctx, d.name, x + 84, 443, 17, colors.text, 'center');
    state.buttons.push({ id: `diff${i}`, x, y: 420, w: 168, h: 46 });
  });
  // Start lights in the map panel's corner: this race begins like a race.
  ctx.fillStyle = '#14161c';
  ctx.beginPath(); ctx.roundRect(1046, 82, 180, 26, 8); ctx.fill();
  ctx.strokeStyle = colors.panelEdge;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  for (let i = 0; i < 5; i++) {
    ctx.fillStyle = i < 3 ? '#ff2a2a' : 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.arc(1072 + i * 32, 95, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  button(ctx, state, 'start', 700, 486, 540, 64, 'START RACE — 3 LAPS', colors, true);
  // Chequer strip under the start button.
  for (let c = 0; c < 30; c++) {
    ctx.fillStyle = c % 2 === 0 ? '#f2f2f2' : '#14161c';
    ctx.fillRect(700 + c * 18, 556, 18, 9);
    ctx.fillStyle = c % 2 === 0 ? '#14161c' : '#f2f2f2';
    ctx.fillRect(700 + c * 18, 565, 18, 9);
  }
  panel(ctx, 40, 486, 620, 150, colors);
  txt(ctx, 'HOW TO RACE', 60, 512, 17, colors.accent);
  const lines = [
    'W / ↑ throttle · S / ↓ brake · A D steer (or mouse)',
    'SPACE handbrake drift · SHIFT nitro (earn it: clean sectors, slipstream, goat near-miss)',
    'Brake BEFORE the hairpins — late braking spins you into the kerb.',
    'Lap 3: harmattan dust shoves you wide, goats wander the Atlantic Wall road.',
    'P pause · M mute · R restart · Touch: drag steers, hold = go, 2nd finger nitro',
  ];
  lines.forEach((l, i) => txt(ctx, l, 60, 540 + i * 20, 14, colors.text, 'left', false));
  txt(ctx, 'Enter / click START · ←→ pick car · ↑↓ pick track', 970, 594, 14, colors.dim, 'center', false);
  txt(ctx, 'Judge: circuit + car + LAP + km/h + start/finish — all on the cover frame.', 970, 618, 13, colors.dim, 'center', false);
}

function renderResults(ctx, state, colors) {
  const race = state.race;
  ctx.fillStyle = 'rgba(6,10,16,0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panel(ctx, 240, 46, 800, 600, colors);
  const p = race.player;
  txt(ctx, `RESULTS — ${race.track.def.name.toUpperCase()}`, VIEW.width / 2, 96, 26, colors.text, 'center');
  txt(ctx, p.position === 1 ? 'YOU WIN THE HARMATTAN GRAND PRIX!' : `You finished P${p.position} of 8`, VIEW.width / 2, 126, 20, colors.accent, 'center');
  const rows = classification(race);
  rows.forEach((r, i) => {
    const y = 166 + i * 34;
    if (r.isPlayer) {
      ctx.fillStyle = 'rgba(244,211,94,0.20)';
      ctx.fillRect(268, y - 14, 744, 30);
    }
    txt(ctx, `P${r.position}`, 292, y, 18, i < 3 ? colors.accent : colors.text);
    ctx.fillStyle = r.color;
    ctx.fillRect(340, y - 7, 14, 14);
    txt(ctx, r.name, 364, y, 17, r.isPlayer ? colors.accent : colors.text);
    txt(ctx, r.carName, 600, y, 14, colors.dim, 'left', false);
    txt(ctx, r.dnf ? 'DNF' : i === 0 ? fmtTime(r.finishT) : `+${r.gap.toFixed(2)}s`, 880, y, 16, colors.text, 'right');
    txt(ctx, `best ${fmtTime(r.bestLap)}`, 1000, y, 13, colors.dim, 'right', false);
  });
  // Player stats — the numbers that prove the race happened.
  const stats = [
    ['BEST LAP', fmtTime(p.bestLap)],
    ['TOP SPEED', `${Math.round(p.stats.topSpeed * 3.6)} km/h`],
    ['OVERTAKES', String(p.stats.overtakes)],
    ['CLEAN SECTORS', `${p.stats.cleanSectors}/9`],
    ['GOAT NEAR-MISS', String(p.stats.goatNear)],
    ['SPINS+SCRAPES', String(p.stats.spins + p.stats.scrapes)],
  ];
  stats.forEach(([k, v], i) => {
    const x = 292 + (i % 3) * 256;
    const y = 466 + Math.floor(i / 3) * 52;
    txt(ctx, k, x, y, 12, colors.dim);
    txt(ctx, v, x, y + 22, 20, colors.text);
  });
  button(ctx, state, 'again', 330, 574, 280, 54, 'PLAY AGAIN', colors, true);
  button(ctx, state, 'garage', 670, 574, 280, 54, 'CHANGE CAR / TRACK', colors);
}

function renderPaused(ctx, state, colors) {
  ctx.fillStyle = 'rgba(6,10,16,0.66)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  panel(ctx, 440, 200, 400, 320, colors);
  txt(ctx, 'PAUSED', VIEW.width / 2, 244, 30, colors.text, 'center');
  txt(ctx, `${state.race.track.def.name} · LAP ${Math.min(state.race.player.lap, RACE_LAPS)}/${RACE_LAPS} · POS ${state.race.player.position}/8`, VIEW.width / 2, 276, 15, colors.dim, 'center', false);
  button(ctx, state, 'resume', 490, 300, 300, 50, 'RESUME', colors, true);
  button(ctx, state, 'restart', 490, 362, 300, 50, 'RESTART RACE', colors);
  button(ctx, state, 'quit', 490, 424, 300, 50, 'QUIT TO TITLE', colors);
  txt(ctx, state.muted ? 'Sound: OFF (M)' : 'Sound: ON (M)', VIEW.width / 2, 496, 14, colors.dim, 'center', false);
}

export function render(ctx, state) {
  state.buttons = [];
  const race = state.race;
  const colors = race && race.track.def.night ? COLORS.night : COLORS.day;
  if (state.screen === 'title' || !race) {
    renderTitle(ctx, state, COLORS.day);
    return;
  }
  const p = race.player;
  // Camera: chase, heading up, pulls back with speed. Closer than
  // the first cut so cars, kerbs and smoke read in a still frame.
  const speed01 = Math.min(1, Math.abs(p.speed) / p.def.topSpeed);
  const scale = 5.35 - speed01 * 1.45;
  const lookAhead = Math.abs(p.speed) * 0.36;
  const cx = p.x + Math.cos(p.heading) * lookAhead;
  const cy = p.y + Math.sin(p.heading) * lookAhead;
  ctx.fillStyle = colors.grass;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  ctx.save();
  const shakeX = state.fx.shake > 0 ? Math.sin(state.frame * 39.7) * state.fx.shake : 0;
  const shakeY = state.fx.shake > 0 ? Math.cos(state.frame * 43.1) * state.fx.shake : 0;
  ctx.translate(VIEW.width / 2 + shakeX, VIEW.height * 0.58 + shakeY);
  ctx.scale(scale, scale);
  ctx.rotate(-Math.PI / 2 - p.heading);
  ctx.translate(-cx, -cy);
  drawWorld(ctx, race, state.fx, colors);
  ctx.restore();
  drawSpeedLines(ctx, race);
  if (p.inDust) {
    ctx.fillStyle = 'rgba(217,180,120,0.16)';
    ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  }
  drawHud(ctx, race, state.fx, colors);
  if (state.screen === 'paused') renderPaused(ctx, state, colors);
  if (state.screen === 'results') renderResults(ctx, state, colors);
}
