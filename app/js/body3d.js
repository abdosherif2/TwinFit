/* =====================================================================
   TwinFit - body3d.js
   The 3D twin as numbers: horizontal cross-sections (rings) of the body
   and of each garment, in centimetres (y up from the floor, +z = front).
   Like a body scanner, every ring is an ellipse whose perimeter is the
   real measurement (chest, waist, hips...), so the 3D twin IS the data.
   No graphics here: js/twin3d.mjs turns the rings into meshes, and the
   tests check the rings directly.
   ===================================================================== */
'use strict';

const Body3D = (() => {
  const PI = Math.PI;
  /* Ramanujan perimeter, and the ellipse with perimeter C and depth/width ratio r */
  const perimeter = (a, b) => PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
  const fromC = (C, r) => { const a = C / (PI * (3 * (1 + r) - Math.sqrt((3 + r) * (1 + 3 * r)))); return [a, a * r]; };
  const DEPTH = { 0: { chest: 0.74, waist: 0.72, hips: 0.74 }, 1: { chest: 0.70, waist: 0.76, hips: 0.72 } };
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = t => Math.max(0, Math.min(1, t));
  // legs: [height fraction, perimeter as a share of the hips, depth ratio, centre x as a share of hip half-width, z]
  const LEG = [[0.50, 0.60, 0.95, 0.50, -0.5], [0.58, 0.55, 0.95, 0.49, 0], [0.66, 0.47, 0.95, 0.46, 0.3], [0.715, 0.375, 0.9, 0.43, 0.5],
    [0.78, 0.37, 1.08, 0.41, -0.4], [0.86, 0.29, 1.0, 0.38, -0.2], [0.94, 0.215, 0.9, 0.35, 0], [0.962, 0.21, 0.9, 0.35, 0.3]];

  /* Interpolates a ring list (sorted top -> bottom) at height fraction f. */
  function ringAt(rings, f) {
    let i = 0; while (i < rings.length - 2 && rings[i + 1].f < f) i++;
    const A = rings[i], B = rings[i + 1], t = clamp01((f - A.f) / (B.f - A.f));
    const r = { f, y: lerp(A.y, B.y, t), a: lerp(A.a, B.a, t), b: lerp(A.b, B.b, t), cx: lerp(A.cx, B.cx, t), cz: lerp(A.cz, B.cz, t) };
    if (A.p && B.p) r.p = lerp(A.p, B.p, t); // tape perimeter of a scanned body (convex hull), when known
    if (A.r && B.r) r.r = A.r.map((v, j) => lerp(v, B.r[j], t)); // its real outline (polar radii)
    return r;
  }
  const cut = (rings, f0, f1) => { // the part of a ring list between f0 and f1, with exact end rings
    const out = [ringAt(rings, f0)];
    for (const r of rings) if (r.f > f0 + 1e-6 && r.f < f1 - 1e-6) out.push({ ...r });
    out.push(ringAt(rings, f1));
    return out;
  };

  function body(p) {
    const H = p.height, male = p.sex === 1, D = DEPTH[male ? 1 : 0], Y = f => H * (1 - f);
    const [ca, cb] = fromC(p.chest, D.chest), [wa, wb] = fromC(p.waist, D.waist), [ha, hb] = fromC(p.hips, D.hips);
    const sa = p.shoulder / 2, bulk = Math.sqrt(p.weight / (male ? 75 : 62));
    const [na, nb] = fromC(p.chest * (male ? 0.4 : 0.36), 0.92);
    const bust = male ? 0 : Math.max(0, (p.chest - p.waist - 8) * 0.09);
    const R = (f, a, b, cz = 0) => ({ f, y: Y(f), a, b, cx: 0, cz });
    const torso = [
      R(0.118, na * 0.95, nb * 0.95, -0.6), R(0.148, na * 1.12, nb * 1.06, -0.8), R(0.163, na + (sa - na) * 0.62, cb * 0.62, -1.2),
      R(0.178, sa * 0.97, cb * 0.74, -1.1), R(0.2, Math.max(sa * 0.9, ca * 1.03), cb * 0.86, -0.7), R(0.235, ca * 1.03, cb * 0.96, 0),
      R(0.272, ca, cb, bust * 0.6), R(0.32, lerp(ca, wa, 0.45), lerp(cb, wb, 0.45), bust * 0.12), R(0.385, wa, wb, 0),
      R(0.44, lerp(wa, ha, 0.6), lerp(wb, hb, 0.55), -0.4), R(0.49, ha, hb, -0.9), R(0.525, ha * 0.95, hb * 0.88, -0.7), R(0.555, ha * 0.5, hb * 0.5, -0.4)
    ];
    const legs = [-1, 1].map(s => LEG.map(([f, k, r, x, z]) => {
      let [a, b] = fromC(p.hips * k * (male ? 0.98 : 1), r);
      const cx = s * ha * x;
      if (f < 0.56) { const T = ringAt(torso, Math.min(f, 0.555)), room = Math.max(T.a, ha * 0.97) - 0.4 - Math.abs(cx); if (a > room) { b *= room / a; a = room; } } // thigh tops stay inside the hip line
      return { f, y: Y(f), a, b, cx, cz: z };
    }));
    // arms hang slightly away from the body (A-pose), joints from the measurements
    const arms = [-1, 1].map(s => {
      const rU = p.chest * 0.32 * bulk / (2 * PI), rF = p.chest * 0.27 * bulk / (2 * PI), rW = p.chest * 0.165 * bulk / (2 * PI);
      // the shoulder joint sits inside the shoulder tip, so the deltoid ends at the measured shoulder width
      const S = [s * (sa - rU * 0.85), Y(0.19), -1], E = [s * (Math.max(ca * 0.97, wa + 2) + rU * 0.8 + 0.8), Y(0.365), -1.6], W = [s * (ha + rW + 0.8), Y(0.488), -0.4];
      const pts = [[0, S, rU * 1.08], [0.5, null, rU * 0.95], [1, E, rU * 0.8], [1.35, null, rF], [2, W, rW]];
      const at = t => t <= 1 ? S.map((v, i) => lerp(v, E[i], t)) : E.map((v, i) => lerp(v, W[i], t - 1));
      const rings = pts.map(([t, , r]) => { const c = at(t); return { t, f: 1 - c[1] / H, y: c[1], a: r, b: r * 0.92, cx: c[0], cz: c[2] }; });
      return { side: s, S, E, W, rings, rU, rW };
    });
    const hk = H / 172;
    const head = { cy: Y(0.13) + 11.2 * hk * 1.06, rx: 7.6 * hk * 1.06, ry: 11.2 * hk * 1.06, rz: 9.6 * hk * 1.06, cz: 0.6 };
    return { H, male, Y, torso, legs, arms, head, ca, cb, wa, wb, ha, hb, sa, bulk };
  }

  /* -------- garments: rings around the body, sized by the size chart --------
     A ring is an ellipse (a, b) for the drawn body, or - for the scanned body - the real outline as polar radii r[]
     (x = cx - r cos t, z = cz + r sin t). Fabric bridges hollows, so a garment is the outline's convex hull plus ease. */
  const MIN_GAP = 0.45; // cm of fabric thickness: a garment never goes inside the skin
  const rOff = (r, d) => r.r ? { ...r, a: r.a + d, b: r.b + d, r: r.r.map(x => x + d) } : { ...r, a: r.a + d, b: r.b + d };
  const rScale = (r, k) => r.r ? { ...r, a: r.a * k, b: r.b * k, r: r.r.map(x => x * k) } : { ...r, a: r.a * k, b: r.b * k };
  const outline = r => r.r ? r.r.map((x, j) => { const t = 2 * PI * j / r.r.length; return [r.cx - x * Math.cos(t), r.cz + x * Math.sin(t)]; })
    : Array.from({ length: 64 }, (_, j) => { const t = 2 * PI * j / 64; return [r.cx - r.a * Math.cos(t), r.cz + r.b * Math.sin(t)]; });
  function rayR(poly, cx, cz, t) { // distance from (cx, cz) to the polygon edge along direction t
    const dx = -Math.cos(t), dz = Math.sin(t); let best = 0;
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length], ex = x2 - x1, ez = z2 - z1, den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const u = ((x1 - cx) * ez - (z1 - cz) * ex) / den, v = ((x1 - cx) * dz - (z1 - cz) * dx) / den;
      if (u > best && v >= -1e-6 && v <= 1 + 1e-6) best = u;
    }
    return best;
  }
  function hull2(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
    for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function rMax(A, Q) { // A's centre, the larger of the two outlines in every direction
    if (!A.r && !Q.r) return { ...A, a: Math.max(A.a, Q.a), b: Math.max(A.b, Q.b) };
    const poly = outline(Q), R = A.r || Array.from({ length: 64 }, (_, j) => rayR(outline(A), A.cx, A.cz, 2 * PI * j / 64));
    const r = R.map((x, j) => Math.max(x, rayR(poly, A.cx, A.cz, 2 * PI * j / R.length)));
    return { ...A, r, a: Math.max(A.a, Q.a + Math.abs(Q.cx - A.cx)), b: Math.max(A.b, Q.b + Math.abs(Q.cz - A.cz)) };
  }
  const polyPerim = r => { const o = outline(r); return o.reduce((s, q, i) => s + Math.hypot(q[0] - o[(i + 1) % o.length][0], q[1] - o[(i + 1) % o.length][1]), 0); };
  function grow(r, k, gap = MIN_GAP) { // a ring whose perimeter is k times the body's tape, at least `gap` cm outside
    if (r.r) return rOff(r, Math.max(gap, (k - 1) * (r.p || polyPerim(r)) / (2 * PI)));
    if (r.p) k *= r.p / perimeter(r.a, r.b);
    const a = Math.max(r.a * k, r.a + gap), b = Math.max(r.b * k, r.b + gap);
    return { ...r, a, b };
  }
  const ratio = (garmentC, bodyC) => garmentC / bodyC;
  function legSpan(B, f) { // what is needed to enclose both legs at height f
    if (B.legs[0][0].r) {
      const L = B.legs.map(Lg => ringAt(Lg, Math.max(Lg[0].f, f))), h = hull2(L.flatMap(outline)), cz = (L[0].cz + L[1].cz) / 2;
      const r = Array.from({ length: L[0].r.length }, (_, j) => rayR(h, 0, cz, 2 * PI * j / L[0].r.length) + 1.2);
      return { f, y: B.Y(f), cx: 0, cz, r, a: Math.max(r[0], r[r.length / 2]), b: Math.max(r[r.length / 4], r[3 * r.length / 4]) };
    }
    const L = ringAt(B.legs[1], Math.max(0.5, f));
    return { a: L.cx + L.a + 1.2, b: L.b + 1.2 };
  }
  const flare = (B, h, f, s, extra) => { // a skirt ring at f: the hip outline scaled out, never inside the legs
    const L = legSpan(B, f);
    if (h.r) return { ...rMax(rScale(h, s), rOff(L, extra)), f, y: B.Y(f) };
    return { f, y: B.Y(f), a: Math.max(h.a * s, L.a + extra), b: Math.max(h.b * s, L.b + extra), cx: 0, cz: h.cz };
  };

  const LEVELS_TOP = [0.146, 0.16, 0.178, 0.19, 0.2, 0.215, 0.235, 0.25, 0.262, 0.272, 0.285, 0.3, 0.32, 0.345, 0.365, 0.385, 0.41, 0.44, 0.465, 0.49, 0.51, 0.53, 0.6, 0.65];
  function top(B, p, g, i) {
    const outer = g.layer === 'outer', gap = outer ? 1.6 : MIN_GAP;
    const kC = ratio(g.chart.chest[i], p.chest);
    const kW = g.chart.waist ? ratio(g.chart.waist[i], p.waist) : Math.max(kC * (g.style === 'sweater' ? 0.97 : 1.0), (p.chest * kC * 0.92) / p.chest);
    const hemF = g.len === 'waist' ? 0.43 : g.len === 'knee' ? 0.70 : 0.515;
    const rings = [];
    const neckF = B.torso[0].r && B.torso[0].f + 0.006 < LEVELS_TOP[0] ? B.torso[0].f + 0.006 : null; // scanned body: start at the real base of the neck
    for (const f of [...(neckF ? [neckF] : []), ...LEVELS_TOP.filter(x => x < hemF - 1e-6), hemF]) {
      const r = f <= 0.53 ? ringAt(B.torso, f) : { ...ringAt(B.torso, 0.53), f, y: B.Y(f) };
      const k = f <= 0.272 ? kC : f <= 0.385 ? lerp(kC, kW, (f - 0.272) / 0.113) : kW;
      let gr = grow(r, f < 0.17 ? 1 : k, f < 0.17 ? gap * 0.8 + 0.4 : gap);
      if (f >= 0.44) gr = rMax(gr, grow(ringAt(B.torso, Math.min(f, 0.49)), 1, gap + 0.6)); // below the waist a top hangs straight over the hips
      if (f > 0.5) {
        const L = legSpan(B, f);
        if (gr.r) gr = rMax(rMax(gr, rOff(L, gap)), rings[rings.length - 1]);
        else gr = { ...gr, a: Math.max(gr.a, L.a + gap, rings[rings.length - 1].a * 1.02), b: Math.max(gr.b, L.b + gap) };
      }
      rings.push(gr);
    }
    // sleeves follow the arms with ease
    const loose = Math.max(0, kC - 1.08) * 10;
    const sleeves = B.arms.map(A => {
      const tEnd = g.sleeve === 'short' ? 0.46 : 1.97;
      const ease = 0.5 + gap * 0.6 + loose * 0.5;
      const rs = A.rings.filter(r => r.t <= tEnd).map(r => ({ ...r, a: r.a + ease, b: r.b + ease }));
      if (rs[rs.length - 1].t < tEnd) {
        const j = A.rings.findIndex(r => r.t > tEnd), P = A.rings[j - 1], Q = A.rings[j], t = (tEnd - P.t) / (Q.t - P.t);
        const m = { t: tEnd, f: lerp(P.f, Q.f, t), y: lerp(P.y, Q.y, t), a: lerp(P.a, Q.a, t), b: lerp(P.b, Q.b, t), cx: lerp(P.cx, Q.cx, t), cz: lerp(P.cz, Q.cz, t) };
        rs.push({ ...m, a: m.a + ease, b: m.b + ease });
      }
      return { rings: rs, cap: { c: A.S, r: A.rU * 1.05 + ease } };
    });
    return { kind: 'top', rings, sleeves, hemF, topF: rings[0].f };
  }

  function pants(B, p, g, i) {
    const kW = ratio(g.chart.waist[i], p.waist), kH = ratio(g.chart.hips[i], p.hips), chinos = g.style === 'chinos';
    const pelvis = [0.395, 0.44, 0.49, 0.525, 0.55].map(f => grow(ringAt(B.torso, f), f < 0.42 ? kW : f < 0.46 ? lerp(kW, kH, 0.6) : kH));
    const thigh = B.legs[0][0];
    const legs = B.legs.map(L => L.filter(r => r.f <= 0.955).concat([ringAt(L, 0.955)]).filter((r, j, arr) => arr.findIndex(x => Math.abs(x.f - r.f) < 1e-6) === j).map(r => {
      if (r.r) { // scanned legs: the leg's outline plus the chart's ease
        const d = Math.max(MIN_GAP, (kH - 1) * (r.p || polyPerim(r)) / (2 * PI)) + 0.6, mean = thigh.r.reduce((x, y) => x + y, 0) / thigh.r.length;
        let rr = r.r.map(x => x + d);
        if (chinos) rr = rr.map(x => Math.max(x + 0.6, mean * (r.f > 0.7 ? 0.66 : 0.82)));
        else if (r.f > 0.78) rr = rr.map((x, j) => Math.max(r.r[j] + 0.9, x * 0.95));
        const grow2 = Math.max(...rr.map((x, j) => x - r.r[j]));
        return { ...r, r: rr, a: r.a + grow2, b: r.b + grow2 };
      }
      let k = kH; let a = r.a * k + 0.6, b = r.b * k + 0.6;
      if (chinos) { a = Math.max(a + 0.6, thigh.a * (r.f > 0.7 ? 0.66 : 0.82)); b = Math.max(b + 0.6, thigh.b * (r.f > 0.7 ? 0.66 : 0.82)); }
      else if (r.f > 0.78) { a = Math.max(r.a + 0.9, a * 0.95); b = Math.max(r.b + 0.9, b * 0.95); }
      return { ...r, a: Math.max(a, r.a + MIN_GAP), b: Math.max(b, r.b + MIN_GAP) };
    }));
    return { kind: 'pants', pelvis, legs, topF: 0.395, hemF: 0.955 };
  }

  function skirt(B, p, g, i) {
    const kW = ratio(g.chart.waist[i], p.waist), kH = ratio(g.chart.hips[i], p.hips);
    const w = grow(ringAt(B.torso, 0.392), kW), h = grow(ringAt(B.torso, 0.48), kH);
    const rings = [w, grow(ringAt(B.torso, 0.44), lerp(kW, kH, 0.6)), h];
    for (const [f, s] of [[0.55, 1.06], [0.62, 1.13], [0.7, 1.22], [0.765, 1.3]]) rings.push(flare(B, h, f, s, 1));
    return { kind: 'skirt', rings, topF: 0.392, hemF: 0.765 };
  }

  function dress(B, p, g, i) {
    const kC = ratio(g.chart.chest[i], p.chest), kW = ratio(g.chart.waist[i], p.waist), kH = ratio(g.chart.hips[i], p.hips);
    const neckF = B.torso[0].r && B.torso[0].f + 0.006 < LEVELS_TOP[0] ? B.torso[0].f + 0.006 : null;
    const rings = [...(neckF ? [neckF] : []), ...LEVELS_TOP.filter(f => f <= 0.49)].map(f => {
      const k = f < 0.17 ? 1 : f <= 0.272 ? kC : f <= 0.385 ? lerp(kC, kW, (f - 0.272) / 0.113) : lerp(kW, kH, Math.min(1, (f - 0.385) / 0.105));
      return grow(ringAt(B.torso, f), k, f < 0.17 ? 0.9 : MIN_GAP);
    });
    const h = rings[rings.length - 1];
    for (const [f, s] of [[0.56, 1.06], [0.64, 1.13], [0.72, 1.2], [0.775, 1.26]]) rings.push(flare(B, h, f, s, 1));
    const sleeves = top(B, p, { ...g, layer: 'dress', sleeve: 'short', len: 'hip', chart: { chest: g.chart.chest } }, i).sleeves;
    return { kind: 'dress', rings, sleeves, topF: rings[0].f, hemF: 0.775 };
  }

  function garment(B, p, item) {
    const g = item.g, i = item.sizeIdx;
    if (g.layer === 'bottom') return g.style === 'skirt' ? skirt(B, p, g, i) : pants(B, p, g, i);
    if (g.layer === 'dress') return dress(B, p, g, i);
    return top(B, p, g, i);
  }
  const ringPerimeter = r => perimeter(r.a, r.b);
  return { body, garment, ringAt, cut, perimeter, fromC, ringPerimeter, DEPTH, MIN_GAP };
})();
if (typeof module !== 'undefined') module.exports = Body3D;
