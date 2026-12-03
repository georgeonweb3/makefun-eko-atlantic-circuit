// Track geometry: a closed Catmull-Rom centre-line sampled every few
// metres, with tangents, curvature and a racing line baked in. The
// world asks this module three questions — where am I on the lap,
// how far off the road am I, and how fast dare I go — and gets
// numbers back. No drawing, no game rules.

const SAMPLE_STEP = 4; // metres between centre-line samples

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

export function buildTrack(def) {
  const pts = def.points.map(([x, y]) => ({ x, y }));
  const n = pts.length;
  // Dense spline pass, then resample evenly by arc length.
  const dense = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i + n - 1) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const segLen = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    const steps = Math.max(4, Math.round(segLen / 2));
    for (let s = 0; s < steps; s += 1) dense.push(catmull(p0, p1, p2, p3, s / steps));
  }
  const samples = [];
  let acc = 0;
  let prev = dense[dense.length - 1];
  for (const p of dense) {
    acc += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
    if (samples.length === 0 || acc >= SAMPLE_STEP) {
      samples.push({ x: p.x, y: p.y, s: 0, tx: 0, ty: 0, nx: 0, ny: 0, curve: 0, lineOff: 0, lineSpeed: 0 });
      acc = 0;
    }
  }
  const m = samples.length;
  let length = 0;
  for (let i = 0; i < m; i += 1) {
    const a = samples[i];
    const b = samples[(i + 1) % m];
    a.s = length;
    length += Math.hypot(b.x - a.x, b.y - a.y);
  }
  for (let i = 0; i < m; i += 1) {
    const a = samples[(i + m - 1) % m];
    const b = samples[i];
    const c = samples[(i + 1) % m];
    let tx = c.x - a.x;
    let ty = c.y - a.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl; ty /= tl;
    b.tx = tx; b.ty = ty;
    b.nx = -ty; b.ny = tx; // left-hand normal
    // Signed curvature from the turn between the two half-segments.
    const v1x = b.x - a.x; const v1y = b.y - a.y;
    const v2x = c.x - b.x; const v2y = c.y - b.y;
    const cross = v1x * v2y - v1y * v2x;
    const dot = v1x * v2x + v1y * v2y;
    const ang = Math.atan2(cross, dot);
    const seg = (Math.hypot(v1x, v1y) + Math.hypot(v2x, v2y)) / 2 || 1;
    b.curve = ang / seg; // rad per metre; + turns left
  }
  // Racing line: hug the inside where curvature peaks, swing wide on
  // entry and exit. Smoothed so the AI drives a line, not a zigzag.
  const half = def.width / 2;
  const rawOff = samples.map((s) => {
    const inside = Math.max(-1, Math.min(1, s.curve * 55));
    return inside * (half - 3.2);
  });
  for (let i = 0; i < m; i += 1) {
    let sum = 0;
    for (let k = -6; k <= 6; k += 1) sum += rawOff[(i + k + m) % m];
    samples[i].lineOff = sum / 13;
  }
  // Corner speed from curvature: v = sqrt(latAccel / |curve|), capped
  // by the fastest car. Braking zones fall out of this in the AI.
  const LAT = 13.5; // m/s^2 of lateral grip a good line can hold
  for (const s of samples) {
    const c = Math.abs(s.curve);
    s.lineSpeed = c < 0.0015 ? 70 : Math.min(70, Math.sqrt(LAT / c));
  }
  // Smooth the speed profile backwards so braking starts early enough.
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = m - 1; i >= 0; i -= 1) {
      const next = samples[(i + 1) % m];
      const reach = Math.sqrt(next.lineSpeed * next.lineSpeed + 2 * 16 * SAMPLE_STEP);
      if (samples[i].lineSpeed > reach) samples[i].lineSpeed = reach;
    }
  }

  return {
    def, samples, length, halfWidth: half,
    sectorAt: [0, length / 3, (2 * length) / 3],
    // The Harmattan Wall sits on the longest straight: the sample run
    // with the highest line speed, found once here.
    dustWall: findDustWall(samples, length),
    bounds: boundsOf(samples),
  };
}

function boundsOf(samples) {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const s of samples) {
    if (s.x < minX) minX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.x > maxX) maxX = s.x;
    if (s.y > maxY) maxY = s.y;
  }
  return { minX, minY, maxX, maxY };
}

function findDustWall(samples, length) {
  // Longest run where the racing line allows near-flat-out speed.
  let bestStart = 0;
  let bestLen = 0;
  let runStart = 0;
  let runLen = 0;
  const m = samples.length;
  for (let i = 0; i < m * 2; i += 1) {
    const s = samples[i % m];
    if (s.lineSpeed > 52) {
      if (runLen === 0) runStart = i;
      runLen += 1;
      if (runLen > bestLen) { bestLen = runLen; bestStart = runStart; }
    } else runLen = 0;
  }
  const mid = samples[(bestStart + Math.floor(bestLen / 2)) % m];
  return { s: mid.s, halfSpan: 26, length };
}

// Nearest centre-line sample to (x, y). Cars pass their last index as
// a hint and we search a window first; a full scan is the fallback.
export function nearestOnTrack(track, x, y, hint) {
  const samples = track.samples;
  const m = samples.length;
  let best = -1;
  let bestD2 = Infinity;
  const scan = (from, to) => {
    for (let i = from; i <= to; i += 1) {
      const s = samples[((i % m) + m) % m];
      const dx = x - s.x;
      const dy = y - s.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = ((i % m) + m) % m; }
    }
  };
  if (hint >= 0) scan(hint - 24, hint + 24);
  if (bestD2 > 90 * 90) { best = -1; bestD2 = Infinity; scan(0, m - 1); }
  const s = samples[best];
  const dx = x - s.x;
  const dy = y - s.y;
  const lateral = dx * s.nx + dy * s.ny; // + is left of travel
  const along = dx * s.tx + dy * s.ty;
  return { index: best, s: s.s + along, lateral, sample: s };
}

export function sampleAt(track, s) {
  const m = track.samples.length;
  const wrapped = ((s % track.length) + track.length) % track.length;
  let idx = Math.floor(wrapped / track.length * m);
  // Samples are near-even; walk to the exact bracket.
  for (let guard = 0; guard < m; guard += 1) {
    const cur = track.samples[idx];
    const nxt = track.samples[(idx + 1) % m];
    const nxtS = idx + 1 < m ? nxt.s : track.length;
    if (wrapped >= cur.s && wrapped < nxtS) {
      const span = (nxtS - cur.s) || 1;
      const t = (wrapped - cur.s) / span;
      return {
        x: cur.x + (nxt.x - cur.x) * t,
        y: cur.y + (nxt.y - cur.y) * t,
        tx: cur.tx + (nxt.tx - cur.tx) * t,
        ty: cur.ty + (nxt.ty - cur.ty) * t,
        nx: cur.nx, ny: cur.ny,
        curve: cur.curve, lineOff: cur.lineOff, lineSpeed: cur.lineSpeed,
        index: idx,
      };
    }
    idx = (idx + 1) % m;
  }
  const s0 = track.samples[0];
  return { x: s0.x, y: s0.y, tx: s0.tx, ty: s0.ty, nx: s0.nx, ny: s0.ny, curve: 0, lineOff: 0, lineSpeed: 60, index: 0 };
}

// Grid slot i (0 = pole): two columns behind the start line.
export function gridSlot(track, i) {
  const row = Math.floor(i / 2);
  const col = i % 2 === 0 ? -1 : 1;
  const s = track.length - 14 - row * 11;
  const at = sampleAt(track, s);
  return {
    x: at.x + at.nx * col * (track.halfWidth * 0.45),
    y: at.y + at.ny * col * (track.halfWidth * 0.45),
    heading: Math.atan2(at.ty, at.tx),
    s,
  };
}

// Shortest signed distance from a to b along the lap, in metres.
export function lapDelta(track, fromS, toS) {
  let d = toS - fromS;
  const L = track.length;
  d = ((d % L) + L) % L;
  if (d > L / 2) d -= L;
  return d;
}
