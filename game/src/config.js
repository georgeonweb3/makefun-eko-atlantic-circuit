// Eko Atlantic Circuit: Harmattan Grand Prix — every tuning number,
// car, track and driver in one place. World units are metres; the
// simulation runs at a fixed 60 steps a second whatever the display does.

export const VIEW = { width: 1280, height: 720 };
export const STEP = 1 / 60;
export const RACE_LAPS = 3;
export const FIELD_SIZE = 8; // you + 7 named rivals
export const RACE_CLOCK_LIMIT_S = 360; // finish inside 6:00 or DNF
export const COUNTDOWN_S = 3.6; // 3-2-1-GO, lights out at 3.0

// The three cars play differently, not just look differently:
// the saloon is balanced, the keke is light and drifts, the truck
// is heavy, grippy and shrugs off contact. Silhouettes differ too.
export const CARS = [
  {
    id: 'saloon', name: '504 Saloon', blurb: 'Balanced. Forgiving brakes, honest grip.',
    topSpeed: 62, accel: 17.5, brake: 26, grip: 0.88, driftGrip: 0.52,
    turnRate: 2.35, mass: 1.0, length: 4.7, width: 1.95,
    color: '#e8b13c', trim: '#7a4d12', shape: 'saloon',
  },
  {
    id: 'keke', name: 'Keke Sprinter', blurb: 'Featherweight. Drifts if you look at it.',
    topSpeed: 56, accel: 20.5, brake: 24, grip: 0.82, driftGrip: 0.4,
    turnRate: 2.85, mass: 0.62, length: 3.6, width: 1.7,
    color: '#2fb3a3', trim: '#0f5a50', shape: 'keke',
  },
  {
    id: 'hilux', name: 'Hilux Dune Truck', blurb: 'Heavy and planted. Wins the shoving.',
    topSpeed: 64, accel: 15.5, brake: 23, grip: 0.93, driftGrip: 0.62,
    turnRate: 1.95, mass: 1.55, length: 5.3, width: 2.1,
    color: '#c94f38', trim: '#5e2015', shape: 'truck',
  },
];

// Seven rivals, each with a driving character: pace sets their target
// speed, nerve sets how late they brake and how hard they defend.
export const RIVALS = [
  { name: "Sola 'Suya' Bello", short: 'BEL', car: 0, color: '#4a90d9', pace: 0.995, nerve: 0.8 },
  { name: 'Adaeze Okafor', short: 'OKA', car: 1, color: '#e8e8e8', pace: 0.99, nerve: 0.7 },
  { name: 'Tunde Bakare', short: 'BAK', car: 2, color: '#7bc47f', pace: 0.985, nerve: 0.9 },
  { name: 'Funke Adeyemi', short: 'ADE', car: 0, color: '#9b7bd4', pace: 0.978, nerve: 0.6 },
  { name: 'Ibrahim Musa', short: 'MUS', car: 2, color: '#f28c38', pace: 0.972, nerve: 0.75 },
  { name: 'Chiamaka Nwosu', short: 'NWO', car: 1, color: '#e5534b', pace: 0.965, nerve: 0.65 },
  { name: 'Yusuf Abdullahi', short: 'ABD', car: 0, color: '#5fd4c4', pace: 0.958, nerve: 0.55 },
];

export const PLAYER_NAME = 'You · Tayo';
export const PLAYER_SHORT = 'TAY';

// Track centre-lines as control points (metres, x east, y south).
// Each shape is meant to be remembered from one screenshot: the
// Atlantic Wall traces the Eko shoreline curve, Lekki is a knot of
// hairpins, Marina is two long sweepers under the bridge.
export const TRACKS = [
  {
    id: 'atlantic', name: 'Atlantic Wall GP', place: 'Eko Atlantic shoreline, Lagos',
    width: 26, night: false, water: true,
    points: [
      [0, 0], [150, -8], [300, -25], [420, -70], [485, -150], [470, -235],
      [390, -285], [300, -262], [238, -205], [262, -138], [182, -92],
      [105, -60], [40, -28], [-20, -30], [-62, -5], [-38, 18],
    ],
  },
  {
    id: 'lekki', name: 'Lekki Hairpin', place: 'Lekki toll-gate infield, Lagos',
    width: 24, night: false, water: false,
    points: [
      [90, 4], [150, -20], [160, -64], [118, -92], [66, -84],
      [40, -48], [58, -8], [110, 12], [176, 6], [216, -30], [206, -80],
      [152, -106], [96, -98], [70, -140], [96, -182], [156, -190],
      [210, -162], [224, -110], [196, -64], [140, -44], [84, -52],
      [40, -28], [10, -10], [0, 0],
    ],
  },
  {
    id: 'marina', name: 'Marina Night Sprint', place: 'Marina bridge loop, Lagos Island',
    width: 27, night: true, water: true,
    points: [
      [150, -4], [280, -16], [380, -52], [430, -110], [408, -168],
      [330, -196], [244, -182], [196, -132], [214, -76], [288, -52],
      [376, -66], [448, -112], [470, -178], [424, -238], [330, -264],
      [226, -248], [150, -196], [136, -128], [76, -78], [24, -38], [4, -14], [0, 0],
    ],
  },
];

// Race tuning shared by every car; per-car numbers live in CARS above.
export const TUNE = {
  drag: 0.0038, // quadratic air drag, tuned so topSpeed is the balance point
  rollDrag: 0.35, // rolling resistance, m/s^2
  reverseTop: 9,
  steerRamp: 7.5, // how fast steering reaches full lock, 1/s
  offTrackDrag: 2.6, // extra decel on runoff, m/s^2
  kerbDrag: 0.9,
  wallRestitution: 0.25,
  spinImpact: 16, // closing speed that spins the car, m/s
  spinTime: 0.85,
  tyreWearPerLap: 0.05, // grip lost by the final lap, clean driving
  tyreWearHit: 0.012, // extra wear per wall scrape / off-track second
  slipstreamRange: 16, // metres behind a rival
  slipstreamDragCut: 0.55,
  nitroTopBoost: 1.17,
  nitroAccelBoost: 1.6,
  nitroDrain: 26, // per second held
  nitroCleanSector: 14,
  nitroOvertake: 9,
  nitroSlipstream: 4, // per second in the tow
  nitroDrift: 3, // per second of clean held drift
  nitroDustWall: 22, // clean pass through the Harmattan Wall
  rubberBand: 0.07, // AI pace swing by gap to the player, ±7%
  lapPaceGain: 0.015, // rivals find 1.5% a lap
  goatNearNitro: 16, // clean near-miss on a Lap-3 goat
  goatHitSlow: 0.45, // speed kept after clipping a goat
};

export const DIFFICULTIES = [
  { id: 'easy', name: 'Easy', pace: 0.90, blurb: 'Rivals lift off early. Learn the corners.' },
  { id: 'normal', name: 'Normal', pace: 0.97, blurb: 'A fair fight to the last sector.' },
  { id: 'hard', name: 'Hard', pace: 1.02, blurb: 'Late brakers. No gifts.' },
];

export const COLORS = {
  day: {
    grass: '#3e7d46', grassDark: '#356b3c', sand: '#d9c08a', water: '#2e7fa8',
    asphalt: '#3c4048', asphaltEdge: '#2c2f36', line: '#e8e8e8',
    kerbA: '#d93b3b', kerbB: '#f2f2f2', runoff: '#8a7a5c',
    panel: 'rgba(12,16,24,0.88)', panelEdge: '#f4d35e', text: '#ffffff',
    dim: '#b8c4d8', accent: '#f4d35e', good: '#2ed573', bad: '#ff5a5a',
    dust: 'rgba(217,180,120,0.20)',
  },
  night: {
    grass: '#1d3325', grassDark: '#16281c', sand: '#6e5f43', water: '#14425e',
    asphalt: '#2a2d34', asphaltEdge: '#1c1e24', line: '#cfd6e4',
    kerbA: '#b03030', kerbB: '#d8d8d8', runoff: '#4c4232',
    panel: 'rgba(8,10,18,0.90)', panelEdge: '#7fd4ff', text: '#ffffff',
    dim: '#9fb2cc', accent: '#7fd4ff', good: '#2ed573', bad: '#ff5a5a',
    dust: 'rgba(160,140,100,0.16)',
  },
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
export const BEST_KEY = 'eko-atlantic-gp.best';
