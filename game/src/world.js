// The race simulation: eight cars, one circuit, three laps. Pure and
// seeded — no DOM, no clock, no Math.random — so the same seed and
// inputs replay the same Grand Prix in a browser or in Node tests.
// The AI drives through the same physics as the player: it steers,
// brakes for corners and spends nitro under the same rules.

import { CARS, RIVALS, PLAYER_NAME, PLAYER_SHORT, RACE_LAPS, RACE_CLOCK_LIMIT_S, COUNTDOWN_S, TUNE } from './config.js';
import { buildTrack, nearestOnTrack, sampleAt, gridSlot, lapDelta } from './track.js';
import { mulberry32, range, shuffle } from './random.js';

export const PHASE_COUNTDOWN = 'countdown';
export const PHASE_RACING = 'racing';
export const PHASE_DONE = 'done';

function makeCar(id, name, short, carIdx, color, isPlayer, ai) {
  const def = CARS[carIdx];
  return {
    id, name, short, carIdx, def, color, isPlayer, ai,
    x: 0, y: 0, heading: 0, vx: 0, vy: 0, steer: 0, speed: 0,
    progress: 0, prevS: 0, hint: -1, lateral: 0, surface: 'road',
    lap: 1, sector: 0, lapStartT: 0, sectorStartT: 0,
    lapTimes: [], sectorTimes: [], bestLap: Infinity, lastLap: 0,
    sectorClean: true, finished: false, finishT: 0, dnf: false,
    nitro: 30, tyreWear: 0, spinT: 0, spinDir: 1, drifting: false,
    slipstream: false, wheelspinT: 0, wrongWay: false, wrongWayT: 0,
    inDust: false, dustClean: true, dustDone: false, scrapeCool: 0,
    position: id + 1, prevPosition: id + 1,
    input: { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false },
    stats: { topSpeed: 0, overtakes: 0, spins: 0, scrapes: 0, offTrackT: 0, cleanSectors: 0, dustCleans: 0, goatNear: 0 },
  };
}

export function createRace(seed, trackDef, playerCarIdx, opts = {}) {
  const rng = mulberry32(seed);
  const track = buildTrack(trackDef);
  const paceMul = opts.paceMul ?? 1;
  const cars = [];
  cars.push(makeCar(0, PLAYER_NAME, PLAYER_SHORT, playerCarIdx, CARS[playerCarIdx].color, true, null));
  RIVALS.forEach((r, i) => {
    cars.push(makeCar(i + 1, r.name, r.short, r.car, r.color, false, {
      pace: r.pace * paceMul, nerve: r.nerve,
      lineBias: 0, wobbleT: range(rng, 4, 14), wobble: 0,
      defendT: 0, mistakeCool: 0,
    }));
  });
  // Grid: shuffled, player starts mid-pack so the race has somewhere to go.
  const order = shuffle(rng, cars.map((c) => c.id));
  const playerSlot = order.indexOf(0);
  if (playerSlot < 2 || playerSlot > 5) {
    const swapWith = 3;
    const a = order.indexOf(0);
    order[a] = order[swapWith];
    order[swapWith] = 0;
  }
  order.forEach((carId, slot) => {
    const car = cars[carId];
    const g = gridSlot(track, slot);
    car.x = g.x; car.y = g.y; car.heading = g.heading;
    car.progress = g.s - track.length; // negative until the line is crossed
    car.prevS = g.s;
    car.position = slot + 1;
    car.prevPosition = slot + 1;
    const near = nearestOnTrack(track, car.x, car.y, -1);
    car.hint = near.index;
    car.lateral = near.lateral;
  });
  return {
    seed, rng, track, cars, player: cars[0],
    phase: PHASE_COUNTDOWN, time: 0, countdownT: COUNTDOWN_S,
    events: [], goT: 0, jumpStart: false,
    dustGust: { dir: rng() < 0.5 ? -1 : 1, strength: range(rng, 2.2, 3.4), phase: range(rng, 0, 6.28) },
    order: cars.slice(),
    // Lap-3 goat crossings (Atlantic Wall GP): two goats wander the
    // road on the final lap. Brake or swerve — a clean near-miss
    // pays nitro, contact scrapes and slows you. Seeded, so the
    // screenshots and tests see the same goats every run.
    goats: trackDef.id === 'atlantic' ? [
      { s: track.length * 0.38, lat: -4, dir: 1, speed: range(rng, 0.7, 1.1), active: false, fled: false, nearDone: false, phase: range(rng, 0, 6.28) },
      { s: track.length * 0.71, lat: 5, dir: -1, speed: range(rng, 0.6, 1.0), active: false, fled: false, nearDone: false, phase: range(rng, 0, 6.28) },
    ] : [],
  };
}

function emit(race, type, car, data = {}) {
  race.events.push({ type, carId: car ? car.id : -1, t: race.time, ...data });
}

function angleWrap(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// --- AI -----------------------------------------------------------------

function aiTargetSpeed(race, car) {
  const track = race.track;
  const ai = car.ai;
  // Look ahead far enough to brake for the next corner: scan the
  // baked speed profile over the braking window.
  const look = 30 + car.speed * 2.6;
  let target = car.def.topSpeed;
  const steps = Math.ceil(look / 8);
  // The AI brakes to the same grip limit the physics enforces:
  // corner speed where lateral load (v^2 * curvature) meets the
  // tyre limit. Brake early, stay inside it, carry the speed.
  const latMax = car.def.grip * 15.2 * (1 - car.tyreWear);
  for (let i = 1; i <= steps; i += 1) {
    const at = sampleAt(track, car.progress + i * 8);
    const dist = i * 8;
    const gripCap = Math.sqrt(latMax / Math.max(Math.abs(at.curve), 0.0004)) * 0.94;
    const cornerSpeed = Math.min(at.lineSpeed, gripCap);
    const reachable = Math.sqrt(cornerSpeed * cornerSpeed + 2 * car.def.brake * 0.82 * dist);
    if (reachable < target) target = reachable;
  }
  let pace = ai.pace * (1 + TUNE.lapPaceGain * (car.lap - 1));
  // Rubber band: the field stays close for a whole race. Rivals far
  // behind the player find a little pace; leaders ease a touch.
  const gapToPlayer = car.progress - race.player.progress;
  const band = Math.max(-1, Math.min(1, -gapToPlayer / 150));
  pace *= 1 + band * TUNE.rubberBand;
  if (car.tyreWear > 0.1) pace *= 1 - (car.tyreWear - 0.1) * 0.12;
  // Nerve buys speed on the straights; in the corners it is
  // damped so brave rivals brake late but not suicidally.
  const nerveMul = 0.94 + ai.nerve * 0.08;
  const cornering = target < car.def.topSpeed * 0.7;
  const effMul = cornering ? 1 + (nerveMul - 1) * 0.4 : nerveMul;
  return Math.min(car.def.topSpeed * 1.07, target * pace * effMul);
}

function aiDrive(race, car, dt) {
  const track = race.track;
  const ai = car.ai;
  const input = car.input;
  // Recovery: a car facing backwards (after a spin) brakes to a stop
  // and turns back toward the track direction before racing on.
  // Without this, pursuit steering happily laps the circuit in reverse.
  const here = sampleAt(track, car.prevS);
  const tangentHeading = Math.atan2(here.ty, here.tx);
  const facingErr = Math.abs(angleWrap(tangentHeading - car.heading));
  if (facingErr > 2.1 && car.spinT <= 0) {
    input.nitro = false;
    input.handbrake = false;
    if (Math.abs(car.speed) > 3) {
      input.throttle = 0;
      input.brake = 1;
      input.steer = 0;
    } else {
      const target = sampleAt(track, car.prevS + 14);
      const want = Math.atan2(target.y - car.y, target.x - car.x);
      input.steer = Math.max(-1, Math.min(1, angleWrap(want - car.heading) * 2.4));
      input.throttle = 0.5;
      input.brake = 0;
      input.handbrake = true; // handbrake turn: rotate in place, no creep deadlock
    }
    return;
  }
  // Stall recovery: a car nosed into the wall at crawl speed has
  // almost no steering authority, so throttle alone just grinds
  // along the barrier forever. Detect the stall and handbrake-turn
  // back toward the racing line (the handbrake keeps turn rate
  // alive at crawl speed), then race on.
  if ((Math.abs(car.speed) < 2.2 || car.wrongWay) && race.phase === PHASE_RACING) {
    ai.stallT = (ai.stallT ?? 0) + dt;
  } else if (Math.abs(car.speed) > 4 && !car.wrongWay) {
    ai.stallT = 0;
  }
  if ((ai.stallT ?? 0) > 1.0) {
    const target = sampleAt(track, car.prevS + 20);
    const want = Math.atan2(target.y - car.y, target.x - car.x);
    const err = angleWrap(want - car.heading);
    input.nitro = false;
    if (ai.stallT > 3.2 && ai.stallT < 5.6) {
      // Forward turn is not working (nose buried in the wall):
      // reverse out with opposite lock, then try forward again.
      input.steer = Math.max(-1, Math.min(1, -err * 2.6));
      input.handbrake = false;
      input.throttle = 0;
      input.brake = 1;
    } else {
      if (ai.stallT >= 5.6) ai.stallT = 1.4;
      input.steer = Math.max(-1, Math.min(1, err * 2.6));
      input.handbrake = true;
      input.throttle = 0.65;
      input.brake = 0;
    }
    return;
  }
  // Wobble: seeded mistakes, likelier under pressure from behind.
  ai.wobbleT -= dt;
  let pressured = false;
  for (const other of race.cars) {
    if (other === car || other.finished) continue;
    const d = car.progress - other.progress;
    if (d > 0 && d < 7 && Math.abs(other.lateral - car.lateral) < 4) pressured = true;
  }
  if (ai.wobbleT <= 0) {
    ai.wobble = pressured || race.rng() < 0.4 ? range(race.rng, -0.5, 0.5) : 0;
    ai.wobbleT = range(race.rng, 2.5, 7);
  }
  // Target point on the racing line, shifted to pass or defend.
  const look = 9 + car.speed * 0.6;
  const at = sampleAt(track, car.progress + look);
  let wantLat = at.lineOff + ai.lineBias;
  let ahead = null;
  let aheadD = Infinity;
  for (const other of race.cars) {
    if (other === car || other.finished) continue;
    const d = other.progress - car.progress;
    if (d > 0 && d < 14 && Math.abs(other.lateral - car.lateral) < 4.2 && d < aheadD) {
      ahead = other; aheadD = d;
    }
  }
  if (ahead) {
    // Pass: aim for the side with more room; defend if pressured.
    const side = car.lateral >= ahead.lateral ? 1 : -1;
    wantLat = ahead.lateral + side * 4.6;
    ai.lineBias += (wantLat - at.lineOff - ai.lineBias) * Math.min(1, dt * 2.2);
  } else if (pressured && ai.nerve > 0.6) {
    ai.defendT -= dt;
    if (ai.defendT <= 0) {
      ai.lineBias = (race.rng() < 0.5 ? -1 : 1) * (track.halfWidth - 4);
      ai.defendT = range(race.rng, 1.2, 2.4);
    }
    wantLat = at.lineOff + ai.lineBias * 0.7;
  } else {
    ai.lineBias *= Math.max(0, 1 - dt * 1.4);
    wantLat = at.lineOff + ai.lineBias;
  }
  wantLat = Math.max(-track.halfWidth + 2.4, Math.min(track.halfWidth - 2.4, wantLat));
  const tx = at.x + at.nx * wantLat;
  const ty = at.y + at.ny * wantLat;
  const wantHeading = Math.atan2(ty - car.y, tx - car.x);
  const err = angleWrap(wantHeading - car.heading);
  input.steer = Math.max(-1, Math.min(1, err * 2.1 + ai.wobble * 0.35));
  const target = aiTargetSpeed(race, car);
  const speedErr = target - car.speed;
  if (speedErr > 1.2) { input.throttle = Math.min(1, 0.55 + speedErr * 0.06); input.brake = 0; }
  else if (speedErr < -1.2) { input.throttle = 0; input.brake = Math.min(1, -speedErr * 0.09); }
  else { input.throttle = 0.45; input.brake = 0; }
  if (ahead && aheadD < 6 && car.speed > ahead.speed + 3) input.brake = Math.max(input.brake, 0.5);
  // Handbrake only for the tightest hairpins, and only the brave.
  const curveAhead = Math.abs(at.curve);
  input.handbrake = curveAhead > 0.055 && car.speed > 20 && ai.nerve > 0.72;
  // Nitro on straights when there is someone to catch.
  const straight = at.lineSpeed > 50;
  input.nitro = straight && car.nitro > 38 && (aheadD < 42 || car.position > 1);
  if (car.spinT > 0) { input.throttle = 0.25; input.brake = 0; input.steer = 0; input.nitro = false; }
}

// --- Physics --------------------------------------------------------------

function integrateCar(race, car, dt) {
  const def = car.def;
  const input = car.input;
  const track = race.track;
  // Steering ramp: lock arrives over a beat, not instantly.
  const steerWant = Math.max(-1, Math.min(1, input.steer));
  const ramp = TUNE.steerRamp * dt;
  car.steer += Math.max(-ramp, Math.min(ramp, steerWant - car.steer));

  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  let vFwd = car.vx * fx + car.vy * fy;
  let vLat = car.vx * -fy + car.vy * fx;
  const speed = Math.hypot(car.vx, car.vy);
  car.speed = vFwd;

  if (car.spinT > 0) {
    car.spinT -= dt;
    car.heading += car.spinDir * 7.2 * dt * Math.max(0.3, car.spinT);
    vFwd *= Math.max(0, 1 - dt * 2.4);
    vLat *= Math.max(0, 1 - dt * 2.4);
    if (car.spinT <= 0) {
      // The driver catches the spin facing roughly down the road.
      const at = sampleAt(track, car.progress);
      const tangent = Math.atan2(at.ty, at.tx);
      car.heading = tangent + angleWrap(car.heading - tangent) * 0.25;
    }
  } else {
    // Grip limit: lateral load = v^2 * curvature. Inside the limit
    // the car turns; beyond it the front washes wide (understeer),
    // the tyres scrub speed off, and the car drifts toward the
    // runoff. Braking early keeps the load inside the limit —
    // that is the whole cornering game.
    const curveHere = sampleAt(track, car.prevS).curve;
    const latLoad = vFwd * vFwd * Math.abs(curveHere);
    const latMax = def.grip * 15.2 * (1 - car.tyreWear);
    const over = latMax > 0 ? latLoad / latMax - 1 : 0;
    let steerAuthority = 1;
    if (over > 0) {
      // Beyond the limit the front washes wide, the tyres scrub
      // speed off and wear fast, and staying far beyond it spins
      // the car. Braking early is simply faster.
      steerAuthority = Math.max(0.15, 1 - over * 1.15);
      vLat -= Math.sign(curveHere) * over * 34 * dt;
      vFwd -= over * 9 * dt;
      car.tyreWear = Math.min(0.18, car.tyreWear + over * 0.02 * dt);
      car.overT = (car.overT ?? 0) + dt;
      if (over > 0.8 && car.overT > 0.5 && Math.abs(vLat) > 5 && car.spinT <= 0) {
        car.spinT = TUNE.spinTime;
        car.spinDir = Math.sign(curveHere) || 1;
        car.stats.spins += 1;
        car.overT = 0;
        emit(race, 'spin', car);
      }
      if (over > 0.35 && car.isPlayer && race.time - (car.lastUnderT ?? -9) > 3.5) {
        car.lastUnderT = race.time;
        emit(race, 'understeer', car);
      }
    } else {
      car.overT = 0;
    }
    // Turn: quicker at moderate speed, calmer flat-out, sharper in a drift.
    // A held handbrake at crawl speed still rotates the car (recovery turns).
    const speedFactor = Math.min(1, Math.max(Math.abs(vFwd), input.handbrake ? 5.5 : 0) / 9) * (1 - 0.32 * Math.min(1, Math.abs(vFwd) / def.topSpeed)) * steerAuthority;
    const drifting = input.handbrake && Math.abs(vFwd) > 11;
    car.drifting = drifting && Math.abs(vLat) > 2.2;
    const turn = def.turnRate * (drifting ? 1.38 : 1) * speedFactor;
    car.heading += car.steer * turn * dt * (vFwd < 0 ? -1 : 1);
    // Engine, brake, reverse.
    const nitroOn = input.nitro && car.nitro > 0 && vFwd > 4;
    if (nitroOn) car.nitro = Math.max(0, car.nitro - TUNE.nitroDrain * dt);
    const top = def.topSpeed * (nitroOn ? TUNE.nitroTopBoost : 1);
    let accel = 0;
    if (input.throttle > 0) {
      const wheelspin = car.wheelspinT > 0 ? 0.45 : 1;
      accel += def.accel * input.throttle * wheelspin * (nitroOn ? TUNE.nitroAccelBoost : 1);
      accel *= Math.max(0, 1 - vFwd / (top * 1.12));
    }
    if (input.brake > 0) {
      if (vFwd > 0.6) accel -= def.brake * input.brake;
      else accel -= def.accel * 0.55 * input.brake; // reverse
    }
    if (car.wheelspinT > 0) car.wheelspinT = Math.max(0, car.wheelspinT - dt);
    const dragK = TUNE.drag * (car.slipstream ? TUNE.slipstreamDragCut : 1);
    accel -= dragK * vFwd * Math.abs(vFwd) + TUNE.rollDrag * Math.sign(vFwd);
    if (car.surface === 'runoff') accel -= TUNE.offTrackDrag * Math.sign(vFwd);
    if (car.surface === 'kerb') accel -= TUNE.kerbDrag * Math.sign(vFwd);
    vFwd += accel * dt;
    if (vFwd < -TUNE.reverseTop) vFwd = -TUNE.reverseTop;
    // Grip: lateral velocity dies at the car's grip rate. Braking
    // early keeps the lateral load inside what grip can hold; late
    // braking runs wide or spins — that is the cornering game.
    let grip = drifting ? def.driftGrip : def.grip;
    grip *= 1 - car.tyreWear;
    if (car.surface === 'runoff') grip *= 0.78;
    if (car.surface === 'kerb') grip *= 0.94;
    vLat *= Math.pow(Math.max(0.05, grip), dt * 60);
    // Harmattan gust inside the dust wall.
    if (car.inDust) {
      const gust = race.dustGust;
      const push = gust.dir * gust.strength * (0.6 + 0.4 * Math.sin(race.time * 1.7 + gust.phase));
      vLat += push * dt * 3.2;
    }
    if (car.drifting && car.sectorClean) {
      car.nitro = Math.min(100, car.nitro + TUNE.nitroDrift * dt);
    }
  }

  const nfx = Math.cos(car.heading);
  const nfy = Math.sin(car.heading);
  car.vx = nfx * vFwd + -nfy * vLat;
  car.vy = nfy * vFwd + nfx * vLat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = vFwd;
  if (Math.abs(vFwd) > car.stats.topSpeed) car.stats.topSpeed = Math.abs(vFwd);

  // Track position, surface and walls.
  const near = nearestOnTrack(track, car.x, car.y, car.hint);
  car.hint = near.index;
  car.lateral = near.lateral;
  const latAbs = Math.abs(near.lateral);
  const half = track.halfWidth;
  const prevSurface = car.surface;
  if (latAbs <= half) car.surface = 'road';
  else if (latAbs <= half + 2.2) car.surface = 'kerb';
  else if (latAbs <= half + 9) car.surface = 'runoff';
  else car.surface = 'wall';
  if (car.surface === 'runoff' || car.surface === 'wall') {
    car.sectorClean = false;
    car.stats.offTrackT += dt;
    car.tyreWear = Math.min(0.22, car.tyreWear + TUNE.tyreWearHit * dt);
    if (prevSurface === 'road' && car.isPlayer) emit(race, 'offTrack', car);
  }
  if (car.surface === 'wall') {
    // Push back to the runoff edge; kill the outward velocity, keep
    // the along-track part. A hard hit spins the car.
    const s = near.sample;
    const sign = near.lateral >= 0 ? 1 : -1;
    const limit = half + 9;
    car.x = s.x + s.nx * sign * limit + s.tx * (near.s - s.s);
    car.y = s.y + s.ny * sign * limit + s.ty * (near.s - s.s);
    const vOut = car.vx * s.nx * sign + car.vy * s.ny * sign;
    if (vOut > 0) {
      car.vx -= s.nx * sign * vOut * (1 + TUNE.wallRestitution);
      car.vy -= s.ny * sign * vOut * (1 + TUNE.wallRestitution);
      car.vx *= 0.82; car.vy *= 0.82;
      if (car.scrapeCool <= 0 && vOut > 2.5) {
        car.stats.scrapes += 1;
        car.scrapeCool = 0.45;
        emit(race, 'scrape', car, { impact: vOut });
      }
      const headOn = vOut > Math.abs(car.speed) * 0.5;
      if (vOut > TUNE.spinImpact && headOn && car.spinT <= 0) {
        car.spinT = TUNE.spinTime;
        car.spinDir = sign * (car.steer >= 0 ? 1 : -1) || 1;
        car.stats.spins += 1;
        emit(race, 'spin', car);
      }
    }
    car.lateral = sign * limit;
  }

  // Progress and lap/sector bookkeeping.
  const delta = lapDelta(track, car.prevS, near.s);
  const clamped = Math.max(-4, Math.min(4, delta));
  car.progress += clamped;
  car.prevS = near.s;
  if (clamped < -0.02 && Math.abs(car.speed) > 2.2) {
    car.wrongWayT += dt;
    if (car.wrongWayT > 0.8 && !car.wrongWay) { car.wrongWay = true; if (car.isPlayer) emit(race, 'wrongWay', car); }
  } else {
    car.wrongWayT = 0;
    car.wrongWay = false;
  }
  updateTiming(race, car);
  updateDust(race, car);
}

function updateTiming(race, car) {
  if (car.finished) return;
  const L = race.track.length;
  const lapFloat = car.progress / L;
  const lapNow = Math.floor(lapFloat) + 1;
  if (lapNow > car.lap && car.progress > 0) {
    // Crossed the start/finish line: the line means a lap time.
    const lapTime = race.time - car.lapStartT;
    if (car.lap >= 1 && lapTime > 5) {
      car.lapTimes.push(lapTime);
      car.lastLap = lapTime;
      if (lapTime < car.bestLap) car.bestLap = lapTime;
    }
    car.lapStartT = race.time;
    car.sectorStartT = race.time;
    car.sector = 0;
    car.sectorClean = true;
    car.tyreWear = Math.min(0.22, car.tyreWear + TUNE.tyreWearPerLap);
    car.lap = lapNow;
    if (car.lap > RACE_LAPS) {
      car.finished = true;
      car.finishT = race.time;
      emit(race, 'finish', car, { position: car.position });
      return;
    }
    if (car.isPlayer) emit(race, car.lap === RACE_LAPS ? 'finalLap' : 'lap', car, { lap: car.lap, lapTime });
  }
  const inLap = car.progress - (car.lap - 1) * L;
  const sectorNow = inLap < L / 3 ? 0 : inLap < (2 * L) / 3 ? 1 : 2;
  if (sectorNow > car.sector && car.progress > 0) {
    const sectorTime = race.time - car.sectorStartT;
    car.sectorTimes.push(sectorTime);
    car.sectorStartT = race.time;
    if (car.sectorClean) {
      car.nitro = Math.min(100, car.nitro + TUNE.nitroCleanSector);
      car.stats.cleanSectors += 1;
      if (car.isPlayer) emit(race, 'cleanSector', car, { sector: car.sector + 1 });
    }
    car.sectorClean = true;
    car.sector = sectorNow;
    if (car.isPlayer) emit(race, 'sector', car, { sector: sectorNow, sectorTime });
  }
}

function updateDust(race, car) {
  if (car.finished || car.dustDone) return;
  const wall = race.track.dustWall;
  const L = race.track.length;
  const inLap = ((car.progress % L) + L) % L;
  const d = lapDelta(race.track, wall.s, inLap);
  const inside = car.lap === RACE_LAPS && Math.abs(d) <= wall.halfSpan;
  if (inside && !car.inDust) {
    car.inDust = true;
    car.dustClean = car.surface === 'road' || car.surface === 'kerb';
    if (car.isPlayer) emit(race, 'dustEnter', car);
  } else if (inside && car.inDust) {
    if (car.surface === 'runoff' || car.surface === 'wall') car.dustClean = false;
  } else if (!inside && car.inDust) {
    car.inDust = false;
    car.dustDone = true;
    if (car.dustClean) {
      car.nitro = Math.min(100, car.nitro + TUNE.nitroDustWall);
      car.stats.dustCleans += 1;
      if (car.isPlayer) emit(race, 'dustClean', car);
    }
  }
}

function updateGoats(race, dt) {
  for (const goat of race.goats) {
    if (goat.fled) continue;
    if (!goat.active) {
      if (race.player.lap >= RACE_LAPS) { goat.active = true; emit(race, 'goatWarn', race.player); }
      else continue;
    }
    goat.lat += goat.dir * goat.speed * dt;
    if (goat.lat > race.track.halfWidth + 3) { goat.fled = true; continue; }
    if (goat.lat < -race.track.halfWidth - 3) { goat.fled = true; continue; }
    const at = sampleAt(race.track, goat.s);
    goat.x = at.x + at.nx * goat.lat;
    goat.y = at.y + at.ny * goat.lat;
    for (const car of race.cars) {
      if (car.finished) continue;
      const d = Math.hypot(car.x - goat.x, car.y - goat.y);
      if (d < 2.6) {
        car.vx *= TUNE.goatHitSlow; car.vy *= TUNE.goatHitSlow;
        car.stats.scrapes += 1; car.sectorClean = false;
        goat.fled = true;
        emit(race, 'goatHit', car);
        break;
      }
      if (!goat.nearDone && d < 6.5 && d >= 2.6 && Math.abs(car.speed) > 12) {
        goat.nearDone = true;
        car.stats.goatNear += 1;
        car.nitro = Math.min(100, car.nitro + TUNE.goatNearNitro);
        if (car.isPlayer) emit(race, 'goatNear', car);
      }
    }
  }
}

function carCollisions(race) {
  const cars = race.cars;
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) {
      const a = cars[i];
      const b = cars[j];
      if (a.finished && b.finished) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const minD = (a.def.length + b.def.length) * 0.34;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD || d2 === 0) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      const overlap = minD - d;
      const totalMass = a.def.mass + b.def.mass;
      a.x -= nx * overlap * (b.def.mass / totalMass);
      a.y -= ny * overlap * (b.def.mass / totalMass);
      b.x += nx * overlap * (a.def.mass / totalMass);
      b.y += ny * overlap * (a.def.mass / totalMass);
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const impulse = -rel * 0.42;
        a.vx -= nx * impulse * (b.def.mass / totalMass) * 2 * 0.5;
        a.vy -= ny * impulse * (b.def.mass / totalMass) * 2 * 0.5;
        b.vx += nx * impulse * (a.def.mass / totalMass) * 2 * 0.5;
        b.vy += ny * impulse * (a.def.mass / totalMass) * 2 * 0.5;
        if (-rel > 3.5) {
          if (a.scrapeCool <= 0) { a.stats.scrapes += 1; a.scrapeCool = 0.45; }
          if (b.scrapeCool <= 0) { b.stats.scrapes += 1; b.scrapeCool = 0.45; }
          emit(race, 'contact', a.isPlayer ? a : b, { impact: -rel });
          a.sectorClean = false; b.sectorClean = false;
        }
        if (-rel > TUNE.spinImpact * 1.25) {
          const lighter = a.def.mass < b.def.mass ? a : b;
          if (lighter.spinT <= 0) {
            lighter.spinT = TUNE.spinTime * 0.8;
            lighter.spinDir = nx * Math.cos(lighter.heading) + ny * Math.sin(lighter.heading) >= 0 ? 1 : -1;
            lighter.stats.spins += 1;
            emit(race, 'spin', lighter);
          }
        }
      }
    }
  }
}

function updateSlipstream(race, dt) {
  for (const car of race.cars) {
    car.slipstream = false;
    if (car.finished || car.speed < 18) continue;
    for (const other of race.cars) {
      if (other === car || other.finished) continue;
      const d = other.progress - car.progress;
      if (d > 2 && d < TUNE.slipstreamRange && Math.abs(other.lateral - car.lateral) < 3.2) {
        car.slipstream = true;
        car.nitro = Math.min(100, car.nitro + TUNE.nitroSlipstream * dt);
        break;
      }
    }
  }
}

function updateStandings(race) {
  const sorted = race.cars.slice().sort((a, b) => {
    if (a.finished && b.finished) return a.finishT - b.finishT;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((car, i) => {
    car.prevPosition = car.position;
    car.position = i + 1;
  });
  race.order = sorted;
  const p = race.player;
  if (p.position < p.prevPosition && race.phase === PHASE_RACING && !p.finished) {
    p.stats.overtakes += p.prevPosition - p.position;
    p.nitro = Math.min(100, p.nitro + TUNE.nitroOvertake);
    emit(race, 'overtake', p, { position: p.position });
  }
}

export function gapSeconds(race, car) {
  const leader = race.order[0];
  if (!leader || car === leader) return 0;
  if (car.finished && leader.finished) return car.finishT - leader.finishT;
  const diff = leader.progress - car.progress;
  const pace = Math.max(18, Math.abs(car.speed));
  return diff / pace;
}

export function stepRace(race, playerInput, dt) {
  race.events.length = 0;
  if (race.phase === PHASE_COUNTDOWN) {
    race.countdownT -= dt;
    // Revving before the lights is a jump start: wheelspin off the line.
    if (playerInput.throttle > 0.35 && race.countdownT > 0.6) {
      race.jumpStart = true;
    }
    for (const car of race.cars) {
      car.input.throttle = 0; car.input.brake = 1; car.input.steer = 0;
      car.input.handbrake = false; car.input.nitro = false;
    }
    if (race.countdownT <= 0) {
      race.phase = PHASE_RACING;
      race.goT = race.time;
      if (race.jumpStart) {
        race.player.wheelspinT = 1.3;
        emit(race, 'jumpStart', race.player);
      }
      for (const car of race.cars) {
        car.lapStartT = 0;
        car.sectorStartT = 0;
      }
      emit(race, 'go', null);
    }
    return;
  }
  if (race.phase === PHASE_DONE) return;
  race.time += dt;
  const p = race.player;
  p.input.throttle = playerInput.throttle;
  p.input.brake = playerInput.brake;
  p.input.steer = playerInput.steer;
  p.input.handbrake = playerInput.handbrake;
  p.input.nitro = playerInput.nitro;
  for (const car of race.cars) {
    if (car.scrapeCool > 0) car.scrapeCool -= dt;
    if (!car.isPlayer) aiDrive(race, car, dt);
    if (car.finished && car.isPlayer) {
      // Player finished: the car cruises a cool-down lap under AI
      // control behind the results screen, never parked on the line.
      driveLikeAi(race, car, dt);
      car.input.throttle = Math.min(car.input.throttle, 0.4);
      car.input.nitro = false;
    }
    if (car.finished && !car.isPlayer) {
      car.input.throttle = Math.min(car.input.throttle, 0.45);
      car.input.nitro = false;
    }
  }
  for (const car of race.cars) integrateCar(race, car, dt);
  // Stuck failsafe: a rival that gains no ground for 6 seconds gets
  // a marshal reset to the racing line. The player resets with C.
  for (const car of race.cars) {
    if (car.isPlayer || car.finished) continue;
    if (car.progress > (car.progressMark ?? -Infinity) + 20) {
      car.progressMark = car.progress;
      car.stuckT = 0;
    } else {
      car.stuckT = (car.stuckT ?? 0) + dt;
      if (car.stuckT > 6) { resetCar(race, car); car.stuckT = 0; car.progressMark = car.progress; }
    }
  }
  updateGoats(race, dt);
  carCollisions(race);
  updateSlipstream(race, dt);
  updateStandings(race);
  const allDone = race.cars.every((c) => c.finished);
  if (allDone || race.time > RACE_CLOCK_LIMIT_S) {
    for (const car of race.cars) {
      if (!car.finished) { car.dnf = true; car.finished = true; car.finishT = race.time; }
    }
    race.phase = PHASE_DONE;
    updateStandings(race);
    emit(race, 'raceDone', null);
  }
}

// Marshal reset: put a car back on the racing line at its current
// progress, facing down the road at rolling speed. The AI stuck
// failsafe uses it, and the player gets it on the C key — nobody
// stays beached forever.
export function resetCar(race, car) {
  const at = sampleAt(race.track, car.progress);
  car.x = at.x + at.nx * at.lineOff * 0.5;
  car.y = at.y + at.ny * at.lineOff * 0.5;
  car.heading = Math.atan2(at.ty, at.tx);
  car.vx = at.tx * 9;
  car.vy = at.ty * 9;
  car.spinT = 0;
  car.wheelspinT = 0;
  const near = nearestOnTrack(race.track, car.x, car.y, -1);
  car.hint = near.index;
  car.prevS = near.s;
  car.lateral = near.lateral;
  emit(race, 'reset', car);
}

// Drive any car with the rival AI brain. The screenshot staging and
// the headless tests use this to pilot the player's car honestly:
// same steering, same braking points, same physics.
export function driveLikeAi(race, car, dt, profile = { pace: 0.99, nerve: 0.75 }) {
  if (!car.ai) {
    car.ai = { pace: profile.pace, nerve: profile.nerve, lineBias: 0, wobbleT: 5, wobble: 0, defendT: 0, mistakeCool: 0 };
  }
  aiDrive(race, car, dt);
  return { ...car.input };
}

// Final classification for the results screen.
export function classification(race) {
  return race.order.map((car) => ({
    position: car.position,
    name: car.name, short: car.short, isPlayer: car.isPlayer,
    carName: car.def.name, color: car.color,
    finishT: car.finishT, dnf: car.dnf,
    bestLap: car.bestLap === Infinity ? 0 : car.bestLap,
    gap: gapSeconds(race, car),
    lapTimes: car.lapTimes.slice(),
  }));
}
