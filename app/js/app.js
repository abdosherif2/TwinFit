/* =====================================================================
   TwinFit - app.js : UI controller.
   Customer side : Shop (online store + fitting room) and My Twin (profile,
                   twin built from photos).
   Staff side    : Store Twin, Business Case, Quality Lab, Course Map.
   ===================================================================== */
'use strict';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const fmt$ = v => (v < 0 ? '−$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-US');
const fmtK = v => (v < 0 ? '−$' : '$') + (Math.abs(v) >= 1e6 ? (Math.abs(v) / 1e6).toFixed(2) + 'M' : Math.round(Math.abs(v) / 1000) + 'k');
const pct = (v, d = 1) => (v * 100).toFixed(d) + ' %';
const byId = id => CATALOG.find(g => g.id === id);
/* Pieces cut for one fit (dresses, skirts) are shown only to that fit, unless the shopper asks for all styles (DEF-07). */
// a stale cached fit.js without forFit must not stop the whole store from drawing: then every piece is shown
const forTwin = g => (typeof Fit.forFit === 'function' ? Fit.forFit(g, state.profile.sex, state.allStyles) : true);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const LAYER_NAME = { top: 'Top', bottom: 'Trousers & skirts', dress: 'Dress', outer: 'Jackets & coats' };
const PLURAL = { top: 'tops', bottom: 'bottoms (trousers or skirts)', dress: 'dresses', outer: 'jackets' };
const SKINS = ['#f6d7bf', '#e8b996', '#d29b74', '#b07a52', '#8a5a3b', '#5e3b26'];
const HAIRS = ['#1f1a17', '#3b2a20', '#7a4a26', '#c99a5b', '#9a9a9a'];
const FIELDS = ['height', 'weight', 'chest', 'waist', 'hips', 'shoulder'];

const state = {
  models: null, weightModel: null,
  profile: null,
  twinBuilt: false,    // false = the store shows a sample twin
  fieldSrc: {},        // field -> 'photo' | 'estimated' | 'edited'
  outfit: [],          // pieces in the order they were put on: { id, sizeIdx, color }
  bag: [],
  heat: false,
  filter: 'all', sort: 'fit',
  pd: null             // product drawer state { id, sizeIdx, color, rec }
};

function toast(msg) {
  const t = $('#toast'); t.innerHTML = msg; t.classList.add('show');
  clearTimeout(toast._h); toast._h = setTimeout(() => t.classList.remove('show'), 3000);
}
function save() {
  try {
    localStorage.setItem('twinfit.profile', JSON.stringify(state.profile));
    localStorage.setItem('twinfit.meta', JSON.stringify({ built: state.twinBuilt, src: state.fieldSrc }));
    localStorage.setItem('twinfit.bag', JSON.stringify(state.bag));
  } catch (e) { /* storage may be blocked: the app still works in memory */ }
}
function load() {
  try {
    const p = JSON.parse(localStorage.getItem('twinfit.profile') || 'null');
    if (p && !Object.keys(Fit.validateProfile(p)).length) state.profile = p;
    const m = JSON.parse(localStorage.getItem('twinfit.meta') || 'null');
    if (m && state.profile) { state.twinBuilt = !!m.built; state.fieldSrc = m.src || {}; }
    state.bag = JSON.parse(localStorage.getItem('twinfit.bag') || '[]').filter(b => byId(b.id));
  } catch (e) { /* ignore */ }
  if (!state.profile) state.profile = { ...DEFAULT_PROFILE.male };
}

/* ---------------- fit helpers ---------------- */
const recFor = g => Fit.recommend(state.profile, g, state.models);
const scoreColor = s => s >= 85 ? '#1f9d63' : s >= 65 ? '#2f8fce' : s >= 45 ? '#b8620b' : '#e5484d';
const fitWord = s => s >= 85 ? 'Great fit' : s >= 65 ? 'Good fit' : s >= 45 ? 'So-so fit' : 'Poor fit';
const evalItem = (it, p = state.profile) => ({ g: byId(it.id), sizeIdx: it.sizeIdx, color: it.color, ev: Fit.evaluate(p, byId(it.id), it.sizeIdx) });
const layersOf = (list, p = state.profile) => Outfit.toLayers(list, byId, it => evalItem(it, p));
const single = (g, sizeIdx, color, ev) => ({ [g.layer]: { g, sizeIdx, color, ev } });
const isWorn = id => state.outfit.some(x => x.id === id);
function cropBox(g) {
  const G = Fit.geometry(state.profile);
  let a, b;
  if (g.layer === 'bottom') { a = G.Y(0.35); b = G.Y(1.0); }
  else if (g.layer === 'dress' || g.len === 'knee') { a = G.Y(0.128); b = G.Y(0.84); }
  else { a = G.Y(0.128); b = G.Y(0.6); }
  const h = b - a, w = h * 0.78;
  return `${160 - w / 2} ${a} ${w} ${h}`;
}
function clashText([a, b]) {
  const A = byId(a.id), B = byId(b.id);
  if (A.layer === B.layer) return `You are wearing two ${PLURAL[A.layer]}: <b>${A.name}</b> and <b>${B.name}</b>.`;
  const dress = A.layer === 'dress' ? A : B, other = dress === A ? B : A;
  return `A dress can’t be worn with ${other.layer === 'top' ? 'a top' : 'trousers or a skirt'}: <b>${dress.name}</b> and <b>${other.name}</b>.`;
}

/* ---------------- fitting room ---------------- */
function wear(id, sizeIdx, color) {
  const g = byId(id), rec = recFor(g).best;
  const item = { id, sizeIdx: sizeIdx ?? rec.sizeIdx, color: color || g.colors[0] };
  const before = Outfit.conflicts(state.outfit, byId).length;
  state.outfit = Outfit.add(state.outfit, item);
  const clashes = Outfit.conflicts(state.outfit, byId);
  renderStage(); renderCatalog();
  if (clashes.length > before) {
    const box = $('#clashAlert'); box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake');
    toast(`⚠ ${g.name} doesn’t go with what you’re wearing. Take one piece off.`);
  } else toast(`${g.name} · size ${SIZES[item.sizeIdx]} is on your twin`);
}
function takeOff(id) { state.outfit = Outfit.remove(state.outfit, id); renderStage(); renderCatalog(); if (state.pd) renderProduct(); }

/* ---------- 3D twin (WebGL) with the 2D drawing as fallback ---------- */
const T3 = { mod: null, failed: false, loading: null, viewers: new Map() };
function loadTwin3D() {
  if (T3.mod || T3.failed || T3.loading) return;
  if (location.protocol === 'file:') { T3.failed = true; return; } // modules need http: open with "Open TwinFit.bat"
  T3.loading = import(new URL('js/twin3d.mjs?v=27', document.baseURI).href)
    .then(m => { if (!m.supported()) throw new Error('WebGL is off'); T3.mod = m; renderStage(); if (state.pd) renderProduct(); updateBodyPreview(); })
    .catch(e => { T3.failed = true; console.warn('3D twin unavailable, showing 2D:', e.message); });
}
function viewBar(el, v) {
  const bar = document.createElement('div'); bar.className = 'view3d';
  bar.innerHTML = ['front', 'side', 'back'].map(k => `<button data-v="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join('') + '<button data-spin>360°</button>';
  bar.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.spin !== undefined) { const on = !b.classList.contains('on'); b.classList.toggle('on', on); v.spin(on); }
    else { bar.querySelector('[data-spin]').classList.remove('on'); v.spin(false); v.setView(b.dataset.v); }
  });
  const hint = document.createElement('div'); hint.className = 'hint3d'; hint.textContent = 'Drag to turn · scroll to zoom';
  el.append(bar, hint);
}
function showTwin(el, profile, layers, opts = {}) {
  if (T3.mod && !T3.failed) {
    try {
      let v = T3.viewers.get(el);
      if (!v) { el.innerHTML = ''; el.classList.add('is-3d'); v = T3.mod.createViewer(el); T3.viewers.set(el, v); viewBar(el, v); }
      v.update(profile, layers, opts);
      return;
    } catch (e) {
      console.warn('3D twin failed, showing 2D:', e);
      T3.failed = true; T3.viewers.forEach((v, k) => { v.dispose(); k.classList.remove('is-3d'); }); T3.viewers.clear();
    }
  }
  el.innerHTML = Fit.renderAvatar(profile, layers, opts);
}

function renderStage() {
  const p = state.profile;
  showTwin($('#avatarStage'), p, layersOf(state.outfit), { heatmap: state.heat });
  $('#stageWho').innerHTML = state.twinBuilt
    ? `Your twin · ${p.height} cm · chest ${p.chest} · waist ${p.waist} · hips ${p.hips}`
    : `Sample twin · <button class="link-btn" data-tab="twin">create yours</button> for a true fit`;
  $('#heatLegend').hidden = !state.heat;
  const clashes = Outfit.conflicts(state.outfit, byId);
  const inClash = new Set(clashes.flat().map(x => x.id));
  const box = $('#clashAlert');
  box.hidden = !clashes.length;
  if (clashes.length) {
    box.innerHTML = `<b class="t">⚠ These pieces don’t fit together</b>${clashes.map(c => `<p>${clashText(c)}</p>`).join('')}
      <p class="small">Take one off to continue:</p>
      <div class="clash-actions">${[...inClash].map(id => `<button class="ghost small" data-remove="${id}">Take off ${byId(id).name}</button>`).join('')}</div>`;
  }
  $('#outfitList').innerHTML = state.outfit.map(it => {
    const e = evalItem(it);
    return `<div class="outfit-item ${inClash.has(it.id) ? 'clash-item' : ''}"><span class="dot" style="background:${it.color}"></span>
      <span><b>${e.g.name}</b><br><span class="muted small">Size ${SIZES[it.sizeIdx]} · $${e.g.price}</span></span>
      <span class="score-pill" style="background:${scoreColor(e.ev.score)}">${fitWord(e.ev.score)}</span>
      <button class="x" data-remove="${it.id}" aria-label="Take off ${e.g.name}">×</button></div>`;
  }).join('') || '<p class="muted small empty">Tap <b>Try on</b> on any piece. Wear a top and trousers together, and add a jacket on top.</p>';
  const total = state.outfit.reduce((a, it) => a + byId(it.id).price, 0);
  const add = $('#addLook');
  add.disabled = !state.outfit.length || clashes.length > 0;
  add.textContent = state.outfit.length ? `Add look to bag · $${total}` : 'Add look to bag';
  renderWelcome();
}

function renderWelcome() {
  $('#welcome').innerHTML = state.twinBuilt
    ? `<div><b>Your twin is ready.</b> Every size below is picked for your body.</div><button class="ghost small" data-tab="twin">Edit my twin</button>`
    : `<div><b>See it on you before you buy.</b> Build your twin from a few photos. It takes about a minute.</div><button class="primary" data-tab="twin">Create my twin</button>`;
  $('#welcome').classList.toggle('ready', state.twinBuilt);
  $('#twinDot').hidden = state.twinBuilt;
}

function renderCatalog() {
  $('#allStylesRow').hidden = !CATALOG.some(g => g.for && g.for !== (state.profile.sex ? 'men' : 'women'));
  $$('#filterChips .chip').forEach(c => { c.hidden = c.dataset.f !== 'all' && !CATALOG.some(g => g.layer === c.dataset.f && forTwin(g)); });
  let items = CATALOG.filter(g => forTwin(g) && (state.filter === 'all' || g.layer === state.filter));
  if (!items.length) { state.filter = 'all'; $$('#filterChips .chip').forEach(x => x.classList.toggle('active', x.dataset.f === 'all')); items = CATALOG.filter(forTwin); }
  const recs = new Map(items.map(g => [g.id, recFor(g)]));
  if (state.sort === 'fit') items = Algo.heapSortDesc(items, g => recs.get(g.id).best.score * 10 - (recs.get(g.id).best.returnRisk || 0)); // heap sort
  else if (state.sort === 'priceAsc') items = Algo.insertionSort(items, g => g.price);                                                 // insertion sort
  else if (state.sort === 'priceDesc') items = Algo.insertionSort(items, g => g.price, true);
  else items = Algo.insertionSort(items, g => g.co2);
  $('#catalog').innerHTML = items.map(g => {
    const r = recs.get(g.id).best, worn = isWorn(g.id);
    const thumb = Fit.renderAvatar(state.profile, single(g, r.sizeIdx, g.colors[0], r), { viewBox: cropBox(g) });
    return `<article class="product ${worn ? 'worn' : ''}" data-id="${g.id}">
      <button class="thumb" data-try aria-label="Try on ${g.name}">${thumb}<span class="badge">Your size ${r.size}</span>${worn ? '<span class="on">✓ On your twin</span>' : ''}<span class="co2">${g.co2} kg CO₂e</span></button>
      <div class="info"><div class="name">${g.name}</div>
        <div class="meta"><span style="color:${scoreColor(r.score)}">${fitWord(r.score)}</span><b>$${g.price}</b></div>
        <div class="card-actions"><button class="${worn ? 'ghost' : 'primary'} small" data-try>${worn ? 'Take off' : 'Try on'}</button><button class="ghost small" data-details>Details</button></div>
      </div></article>`;
  }).join('');
}

/* ---------------- product details ---------------- */
function openProduct(id) {
  const g = byId(id), rec = recFor(g);
  const cur = state.outfit.find(it => it.id === id);
  state.pd = { id, sizeIdx: cur ? cur.sizeIdx : rec.best.sizeIdx, color: cur ? cur.color : g.colors[0], rec };
  $('#pdCat').textContent = `${LAYER_NAME[g.layer]} · stretch ${Math.round(g.stretch * 100)} %`;
  $('#pdName').textContent = g.name;
  $('#pdPrice').textContent = `$${g.price}`;
  renderProduct();
  // "Goes well with": BFS on the outfit graph (distance 1-2), other layers, top-4 by a max-heap
  const { dist } = Algo.bfs(Algo.adjacency(OUTFIT_EDGES), id);
  const cands = Object.keys(dist).filter(k => k !== id && forTwin(byId(k)) && byId(k).layer !== g.layer && !Outfit.clash(g, byId(k)))
    .map(k => ({ g: byId(k), d: dist[k], r: recFor(byId(k)).best }));
  const top = Algo.topK(cands, 4, c => (3 - c.d) * 1000 + c.r.score);
  $('#pdLook').innerHTML = top.map(c => `<button class="mini" data-look="${c.g.id}">${Fit.renderAvatar(state.profile, single(c.g, c.r.sizeIdx, c.g.colors[0], c.r), { viewBox: cropBox(c.g) })}<div>${c.g.name}</div><div class="muted">size ${c.r.size} · $${c.g.price}</div></button>`).join('') || '<p class="muted small">No pairings.</p>';
  $('#productDrawer').classList.add('open');
  $('#productDrawer').setAttribute('aria-hidden', 'false');
}
function renderProduct() {
  const { id, sizeIdx, color, rec } = state.pd;
  const g = byId(id), ev = rec.all[sizeIdx];
  // preview: the piece with what you already wear; pieces it would clash with are left out and named
  const clashWith = state.outfit.filter(x => x.id !== id && Outfit.clash(g, byId(x.id)));
  const preview = Outfit.add(state.outfit.filter(x => !clashWith.includes(x)), { id, sizeIdx, color });
  showTwin($('#pdPreview'), state.profile, layersOf(preview), { heatmap: true });
  $('#pdColors').innerHTML = g.colors.map(c => `<button class="swatch ${c === color ? 'active' : ''}" style="background:${c}" data-color="${c}" aria-label="Colour ${c}"></button>`).join('');
  $('#pdSizes').innerHTML = rec.all.map((e, i) => `<button class="size ${i === sizeIdx ? 'active' : ''} ${i === rec.best.sizeIdx ? 'rec' : ''}" data-size="${i}"><b>${e.size}</b><small>${i === rec.best.sizeIdx ? 'your size' : fitWord(e.score).replace(' fit', '')}</small></button>`).join('');
  const rows = ev.regions.map(r => {
    const lo = -10, hi = 30, X = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo) * 100));
    return `<div class="fit-row"><span>${r.region}</span>
      <div class="bar" title="${r.ease} cm of room, ideal ${r.lo} to ${r.hi} cm"><div class="ideal" style="left:${X(r.lo)}%;width:${X(r.hi) - X(r.lo)}%"></div><div class="mark" style="left:calc(${X(r.ease)}% - 2px);background:${r.color}"></div></div>
      <span class="lab" style="color:${r.color}">${r.label}</span></div>`;
  }).join('');
  const risk = ev.returnRisk;
  $('#pdFit').innerHTML = `${rows}
    <div class="risk"><span>Fit <b style="color:${scoreColor(ev.score)}">${fitWord(ev.score)} (${ev.score}/100)</b></span>
    <span>Chance you’d send it back <b style="color:${risk > 0.45 ? '#e5484d' : risk > 0.3 ? '#b8620b' : '#1f9d63'}">${pct(risk, 0)}</b></span>
    <span>CO₂e <b>${g.co2} kg</b></span></div>
    ${ev.lengthNote ? `<p class="muted small" style="margin:6px 0 0">${ev.lengthNote}</p>` : ''}
    ${clashWith.length ? `<p class="clash-note">⚠ Can’t be worn with ${clashWith.map(x => `<b>${byId(x.id).name}</b>`).join(' and ')}. The preview leaves ${clashWith.length > 1 ? 'them' : 'it'} out; take ${clashWith.length > 1 ? 'them' : 'it'} off in the fitting room.</p>` : ''}`;
  const worn = state.outfit.find(x => x.id === id);
  $('#pdTry').textContent = worn && worn.sizeIdx === sizeIdx && worn.color === color ? 'Take off' : worn ? 'Update on my twin' : 'Try on my twin';
}

/* ---------------- MY TWIN: form ---------------- */
const field = k => $('#bodyForm').elements[k];
function setSrc(k, src) {
  if (src) state.fieldSrc[k] = src; else delete state.fieldSrc[k];
  const inp = field(k), lab = inp.closest('label');
  inp.classList.toggle('auto', src === 'photo' || src === 'estimated');
  inp.classList.toggle('check', src === 'check');
  inp.classList.toggle('edited', src === 'edited');
  lab.querySelector('.src').textContent = src === 'photo' ? 'from your photos' : src === 'estimated' ? 'estimated' : src === 'edited' ? 'changed by you' : src === 'check' ? 'typical value, please check' : '';
  lab.querySelector('.src').className = 'src ' + (src || '');
}
function fillForm() {
  const p = state.profile;
  for (const k of FIELDS) { field(k).value = state.twinBuilt || !['height', 'weight'].includes(k) ? p[k] : ''; setSrc(k, state.fieldSrc[k]); }
  $$('input[name=sex]').forEach(r => { r.checked = Number(r.value) === p.sex; });
  renderSwatches(); updateBodyPreview(); updateBuildBtn();
}
const LOOK_LABEL = { short: 'Short', long: 'Long', curly: 'Curly', bun: 'Bun', buzz: 'Buzz cut', bald: 'Bald', none: 'None', stubble: 'Stubble', full: 'Full' };
function lookOf(p) { return { hair: p.sex === 0 ? 'long' : 'short', beard: 'none', glasses: false, ...(p.look || {}) }; }
function renderLook() {
  const L = lookOf(state.profile), chip = (k, v, on) => `<button type="button" class="look-chip ${on ? 'active' : ''}" data-look-${k}="${v}">${LOOK_LABEL[v]}</button>`;
  $('#hairStyleSel').innerHTML = Avatar.HAIR_STYLES.map(v => chip('hair', v, L.hair === v)).join('');
  $('#beardSel').innerHTML = ['none', 'stubble', 'full'].map(v => chip('beard', v, L.beard === v)).join('');
  $('#glassesTog').checked = !!L.glasses;
  const photo = !!(state.profile.face && state.profile.face.src);
  $('#faceLookRow').classList.toggle('disabled', photo);
  $('#faceLookRow').title = photo ? 'Your beard and glasses come from your photo' : '';
}
function setLook(k, v) {
  state.profile.look = { ...lookOf(state.profile), [k]: v };
  save(); renderLook(); updateBodyPreview(); renderStage(); renderCatalog(); renderBag();
}
function renderSwatches() {
  renderLook();
  const own = state.profile.skin && !SKINS.includes(state.profile.skin) ? [state.profile.skin] : [];
  $('#skinSw').innerHTML = [...own, ...SKINS].map(c => `<button type="button" class="swatch ${c === state.profile.skin ? 'active' : ''}" data-skin="${c}" style="background:${c}" aria-label="Skin tone ${c}"></button>`).join('');
  $('#hairSw').innerHTML = HAIRS.map(c => `<button type="button" class="swatch ${c === state.profile.hair ? 'active' : ''}" data-hair="${c}" style="background:${c}" aria-label="Hair colour ${c}"></button>`).join('');
}
function readForm() {
  const p = { ...state.profile };
  for (const k of FIELDS) p[k] = field(k).value === '' ? '' : Number(field(k).value);
  p.sex = Number($('input[name=sex]:checked').value);
  return p;
}
function showErrors(errs) {
  for (const k of FIELDS) {
    field(k).classList.toggle('invalid', !!errs[k]);
    field(k).closest('label').querySelector('.err').textContent = errs[k] || '';
  }
}
function updateBodyPreview() {
  const p = readForm();
  const view = { ...state.profile, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '')) };
  if (Object.keys(Fit.validateProfile(view)).length) return;
  showTwin($('#bodyPreview'), view, layersOf(state.outfit, view), {});
  $('#faceRow').hidden = !(state.profile.face && state.profile.face.src);
  const tee = Fit.recommend(view, byId('G01'), state.models).best, jeans = Fit.recommend(view, byId('G09'), state.models).best, dress = Fit.recommend(view, byId('G12'), state.models).best;
  $('#twinFacts').innerHTML = `<div><b>${tee.size}</b>T-shirts</div><div><b>${jeans.size}</b>jeans</div><div><b>${dress.size}</b>dresses</div>`;
}
function renderRegTable() {
  const M = state.models.regMetrics;
  $('#regTable').innerHTML = `<tr><th>Measurement</th><th class="num">MAE</th><th class="num">RMSE</th><th class="num">R²</th></tr>` +
    Object.entries(M).map(([k, m]) => `<tr><td>${k}</td><td class="num">${m.MAE.toFixed(2)} cm</td><td class="num">${m.RMSE.toFixed(2)} cm</td><td class="num">${m.R2.toFixed(3)}</td></tr>`).join('');
  $('#weightRmse').textContent = `typical error ±${state.weightModel.metrics.RMSE.toFixed(1)} kg (RMSE on a hold-out set)`;
}

/* ---------------- MY TWIN: photos ---------------- */
const shots = { front: null, side: null, back: null, face: null };
const VIEW_ICON = {
  front: '<svg viewBox="0 0 40 80" aria-hidden="true"><circle cx="20" cy="9" r="6"/><path d="M12 18h16l3 26h-4l-1 30h-5l-1-22-1 22h-5l-1-30H9z"/><path d="M12 19 4 40M28 19l8 21" stroke-width="3.5" stroke-linecap="round"/></svg>',
  side: '<svg viewBox="0 0 40 80" aria-hidden="true"><circle cx="20" cy="9" r="6"/><path d="M15 18h10l2 26h-2l-1 30h-7l-1-30h-2z"/><path d="M20 20l2 22" stroke-width="3.5" stroke-linecap="round"/></svg>',
  face: '<svg viewBox="0 0 40 80" aria-hidden="true"><ellipse cx="20" cy="36" rx="12" ry="15"/><circle cx="15.5" cy="34" r="1.6" fill="#fff"/><circle cx="24.5" cy="34" r="1.6" fill="#fff"/><path d="M15 43q5 4 10 0" stroke="#fff" stroke-width="1.6" fill="none"/></svg>',
  back: '<svg viewBox="0 0 40 80" aria-hidden="true"><circle cx="20" cy="9" r="6.4"/><path d="M12 18h16l3 26h-4l-1 30h-5l-1-22-1 22h-5l-1-30H9z"/><path d="M12 19 4 40M28 19l8 21" stroke-width="3.5" stroke-linecap="round"/></svg>'
};
function renderShots() {
  for (const el of $$('.shot')) {
    const v = el.dataset.view, s = shots[v], need = el.querySelector('.need').outerHTML, title = el.querySelector('b').outerHTML;
    el.classList.toggle('has', !!s);
    el.innerHTML = `${title}${need}<div class="shot-img">${s ? (s.canvas ? '' : `<img src="${s.src}" alt="${v} photo">`) : `<div class="pose">${VIEW_ICON[v]}</div>`}</div>
      ${s && s.status ? `<span class="shot-status ${s.ok ? 'ok' : 'bad'}">${s.status}</span>` : ''}
      <div class="shot-actions">${s ? `<button type="button" class="ghost small" data-clear="${v}">Remove</button>` : `<label class="ghost small btn">Upload<input type="file" accept="image/*" data-file="${v}" hidden></label><button type="button" class="ghost small" data-cam="${v}">Camera</button>`}</div>`;
    if (s && s.canvas) el.querySelector('.shot-img').appendChild(s.canvas);
  }
  updateBuildBtn();
}
function setShot(view, src) { shots[view] = { src }; $('#scanError').hidden = true; renderShots(); }
function updateBuildBtn() {
  const h = Number(field('height').value);
  const ok = shots.front && h >= INPUT_RANGES.height[0] && h <= INPUT_RANGES.height[1];
  $('#buildBtn').disabled = !ok;
  $('#buildBtn').title = ok ? '' : !shots.front ? 'Add a front photo first' : 'Enter your height first';
}
const cam = { view: null, stream: null };
async function openCam(view) {
  cam.view = view; $('#camTitle').textContent = `${view[0].toUpperCase() + view.slice(1)} photo`;
  try {
    cam.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
    const v = $('#camVideo'); v.srcObject = cam.stream; await v.play();
    $('#camModal').classList.add('open');
  } catch (e) { toast('Camera not available here. Upload a photo instead.'); }
}
function stopCam() { if (cam.stream) cam.stream.getTracks().forEach(t => t.stop()); cam.stream = null; $('#camModal').classList.remove('open'); }

/* Sample photos: painted silhouettes of a sample shopper (168 cm). */
const SAMPLE = { sex: 0, height: 168, chest: 92, waist: 74, hips: 101, shoulder: 39, skin: '#d29b74', hair: '#1f1a17' };
function useSamples() {
  const p = { ...SAMPLE, sex: Number($('input[name=sex]:checked').value) };
  if (p.sex) Object.assign(p, { height: 180, chest: 101, waist: 86, hips: 100, shoulder: 46, skin: '#b07a52' });
  for (const v of ['front', 'side', 'back']) {
    const m = BodyScan.synthMask(p, v === 'side' ? 'side' : 'front');
    shots[v] = { src: BodyScan.toDataURL(BodyScan.paint(m, v === 'back' ? { ...p, skin: p.hair } : p, 12, v.length), m.w, m.h) };
  }
  field('height').value = p.height; field('weight').value = '';
  setSrc('height', null); setSrc('weight', null);
  renderShots();
  toast(`Sample photos added (the sample person is ${p.height} cm tall). Now press <b>Build my twin</b>.`);
}

async function buildTwin() {
  const p = readForm(), err = $('#scanError');
  err.hidden = true;
  const hErr = Fit.validateProfile({ ...state.profile, height: p.height }).height;
  if (hErr) { showErrors({ height: hErr }); return; }
  const steps = $$('#scanSteps li'); $('#scanSteps').hidden = false; steps.forEach(li => li.className = '');
  $('#buildBtn').disabled = true; $('#twinNotice').hidden = true;
  const views = {}, notes = []; let front = null, frontLm = null, useMp = true, mpUsed = 0, mpWhy = '', faceFrom = '', faceNote = '';
  try {
    steps[0].className = 'doing'; await sleep(150);
    for (const v of ['front', 'side', 'back']) {
      const s = shots[v]; if (!s) continue;
      const img = await BodyScan.imageData(s.src);
      // 1st choice: MediaPipe person mask + body landmarks; fallback: colour outline
      let det = null;
      if (useMp) {
        try { det = await BodyScan.detect(img); if (!det) mpWhy = mpWhy || `MediaPipe found no person in the ${v} photo`; }
        catch (e) { useMp = false; mpWhy = BodyScan.mp.error || e.message; }
      }
      let mask, prof, problem, landmarks = null;
      if (det) {
        const a = BodyScan.anchorsFrom(det.landmarks, img.w, img.h, v);
        mask = det.mask; landmarks = det.landmarks; prof = BodyScan.profileOf(mask, a);
        problem = a.issue || BodyScan.check(prof, v);
        if (!problem && a.turned) notes.push(`In the ${v} photo your body is turned to one side, so your shoulders and waist may read too narrow or too wide; face the camera straight on for exact numbers.`);
        if (!problem && (a.armsClose || prof.armsCut > 4)) notes.push(`In the ${v} photo your arms are close to your body; hold them a little away for a more exact chest and waist.`);
        if (!problem) mpUsed++;
      } else {
        mask = BodyScan.segment(img.rgba, img.w, img.h); prof = BodyScan.profileOf(mask);
        problem = BodyScan.check(prof, v);
      }
      s.canvas = document.createElement('canvas');
      if (prof) BodyScan.drawAnalysis(s.canvas, img, mask, prof, landmarks); else s.canvas = null;
      s.ok = !problem; s.status = problem ? 'Not used' : det ? 'Body found ✓ (MediaPipe)' : 'Outline found ✓';
      if (problem && v === 'front') throw new Error(problem);
      if (problem) { notes.push(problem); continue; }
      views[v] = prof; if (v === 'front') { front = { img, mask, prof }; frontLm = landmarks; }
    }
    renderShots();
    steps[0].className = 'done'; steps[1].className = 'doing'; await sleep(350);
    const raw = BodyScan.measure(views, p.height, p.sex);
    // DEF-04: numbers far from typical for this height and sex (open or loose clothes, a hand in a pocket) are reset
    const plaus = BodyScan.plausible(raw, { height: p.height, sex: p.sex, weight: p.weight === '' ? null : p.weight });
    const m = { ...raw, ...plaus.values };
    const col = BodyScan.colours(front.img.rgba, front.mask, front.prof, SKINS, HAIRS);
    steps[1].className = 'done'; steps[2].className = 'doing'; await sleep(300);
    const next = { ...state.profile, sex: p.sex, height: p.height };
    const clamped = [];
    for (const k of ['chest', 'waist', 'hips', 'shoulder']) {
      const [lo, hi] = INPUT_RANGES[k], v = Math.min(hi, Math.max(lo, m[k]));
      if (v !== m[k]) clamped.push(k);
      next[k] = v; field(k).value = v; setSrc(k, plaus.fixed.some(f => f.k === k) ? 'check' : 'photo');
    }
    if (p.weight === '') { next.weight = state.weightModel.predict(next); field('weight').value = next.weight; setSrc('weight', 'estimated'); }
    else { next.weight = p.weight; setSrc('weight', null); }
    if (col.skin) next.skin = col.skin;
    if (col.hair) next.hair = col.hair;
    // the twin's face: from the close-up if there is one, else from the head in the front photo
    next.face = null;
    if (useMp) try {
      // where to look for the face, best first: the close-up, then the head in the front photo (DEF-08: a close-up
      // with no face found used to end the search, even when the face was clear in the front photo)
      const tries = [];
      const headOf = async src => { // a square crop around the head, found with the body landmarks
        const big = await BodyScan.imageData(src, 2400);
        const lm = src === shots.front.src ? frontLm : (await BodyScan.detect(big).catch(() => null) || {}).landmarks;
        if (!lm) return { fimg: big, scale: 1 };
        const n = lm[0], e1 = lm[7], e2 = lm[8];
        const size = Math.max(Math.hypot((e1.x - e2.x) * big.w, (e1.y - e2.y) * big.h) * 3.2, big.h * 0.05);
        const fimg = BodyScan.cropImage(big, n.x * big.w, n.y * big.h, size); return { fimg, scale: size / fimg.w };
      };
      if (shots.face) {
        tries.push({ from: 'your close-up', get: async () => ({ fimg: await BodyScan.imageData(shots.face.src, 1024), scale: 1 }) });
        tries.push({ from: 'your close-up', get: () => headOf(shots.face.src) }); // a full-length picture put in the face slot
      }
      tries.push({ from: 'your front photo', get: () => headOf(shots.front.src) });
      let f = null, realPx = 0, from = '', small = false, closeFound = false;
      for (const t of tries) {
        const { fimg, scale } = await t.get();
        const r = await BodyScan.readFace(fimg);
        if (!r) continue;
        if (t.from === 'your close-up') closeFound = true;
        if (r.sizePx * scale < 48) { small = true; continue; }
        f = r; realPx = r.sizePx * scale; from = t.from; break;
      }
      if (shots.face) Object.assign(shots.face, { ok: closeFound, status: closeFound ? 'Face found ✓' : f ? 'Face taken from the front photo' : 'No face found', canvas: closeFound && f ? f.preview : null });
      if (f) {
        next.face = f.face; if (f.skin) next.skin = f.skin; faceFrom = from;
        next.look = { ...lookOf(next), beard: f.beard, glasses: f.glasses }; // read from the face, the shopper can change them
      } else if (small) faceNote = 'Your face is small in the front photo, so your twin keeps a plain face. Add a face close-up to give it your face.';
      else faceNote = shots.face ? 'No face was found in the close-up or the front photo: face the camera in good light.' : 'Add a face close-up to give your twin your face.';
      void realPx;
      renderShots();
    } catch (e) { faceNote = ''; }
    state.profile = next; state.twinBuilt = true; save();
    steps[2].className = 'done';
    renderSwatches(); updateBodyPreview(); renderStage(); renderCatalog(); renderBag();
    $('#noticeText').innerHTML = `We measured <b>4 numbers</b> from your ${views.side ? 'photos' : 'front photo'}${state.fieldSrc.weight === 'estimated' ? ' and estimated your weight' : ''}. They are <mark>highlighted in yellow</mark>. Do you want to change any of them?` +
      (views.side ? '' : ' <span class="small">Tip: add a side photo for more exact chest, waist and hip numbers.</span>') +
      (clamped.length ? ` <span class="small">Check ${clamped.join(', ')}: the photo reading was outside the normal range.</span>` : '') +
      (plaus.unreliable ? `<br><b>Please check all four numbers.</b> <span class="small">The photo read ${plaus.fixed.map(f => `${f.k} ${f.from}`).join(', ')} cm, which do not fit together for a body of your height, so we put in typical numbers for your height instead. Loose or open clothes, hands in pockets or a busy background cause this; a tape measure, or a new photo in fitted clothes against a plain wall, gives your real numbers.</span>`
        : plaus.fixed.length ? `<br><b>Please check ${plaus.fixed.map(f => f.k).join(', ')}.</b> <span class="small">The photo read ${plaus.fixed.map(f => `${f.k} ${f.from} cm`).join(', ')}, which does not fit with your other numbers, so we put in ${plaus.fixed.map(f => `${f.to} cm`).join(', ')}. Loose or open clothes, hands in pockets or a busy background cause this.</span>` : '') +
      (notes.length ? ` <span class="small">${notes.join(' ')}</span>` : '') +
      (faceFrom ? `<br>Your twin now has <b>your face</b>, read from ${faceFrom} (478 face points).` : faceNote ? `<br><span class="small">${faceNote}</span>` : '') +
      `<br><span class="small muted">${mpUsed ? `Read with MediaPipe body landmarks (${mpUsed} photo${mpUsed > 1 ? 's' : ''}), on this device.` : `Read with the basic outline method${mpWhy ? ` (${mpWhy})` : ''}.`}</span>`;
    $('#twinNotice').hidden = false;
    $('#twinNotice').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (e) {
    steps.forEach(li => { if (li.className === 'doing') li.className = 'fail'; });
    renderShots();
    err.textContent = (e && e.message) || 'Something went wrong reading the photo. Try another photo.';
    err.hidden = false;
  } finally { updateBuildBtn(); }
}

/* ---------------- STORE TWIN ---------------- */
const ops = {
  world: new StoreWorld(1, { t: 222 }), twin: new StoreTwin(), rng: makeRng(77),
  hist: { truth: [], twin: [], p95: [], err: [], fc: {}, t: [] }, running: true, speed: 3,
  incidents: [], released: new Set(), drill: null, timer: null, ordersHourAvg: [], catches: { faulty: 0, caught: 0 }
};
const N_HIST = 144;
function opsTick() {
  const tr = ops.world.step();
  const fc = ops.twin.ingest(sensorRead(ops.rng, tr), tr);
  const H = ops.hist;
  H.truth.push(tr.visitors); H.twin.push(ops.twin.level); H.p95.push(tr.p95); H.err.push(tr.err * 100); H.t.push(tr.t);
  H.fc[tr.t + ops.twin.h] = fc;
  for (const k of ['truth', 'twin', 'p95', 'err', 't']) if (H[k].length > N_HIST) H[k].shift();
  ops.ordersHourAvg.push(tr.orders * 60); if (ops.ordersHourAvg.length > 288) ops.ordersHourAvg.shift();
  ops.last = tr;
  // production incident monitor for releases deployed without the twin
  for (const inc of ops.incidents.filter(i => !i.closed)) {
    const bad = tr.err > 0.01 || tr.p95 > 800;
    inc.age++;
    if (bad && !inc.detectedAt) { inc.bad++; if (inc.bad >= 3) { inc.detectedAt = tr.t; toast(`Incident: ${inc.rel.version} is hurting checkout — rolling back`); } }
    if (inc.detectedAt && tr.t - inc.detectedAt >= 21) {
      ops.world.applyRelease(inc.rel.effect, -1); ops.released.delete(inc.rel.version); renderReleaseSel();
      closeIncident(inc, `Rolled back after ${((tr.t - inc.startT) * 5 / 60).toFixed(1)} h`, 'fail');
    } else if (!inc.detectedAt && inc.age >= 72) closeIncident(inc, 'Stable in production', 'pass');
  }
  if (ops.drill) {
    const d = ops.drill; d.ticks++;
    if (tr.err < 0.05) d.ok++;
    if (!ops.world.fault && d.ticks > 3) {
      const lost = ops.world.totals.lostOrders - d.lost0;
      $('#chaosResult').innerHTML = `<div class="gate"><span>Checkout availability during drill</span><b>${pct(d.ok / d.ticks, 0)}</b></div><div class="gate"><span>Orders lost</span><b>${Math.round(lost)}</b></div><div class="gate"><span>Revenue lost</span><b>${fmt$(lost * TWIN_CONST.AOV)}</b></div><p class="muted small">${d.res ? 'Failover kept the critical service (checkout) running.' : 'No failover: checkout was down until manual repair. Try again with resilience on.'}</p>`;
      logChange('—', 'Chaos drill: gateway A outage', d.res ? 'Resilience ON' : 'Resilience OFF', '—', d.res ? '<span class="tag pass">Survived</span>' : '<span class="tag fail">Outage</span>', lost);
      ops.drill = null;
    }
  }
}
function closeIncident(inc, text, kind) {
  inc.closed = true;
  const lost = ops.world.totals.lostOrders - inc.lost0 - inc.age * inc.baseLostPerTick;
  inc.row.querySelector('.outcome').innerHTML = `<span class="tag ${kind}">${text}</span>`;
  inc.row.querySelector('.lost').textContent = Math.max(0, Math.round(lost));
}
function clockLabel(t) {
  const day = Math.floor(t / 288) + 1, m = (t % 288) * 5;
  return `Day ${day} · ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
function renderOps() {
  const H = ops.hist, tr = ops.last; if (!tr) return;
  const w = ops.world, cap = w.servers * TWIN_CONST.capPerServer;
  const n = H.truth.length, h = ops.twin.h;
  const fcSeries = []; for (let i = 0; i < n + h; i++) fcSeries.push(H.fc[H.t[0] + i] ?? null);
  const xl = [[0, clockLabel(H.t[0]).split('· ')[1]], [n - 1, 'now'], [n + h - 1, '+75 min']];
  Charts.line($('#chartTraffic'), [
    { data: H.truth, color: '#1b1d22', width: 2, fill: 'rgba(27,29,34,.05)' },
    { data: H.twin, color: '#c2553a', width: 2 },
    { data: fcSeries, color: '#1f6f6b', width: 2, dash: [5, 4] }
  ], { min: 0, hlines: [{ y: cap, color: '#e5484d' }], xLabels: xl });
  Charts.line($('#chartHealth'), [
    { data: H.p95, color: '#2f8fce', width: 2, fill: 'rgba(47,143,206,.08)' },
    { data: H.err.map(v => v * 10), color: '#e5484d', width: 2 } // H.err is already in % (fix DEF-03)
  ], { min: 0, hlines: [{ y: 800, color: '#b8913f' }], xLabels: [[0, ''], [n - 1, 'now']] });
  $('#clock').textContent = clockLabel(tr.t);
  const T = w.totals, avail = T.ticks ? T.okTicks / T.ticks : 1;
  const sync = ops.twin.syncError, fe = ops.twin.forecastError;
  $('#kpis').innerHTML = [
    ['Visitors / min', Math.round(tr.visitors), `utilisation ${pct(tr.util, 0)}`, tr.util > 0.9 ? 'bad' : tr.util > 0.75 ? 'warn' : ''],
    ['Orders / hour', Math.round(tr.orders * 60), `conversion ${pct(tr.conv, 2)}`, ''],
    ['p95 latency', Math.round(tr.p95) + ' ms', 'gate 800 ms', tr.p95 > 800 ? 'bad' : ''],
    ['Checkout errors', pct(tr.err, 2), 'gate 1 %', tr.err > 0.01 ? 'bad' : 'good'],
    ['Twin sync error', pct(sync), 'target < 10 %', sync < 0.1 ? 'good' : 'bad'],
    ['Forecast error', pct(fe), '75 min ahead', fe < 0.15 ? 'good' : 'warn'],
    ['Revenue', fmtK(T.revenue), `lost ${fmtK(T.lostRevenue)}`, ''],
    ['Availability', pct(avail), `${w.servers} servers · ${w.rState}`, avail < 0.98 ? 'warn' : 'good']
  ].map(([a, b, c, k]) => `<div class="kpi ${k}"><span>${a}</span><b>${b}</b><small>${c}</small></div>`).join('');
  // early warning from the twin's forecast
  const fUtil = ops.twin.forecast() / cap;
  const ew = $('#earlyWarning');
  if (fUtil > 0.85) {
    ew.hidden = false; ew.className = 'alert' + (fUtil > 1 ? ' crit' : '');
    ew.textContent = `Twin early warning: traffic forecast for +75 min is ${Math.round(ops.twin.forecast())} visitors/min = ${pct(fUtil, 0)} of capacity. Test a scaling plan on the twin (panel 1) before customers feel it.`;
  } else ew.hidden = true;
  $$('#rStates span').forEach(s => { s.classList.toggle('on', s.dataset.s === w.rState); s.classList.toggle('bad', (w.rState === 'Outage' || w.rState === 'Manual repair') && s.dataset.s === 'Normal'); });
  if (w.rState === 'Outage' || w.rState === 'Manual repair') $('#rStates span[data-s=Normal]').textContent = w.rState; else $('#rStates span[data-s=Normal]').textContent = 'Normal';
}
function opsLoop() {
  clearInterval(ops.timer);
  ops.timer = setInterval(() => {
    if (!ops.running) return;
    for (let i = 0; i < ops.speed; i++) opsTick();
    if ($('#tab-ops').classList.contains('active')) renderOps();
  }, 300);
}
function logChange(version, title, route, gate, outcome, lost) {
  const tr = document.createElement('tr');
  tr.innerHTML = `<td>${clockLabel(ops.world.t)}</td><td>${version}</td><td>${title}</td><td>${route}</td><td>${gate}</td><td class="outcome">${outcome}</td><td class="lost num">${lost == null ? '…' : Math.round(lost)}</td>`;
  $('#changeLog tbody').prepend(tr);
  return tr;
}
function gateHtml(label, r) {
  return `<p style="margin:8px 0 2px"><b>${label}</b> ${r.pass ? '<span class="tag pass">PASS</span>' : '<span class="tag fail">FAIL</span>'}</p>` +
    r.checks.map(c => `<div class="gate"><span>${c.pass ? '✓' : '✗'} ${c.name}</span><b style="color:${c.pass ? '#1f9d63' : '#e5484d'}">${c.value}</b></div>`).join('');
}
function renderReleaseSel() {
  $('#releaseSel').innerHTML = RELEASES.map(r => `<option value="${r.version}" ${ops.released.has(r.version) ? 'disabled' : ''}>${r.version} — ${r.title}${ops.released.has(r.version) ? ' (live)' : ''}</option>`).join('');
  const first = RELEASES.find(r => !ops.released.has(r.version)); if (first) $('#releaseSel').value = first.version;
}

/* ---------------- BUSINESS CASE ---------------- */
const BIZ_FIELDS = [
  ['Operations twin', null],
  ['ordersPerHour', 'Orders per hour (normal)', 100, 1500, 10, v => Math.round(v)],
  ['aov', 'Average order value', 20, 200, 1, v => '$' + v],
  ['margin', 'Gross margin', 0.1, 0.7, 0.01, v => pct(v, 0)],
  ['releasesPerYear', 'Releases per year', 4, 200, 1, v => v],
  ['changeFailRate', 'Change failure rate', 0.02, 0.4, 0.01, v => pct(v, 0)],
  ['twinCatchRate', 'Twin catch rate', 0, 1, 0.01, v => pct(v, 0)],
  ['mttrHours', 'Time to restore (h)', 0.25, 12, 0.25, v => v + ' h'],
  ['abandonUplift', 'Extra cart abandonment (24 h)', 0, 0.1, 0.005, v => pct(v, 1)],
  ['Customer body twin', null],
  ['tryOnAdoption', 'Shoppers using try-on', 0, 0.6, 0.01, v => pct(v, 0)],
  ['returnRate', 'Return rate', 0.05, 0.5, 0.01, v => pct(v, 0)],
  ['returnReduction', 'Returns avoided (relative)', 0, 0.5, 0.01, v => pct(v, 0)],
  ['costPerReturn', 'Cost per return', 2, 40, 0.5, v => '$' + v],
  ['Investment', null],
  ['buildCost', 'Build cost (both twins)', 20000, 500000, 5000, v => fmtK(v)],
  ['runCostPerYear', 'Run + sync cost / year', 5000, 200000, 1000, v => fmtK(v)],
  ['discountRate', 'Discount rate', 0.02, 0.25, 0.01, v => pct(v, 0)],
  ['carbonPrice', 'Carbon price ($/t CO₂)', 0, 200, 5, v => '$' + v]
];
let biz = { ...Econ.defaults };
function renderBizInputs() {
  $('#bizInputs').innerHTML = BIZ_FIELDS.map(f => f[1] === null ? `<h4>${f[0]}</h4>` :
    `<label>${f[1]}<output id="o_${f[0]}">${f[5](biz[f[0]])}</output><input type="range" data-biz="${f[0]}" min="${f[2]}" max="${f[3]}" step="${f[4]}" value="${biz[f[0]]}"></label>`).join('');
}
const BIZ_LABEL = Object.fromEntries(BIZ_FIELDS.filter(f => f[1]).map(f => [f[0], f[1]]));
function renderBiz() {
  const m = Econ.model(biz), be = Econ.breakEvenCatchRate(biz);
  const sync = ops.twin.syncError;
  $('#bizKpis').innerHTML = [
    ['NPV (3 yr)', fmtK(m.npv), `at ${pct(biz.discountRate, 0)} discount`, m.npv >= 0 ? 'good' : 'bad'],
    ['Payback', isFinite(m.payback) ? m.payback.toFixed(1) + ' yr' : 'never', 'from go-live', m.payback <= 1.5 ? 'good' : 'warn'],
    ['ROI (3 yr)', pct(m.roi, 0), 'net gain / total cost', m.roi > 0 ? 'good' : 'bad'],
    ['Benefit-cost ratio', m.bcr.toFixed(2), 'PV benefit / PV cost', m.bcr >= 1 ? 'good' : 'bad'],
    ['Revenue at risk / yr', fmtK(m.revenueAtRisk), 'without the twin', ''],
    ['Break-even catch rate', be == null ? 'never' : pct(be, 0), 'ops twin judged alone', be == null || be > biz.twinCatchRate ? 'warn' : 'good'],
    ['Twin sync error', pct(sync), 'live, from Store Twin', sync < 0.1 ? 'good' : 'warn']
  ].map(([a, b, c, k]) => `<div class="kpi ${k}"><span>${a}</span><b>${b}</b><small>${c}</small></div>`).join('');
  let cum = 0;
  const disc = m.flows.map((f, t) => (cum += f / Math.pow(1 + biz.discountRate, t)));
  Charts.bars($('#chartCash'), disc, disc.map((_, i) => 'Year ' + i), { fmt: fmtK });
  const sens = Econ.sensitivity(biz);
  const lo = Math.min(...sens.map(s => Math.min(s.lo, s.hi))), hi = Math.max(...sens.map(s => Math.max(s.lo, s.hi)));
  const X = v => (v - lo) / (hi - lo || 1) * 100;
  $('#tornado').innerHTML = sens.map(s => {
    const a = Math.min(s.lo, s.hi), b = Math.max(s.lo, s.hi);
    return `<div class="tor-row"><span>${BIZ_LABEL[s.key] || s.key}</span><div class="tor-bar">
      <div class="seg" style="left:${X(a)}%;width:${X(s.base) - X(a)}%;background:#c2553a"></div>
      <div class="seg" style="left:${X(s.base)}%;width:${X(b) - X(s.base)}%;background:#1f6f6b"></div>
      <div class="mid" style="left:${X(s.base)}%"></div></div></div>`;
  }).join('') + `<p class="muted small">Range ${fmtK(lo)} … ${fmtK(hi)}. Red = driver −30 % side of base NPV; teal = +30 % side (cost drivers invert).</p>`;
  const parts = [['Failed changes avoided', m.opsBenefit, '#1f6f6b'], ['Returns avoided', m.returnsBenefit, '#c2553a'], ['Carbon value', m.carbonBenefit, '#7a9a3b'], ['Run + sync cost', -biz.runCostPerYear, '#9a9a9a']];
  const mx = Math.max(...parts.map(p => Math.abs(p[1])));
  $('#benefitBars').innerHTML = '<div class="bars">' + parts.map(([l, v, c]) => `<div class="b"><span>${l}</span><div style="width:${Math.abs(v) / mx * 100}%;background:${c}"></div><b class="num">${fmtK(v)}</b></div>`).join('') + '</div>';
  $('#greenLine').textContent = `Green SE: ${Math.round(m.returnsAvoided).toLocaleString()} returns avoided per year ≈ ${m.co2SavedT.toFixed(1)} t CO₂ of return shipping. Carbon$ = E × I / 1,000,000 × P; TCO = Build + Run + Carbon$.`;
  const go = m.npv > 0 && m.payback <= 2;
  const cond = !go && m.npv > 0;
  $('#memo').innerHTML = `<h3>Decision note — to the CFO and Head of Digital <span class="verdict" style="background:${go ? '#1f9d63' : cond ? '#b8620b' : '#e5484d'}">${go ? 'GO' : cond ? 'CONDITIONAL GO' : 'NO-GO'}</span></h3>
    <p><b>Question.</b> Is building and running the TwinFit twins cheaper than testing changes directly in production and absorbing avoidable returns?</p>
    <p><b>Answer.</b> With ${biz.releasesPerYear} releases a year and a ${pct(biz.changeFailRate, 0)} change-failure rate, about ${m.failuresPerYear.toFixed(1)} failed changes a year each cost ${fmtK(m.lossPerFailure)} in lost margin (${Math.round(biz.ordersPerHour)} orders/hour × ${biz.mttrHours} h to restore, plus ${pct(biz.abandonUplift, 1)} extra abandonment). Catching ${pct(biz.twinCatchRate, 0)} of them on the twin saves ${fmtK(m.opsBenefit)}/yr; the body twin avoids ${fmtK(m.returnsBenefit)}/yr of returns. Against ${fmtK(biz.buildCost)} build and ${fmtK(biz.runCostPerYear)}/yr running cost: <b>NPV ${fmtK(m.npv)}</b>, payback <b>${isFinite(m.payback) ? m.payback.toFixed(1) + ' years' : 'never'}</b>.</p>
    <p><b>Biggest risk.</b> ${BIZ_LABEL[sens[0].key]} — NPV moves between ${fmtK(Math.min(sens[0].lo, sens[0].hi))} and ${fmtK(Math.max(sens[0].lo, sens[0].hi))} for ±30 %. ${be != null ? `Judged on its own, the operations twin breaks even if it catches at least ${pct(be, 0)} of failing changes${be > biz.twinCatchRate ? ' — above today’s assumption, so the body twin’s return savings carry the case; release it first and fund the ops twin from those savings' : ''}.` : 'Judged on its own, the operations twin does not pay back even with a perfect catch rate under these inputs; the case rests on the body twin.'}</p>
    <p class="muted small">Limitations: synthetic data; smoothing model rather than a full simulation platform (real twins use Eclipse Ditto / Azure Digital Twins); benefits assume the change-failure rate stays constant.</p>`;
}

/* ---------------- QUALITY LAB ---------------- */
const DEFECTS = [
  { id: 'DEF-01', title: 'Sale-peak load test replayed current (night-time) traffic, so the slow AI widget release v3.3.0 passed the twin', sev: 'Major', pri: 'High', found: 'System test S-20', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-02', title: 'Headless test runner could not see top-level const/class declarations (VM scope), so the suite would not load', sev: 'Minor', pri: 'Medium', found: 'CI run', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-03', title: 'Checkout-error series was scaled twice (×10,000), flattening the latency line on the health chart', sev: 'Minor', pri: 'High', found: 'Exploratory UI test', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-04', title: 'A real photo (open vest, hand in pocket, busy background) gave shoulders 35 cm and a waist bigger than the chest, and the numbers were accepted', sev: 'Major', pri: 'High', found: 'Acceptance test with a real photo', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-05', title: 'Skin colour was read from the lower face, so a beard made the twin\'s skin far too dark', sev: 'Major', pri: 'High', found: 'Acceptance test with a real photo', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-06', title: 'The hoodie\'s hood was drawn as a dark ring floating round the neck and head in the 3D fitting room', sev: 'Major', pri: 'Medium', found: 'Exploratory UI test', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-07', title: 'A man\'s twin was shown dresses and skirts, ranked "Great fit" under "Best fit for me"', sev: 'Minor', pri: 'High', found: 'Exploratory UI test', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-08', title: 'When the face close-up had no face found, the clear face in the front photo was not used', sev: 'Minor', pri: 'Medium', found: 'Acceptance test with a real photo', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-09', title: 'Beard and glasses were not read from the photo, so the twin showed none', sev: 'Minor', pri: 'Low', found: 'Acceptance test with a real photo', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-10', title: 'MediaPipe start-up notes were written to the console as errors', sev: 'Trivial', pri: 'Low', found: 'Console review', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-11', title: 'Clothes were the skin pushed out: they copied every bump (knees, shoulder muscles), hugged like leggings and layers poked through each other', sev: 'Major', pri: 'High', found: 'Acceptance test (user feedback)', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-12', title: 'Drape: the collision walk stuck at the mesh seams and held on to the wrong surface at the armpit and wrist, so the shirt showed through the blazer', sev: 'Minor', pri: 'Medium', found: 'Exploratory UI test', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-13', title: 'Drape: the nearest-triangle search took a hit outside the box it searched, so about 2 % of points used the wrong triangle', sev: 'Minor', pri: 'Medium', found: 'Code review (unit test U-47)', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-14', title: 'A white dotted fringe ran along every hem, cuff and neckline: the cut edge wrote alpha < 1 into the see-through 3D canvas, so the page showed through', sev: 'Minor', pri: 'High', found: 'User report (screenshot)', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-15', title: 'The shirt showed through the blazer in white streaks at the lower front: the hem and cuffs of the long shirt were not kept under the layer put on over them', sev: 'Major', pri: 'High', found: 'User report (screenshot)', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-16', title: 'With an old fit.js still in the browser cache the store stopped drawing (Fit.forFit is not a function); MediaPipe notes and canvas read-backs filled the console with warnings', sev: 'Minor', pri: 'Medium', found: 'Console review', phase: 'Before release', status: 'Closed' },
  { id: 'DEF-17', title: 'A stray quote in a defect title stopped app.js from loading, so the store showed empty boxes; the node tests did not load app.js and passed. They now parse every script first', sev: 'Critical', pri: 'High', found: 'User report (store blank)', phase: 'Before release', status: 'Closed' }
];
function runQA() {
  const res = Tests.run(state.models);
  const passed = res.filter(r => r.status === 'pass').length, failed = res.filter(r => r.status === 'fail').length;
  const executed = res.filter(r => r.status !== 'skip').length;
  $('#testTable tbody').innerHTML = res.map(r => `<tr><td>${r.id}</td><td>${r.level}</td><td>${r.name}${r.detail ? `<br><span class="muted small">${r.detail}</span>` : ''}</td><td>${r.req}</td><td><span class="tag ${r.status === 'pass' ? 'pass' : r.status === 'fail' ? 'fail' : 'warn'}">${r.status.toUpperCase()}</span></td></tr>`).join('');
  const reqCovered = REQUIREMENTS.filter(([id]) => res.some(r => r.req === id && r.status === 'pass')).length;
  $('#traceTable').innerHTML = '<tr><th>Req.</th><th>Requirement</th><th>Tests</th><th>Status</th></tr>' + REQUIREMENTS.map(([id, text]) => {
    const ts = res.filter(r => r.req === id), ok = ts.length && ts.every(r => r.status !== 'fail');
    return `<tr><td>${id}</td><td>${text}</td><td>${ts.map(r => r.id).join(', ')}</td><td><span class="tag ${ok ? 'pass' : 'fail'}">${ok ? 'Covered' : 'Gap'}</span></td></tr>`;
  }).join('');
  const c = state.models.clsMetrics;
  $('#confusion').innerHTML = `<div class="cm"><div class="h"></div><div class="h">Predicted: returned</div><div class="h">Predicted: kept</div>
    <div class="h">Actual: returned</div><div class="tp">TP ${c.TP}</div><div class="fn">FN ${c.FN}</div>
    <div class="h">Actual: kept</div><div class="fp">FP ${c.FP}</div><div class="tn">TN ${c.TN}</div></div>
    <p class="small" style="margin-top:10px">Accuracy <b>${pct(c.accuracy)}</b> · Precision <b>${pct(c.precision)}</b> · Recall <b>${pct(c.recall)}</b> · F1 <b>${c.f1.toFixed(3)}</b> · baseline (always "kept") ${pct(1 - state.models.baseRate)}</p>
    <p class="muted small">Recall is the weak spot: the model misses some returns. Next step: tune the decision threshold for recall and add more features (fabric, past returns).</p>`;
  $('#defectTable').innerHTML = '<tr><th>ID</th><th>Defect</th><th>Severity / priority</th><th>Found by</th><th>Status</th></tr>' +
    DEFECTS.map(d => `<tr><td>${d.id}</td><td>${d.title}</td><td>${d.sev} / ${d.pri}</td><td>${d.found}</td><td><span class="tag pass">${d.status}</span></td></tr>`).join('');
  const before = DEFECTS.filter(d => d.phase === 'Before release').length;
  $('#ddpLine').textContent = `Defect detection percentage (DDP) = found before release ÷ all found = ${before}/${DEFECTS.length} = ${pct(before / DEFECTS.length, 0)} so far; leakage is measured after launch. Defect density ≈ ${(DEFECTS.length / 2.4).toFixed(2)} defects/KLOC (≈2.4 KLOC of JavaScript).`;
  $('#qaKpis').innerHTML = [
    ['Tests executed', executed, `${res.length} in suite`, ''],
    ['Pass rate', pct(passed / executed, 0), `${failed} failed`, failed ? 'bad' : 'good'],
    ['Requirement coverage', `${reqCovered}/${REQUIREMENTS.length}`, 'reqs with a passing test', reqCovered === REQUIREMENTS.length ? 'good' : 'warn'],
    ['Body model RMSE', state.models.regMetrics.waist.RMSE.toFixed(2) + ' cm', 'worst target (waist)', ''],
    ['Return model F1', c.f1.toFixed(2), `accuracy ${pct(c.accuracy, 0)}`, ''],
    ['DDP', pct(before / DEFECTS.length, 0), `${DEFECTS.length} defects logged`, 'good']
  ].map(([a, b, cc, k]) => `<div class="kpi ${k}"><span>${a}</span><b>${b}</b><small>${cc}</small></div>`).join('');
  return res;
}

/* ---------------- COURSE MAP ---------------- */
const COURSE_MAP = [
  ['180_Project_Ideas_BIS_Economics_Investment.pdf', 'Project brief BIS-CT-35-EC (P171) “Mini Digital Twin: Sync, Forecast and Test a Change on the Twin” — e-commerce variant', 'Whole project scope; Store Twin metrics (sync error, forecast error, cost with/without twin); Business Case (NPV, payback, revenue-at-risk, go/no-go for CFO & Head of Digital)'],
  ['CM_and_Testing_Metrics_Lecture_v11.pptx', 'Digital twin definition & architecture (slides 66–79), CM, baselines, change control, semantic versioning, DDP/leakage, cost of quality, e-commerce example (slide 45)', 'Sensor→twin→forecast→action loop; release v3.x.y as configuration items; change log; quality gates; DDP; checkout targets'],
  ['Lecture_Defect_Management_Professional 2026 A/B.pptx', 'Defect lifecycle, severity vs priority, defect reports, “digital twin of an application”, automation ROI', 'Quality Lab defect log; twin replays failures in a sandbox; deploy-without-twin incidents'],
  ['Lecture_Software_Testing_Professional.pptx', 'V-model levels, equivalence partitioning, boundary values, test pyramid, CI/CD automation', '26 automated tests (unit/integration/system/acceptance); BVA on body inputs; headless CI runner'],
  ['Quality_Management_Professional_2026.pptx', 'Quality plan, standards, reviews, agile quality, software measurement', 'Quality plan & measurement programme in the PDF report; KPIs in Quality Lab'],
  ['Resilience_Engineering_Full_2026.pptx / SE Resilience Engineering2026.pptx', '4 Rs (recognition, resistance, recovery, reinstatement), redundancy & diversity, cyber-resilience, confidentiality', 'Resilience drill with circuit breaker + gateway B; privacy-by-design body data kept on device'],
  ['Software_Evolution_and_Maintenance_2026_Pro.pptx', 'Evolution processes, change implementation, refactoring, maintenance types', 'Future roadmap (v4 → v6), modular code for evolution, refactoring release v3.3.1'],
  ['Lecture3_Green_SE_Blue_Visual_I5SE.pptx', 'Green software, digital twin act, Carbon$ = E×I/1,000,000×P, TCO = Build + Run + Carbon$', 'CO₂e per garment, CO₂ of avoided returns, carbon line in the business case, lowest-CO₂ sort'],
  ['Lecture4_AI_Native_SE_Agentic_SDLC.pptx', 'Coding agents, spec-first, quality gates for AI code, DORA metrics, Amdahl', 'How the app was built (spec → AI-assisted code → tests as gates); change-failure rate & MTTR in the business case'],
  ['Linear_Regression 5-10-2026.pptx', 'Least squares, MAE / MSE / RMSE', 'Body-measurement estimator (height, weight, base → chest, waist, hips, shoulder)'],
  ['Lecture_NaiveBayes 2026.pptx', 'Bayes’ theorem, Gaussian NB, smoothing, confusion matrix', 'Return-risk predictor per garment & size'],
  ['ML_Lecture one.pptx', 'Supervised learning, accuracy, precision, recall, F1, RMSE', 'Model cards & evaluation in Body Twin and Quality Lab'],
  ['Algo_Lect_1 2026.pptx', 'Insertion sort, correctness, running time', 'Catalogue sort by price / CO₂ (small n)'],
  ['Lecture_Heap_Sort_Complete2026.pptx', 'Max-heap, BUILD-MAX-HEAP, heap sort, priority queue, top-K', '“Best fit for my twin” ranking; top-4 complete-the-look'],
  ['Lecture_Graphs_Complete.pptx', 'Adjacency list, BFS, shortest path in edges', 'Outfit compatibility graph; complete-the-look within 2 steps'],
  ['20_Software_Engineering_Presentation_Topics_EN.pdf', 'Digital twins + AI + IoT across industries, acceptance criteria, analytics', 'Positioning: digital twins move from factories to retail; acceptance criteria per requirement'],
  ['BIS_45_Project_Ideas_Testing_and_Defect_Management.pdf', 'Testing & defect-management project ideas with economics', 'Testing economics: cost with/without twin, defect cost by phase'],
  ['research_discovery (7).pdf / topic_explore (3).pdf', 'Literature: continuous testing in Scrum, AI-augmented testing, technical debt in tests, Industry 5.0', 'Method (agile increments + continuous testing) and literature section of the report']
];
function renderMap() {
  $('#mapTable').innerHTML = '<tr><th>Source in course folder</th><th>Concepts taken</th><th>Where in TwinFit</th></tr>' + COURSE_MAP.map(r => `<tr><td><b>${r[0]}</b></td><td>${r[1]}</td><td>${r[2]}</td></tr>`).join('');
}

/* ---------------- BAG ---------------- */
function renderBag() {
  $('#bagCount').textContent = state.bag.length;
  if (!state.bag.length) { $('#bagItems').innerHTML = '<p class="muted">Your bag is empty.</p>'; $('#bagTotal').innerHTML = ''; return; }
  let total = 0;
  $('#bagItems').innerHTML = state.bag.map((b, i) => {
    const g = byId(b.id), ev = Fit.evaluate(state.profile, g, b.sizeIdx);
    total += g.price;
    return `<div class="bag-line">${Fit.renderAvatar(state.profile, single(g, b.sizeIdx, b.color, ev), { viewBox: cropBox(g) })}
      <div><b>${g.name}</b><br><span class="muted small">Size ${SIZES[b.sizeIdx]} · ${fitWord(ev.score)}</span></div>
      <div style="text-align:right">$${g.price}<br><button class="x ghost small" data-unbag="${i}" style="padding:.1em .6em">remove</button></div></div>`;
  }).join('');
  $('#bagTotal').innerHTML = `<span>Total</span><span>$${total}</span>`;
}

/* ---------------- navigation ---------------- */
const STAFF_TABS = ['ops', 'biz', 'qa', 'map'];
function showTab(name) {
  const staff = STAFF_TABS.includes(name);
  document.body.classList.toggle('staff', staff);
  $('.store-nav').hidden = staff; $('.staff-nav').hidden = !staff; $('#staffBtn').hidden = staff;
  $$('.tabs button[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + name));
  if (name === 'ops') requestAnimationFrame(renderOps);
  if (name === 'biz') requestAnimationFrame(renderBiz);
  if (name === 'twin') { fillForm(); BodyScan.loadMediaPipe().catch(() => {}); } // warm up the body model
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
  window.scrollTo({ top: 0 });
}
function closeDrawers() {
  $$('.drawer.open').forEach(d => { d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); });
  stopCam();
}

function bind() {
  document.addEventListener('click', e => { const t = e.target.closest('[data-tab]'); if (t) { e.preventDefault(); closeDrawers(); showTab(t.dataset.tab); } });
  $('#staffBtn').addEventListener('click', () => showTab('ops'));
  window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (['shop', 'twin', ...STAFF_TABS].includes(h)) showTab(h); });
  $$('.drawer').forEach(d => d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) closeDrawers(); }));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeDrawers(); });

  // shop
  $('#allStyles').addEventListener('change', e => { state.allStyles = e.target.checked; renderCatalog(); });
  $('#filterChips').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    $$('.chip').forEach(x => x.classList.toggle('active', x === c)); state.filter = c.dataset.f; renderCatalog();
  });
  $('#sortSel').addEventListener('change', e => { state.sort = e.target.value; renderCatalog(); });
  $('#catalog').addEventListener('click', e => {
    const card = e.target.closest('.product'); if (!card) return;
    const id = card.dataset.id;
    if (e.target.closest('[data-details]')) return openProduct(id);
    if (e.target.closest('[data-try]')) isWorn(id) && e.target.closest('.card-actions') ? takeOff(id) : wear(id);
  });
  $('#heatToggle').addEventListener('change', e => { state.heat = e.target.checked; renderStage(); });
  $('.stage').addEventListener('click', e => { const b = e.target.closest('[data-remove]'); if (b) takeOff(b.dataset.remove); });
  $('#clearOutfit').addEventListener('click', () => { state.outfit = []; renderStage(); renderCatalog(); });
  $('#addLook').addEventListener('click', () => {
    if (Outfit.conflicts(state.outfit, byId).length) return;
    state.bag.push(...state.outfit.map(x => ({ ...x }))); save(); renderBag();
    toast(`Added ${state.outfit.length} piece${state.outfit.length > 1 ? 's' : ''} to your bag, each in your size`);
  });
  $('#pdColors').addEventListener('click', e => { const s = e.target.closest('[data-color]'); if (s) { state.pd.color = s.dataset.color; renderProduct(); } });
  $('#pdSizes').addEventListener('click', e => { const s = e.target.closest('[data-size]'); if (s) { state.pd.sizeIdx = +s.dataset.size; renderProduct(); } });
  $('#pdTry').addEventListener('click', () => {
    const { id, sizeIdx, color } = state.pd, worn = state.outfit.find(x => x.id === id);
    if (worn && worn.sizeIdx === sizeIdx && worn.color === color) takeOff(id); else wear(id, sizeIdx, color);
    renderProduct();
  });
  $('#pdAdd').addEventListener('click', () => {
    const g = byId(state.pd.id);
    state.bag.push({ id: g.id, sizeIdx: state.pd.sizeIdx, color: state.pd.color }); save(); renderBag();
    toast(`Added ${g.name}, size ${SIZES[state.pd.sizeIdx]}`);
  });
  $('#pdLook').addEventListener('click', e => { const m = e.target.closest('[data-look]'); if (m) openProduct(m.dataset.look); });

  // my twin
  const form = $('#bodyForm');
  form.addEventListener('input', e => {
    const k = e.target.name;
    if (FIELDS.includes(k) && (['photo', 'estimated', 'check'].includes(state.fieldSrc[k]))) setSrc(k, 'edited');
    if (k === 'height') updateBuildBtn();
    updateBodyPreview();
  });
  form.addEventListener('click', e => {
    const s = e.target.closest('[data-skin]'), h = e.target.closest('[data-hair]');
    if (s) { state.profile.skin = s.dataset.skin; renderSwatches(); updateBodyPreview(); }
    if (h) { state.profile.hair = h.dataset.hair; renderSwatches(); updateBodyPreview(); }
    const lh = e.target.closest('[data-look-hair]'), lb = e.target.closest('[data-look-beard]');
    if (lh) setLook('hair', lh.dataset.lookHair);
    if (lb) setLook('beard', lb.dataset.lookBeard);
    const c = e.target.closest('[data-clear]'); if (c) { shots[c.dataset.clear] = null; renderShots(); }
    const m = e.target.closest('[data-cam]'); if (m) openCam(m.dataset.cam);
  });
  form.addEventListener('change', e => {
    const v = e.target.dataset && e.target.dataset.file; if (!v) return;
    const f = e.target.files[0]; if (!f) return;
    const rd = new FileReader(); rd.onload = () => setShot(v, rd.result); rd.readAsDataURL(f);
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const p = readForm(), errs = Fit.validateProfile(p);
    showErrors(errs);
    if (Object.keys(errs).length) { $('#bodyMsg').textContent = 'Please fill in the fields marked in red.'; return false; }
    state.profile = p; state.twinBuilt = true; save(); renderStage(); renderCatalog(); renderBag();
    $('#bodyMsg').textContent = 'Saved. The store is now sized for your twin.';
    return true;
  });
  $('#buildBtn').addEventListener('click', buildTwin);
  $('#glassesTog').addEventListener('change', e => setLook('glasses', e.target.checked));
  $('#removeFace').addEventListener('click', () => {
    state.profile.face = null; if (shots.face) shots.face = null; save();
    renderShots(); updateBodyPreview(); renderStage(); renderCatalog(); renderBag();
    $('#bodyMsg').textContent = 'Your face was removed from the twin and from this device.';
  });
  $('#sampleBtn').addEventListener('click', useSamples);
  $('#snapBtn').addEventListener('click', () => {
    const v = $('#camVideo'), c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    const view = cam.view; stopCam(); setShot(view, c.toDataURL('image/jpeg', 0.9));
  });
  $('#noticeEdit').addEventListener('click', () => {
    const autos = $$('#bodyForm input.auto');
    autos.forEach(i => { i.classList.remove('pulse'); void i.offsetWidth; i.classList.add('pulse'); });
    if (autos[0]) { autos[0].focus(); autos[0].select(); }
  });
  $('#noticeShop').addEventListener('click', () => {
    if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true }));
    if (!$('.invalid', form)) { $('#twinNotice').hidden = true; showTab('shop'); toast('Your twin is ready. Every size in the store is now picked for you.'); }
  });
  $('#estimateBtn').addEventListener('click', () => {
    const p = readForm(), errs = Fit.validateProfile(p);
    if (errs.height || errs.weight) { showErrors({ height: errs.height, weight: errs.weight }); $('#bodyMsg').textContent = 'Enter your height and weight first.'; return; }
    const est = state.models.estimate(p.height, p.weight, p.sex);
    for (const k of ['chest', 'waist', 'hips', 'shoulder']) { field(k).value = est[k]; setSrc(k, 'estimated'); }
    updateBodyPreview();
    $('#bodyMsg').textContent = `Estimated from height and weight (typical error ±${state.models.regMetrics.waist.RMSE.toFixed(1)} cm). Change any number, then press Save.`;
  });
  $$('input[name=sex]').forEach(r => r.addEventListener('change', () => {
    if (state.twinBuilt) return updateBodyPreview();
    const base = DEFAULT_PROFILE[r.value === '1' ? 'male' : 'female'];
    state.profile = { ...base }; fillForm();
  }));
  $('#deleteTwin').addEventListener('click', () => {
    try { for (const k of ['twinfit.profile', 'twinfit.meta', 'twinfit.bag']) localStorage.removeItem(k); } catch (e) { /* */ }
    state.profile = { ...DEFAULT_PROFILE.male }; state.bag = []; state.outfit = []; state.twinBuilt = false; state.fieldSrc = {};
    shots.front = shots.side = shots.back = shots.face = null;
    $('#twinNotice').hidden = true; $('#scanSteps').hidden = true;
    renderShots(); fillForm(); renderStage(); renderCatalog(); renderBag();
    $('#bodyMsg').textContent = 'Your twin, photos and bag were deleted from this device.';
  });

  // ops
  $('#simToggle').addEventListener('click', e => { ops.running = !ops.running; e.target.textContent = ops.running ? 'Pause' : 'Resume'; });
  $('#simSpeed').addEventListener('change', e => { ops.speed = +e.target.value; });
  $('#saleBtn').addEventListener('click', e => {
    const on = ops.world.saleTarget === 1;
    ops.world.saleTarget = on ? 2.6 : 1; e.target.textContent = on ? 'End flash sale' : 'Start flash sale';
    toast(on ? 'Flash sale started: traffic ramps to 2.6×' : 'Flash sale ended');
  });
  $('#srvPlan').addEventListener('input', e => { $('#srvVal').textContent = e.target.value; });
  $('#testScale').addEventListener('click', () => {
    const plan = +$('#srvPlan').value;
    const now = whatIf(ops.world, null, { peakTest: true }), pl = whatIf(ops.world, null, { peakTest: true, servers: plan });
    $('#scaleResult').innerHTML = `<p class="small" style="margin:8px 0 4px">Replay of the sale-peak traffic on the twin:</p>
      <table class="tbl"><tr><th></th><th class="num">Now (${ops.world.servers})</th><th class="num">Plan (${plan})</th></tr>
      <tr><td>Utilisation</td><td class="num">${pct(now.test.util, 0)}</td><td class="num">${pct(pl.test.util, 0)}</td></tr>
      <tr><td>p95 latency</td><td class="num">${Math.round(now.test.p95)} ms</td><td class="num">${Math.round(pl.test.p95)} ms</td></tr>
      <tr><td>Errors</td><td class="num">${pct(now.test.err, 2)}</td><td class="num">${pct(pl.test.err, 2)}</td></tr>
      <tr><td>Orders / hour</td><td class="num">${Math.round(now.test.ordersPerHour)}</td><td class="num">${Math.round(pl.test.ordersPerHour)}</td></tr></table>
      <p class="small">${pl.pass ? '<span class="tag pass">Plan passes the gates at peak</span>' : '<span class="tag fail">Plan still fails at peak — add servers</span>'}</p>`;
  });
  $('#applyScale').addEventListener('click', () => {
    const plan = +$('#srvPlan').value, old = ops.world.servers; ops.world.servers = plan;
    logChange('infra', `Scale web tier ${old} → ${plan} servers`, 'Config change', '—', '<span class="tag info">Applied</span>', 0);
    toast(`Production now runs ${plan} servers`);
  });
  $('#simRelease').addEventListener('click', () => {
    const rel = RELEASES.find(r => r.version === $('#releaseSel').value); if (!rel || ops.released.has(rel.version)) return;
    const plan = +$('#srvPlan').value;
    const a = whatIf(ops.world, rel.effect), b = whatIf(ops.world, rel.effect, { peakTest: true, servers: Math.max(plan, ops.world.servers) });
    const pass = a.pass && b.pass;
    const baseOk = whatIf(ops.world, null, { peakTest: true, servers: Math.max(plan, ops.world.servers) }).pass;
    $('#releaseResult').innerHTML = gateHtml('Current traffic', a) + gateHtml(`Sale-peak load test (${Math.max(plan, ops.world.servers)} servers)`, b) +
      `<p class="small" style="margin-top:8px">${pass ? `<span class="tag pass">CCB: approved</span> ${rel.version} released as the new baseline.` : `<span class="tag fail">CCB: rejected</span> ${rel.version} never reached customers.${!baseOk ? ' Note: the current baseline also fails at peak — scale up first.' : ''}`}</p>`;
    if (!pass && baseOk) { ops.catches.faulty++; ops.catches.caught++; }
    if (pass) { ops.world.applyRelease(rel.effect); ops.released.add(rel.version); renderReleaseSel(); }
    logChange(rel.version, rel.title, 'Twin → gates → CCB', pass ? '<span class="tag pass">PASS</span>' : '<span class="tag fail">FAIL</span>', pass ? '<span class="tag pass">Released</span>' : '<span class="tag info">Blocked before users</span>', 0);
  });
  $('#deployDirect').addEventListener('click', () => {
    const rel = RELEASES.find(r => r.version === $('#releaseSel').value); if (!rel || ops.released.has(rel.version)) return;
    ops.world.applyRelease(rel.effect); ops.released.add(rel.version); renderReleaseSel();
    const row = logChange(rel.version, rel.title, 'Straight to production', '<span class="tag warn">skipped</span>', '<span class="tag warn">Watching…</span>', null);
    const base = ops.world.totals;
    ops.incidents.push({ rel, row, startT: ops.world.t, lost0: base.lostOrders, baseLostPerTick: 0, age: 0, bad: 0, detectedAt: null });
    $('#releaseResult').innerHTML = `<p class="small">${rel.version} is live for all customers without twin testing. Watch the health chart${rel.effect.peakOnlyLatency ? ' — and try a flash sale' : ''}.</p>`;
  });
  $('#chaosBtn').addEventListener('click', () => {
    if (ops.world.fault) return toast('A drill is already running');
    ops.world.resilience = $('#resToggle').checked; ops.world.rState = 'Normal'; ops.world.badTicks = 0;
    ops.world.fault = { until: ops.world.t + 24, manualFix: 24 };
    ops.drill = { ticks: 0, ok: 0, lost0: ops.world.totals.lostOrders, res: ops.world.resilience };
    $('#chaosResult').innerHTML = '<p class="small">Gateway A is down… watch the state bar.</p>';
  });

  // business
  renderBizInputs();
  $('#bizInputs').addEventListener('input', e => {
    const k = e.target.dataset.biz; if (!k) return;
    biz[k] = +e.target.value; const f = BIZ_FIELDS.find(x => x[0] === k); $('#o_' + k).textContent = f[5](biz[k]); renderBiz();
  });
  $('#bizReset').addEventListener('click', () => { biz = { ...Econ.defaults }; renderBizInputs(); renderBiz(); });
  $('#bizFromTwin').addEventListener('click', () => {
    const avg = ops.ordersHourAvg.reduce((a, v) => a + v, 0) / (ops.ordersHourAvg.length || 1);
    biz.ordersPerHour = Math.round(Math.max(100, avg * 2) / 10) * 10; // normal-hour rate ~ 2x the round-the-clock mean
    if (ops.catches.faulty) biz.twinCatchRate = Math.min(0.95, ops.catches.caught / ops.catches.faulty);
    renderBizInputs(); renderBiz();
    toast(`Orders/hour ${biz.ordersPerHour}${ops.catches.faulty ? `, catch rate ${pct(biz.twinCatchRate, 0)} (capped at 95 %)` : ' (simulate a faulty release to measure the catch rate)'}`);
  });

  // QA
  $('#runTests').addEventListener('click', () => { runQA(); toast('Test suite finished'); });

  // bag
  $('#bagBtn').addEventListener('click', () => { renderBag(); $('#bagDrawer').classList.add('open'); });
  $('#bagItems').addEventListener('click', e => { const b = e.target.closest('[data-unbag]'); if (b) { state.bag.splice(+b.dataset.unbag, 1); save(); renderBag(); } });
  $('#checkoutBtn').addEventListener('click', () => {
    if (!state.bag.length) return toast('Your bag is empty');
    state.bag = []; save(); renderBag(); closeDrawers();
    toast('Demo order placed, every piece sized by your twin. No payment taken.');
  });
  window.addEventListener('resize', () => { if ($('#tab-ops').classList.contains('active')) renderOps(); if ($('#tab-biz').classList.contains('active')) renderBiz(); });
}

function init() {
  state.models = ML.trainAll();
  state.weightModel = BodyScan.trainWeight();
  load();
  bind();
  renderShots(); renderStage(); renderCatalog(); renderBag(); renderRegTable(); renderMap(); renderReleaseSel();
  for (let i = 0; i < 100; i++) opsTick(); // warm up the twin
  opsLoop();
  runQA();
  loadTwin3D();
  const h = location.hash.slice(1);
  if (['shop', 'twin', ...STAFF_TABS].includes(h)) showTab(h);
  const demo = new URLSearchParams(location.search).get('demo');
  if (demo) runDemo(demo);
}

/* Scripted scenes for screenshots and live presentations:
   index.html?demo=shop|clash|product|heat|twin|ops|biz|qa|map */
async function runDemo(scene) {
  const put = (id, color) => { const g = byId(id); state.outfit = Outfit.add(state.outfit, { id, sizeIdx: recFor(g).best.sizeIdx, color: color || g.colors[0] }); };
  if (['shop', 'clash', 'product', 'heat', 'twin'].includes(scene)) {
    showTab('twin'); useSamples(); await buildTwin();
    if (scene === 'twin') { $('#noticeEdit').click(); return; }
    $('#twinNotice').hidden = true; showTab('shop');
    put('G01', '#f4f1ea'); put('G09'); put('G07');
    if (scene === 'clash') put('G03');
    if (scene === 'heat') { state.heat = true; $('#heatToggle').checked = true; }
    renderStage(); renderCatalog();
    if (scene === 'product') { openProduct('G12'); state.pd.sizeIdx = 1; renderProduct(); }
    if (scene === 'heat') { openProduct('G06'); state.pd.sizeIdx = 0; renderProduct(); }
  } else if (scene === 'ops') {
    showTab('ops'); ops.speed = 8;
    $('#releaseSel').value = 'v3.2.1'; $('#simRelease').click();
    $('#releaseSel').value = 'v3.3.0'; $('#deployDirect').click();
    $('#saleBtn').click();
    setTimeout(() => { $('#chaosBtn').click(); }, 1500);
    setTimeout(() => { $('#testScale').click(); }, 2500);
  } else showTab(scene);
}
document.addEventListener('DOMContentLoaded', init);
