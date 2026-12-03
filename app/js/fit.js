/* =====================================================================
   TwinFit - fit.js
   The CUSTOMER BODY TWIN: fit engine + parametric SVG avatar.
   - evaluateFit(): compares garment measurements with the body twin,
     region by region (ease = garment - body), and labels the fit.
   - recommendSize(): scores every size and adds the Naive Bayes
     return-risk prediction.
   - renderAvatar(): draws the twin and the garments, scaled by the
     real measurements, with an optional fit heat-map.
   ===================================================================== */
'use strict';

const Fit = {};
/* Is a piece shown to this fit? Dresses and skirts carry for: 'women'; all = the shopper asked for every style (DEF-07). */
Fit.forFit = (g, sex, all = false) => all || !g.for || g.for === (sex ? 'men' : 'women');
const FIT_COLORS = { 'Too tight': '#e5484d', 'Snug': '#f08c2a', 'Good fit': '#1f9d63', 'Relaxed': '#2f8fce', 'Too loose': '#6d5ce8' };

Fit.evaluate = function (profile, g, sizeIdx) {
  const rules = EASE_RULES[g.style];
  const tol = g.stretch * 8; // stretch fabric forgives some tightness
  const regions = [];
  for (const region of Object.keys(rules)) {
    const [lo, hi] = rules[region];
    const body = profile[region];
    const gm = g.chart[region][sizeIdx];
    const ease = +(gm - body).toFixed(1);
    let label;
    if (ease < lo - tol - 2) label = 'Too tight';
    else if (ease < lo) label = 'Snug';
    else if (ease <= hi) label = 'Good fit';
    else if (ease <= hi + 6) label = 'Relaxed';
    else label = 'Too loose';
    let penalty = 0;
    if (ease < lo) penalty = Math.min(lo - ease, tol) * 3 + Math.max(0, lo - ease - tol) * 20;
    else if (ease > hi) penalty = (ease - hi) * 6;
    const score = Math.max(0, Math.round(100 - penalty));
    regions.push({ region, body, garment: gm, ease, lo, hi, label, score, color: FIT_COLORS[label] });
  }
  const minS = Math.min(...regions.map(r => r.score));
  const meanS = regions.reduce((a, r) => a + r.score, 0) / regions.length;
  const tight = Math.max(0, ...regions.map(r => Math.max(0, r.lo - r.ease)));
  const loose = Math.max(0, ...regions.map(r => Math.max(0, r.ease - r.hi)));
  let lengthNote = '';
  if (g.inseam) {
    const idealInseam = profile.height * 0.45;
    const d = g.inseam - idealInseam;
    if (d > 4) lengthNote = `Leg length ~${Math.round(d)} cm long for you - consider hemming.`;
    else if (d < -4) lengthNote = `Leg length ~${Math.round(-d)} cm short for you - cropped look.`;
    else lengthNote = 'Leg length suits your height.';
  }
  return { size: SIZES[sizeIdx], sizeIdx, regions, score: Math.round(0.6 * minS + 0.4 * meanS), tight, loose, lengthNote };
};

Fit.recommend = function (profile, g, models) {
  const all = SIZES.map((_, i) => {
    const ev = Fit.evaluate(profile, g, i);
    ev.returnRisk = models ? models.nb.predictProba([ev.tight, ev.loose, g.stretch])[1] : null;
    return ev;
  });
  let best = all[0];
  for (const ev of all) {
    if (ev.score > best.score || (ev.score === best.score && (ev.returnRisk ?? 0) < (best.returnRisk ?? 0))) best = ev;
  }
  return { best, all };
};

/* ---------------- geometry helpers ---------------- */
function shade(hex, amt) { // amt < 0 darker, > 0 lighter
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = c => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}
/* Smooth closed path through points (Catmull-Rom -> cubic Bezier). */
function smoothClosed(pts, tension = 0.5) {
  const n = pts.length;
  let d = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const t = tension / 3;
    const c1 = [p1[0] + (p2[0] - p0[0]) * t, p1[1] + (p2[1] - p0[1]) * t];
    const c2 = [p2[0] - (p3[0] - p1[0]) * t, p2[1] - (p3[1] - p1[1]) * t];
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return d + 'Z';
}
function mirror(leftPts) { // left side top->bottom  =>  full closed outline
  return [...leftPts, ...leftPts.slice().reverse().map(([x, y]) => [-x, y])];
}

/* Body geometry from the twin's measurements. */
Fit.geometry = function (p) {
  const figH = 3.0 * p.height, top = 592 - figH;
  const Y = f => top + f * figH;
  const W = c => c * 0.517; // circumference (cm) -> half-width (px)
  const bulk = Math.sqrt(p.weight / 65);
  return {
    Y, figH, top,
    neck: 15 * Math.sqrt(p.chest / 92), shoulder: p.shoulder * 1.5,
    chest: W(p.chest), waist: W(p.waist), hips: W(p.hips),
    upperArm: 23 * bulk, foreArm: 18 * bulk, sex: p.sex
  };
};

/* The avatar itself (body + clothes) is drawn by js/avatar.js -> Fit.renderAvatar. */

/* Validation by equivalence partitioning: each field has one valid class
   [min,max] and two invalid classes (< min, > max). */
Fit.validateProfile = function (p) {
  const errors = {};
  for (const [k, [lo, hi]] of Object.entries(INPUT_RANGES)) {
    const v = Number(p[k]);
    if (p[k] === '' || p[k] === null || Number.isNaN(v)) errors[k] = 'Required number';
    else if (v < lo) errors[k] = `Must be ≥ ${lo}`;
    else if (v > hi) errors[k] = `Must be ≤ ${hi}`;
  }
  return errors;
};

/* =====================================================================
   Outfit rules for the fitting room. Pieces are kept in the order they
   were put on. Nothing is removed automatically: a clash is shown to the
   shopper, who decides which piece to take off.
     allowed : top + bottom, top + outerwear, dress + outerwear,
               top + bottom + outerwear
     clash   : two pieces on the same layer (2 tops, 2 bottoms, 2 jackets,
               2 dresses), or a dress with a top or with a bottom
   ===================================================================== */
const Outfit = {};
Outfit.clash = (a, b) => a.layer === b.layer ||
  (a.layer === 'dress' && (b.layer === 'top' || b.layer === 'bottom')) ||
  (b.layer === 'dress' && (a.layer === 'top' || a.layer === 'bottom'));
/* list: [{ id, sizeIdx, color }]; catalog lookup g(id) -> garment */
Outfit.add = function (list, item) {
  const i = list.findIndex(x => x.id === item.id);
  if (i >= 0) { const out = list.slice(); out[i] = item; return out; } // same piece: new size / colour
  return [...list, item];
};
Outfit.remove = (list, id) => list.filter(x => x.id !== id);
Outfit.conflicts = function (list, g) {
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++)
    if (Outfit.clash(g(list[i].id), g(list[j].id))) out.push([list[i], list[j]]);
  return out;
};
/* Map for the renderer: { top, bottom, 'top#2', ... } in wearing order. */
Outfit.toLayers = function (list, g, extra = x => x) {
  const o = {}, n = {};
  for (const it of list) {
    const L = g(it.id).layer; n[L] = (n[L] || 0) + 1;
    o[n[L] === 1 ? L : `${L}#${n[L]}`] = extra(it);
  }
  return o;
};
