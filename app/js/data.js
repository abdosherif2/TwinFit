/* =====================================================================
   TwinFit - data.js
   Catalogue, size charts, ideal-ease rules and synthetic training data.
   All datasets are SYNTHETIC and ILLUSTRATIVE (same convention as the
   course: "Illustrative scenarios, not real client data" - CM & Testing
   Metrics lecture, slide 44).
   ===================================================================== */
'use strict';

/* Seeded random generator (mulberry32) so every run is reproducible -
   a configuration-management requirement: same baseline, same results. */
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(rng) { // Box-Muller
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

const SIZES = ['XS', 'S', 'M', 'L', 'XL'];

/* Ideal ease (garment measure minus body measure, in cm) per style & region.
   Below the range = tight, above = loose. Stretch fabric widens the tight
   tolerance (stretch * 8 cm). */
const EASE_RULES = {
  tee:     { chest: [4, 12] },
  polo:    { chest: [6, 12] },
  shirt:   { chest: [8, 14], waist: [6, 16] },
  sweater: { chest: [2, 10] },
  hoodie:  { chest: [10, 20] },
  blazer:  { chest: [8, 14], waist: [6, 14] },
  jacket:  { chest: [10, 18] },
  coat:    { chest: [14, 24] },
  jeans:   { waist: [0, 4], hips: [0, 6] },
  chinos:  { waist: [1, 5], hips: [4, 10] },
  skirt:   { waist: [0, 4], hips: [4, 14] },
  dress:   { chest: [4, 10], waist: [2, 8], hips: [4, 12] }
};

/* layer: top | bottom | dress | outer ; sleeve: short | long ; len: drawing length */
const CATALOG = [
  { id: 'G01', name: 'Classic Cotton Tee', style: 'tee', layer: 'top', sleeve: 'short', len: 'hip', price: 19, stretch: 0.15, co2: 4.2,
    colors: ['#f4f1ea', '#1f2937', '#c2553a'], chart: { chest: [88, 94, 100, 108, 116] } },
  { id: 'G02', name: 'Piqué Polo', style: 'polo', layer: 'top', sleeve: 'short', len: 'hip', price: 35, stretch: 0.1, co2: 5.1,
    colors: ['#1e3a5f', '#ffffff', '#2f6b4f'], chart: { chest: [92, 98, 104, 112, 120] } },
  { id: 'G03', name: 'Oxford Shirt', style: 'shirt', layer: 'top', sleeve: 'long', len: 'hip', price: 45, stretch: 0.02, co2: 6.0,
    colors: ['#dfe9f5', '#ffffff', '#f3d9d4'], chart: { chest: [92, 98, 104, 112, 120], waist: [84, 90, 96, 104, 112] } },
  { id: 'G04', name: 'Merino Crew Sweater', style: 'sweater', layer: 'top', sleeve: 'long', len: 'hip', price: 59, stretch: 0.25, co2: 9.8,
    colors: ['#6b4f3a', '#9aa5a0', '#2b2b2b'], chart: { chest: [90, 96, 102, 110, 118] } },
  { id: 'G05', name: 'Fleece Hoodie', style: 'hoodie', layer: 'top', sleeve: 'long', len: 'hip', price: 49, stretch: 0.2, co2: 8.4,
    colors: ['#8a8f98', '#3b4a6b', '#d9c7a7'], chart: { chest: [98, 104, 110, 118, 126] } },
  { id: 'G06', name: 'Tailored Blazer', style: 'blazer', layer: 'outer', sleeve: 'long', len: 'hip', price: 129, stretch: 0.03, co2: 15.5,
    colors: ['#1c2541', '#4a4e4d', '#a68a64'], chart: { chest: [92, 98, 104, 112, 120], waist: [82, 88, 94, 102, 110] } },
  { id: 'G07', name: 'Denim Jacket', style: 'jacket', layer: 'outer', sleeve: 'long', len: 'waist', price: 89, stretch: 0.05, co2: 18.0,
    colors: ['#4a6fa5', '#2d3e5e', '#b8c4d6'], chart: { chest: [96, 102, 108, 116, 124] } },
  { id: 'G08', name: 'Wool Trench Coat', style: 'coat', layer: 'outer', sleeve: 'long', len: 'knee', price: 159, stretch: 0.02, co2: 27.0,
    colors: ['#b59a6d', '#2f2f2f', '#5b6b4a'], chart: { chest: [100, 106, 112, 120, 128] } },
  { id: 'G09', name: 'Slim Stretch Jeans', style: 'jeans', layer: 'bottom', len: 'ankle', price: 69, stretch: 0.18, co2: 23.0, inseam: 81,
    colors: ['#3a5a8c', '#1f2a3a', '#7d93b2'], chart: { waist: [70, 76, 82, 88, 96], hips: [90, 96, 102, 108, 116] } },
  { id: 'G10', name: 'Cotton Chinos', style: 'chinos', layer: 'bottom', len: 'ankle', price: 55, stretch: 0.05, co2: 14.0, inseam: 80,
    colors: ['#c8b28a', '#3f4a3c', '#1f2937'], chart: { waist: [72, 78, 84, 90, 98], hips: [94, 100, 106, 112, 120] } },
  { id: 'G11', name: 'Pleated Midi Skirt', style: 'skirt', for: 'women', layer: 'bottom', len: 'midi', price: 49, stretch: 0.1, co2: 9.0,
    colors: ['#7a2e3a', '#d8c3a5', '#26413c'], chart: { waist: [64, 70, 76, 82, 90], hips: [96, 102, 108, 114, 122] } },
  { id: 'G12', name: 'Wrap Dress', style: 'dress', for: 'women', layer: 'dress', sleeve: 'short', len: 'midi', price: 79, stretch: 0.12, co2: 12.5,
    colors: ['#2f5d50', '#a23e48', '#e7c873'], chart: { chest: [86, 92, 98, 106, 114], waist: [70, 76, 82, 90, 98], hips: [94, 100, 106, 114, 122] } }
];

/* "Complete the look" compatibility graph (undirected adjacency list).
   Used with Breadth-First Search (Graphs lecture). */
const OUTFIT_EDGES = [
  ['G01', 'G09'], ['G01', 'G10'], ['G01', 'G07'], ['G01', 'G11'],
  ['G02', 'G10'], ['G02', 'G09'], ['G02', 'G06'],
  ['G03', 'G10'], ['G03', 'G06'], ['G03', 'G09'], ['G03', 'G08'],
  ['G04', 'G09'], ['G04', 'G11'], ['G04', 'G08'],
  ['G05', 'G09'], ['G05', 'G07'],
  ['G06', 'G10'], ['G12', 'G07'], ['G12', 'G08'], ['G11', 'G07']
];

/* ---------- Synthetic body-measurement dataset (Linear Regression) ----------
   400 people; features: height (cm), weight (kg), sex (0 = female, 1 = male).
   Targets: chest, waist, hips, shoulder (cm). */
function generateBodyDataset(n = 400, seed = 2026) {
  const rng = makeRng(seed);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const sex = rng() < 0.5 ? 0 : 1;
    const h = sex ? 177 + 7 * gauss(rng) : 164 + 6.5 * gauss(rng);
    const bmi = 18.5 + Math.abs(5.5 + 3.2 * gauss(rng));
    const w = bmi * (h / 100) * (h / 100);
    rows.push({
      height: +h.toFixed(1), weight: +w.toFixed(1), sex,
      chest: +(30 + 0.55 * w + 0.15 * h + 2 * sex + 3 * gauss(rng)).toFixed(1),
      waist: +(10 + 0.85 * w + 0.05 * h - 2 * sex + 4 * gauss(rng)).toFixed(1),
      hips: +(40 + 0.65 * w + 0.12 * h - 10 * sex + 3 * gauss(rng)).toFixed(1),
      shoulder: +(20 + 0.08 * w + 0.08 * h + 4 * sex + 1.2 * gauss(rng)).toFixed(1)
    });
  }
  return rows;
}

/* ---------- Synthetic order/return history (Naive Bayes) ----------
   Each past order: tight gap, loose gap (cm outside the ideal range) and
   fabric stretch -> was the item returned (1) or kept (0)?             */
function generateReturnsDataset(n = 800, seed = 35) {
  const rng = makeRng(seed);
  const rows = [];
  for (let i = 0; i < n; i++) {
    const stretch = [0.02, 0.05, 0.1, 0.15, 0.2, 0.25][Math.floor(rng() * 6)];
    const r = rng();
    let tight = 0, loose = 0;
    if (r < 0.45) { /* in range */ }
    else if (r < 0.72) tight = Math.abs(gauss(rng)) * 5;
    else loose = Math.abs(gauss(rng)) * 7;
    const effTight = Math.max(0, tight - stretch * 8);
    const z = -2.2 + 0.75 * effTight + 0.38 * loose; // logistic risk
    const p = 1 / (1 + Math.exp(-z));
    rows.push({ tight: +tight.toFixed(2), loose: +loose.toFixed(2), stretch, returned: rng() < p ? 1 : 0 });
  }
  return rows;
}

/* Release candidates for the "Test a change on the twin" experiment.
   Hidden effects are what really happens in production. */
const RELEASES = [
  { version: 'v3.2.0', title: 'One-click checkout', type: 'feature',
    effect: { conv: +0.04, latency: 15, error: 0.000, peakOnlyLatency: 0 } },
  { version: 'v3.2.1', title: 'New payment SDK (gateway A)', type: 'change',
    effect: { conv: 0, latency: 40, error: 0.16, peakOnlyLatency: 0 } },
  { version: 'v3.3.0', title: 'AI size recommender widget', type: 'feature',
    effect: { conv: +0.03, latency: 60, error: 0.002, peakOnlyLatency: 1400 } },
  { version: 'v3.3.1', title: 'Image CDN + WebP (Green SE)', type: 'refactor',
    effect: { conv: +0.01, latency: -70, error: 0.000, peakOnlyLatency: 0 } }
];

const DEFAULT_PROFILE = {
  female: { sex: 0, height: 165, weight: 60, chest: 88, waist: 70, hips: 98, shoulder: 38, skin: '#e8b996', hair: '#3b2a20' },
  male:   { sex: 1, height: 178, weight: 77, chest: 100, waist: 84, hips: 100, shoulder: 45, skin: '#c99772', hair: '#1f1a17' }
};

/* Valid input ranges - designed with equivalence partitioning and
   boundary-value analysis (Software Testing lecture). */
const INPUT_RANGES = {
  height: [140, 210], weight: [35, 180], chest: [60, 160],
  waist: [50, 160], hips: [70, 170], shoulder: [30, 60]
};
