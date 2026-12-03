// Synthesised WebAudio: no audio files. A rising engine note tied
// to road speed, countdown beeps, scrape and spin noise, the goat
// bleat, and little jingles for a lap, a win and a loss.

export function createAudio() {
  let ctx = null;
  let muted = false;
  let engine = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type = 'sine', gain = 0.1, slideTo = null, delay = 0) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(g).connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  function noise(dur, gain = 0.14, delay = 0, freq = 900) {
    if (muted) return;
    const ac = ensure();
    if (!ac) return;
    const t0 = ac.currentTime + delay;
    const len = Math.floor(ac.sampleRate * dur);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ac.createBufferSource();
    src.buffer = buf;
    const f = ac.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ac.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(ac.destination);
    src.start(t0);
  }

  // Continuous engine: pitch follows speed, silent when not racing.
  function setEngine(speed01, racing) {
    if (muted || !racing) {
      if (engine) { try { engine.osc.stop(); } catch { /* already stopped */ } engine = null; }
      return;
    }
    const ac = ensure();
    if (!ac) return;
    if (!engine) {
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = 'sawtooth';
      g.gain.value = 0.035;
      osc.connect(g).connect(ac.destination);
      osc.start();
      engine = { osc, g };
    }
    engine.osc.frequency.setTargetAtTime(55 + speed01 * 165, ac.currentTime, 0.05);
  }

  return {
    toggleMute() { muted = !muted; if (muted) setEngine(0, false); return muted; },
    get muted() { return muted; },
    setEngine,
    play(event) {
      switch (event.type) {
        case 'countBeep': tone(440, 0.12, 'square', 0.07); break;
        case 'go': tone(880, 0.3, 'square', 0.09); tone(1175, 0.35, 'square', 0.06, null, 0.05); break;
        case 'jumpStart': tone(196, 0.35, 'sawtooth', 0.12, 98); noise(0.4, 0.12, 0, 500); break;
        case 'lap': [523, 659].forEach((f, i) => tone(f, 0.14, 'triangle', 0.1, null, i * 0.09)); break;
        case 'finalLap': [659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'triangle', 0.11, null, i * 0.1)); break;
        case 'sector': tone(740, 0.07, 'sine', 0.05); break;
        case 'cleanSector': tone(988, 0.1, 'sine', 0.06); tone(1319, 0.12, 'sine', 0.05, null, 0.06); break;
        case 'overtake': tone(587, 0.1, 'triangle', 0.08, 880); break;
        case 'scrape': noise(0.22, 0.2, 0, 1400); tone(160, 0.25, 'sawtooth', 0.1, 80); break;
        case 'contact': noise(0.15, 0.16, 0, 700); break;
        case 'spin': noise(0.5, 0.16, 0, 600); tone(330, 0.45, 'sawtooth', 0.09, 110); break;
        case 'offTrack': noise(0.2, 0.1, 0, 350); break;
        case 'wrongWay': tone(220, 0.16, 'square', 0.08); tone(220, 0.16, 'square', 0.08, null, 0.2); break;
        case 'dustEnter': noise(0.6, 0.08, 0, 300); break;
        case 'dustClean': tone(1047, 0.12, 'sine', 0.07); break;
        case 'goatWarn': tone(880, 0.1, 'square', 0.06); tone(880, 0.1, 'square', 0.06, null, 0.15); break;
        case 'goatNear': tone(700, 0.18, 'sawtooth', 0.07, 500); tone(1047, 0.12, 'sine', 0.07, null, 0.12); break;
        case 'goatHit': tone(600, 0.25, 'sawtooth', 0.1, 300); noise(0.2, 0.14, 0, 800); break;
        case 'finish': [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.2, 'triangle', 0.11, null, i * 0.12)); break;
        case 'raceDone': [392, 523, 659, 784, 1047, 784].forEach((f, i) => tone(f, 0.22, 'triangle', 0.1, null, i * 0.13)); break;
        default: break;
      }
    },
  };
}
