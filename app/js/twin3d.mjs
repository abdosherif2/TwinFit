/* =====================================================================
   TwinFit - twin3d.mjs
   The 3D twin in WebGL (Three.js). Geometry comes from js/body3d.js
   (rings = real measurements); this file turns rings into lit meshes,
   paints fabric details into textures, and puts the shopper's photo
   face on the head. Studio lighting, soft shadows, drag to turn around.
   ===================================================================== */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const cr = (p0, p1, p2, p3, t) => { // Catmull-Rom
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
};
const shade = (hex, amt) => { const c = new THREE.Color(hex); const h = {}; c.getHSL(h); c.setHSL(h.h, h.s, Math.max(0, Math.min(1, h.l + amt))); return '#' + c.getHexString(); };

/* ---------- loft: smooth surface through horizontal rings ----------
   x = cx - a cos(2πu), z = cz + b sin(2πu): u = 0.25 is the front centre.
   v runs from the top ring (1) to the bottom ring (0), by height fraction f. */
function loft(rings, { seg = 56, sub = 6, u0 = 0, u1 = 1, f0 = null, f1 = null, capBottom = false } = {}) {
  const n = rings.length, rows = [], polar = !!rings[0].r;
  const keys = ['y', 'a', 'b', 'cx', 'cz', 'f'];
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sub; k++) {
    const t = k / sub, P = j => rings[Math.max(0, Math.min(n - 1, j))], r = {};
    for (const key of keys) r[key] = cr(P(i - 1)[key], P(i)[key], P(i + 1)[key], P(i + 2)[key], t);
    if (polar) r.r = P(i).r.map((_, j) => Math.max(0.05, cr(P(i - 1).r[j], P(i).r[j], P(i + 1).r[j], P(i + 2).r[j], t)));
    r.a = Math.max(0.05, r.a); r.b = Math.max(0.05, r.b); rows.push(r);
  }
  rows.push({ ...rings[n - 1] });
  const F0 = f0 ?? rings[0].f, F1 = f1 ?? rings[n - 1].f;
  const pos = [], uv = [], idx = [];
  rows.forEach(r => {
    for (let j = 0; j <= seg; j++) {
      const u = lerp(u0, u1, j / seg), th = u * TAU;
      if (polar) { // the real outline: polar radius at this angle
        const q = ((u % 1) + 1) % 1 * r.r.length, j0 = Math.floor(q) % r.r.length, rr = lerp(r.r[j0], r.r[(j0 + 1) % r.r.length], q - Math.floor(q));
        pos.push(r.cx - rr * Math.cos(th), r.y, r.cz + rr * Math.sin(th));
      } else pos.push(r.cx - r.a * Math.cos(th), r.y, r.cz + r.b * Math.sin(th));
      uv.push(j / seg, 1 - (r.f - F0) / (F1 - F0));
    }
  });
  const W = seg + 1;
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * W + j, b = a + W;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  if (capBottom) {
    const r = rows[rows.length - 1], c = pos.length / 3;
    pos.push(r.cx, r.y, r.cz); uv.push(0.5, 0);
    for (let j = 0; j < seg; j++) idx.push((rows.length - 1) * W + j, c, (rows.length - 1) * W + j + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (u0 === 0 && u1 === 1) { // weld the normals along the seam
    const nrm = g.attributes.normal;
    for (let i = 0; i < rows.length; i++) {
      const a = i * W, b = a + seg, v = new THREE.Vector3(nrm.getX(a) + nrm.getX(b), nrm.getY(a) + nrm.getY(b), nrm.getZ(a) + nrm.getZ(b)).normalize();
      nrm.setXYZ(a, v.x, v.y, v.z); nrm.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

/* ---------- textures ---------- */
const TEX = 1024;
function canvas(w = TEX, h = TEX) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function weave(ctx, w, h, style, color) { // subtle fabric grain
  const dark = shade(color, -0.06), light = shade(color, 0.05);
  ctx.globalAlpha = style === 'jeans' || style === 'jacket' ? 0.35 : 0.16;
  if (style === 'jeans' || style === 'jacket') { // denim twill
    ctx.strokeStyle = light; ctx.lineWidth = 1;
    for (let x = -h; x < w; x += 5) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h, 0); ctx.stroke(); }
  } else {
    for (let i = 0; i < 2600; i++) { ctx.fillStyle = i % 2 ? dark : light; ctx.fillRect(Math.random() * w, Math.random() * h, 2, 1); }
  }
  ctx.globalAlpha = 1;
}
const HEAT_DEFAULT = { chest: [0.235, 0.325], waist: [0.35, 0.42], hips: [0.445, 0.52] };
let HEAT_BAND = HEAT_DEFAULT;
function texture(c) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

/* Paints the body part of a garment. u = 0.25 front centre (x = W/4), v from top f0 to bottom f1. */
function paintBody(g, color, under, ev, f0, f1, heat, kind) {
  const c = canvas(), x = c.getContext('2d'), W = TEX, H = TEX;
  const X = u => u * W, Yf = f => (f - f0) / (f1 - f0) * H, cm = W / 100; // ~1 cm at the chest
  const fc = X(0.25), st = shade(color, -0.22), gold = '#d9a441';
  x.fillStyle = color; x.fillRect(0, 0, W, H); weave(x, W, H, g.style, color);
  const stitch = (pts, col = gold) => { x.save(); x.setLineDash([5, 4]); x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); pts.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); x.restore(); };
  const line = (pts, col, w = 2) => { x.strokeStyle = col; x.lineWidth = w; x.beginPath(); pts.forEach(([a, b], i) => i ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); };
  const button = (bx, by, r = cm * 0.7, col = shade(color, -0.4)) => { x.fillStyle = col; x.beginPath(); x.arc(bx, by, r, 0, TAU); x.fill(); x.fillStyle = 'rgba(255,255,255,.35)'; x.beginPath(); x.arc(bx - r * 0.3, by - r * 0.3, r * 0.3, 0, TAU); x.fill(); };
  const band = (f, hcm, col) => { x.fillStyle = col; x.fillRect(0, Yf(f) - hcm * cm, W, hcm * cm); };
  const s = g.style;
  if (kind === 'pants') {
    band(0.395 + 0.022, 0.022 * (f1 - f0) * 0 + 4, shade(color, -0.07));
    for (const u of [0.1, 0.19, 0.31, 0.4, 0.6, 0.85]) { x.fillStyle = shade(color, -0.14); x.fillRect(X(u) - cm * 0.5, 0, cm, cm * 5); }
    button(fc, cm * 2, cm * 0.9, s === 'jeans' ? '#b98b3a' : shade(color, -0.4));
    const flyX = fc + cm * 1.6, fly = [[flyX, cm * 4.5], [flyX, Yf(0.49)], [fc, Yf(0.51)]];
    if (s === 'jeans') { stitch(fly); for (const sx of [-1, 1]) { stitch([[fc + sx * cm * 9, cm * 4.4], [fc + sx * cm * 11, Yf(0.45)], [fc + sx * cm * 17, Yf(0.46)]]); x.fillStyle = '#b98b3a'; x.beginPath(); x.arc(fc + sx * cm * 9.2, cm * 5, cm * 0.5, 0, TAU); x.fill(); } stitch([[0, cm * 4.6], [W, cm * 4.6]]); }
    else { line(fly, st, 1.5); for (const sx of [-1, 1]) line([[fc + sx * cm * 9, cm * 4.4], [fc + sx * cm * 12, Yf(0.45)], [fc + sx * cm * 17, Yf(0.46)]], st, 1.5); }
  } else if (kind === 'skirt') {
    band(0.392 + 0.025, 4, shade(color, -0.1));
    for (let k = 0; k < 24; k++) { const g2 = x.createLinearGradient(k * W / 24, 0, (k + 1) * W / 24, 0); g2.addColorStop(0, 'rgba(0,0,0,.14)'); g2.addColorStop(0.5, 'rgba(255,255,255,.06)'); g2.addColorStop(1, 'rgba(0,0,0,.02)'); x.fillStyle = g2; x.fillRect(k * W / 24, cm * 4, W / 24, H); }
  } else { // tops, outerwear, dress bodice
    const hemY = H;
    if (s === 'tee' || s === 'sweater') band(f0 + (f1 - f0) * 0.0 + 0.004, -2.5, shade(color, -0.1));
    if (s === 'sweater' || s === 'hoodie') { x.fillStyle = shade(color, -0.07); x.fillRect(0, hemY - cm * 5, W, cm * 5); x.strokeStyle = 'rgba(0,0,0,.12)'; for (let k = 0; k < W; k += cm * 0.8) { x.beginPath(); x.moveTo(k, hemY - cm * 5); x.lineTo(k, hemY); x.stroke(); } }
    if (s === 'polo' || s === 'shirt') {
      const end = s === 'polo' ? Yf(0.215) : hemY;
      x.fillStyle = shade(color, 0.04); x.fillRect(fc - cm * 1.6, 0, cm * 3.2, end); line([[fc - cm * 1.6, 0], [fc - cm * 1.6, end]], st, 1.2); line([[fc + cm * 1.6, 0], [fc + cm * 1.6, end]], st, 1.2);
      for (let f = f0 + 0.02; Yf(f) < end - cm * 2; f += 0.045) button(fc, Yf(f), cm * 0.55);
      if (s === 'shirt') { x.strokeStyle = st; x.lineWidth = 1.5; x.strokeRect(fc + cm * 4, Yf(0.235), cm * 9, cm * 10); }
    }
    if (s === 'hoodie') {
      x.fillStyle = shade(color, -0.04); x.beginPath(); x.moveTo(fc - cm * 12, Yf(0.4)); x.lineTo(fc + cm * 12, Yf(0.4)); x.lineTo(fc + cm * 15, Yf(0.47)); x.lineTo(fc - cm * 15, Yf(0.47)); x.closePath(); x.fill();
      line([[fc - cm * 12, Yf(0.4)], [fc + cm * 12, Yf(0.4)]], st, 1.5);
      line([[fc - cm * 2, 0], [fc - cm * 2.5, Yf(0.26)]], '#f4f1ea', 4); line([[fc + cm * 2, 0], [fc + cm * 2.5, Yf(0.26)]], '#f4f1ea', 4);
    }
    if (kind === 'dress') {
      line([[fc - cm * 7, 0], [fc + cm * 9, Yf(0.385)]], st, 2.5);
      x.fillStyle = 'rgba(0,0,0,.08)'; x.beginPath(); x.moveTo(fc - cm * 7, 0); x.lineTo(fc + cm * 9, Yf(0.385)); x.lineTo(fc + cm * 12, 0); x.fill();
      x.fillStyle = shade(color, -0.12); x.fillRect(0, Yf(0.385) - cm * 1.6, W, cm * 2.4);
      for (let k = 0; k < 18; k++) { x.fillStyle = `rgba(0,0,0,${k % 2 ? 0.07 : 0.0})`; x.fillRect(k * W / 18, Yf(0.49), W / 18, H); }
    }
    if (g.layer === 'outer') {
      const vEnd = s === 'coat' ? 0.33 : s === 'jacket' ? 0.30 : 0.31, open = s === 'jacket' ? cm * 6 : 0;
      x.fillStyle = under; x.beginPath(); x.moveTo(fc - cm * 7, 0); x.lineTo(fc - open, Yf(vEnd)); x.lineTo(fc - open, hemY); x.lineTo(fc + open, hemY); x.lineTo(fc + open, Yf(vEnd)); x.lineTo(fc + cm * 7, 0); x.closePath(); x.fill();
      x.fillStyle = 'rgba(0,0,0,.18)'; x.fill();
      for (const sx of [-1, 1]) { // lapels
        x.fillStyle = shade(color, -0.07); x.beginPath(); x.moveTo(fc + sx * cm * 7, 0); x.lineTo(fc + sx * cm * 13, Yf(vEnd - 0.1)); x.lineTo(fc + sx * cm * 9, Yf(vEnd - 0.08)); x.lineTo(fc + sx * open, Yf(vEnd)); x.closePath(); x.fill();
        x.strokeStyle = st; x.lineWidth = 1.5; x.stroke();
      }
      if (s === 'jacket') {
        for (const sx of [-1, 1]) { const px = fc + sx * cm * 11; x.fillStyle = shade(color, -0.05); x.fillRect(px - cm * 4.5, Yf(0.235), cm * 9, cm * 7); stitch([[px - cm * 4.2, Yf(0.237)], [px + cm * 4.2, Yf(0.237)], [px + cm * 4.2, Yf(0.235) + cm * 6.6], [px - cm * 4.2, Yf(0.235) + cm * 6.6], [px - cm * 4.2, Yf(0.237)]]); button(px, Yf(0.245), cm * 0.6, '#c9a24a'); stitch([[fc + sx * (open + cm * 1.4), Yf(0.24)], [fc + sx * (open + cm * 1.4), hemY]]); }
        stitch([[0, Yf(0.205)], [W, Yf(0.205)]]); x.fillStyle = shade(color, -0.08); x.fillRect(0, hemY - cm * 5, W, cm * 5); stitch([[0, hemY - cm * 4.6], [W, hemY - cm * 4.6]]);
      } else {
        line([[fc, Yf(vEnd)], [fc, hemY]], st, 2);
        const bt = s === 'coat' ? [[-3, vEnd + 0.03], [3, vEnd + 0.03], [-3, vEnd + 0.1], [3, vEnd + 0.1], [-3, 0.5], [3, 0.5]] : [[-1, vEnd + 0.035], [-1, vEnd + 0.1]];
        bt.forEach(([bx, f]) => button(fc + bx * cm, Yf(f), cm * 0.9));
        for (const sx of [-1, 1]) line([[fc + sx * cm * 6, Yf(0.43)], [fc + sx * cm * 14, Yf(0.43)]], st, 3);
        if (s === 'coat') { x.fillStyle = shade(color, -0.1); x.fillRect(0, Yf(0.385) - cm * 2, W, cm * 4); x.strokeStyle = '#3b3026'; x.lineWidth = 3; x.strokeRect(fc - cm * 2.2, Yf(0.385) - cm * 2.2, cm * 4.4, cm * 4.4); }
      }
    }
  }
  // fit: strain lines where too tight, soft folds where too loose
  if (ev) for (const r of ev.regions) {
    const [a, b] = HEAT_BAND[r.region], y0 = Yf((a + b) / 2);
    if (y0 < 0 || y0 > H) continue;
    if (r.label === 'Too tight' || r.label === 'Snug') { x.strokeStyle = `rgba(0,0,0,${r.label === 'Too tight' ? 0.32 : 0.16})`; x.lineWidth = 2; for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) { x.beginPath(); x.moveTo(fc + sx * cm * (4 + k * 2), y0 - cm * 2 + k * cm * 1.5); x.quadraticCurveTo(fc + sx * cm * (9 + k * 2), y0 - cm * 3 + k * cm * 1.5, fc + sx * cm * (15 + k), y0 + k * cm * 1.5); x.stroke(); } }
    if (r.label === 'Too loose') { x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 4; for (const sx of [-1, 1]) { x.beginPath(); x.moveTo(fc + sx * cm * 11, y0 - cm * 5); x.quadraticCurveTo(fc + sx * cm * 12.5, y0, fc + sx * cm * 11, y0 + cm * 6); x.stroke(); } }
  }
  if (heat && ev) for (const r of ev.regions) { // soft-edged colour band per measured zone
    const [a, b] = HEAT_BAND[r.region], y0 = Yf(a), y1 = Yf(b), gr = x.createLinearGradient(0, y0, 0, y1), n = parseInt(new THREE.Color(r.color).getHexString(), 16), rgb = `${n >> 16 & 255},${n >> 8 & 255},${n & 255}`;
    gr.addColorStop(0, `rgba(${rgb},0)`); gr.addColorStop(0.25, `rgba(${rgb},.62)`); gr.addColorStop(0.75, `rgba(${rgb},.62)`); gr.addColorStop(1, `rgba(${rgb},0)`);
    x.fillStyle = gr; x.fillRect(0, y0, W, y1 - y0);
  }
  return texture(c);
}
function paintTube(g, color, kind, f0, f1) { // sleeves and trouser legs
  const c = canvas(512, 1024), x = c.getContext('2d'), W = 512, H = 1024, s = g.style;
  x.fillStyle = color; x.fillRect(0, 0, W, H); weave(x, W, H, s, color);
  const fc = W * 0.25;
  if (kind === 'leg') {
    if (s === 'jeans') { const gr = x.createLinearGradient(fc - 70, 0, fc + 70, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,.07)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, W, H); x.save(); x.setLineDash([6, 5]); x.strokeStyle = '#d9a441'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, H - 14); x.lineTo(W, H - 14); x.stroke(); x.restore(); }
    if (s === 'chinos') { x.strokeStyle = 'rgba(255,255,255,.28)'; x.lineWidth = 2; x.beginPath(); x.moveTo(fc, 0); x.lineTo(fc, H); x.stroke(); }
    x.strokeStyle = 'rgba(0,0,0,.12)'; x.lineWidth = 3; // knee and ankle creases
    const kneeY = (0.715 - f0) / (f1 - f0) * H;
    for (const d of [-14, 6]) { x.beginPath(); x.moveTo(fc - 50, kneeY + d); x.quadraticCurveTo(fc, kneeY + d + 12, fc + 50, kneeY + d); x.stroke(); }
    x.beginPath(); x.moveTo(fc - 60, H - 60); x.quadraticCurveTo(fc, H - 40, fc + 60, H - 60); x.stroke();
  } else if (kind === 'cuff') {
    x.fillStyle = shade(color, -0.08); x.fillRect(0, H - 60, W, 60); x.strokeStyle = 'rgba(0,0,0,.15)'; for (let k = 0; k < W; k += 9) { x.beginPath(); x.moveTo(k, H - 60); x.lineTo(k, H); x.stroke(); }
  }
  x.strokeStyle = 'rgba(0,0,0,.12)'; x.lineWidth = 3; x.beginPath(); x.moveTo(fc - 60, H * 0.35); x.quadraticCurveTo(fc, H * 0.4, fc + 60, H * 0.33); x.stroke();
  return texture(c);
}

/* ---------- face texture: the photo cut along its outline, or a drawn face ---------- */
const FACE = { phi: Math.PI * 0.82, t0: Math.PI * 0.26, t1: Math.PI * 0.99 };
const imgCache = new Map();
function loadImage(src, onload) {
  if (imgCache.has(src)) { const i = imgCache.get(src); return i.complete ? i : (i.addEventListener('load', onload, { once: true }), i); }
  const i = new Image(); i.onload = onload; i.src = src; imgCache.set(src, i); return i;
}
function faceCanvas(profile, look, hairHex, redraw) {
  const c = canvas(512, 512), x = c.getContext('2d'), W = 512, H = 512;
  const vOf = y => (Math.acos(Math.max(-1, Math.min(1, y))) - FACE.t0) / (FACE.t1 - FACE.t0) * H; // head-space y (-1..1) -> canvas row
  const uOf = xs => (0.5 + Math.asin(Math.max(-1, Math.min(1, xs))) / FACE.phi) * W;
  const f = profile.face && profile.face.src ? profile.face : null;
  if (f) {
    const img = loadImage(f.src, redraw);
    if (img.complete && img.naturalWidth) {
      const top = vOf(0.5), bot = vOf(-0.985), half = (uOf(0.86) - uOf(-0.86)) / 2;
      const fw = half * 2, fh = bot - top, fx = W / 2 - half;
      const m = canvas(512, 512), mx = m.getContext('2d');
      mx.filter = 'blur(7px)'; mx.fillStyle = '#fff'; mx.beginPath();
      (f.oval || []).forEach(([u, v], i) => { const px = fx + fw / 2 + (u - 0.5) * fw * 0.93, py = top + fh / 2 + (v - 0.5) * fh * 0.95; i ? mx.lineTo(px, py) : mx.moveTo(px, py); });
      mx.closePath(); mx.fill();
      x.drawImage(img, fx, top, fw, fh);
      x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0); x.globalCompositeOperation = 'source-over';
    }
    return c;
  }
  // drawn face
  const ey = vOf(0.04), ex = uOf(0.4) - W / 2;
  for (const sx of [-1, 1]) {
    const cx = W / 2 + sx * ex;
    x.fillStyle = '#fbfaf8'; x.beginPath(); x.ellipse(cx, ey, 22, 13, 0, 0, TAU); x.fill();
    x.fillStyle = '#4a3326'; x.beginPath(); x.arc(cx, ey, 11.5, 0, TAU); x.fill();
    x.fillStyle = '#120c09'; x.beginPath(); x.arc(cx, ey, 5.5, 0, TAU); x.fill();
    x.fillStyle = '#fff'; x.beginPath(); x.arc(cx + 4, ey - 4, 3, 0, TAU); x.fill();
    x.strokeStyle = 'rgba(40,25,20,.55)'; x.lineWidth = 2; x.beginPath(); x.ellipse(cx, ey, 22, 13, 0, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
    x.strokeStyle = shade(hairHex, -0.05); x.lineWidth = 7; x.lineCap = 'round'; x.beginPath(); x.moveTo(cx - sx * 22, ey - 26); x.quadraticCurveTo(cx, ey - 40, cx + sx * 26, ey - 28); x.stroke();
    x.fillStyle = 'rgba(224,114,106,.14)'; x.beginPath(); x.ellipse(W / 2 + sx * ex * 1.25, vOf(-0.35), 30, 16, 0, 0, TAU); x.fill();
  }
  const my = vOf(-0.55);
  x.strokeStyle = '#a9524f'; x.lineWidth = 7; x.lineCap = 'round'; x.beginPath(); x.moveTo(W / 2 - 30, my); x.quadraticCurveTo(W / 2, my + 14, W / 2 + 30, my); x.stroke();
  if (!profile.face && look.beard !== 'none') {
    x.fillStyle = hairHex; x.globalAlpha = look.beard === 'full' ? 0.95 : 0.4;
    x.beginPath(); x.moveTo(uOf(-0.97), vOf(look.beard === 'full' ? 0.05 : -0.15));
    x.quadraticCurveTo(uOf(-0.9), vOf(-0.95), W / 2, vOf(-0.995)); x.quadraticCurveTo(uOf(0.9), vOf(-0.95), uOf(0.97), vOf(look.beard === 'full' ? 0.05 : -0.15));
    x.lineTo(uOf(0.75), vOf(-0.3)); x.quadraticCurveTo(W / 2, vOf(-0.42), uOf(-0.75), vOf(-0.3)); x.closePath(); x.fill();
    x.globalAlpha = 1;
    if (look.beard === 'full') { x.fillStyle = '#a9524f'; x.beginPath(); x.ellipse(W / 2, my + 3, 26, 9, 0, 0, TAU); x.fill(); }
  }
  return c;
}


/* ---------- realistic body helpers ---------- */
/* trousers on the real body: the skin from the waistband to the ankles, pushed out by the size chart's ease at each height
   (taken from the garment's rings, so the 3D matches the fit numbers); hip part and legs get their own fabric textures */
function pantsShell(B, bodyGeo, G, lift) {
  const src = [];
  const P = bodyGeo.attributes.position.array, N = bodyGeo.attributes.normal.array, T = bodyGeo.index.array, W = B.mesh.armW, H = B.H;
  const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
  const easeP = G.pelvis.map(r => [r.f, mean(r.r.map((x, j) => x - Body3D.ringAt(B.torso, Math.min(r.f, B.torso[B.torso.length - 1].f)).r[j]))]);
  const easeL = G.legs.map((L, s) => L.map(r => [r.f, mean(r.r.map((x, j) => x - Body3D.ringAt(B.legs[s], r.f).r[j])), r]));
  const lerpTab = (tab, f) => { if (f <= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (f <= tab[i][0]) return lerp(tab[i - 1][1], tab[i][1], (f - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0])); return tab[tab.length - 1][1]; };
  const topF = G.topF, hemF = G.hemF, crF = B.crotchF;
  const fOf = v => 1 - P[v * 3 + 1] / H;
  const cov = v => W[v] > 0.5 ? 0 : clamp01(0.5 + (fOf(v) - topF) * H / 0.8) * clamp01(0.5 + (hemF - fOf(v)) * H / 0.8);
  const map = new Map(), pos = [], uv = [], cv = [], idxHip = [], idxLeg = []; let maxOff = 0;
  for (let t = 0; t < T.length; t += 3) {
    const tri = [T[t], T[t + 1], T[t + 2]];
    if (Math.max(...tri.map(cov)) < 0.2) continue;
    const fc = (fOf(tri[0]) + fOf(tri[1]) + fOf(tri[2])) / 3, legPart = fc > crF + 0.012;
    for (const v of tri) {
      const key = v * 2 + (legPart ? 1 : 0);
      if (!map.has(key)) {
        const f = fOf(v), x = P[v * 3], z = P[v * 3 + 2], s = x < 0 ? 0 : 1;
        const legW = clamp01((f - crF + 0.01) / 0.04); // blend from hip ease to leg ease just below the crotch
        let off = lerp(lerpTab(easeP, Math.min(f, 0.55)), lerpTab(easeL[s], Math.max(f, easeL[s][0][0])), legW) + lift; if (f < crF) maxOff = Math.max(maxOff, off);
        let px = P[v * 3] + N[v * 3] * off, py = P[v * 3 + 1] + N[v * 3 + 1] * off, pz = P[v * 3 + 2] + N[v * 3 + 2] * off;
        if (legW > 0.5) { // straight-leg styles: keep at least the garment ring's radius around the leg's centre line
          const R = Body3D.ringAt(G.legs[s], f), dx = px - R.cx, dz = pz - R.cz, d = Math.hypot(dx, dz) || 1, th = Math.atan2(dz, -dx), q = ((th / TAU) + 1) % 1 * R.r.length;
          const want = Math.min(...[Math.floor(q), Math.ceil(q)].map(j => R.r[j % R.r.length])) * 0.97;
          if (d < want) { px = R.cx + dx / d * want; pz = R.cz + dz / d * want; }
        }
        const C = legPart ? Body3D.ringAt(B.legs[s], Math.max(f, B.legs[s][0].f)) : Body3D.ringAt(B.torso, Math.min(f, B.torso[B.torso.length - 1].f));
        const u = (Math.atan2(z - C.cz, -(x - C.cx)) / TAU + 1) % 1;
        map.set(key, pos.length / 3); pos.push(px, py, pz); src.push(v);
        uv.push(u, legPart ? 1 - clamp01((f - 0.5) / 0.455) : 1 - clamp01((f - 0.395) / 0.155)); cv.push(cov(v));
      }
      (legPart ? idxLeg : idxHip).push(map.get(key));
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('cover', new THREE.Float32BufferAttribute(cv, 1)); g.setAttribute('src', new THREE.Float32BufferAttribute(src, 1)); // the skin vertex each point came from
  g.setIndex([...idxHip, ...idxLeg]); g.addGroup(0, idxHip.length, 0); g.addGroup(idxHip.length, idxLeg.length, 1); g.computeVertexNormals();
  g.userData.maxOff = maxOff;
  return g;
}

const inflate = (r, d) => r.r ? { ...r, a: r.a + d, b: r.b + d, r: r.r.map(x => x + d) } : { ...r, a: r.a + d, b: r.b + d };
/* a sleeve that follows the real arm: the arm skin pushed out by the ease, cut smoothly at tEnd (0 shoulder, 1 elbow, 2 wrist) */
function sleeveShell(B, bodyGeo, A, tEnd, ease) {
  const src = [];
  const P = bodyGeo.attributes.position.array, N = bodyGeo.attributes.normal.array, T = bodyGeo.index.array, W = B.mesh.armW;
  const S = new THREE.Vector3(...A.S), E = new THREE.Vector3(...A.E), Wr = new THREE.Vector3(...A.W), se = E.clone().sub(S), ew = Wr.clone().sub(E);
  const v3 = new THREE.Vector3(), tmp = new THREE.Vector3(), L1 = se.length(), L2 = ew.length();
  const tOf = v => { v3.set(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); const a = tmp.copy(v3).sub(S).dot(se) / (L1 * L1); if (a < 1) return a; return 1 + clamp01(tmp.copy(v3).sub(E).dot(ew) / (L2 * L2)); };
  const cm = v => (tEnd - tOf(v)) * (tEnd <= 1 ? L1 : L2); // cm before the cuff
  const cov = v => Math.sign(P[v * 3]) !== A.side || W[v] < 0.03 ? 0 : clamp01(0.5 + cm(v) / 0.8) * clamp01((W[v] - 0.06) / 0.08 + 0.5);
  const fwd = new THREE.Vector3(0, 0, 1), map = new Map(), pos = [], uv = [], cv = [], idx = [];
  for (let t = 0; t < T.length; t += 3) {
    const tri = [T[t], T[t + 1], T[t + 2]];
    if (Math.max(...tri.map(cov)) < 0.2) continue;
    for (const v of tri) {
      if (!map.has(v)) {
        const tt = tOf(v), axis = (tt < 1 ? se : ew).clone().normalize(), c = (tt < 1 ? S.clone().addScaledVector(se, clamp01(tt)) : E.clone().addScaledVector(ew, clamp01(tt - 1)));
        const rel = new THREE.Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]).sub(c); rel.addScaledVector(axis, -rel.dot(axis));
        const side = new THREE.Vector3().crossVectors(axis, fwd).normalize(), front = new THREE.Vector3().crossVectors(side, axis);
        const ang = Math.atan2(rel.dot(front), -rel.dot(side) * A.side);
        const off = ease * (1 + 0.25 * clamp01(1 - tt)); // a little fuller at the shoulder
        map.set(v, pos.length / 3); pos.push(P[v * 3] + N[v * 3] * off, P[v * 3 + 1] + N[v * 3 + 1] * off, P[v * 3 + 2] + N[v * 3 + 2] * off); src.push(v);
        uv.push(((ang / TAU) + 1.25) % 1, 1 - clamp01(tt / Math.max(0.3, tEnd))); cv.push(cov(v));
      }
      idx.push(map.get(v));
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('cover', new THREE.Float32BufferAttribute(cv, 1)); g.setAttribute('src', new THREE.Float32BufferAttribute(src, 1)); g.setIndex(idx); g.computeVertexNormals(); // src: the skin vertex each point came from
  return g;
}

/* The top of a shirt, sweater, jacket or dress on the real body: shoulders, upper chest and sleeves are ONE surface,
   the skin pushed out along its normals (rings can't follow the top of a shoulder, a shell can). Toward the chest it
   moves over onto the garment's own outline, where the ring loft takes over (see build). Cut smoothly at the
   neckline, the sleeve end and just below the split. Two material groups: body (0) and sleeves (1). */
function topShell(B, bodyGeo, o) {
  const src = [];
  const P = bodyGeo.attributes.position.array, N = bodyGeo.attributes.normal.array, T = bodyGeo.index.array, W = B.mesh.armW, H = B.H;
  const { rings, fBlend, fEnd, e0, f0, f1, sleeves, neckDrop } = o;
  const fOf = v => 1 - P[v * 3 + 1] / H, smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const nk = B.torso[0], nY = B.Y(nk.f + 0.006);
  const arms = B.arms.map((A, i) => {
    const S = new THREE.Vector3(...A.S), E = new THREE.Vector3(...A.E), Wr = new THREE.Vector3(...A.W), se = E.clone().sub(S), ew = Wr.clone().sub(E);
    return { A, S, E, se, ew, L1: se.length(), L2: ew.length(), sl: sleeves[i] };
  });
  const v3 = new THREE.Vector3(), tmp = new THREE.Vector3();
  const armOf = v => arms.find(a => Math.sign(P[v * 3]) === a.A.side) || arms[0];
  const tOf = (a, v) => { v3.set(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); const s = tmp.copy(v3).sub(a.S).dot(a.se) / (a.L1 * a.L1); if (s < 1) return s; return 1 + clamp01(tmp.copy(v3).sub(a.E).dot(a.ew) / (a.L2 * a.L2)); };
  const armK = v => smooth(0.25, 0.75, W[v]); // 0 body, 1 sleeve
  // coverage: > 0.5 is fabric; each edge is a distance in cm, eased over ±1.5 cm so the cut line stays smooth across big triangles
  const cov = v => {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    // the neckline hugs the base of the neck: outside the neck's own outline (+1.2 cm), or below it; lower at the front
    const k = clamp01((y - nk.y) / Math.max(1, B.head.cy - nk.y)), ncx = lerp(nk.cx, 0, k), ncz = lerp(nk.cz, B.head.cz, k * 0.6);
    const th = Math.atan2(z - ncz, -(x - ncx)), q = ((th / TAU) + 1) % 1 * nk.r.length, j0 = Math.floor(q) % nk.r.length;
    const rn = lerp(nk.r[j0], nk.r[(j0 + 1) % nk.r.length], q - Math.floor(q)), front = clamp01(Math.sin(th));
    const neck = Math.min(Math.max(nY - y, Math.hypot(x - ncx, z - ncz) - rn - 1.2) - neckDrop * front * front, nY + 6 - y);
    const split = lerp((fEnd - fOf(v)) * H, 99, smooth(0.3, 0.6, W[v])); // the hem, or just under the loft's top
    const a = armOf(v), cuff = a.sl ? (a.sl.tEnd - tOf(a, v)) * (a.sl.tEnd <= 1 ? a.L1 : a.L2) : -5 + (0.25 - W[v]) * 20;
    const arm = lerp(99, cuff, smooth(0.1, 0.4, W[v]));
    return clamp01(0.5 + Math.min(neck, split, arm) / 3);
  };
  const place = v => {
    const p = new THREE.Vector3(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]), n = new THREE.Vector3(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]), f = fOf(v);
    // body: along the normal near the shoulders, onto the garment outline (radially, around its centre) toward the split
    const pN = p.clone().addScaledVector(n, e0);
    const k = smooth(fBlend - 0.07, fBlend - 0.015, f); // full outline by the bust point: fabric bridges the hollows, it doesn't dip into them
    let pb = pN;
    if (k > 0) {
      const R = Body3D.ringAt(rings, Math.max(rings[0].f, f)), dx = p.x - R.cx, dz = p.z - R.cz, d = Math.hypot(dx, dz) || 1;
      const th = Math.atan2(dz, -dx), q = ((th / TAU) + 1) % 1 * R.r.length, j0 = Math.floor(q) % R.r.length;
      const rg = lerp(R.r[j0], R.r[(j0 + 1) % R.r.length], q - Math.floor(q)) + 0.06; // a hair outside the loft: where they overlap the shell shows, and its smooth cut hands over to the loft
      const want = Math.max(d + e0, rg), pR = new THREE.Vector3(R.cx + dx / d * want, p.y, R.cz + dz / d * want);
      pb = pN.clone().lerp(pR, k);
    }
    const a = armOf(v), ak = armK(v);
    if (!ak || !a.sl) return pb;
    const tt = tOf(a, v), pA = p.clone().addScaledVector(n, a.sl.ease * (1 + 0.25 * clamp01(1 - tt)));
    return pb.lerp(pA, ak);
  };
  const uvOf = (v, grp) => {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
    if (grp === 0) { const C = Body3D.ringAt(B.torso, Math.min(Math.max(fOf(v), B.torso[0].f), B.torso[B.torso.length - 1].f)); return [((Math.atan2(z - C.cz, -(x - C.cx)) / TAU) + 1) % 1, 1 - (fOf(v) - f0) / (f1 - f0)]; }
    const a = armOf(v), tt = tOf(a, v), axis = (tt < 1 ? a.se : a.ew).clone().normalize(), c = tt < 1 ? a.S.clone().addScaledVector(a.se, clamp01(tt)) : a.E.clone().addScaledVector(a.ew, clamp01(tt - 1));
    const rel = new THREE.Vector3(x, y, z).sub(c); rel.addScaledVector(axis, -rel.dot(axis));
    const side = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 0, 1)).normalize(), fr = new THREE.Vector3().crossVectors(side, axis);
    return [((Math.atan2(rel.dot(fr), -rel.dot(side) * a.A.side) / TAU) + 1.25) % 1, 1 - clamp01(tt / Math.max(0.3, a.sl ? a.sl.tEnd : 0.3))];
  };
  const pos = [], uv = [], cv = [], idx = [[], []], copies = new Map(), cache = new Map(), placed = new Map(), covC = new Map();
  const C = v => { if (!covC.has(v)) covC.set(v, cov(v)); return covC.get(v); };
  const put = (v, grp, wrap) => {
    const key = (v * 2 + grp) * 2 + (wrap ? 1 : 0);
    if (!cache.has(key)) {
      if (!placed.has(v)) placed.set(v, place(v));
      const p = placed.get(v), [u, vv] = uvOf(v, grp);
      cache.set(key, pos.length / 3); pos.push(p.x, p.y, p.z); src.push(v); uv.push(u + (wrap && u < 0.5 ? 1 : 0), vv); cv.push(C(v));
      (copies.get(v) || copies.set(v, []).get(v)).push(cache.get(key));
    }
    return cache.get(key);
  };
  for (let t = 0; t < T.length; t += 3) {
    const tri = [T[t], T[t + 1], T[t + 2]];
    if (Math.max(C(tri[0]), C(tri[1]), C(tri[2])) < 0.2) continue;
    const grp = (W[tri[0]] + W[tri[1]] + W[tri[2]]) / 3 > 0.5 && arms[0].sl ? 1 : 0;
    const us = tri.map(v => uvOf(v, grp)[0]), wrap = Math.max(...us) - Math.min(...us) > 0.5; // across the texture seam
    for (const v of tri) idx[grp].push(put(v, grp, wrap));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('cover', new THREE.Float32BufferAttribute(cv, 1)); g.setAttribute('src', new THREE.Float32BufferAttribute(src, 1)); // the skin vertex each point came from
  g.setIndex([...idx[0], ...idx[1]]); g.addGroup(0, idx[0].length, 0); g.addGroup(idx[0].length, idx[1].length, 1); g.computeVertexNormals();
  const nr = g.attributes.normal; // one normal for all copies of a skin vertex: no lighting seam at the sleeve seam or the texture seam
  for (const list of copies.values()) if (list.length > 1) {
    const s = new THREE.Vector3(); for (const i of list) s.add(new THREE.Vector3(nr.getX(i), nr.getY(i), nr.getZ(i))); s.normalize();
    for (const i of list) nr.setXYZ(i, s.x, s.y, s.z);
  }
  return g;
}

const clamp01 = t => Math.max(0, Math.min(1, t));
/* drape results by input: changing a colour or the fit map rebuilds the meshes but reuses the settled cloth */
const DRAPE_CACHE = new Map(), BODY_COLLIDER = { key: null, C: null };
const checksum = a => { let h = 0; for (let i = 0; i < a.length; i += 7) h = (h * 31 + Math.round(a[i] * 100)) | 0; return h; };
/* skin with fabric painted where the vertex attribute `cover` > 0.5 (underwear), with a stitched edge */
function coverSkin(skin, cloth) {
  const m = skin.clone();
  m.onBeforeCompile = sh => {
    sh.uniforms.uCloth = { value: new THREE.Color(cloth) };
    sh.vertexShader = 'attribute float cover;\nvarying float vCover;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCover = cover;');
    sh.fragmentShader = 'uniform vec3 uCloth;\nvarying float vCover;\n' + sh.fragmentShader.replace('#include <color_fragment>',
      '#include <color_fragment>\n float kC = smoothstep(0.47, 0.53, vCover); float seam = smoothstep(0.5, 0.53, vCover) - smoothstep(0.57, 0.62, vCover);\n diffuseColor.rgb = mix(diffuseColor.rgb, uCloth * (1.0 - 0.12 * seam), kC);');
  };
  m.customProgramCacheKey = () => 'coverSkin';
  return m;
}
/* a material that keeps only where the vertex attribute `cover` > 0.5: a smooth hairline */
function coverCut(m, hem = false) {
  // the edge is anti-aliased with alpha-to-coverage (no stair-steps); garments get a slightly darker turned hem along the cut
  m.alphaToCoverage = true;
  // the alpha decides which samples the cloth covers, but must not reach the canvas: it is transparent (alpha: true),
  // so an edge pixel with alpha < 1 let the light page behind show through as a white dotted fringe along every hem,
  // cuff and neckline (DEF-14). Colour is written as is; alpha is set to 1 wherever the cloth covers a sample.
  m.blending = THREE.CustomBlending; m.blendEquation = m.blendEquationAlpha = THREE.AddEquation;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.ZeroFactor;
  m.blendSrcAlpha = THREE.ConstantAlphaFactor; m.blendDstAlpha = THREE.ZeroFactor; m.blendAlpha = 1;
  m.onBeforeCompile = sh => {
    sh.vertexShader = 'attribute float cover;\nvarying float vCover;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vCover = cover;');
    sh.fragmentShader = 'varying float vCover;\n' + sh.fragmentShader
      .replace('void main() {', 'void main() {\n if (vCover < 0.42) discard;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n float fwC = max(fwidth(vCover), 1e-4);\n diffuseColor.a *= smoothstep(0.5 - fwC, 0.5 + fwC, vCover);' +
        (hem ? '\n diffuseColor.rgb *= 1.0 - 0.07 * (1.0 - smoothstep(0.56, 0.6, vCover)) - 0.05 * (smoothstep(0.6, 0.61, vCover) - smoothstep(0.615, 0.625, vCover));' : ''));
  };
  m.customProgramCacheKey = () => 'coverCut' + (hem ? 'H' : '');
  return m;
}
/* hair grown over the real skull: a shell above a hairline that is high at the forehead and low at the nape */
function hairShell(B, bodyGeo, style) {
  const P = bodyGeo.attributes.position.array, N = bodyGeo.attributes.normal.array, T = bodyGeo.index.array, hd = B.head, E = B.eyes;
  const ey = (E[0].c[1] + E[1].c[1]) / 2, ipd = Math.abs(E[1].c[0] - E[0].c[0]), neckY = B.neck[1];
  const front = ey + ipd * (style === 'buzz' ? 1.25 : 1.1), side = ey + ipd * 0.3, back = ey - ipd * (style === 'short' || style === 'buzz' ? 1.25 : 1.6);
  const base = { short: 0.5, buzz: 0.15, long: 0.55, curly: 1.1, bun: 0.45 }[style] ?? 0.5, crown = { short: 0.9, buzz: 0.05, long: 0.5, curly: 1.2, bun: 0.3 }[style] ?? 0.6;
  const cov = v => {
    const y = P[v * 3 + 1], z = clamp01Signed((P[v * 3 + 2] - hd.cz) / hd.rz), line = z > 0 ? lerp(side, front, Math.pow(z, 0.7)) : lerp(side, back, Math.pow(-z, 0.8));
    return y < neckY ? 0 : clamp01(0.5 + (y - line) / 0.8);
  };
  const map = new Map(), pos = [], cv = [], idx = [];
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2];
    if (Math.max(cov(a), cov(b), cov(c)) < 0.25 || B.mesh.armW[a] > 0.5) continue;
    for (const v of [a, b, c]) {
      if (!map.has(v)) {
        const y = P[v * 3 + 1], up = clamp01((y - ey) / (hd.top - ey)), bump = style === 'curly' ? 0.45 * Math.sin(P[v * 3] * 1.7) * Math.sin(P[v * 3 + 2] * 1.9 + y * 1.3) : 0;
        const off = base + crown * up * up + bump;
        map.set(v, pos.length / 3); pos.push(P[v * 3] + N[v * 3] * off, y + N[v * 3 + 1] * off, P[v * 3 + 2] + N[v * 3 + 2] * off); cv.push(cov(v));
      }
      idx.push(map.get(v));
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('cover', new THREE.Float32BufferAttribute(cv, 1)); g.setIndex(idx); g.computeVertexNormals();
  return { geo: g, ey, ipd };
}
const clamp01Signed = t => Math.max(-1, Math.min(1, t));

function shell(geo, keep, off) { // the skin triangles whose vertices pass `keep`, pushed out along the normals
  const P = geo.attributes.position.array, N = geo.attributes.normal.array, T = geo.index.array, map = new Map(), pos = [], idx = [];
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t], b = T[t + 1], c = T[t + 2];
    if (!keep(a) || !keep(b) || !keep(c)) continue;
    for (const v of [a, b, c]) {
      if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P[v * 3] + N[v * 3] * off, P[v * 3 + 1] + N[v * 3 + 1] * off, P[v * 3 + 2] + N[v * 3 + 2] * off); }
      idx.push(map.get(v));
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
function eyeTexture(irisHex) {
  const c = canvas(512, 256), x = c.getContext('2d'), W = 512, H = 256, cx = W * 0.25, cy = H / 2;
  x.fillStyle = '#f2eee8'; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(cx, cy, 2, cx, cy, W * 0.06);
  g.addColorStop(0, '#0b0705'); g.addColorStop(0.42, '#0b0705'); g.addColorStop(0.47, shade(irisHex, 0.12)); g.addColorStop(0.9, irisHex); g.addColorStop(1, '#1b120c');
  x.save(); x.translate(cx, cy); x.scale(1, 2); x.fillStyle = g; x.beginPath(); x.arc(0, 0, W * 0.06, 0, TAU); x.fill(); x.restore();
  x.fillStyle = 'rgba(255,255,255,.85)'; x.beginPath(); x.ellipse(cx + 9, cy - 16, 5, 9, 0, 0, TAU); x.fill();
  return texture(c);
}
/* The face: the photo laid on the real face, eyes on eyes and chin on chin; or drawn brows and lips with real eyeballs. */
function realFace(B, profile, look, hairHex, hasPhoto, bodyGeo, add, sphere) {
  const E = B.eyes, P = B.mesh.pos, ey = (E[0].c[1] + E[1].c[1]) / 2, ipd = Math.abs(E[1].c[0] - E[0].c[0]), chinY = B.chin ? B.chin[1] : ey - ipd * 1.9;
  const f = hasPhoto ? profile.face : null, ev = (f && f.eyes) || { v: 0.42, u: 0.5, gap: 0.45 };
  const Hf = (ey - chinY) / (1 - ev.v), topY = chinY + Hf, Wf = ipd / ev.gap, x0 = -ev.u * Wf, hd = B.head;
  const U = x => (x - x0) / Wf, V = y => (topY - y) / Hf; // 0..1 across the face box (V from the top)
  // decal surface: the front of the head between the chin and the forehead (+ eyeballs when a photo is used)
  const keep = v => { const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2]; return y > chinY - 2 && y < topY + 1 && z > hd.cz - hd.rz * 0.15 && Math.abs(x) < Wf * 0.62; };
  const N = bodyGeo.attributes.normal.array, T = bodyGeo.index.array, pos = [], uv = [], idx = [], map = new Map();
  const put = (v, off) => { if (!map.has(v)) { map.set(v, pos.length / 3); const x = P[v * 3] + N[v * 3] * off, y = P[v * 3 + 1] + N[v * 3 + 1] * off, z = P[v * 3 + 2] + N[v * 3 + 2] * off; pos.push(x, y, z); uv.push(U(x), 1 - V(y)); } idx.push(map.get(v)); };
  for (let t = 0; t < T.length; t += 3) if (keep(T[t]) && keep(T[t + 1]) && keep(T[t + 2])) { put(T[t], 0.03); put(T[t + 1], 0.03); put(T[t + 2], 0.03); }
  if (f) for (const tri of [B.mesh.eyeL, B.mesh.eyeR]) for (let t = 0; t < tri.length; t++) {
    const v = tri[t]; if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); uv.push(U(P[v * 3]), 1 - V(P[v * 3 + 1])); } idx.push(map.get(v));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const c = canvas(512, Math.round(512 / Math.max(0.5, Wf / Hf))), x = c.getContext('2d'), W = c.width, Hc = c.height;
  const X = xx => U(xx) * W, Y = yy => V(yy) * Hc;
  if (f) {
    const img = loadImage(f.src, () => { if (viewerRedraw) viewerRedraw(); });
    if (img.complete && img.naturalWidth) {
      const m = canvas(W, Hc), mx = m.getContext('2d');
      mx.filter = `blur(${Math.round(W * 0.022)}px)`; mx.fillStyle = '#fff'; mx.beginPath();
      (f.oval || []).forEach(([u, v], i) => { const px = W / 2 + (u - 0.5) * W * 0.9, py = Hc / 2 + (v - 0.5) * Hc * 0.94; i ? mx.lineTo(px, py) : mx.moveTo(px, py); });
      mx.closePath(); mx.fill();
      x.drawImage(img, 0, 0, W, Hc);
      x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0); x.globalCompositeOperation = 'source-over';
    }
  } else {
    // eyeballs with irises
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture('#5a3b28'), roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05 });
    for (const e of E) sphere(e.c, [e.r * 0.97, e.r * 0.97, e.r * 0.97], eyeMat, 32);
    // brows
    x.strokeStyle = shade(hairHex, 0.02); x.lineCap = 'round'; x.globalAlpha = 0.85; x.lineWidth = Hc * 0.022;
    for (const e of E) {
      const s = Math.sign(e.c[0]), y0 = Y(e.c[1] + ipd * 0.27);
      x.beginPath(); x.moveTo(X(e.c[0] - s * ipd * 0.17), y0 + Hc * 0.008); x.quadraticCurveTo(X(e.c[0] + s * ipd * 0.05), y0 - Hc * 0.02, X(e.c[0] + s * ipd * 0.36), y0 + Hc * 0.006); x.stroke();
    }
    x.globalAlpha = 1;
    // lips
    const my = Y(chinY + (ey - chinY) * 0.36), mw = ipd * 0.42;
    const lg = x.createLinearGradient(0, my - Hc * 0.02, 0, my + Hc * 0.025); lg.addColorStop(0, 'rgba(160,70,70,.55)'); lg.addColorStop(1, 'rgba(175,85,80,.4)');
    x.fillStyle = lg; x.beginPath(); x.moveTo(X(-mw), my); x.quadraticCurveTo(X(0), my - Hc * 0.028, X(mw), my); x.quadraticCurveTo(X(0), my + Hc * 0.035, X(-mw), my); x.fill();
    x.strokeStyle = 'rgba(90,35,35,.45)'; x.lineWidth = 2; x.beginPath(); x.moveTo(X(-mw), my); x.quadraticCurveTo(X(0), my + Hc * 0.006, X(mw), my); x.stroke();
    if (look.beard !== 'none') {
      x.fillStyle = hairHex; x.globalAlpha = look.beard === 'full' ? 0.92 : 0.38; x.filter = 'blur(2px)';
      const top = look.beard === 'full' ? ey - ipd * 0.35 : ey - ipd * 0.6;
      x.beginPath(); x.moveTo(X(-Wf * 0.48), Y(top)); x.quadraticCurveTo(X(-Wf * 0.45), Y(chinY - 1), X(0), Y(chinY - 1.6)); x.quadraticCurveTo(X(Wf * 0.45), Y(chinY - 1), X(Wf * 0.48), Y(top));
      x.lineTo(X(Wf * 0.3), Y(top - ipd * 0.2)); x.quadraticCurveTo(X(0), my - Hc * 0.06, X(-Wf * 0.3), Y(top - ipd * 0.2)); x.closePath(); x.fill();
      x.filter = 'none'; x.globalAlpha = 1;
      if (look.beard === 'full') { x.fillStyle = 'rgba(160,70,70,.7)'; x.beginPath(); x.ellipse(X(0), my, mw / Wf * W * 0.9, Hc * 0.018, 0, 0, TAU); x.fill(); }
    }
  }
  const mat = new THREE.MeshStandardMaterial({ map: texture(c), transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  add(g, mat, false);
}
let viewerRedraw = null;

/* ---------- the viewer ---------- */
export function createViewer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.className = 'twin3d-canvas';
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(26, 1, 5, 3000);
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enablePan: false, enableDamping: true, dampingFactor: 0.08, minPolarAngle: Math.PI * 0.3, maxPolarAngle: Math.PI * 0.56, rotateSpeed: 0.8, zoomSpeed: 0.6, zoomToCursor: true });
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0xb7a58a, 1.15));
  const key = new THREE.DirectionalLight(0xffffff, 2.3); key.position.set(70, 200, 150); key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -70, right: 70, top: 210, bottom: -10, near: 10, far: 600 }); key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -0.0004; key.shadow.radius = 4;
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xdfe7ff, 0.7); fill.position.set(-160, 90, 80); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xfff1dd, 1.3); rim.position.set(-40, 170, -190); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(90, 48), new THREE.ShadowMaterial({ opacity: 0.12 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  { // soft contact shadow under the feet
    const c = canvas(256, 256), x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(60,40,20,.42)'); g.addColorStop(0.45, 'rgba(60,40,20,.16)'); g.addColorStop(1, 'rgba(60,40,20,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    const blob = new THREE.Mesh(new THREE.PlaneGeometry(64, 40), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.05; scene.add(blob);
  }
  let group = null, H = 170, raf = 0, spinning = false, fitted = false, touched = false, last = null;

  const render = () => { raf = 0; controls.update(); renderer.render(scene, camera); if (spinning || controls.enableDamping && controls._needsMore) req(); };
  const req = () => { if (!raf) raf = requestAnimationFrame(render); };
  controls.addEventListener('change', req);
  controls.addEventListener('start', () => { controls._needsMore = true; touched = true; });
  controls.addEventListener('end', () => { setTimeout(() => { controls._needsMore = false; }, 600); req(); });
  const resize = () => {
    const w = container.clientWidth || 300, h = container.clientHeight || 400;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); if (!touched) frame(); req();
  };
  const ro = new ResizeObserver(resize); ro.observe(container);

  function frame() {
    const fov = camera.fov * Math.PI / 180, need = H * 1.16, dist = (need / 2) / Math.tan(fov / 2) / Math.min(1, camera.aspect * 1.9);
    controls.target.set(0, H * 0.5, 0); controls.minDistance = dist * 0.35; controls.maxDistance = dist * 1.3;
    camera.position.set(0, H * 0.53, dist);
  }
  function disposeGroup(gp) {
    gp.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); });
  }

  function build(profile, layers, opts) {
    const B = (typeof Human !== 'undefined' && Human.available) ? Human.fit(profile) : Body3D.body(profile), gp = new THREE.Group();
    H = B.H;
    const skinHex = profile.skin || '#e0ac88', hairHex = profile.hair || '#2b211b';
    const look = { hair: profile.sex === 0 ? 'long' : 'short', beard: 'none', glasses: false, ...(profile.look || {}) };
    const skin = new THREE.MeshPhysicalMaterial({ color: skinHex, roughness: 0.52, sheen: 0.25, sheenColor: new THREE.Color(shade(skinHex, 0.25)), side: THREE.DoubleSide });
    // zLayer: which garment layer is being added (0 = body and face). Where two layers touch (a shirt cuff inside a jacket
    // sleeve) their surfaces are a fraction of a millimetre apart and the depth test flickered between them, so the shirt
    // showed through the jacket in streaks (DEF-15): each layer's depth is pulled a little towards the camera.
    let zLayer = 0;
    const add = (geo, mat, shadow = true) => {
      if (zLayer) for (const x of [].concat(mat)) { x.polygonOffset = true; x.polygonOffsetFactor = 0; x.polygonOffsetUnits = -8 * zLayer; } // constant only: a slope term pulled the inner layer forward at the outline
      const m = new THREE.Mesh(geo, mat); m.castShadow = shadow; m.receiveShadow = true; gp.add(m); return m;
    };
    const sphere = (c, r, mat, seg = 32) => { const m = add(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)), mat); m.position.set(...c); m.scale.set(...r); return m; };
    const fabric = (map, style) => new THREE.MeshPhysicalMaterial({ map, roughness: style === 'blazer' || style === 'coat' ? 0.75 : 0.88, sheen: 0.6, sheenRoughness: 0.75, sheenColor: new THREE.Color(0xffffff).multiplyScalar(0.25), side: THREE.DoubleSide });

    // ---- body ----
    let bodyGeo = null;
    if (B.real) {
      const L = B.levels; HEAT_BAND = { chest: [L.chest - 0.035, L.chest + 0.035], waist: [L.waist - 0.03, L.waist + 0.03], hips: [L.hips - 0.035, L.hips + 0.035] };
      bodyGeo = new THREE.BufferGeometry();
      bodyGeo.setAttribute('position', new THREE.BufferAttribute(B.mesh.pos, 3));
      bodyGeo.setIndex(new THREE.BufferAttribute(B.mesh.tri, 1));
      bodyGeo.computeVertexNormals();
      const P = B.mesh.pos, W = B.mesh.armW, nv = P.length / 3;
      // underwear painted on the skin: a coverage value per vertex, cut smoothly in the shader (no jagged triangle edges)
      const yTop = B.Y(lerp(L.waist, L.hips, 0.45)), yCr = B.Y(B.crotchF), yc = B.Y(L.chest), cover = new Float32Array(nv);
      for (let v = 0; v < nv; v++) {
        const x = Math.abs(P[v * 3]), y = P[v * 3 + 1];
        let d = Math.min(yTop - y, y - (yCr - (B.male ? 5.5 : 3.5) + Math.max(0, x - 3) * 0.6), (0.5 - W[v]) * 20);
        if (!B.male) d = Math.max(d, Math.min(y - (yc - 7), yc + 6 - y, (0.3 - W[v]) * 20));
        cover[v] = clamp01(0.5 + d / 1.5);
      }
      bodyGeo.setAttribute('cover', new THREE.BufferAttribute(cover, 1));
      add(bodyGeo, coverSkin(skin, 0xebe6dd));
      // sneakers shaped on the real feet: a shell over the foot, white upper, grey sole, smooth cut below the ankle
      {
        const N = bodyGeo.attributes.normal.array, T = B.mesh.tri, map = new Map(), pos = [], col = [], cv = [], idx = [];
        const ankY = Math.min(...B.feet.map(F => F.ankle[1])) + 1.2, cov = v => clamp01(0.5 + (ankY - P[v * 3 + 1]) / 0.8);
        const white = new THREE.Color(0xf4f2ee), sole = new THREE.Color(0xc9c2b6), lace = new THREE.Color(0xdcd6cc);
        for (let t = 0; t < T.length; t += 3) {
          const tri = [T[t], T[t + 1], T[t + 2]];
          if (Math.max(...tri.map(cov)) < 0.25) continue;
          for (const v of tri) {
            if (!map.has(v)) {
              const y = P[v * 3 + 1], off = 0.55 + (y < 2.2 ? 0.35 : 0), c = y < 1.6 ? sole : (N[v * 3 + 1] > 0.55 && P[v * 3 + 2] > 4 ? lace : white);
              map.set(v, pos.length / 3); pos.push(P[v * 3] + N[v * 3] * off, Math.max(0, y + N[v * 3 + 1] * off), P[v * 3 + 2] + N[v * 3 + 2] * off);
              col.push(c.r, c.g, c.b); cv.push(cov(v));
            }
            idx.push(map.get(v));
          }
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('cover', new THREE.Float32BufferAttribute(cv, 1)); g.setIndex(idx); g.computeVertexNormals();
        add(g, coverCut(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, sheen: 0.3, side: THREE.DoubleSide })));
      }
    } else {
      HEAT_BAND = HEAT_DEFAULT;
      const neckTop = { ...B.torso[0], f: 0.09, y: B.Y(0.09), a: B.torso[0].a * 0.9, b: B.torso[0].b * 0.92 };
      add(loft([neckTop, ...B.torso], { capBottom: true }), skin);
      for (const L of B.legs) add(loft(L, { seg: 40 }), skin);
      for (const A of B.arms) {
        add(loft(A.rings, { seg: 32 }), skin);
        sphere(A.S, [A.rU * 1.05, A.rU * 0.98, A.rU * 1.0], skin);
        const dir = new THREE.Vector3(...A.W).sub(new THREE.Vector3(...A.E)).normalize(), hl = B.H * 0.1;
        const hand = sphere([0, 0, 0], [A.rW * 0.62, hl * 0.5, A.rW * 1.45], skin); // palm faces the leg: thin from the front
        hand.position.copy(new THREE.Vector3(...A.W).addScaledVector(dir, hl * 0.42));
        hand.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
        const thumb = sphere([0, 0, 0], [A.rW * 0.32, hl * 0.22, A.rW * 0.32], skin, 16);
        thumb.position.copy(new THREE.Vector3(...A.W).addScaledVector(dir, hl * 0.28)).add(new THREE.Vector3(-A.side * A.rW * 0.3, 0, A.rW * 1.15));
      }
      // shoes
      const shoeMat = new THREE.MeshPhysicalMaterial({ color: 0xf3f1ec, roughness: 0.6, sheen: 0.3 });
      const soleMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.9 });
      for (const L of B.legs) {
        const a = L[L.length - 1];
        sphere([a.cx, 4.2, a.cz + 4.2], [a.a * 1.35, 4.2, 12.5], shoeMat);
        const sole = add(new THREE.CylinderGeometry(1, 1, 1.4, 32), soleMat); sole.position.set(a.cx, 0.7, a.cz + 4.2); sole.scale.set(a.a * 1.4, 1, 12.8);
      }
      // base layer (neutral underwear)
      const uw = new THREE.MeshPhysicalMaterial({ color: 0xebe6dd, roughness: 0.8, sheen: 0.5, side: THREE.DoubleSide });
      const grow = (r, d) => ({ ...r, a: r.a + d, b: r.b + d });
      add(loft(Body3D.cut(B.torso, 0.445, 0.545).map(r => grow(r, 0.25)), { capBottom: true }), uw);
      for (const L of B.legs) add(loft(Body3D.cut(L, 0.5, B.male ? 0.57 : 0.535).map(r => grow(r, 0.25)), { seg: 40 }), uw);
      if (!B.male) add(loft(Body3D.cut(B.torso, 0.228, 0.3).map(r => grow(r, 0.3))), uw);
    }

    // ---- clothes, inside-out ----
    const order = ['bottom', 'dress', 'top', 'outer'];
    const keys = Object.keys(layers).filter(k => layers[k]).sort((a, b) => order.indexOf(a.split('#')[0]) - order.indexOf(b.split('#')[0]));
    let under = skinHex, extra = 0, pantsOut = 0;
    // cloth drape (js/drape.js): each piece settles on the body and on the layers under it, instead of copying the skin's shape (DEF-11)
    const useDrape = B.real && typeof Drape !== 'undefined' && opts.drape !== false, colliders = [], drapeLog = [];
    let chain = B.mesh.pos.length + ':' + checksum(B.mesh.pos); // what the next piece rests on
    const placed = [], lofts = []; // draped pieces so far, inside-out; ring lofts (long hems) that later layers tuck under them
    const smooth = (geo, weld) => { // new normals; copies of one point share one normal: no seams in the light
      geo.attributes.position.needsUpdate = true; geo.computeVertexNormals();
      const nr = geo.attributes.normal, sum = new Float32Array(weld.n * 3);
      for (let i = 0; i < nr.count; i++) { const u = weld.id[i] * 3; sum[u] += nr.getX(i); sum[u + 1] += nr.getY(i); sum[u + 2] += nr.getZ(i); }
      for (let i = 0; i < nr.count; i++) { const u = weld.id[i] * 3, l = Math.hypot(sum[u], sum[u + 1], sum[u + 2]) || 1; nr.setXYZ(i, sum[u] / l, sum[u + 1] / l, sum[u + 2] / l); }
    };
    if (useDrape) { // the body's collider is the same until the body changes: build it once
      if (BODY_COLLIDER.key !== chain) { BODY_COLLIDER.key = chain; BODY_COLLIDER.C = Drape.collider(B.mesh.pos, B.mesh.tri, bodyGeo.attributes.normal.array, 3); }
      colliders.push({ C: BODY_COLLIDER.C, gap: 0.35, body: true });
    }
    if (typeof window !== 'undefined') window.TwinDrapeLog = drapeLog; // timings, for the Quality Lab and debugging
    // learned drape (js/drape_model.js): the model puts the cloth near where it settles, the solver polishes in 6 steps, not 16
    const learned = useDrape && typeof DrapeModel !== 'undefined' && opts.learned !== false ? { model: DrapeModel, iters: 6 } : {};
    const drape = (geo, o = {}) => {
      if (!useDrape) return geo;
      const t0 = performance.now(), P = geo.attributes.position.array, key = chain + '|' + P.length + ':' + checksum(P);
      let r = DRAPE_CACHE.get(key), hit = !!r;
      if (typeof window !== 'undefined' && window.TwinDrapeDebug) window.TwinDrapeDebug.push({ name: o.name, P0: P.slice(), index: geo.index.array, colliders: colliders.slice(), o });
      if (!r) {
        r = Drape.relax({ pos: P, index: geo.index.array }, colliders.map(c => c.body ? { C: c.C, gap: o.bodyGap ?? 0.35 } : { C: c.C, gap: 0.3, depth: 3, ignoreBelow: -3 }), { ...o, ...learned });
        DRAPE_CACHE.set(key, r); if (DRAPE_CACHE.size > 40) DRAPE_CACHE.delete(DRAPE_CACHE.keys().next().value);
      }
      chain = key;
      P.set(r.pos); smooth(geo, r.weld);
      if (!r.C) r.C = Drape.collider(Float32Array.from(P), geo.index.array, Float32Array.from(geo.attributes.normal.array), 3); // kept with the cached result
      colliders.push({ C: r.C, body: false }); // the next layer rests on this one
      // the pieces under it stay under it (paired by the skin vertex each point was cut from)
      const sa = geo.attributes.src, ca = geo.attributes.cover, skin = bodyGeo.attributes.position.array;
      for (const L of lofts) if (Drape.tuck(L.attributes.position.array, r.C, (i, x, y, z) => { // outward from the torso's centre line
        const R = Body3D.ringAt(B.torso, Math.min(Math.max(1 - y / B.H, B.torso[0].f), B.torso[B.torso.length - 1].f)), dx = x - R.cx, dz = z - R.cz, d = Math.hypot(dx, dz) || 1;
        return [dx / d, 0, dz / d];
      })) { L.attributes.position.needsUpdate = true; L.computeVertexNormals(); }
      if (sa) for (const q of placed) if (q.geo.attributes.src && Drape.order({ pos: q.geo.attributes.position.array, src: q.geo.attributes.src.array }, { pos: P, src: sa.array, cover: ca && ca.array }, skin)) smooth(q.geo, q.weld);
      placed.push({ geo, weld: r.weld });
      drapeLog.push({ name: o.name, vertices: r.stats.vertices, ms: Math.round(performance.now() - t0), cached: hit, learned: !!learned.model });
      return geo;
    };
    for (const k of keys) {
      zLayer++;
      const it = layers[k], g = it.g, color = it.color, geo = Body3D.garment(B, profile, it);
      const lift = extra; extra += 0.25; // later layers sit a little further out
      const up = r => inflate(r, lift);
      if (geo.kind === 'pants' && B.real) {
        const mats = [paintBody(g, color, under, it.ev, 0.395, 0.55, opts.heatmap, 'pants'), paintTube(g, color, 'leg', 0.5, 0.955)].map(t => coverCut(fabric(t, g.style), true));
        const ps = pantsShell(B, bodyGeo, geo, lift), yWaist = B.Y(geo.topF + 0.012), yKnee = B.Y((B.crotchF + 0.955) / 2);
        drape(ps, { name: g.name, bodyGap: 0.3 + lift, // the waistband holds; below the knee the fabric hangs
          pin: (i, x, y) => clamp01((y - yWaist) / 2 + 1), free: (i, x, y) => clamp01((yKnee + 10 - y) / 20) });
        add(ps, mats); pantsOut = Math.max(pantsOut, ps.userData.maxOff);
      } else if (geo.kind === 'pants') {
        add(loft(geo.pelvis.map(up), { capBottom: true }), fabric(paintBody(g, color, under, it.ev, 0.395, 0.55, opts.heatmap, 'pants'), g.style));
        for (const L of geo.legs) add(loft(L.map(up), { seg: 40 }), fabric(paintTube(g, color, 'leg', 0.5, 0.955), g.style));
      } else {
        const kind = geo.kind === 'skirt' ? 'skirt' : geo.kind === 'dress' ? 'dress' : 'top';
        let rings = geo.rings.map(up);
        if (B.real && pantsOut > 0 && kind !== 'skirt') { // a top worn over trousers hangs outside them from the waist down
          const last = B.torso[B.torso.length - 1].f;
          rings = rings.map(r => { if (r.f < B.levels.waist - 0.03 || !r.r) return r; const b = Body3D.ringAt(B.torso, Math.min(r.f, last)), need = pantsOut + 0.6 + lift; return { ...r, r: r.r.map((x, j) => Math.max(x, b.r[j] + need)) }; });
        }
        const R0 = rings[0].f, R1 = rings[rings.length - 1].f, shelled = B.real && kind !== 'skirt' && B.levels.chest > R0 + 0.03;
        if (shelled) {
          // real body: one shell over the skin from the neckline down (shoulders, sleeves and torso together);
          // where the legs part (hem below the crotch) the ring loft takes over, so the join sits low and out of sight
          const tex = paintBody(g, color, under, it.ev, R0, R1, opts.heatmap, kind); tex.wrapS = THREE.RepeatWrapping;
          const cuffy = ['shirt', 'sweater', 'hoodie', 'coat'].includes(g.style) && g.sleeve !== 'short';
          const sleeves = B.arms.map((A, si) => { const S = geo.sleeves && geo.sleeves[si]; return S ? { ease: S.rings[1].a - A.rings[1].a + lift, tEnd: S.rings[S.rings.length - 1].t } : null; });
          const neckDrop = { tee: 3, dress: 3, sweater: 1.6, hoodie: 1.4, polo: 0.6, shirt: 0.6, jacket: 2, blazer: 2, coat: 1.5 }[g.style] ?? 2;
          const e0 = (g.layer === 'outer' ? 1.5 : 0.55) + lift, fJoin = B.crotchF - 0.03, looseHem = R1 > fJoin;
          const top = topShell(B, bodyGeo, { rings, fBlend: B.levels.chest, fEnd: looseHem ? fJoin + 0.012 : R1, e0, f0: R0, f1: R1, sleeves, neckDrop });
          drape(top, { name: g.name, bodyGap: e0 * 0.6, gravity: g.layer === 'outer' ? 0.06 : 0.04 });
          add(top, [coverCut(fabric(tex, g.style), true), coverCut(fabric(paintTube(g, color, cuffy ? 'cuff' : 'sleeve', 0, 1), g.style), true)]);
          if (looseHem) lofts.push(add(loft([Body3D.ringAt(rings, fJoin - 0.05), ...rings.filter(r => r.f > fJoin - 0.05 + 1e-6)], { f0: R0, f1: R1 }), fabric(tex, g.style)).geometry); // starts well above the hand-over: its shading there is already settled
        } else add(loft(rings), fabric(paintBody(g, color, under, it.ev, geo.topF, geo.hemF, opts.heatmap, kind), g.style));
        if (shelled) { /* sleeves are part of the top shell */ }
        else if (geo.sleeves && B.real) geo.sleeves.forEach((S, si) => {
          const cuff = ['shirt', 'sweater', 'hoodie', 'coat'].includes(g.style) && g.sleeve !== 'short', A = B.arms[si];
          const ease = S.rings[1].a - A.rings[1].a + lift, tEnd = S.rings[S.rings.length - 1].t;
          add(drape(sleeveShell(B, bodyGeo, A, tEnd, ease), { name: g.name + ' sleeve', bodyGap: Math.max(0.3, ease * 0.5) }), coverCut(fabric(paintTube(g, color, cuff ? 'cuff' : 'sleeve', 0, 1), g.style)));
        });
        else if (geo.sleeves) for (const S of geo.sleeves) {
          const cuff = ['shirt', 'sweater', 'hoodie', 'coat'].includes(g.style) && g.sleeve !== 'short';
          add(loft(S.rings.map(up), { seg: 32 }), fabric(paintTube(g, color, cuff ? 'cuff' : 'sleeve', 0, 1), g.style));
          sphere(S.cap.c, [S.cap.r + lift, S.cap.r * 0.93 + lift, S.cap.r * 0.97 + lift], fabric(paintTube(g, color, 'sleeve', 0, 1), g.style));
        }
        // collars
        const n0 = B.real ? { ...B.torso[0], f: 0.148 } : Body3D.ringAt(B.torso, 0.148);
        if (['polo', 'shirt', 'jacket', 'blazer', 'coat'].includes(g.style)) {
          const big = g.layer === 'outer' ? 1.9 : 0.9, col = new THREE.MeshPhysicalMaterial({ color: shade(color, g.layer === 'outer' ? -0.04 : 0.03), roughness: 0.85, sheen: 0.5, side: THREE.DoubleSide });
          if (B.real) { // a collar standing around the real neck
            const n1 = B.torso[0], n2 = Body3D.ringAt(B.torso, n1.f + 0.022);
            add(loft([{ ...inflate(n1, 0.5 + big * 0.4 + extra), y: n1.y + 2.6, f: n1.f - 0.015 }, { ...inflate(n2, 0.9 + big * 0.6 + extra), y: n2.y, f: n2.f }], { u0: 0.33, u1: 1.17, sub: 3 }), col);
          } else add(loft([{ ...inflate(n0, big + extra), f: 0.128, y: B.Y(0.128) }, { ...inflate(n0, big + extra + 2.4), f: 0.15, y: B.Y(0.152) }], { u0: 0.33, u1: 1.17, sub: 2 }), col);
        }
        if (g.style === 'hoodie') {
          // the hood lies down on the upper back (half an ellipsoid behind the neck), with a soft band round the neckline.
          // It used to be a torus that floated around the head as a dark ring in every view (DEF-06).
          const hm = new THREE.MeshPhysicalMaterial({ color: shade(color, -0.05), roughness: 0.9, sheen: 0.6, side: THREE.DoubleSide });
          const t0 = n0, ny = n0.y != null ? n0.y : B.Y(0.148), ncx = n0.cx || 0;
          const hood = add(new THREE.SphereGeometry(1, 32, 16, Math.PI, Math.PI), hm);
          hood.position.set(ncx, ny - 5, t0.cz - t0.b * 0.45); hood.scale.set(t0.a * 0.8 + 1.5, 7.5, t0.b * 0.45 + 4.5 + extra);
          const band = add(new THREE.TorusGeometry(1, 0.09, 10, 48), hm);
          band.rotation.x = Math.PI / 2; band.position.set(ncx, ny - 0.6, t0.cz); band.scale.set(t0.a * 0.62 + 1.6 + extra, t0.b * 0.75 + 1.6 + extra, 8);
        }
        if (k.split('#')[0] === 'top' || k.split('#')[0] === 'dress') under = color;
      }
    }

    zLayer = 0; // the head keeps its own offsets (face decal)
    // ---- head ----
    const hd = B.head, hasPhoto = !!(profile.face && profile.face.src);
    if (B.real) realFace(B, profile, look, hairHex, hasPhoto, bodyGeo, add, sphere);
    else {
      const headGeo = new THREE.SphereGeometry(1, 64, 48);
      const jaw = geo => { const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < 0) { const k = 1 - 0.2 * y * y; p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * (1 - 0.08 * y * y)); } } geo.computeVertexNormals(); return geo; };
      const head = add(jaw(headGeo), skin); head.position.set(0, hd.cy, hd.cz); head.scale.set(hd.rx, hd.ry, hd.rz);
      for (const sx of [-1, 1]) sphere([sx * hd.rx * 0.97, hd.cy - hd.ry * 0.05, hd.cz - hd.rz * 0.08], [hd.rx * 0.14, hd.ry * 0.24, hd.rz * 0.1], skin, 16);
      if (!hasPhoto) sphere([0, hd.cy - hd.ry * 0.22, hd.cz + hd.rz * 0.93], [hd.rx * 0.12, hd.ry * 0.17, hd.rz * 0.12], skin, 20);
      const fc = faceCanvas(profile, look, hairHex, () => { if (last) { update(...last); } });
      const faceMat = new THREE.MeshStandardMaterial({ map: texture(fc), transparent: true, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      const face = add(jaw(new THREE.SphereGeometry(1, 64, 48, Math.PI / 2 - FACE.phi / 2, FACE.phi, FACE.t0, FACE.t1 - FACE.t0)), faceMat, false);
      face.position.copy(head.position); face.scale.set(hd.rx * 1.004, hd.ry * 1.004, hd.rz * 1.004);
    }
    // hair
    const hairMat = new THREE.MeshPhysicalMaterial({ color: hairHex, roughness: 0.6, sheen: 1, sheenColor: new THREE.Color(shade(hairHex, 0.35)), sheenRoughness: 0.4, side: THREE.DoubleSide });
    const st = look.hair;
    if (st !== 'bald' && B.real) {
      const h = hairShell(B, bodyGeo, st);
      add(h.geo, coverCut(st === 'buzz' ? new THREE.MeshPhysicalMaterial({ color: hairHex, roughness: 0.85, transparent: true, opacity: 0.8, side: THREE.DoubleSide }) : hairMat.clone()));
      if (st === 'long') {
        const top = hd.cy + hd.ry * 0.35, bot = B.Y(0.235), w = hd.rx * 1.2, dz = hd.rz;
        const rings = [0, 0.3, 0.65, 1].map(t => ({ f: t, y: lerp(top, bot, t), a: w * lerp(1.0, 1.3, t), b: dz * lerp(1.0, 0.5, t), cx: 0, cz: hd.cz - dz * lerp(0.08, 0.6, t) }));
        add(loft(rings, { u0: 0.5, u1: 1.0, seg: 32, sub: 5 }), hairMat);
      }
      if (st === 'bun') sphere([0, hd.top - hd.ry * 0.05, hd.cz - hd.rz * 0.75], [hd.rx * 0.5, hd.rx * 0.5, hd.rx * 0.5], hairMat, 24);
    } else if (st !== 'bald') {
      const len = { short: 0.56, buzz: 0.53, long: 0.58, curly: 0.57, bun: 0.58 }[st] * Math.PI, sc = st === 'buzz' ? 1.025 : st === 'curly' ? 1.1 : 1.07;
      const cap = add(new THREE.SphereGeometry(1, 48, 32, 0, TAU, 0, len), st === 'buzz' ? new THREE.MeshPhysicalMaterial({ color: hairHex, roughness: 0.8, transparent: true, opacity: 0.85 }) : hairMat);
      cap.position.set(0, hd.cy + hd.ry * 0.04, hd.cz - hd.rz * 0.04); cap.scale.set(hd.rx * sc, hd.ry * (sc - 0.02), hd.rz * sc); cap.rotation.x = -0.42; // hairline high at the forehead, low at the nape
      if (st === 'long') {
        const top = hd.cy + hd.ry * 0.2, bot = B.Y(0.225);
        const rings = [0, 0.35, 0.7, 1].map(t => ({ f: t, y: lerp(top, bot, t), a: hd.rx * lerp(1.08, 1.45, t), b: hd.rz * lerp(1.02, 0.55, t), cx: 0, cz: hd.cz - hd.rz * lerp(0.05, 0.55, t) }));
        add(loft(rings, { u0: 0.47, u1: 1.03, seg: 32, sub: 5 }), hairMat);
      }
      if (st === 'bun') sphere([0, hd.cy + hd.ry * 1.02, hd.cz - hd.rz * 0.45], [hd.rx * 0.42, hd.rx * 0.42, hd.rx * 0.42], hairMat, 24);
      if (st === 'curly') for (let i = 0; i < 46; i++) {
        const t = Math.acos(1 - (i / 46) * 1.1), p = i * 2.4;
        if (Math.sin(p) > 0.55 && t > 0.75) continue; // keep the face free
        const v = new THREE.Vector3(Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p));
        sphere([v.x * hd.rx * 1.1, hd.cy + hd.ry * 0.05 + v.y * hd.ry * 1.05, hd.cz + v.z * hd.rz * 1.1 - 0.8], [hd.rx * 0.24, hd.rx * 0.24, hd.rx * 0.24], hairMat, 12);
      }
    }
    if (look.glasses && !hasPhoto && B.real) {
      const gm = new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.4 }), E = B.eyes, ipd = Math.abs(E[1].c[0] - E[0].c[0]), ez = Math.max(E[0].c[2], E[1].c[2]) + E[0].r * 1.25;
      for (const e of E) {
        const ring = add(new THREE.TorusGeometry(ipd * 0.36, 0.16, 10, 32), gm, false); ring.position.set(e.c[0], e.c[1] - 0.15, ez); ring.scale.y = 0.78;
        const sx = Math.sign(e.c[0]), arm = add(new THREE.CylinderGeometry(0.12, 0.12, ez - (hd.cz - hd.rz * 0.35), 8), gm, false);
        arm.rotation.x = Math.PI / 2; arm.position.set(sx * (Math.abs(e.c[0]) + ipd * 0.36), e.c[1] + 0.2, (ez + hd.cz - hd.rz * 0.35) / 2);
      }
      const bridge = add(new THREE.CylinderGeometry(0.12, 0.12, ipd * 0.3, 8), gm, false); bridge.rotation.z = Math.PI / 2; bridge.position.set(0, E[0].c[1] + 0.25, ez + 0.1);
    } else if (look.glasses && !hasPhoto) {
      const gm = new THREE.MeshStandardMaterial({ color: 0x1d1a18, roughness: 0.4 });
      const ey = hd.cy + hd.ry * 0.04, ez = hd.cz + hd.rz * 0.95;
      for (const sx of [-1, 1]) {
        const ring = add(new THREE.TorusGeometry(hd.rx * 0.26, 0.17, 10, 32), gm, false); ring.position.set(sx * hd.rx * 0.4, ey, ez); ring.scale.y = 0.8;
        const arm = add(new THREE.CylinderGeometry(0.13, 0.13, hd.rz * 1.0, 8), gm, false); arm.rotation.x = Math.PI / 2; arm.position.set(sx * hd.rx * 0.98, ey + 0.3, hd.cz + hd.rz * 0.45);
      }
      const bridge = add(new THREE.CylinderGeometry(0.13, 0.13, hd.rx * 0.3, 8), gm, false); bridge.rotation.z = Math.PI / 2; bridge.position.set(0, ey + 0.4, ez + 0.2);
    }
    return gp;
  }

  function update(profile, layers = {}, opts = {}) {
    last = [profile, layers, opts]; viewerRedraw = () => { if (last) update(...last); };
    if (group) { scene.remove(group); disposeGroup(group); }
    group = build(profile, layers, opts); scene.add(group);
    if (!fitted) { frame(); fitted = true; } else controls.target.set(0, H * 0.5, 0);
    resize(); req();
  }
  function setView(name) {
    touched = true;
    frame(); // whole figure again, centred
    const d = camera.position.z, a = { front: 0, side: Math.PI / 2, back: Math.PI }[name] ?? 0;
    camera.position.set(Math.sin(a) * d, H * 0.53, Math.cos(a) * d); controls.update(); req();
  }
  function spin(on) { touched = true; spinning = on; controls.autoRotate = on; controls.autoRotateSpeed = 2.2; req(); }
  function dispose() { ro.disconnect(); cancelAnimationFrame(raf); if (group) disposeGroup(group); controls.dispose(); renderer.dispose(); renderer.domElement.remove(); }
  return { update, setView, spin, dispose, canvas: renderer.domElement };
}

export function supported() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; }
}
