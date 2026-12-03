/* Builds js/human_mesh.js from the MakeHuman base mesh and body-shape targets (CC0).
   Usage: node tools/build_human.js <folder with base.obj and the .target files>
   Output: one compact file the browser loads offline (no runtime downloads).
   - body + eyeballs only (helper geometry such as tights, skirt and teeth is dropped)
   - quads -> triangles; positions in cm
   - targets stored as sparse, quantised int16 deltas; the three ethnic shapes per sex are averaged
   - joints stored as nearby body vertices, so they follow every shape change */
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('usage: node tools/build_human.js <dir>'); process.exit(1); }
const CM = 10; // MakeHuman units are decimetres

const lines = fs.readFileSync(path.join(src, 'base.obj'), 'utf8').split('\n');
const V = []; let group = ''; const faces = { body: [], eyeL: [], eyeR: [] }; const jointVerts = {};
for (const l of lines) {
  if (l.startsWith('v ')) { const [, x, y, z] = l.split(/\s+/); V.push([+x, +y, +z]); }
  else if (l.startsWith('g ')) group = l.slice(2).trim();
  else if (l.startsWith('f ')) {
    const idx = l.slice(2).trim().split(/\s+/).map(t => parseInt(t, 10) - 1);
    const key = group === 'body' ? 'body' : group === 'helper-l-eye' ? 'eyeL' : group === 'helper-r-eye' ? 'eyeR' : null;
    if (key) faces[key].push(idx);
    else if (group.startsWith('joint-')) (jointVerts[group.slice(6)] ||= new Set()), idx.forEach(i => jointVerts[group.slice(6)].add(i));
  }
}
// keep the vertices used by body and eyes; body first
const map = new Map(), keep = [];
for (const k of ['body', 'eyeL', 'eyeR']) for (const f of faces[k]) for (const i of f) if (!map.has(i)) { map.set(i, keep.length); keep.push(i); }
const nBody = new Set(faces.body.flat()).size;
const tri = k => { const out = []; for (const f of faces[k]) { const g = f.map(i => map.get(i)); for (let j = 1; j < g.length - 1; j++) out.push(g[0], g[j], g[j + 1]); } return out; };
const pos = new Float32Array(keep.length * 3);
keep.forEach((i, n) => { pos[n * 3] = V[i][0] * CM; pos[n * 3 + 1] = V[i][1] * CM; pos[n * 3 + 2] = V[i][2] * CM; });

function readTarget(name) {
  const d = new Map();
  for (const l of fs.readFileSync(path.join(src, name + '.target'), 'utf8').split('\n')) {
    if (!l || l[0] === '#') continue;
    const [i, x, y, z] = l.trim().split(/\s+/).map(Number);
    if (map.has(i)) d.set(map.get(i), [x * CM, y * CM, z * CM]);
  }
  return d;
}
function average(names) {
  const sum = new Map();
  for (const n of names) for (const [i, v] of readTarget(n)) { const s = sum.get(i) || [0, 0, 0]; sum.set(i, s.map((a, k) => a + v[k] / names.length)); }
  return sum;
}
const b64 = typed => Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength).toString('base64');
function pack(d) {
  const idx = [...d.keys()].sort((a, b) => a - b); let m = 1e-6;
  for (const i of idx) for (const v of d.get(i)) m = Math.max(m, Math.abs(v));
  const q = new Int16Array(idx.length * 3), s = m / 32767;
  idx.forEach((i, n) => d.get(i).forEach((v, k) => { q[n * 3 + k] = Math.round(v / s); }));
  return { n: idx.length, s, i: b64(new Uint16Array(idx)), d: b64(q) };
}
const T = {};
for (const g of ['female', 'male']) {
  T[g] = pack(average(['african', 'asian', 'caucasian'].map(r => `${r}-${g}-young`)));
  for (const [k, f] of [['fat', 'averagemuscle-maxweight'], ['thin', 'averagemuscle-minweight'], ['muscle', 'maxmuscle-averageweight'], ['soft', 'minmuscle-averageweight']])
    T[`${g}-${k}`] = pack(readTarget(`universal-${g}-young-${f}`));
}
for (const m of ['bust-circ', 'underbust-circ', 'waist-circ', 'hips-circ', 'shoulder-dist', 'thigh-circ', 'upperarm-circ', 'neck-circ'])
  for (const s of ['incr', 'decr']) T[`${m}-${s}`] = pack(readTarget(`measure-${m}-${s}`));

// joints: centre of the marker, expressed as 6 nearest body vertices + offset
const J = {};
const want = ['neck', 'head', 'spine-1', 'pelvis'].concat(...['l', 'r'].map(s => ['shoulder', 'clavicle', 'elbow', 'hand', 'finger-3-4', 'finger-1-3', 'upper-leg', 'knee', 'ankle', 'foot-2'].map(n => `${s}-${n}`)));
for (const name of want) {
  const vs = [...jointVerts[name]], c = [0, 1, 2].map(k => vs.reduce((a, i) => a + V[i][k], 0) / vs.length * CM);
  const near = []; for (let n = 0; n < nBody; n++) near.push([n, (pos[n * 3] - c[0]) ** 2 + (pos[n * 3 + 1] - c[1]) ** 2 + (pos[n * 3 + 2] - c[2]) ** 2]);
  near.sort((a, b) => a[1] - b[1]); const ids = near.slice(0, 6).map(x => x[0]);
  const mean = [0, 1, 2].map(k => ids.reduce((a, i) => a + pos[i * 3 + k], 0) / 6);
  J[name] = { v: ids, o: c.map((x, k) => +(x - mean[k]).toFixed(3)) };
}

const out = {
  source: 'MakeHuman base mesh and targets (github.com/makehumancommunity/makehuman, makehuman/data), CC0 1.0',
  nVert: keep.length, nBody, pos: b64(pos), tri: b64(new Uint16Array(tri('body'))), eyeL: b64(new Uint16Array(tri('eyeL'))), eyeR: b64(new Uint16Array(tri('eyeR'))), joints: J, targets: T
};
const file = path.join(__dirname, '..', 'js', 'human_mesh.js');
fs.writeFileSync(file, '/* Generated by tools/build_human.js from MakeHuman assets (CC0 1.0). Do not edit by hand. */\nvar HUMAN_MESH = ' + JSON.stringify(out) + ';\nif (typeof module !== \'undefined\') module.exports = HUMAN_MESH;\n');
console.log('vertices', keep.length, 'body', nBody, 'triangles', tri('body').length / 3, 'targets', Object.keys(T).length, 'size', (fs.statSync(file).size / 1e6).toFixed(2), 'MB');
