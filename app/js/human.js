/* =====================================================================
   TwinFit - human.js
   The realistic 3D body. Starts from the MakeHuman base mesh (CC0,
   js/human_mesh.js) and shapes it to the shopper:
     1. sex and build (BMI) shape targets,
     2. bust / waist / hip shape targets solved so a tape measure
        (convex hull of the cross-section) reads the real measurements,
     3. a final exact correction of what is left (< ~1 cm),
     4. arms lowered from the modelling A-pose to a relaxed stance.
   Then it reads the body like a scanner: cross-sections (rings) for the
   clothes in js/body3d.js, head size for hair, eyes for the face.
   Units: cm, y up from the floor, +z = front, +x = the twin's left.
   ===================================================================== */
'use strict';

const Human = (() => {
  const M = typeof HUMAN_MESH !== 'undefined' ? HUMAN_MESH : null;
  const lerp = (a, b, t) => a + (b - a) * t, clamp01 = t => Math.max(0, Math.min(1, t));
  const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

  function bytes(s) {
    if (typeof atob === 'function') { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
    return Uint8Array.from(Buffer.from(s, 'base64'));
  }
  const dec = (s, T) => { const u = bytes(s); return new T(u.buffer, u.byteOffset, u.byteLength / T.BYTES_PER_ELEMENT); };

  let D = null;
  function data() {
    if (D) return D;
    const targets = {};
    for (const [k, t] of Object.entries(M.targets)) targets[k] = { idx: dec(t.i, Uint16Array), d: dec(t.d, Int16Array), s: t.s };
    D = { pos: dec(M.pos, Float32Array), tri: dec(M.tri, Uint16Array), eyeL: dec(M.eyeL, Uint16Array), eyeR: dec(M.eyeR, Uint16Array), nVert: M.nVert, nBody: M.nBody, joints: M.joints, targets };
    D.armW = armWeights(D.pos);
    D.torsoTri = maskTri(D.tri, i => D.armW[i] < 0.5);
    return D;
  }
  function maskTri(tri, keep) { const m = new Uint8Array(tri.length / 3); for (let t = 0; t < m.length; t++) m[t] = keep(tri[t * 3]) && keep(tri[t * 3 + 1]) && keep(tri[t * 3 + 2]) ? 1 : 0; return m; }

  function joint(P, name, s = 1) {
    const J = D.joints[name], c = [0, 0, 0];
    for (const i of J.v) for (let k = 0; k < 3; k++) c[k] += P[i * 3 + k] / J.v.length;
    return c.map((v, k) => v + J.o[k] * s);
  }
  const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.sqrt(dot(a, a));
  function segDist(p, a, b) { const ab = sub(b, a), t = clamp01(dot(sub(p, a), ab) / dot(ab, ab)); return len(sub(p, a.map((v, i) => v + ab[i] * t))); }

  /* How much each vertex belongs to an arm (0 = torso, 1 = arm), from the A-pose base mesh.
     Soft at the armpit and shoulder so lowering the arms bends the skin instead of tearing it. */
  function armWeights(P) {
    const sides = ['l', 'r'].map(s => {
      const S = joint(P, s + '-shoulder'), E = joint(P, s + '-elbow'), Hd = joint(P, s + '-hand'), F3 = joint(P, s + '-finger-3-4'), F1 = joint(P, s + '-finger-1-3');
      const tip = F3.map((v, i) => v + (F3[i] - Hd[i]) * 0.3), dir = sub(E, S).map(v => v / len(sub(E, S)));
      return { S, E, Hd, tip, F1, dir, sx: Math.sign(S[0]), phiA: Math.atan2(Math.abs(E[0] - S[0]), S[1] - E[1]) };
    });
    // 1. a hard split: the arm is everything along the arm bones past the armpit, close to them
    const seed = new Float32Array(D.nVert), pin = new Uint8Array(D.nVert);
    for (let i = 0; i < D.nVert; i++) {
      const p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], A = p[0] >= 0 === sides[0].sx > 0 ? sides[0] : sides[1];
      const d = Math.min(segDist(p, A.S, A.E), segDist(p, A.E, A.Hd), segDist(p, A.Hd, A.tip), segDist(p, A.Hd, A.F1));
      const along = dot(sub(p, A.S), A.dir), arm = Math.abs(p[0]) > Math.abs(A.S[0]) - 1 && d < 9 && along > 2;
      seed[i] = arm ? 1 : 0;
      // fixed: the arm past mid upper arm, and the body away from the shoulder; everything between is blended
      if ((arm && along > 13) || (!arm && len(sub(p, A.S)) > 17) || i >= D.nBody) pin[i] = 1;
    }
    // 2. blend over the skin itself (neighbour averaging): the weight changes gradually along the surface,
    //    and the side of the chest never takes weight from the inner arm, because the two are not joined across the armpit
    const T = D.tri, deg = new Uint32Array(D.nVert + 1);
    for (let t = 0; t < T.length; t++) deg[T[t] + 1] += 2;
    for (let i = 0; i < D.nVert; i++) deg[i + 1] += deg[i];
    const nb = new Uint32Array(deg[D.nVert]), fill = deg.slice(0, D.nVert);
    for (let t = 0; t < T.length; t += 3) for (let e = 0; e < 3; e++) { const a = T[t + e], b = T[t + (e + 1) % 3], c = T[t + (e + 2) % 3]; nb[fill[a]++] = b; nb[fill[a]++] = c; }
    let w = seed, nx = new Float32Array(D.nVert);
    for (let it = 0; it < 120; it++) {
      for (let i = 0; i < D.nVert; i++) {
        if (pin[i]) { nx[i] = seed[i]; continue; }
        let a = 0; for (let k = deg[i]; k < deg[i + 1]; k++) a += w[nb[k]];
        nx[i] = deg[i + 1] > deg[i] ? a / (deg[i + 1] - deg[i]) : w[i];
      }
      [w, nx] = [nx, w];
    }
    return w;
  }

  function morph(weights) {
    const P = D.pos.slice();
    for (const [k, w] of Object.entries(weights)) {
      if (!w) continue;
      const T = D.targets[k], f = w * T.s;
      for (let n = 0; n < T.idx.length; n++) { const i = T.idx[n] * 3; P[i] += T.d[n * 3] * f; P[i + 1] += T.d[n * 3 + 1] * f; P[i + 2] += T.d[n * 3 + 2] * f; }
    }
    return P;
  }
  function normalise(P, height) { // feet on the floor, scaled to the shopper's height
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i < D.nBody; i++) { const y = P[i * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
    const s = height / (hi - lo);
    for (let i = 0; i < P.length; i += 3) { P[i] *= s; P[i + 1] = (P[i + 1] - lo) * s; P[i + 2] *= s; }
    return s;
  }

  /* -------- the body read like a scanner -------- */
  /* points where the surface crosses height y (x, z); triangles binned by 1 cm of height for speed */
  function slicer(P, mask) {
    const T = D.tri, n = mask.length, lo = new Int32Array(n), hi = new Int32Array(n);
    let top = 0;
    for (let t = 0; t < n; t++) {
      const a = P[T[t * 3] * 3 + 1], b = P[T[t * 3 + 1] * 3 + 1], c = P[T[t * 3 + 2] * 3 + 1];
      lo[t] = Math.max(0, Math.floor(Math.min(a, b, c)) + 1); hi[t] = Math.max(0, Math.floor(Math.max(a, b, c)) + 1); if (hi[t] > top) top = hi[t];
    }
    const start = new Int32Array(top + 2);
    for (let t = 0; t < n; t++) if (mask[t]) for (let k = lo[t]; k <= hi[t]; k++) start[k + 1]++;
    for (let k = 1; k < start.length; k++) start[k] += start[k - 1];
    const fill = start.slice(), list = new Int32Array(start[start.length - 1]);
    for (let t = 0; t < n; t++) if (mask[t]) for (let k = lo[t]; k <= hi[t]; k++) list[fill[k]++] = t;
    const bins = { get: k => { k += 1; return k < 0 || k > top ? [] : list.subarray(start[k], start[k + 1]); } };
    return y => {
      const out = [];
      for (const t of bins.get(Math.floor(y)) || []) for (let e = 0; e < 3; e++) {
        const i = T[t * 3 + e] * 3, j = T[t * 3 + (e + 1) % 3] * 3, a = P[i + 1] - y, b = P[j + 1] - y;
        if ((a < 0) !== (b < 0)) { const u = a / (a - b); out.push([P[i] + (P[j] - P[i]) * u, P[i + 2] + (P[j + 2] - P[i + 2]) * u]); }
      }
      return out;
    };
  }
  function hull(pts) { // convex hull, monotone chain
    if (pts.length < 3) return pts.slice();
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  const hullPerimeter = h => h.reduce((s, q, i) => s + Math.hypot(q[0] - h[(i + 1) % h.length][0], q[1] - h[(i + 1) % h.length][1]), 0);

  function crotchY(P) { // lowest point of the body's midline between the legs
    let c = 1e9; const neck = joint(P, 'neck')[1];
    for (let i = 0; i < D.nBody; i++) if (Math.abs(P[i * 3]) < 0.35 && P[i * 3 + 1] < neck * 0.7 && P[i * 3 + 1] > neck * 0.25 && P[i * 3 + 1] < c) c = P[i * 3 + 1];
    return c;
  }
  /* chest = fullest point of the bust, waist = narrowest, hips = fullest (searched in height bands) */
  function measure(P, H) {
    const cY = crotchY(P), cut = slicer(P, D.torsoTri), pick = (f0, f1, best) => {
      let r = null;
      for (let f = f0; f <= f1 + 1e-9; f += 0.004) { const y = H * (1 - f), c = hullPerimeter(hull(cut(y))); if (!r || best(c, r.c)) r = { y, c }; }
      return r;
    };
    const hipLo = Math.min(0.56, 1 - (cY + H * 0.015) / H);
    return { chest: pick(0.255, 0.31, (a, b) => a > b), waist: pick(0.34, 0.44, (a, b) => a < b), hips: pick(0.45, hipLo, (a, b) => a > b), crotch: cY };
  }

  const KEY = ['chest', 'waist', 'hips'], TARGET = { chest: 'bust-circ', waist: 'waist-circ', hips: 'hips-circ' };
  function weightsFor(p, tw) {
    const sex = p.sex === 1 ? 'male' : 'female', bmi = p.weight / (p.height / 100) ** 2, w = { [sex]: 1 };
    w[`${sex}-fat`] = clamp01((bmi - 23) / 9); w[`${sex}-thin`] = clamp01((21 - bmi) / 4);
    if (p.sex === 1) w['male-muscle'] = 0.25;
    for (const k of KEY) { const v = tw[k]; w[`${TARGET[k]}-incr`] = Math.max(0, v); w[`${TARGET[k]}-decr`] = Math.max(0, -v); }
    return w;
  }

  /* relaxed arms: rotate about the shoulder joint, in the body's front plane, weighted so the shoulder skin bends */
  function rotateAbout(P, i, c, axis, ang) { // Rodrigues rotation of vertex i about the line through c along unit axis
    const x = P[i * 3] - c[0], y = P[i * 3 + 1] - c[1], z = P[i * 3 + 2] - c[2], [kx, ky, kz] = axis, co = Math.cos(ang), si = Math.sin(ang), d = (kx * x + ky * y + kz * z) * (1 - co);
    P[i * 3] = c[0] + x * co + (ky * z - kz * y) * si + kx * d;
    P[i * 3 + 1] = c[1] + y * co + (kz * x - kx * z) * si + ky * d;
    P[i * 3 + 2] = c[2] + z * co + (kx * y - ky * x) * si + kz * d;
  }
  const norm = v => { const l = len(v) || 1; return v.map(x => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  /* relaxed stance from the modelling A-pose: arms lowered at the shoulder, elbows nearly straight, legs a little closer */
  function relax(P, s, deg) {
    const angle = deg * Math.PI / 180;
    for (const side of ['l', 'r']) {
      const Sx = joint(P, side + '-shoulder', s), sx = Math.sign(Sx[0]);
      for (let i = 0; i < D.nVert; i++) {
        const w = D.armW[i]; if (!w || Math.sign(P[i * 3]) !== sx) continue;
        const a = -sx * angle * w, c = Math.cos(a), sn = Math.sin(a), x = P[i * 3] - Sx[0], y = P[i * 3 + 1] - Sx[1];
        P[i * 3] = Sx[0] + x * c - y * sn; P[i * 3 + 1] = Sx[1] + x * sn + y * c;
      }
      // elbow: turn the forearm back toward the line of the upper arm (a slight natural bend stays)
      const S = joint(P, side + '-shoulder', s), E = joint(P, side + '-elbow', s), Hd = joint(P, side + '-hand', s);
      const up = norm(sub(E, S)), fo = norm(sub(Hd, E)), axis = norm(cross(fo, up)), bend = Math.acos(Math.max(-1, Math.min(1, dot(up, fo)))) - 0.17;
      if (bend > 0.02) for (let i = 0; i < D.nVert; i++) {
        const w = D.armW[i]; if (w < 0.5 || Math.sign(P[i * 3]) !== sx) continue;
        const al = dot(sub([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], E), fo), k = smooth(-3, 3, al) * w;
        if (k > 0) rotateAbout(P, i, E, axis, bend * k);
      }
    }
    // legs: a few degrees inward at the hip joint
    for (const side of ['l', 'r']) {
      const Hj = joint(P, side + '-upper-leg', s), sx = Math.sign(Hj[0]), cr = Hj[1];
      for (let i = 0; i < D.nBody; i++) {
        if (Math.sign(P[i * 3]) !== sx || D.armW[i] > 0.5) continue;
        const k = 1 - smooth(cr - 9, cr + 2, P[i * 3 + 1]); if (!k) continue;
        const a = -sx * 0.055 * k, c = Math.cos(a), sn = Math.sin(a), x = P[i * 3] - Hj[0], y = P[i * 3 + 1] - Hj[1];
        P[i * 3] = Hj[0] + x * c - y * sn; P[i * 3 + 1] = Hj[1] + x * sn + y * c;
      }
    }
  }
  const cache = new Map();
  function fit(p, opts = {}) {
    data();
    const key = [p.sex, p.height, p.weight, p.chest, p.waist, p.hips, p.shoulder, opts.armAngle].join('|');
    if (cache.has(key)) return cache.get(key);
    const H = p.height, tw = { chest: 0, waist: 0, hips: 0 };
    // arms hang a little further out on a full chest (as they do: the arm rests on the side instead of sinking into it)
    const armAngle = 32 - 10 * clamp01((p.chest / p.height - 0.56) / 0.18);
    // levels found once; while solving, the tape is read only at those three heights (one pass over the mesh)
    const quick = (P, ys) => {
      const pts = ys.map(() => []), T = D.tri, mask = D.torsoTri;
      for (let t = 0; t < mask.length; t++) {
        if (!mask[t]) continue;
        for (let e = 0; e < 3; e++) {
          const i = T[t * 3 + e] * 3, j = T[t * 3 + (e + 1) % 3] * 3;
          for (let q = 0; q < ys.length; q++) { const a = P[i + 1] - ys[q], b = P[j + 1] - ys[q]; if ((a < 0) !== (b < 0)) { const u = a / (a - b); pts[q].push([P[i] + (P[j] - P[i]) * u, P[i + 2] + (P[j + 2] - P[i + 2]) * u]); } }
        }
      }
      return pts.map(x => hullPerimeter(hull(x)));
    };
    const build = full => { const P = morph(weightsFor(p, tw)); const s = normalise(P, H); relax(P, s, opts.armAngle ?? armAngle); return { P, s, m: full ? measure(P, H) : null }; };
    let cur = build(true);
    const ys = KEY.map(q => cur.m[q].y), read = P => Object.fromEntries(quick(P, ys).map((c, i) => [KEY[i], c]));
    let now = read(cur.P);
    const slope = {};
    for (const k of KEY) { tw[k] = 0.5; slope[k] = Math.max(2, (read(build().P)[k] - now[k]) / 0.5); tw[k] = 0; }
    for (let it = 0; it < 3; it++) {
      for (const k of KEY) tw[k] = Math.max(-1, Math.min(1, tw[k] + (p[k] - now[k]) / slope[k]));
      cur = build(it === 2); if (it < 2) now = read(cur.P);
    }
    const { P, s } = cur; let m = cur.m;
    // exact correction: scale each cross-section about the body's centre line, smoothly by height (twice: the armpit skin follows the arm a little)
    const top = joint(P, 'l-shoulder', s)[1], low = m.crotch - H * 0.04;
    const cz = (() => { let a = 0, n = 0; for (let i = 0; i < D.nBody; i++) { const y = P[i * 3 + 1]; if (y < m.chest.y && y > m.hips.y && D.armW[i] < 0.5) { a += P[i * 3 + 2]; n++; } } return a / n; })();
    for (let pass = 0; pass < 2; pass++) {
      const got = read(P), k = Object.fromEntries(KEY.map(q => [q, p[q] / got[q]]));
      const knots = [[top, 1], [m.chest.y, k.chest], [m.waist.y, k.waist], [m.hips.y, k.hips], [low, 1]];
      const kAt = y => { if (y >= knots[0][0] || y <= knots[4][0]) return 1; let i = 0; while (knots[i + 1][0] > y) i++; const [y0, k0] = knots[i], [y1, k1] = knots[i + 1]; return lerp(k0, k1, smooth(0, 1, (y0 - y) / (y0 - y1))); };
      for (let i = 0; i < D.nVert; i++) {
        const kk = 1 + (kAt(P[i * 3 + 1]) - 1) * (1 - D.armW[i]);
        if (kk !== 1) { P[i * 3] *= kk; P[i * 3 + 2] = cz + (P[i * 3 + 2] - cz) * kk; }
      }
    }
    { const got = read(P); m = { ...m }; for (const q of KEY) m[q] = { y: m[q].y, c: got[q] }; }
    const out = scan(P, p, s, m);
    if (cache.size > 12) cache.delete(cache.keys().next().value);
    cache.set(key, out);
    return out;
  }

  /* A cross-section: its outline as polar radii r[j] at angle 2πj/NR around (cx, cz) (x = cx - r cos, z = cz + r sin: j = NR/4 is the front),
     the ellipse that encloses it (a, b, for simple uses) and p = tape perimeter (convex hull). */
  const NR = 64;
  function polar(h, cx, cz) {
    const r = new Array(NR);
    for (let j = 0; j < NR; j++) {
      const t = 2 * Math.PI * j / NR, dx = -Math.cos(t), dz = Math.sin(t); let best = 0;
      for (let i = 0; i < h.length; i++) {
        const [x1, z1] = h[i], [x2, z2] = h[(i + 1) % h.length], ex = x2 - x1, ez = z2 - z1, den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const u = ((x1 - cx) * ez - (z1 - cz) * ex) / den, v = ((x1 - cx) * dz - (z1 - cz) * dx) / den;
        if (u > 0 && v >= -1e-6 && v <= 1 + 1e-6 && u > best) best = u;
      }
      r[j] = Math.max(0.3, best);
    }
    return r;
  }
  function ringOf(pts, f, y) {
    if (pts.length < 3) return null;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2; let a = Math.max(0.3, (x1 - x0) / 2), b = Math.max(0.3, (z1 - z0) / 2), sc = 1;
    for (const [x, z] of pts) sc = Math.max(sc, Math.hypot((x - cx) / a, (z - cz) / b));
    const h = hull(pts);
    return { f, y, cx, cz, a: a * sc, b: b * sc, p: hullPerimeter(h), r: polar(h, cx, cz) };
  }

  function scan(P, p, s, m) {
    const H = p.height, Y = f => H * (1 - f), F = y => 1 - y / H, cutAt = slicer(P, D.torsoTri);
    const J = n => joint(P, n, s);
    const neck = J('neck'), crotchF = F(m.crotch);
    // torso rings, neck to crotch
    const torso = [];
    for (let f = Math.max(0.1, F(neck[1]) + 0.012); f < crotchF - 0.004; f += 0.01) { const r = ringOf(cutAt(Y(f)), f, Y(f)); if (r) torso.push(r); }
    // legs: the two cross-sections below the crotch, split by side
    const legs = [-1, 1].map(sd => {
      const out = [];
      for (let f = crotchF + 0.008; f <= 0.965; f += 0.025) { const r = ringOf(cutAt(Y(f)).filter(q => q[0] * sd > 0), f, Y(f)); if (r) out.push(r); }
      return out;
    });
    // arms: joints and radii from the arm vertices
    const arms = [['r', -1], ['l', 1]].map(([sd, side]) => {
      const S = J(sd + '-shoulder'), E = J(sd + '-elbow'), W = J(sd + '-hand');
      const at = t => t <= 1 ? S.map((v, i) => lerp(v, E[i], t)) : E.map((v, i) => lerp(v, W[i], t - 1));
      const radius = t => {
        const c = at(t), a = t <= 1 ? S : E, b = t <= 1 ? E : W, ab = sub(b, a), L = len(ab), dir = ab.map(v => v / L);
        const ds = [];
        for (let i = 0; i < D.nBody; i++) {
          if (D.armW[i] < 0.6 || Math.sign(P[i * 3]) !== side) continue;
          const q = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], rel = sub(q, c), al = dot(rel, dir);
          if (Math.abs(al) < 2) ds.push(Math.sqrt(Math.max(0, dot(rel, rel) - al * al)));
        }
        ds.sort((x, y) => x - y);
        return ds.length ? ds[Math.floor(ds.length * 0.95)] : 3;
      };
      const rings = [0, 0.5, 1, 1.35, 2].map(t => { const c = at(t), r = radius(t === 0 ? 0.12 : t); return { t, f: F(c[1]), y: c[1], a: r, b: r * 0.95, cx: c[0], cz: c[2] }; });
      return { side, S, E, W, rings, rU: rings[1].a, rW: rings[4].a };
    });
    // head: from the vertices above the jaw
    const hd = J('head'), nk = neck, cut = lerp(nk[1], hd[1], 0.55);
    let x0 = 1e9, x1 = -1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < D.nBody; i++) { const y = P[i * 3 + 1]; if (y < cut) continue; const x = P[i * 3], z = P[i * 3 + 2]; if (Math.abs(x) > 15) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const ry = (y1 - lerp(nk[1], hd[1], 0.2)) / 2;
    const head = { cy: y1 - ry, rx: (x1 - x0) / 2 * 0.86, ry, rz: (z1 - z0) / 2 * 0.9, cz: (z0 + z1) / 2 - 0.6, top: y1 };
    const eye = tri => { const c = [0, 0, 0], seen = new Set(tri); for (const i of seen) for (let k = 0; k < 3; k++) c[k] += P[i * 3 + k] / seen.size; let r = 0; for (const i of seen) r = Math.max(r, Math.hypot(P[i * 3] - c[0], P[i * 3 + 1] - c[1], P[i * 3 + 2] - c[2])); return { c, r }; };
    const feet = [-1, 1].map(sd => { // feet boxes for shoes
      const ank = J((sd < 0 ? 'r' : 'l') + '-ankle'); let b = [1e9, -1e9, 1e9, -1e9, -1e9];
      for (let i = 0; i < D.nBody; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (y > ank[1] + 1 || x * sd <= 0) continue; b = [Math.min(b[0], x), Math.max(b[1], x), Math.min(b[2], z), Math.max(b[3], z), Math.max(b[4], y)]; }
      return { x0: b[0], x1: b[1], z0: b[2], z1: b[3], top: b[4], ankle: ank };
    });
    return {
      real: true, H, male: p.sex === 1, Y, torso, legs, arms, head, crotchF, measured: { chest: m.chest.c, waist: m.waist.c, hips: m.hips.c },
      levels: { chest: F(m.chest.y), waist: F(m.waist.y), hips: F(m.hips.y) },
      mesh: { pos: P, tri: D.tri, nBody: D.nBody, eyeL: D.eyeL, eyeR: D.eyeR, armW: D.armW },
      eyes: [eye(D.eyeR), eye(D.eyeL)], mouth: null, chin: chinOf(P, nk, hd, head), feet, neck: nk
    };
  }
  function chinOf(P, nk, hd, head) { // lowest midline point that still faces forward (below it the jaw turns back to the neck)
    let nose = null, best = null; const zMin = head.cz + head.rz * 0.6;
    for (let i = 0; i < D.nBody; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (Math.abs(x) > 0.6 || y < nk[1] || y > hd[1] - 1) continue; if (!nose || z > nose[2]) nose = [x, y, z]; }
    for (let i = 0; i < D.nBody; i++) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (Math.abs(x) > 0.6 || y < nk[1] || y > nose[1] || z < zMin) continue; if (!best || y < best[1]) best = [x, y, z]; }
    return best || nose;
  }

  return { available: !!M, NR, polar, fit, tape: (P, y) => hullPerimeter(hull(slicer(P, data().torsoTri)(y))), hull, hullPerimeter, data: () => data() };
})();
if (typeof module !== 'undefined') module.exports = Human;
