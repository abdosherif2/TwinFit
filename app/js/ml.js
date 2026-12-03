/* =====================================================================
   TwinFit - ml.js
   Machine-learning core, written from scratch (no libraries) so every
   formula maps to a lecture slide:
     - Linear Regression by least squares + MAE / MSE / RMSE / R^2
       (Linear Regression lecture, ML Lecture One - regression metrics)
     - Gaussian Naive Bayes with Bayes' theorem
       (Naive Bayes lecture)
     - Confusion matrix, accuracy, precision, recall, F1
       (ML Lecture One - classification metrics)
   ===================================================================== */
'use strict';

const ML = {};

/* Split rows into train / test with a seeded shuffle (reproducible). */
ML.trainTestSplit = function (rows, testShare = 0.25, seed = 7) {
  const rng = makeRng(seed);
  const idx = rows.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const cut = Math.round(rows.length * (1 - testShare));
  return { train: idx.slice(0, cut).map(i => rows[i]), test: idx.slice(cut).map(i => rows[i]) };
};

/* Solve A x = b with Gaussian elimination + partial pivoting. */
ML.solve = function (A, b) {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) throw new Error('Singular matrix');
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
};

/* Simple linear regression y = b0 + b1 x  (lecture's 5-step method). */
ML.simpleRegression = function (xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((a, v) => a + v, 0) / n;
  const my = ys.reduce((a, v) => a + v, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  const b1 = sxy / sxx;
  return { b0: my - b1 * mx, b1 };
};

/* Multiple linear regression via the normal equations (X^T X) b = X^T y.
   This is the same least-squares idea as the lecture, extended to 3 features. */
ML.fitLinear = function (X, y) {
  const Xb = X.map(r => [1, ...r]);
  const p = Xb[0].length;
  const XtX = Array.from({ length: p }, () => new Array(p).fill(0));
  const Xty = new Array(p).fill(0);
  for (let i = 0; i < Xb.length; i++) {
    for (let a = 0; a < p; a++) {
      Xty[a] += Xb[i][a] * y[i];
      for (let b = 0; b < p; b++) XtX[a][b] += Xb[i][a] * Xb[i][b];
    }
  }
  const beta = ML.solve(XtX, Xty);
  return { beta, predict: row => beta[0] + row.reduce((s, v, k) => s + v * beta[k + 1], 0) };
};

ML.regressionMetrics = function (yTrue, yPred) {
  const n = yTrue.length;
  let ae = 0, se = 0;
  const mean = yTrue.reduce((a, v) => a + v, 0) / n;
  let tss = 0;
  for (let i = 0; i < n; i++) {
    const e = yTrue[i] - yPred[i];
    ae += Math.abs(e); se += e * e; tss += (yTrue[i] - mean) ** 2;
  }
  return { MAE: ae / n, MSE: se / n, RMSE: Math.sqrt(se / n), R2: 1 - se / tss };
};

/* ---------- Gaussian Naive Bayes ----------
   P(class | x) ∝ P(class) * Π P(x_j | class), with each P(x_j | class) a
   normal density. A small variance floor plays the role Laplace smoothing
   plays for counts: it stops a zero variance from producing 0 or ∞.     */
ML.GaussianNB = class {
  fit(X, y) {
    this.classes = [...new Set(y)].sort();
    this.stats = {};
    const varFloor = 1e-2;
    for (const c of this.classes) {
      const rows = X.filter((_, i) => y[i] === c);
      const p = X[0].length;
      const mean = new Array(p).fill(0), vari = new Array(p).fill(0);
      rows.forEach(r => r.forEach((v, j) => { mean[j] += v / rows.length; }));
      rows.forEach(r => r.forEach((v, j) => { vari[j] += (v - mean[j]) ** 2 / rows.length; }));
      this.stats[c] = { prior: rows.length / X.length, mean, vari: vari.map(v => v + varFloor) };
    }
    return this;
  }
  predictProba(x) {
    const logs = this.classes.map(c => {
      const s = this.stats[c];
      let lp = Math.log(s.prior);
      x.forEach((v, j) => {
        lp += -0.5 * Math.log(2 * Math.PI * s.vari[j]) - ((v - s.mean[j]) ** 2) / (2 * s.vari[j]);
      });
      return lp;
    });
    const m = Math.max(...logs);
    const ex = logs.map(l => Math.exp(l - m));
    const z = ex.reduce((a, v) => a + v, 0);
    const out = {};
    this.classes.forEach((c, i) => { out[c] = ex[i] / z; });
    return out;
  }
  predict(x, threshold = 0.5) { return this.predictProba(x)[1] >= threshold ? 1 : 0; }
};

ML.classificationMetrics = function (yTrue, yPred) {
  let TP = 0, TN = 0, FP = 0, FN = 0;
  for (let i = 0; i < yTrue.length; i++) {
    if (yPred[i] === 1 && yTrue[i] === 1) TP++;
    else if (yPred[i] === 0 && yTrue[i] === 0) TN++;
    else if (yPred[i] === 1) FP++;
    else FN++;
  }
  const accuracy = (TP + TN) / yTrue.length;
  const precision = TP + FP ? TP / (TP + FP) : 0;
  const recall = TP + FN ? TP / (TP + FN) : 0;
  const f1 = precision + recall ? 2 * precision * recall / (precision + recall) : 0;
  return { TP, TN, FP, FN, accuracy, precision, recall, f1 };
};

/* ---------- Train both models once at start-up ---------- */
ML.trainAll = function () {
  // 1. Body measurement regressors
  const body = generateBodyDataset();
  const { train, test } = ML.trainTestSplit(body, 0.25, 11);
  const feats = r => [r.height, r.weight, r.sex];
  const targets = ['chest', 'waist', 'hips', 'shoulder'];
  const regressors = {}, regMetrics = {};
  for (const t of targets) {
    const m = ML.fitLinear(train.map(feats), train.map(r => r[t]));
    regressors[t] = m;
    regMetrics[t] = ML.regressionMetrics(test.map(r => r[t]), test.map(r => m.predict(feats(r))));
  }
  // 2. Return-risk classifier
  const ret = generateReturnsDataset();
  const split = ML.trainTestSplit(ret, 0.25, 13);
  const fx = r => [r.tight, r.loose, r.stretch];
  const nb = new ML.GaussianNB().fit(split.train.map(fx), split.train.map(r => r.returned));
  const yPred = split.test.map(r => nb.predict(fx(r)));
  const clsMetrics = ML.classificationMetrics(split.test.map(r => r.returned), yPred);
  const baseRate = ret.reduce((a, r) => a + r.returned, 0) / ret.length;
  return {
    regressors, regMetrics, nb, clsMetrics, baseRate,
    sizes: { bodyTrain: train.length, bodyTest: test.length, retTrain: split.train.length, retTest: split.test.length },
    estimate(height, weight, sex) {
      const out = {};
      for (const t of targets) out[t] = Math.round(regressors[t].predict([height, weight, sex]) * 2) / 2;
      return out;
    }
  };
};
