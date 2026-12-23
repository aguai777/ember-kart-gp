// track.js — circuit definitions and the spline geometry every other
// system measures progress against. A track is a closed Catmull-Rom loop
// through control points; we bake it into evenly spaced samples, each with
// a tangent, a normal and a curvature estimate for AI braking.
'use strict';
window.EK = window.EK || {};

EK.TRACKS = [
  {
    id: 'sunset-bay',
    name: 'Sunset Bay Circuit',
    tagline: 'Seaside sweepers and one brave shortcut over the sand.',
    laps: 5,
    width: 168,
    palette: {
      grass: '#6db457', grassDark: '#5da34a', sand: '#ecd9a0', water: '#3d8fd1',
      waterDeep: '#2f74b3', road: '#4a4f5e', roadEdge: '#f4f1e6',
      kerbA: '#e2452f', kerbB: '#f7f3e8', tree: '#2e7d46', treeDark: '#22633a',
      sky: '#ffd9a0'
    },
    // Control loop, world units. Start/finish sits on the first point,
    // heading east along the bay straight.
    points: [
      [0, 0], [520, -40], [980, 60], [1240, 330], [1180, 640],
      [880, 760], [760, 1050], [900, 1360], [560, 1560], [140, 1480],
      [-160, 1180], [-120, 820], [-380, 560], [-340, 240]
    ],
    // Dirt shortcut: cuts the hairpin between samples near these anchors.
    shortcut: { from: [760, 1050], to: [140, 1480], width: 120 },
    itemRows: [0.16, 0.44, 0.72],
    boostPads: [0.30, 0.58, 0.88],
    scenery: 'bay'
  },
  {
    id: 'pine-ridge',
    name: 'Pine Ridge Run',
    tagline: 'Forest switchbacks. Drift early, boost late.',
    laps: 5,
    width: 156,
    palette: {
      grass: '#4e9a52', grassDark: '#41854a', sand: '#d9c48f', water: '#4aa3a2',
      waterDeep: '#37807f', road: '#454a55', roadEdge: '#eef0e4',
      kerbA: '#2f9e63', kerbB: '#f7f3e8', tree: '#1f6b3c', treeDark: '#17522e',
      sky: '#cfe8c9'
    },
    points: [
      [0, 0], [460, 120], [700, -160], [1080, -60], [1160, 320],
      [840, 520], [980, 900], [640, 1120], [660, 1460], [260, 1560],
      [-60, 1280], [-320, 1420], [-520, 1080], [-260, 760],
      [-520, 420], [-360, 120]
    ],
    shortcut: { from: [840, 520], to: [640, 1120], width: 110 },
    itemRows: [0.14, 0.40, 0.66, 0.90],
    boostPads: [0.26, 0.54, 0.80],
    scenery: 'forest'
  },
  {
    id: 'neon-docks',
    name: 'Neon Docks GP',
    tagline: 'Night freight yard: tight corners, glowing boost lanes.',
    laps: 5,
    width: 160,
    palette: {
      grass: '#2c3550', grassDark: '#252d45', sand: '#3d4666', water: '#173a5e',
      waterDeep: '#102c4a', road: '#333a4d', roadEdge: '#ffd166',
      kerbA: '#ff5d8f', kerbB: '#e8ecff', tree: '#1d5c4d', treeDark: '#154539',
      sky: '#1b2340'
    },
    points: [
      [0, 0], [560, 0], [900, 180], [860, 520], [1120, 760],
      [900, 1080], [520, 980], [380, 1280], [40, 1400], [-300, 1120],
      [-140, 780], [-460, 520], [-420, 180]
    ],
    shortcut: { from: [520, 980], to: [40, 1400], width: 116 },
    itemRows: [0.18, 0.48, 0.78],
    boostPads: [0.08, 0.36, 0.64, 0.92],
    scenery: 'docks'
  }
];

// Deterministic RNG so scenery, item rolls in shot mode and AI wobble are
// reproducible from a seed (mulberry32).
EK.mulberry32 = function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)
  ];
}

// Bake a track definition into samples ~14 world units apart.
EK.buildTrack = function buildTrack(def) {
  const pts = def.points;
  const n = pts.length;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i];
    const p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(8, Math.round(segLen / 14));
    for (let s = 0; s < steps; s++) raw.push(catmullRom(p0, p1, p2, p3, s / steps));
  }
  const samples = raw.map((p, i) => {
    const prev = raw[(i - 1 + raw.length) % raw.length];
    const next = raw[(i + 1) % raw.length];
    let tx = next[0] - prev[0], ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    tx /= len; ty /= len;
    return { x: p[0], y: p[1], tx, ty, nx: -ty, ny: tx, curve: 0, dist: 0 };
  });
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[i], b = samples[(i + 1) % samples.length];
    a.dist = total;
    total += Math.hypot(b.x - a.x, b.y - a.y);
    const ahead = samples[(i + 10) % samples.length];
    a.curve = Math.abs(Math.atan2(
      a.tx * ahead.ty - a.ty * ahead.tx,
      a.tx * ahead.tx + a.ty * ahead.ty));
  }
  // World bounds with margin for scenery.
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const s of samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  const margin = 620;
  return {
    def, samples, length: total,
    bounds: { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin },
    sampleAt(frac) {
      const idx = ((Math.floor(frac * samples.length) % samples.length) + samples.length) % samples.length;
      return { sample: samples[idx], index: idx };
    }
  };
};

// Nearest sample to (x, y), searching a window around a hint index first
// (karts move continuously), falling back to a full scan when lost.
EK.nearestSample = function nearestSample(track, x, y, hint) {
  const samples = track.samples, n = samples.length;
  let best = -1, bestD = Infinity;
  const scan = (from, to) => {
    for (let k = from; k <= to; k++) {
      const i = ((k % n) + n) % n;
      const dx = samples[i].x - x, dy = samples[i].y - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
  };
  if (typeof hint === 'number' && hint >= 0) scan(hint - 40, hint + 60);
  if (bestD > 420 * 420) { bestD = Infinity; scan(0, n - 1); }
  const s = samples[best];
  const lateral = (x - s.x) * s.nx + (y - s.y) * s.ny;
  return { index: best, sample: s, lateral, distance: Math.sqrt(bestD) };
};

// Is a point on the dirt shortcut ribbon? Distance to the segment.
EK.onShortcut = function onShortcut(track, x, y) {
  const sc = track.def.shortcut;
  if (!sc) return false;
  const [ax, ay] = sc.from, [bx, by] = sc.to;
  const abx = bx - ax, aby = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / (abx * abx + aby * aby)));
  const px = ax + abx * t, py = ay + aby * t;
  return Math.hypot(x - px, y - py) < sc.width / 2;
};
