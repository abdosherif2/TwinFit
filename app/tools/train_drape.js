/* =====================================================================
   TwinFit - tools/train_drape.js
   Trains the learned drape (js/drape_model.js) on the cloth solver's own results.

     node tools/train_drape.js          train, test on held-out bodies, write js/drape_model.js
     node tools/train_drape.js --check  train and test only (writes nothing)

   Data: bodies from the synthetic body dataset (data.js), each dressed in
   garment shells of different ease: a top, trousers (pinned waistband, hanging
   below the knee) and a two-layer outfit (a shirt, then a jacket over it).
   Every shell is settled by Drape.relax (16 steps) and each point's move is a
   training example. Bodies are split, not points: the test bodies are never
   seen in training, so the numbers say how the model does on a new customer.
   Model: least squares (ML.fitLinear, the lecture's multiple regression) for
   the move out of the body, and a 2-number least squares for the move along it.
   ===================================================================== */
const fs = require('fs'), path = require('path'), vm = require('vm');
const dir = path.join(__dirname, '..'), check = process.argv.includes('--check');
const ctx = { console, Math, Date, JSON, performance: { now: () => Date.now() }, atob: s => Buffer.from(s, 'base64').toString('latin1') };
vm.createContext(ctx);
for (const f of ['data.js', 'ml.js', 'algorithms.js', 'fit.js', 'body3d.js', 'human_mesh.js', 'human.js', 'drape.js'])
  vm.runInContext(fs.readFileSync(path.join(dir, 'js', f), 'utf8').replace(/^const (\w+) =/gm, 'var $1 =').replace(/^class (\w+)/gm, 'var $1 = class $1'), ctx, { filename: f });
const { Drape, Human, ML, generateBodyDataset } = ctx;

// a garment shell: the skin between two heights pushed out by `ease` cm (how twin3d starts every piece)
function shell(B, N, f0, f1, ease) {
  const P = B.mesh.pos, T = B.mesh.tri, y0 = B.Y(f1), y1 = B.Y(f0), map = new Map(), pos = [], idx = [];
  for (let t = 0; t < T.length; t += 3) {
    let ok = true; for (let c = 0; c < 3; c++) { const y = P[T[t + c] * 3 + 1]; if (y < y0 || y > y1) ok = false; }
    if (!ok) continue;
    for (let c = 0; c < 3; c++) {
      const v = T[t + c];
      if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P[v * 3] + N[v * 3] * ease, P[v * 3 + 1] + N[v * 3 + 1] * ease, P[v * 3 + 2] + N[v * 3 + 2] * ease); }
      idx.push(map.get(v));
    }
  }
  return { pos: Float32Array.from(pos), index: Int32Array.from(idx), top: y1 };
}

// the cases one body is dressed in; each is { geo, colliders, opts }
function cases(p, rnd) {
  const B = Human.fit(p), P = B.mesh.pos, T = B.mesh.tri, N = Drape.vertexNormals(P, T), hips = B.levels.hips;
  const body = { C: Drape.collider(P, T, N, 3) }, out = [];
  const e1 = 0.6 + rnd() * 1.4, top = shell(B, N, 0.16, hips, e1);
  out.push({ geo: top, colliders: [{ ...body, gap: e1 * 0.6 }], opts: { gravity: 0.04 } });
  const e2 = 0.4 + rnd() * 1.2, legs = shell(B, N, hips - 0.02, 0.93, e2), knee = B.Y(0.72);
  out.push({ geo: legs, colliders: [{ ...body, gap: 0.3 + e2 * 0.3 }], opts: { pin: (i, x, y) => Math.max(0, Math.min(1, (y - (legs.top - 4)) / 3)), free: (i, x, y) => y < knee ? 1 : 0.4 } });
  // two layers: a shirt, then a jacket that rests on the settled shirt
  const shirt = shell(B, N, 0.15, hips + 0.03, 0.6), rs = Drape.relax(shirt, [{ ...body, gap: 0.35 }], { gravity: 0.04 });
  const C2 = Drape.collider(rs.pos, shirt.index, Drape.vertexNormals(rs.pos, shirt.index), 3), e3 = 1.4 + rnd() * 1.2;
  out.push({ geo: shell(B, N, 0.14, hips + 0.05, e3), colliders: [{ ...body, gap: e3 * 0.6 }, { C: C2, gap: 0.3, depth: 3, ignoreBelow: -3 }], opts: { gravity: 0.06 } });
  return out;
}

let seed = 11; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const people = generateBodyDataset(14, 4242), train = people.slice(0, 10), test = people.slice(10);
const nf = Drape.FEATURES.length, t0 = Date.now();

// ---- training examples ----
const X = [], y = []; let tA = [0, 0, 0], tB = [0, 0]; // normal equations for the along-the-body part
for (const p of train) for (const c of cases(p, rnd)) {
  const r = Drape.relax(c.geo, c.colliders, c.opts), fx = Drape.features(c.geo, c.colliders, c.opts), tg = Drape.targets(fx, r.pos);
  for (let u = 0; u < fx.n; u++) {
    if (!fx.hit[u]) continue;
    X.push(Array.from(fx.F.subarray(u * nf, u * nf + nf))); y.push(tg.dn[u]);
    const t = Drape.tangents(fx, u);
    for (let k = 0; k < 3; k++) {
      const L = t[k], g = t[3 + k], d = tg.dt[u * 3 + k];
      tA[0] += L * L; tA[1] += L * g; tA[2] += g * g; tB[0] += L * d; tB[1] += g * d;
    }
  }
}
const lin = ML.fitLinear(X, y), [a, b] = ML.solve([[tA[0], tA[1]], [tA[1], tA[2]]], tB);
const model = { w: lin.beta.map(v => +v.toFixed(5)), a: +a.toFixed(4), b: +b.toFixed(4), features: Drape.FEATURES };
// R^2 of the out-of-body part on the training points
const mean = y.reduce((s, v) => s + v, 0) / y.length;
let ssr = 0, sst = 0; X.forEach((r, i) => { ssr += (y[i] - lin.predict(r)) ** 2; sst += (y[i] - mean) ** 2; });

// ---- held-out bodies: how close does the model put the cloth to where the solver settles it? ----
const ev = { input: 0, model: 0, cold6: 0, warm6: 0, inside16: 0, insideWarm6: 0, ms16: 0, msWarm6: 0, n: 0 };
for (const p of test) for (const c of cases(p, rnd)) {
  let t = Date.now(); const full = Drape.relax(c.geo, c.colliders, c.opts); ev.ms16 += Date.now() - t;
  t = Date.now(); const warm = Drape.relax(c.geo, c.colliders, { ...c.opts, model, iters: 6 }); ev.msWarm6 += Date.now() - t;
  const init = Drape.predict(c.geo, c.colliders, c.opts, model);
  const cold = Drape.relax(c.geo, c.colliders, { ...c.opts, iters: 6 });
  ev.input += Drape.gap(c.geo.pos, full.pos); ev.model += Drape.gap(init, full.pos);
  ev.cold6 += Drape.gap(cold.pos, full.pos); ev.warm6 += Drape.gap(warm.pos, full.pos);
  ev.inside16 += Drape.measure(full.pos, c.geo.index, c.colliders[0].C, c.colliders[0].gap).inside;
  ev.insideWarm6 += Drape.measure(warm.pos, c.geo.index, c.colliders[0].C, c.colliders[0].gap).inside;
  ev.n++;
}
const k = 1 / ev.n, mm = v => +(v * k * 10).toFixed(2); // cm -> mm
model.metrics = {
  trainBodies: train.length, testBodies: test.length, cases: ev.n, trainPoints: y.length, r2Normal: +(1 - ssr / sst).toFixed(3),
  mmFromSolver: { input: mm(ev.input), model: mm(ev.model), solver6Cold: mm(ev.cold6), solver6Warm: mm(ev.warm6) },
  insideShare: { solver16: +(ev.inside16 * k).toFixed(4), solver6Warm: +(ev.insideWarm6 * k).toFixed(4) },
  msPerGarment: { solver16: Math.round(ev.ms16 * k), modelPlus6: Math.round(ev.msWarm6 * k) }
};
console.log(JSON.stringify(model, null, 1));
console.log(`trained and tested in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (!check) {
  fs.writeFileSync(path.join(dir, 'js', 'drape_model.js'),
    `/* TwinFit - drape_model.js: the learned drape, written by tools/train_drape.js (do not edit by hand) */\n` +
    `const DrapeModel = ${JSON.stringify(model)};\nif (typeof module !== 'undefined') module.exports = { DrapeModel };\n`);
  console.log('wrote js/drape_model.js');
}
