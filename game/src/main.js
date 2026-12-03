// Eko Atlantic Circuit: Harmattan Grand Prix — entry point. Wires
// the pure race sim to canvas, input and audio on a fixed 1/60s
// step, and runs the title → countdown → race → results loop.

import { VIEW, STEP, TRACKS, DIFFICULTIES, BEST_KEY } from './config.js';
import { createRace, stepRace, resetCar, PHASE_DONE } from './world.js';
import { render, createFx, updateFx } from './render.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
canvas.width = VIEW.width;
canvas.height = VIEW.height;
const ctx = canvas.getContext('2d');

const params = new URLSearchParams(window.location.search);
const seed = Number(params.get('seed') ?? 1) || 1;
const shot = params.get('shot');

const input = createInput(canvas);
const audio = createAudio();

function loadBest(trackId) {
  try {
    const raw = window.localStorage.getItem(`${BEST_KEY}.${trackId}`);
    return raw ? Number(raw) : 0;
  } catch { return 0; }
}
function saveBest(trackId, lap) {
  try {
    const cur = loadBest(trackId);
    if (!cur || lap < cur) window.localStorage.setItem(`${BEST_KEY}.${trackId}`, String(lap));
  } catch { /* storage unavailable: the race still counts */ }
}

const state = {
  screen: 'title',
  race: null,
  carIdx: 0,
  trackIdx: 0,
  diffIdx: 1,
  fx: createFx(),
  frame: 0,
  buttons: [],
  muted: false,
  bestLapStored: 0,
  lastBeep: -1,
};
state.bestLapStored = loadBest(TRACKS[0].id);

function startRace() {
  state.race = createRace(seed, TRACKS[state.trackIdx], state.carIdx, {
    paceMul: DIFFICULTIES[state.diffIdx].pace,
  });
  state.fx = createFx();
  state.screen = 'race';
  state.lastBeep = -1;
}

function handleButton(id) {
  if (id.startsWith('car')) { state.carIdx = Number(id.slice(3)); return; }
  if (id.startsWith('track')) {
    state.trackIdx = Number(id.slice(5));
    state.bestLapStored = loadBest(TRACKS[state.trackIdx].id);
    return;
  }
  if (id.startsWith('diff')) { state.diffIdx = Number(id.slice(4)); return; }
  if (id === 'start' || id === 'again' || id === 'restart') startRace();
  else if (id === 'garage' || id === 'quit') { state.screen = 'title'; state.race = null; }
  else if (id === 'resume') state.screen = 'race';
}

if (shot) {
  const staged = stageShot(shot, seed);
  state.screen = staged.screen;
  state.race = staged.race;
  state.carIdx = staged.carIdx;
  state.trackIdx = staged.trackIdx;
  state.fx = staged.fx;
  state.bestLapStored = staged.bestLapStored || 0;
  render(ctx, state);
  window.__shotReady = true;
} else {
  let last = performance.now();
  let acc = 0;
  const frame = (now) => {
    requestAnimationFrame(frame);
    state.frame += 1;
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.25) dt = 0.25;

    if (input.takePressed('m')) state.muted = audio.toggleMute();
    for (const c of input.takeClicks()) {
      const hit = state.buttons.find((b) => c.x >= b.x && c.x <= b.x + b.w && c.y >= b.y && c.y <= b.y + b.h);
      if (hit) handleButton(hit.id);
    }

    if (state.screen === 'title') {
      if (input.takePressed('arrowleft') || input.takePressed('a')) state.carIdx = (state.carIdx + 2) % 3;
      if (input.takePressed('arrowright') || input.takePressed('d')) state.carIdx = (state.carIdx + 1) % 3;
      if (input.takePressed('arrowup') || input.takePressed('w')) {
        state.trackIdx = (state.trackIdx + 2) % 3;
        state.bestLapStored = loadBest(TRACKS[state.trackIdx].id);
      }
      if (input.takePressed('arrowdown') || input.takePressed('s')) {
        state.trackIdx = (state.trackIdx + 1) % 3;
        state.bestLapStored = loadBest(TRACKS[state.trackIdx].id);
      }
      if (input.takePressed('enter') || input.takePressed(' ')) startRace();
    } else if (state.screen === 'race') {
      if (input.takePressed('p') || input.takePressed('escape')) state.screen = 'paused';
      if (input.takePressed('r')) startRace();
      if (input.takePressed('c') && state.race.phase === 'racing') resetCar(state.race, state.race.player);
      acc += dt;
      while (acc >= STEP) {
        const inp = input.poll();
        // Countdown beeps on each light.
        if (state.race.phase === 'countdown') {
          const beep = Math.ceil(state.race.countdownT);
          if (beep !== state.lastBeep && beep <= 3) { audio.play({ type: 'countBeep' }); state.lastBeep = beep; }
        }
        stepRace(state.race, inp, STEP);
        updateFx(state.fx, state.race, STEP);
        for (const e of state.race.events) audio.play(e);
        acc -= STEP;
        if (state.race.phase === PHASE_DONE) break;
      }
      const p = state.race.player;
      audio.setEngine(Math.min(1, Math.abs(p.speed) / p.def.topSpeed), true);
      if (p.bestLap < Infinity) saveBest(state.race.track.def.id, p.bestLap);
      if (state.race.phase === PHASE_DONE) {
        state.screen = 'results';
        audio.setEngine(0, false);
      }
    } else if (state.screen === 'paused') {
      if (input.takePressed('p') || input.takePressed('escape') || input.takePressed('enter')) state.screen = 'race';
      if (input.takePressed('r')) startRace();
      if (input.takePressed('q')) { state.screen = 'title'; state.race = null; }
      audio.setEngine(0, false);
    } else if (state.screen === 'results') {
      if (input.takePressed('enter') || input.takePressed(' ')) startRace();
      if (input.takePressed('escape') || input.takePressed('q')) { state.screen = 'title'; state.race = null; }
    }

    input.clearPressed();
    render(ctx, state);
  };
  requestAnimationFrame(frame);
}
