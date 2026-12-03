/* TwinFit - charts.js : tiny canvas line/area chart (no libraries, works offline). */
'use strict';

const Charts = {};

Charts.setup = function (canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 600, h = canvas.height / (canvas._dpr || 1);
  if (canvas._w !== w || canvas._dpr !== dpr) {
    canvas._dpr = dpr; canvas._w = w; canvas._h = h;
    canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.height = h + 'px';
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, canvas._h);
  return { ctx, w, h: canvas._h };
};

/* series: [{ data:[...], color, width, dash, fill }], opts: { min, max, xLabels, yFmt, hlines:[{y,color,dash}] } */
Charts.line = function (canvas, series, opts = {}) {
  const { ctx, w, h } = Charts.setup(canvas);
  const pad = { l: 46, r: 10, t: 10, b: 22 };
  const all = series.flatMap(s => s.data.filter(v => v != null && isFinite(v)));
  (opts.hlines || []).forEach(l => all.push(l.y));
  let min = opts.min ?? Math.min(...all), max = opts.max ?? Math.max(...all);
  if (!isFinite(min) || !isFinite(max)) { min = 0; max = 1; }
  if (max === min) max = min + 1;
  const span = max - min; max += span * 0.06; if (opts.min == null) min -= span * 0.04;
  const n = Math.max(...series.map(s => s.data.length), 2);
  const X = i => pad.l + (i / (n - 1)) * (w - pad.l - pad.r);
  const Y = v => pad.t + (1 - (v - min) / (max - min)) * (h - pad.t - pad.b);
  ctx.font = '11px Segoe UI, system-ui, sans-serif';
  ctx.fillStyle = '#7b7f87'; ctx.strokeStyle = '#eee7dc'; ctx.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const v = min + (k / 4) * (max - min), y = Y(v);
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(opts.yFmt ? opts.yFmt(v) : Math.round(v), pad.l - 6, y + 4);
  }
  if (opts.xLabels) {
    ctx.textAlign = 'center';
    opts.xLabels.forEach(([i, lab]) => ctx.fillText(lab, X(i), h - 6));
  }
  (opts.hlines || []).forEach(l => {
    ctx.save(); ctx.strokeStyle = l.color; ctx.setLineDash(l.dash || [5, 4]); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(pad.l, Y(l.y)); ctx.lineTo(w - pad.r, Y(l.y)); ctx.stroke(); ctx.restore();
  });
  for (const s of series) {
    ctx.save();
    ctx.strokeStyle = s.color; ctx.lineWidth = s.width || 2; ctx.setLineDash(s.dash || []);
    ctx.lineJoin = 'round';
    ctx.beginPath();
    let started = false, firstX = 0, lastX = 0;
    s.data.forEach((v, i) => {
      if (v == null || !isFinite(v)) { started = false; return; }
      const x = X(i + (s.offset || 0)), y = Y(v);
      if (!started) { ctx.moveTo(x, y); started = true; firstX = firstX || x; } else ctx.lineTo(x, y);
      lastX = x;
    });
    ctx.stroke();
    if (s.fill) {
      ctx.lineTo(lastX, Y(Math.max(min, 0))); ctx.lineTo(firstX, Y(Math.max(min, 0))); ctx.closePath();
      ctx.fillStyle = s.fill; ctx.fill();
    }
    ctx.restore();
  }
};

/* Bars for cumulative cash flow */
Charts.bars = function (canvas, values, labels, opts = {}) {
  const { ctx, w, h } = Charts.setup(canvas);
  const pad = { l: 64, r: 10, t: 14, b: 26 };
  const min = Math.min(0, ...values), max = Math.max(0, ...values) * 1.1 || 1;
  const Y = v => pad.t + (1 - (v - min) / (max - min)) * (h - pad.t - pad.b);
  const bw = (w - pad.l - pad.r) / values.length;
  ctx.font = '11px Segoe UI, system-ui, sans-serif'; ctx.strokeStyle = '#eee7dc'; ctx.fillStyle = '#7b7f87';
  for (let k = 0; k <= 4; k++) {
    const v = min + (k / 4) * (max - min), y = Y(v);
    ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(w - pad.r, y); ctx.stroke();
    ctx.textAlign = 'right'; ctx.fillText(opts.fmt ? opts.fmt(v) : Math.round(v), pad.l - 6, y + 4);
  }
  values.forEach((v, i) => {
    const x = pad.l + i * bw + bw * 0.2, y0 = Y(0), y1 = Y(v);
    ctx.fillStyle = v >= 0 ? '#1f6f6b' : '#c2553a';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, Math.min(y0, y1), bw * 0.6, Math.abs(y1 - y0) || 1, 4) : ctx.rect(x, Math.min(y0, y1), bw * 0.6, Math.abs(y1 - y0) || 1); ctx.fill();
    ctx.fillStyle = '#1b1d22'; ctx.textAlign = 'center';
    ctx.fillText(opts.fmt ? opts.fmt(v) : Math.round(v), x + bw * 0.3, v >= 0 ? y1 - 4 : y0 - 5);
    ctx.fillStyle = '#7b7f87'; ctx.fillText(labels[i], x + bw * 0.3, h - 8);
  });
  ctx.strokeStyle = '#1b1d22'; ctx.beginPath(); ctx.moveTo(pad.l, Y(0)); ctx.lineTo(w - pad.r, Y(0)); ctx.stroke();
};
