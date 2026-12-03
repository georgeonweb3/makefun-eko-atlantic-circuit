// Deterministic screenshot staging. ?shot=cover|title|race|results
// builds each scene by honestly driving the player's car with the
// rival AI brain (same steering, same braking points, same physics),
// so the captures are real renders of the game's own code.

import { STEP, TRACKS } from './config.js';
import { createRace, stepRace, driveLikeAi, resetCar, PHASE_DONE } from './world.js';
import { createFx, updateFx } from './render.js';

function driveAi(race, fx, seconds, profile) {
  const steps = Math.floor(seconds / STEP);
  let mark = race.player.progress;
  let stuckT = 0;
  for (let i = 0; i < steps; i++) {
    const inp = driveLikeAi(race, race.player, STEP, profile);
    stepRace(race, inp, STEP);
    updateFx(fx, race, STEP);
    // The staged driver presses C like a human would when beached.
    if (race.player.progress > mark + 20) { mark = race.player.progress; stuckT = 0; } else {
      stuckT += STEP;
      if (stuckT > 5 && race.phase === 'racing') { resetCar(race, race.player); stuckT = 0; mark = race.player.progress; }
    }
    if (race.phase === PHASE_DONE) break;
  }
}

// Cover: mid-race on Lap 2, field in frame, start/finish gantry in
// view — circuit + car + LAP + km/h + finish line in one frame.
function stageCover(seed) {
  const race = createRace(seed, TRACKS[0], 0, { paceMul: 1 });
  const fx = createFx();
  // Drive to Lap 2, then roll to the final-corner exit so the
  // start/finish gantry + checker line sit ahead in frame with
  // the field around the player.
  let guard = 0;
  while (guard < 60 * 240 && race.phase !== PHASE_DONE) {
    const L = race.track.length;
    const inLap = ((race.player.progress % L) + L) % L;
    if (race.player.lap === 2 && inLap > L - 205 && inLap < L - 105) break;
    driveAi(race, fx, 0.25, { pace: 0.995, nerve: 0.8 });
    guard += 15;
  }
  fx.floats = [{ text: 'LAP 2 · start/finish ahead', color: '#ffffff', big: true, age: 0.1, life: 2 }];
  return { screen: 'race', race, fx, carIdx: 0, trackIdx: 0, bestLapStored: 0 };
}

function stageRace(seed) {
  const race = createRace(seed + 7, TRACKS[0], 1, { paceMul: 1 });
  const fx = createFx();
  // Drive into Lap 3 (mid-lap, race still live), then put a goat
  // on the road just ahead so the brake-or-swerve moment is in frame.
  let guard = 0;
  while (guard < 60 * 240 && race.phase !== PHASE_DONE) {
    if (race.player.progress > race.track.length * 2.3) break;
    driveAi(race, fx, 0.5, { pace: 1.0, nerve: 0.85 });
    guard += 30;
  }
  if (race.goats.length) {
    const g = race.goats[0];
    g.active = true;
    g.fled = false;
    g.nearDone = false;
    g.s = race.player.progress + 30;
    g.lat = race.player.lateral + 1.5;
    g.dir = 1;
    g.speed = 0.4;
  }
  // The staged driver handbrake-drifts around the goat: real input
  // through the real physics, so the smoke, skid marks and the
  // near-miss in frame are the game's own.
  const driftSteps = Math.floor(0.6 / STEP);
  for (let i = 0; i < driftSteps; i++) {
    const inp = { throttle: 1, brake: 0, steer: -0.7, handbrake: true, nitro: true };
    stepRace(race, inp, STEP);
    updateFx(fx, race, STEP);
    if (race.phase === PHASE_DONE) break;
  }
  fx.floats = [{ text: 'FINAL LAP: GOAT! DRIFT OR BRAKE', color: '#ffb35a', big: true, age: 0.1, life: 2 }];
  return { screen: 'race', race, fx, carIdx: 1, trackIdx: 0, bestLapStored: 0 };
}

function stageResults(seed) {
  const race = createRace(seed, TRACKS[0], 0, { paceMul: 0.93 });
  const fx = createFx();
  let guard = 0;
  while (race.phase !== PHASE_DONE && guard < 60 * 400) {
    driveAi(race, fx, 1, { pace: 1.04, nerve: 0.9 });
    guard += 60;
  }
  return { screen: 'results', race, fx, carIdx: 0, trackIdx: 0, bestLapStored: 0 };
}

export function stageShot(name, seed) {
  if (name === 'title') {
    return { screen: 'title', race: null, fx: createFx(), carIdx: 0, trackIdx: 0, bestLapStored: 37.8 };
  }
  if (name === 'race') return stageRace(seed);
  if (name === 'results') return stageResults(seed);
  return stageCover(seed);
}
