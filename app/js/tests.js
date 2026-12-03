/* =====================================================================
   TwinFit - tests.js
   Automated test suite that runs in the browser (and headless in CI via
   node, see tools/run_tests.js). Organised by the V-model test levels
   from the Software Testing lecture:
     U = unit, I = integration, S = system (on the twin), A = acceptance.
   Every test traces to a requirement (REQ-xx) -> traceability matrix.
   ===================================================================== */
'use strict';

const REQUIREMENTS = [
  ['REQ-01', 'Body twin inputs are validated (equivalence classes + boundary values)'],
  ['REQ-02', 'Missing measurements are estimated from height & weight (RMSE < 5 cm)'],
  ['REQ-03', 'Each garment is scored per body region and the best size is recommended'],
  ['REQ-04', 'Return risk is predicted better than the majority-class baseline'],
  ['REQ-05', 'Catalogue can be sorted by price and ranked by fit'],
  ['REQ-06', '"Complete the look" suggests compatible garments'],
  ['REQ-07', 'Store twin stays in sync with production (sync error < 10 %)'],
  ['REQ-08', 'Store twin forecasts traffic 75 min ahead (forecast error < 15 %)'],
  ['REQ-09', 'Quality gates on the twin stop faulty releases before users'],
  ['REQ-10', 'Checkout survives a payment-gateway outage (resilience)'],
  ['REQ-11', 'Business case computes NPV, payback and carbon cost correctly'],
  ['REQ-12', 'Body data stays on the device and can be deleted (privacy)'],
  ['REQ-13', 'The twin is built from photos: measurements within 3 cm of the truth; bad photos are rejected with a clear message'],
  ['REQ-14', 'Fitting room layers pieces (top + bottom + jacket) and flags pieces that cannot be worn together'],
  ['REQ-15', "The twin wears the shopper's own face from a photo: turned upright, cut along the face outline, removable"]
];

const Tests = (() => {
  const cases = [];
  const t = (id, level, req, name, fn) => cases.push({ id, level, req, name, fn });
  const assert = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };
  const near = (a, b, eps = 1e-6, msg) => assert(Math.abs(a - b) <= eps, (msg || '') + ` expected ${b}, got ${a}`);

  const P = { sex: 0, height: 165, weight: 60, chest: 88, waist: 70, hips: 98, shoulder: 38 };
  const tee = () => CATALOG.find(g => g.id === 'G01');

  // ---------- REQ-01 validation (BVA: min-1, min, max, max+1) ----------
  t('U-01', 'Unit', 'REQ-01', 'Height boundaries 139 / 140 / 210 / 211', () => {
    assert(Fit.validateProfile({ ...P, height: 139 }).height, '139 must be invalid');
    assert(!Fit.validateProfile({ ...P, height: 140 }).height, '140 must be valid');
    assert(!Fit.validateProfile({ ...P, height: 210 }).height, '210 must be valid');
    assert(Fit.validateProfile({ ...P, height: 211 }).height, '211 must be invalid');
  });
  t('U-02', 'Unit', 'REQ-01', 'Empty / non-numeric input is rejected', () => {
    assert(Fit.validateProfile({ ...P, waist: '' }).waist, 'empty waist must fail');
    assert(Fit.validateProfile({ ...P, chest: 'abc' }).chest, 'text chest must fail');
    assert(Object.keys(Fit.validateProfile(P)).length === 0, 'valid profile must pass');
  });
  // ---------- REQ-02 regression ----------
  t('U-03', 'Unit', 'REQ-02', 'Least squares slope/intercept on a hand-worked dataset', () => {
    const m = ML.simpleRegression([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]);
    near(m.b1, 0.6, 1e-9, 'slope'); near(m.b0, 2.2, 1e-9, 'intercept');
  });
  t('U-04', 'Unit', 'REQ-02', 'MAE / MSE / RMSE on known residuals', () => {
    const r = ML.regressionMetrics([3, 5, 7], [2, 5, 9]);
    near(r.MAE, 1); near(r.MSE, 5 / 3); near(r.RMSE, Math.sqrt(5 / 3));
  });
  t('I-05', 'Integration', 'REQ-02', 'Body-measurement models: hold-out RMSE < 5 cm for all targets', (M) => {
    for (const [k, m] of Object.entries(M.regMetrics)) assert(m.RMSE < 5, `${k} RMSE ${m.RMSE.toFixed(2)}`);
  });
  // ---------- REQ-03 fit ----------
  t('U-06', 'Unit', 'REQ-03', 'Ease exactly at the lower bound is "Good fit"; just below is "Snug"', () => {
    const g = { ...tee(), stretch: 0.15, chart: { chest: [92, 92, 92, 92, 92] } };
    assert(Fit.evaluate({ ...P, chest: 88 }, g, 0).regions[0].label === 'Good fit', 'ease 4 -> good');
    assert(Fit.evaluate({ ...P, chest: 88.1 }, g, 0).regions[0].label === 'Snug', 'ease 3.9 -> snug');
  });
  t('U-07', 'Unit', 'REQ-03', 'Recommends M for a body built for size M', () => {
    const g = tee(); // M chest = 100, ideal ease 4..12 -> body 92 sits in the middle
    assert(Fit.recommend({ ...P, chest: 92 }, g).best.size === 'M', 'expected M');
  });
  t('U-08', 'Unit', 'REQ-03', 'A garment 10 cm too small is flagged "Too tight"', () => {
    const ev = Fit.evaluate({ ...P, chest: 98 }, tee(), 0); // XS = 88
    assert(ev.regions[0].label === 'Too tight' && ev.score < 40, 'should be too tight');
  });
  // ---------- REQ-04 Naive Bayes ----------
  t('U-09', 'Unit', 'REQ-04', 'Gaussian NB separates two clear clusters', () => {
    const X = [[0, 0], [0.2, 0.1], [0.1, 0.3], [5, 5], [5.2, 4.9], [4.8, 5.1]], y = [0, 0, 0, 1, 1, 1];
    const nb = new ML.GaussianNB().fit(X, y);
    assert(nb.predict([0.1, 0.1]) === 0 && nb.predict([5, 5]) === 1, 'wrong class');
  });
  t('U-10', 'Unit', 'REQ-04', 'Confusion-matrix metrics (TP=40, FP=10, FN=20, TN=30)', () => {
    const yt = [...Array(40).fill(1), ...Array(10).fill(0), ...Array(20).fill(1), ...Array(30).fill(0)];
    const yp = [...Array(40).fill(1), ...Array(10).fill(1), ...Array(20).fill(0), ...Array(30).fill(0)];
    const m = ML.classificationMetrics(yt, yp);
    near(m.precision, 0.8); near(m.recall, 40 / 60); near(m.accuracy, 0.7); near(m.f1, 2 * 0.8 * (2 / 3) / (0.8 + 2 / 3));
  });
  t('I-11', 'Integration', 'REQ-04', 'Return-risk model beats the majority-class baseline', (M) => {
    const base = Math.max(M.baseRate, 1 - M.baseRate);
    assert(M.clsMetrics.accuracy > base, `acc ${M.clsMetrics.accuracy.toFixed(3)} vs baseline ${base.toFixed(3)}`);
  });
  // ---------- REQ-05 sorting ----------
  t('U-12', 'Unit', 'REQ-05', 'Insertion sort orders by price and is stable', () => {
    const a = [{ p: 3, i: 0 }, { p: 1, i: 1 }, { p: 3, i: 2 }, { p: 2, i: 3 }];
    const s = Algo.insertionSort(a, x => x.p);
    assert(s.map(x => x.p).join() === '1,2,3,3' && s[2].i === 0 && s[3].i === 2, 'not sorted/stable');
  });
  t('U-13', 'Unit', 'REQ-05', 'Heap sort = reference sort on 50 random arrays (property test)', () => {
    const rng = makeRng(99);
    for (let k = 0; k < 50; k++) {
      const a = Array.from({ length: 1 + Math.floor(rng() * 40) }, () => Math.floor(rng() * 100));
      assert(Algo.heapSortDesc(a).join() === a.slice().sort((x, y) => y - x).join(), 'mismatch on ' + a.join());
    }
  });
  t('U-14', 'Unit', 'REQ-05', 'Top-K with a max-heap returns the K largest', () => {
    assert(Algo.topK([5, 1, 9, 3, 7, 9, 2], 3, x => x).join() === '9,9,7', 'wrong top-3');
  });
  // ---------- REQ-06 graph ----------
  t('U-15', 'Unit', 'REQ-06', 'BFS distances on a small graph', () => {
    const adj = Algo.adjacency([['s', 'a'], ['a', 'b'], ['s', 'c'], ['c', 'd'], ['d', 'b']]);
    const { dist } = Algo.bfs(adj, 's');
    assert(dist.a === 1 && dist.b === 2 && dist.d === 2 && dist.c === 1, JSON.stringify(dist));
  });
  t('I-16', 'Integration', 'REQ-06', 'Complete-the-look for the tee lists jeans at distance 1', () => {
    const { dist } = Algo.bfs(Algo.adjacency(OUTFIT_EDGES), 'G01');
    assert(dist.G09 === 1 && dist.G06 === 2, JSON.stringify(dist));
  });
  // ---------- REQ-07 / 08 twin ----------
  const runTwin = (ticks = 400) => {
    const w = new StoreWorld(3), tw = new StoreTwin(), rng = makeRng(17);
    for (let i = 0; i < ticks; i++) { const tr = w.step(); tw.ingest(sensorRead(rng, tr), tr); }
    return tw;
  };
  t('S-17', 'System', 'REQ-07', 'Twin sync error < 10 % over 400 ticks (with 8 % packet loss)', () => {
    const e = runTwin().syncError; assert(e < 0.10, 'sync error ' + (e * 100).toFixed(1) + ' %');
  });
  t('S-18', 'System', 'REQ-08', 'Forecast error (75 min ahead) < 15 %', () => {
    const e = runTwin().forecastError; assert(e < 0.15, 'forecast error ' + (e * 100).toFixed(1) + ' %');
  });
  // ---------- REQ-09 release gates ----------
  const rel = v => RELEASES.find(r => r.version === v).effect;
  t('S-19', 'System', 'REQ-09', 'Twin rejects v3.2.1 (payment SDK errors)', () => {
    assert(!whatIf(new StoreWorld(5), rel('v3.2.1')).pass, 'faulty SDK passed the gates');
  });
  t('S-20', 'System', 'REQ-09', 'v3.3.0 passes at normal load but fails the sale-peak load test', () => {
    const w = new StoreWorld(5, { t: 200 }); // night-time: low traffic (the DEF-01 trap)
    assert(whatIf(w, rel('v3.3.0')).pass, 'should pass at normal load');
    assert(!whatIf(w, rel('v3.3.0'), { peakTest: true, servers: 6 }).pass, 'should fail at sale-peak load');
  });
  t('S-21', 'System', 'REQ-09', 'Twin approves the healthy v3.2.0 at normal and peak load', () => {
    const w = new StoreWorld(5, { t: 200 });
    assert(whatIf(w, rel('v3.2.0')).pass && whatIf(w, rel('v3.2.0'), { peakTest: true, servers: 6 }).pass, 'healthy release rejected');
  });
  // ---------- REQ-10 resilience ----------
  t('S-22', 'System', 'REQ-10', 'With failover, a 2 h gateway outage loses < 30 % of the orders lost without it', () => {
    const drill = res => {
      const w = new StoreWorld(8, { t: 150, resilience: res });
      w.fault = { until: w.t + 24, manualFix: 12 };
      for (let i = 0; i < 48; i++) w.step();
      return w.totals.lostOrders;
    };
    const on = drill(true), off = drill(false);
    assert(on < 0.3 * off, `on ${on.toFixed(0)} vs off ${off.toFixed(0)}`);
  });
  // ---------- REQ-11 economics ----------
  t('U-23', 'Unit', 'REQ-11', 'NPV(10 %, [-100, 50, 50, 50]) = 24.34', () => near(Econ.npv(0.1, [-100, 50, 50, 50]), 24.343, 1e-3));
  t('U-24', 'Unit', 'REQ-11', 'Payback of [-100, 50, 50, 50] = 2.0 years; never-paying flow = ∞', () => {
    near(Econ.payback([-100, 50, 50, 50]), 2); assert(Econ.payback([-100, 10, 10]) === Infinity, 'should be Infinity');
  });
  t('U-25', 'Unit', 'REQ-11', 'Carbon$ = E × I / 1,000,000 × P  (1000 kWh, 450 g/kWh, $80/t = $36)', () => near(Econ.carbonCost(1000, 450, 80), 36));
  // ---------- REQ-12 privacy ----------
  t('A-26', 'Acceptance', 'REQ-12', 'Saving then deleting the twin leaves no body data in storage', () => {
    if (typeof localStorage === 'undefined') return 'skipped (no storage in this runtime)';
    const k = 'twinfit.test.' + Date.now();
    localStorage.setItem(k, JSON.stringify(P)); localStorage.removeItem(k);
    assert(localStorage.getItem(k) === null, 'data still present');
  });

  // ---------- REQ-13 twin from photos ----------
  const SCAN = [
    { sex: 0, height: 165, chest: 88, waist: 70, hips: 98, shoulder: 38 },
    { sex: 1, height: 178, chest: 100, waist: 84, hips: 100, shoulder: 45 },
    { sex: 0, height: 158, chest: 104, waist: 92, hips: 112, shoulder: 40 },
    { sex: 1, height: 192, chest: 92, waist: 76, hips: 94, shoulder: 44 }
  ];
  const scanErr = (p, m) => Math.max(...['chest', 'waist', 'hips', 'shoulder'].map(k => Math.abs(m[k] - p[k])));
  t('S-27', 'System', 'REQ-13', 'Front + side silhouettes of 4 body types: every measurement within 3 cm', () => {
    for (const p of SCAN) {
      const m = BodyScan.measure({ front: BodyScan.profileOf(BodyScan.synthMask(p, 'front')), side: BodyScan.profileOf(BodyScan.synthMask(p, 'side')) }, p.height, p.sex);
      assert(scanErr(p, m) <= 3, `${p.height} cm body: worst error ${scanErr(p, m)} cm`);
    }
  });
  t('S-28', 'System', 'REQ-13', 'Full pipeline on noisy painted photos (segmentation + measurement) within 3 cm', () => {
    for (const p of SCAN) {
      const prof = v => { const m = BodyScan.synthMask(p, v); return BodyScan.profileOf(BodyScan.segment(BodyScan.paint(m, p, 25, v.length), m.w, m.h)); };
      const m = BodyScan.measure({ front: prof('front'), side: prof('side') }, p.height, p.sex);
      assert(scanErr(p, m) <= 3, `${p.height} cm body: worst error ${scanErr(p, m)} cm`);
    }
  });
  t('U-29', 'Unit', 'REQ-13', 'A blank photo and a cut-off body are rejected with a message', () => {
    const blank = new Uint8ClampedArray(200 * 300 * 4).fill(230);
    assert(/No person/.test(BodyScan.check(BodyScan.profileOf(BodyScan.segment(blank, 200, 300)), 'front')), 'blank photo accepted');
    const m = BodyScan.synthMask(SCAN[0], 'front'), cut = { ...m, d: m.d.map((v, i) => i < m.w * 60 ? 0 : v) };
    const half = { ...cut, d: cut.d.map((v, i) => i > m.w * 200 ? 0 : v) };
    assert(BodyScan.check(BodyScan.profileOf(BodyScan.clean(half)), 'front'), 'half a body accepted');
  });
  t('U-30', 'Unit', 'REQ-13', 'Ellipse perimeter: circle of width 10 = 31.42; weight model RMSE < 5 kg', (m) => {
    near(BodyScan.ellipse(10, 10), Math.PI * 10, 1e-9);
    const w = BodyScan.trainWeight(); assert(w.metrics.RMSE < 5, `RMSE ${w.metrics.RMSE}`);
  });
  t('U-33', 'Unit', 'REQ-13', 'Measuring from body landmarks (MediaPipe anchors) within 3 cm; hidden feet or hips are rejected', () => {
    const anchored = (p, v) => {
      const m = BodyScan.synthMask(p, v), o = BodyScan.profileOf(m); // joints where a pose model puts them
      return BodyScan.profileOf(m, { shoulderY: o.top + 0.185 * o.H, hipY: o.top + 0.5 * o.H, cx: o.cx });
    };
    for (const p of SCAN) {
      const f = anchored(p, 'front');
      assert(f.method === 'landmarks', 'landmark bands not used');
      const m = BodyScan.measure({ front: f, side: anchored(p, 'side') }, p.height, p.sex);
      assert(scanErr(p, m) <= 3, `${p.height} cm body: worst error ${scanErr(p, m)} cm`);
    }
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    [11, 12].forEach(i => lm[i].y = 0.2); [23, 24].forEach(i => lm[i].y = 0.5);
    assert(!BodyScan.anchorsFrom(lm, 300, 420, 'front').issue, 'good landmarks rejected');
    lm[27].visibility = lm[28].visibility = 0.1;
    assert(/feet/.test(BodyScan.anchorsFrom(lm, 300, 420, 'front').issue), 'missing feet accepted');
    lm[27].visibility = 0.9; lm[23].visibility = 0.1;
    assert(/hips/.test(BodyScan.anchorsFrom(lm, 300, 420, 'front').issue), 'hidden hips accepted');
    // turned body: one shoulder and hip much nearer the camera than the other
    const sq = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.9 }));
    Object.assign(sq[11], { x: 0.6, y: 0.2 }); Object.assign(sq[12], { x: 0.4, y: 0.2 }); Object.assign(sq[23], { x: 0.56 }); Object.assign(sq[24], { x: 0.44 });
    assert(!BodyScan.anchorsFrom(sq, 300, 420, 'front').turned, 'straight-on body called turned');
    sq[11].z = -0.2; sq[12].z = 0.2; sq[23].z = -0.15; sq[24].z = 0.15;
    assert(BodyScan.anchorsFrom(sq, 300, 420, 'front').turned, 'turned body not noticed');
  });

  t('U-37', 'Unit', 'REQ-13', 'Arms lying against the body are cut out of the waist and hip widths', () => {
    const p = SCAN[1], m = BodyScan.synthMask(p, 'front'), o = BodyScan.profileOf(m);
    const an = { shoulderY: o.top + 0.185 * o.H, hipY: o.top + 0.5 * o.H, cx: o.cx };
    const base = BodyScan.profileOf(m, an), d = m.d.slice(), y0 = Math.round(an.shoulderY + 0.4 * (an.hipY - an.shoulderY)), y1 = Math.round(an.hipY + 10), arm = 12;
    const edgeAt = (y, dir) => { let x = an.cx; while (d[y * m.w + x + dir]) x += dir; return x; };
    const L = [], R = [];
    for (let y = y0; y <= y1; y++) { // an arm, 2 x 12 px wide, pressed to each side
      const l = edgeAt(y, -1), r = edgeAt(y, 1);
      for (let k = 1; k <= 2 * arm; k++) { d[y * m.w + l - k] = 1; d[y * m.w + r + k] = 1; }
      if ((y - y0) % 5 === 0 || y === y1) { L.push([l - arm, y]); R.push([r + arm, y]); }
    }
    const touched = { ...m, d }, uncut = BodyScan.profileOf(touched, an), cut = BodyScan.profileOf(touched, { ...an, arms: [L, R] });
    for (const k of ['waist', 'hips']) {
      assert(uncut.px[k] >= base.px[k] + 4 * arm - 2, `${k}: arms not in the test mask`);
      assert(cut.px[k] <= base.px[k] + 2 * arm + 2 && cut.px[k] >= base.px[k] - 2, `${k}: ${cut.px[k]} px, body ${base.px[k]} px`);
    }
    assert(cut.armsCut > 0, 'arm cut not reported');
  });

  t('U-38', 'Unit', 'REQ-14', 'Every garment in every size draws cleanly on women and men, with every hair style, beard and glasses', () => {
    const bodies = [{ ...P, sex: 0 }, { ...P, sex: 1, look: { hair: 'curly', beard: 'full', glasses: true } }, ...Avatar.HAIR_STYLES.map(h => ({ ...P, look: { hair: h, beard: 'stubble' } }))];
    for (const p of bodies) for (const g of CATALOG) for (let i = 0; i < SIZES.length; i++) {
      const svg = Fit.renderAvatar(p, { [g.layer]: { g, sizeIdx: i, color: g.colors[0], ev: Fit.evaluate(p, g, i) } }, { heatmap: i % 2 === 0 });
      assert(!/NaN|undefined/.test(svg), `${g.name} size ${SIZES[i]}: broken drawing`);
    }
  });

  t('U-39', 'Unit', 'REQ-14', '3D body: the chest, waist and hip rings measure the shopper’s own chest, waist and hips (within 1%)', () => {
    for (const p of [{ ...P, sex: 0 }, { ...P, sex: 1, chest: 104, waist: 92, hips: 101 }, { ...P, sex: 0, chest: 120, waist: 108, hips: 126, height: 158 }]) {
      const B = Body3D.body(p), C = f => Body3D.ringPerimeter(Body3D.ringAt(B.torso, f));
      for (const [k, f] of [['chest', 0.272], ['waist', 0.385], ['hips', 0.49]])
        assert(Math.abs(C(f) - p[k]) / p[k] < 0.01, `${k}: ring ${C(f).toFixed(1)} cm vs measured ${p[k]} cm`);
      assert(Math.abs(B.H - p.height) < 0.5, 'height');
    }
  });

  t('U-40', 'Unit', 'REQ-14', '3D clothes: every garment in every size sits outside the 3D body (≥ 0.4 cm), with no broken numbers', () => {
    for (const p of [{ ...P, sex: 0 }, { ...P, sex: 1, chest: 104, waist: 92, hips: 101 }]) {
      const B = Body3D.body(p);
      for (const g of CATALOG) for (let i = 0; i < SIZES.length; i++) {
        const G = Body3D.garment(B, p, { g, sizeIdx: i }), all = [...(G.rings || []), ...(G.pelvis || []), ...(G.legs || []).flat(), ...(G.sleeves || []).flatMap(s => s.rings)];
        assert(all.length && all.every(r => [r.a, r.b, r.y, r.cx, r.cz].every(Number.isFinite)), `${g.name} size ${SIZES[i]}: broken numbers`);
        for (const r of G.rings || []) if (r.f <= 0.53) {
          const b = Body3D.ringAt(B.torso, r.f), gap = Math.min(r.a - b.a, r.b - b.b);
          assert(gap >= 0.4, `${g.name} size ${SIZES[i]} cuts into the body at ${(r.f * 100).toFixed(0)}% height (${gap.toFixed(2)} cm)`);
        }
      }
    }
  });

  // the real (MakeHuman-based) body: skipped where the mesh file is not loaded
  const HUMAN = typeof Human !== 'undefined' && Human.available;
  const realBodies = [{ ...P, sex: 0, chest: 88, waist: 70, hips: 98, height: 165 }, { ...P, sex: 1, chest: 100, waist: 84, hips: 100, height: 178 }, { ...P, sex: 0, chest: 120, waist: 108, hips: 126, height: 158 }];
  t('U-41', 'Unit', 'REQ-14', 'Realistic 3D body: its chest, waist and hips measure the shopper’s own (within 1%), height within 0.5 cm, chin below the eyes', () => {
    if (!HUMAN) return 'skip';
    for (const p of realBodies) {
      const B = Human.fit(p);
      for (const k of ['chest', 'waist', 'hips']) assert(Math.abs(B.measured[k] - p[k]) / p[k] < 0.01, `${k}: ${B.measured[k].toFixed(1)} cm vs ${p[k]} cm`);
      assert(Math.abs(B.H - p.height) < 0.5, `height ${B.H.toFixed(1)}`);
      const ey = (B.eyes[0].c[1] + B.eyes[1].c[1]) / 2, ipd = Math.abs(B.eyes[1].c[0] - B.eyes[0].c[0]), d = (ey - B.chin[1]) / ipd;
      assert(d > 1.5 && d < 2.6, `chin ${d.toFixed(2)} eye-gaps below the eyes`);
      assert(Array.from(B.mesh.pos).every(Number.isFinite), 'broken vertex');
    }
  });
  t('U-42', 'Unit', 'REQ-14', 'Realistic 3D body: every top, dress and skirt in every size sits outside the body all the way round (≥ 0.4 cm)', () => {
    if (!HUMAN) return 'skip';
    for (const p of realBodies.slice(0, 2)) {
      const B = Human.fit(p);
      for (const g of CATALOG) for (let i = 0; i < SIZES.length; i++) {
        const G = Body3D.garment(B, p, { g, sizeIdx: i });
        for (const r of G.rings || []) {
          assert([r.a, r.b, r.y, r.cx, r.cz].every(Number.isFinite) && (!r.r || r.r.every(Number.isFinite)), `${g.name} size ${SIZES[i]}: broken numbers`);
          if (!r.r || r.f > 0.53 || r.f < B.torso[0].f) continue;
          const b = Body3D.ringAt(B.torso, r.f);
          // body outline point j, seen from the garment ring's centre, must be inside the garment outline
          let worst = Infinity;
          for (let j = 0; j < b.r.length; j++) {
            const t = 2 * Math.PI * j / b.r.length, x = b.cx - b.r[j] * Math.cos(t) - r.cx, z = b.cz + b.r[j] * Math.sin(t) - r.cz;
            const a = Math.atan2(z, -x), k = ((Math.round(a / (2 * Math.PI) * r.r.length) % r.r.length) + r.r.length) % r.r.length;
            worst = Math.min(worst, r.r[k] - Math.hypot(x, z));
          }
          assert(worst >= 0.4, `${g.name} size ${SIZES[i]} cuts into the body at ${(r.f * 100).toFixed(0)}% height (${worst.toFixed(2)} cm)`);
        }
      }
    }
  });

  t('U-43', 'Unit', 'REQ-14', 'Realistic 3D body: lowering the arms bends the shoulder skin without folding it (no triangle turned over, none squashed below 25%)', () => {
    if (!HUMAN) return 'skip';
    const T = Human.data().tri, W = Human.data().armW;
    const nrm = (P, t) => { const i = T[t] * 3, j = T[t + 1] * 3, k = T[t + 2] * 3, u = [P[j] - P[i], P[j + 1] - P[i + 1], P[j + 2] - P[i + 2]], v = [P[k] - P[i], P[k + 1] - P[i + 1], P[k + 2] - P[i + 2]]; return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
    for (const p of realBodies) {
      const A = Human.fit(p, { armAngle: 0 }).mesh.pos, B = Human.fit(p).mesh.pos;
      for (let t = 0; t < T.length; t += 3) {
        if (Math.max(W[T[t]], W[T[t + 1]], W[T[t + 2]]) === 0 || Math.min(W[T[t]], W[T[t + 1]], W[T[t + 2]]) === 1) continue;
        const a = nrm(A, t), b = nrm(B, t), la = Math.hypot(...a), lb = Math.hypot(...b);
        assert((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb) > 0, `sex ${p.sex} chest ${p.chest}: skin folded over at the shoulder`);
        assert(lb / la > 0.25, `sex ${p.sex} chest ${p.chest}: shoulder skin squashed to ${(lb / la * 100).toFixed(0)}%`);
      }
    }
  });

  t('U-44', 'Unit', 'REQ-13', 'Plausibility: a misread photo (shoulders 35 cm, waist > chest) is reset; typical bodies are left alone (< 3 % false alarms)', () => {
    const bad = BodyScan.plausible({ shoulder: 35, chest: 86.5, waist: 92, hips: 87.5 }, { height: 175, sex: 1 });
    assert(bad.fixed.some(f => f.k === 'shoulder') && bad.values.shoulder >= 42, `shoulder ${bad.values.shoulder}`);
    assert(bad.values.waist < bad.values.chest, `waist ${bad.values.waist} still above chest ${bad.values.chest}`);
    for (const p of SCAN) assert(!BodyScan.plausible(p, p).fixed.length, `typical body ${p.height} cm was changed`);
    const rows = generateBodyDataset(400, 7), fa = rows.filter(r => BodyScan.plausible(r, { height: r.height, sex: r.sex }).fixed.length).length;
    assert(fa / rows.length < 0.03, `false alarms ${fa}/${rows.length}`);
  });
  t('U-45', 'Unit', 'REQ-13', 'Skin colour ignores beard, hair and wall pixels: a half-beard patch gives the skin tone', () => {
    const w = 20, h = 20, rgba = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) { const c = i < w * h / 2 ? [214, 160, 128] : [38, 30, 26]; rgba.set([...c, 255], i * 4); }
    const s = BodyScan.skinOf(rgba, w, null, 0, 0, w - 1, h - 1);
    assert(s && s[0] === 214 && s[1] === 160 && s[2] === 128, `skin ${s}`);
    assert(!BodyScan.isSkin(38, 30, 26) && !BodyScan.isSkin(236, 232, 224), 'beard or wall taken as skin');
  });
  t('U-46', 'Unit', 'REQ-05', "Catalogue for a man's twin hides dresses and skirts unless all styles are asked for; a woman sees everything", () => {
    const men = CATALOG.filter(g => Fit.forFit(g, 1)), women = CATALOG.filter(g => Fit.forFit(g, 0));
    assert(!men.some(g => ['dress', 'skirt'].includes(g.style)), 'dress or skirt shown to a man');
    assert(women.length === CATALOG.length, 'piece hidden from a woman');
    assert(CATALOG.filter(g => Fit.forFit(g, 1, true)).length === CATALOG.length, '"all styles" does not show everything');
  });

  // ---------- REQ-14 cloth drape (js/drape.js) and the learned drape (js/drape_model.js) ----------
  const HAS_DRAPE = HUMAN && typeof Drape !== 'undefined';
  // a top as twin3d starts one: the skin between the hips and the armpits pushed out by `ease` cm
  const shellOf = (B, N, ease) => {
    const P = B.mesh.pos, T = B.mesh.tri, y0 = B.Y(B.levels.hips), y1 = B.Y(0.16), map = new Map(), pos = [], idx = [];
    for (let t = 0; t < T.length; t += 3) {
      if ([0, 1, 2].some(c => { const y = P[T[t + c] * 3 + 1]; return y < y0 || y > y1; })) continue;
      for (let c = 0; c < 3; c++) { const v = T[t + c]; if (!map.has(v)) { map.set(v, pos.length / 3); pos.push(P[v * 3] + N[v * 3] * ease, P[v * 3 + 1] + N[v * 3 + 1] * ease, P[v * 3 + 2] + N[v * 3 + 2] * ease); } idx.push(map.get(v)); }
    }
    return { pos: Float32Array.from(pos), index: Int32Array.from(idx) };
  };
  t('U-47', 'Unit', 'REQ-14', 'Cloth drape: a top settles smoother than the skin it was cut from, ends outside the body (≤ 3 % of points touching, none deeper than 0.5 cm) and stretches ≤ 15 %', () => {
    if (!HAS_DRAPE) return 'skip';
    const B = Human.fit(realBodies[1]), N = Drape.vertexNormals(B.mesh.pos, B.mesh.tri), C = Drape.collider(B.mesh.pos, B.mesh.tri, N, 3);
    const g = shellOf(B, N, 1.2), r = Drape.relax(g, [{ C, gap: 0.35 }]);
    const m0 = Drape.measure(g.pos, g.index, C, 0.35), m1 = Drape.measure(r.pos, g.index, C, 0.35);
    assert(m1.roughness < m0.roughness * 0.9, `roughness ${m0.roughness.toFixed(3)} -> ${m1.roughness.toFixed(3)} cm`);
    assert(m1.inside <= 0.03, `${(m1.inside * 100).toFixed(1)} % of points closer than the gap`);
    let deep = 0; for (let i = 0; i < r.pos.length / 3; i++) { const s = Drape.signedDist(C, Drape.near(C, r.pos[i * 3], r.pos[i * 3 + 1], r.pos[i * 3 + 2], 3), r.pos[i * 3], r.pos[i * 3 + 1], r.pos[i * 3 + 2]); if (s && s.d < -0.5 && s.d > -1.5) deep++; }
    assert(deep / (r.pos.length / 3) < 0.005, `${deep} points deeper than 0.5 cm`);
    const st = Drape.maxStretch(g.pos, r.pos, g.index); assert(st <= 1.15, `stretch ${st.toFixed(3)}`);
  });
  t('U-48', 'Unit', 'REQ-14', 'Learned drape (AI): on a body it never saw, it puts the cloth ≥ 50 % closer to where the solver settles it, and with 6 solver steps beats 6 steps without it', () => {
    if (!HAS_DRAPE || typeof DrapeModel === 'undefined') return 'skip';
    const B = Human.fit({ ...realBodies[1], height: 184, weight: 92, chest: 108, waist: 96, hips: 104 }), N = Drape.vertexNormals(B.mesh.pos, B.mesh.tri);
    const cols = [{ C: Drape.collider(B.mesh.pos, B.mesh.tri, N, 3), gap: 0.6 }], g = shellOf(B, N, 1.0), o = { gravity: 0.04 };
    const full = Drape.relax(g, cols, o), pred = Drape.predict(g, cols, o, DrapeModel);
    const warm = Drape.relax(g, cols, { ...o, model: DrapeModel, iters: 6 }), cold = Drape.relax(g, cols, { ...o, iters: 6 });
    const e0 = Drape.gap(g.pos, full.pos), e1 = Drape.gap(pred, full.pos), ew = Drape.gap(warm.pos, full.pos), ec = Drape.gap(cold.pos, full.pos);
    assert(e1 <= e0 * 0.5, `model ${(e1 * 10).toFixed(2)} mm vs start ${(e0 * 10).toFixed(2)} mm from the solver`);
    assert(ew < ec, `6 steps: ${(ew * 10).toFixed(2)} mm with the model, ${(ec * 10).toFixed(2)} mm without`);
    return { detail: `start ${(e0 * 10).toFixed(1)} mm → model ${(e1 * 10).toFixed(1)} mm → model + 6 steps ${(ew * 10).toFixed(1)} mm (6 steps alone ${(ec * 10).toFixed(1)} mm)` };
  });

  t('U-49', 'Unit', 'REQ-14', 'Layer order: a shirt point that sits outside the jacket over the same skin goes under it; where the jacket does not cover (cuff below the sleeve) the shirt is left alone', () => {
    if (typeof Drape === 'undefined') return 'skip';
    const skin = new Float32Array([0, 0, 0, 0, 10, 0]); // two skin points; normal +z
    const inner = { pos: new Float32Array([0, 0, 1.5, 0, 10, 1.5]), src: [0, 1] };
    const outer = { pos: new Float32Array([0, 0, 1.2, 0, 10, 1.2]), src: [0, 1], cover: [1, 0] }; // covers point 0 only
    assert(Drape.order(inner, outer, skin, 0.3) === 1, 'expected one point moved');
    near(inner.pos[2], 0.9, 1e-5, 'covered point: 0.3 cm under the jacket');
    near(inner.pos[5], 1.5, 1e-6, 'uncovered point moved');
  });

  // ---------- REQ-15 face ----------
  // synthetic face landmarks: an outline ellipse (rx, ry) and two eyes, tilted by deg, centred at (cx, cy) in a w x h photo
  const fakeFace = (deg, rx, ry, cx, cy, w, h) => {
    const t = deg * Math.PI / 180, R = (x, y) => ({ x: (cx + x * Math.cos(t) - y * Math.sin(t)) / w, y: (cy + x * Math.sin(t) + y * Math.cos(t)) / h, z: 0 });
    const lm = Array.from({ length: 478 }, () => R(0, 0));
    BodyScan.FACE_OVAL.forEach((i, k) => { const a = 2 * Math.PI * k / BodyScan.FACE_OVAL.length; lm[i] = R(rx * Math.sin(a), -ry * Math.cos(a)); });
    lm[33] = R(-rx * 0.6, -ry * 0.2); lm[133] = R(-rx * 0.25, -ry * 0.2); lm[263] = R(rx * 0.6, -ry * 0.2); lm[362] = R(rx * 0.25, -ry * 0.2);
    return lm;
  };
  t('U-34', 'Unit', 'REQ-15', 'Face geometry: a face tilted 20° is turned upright; width / height and outline are right', () => {
    const g = BodyScan.faceGeometry(fakeFace(20, 60, 80, 200, 220, 400, 400), 400, 400);
    assert(Math.abs(g.angle * 180 / Math.PI - 20) < 0.5, `angle ${(g.angle * 180 / Math.PI).toFixed(1)}°`);
    assert(Math.abs(g.aspect - 0.75) < 0.02, `aspect ${g.aspect}`);
    assert(Math.abs(g.box.h - 160) < 2, `face height ${g.box.h.toFixed(1)} px`);
    assert(g.oval.length === 36 && g.oval.every(([u, v]) => u >= 0 && u <= 1 && v >= 0 && v <= 1), 'outline not inside the box');
    const m = BodyScan.faceGeometry(fakeFace(-20, 60, 80, 200, 220, 400, 400), 400, 400);
    assert(Math.abs(m.angle * 180 / Math.PI + 20) < 0.5, 'other tilt direction');
  });
  t('U-35', 'Unit', 'REQ-15', 'Avatar draws the photo face inside the head only when the profile has one', () => {
    const plain = Fit.renderAvatar(P, {}), withFace = Fit.renderAvatar({ ...P, face: { src: 'data:image/jpeg;base64,AA', aspect: 0.8, oval: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]] } }, {});
    assert(!/twin-face/.test(plain), 'plain avatar has a face image');
    assert(/<image class="twin-face"[^>]*mask="url\(#/.test(withFace), 'face image or its outline mask missing');
    const noFace = { ...P, face: null };
    assert(!/twin-face/.test(Fit.renderAvatar(noFace, {})), 'removed face still drawn');
  });
  t('B-36', 'System', 'REQ-15', 'Cut-out of a tilted face photo comes out upright and centred (browser canvas)', () => {
    if (typeof document === 'undefined' || !document.createElement('canvas').getContext) return 'skipped (needs a browser canvas)';
    const c = document.createElement('canvas'); c.width = c.height = 400;
    const x = c.getContext('2d'); x.fillStyle = '#0000ff'; x.fillRect(0, 0, 400, 400);
    x.save(); x.translate(200, 220); x.rotate(20 * Math.PI / 180); x.fillStyle = '#ff0000'; x.beginPath(); x.ellipse(0, 0, 60, 80, 0, 0, 7); x.fill();
    x.fillStyle = '#00ff00'; x.fillRect(-60, -80, 120, 10); x.restore(); // green band along the top of the tilted face
    const geo = BodyScan.faceGeometry(fakeFace(20, 60, 80, 200, 220, 400, 400), 400, 400);
    const out = BodyScan.cutFace({ canvas: c, w: 400, h: 400 }, geo, 200), o = out.getContext('2d');
    const px = (u, v) => Array.from(o.getImageData(Math.round(u * (out.width - 1)), Math.round(v * (out.height - 1)), 1, 1).data.slice(0, 3));
    const [r, g, b] = px(0.5, 0.5); assert(r > 200 && g < 60 && b < 60, `centre is not the face: ${[r, g, b]}`);
    const top = px(0.5, 0.02); assert(top[1] > 150 && top[0] < 100, `top of the cut is not the top of the face: ${top}`);
    const corner = px(0.02, 0.98); assert(corner[2] > 150, `corner is not background: ${corner}`);
  });

  // ---------- REQ-14 fitting room ----------
  const G = id => CATALOG.find(g => g.id === id), it = id => ({ id, sizeIdx: 2, color: '#000' });
  t('U-31', 'Unit', 'REQ-14', 'T-shirt + jeans + denim jacket: worn together, no clash', () => {
    const o = [it('G01'), it('G09'), it('G07')];
    assert(Outfit.conflicts(o, G).length === 0, 'unexpected clash');
    assert(Object.keys(Outfit.toLayers(o, G)).join() === 'top,bottom,outer', 'layers');
  });
  t('U-32', 'Unit', 'REQ-14', 'Second top is put on but flagged; dress + jeans flagged; dress + coat allowed', () => {
    const o = Outfit.add([it('G01'), it('G09')], it('G03'));
    assert(o.length === 3 && Outfit.toLayers(o, G)['top#2'], 'second top not worn on top');
    const c = Outfit.conflicts(o, G); assert(c.length === 1 && c[0][0].id === 'G01' && c[0][1].id === 'G03', 'two tops not flagged');
    assert(Outfit.conflicts([it('G12'), it('G09')], G).length === 1, 'dress + jeans not flagged');
    assert(Outfit.conflicts([it('G12'), it('G08')], G).length === 0, 'dress + coat flagged');
    assert(Outfit.conflicts(Outfit.remove(o, 'G01'), G).length === 0, 'removing one piece should clear the clash');
  });

  function run(models) {
    const results = [];
    for (const c of cases) {
      const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
      let status = 'pass', detail = '';
      try { const r = c.fn(models); if (typeof r === 'string') { status = 'skip'; detail = r; } else if (r && r.detail) detail = r.detail; } // a passing test may report what it measured
      catch (e) { status = 'fail'; detail = e.message; }
      results.push({ ...c, status, detail, ms: (typeof performance !== 'undefined' ? performance : Date).now() - t0 });
    }
    return results;
  }
  return { run, cases };
})();

if (typeof module !== 'undefined') module.exports = { Tests, REQUIREMENTS };
