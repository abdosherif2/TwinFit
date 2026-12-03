/* =====================================================================
   TwinFit - avatar.js
   Draws the customer body twin and the clothes on it (SVG, front view).
   Every width comes from the twin's measurements and each garment's size
   chart, so a size that is too small looks too small.
   Style: studio-lit fashion illustration. Each limb is a tapered tube with
   cylinder shading; clothes get seams, folds and fabric details.
   Uses Fit.geometry, shade() and smoothClosed() from fit.js.
   ===================================================================== */
'use strict';

const Avatar = (() => {
  const f2 = v => (+v).toFixed(1);
  const lerp = (a, b, t) => a + (b - a) * t;
  // legs: [height fraction, outer edge, inner edge] as fractions of hip half-width (left leg)
  const LEG = [
    [0.50, 0.99, 0.03], [0.58, 0.94, 0.04], [0.66, 0.80, 0.08], [0.715, 0.67, 0.09],
    [0.78, 0.69, 0.10], [0.86, 0.57, 0.11], [0.935, 0.45, 0.08], [0.955, 0.43, 0.07]
  ];
  const legAt = f => { // { c: centre x (left leg, negative), h: half width } in hip units
    let i = 0; while (i < LEG.length - 2 && LEG[i + 1][0] < f) i++;
    const [fa, oa, ia] = LEG[i], [fb, ob, ib] = LEG[i + 1], t = Math.max(0, Math.min(1, (f - fa) / (fb - fa)));
    const o = lerp(oa, ob, t), n = lerp(ia, ib, t);
    return { c: -(o + n) / 2, h: (o - n) / 2 };
  };
  const path = (pts, t = 0.35) => smoothClosed(pts, t);
  const toPx = (G, pts) => pts.map(([x, f]) => [x, G.Y(f)]);
  const mirrorX = pts => pts.slice().reverse().map(([x, y]) => [-x, y]);

  /* A tapered tube along pts with widths ws (an arm, a sleeve). */
  function tube(pts, ws, capStart = 0.4, capEnd = 0.4) {
    const L = [], R = [];
    const dir = (i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy) || 1;
      return [dx / n, dy / n];
    };
    pts.forEach((p, i) => {
      const [dx, dy] = dir(i), h = ws[i] / 2;
      L.push([p[0] - dy * h, p[1] + dx * h]); R.push([p[0] + dy * h, p[1] - dx * h]);
    });
    const n = pts.length - 1, [ex, ey] = dir(n), [sx, sy] = dir(0);
    const end = capEnd ? [[pts[n][0] + ex * ws[n] * capEnd, pts[n][1] + ey * ws[n] * capEnd]] : [];
    const start = capStart ? [[pts[0][0] - sx * ws[0] * capStart, pts[0][1] - sy * ws[0] * capStart]] : [];
    return path([...L, ...end, ...R.reverse(), ...start], 0.32);
  }

  /* ---------------- the body ---------------- */
  function bodyFrame(G) {
    const sh = G.shoulder, ch = G.chest, wa = G.waist, hp = G.hips, nk = G.neck * 0.72;
    const bulk = G.upperArm / 23;
    const arm = sx => ({
      S: [sx * (sh - 9), G.Y(0.196)], E: [sx * (Math.max(ch, wa + 6) + 11), G.Y(0.365)],
      W: [sx * (hp + 9), G.Y(0.49)], ws: [22 * bulk, 17.5 * bulk, 15.5 * bulk, 10.5 * bulk]
    });
    return { sh, ch, wa, hp, nk, bulk, arms: { L: arm(-1), R: arm(1) } };
  }
  const armPts = a => [a.S, [lerp(a.S[0], a.E[0], 0.5), lerp(a.S[1], a.E[1], 0.5)], a.E, a.W];

  function torsoOutline(G, F) {
    const { sh, ch, wa, hp, nk } = F;
    const left = [[-nk, 0.13], [-nk, 0.148], [-(nk + (sh - nk) * 0.55), 0.162], [-sh * 0.94, 0.178], [-sh, 0.2],
      [-ch * 1.02, 0.236], [-ch, 0.275], [-(ch * 0.45 + wa * 0.55), 0.33], [-wa, 0.385],
      [-(wa * 0.4 + hp * 0.6), 0.44], [-hp, 0.49], [-hp * 0.97, 0.525], [-hp * 0.4, 0.548]];
    return toPx(G, [...left, ...mirrorX(left)]);
  }
  function legOutline(G, F, side) {
    const hp = F.hp, outer = LEG.map(([f, o]) => [side * o * hp, f]), inner = LEG.map(([f, , i]) => [side * i * hp, f]).reverse();
    return toPx(G, [...outer, ...inner, [side * 0.02 * hp, 0.53]]);
  }
  function hand(G, a, skin, skinD, uid) {
    const [wx, wy] = a.W, [ex, ey] = a.E, ang = Math.atan2(wy - ey, wx - ex) * 180 / Math.PI - 90;
    const L = G.figH * 0.082, w = a.ws[3] * 1.55, side = Math.sign(wx);
    const pts = [[-w * 0.42, -3], [-w * 0.52, L * 0.32], [-w * 0.44, L * 0.72], [-w * 0.2, L], [w * 0.12, L * 0.98], [w * 0.4, L * 0.72], [w * 0.5, L * 0.3], [w * 0.42, -3]]
      .map(([x, y]) => [x * side, y]);
    const thumb = [[w * 0.42 * -side, L * 0.1], [w * 0.75 * -side, L * 0.42], [w * 0.5 * -side, L * 0.55]];
    return `<g transform="translate(${f2(wx)},${f2(wy)}) rotate(${f2(ang)})">` +
      `<path d="M${f2(thumb[0][0])},${f2(thumb[0][1])} Q${f2(thumb[1][0])},${f2(thumb[1][1])} ${f2(thumb[2][0])},${f2(thumb[2][1])}" stroke="${skinD}" stroke-width="${f2(w * 0.32)}" stroke-linecap="round" fill="none"/>` +
      `<path d="${path(pts, 0.4)}" fill="${skin}"/><path d="${path(pts, 0.4)}" fill="url(#${uid}cyl)" opacity=".8"/>` +
      `<path d="M${f2(-w * 0.12 * side)},${f2(L * 0.6)} l0,${f2(L * 0.32)} M${f2(w * 0.12 * side)},${f2(L * 0.6)} l0,${f2(L * 0.3)}" stroke="${skinD}" stroke-opacity=".45" stroke-width=".8"/></g>`;
  }
  function shoes(G, F, uid) {
    let s = '';
    for (const side of [-1, 1]) {
      const c = side * F.hp * 0.25, w = F.hp * 0.5;
      const pts = toPx(G, [[c - w * 0.34, 0.951], [c + w * 0.34, 0.951], [c + w * 0.55, 0.982], [c + w * 0.52, 0.997], [c - w * 0.52, 0.997], [c - w * 0.55, 0.982]]);
      s += `<path d="${path(pts, 0.3)}" fill="#f3f1ec" stroke="#c9c3b8" stroke-width=".8"/>` +
        `<path d="${path(pts, 0.3)}" fill="url(#${uid}cyl)" opacity=".5"/>` +
        `<rect x="${f2(c - w * 0.53)}" y="${f2(G.Y(0.99))}" width="${f2(w * 1.06)}" height="${f2(G.Y(0.999) - G.Y(0.99))}" rx="2" fill="#d8d2c6"/>` +
        `<path d="M${f2(c - w * 0.2)},${f2(G.Y(0.962))} h${f2(w * 0.4)} M${f2(c - w * 0.22)},${f2(G.Y(0.97))} h${f2(w * 0.44)}" stroke="#bdb5a8" stroke-width="1"/>`;
    }
    return s;
  }
  function faceFeatures(hy, hrx, hry, hair, skinD) { // drawn face when there is no photo face
    let s = '';
    for (const sx of [-1, 1]) {
      const ex = sx * hrx * 0.4, ey = hy + hry * 0.06;
      s += `<ellipse cx="${f2(ex)}" cy="${f2(ey)}" rx="${f2(hrx * 0.17)}" ry="${f2(hry * 0.075)}" fill="#fbfaf8"/>` +
        `<circle cx="${f2(ex)}" cy="${f2(ey)}" r="${f2(hry * 0.068)}" fill="#3d2b22"/><circle cx="${f2(ex)}" cy="${f2(ey)}" r="${f2(hry * 0.03)}" fill="#120c09"/>` +
        `<circle cx="${f2(ex + hrx * 0.04)}" cy="${f2(ey - hry * 0.025)}" r="${f2(hry * 0.018)}" fill="#fff"/>` +
        `<path d="M${f2(ex - sx * hrx * 0.2)},${f2(ey - hry * 0.11)} Q${f2(ex)},${f2(ey - hry * 0.2)} ${f2(ex + sx * hrx * 0.22)},${f2(ey - hry * 0.13)}" stroke="${shade(hair, -0.1)}" stroke-width="${f2(hry * 0.045)}" stroke-linecap="round" fill="none"/>` +
        `<ellipse cx="${f2(sx * hrx * 0.52)}" cy="${f2(hy + hry * 0.38)}" rx="${f2(hrx * 0.2)}" ry="${f2(hry * 0.09)}" fill="#e0726a" opacity=".12"/>`;
    }
    s += `<path d="M${f2(-hrx * 0.05)},${f2(hy + hry * 0.12)} Q${f2(-hrx * 0.13)},${f2(hy + hry * 0.38)} ${f2(-hrx * 0.02)},${f2(hy + hry * 0.42)} Q${f2(hrx * 0.08)},${f2(hy + hry * 0.44)} ${f2(hrx * 0.12)},${f2(hy + hry * 0.4)}" stroke="${skinD}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`;
    s += `<path d="M${f2(-hrx * 0.28)},${f2(hy + hry * 0.6)} Q0,${f2(hy + hry * 0.72)} ${f2(hrx * 0.28)},${f2(hy + hry * 0.6)}" stroke="#a9524f" stroke-width="${f2(hry * 0.05)}" fill="none" stroke-linecap="round"/>` +
      `<path d="M${f2(-hrx * 0.2)},${f2(hy + hry * 0.64)} Q0,${f2(hy + hry * 0.7)} ${f2(hrx * 0.2)},${f2(hy + hry * 0.64)}" stroke="#fff" stroke-opacity=".35" stroke-width=".8" fill="none"/>`;
    return s;
  }

  /* Hair styles, beard and glasses: the choices popular avatar makers offer. */
  const HAIR_STYLES = ['short', 'long', 'curly', 'bun', 'buzz', 'bald'];
  function hairFront(hy, hrx, hry, hair, look, uid) {
    const hTop = hy - hry * 1.06, st = look.hair;
    if (st === 'bald') return '';
    let pts;
    if (st === 'buzz') return `<path d="${path([[-hrx * 1.0, hy - hry * 0.1], [-hrx * 0.92, hy - hry * 0.62], [0, hy - hry * 1.02], [hrx * 0.92, hy - hry * 0.62], [hrx, hy - hry * 0.1], [hrx * 0.9, hy - hry * 0.35], [0, hy - hry * 0.7], [-hrx * 0.9, hy - hry * 0.35]], 0.4)}" fill="${hair}" opacity=".78"/>`;
    if (st === 'long') pts = [[-hrx * 1.12, hy + hry * 0.75], [-hrx * 1.16, hy - hry * 0.2], [-hrx * 0.85, hTop + hry * 0.18], [0, hTop], [hrx * 0.85, hTop + hry * 0.18], [hrx * 1.16, hy - hry * 0.2], [hrx * 1.12, hy + hry * 0.75],
      [hrx * 0.9, hy + hry * 0.7], [hrx * 0.88, hy - hry * 0.2], [hrx * 0.35, hy - hry * 0.62], [-hrx * 0.2, hy - hry * 0.52], [-hrx * 0.88, hy - hry * 0.2], [-hrx * 0.9, hy + hry * 0.7]];
    else pts = [[-hrx * 1.03, hy - hry * 0.02], [-hrx * 1.06, hy - hry * 0.55], [-hrx * 0.7, hTop + hry * 0.1], [0, hTop], [hrx * 0.7, hTop + hry * 0.1], [hrx * 1.06, hy - hry * 0.55], [hrx * 1.03, hy - hry * 0.02],
      [hrx * 0.93, hy - hry * 0.08], [hrx * 0.85, hy - hry * 0.48], [hrx * 0.4, hy - hry * 0.64], [-hrx * 0.4, hy - hry * 0.64], [-hrx * 0.85, hy - hry * 0.48], [-hrx * 0.93, hy - hry * 0.08]];
    let s = `<path d="${path(pts, 0.38)}" fill="${hair}"/><path d="${path(pts, 0.38)}" fill="url(#${uid}hairL)"/>`;
    if (st === 'curly') for (let k = 0; k <= 8; k++) { // curls around the hairline and crown
      const a = Math.PI * (1.05 + k * 0.9 / 8), r = hry * 0.2;
      s += `<circle cx="${f2(Math.cos(a) * hrx * 1.02)}" cy="${f2(hy - hry * 0.25 + Math.sin(a) * hry * 0.85)}" r="${f2(r)}" fill="${hair}"/><circle cx="${f2(Math.cos(a) * hrx * 1.02 - r * 0.3)}" cy="${f2(hy - hry * 0.25 + Math.sin(a) * hry * 0.85 - r * 0.3)}" r="${f2(r * 0.4)}" fill="#fff" opacity=".1"/>`;
    }
    if (st === 'bun') s += `<circle cx="0" cy="${f2(hTop - hry * 0.18)}" r="${f2(hry * 0.3)}" fill="${hair}"/><circle cx="0" cy="${f2(hTop - hry * 0.18)}" r="${f2(hry * 0.3)}" fill="url(#${uid}hairL)"/><path d="M${f2(-hry * 0.2)},${f2(hTop - hry * 0.02)} h${f2(hry * 0.4)}" stroke="${shade(hair, -0.3)}" stroke-width="2"/>`;
    return s + `<path d="M${f2(-hrx * 0.5)},${f2(hTop + hry * 0.2)} Q0,${f2(hTop + hry * 0.06)} ${f2(hrx * 0.45)},${f2(hTop + hry * 0.22)}" stroke="#fff" stroke-opacity=".18" stroke-width="1.4" fill="none"/>`;
  }
  function extras(hy, hrx, hry, hair, look) { // beard and glasses on the drawn face
    let s = '';
    if (look.beard !== 'none') {
      const full = look.beard === 'full';
      const jaw = [[-hrx * 0.98, hy + hry * (full ? -0.05 : 0.1)], [-hrx * 0.9, hy + hry * 0.5], [-hrx * 0.5, hy + hry * 0.9], [0, hy + hry * (full ? 1.12 : 1.0)], [hrx * 0.5, hy + hry * 0.9], [hrx * 0.9, hy + hry * 0.5], [hrx * 0.98, hy + hry * (full ? -0.05 : 0.1)],
        [hrx * 0.82, hy + hry * 0.25], [hrx * 0.4, hy + hry * 0.5], [0, hy + hry * 0.5], [-hrx * 0.4, hy + hry * 0.5], [-hrx * 0.82, hy + hry * 0.25]];
      s += `<path d="${path(jaw, 0.35)}" fill="${hair}" opacity="${full ? 0.95 : 0.4}"/>`;
      if (full) s += `<ellipse cx="0" cy="${f2(hy + hry * 0.64)}" rx="${f2(hrx * 0.3)}" ry="${f2(hry * 0.09)}" fill="#a9524f"/>`;
    }
    if (look.glasses) {
      const y = hy + hry * 0.06, w = hrx * 0.36, h = hry * 0.24;
      for (const sx of [-1, 1]) s += `<rect x="${f2(sx * hrx * 0.4 - w / 2)}" y="${f2(y - h / 2)}" width="${f2(w)}" height="${f2(h)}" rx="${f2(h * 0.35)}" fill="#fff" fill-opacity=".12" stroke="#1d1a18" stroke-width="1.6"/>` +
        `<path d="M${f2(sx * (hrx * 0.4 + w / 2))},${f2(y - h * 0.2)} L${f2(sx * hrx * 0.98)},${f2(y - h * 0.3)}" stroke="#1d1a18" stroke-width="1.4"/>`;
      s += `<path d="M${f2(-hrx * 0.4 + w / 2)},${f2(y - h * 0.15)} Q0,${f2(y - h * 0.45)} ${f2(hrx * 0.4 - w / 2)},${f2(y - h * 0.15)}" stroke="#1d1a18" stroke-width="1.4" fill="none"/>`;
    }
    return s;
  }

  /* ---------------- garments ---------------- */
  const W = c => c * 0.517;
  const NECK_DROP = { tee: 0.168, polo: 0.162, shirt: 0.16, sweater: 0.163, hoodie: 0.166, blazer: 0.15, jacket: 0.152, coat: 0.15 };
  function topShape(G, F, g, sizeIdx, profile) {
    const gChest = Math.max(F.ch + 2, W(g.chart.chest[sizeIdx]));
    const easeRatio = g.chart.chest[sizeIdx] / profile.chest;
    const gWaist = g.chart.waist ? Math.max(F.wa + 2, W(g.chart.waist[sizeIdx])) : Math.max(F.wa + 4, gChest * (g.style === 'sweater' ? 0.88 : 0.94));
    const hemF = g.len === 'waist' ? 0.43 : g.len === 'knee' ? 0.70 : 0.515;
    const gHem = g.len === 'knee' ? Math.max(F.hp + 7, gWaist) * 1.12 : Math.max(F.hp + 3, gWaist * 1.02) * (g.len === 'waist' ? 0.97 : 1);
    const sh = F.sh * Math.min(1.12, Math.max(1, 0.55 + easeRatio * 0.45)) + 2 + (g.layer === 'outer' ? 3 : 0);
    const nk = F.nk + (g.layer === 'outer' ? 5 : 3);
    const left = [[-nk, 0.146], [-(nk + (sh - nk) * 0.55), 0.162], [-sh * 0.95, 0.178], [-sh - 1, 0.2], [-gChest - 1, 0.24], [-gChest, 0.285], [-gWaist, 0.385]];
    if (g.len === 'knee') left.push([-Math.max(F.hp + 6, gWaist), 0.49], [-(gHem * 0.97), 0.62]);
    else if (hemF > 0.47) left.push([-(gWaist * 0.4 + gHem * 0.6), 0.45]);
    left.push([-gHem, hemF - 0.008], [-gHem * 0.97, hemF]);
    const drop = NECK_DROP[g.style] || 0.16;
    return { pts: toPx(G, [[0, drop], ...left, ...mirrorX(left)]), hemF, gChest, gWaist, gHem, sh, nk, drop };
  }
  function pantsShape(G, F, g, sizeIdx) {
    const hp = F.hp, gWaist = Math.max(F.wa + 1, W(g.chart.waist[sizeIdx])), gHips = Math.max(hp + 1, W(g.chart.hips[sizeIdx]));
    const r = gHips / hp, chinos = g.style === 'chinos';
    const rows = [0.56, 0.62, 0.66, 0.715, 0.78, 0.86, 0.93, 0.958];
    const thigh = legAt(0.58).h * hp;
    const leg = rows.map(f => { const a = legAt(f); let h = a.h * hp * r + 2.5; if (chinos) h = Math.max(h, thigh * (f > 0.7 ? 0.62 : 0.8)); if (!chinos && f > 0.86) h = Math.max(a.h * hp + 3, h * 0.92); return { f, c: a.c * hp, h }; });
    const outer = leg.map(({ f, c, h }) => [c - h, f]), inner = leg.map(({ f, c, h }) => [Math.min(-1.5, c + h), f]).reverse();
    const left = [[-gWaist, 0.395], [-gHips, 0.48], ...outer, ...inner, [-1.5, 0.548]];
    const right = mirrorX(left);
    return { pts: toPx(G, [...left, ...right]), gWaist, gHips, leg };
  }
  function skirtShape(G, F, g, sizeIdx) {
    const gWaist = Math.max(F.wa + 1, W(g.chart.waist[sizeIdx])), gHips = Math.max(F.hp + 1, W(g.chart.hips[sizeIdx]));
    const hem = gHips * 1.28, left = [[-gWaist, 0.392], [-gHips, 0.48], [-(gHips * 0.4 + hem * 0.6), 0.62], [-hem, 0.755], [-hem * 0.6, 0.765]];
    return { pts: toPx(G, [[0, 0.392], ...left, [0, 0.768], ...mirrorX(left)]), gWaist, gHips, hem };
  }
  function dressShape(G, F, g, sizeIdx) {
    const gChest = Math.max(F.ch + 1.5, W(g.chart.chest[sizeIdx])), gWaist = Math.max(F.wa + 1.5, W(g.chart.waist[sizeIdx])), gHips = Math.max(F.hp + 1.5, W(g.chart.hips[sizeIdx]));
    const nk = F.nk + 3, sh = F.sh + 2, hem = gHips * 1.24;
    const left = [[-nk, 0.146], [-(nk + (sh - nk) * 0.55), 0.162], [-sh * 0.95, 0.178], [-sh - 1, 0.2], [-gChest - 1, 0.24], [-gChest, 0.285], [-gWaist, 0.385],
      [-gHips, 0.48], [-(gHips * 0.4 + hem * 0.6), 0.63], [-hem, 0.765], [-hem * 0.55, 0.775]];
    return { pts: toPx(G, [[0, 0.2], ...left, [0, 0.778], ...mirrorX(left)]), gChest, gWaist, gHips, sh };
  }
  function sleeve(G, F, a, g, color, loose, uid, shX) {
    const sx = Math.sign(a.W[0]);
    const S = [sx * (shX - 10), G.Y(0.198)], pts = [S, [lerp(S[0], a.E[0], 0.5), lerp(S[1], a.E[1], 0.5)], a.E, [lerp(a.E[0], a.W[0], 0.97), lerp(a.E[1], a.W[1], 0.97)]];
    const extra = 4 + Math.min(loose, 1.5) * 2.5 + (g.layer === 'outer' ? 3 : 0);
    let ws = [a.ws[0] + extra, a.ws[1] + extra, a.ws[2] + extra * 0.8, a.ws[3] + extra * 0.75];
    let p = pts, cuff = '';
    if (g.sleeve === 'short') {
      const m = [lerp(S[0], a.E[0], 0.48), lerp(S[1], a.E[1], 0.48)];
      p = [S, [lerp(S[0], m[0], 0.5), lerp(S[1], m[1], 0.5)], m]; ws = [ws[0], ws[0] - 1, ws[1] + 1];
    } else if (['shirt', 'sweater', 'hoodie', 'coat'].includes(g.style)) {
      const q = p[p.length - 1], r = p[p.length - 2], k = 7 / Math.hypot(q[0] - r[0], q[1] - r[1]);
      cuff = tube([[lerp(q[0], r[0], k), lerp(q[1], r[1], k)], q], [ws[3] + 0.5, ws[3] + 0.5], 0, 0);
    }
    const d = tube(p, ws, 0.45, 0);
    const st = shade(color, -0.28);
    const elbow = g.sleeve === 'short' ? '' : `<path d="M${f2(a.E[0] - sx * ws[2] * 0.3)},${f2(a.E[1] - 6)} q${f2(sx * 4)},5 ${f2(sx * 9)},3 M${f2(a.E[0] - sx * ws[2] * 0.25)},${f2(a.E[1] + 2)} q${f2(sx * 4)},4 ${f2(sx * 8)},2" stroke="#000" stroke-opacity=".16" fill="none"/>`;
    return `<path d="${d}" fill="${color}"/><path d="${d}" fill="url(#${uid}cyl)"/>` +
      `<path d="M${f2(S[0] - sx * 4)},${f2(G.Y(0.205))} q${f2(sx * 6)},12 ${f2(sx * 3)},26" stroke="#000" stroke-opacity=".14" fill="none"/>` + elbow +
      (cuff ? `<path d="${cuff}" fill="${shade(color, -0.08)}"/><path d="${cuff}" fill="none" stroke="${st}" stroke-opacity=".5" stroke-width=".8"/>` : '') +
      `<path d="${d}" fill="none" stroke="${st}" stroke-opacity=".55" stroke-width=".9"/>`;
  }
  /* Strain lines (too tight) or drape folds (too loose) for one region. */
  function fitMarks(ev, region, G, F) {
    const r = ev && ev.regions.find(x => x.region === region);
    if (!r) return '';
    const y = G.Y(region === 'chest' ? 0.28 : region === 'waist' ? 0.385 : 0.48);
    const half = region === 'chest' ? F.ch : region === 'waist' ? F.wa : F.hp;
    let s = '';
    if (r.label === 'Too tight' || r.label === 'Snug') {
      const a = r.label === 'Too tight' ? 0.5 : 0.25;
      for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) {
        const x0 = sx * (half * 0.3 + k * 6), x1 = sx * (half * 0.78 + k * 4);
        s += `<path d="M${f2(x0)},${f2(y - 6 + k * 5)} Q${f2((x0 + x1) / 2)},${f2(y - 10 + k * 5)} ${f2(x1)},${f2(y - 2 + k * 5)}" stroke="rgba(0,0,0,${a})" stroke-width="1.1" fill="none"/>`;
      }
    } else if (r.label === 'Too loose' || r.label === 'Relaxed') {
      const a = r.label === 'Too loose' ? 0.3 : 0.15;
      for (const sx of [-1, 1]) for (let k = 0; k < 2; k++) {
        const x = sx * (half * 0.55 + k * 9);
        s += `<path d="M${f2(x)},${f2(y - 16)} q${sx * 4},16 0,34" stroke="rgba(0,0,0,${a})" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
      }
    }
    return s;
  }
  function heatBands(ev, G, clipId) {
    if (!ev) return '';
    const band = { chest: [0.235, 0.325], waist: [0.35, 0.42], hips: [0.445, 0.52] };
    return `<g clip-path="url(#${clipId})" opacity="0.6">` + ev.regions.map(r => {
      const [a, b] = band[r.region];
      return `<rect x="-200" y="${f2(G.Y(a))}" width="400" height="${f2(G.Y(b) - G.Y(a))}" fill="${r.color}"/>`;
    }).join('') + '</g>';
  }
  const stitch = (d, color = '#d9a441') => `<path d="${d}" stroke="${color}" stroke-width=".9" stroke-dasharray="2 1.6" fill="none"/>`;

  /* Details drawn inside a garment (clipped to it). */
  function topDetails(G, F, g, t, color, under, skin) {
    const st = shade(color, -0.3), lt = shade(color, 0.22), y = f => f2(G.Y(f));
    let s = '';
    // soft folds under the arms and at the waist
    for (const sx of [-1, 1]) s += `<path d="M${f2(sx * t.gChest * 0.92)},${y(0.25)} q${f2(-sx * 10)},${f2(G.figH * 0.03)} ${f2(-sx * 6)},${f2(G.figH * 0.07)}" stroke="#000" stroke-opacity=".12" stroke-width="1.4" fill="none" stroke-linecap="round"/>` +
      `<path d="M${f2(sx * t.gWaist * 0.75)},${y(0.4)} q${f2(-sx * 6)},8 ${f2(-sx * 14)},10" stroke="#000" stroke-opacity=".1" stroke-width="1.2" fill="none"/>`;
    const neck = (w, drop, fill) => `<path d="M${f2(-w)},${y(0.146)} Q0,${y(drop + 0.012)} ${f2(w)},${y(0.146)} Q0,${y(drop - 0.004)} ${f2(-w)},${y(0.146)}Z" fill="${fill}"/>`;
    if (g.style === 'tee') s += `<path d="M${f2(-t.nk)},${y(0.146)} Q0,${y(t.drop + 0.006)} ${f2(t.nk)},${y(0.146)}" stroke="${shade(color, -0.12)}" stroke-width="3.2" fill="none"/>`;
    if (g.style === 'sweater') s += `<path d="M${f2(-t.nk)},${y(0.146)} Q0,${y(t.drop + 0.006)} ${f2(t.nk)},${y(0.146)}" stroke="${shade(color, -0.1)}" stroke-width="5" fill="none"/>` +
      `<rect x="${f2(-t.gHem - 2)}" y="${y(t.hemF - 0.02)}" width="${f2(2 * t.gHem + 4)}" height="${f2(G.figH * 0.02)}" fill="${shade(color, -0.08)}"/>` +
      Array.from({ length: 14 }, (_, k) => `<path d="M${f2(-t.gHem + k * t.gHem / 7)},${y(t.hemF - 0.02)} v${f2(G.figH * 0.02)}" stroke="#000" stroke-opacity=".1"/>`).join('');
    if (g.style === 'polo' || g.style === 'shirt') {
      const plk = g.style === 'polo' ? 0.215 : t.hemF;
      s += `<path d="M-4,${y(t.drop)} L-4,${y(plk)} L4,${y(plk)} L4,${y(t.drop)}" fill="${lt}" stroke="${st}" stroke-width=".8"/>` +
        [0.185, 0.205, 0.26, 0.31, 0.36, 0.41, 0.46].filter(f => f < plk - 0.006).map(f => `<circle cx="0" cy="${y(f)}" r="1.5" fill="${shade(color, -0.4)}"/>`).join('');
      if (g.style === 'shirt') s += `<path d="M${f2(-t.gChest * 0.72)},${y(0.235)} h${f2(t.gChest * 0.36)} v${f2(G.figH * 0.04)} q${f2(-t.gChest * 0.18)},5 ${f2(-t.gChest * 0.36)},0z" fill="none" stroke="${st}" stroke-opacity=".6"/>`;
    }
    if (g.style === 'hoodie') s += `<path d="M${f2(-t.gWaist * 0.62)},${y(0.4)} L${f2(t.gWaist * 0.62)},${y(0.4)} L${f2(t.gWaist * 0.75)},${y(0.47)} L${f2(-t.gWaist * 0.75)},${y(0.47)}Z" fill="${shade(color, -0.05)}" stroke="${st}" stroke-opacity=".5"/>` +
      `<path d="M-6,${y(0.17)} q-2,${f2(G.figH * 0.04)} 0,${f2(G.figH * 0.08)} M6,${y(0.17)} q2,${f2(G.figH * 0.04)} 0,${f2(G.figH * 0.08)}" stroke="#f4f1ea" stroke-width="1.6" fill="none"/>` +
      `<rect x="${f2(-t.gHem - 2)}" y="${y(t.hemF - 0.018)}" width="${f2(2 * t.gHem + 4)}" height="${f2(G.figH * 0.018)}" fill="${shade(color, -0.1)}"/>`;
    if (g.layer === 'outer') {
      const vEnd = g.style === 'coat' ? 0.33 : g.style === 'jacket' ? 0.3 : 0.31;
      const open = g.style === 'jacket' ? t.gChest * 0.16 : 0;
      // what is worn underneath shows in the opening
      s += `<path d="M${f2(-t.nk + 1)},${y(0.147)} L${f2(-1 - open * 0.4)},${y(vEnd)} L${f2(-open)},${y(t.hemF + 0.01)} L${f2(open)},${y(t.hemF + 0.01)} L${f2(1 + open * 0.4)},${y(vEnd)} L${f2(t.nk - 1)},${y(0.147)}Z" fill="${under}"/>`;
      if (under !== skin) s += `<path d="M${f2(-t.nk + 1)},${y(0.147)} L${f2(-1 - open * 0.4)},${y(vEnd)} L${f2(-open)},${y(t.hemF + 0.01)} L${f2(open)},${y(t.hemF + 0.01)} L${f2(1 + open * 0.4)},${y(vEnd)} L${f2(t.nk - 1)},${y(0.147)}Z" fill="#000" opacity=".12"/>`;
      // lapels / collar
      for (const sx of [-1, 1]) {
        const lap = g.style === 'jacket'
          ? `M${f2(sx * (t.nk - 1))},${y(0.147)} L${f2(sx * (t.nk + 12))},${y(0.168)} L${f2(sx * (t.nk + 4))},${y(0.205)} L${f2(sx * (2 + open * 0.4))},${y(0.215)}Z`
          : `M${f2(sx * (t.nk - 1))},${y(0.147)} L${f2(sx * (t.nk + 14))},${y(0.2)} L${f2(sx * (t.nk + 6))},${y(0.215)} L${f2(sx * (1 + open * 0.4))},${y(vEnd)}Z`;
        s += `<path d="${lap}" fill="${shade(color, -0.06)}" stroke="${st}" stroke-width=".9"/><path d="${lap}" fill="url(#__uid__lap)"/>`;
      }
      if (g.style === 'jacket') {
        for (const sx of [-1, 1]) {
          const px = sx * t.gChest * 0.55;
          s += `<path d="M${f2(px - 11)},${y(0.235)} h22 v${f2(G.figH * 0.035)} h-22z" fill="${shade(color, -0.07)}"/>` +
            stitch(`M${f2(px - 10)},${y(0.237)} h20 v${f2(G.figH * 0.031)} h-20z`) + `<circle cx="${f2(px)}" cy="${y(0.255)}" r="1.6" fill="#c9a24a"/>` +
            stitch(`M${f2(sx * t.nk)},${y(0.2)} Q${f2(sx * t.gChest * 0.6)},${y(0.215)} ${f2(sx * (t.sh - 2))},${y(0.2)}`) +
            stitch(`M${f2(sx * (open + 4))},${y(0.24)} L${f2(sx * (open + 4))},${y(t.hemF - 0.01)}`);
        }
        s += `<rect x="${f2(-t.gHem - 2)}" y="${y(t.hemF - 0.022)}" width="${f2(2 * t.gHem + 4)}" height="${f2(G.figH * 0.022)}" fill="${shade(color, -0.08)}"/>` + stitch(`M${f2(-t.gHem)},${y(t.hemF - 0.02)} H${f2(t.gHem)}`);
      } else {
        s += `<path d="M0,${y(vEnd)} L0,${y(t.hemF + 0.01)}" stroke="${st}" stroke-width="1.2"/>`;
        const btn = g.style === 'coat' ? [[-9, vEnd + 0.03], [9, vEnd + 0.03], [-9, vEnd + 0.1], [9, vEnd + 0.1], [-9, 0.5], [9, 0.5]] : [[-4, vEnd + 0.035], [-4, vEnd + 0.1]];
        s += btn.map(([bx, f]) => `<circle cx="${bx}" cy="${y(f)}" r="2.3" fill="${shade(color, -0.45)}"/><circle cx="${bx - 0.6}" cy="${f2(G.Y(f) - 0.6)}" r=".8" fill="#fff" opacity=".35"/>`).join('');
        for (const sx of [-1, 1]) s += `<path d="M${f2(sx * t.gWaist * 0.35)},${y(0.43)} h${f2(sx * t.gWaist * 0.5)}" stroke="${st}" stroke-width="2.2" stroke-linecap="round"/>`;
        if (g.style === 'coat') s += `<path d="M${f2(-t.gWaist - 3)},${y(0.385)} L${f2(t.gWaist + 3)},${y(0.385)}" stroke="${shade(color, -0.12)}" stroke-width="6"/><rect x="-5" y="${f2(G.Y(0.385) - 4.5)}" width="10" height="9" rx="1.5" fill="none" stroke="#3b3026" stroke-width="1.6"/>` +
          `<path d="M${f2(-t.gHem * 0.5)},${y(0.5)} l-3,${f2(G.figH * 0.2)} M${f2(t.gHem * 0.5)},${y(0.5)} l3,${f2(G.figH * 0.2)}" stroke="#000" stroke-opacity=".1" stroke-width="1.5"/>`;
      }
    } else if (g.style !== 'hoodie') {
      // the neck opening shows skin
      s += neck(t.nk - 1, t.drop, skin);
    }
    return s;
  }
  function pantsDetails(G, F, g, b, color) {
    const st = shade(color, -0.3), y = f => f2(G.Y(f)), jeans = g.style === 'jeans';
    let s = `<path d="M${f2(-b.gWaist)},${y(0.395)} L${f2(b.gWaist)},${y(0.395)} L${f2(b.gWaist + 0.5)},${y(0.417)} L${f2(-b.gWaist - 0.5)},${y(0.417)}Z" fill="${shade(color, -0.08)}"/>`;
    s += [-0.8, -0.35, 0.35, 0.8].map(k => `<rect x="${f2(k * b.gWaist - 1.5)}" y="${f2(G.Y(0.395) - 1)}" width="3" height="${f2(G.Y(0.419) - G.Y(0.395) + 2)}" fill="${shade(color, -0.15)}"/>`).join('');
    s += `<circle cx="0" cy="${f2((G.Y(0.395) + G.Y(0.417)) / 2)}" r="2" fill="${jeans ? '#b98b3a' : shade(color, -0.4)}"/>`;
    const fly = `M3,${y(0.418)} L3,${y(0.49)} Q3,${y(0.5)} -2,${y(0.51)}`;
    s += jeans ? stitch(fly) : `<path d="${fly}" stroke="${st}" fill="none"/>`;
    for (const sx of [-1, 1]) {
      const pk = `M${f2(sx * b.gWaist * 0.72)},${y(0.417)} Q${f2(sx * b.gWaist * 0.78)},${y(0.455)} ${f2(sx * b.gHips * 0.99)},${y(0.46)}`;
      s += jeans ? stitch(pk) + `<circle cx="${f2(sx * b.gWaist * 0.73)}" cy="${y(0.422)}" r="1.3" fill="#b98b3a"/>` : `<path d="${pk}" stroke="${st}" fill="none" stroke-opacity=".7"/>`;
      for (const L of b.leg) if (L.f === 0.715) { // folds at the knee
        const cx = sx * -L.c;
        s += `<path d="M${f2(cx - L.h * 0.6)},${y(0.7)} q${f2(L.h * 0.5)},4 ${f2(L.h * 1.1)},1 M${f2(cx - L.h * 0.5)},${y(0.725)} q${f2(L.h * 0.4)},3 ${f2(L.h)},0" stroke="#000" stroke-opacity=".12" fill="none" stroke-width="1.2"/>`;
      }
      const top = b.leg[0], bot = b.leg[b.leg.length - 1];
      if (!jeans) s += `<path d="M${f2(sx * -top.c)},${y(0.5)} L${f2(sx * -bot.c)},${y(0.955)}" stroke="#fff" stroke-opacity=".22" stroke-width="1.2"/>`; // crease
      else s += `<path d="M${f2(sx * -top.c)},${y(0.52)} L${f2(sx * -bot.c)},${y(0.95)}" stroke="#fff" stroke-opacity=".14" stroke-width="${f2(top.h * 0.7)}" stroke-linecap="round"/>`; // faded front
      s += `<path d="M${f2(sx * -bot.c - bot.h)},${y(0.935)} q${f2(bot.h)},4 ${f2(bot.h * 2)},0" stroke="#000" stroke-opacity=".15" fill="none" stroke-width="1.2"/>`; // break at the shoe
    }
    return s;
  }

  /* ---------------- main ---------------- */
  function render(profile, outfit = {}, opts = {}) {
    const G = Fit.geometry(profile), F = bodyFrame(G);
    const skin = profile.skin || '#e0ac88', skinD = shade(skin, -0.16), skinL = shade(skin, 0.12);
    const hair = profile.hair || '#2b211b';
    const uid = 'av' + Math.random().toString(36).slice(2, 8);
    const showBody = opts.showBody !== false;
    const female = profile.sex === 0;
    const look = { hair: female ? 'long' : 'short', beard: 'none', glasses: false, ...(profile.look || {}) };
    let s = `<defs>
      <linearGradient id="${uid}cyl" x1="0" x2="1"><stop offset="0" stop-color="#000" stop-opacity=".3"/><stop offset=".18" stop-color="#000" stop-opacity=".06"/><stop offset=".42" stop-color="#fff" stop-opacity=".12"/><stop offset=".62" stop-color="#fff" stop-opacity="0"/><stop offset=".86" stop-color="#000" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>
      <linearGradient id="${uid}vert" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".1"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></linearGradient>
      <linearGradient id="${uid}lap" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".12"/></linearGradient>
      <linearGradient id="${uid}neck" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".35"/><stop offset=".6" stop-color="#000" stop-opacity="0"/></linearGradient>
      <radialGradient id="${uid}floor"><stop offset="0" stop-color="#000" stop-opacity=".22"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      <radialGradient id="${uid}hairL" cx=".35" cy=".25" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    </defs><g transform="translate(160,0)">`;
    const part = (d, fill = skin, op = 1) => `<path d="${d}" fill="${fill}"/><path d="${d}" fill="url(#${uid}cyl)" opacity="${op}"/>`;

    // head geometry (needed early for long hair behind the body)
    const HEAD = 1.15, hry = G.figH * 0.063 * HEAD, hy = G.Y(0.129) - hry;
    let hrx = G.figH * 0.047 * HEAD;
    const face = profile.face && profile.face.src ? profile.face : null;
    let faceSvg = '';
    if (face) { // the shopper's own face, cut out along its outline and fitted to the head
      const fh = 2 * hry * 0.9, fw = fh * Math.min(1, Math.max(0.6, face.aspect || 0.8));
      hrx = Math.max(hrx, fw / 2 * 1.04);
      const fx = -fw / 2, fy = hy + hry - fh;
      const pts = (face.oval || []).map(([u, v]) => `${f2(fx + fw / 2 + (u - 0.5) * fw * 0.95)},${f2(fy + fh / 2 + (v - 0.5) * fh * 0.95)}`).join(' ');
      faceSvg = `<defs><filter id="${uid}fb" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${(fh * 0.025).toFixed(2)}"/></filter>` +
        `<mask id="${uid}fm" maskUnits="userSpaceOnUse" x="${f2(fx - 5)}" y="${f2(fy - 5)}" width="${f2(fw + 10)}" height="${f2(fh + 10)}"><polygon points="${pts}" fill="#fff" filter="url(#${uid}fb)"/></mask></defs>` +
        `<image class="twin-face" href="${face.src}" x="${f2(fx)}" y="${f2(fy)}" width="${f2(fw)}" height="${f2(fh)}" preserveAspectRatio="none" mask="url(#${uid}fm)"/>`;
    }

    if (showBody) {
      s += `<ellipse cx="0" cy="${f2(G.Y(1.0) - 1)}" rx="${f2(F.hp * 1.55)}" ry="8" fill="url(#${uid}floor)"/>`;
      if (look.hair === 'long' || look.hair === 'curly') { // hair that falls behind the shoulders
        const w = look.hair === 'curly' ? 1.5 : 1.42, bot = look.hair === 'curly' ? hy + hry * 1.05 : G.Y(0.215);
        const back = [[-hrx * 1.12, hy - hry * 0.6], [-hrx * 1.3, hy + hry * 0.4], [-hrx * w, bot - 4], [-hrx * 0.9, bot + 2], [hrx * 0.9, bot + 2], [hrx * w, bot - 4], [hrx * 1.3, hy + hry * 0.4], [hrx * 1.12, hy - hry * 0.6], [0, hy - hry * 1.08]];
        s += `<path d="${path(back, 0.4)}" fill="${shade(hair, -0.14)}"/>`;
      }
      // legs and shoes
      for (const side of [-1, 1]) {
        const d = path(legOutline(G, F, side), 0.32);
        s += part(d) + `<path d="${d}" fill="none" stroke="${skinD}" stroke-opacity=".55" stroke-width=".8"/>`;
        const kx = side * -legAt(0.715).c * F.hp;
        s += `<path d="M${f2(kx - 6)},${f2(G.Y(0.712))} q6,5 12,0" stroke="${skinD}" stroke-opacity=".5" fill="none"/>`;
      }
      s += shoes(G, F, uid);
      // torso
      const td = path(torsoOutline(G, F), 0.34);
      s += part(td) + `<path d="${td}" fill="url(#${uid}vert)"/><path d="${td}" fill="none" stroke="${skinD}" stroke-opacity=".55" stroke-width=".8"/>`;
      s += `<path d="M${f2(-F.nk - 1)},${f2(G.Y(0.163))} Q${f2(-F.sh * 0.45)},${f2(G.Y(0.172))} ${f2(-F.sh * 0.82)},${f2(G.Y(0.168))} M${f2(F.nk + 1)},${f2(G.Y(0.163))} Q${f2(F.sh * 0.45)},${f2(G.Y(0.172))} ${f2(F.sh * 0.82)},${f2(G.Y(0.168))}" stroke="${skinD}" stroke-opacity=".4" fill="none"/>`; // collarbones
      s += `<ellipse cx="0" cy="${f2(G.Y(0.402))}" rx="1.6" ry="2.4" fill="${skinD}" opacity=".6"/>`; // navel
      if (!female) s += `<path d="M${f2(-F.ch * 0.85)},${f2(G.Y(0.265))} Q${f2(-F.ch * 0.4)},${f2(G.Y(0.285))} -2,${f2(G.Y(0.262))} M${f2(F.ch * 0.85)},${f2(G.Y(0.265))} Q${f2(F.ch * 0.4)},${f2(G.Y(0.285))} 2,${f2(G.Y(0.262))}" stroke="${skinD}" stroke-opacity=".35" fill="none"/>`;
      // base layer (neutral underwear, for modesty)
      const uw = '#e7e2d9', uwS = '#cfc7ba';
      const briefs = toPx(G, [[-F.wa * 0.97, 0.445], [-F.hp * 0.99, 0.49], [-F.hp * 0.93, female ? 0.53 : 0.57], [-F.hp * 0.45, female ? 0.535 : 0.575], [-2, 0.548], [2, 0.548], [F.hp * 0.45, female ? 0.535 : 0.575], [F.hp * 0.93, female ? 0.53 : 0.57], [F.hp * 0.99, 0.49], [F.wa * 0.97, 0.445], [0, 0.452]]);
      s += `<path d="${path(briefs, 0.25)}" fill="${uw}" stroke="${uwS}" stroke-width=".8"/><path d="${path(briefs, 0.25)}" fill="url(#${uid}cyl)" opacity=".6"/>` +
        `<path d="M${f2(-F.wa * 0.97)},${f2(G.Y(0.452))} Q0,${f2(G.Y(0.462))} ${f2(F.wa * 0.97)},${f2(G.Y(0.452))}" stroke="${uwS}" stroke-width="2.2" fill="none"/>`;
      if (female) {
        const bra = toPx(G, [[-F.ch * 0.98, 0.232], [-F.ch * 0.95, 0.292], [-F.ch * 0.45, 0.3], [0, 0.285], [F.ch * 0.45, 0.3], [F.ch * 0.95, 0.292], [F.ch * 0.98, 0.232], [F.ch * 0.4, 0.222], [0, 0.245], [-F.ch * 0.4, 0.222]]);
        s += `<path d="${path(bra, 0.3)}" fill="${uw}" stroke="${uwS}" stroke-width=".8"/><path d="${path(bra, 0.3)}" fill="url(#${uid}cyl)" opacity=".6"/>` +
          `<path d="M${f2(-F.ch * 0.55)},${f2(G.Y(0.226))} L${f2(-F.nk - 6)},${f2(G.Y(0.158))} M${f2(F.ch * 0.55)},${f2(G.Y(0.226))} L${f2(F.nk + 6)},${f2(G.Y(0.158))}" stroke="${uw}" stroke-width="3"/>`;
      }
      // arms
      for (const a of [F.arms.L, F.arms.R]) {
        const d = tube(armPts(a), a.ws, 0.3, 0.1);
        s += part(d) + `<path d="${d}" fill="none" stroke="${skinD}" stroke-opacity=".55" stroke-width=".8"/>`;
      }
    }

    // clothes: inside-out, newest on top ('top#2' = a second top the shopper is warned about)
    const layerOrder = ['bottom', 'dress', 'top', 'outer'];
    const keys = Object.keys(outfit).filter(k => outfit[k])
      .sort((a, b) => layerOrder.indexOf(a.split('#')[0]) - layerOrder.indexOf(b.split('#')[0]));
    let clipN = 0, underColor = skin;
    for (const key of keys) {
      const layer = key.split('#')[0], item = outfit[key];
      if (!layerOrder.includes(layer)) continue;
      const { g, sizeIdx, color, ev } = item;
      const st = shade(color, -0.3);
      const clipId = `${uid}c${clipN++}`;
      let d, marks = '', after = '';
      if (layer === 'bottom') {
        if (g.style === 'skirt') {
          const k = skirtShape(G, F, g, sizeIdx); d = path(k.pts, 0.3);
          for (let i = -5; i <= 5; i++) marks += `<path d="M${f2(i * k.gWaist / 6)},${f2(G.Y(0.42))} L${f2(i * k.hem / 5.4)},${f2(G.Y(0.77))} L${f2((i + 0.5) * k.hem / 5.4)},${f2(G.Y(0.77))} L${f2((i + 0.5) * k.gWaist / 6)},${f2(G.Y(0.42))}Z" fill="#000" opacity="${i % 2 ? 0.07 : 0}"/><path d="M${f2(i * k.gWaist / 6)},${f2(G.Y(0.42))} L${f2(i * k.hem / 5.4)},${f2(G.Y(0.77))}" stroke="${st}" stroke-opacity=".35"/>`;
          marks += `<rect x="${f2(-k.gWaist - 2)}" y="${f2(G.Y(0.392))}" width="${f2(2 * k.gWaist + 4)}" height="${f2(G.Y(0.418) - G.Y(0.392))}" fill="${shade(color, -0.1)}"/>`;
        } else {
          const b = pantsShape(G, F, g, sizeIdx); d = path(b.pts, 0.22);
          marks += pantsDetails(G, F, g, b, color);
        }
        marks += fitMarks(ev, 'waist', G, F) + fitMarks(ev, 'hips', G, F);
      } else if (layer === 'dress') {
        for (const a of [F.arms.L, F.arms.R]) s += sleeve(G, F, a, g, color, 0, uid, F.sh + 2);
        const dr = dressShape(G, F, g, sizeIdx); d = path(dr.pts, 0.3);
        const y = f => f2(G.Y(f));
        marks += `<path d="M${f2(-F.nk - 3)},${y(0.147)} Q${f2(-F.nk)},${y(0.25)} ${f2(dr.gWaist * 0.55)},${y(0.385)}" stroke="${st}" stroke-width="1.4" fill="none"/>` +
          `<path d="M${f2(-F.nk - 3)},${y(0.147)} Q${f2(-F.nk)},${y(0.25)} ${f2(dr.gWaist * 0.55)},${y(0.385)} L${f2(F.nk + 3)},${y(0.147)}Z" fill="#000" opacity=".06"/>` +
          `<path d="M${f2(-F.nk - 3)},${y(0.147)} Q0,${y(0.2)} ${f2(F.nk + 3)},${y(0.147)} L${f2(F.nk * 0.2)},${y(0.205)}Z" fill="${skin}"/>` +
          `<rect x="${f2(-dr.gWaist - 2)}" y="${f2(G.Y(0.38))}" width="${f2(2 * dr.gWaist + 4)}" height="${f2(G.figH * 0.014)}" fill="${shade(color, -0.12)}"/>` +
          `<path d="M${f2(dr.gWaist * 0.55)},${y(0.39)} q8,${f2(G.figH * 0.05)} 2,${f2(G.figH * 0.1)} M${f2(dr.gWaist * 0.55)},${y(0.39)} q-6,${f2(G.figH * 0.05)} -10,${f2(G.figH * 0.09)}" stroke="${shade(color, -0.12)}" stroke-width="3.5" fill="none" stroke-linecap="round"/>` +
          [-0.75, -0.3, 0.2, 0.65].map(k => `<path d="M${f2(k * dr.gHips)},${y(0.5)} q${f2(k * 6)},${f2(G.figH * 0.12)} ${f2(k * 16)},${f2(G.figH * 0.27)}" stroke="#000" stroke-opacity=".12" stroke-width="2" fill="none" stroke-linecap="round"/>`).join('');
        marks += fitMarks(ev, 'chest', G, F) + fitMarks(ev, 'waist', G, F) + fitMarks(ev, 'hips', G, F);
      } else {
        const loose = ev ? Math.max(0, (ev.regions[0].ease - 8) / 6) : 0;
        const t = topShape(G, F, g, sizeIdx, profile);
        d = path(t.pts, 0.28);
        marks += topDetails(G, F, g, t, color, underColor, skin).replace(/__uid__/g, uid);
        marks += fitMarks(ev, 'chest', G, F) + (g.chart.waist ? fitMarks(ev, 'waist', G, F) : '');
        for (const a of [F.arms.L, F.arms.R]) after += sleeve(G, F, a, g, color, loose, uid, t.sh);
        if (g.style === 'hoodie') after += `<path d="M${f2(-t.nk - 10)},${f2(G.Y(0.148))} Q0,${f2(G.Y(0.2))} ${f2(t.nk + 10)},${f2(G.Y(0.148))} Q${f2(t.nk + 4)},${f2(G.Y(0.132))} 0,${f2(G.Y(0.14))} Q${f2(-t.nk - 4)},${f2(G.Y(0.132))} ${f2(-t.nk - 10)},${f2(G.Y(0.148))}Z" fill="${shade(color, -0.1)}" stroke="${st}" stroke-opacity=".5"/>`;
        if (g.style === 'polo' || g.style === 'shirt' || g.style === 'jacket') {
          const c = g.style === 'jacket' ? shade(color, -0.06) : shade(color, 0.05), y = f => f2(G.Y(f));
          for (const sx of [-1, 1]) after += `<path d="M${f2(sx * (t.nk - 2))},${y(0.138)} L${f2(sx * (t.nk + 9))},${y(0.15)} L${f2(sx * (t.nk + 3))},${y(0.18)} L${f2(sx * 2)},${y(t.drop + 0.004)}Z" fill="${c}" stroke="${st}" stroke-width=".8"/>`;
        }
      }
      s += `<clipPath id="${clipId}"><path d="${d}"/></clipPath>`;
      s += `<path d="${d}" fill="${color}"/><path d="${d}" fill="url(#${uid}cyl)"/><path d="${d}" fill="url(#${uid}vert)"/>`;
      s += `<g clip-path="url(#${clipId})">${marks}</g>`;
      s += `<path d="${d}" fill="none" stroke="${st}" stroke-opacity=".6" stroke-width=".9"/>`;
      if (opts.heatmap && ev) s += heatBands(ev, G, clipId);
      s += after;
      if (layer === 'top' || layer === 'dress') underColor = color;
    }

    if (showBody) {
      // hands over the sleeves
      for (const a of [F.arms.L, F.arms.R]) s += hand(G, a, skin, skinD, uid);
      // neck and head on top of every collar
      const nk = F.nk, ny0 = G.Y(0.11), ny1 = G.Y(0.152);
      const neckD = `M${f2(-nk * 0.92)},${f2(ny0)} L${f2(nk * 0.92)},${f2(ny0)} L${f2(nk)},${f2(ny1)} Q0,${f2(ny1 + 3)} ${f2(-nk)},${f2(ny1)}Z`;
      s += `<path d="${neckD}" fill="${skin}"/><path d="${neckD}" fill="url(#${uid}cyl)"/><path d="${neckD}" fill="url(#${uid}neck)"/>`;
      for (const sx of [-1, 1]) s += `<ellipse cx="${f2(sx * hrx * 0.97)}" cy="${f2(hy + hry * 0.08)}" rx="${f2(hrx * 0.16)}" ry="${f2(hry * 0.21)}" fill="${skin}" stroke="${skinD}" stroke-width=".8"/>`;
      const headPts = [[0, -hry], [hrx * 0.82, -hry * 0.72], [hrx, -hry * 0.1], [hrx * 0.9, hry * 0.42], [hrx * 0.52, hry * 0.86], [0, hry], [-hrx * 0.52, hry * 0.86], [-hrx * 0.9, hry * 0.42], [-hrx, -hry * 0.1], [-hrx * 0.82, -hry * 0.72]].map(([x, y]) => [x, hy + y]);
      const headD = path(headPts, 0.42);
      s += `<path d="${headD}" fill="${skin}"/><path d="${headD}" fill="url(#${uid}cyl)" opacity=".7"/><path d="${headD}" fill="none" stroke="${skinD}" stroke-opacity=".6" stroke-width=".9"/>`;
      s += face ? faceSvg : faceFeatures(hy, hrx, hry, hair, skinD);
      if (!face) s += extras(hy, hrx, hry, hair, look);
      s += hairFront(hy, hrx, hry, hair, look, uid);
    }
    s += '</g>';
    const vb = opts.viewBox || '0 -24 320 624';
    return `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" class="avatar-svg" role="img" aria-label="Digital twin avatar">${s}</svg>`;
  }
  return { render, legAt, tube, HAIR_STYLES };
})();

Fit.renderAvatar = Avatar.render;
