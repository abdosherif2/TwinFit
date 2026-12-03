/* =====================================================================
   TwinFit - drape.js
   Cloth drape solver: settles a garment surface on the body the way
   fabric does, instead of copying the skin's shape.

   A garment starts as the skin pushed out by the size chart's ease, so it
   carries every bump of the body (knees, shoulder muscles) and hugs like
   leggings. Here it is relaxed with Position Based Dynamics (Muller et al.
   2007), the same physical terms the neural draping models SNUG (CVPR 2022)
   and HOOD (CVPR 2023) learn from:
     - bending / smoothness : Taubin lambda|mu smoothing (no shrinking)
     - stretch              : edges may not grow past their rest length
     - gravity              : loose fabric falls
     - collision            : nothing goes inside the body or the layer
                              under it (signed distance to the nearest
                              triangle, found through a uniform grid, the
                              same job three-mesh-bvh does with a BVH)
     - anchor               : a weak pull to the start keeps the fit numbers
   Plain JavaScript on typed arrays (no Three.js), so it runs in node tests.
   ===================================================================== */
'use strict';

const Drape = (() => {
  /* ---------- collider: triangles in a uniform grid ---------- */
  function collider(pos, tri, normals, cell = 3) {
    const nt = tri.length / 3, grid = new Map(), bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    const key = (i, j, k) => (i * 73856093) ^ (j * 19349663) ^ (k * 83492791);
    for (let t = 0; t < nt; t++) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let c = 0; c < 3; c++) {
        const v = tri[t * 3 + c] * 3, x = pos[v], y = pos[v + 1], z = pos[v + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
      bb[0] = Math.min(bb[0], x0); bb[1] = Math.min(bb[1], y0); bb[2] = Math.min(bb[2], z0); bb[3] = Math.max(bb[3], x1); bb[4] = Math.max(bb[4], y1); bb[5] = Math.max(bb[5], z1);
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
        for (let j = Math.floor(y0 / cell); j <= Math.floor(y1 / cell); j++)
          for (let k = Math.floor(z0 / cell); k <= Math.floor(z1 / cell); k++) {
            const h = key(i, j, k); let l = grid.get(h); if (!l) grid.set(h, l = []); l.push(t);
          }
    }
    // corner -> triangles, through WELDED corners: a garment has copies of a point along its texture and sleeve
    // seams, and a walk from triangle to triangle must cross them (without this it stuck at the seam, DEF-11)
    const Wd = weld(pos), nv = Wd.n, cnt = new Int32Array(nv + 1);
    for (let i = 0; i < tri.length; i++) cnt[Wd.id[tri[i]] + 1]++;
    for (let v = 0; v < nv; v++) cnt[v + 1] += cnt[v];
    const vt = new Int32Array(tri.length), fill = cnt.slice(0, nv);
    for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) vt[fill[Wd.id[tri[t * 3 + c]]]++] = t;
    return { pos, tri, normals: normals || vertexNormals(pos, tri), grid, cell, key, bb, vtStart: cnt, vt, wid: Wd.id };
  }
  /* the triangle and every triangle sharing a corner with it (about 20): where the nearest one can move in one step */
  function ring(C, t, out) {
    out.length = 0;
    for (let c = 0; c < 3; c++) { const v = C.wid[C.tri[t * 3 + c]]; for (let k = C.vtStart[v]; k < C.vtStart[v + 1]; k++) out.push(C.vt[k]); }
    return out;
  }

  function vertexNormals(pos, tri) {
    const n = new Float32Array(pos.length);
    for (let t = 0; t < tri.length; t += 3) {
      const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const v of [a, b, c]) { n[v] += nx; n[v + 1] += ny; n[v + 2] += nz; }
    }
    for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
    return n;
  }

  /* closest point on triangle t to p (Ericson, Real-Time Collision Detection 5.1.5): writes [x, y, z, u, v, w] */
  const cp = new Float64Array(6);
  function closestOnTri(C, t, px, py, pz) {
    const P = C.pos, ia = C.tri[t * 3] * 3, ib = C.tri[t * 3 + 1] * 3, ic = C.tri[t * 3 + 2] * 3;
    const ax = P[ia], ay = P[ia + 1], az = P[ia + 2], bx = P[ib], by = P[ib + 1], bz = P[ib + 2], cx = P[ic], cy = P[ic + 1], cz = P[ic + 2];
    const abx = bx - ax, aby = by - ay, abz = bz - az, acx = cx - ax, acy = cy - ay, acz = cz - az;
    const apx = px - ax, apy = py - ay, apz = pz - az;
    const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
    const set = (u, v, w) => { cp[0] = ax * u + bx * v + cx * w; cp[1] = ay * u + by * v + cy * w; cp[2] = az * u + bz * v + cz * w; cp[3] = u; cp[4] = v; cp[5] = w; };
    if (d1 <= 0 && d2 <= 0) return set(1, 0, 0);
    const bpx = px - bx, bpy = py - by, bpz = pz - bz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) return set(0, 1, 0);
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return set(1 - v, v, 0); }
    const cpx = px - cx, cpy = py - cy, cpz = pz - cz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
    if (d6 >= 0 && d5 <= d6) return set(0, 0, 1);
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return set(1 - w, 0, w); }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && (d4 - d3) >= 0 && (d5 - d6) >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return set(0, 1 - w, w); }
    const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
    return set(1 - v - w, v, w);
  }

  /* triangles near p, from the grid cells within r */
  function near(C, px, py, pz, r) {
    const out = [], c = C.cell, b = C.bb;
    // a jacket point at the chest is nowhere near the trousers: one box test instead of scanning empty cells
    if (px < b[0] - r || py < b[1] - r || pz < b[2] - r || px > b[3] + r || py > b[4] + r || pz > b[5] + r) return out;
    if (!C.stamp) { C.stamp = new Int32Array(C.tri.length / 3); C.round = 0; }
    const st = C.stamp, round = ++C.round;
    for (let i = Math.floor((px - r) / c); i <= Math.floor((px + r) / c); i++)
      for (let j = Math.floor((py - r) / c); j <= Math.floor((py + r) / c); j++)
        for (let k = Math.floor((pz - r) / c); k <= Math.floor((pz + r) / c); k++) {
          const l = C.grid.get(C.key(i, j, k)); if (l) for (const t of l) if (st[t] !== round) { st[t] = round; out.push(t); }
        }
    return out;
  }
  // nearest triangle within `reach`, growing the search: a hit is only sure when it is no farther than the box
  // searched (a closer triangle could sit just outside it otherwise - 2 % of points took the wrong one before)
  function nearest(C, px, py, pz, reach) {
    for (const r of [1.5, reach]) {
      const l = near(C, px, py, pz, r), s = l.length ? signedDist(C, l, px, py, pz) : null;
      if (s && (Math.abs(s.d) <= r || r >= reach)) return s;
      if (r >= reach) break;
    }
    return null;
  }


  let lastTri = -1; // the triangle the last signedDist call found nearest
  /* signed distance from p to the collider over a list of triangles: { d, nx, ny, nz } (d < 0 inside) */
  function signedDist(C, tris, px, py, pz) {
    let best = Infinity, bt = -1, bu = 0, bv = 0, bw = 0, bx = 0, by = 0, bz = 0;
    for (const t of tris) {
      closestOnTri(C, t, px, py, pz);
      const dx = px - cp[0], dy = py - cp[1], dz = pz - cp[2], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) { best = d2; bt = t; bu = cp[3]; bv = cp[4]; bw = cp[5]; bx = cp[0]; by = cp[1]; bz = cp[2]; }
    }
    if (bt < 0) return null;
    lastTri = bt;
    const N = C.normals, ia = C.tri[bt * 3] * 3, ib = C.tri[bt * 3 + 1] * 3, ic = C.tri[bt * 3 + 2] * 3;
    let nx = N[ia] * bu + N[ib] * bv + N[ic] * bw, ny = N[ia + 1] * bu + N[ib + 1] * bv + N[ic + 1] * bw, nz = N[ia + 2] * bu + N[ib + 2] * bv + N[ic + 2] * bw;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const d = Math.sqrt(best), s = (px - bx) * nx + (py - by) * ny + (pz - bz) * nz >= 0 ? 1 : -1;
    return { d: d * s, nx, ny, nz, x: bx, y: by, z: bz };
  }

  /* ---------- the garment: weld copies (texture seams), edges, neighbours ---------- */
  function weld(pos) {
    const n = pos.length / 3, id = new Int32Array(n), map = new Map(), first = [];
    for (let i = 0; i < n; i++) {
      const k = Math.round(pos[i * 3] * 1000) + ',' + Math.round(pos[i * 3 + 1] * 1000) + ',' + Math.round(pos[i * 3 + 2] * 1000);
      let u = map.get(k); if (u === undefined) { u = first.length; map.set(k, u); first.push(i); }
      id[i] = u;
    }
    return { id, first, n: first.length };
  }

  function topology(index, W) {
    const edgeSet = new Map(), nb = Array.from({ length: W.n }, () => new Set()), edgeTri = new Map();
    for (let t = 0; t < index.length; t += 3) {
      const a = W.id[index[t]], b = W.id[index[t + 1]], c = W.id[index[t + 2]];
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        if (p === q) continue;
        const k = p < q ? p * W.n + q : q * W.n + p;
        edgeTri.set(k, (edgeTri.get(k) || 0) + 1);
        if (!edgeSet.has(k)) edgeSet.set(k, [Math.min(p, q), Math.max(p, q)]);
        nb[p].add(q); nb[q].add(p);
      }
    }
    const boundary = new Uint8Array(W.n);
    for (const [k, c] of edgeTri) if (c === 1) { const [p, q] = edgeSet.get(k); boundary[p] = 1; boundary[q] = 1; }
    const edges = [...edgeSet.values()], E = new Int32Array(edges.length * 2);
    edges.forEach(([p, q], e) => { E[e * 2] = p; E[e * 2 + 1] = q; });
    const nbStart = new Int32Array(W.n + 1); nb.forEach((l, u) => { nbStart[u + 1] = nbStart[u] + l.size; });
    const nbList = new Int32Array(nbStart[W.n]); nb.forEach((l, u) => { let k = nbStart[u]; for (const q of l) nbList[k++] = q; });
    return { edges, E, nb: nb.map(s => Int32Array.from(s)), nbStart, nbList, boundary };
  }

  /* ---------- relax ----------
     geo: { pos: Float32Array (garment vertices, copies allowed), index }
     colliders: [{ C, gap, depth?, ignoreBelow? }]  body first, then the layers under this garment
       depth: contact band (deeper is not a real contact); ignoreBelow: points starting deeper than this are left alone
     opts: { iters, lambda, mu, gravity, anchor, stretch, pin(i) -> 0..1, free(i) -> 0..1 (how much gravity) }
     returns { pos: Float32Array, stats } */
  function relax(geo, colliders, opts = {}) {
    const { iters = 16, lambda = 0.5, mu = -0.53, gravity = 0.05, anchor = 0.03, stretch = 1.03, pin = null, free = null, reach = 3.5, depth = 1.5 } = opts;
    const fx = opts.model ? features(geo, colliders, opts) : null; // learned start: the model's search is reused below
    const W = fx ? fx.W : weld(geo.pos), T = fx ? fx.T : topology(geo.index, W), n = W.n;
    const x = new Float64Array(n * 3), x0 = new Float64Array(n * 3), tmp = new Float64Array(n * 3);
    for (let u = 0; u < n; u++) { const i = W.first[u]; x[u * 3] = x0[u * 3] = geo.pos[i * 3]; x[u * 3 + 1] = x0[u * 3 + 1] = geo.pos[i * 3 + 1]; x[u * 3 + 2] = x0[u * 3 + 2] = geo.pos[i * 3 + 2]; }
    if (fx) x.set(predictWelded(fx, opts.model));
    else if (opts.init) for (let u = 0; u < n; u++) { const i = W.first[u]; x[u * 3] = opts.init[i * 3]; x[u * 3 + 1] = opts.init[i * 3 + 1]; x[u * 3 + 2] = opts.init[i * 3 + 2]; }
    const pinW = new Float64Array(n), freeW = new Float64Array(n);
    for (let u = 0; u < n; u++) { pinW[u] = pin ? pin(W.first[u], x0[u * 3], x0[u * 3 + 1], x0[u * 3 + 2]) : 0; freeW[u] = free ? free(W.first[u], x0[u * 3], x0[u * 3 + 1], x0[u * 3 + 2]) : 1; }
    const E = T.E, ne = E.length / 2, rest = new Float64Array(ne), NS = T.nbStart, NL = T.nbList, bd = T.boundary;
    for (let e = 0; e < ne; e++) { const p = E[e * 2], q = E[e * 2 + 1]; rest[e] = Math.hypot(x[p * 3] - x[q * 3], x[p * 3 + 1] - x[q * 3 + 1], x[p * 3 + 2] - x[q * 3 + 2]); }
    // nearest triangle per vertex and collider: a grid search once, then each step only looks at the triangles
    // around the last nearest one (the cloth moves a few mm per step), which is ~20 tests instead of hundreds
    const best = fx ? fx.best : colliders.map(c => {
      const b = new Int32Array(n).fill(-1);
      for (let u = 0; u < n; u++) { // most cloth is within 2 cm of what it rests on: nearest() looks close first
        const s0 = nearest(c.C, x0[u * 3], x0[u * 3 + 1], x0[u * 3 + 2], reach);
        // a point that starts inside (cloth pinched in an armpit, a shirt tucked under a waistband) is left alone
        // against this collider: pushing it out only moves it into the next thing (the arm), back and forth
        if (s0) b[u] = s0.d < (c.ignoreBelow ?? -0.3) ? -1 : lastTri;
      }
      return b;
    });
    const ringBuf = [];
    const smoothStep = k => {
      for (let u = 0; u < n; u++) {
        const a = NS[u], b = NS[u + 1]; if (a === b || bd[u]) { tmp[u * 3] = x[u * 3]; tmp[u * 3 + 1] = x[u * 3 + 1]; tmp[u * 3 + 2] = x[u * 3 + 2]; continue; }
        let sx = 0, sy = 0, sz = 0; for (let j = a; j < b; j++) { const q = NL[j] * 3; sx += x[q]; sy += x[q + 1]; sz += x[q + 2]; }
        const m = 1 / (b - a), kk = k * (1 - pinW[u]);
        tmp[u * 3] = x[u * 3] + kk * (sx * m - x[u * 3]); tmp[u * 3 + 1] = x[u * 3 + 1] + kk * (sy * m - x[u * 3 + 1]); tmp[u * 3 + 2] = x[u * 3 + 2] + kk * (sz * m - x[u * 3 + 2]);
      }
      x.set(tmp);
    };
    let pushed = 0;
    // a point well clear of a collider can't reach it for a few steps (it moves < 0.25 cm a step): skip it until then
    const wait = colliders.map(() => new Int8Array(n));
    const collide = last => {
      pushed = 0;
      colliders.forEach((c, ci) => {
        const wt = wait[ci];
        for (let u = 0; u < n; u++) {
          const bt = best[ci][u]; if (bt < 0) continue;
          if (wt[u] > 0 && !last) { wt[u]--; continue; }
          let s = signedDist(c.C, ring(c.C, bt, ringBuf), x[u * 3], x[u * 3 + 1], x[u * 3 + 2]); if (!s) continue;
          const rt = lastTri;
          if (last && s.d < c.gap + 0.5) { // where two surfaces meet (armpit, wrist) the walk can hold on to the wrong one: look again
            const s2 = nearest(c.C, x[u * 3], x[u * 3 + 1], x[u * 3 + 2], 1.6);
            if (s2 && Math.abs(s2.d) < Math.abs(s.d)) s = s2; else lastTri = rt;
          }
          best[ci][u] = lastTri; wt[u] = Math.min(6, Math.floor((s.d - c.gap) / 0.25));
          // only a thin band counts as contact: deeper than `depth` is not a real penetration (every layer starts outside
          // the one under it) but the far side of an open edge, e.g. above a waistband, where the sign can't be trusted
          if (s.d < c.gap && s.d > -(c.depth ?? depth)) { const k = c.gap - s.d; x[u * 3] += s.nx * k; x[u * 3 + 1] += s.ny * k; x[u * 3 + 2] += s.nz * k; pushed++; }
        }
      });
    };
    for (let it = 0; it < iters; it++) {
      smoothStep(lambda); smoothStep(mu);                       // bending: smooth without shrinking (Taubin)
      for (let u = 0; u < n; u++) x[u * 3 + 1] -= gravity * freeW[u] * (1 - pinW[u]); // gravity
      for (let rep = 0; rep < 2; rep++) for (let e = 0; e < ne; e++) { // stretch limit
        const p = E[e * 2], q = E[e * 2 + 1];
        const dx = x[q * 3] - x[p * 3], dy = x[q * 3 + 1] - x[p * 3 + 1], dz = x[q * 3 + 2] - x[p * 3 + 2], L2 = dx * dx + dy * dy + dz * dz, Lmax = rest[e] * stretch;
        if (L2 <= Lmax * Lmax) continue;
        const wp = 1 - pinW[p], wq = 1 - pinW[q], ws = wp + wq; if (!ws) continue;
        const L = Math.sqrt(L2), k = (L - Lmax) / L / ws;
        x[p * 3] += dx * k * wp; x[p * 3 + 1] += dy * k * wp; x[p * 3 + 2] += dz * k * wp;
        x[q * 3] -= dx * k * wq; x[q * 3 + 1] -= dy * k * wq; x[q * 3 + 2] -= dz * k * wq;
      }
      for (let u = 0; u < n; u++) { const a = Math.max(anchor, pinW[u]); for (let c = 0; c < 3; c++) x[u * 3 + c] += a * (x0[u * 3 + c] - x[u * 3 + c]); }
      collide(it === iters - 1);                                // hard: last, so nothing ends inside
    }
    const out = new Float32Array(geo.pos.length);
    for (let i = 0; i < geo.pos.length / 3; i++) { const u = W.id[i]; out[i * 3] = x[u * 3]; out[i * 3 + 1] = x[u * 3 + 1]; out[i * 3 + 2] = x[u * 3 + 2]; }
    return { pos: out, weld: W, stats: { vertices: n, edges: ne, pushedLast: pushed } };
  }

  /* ---------- learned drape (AI surrogate) ----------
     A model trained on the solver's own results (tools/train_drape.js, the same
     idea as SNUG/HOOD learning from physics, at the size of this app): from what a
     point can see at the start - how deep it sits in the body or the layer under
     it, how far it sticks out of its neighbours, whether it is pinned or hangs -
     it predicts where the solver will move it. The garment jumps there at once and
     the solver only polishes (a few steps instead of 16).
     Per point, in the frame of the body under it (n = out of the body):
       move = (w . f) n  +  a * L_t  +  b * g_t
     L = Laplacian (mean of neighbours - point), _t = along the body surface, g = gravity */
  const FEATURES = ['inBody', 'inBodyNb', 'inLayer', 'inLayerNb', 'gapBody', 'bulge', 'bulgeNb', 'bulgeAbs', 'pin', 'hang', 'hangNy'];
  function features(geo, colliders, opts = {}) {
    const { gravity = 0.05, pin = null, free = null, reach = 3.5, depth = 1.5 } = opts;
    const W = weld(geo.pos), T = topology(geo.index, W), n = W.n, nf = FEATURES.length;
    const x = new Float64Array(n * 3);
    for (let u = 0; u < n; u++) { const i = W.first[u]; x[u * 3] = geo.pos[i * 3]; x[u * 3 + 1] = geo.pos[i * 3 + 1]; x[u * 3 + 2] = geo.pos[i * 3 + 2]; }
    const Nrm = new Float64Array(n * 3), L = new Float64Array(n * 3), hit = new Uint8Array(n);
    const inB = new Float64Array(n), inL = new Float64Array(n), gapB = new Float64Array(n), Ln = new Float64Array(n);
    const best = colliders.map(() => new Int32Array(n).fill(-1));
    colliders.forEach((c, ci) => {
      for (let u = 0; u < n; u++) {
        const px = x[u * 3], py = x[u * 3 + 1], pz = x[u * 3 + 2];
        const s = nearest(c.C, px, py, pz, reach); if (!s) continue;
        if (s.d < (c.ignoreBelow ?? -0.3)) continue; // the solver leaves these alone
        best[ci][u] = lastTri;
        if (s.d < -(c.depth ?? depth)) continue;
        const h = Math.min(3, Math.max(0, c.gap - s.d));
        if (ci === 0) { inB[u] = h; gapB[u] = Math.min(4, s.d - c.gap); Nrm[u * 3] = s.nx; Nrm[u * 3 + 1] = s.ny; Nrm[u * 3 + 2] = s.nz; hit[u] = 1; }
        else inL[u] = Math.max(inL[u], h);
      }
    });
    for (let u = 0; u < n; u++) {
      const a = T.nbStart[u], b = T.nbStart[u + 1]; if (a === b || T.boundary[u]) continue;
      let sx = 0, sy = 0, sz = 0; for (let j = a; j < b; j++) { const q = T.nbList[j] * 3; sx += x[q]; sy += x[q + 1]; sz += x[q + 2]; }
      const m = 1 / (b - a); L[u * 3] = sx * m - x[u * 3]; L[u * 3 + 1] = sy * m - x[u * 3 + 1]; L[u * 3 + 2] = sz * m - x[u * 3 + 2];
      Ln[u] = L[u * 3] * Nrm[u * 3] + L[u * 3 + 1] * Nrm[u * 3 + 1] + L[u * 3 + 2] * Nrm[u * 3 + 2];
    }
    const nbAvg = v => { const o = new Float64Array(n); for (let u = 0; u < n; u++) { const a = T.nbStart[u], b = T.nbStart[u + 1]; let s = v[u]; for (let j = a; j < b; j++) s += v[T.nbList[j]]; o[u] = s / (b - a + 1); } return o; };
    const nbAvg2 = v => nbAvg(nbAvg(v)); // two rings: 16 smoothing steps reach well past the first ring
    const inBn = nbAvg2(inB), inLn = nbAvg2(inL), Lnn = nbAvg2(Ln);
    const F = new Float64Array(n * nf), pinW = new Float64Array(n), hang = new Float64Array(n);
    for (let u = 0; u < n; u++) {
      const i = W.first[u];
      pinW[u] = pin ? pin(i, x[u * 3], x[u * 3 + 1], x[u * 3 + 2]) : 0;
      hang[u] = gravity * (free ? free(i, x[u * 3], x[u * 3 + 1], x[u * 3 + 2]) : 1) * (1 - pinW[u]);
      const f = [inB[u], inBn[u], inL[u], inLn[u], gapB[u], Ln[u], Lnn[u], Math.abs(Ln[u]), pinW[u], hang[u], hang[u] * Nrm[u * 3 + 1]];
      for (let k = 0; k < nf; k++) F[u * nf + k] = hit[u] ? f[k] : 0;
    }
    return { W, T, n, x, F, Nrm, L, hit, pinW, hang, best };
  }
  // the move a point made, split the way the model predicts it (training targets)
  function targets(fx, pos) {
    const { W, n, x, Nrm } = fx, dn = new Float64Array(n), dt = new Float64Array(n * 3);
    for (let u = 0; u < n; u++) {
      const i = W.first[u], dx = pos[i * 3] - x[u * 3], dy = pos[i * 3 + 1] - x[u * 3 + 1], dz = pos[i * 3 + 2] - x[u * 3 + 2];
      const k = dx * Nrm[u * 3] + dy * Nrm[u * 3 + 1] + dz * Nrm[u * 3 + 2];
      dn[u] = k; dt[u * 3] = dx - k * Nrm[u * 3]; dt[u * 3 + 1] = dy - k * Nrm[u * 3 + 1]; dt[u * 3 + 2] = dz - k * Nrm[u * 3 + 2];
    }
    return { dn, dt };
  }
  // tangential parts of L and of gravity at u
  function tangents(fx, u) {
    const { Nrm, L, hang } = fx, nx = Nrm[u * 3], ny = Nrm[u * 3 + 1], nz = Nrm[u * 3 + 2];
    const l = L[u * 3] * nx + L[u * 3 + 1] * ny + L[u * 3 + 2] * nz;
    const g = -hang[u] * ny; // gravity (0,-hang,0) . n
    return [L[u * 3] - l * nx, L[u * 3 + 1] - l * ny, L[u * 3 + 2] - l * nz, -g * nx, -hang[u] - g * ny, -g * nz];
  }
  function predictWelded(fx, model) {
    const { n, x, F, Nrm, hit } = fx, nf = FEATURES.length, w = model.w, X = new Float64Array(n * 3);
    for (let u = 0; u < n; u++) {
      let k = w[0]; for (let j = 0; j < nf; j++) k += w[j + 1] * F[u * nf + j];
      if (!hit[u]) k = 0;
      const t = tangents(fx, u);
      for (let c = 0; c < 3; c++) X[u * 3 + c] = x[u * 3 + c] + k * Nrm[u * 3 + c] + model.a * t[c] + model.b * t[3 + c];
    }
    return X;
  }
  function predict(geo, colliders, opts, model) {
    const fx = features(geo, colliders, opts), W = fx.W, X = predictWelded(fx, model), out = new Float32Array(geo.pos.length);
    for (let i = 0; i < geo.pos.length / 3; i++) { const u = W.id[i]; out[i * 3] = X[u * 3]; out[i * 3 + 1] = X[u * 3 + 1]; out[i * 3 + 2] = X[u * 3 + 2]; }
    return out;
  }
  // mean distance (cm) between two placements of the same garment
  function gap(posA, posB) { let s = 0; const n = posA.length / 3; for (let i = 0; i < n; i++) s += Math.hypot(posA[i * 3] - posB[i * 3], posA[i * 3 + 1] - posB[i * 3 + 1], posA[i * 3 + 2] - posB[i * 3 + 2]); return s / n; }

  /* ---------- quality measures (tests and the Quality Lab) ---------- */
  function measure(pos, index, C, gap = 0) {
    // penetration: share of vertices closer than gap to the collider; roughness: mean |Laplacian| (cm); stretch: max edge growth
    const W = weld(pos), T = topology(index, W), n = W.n;
    let inside = 0, rough = 0, cnt = 0;
    for (let u = 0; u < n; u++) {
      const i = W.first[u], px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2];
      if (C) { const s = signedDist(C, near(C, px, py, pz, 4), px, py, pz); if (s && s.d < gap - 0.05) inside++; }
      const N = T.nb[u]; if (!N.length || T.boundary[u]) continue;
      let sx = 0, sy = 0, sz = 0; for (const q of N) { const j = W.first[q]; sx += pos[j * 3]; sy += pos[j * 3 + 1]; sz += pos[j * 3 + 2]; }
      rough += Math.hypot(sx / N.length - px, sy / N.length - py, sz / N.length - pz); cnt++;
    }
    return { inside: inside / n, roughness: cnt ? rough / cnt : 0, vertices: n };
  }
  /* ---------- layer order: an inner piece stays under the one put on over it ----------
     Every piece is cut from the same skin, so each garment point knows the skin vertex it came from (src). Where the
     outer piece covers a skin vertex, the inner piece's point from that vertex must stay closer to the skin than the
     outer one by `gap`, or it shows through in streaks (a shirt cuff through a jacket sleeve, DEF-15). Pairing by skin
     vertex, not by nearest surface, keeps a sleeve with its sleeve where the arm hangs next to the body; where the outer
     piece does not cover (the cuff below the sleeve, the collar above the lapels) the inner one is left as it is.
     inner/outer: { pos, src, cover? }; skin: body positions. Moves inner.pos in place; returns how many points moved. */
  function order(inner, outer, skin, gap = 0.3) {
    const nv = skin.length / 3, lim = new Float32Array(nv).fill(Infinity);
    for (let i = 0; i < outer.src.length; i++) {
      if (outer.cover && outer.cover[i] < 0.3) continue;
      const v = outer.src[i]; if (v < 0 || v >= nv) continue;
      const d = Math.hypot(outer.pos[i * 3] - skin[v * 3], outer.pos[i * 3 + 1] - skin[v * 3 + 1], outer.pos[i * 3 + 2] - skin[v * 3 + 2]);
      lim[v] = Math.min(lim[v], d - gap);
    }
    let moved = 0;
    for (let i = 0; i < inner.src.length; i++) {
      const v = inner.src[i]; if (v < 0 || v >= nv || lim[v] === Infinity) continue;
      const dx = inner.pos[i * 3] - skin[v * 3], dy = inner.pos[i * 3 + 1] - skin[v * 3 + 1], dz = inner.pos[i * 3 + 2] - skin[v * 3 + 2], d = Math.hypot(dx, dy, dz);
      if (d <= lim[v] || d < 1e-6) continue;
      const k = Math.max(0.1, lim[v]) / d; // along the line from the skin: never into the body
      inner.pos[i * 3] = skin[v * 3] + dx * k; inner.pos[i * 3 + 1] = skin[v * 3 + 1] + dy * k; inner.pos[i * 3 + 2] = skin[v * 3 + 2] + dz * k; moved++;
    }
    return moved;
  }

  /* ---------- tuck: a piece with no skin pairing (a ring loft, e.g. a long shirt's hem) goes under an outer piece ----------
     Each point outside the outer surface, or closer than `depth` under it, moves to `depth` under it, counting only
     outer surface that faces the same way as the point (out(i): its outward direction): where an arm hangs next to the
     hips, the inside of the jacket sleeve faces the body and must not pull the shirt into the sleeve. */
  function tuck(pos, C, out, { depth = 0.3, band = 2, passes = 2 } = {}) {
    let moved = 0;
    for (let pass = 0; pass < passes; pass++) for (let i = 0; i < pos.length / 3; i++) {
      const px = pos[i * 3], py = pos[i * 3 + 1], pz = pos[i * 3 + 2], l = near(C, px, py, pz, band);
      const s = l.length ? signedDist(C, l, px, py, pz) : null;
      if (!s || s.d <= -depth || s.d > band) continue;
      const o = out(i, px, py, pz); if (s.nx * o[0] + s.ny * o[1] + s.nz * o[2] < 0.5) continue;
      const k = -depth - s.d; pos[i * 3] += s.nx * k; pos[i * 3 + 1] += s.ny * k; pos[i * 3 + 2] += s.nz * k; moved++;
    }
    return moved;
  }

  function maxStretch(pos0, pos1, index) {
    const W = weld(pos0), T = topology(index, W); let m = 0;
    for (const [p, q] of T.edges) {
      const a = W.first[p], b = W.first[q];
      const L0 = Math.hypot(pos0[a * 3] - pos0[b * 3], pos0[a * 3 + 1] - pos0[b * 3 + 1], pos0[a * 3 + 2] - pos0[b * 3 + 2]);
      const L1 = Math.hypot(pos1[a * 3] - pos1[b * 3], pos1[a * 3 + 1] - pos1[b * 3 + 1], pos1[a * 3 + 2] - pos1[b * 3 + 2]);
      if (L0 > 1e-6) m = Math.max(m, L1 / L0);
    }
    return m;
  }

  return { collider, vertexNormals, signedDist, near, relax, order, tuck, measure, maxStretch, weld, FEATURES, features, targets, tangents, predict, gap };
})();

if (typeof module !== 'undefined') module.exports = { Drape };
