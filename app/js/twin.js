/* =====================================================================
   TwinFit - twin.js
   The STORE OPERATIONS TWIN (BIS-CT-35-EC "Mini Digital Twin: Sync,
   Forecast and Test a Change on the Twin").
   Architecture (project brief): Sensor -> API -> twin state (smoothing)
   -> forecast -> test risky change on twin before users.

   - StoreWorld : the "physical" production store (ground truth).
   - Sensor     : noisy, lossy telemetry from production.
   - StoreTwin  : Holt exponential smoothing (level + trend) = twin state,
                  15-step forecast, sync error and forecast error.
   - whatIf()   : replay traffic on a copy of production with a change
                  applied and check it against quality gates.
   - Chaos drill: inject a payment-gateway outage and watch the 4 Rs of
                  resilience (Recognition, Resistance, Recovery,
                  Reinstatement - Resilience Engineering lecture).
   1 tick = 5 simulated minutes, 288 ticks = 1 day.
   ===================================================================== */
'use strict';

const TWIN_CONST = {
  AOV: 60,               // average order value ($)
  baseConv: 0.028,       // base conversion rate
  capPerServer: 180,     // visitors / minute one server handles comfortably
  gatewayAShare: 0.7,    // share of payments through gateway A
  gates: { maxError: 0.01, maxP95: 800, maxConvDrop: 0.05 } // quality gates
};

class StoreWorld {
  constructor(seed = 1, opts = {}) {
    this.rng = makeRng(seed);
    this.t = opts.t || 60;
    this.servers = opts.servers || 3;
    this.sale = opts.sale || 1;          // current traffic multiplier
    this.saleTarget = opts.saleTarget || this.sale;
    this.loadFactor = opts.loadFactor || 1; // forced load for load tests
    this.effects = { conv: 0, latency: 0, error: 0, peakOnlyLatency: 0 };
    this.fault = null;                   // { until, kind }
    this.resilience = opts.resilience !== false;
    this.rState = 'Normal'; this.rTimer = 0; this.badTicks = 0;
    this.totals = { visitors: 0, orders: 0, revenue: 0, lostOrders: 0, lostRevenue: 0, ticks: 0, okTicks: 0 };
  }
  baseTraffic(t) {
    const day = (t % 288) / 288;
    return 220 * (0.58 + 0.42 * Math.sin(2 * Math.PI * day - Math.PI / 2 + 0.6));
  }
  applyRelease(eff, sign = 1) {
    for (const k of Object.keys(this.effects)) this.effects[k] += sign * (eff[k] || 0);
  }
  /* 4R state machine for the payment-gateway outage. */
  resilienceStep(rawErr) {
    const faultOn = this.fault && this.t < this.fault.until;
    if (!this.resilience) {
      if (faultOn) { this.rState = 'Outage'; return { extraErr: TWIN_CONST.gatewayAShare, extraLat: 0 }; }
      if (this.fault && this.t < this.fault.until + this.fault.manualFix) { this.rState = 'Manual repair'; return { extraErr: TWIN_CONST.gatewayAShare, extraLat: 0 }; }
      this.fault = null; this.rState = 'Normal'; return { extraErr: 0, extraLat: 0 };
    }
    switch (this.rState) {
      case 'Normal':
        if (faultOn) { this.badTicks++; if (this.badTicks >= 2) { this.rState = 'Recognition'; this.rTimer = 0; } return { extraErr: TWIN_CONST.gatewayAShare, extraLat: 0 }; }
        this.badTicks = 0; return { extraErr: 0, extraLat: 0 };
      case 'Recognition': // alert raised, breaker about to open
        this.rState = 'Resistance'; return { extraErr: TWIN_CONST.gatewayAShare * 0.6, extraLat: 30 };
      case 'Resistance': // circuit breaker open, traffic moves to gateway B (redundancy & diversity)
        this.rTimer++; if (this.rTimer >= 2) this.rState = 'Recovery';
        return { extraErr: 0.05, extraLat: 80 };
      case 'Recovery': // critical service (checkout) delivered by gateway B, restricted mode
        if (!faultOn) { this.rState = 'Reinstatement'; this.rTimer = 0; }
        return { extraErr: 0.004, extraLat: 60 };
      case 'Reinstatement': // gateway A healthy again; close breaker gradually
        this.rTimer++; if (this.rTimer >= 3) { this.rState = 'Normal'; this.fault = null; this.badTicks = 0; }
        return { extraErr: 0.002, extraLat: 20 };
      default: return { extraErr: 0, extraLat: 0 };
    }
  }
  step() {
    const r = this.rng;
    this.sale += (this.saleTarget - this.sale) * 0.08;
    const visitors = Math.max(5, this.baseTraffic(this.t) * this.sale * this.loadFactor * (1 + 0.07 * gauss(r)));
    const util = visitors / (this.servers * TWIN_CONST.capPerServer);
    const over = Math.max(0, util - 0.7);
    const res = this.resilienceStep();
    let p95 = 210 + this.effects.latency + 2600 * over * over + res.extraLat + 25 * gauss(r);
    if (this.effects.peakOnlyLatency) p95 += this.effects.peakOnlyLatency * Math.max(0, (util - 0.35) / 0.45);
    p95 = Math.max(120, p95);
    let err = Math.max(0, this.effects.error * TWIN_CONST.gatewayAShare + res.extraErr + (util > 1 ? (util - 1) * 0.5 : 0));
    err = Math.min(0.95, err);
    const conv = TWIN_CONST.baseConv * (1 + this.effects.conv) * Math.max(0.45, 1 - Math.max(0, p95 - 300) / 2500);
    const attempts = visitors * conv * 5;             // 5 minutes per tick
    const orders = attempts * (1 - err);
    const lost = attempts - orders + visitors * 5 * (TWIN_CONST.baseConv * (1 + this.effects.conv) - conv); // failed + abandoned
    const tt = this.totals;
    tt.visitors += visitors * 5; tt.orders += orders; tt.revenue += orders * TWIN_CONST.AOV;
    tt.lostOrders += lost; tt.lostRevenue += lost * TWIN_CONST.AOV; tt.ticks++; if (err < 0.05 && p95 < 1500) tt.okTicks++;
    const out = { t: this.t, visitors, util, p95, err, conv, orders: orders / 5, rState: this.rState };
    this.t++;
    return out;
  }
}

/* Sensor: noisy (σ = 4 %) and lossy (8 % packets dropped). */
function sensorRead(rng, truth) {
  if (rng() < 0.08) return null;
  return { visitors: truth.visitors * (1 + 0.04 * gauss(rng)), p95: truth.p95 * (1 + 0.04 * gauss(rng)), err: truth.err };
}

/* The twin itself: Holt's linear exponential smoothing. */
class StoreTwin {
  constructor(alpha = 0.45, beta = 0.12, horizon = 15) {
    this.alpha = alpha; this.beta = beta; this.h = horizon;
    this.level = null; this.trend = 0; this.p95 = null;
    this.pending = [];              // forecasts waiting for their actual value
    this.syncErrs = []; this.fcErrs = [];
  }
  ingest(reading, truth) {
    if (reading) {
      if (this.level === null) { this.level = reading.visitors; this.p95 = reading.p95; }
      else {
        const prev = this.level;
        this.level = this.alpha * reading.visitors + (1 - this.alpha) * (this.level + this.trend);
        this.trend = this.beta * (this.level - prev) + (1 - this.beta) * this.trend;
        this.p95 = 0.5 * reading.p95 + 0.5 * this.p95;
      }
    } else if (this.level !== null) { this.level += this.trend; } // missing packet: dead-reckon
    // twin sync error vs ground truth (|twin - real| / real)
    this.syncErrs.push(Math.abs(this.level - truth.visitors) / truth.visitors);
    if (this.syncErrs.length > 60) this.syncErrs.shift();
    // resolve forecasts that are due now
    while (this.pending.length && this.pending[0].due <= truth.t) {
      const f = this.pending.shift();
      if (f.due === truth.t) { this.fcErrs.push(Math.abs(f.value - truth.visitors) / truth.visitors); if (this.fcErrs.length > 60) this.fcErrs.shift(); }
    }
    const fc = this.forecast();
    this.pending.push({ due: truth.t + this.h, value: fc });
    return fc;
  }
  forecast(h = this.h) { return this.level + h * this.trend; }
  get syncError() { return this.syncErrs.length ? this.syncErrs.reduce((a, v) => a + v, 0) / this.syncErrs.length : 0; }
  get forecastError() { return this.fcErrs.length ? this.fcErrs.reduce((a, v) => a + v, 0) / this.fcErrs.length : 0; }
}

/* What-if: run the same traffic (common random numbers) with and without
   the change on a copy of production, then apply the quality gates. */
/* peakTest replays the daily-peak traffic profile at flash-sale level (x2.6)
   - fix for DEF-01: the first version scaled *current* traffic, so a load
   test run at night never reached peak load and a slow release passed.  */
const PEAK = { t: 104, sale: 2.6 };
function whatIf(world, change, { ticks = 48, loadFactor = 1, servers, peakTest = false } = {}) {
  const run = withChange => {
    const w = new StoreWorld(4242, peakTest
      ? { t: PEAK.t, servers: servers || world.servers, sale: PEAK.sale, saleTarget: PEAK.sale }
      : { t: world.t, servers: servers || world.servers, sale: world.sale, saleTarget: world.saleTarget, loadFactor });
    w.applyRelease(world.effects);
    if (withChange && change) w.applyRelease(change);
    const xs = [];
    for (let i = 0; i < ticks; i++) xs.push(w.step());
    const p95s = xs.map(x => x.p95).sort((a, b) => a - b);
    return {
      conv: xs.reduce((a, x) => a + x.conv, 0) / ticks,
      p95: p95s[Math.floor(0.95 * (ticks - 1))],
      err: xs.reduce((a, x) => a + x.err, 0) / ticks,
      ordersPerHour: xs.reduce((a, x) => a + x.orders, 0) / ticks * 60,
      util: xs.reduce((a, x) => a + x.util, 0) / ticks
    };
  };
  const base = run(false), test = run(true);
  const g = TWIN_CONST.gates;
  const checks = [
    { name: 'Checkout error rate < 1 %', pass: test.err < g.maxError, value: (test.err * 100).toFixed(2) + ' %' },
    { name: 'p95 latency < 800 ms', pass: test.p95 < g.maxP95, value: Math.round(test.p95) + ' ms' },
    { name: 'Conversion drop < 5 %', pass: (base.conv - test.conv) / base.conv < g.maxConvDrop, value: (((test.conv - base.conv) / base.conv) * 100).toFixed(1) + ' %' }
  ];
  return { base, test, checks, pass: checks.every(c => c.pass), revenueDeltaPerHour: (test.ordersPerHour - base.ordersPerHour) * TWIN_CONST.AOV };
}
