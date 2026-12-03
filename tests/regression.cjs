const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const load = name => vm.runInThisContext(fs.readFileSync(path.join(root, 'assets', name), 'utf8'), {filename: name});
for (const name of ['core.js', 'exports.js', 'worker.js', 'project.js']) load(name);
function model(periodic = false) {
  const c = TE.default2D();
  Object.assign(c, {mode: periodic ? 'periodic' : 'steady', nx: 4, ny: 1, lx: .001, ly: .001, depth: .001,
    materialMap: [0, 0, 0, 0], samples: 64, frequency: 2, maxPeriods: 100});
  c.materials = [{name: 'Reference', color: '#73d8d0', rho: 2000, Cp: 500, k: 2, sigma: 1e5, alpha: 0, beta: 0, alphaSlope: 0}];
  c.electrical.value = {bias: periodic ? 0 : .2, amplitude: periodic ? .2 : 0, phase: 0};
  c.thermal.left = {kind: 'temperature', value: 300}; c.thermal.right = {kind: 'temperature', value: 300};
  return c;
}
const elements = new Map();
function el(id) {
  if (!elements.has(id)) elements.set(id, {value: '', textContent: '', innerHTML: '', hidden: false, disabled: false, checked: false,
    max: 0, dataset: {}, style: {}, options: [], selectedOptions: [{text: 'Temperature'}], classList: {toggle(){}, remove(){}, add(){}, contains(c){return (elements.get(id).className || '').split(/\s+/).includes(c);}},
    setAttribute(){}, removeAttribute(){}, setCustomValidity(){}, addEventListener(){}});
  return elements.get(id);
}
globalThis.document = {getElementById: el, querySelector: () => el('main'), querySelectorAll: () => [], documentElement: {dataset: {}}};
globalThis.window = {};
load('ui-state.js');
for (const name of ['ui-model.js', 'ui-plots.js', 'ui-sweep.js', 'ui-worker.js', 'ui-downloads.js', 'ui-project.js']) load(name);
const app = TEApp;
const noop = () => {};
function appContext(initial = {}, {search = ''} = {}) {
  const els = new Map(), ctx2d = new Proxy({}, {get: (t, k) => k === 'measureText' ? () => ({width: 10}) : k in t ? t[k] : noop, set: (t, k, v) => (t[k] = v, true)});
  const makeEl = (id = '', tagName = 'DIV') => {
    const classes = new Set(), attributes = {}, _listeners = {};
    let _text = '', _html = '', _observers = [];
    const notify = () => {
      if (!_observers.length) return;
      const list = [..._observers];
      queueMicrotask(() => list.forEach(fn => fn()));
    };
    const node = {
      id, tagName, value: initial[id] ?? '', hidden: false, disabled: false, checked: false, type: '', max: 0,
      dataset: {}, style: {setProperty: noop}, options: [{}, {}, {}], selectedOptions: [{text: 'Temperature', textContent: 'Temperature'}],
      files: [], children: [], parentElement: null, listeners: {}, attributes, _observe(fn) { _observers.push(fn); },
      get textContent() { return _text; }, set textContent(v) { const s = String(v ?? ''); if (s !== _text) { _text = s; notify(); } },
      get innerHTML() { return _html; }, set innerHTML(v) { const s = String(v ?? ''); if (s !== _html) { _html = s; notify(); } },
      get className() { return [...classes].join(' '); },
      set className(v) { classes.clear(); String(v ?? '').split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); notify(); },
      get firstElementChild() { return this.children[0] ?? null; },
      classList: {
        add(...c) { c.forEach(x => classes.add(x)); notify(); },
        remove(...c) { c.forEach(x => classes.delete(x)); notify(); },
        contains: c => classes.has(c),
        toggle(c, force) { const on = force === undefined ? !classes.has(c) : Boolean(force); if (on) classes.add(c); else classes.delete(c); notify(); return on; }
      },
      setAttribute(k, v) { attributes[k] = String(v); },
      getAttribute(k) { return Object.hasOwn(attributes, k) ? attributes[k] : null; },
      hasAttribute(k) { return Object.hasOwn(attributes, k); },
      removeAttribute(k) { delete attributes[k]; },
      toggleAttribute(k, force) { const on = force === undefined ? !Object.hasOwn(attributes, k) : Boolean(force); if (on) attributes[k] = ''; else delete attributes[k]; return on; },
      setCustomValidity: noop, focus: noop, click: noop, close() { this.open = false; }, showModal() { this.open = true; },
      addEventListener(type, fn) { ( _listeners[type] ??= [] ).push(fn); this.listeners[type] = (...args) => _listeners[type].forEach(f => f(...args)); },
      appendChild(child) { if (child && typeof child === 'object') { child.parentElement = this; this.children.push(child); notify(); } return child; },
      append(...nodes) { nodes.forEach(n => this.appendChild(n)); },
      removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) { this.children.splice(i, 1); child.parentElement = null; notify(); } return child; },
      replaceWith(other) {
        if (!this.parentElement) return;
        const p = this.parentElement, i = p.children.indexOf(this);
        if (i >= 0) { p.children[i] = other; other.parentElement = p; this.parentElement = null; }
      },
      contains(other) { for (let cur = other; cur; cur = cur.parentElement) if (cur === this) return true; return false; },
      matches: () => false,
      closest(sel) {
        for (let cur = this; cur; cur = cur.parentElement) {
          if (sel.startsWith('.') && cur.classList?.contains(sel.slice(1))) return cur;
          if (sel.startsWith('#') && cur.id === sel.slice(1)) return cur;
          if (sel === 'label' && cur.tagName === 'LABEL') return cur;
          if (sel === '[data-material]' && cur.dataset?.material !== undefined) return cur;
          if (sel === '[data-side]' && cur.dataset?.side !== undefined) return cur;
        }
        return null;
      },
      querySelector: () => null, querySelectorAll: () => [],
      cloneNode() { const c = makeEl(this.id, this.tagName); c.textContent = _text; return c; },
      getContext: () => ctx2d, getBoundingClientRect: () => ({left: 0, top: 0, right: 100, bottom: 30, width: 100, height: 30}),
      clientWidth: 700, clientHeight: 400
    };
    return node;
  };
  const get = id => {
    if (!els.has(id)) els.set(id, makeEl(id));
    return els.get(id);
  };
  const docListeners = {}, rootEl = makeEl('root', 'HTML');
  const cssVars = {'--plot-text': '#a5bac8', '--plot-grid': '#3e5668', '--plot-line': '#73d8d0', '--plot-point': '#f0ad72',
    '--panel': '#121c26', '--contact-source': '#ffffff', '--contact-sink': '#ef95df', '--contact-halo': '#101820', '--mesh-line': '#0b141d'};
  class MockMutationObserver {
    constructor(fn) { this.fn = fn; }
    observe(target) { target?._observe?.(this.fn); }
    disconnect() {}
  }
  const sandbox = {console, Blob, TextEncoder, TextDecoder, DecompressionStream, CompressionStream, URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval, performance, structuredClone, queueMicrotask,
    MutationObserver: MockMutationObserver, innerWidth: 1280, innerHeight: 800,
    devicePixelRatio: 1, requestAnimationFrame: () => 0, windowListeners: {}, location: {search, protocol: 'https:'},
    getComputedStyle: () => ({getPropertyValue: name => cssVars[name] ?? ''}),
    addEventListener(type, fn) {(this.windowListeners[type] ??= []).push(fn);}, fetch: () => Promise.reject(new Error('offline')),
    URL: {createObjectURL: () => 'blob:', revokeObjectURL: noop},
    document: {getElementById: get, querySelector: () => get('main'), querySelectorAll: () => [], listeners: {},
      addEventListener(type, fn) { (docListeners[type] ??= []).push(fn); this.listeners[type] = (...args) => docListeners[type].forEach(f => f(...args)); },
      documentElement: rootEl, activeElement: null, createElement: tag => makeEl('', String(tag).toUpperCase())}};
  sandbox.globalThis = sandbox; sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const name of ['theme.js', 'core.js', 'exports.js', 'worker.js', 'project.js', 'ui-state.js', 'ui-model.js', 'ui-plots.js', 'ui-sweep.js', 'ui-worker.js', 'ui-downloads.js', 'ui-project.js', 'app.js', 'ui-shell.js', 'ui-tips.js', 'ui-log.js'])
    vm.runInContext(fs.readFileSync(path.join(root, 'assets', name), 'utf8'), sandbox, {filename: name});
  return {context: sandbox, app: sandbox.TEApp, el: get, makeEl};
}
app.tab = noop;
app.notice = (s, error) => {el('status').textContent = s; el('badge').textContent = error ? 'ERROR' : 'READY';};
app.canvasFrame = () => ({ctx: new Proxy({}, {get: () => noop, set: () => true}), left: 50, top: 20, w: 400, h: 200});
app.contacts = noop;
function setView() {
  Object.assign(el('field'), {value: 'temperature', selectedOptions: [{text: 'Temperature'}]});
  el('harmonic').value = '2'; el('representation').value = 'imaginary'; el('profileField').value = 'temperature';
  el('profileTime').value = '16'; el('arrows').checked = true; app.probe = 7;
}
const bode = {quantity: 'temperature', harmonic: 2, reference: 'current', normalization: 'raw', phaseFloor: 1e-12,
  unwrap: false, x: .5, y: .5, scale: 'physical', dbReference: 1};
let checks = 0, failures = 0;
// A failing check is reported and the run continues, so one failure never hides the others.
async function check(label, fn) {
  try { await fn(); checks++; console.log('PASS', label); }
  catch (error) { failures++; process.exitCode = 1; console.log('FAIL', label); console.error(error); }
}
(async () => {
  for (const name of fs.readdirSync(path.join(root, 'assets')).filter(x => x.endsWith('.js'))) new vm.Script(fs.readFileSync(path.join(root, 'assets', name), 'utf8'));
  const dc = TE.run2D(model()), ac = TE.run2D(model(true));
  await check('DC / AC numerical smoke tests and imported-result dimensions', () => {
    assert(Math.abs(dc.terminalVoltage - .002) < 1e-12);
    assert(Math.abs(ac.harmonics.terminalVoltage[1].re - .002) < 1e-12);
    TE.checkProjectResult(dc); TE.checkProjectResult(ac);
  });
  await check('Passive sign convention: sink grounded, U = V(source) − V(sink), U = RI and P = UI', () => {
    // model(): source on the left edge (nodes 0, 5), sink on the right edge (nodes 4, 9), R = 0.01 Ω.
    for (const i of [4, 9]) assert.equal(dc.voltage[i], 0);
    for (const i of [0, 5]) assert.equal(dc.voltage[i], dc.terminalVoltage);
    assert(Math.abs(dc.current - .2) < 1e-15 && Math.abs(dc.electricalPower - 4e-4) < 1e-15);
    assert.equal(dc.electricalPower, dc.current * dc.terminalVoltage); assert(Math.abs(dc.energyResidual) < 1e-10);
    const v = model(); v.electrical = {...v.electrical, kind: 'voltage', value: {bias: .002, amplitude: 0, phase: 0}};
    const rv = TE.run2D(v); assert.equal(rv.terminalVoltage, .002); assert(Math.abs(rv.current - .2) < 1e-12);
    const o = model(); o.electrical = {...o.electrical, kind: 'open_circuit'}; assert(Math.abs(TE.run2D(o).current) < 1e-15);
  });
  await check('Ideal Peltier leg reproduces the analytic cooler solution', () => {
    // p-leg from a 300 K heat sink (sink electrode, left) to an insulated cold end (source electrode, right):
    // Tc = (K·Th + I²R/2) / (K + αI) and U = IR + α(Th − Tc). Implicit Peltier cooling needs few iterations.
    const I = 3, a = 2e-4, K = 1.6e-6 / 1.6e-3, R = 1.6e-3 / (1.1e5 * 1e-6), flux = () => ({kind: 'flux', value: 0});
    const c = TE.default2D(); Object.assign(c, {mode: 'steady', nx: 16, ny: 1, lx: 1.6e-3, ly: 1e-3, depth: 1e-3, materialMap: Array(16).fill(0)});
    c.materials = [{name: 'p-leg', color: '#73d8d0', rho: 7740, Cp: 154.4, k: 1.6, sigma: 1.1e5, alpha: a, beta: 0, alphaSlope: 0}];
    c.thermal = {left: {kind: 'temperature', value: 300}, right: flux(), top: flux(), bottom: flux()};
    c.electrical = {kind: 'current', value: {bias: I, amplitude: 0, phase: 0}, sourceSide: 'right', sinkSide: 'left', sourceRange: [0, 1], sinkRange: [0, 1]};
    const r = TE.run2D(c), Tc = (K * 300 + I * I * R / 2) / (K + a * I);
    for (const i of [16, 33]) assert(Math.abs(r.temperature[i] - Tc) < 1e-8);
    assert(Math.abs(r.terminalVoltage - (I * R + a * (300 - Tc))) < 1e-12);
    assert(Math.abs(r.energyResidual) < 1e-9 && r.diagnostics.iterations <= 5);
  });
  await check('Thermoelectric module example converges beyond its optimum current', async () => {
    const module = await app.moduleConfig(); // lib/ is not served here: built-in material copies
    const top = I => {
      const c = structuredClone(module); c.electrical.value.bias = I; const r = TE.run2D(c);
      assert(r.diagnostics.iterations <= 10 && Math.abs(r.energyResidual) < 1e-6 && r.terminalVoltage > 0);
      return Math.min(...r.temperature.slice(-(c.nx + 1)));
    };
    const t4 = top(4), t12 = top(12);
    assert(t4 < 240 && t12 > t4 && t12 < 300, `top plate ${t4} K at 4 A, ${t12} K at 12 A`);
  });
  await check('Electrodes must touch conducting material; unresolvable contrast is reported clearly', async () => {
    const module = await app.moduleConfig();
    assert.equal(TE.validate2DConfig(module).length, 0);
    const onPlate = structuredClone(module); // electrodes on the alumina plate (1E-12 S/m next to copper)
    Object.assign(onPlate.electrical, {sourceSide: 'bottom', sinkSide: 'bottom', sourceRange: [0, .4], sinkRange: [.6, 1]});
    assert.deepEqual(TE.validate2DConfig(onPlate).filter(i => /near-insulating/.test(i.message)).map(i => i.path), ['electrical.sourceRange', 'electrical.sinkRange']);
    const resistive = structuredClone(onPlate); resistive.materials[3] = {...resistive.materials[3], sigma: 1e-3}; // a resistive contact is fine
    assert.equal(TE.validate2DConfig(resistive).length, 0);
    const solver = TE.from2DConfig(model()), T = solver.initial(), graphSolve = TE.graphSolve;
    TE.graphSolve = () => { throw new Error('CG failed: matrix not positive definite.'); };
    try { assert.throws(() => solver.electric(T, solver.properties(T).p, 0), /^Error: Electrical solve failed .*Move the electrode onto a conductor/); }
    finally { TE.graphSolve = graphSolve; }
  });
  await check('Insulator gaps reject unresolved current and open-circuit voltage, including magnetic solves', async () => {
    const c = await app.moduleConfig();
    for (let j = 25; j < 28; j++) c.materialMap[j * c.nx + 12] = 4; // one-cell-wide cut through the entire top strap
    c.thermal.bottom.value.bias = 350; c.thermal.top = {kind: 'temperature', value: 300, h: 0};
    assert(TE.validate2DConfig(c).some(i => i.path === 'electrical' && /no conducting path/.test(i.message)));
    c.electrical.kind = 'open_circuit';
    assert.equal(TE.validate2DConfig(c).length, 0, 'Open-circuit models can still be edited and saved');
    for (const magneticField of [0, 1]) {
      c.magneticField = magneticField;
      const solver = TE.from2DConfig(c), T = solver.initial();
      assert.throws(() => solver.electric(T, solver.properties(T).p, 0), /terminal voltage cannot be resolved/);
      assert.throws(() => TE.run2D(c), /terminal voltage cannot be resolved/);
    }
    c.magneticField = 0; c.electrical.kind = 'voltage'; c.electrical.value = 0;
    assert.equal(TE.validate2DConfig(c).length, 0, 'Voltage control does not infer a voltage from leakage');
    const voltageSolver = TE.from2DConfig(c), T = voltageSolver.initial();
    assert.equal(voltageSolver.electric(T, voltageSolver.properties(T).p, 0).terminalVoltage, 0);
    c.electrical.kind = 'open_circuit'; c.materials[4].sigma = 1e-3;
    const resolved = TE.run2D(c);
    assert(resolved.converged && Number.isFinite(resolved.terminalVoltage) && Math.abs(resolved.terminalVoltage) < .1);
    assert.notEqual(resolved.terminalVoltage, 0, 'A finite resistive path must not force open-circuit voltage to zero');
  });
  await check('Electrical connectivity follows shared corner nodes, equipotential contacts and uniform resistors', () => {
    const c = {...model(), nx: 2, ny: 2, materialMap: [0, 1, 1, 0]};
    c.materials.push({...c.materials[0], name: 'Insulator', sigma: 1e-14});
    assert.equal(TE.validate2DConfig(c).length, 0, 'Diagonal cells share a conducting node in the solver');
    const s = TE.from2DConfig(c), T = s.initial();
    assert.doesNotThrow(() => s.checkElectricalConnection(s.properties(T).p));
    assert(TE.hasResolvedElectricalPath(6, [0, 2], [3], visit => {
      for (const [a, b, sigma] of [[0, 1, 1], [1, 2, 1e-20], [2, 3, 1], [3, 4, 1e-20], [4, 5, 1]]) visit(a, b, sigma);
    }), 'An equipotential electrode bridges its own nodes');
    const low = model(); low.materials[0].sigma = 1e-14; low.electrical.kind = 'open_circuit';
    low.materials[0].alpha = 2e-4; low.thermal.right.value = 350;
    assert(Math.abs(TE.run2D(low).terminalVoltage - .01) < 1e-10, 'Uniform low conductivity does not erase Seebeck voltage');
  });
  await check('Generated worker executes and decodes', () => {
    let message; const context = {self: {postMessage: m => {if (m.type === 'result' || m.type === 'error') message = structuredClone(m);}}};
    vm.runInNewContext(TE.workerSource(), context); context.self.onmessage({data: model()});
    assert.equal(message.type, 'result'); TE.checkProjectResult(TE.decodeWorkerMessage(message).result);
  });
  await check('Unknown thermal boundaries rejected; renderer whitelists sides', () => {
    const c = model(); c.thermal['extra" data-injected="yes'] = {kind: 'flux', value: 0};
    assert.throws(() => TE.checkEditorModel(c), /Unknown thermal boundary/);
    app.config = c; app.boundaryForm(); assert(!el('thermalCards').innerHTML.includes('data-injected'));
  });
  await check('Cell phasors cancel before magnitude; signed Re/Im; phase mask', () => {
    const r = structuredClone(ac); const row = r.harmonics.temperature[1];
    row.forEach(z => {z.re = 0; z.im = 0;});
    for (const i of [0, 5]) row[i] = {re: 1, im: 2}; for (const i of [1, 6]) row[i] = {re: -1, im: -2};
    assert.equal(TE.harmonicMap(r, 'temperature', 1).values[0], 0);
    assert.equal(TE.harmonicMap(r, 'temperature', 1, 'phase').values[0], null);
    row.forEach(z => {z.re = -3; z.im = 4;});
    assert.equal(TE.harmonicMap(r, 'temperature', 1).values[0], 5);
    assert.equal(TE.harmonicMap(r, 'temperature', 1, 'real').values[0], -3);
    assert.equal(TE.harmonicMap(r, 'temperature', 1, 'imaginary').values[0], 4);
    assert(Math.abs(TE.harmonicMap(r, 'temperature', 1, 'phase').values[0] - 126.86989764584402) < 1e-10);
  });
  await check('Probe readout under the map shows the displayed field at the probe', () => {
    // Values are shown with the scale of their field: one unit prefix and one last digit (3 significant digits of the span).
    const readout = () => el('probeReadout').textContent,
      f = (r, key, n, representation, unit) => {const {lo, hi} = TE.harmonicMap(r, key, n, representation).range; return app.fieldFormat(lo, hi, unit).text;};
    app.result = dc; setView(); el('results').hidden = false; app.drawResults(); // probe node 7: x = 0.5 mm, top edge
    assert.equal(el('probeReadout').hidden, false);
    assert.equal(readout(), 'Probe x = 0.5 mm, y = 1 mm · Temperature · DC = 300.02500 K · V = 1.000 mV'); // T spans 0.025 K, V 2 mV
    assert.equal(el('scaleMax').textContent, '300.02500'); assert.equal(el('scaleUnit').textContent, 'K');
    app.probe = 0; app.drawResults(); assert(readout().startsWith('Probe x = 0 mm, y = 0 mm'));
    // Cell fields: mean of the cells sharing the probe node (node 1 touches cells 0 and 1).
    assert.deepEqual(TE.probePhasor(dc, 'qx', 0, 1), {re: (dc.qx[0] + dc.qx[1]) / 2, im: 0});
    Object.assign(el('field'), {value: 'qx', selectedOptions: [{text: 'Heat flux qx'}]}); app.probe = 1; app.drawResults();
    assert(readout().includes(`Heat flux qx · DC = ${f(dc, 'qx', 0, 'amplitude', 'W/m²')((dc.qx[0] + dc.qx[1]) / 2)} · T = 300.01875 K · V = `), readout());
    // Periodic: same harmonic and representation as the map; no DC extras.
    app.result = ac; setView(); app.drawResults();
    assert.equal(readout(), `Probe x = 0.5 mm, y = 1 mm · Temperature · 2ω imaginary part = ${f(ac, 'temperature', 2, 'imaginary', 'K')(ac.harmonics.temperature[2][7].im)}`);
    el('representation').value = 'phase'; app.drawResults();
    assert(readout().endsWith(`2ω phase = ${app.fixed(app.phase(ac.harmonics.temperature[2][7]), .1)} °`), readout()); // 0.1° over a ±180° scale
    el('harmonic').value = '1'; app.drawResults(); // no 1ω temperature without Seebeck/TCR: masked like the map
    assert(readout().endsWith('1ω phase = — (below the phase threshold)'));
    for (const id of ['resultCanvas', 'profileCanvas']) el(id).getContext = () => ({clearRect: noop});
    app.clearResults(); assert.equal(el('probeReadout').hidden, true); assert.equal(readout(), '');
  });
  await check('Displayed numbers carry the digits the result resolves, not the full binary value', () => {
    assert.deepEqual([app.fmt(229.6061283), app.fmt(.02434741386), app.fmt(2e6), app.fmt(-1.2481e-4), app.fmt(0), app.fmt(-1e-20 * 0)], ['229.6', '0.02435', '2E6', '-1.248E-4', '0', '0']);
    const leg = app.rangeFormat(229.6061283, 300.1273); // a 70.5 K span: 0.01 K, both ends on the same digit
    assert.deepEqual([leg(229.6061283), leg(300.1273), leg(276.2344905)], ['229.61', '300.13', '276.23']);
    const small = app.rangeFormat(300, 300.0000124); // a 12 µK span keeps the digits that show it
    assert.deepEqual([small(300), small(300.0000124)], ['300.0000000', '300.0000124']);
    assert.equal(app.rangeFormat(300, 300)(300), '300'); // uniform field
    const V = app.fieldFormat(0, .05143, 'V'); // a voltage scale in mV
    assert.deepEqual([V.unit, V.format(0), V.text(.02434741386)], ['mV', '0', '24.35 mV']);
    const J = app.fieldFormat(-2.5e6, 2.5e6, 'A/m²'), phase = app.fieldFormat(-180, 180, '°');
    assert.deepEqual([J.text(1234567.89), J.text(-3e-9), phase.text(-17.2345)], ['1.235 MA/m²', '0 MA/m²', '-17.2 °']);
    assert.deepEqual([app.si(2, 'A'), app.si(.0514304, 'V'), app.si(1.0286e-1, 'W'), app.si(-4.2186e-5, 'V'), app.si(0, 'V'), app.si(300.12, 'K')],
      ['2 A', '51.43 mV', '102.9 mW', '-42.19 µV', '0 V', '300.1 K']);
    assert.deepEqual([app.fixed(1.0000001e-7, 1e-10), app.fixed(-4e-16, 5.1e-5)], ['1.000E-7', '0']); // E notation; noise below the last digit is 0
    assert.equal(app.tick(300.00012, 300, 300.0004), '300.00012'); // axis ticks: two significant digits of the span
  });
  await check('Colour scales of nodal fields span the nodal extremes', () => {
    const map = TE.harmonicMap(dc, 'temperature', 0);
    assert.equal(map.range.lo, 300); assert(Math.min(...map.values) > 300);
    assert.equal(map.range.hi, Math.max(...dc.temperature)); assert.deepEqual(TE.surfaceField(dc, 'temperature').range, map.range);
    app.result = dc; setView(); app.drawResults(); assert.equal(el('scaleMin').textContent, '300.00000'); // the last digit of the 0.025 K span
    assert.deepEqual(TE.harmonicMap(ac, 'temperature', 1, 'phase').range, {lo: -180, hi: 180});
  });
  await check('Sweep selection preserves harmonic, probe, representation and time fraction', () => {
    app.result = ac; setView(); const second = structuredClone(ac); second.frequency = 4; second.config.frequency = 4;
    app.sweepResult = {results: [ac, second]}; app.selectSweepPoint(1);
    assert.equal(app.result, second); assert.equal(el('harmonic').value, '2'); assert.equal(app.probe, 7);
    assert.equal(el('representation').value, 'imaginary'); assert.equal(el('profileTime').value, '16');
  });
  const dcFiles = await TE.completeResultsFiles(dc, {probe: 2}), acFiles = await TE.completeResultsFiles(ac, {probe: 7});
  await check('Exports include real and imaginary maps using shared rendering', () => {
    assert(acFiles.some(f => f.name === 'figures/temperature-1-real.svg'));
    assert(acFiles.some(f => f.name === 'figures/temperature-1-imaginary.svg'));
    assert(acFiles.find(f => f.name === 'report.html').data.includes('Complex nodal phasors are averaged'));
  });
  await check('Exports state the sign convention and the cycle diagnostics', () => {
    const report = acFiles.find(f => f.name === 'report.html').data, readme = acFiles.find(f => f.name === 'README.txt').data;
    assert(report.includes('terminal voltage U = V(source) − V(sink)') && report.includes('Cycle extrapolations') && report.includes('Terminal voltage tolerance (V)'));
    assert(readme.includes('Terminal voltage U = V(source) - V(sink)') && ac.convention.includes('V(source)-V(sink)'));
    assert.equal(JSON.parse(acFiles.find(f => f.name === 'manifest.json').data).formatVersion, 3);
  });
  const metadataFile = (kind = 'single', selectedIndex = 0, probe = 2) => ({name: 'project.json', data: JSON.stringify({
    format: 'thermoelectric-lab-project', version: TE.projectVersion, kind, selectedIndex, view: {probe}, bodeOptions: kind === 'sweep' ? bode : null
  })});
  await check('DC and AC project ZIPs restore exact data and probe', async () => {
    for (const [r, files, probe] of [[dc, dcFiles, 2], [ac, acFiles, 7]]) {
      const project = await TE.readProjectZip(await TE.zipFiles([...files, metadataFile('single', 0, probe)]));
      assert.deepEqual(project.result, r); assert.equal(project.view.probe, probe);
    }
  });
  const config = model(true); config.sweep = {enabled: true, min: 2, max: 4, points: 2, spacing: 'linear'};
  const results = []; TE.runSweep(config, m => {if (m.type === 'sweepPoint') results.push(m.result); if (m.type === 'sweepError') throw new Error(m.message);});
  const sweep = {config, results, frequencies: [2, 4], status: 'complete', message: 'Sweep completed.'};
  const sweepFiles = await app.sweepFiles(sweep, bode, results[0], 7);
  await check('Complete and stopped project sweeps import', async () => {
    const loaded = await TE.readProjectZip(await TE.zipFiles([...sweepFiles, metadataFile('sweep', 1, 7)])); assert.deepEqual(loaded.sweep, sweep);
    const stopped = {...sweep, results: [results[0]], status: 'stopped'};
    const loadedStopped = await TE.readProjectZip(await TE.zipFiles([...await app.sweepFiles(stopped, bode, results[0], 7), metadataFile('sweep', 0, 7)]));
    assert.equal(loadedStopped.sweep.results.length, 1); assert.equal(loadedStopped.sweep.status, 'stopped');
  });
  await check('Impedance is U/I with no phase correction', () => {
    for (const row of TE.bodeRows(results, {quantity: 'impedance'})) assert(Math.abs(row.magnitude - .01) < 1e-12 && Math.abs(row.phase) < 1e-9);
    for (const row of TE.bodeRows(results, {quantity: 'terminalVoltage', reference: 'current'})) assert(Math.abs(row.phase) < 1e-9);
  });
  const rc = {...await app.rcConfig(), sweep: {enabled: false}, frequency: 30};
  let rcRun;
  await check('Cycle extrapolation reaches the same periodic state in far fewer cycles', () => {
    const run = extrapolate => TE.from2DConfig(rc).solvePeriodic(30, {samples: 32, maxPeriods: 400, extrapolate});
    const fast = run(true), plain = run(false), a = fast.harmonics.terminalVoltage[1], b = plain.harmonics.terminalVoltage[1];
    assert(fast.periods <= 10 && plain.periods >= 50, `${fast.periods} vs ${plain.periods} cycles`);
    assert(fast.diagnostics.cycleExtrapolations >= 1 && plain.diagnostics.cycleExtrapolations === 0);
    assert(Math.hypot(a.re - b.re, a.im - b.im) / Math.hypot(b.re, b.im) < 1e-6);
    rcRun = TE.run2D(rc); // the application's path extrapolates by default
    assert(rcRun.converged && rcRun.periods <= 10 && rcRun.diagnostics.cycleExtrapolations >= 1, `run2D: ${rcRun.periods} cycles`);
    assert.deepEqual(TE.cycleExtrapolation([[0, 0], [1, 2], [1.5, 3]]).shift, [.5, 1]); // λ = 1/2: limit (2, 4)
    assert.equal(TE.cycleExtrapolation([[0], [1], [.5]]), null); // oscillating drift
    assert.equal(TE.cycleExtrapolation([[0], [1], [1.9996]]), null); // λ ≥ 0.9995: no reliable limit
    assert.equal(TE.cycleExtrapolation([[0], [1], [2]]), null); // λ = 1: a drift that does not decay
    assert.equal(TE.cycleExtrapolation([[0], [1], [1.999]]).factor, 200); // 0.995 ≤ λ < 0.9995: a capped, partial jump
    assert.equal(TE.cycleExtrapolation([[0, 0], [1, 0], [1, .5]]), null); // drift changes direction
  });
  await check('No extrapolation without a periodic state', () => {
    const c = model(true); c.maxPeriods = 10; for (const side of ['left', 'right', 'top', 'bottom']) c.thermal[side] = {kind: 'flux', value: 0};
    let last; assert.throws(() => TE.run2D(c, noop, r => {last = r;}), /Periodic state not reached/); // adiabatic: Joule heat accumulates
    assert.equal(last.periods, 10); assert.equal(last.diagnostics.cycleExtrapolations, 0);
  });
  await check('Terminal-voltage tolerance follows the largest Seebeck coefficient', () => {
    assert.equal(ac.diagnostics.harmonicVoltageAtol, 1e-12); // α = 0: floor
    assert(Math.abs(rcRun.diagnostics.harmonicVoltageAtol - 2e-4 * 2e-7) < 1e-25); // Bi₂Te₃ × temperature tolerance
  });
  await check('Archives without project.json are rejected for DC, AC and sweeps', async () => {
    for (const files of [dcFiles, acFiles, sweepFiles]) {
      await assert.rejects(() => TE.zipFiles(files).then(TE.readProjectZip), /not a supported project/);
    }
  });
  let newZip;
  await check('Actual UI ZIP export restores sweep, selected point and view', async () => {
    app.result = results[0]; app.sweepResult = sweep; setView(); app.bodeOptions = () => bode;
    app.download = (name, data) => {newZip = data;}; const view = app.captureResultView();
    await app.exportZip(); assert(newZip instanceof Blob, el('exportStatus').textContent);
    const loaded = await TE.readProjectZip(newZip); assert.equal(loaded.selected, 0); assert.deepEqual(loaded.view, view); assert.deepEqual(loaded.sweep, sweep);
    assert.deepEqual(loaded.bodeOptions, bode);
  });
  await check('Actual UI single-result project export round trip', async () => {
    app.result = dc; app.sweepResult = null; setView(); app.$('harmonic').value = '0';
    let zip; app.download = (name, data) => {zip = data;}; await app.exportZip();
    const loaded = await TE.readProjectZip(zip); assert.deepEqual(loaded.result, dc); assert.equal(loaded.sweep, null);
  });
  await check('UI import restores sweep and selection without running solver', async () => {
    const fill = app.fill, drawBode = app.drawBode, refresh = app.refreshSweepPoints;
    app.fill = noop; app.drawBode = noop; app.refreshSweepPoints = noop;
    el('projectFile').files = [newZip]; await app.importProject();
    assert.deepEqual(app.result, results[0]); assert.equal(el('sweepPoint').value, '0'); assert.equal(el('representation').value, 'imaginary');
    assert.equal(el('profileTime').value, '16'); assert.equal(app.probe, 7); assert.equal(app.importingProject, false);
    app.fill = fill; app.drawBode = drawBode; app.refreshSweepPoints = refresh;
  });
  await check('Bad input preserves the open project and unlocks import', async () => {
    const before = app.result; el('projectFile').files = [new Blob(['invalid zip'])]; await app.importProject();
    assert.equal(app.result, before); assert.equal(app.importingProject, false); assert(el('status').textContent.startsWith('Project import failed:'));
  });
  await check('Projects without results: saved at any time, reopened ready to run', async () => {
    const applyGeometry = app.applyGeometry, fill = app.fill; let zip;
    app.applyGeometry = () => (app.config = model()); app.fill = noop; app.download = (name, data) => {zip = data;};
    app.result = null; app.inputsChanged = false; await app.saveProject(); // nothing computed: model and settings only
    let loaded = await TE.readProjectZip(zip);
    assert.deepEqual(loaded.config, model()); assert.equal(loaded.result, null); assert.equal(loaded.sweep, null);
    assert(el('status').textContent.startsWith('Project saved without results'));
    app.result = dc; app.sweepResult = null; setView(); el('harmonic').value = '0'; await app.saveProject(); // current results: complete
    assert.deepEqual((await TE.readProjectZip(zip)).result, dc);
    app.inputsChanged = true; await app.saveProject(); // inputs edited after the run: model only again
    assert.equal((await TE.readProjectZip(zip)).result, null); assert(el('status').textContent.includes('inputs changed after the last run'));
    el('projectFile').files = [zip]; await app.importProject();
    assert.deepEqual(app.config, model()); assert.equal(app.result, null); assert.equal(el('resultEmpty').hidden, false);
    assert(el('status').textContent.startsWith('Imported project without results'), el('status').textContent);
    const mixed = [{name: 'project.json', data: JSON.stringify({format: 'thermoelectric-lab-project', version: TE.projectVersion, kind: 'model'})},
      {name: 'model.json', data: JSON.stringify(dc.config)}, {name: 'results.json', data: JSON.stringify(dc)}];
    await assert.rejects(() => TE.zipFiles(mixed).then(TE.readProjectZip), /Project kind disagrees/);
    app.applyGeometry = applyGeometry; app.fill = fill; app.inputsChanged = false;
  });
  const minimal = r => [metadataFile(), {name: 'model.json', data: JSON.stringify(r.config)}, {name: 'results.json', data: JSON.stringify(r)}];
  await check('Project saves keep controls locked, preserve their snapshots and report later edits accurately', async () => {
    for (const withResults of [false, true]) for (const fail of [false, true]) {
      const {app: a, context, el: e} = appContext({preset: 'layers', field: 'temperature', harmonic: '0', representation: 'amplitude',
        profileField: 'temperature', profileTime: '0', terminalTrace: 'voltage'});
      a.config = structuredClone(dc.config); a.result = withResults ? structuredClone(dc) : null;
      a.read = () => structuredClone(a.config);
      a.geometryInput = () => Object.fromEntries(['nx', 'ny', 'lx', 'ly', 'depth'].map(k => [k, a.config[k]]));
      let release, reject, files, zip, calls = 0;
      const zipFiles = context.TE.zipFiles;
      context.TE.zipFiles = entries => { files = entries; calls++; return new Promise((ok, bad) => {release = ok; reject = bad;}); };
      a.download = (name, blob) => {zip = blob;};
      a.notice('Project import failed: bad ZIP', true); await new Promise(resolve => queueMicrotask(resolve));
      const warnings = Number(e('logCount').textContent);
      const saving = a.saveProject();
      for (let i = 0; i < 10 && !release; i++) await new Promise(resolve => setTimeout(resolve, 0));
      assert(release, e('status').textContent);
      assert(a.exporting && e('save').disabled && e('preset').disabled && e('exportZip').disabled && e('run').disabled);
      assert(e('status').textContent.startsWith('Preparing '));
      a.validateUI(); assert(e('save').disabled, 'Validation must not unlock a pending save');
      a.setExports(true); assert(e('exportZip').disabled, 'Browsing a result must not unlock ZIP export');
      await a.saveProject(); assert.equal(calls, 1, 'A second click cannot start another save');
      const preset = a.presetShown; e('preset').value = 'joule'; await a.loadPreset(); assert.equal(e('preset').value, preset);
      const sigma = a.config.materials[0].sigma;
      a.config.materials[0].sigma *= 2; a.dirty(); a.validateUI();
      if (fail) reject(new Error('Test ZIP failure'));
      else release(await zipFiles(files));
      await saving; await new Promise(resolve => queueMicrotask(resolve));
      assert(!a.exporting && !e('save').disabled && !e('preset').disabled && !e('run').disabled);
      if (fail) {
        assert.equal(zip, undefined); assert(e('status').textContent.includes('failed: Test ZIP failure'));
        assert.equal(e('badge').className, 'error');
      } else {
        const saved = await context.TE.readProjectZip(zip);
        assert.equal(saved.config.materials[0].sigma, sigma);
        assert.equal(Boolean(saved.result), withResults);
        assert(e('status').textContent.includes('not included'), e('status').textContent);
        assert(!e('badge').classList.contains('error'));
        assert.equal(e('badge').textContent, withResults ? 'INPUTS CHANGED' : 'READY');
        assert.equal(Number(e('logCount').textContent), warnings, 'Preparation and a successful save must not add errors');
      }
    }
    const {app: a, context} = appContext(); a.result = dc; a.worker = {};
    context.TE.completeResultsFiles = () => {throw new Error('Must not export during a run');};
    await a.exportZip(); assert(!a.exporting);
  });
  await check('Only the current model and project versions are accepted', async () => {
    assert.equal(TE.default2D().version, TE.modelVersion);
    for (const bad of [{...model(), version: 1}, (({version, ...rest}) => rest)(model())]) assert.throws(() => TE.checkEditorModel(bad), /Unsupported model version/);
    const oldMetadata = {name: 'project.json', data: JSON.stringify({format: 'thermoelectric-lab-project', version: 1, kind: 'single', selectedIndex: 0, view: {probe: 2}, bodeOptions: null})};
    await assert.rejects(() => TE.zipFiles([oldMetadata, ...minimal(dc).slice(1)]).then(TE.readProjectZip), /Unsupported project/);
    const oldModel = structuredClone(dc); oldModel.config.version = 1;
    await assert.rejects(() => TE.zipFiles(minimal(oldModel)).then(TE.readProjectZip), /Unsupported model version/);
    const oldModelProject = [{name: 'project.json', data: JSON.stringify({format: 'thermoelectric-lab-project', version: TE.projectVersion, kind: 'model'})},
      {name: 'model.json', data: JSON.stringify({...model(), version: 1})}];
    el('projectFile').files = [await TE.zipFiles(oldModelProject)]; await app.importProject();
    assert(el('status').textContent.startsWith('Project import failed: Unsupported model version'));
  });
  await check('Malformed arrays, metadata, JSON properties and unknown boundary rejected', async () => {
    const bad = structuredClone(ac); bad.temperature[0].pop();
    await assert.rejects(() => TE.zipFiles(minimal(bad)).then(TE.readProjectZip), /dimensions/);
    const badC = structuredClone(dc); badC.config.thermal.evil = {kind: 'flux', value: 0};
    await assert.rejects(() => TE.zipFiles(minimal(badC)).then(TE.readProjectZip), /Unknown thermal/);
    await assert.rejects(() => TE.zipFiles([...minimal(dc).filter(f => f.name !== 'project.json'), {name: 'project.json', data: '{"format":"thermoelectric-lab-project","version":99,"kind":"single"}'}]).then(TE.readProjectZip), /Unsupported project/);
    await assert.rejects(() => TE.zipFiles([metadataFile(), {name: 'model.json', data: '{"__proto__":{}}'}, {name: 'results.json', data: '{}'}]).then(TE.readProjectZip), /Unsafe JSON/);
  });
  await check('Deflate-compressed projects import with bounded decompression', async () => {
    const source = new Uint8Array(await (await TE.zipFiles(minimal(dc), {compress: false})).arrayBuffer());
    const sv = new DataView(source.buffer), end = source.length - 22;
    let at = sv.getUint32(end + 16, true), offset = 0;
    const body = [], directory = [];
    for (let i = 0; i < sv.getUint16(end + 10, true); i++) {
      const nl = sv.getUint16(at + 28, true), local = sv.getUint32(at + 42, true), len = sv.getUint32(at + 24, true);
      const data = source.subarray(local + 30 + nl, local + 30 + nl + len);
      const compressed = require('node:zlib').deflateRawSync(data);
      const header = source.slice(local, local + 30 + nl), hv = new DataView(header.buffer);
      hv.setUint16(8, 8, true); hv.setUint32(18, compressed.length, true);
      const cd = source.slice(at, at + 46 + nl), cv = new DataView(cd.buffer);
      cv.setUint16(10, 8, true); cv.setUint32(20, compressed.length, true); cv.setUint32(42, offset, true);
      body.push(header, compressed); directory.push(cd); offset += header.length + compressed.length; at += cd.length;
    }
    const footer = source.slice(end), fv = new DataView(footer.buffer);
    fv.setUint32(12, directory.reduce((n, a) => n + a.length, 0), true); fv.setUint32(16, offset, true);
    const loaded = await TE.readProjectZip(new Blob([...body, ...directory, footer]));
    assert.deepEqual(loaded.result, dc);
  });
  await check('Traversal, duplicate paths, truncated archives and CRC damage rejected', async () => {
    await assert.rejects(() => TE.zipFiles([{name: '../model.json', data: '{}'}]).then(TE.readProjectZip), /Unsafe archive/);
    await assert.rejects(() => TE.zipFiles([{name: 'model.json', data: '{}'}, {name: 'model.json', data: '{}'}]).then(TE.readProjectZip), /Duplicate/);
    await assert.rejects(() => TE.readProjectZip(newZip.slice(0, newZip.size - 5)), /truncated/);
    const good = await TE.zipFiles(minimal(dc), {compress: false}); const bytes = new Uint8Array(await good.arrayBuffer()); bytes[30 + 'project.json'.length] ^= 1;
    await assert.rejects(() => TE.readProjectZip(new Blob([bytes])), /Corrupt/);
    // The same damage in a Deflate entry: the stream fails or the size or checksum disagrees, never a raw TypeError.
    const packed = new Uint8Array(await (await TE.zipFiles(minimal(dc))).arrayBuffer()); packed[30 + 'project.json'.length + 3] ^= 0x55;
    await assert.rejects(() => TE.readProjectZip(new Blob([packed])), /Corrupt archive data|size mismatch|exceeds its declared size/);
  });
  await check('Saved projects are Deflate-compressed, round-trip exactly, and fall back to stored entries', async () => {
    const files = [...await TE.completeResultsFiles(ac, {probe: 2}), metadataFile('single', 0, 2)],
      raw = files.reduce((n, f) => n + new Blob([f.data]).size, 0),
      zip = await TE.zipFiles(files), stored = await TE.zipFiles(files, {compress: false});
    assert(stored.size > raw && zip.size < raw / 2, `compressed ${zip.size} of ${raw} bytes`);
    assert.deepEqual((await TE.readProjectZip(zip)).result, (await TE.readProjectZip(stored)).result);
    assert.deepEqual((await TE.readProjectZip(zip)).result, JSON.parse(JSON.stringify(ac)));
    // Central directory: method 8 for entries that shrink, 0 for those that do not (an empty-ish or random one).
    const methods = async blob => {
      const b = new Uint8Array(await blob.arrayBuffer()), v = new DataView(b.buffer), out = {};
      for (let i = 0; i + 46 <= b.length; i++) if (v.getUint32(i, true) === 0x02014b50) out[new TextDecoder().decode(b.subarray(i + 46, i + 46 + v.getUint16(i + 28, true)))] = v.getUint16(i + 10, true);
      return out;
    };
    const noise = require('node:crypto').randomFillSync(new Uint8Array(4096));
    const mixed = await methods(await TE.zipFiles([{name: 'text.csv', data: '0.5,0.5,0.5\r\n'.repeat(500)}, {name: 'noise.bin', data: new Blob([noise])}, {name: 'tiny.txt', data: 'x'}]));
    assert.deepEqual(mixed, {'text.csv': 8, 'noise.bin': 0, 'tiny.txt': 0});
    assert(Object.values(await methods(stored)).every(m => m === 0));
    // Without CompressionStream the archive is stored and still imports.
    const native = globalThis.CompressionStream;
    try {
      globalThis.CompressionStream = undefined;
      const fallback = await TE.zipFiles(files);
      assert.equal(fallback.size, stored.size);
      assert.deepEqual((await TE.readProjectZip(fallback)).result, JSON.parse(JSON.stringify(ac)));
    } finally { globalThis.CompressionStream = native; }
  });
  // ---- 3D: magnetic field Bz perpendicular to the plane ----
  const hallBar = ({B = 1, mat = {}, nx = 60, ny = 12, L = 10e-3, W = 1e-3, t = .5e-3, thermal, electrical} = {}) => {
    const c = model(); const flux = () => ({kind: 'flux', value: 0});
    Object.assign(c, {nx, ny, lx: L, ly: W, depth: t, materialMap: Array(nx * ny).fill(0), magneticField: B,
      materials: [{name: 'm', color: '#73d8d0', rho: 5000, Cp: 300, k: 1.5, sigma: 160, beta: 0, alpha: 0, alphaSlope: 0, ...mat}],
      thermal: thermal ?? {left: {kind: 'temperature', value: 300}, right: {kind: 'temperature', value: 300}, top: flux(), bottom: flux()},
      electrical: electrical ?? {kind: 'current', value: {bias: 1e-3, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]}});
    return c;
  };
  const at = (c, x, y) => Math.round(y * c.ny) * (c.nx + 1) + Math.round(x * c.nx);
  const oddInB = (make, f) => (f(TE.run2D(make(1))) - f(TE.run2D(make(-1)))) / 2;
  const close = (a, b, rel, label) => assert(Math.abs(a - b) <= rel * Math.abs(b), `${label}: ${a} vs ${b}`);
  await check('3D: banded direct solver matches dense elimination on non-symmetric systems', () => {
    let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (const [nx, ny] of [[7, 3], [3, 6]]) {
      const mesh = new TE.Mesh2D({nx, ny, lx: 1, ly: 1}), K = new Float64Array(16 * mesh.cells.length);
      mesh.cells.forEach((cell, c) => { for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) K[16 * c + 4 * p + q] = (p === q ? 3 : -1) + (p !== q ? 2 * (rnd() - .5) : 0); });
      const fixed = new Map([[0, 1], [mesh.n - 1, -1]]), rhs = Array.from({length: mesh.n}, () => rnd() - .5), x = TE.cellSystem(mesh, K, Array(mesh.n).fill(0), fixed)(rhs, fixed);
      const out = Array(mesh.n).fill(0); // residual K·x − rhs at the free nodes
      mesh.cells.forEach((cell, c) => { for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) out[cell.nodes[p]] += K[16 * c + 4 * p + q] * x[cell.nodes[q]]; });
      for (let i = 0; i < mesh.n; i++) if (!fixed.has(i)) assert(Math.abs(out[i] - rhs[i]) < 1e-12);
    }
  });
  await check('3D: with Bz = 0 the magnetic code paths stay off and results are unchanged', () => {
    const plain = TE.run2D(hallBar({B: 0, mat: {}})), withCoefficients = TE.run2D(hallBar({B: 0, mat: {hall: -6e-4, nernst: 1e-4, righiLeduc: .01, magnetoresistance: .1}}));
    assert.deepEqual({...withCoefficients, config: null}, {...plain, config: null});
    const s = TE.from2DConfig(hallBar({B: 0, mat: {hall: -6e-4, nernst: 1e-4, righiLeduc: .01}}));
    assert(!s.hallActive && !s.nernstActive && !s.righiLeducActive);
    assert.deepEqual({...TE.run2D(hallBar({B: 1, mat: {}})), config: null}, {...plain, config: null}); // field without coefficients
  });
  await check('3D: Hall bar and van der Pauw give R_H·I·B/t', () => {
    const RH = -6.24e-4, bar = TE.run2D(hallBar({mat: {hall: RH}}));
    close(TE.hallVoltage(bar).value, RH * 1e-3 * 1 / .5e-3, 1e-6, 'Hall bar');
    const vdp = B => hallBar({B, nx: 39, ny: 39, L: 5e-3, W: 5e-3, mat: {hall: 3e-4},
      electrical: {kind: 'current', value: {bias: 1e-3, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, .06], sinkRange: [.94, 1]}});
    const c = vdp(1), dV = oddInB(vdp, r => r.voltage[at(c, 1, 0)] - r.voltage[at(c, 0, 1)]);
    close(dV, 3e-4 * 1e-3 * 1 / .5e-3, .01, 'van der Pauw');
  });
  await check('3D: Nernst, Ettingshausen and Righi–Leduc match their analytic transverse responses', () => {
    const gradient = {left: {kind: 'temperature', value: 310}, right: {kind: 'temperature', value: 290}, top: {kind: 'flux', value: 0}, bottom: {kind: 'flux', value: 0}},
      open = {kind: 'open_circuit', value: 0, sourceSide: 'bottom', sinkSide: 'bottom', sourceRange: [0, .03], sinkRange: [.97, 1]}, g = -20 / 10e-3;
    const nernst = B => hallBar({B, mat: {nernst: 1e-4}, thermal: gradient, electrical: open}), cn = nernst(1);
    close(oddInB(nernst, r => r.voltage[at(cn, .5, 0)] - r.voltage[at(cn, .5, 1)]), 1e-4 * g * 1e-3, 1e-4, 'Nernst');
    const rl = B => hallBar({B, mat: {righiLeduc: .01}, thermal: gradient, electrical: open});
    close(oddInB(rl, r => r.temperature[at(cn, .5, 1)] - r.temperature[at(cn, .5, 0)]), .01 * g * 1e-3, 1e-4, 'Righi–Leduc');
    const ett = B => hallBar({B, mat: {nernst: 1e-4, sigma: 1e5}, electrical: {kind: 'current', value: {bias: .01, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]}});
    let Tm; const dT = oddInB(ett, r => { Tm = (r.temperature[at(cn, .5, 1)] + r.temperature[at(cn, .5, 0)]) / 2; return r.temperature[at(cn, .5, 1)] - r.temperature[at(cn, .5, 0)]; });
    close(dT, Tm * 1e-4 * (.01 / (1e-3 * .5e-3)) * 1e-3 / 1.5, 1e-4, 'Ettingshausen (Bridgman P = TN/κ)');
    // Rotated: vertical bar with the gradient or current along y exercises the x-link transverse terms.
    const vertical = (B, mat, thermal, electrical) => hallBar({B, nx: 12, ny: 60, L: 1e-3, W: 10e-3, mat, thermal, electrical});
    const gy = {bottom: {kind: 'temperature', value: 310}, top: {kind: 'temperature', value: 290}, left: {kind: 'flux', value: 0}, right: {kind: 'flux', value: 0}},
      openY = {kind: 'open_circuit', value: 0, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, .03], sinkRange: [0, .03]}, cv = vertical(1, {}, gy, openY);
    close(oddInB(B => vertical(B, {nernst: 1e-4}, gy, openY), r => r.voltage[at(cv, 0, .5)] - r.voltage[at(cv, 1, .5)]), -1e-4 * g * 1e-3, 1e-4, 'Nernst, gradient along y');
    close(oddInB(B => vertical(B, {righiLeduc: .01}, gy, openY), r => r.temperature[at(cv, 1, .5)] - r.temperature[at(cv, 0, .5)]), -.01 * g * 1e-3, 1e-4, 'Righi–Leduc, gradient along y');
    const upward = {kind: 'current', value: {bias: .01, amplitude: 0, phase: 0}, sourceSide: 'bottom', sinkSide: 'top', sourceRange: [0, 1], sinkRange: [0, 1]},
      ends = {bottom: {kind: 'temperature', value: 300}, top: {kind: 'temperature', value: 300}, left: {kind: 'flux', value: 0}, right: {kind: 'flux', value: 0}};
    const dTx = oddInB(B => vertical(B, {nernst: 1e-4, sigma: 1e5}, ends, upward), r => { Tm = (r.temperature[at(cv, 1, .5)] + r.temperature[at(cv, 0, .5)]) / 2; return r.temperature[at(cv, 1, .5)] - r.temperature[at(cv, 0, .5)]; });
    close(dTx, -Tm * 1e-4 * (.01 / (1e-3 * .5e-3)) * 1e-3 / 1.5, 1e-4, 'Ettingshausen, current along y');
  });
  await check('3D: Onsager symmetry, energy balance and strong Hall angles', () => {
    const narrow = B => hallBar({B, nx: 20, ny: 20, L: 2e-3, W: 2e-3, mat: {hall: -1e-4, sigma: 7e4},
      electrical: {kind: 'current', value: {bias: 1e-3, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [.2, .5], sinkRange: [.3, .9]}});
    close(TE.run2D(narrow(.5)).terminalVoltage, TE.run2D(narrow(-.5)).terminalVoltage, 1e-12, 'two-terminal R(B) = R(−B)');
    const all = TE.run2D(hallBar({B: 2, nx: 40, ny: 8, L: 5e-3, mat: {sigma: 1e5, beta: .002, alpha: 2e-4, alphaSlope: 2e-7, hall: 5e-5, nernst: 5e-5, righiLeduc: .02, magnetoresistance: .05},
      electrical: {kind: 'current', value: {bias: .02, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]}}));
    assert(Math.abs(all.energyResidual) < 1e-9 * Math.max(1, all.electricalPower * 1e6), 'energy residual ' + all.energyResidual);
    const mr = B => TE.run2D(hallBar({B, mat: {magnetoresistance: .1}})).terminalVoltage; // no Hall: ρ·(1 + m·B²) exactly
    close(mr(2), 1.4 * mr(0), 1e-9, 'magnetoresistance');
    const strong = TE.run2D(hallBar({B: 1, nx: 60, ny: 6, mat: {hall: -1e-4, sigma: 7e4}})); // μB = 7
    close(TE.hallVoltage(strong).value, -1e-4 * 1e-3 / .5e-3, 1e-4, 'Hall voltage at μB = 7');
  });
  await check('3D: magnetic inputs are validated', () => {
    const issues = c => TE.validate2DConfig(c).map(i => i.path);
    assert(issues(hallBar({B: 150})).includes('magneticField'));
    assert(issues(hallBar({mat: {hall: NaN}})).includes('materials.0.hall'));
    assert(issues(hallBar({B: 2, mat: {magnetoresistance: -.5}})).includes('materials.0.magnetoresistance')); // 1 + m·B² ≤ 0
    assert(issues({...hallBar(), hallProbes: {plus: {x: 1.2, y: 0}, minus: {x: .5, y: 1}}}).includes('hallProbes.plus'));
    assert(issues({...hallBar(), hallProbes: {plus: {x: .5, y: .5}, minus: {x: .501, y: .5}}}).includes('hallProbes.minus')); // same node
    assert.equal(issues(hallBar()).length, 0);
  });
  await check('3D: Hall voltage reaches results, Bode rows, reports and CSV', async () => {
    const cfg = {...hallBar({nx: 24, ny: 4, mat: {hall: -6.24e-4}}), mode: 'periodic', frequency: 2, samples: 64,
      electrical: {kind: 'current', value: {bias: 0, amplitude: 1e-3, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]}};
    const r = TE.run2D(cfg), h1 = TE.hallVoltage(r).harmonics[1];
    close(Math.hypot(h1.re, h1.im), 6.24e-4 * 1e-3 / .5e-3, 1e-3, 'AC Hall amplitude');
    const row = TE.bodeRows([r], {quantity: 'hallVoltage', reference: 'drive'})[0];
    close(row.magnitude, 6.24e-4 * 1e-3 / .5e-3, 1e-3, 'Bode Hall magnitude'); assert(Math.abs(Math.abs(row.phase) - 180) < .01 && row.unit === 'V');
    const files = await TE.completeResultsFiles(r, {probe: 0}), report = files.find(f => f.name === 'report.html').data;
    assert(report.includes('Hall voltage V(P+) − V(P−)') && report.includes('Magnetic field Bz (T)') && report.includes('Hall R_H m³/C'));
    assert((await files.find(f => f.name === 'terminal.csv').data.text()).startsWith('sample,time_in_cycle_s,absolute_time_s,voltage_V,current_A,hall_voltage_V'));
    TE.validateProjectBode({...bode, quantity: 'hallVoltage'});
  });
  await check('Cu / BiTe / Cu leg (startup example): cold junction matches the cooler balance; the other examples keep their setups', async () => {
    // Constant properties: α·Tc·I = I²R/2 + I²R_Cu + K(Th − Tc), with the Joule heat of the insulated copper contact
    // and Th the computed hot-junction temperature (the right contact conducts the heat to 300 K).
    const c = TE.default2D(); for (const m of c.materials) Object.assign(m, {beta: 0, alphaSlope: 0});
    const r = TE.run2D(c), row = 4 * (c.nx + 1), Tc = r.temperature[row + 4], Th = r.temperature[row + 20];
    const I = 2, a = 2e-4, R = 2e-3 / (1e5 * 1e-6), Rcu = 5e-4 / (TE.libraryCopper.sigma * 1e-6), K = 1.5e-6 / 2e-3;
    close(Tc, (K * Th + I * I * (R / 2 + Rcu)) / (K + a * I), 2e-5, 'cold junction');
    assert(Math.abs(r.temperature[row] - Tc) < .01 && Th > 300 && Th < 300.2 && Math.abs(r.energyResidual) < 1e-8);
    const full = TE.run2D(TE.default2D()); // with β and α′: the example as shipped
    assert(Math.min(...full.temperature) > 225 && Math.min(...full.temperature) < 235 && full.terminalVoltage > 0);
    const {app: a2, el: e} = appContext({preset: 'layers'});
    assert.equal(a2.config.description, TE.default2D().description);
    for (const p of ['spreading', 'joule', 'nonlinear', 'seebeck']) {
      e('preset').value = p; await a2.loadPreset();
      const m = a2.config;
      assert(m.description?.length > 0, p); assert.equal(m.thermal.left.kind, 'temperature', p); assert.equal(TE.validate2DConfig(m).length, 0, p);
      assert.equal(m.mode, ['joule', 'nonlinear'].includes(p) ? 'periodic' : 'steady', p);
    }
  });
  await check('Every example displays its own description in the help tooltip', async () => {
    const {app: a, el: e} = appContext({preset: 'layers'}), descriptions = new Set();
    for (const p of ['dc', 'layers', 'spreading', 'joule', 'nonlinear', 'seebeck', 'module', 'rc', 'hall', 'hall-pge', 'film']) {
      e('preset').value = p; await a.loadPreset();
      assert.equal(e('preset').value, p, p);
      assert(a.config.description?.length > 0, p);
      assert.equal(e('modelNote').textContent, a.config.description, p);
      assert.equal(e('modelNote').hidden, false, p);
      assert.equal(e('presetHelp').hidden, false, p);
      assert(!descriptions.has(a.config.description), p);
      descriptions.add(a.config.description);
    }
  });
  await check('Ge thin film: corner measurement recovers library resistivity, current reversal and thickness scaling', async () => {
    const {app: a, el: e} = appContext({preset: 'layers'});
    e('preset').value = 'film'; await a.loadPreset();
    const c = a.config, record = JSON.parse(fs.readFileSync(path.join(root, 'lib', 'Ge_p_reference.json'), 'utf8'));
    assert.equal(e('preset').value, 'film');
    assert.deepEqual(JSON.parse(JSON.stringify(c.materials[0])), record.material);
    assert.equal(TE.validate2DConfig(c).length, 0);
    const r = TE.run2D(c), dv = TE.hallVoltage(r).value,
      inferred = Math.PI / Math.log(2) * dv / r.current * c.depth;
    assert(r.converged && dv > 0);
    close(inferred, 1 / c.materials[0].sigma, .01, 'van der Pauw resistivity');
    a.accept(r);
    assert.equal(e('fourTerminalReadout').hidden, false);
    assert(e('fourTerminalReadout').textContent.includes(a.si(dv, 'V')));
    assert(e('fourTerminalReadout').textContent.includes(a.si(dv / r.current, 'Ω')));
    assert.equal(e('hMetric').textContent, '—'); // zero-field voltage is not labelled Hall
    const report = TE.resultReport(r).html, shown = value => String(Number(value.toPrecision(6)));
    assert(report.includes('<td>Voltage probes ΔV = V(P+) − V(P−) (V)</td><td>' + shown(dv) + '</td>'));
    assert(report.includes('<td>Four-terminal resistance R₄ = ΔV/I (Ω)</td><td>' + shown(dv / r.current) + '</td>'));
    const reversed = structuredClone(c); reversed.electrical.value.bias *= -1;
    close(TE.hallVoltage(TE.run2D(reversed)).value, -dv, 1e-5, 'current reversal');
    const thicker = structuredClone(c); thicker.depth *= 2;
    close(TE.hallVoltage(TE.run2D(thicker)).value, dv / 2, 1e-5, 'thickness scaling');
  });
  await check('Joule heating with contacts: parabola without substrate, cosh fin profile with it', async () => {
    const {app: a2, el: e} = appContext({preset: 'layers'}); e('preset').value = 'dc'; await a2.loadPreset();
    const c = a2.config, q = (.4 / (c.ly * c.depth)) ** 2 / 1e5, L = 2e-3, k = 2, h = c.thermal.bottom.h;
    const mid = r => (r.temperature[c.nx / 2] + r.temperature[c.nx + 1 + c.nx / 2]) / 2 - 300; // mean over the thickness
    const noSubstrate = structuredClone(c); noSubstrate.thermal.bottom.h = 0;
    close(mid(TE.run2D(noSubstrate)), q * L * L / (8 * k), 5e-3, 'parabola');
    const r = TE.run2D(c), m = Math.sqrt(h / (k * c.ly));
    close(mid(r), q * c.ly / h * (1 - 1 / Math.cosh(m * L / 2)), 1.5e-2, 'fin');
    let substrate = 0; const dx = c.lx / c.nx;
    for (let i = 0; i <= c.nx; i++) substrate += h * (r.temperature[i] - 300) * (i === 0 || i === c.nx ? dx / 2 : dx) * c.depth;
    close(substrate / r.electricalPower, 1 - Math.tanh(m * L / 2) / (m * L / 2), 1e-2, 'share of the heat through the substrate');
  });
  await check('3D: a strong Ettingshausen cooler converges; the second-law limit σN²B²T/κ < 1 is enforced', () => {
    // Current along x in Bz = 1 T pumps heat across y; bottom at 300 K, top insulated. N·B = 200 µV/K with
    // σ = 1E5 S/m and κ = 1.5 W/(m K): figure of merit 0.8 at 300 K. Plain Picard contracts by only 0.8 per
    // iteration here and failed from 0.5 A; implicit Ettingshausen flows and Anderson acceleration converge.
    const flux = () => ({kind: 'flux', value: {bias: 0, amplitude: 0, phase: 0}, h: 0});
    const cooler = (I, B = 1) => ({...TE.default2D(), description: undefined, mode: 'steady', nx: 16, ny: 16, lx: 4e-3, ly: 1.6e-3, depth: 1e-3, magneticField: B,
      materials: [{name: 'E', color: '#73d8d0', rho: 7700, Cp: 150, k: 1.5, sigma: 1e5, alpha: 0, beta: 0, alphaSlope: 0, hall: 0, nernst: 2e-4, righiLeduc: 0, magnetoresistance: 0}],
      materialMap: Array(256).fill(0), thermal: {left: flux(), right: flux(), top: flux(), bottom: {kind: 'temperature', value: {bias: 300, amplitude: 0, phase: 0}, h: 0}},
      electrical: {kind: 'current', value: {bias: I, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]}});
    assert.equal(TE.validate2DConfig(cooler(1)).length, 0);
    for (const [I, top] of [[-1, 263.33], [.5, 320.83], [1, 343.33], [1.5, 367.5]]) { // below the limit: Z_E·T = 0.8·T/300 K < 1
      const r = TE.run2D(cooler(I));
      close(r.temperature[16 * 17 + 8], top, 1e-4, `top at ${I} A`);
      assert(r.diagnostics.iterations < 80 && Math.abs(r.energyResidual) < 1e-9, `${I} A: ${r.diagnostics.iterations} iterations`);
    }
    // Above 1 the entropy production is no longer positive: rejected before the run, explained after.
    assert(TE.validate2DConfig(cooler(1, 1.3)).some(i => i.path === 'materials.0.nernst' && /figure of merit/.test(i.message)));
    assert.throws(() => TE.run2D(cooler(4)), /Ettingshausen figure of merit .* ≥ 1/); // no convergence
    assert.throws(() => TE.run2D(cooler(2)), /At 393\.3 K, E has an Ettingshausen figure of merit σN²B²T\/κ = 1\.05 ≥ 1/); // converged past the limit
    // The limit is N²B²T/(ρ′κ): Hall and Seebeck terms cancel, magnetoresistance enters ρ′; B = 0 or N = 0 gives no limit.
    close(TE.ettingshausenMerit(1e-5, 1.5, {nernst: 2e-4}, 300, 1), .8, 1e-12, 'σN²B²T/κ');
    assert.equal(TE.ettingshausenMerit(1e-5, 1.5, {nernst: 2e-4}, 300, 0), 0);
    assert.equal(TE.ettingshausenMerit(1e-5, 1.5, {hall: 1e-4}, 300, 1), 0);
    close(TE.ettingshausenMerit(1e-5, 1.5, {nernst: 2e-4, hall: 1e-4, magnetoresistance: 1}, 300, 1), .4, 1e-12, 'ρ′ = ρ(1 + mB²)');
  });
  await check('Review items: electrical errors in a field, map check, electrode bars, closed report plots, one-point Bode, decades', async () => {
    // A failed banded solve in a field explains itself like the solve without field.
    const hall = {...model(), magneticField: 1}; hall.materials = [{...hall.materials[0], hall: 1e-4}];
    const solver = TE.from2DConfig(hall), T = solver.initial(), cellSystem = TE.cellSystem;
    TE.cellSystem = () => { throw new Error('Singular linear system: check that the domain is anchored.'); };
    try { assert.throws(() => solver.electric(T, solver.properties(T).p, 0), /^Error: Electrical solve failed .*Move the electrode onto a conductor/); }
    finally { TE.cellSystem = cellSystem; }
    // An invalid Nx or Ny is reported once, without a second error about the material map.
    for (const [nx, ny] of [[1, 1], [2, 0], [200, 200]]) {
      const paths = TE.validate2DConfig({...model(), nx, ny}).map(i => i.path);
      assert(paths.some(p => p === 'nx' || p === 'ny') && !paths.includes('materialMap'), `${nx} × ${ny}: ${paths}`);
    }
    assert(TE.validate2DConfig({...model(), materialMap: [0, 0, 0]}).some(i => i.path === 'materialMap')); // a valid mesh still checks it
    // Drawn electrode bars cover exactly the solver's electrode nodes, also for ranges a hair off a node.
    for (const [count, range] of [[10, [.3 + 5e-12, 1]], [10, [.3 + 5e-13, .7 - 5e-13]], [7, [0, 1]], [64, [.45, .55]]]) {
      const c = {...model(), nx: count, ny: 2, materialMap: Array(2 * count).fill(0)}, mesh = TE.from2DConfig({...c, electrical: {...c.electrical, sourceSide: 'bottom', sourceRange: range, sinkSide: 'top', sinkRange: [0, 1]}}).mesh;
      const nodes = mesh.electrode('bottom', range), [a, b] = TE.electrodeExtent(count, range);
      assert.deepEqual([a, b], [Math.min(...nodes) / count, Math.max(...nodes) / count], JSON.stringify(range));
    }
    assert.equal(TE.electrodeExtent(10, [.31, .39]), null);
    // Report plots of a converged cycle are closed at t = 1/f (0.5 s at 2 Hz), as on the page.
    const voltage = TE.resultReport(ac).figures.find(f => f.name === 'figures/terminal-voltage.svg').data;
    assert(voltage.includes('>0.5</text>') && !voltage.includes('0.492188'), 'closed cycle');
    // A Bode plot with one point shows one frequency tick, mid-axis.
    const one = app.bodeSvg([{frequency: 3, magnitude: 1, phase: 0, unit: 'V'}], 'magnitude', {colors: {text: '#000', grid: '#ccc', line: '#00f', point: '#00f', background: '#fff'}});
    assert.equal((one.match(/>3<\/text>/g) || []).length, 1);
    // Rounding to a power of ten keeps its decade.
    assert.deepEqual([app.fixed(9.99999e-6, 1e-10), app.fixed(-9.9999996e-4, 1e-10), app.fixed(99999.6, 1)], ['1.00000E-5', '-0.0010000000', '1.00000E5']);
  });
  await check('3D: the Hall bar example loads, validates and shows R_H·I·B/t', async () => {
    const {context, app: a, el: e} = appContext({preset: 'layers'});
    e('preset').value = 'hall'; await a.loadPreset();
    assert.equal(e('preset').value, 'hall'); assert.equal(context.TE.validate2DConfig(a.config).length, 0);
    const r = context.TE.run2D(a.config);
    close(context.TE.hallVoltage(r).value, -6.24e-4 * 1e-3 * 1 / .0005, 1e-4, 'example Hall voltage');
    a.accept(r);
    assert.equal(e('hMetric').textContent, '-1.248 mV'); assert(e('hNote').textContent.includes('Bz = 1 T'));
  });
  await check('Material library: every lib/ file parses and validates; built-in copies equal their files', () => {
    const lib = path.join(root, 'lib'), files = JSON.parse(fs.readFileSync(path.join(lib, 'index.json'), 'utf8')).files;
    assert(files.length >= 17 && files.includes('Si_n_1e15.json') && files.includes('Ge_p_1e19.json'));
    for (const file of files) {
      const m = app.parseMaterialJson(fs.readFileSync(path.join(lib, file), 'utf8'));
      assert(['hall', 'nernst', 'righiLeduc', 'magnetoresistance'].every(k => Number.isFinite(m[k])), file + ': magnetic coefficients');
      const c = {...model(), magneticField: 1, materials: [m]};
      assert.equal(TE.validate2DConfig(c).filter(i => i.path.startsWith('materials')).length, 0, file);
    }
    for (const [file, [, copy]] of Object.entries(app.libraryCopies)) {
      const m = app.parseMaterialJson(fs.readFileSync(path.join(lib, file), 'utf8'));
      for (const key of ['name', 'rho', 'Cp', 'k', 'sigma', 'alpha', 'beta', 'alphaSlope', 'hall', 'nernst', 'righiLeduc', 'magnetoresistance', 'color']) assert.equal(copy[key], m[key], file + ' ' + key);
    }
  });
  await check('3D: coupled effects in a bismuth Hall bar add up as the equations state', () => {
    const bi = app.parseMaterialJson(fs.readFileSync(path.join(root, 'lib', 'Bismuth.json'), 'utf8'));
    const make = mat => hallBar({nx: 64, ny: 8, L: .008, W: .001, mat, B: 1}), c = make(bi), mid = (x, y) => Math.round(y * c.ny) * (c.nx + 1) + Math.round(x * c.nx);
    const fullBi = m => ({...make(m), materials: [m]}), r = TE.run2D(fullBi(bi)), VH = TE.hallVoltage(r).value;
    const dTy = r.temperature[mid(.5, 1)] - r.temperature[mid(.5, 0)], RHIBt = bi.hall * 1e-3 * 1 / .5e-3;
    close(VH, RHIBt + bi.alpha * dTy, 2e-3, 'V_H = R_H·I·B/t + α·ΔT (Ettingshausen error)');
    const dTx = (r.temperature[mid(.5 + 2 / 64, .5)] - r.temperature[mid(.5 - 2 / 64, .5)]) / (4 / 64 * .008), T = (r.temperature[mid(.5, 1)] + r.temperature[mid(.5, 0)]) / 2;
    close(dTy / .001, T * bi.nernst * 1 * 2000 / bi.k + bi.righiLeduc * 1 * dTx, 1e-3, '∂T/∂y = T·N·B·J/κ + S·B·∂T/∂x');
    close(TE.hallVoltage(TE.run2D(fullBi({...bi, nernst: 0}))).value, RHIBt, 1e-4, 'without Nernst, V_H = R_H·I·B/t');
    close(r.electricalPower, r.terminalVoltage * r.current, 1e-12, 'P = U·I'); assert(Math.abs(r.energyResidual) < 1e-12);
  });
  await check('Material buttons keep the 12-material limit after a run', () => {
    const saved = app.config;
    app.config = {...model(), materials: Array.from({length: 12}, (_, i) => ({...model().materials[0], name: 'M' + i}))};
    app.updateMaterialCap(); app.lock(true); app.lock(false);
    for (const id of ['addMaterial', 'materialFilesButton', 'presetMaterial']) assert.equal(el(id).disabled, true, id);
    app.config = saved; app.updateMaterialCap(); app.lock(true); // below the limit: locked only while running
    for (const id of ['addMaterial', 'materialFilesButton', 'presetMaterial']) assert.equal(el(id).disabled, true, id);
    app.lock(false);
    for (const id of ['addMaterial', 'materialFilesButton', 'presetMaterial']) assert.equal(el(id).disabled, false, id);
  });
  await check('app.js starts; the Example selector shows Custom once the model changes', async () => {
    const {context, app: a, el: e} = appContext({preset: 'layers'});
    assert.equal(context.TE_APP_READY, true); assert.equal(a.presetShown, 'layers');
    a.dirty(); assert.equal(e('preset').value, 'custom'); // any edit
    e('preset').value = 'rc'; await a.loadPreset(); // examples built from library materials (built-in copies here)
    assert.equal(e('preset').value, 'rc'); assert.equal(a.config.sweep.enabled, true); a.dirty();
    e('preset').value = 'dc'; await a.loadPreset(); // choosing an example loads it and names it
    assert.equal(e('preset').value, 'dc'); assert.equal(a.config.ny, 1);
    e('preset').value = 'module'; a.moduleConfig = () => Promise.reject(new Error('offline'));
    await a.loadPreset(); // a failed load leaves the selector as it was
    assert.equal(e('preset').value, 'dc'); assert(e('status').textContent.startsWith('Could not load the example'));
    const zip = await context.TE.zipFiles([{name: 'project.json', data: JSON.stringify({format: 'thermoelectric-lab-project', version: context.TE.projectVersion, kind: 'model'})},
      {name: 'model.json', data: JSON.stringify(model())}]);
    e('projectFile').files = [zip]; await a.importProject(); // opening a project
    assert.equal(e('preset').value, 'custom'); assert(e('status').textContent.startsWith('Imported project without results'));
  });
  await check('HTML script paths, cache-busting version tags, static IDs and README examples table are consistent', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]); assert.equal(ids.length, new Set(ids).size);
    for (const m of html.matchAll(/<script src="([^"?]+)(?:\?v=[\w.]+)?"/g)) assert(fs.existsSync(path.join(root, m[1])), m[1]); // ?v= busts browser caches
    // Every stylesheet and script tag in index.html must carry the exact same ?v= version as .about and README.md.
    const assetTags = [...html.matchAll(/(?:<script[^>]+src|<link[^>]+href)="([^"]+)"/g)].map(m => m[1]);
    assert.equal(assetTags.length, 19);
    const versions = assetTags.map(u => u.match(/\?v=([\w.]+)$/)?.[1]);
    assert(versions.every(Boolean), 'Every asset URL in index.html must include ?v=');
    assert.equal(new Set(versions).size, 1, 'Mismatched ?v= tags in index.html: ' + versions.join(', '));
    const aboutVersion = html.match(/TE-3D · v ([\w.]+)/)?.[1];
    assert.equal(aboutVersion, versions[0], '.about version differs from ?v=');
    assert(readme.includes(`assets/core.js?v=${versions[0]}`), 'README.md ?v= example out of sync with index.html');
    // Every built-in example option in #preset (except status-only Custom) must appear in README.md's Examples table.
    const presetSection = html.match(/<select id="preset"[^>]*>(.*?)<\/select>/s)?.[1] ?? '';
    for (const [, val, rawLabel] of presetSection.matchAll(/<option value="([^"]+)"[^>]*>([^<]+)<\/option>/g)) {
      if (val === 'custom') continue;
      const label = rawLabel.replaceAll('&amp;', '&');
      assert(readme.includes(`| ${label} |`), `README.md Examples table missing "${label}"`);
    }
    for (const name of fs.readdirSync(path.join(root, 'assets'))) {
      const code = fs.readFileSync(path.join(root, 'assets', name), 'utf8');
      for (const m of code.matchAll(/app\.\$\('([^']+)'\)/g)) assert(ids.includes(m[1]), 'Missing HTML ID ' + m[1]);
    }
    assert(html.includes('>Save project</button>') && html.includes('>Import project</button>') && !/id="(import|file)"/.test(html)); // no model import/export
    for (const name of ['index.html', ...fs.readdirSync(path.join(root, 'assets')).filter(x => x.endsWith('.js')).map(x => 'assets/' + x)])
      assert(!/Export model|Import model/.test(fs.readFileSync(path.join(root, name), 'utf8')), 'Stale model import/export wording in ' + name);
  });
  await check('Solver-tab equations match the shared report guide', () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    for (const section of TE.equationGuide) for (const [, p] of section.html.matchAll(/<p>(.*?)<\/p>/g)) assert(html.includes(p), 'index.html differs: ' + p.slice(0, 60));
  });
  // ---- Review fixes: terminal current, Hall reporting, runs, library data and exports ----
  await check('Terminal current, power and impedance reach the results, report and CSVs', async () => {
    const t = TE.terminalQuantities(ac); // R = 0.01 Ω, 0.2 A peak: Z = 0.01 Ω, mean power ½·I²·R
    assert(Math.abs(t.impedance.re - .01) < 1e-12 && Math.abs(t.impedance.im) < 1e-12 && Math.abs(t.meanPower - 2e-4) < 1e-12);
    assert.equal(TE.terminalQuantities(dc).impedance, null); assert.equal(TE.terminalQuantities(dc).meanPower, dc.electricalPower);
    setView(); app.accept(ac);
    assert.equal(el('iMetric').textContent, '200 mA'); assert.equal(el('iNote').textContent, '0.00° · mean absorbed power 200 µW');
    assert(el('spectrum').innerHTML.includes('<td>Current I · A</td><td>1ω</td>') && el('spectrum').innerHTML.includes('<td>Impedance Z = U/I · Ω</td>'));
    const v = model(); v.electrical = {...v.electrical, kind: 'voltage', value: {bias: .002, amplitude: 0, phase: 0}};
    app.accept(TE.run2D(v)); // voltage control: the current is the response
    assert.equal(el('iMetric').textContent, '200 mA'); assert.equal(el('iNote').textContent, 'absorbed power U·I 400 µW');
    const o = model(); o.electrical = {...o.electrical, kind: 'open_circuit'}; app.accept(TE.run2D(o));
    assert.equal(el('iNote').textContent, 'Open circuit: no terminal current or power');
    const report = acFiles.find(f => f.name === 'report.html').data;
    assert(report.includes('Terminal current I, entering the source') && report.includes('Impedance Z = U₁/I₁ (Ω)') && report.includes('Mean absorbed power'));
    assert(acFiles.some(f => f.name === 'figures/terminal-current.svg'));
    assert((await acFiles.find(f => f.name === 'terminal_harmonics.csv').data.text()).startsWith('order,frequency_Hz,real_V,imag_V,peak_V,phase_deg,converged,real_A,imag_A,peak_A,current_phase_deg'));
    let csv; app.download = (name, data) => {csv = data;}; app.result = ac; app.exportSpectrum();
    assert(csv.startsWith('harmonic,frequency_Hz,peak_V,phase_deg,real_V,imag_V,converged,completed_cycles,peak_A,current_phase_deg,real_A,imag_A'));
  });
  await check('Hall voltage is reported only when the field acts transversely', async () => {
    const active = c => TE.hallStatus(c).active;
    assert(!active(model()) && TE.hallStatus(model()).reason === 'Bz = 0: no Hall voltage.');
    assert(!active(hallBar({mat: {}})) && !active(hallBar({mat: {magnetoresistance: .1}}))); // no transverse coefficient
    assert(active(hallBar({mat: {hall: -6e-4}})) && active(hallBar({mat: {nernst: 1e-4}})) && active(hallBar({mat: {righiLeduc: .01}})));
    const unpainted = hallBar({mat: {}}); unpainted.materials.push({...unpainted.materials[0], name: 'unused', hall: -6e-4}); assert(!active(unpainted));
    const r = TE.run2D(await app.moduleConfig()); app.accept(r); // Bz = 0, probes inside the floating alumina plates
    assert.equal(el('hMetric').textContent, '—'); assert.equal(el('hNote').textContent, 'Bz = 0: no Hall voltage.');
    const report = TE.resultReport(r).html;
    assert(report.includes('Not applicable: Bz = 0: no Hall voltage.') && report.includes('>P+</text>') && report.includes('>P−</text>'));
    const {context, app: a, el: e} = appContext({preset: 'layers'}); e('preset').value = 'hall'; await a.loadPreset();
    a.accept(context.TE.run2D(a.config)); assert(e('hNote').textContent.includes('R_xy = -1.248 Ω'));
  });
  await check('An exhausted cycle budget shows the last cycle as UNCONVERGED, not as an error', async () => {
    const c = model(true); c.maxPeriods = 3; for (const side of ['left', 'right', 'top', 'bottom']) c.thermal[side] = {kind: 'flux', value: 0}; // never periodic
    const messages = [], worker = {self: {postMessage: m => messages.push(structuredClone(m))}};
    vm.runInNewContext(TE.workerSource(), worker); worker.self.onmessage({data: c});
    assert.deepEqual([messages.at(-2).type, messages.at(-1).type, messages.at(-1).unconverged], ['checkpoint', 'error', true]);
    const applyGeometry = app.applyGeometry; app.applyGeometry = () => app.config; app.config = c; app.worker = null;
    globalThis.Worker = class extends EventTarget { postMessage() { setTimeout(() => messages.forEach(data => this.onmessage({data: structuredClone(data)}))); } terminate() {} };
    try {
      app.runSimulation(); await new Promise(resolve => setTimeout(resolve, 20)); // the page replays the worker's messages
      assert.equal(el('badge').textContent, 'UNCONVERGED'); assert.equal(el('badge').className, 'warning');
      assert(app.worker === null && app.result.periods === 3 && !app.result.converged);
      // All edges adiabatic: more cycles cannot help, so the advice names the missing thermal anchor (once).
      const status = el('status').textContent;
      assert(status.includes(TE.anchorHint) && !status.includes('Raise Maximum cycles') && status.indexOf(TE.anchorHint) === status.lastIndexOf(TE.anchorHint), status);
      assert(app.unconvergedAdvice(model(true)).includes('Raise Maximum cycles')); // anchored: more cycles may help
    } finally { app.applyGeometry = applyGeometry; delete globalThis.Worker; }
  });
  await check('Painting and Fill re-run the electrode checks', () => {
    const {app: a, el: e} = appContext({preset: 'layers'}); let validations = 0; a.validateUI = () => validations++;
    a.config = {...model(), materials: [model().materials[0], {...model().materials[0], name: 'Other'}]}; a.selected = 1; a.geomFrame = {left: 0, top: 0, w: 400, h: 100};
    e('geometryCanvas').setPointerCapture = noop; e('geometryCanvas').onpointerdown({pointerId: 1, clientX: 10, clientY: 50});
    assert.deepEqual([a.config.materialMap[0], validations], [1, 0]); // validated once per stroke, when it ends
    e('geometryCanvas').onpointerup(); assert.equal(validations, 1);
    e('geometryCanvas').onpointerup(); assert.equal(validations, 1); // a stroke that painted nothing
    a.selected = 0; a.fillMaterial(); assert.equal(validations, 2);
  });
  await check('Saved views keep only valid choices', () => {
    el('terminalTrace').value = ''; assert.equal(app.captureResultView().terminalTrace, 'voltage');
    el('terminalTrace').value = 'current'; assert.equal(app.captureResultView().terminalTrace, 'current');
    assert.throws(() => TE.validateProjectView({terminalTrace: 'power'}, dc), /Invalid saved terminalTrace/);
  });
  await check('Bode phase unwrapping continues across gaps; the Bode CSV gives real and imaginary parts', () => {
    const point = (frequency, deg, converged = true) => ({...structuredClone(results[0]), frequency, converged, harmonics: {...results[0].harmonics,
      terminalVoltage: [{re: 0, im: 0}, {re: Math.cos(deg * Math.PI / 180), im: Math.sin(deg * Math.PI / 180)}, {re: 0, im: 0}, {re: 0, im: 0}]}});
    const rows = TE.bodeRows([point(1, 150), point(2, 170), point(3, -170, false), point(4, -150)], {quantity: 'terminalVoltage', reference: 'time', unwrap: true});
    assert.deepEqual(rows.map(r => r.phase === null ? null : Math.round(r.phase)), [150, 170, null, 210]);
    const [head, row] = TE.bodeCsv(TE.bodeRows(results, {quantity: 'impedance'})).split('\n'), cells = row.split(',').map(v => Number(v.replace(/"/g, '')));
    assert(head.endsWith(',status,real_part,imag_part') && Math.abs(cells.at(-2) - .01) < 1e-12 && Math.abs(cells.at(-1)) < 1e-12);
  });
  await check('Bode Cartesian plots and CSV retain tiny/zero outputs, but exclude invalid references', () => {
    const r = structuredClone(ac); r.harmonics.terminalVoltage[1] = {re: 3e-14, im: -4e-14};
    const options = {reference: 'time', phaseFloor: 1e-12};
    const row = TE.bodeRows([r], options)[0];
    assert.equal(row.phase, null); assert.equal(row.real, 3e-14); assert.equal(row.imag, -4e-14);
    const cells = TE.bodeCsv([row]).split('\n')[1].split(',').map(v => v.replace(/"/g, ''));
    assert.equal(cells[4], ''); assert.equal(Number(cells.at(-2)), 3e-14); assert.equal(Number(cells.at(-1)), -4e-14);
    assert(app.bodeCharts([row], {representation: 'complex'}).every(svg => svg.includes('data-bode-point="0"')));
    r.harmonics.terminalVoltage[1] = {re: 0, im: 0};
    const zero = TE.bodeRows([r], options)[0]; assert.equal(zero.real, 0); assert.equal(zero.imag, 0); assert.equal(zero.phase, null);
    r.harmonics.terminalVoltage[2] = {re: 3, im: 4}; r.config.electrical.value = {bias: 0, amplitude: 2, phase: 90};
    for (const unwrap of [false, true]) {
      const rotated = TE.bodeRows([r], {harmonic: 2, reference: 'drive', normalization: 'power', phaseFloor: 10, unwrap})[0];
      assert.equal(rotated.phase, null); assert(Math.abs(rotated.real + .75) < 1e-15 && Math.abs(rotated.imag + 1) < 1e-15);
    }
    r.config.electrical.value.amplitude = 0;
    const noRef = TE.bodeRows([r], {harmonic: 2, reference: 'drive'})[0];
    assert.equal(noRef.magnitude, 5); assert.equal(noRef.real, null); assert.equal(noRef.imag, null);
    r.converged = false;
    assert.equal(TE.bodeRows([r], {reference: 'time'})[0].real, null);
    const {app: a, el: e} = appContext({bodeQuantity: 'terminalVoltage', bodeHarmonic: '1', bodeRepresentation: 'complex',
      bodeReference: 'time', bodeNormalization: 'raw', bodeScale: 'physical', bodeFloor: '', bodeUnwrap: 'unwrapped'});
    a.sweepResult = structuredClone(sweep); e('bodeQuantity').querySelector = () => ({}); a.drawBode();
    assert(e('bodeFloor').disabled && e('bodeUnwrap').disabled && !e('bodeCsv').disabled);
    assert(e('bodeMagnitude').innerHTML.includes('<svg'), e('bodeNote').textContent);
    e('bodeRepresentation').value = 'polar'; a.drawBode();
    assert(!e('bodeFloor').disabled && !e('bodeUnwrap').disabled && e('bodeCsv').disabled);
  });
  await check('Current arrows follow the phase of the terminal current', () => {
    const c = model(true); c.electrical.value.phase = 90; const r = TE.run2D(c), {theta, basis} = TE.arrowPhase(r, 1);
    assert(basis === 'terminal' && Math.abs(theta + Math.PI / 2) < 1e-9);
    const z = r.harmonics.Jx[1][0], size = Math.hypot(z.re, z.im), shown = z.re * Math.cos(theta) - z.im * Math.sin(theta);
    assert(Math.abs(z.re) < 1e-6 * size && Math.abs(shown - size) < 1e-9 * size); // Re alone would vanish at a 90° drive
    assert.deepEqual(TE.arrowPhase(dc, 0), {theta: 0, basis: 'dc'});
    const open = {method: 'periodic', config: {electrical: {kind: 'open_circuit'}}, harmonics: {current: Array(4).fill({re: 0, im: 0}), Jx: [[], [{re: 0, im: 2}]], Jy: [[], [{re: 0, im: 0}]]}};
    const pattern = TE.arrowPhase(open, 1); assert(pattern.basis === 'pattern' && Math.abs(Math.abs(pattern.theta) - Math.PI / 2) < 1e-12);
  });
  await check('Results and reports name the linear solvers actually used', () => {
    assert(dcFiles.find(f => f.name === 'report.html').data.includes('<td>Linear solvers</td><td>matrix-free CG (electrical), matrix-free CG (thermal)</td>'));
    assert.equal(ac.method, 'BDF2 / nonlinear Picard / matrix-free CG'); // Bz = 0: unchanged
    const r = TE.run2D({...hallBar({nx: 24, ny: 4, mat: {hall: -6.24e-4, righiLeduc: .01}}), mode: 'periodic', frequency: 2, samples: 64,
      electrical: {kind: 'current', value: {bias: 0, amplitude: 1e-3, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]}});
    assert.equal(r.method, 'BDF2 / nonlinear Picard / banded LU (electrical), banded LU (thermal)');
    const report = TE.resultReport(r).html; assert(report.includes('Hall resistance R_xy = V_H₁/I₁ (Ω)') && report.includes('banded LU (electrical), banded LU (thermal)'));
  });
  await check('Material library: catalog.js mirrors the files and serves a page opened from disk', async () => {
    const lib = path.join(root, 'lib'), source = fs.readFileSync(path.join(lib, 'catalog.js'), 'utf8'), sandbox = {};
    vm.runInNewContext(source, sandbox); const files = JSON.parse(fs.readFileSync(path.join(lib, 'index.json'), 'utf8')).files;
    assert.deepEqual(Object.keys(sandbox.TE_MATERIAL_CATALOG), files);
    for (const file of files) assert.equal(JSON.stringify(sandbox.TE_MATERIAL_CATALOG[file]), JSON.stringify(JSON.parse(fs.readFileSync(path.join(lib, file), 'utf8'))), file + ': run python lib/build_catalog.py');
    const {context, app: a} = appContext({preset: 'layers'}); context.location = {protocol: 'file:'}; vm.runInContext(source, context);
    const {material, via} = await a.libraryRecord('Copper.json');
    assert.equal(via, 'catalog'); assert.equal(JSON.stringify(material), JSON.stringify(app.parseMaterialJson(fs.readFileSync(path.join(lib, 'Copper.json'), 'utf8'))));
    assert((await a.moduleConfig()).description.includes('from the lib/catalog.js copies of Bi2Te3.json'));
  });
  await check('Material data: metals rebased to 300 K alike; S and m follow σ·R_H; lightly doped Si has β', () => {
    const lib = file => app.parseMaterialJson(fs.readFileSync(path.join(root, 'lib', file), 'utf8'));
    for (const [file, rho293, tcr] of [['Aluminum.json', 2.65e-8, .00429], ['Copper.json', 1.69e-8, .0043], ['Gold.json', 2.2e-8, .004], ['Platinum.json', 1.058e-7, .00392]]) {
      const m = lib(file), S = m.sigma * m.hall; // ρ(300 K) = ρ(293.15 K)·(1 + α·6.85 K), β = α/(1 + α·6.85 K)
      close(1 / m.sigma, rho293 * (1 + tcr * 6.85), 1e-12, file + ' ρ(300 K)'); close(m.beta, tcr / (1 + tcr * 6.85), 1e-12, file + ' β');
      close(m.righiLeduc, S, 1e-3, file + ' S = σ·R_H'); close(m.magnetoresistance, S * S, 1e-2, file + ' m = (σ·R_H)²');
    }
    assert.equal(lib('Si_n_1e15.json').beta, .008); assert.equal(lib('Si_p_1e15.json').beta, .00733); // lattice mobility T^-2.4, T^-2.2
  });
  await check('Material names have 1 to 200 characters everywhere', () => {
    const long = model(); long.materials[0].name = 'x'.repeat(201);
    assert(TE.validate2DConfig(long).some(i => i.path === 'materials.0.name')); assert.throws(() => TE.checkEditorModel(long), /200 characters/);
    assert.throws(() => app.parseMaterialJson(JSON.stringify({...model().materials[0], name: 'x'.repeat(201)})), /1–200 characters/);
    long.materials[0].name = 'x'.repeat(200); assert.equal(TE.validate2DConfig(long).length, 0);
  });
  await check('Startup diagnostics ignore optional scripts (lib/catalog.js)', () => {
    const box = {hidden: true, textContent: ''}, handlers = {}, page = {window: {addEventListener: (type, fn) => {handlers[type] = fn;}}, document: {getElementById: () => box}, navigator: {userAgent: 'test'}};
    vm.runInNewContext(fs.readFileSync(path.join(root, 'assets', 'startup.js'), 'utf8'), page);
    handlers.error({target: {tagName: 'SCRIPT', src: 'lib/catalog.js', hasAttribute: name => name === 'data-optional'}}); assert.equal(box.hidden, true);
    handlers.error({target: {tagName: 'SCRIPT', src: 'assets/core.js', hasAttribute: () => false}}); assert(!box.hidden && box.textContent.includes('assets/core.js'));
    assert.match(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), /<script src="lib\/catalog\.js\?v=[^"]+" data-optional>/);
  });
  await check('The 3ω example uses 256 steps per period', async () => {
    const {app: a, el: e} = appContext({preset: 'layers'}); e('preset').value = 'nonlinear'; await a.loadPreset();
    assert.equal(e('preset').value, 'nonlinear'); assert.equal(a.config.samples, 256);
  });
  await check('The Hall, p-Ge example: hole Hall voltage between side probes with isothermal side edges', async () => {
    const {context, app: a, el: e} = appContext({preset: 'layers'}); e('preset').value = 'hall-pge'; await a.loadPreset();
    assert.equal(e('preset').value, 'hall-pge'); assert.equal(context.TE.validate2DConfig(a.config).length, 0);
    const c = a.config, r = context.TE.run2D(c), VH = context.TE.hallVoltage(r).value, ideal = -c.materials[0].hall * c.electrical.value.bias * c.magneticField / c.depth;
    close(VH, -42.186e-6, 1e-4, 'saved project V_H'); close(VH, ideal, .01, 'long bar −R_H·I·B/t'); // narrow contacts: 0.6 % below
    const {plus, minus} = context.TE.hallProbeNodes(c); assert(r.temperature[plus] === 300 && r.temperature[minus] === 300); // isothermal probes
    a.accept(r); assert.equal(e('hMetric').textContent, '-42.19 µV'); assert(e('hNote').textContent.includes('R_xy = -42.19 mΩ'));
  });
  await check('The export menu closes after a choice, on Escape and on a click outside', () => {
    const {context, el: e} = appContext({preset: 'layers'}), menu = e('exportMenu'); menu.contains = () => false;
    menu.hidden = false; menu.listeners.click({target: {closest: () => ({})}}); assert.equal(menu.hidden, true);
    menu.hidden = false; context.document.listeners.keydown({key: 'Enter'}); assert.equal(menu.hidden, false);
    context.document.listeners.keydown({key: 'Escape'}); assert.equal(menu.hidden, true);
    let focused = 0; e('exportMenuButton').focus = () => focused++; menu.contains = () => true; // focus inside the menu
    menu.hidden = false; context.document.listeners.pointerdown({target: {closest: () => ({})}}); assert.equal(menu.hidden, false); // in the menu or on its button
    context.document.listeners.pointerdown({target: {closest: () => null}}); assert.deepEqual([menu.hidden, focused], [true, 0]); // elsewhere: focus stays there
    menu.hidden = false; context.document.listeners.keydown({key: 'Escape'}); assert.deepEqual([menu.hidden, focused], [true, 1]); // Escape: back to the button
  });
  // ---- Second review: import robustness, warnings, exact inputs, export size, accessibility ----
  await check('Log sweeps saved by another JavaScript engine (last-bit differences) import with their saved frequencies', async () => {
    const c = model(true); c.sweep = {enabled: true, min: .1, max: 100, points: 3, spacing: 'log'};
    const points = []; TE.runSweep(c, m => {if (m.type === 'sweepPoint') points.push(m.result); if (m.type === 'sweepError') throw new Error(m.message);});
    const up = x => { const v = new DataView(new ArrayBuffer(8)); v.setFloat64(0, x); v.setBigUint64(0, v.getBigUint64(0) + 1n); return v.getFloat64(0); };
    const here = TE.sweepFrequencies(c.sweep), there = here.map((f, i) => i && i < here.length - 1 ? up(f) : f); // interior points 1 ulp apart
    assert.notDeepEqual(there, here);
    const results = points.map((r, i) => ({...structuredClone(r), frequency: there[i], config: {...structuredClone(r.config), frequency: there[i]}}));
    const saved = {config: c, frequencies: there, results, status: 'complete', message: 'Sweep completed.'};
    const files = [...await app.sweepFiles(saved, bode, results[0], 7), metadataFile('sweep', 0, 7)];
    const loaded = await TE.readProjectZip(await TE.zipFiles(files));
    assert.deepEqual(loaded.sweep.frequencies, there); assert.deepEqual(loaded.sweep.results.map(r => r.frequency), there);
    const status = files.find(f => f.name === 'sweep-status.json'), data = JSON.parse(status.data);
    data.requestedFrequencies[1] *= 1 + 1e-9; // beyond rounding: still rejected
    const tampered = files.map(f => f === status ? {...f, data: JSON.stringify(data)} : f);
    await assert.rejects(() => TE.zipFiles(tampered).then(TE.readProjectZip), /Invalid sweep frequency list/);
  });
  await check('Periodic models without a thermal anchor run, but are flagged before and after the run', () => {
    const c = model(true); for (const side of ['left', 'right', 'top', 'bottom']) c.thermal[side] = {kind: 'flux', value: 0};
    assert.equal(TE.validate2DConfig(c).length, 0); // non-blocking
    assert.deepEqual(TE.modelWarnings(c).map(w => w.path), ['thermal']); assert.equal(TE.modelWarnings(model(true)).length, 0);
    const convection = structuredClone(c); convection.thermal.right = {kind: 'convection', value: 300, h: 10};
    assert.equal(TE.modelWarnings(convection).length, 0); convection.thermal.right.h = 0; assert.equal(TE.modelWarnings(convection).length, 1);
    assert.equal(TE.modelWarnings({...model(), thermal: c.thermal}).length, 0); // steady: a validation error instead
    assert(TE.validate2DConfig({...model(), thermal: c.thermal}).some(i => i.path === 'thermal'));
    c.maxPeriods = 3; assert.throws(() => TE.run2D(c), e => e.unconverged && e.message.includes(TE.anchorHint));
  });
  await check('Imported colours are normalized for every project kind; result depth and Bode options are checked', async () => {
    const project = async (r, meta = metadataFile('single', 0, 2)) => TE.readProjectZip(await TE.zipFiles([...await TE.completeResultsFiles(r, {probe: 2}), meta]));
    const upper = structuredClone(dc); upper.config.materials[0].color = '#ABCDEF';
    const loaded = await project(upper);
    assert.equal(loaded.config.materials[0].color, '#abcdef'); assert.equal(loaded.result.config.materials[0].color, '#abcdef');
    const missing = structuredClone(dc); delete missing.config.materials[0].color;
    assert.equal((await project(missing)).config.materials[0].color, TE.defaultMaterialColor);
    const named = structuredClone(dc); named.config.materials[0].color = 'red';
    assert.equal((await project(named)).result.config.materials[0].color, TE.defaultMaterialColor);
    const deeper = structuredClone(dc); deeper.mesh.depth *= 2;
    await assert.rejects(() => project(deeper), /Result mesh disagrees with model/);
    const meta = {name: 'project.json', data: JSON.stringify({format: 'thermoelectric-lab-project', version: TE.projectVersion, kind: 'single', selectedIndex: 0, view: {probe: 2}, bodeOptions: {quantity: 'bogus'}})};
    await assert.rejects(() => project(dc, meta), /Invalid Bode quantity/);
    assert.equal(app.parseMaterialJson(JSON.stringify({...model().materials[0], color: '#ABCDEF'})).color, '#abcdef');
  });
  await check('A project zipped again inside one folder imports; mixed top-level entries do not', async () => {
    const inFolder = [...dcFiles, metadataFile('single', 0, 2)].map(f => ({...f, name: 'TE_3D_saved/' + f.name}));
    const loaded = await TE.readProjectZip(await TE.zipFiles([...inFolder, {name: '__MACOSX/TE_3D_saved/._project.json', data: 'x'}]));
    assert.deepEqual(loaded.result, dc);
    await assert.rejects(() => TE.zipFiles([...inFolder, {name: 'notes.txt', data: 'x'}]).then(TE.readProjectZip), /not a supported project/);
    const sweepInFolder = [...sweepFiles, metadataFile('sweep', 1, 7)].map(f => ({...f, name: 'sweep/' + f.name}));
    assert.deepEqual((await TE.readProjectZip(await TE.zipFiles(sweepInFolder))).sweep, sweep);
  });
  await check('The Example selector names the example actually loaded, even when the browser restored another', () => {
    const {context, app: a, el: e} = appContext({preset: 'hall'}); // e.g. Firefox restoring the last choice on reload
    assert.equal(e('preset').value, 'layers'); assert.equal(a.presetShown, 'layers');
    assert.equal(JSON.stringify(a.config), JSON.stringify(context.TE.default2D()));
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert(html.includes('<select id="preset" autocomplete="off">') && html.includes('<select id="presetMaterial" class="secondary preset-select" autocomplete="off">'));
  });
  await check('DC models keep the periodic settings; inactive fields never block a DC run', () => {
    const inputs = {sourceSide: 'left', sourceStart: '0', sourceEnd: '100', sinkSide: 'right', sinkStart: '0', sinkEnd: '100', electricalKind: 'current',
      bias: '0.2', amplitude: '0', phase: '0', excitationMode: 'steady', magneticField: '0', hallPlusX: '50', hallPlusY: '0', hallMinusX: '50', hallMinusY: '100',
      frequency: '7', samples: '256', maxPeriods: '40'};
    const {app: a, el: e} = appContext({preset: 'layers', ...inputs});
    for (const [id, value] of Object.entries(inputs)) e(id).value = value;
    let c = a.read(); assert.deepEqual([c.mode, c.frequency, c.samples, c.maxPeriods], ['steady', 7, 256, 40]);
    e('frequency').value = ''; e('maxPeriods').value = '2'; c = a.read(); // invalid but inactive: model values kept
    assert.deepEqual([c.frequency, c.maxPeriods], [a.config.frequency, a.config.maxPeriods]);
    e('amplitude').value = '0.1'; e('excitationMode').value = 'periodic'; a.modes(); // active again: strict (the page calls modes() on change)
    assert.throws(() => a.read(), /frequency: value required/);
    a.config = {...a.config, mode: 'steady', frequency: 0}; a.fill(); // saved in DC by an earlier version
    assert.equal(Number(e('frequency').value), TE.default2D().frequency);
  });
  await check('Sweep archives hold reports and SVG figures for the selected point only', () => {
    const names = sweepFiles.map(f => f.name);
    assert(names.includes('frequency-001/report.html') && names.some(n => n.startsWith('frequency-001/figures/')));
    assert(!names.includes('frequency-002/report.html') && !names.some(n => n.startsWith('frequency-002/figures/')));
    assert(names.includes('frequency-002/results.json') && names.includes('frequency-002/histories/temperature.csv') && names.includes('report.html'));
    assert(sweepFiles.find(f => f.name === 'frequency-002/README.txt').data.includes('This sweep point has no report.html'));
    assert(JSON.parse(sweepFiles.find(f => f.name === 'frequency-002/manifest.json').data).files.every(n => names.includes('frequency-002/' + n) || n === 'project.json'));
  });
  await check('Unit-scaled inputs (mm, %, µV/K) read back exactly', () => {
    const input = (value = '') => ({value, dataset: {}});
    for (const [si, exponent] of [[1.014e-5, 6], [1.988e-5, 6], [4.21e-7, 6], [.45, 2], [6 / 34, 2], [.005061, 3], [.000175, 3]]) {
      const e = input(); TE.setScaledInput(e, si, exponent); assert.equal(TE.readScaledInput(e, exponent), si);
      TE.setNumberInput(e, TE.readNumberInput(e)); assert.equal(TE.readScaledInput(e, exponent), si); // focus-out normalization
    }
    assert.notEqual(10.14 / 1e6, 1.014e-5); assert.equal(TE.readScaledInput(input('10.14'), 6), 1.014e-5); // typed: no division error
    const edited = input(); TE.setScaledInput(edited, .45, 2); edited.value = '46'; assert.equal(TE.readScaledInput(edited, 2), .46);
    const {app: a} = appContext({preset: 'layers'});
    a.restoreBodeOptions({...bode, x: 1 / 3, y: .123456789012345, representation: 'polar'});
    assert.deepEqual([a.bodeOptions().x, a.bodeOptions().y], [1 / 3, .123456789012345]);
    assert(a.numberAttrs(1.014e-5, 6).includes('data-si-number="0.00001014"'));
  });
  await check('Live regions: polite validation boxes; run progress rewrites the status at most once a second per cycle', async () => {
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    assert(html.includes('<div id="validationSummary" class="validation-summary" role="status" hidden>') && html.includes('<div id="validationWarnings" class="validation-summary validation-warning" role="status" hidden>'));
    const {context, app: a, el: e} = appContext({preset: 'layers'});
    let writes = 0, text = '';
    Object.defineProperty(e('status'), 'textContent', {get: () => text, set: v => {text = v; writes++;}});
    const progress = (cycle, step) => ({type: 'progress', progress: {cycle, maxPeriods: 10, step, samples: 64, error: null}});
    const messages = [...Array.from({length: 30}, (_, i) => progress(1, i + 1)), progress(2, 1)];
    context.Worker = class extends EventTarget { postMessage() { setTimeout(() => messages.forEach(data => this.onmessage({data}))); } terminate() {} };
    a.applyGeometry = () => a.config;
    a.runSimulation(); const start = writes; await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(writes - start, 2, text); assert(text.startsWith('Cycle 2/10')); // cycle 1 once, then cycle 2
    a.cancelSimulation();
  });
  await check('One escape function and one colormap serve the page and the exports; dead code is gone', () => {
    assert.equal(app.esc, TE.escapeHtml); assert.equal(app.color, TE.heatColor);
    for (const name of ['MaterialCollection', 'spatialProfile']) assert.equal(TE[name], undefined, name);
    assert.equal(typeof new TE.ThermoelectricMaterial(model().materials[0]).thomson, 'undefined');
    assert.equal(TE.decodeWorkerMessage({result: {harmonics: {x: {encoding: 'complex128', scalar: true, orders: 1, width: 1, buffer: new Float64Array([1, 2]).buffer}}}}).result.harmonics.x[0].im, 2);
  });
  await check('Fallback material list equals lib/index.json', () => {
    const {app: a} = appContext({preset: 'layers'});
    assert.equal(JSON.stringify(a.libraryFallback), JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, 'lib', 'index.json'), 'utf8')).files));
  });
  // ---- Third review: Bode references, legacy ZIP names, lazy checkpoints, worker messages, DC thermal AC ----
  await check('Bode references: an unconverged point never keeps an inactive reference selectable', () => {
    const {app: a, el: e} = appContext({preset: 'layers'}), open = c => ({...structuredClone(c), electrical: {...structuredClone(c.electrical), kind: 'open_circuit'}});
    a.sweepResult = {config: open(config), frequencies: [2, 4], status: 'stopped', message: '',
      results: results.map((r, i) => ({...structuredClone(r), converged: i === 0, config: open(r.config)}))}; // the second point is unconverged
    const options = ['drive', 'current', 'terminalVoltage', 'left', 'time'].map(value => ({value}));
    Object.assign(e('bodeReference'), {options, value: 'time'}); e('bodeQuantity').value = 'terminalVoltage'; e('bodeQuantity').querySelector = () => ({});
    a.drawBode(); // open circuit: no drive and no terminal current; the left side has no thermal AC
    assert.deepEqual(options.map(o => Boolean(o.disabled)), [true, true, false, true, false]);
    a.sweepResult.results.forEach(r => r.converged = false); a.drawBode(); // nothing converged: nothing to decide on
    assert(options.every(o => !o.disabled));
  });
  await check('A project zipped again by Windows Explorer (code-page folder name, no UTF-8 flag) imports', async () => {
    const files = [...dcFiles, metadataFile('single', 0, 2)].map(f => ({...f, name: 'R_sultats/' + f.name}));
    const recode = async clearFlag => {
      const zip = new Uint8Array(await (await TE.zipFiles(files)).arrayBuffer()), view = new DataView(zip.buffer);
      for (let i = 0; i + 46 < zip.length; i++) {
        const signature = view.getUint32(i, true), [flag, name] = signature === 0x04034b50 ? [6, 30] : signature === 0x02014b50 ? [8, 46] : [];
        if (flag === undefined || zip[i + name] !== 0x52 || zip[i + name + 1] !== 0x5f) continue;
        if (clearFlag) view.setUint16(i + flag, view.getUint16(i + flag, true) & ~0x800, true);
        zip[i + name + 1] = 0x82; // 'é' in code page 437, not valid UTF-8 on its own
      }
      return new Blob([zip]);
    };
    assert.deepEqual((await TE.readProjectZip(await recode(true))).result, dc);
    await assert.rejects(() => recode(false).then(TE.readProjectZip), /not valid UTF-8/); // a name flagged as UTF-8 must be UTF-8
  });
  await check('Checkpoints stay encoded until shown; anything thrown in the worker arrives as text', async () => {
    const c = model(true); c.maxPeriods = 3; for (const side of ['left', 'right', 'top', 'bottom']) c.thermal[side] = {kind: 'flux', value: 0};
    const messages = [], worker = {self: {postMessage: m => messages.push(structuredClone(m))}};
    vm.runInNewContext(TE.workerSource(), worker); worker.self.onmessage({data: c});
    const saved = messages.filter(m => m.type === 'checkpoint'); assert(saved.length >= 2);
    const {context, app: a, el: e} = appContext({preset: 'layers'}), decode = context.TE.decodeWorkerMessage;
    let decoded = 0; context.TE.decodeWorkerMessage = m => (m.type === 'checkpoint' && decoded++, decode(m));
    context.Worker = class extends EventTarget { postMessage() { setTimeout(() => messages.filter(m => m.type !== 'error').forEach(data => this.onmessage({data: structuredClone(data)}))); } terminate() {} };
    a.applyGeometry = () => a.config; a.config = c;
    a.runSimulation(); await new Promise(resolve => setTimeout(resolve, 20));
    const whileRunning = decoded; a.cancelSimulation(); // Stop shows the latest saved cycle (and always stops the clock)
    assert.equal(whileRunning, 0); // received while running, never decoded
    assert.deepEqual([decoded, e('badge').textContent, a.result.periods], [1, 'STOPPED · UNCONVERGED', saved.at(-1).result.periods]);
    for (const thrown of ['plain text', null]) {
      const sent = [], sandbox = vm.createContext({self: {postMessage: m => sent.push(m)}, thrown});
      vm.runInContext(TE.workerSource(), sandbox); vm.runInContext('TE.run2D = () => { throw thrown; };', sandbox);
      sandbox.self.onmessage({data: model()});
      assert.deepEqual(sent.map(m => [m.type, m.message, m.unconverged]), [['error', String(thrown), false]]);
    }
  });
  await check('DC models clear only the thermal AC peaks that would make them periodic', () => {
    const {context, app: a} = appContext({preset: 'layers'}), fields = {};
    const card = side => {
      fields[side] = Object.fromEntries(['kind', 'bias', 'amplitude', 'phase', 'h'].map(key => [key, {value: key === 'kind' ? 'flux' : '0', dataset: {key}, disabled: false}]));
      return {dataset: {side}, querySelector: selector => fields[side][/data-key="(\w+)"/.exec(selector)[1]], querySelectorAll: () => Object.values(fields[side])};
    };
    const cards = ['left', 'right', 'bottom', 'top'].map(card);
    context.document.querySelectorAll = selector => selector === '[data-side]' ? cards : [];
    const c = model(); c.thermal.right = {kind: 'convection', value: {bias: 290, amplitude: 5, phase: 0}, h: 0}; // h = 0: inactive
    Object.assign(fields.left.kind, {value: 'temperature'}); Object.assign(fields.right.kind, {value: 'convection'});
    for (const side of ['left', 'right']) fields[side].amplitude.value = '5'; // as boundaryForm renders a thermal AC peak
    a.config = c; a.fill();
    assert.equal(c.mode, 'steady'); assert.equal(fields.left.amplitude.value, '0'); // active side: cleared, the model stays DC
    assert.equal(fields.right.amplitude.value, '5'); // inactive side: kept, like any disabled field, for when h is raised
  });
  await check('DC results: the selected-time panel is hidden and captions name nodal values, not phasors', () => {
    const {app: a, el: e} = appContext({preset: 'layers', field: 'temperature', representation: 'amplitude'});
    a.accept(dc); a.drawResults();
    assert.equal(e('profileCard').hidden, true);
    assert(e('fieldCaption').textContent.includes('DC · nodal values averaged per cell') && !e('fieldCaption').textContent.includes('phasor'), e('fieldCaption').textContent);
    assert.equal(e('representationHelp').textContent, 'Steady result: signed values.');
    e('profileCaption').textContent = 'untouched'; a.drawProfile(); assert.equal(e('profileCaption').textContent, 'untouched'); // hidden: not drawn
    a.accept(ac); assert.equal(e('profileCard').hidden, false); // periodic: the panel and its time slider
    a.drawResults(); assert(e('fieldCaption').textContent.includes('DC · nodal values averaged per cell')); // the mean of a periodic run is real too
    e('harmonic').value = '1'; a.drawResults(); assert(e('fieldCaption').textContent.includes('1ω · amplitude · complex phasors averaged per cell'), e('fieldCaption').textContent);
    a.accept(dc); a.clearResults(); assert.equal(e('profileCard').hidden, false); // no result: the page as it opens
  });
  await check('Current arrows are greyed out when the displayed component carries no current', () => {
    const {app: a, el: e} = appContext({preset: 'layers', field: 'temperature', representation: 'amplitude'});
    a.accept(dc); a.drawResults(); assert.equal(e('arrows').disabled, false); // DC current
    e('arrows').checked = true;
    a.accept(ac); a.drawResults(); // the mean of an AC run without DC bias carries no current
    assert.deepEqual([e('arrows').disabled, e('arrows').checked], [true, true]); // greyed, the choice kept
    assert(e('vectorNote').textContent.startsWith('No current arrows'), e('vectorNote').textContent);
    e('harmonic').value = '1'; a.drawResults(); assert.equal(e('arrows').disabled, false);
    assert(e('vectorNote').textContent.startsWith('Arrows: current at ωt'), e('vectorNote').textContent);
    e('harmonic').value = '2'; a.drawResults(); assert.equal(e('arrows').disabled, true); // absent from a linear current drive
    a.clearResults(); assert.equal(e('arrows').disabled, true); // no result, nothing to draw
  });
  // ---- Fourth review: per-arrow noise floor, steps per period, inactive convection ----
  await check('Arrows below the noise floor are hidden one by one; models use 64–1024 steps; inactive convection needs no ambient', () => {
    // A 2ω component just above the floor: one vector at twice the floor is drawn, one at half the floor is not.
    const {app: a, el: e} = appContext({preset: 'layers', field: 'temperature', representation: 'amplitude'});
    const r = structuredClone(ac), floor = TE.arrowNoiseFloor(ac), zero = () => ({re: 0, im: 0});
    r.harmonics.Jx[2] = r.harmonics.Jx[2].map(zero); r.harmonics.Jy[2] = r.harmonics.Jy[2].map(zero);
    r.harmonics.Jx[2][0] = {re: 2 * floor, im: 0}; r.harmonics.Jx[2][1] = {re: floor / 2, im: 0};
    let heads = 0; // each drawn arrow fills one arrowhead
    e('resultCanvas').getContext = () => new Proxy({}, {get: (t, k) => k === 'fill' ? () => heads++ : k === 'measureText' ? () => ({width: 10}) : k in t ? t[k] : noop, set: (t, k, v) => (t[k] = v, true)});
    a.accept(r); e('harmonic').value = '2'; e('arrows').checked = true; a.drawResults();
    assert.deepEqual([e('arrows').disabled, heads], [false, 1]);
    // Model validation follows the editor, project import and the README: 64 to 1024 steps per period.
    const steps = n => TE.validate2DConfig({...model(true), samples: n}).some(i => i.path === 'samples');
    assert.deepEqual([32, 64, 1024, 2048].map(steps), [true, false, false, true]);
    // Convection with h = 0 exchanges no heat: its ambient is neither checked nor used; with h > 0 it is checked.
    const inactive = model(); inactive.thermal.top = {kind: 'convection', value: {bias: 0, amplitude: 0, phase: 0}, h: 0};
    assert.equal(TE.validate2DConfig(inactive).length, 0); assert.deepEqual(TE.run2D(inactive).temperature, dc.temperature);
    const active = structuredClone(inactive); active.thermal.top.h = 10;
    assert(TE.validate2DConfig(active).some(i => i.path === 'thermal.top.value.bias'));
  });
  await check('Fifth review: inactive Bode fields, sweep validation, 0-node electrodes, material removal, flat-signal plots and magnetic cache', () => {
    // Inactive Bode fields (probe X/Y for terminal quantities, dB reference in physical or complex mode) never block plots or exports.
    const {context, app: a, el: e} = appContext({preset: 'layers', bodeQuantity: 'terminalVoltage', bodeHarmonic: '1', bodeRepresentation: 'complex',
      bodeReference: 'current', bodeNormalization: 'raw', bodeScale: 'physical', bodeDb: '', bodeX: '', bodeY: '150', bodeFloor: '1e-12', bodeUnwrap: 'wrapped'});
    a.sweepResult = structuredClone(sweep);
    e('bodeQuantity').querySelector = () => ({});
    a.drawBode();
    assert(e('bodeMagnitude').innerHTML.includes('<svg') && !e('bodeCsv').disabled, e('bodeNote').textContent);
    const opts = a.bodeOptions();
    assert.deepEqual([opts.x, opts.y, opts.dbReference], [.5, .5, 1]);
    TE.validateProjectBode(opts);
    // Active Bode fields still require valid values.
    e('bodeQuantity').value = 'temperature'; a.drawBode();
    assert.equal(e('bodeNote').textContent, 'Complete Bode numerical inputs.');
    // Editing a Bode number input after restoreBodeOptions clears cached dataset attributes.
    a.restoreBodeOptions({...bode, x: 1 / 3, y: .5, representation: 'polar'});
    e('bodeX').value = '33.3333333333';
    e('bodeX').listeners.input({target: e('bodeX')});
    assert.equal(e('bodeX').dataset.siNumber, undefined);
    // Project validation enforces Bode and model-mode invariants.
    assert.throws(() => TE.validateProjectBode({...bode, quantity: 'impedance', harmonic: 2}), /Impedance uses the fundamental/);
    assert.throws(() => TE.validateProjectBode({...bode, reference: 'time', normalization: 'fundamental'}), /Time reference has no amplitude/);
    assert.throws(() => TE.checkEditorModel({...model(false), mode: 'periodic'}), /Model mode disagrees/);
    // A 0-node electrode reports only the node-coverage error, not a false near-insulator error.
    const zeroNode = model(); zeroNode.electrical.sourceRange = [.11, .12];
    const sourceIssues = TE.validate2DConfig(zeroNode).filter(i => i.path === 'electrical.sourceRange');
    assert.equal(sourceIssues.length, 1); assert(/at least two boundary nodes/.test(sourceIssues[0].message));
    // Sweep validation highlights sweep inputs, preserves warnings and avoids duplicating base model errors.
    assert.deepEqual([...a.validationTargets('sweep.range')].map(x => x.id), ['sweepMin', 'sweepMax']);
    assert.deepEqual([...a.validationTargets('sweep.points')].map(x => x.id), ['sweepPoints']);
    // Removing a material card succeeds even when a field on the removed card was cleared.
    a.config = {...model(), materials: [model().materials[0], {...model().materials[0], name: 'Second'}], materialMap: [0, 1, 0, 1]};
    const card0 = {dataset: {material: '0'}, querySelectorAll: () => [{dataset: {key: 'name'}, value: 'Edited'}, {dataset: {key: 'rho'}, value: '2500', dataset: {key: 'rho'}}]},
      card1 = {dataset: {material: '1'}, querySelectorAll: () => [{dataset: {key: 'rho'}, value: '', dataset: {key: 'rho'}}]};
    context.document.querySelectorAll = sel => sel === '[data-material]' ? [card0, card1] : [];
    a.removeMaterial(1);
    assert.equal(a.config.materials.length, 1);
    assert.equal(a.config.materials[0].name, 'Edited');
    assert.equal(a.config.materials[0].rho, 2500);
    // The geometry changed: the status line says how many cells were repainted, and with which material.
    assert(e('status').textContent.startsWith('Removed material Second; 2 cells painted with it now use Edited.'), e('status').textContent);
    // Flat signals with 1E-16 numerical noise do not magnify noise into 17-digit axis ticks.
    const noisySvg = a.bodeSvg([{frequency: 1, magnitude: .01, phase: 0, unit: 'Ω'}, {frequency: 10, magnitude: .01 + 1e-18, phase: 0, unit: 'Ω'}], 'magnitude');
    assert(noisySvg.includes('>0.01000</text>'), noisySvg);
    // In a magnetic field, cached electrical solves run only one banded back-solve per call (for base), reusing unit.
    const magSolver = TE.from2DConfig(hallBar({nx: 8, ny: 4, mat: {hall: -6e-4}})), T0 = magSolver.initial(), p0 = magSolver.properties(T0).p;
    magSolver.electric(T0, p0, 0);
    let backSolves = 0; const origSolve = magSolver.electricCache.solve;
    magSolver.electricCache.solve = (rhs, fixed) => (backSolves++, origSolve(rhs, fixed));
    magSolver.electric(T0.map(v => v + .1), p0, 0);
    assert.equal(backSolves, 1);
    // Anderson acceleration falls back to the Picard step if the extrapolated candidate violates a material law.
    const lawSolver = TE.from2DConfig({...model(), materials: [{...model().materials[0], beta: -.01}]}),
      n = lawSolver.mesh.n, step = Array(n).fill(300),
      badNext = lawSolver.anderson([{T: Array(n).fill(350), f: Array(n).fill(20)}], Array(n).fill(390), Array(n).fill(400), step, 1, new Map());
    assert.equal(badNext, step);
    // Selected-time spatial profile draws the Hall probe markers like the Geometry and Results maps.
    let markers = 0; a.hallMarkers = () => markers++; a.result = ac;
    e('results').hidden = false; e('profileCard').hidden = false; e('profileField').value = 'temperature'; e('profileTime').value = '0';
    a.drawProfile(); assert.equal(markers, 1);
  });
  await check('Weak-field warning, cycle energy balance and the simplified second-law limit', () => {
    // Weak-field warning: non-blocking, only for painted materials, by Hall angle σ|R_H·Bz| or m·Bz².
    const field = (B, extra = {}) => { const c = model(); c.magneticField = B; c.materials = c.materials.map(m => ({...m, sigma: 1e3, hall: 5e-4, magnetoresistance: 0, ...extra})); return c; };
    assert.equal(TE.modelWarnings(field(0)).length, 0); assert.equal(TE.modelWarnings(field(.5)).length, 0); // angle 0.25
    const strong = field(-1); // angle 0.5, either field direction
    assert.equal(TE.validate2DConfig(strong).length, 0);
    const warned = TE.modelWarnings(strong); assert(warned.length >= 1 && warned.every(w => w.path === 'magneticField' && /Hall angle σ\|R_H·Bz\| = 0\.50/.test(w.message)));
    assert(TE.modelWarnings(field(.5, {magnetoresistance: 1})).every(w => /m·Bz² = 0\.25/.test(w.message) && !/Hall angle/.test(w.message)));
    assert(TE.modelWarnings(field(.5, {magnetoresistance: 1})).length >= 1);
    const unused = field(1); unused.materials.push({...unused.materials[0], name: 'spare', hall: 1}); // not painted
    assert(TE.modelWarnings(unused).every(w => !w.message.startsWith('spare')));
    const both = model(true); for (const side of ['left', 'right', 'top', 'bottom']) both.thermal[side] = {kind: 'flux', value: 0};
    both.magneticField = 1; both.materials = both.materials.map(m => ({...m, sigma: 1e3, hall: 5e-4}));
    assert.deepEqual([...new Set(TE.modelWarnings(both).map(w => w.path))], ['thermal', 'magneticField']);
    // Library at 1 T: bismuth and lightly doped n-Ge are beyond the weak-field range, Bi2Te3 is not.
    const lib = name => JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'lib', name), 'utf8')).material,
      one = name => { const c = model(); c.magneticField = 1; c.materials = [lib(name)]; c.materialMap = c.materialMap.map(() => 0); return TE.modelWarnings(c).length; };
    assert.equal(one('Bismuth.json'), 1); assert.equal(one('Ge_n_1e15.json'), 1); assert.equal(one('Bi2Te3.json'), 0);
    // Cycle energy balance: mean heat out equals mean U·I in a periodic state; steady runs keep heat out − U·I.
    const d = ac.diagnostics;
    assert(ac.converged && Number.isFinite(d.cycleEnergyResidualWatts) && d.cycleMeanPowerWatts > 0);
    assert(Math.abs(d.cycleEnergyResidualWatts) < 1e-5 * d.cycleMeanPowerWatts, `cycle balance ${d.cycleEnergyResidualWatts} W of ${d.cycleMeanPowerWatts} W`);
    close(d.cycleMeanPowerWatts, TE.terminalQuantities(ac).meanPower, 1e-12, 'mean U·I');
    assert(Math.abs(dc.energyResidual) < 1e-10 && ac.energyResidual === undefined);
    // Without a thermal anchor the Joule heat is stored: the cycle balance shows it as −mean U·I.
    const drift = model(true); for (const side of ['left', 'right', 'top', 'bottom']) drift.thermal[side] = {kind: 'flux', value: 0};
    drift.maxPeriods = 3; let last = null;
    assert.throws(() => TE.run2D(drift, () => {}, r => last = r), e => e.unconverged);
    close(last.diagnostics.cycleEnergyResidualWatts, -last.diagnostics.cycleMeanPowerWatts, 1e-6, 'stored Joule heat');
  });
  await check('Node limits: 25 000 for steady models, 6400 for periodic ones and sweeps', () => {
    assert.deepEqual({...TE.nodeLimits}, {steady: 25000, periodic: 6400});
    const sized = (nx, ny, periodic = false) => ({...model(periodic), nx, ny, materialMap: Array(nx * ny).fill(0)}),
      meshIssues = c => TE.validate2DConfig(c).filter(i => i.path === 'nx' || i.path === 'ny');
    assert.equal(TE.validate2DConfig(sized(192, 128)).length, 0); // 24 897 nodes, steady
    assert(meshIssues(sized(200, 200)).some(i => /at most 25000 nodes; this mesh has 40401/.test(i.message)));
    assert.equal(meshIssues(sized(96, 64, true)).length, 0); // 6305 nodes, periodic
    const ac = meshIssues(sized(100, 64, true)); // 6565 nodes: valid for DC, too large for AC
    assert(ac.some(i => /A periodic \(AC\) model may contain at most 6400 nodes; this mesh has 6565/.test(i.message)));
    assert.equal(TE.validate2DConfig(sized(100, 64)).length, 0);
    assert(!TE.validate2DConfig(sized(100, 64, true)).some(i => i.path === 'materialMap')); // the map itself is fine
    // A sweep is periodic: the same mesh is rejected for every frequency.
    assert.throws(() => TE.validateSweep({...sized(100, 64, true), sweep: {min: 1, max: 10, points: 2, spacing: 'log'}}), /at most 6400 nodes/);
    // The retained-data estimate still applies below the node limit.
    assert(TE.validate2DConfig({...sized(96, 64, true), samples: 256}).some(i => i.path === 'samples' && /256 MiB/.test(i.message)));
    // Remeshing and the mesh itself accept the steady limit and no more.
    assert.equal(TE.remeshConfig(model(), {nx: 192, ny: 128, lx: .003, ly: .002, depth: .001}).materialMap.length, 192 * 128);
    assert.throws(() => TE.remeshConfig(model(), {nx: 200, ny: 200, lx: .003, ly: .002, depth: .001}), /limit is 25000 nodes/);
    assert.throws(() => new TE.Mesh2D({nx: 200, ny: 200, lx: 1, ly: 1}), /Maximum 25000 nodes/);
    // A steady run well above the former limit: 9801 nodes, with and without the banded solver of a field.
    const big = sized(120, 80), plain = TE.run2D(big);
    assert(Math.abs(plain.energyResidual) < 1e-9 * Math.max(1, Math.abs(plain.electricalPower) * 1e6) && plain.temperature.length === 9801);
    big.magneticField = 1; big.lx = .008; big.materials = [{...big.materials[0], sigma: 160, hall: -6.24e-4}];
    big.electrical.value = {bias: 1e-3, amplitude: 0, phase: 0};
    const hall = TE.run2D(big), probe = 60; // bottom middle to top middle
    close(hall.voltage[probe] - hall.voltage[80 * 121 + probe], -6.24e-4 * 1e-3 * 1 / 1e-3, 1e-3, 'V_H = R_H·I·B/t on 120 × 80');
  });
  await check('Fixed temperatures respect the result range before running; convection ambient is independent', () => {
    for (const value of [.5, 2200]) {
      const c = model(); c.thermal.left.value = value; c.thermal.right.value = value;
      assert(TE.validate2DConfig(c).some(i => i.path === 'thermal.left.value.bias' && /1–2000 K/.test(i.message)));
    }
    for (const [bias, amplitude] of [[300, 299.5], [1999, 2]]) {
      const c = model(true); c.thermal.left.value = {bias, amplitude}; c.thermal.right.value = {bias, amplitude};
      assert(TE.validate2DConfig(c).some(i => i.path === 'thermal.left.value.amplitude' && /entire cycle/.test(i.message)));
    }
    const ambient = model(); ambient.thermal.left = {kind: 'convection', h: 1, value: 2500};
    assert.equal(TE.validate2DConfig(ambient).length, 0);
  });
  await check('Convection ambient outside the solid envelope does not invalidate admissible material laws', () => {
    const c = model(); c.materials[0].beta = -.0005; c.thermal.left = {kind: 'convection', h: 1, value: 2500};
    assert.equal(TE.validate2DConfig(c).length, 0);
    const r = TE.run2D(c); assert(r.converged && Math.min(...r.temperature) >= 300 && Math.max(...r.temperature) < 302);
    c.thermal.left.value = .5; assert.equal(TE.validate2DConfig(c).length, 0);
    c.materials[0].beta = .01;
    assert(TE.validate2DConfig(c).some(i => i.path === 'materials.0.sigma'), 'Material checks remain active at clamped temperatures');
    const runtime = model(); runtime.materials[0].beta = -.0005;
    const s = TE.from2DConfig(runtime);
    assert.throws(() => s.properties(Array(s.mesh.n).fill(2500)), /operating range|temperature/i);
  });
  await check('Model equality ignores key order while retaining old results only for identical inputs', () => {
    const {app: a, el: e} = appContext(); a.config = structuredClone(dc.config);
    a.config.materials[0] = Object.fromEntries(Object.entries(a.config.materials[0]).reverse());
    assert(a.sameModel(dc)); a.result = dc; a.retainResults('Stopped before the first checkpoint.');
    assert.equal(a.result, dc); assert.equal(e('badge').textContent, 'PREVIOUS RESULT');
    a.config = structuredClone(a.config); a.config.materials[0].sigma *= 2;
    assert(!a.sameModel(dc)); a.retainResults('Stopped before the first checkpoint.');
    assert.equal(a.result, null); assert(e('status').textContent.includes('different model'));
    assert(TE.sameValue({b: [1, 2], a: {z: 3}}, {a: {z: 3}, b: [1, 2]}));
    assert(!TE.sameValue([1, 2], [2, 1]));
  });
  await check('Busy UI and worker cleanup cover success, Stop, errors, exhausted cycles, sweeps and page exit', () => {
    for (const exit of ['result', 'stop', 'error', 'workerError', 'messageError', 'badResult', 'startError', 'unconverged', 'sweepDone', 'sweepError', 'pagehide']) {
      const {app: a, context, el: e} = appContext();
      const c = model(exit === 'unconverged' || exit.startsWith('sweep'));
      if (exit.startsWith('sweep')) c.sweep = {enabled: true, min: 1, max: 2, points: 2, spacing: 'linear'};
      a.applyGeometry = () => (a.config = c); a.validateUI = noop; a.drawBode = noop;
      const regions = [e('header'), e('tabs'), e('content'), e('logDrawer'), e('logToggle')];
      regions.forEach(r => r.inert = false);
      context.document.querySelectorAll = selector => selector === '.top, .tabs, .content, #logDrawer, #logToggle' ? regions : [];
      let worker;
      context.Worker = class extends EventTarget {
        constructor() { super(); if (exit === 'startError') throw new Error('Cannot start worker'); worker = this; }
        postMessage() {} terminate() { this.terminated = true; }
      };
      try {
        a.runSimulation();
        if (exit !== 'startError') {
          assert(a.busy && Object.hasOwn(context.document.documentElement.dataset, 'calculating'), exit);
          assert(regions.every(r => r.inert) && !e('cancel').hidden && e('run').disabled, exit);
          const painted = JSON.stringify(c.materialMap); a.selected = 1; a.fillMaterial();
          assert.equal(JSON.stringify(c.materialMap), painted, 'Painting is blocked while busy');
          if (exit === 'result') worker.onmessage({data: {type: 'result', result: structuredClone(dc)}});
          else if (exit === 'stop') a.cancelSimulation();
          else if (exit === 'workerError') worker.onerror({message: 'Failed worker'});
          else if (exit === 'messageError') worker.dispatchEvent(new Event('messageerror'));
          else if (exit === 'badResult') worker.onmessage({data: {type: 'result', result: {}}});
          else if (exit === 'unconverged') {
            worker.onmessage({data: {type: 'checkpoint', result: {...structuredClone(ac), converged: false}}});
            worker.onmessage({data: {type: 'error', unconverged: true, message: 'Cycle budget exhausted'}});
            assert.equal(e('badge').textContent, 'UNCONVERGED');
          } else if (exit === 'sweepDone') {
            a.activeSweep.results.push(structuredClone(ac));
            worker.onmessage({data: {type: 'sweepDone'}});
          } else if (exit === 'pagehide') context.windowListeners.pagehide.forEach(fn => fn());
          else worker.onmessage({data: {type: exit === 'sweepError' ? 'sweepError' : 'error', message: 'Failed calculation'}});
        }
        assert(!a.busy && !a.worker && a.clock === null, exit);
        assert(!Object.hasOwn(context.document.documentElement.dataset, 'calculating') && regions.every(r => !r.inert) && e('cancel').hidden, exit);
        assert(!worker || worker.terminated, exit);
        if (worker) { const badge = e('badge').textContent; worker.onmessage({data: {type: 'error', message: 'Late message'}}); assert.equal(e('badge').textContent, badge); }
      } finally { if (a.busy || a.worker) a.endCalculation(); }
    }
  });
  await check('Only successful mesh applications enter the project history', () => {
    const {app: a} = appContext(), entries = [];
    a.history = (...entry) => entries.push(entry); a.dirty = noop;
    a.applyGeometry = () => { a.config = model(); };
    a.applyMesh(); assert.equal(entries.length, 1); assert(entries[0][1].includes('4 × 1'));
    a.applyGeometry = () => { throw new Error('Invalid mesh'); };
    a.applyMesh(); assert.equal(entries.length, 1);
  });
  await check('A pending material load cannot change the model or run status during calculation', async () => {
    for (const kind of ['library', 'file']) {
      const {app: a, el: e} = appContext();
      let resolve;
      const loaded = new Promise(done => { resolve = done; }), before = JSON.stringify(a.config);
      let pending;
      if (kind === 'library') {
        a.libraryRecord = () => loaded; e('presetMaterial').value = 'Copper.json';
        pending = e('presetMaterial').onchange();
      } else {
        e('materialFiles').files = [{size: 100, text: () => loaded}];
        pending = a.importMaterialJson();
      }
      a.busy = true; a.worker = {}; e('badge').textContent = 'COMPUTING'; e('status').textContent = 'Running';
      resolve(kind === 'library' ? {material: model().materials[0]} : JSON.stringify(model().materials[0]));
      await pending;
      assert.equal(JSON.stringify(a.config), before, kind);
      assert.equal(e('badge').textContent, 'COMPUTING', kind); assert.equal(e('status').textContent, 'Running', kind);
    }
  });
  await check('Sweep mode hides the entire single-frequency tooltip wrapper, and presets reset sticky Bode impedance', async () => {
    const {app: a, el: e, makeEl} = appContext({preset: 'layers', bodeQuantity: 'terminalVoltage', bodeRepresentation: 'polar'});
    const wrap = makeEl('', 'DIV'); wrap.className = 'field-with-tip';
    wrap.appendChild(e('singleFrequencyLabel'));
    e('excitationMode').value = 'sweep'; a.modes();
    assert.equal(wrap.hidden, true); assert.equal(e('singleFrequencyLabel').hidden, true);
    e('excitationMode').value = 'periodic'; a.modes();
    assert.equal(wrap.hidden, false); assert.equal(e('singleFrequencyLabel').hidden, false);
    e('preset').value = 'rc'; await a.loadPreset();
    assert.equal(e('bodeQuantity').value, 'impedance'); assert.equal(e('bodeRepresentation').value, 'complex');
    e('preset').value = 'joule'; await a.loadPreset();
    assert.equal(e('bodeQuantity').value, 'terminalVoltage'); assert.equal(e('bodeRepresentation').value, 'polar');
    // Open-circuit sweeps also disable impedance and fall back to terminalVoltage.
    const impOpt = {disabled: false, title: ''}, hallOpt = {disabled: false, title: ''};
    e('bodeQuantity').querySelector = s => s.includes('impedance') ? impOpt : hallOpt;
    e('bodeQuantity').value = 'impedance'; e('bodeFloor').value = '1E-12';
    const oc = model(true); oc.electrical.kind = 'open_circuit'; oc.thermal.left = {kind: 'temperature', value: {bias: 300, amplitude: 5, phase: 0}};
    a.sweepResult = {config: {...oc, sweep: {enabled: true, min: 1, max: 2, points: 2, spacing: 'log'}}, frequencies: [1], results: [TE.run2D(oc)], status: 'complete'};
    a.drawBode();
    assert.equal(impOpt.disabled, true); assert.equal(e('bodeQuantity').value, 'terminalVoltage');
  });
  await check('Session log and project history distinguish runs from UI errors, debounce typing, and record imports/saves accurately', async () => {
    const flush = () => new Promise(resolve => queueMicrotask(resolve));
    const {context, app: a, el: e, makeEl} = appContext({preset: 'layers'});
    const historyTexts = () => e('historyList').children.map(li => `${li.children[1].textContent}: ${li.children[2].textContent}`);
    const logItems = () => e('logList').children.map(li => ({cls: li.className, msg: li.children[2].textContent}));
    e('elapsed').textContent = '1.8 s';
    // Non-run notice errors must NOT record a bogus Run entry with stale elapsed time.
    a.notice('Import failed', true); await flush();
    assert(!historyTexts().some(t => t.startsWith('Run:')), 'Non-run error recorded as Run: ' + historyTexts().join(' | '));
    // Actual COMPUTING -> CONVERGED run DOES record Run with elapsed time.
    e('badge').className = ''; e('badge').textContent = 'COMPUTING'; await flush();
    e('badge').textContent = 'CONVERGED'; await flush();
    assert(historyTexts().includes('Run: CONVERGED · 1.8 s'));
    // Failed ZIP export logs as lv-error even while badge remains CONVERGED.
    e('status').textContent = 'Project save failed: Disk full'; await flush();
    assert.equal(logItems().at(-1).cls, 'lv-error');
    // Mid-sweep unconverged point logs as lv-warn while badge is COMPUTING; browsing a point does not inflate warnings.
    e('badge').className = ''; e('badge').textContent = 'COMPUTING'; a.worker = {}; await flush();
    const beforeWarn = Number(e('logCount').textContent || 0);
    e('status').textContent = 'Frequency 1/2 · 1 Hz did not converge in 20 cycles. Kept as unconverged (excluded from Bode); continuing.'; await flush();
    assert.equal(logItems().at(-1).cls, 'lv-warn');
    assert.equal(Number(e('logCount').textContent), beforeWarn + 1);
    a.worker = null; e('badge').textContent = 'SWEEP COMPLETE'; await flush();
    const afterSweepWarn = Number(e('logCount').textContent);
    e('status').textContent = 'Sweep map / report: 1 Hz · unconverged, excluded from Bode'; await flush();
    assert.equal(Number(e('logCount').textContent), afterSweepWarn);
    // Typing in a focused <input> debounces validation logging until commit; transient invalid keystrokes fixed before commit log nothing.
    const numInput = makeEl('lx', 'INPUT'); numInput.type = 'number'; context.document.activeElement = numInput;
    const box = e('validationSummary');
    const li1 = makeEl('', 'LI'); li1.textContent = 'lx — must be positive';
    box.querySelectorAll = s => s === 'li' ? [li1] : [];
    const countBeforeTyping = Number(e('logCount').textContent);
    box.hidden = false; box.innerHTML = '<ul><li>1</li></ul>'; await flush();
    box.innerHTML = '<ul><li>2</li></ul>'; await flush();
    assert.equal(Number(e('logCount').textContent), countBeforeTyping, 'Keystrokes logged prematurely before commit');
    box.hidden = true; box.innerHTML = ''; await flush();
    context.document.listeners.change({target: numInput});
    assert.equal(Number(e('logCount').textContent), countBeforeTyping, 'Transient fixed input logged a false error');
    // Committed invalid value logs exactly once on change.
    box.hidden = false; box.innerHTML = '<ul><li>bad</li></ul>'; await flush();
    context.document.listeners.change({target: numInput});
    assert.equal(Number(e('logCount').textContent), countBeforeTyping + 1);
    context.document.activeElement = null;
    // Model-only project import and consecutive identical-badge project imports all enter Project history.
    const modelZip = await context.TE.zipFiles([{name: 'project.json', data: JSON.stringify({format: 'thermoelectric-lab-project', version: context.TE.projectVersion, kind: 'model'})},
      {name: 'model.json', data: JSON.stringify(model())}]);
    e('projectFile').files = [modelZip]; await a.importProject();
    assert(historyTexts().includes('Import: PROJECT · MODEL ONLY'));
    const singleFiles = await context.TE.completeResultsFiles(dc, {probe: 0});
    singleFiles.push({name: 'project.json', data: JSON.stringify({format: 'thermoelectric-lab-project', version: context.TE.projectVersion, kind: 'single', selectedIndex: 0, view: {field: 'temperature', harmonic: 0, representation: 'amplitude', arrows: false, profileField: 'temperature', terminalTrace: 'voltage', timeFraction: 0, probe: 0, x: 0, y: 0}, bodeOptions: null})});
    const mEntry = singleFiles.find(f => f.name === 'manifest.json');
    if (mEntry) { const d = JSON.parse(mEntry.data); d.files.push('project.json'); mEntry.data = JSON.stringify(d); }
    const resZip = await context.TE.zipFiles(singleFiles);
    e('projectFile').files = [resZip]; await a.importProject();
    e('projectFile').files = [resZip]; await a.importProject();
    assert.equal(historyTexts().filter(t => t === 'Import: PROJECT · CONVERGED').length, 2);
    // Electrode edits name which electrode was edited; thermal-AC runs with DC electrical drive log AC single frequency.
    const settingsEl = makeEl('', 'FIELDSET'); settingsEl.className = 'settings';
    const elec = makeEl('', 'DIV'); elec.className = 'electrode';
    const h3 = makeEl('', 'H3'); h3.textContent = 'SOURCE ELECTRODE';
    elec.querySelector = s => s === 'h3' ? h3 : null;
    const startLabel = makeEl('', 'LABEL'); startLabel.textContent = 'Range start';
    const startInput = makeEl('sourceStart', 'INPUT'); startInput.value = '25';
    settingsEl.appendChild(elec); elec.appendChild(startLabel); startLabel.appendChild(startInput);
    context.document.listeners.change({target: startInput});
    assert(historyTexts().some(t => t.includes('source electrode · Range start = 25')));
    e('excitationMode').value = 'steady'; a.config.mode = 'periodic'; e('frequency').value = '5'; e('samples').value = '64';
    e('status').textContent = 'Solving coupled 2D transport…'; await flush();
    assert(logItems().some(x => x.msg.includes('Run started: AC single frequency 5 Hz, 64 steps/period')));
  });
  await check('Recoverable errors do not taint later sweep selection or successful save messages', async () => {
    const {app: a, el: e} = appContext(), flush = () => new Promise(resolve => queueMicrotask(resolve));
    a.result = structuredClone(ac); a.config = a.result.config;
    a.sweepResult = {config: a.config, results: [a.result], frequencies: [ac.frequency], status: 'complete'};
    a.notice('Project import failed: test', true); await flush();
    const count = Number(e('logCount').textContent);
    a.selectSweepPoint(0); await flush();
    assert.equal(e('badge').textContent, 'SWEEP COMPLETE'); assert.equal(e('badge').className, '');
    assert.equal(Number(e('logCount').textContent), count);
    assert.equal(e('logList').children.at(-1).className, 'lv-info');
    a.sweepResult.status = 'stopped'; a.notice('Bad material JSON', true); a.selectSweepPoint(0); await flush();
    assert.equal(e('badge').textContent, 'SWEEP STOPPED'); assert.equal(e('badge').className, 'warning');
    a.inputsChanged = true; a.notice('Bad material JSON again', true); a.selectSweepPoint(0);
    assert.equal(e('badge').textContent, 'INPUTS CHANGED'); assert.equal(e('badge').className, '');
    a.sweepResult = null; a.inputsChanged = false; a.result.converged = false;
    a.notice('Bad project ZIP', true); a.clearNoticeError();
    assert.equal(e('badge').textContent, 'UNCONVERGED'); assert.equal(e('badge').className, 'warning');
    a.notice('Bad project ZIP again', true); await flush();
    e('status').textContent = 'Project saved with its results.'; await flush();
    assert.equal(e('logList').children.at(-1).className, 'lv-ok', 'Success classification is independent of a stale badge');
  });
  await check('Thin-strip Hall probe labels remain separate in canvas and exported SVG', () => {
    const c = app.jouleContactsConfig();
    const labels = [], recorder = {save: noop, restore: noop, fillRect: noop, strokeRect: noop, strokeText: noop,
      fillText(...args) { labels.push({args, align: this.textAlign}); }};
    app.hallMarkers({ctx: recorder, left: 50, top: 20, w: 400, h: 20}, c);
    assert.deepEqual(labels.map(x => x.align), ['right', 'left']);
    assert(labels[0].args[1] < labels[1].args[1]);
    const html = TE.resultReport(TE.run2D(c)).html;
    const plus = html.match(/<text x="([^"]+)" y="([^"]+)"[^>]*text-anchor="([^"]+)"[^>]*>P\+<\/text>/),
      minus = html.match(/<text x="([^"]+)" y="([^"]+)"[^>]*text-anchor="([^"]+)"[^>]*>P−<\/text>/);
    assert(plus && minus); assert.equal(plus[3], 'end'); assert.equal(minus[3], 'start');
    assert(Number(plus[1]) < Number(minus[1]), 'Exported labels extend away from each other even at the same height');
  });
  await check('Canvas clearing resets sub-1 DPR transforms; Hall markers use contrast halos; extreme aspect ratios clamp cleanly', () => {
    const {context, app: a, el: e} = appContext({preset: 'layers'});
    context.devicePixelRatio = 0.5;
    const calls = [];
    for (const id of ['resultCanvas', 'profileCanvas', 'geometryCanvas']) {
      const c = e(id);
      c.clientWidth = 700; c.clientHeight = 400;
      c.getContext = () => new Proxy({}, {
        get: (_, k) => k === 'measureText' ? () => ({width: 12}) : (...args) => calls.push([id, k, args]),
        set: (_, k, v) => (calls.push([id, 'set:' + k, v]), true)
      });
    }
    const slim = {...model(), lx: .01, ly: 1e-5, electrical: {...model().electrical, value: {bias: 1e-4, amplitude: 0, phase: 0}}}; // 1000:1 thin-film cross section
    const f = a.canvasFrame('resultCanvas', slim);
    assert(f.h >= 20 && f.w > 500, `Expected clamped height >= 20, got ${f.h}`);
    const rcTexts = calls.filter(([id, k]) => id === 'resultCanvas' && k === 'fillText').map(([, , [t]]) => t);
    assert(rcTexts.some(t => t.includes('display aspect scaled')));
    // Only 2 y-axis ticks (0 and ly) plus 2 x/y titles + x ticks: no 5 stacked y-ticks.
    assert(rcTexts.length <= 9, 'Expected intermediate y-ticks omitted on thin strip, got ' + rcTexts.length);
    calls.length = 0;
    a.clearResults('Cleared');
    for (const id of ['resultCanvas', 'profileCanvas']) {
      const idxTransform = calls.findIndex(([cid, k, args]) => cid === id && k === 'setTransform' && args.join(',') === '1,0,0,1,0,0');
      const idxClear = calls.findIndex(([cid, k, args]) => cid === id && k === 'clearRect' && args[2] === e(id).width && args[3] === e(id).height);
      assert(idxTransform >= 0 && idxClear > idxTransform, `clearResults must reset transform before clearRect on ${id}`);
    }
    calls.length = 0;
    a.hallMarkers({ctx: e('geometryCanvas').getContext('2d'), left: 50, top: 20, w: 400, h: 200}, model());
    const strokes = calls.filter(([, k]) => k === 'strokeText').map(([, , [t]]) => t);
    const fills = calls.filter(([, k]) => k === 'fillText').map(([, , [t]]) => t);
    assert.deepEqual(strokes, ['P+', 'P−']); assert.deepEqual(fills, ['P+', 'P−']);
    // Exported SVG also applies a light halo stroke on P+/P− and clamps extreme aspect ratio.
    const slimRes = TE.run2D(slim), report = TE.resultReport(slimRes).html;
    assert(report.includes('paint-order="stroke">P+</text>') && report.includes('(aspect scaled)'));
  });
  await check('3D solver speedups: banded LU tracks row upper bounds with pivoting and thermalSolve caches factorizations', () => {
    // Force row swaps across full bandwidth (zero diagonal on earlier rows) and verify exact dense residual.
    const mesh = new TE.Mesh2D({nx: 5, ny: 4, lx: .005, ly: .004}), K = new Float64Array(16 * mesh.cells.length);
    let seed = 17; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    mesh.cells.forEach((_, c) => {
      for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) K[16 * c + 4 * p + q] = p === q ? (c % 2 === 0 ? 0 : .2) : 2.5 * (rnd() - .5);
    });
    const diag = Array.from({length: mesh.n}, (_, i) => i % 3 === 0 ? 0 : 1.5), fixed = new Map([[0, 2], [mesh.n - 1, -1]]);
    const rhs = Array.from({length: mesh.n}, () => 4 * (rnd() - .5));
    const x = TE.cellSystem(mesh, K, diag, fixed)(rhs, fixed);
    const Ax = diag.map((d, i) => d * x[i]);
    mesh.cells.forEach((cell, c) => { for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) Ax[cell.nodes[p]] += K[16 * c + 4 * p + q] * x[cell.nodes[q]]; });
    for (let i = 0; i < mesh.n; i++) {
      if (fixed.has(i)) assert.equal(x[i], fixed.get(i));
      else assert(Math.abs(Ax[i] - rhs[i]) < 1e-12, `Node ${i} residual ${Math.abs(Ax[i] - rhs[i])}`);
    }
    // Periodic magnetic run with Righi–Leduc and alpha = 0: thermalSolve reuses the cached factorization across Picard & BDF2 steps.
    const rl = model(true); rl.magneticField = 1;
    rl.materials[0] = {...rl.materials[0], righiLeduc: .02, hall: -1e-4};
    let factorizations = 0; const origCellSystem = TE.cellSystem;
    TE.cellSystem = (...args) => { factorizations++; return origCellSystem(...args); };
    let r;
    try { r = TE.run2D(rl); } finally { TE.cellSystem = origCellSystem; }
    // 1 electric factorization + 2 thermal factorizations (backward-Euler step 1 + BDF2 step 2..N) across all cycles!
    assert(r.converged && factorizations <= 4, `Expected <= 4 banded LU factorizations across whole periodic run, got ${factorizations}`);
    assert(Math.abs(r.diagnostics.cycleEnergyResidualWatts) < 1e-5 * r.diagnostics.cycleMeanPowerWatts);
  });
  await check('Shell interactions: dialog backdrop close, layered Escape dismissal, tab tip closure and URL deep-link startup', () => {
    const {context, app: a, el: e, makeEl} = appContext({preset: 'layers'}, {search: '?tab=solver'});
    // Backdrop click on #shortcutHelp closes it; click on inner dialog child keeps it open.
    const help = e('shortcutHelp'), inner = makeEl('', 'DIV'); help.appendChild(inner);
    help.showModal(); assert.equal(help.open, true);
    help.listeners.click({target: inner}); assert.equal(help.open, true);
    help.listeners.click({target: help}); assert.equal(help.open, false);
    // Layered Escape: open #logDrawer + #exportMenu; first Escape closes #exportMenu only, second closes #logDrawer and focuses #logToggle.
    const drawer = e('logDrawer'), menu = e('exportMenu');
    drawer.hidden = false; menu.hidden = false; menu.contains = () => false;
    let toggleFocused = 0; e('logToggle').focus = () => toggleFocused++;
    const makeKey = key => { const ev = {key, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }}; return ev; };
    context.document.listeners.keydown(makeKey('Escape'));
    assert.equal(menu.hidden, true); assert.equal(drawer.hidden, false);
    context.document.listeners.keydown(makeKey('Escape'));
    assert.equal(drawer.hidden, true); assert.equal(toggleFocused, 1);
  });
  await check('Sixth review: probe noise reads zero, the second-law text matches the library, one cache tag, run messages logged as runs', async () => {
    // Probes at the same potential: the difference is solver rounding and reads 0, on the page and in the report.
    const flat = TE.run2D(TE.default2D()), four = TE.fourTerminal(flat);
    assert(Math.abs(TE.hallVoltage(flat).value) < four.floor && four.voltage === 0 && four.resistance === 0);
    assert(TE.resultReport(flat).html.includes('<td>Voltage probes ΔV = V(P+) − V(P−) (V)</td><td>0</td>'));
    const open = TE.default2D(); open.electrical.kind = 'open_circuit';
    assert.equal(TE.fourTerminal(TE.run2D(open)).resistance, null);
    // A real difference is untouched, with or without field.
    const hallBar = TE.default2D();
    hallBar.materials = hallBar.materials.map(m => ({...m, hall: 1e-6})); hallBar.magneticField = 1;
    const hr = TE.run2D(hallBar);
    assert.equal(TE.fourTerminal(hr).voltage, TE.hallVoltage(hr).value);
    assert(TE.fourTerminal(hr).voltage !== 0);
    // README: no library material reaches the second-law limit within ±100 T at 300 K.
    const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8'), merits = {};
    for (const file of JSON.parse(fs.readFileSync(path.join(root, 'lib', 'index.json'), 'utf8')).files) {
      const m = JSON.parse(fs.readFileSync(path.join(root, 'lib', file), 'utf8')).material;
      merits[file] = TE.ettingshausenMerit(1 / m.sigma, m.k, m, 300, 100);
      assert(merits[file] < 1, file);
    }
    assert(readme.includes('No library material reaches it within ±100 T') && !readme.includes('only bismuth can reach it'));
    assert.equal(merits['Bi2Te3.json'].toFixed(2), '0.13'); assert.equal(merits['PbTe.json'].toFixed(2), '0.08'); assert.equal(merits['Bismuth.json'].toFixed(3), '0.010');
    // One version tag on every script and stylesheet, the same as the README example and the About box.
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), tags = new Set(html.match(/\?v=[\d.]+/g));
    assert.equal(tags.size, 1);
    const version = [...tags][0].slice(3);
    assert(readme.includes(`assets/core.js?v=${version}`) && html.includes(`TE-3D · v ${version}<`));
    // The built-in copies named in lib/README are the ones the application carries.
    const libReadme = fs.readFileSync(path.join(root, 'lib', 'README.md'), 'utf8');
    for (const file of Object.keys(app.libraryCopies)) assert(libReadme.includes('`' + file.replace('.json', '') + '`'), file);
    assert(libReadme.includes(`the ${['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'][Object.keys(app.libraryCopies).length]} library materials`));
    // Run outcomes that mention a saved cycle or an export are run lines, not project lines.
    const {app: a, el: e} = appContext({preset: 'layers'});
    const logged = async text => {
      e('logList').children.length = 0; e('status').textContent = text;
      await new Promise(resolve => setTimeout(resolve, 0));
      return e('logList').children.at(-1)?.children[1].textContent;
    };
    assert.equal(await logged('Stopped by user. Showing the latest saved complete cycle of this run; harmonics are provisional.'), 'run');
    assert.equal(await logged('Calculation failed: x. Showing the latest saved complete cycle of this run; harmonics are provisional.'), 'run');
    assert.equal(await logged('Project saved with its results. Import project reopens it without recalculation.'), 'project');
    assert.equal(await logged('Sweep map / report: 2 Hz · converged · inputs changed since this sweep; run again to export.'), 'status');
    // The workflow rail names the solver that will run, not the selector.
    const shell = fs.readFileSync(path.join(root, 'assets', 'ui-shell.js'), 'utf8');
    assert(shell.includes("[val('mode')]") && !shell.includes("steady: 'DC'}[val('excitationMode')]"));
    // Card fields are reported by model path, never by a generated tooltip id.
    assert(fs.readFileSync(path.join(root, 'assets', 'ui-model.js'), 'utf8').includes('path: fieldPath(e)'));
    void a;
  });
  await check('Seventh review: lazy check messages, report noise phases, one sweep validation, final second-law error, one copper', async () => {
    // Range and material checks keep their messages, now built only on failure.
    assert.throws(() => TE.checkRange(2e6, 'voltage'), /voltage is outside the application operating range \(absolute limit 1000000 SI units\)/);
    assert.throws(() => TE.checkRange(.5, 'temperature'), /temperature is outside the application operating range \(1–2000 K\)/);
    assert.equal(TE.checkRange(-3, 'current'), -3);
    const bad = new TE.ThermoelectricMaterial({name: 'Q', rho: 1, Cp: 1, k: 1, sigma: -1, alpha: NaN});
    assert.throws(() => bad.electricalConductivity(300), /^Error: Q: sigma must be positive\.$/);
    assert.throws(() => bad.seebeck(300), /^Error: Q: alpha must be finite\.$/);
    assert.throws(() => TE.finite(Infinity, 'X'), /^Error: X must be finite\.$/);
    // Report: a harmonic below 1E-9 of the largest one of its quantity is noise, so its phase is blank (as on the page).
    const r = TE.run2D(model(true));
    r.harmonics.terminalVoltage[2] = {re: 1e-14, im: 1e-14};
    const html = TE.resultReport(r).html;
    assert(html.includes('<tr><td>2</td><td>4</td><td>1.41421e-14</td><td>—</td><td>1e-14</td><td>1e-14</td></tr>'), 'noise phase blank');
    assert(/<tr><td>1<\/td><td>2<\/td><td>[^<]+<\/td><td>-?\d/.test(html), 'real 1ω phase shown');
    // A sweep validates the model once, then only the time step of each frequency.
    const sweep = {...model(true), sweep: {enabled: true, min: 1, max: 100, points: 50, spacing: 'log'}}, validate = TE.validate2DConfig;
    let calls = 0;
    TE.validate2DConfig = c => (calls++, validate(c));
    try { assert.equal(TE.validateSweep(sweep).length, 50); } finally { TE.validate2DConfig = validate; }
    assert.equal(calls, 1);
    assert.throws(() => TE.validateSweep({...sweep, sweep: {...sweep.sweep, max: 1e307, points: 2}}),
      e => e.validationIssues?.[0]?.path === 'frequency' && /unrepresentable time step/.test(e.message));
    // A state past the second-law limit is rejected once, without a damped repeat of the same solve.
    const flux = () => ({kind: 'flux', value: {bias: 0, amplitude: 0, phase: 0}, h: 0});
    const cooler = {...TE.default2D(), description: undefined, mode: 'steady', nx: 16, ny: 16, lx: 4e-3, ly: 1.6e-3, depth: 1e-3, magneticField: 1,
      materials: [{name: 'E', color: '#73d8d0', rho: 7700, Cp: 150, k: 1.5, sigma: 1e5, alpha: 0, beta: 0, alphaSlope: 0, hall: 0, nernst: 2e-4, righiLeduc: 0, magnetoresistance: 0}],
      materialMap: Array(256).fill(0), thermal: {left: flux(), right: flux(), top: flux(), bottom: {kind: 'temperature', value: {bias: 300, amplitude: 0, phase: 0}, h: 0}},
      electrical: {kind: 'current', value: {bias: 2, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]}};
    const solver = TE.from2DConfig(cooler), picard = solver.picard;
    let attempts = 0;
    solver.picard = function (...args) { attempts++; return picard.apply(this, args); };
    assert.throws(() => solver.solveSteady(), /Ettingshausen figure of merit .* ≥ 1/);
    assert.equal(attempts, 1); assert.equal(solver.undampedFailures, 0);
    // The tightened conjugate-gradient tolerance stops above the rounding level.
    const core = fs.readFileSync(path.join(root, 'assets', 'core.js'), 'utf8');
    assert(core.includes('linearRtol = Math.max(linearRtol / 100, 2e-14)') && !core.includes('1e-16);'));
    // A worker failure without a message still explains itself.
    assert(fs.readFileSync(path.join(root, 'assets', 'ui-worker.js'), 'utf8').includes("'Worker error: ' + (e?.message || "));
    // Built-in examples are validated before they replace the model.
    const {app: a, el: e, context} = appContext({preset: 'layers'}), before = a.config, assertValid = context.TE.assertValid2DConfig;
    context.TE.assertValid2DConfig = () => { throw new Error('rejected'); };
    try { e('preset').value = 'spreading'; await a.loadPreset(); } finally { context.TE.assertValid2DConfig = assertValid; }
    assert.equal(a.config, before); assert.equal(e('badge').textContent, 'ERROR'); assert.match(e('status').textContent, /Could not load the example: rejected/);
    // One copper: the startup and Joule examples use the lib/Copper.json values.
    const copper = app.parseMaterialJson(fs.readFileSync(path.join(root, 'lib', 'Copper.json'), 'utf8')),
      keys = ['name', 'rho', 'Cp', 'k', 'sigma', 'alpha', 'beta', 'alphaSlope', 'hall', 'nernst', 'righiLeduc', 'magnetoresistance', 'color'];
    for (const key of keys) assert.equal(TE.libraryCopper[key], copper[key], key);
    assert.deepEqual(TE.default2D().materials[0], {...TE.libraryCopper});
    assert.deepEqual(app.jouleContactsConfig().materials[1], {...TE.libraryCopper});
    assert.equal(app.libraryCopies['Copper.json'][1], TE.libraryCopper);
    // Documentation: report precision.
    assert(fs.readFileSync(path.join(root, 'README.md'), 'utf8').includes('projects and CSV files keep full precision, and report tables show 6 significant digits'));
  });
  await check('Eighth review: long strips, reproducible checkpoints, key walk on import, one range check per result, extrapolation windows', async () => {
    // A strip longer than the former fixed limit of 4000 conjugate-gradient iterations solves, to rounding.
    const strip = model(); Object.assign(strip, {nx: 4500, ny: 1, lx: .045, ly: 1e-5, materialMap: Array(4500).fill(0)});
    strip.electrical.value.bias = 1e-3;
    const long = TE.run2D(strip), expected = 1e-3 * .045 / (1e5 * 1e-5 * 1e-3);
    assert(Math.abs(long.terminalVoltage / expected - 1) < 1e-10, `strip voltage ${long.terminalVoltage}`);
    // Running out of iterations is reported as such, and the insulator is named only as the likely cause.
    const solver = TE.from2DConfig(model()), T = solver.initial(), p = solver.properties(T).p, zero = Array(solver.mesh.n).fill(0);
    let limit;
    try { TE.graphSolve(solver.mesh, p.map(v => v.g), zero, zero, new Map([[0, 1], [5, 1], [4, 0], [9, 0]]), {maxIter: 1}); } catch (e) { limit = e; }
    assert(limit?.iterationLimit && /in 1 iterations/.test(limit.message), String(limit?.message));
    assert.match(TE.electricalSolveError(limit).message, /^Electrical solve failed .*ran out of iterations.*likely cause/);
    assert.doesNotMatch(TE.electricalSolveError(limit).message, /Move the electrode/);
    assert.match(TE.electricalSolveError(new Error('x')).message, /Move the electrode onto a conductor/);
    // Checkpoints follow the wall clock: taking them must not change the run by a single bit.
    const leg = TE.default2D(); Object.assign(leg, {mode: 'periodic', nx: 12, ny: 2, frequency: .5, samples: 64, maxPeriods: 40,
      materialMap: Array.from({length: 24}, (_, i) => i % 12 < 2 || i % 12 >= 10 ? 0 : 1)});
    leg.electrical.value = {bias: 0, amplitude: 1, phase: 0};
    const periodic = options => TE.from2DConfig(leg).solvePeriodic(.5, {samples: 64, maxPeriods: 40, ...options});
    let saved = 0;
    const quiet = periodic({}), watched = periodic({onCheckpoint: () => { saved++; }, checkpointEvery: 1, checkpointIntervalMs: 0});
    assert(saved >= 3 && quiet.converged && watched.converged, `${saved} checkpoints`);
    assert.deepEqual(watched.temperature, quiet.temperature); assert.deepEqual(watched.harmonics, quiet.harmonics);
    // Unsafe property names are rejected at any depth, without a JSON.parse reviver.
    for (const data of ['{"materials":[{"prototype":1}]}', '{"a":{"b":[[{"constructor":{}}]]}}']) {
      await assert.rejects(() => TE.zipFiles([metadataFile(), {name: 'model.json', data}, {name: 'results.json', data: '{}'}]).then(TE.readProjectZip), /Unsafe JSON/);
    }
    assert(!fs.readFileSync(path.join(root, 'assets', 'project.js'), 'utf8').includes('JSON.parse(text.decode(bytes), '));
    // A result is range-checked once on the page, however often it is displayed; a rejected one is never remembered.
    const checkResult = TE.checkResult; let scans = 0;
    TE.checkResult = r => (scans++, checkResult(r));
    try {
      app.checkResult(dc); app.checkResult(dc); assert.equal(scans, 1);
      const bad = {...dc, temperature: dc.temperature.map(() => 5000)};
      assert.throws(() => app.checkResult(bad), /Result rejected/); assert.throws(() => app.checkResult(bad), /Result rejected/); assert.equal(scans, 3);
    } finally { TE.checkResult = checkResult; }
    // Anchored runs extrapolate up to a drift ratio of 0.9995; a run without a thermal anchor keeps 0.995.
    const extrapolation = TE.cycleExtrapolation, windows = [];
    TE.cycleExtrapolation = (states, options) => (windows.push(options.maxRatio), extrapolation(states, options));
    try {
      TE.run2D(rc);
      assert(windows.length >= 1 && windows.every(v => v === undefined), `anchored: ${windows}`);
      windows.length = 0;
      const adiabatic = model(true); adiabatic.maxPeriods = 10; for (const side of ['left', 'right', 'top', 'bottom']) adiabatic.thermal[side] = {kind: 'flux', value: 0};
      assert.throws(() => TE.run2D(adiabatic), /Periodic state not reached/);
      assert(windows.length >= 1 && windows.every(v => v === .995), `no anchor: ${windows}`);
    } finally { TE.cycleExtrapolation = extrapolation; }
    assert.equal(TE.cycleExtrapolation([[0], [1], [1.999]], {maxRatio: .995}), null);
  });
  await check('Ninth review: export cycleStartTime, warning badges, sweepReport scale note, chart margins, bare referenceTemperature, voltageFloor, Bode h, heatColor NaN, hallProbes validation, startup null guard', async () => {
    // 1. TE.resultReport and terminal.csv agree on saved cycle start time when cycleStartTime is omitted.
    const noStart = structuredClone(ac); delete noStart.cycleStartTime;
    const expectedStart = (noStart.periods - 1) / noStart.frequency;
    assert(TE.resultReport(noStart).html.includes(`Saved cycle start (s)</td><td>${expectedStart}</td>`));
    assert(TE.resultReport(dc).html.includes('Saved cycle start (s)</td><td>0</td>'));
    const termCsv = await (await TE.completeResultsFiles(noStart)).find(f => f.name === 'terminal.csv').data.text();
    assert.equal(Number(termCsv.split(/\r?\n/)[1].split(',')[2]), expectedStart);
    // 2. retainResults, finishSweep and importProject style unconverged/stopped badges as warning.
    const {app: a, el: e} = appContext({preset: 'layers', bodeQuantity: 'terminalVoltage', bodeHarmonic: '1',
      bodeRepresentation: 'polar', bodeReference: 'time', bodeNormalization: 'raw', bodeScale: 'physical',
      bodeDb: '1', bodeX: '50', bodeY: '50', bodeFloor: '1e-12', bodeUnwrap: 'wrapped'});
    e('bodeQuantity').querySelector = () => ({});
    e('bodeReference').options = ['drive', 'time'].map(value => ({value}));
    a.checkpoint = structuredClone(ac); a.retainResults('Stopped by user.');
    assert.deepEqual([e('badge').textContent, e('badge').className], ['STOPPED · UNCONVERGED', 'warning']);
    a.activeSweep = {config: sweep.config, frequencies: [2, 4], results: [structuredClone(results[0])]};
    a.finishSweep('Stopped by user.', false);
    assert.deepEqual([e('badge').textContent, e('badge').className], ['SWEEP STOPPED', 'warning']);
    a.activeSweep = {config: sweep.config, frequencies: [2, 4], results: [structuredClone(results[0]), {...structuredClone(results[1]), converged: false}]};
    a.finishSweep('Sweep completed with 1 unconverged point(s).', true);
    assert.deepEqual([e('badge').textContent, e('badge').className], ['SWEEP COMPLETE', 'warning']);
    a.activeSweep = {config: sweep.config, frequencies: [2, 4], results: results.map(r => structuredClone(r))};
    a.finishSweep('Sweep completed.', true);
    assert.deepEqual([e('badge').textContent, e('badge').className], ['SWEEP COMPLETE', '']);
    const unconvAc = {...structuredClone(ac), converged: false, periodicError: 2};
    const unconvZip = await TE.zipFiles([...await TE.completeResultsFiles(unconvAc), {name: 'project.json', data: JSON.stringify({
      format: 'thermoelectric-lab-project', version: TE.projectVersion, kind: 'single', selectedIndex: 0,
      view: {field: 'temperature', harmonic: 0, representation: 'amplitude', arrows: false, profileField: 'temperature', terminalTrace: 'voltage', timeFraction: 0, probe: 0}, bodeOptions: null})}]);
    const origFiles = e('projectFile').files;
    try {
      e('projectFile').files = [unconvZip];
      await a.importProject();
      assert.deepEqual([e('badge').textContent, e('badge').className], ['PROJECT · UNCONVERGED', 'warning'], e('status').textContent);
    } finally { e('projectFile').files = origFiles; }
    // 3. sweepReport prints 'dB reference' only when scale === 'db'.
    const physHtml = app.sweepReport(sweep, results[0], {...bode, representation: 'polar', scale: 'physical'}).html;
    assert(physHtml.includes('Graphs use physical units.') && !physHtml.includes('dB reference'));
    const dbHtml = app.sweepReport(sweep, results[0], {...bode, representation: 'polar', scale: 'db', dbReference: 2}).html;
    assert(dbHtml.includes('Graphs use the dB scale (reference: 2 in module units).'));
    // 4. app.chart handles empty input, uses symmetric padding near 1e-9 relative spans, and widens L/R for long ticks.
    a.chart('probeChart', [], [], 'Empty');
    assert(e('probeChart').innerHTML.includes('No values to display.'));
    a.chart('probeChart', [0, 1], [300 - 1e-8, 300 + 1e-8], 'Flat');
    assert(!e('probeChart').innerHTML.includes('299.9999999'));
    a.chart('probeChart', [0, 333333], [300 - 1e-6, 300 + 1e-6], 'Temperature · K');
    const tinySvg = e('probeChart').innerHTML;
    assert(!tinySvg.includes('from 300 to 300') && /<text x="(\d+)" y="11"/.test(tinySvg));
    const leftMargin = Number(tinySvg.match(/<text x="(\d+)" y="11"/)[1]);
    assert(leftMargin > 68, `expected widened left margin for long tick, got ${leftMargin}`);
    // 5. parseMaterialJson checks referenceTemperature on both wrapped and bare objects.
    const baseMat = {...model().materials[0]};
    assert.equal(app.parseMaterialJson(JSON.stringify({...baseMat, referenceTemperature: 300})).name, baseMat.name);
    assert.throws(() => app.parseMaterialJson(JSON.stringify({...baseMat, referenceTemperature: 400})), /300 K/);
    assert.throws(() => app.parseMaterialJson(JSON.stringify({referenceTemperature: 400, material: baseMat})), /300 K/);
    assert.throws(() => app.parseMaterialJson(JSON.stringify({material: {...baseMat, referenceTemperature: 400}})), /300 K/);
    // 6. terminalQuantities.voltageFloor blanks noise voltage harmonic phases in exportSpectrum and terminal_harmonics.csv.
    const noisyV = structuredClone(ac);
    noisyV.harmonics = structuredClone(ac.harmonics);
    noisyV.harmonics.terminalVoltage = [{re: 1, im: 0}, {re: 10, im: 0}, {re: 1e-13, im: 1e-13}, {re: 0, im: 0}];
    assert(TE.terminalQuantities(noisyV).voltageFloor > 1e-13);
    let specCsv; a.download = (name, data) => {specCsv = data;}; a.result = noisyV; a.exportSpectrum();
    assert.equal(specCsv.split('\n')[3].split(',')[3], '');
    const thCsv = await (await TE.completeResultsFiles(noisyV)).find(f => f.name === 'terminal_harmonics.csv').data.text();
    assert.equal(thCsv.split(/\r?\n/)[3].split(',')[5], '');
    // 7. TE.bodeRows flags convection reference with undefined h as inactive.
    const undefConv = results.map(r => {
      const copy = structuredClone(r);
      copy.config.thermal.top = {kind: 'convection', value: {bias: 300, amplitude: 1, phase: 0}};
      return copy;
    });
    assert(TE.bodeRows(undefConv, {reference: 'top'}).every(row => row.reason === 'Convection reference is inactive (h = 0).'));
    // 8. TE.heatColor handles NaN and undefined without throwing and preserves endpoint clamping.
    assert.match(TE.heatColor(NaN), /^rgb\(\d+,\d+,\d+\)$/);
    assert.match(TE.heatColor(undefined), /^rgb\(\d+,\d+,\d+\)$/);
    assert.equal(TE.heatColor(-Infinity), TE.heatColor(0));
    assert.equal(TE.heatColor(Infinity), TE.heatColor(1));
    // 9. TE.validate2DConfig validates hallProbes even when electrical is missing or non-object.
    const noElec = model(); delete noElec.electrical;
    noElec.hallProbes = {plus: {x: .5, y: .5}, minus: {x: .5, y: .5}};
    const noElecIssues = TE.validate2DConfig(noElec);
    assert(noElecIssues.some(i => i.path === 'electrical') && noElecIssues.some(i => i.path === 'hallProbes.minus'));
    // 10. startup.js load listener does not throw when #startupError is missing.
    const handlers = {}, startupPage = {window: {addEventListener: (type, fn) => {handlers[type] = fn;}}, document: {getElementById: () => null}, navigator: {userAgent: 'test'}};
    vm.runInContext(fs.readFileSync(path.join(root, 'assets', 'startup.js'), 'utf8'), vm.createContext(startupPage));
    assert.doesNotThrow(() => handlers.load());
  });
  console.log(failures ? `\n${failures} regression check(s) FAILED, ${checks} passed.` : `\n${checks} regression checks passed.`);
})().catch(e => {console.error(e); process.exitCode = 1;});
