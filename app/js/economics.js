/* =====================================================================
   TwinFit - economics.js
   Business case for BIS-CT-35-EC (P171): "Price twin build and sync cost
   versus avoided change failures using lost orders per hour and the
   cart-abandonment rate over 3 years. Report: twin sync error; NPV and
   payback of the twin; go/no-go note for the CFO and Head of Digital."
   Also prices the CUSTOMER twin (virtual try-on -> fewer returns) and the
   Green-SE carbon line:  Carbon$ = E x I / 1,000,000 x P   (Green SE
   lecture)  and  TCO = Build + Run + Carbon$.
   ===================================================================== */
'use strict';

const Econ = {};

Econ.defaults = {
  ordersPerHour: 370,       // normal orders per hour (from the store twin)
  aov: 60,                  // average order value $
  margin: 0.35,             // gross margin used to value lost revenue
  releasesPerYear: 48,      // weekly-ish releases
  changeFailRate: 0.15,     // share of releases that fail in production (DORA-style)
  twinCatchRate: 0.70,      // share of failing changes the twin catches before users
  mttrHours: 2.0,           // time to detect + roll back a failed change
  failImpact: 0.5,          // share of orders lost during an incident
  abandonUplift: 0.02,      // extra cart abandonment for 24 h after an incident
  peakShare: 0.25,          // share of failures that hit a sales peak
  peakMultiplier: 3,        // traffic multiplier during peaks
  // customer body twin (virtual try-on)
  dutyCycle: 0.5,           // average hourly orders = 50 % of normal-hour rate, round the clock
  tryOnAdoption: 0.15,      // share of orders where the shopper used the body twin
  returnRate: 0.28,         // typical online fashion return rate
  returnReduction: 0.20,    // relative reduction from better size advice
  costPerReturn: 11,        // reverse logistics + handling $
  co2PerReturnKg: 1.4,      // shipping + handling CO2 (illustrative)
  carbonPrice: 80,          // $ / tonne CO2
  // costs
  buildCost: 120000,        // both twins: build + integration
  runCostPerYear: 40000,    // data sync, hosting, model upkeep
  discountRate: 0.10,
  years: 3
};

Econ.npv = (rate, flows) => flows.reduce((s, f, t) => s + f / Math.pow(1 + rate, t), 0);

/* Payback in years (with linear interpolation inside the year). */
Econ.payback = flows => {
  let cum = 0;
  for (let t = 0; t < flows.length; t++) {
    const prev = cum; cum += flows[t];
    if (cum >= 0 && t > 0) return t - 1 + (-prev) / flows[t];
  }
  return Infinity;
};

Econ.carbonCost = (kWh, gridIntensity, pricePerTonne) => kWh * gridIntensity / 1e6 * pricePerTonne;

Econ.model = function (p) {
  const lossPerFailure =
    p.ordersPerHour * p.aov * p.margin * p.mttrHours * p.failImpact * (1 - p.peakShare + p.peakShare * p.peakMultiplier) +
    p.ordersPerHour * 24 * p.aov * p.margin * p.abandonUplift;
  const failuresPerYear = p.releasesPerYear * p.changeFailRate;
  const lossNoTwin = failuresPerYear * lossPerFailure;
  const lossWithTwin = failuresPerYear * (1 - p.twinCatchRate) * lossPerFailure;
  const opsBenefit = lossNoTwin - lossWithTwin;

  const ordersPerYear = p.ordersPerHour * 24 * 365 * p.dutyCycle;
  const returnsAvoided = ordersPerYear * p.tryOnAdoption * p.returnRate * p.returnReduction;
  const returnsBenefit = returnsAvoided * p.costPerReturn;
  const co2SavedT = returnsAvoided * p.co2PerReturnKg / 1000;
  const carbonBenefit = co2SavedT * p.carbonPrice;

  const annualBenefit = opsBenefit + returnsBenefit + carbonBenefit;
  const annualNet = annualBenefit - p.runCostPerYear;
  const flows = [-p.buildCost, ...Array(p.years).fill(annualNet)];
  const npv = Econ.npv(p.discountRate, flows);
  const pv = flows.slice(1).reduce((s, f, i) => s + annualBenefit / Math.pow(1 + p.discountRate, i + 1), 0);
  const pvCost = p.buildCost + flows.slice(1).reduce((s, f, i) => s + p.runCostPerYear / Math.pow(1 + p.discountRate, i + 1), 0);
  const roi = (annualNet * p.years - p.buildCost) / (p.buildCost + p.runCostPerYear * p.years);
  return {
    lossPerFailure, failuresPerYear, lossNoTwin, lossWithTwin, opsBenefit,
    ordersPerYear, returnsAvoided, returnsBenefit, co2SavedT, carbonBenefit,
    annualBenefit, annualNet, flows, npv, payback: Econ.payback(flows), roi, bcr: pv / pvCost,
    revenueAtRisk: lossNoTwin / p.margin
  };
};

/* One-at-a-time sensitivity: vary each driver ±30 % and record NPV. */
Econ.sensitivity = function (p, keys = ['twinCatchRate', 'changeFailRate', 'ordersPerHour', 'mttrHours', 'returnReduction', 'buildCost', 'runCostPerYear']) {
  const base = Econ.model(p).npv;
  return keys.map(k => {
    const lo = Econ.model({ ...p, [k]: p[k] * 0.7 }).npv;
    const hi = Econ.model({ ...p, [k]: p[k] * 1.3 }).npv;
    return { key: k, lo, hi, swing: Math.abs(hi - lo), base };
  }).sort((a, b) => b.swing - a.swing);
};

/* Break-even: the lowest twin catch rate that still gives NPV >= 0 (bisection).
   opsOnly = judge the operations twin on its own (no return / carbon savings). */
Econ.breakEvenCatchRate = function (p, opsOnly = true) {
  if (opsOnly) p = { ...p, tryOnAdoption: 0 };
  let lo = 0, hi = 1;
  if (Econ.model({ ...p, twinCatchRate: 1 }).npv < 0) return null;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (Econ.model({ ...p, twinCatchRate: mid }).npv >= 0) hi = mid; else lo = mid;
  }
  return hi;
};
