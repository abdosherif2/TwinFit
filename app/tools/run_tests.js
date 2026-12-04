// Headless test runner (CI quality gate): node tools/run_tests.js
// Loads the same browser scripts into one VM context and runs the suite.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = { console, Math, Date, JSON, performance: { now: () => Date.now() }, atob: s => Buffer.from(s, 'base64').toString('latin1') };
vm.createContext(ctx);
// syntax gate: every script the page loads must parse, including the ones the suite does not run (app.js, twin3d.mjs).
// A single stray quote in app.js left the whole store blank in the browser while every test here passed (DEF-17).
const { execFileSync } = require('child_process'), jsDir = path.join(__dirname, '..', 'js');
const broken = fs.readdirSync(jsDir).filter(f => /\.(m?js)$/.test(f)).filter(f => {
  try { execFileSync(process.execPath, ['--check', path.join(jsDir, f)], { stdio: 'pipe' }); return false; }
  catch (e) { console.log(`FAIL syntax ${f}\n${String(e.stderr).split('\n').slice(0, 4).join('\n')}`); return true; }
});
if (broken.length) { console.log(`\n${broken.length} script(s) do not parse: ${broken.join(', ')}`); process.exit(1); }
console.log(`Syntax gate: ${fs.readdirSync(jsDir).filter(f => /\.(m?js)$/.test(f)).length} scripts parse`);
for (const f of ['data.js', 'ml.js', 'algorithms.js', 'fit.js', 'avatar.js', 'body3d.js', 'human_mesh.js', 'human.js', 'drape.js', 'drape_model.js', 'scan.js', 'twin.js', 'economics.js', 'tests.js']) {
  // top-level const/class are not visible across vm scripts (DEF-02), so expose them as var
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8');
  vm.runInContext(src.replace(/^const (\w+) =/gm, 'var $1 =').replace(/^class (\w+)/gm, 'var $1 = class $1'), ctx, { filename: f });
}
const models = vm.runInContext('ML.trainAll()', ctx);
const res = vm.runInContext('Tests.run', ctx)(models);
let fail = 0;
for (const r of res) { if (r.status === 'fail') fail++; console.log(`${r.status.toUpperCase().padEnd(4)} ${r.id} [${r.req}] ${r.name}${r.detail ? '  -> ' + r.detail : ''}`); }
console.log('\nRegression metrics:', JSON.stringify(Object.fromEntries(Object.entries(models.regMetrics).map(([k, m]) => [k, { MAE: +m.MAE.toFixed(2), RMSE: +m.RMSE.toFixed(2), R2: +m.R2.toFixed(3) }]))));
const c = models.clsMetrics; console.log('NB:', JSON.stringify({ acc: +c.accuracy.toFixed(3), prec: +c.precision.toFixed(3), rec: +c.recall.toFixed(3), f1: +c.f1.toFixed(3), TP: c.TP, FP: c.FP, FN: c.FN, TN: c.TN, base: +models.baseRate.toFixed(3) }));
const e = vm.runInContext('Econ.model(Econ.defaults)', ctx); console.log('Econ:', JSON.stringify({ npv: Math.round(e.npv), payback: +e.payback.toFixed(2), roi: +e.roi.toFixed(2), bcr: +e.bcr.toFixed(2), ops: Math.round(e.opsBenefit), ret: Math.round(e.returnsBenefit), co2t: +e.co2SavedT.toFixed(1), rar: Math.round(e.revenueAtRisk) }));
const skip = res.filter(r => r.status === "skip").length;
console.log(`
${res.length - fail - skip} passed, ${skip} skipped (browser-only), ${fail} failed, of ${res.length}`);
process.exit(fail ? 1 : 0);
