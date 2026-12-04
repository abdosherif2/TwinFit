/* =====================================================================
   TwinFit - scan.js : build the body twin from photos (front, side, back).
   Everything runs in the browser; no photo ever leaves the device.

   Pipeline (one photo):
     1. Segmentation  - estimate the background colour from the photo's
        border, threshold every pixel's colour distance just above the
        background's own noise (capped by Otsu's method), keep the largest connected region (breadth-first search
        over pixels, Graphs lecture) and fill holes.
     2. Measurement   - the person's height in pixels is the ruler:
        cm per pixel = height you typed / silhouette height in pixels.
        Widths are read at fixed fractions of body height (shoulder,
        chest, waist, hips), taking only the run of pixels that contains
        the body's centre line, so arms held away from the body are
        ignored.
     3. Circumference - front width + side depth -> ellipse perimeter
        (Ramanujan). With no side photo, typical depth/width ratios are
        used and the numbers are flagged as lower confidence.
     4. Weight        - if not typed, estimated with a linear regression
        (least squares) from height, chest, waist, hips and body base.
   With MediaPipe (vendor/mediapipe, Google, Apache-2.0, runs on the device)
   step 1 is replaced by a learned person mask, and the measuring heights
   are anchored to detected body landmarks (shoulders, hips) instead of
   fixed fractions of height. If MediaPipe cannot load or finds no person,
   the colour-based method above is used instead.
   The pure functions (masks in, numbers out) are unit-tested headless.
   ===================================================================== */
'use strict';

const BodyScan = {};

/* Height fractions measured from the top of the head (0) to the soles (1). */
BodyScan.LEVELS = {
  shoulder: [0.17, 0.198, 'max'],
  chest:    [0.265, 0.30, 'median'],
  waist:    [0.355, 0.42, 'min'],
  hips:     [0.455, 0.515, 'max']
};
/* With landmarks: fractions of the shoulder-to-hip-joint distance d,
   measured from the shoulder joints (MediaPipe landmarks 11/12 and 23/24). */
BodyScan.LANDMARK_LEVELS = {
  shoulder: [-0.06, 0.02, 'max'],
  chest:    [0.28, 0.36, 'median'],
  waist:    [0.45, 0.72, 'min'],
  hips:     [0.78, 1.0, 'max']
};
/* Typical torso depth / width ratios, used only when no side photo exists. */
BodyScan.DEPTH_RATIO = {
  0: { chest: 0.74, waist: 0.72, hips: 0.74 },
  1: { chest: 0.70, waist: 0.76, hips: 0.72 }
};

/* Ramanujan's approximation of an ellipse perimeter (width w, depth d). */
BodyScan.ellipse = function (w, d) {
  const a = w / 2, b = d / 2;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
};

/* ---------------- 1. segmentation ---------------- */
function otsu(hist, total) {
  let sum = 0; for (let i = 0; i < hist.length; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 0;
  for (let i = 0; i < hist.length; i++) {
    wB += hist[i]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB, mF = (sum - sumB) / wF, v = wB * wF * (mB - mF) ** 2;
    if (v > best) { best = v; thr = i; }
  }
  return thr;
}
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

/* rgba: Uint8ClampedArray (w*h*4). Returns { w, h, d: Uint8Array (1 = person) }. */
BodyScan.segment = function (rgba, w, h) {
  const b = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  const R = [], G = [], B = [];
  const sample = (x, y) => { const i = (y * w + x) * 4; R.push(rgba[i]); G.push(rgba[i + 1]); B.push(rgba[i + 2]); };
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    if (y < b || x < b || x >= w - b) sample(x, y); // top, left, right border (feet may touch the bottom)
  }
  const bg = [median(R), median(G), median(B)];
  const dist = new Float32Array(w * h), hist = new Array(256).fill(0);
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    const v = Math.sqrt((rgba[i] - bg[0]) ** 2 + (rgba[i + 1] - bg[1]) ** 2 + (rgba[i + 2] - bg[2]) ** 2);
    dist[p] = v; hist[Math.min(255, Math.round(v * 255 / 442))]++;
  }
  // threshold: just above the background's own spread (90th percentile at the
  // border, robust to a hand or foot touching the edge), capped by Otsu's split
  const border = [];
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) if (y < b || x < b || x >= w - b) border.push(dist[y * w + x]);
  border.sort((x, y) => x - y);
  const p90 = border[Math.floor(border.length * 0.9)] || 0;
  const thr = Math.max(24, Math.min(p90 * 1.5 + 12, otsu(hist, w * h) * 442 / 255));
  const raw = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) raw[p] = dist[p] > thr ? 1 : 0;
  return BodyScan.clean({ w, h, d: raw });
};

/* Keep the largest 4-connected region (BFS) and fill the holes inside it. */
BodyScan.clean = function (mask) {
  const { w, h, d } = mask, label = new Int32Array(w * h), queue = new Int32Array(w * h);
  let bestLabel = 0, bestSize = 0, next = 0;
  for (let s = 0; s < w * h; s++) {
    if (!d[s] || label[s]) continue;
    next++; let head = 0, tail = 0, size = 0; queue[tail++] = s; label[s] = next;
    while (head < tail) {
      const p = queue[head++]; size++;
      const x = p % w, y = (p / w) | 0;
      const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
      for (const q of nb) if (q >= 0 && d[q] && !label[q]) { label[q] = next; queue[tail++] = q; }
    }
    if (size > bestSize) { bestSize = size; bestLabel = next; }
  }
  const out = new Uint8Array(w * h);
  if (!bestLabel) return { w, h, d: out, area: 0 };
  for (let p = 0; p < w * h; p++) out[p] = label[p] === bestLabel ? 1 : 0;
  // fill holes: background = pixels reachable from the border without crossing the person
  const outside = new Uint8Array(w * h); let head = 0, tail = 0;
  const push = p => { if (!out[p] && !outside[p]) { outside[p] = 1; queue[tail++] = p; } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (head < tail) {
    const p = queue[head++], x = p % w, y = (p / w) | 0;
    if (x > 0) push(p - 1); if (x < w - 1) push(p + 1); if (y > 0) push(p - w); if (y < h - 1) push(p + w);
  }
  for (let p = 0; p < w * h; p++) if (!outside[p]) out[p] = 1;
  return { w, h, d: out, area: bestSize };
};

/* ---------------- 2. measurement on one silhouette ---------------- */
BodyScan.profileOf = function (mask, anchors = null) {
  const { w, h, d } = mask;
  let top = -1, bottom = -1;
  for (let y = 0; y < h && top < 0; y++) for (let x = 0; x < w; x++) if (d[y * w + x]) { top = y; break; }
  for (let y = h - 1; y >= 0 && bottom < 0; y--) for (let x = 0; x < w; x++) if (d[y * w + x]) { bottom = y; break; }
  if (top < 0) return null;
  const H = bottom - top + 1;
  // body centre line: mean x of person pixels in the torso band
  let sx = 0, n = 0;
  for (let y = Math.round(top + 0.25 * H); y <= Math.round(top + 0.45 * H); y++)
    for (let x = 0; x < w; x++) if (d[y * w + x]) { sx += x; n++; }
  const cx = anchors && anchors.cx != null ? Math.round(anchors.cx) : n ? Math.round(sx / n) : w >> 1;
  // arms from body points: [[x, y] shoulder, elbow, wrist, hand]. Where an arm lies against the body, the width
  // is cut at the arm's centre line: the torso edge can't be further out than that (tested on a real photo:
  // cutting a whole arm's width also removed a hand resting on the hip).
  const arms = anchors && anchors.arms || [];
  const armHalf = anchors && anchors.hipY > anchors.shoulderY ? (anchors.armHalf || 0) : 0;
  const armX = (arm, y) => {
    for (let i = 0; i < arm.length - 1; i++) {
      const [x1, y1] = arm[i], [x2, y2] = arm[i + 1];
      if ((y - y1) * (y - y2) <= 0 && y1 !== y2) return x1 + (x2 - x1) * (y - y1) / (y2 - y1);
    }
    return null;
  };
  let armsCut = 0;
  const runAt = (y, cutArms) => {
    let x0 = cx;
    if (!d[y * w + x0]) { // centre falls in a gap: step to the nearest person pixel
      let k = 1; while (k < w / 6 && !d[y * w + cx - k] && !d[y * w + cx + k]) k++;
      if (k >= w / 6) return 0;
      x0 = d[y * w + cx - k] ? cx - k : cx + k;
    }
    let l = x0, r = x0;
    while (l > 0 && d[y * w + l - 1]) l--;
    while (r < w - 1 && d[y * w + r + 1]) r++;
    if (cutArms) for (const arm of arms) {
      const ax = armX(arm, y);
      if (ax == null || ax < l || ax > r) continue; // arm is away from the body here
      if (ax < cx) l = Math.max(l, Math.ceil(ax + armHalf)); else r = Math.min(r, Math.floor(ax - armHalf));
      armsCut++;
    }
    return Math.max(0, r - l + 1);
  };
  const bandRows = (y0, y1, agg, cutArms) => {
    const vals = [];
    for (let y = Math.max(0, Math.round(y0)); y <= Math.min(h - 1, Math.round(y1)); y++) vals.push(runAt(y, cutArms));
    if (!vals.length) return 0;
    return agg === 'max' ? Math.max(...vals) : agg === 'min' ? Math.min(...vals.filter(v => v > 0)) : median(vals);
  };
  const px = {}, rows = {};
  const useLm = anchors && anchors.hipY > anchors.shoulderY;
  const dist = useLm ? anchors.hipY - anchors.shoulderY : 0;
  for (const [k, [f0, f1, agg]] of Object.entries(useLm ? BodyScan.LANDMARK_LEVELS : BodyScan.LEVELS)) {
    const y0 = useLm ? anchors.shoulderY + f0 * dist : top + f0 * H, y1 = useLm ? anchors.shoulderY + f1 * dist : top + f1 * H;
    px[k] = bandRows(y0, y1, agg, k !== 'shoulder'); rows[k] = (y0 + y1) / 2;
  }
  return { top, bottom, H, cx, px, rows, area: mask.area, w, h, method: useLm ? 'landmarks' : 'outline', armsCut };
};

/* Checks a silhouette looks like a standing person; returns an error text or ''. */
BodyScan.check = function (prof, view) {
  if (!prof) return `No person found in the ${view} photo. Use a plain wall behind you.`;
  if (prof.H < prof.h * 0.45) return `You look too small in the ${view} photo. Step closer so your body fills the frame.`;
  if (prof.top <= 1) return `Your head is cut off in the ${view} photo. Leave a little space above your head.`;
  const ratio = prof.H / Math.max(1, prof.px.hips);
  if (ratio < 2.2 || ratio > 14) return `The ${view} photo does not look like a full, standing body. Stand straight and show your whole body.`;
  return '';
};

/* ---------------- 3. from silhouettes to measurements ----------------
   views: { front: profile, side?: profile, back?: profile }; heightCm; sex  */
BodyScan.measure = function (views, heightCm, sex = 0) {
  const f = views.front, s = views.side, b = views.back;
  const cmF = heightCm / f.H;
  const avg = k => b ? (f.px[k] * cmF + b.px[k] * (heightCm / b.H)) / 2 : f.px[k] * cmF;
  const width = { shoulder: avg('shoulder'), chest: avg('chest'), waist: avg('waist'), hips: avg('hips') };
  // safety: a chest wider than the shoulders means the arms touched the body
  width.chest = Math.min(width.chest, width.shoulder * 0.95);
  const ratio = BodyScan.DEPTH_RATIO[sex ? 1 : 0];
  const depth = {}, source = {};
  for (const k of ['chest', 'waist', 'hips']) {
    if (s) { depth[k] = s.px[k] * (heightCm / s.H); source[k] = b ? 'front + side + back photos' : 'front + side photos'; }
    else { depth[k] = width[k] * ratio[k]; source[k] = 'front photo (typical depth)'; }
  }
  const r1 = v => Math.round(v * 2) / 2;
  return {
    shoulder: r1(width.shoulder), chest: r1(BodyScan.ellipse(width.chest, depth.chest)),
    waist: r1(BodyScan.ellipse(width.waist, depth.waist)), hips: r1(BodyScan.ellipse(width.hips, depth.hips)),
    width, depth, source: { shoulder: b ? 'front + back photos' : 'front photo', ...source },
    confidence: s ? 'high' : 'medium'
  };
};

/* ---------------- 3b. plausibility check (DEF-04) ----------------
   A photo can be misread (loose or open clothes, a hand in a pocket, a busy
   background). Each number is predicted from the other three, the height and
   the sex (and the weight, if given) by least squares on the body dataset, so
   a big but consistent body is not flagged, only a number that does not agree
   with the rest. The worst number more than Z residual standard deviations
   away is replaced by its prediction, then the check runs again (at most 4).
   When two or more are out, all four become typical for the height and sex. */
BodyScan.PLAUSIBLE_Z = 3;
BodyScan.MEASURES = ['shoulder', 'chest', 'waist', 'hips'];
BodyScan.priors = function (withWeight) {
  const key = withWeight ? 'w' : 'h';
  BodyScan._priors = BodyScan._priors || {};
  if (BodyScan._priors[key]) return BodyScan._priors[key];
  const rows = generateBodyDataset(1500, 99), out = {};
  for (const k of BodyScan.MEASURES) {
    const others = BodyScan.MEASURES.filter(o => o !== k);
    const fx = r => [r.height, r.sex, ...(withWeight ? [r.weight] : []), ...others.map(o => r[o])];
    const m = ML.fitLinear(rows.map(fx), rows.map(r => r[k]));
    const res = rows.map(r => r[k] - m.predict(fx(r)));
    out[k] = { predict: p => m.predict(fx(p)), sd: Math.sqrt(res.reduce((s, v) => s + v * v, 0) / res.length) };
    const bx = r => [r.height, r.sex, ...(withWeight ? [r.weight] : [])], b = ML.fitLinear(rows.map(bx), rows.map(r => r[k]));
    out[k].typical = p => b.predict(bx(p)); // from height and sex (and weight) alone
  }
  return (BodyScan._priors[key] = out);
};
/* m: { shoulder, chest, waist, hips }; p: { height, sex, weight? } -> { values, fixed: [{ k, from, to }] } */
BodyScan.plausible = function (m, p) {
  const withW = typeof p.weight === 'number' && p.weight > 0;
  const pr = BodyScan.priors(withW), Z = BodyScan.PLAUSIBLE_Z, r1 = v => Math.round(v * 2) / 2;
  const values = { ...m }, fixed = [];
  for (let round = 0; round < 4; round++) {
    const q = { ...values, height: p.height, sex: p.sex ? 1 : 0, weight: p.weight };
    let worst = null;
    for (const k of BodyScan.MEASURES) {
      if (fixed.some(f => f.k === k)) continue;
      const exp = pr[k].predict(q), z = Math.abs(values[k] - exp) / pr[k].sd;
      if (z > Z && (!worst || z > worst.z)) worst = { k, z, exp };
    }
    if (!worst) break;
    values[worst.k] = r1(worst.exp); fixed.push({ k: worst.k, from: m[worst.k], to: values[worst.k] });
  }
  if (fixed.length >= 2) { // two or more numbers out: the reading as a whole can't be trusted, so all four become typical
    const q = { height: p.height, sex: p.sex ? 1 : 0, weight: p.weight };
    const all = BodyScan.MEASURES.map(k => ({ k, from: m[k], to: r1(pr[k].typical(q)) }));
    return { values: Object.fromEntries(all.map(f => [f.k, f.to])), fixed: all, unreliable: true };
  }
  return { values, fixed, unreliable: false };
};

/* ---------------- 4. weight regression (least squares) ---------------- */
BodyScan.trainWeight = function () {
  const rows = generateBodyDataset();
  const fx = r => [r.height, r.chest, r.waist, r.hips, r.sex];
  const { train, test } = ML.trainTestSplit(rows, 0.25, 21);
  const m = ML.fitLinear(train.map(fx), train.map(r => r.weight));
  const metrics = ML.regressionMetrics(test.map(r => r.weight), test.map(r => m.predict(fx(r))));
  return { predict: p => Math.round(m.predict([p.height, p.chest, p.waist, p.hips, p.sex]) * 2) / 2, metrics };
};

/* ---------------- colours: skin from the face, hair from the crown ---------------- */
BodyScan.nearest = (rgb, palette) => palette.reduce((best, hex) => {
  const n = parseInt(hex.slice(1), 16), d = (rgb[0] - (n >> 16)) ** 2 + (rgb[1] - ((n >> 8) & 255)) ** 2 + (rgb[2] - (n & 255)) ** 2;
  return d < best.d ? { hex, d } : best;
}, { hex: palette[0], d: Infinity }).hex;
/* Skin-like pixel (Kovac et al. RGB rule, DEF-05): drops hair, beard, glasses frames, shadows and walls. */
BodyScan.isSkin = (r, g, b) => r > 95 && g > 40 && b > 20 && Math.max(r, g, b) - Math.min(r, g, b) > 15 && Math.abs(r - g) > 15 && r > g && r > b;
/* Median colour of the skin-like pixels in a box; null when too few are found. */
BodyScan.skinOf = function (rgba, w, inside, x0, y0, x1, y1) {
  const R = [], G = [], B = [], h = rgba.length / 4 / w;
  for (let y = Math.max(0, y0); y <= Math.min(h - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
    if (inside && !inside(x, y)) continue;
    const i = (y * w + x) * 4;
    if (BodyScan.isSkin(rgba[i], rgba[i + 1], rgba[i + 2])) { R.push(rgba[i]); G.push(rgba[i + 1]); B.push(rgba[i + 2]); }
  }
  return R.length >= 6 ? [median(R), median(G), median(B)] : null;
};
BodyScan.colours = function (rgba, mask, prof, skins, hairs) {
  const { w, d } = mask;
  const pick = (f0, f1, half) => {
    const R = [], G = [], B = [];
    for (let y = Math.round(prof.top + f0 * prof.H); y <= Math.round(prof.top + f1 * prof.H); y++)
      for (let x = Math.round(prof.cx - half * prof.H); x <= Math.round(prof.cx + half * prof.H); x++)
        if (d[y * w + x]) { const i = (y * w + x) * 4; R.push(rgba[i]); G.push(rgba[i + 1]); B.push(rgba[i + 2]); }
    return R.length ? [median(R), median(G), median(B)] : null;
  };
  // skin: forehead to cheekbones (above a beard), skin-like pixels only, so hair, beard and glasses are left out
  const face = BodyScan.skinOf(rgba, mask.w, (x, y) => d[y * w + x],
    Math.round(prof.cx - 0.025 * prof.H), Math.round(prof.top + 0.03 * prof.H), Math.round(prof.cx + 0.025 * prof.H), Math.round(prof.top + 0.07 * prof.H));
  const crown = pick(0.003, 0.02, 0.03);
  return { skin: face ? BodyScan.nearest(face, skins) : null, hair: crown ? BodyScan.nearest(crown, hairs) : null };
};

/* ---------------- synthetic silhouettes (sample photos + tests) ----------------
   Draws a standing person, arms held slightly away, from known measurements:
   the ground truth the scanner must recover.                                  */
BodyScan.synthMask = function (p, view = 'front', W = 300, Hh = 420) {
  const d = new Uint8Array(W * Hh), H = 380, top = 20, cmPx = H / p.height, cx = W / 2;
  const ratio = BodyScan.DEPTH_RATIO[p.sex ? 1 : 0];
  const inv = (c, r) => c / BodyScan.ellipse(1, r); // circumference -> width with depth = r * width
  const wid = { chest: inv(p.chest, ratio.chest), waist: inv(p.waist, ratio.waist), hips: inv(p.hips, ratio.hips) };
  const side = view === 'side';
  const half = side
    ? { sh: wid.chest * ratio.chest * 0.55, chest: wid.chest * ratio.chest / 2, waist: wid.waist * ratio.waist / 2, hips: wid.hips * ratio.hips / 2 }
    : { sh: p.shoulder / 2, chest: wid.chest / 2, waist: wid.waist / 2, hips: wid.hips / 2 };
  const keys = [[0.16, half.sh * 0.55], [0.19, half.sh], [0.28, half.chest], [0.385, half.waist], [0.48, half.hips], [0.53, half.hips * 0.97]];
  const lerp = f => { for (let i = 1; i < keys.length; i++) if (f <= keys[i][0]) { const [f0, v0] = keys[i - 1], [f1, v1] = keys[i]; return v0 + (v1 - v0) * (f - f0) / (f1 - f0); } return keys[keys.length - 1][1]; };
  const fill = (y, x0, x1) => { for (let x = Math.max(0, Math.round(x0)); x <= Math.min(W - 1, Math.round(x1)); x++) d[y * W + x] = 1; };
  for (let y = top; y < top + H; y++) {
    const f = (y - top) / H;
    if (f < 0.13) { // head (ellipse) - centre at 0.065
      const rx = side ? 9.5 : 7.5, t = (f - 0.065) / 0.065; // head 15 cm wide, 19 cm deep
      if (Math.abs(t) <= 1) { const hw = rx * Math.sqrt(1 - t * t); fill(y, cx - hw * cmPx, cx + hw * cmPx); }
    } else if (f < 0.16) { const hw = (side ? 6 : 6.5); fill(y, cx - hw * cmPx, cx + hw * cmPx); } // neck
    else if (f <= 0.53) { const hw = lerp(f); fill(y, cx - hw * cmPx, cx + hw * cmPx); } // torso
    else { // legs
      const t = (f - 0.53) / 0.47, thigh = half.hips * 0.5 * (1 - 0.55 * t);
      if (side) fill(y, cx - thigh * 1.2 * cmPx, cx + thigh * 1.2 * cmPx);
      else { const gap = 1.2 + 3 * t; fill(y, cx - (gap + 2 * thigh) * cmPx, cx - gap * cmPx); fill(y, cx + gap * cmPx, cx + (gap + 2 * thigh) * cmPx); }
    }
  }
  if (!side) for (const s of [-1, 1]) { // arms in an A-pose, 35 degrees from vertical
    const ang = 35 * Math.PI / 180, x0 = cx + s * (p.shoulder / 2 - 4.5) * cmPx, y0 = top + 0.2 * H, len = 0.36 * p.height * cmPx;
    for (let k = 0; k <= len; k++) {
      const x = x0 + s * Math.sin(ang) * k, y = Math.round(y0 + Math.cos(ang) * k), hw = (4.5 - 1.5 * k / len) * cmPx;
      if (y < Hh) fill(y, x - hw, x + hw);
    }
  }
  return { w: W, h: Hh, d, area: d.reduce((a, v) => a + v, 0) };
};

/* Paints a silhouette as a simple "photo" (light wall, grey bodysuit, skin, hair). */
BodyScan.paint = function (mask, p, noise = 0, seed = 5) {
  const { w, h, d } = mask, out = new Uint8ClampedArray(w * h * 4), rng = makeRng(seed);
  const hex = c => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const skin = hex(p.skin || '#e8b996'), hair = hex(p.hair || '#3b2a20'), suit = [70, 76, 88], wall = [236, 232, 224];
  let top = 0; while (top < h && !d.slice(top * w, top * w + w).some(Boolean)) top++;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, f = (y - top) / 380;
    const c = !d[i] ? [wall[0] - y * 0.04, wall[1] - y * 0.04, wall[2] - y * 0.05] : f < 0.035 ? hair : f < 0.16 ? skin : suit;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = c[k] + (noise ? (rng() - 0.5) * 2 * noise : 0);
    out[i * 4 + 3] = 255;
  }
  return out;
};

/* ---------------- browser helpers ---------------- */
BodyScan.imageData = function (src, maxH = 640) { // src: data URL -> { rgba, w, h, canvas }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, maxH / img.naturalHeight), w = Math.round(img.naturalWidth * k), h = Math.round(img.naturalHeight * k);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(img, 0, 0, w, h); // read back: keep it on the CPU
      resolve({ rgba: ctx.getImageData(0, 0, w, h).data, w, h, canvas: c });
    };
    img.onerror = reject; img.src = src;
  });
};
BodyScan.toDataURL = function (rgba, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(rgba, w, h), 0, 0);
  return c.toDataURL('image/png');
};
/* Draw the photo with the detected outline and the measuring lines on top. */
BodyScan.drawAnalysis = function (canvas, img, mask, prof, landmarks = null) {
  const { w, h, d } = mask; canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), w, h), 0, 0);
  const ov = ctx.getImageData(0, 0, w, h), o = ov.data;
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    if (d[p]) { o[i] = o[i] * 0.55 + 31 * 0.45; o[i + 1] = o[i + 1] * 0.55 + 111 * 0.45; o[i + 2] = o[i + 2] * 0.55 + 107 * 0.45; }
    else { o[i] = o[i] * 0.6 + 255 * 0.4; o[i + 1] = o[i + 1] * 0.6 + 255 * 0.4; o[i + 2] = o[i + 2] * 0.6 + 255 * 0.4; }
  }
  ctx.putImageData(ov, 0, 0);
  ctx.strokeStyle = '#c2553a'; ctx.lineWidth = Math.max(1, w / 200); ctx.setLineDash([4, 3]);
  for (const y of Object.values(prof.rows)) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  if (landmarks) { // skeleton from MediaPipe landmarks
    ctx.setLineDash([]); ctx.strokeStyle = '#ffd166'; ctx.fillStyle = '#ffd166'; ctx.lineWidth = Math.max(1.5, w / 160);
    const P = i => [landmarks[i].x * w, landmarks[i].y * h];
    for (const [a, b] of [[11, 12], [11, 23], [12, 24], [23, 24], [11, 13], [13, 15], [12, 14], [14, 16], [23, 25], [25, 27], [24, 26], [26, 28]]) {
      if (landmarks[a].visibility < 0.3 || landmarks[b].visibility < 0.3) continue;
      ctx.beginPath(); ctx.moveTo(...P(a)); ctx.lineTo(...P(b)); ctx.stroke();
    }
    for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) if (landmarks[i].visibility >= 0.3) { ctx.beginPath(); ctx.arc(...P(i), Math.max(2, w / 110), 0, 7); ctx.fill(); }
  }
};

/* ---------------- MediaPipe (on-device person mask + 33 body landmarks) ---------------- */
BodyScan.mp = { landmarker: null, loading: null, face: null, faceLoading: null, vision: null, error: '' };
/* MediaPipe's WebAssembly writes its start-up notes ("INFO: Created TensorFlow Lite XNNPACK delegate for CPU")
   through console.error, so they look like errors (DEF-10), and its graph diagnostics ("W1203 12:00:00 ... calculator.cc")
   through console.warn. Only those lines (INFO / Wmmdd / Immdd) are turned into console.info. */
if (typeof window !== 'undefined' && typeof console !== 'undefined' && !console.__twinfitInfo) {
  const err = console.error.bind(console);
  const native = a => typeof a[0] === 'string' && /^(INFO|W\d{4}|I\d{4})[: ]/.test(a[0]);
  const warn = console.warn.bind(console);
  console.error = (...a) => (native(a) ? console.info(...a) : err(...a));
  console.warn = (...a) => (native(a) ? console.info(...a) : warn(...a));
  console.__twinfitInfo = true;
}
/* Loads the vendored MediaPipe library once; both models share it. */
BodyScan.loadVision = function () {
  const mp = BodyScan.mp;
  if (!mp.vision) mp.vision = (async () => {
    if (location.protocol === 'file:') throw new Error('Opened as a file: start TwinFit with "Open TwinFit.bat" to use MediaPipe');
    const base = new URL('vendor/mediapipe/', document.baseURI).href;
    const mod = await import(base + 'vision_bundle.mjs');
    const files = await mod.FilesetResolver.forVisionTasks(base + 'wasm');
    return { base, mod, files };
  })().catch(e => { mp.vision = null; mp.error = e.message || String(e); throw e; });
  return mp.vision;
};
BodyScan.loadMediaPipe = function () {
  const mp = BodyScan.mp;
  if (mp.landmarker) return Promise.resolve(mp.landmarker);
  if (!mp.loading) mp.loading = (async () => {
    const { base, mod, files } = await BodyScan.loadVision();
    const make = (delegate, masks) => mod.PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: base + 'pose_landmarker_full.task', delegate },
      runningMode: 'IMAGE', numPoses: 1, outputSegmentationMasks: masks
    });
    // The person mask runs on the graphics chip. On the CPU, MediaPipe 1.1.0 can abort on some
    // real photos when it returns a mask, so without a GPU only the body points are used.
    try { mp.landmarker = await make('GPU', true); mp.masks = true; }
    catch (e) { mp.landmarker = await make('CPU', false); mp.masks = false; }
    return mp.landmarker;
  })().catch(e => { mp.error = e.message || String(e); mp.loading = null; throw e; });
  return mp.loading;
};
BodyScan.loadFace = function () {
  const mp = BodyScan.mp;
  if (mp.face) return Promise.resolve(mp.face);
  if (!mp.faceLoading) mp.faceLoading = (async () => {
    const { base, mod, files } = await BodyScan.loadVision();
    mp.face = await mod.FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: base + 'face_landmarker.task', delegate: 'CPU' },
      runningMode: 'IMAGE', numFaces: 1
    });
    return mp.face;
  })().catch(e => { mp.faceLoading = null; throw e; });
  return mp.faceLoading;
};

/* ---------------- Face: the twin wears the shopper's own face ----------------
   MediaPipe Face Landmarker gives 478 points. The face outline (36 points) is
   turned upright (eyes level), cut out, and drawn on the avatar's head. */
BodyScan.FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
BodyScan.faceGeometry = function (lm, w, h) { // pure: landmarks (0..1) -> upright face box + outline
  const P = i => [lm[i].x * w, lm[i].y * h];
  const mid = (a, b) => [(P(a)[0] + P(b)[0]) / 2, (P(a)[1] + P(b)[1]) / 2];
  let e1 = mid(33, 133), e2 = mid(263, 362);
  if (e2[0] < e1[0]) [e1, e2] = [e2, e1];
  const angle = Math.atan2(e2[1] - e1[1], e2[0] - e1[0]);
  const c = [(e1[0] + e2[0]) / 2, (e1[1] + e2[1]) / 2], cos = Math.cos(-angle), sin = Math.sin(-angle);
  const rot = ([x, y]) => [c[0] + (x - c[0]) * cos - (y - c[1]) * sin, c[1] + (x - c[0]) * sin + (y - c[1]) * cos];
  const pts = BodyScan.FACE_OVAL.map(i => rot(P(i)));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const fw = x1 - x0, fh = y1 - y0;
  return {
    angle, centre: c, box: { x0, y0, w: fw, h: fh }, aspect: +(fw / fh).toFixed(3), eyeGap: Math.hypot(e2[0] - e1[0], e2[1] - e1[1]),
    eyes: { v: +((c[1] - y0) / fh).toFixed(3), u: +((c[0] - x0) / fw).toFixed(3), gap: +(Math.hypot(e2[0] - e1[0], e2[1] - e1[1]) / fw).toFixed(3) }, // where the eyes sit in the face box (for the 3D head)
    oval: pts.map(([x, y]) => [+((x - x0) / fw).toFixed(3), +((y - y0) / fh).toFixed(3)])
  };
};
BodyScan.cutFace = function (img, geo, outH = 200) { // upright crop of the face box
  const outW = Math.round(outH * geo.aspect), k = outH / geo.box.h, [cx, cy] = geo.centre;
  const c = document.createElement('canvas'); c.width = outW; c.height = outH;
  const ctx = c.getContext('2d', { willReadFrequently: true }); // the face colour and the tests read it back
  ctx.scale(k, k); ctx.translate(-geo.box.x0, -geo.box.y0);
  ctx.translate(cx, cy); ctx.rotate(-geo.angle); ctx.translate(-cx, -cy);
  ctx.drawImage(img.canvas, 0, 0);
  return c;
};
BodyScan.FACE_SKIN_POINTS = [151, 9, 108, 337, 6, 197, 116, 345]; // forehead, nose bridge, cheekbones: above any beard
BodyScan.faceSkin = function (img, lm, geo) { // median skin-like colour on the forehead, nose bridge and cheekbones
  const r = Math.max(2, Math.round(geo.box.h * 0.035)), R = [], G = [], B = [];
  for (const i of BodyScan.FACE_SKIN_POINTS) {
    if (!lm[i]) continue;
    const px = Math.round(lm[i].x * img.w), py = Math.round(lm[i].y * img.h);
    for (let y = py - r; y <= py + r; y++) for (let x = px - r; x <= px + r; x++) {
      if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
      const o = (y * img.w + x) * 4, c = [img.rgba[o], img.rgba[o + 1], img.rgba[o + 2]];
      if (BodyScan.isSkin(...c)) { R.push(c[0]); G.push(c[1]); B.push(c[2]); }
    }
  }
  if (R.length < 6) return null;
  return '#' + [median(R), median(G), median(B)].map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
};
/* Beard and glasses, read from the face (heuristic, the shopper can change both; DEF-09).
   Beard: how much of the jaw and chin is dark non-skin, compared with the forehead skin.
   Glasses: a sharp dark line across the nose bridge and below both eyes. */
BodyScan.lum = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;
BodyScan.faceLook = function (img, lm, geo) {
  const P = i => [lm[i].x * img.w, lm[i].y * img.h], fh = geo.box.h;
  const skinHex = BodyScan.faceSkin(img, lm, geo);
  const ref = skinHex ? BodyScan.lum(...[1, 3, 5].map(k => parseInt(skinHex.slice(k, k + 2), 16))) : 150;
  const darkShare = (pts, r, k) => { // share of pixels near the points darker than k * skin
    let dark = 0, n = 0;
    for (const i of pts) {
      if (!lm[i]) continue;
      const [px, py] = P(i);
      for (let y = Math.round(py - r); y <= py + r; y++) for (let x = Math.round(px - r); x <= px + r; x++) {
        if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
        const o = (y * img.w + x) * 4, c = [img.rgba[o], img.rgba[o + 1], img.rgba[o + 2]];
        n++; if (BodyScan.lum(...c) < ref * k && !BodyScan.isSkin(...c)) dark++;
      }
    }
    return n ? dark / n : 0;
  };
  // jaw line and chin, below the mouth
  const jaw = darkShare([152, 148, 377, 176, 400, 149, 378, 136, 365, 172, 397, 18, 200], Math.max(2, fh * 0.035), 0.62);
  const beard = jaw > 0.45 ? 'full' : jaw > 0.18 ? 'stubble' : 'none';
  // glasses: a frame is a thin line that crosses smooth skin. Along a short line on the nose bridge and one below
  // each eye (lashes skipped), the darkest point is compared with the middle value: a frame makes a sharp dip.
  const lumAt = (x, y) => {
    let s = 0, n = 0; x = Math.round(x); y = Math.round(y);
    for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx < 0 || y < 0 || xx >= img.w || y >= img.h) continue; const o = (y * img.w + xx) * 4; s += BodyScan.lum(img.rgba[o], img.rgba[o + 1], img.rgba[o + 2]); n++; }
    return n ? s / n : null;
  };
  const dip = (x0, y0, x1, y1) => {
    const N = Math.max(8, Math.round(Math.hypot(x1 - x0, y1 - y0))), v = [];
    for (let i = 0; i <= N; i++) { const l = lumAt(x0 + (x1 - x0) * i / N, y0 + (y1 - y0) * i / N); if (l != null) v.push(l); }
    if (v.length < 4) return 1;
    const q = [...v].sort((a, b) => a - b); return q[0] / Math.max(1, q[q.length >> 1]);
  };
  const bridge = dip(...P(9), ...P(6));
  const under = i => { const [x, y] = P(i); return dip(x, y + 0.03 * fh, x, y + 0.17 * fh); };
  const rims = (under(145) + under(374)) / 2;
  const glasses = bridge < 0.8 && rims < 0.8;
  return { beard, glasses, cues: { jaw: +jaw.toFixed(2), bridge: +bridge.toFixed(2), rims: +rims.toFixed(2) } };
};
BodyScan.cropImage = function (img, x, y, size, out = 512) { // square crop around (x, y), as an image object
  const c = document.createElement('canvas'); c.width = c.height = out;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, out, out);
  ctx.drawImage(img.canvas, x - size / 2, y - size / 2, size, size, 0, 0, out, out);
  return { canvas: c, w: out, h: out, rgba: ctx.getImageData(0, 0, out, out).data };
};
/* Finds the face and returns what the twin needs, or null when no face is seen. */
BodyScan.readFace = async function (img) {
  const fl = await BodyScan.loadFace();
  const res = fl.detect(img.canvas);
  const lm = res.faceLandmarks && res.faceLandmarks[0];
  if (!lm) return null;
  const geo = BodyScan.faceGeometry(lm, img.w, img.h);
  const cut = BodyScan.cutFace(img, geo);
  return {
    face: { src: cut.toDataURL('image/jpeg', 0.85), aspect: geo.aspect, oval: geo.oval, eyes: geo.eyes },
    skin: BodyScan.faceSkin(img, lm, geo), sizePx: Math.round(geo.box.h), preview: cut, lm, geo,
    ...BodyScan.faceLook(img, lm, geo)
  };
};

/* Landmarks -> measuring anchors in pixels; '' issue when usable. */
BodyScan.anchorsFrom = function (lm, w, h, view) {
  const vis = i => lm[i].visibility ?? 1;
  const pick = (a, b) => view === 'side' ? (vis(a) >= vis(b) ? [lm[a]] : [lm[b]]) : [lm[a], lm[b]];
  const mean = (pts, k) => pts.reduce((s, p) => s + p[k], 0) / pts.length;
  const sh = pick(11, 12), hp = pick(23, 24);
  const seen = i => vis(i) >= 0.5;
  let issue = '';
  if (view !== 'side' && !(seen(11) && seen(12) && seen(23) && seen(24))) issue = `Your shoulders and hips are not clearly visible in the ${view} photo.`;
  else if (!(seen(27) || seen(28))) issue = `Your feet are not in the ${view} photo. Show your whole body, head to feet.`;
  const a = { shoulderY: mean(sh, 'y') * h, hipY: mean(hp, 'y') * h, cx: mean([...sh, ...hp], 'x') * w, issue, armsClose: false, arms: [] };
  if (view !== 'side') for (const [s, e, wr] of [[11, 13, 15], [12, 14, 16]]) {
    if (!(vis(s) >= 0.5 && vis(e) >= 0.5 && vis(wr) >= 0.5)) continue;
    const P = i => [lm[i].x * w, lm[i].y * h], W = P(wr), E = P(e);
    a.arms.push([P(s), E, W, [W[0] + (W[0] - E[0]) * 0.45, W[1] + (W[1] - E[1]) * 0.45]]); // + the hand
  }
  // body turned away from the camera: MediaPipe puts one shoulder (and hip) much nearer than the other.
  // Its depth is too rough to correct the widths, so this only asks for a straight-on photo.
  if (view !== 'side' && lm[11].z != null && lm[23].z != null) {
    const turn = (i, j) => Math.abs(lm[i].z - lm[j].z) / Math.max(1e-3, Math.abs(lm[i].x - lm[j].x));
    a.turned = (turn(11, 12) + turn(23, 24)) / 2 > 1;
  }
  if (view !== 'side' && seen(15) && seen(16)) { // wrists closer to the body than the hips are wide -> arms touch the body
    const hipHalf = Math.abs(lm[23].x - lm[24].x) * w / 2;
    a.armsClose = Math.abs(lm[15].x * w - a.cx) < hipHalf * 1.6 && Math.abs(lm[16].x * w - a.cx) < hipHalf * 1.6;
  }
  return a;
};
/* Runs MediaPipe on one photo: { mask, anchors, landmarks } or null when no person is found. */
BodyScan.detect = async function (img) {
  const lmk = await BodyScan.loadMediaPipe();
  const res = lmk.detect(img.canvas);
  if (!res.landmarks || !res.landmarks.length) return null;
  if (!res.segmentationMasks || !res.segmentationMasks.length) // no GPU: colour outline, measured at the body points
    return { mask: BodyScan.segment(img.rgba, img.w, img.h), landmarks: res.landmarks[0] };
  const m = res.segmentationMasks[0], prob = m.getAsFloat32Array(), mw = m.width, mh = m.height;
  const raw = new Uint8Array(img.w * img.h);
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++)
    raw[y * img.w + x] = prob[Math.min(mh - 1, Math.floor(y * mh / img.h)) * mw + Math.min(mw - 1, Math.floor(x * mw / img.w))] > 0.5 ? 1 : 0;
  m.close();
  return { mask: BodyScan.clean({ w: img.w, h: img.h, d: raw }), landmarks: res.landmarks[0] };
};
