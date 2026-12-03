(function (app) {
  'use strict';
  // exponent ≠ 0: value is in SI units and shown scaled by 10^exponent (mm, %, µV/K); TE.readScaledInput
  // returns the SI value exactly while the display is unchanged (see TE.setScaledInput).
  app.numberAttrs = function numberAttrs(value, exponent = 0) {
    const shown = exponent ? TE.shiftDecimal(String(value), exponent) : value,
      display = app.esc(TE.formatInputNumber(shown));
    return `value="${display}" data-raw-number="${app.esc(shown)}" data-display-number="${display}"` +
      (exponent ? ` data-si-number="${app.esc(value)}" data-si-display="${display}" data-exponent="${exponent}"` : '');
  };
  app.input = function input(label, key, value, unit = '', exponent = 0) {
    return `<label>${label}<span>${unit}</span><input data-key="${key}" type="number" step="any" required ${['rho', 'Cp', 'k', 'sigma', 'h'].includes(key) ? 'min="0"' : ''} ${app.numberAttrs(value, exponent)}></label>`;
  };
  app.materialsForm = function materialsForm() {
    const canRemove = app.config.materials.length > 1;
    app.$('materialCards').innerHTML = app.config.materials.map((m, i) => `<div class="material-card" role="group" aria-label="Material ${i + 1}" data-material="${i}" style="--material-color:${TE.materialColor(m.color)}"><div class="name-row"><label>Material ${i + 1}<input data-key="name" maxlength="200" value="${app.esc(m.name)}"></label><label>Color<input type="color" data-key="color" value="${TE.materialColor(m.color)}"></label><button type="button" class="remove-material" data-remove="${i}" title="Remove material" aria-label="Remove material ${i + 1}" ${canRemove ? '' : 'disabled'}>✕</button></div><div class="grid2">${app.input('Density', 'rho', m.rho, 'kg/m³')}${app.input('Heat capacity', 'Cp', m.Cp, 'J/kg K')}${app.input('Thermal conductivity', 'k', m.k, 'W/m K')}${app.input('Electrical conductivity', 'sigma', m.sigma, 'S/m')}${app.input('Resistivity slope β', 'beta', m.beta ?? 0, '1/K')}${app.input('Seebeck α₃₀₀', 'alpha', m.alpha, 'µV/K', 6)}${app.input('Seebeck slope α′', 'alphaSlope', m.alphaSlope ?? 0, 'µV/K²', 6)}${app.input('Hall coefficient R_H', 'hall', m.hall ?? 0, 'm³/C')}${app.input('Nernst coefficient N', 'nernst', m.nernst ?? 0, 'V/(K·T)')}${app.input('Righi–Leduc S', 'righiLeduc', m.righiLeduc ?? 0, '1/T')}${app.input('Magnetoresistance m', 'magnetoresistance', m.magnetoresistance ?? 0, '1/T²')}</div></div>`).join('');
    app.palette();
    if (app.updateMaterialCap) app.updateMaterialCap();
  };
  app.palette = function palette() {
    app.$('palette').innerHTML = app.config.materials.map((m, i) => `<button class="swatch ${i === app.selected ? 'active' : ''}" data-select="${i}" aria-pressed="${i === app.selected}" style="--swatch:${TE.materialColor(m.color)}"><i></i>${app.esc(m.name)}</button>`).join('');
  };
  app.boundaryForm = function boundaryForm() {
    app.$('electrodes').innerHTML = ['source', 'sink'].map(name => {
      const e = app.config.electrical;
      return `<div class="electrode" role="group" aria-label="${name === 'source' ? 'Source' : 'Sink'} electrode"><h3>${name.toUpperCase()} ELECTRODE</h3><div class="grid3"><label>Side<select id="${name}Side">${['left', 'right', 'bottom', 'top'].map(side => `<option ${side === e[name + 'Side'] ? 'selected' : ''}>${side}</option>`).join('')}</select></label><label>Range start <span>%</span><input id="${name}Start" type="number" ${app.numberAttrs(e[name + 'Range'][0], 2)} min="0" max="100"></label><label>Range end <span>%</span><input id="${name}End" type="number" ${app.numberAttrs(e[name + 'Range'][1], 2)} min="0" max="100"></label></div></div>`;
    }).join('');
    app.$('thermalCards').innerHTML = ['left', 'right', 'bottom', 'top'].map(side => { const b = app.config.thermal[side]; return `<div class="thermal-card" role="group" aria-label="${side[0].toUpperCase() + side.slice(1)} thermal boundary" data-side="${side}"><h3>${side.toUpperCase()}</h3><label>Condition<select data-key="kind">${['temperature', 'flux', 'convection'].map(k => `<option value="${k}" ${b.kind === k ? 'selected' : ''}>${{
      temperature: 'Temperature · K',
      flux: 'Outward total flux · W/m²',
      convection: 'Convection · ambient K'
    }[k]}</option>`).join('')}</select></label><div class="grid3">${app.input('DC value', 'bias', typeof b.value === 'number' ? b.value : b.value.bias ?? 0)}${app.input('AC peak', 'amplitude', typeof b.value === 'number' ? 0 : b.value.amplitude ?? 0)}${app.input('Phase', 'phase', typeof b.value === 'number' ? 0 : b.value.phase ?? 0, '°')}${app.input('Convection h', 'h', b.h ?? 0, 'W/m² K')}</div></div>`; }).join('');
  };
  app.fill = function fill() {
    app.$('modelNote').textContent = app.config.description ?? '';
    app.$('modelNote').hidden = !app.config.description;
    app.$('presetHelp').hidden = !app.config.description;
    app.materialsForm();
    app.boundaryForm();
    const v = app.config.electrical.value;
    for (const [id, value, exponent] of [['lx', app.config.lx, 3], ['ly', app.config.ly, 3], ['depth', app.config.depth, 3],
      ['hallPlusX', app.config.hallProbes?.plus.x ?? .5, 2], ['hallPlusY', app.config.hallProbes?.plus.y ?? 0, 2],
      ['hallMinusX', app.config.hallProbes?.minus.x ?? .5, 2], ['hallMinusY', app.config.hallProbes?.minus.y ?? 1, 2]]) TE.setScaledInput(app.$(id), value, exponent);
    for (const [id, value] of Object.entries({
      nx: app.config.nx,
      ny: app.config.ny,
      electricalKind: app.config.electrical.kind,
      bias: typeof v === 'number' ? v : v.bias ?? 0,
      amplitude: typeof v === 'number' ? 0 : v.amplitude ?? 0,
      phase: typeof v === 'number' ? 0 : v.phase ?? 0,
      mode: app.config.mode,
      // Models saved in DC by earlier versions store frequency 0: offer the default for a switch to AC.
      frequency: app.config.frequency > 0 ? app.config.frequency : TE.default2D().frequency,
      samples: app.config.samples,
      maxPeriods: app.config.maxPeriods,
      magneticField: app.config.magneticField ?? 0
    })) {
      if (app.$(id).type === 'number') TE.setNumberInput(app.$(id), value);else app.$(id).value = value;
    }
    app.$('excitationMode').value = app.config.sweep?.enabled ? 'sweep' : app.config.mode === 'steady' || typeof v === 'number' || !(v.amplitude ?? 0) ? 'steady' : 'periodic';
    // A steady model ignores thermal AC: clear the peaks that would make it periodic. An inactive convection
    // side (h = 0) keeps its displayed values, as every disabled field does, for when h is raised again.
    if (app.config.mode === 'steady') document.querySelectorAll('[data-side]').forEach(card => {
      const b = app.config.thermal[card.dataset.side];
      if (b && (b.kind !== 'convection' || b.h > 0)) TE.setNumberInput(card.querySelector('[data-key="amplitude"]'), 0);
    });
    for (const [id, value] of Object.entries({
      sweepMin: app.config.sweep?.min ?? .1,
      sweepMax: app.config.sweep?.max ?? 100,
      sweepPoints: app.config.sweep?.points ?? 10
    })) TE.setNumberInput(app.$(id), value);
    app.$('sweepSpacing').value = app.config.sweep?.spacing ?? 'log';
    app.modes();
    app.drawGeometry();
    app.meshPreview();
    app.validateUI();
  };
  // Ignore fields whose boundary condition makes them inactive. Leave their
  // displayed values intact so switching back can restore the user's inputs.
  app.readBoundaryNumber = function readBoundaryNumber(element, inactiveValue = 0) {
    return element.disabled ? inactiveValue : TE.readNumberInput(element);
  };
  app.read = function read() {
    const c = JSON.parse(JSON.stringify(app.config));
    c.materials = [...document.querySelectorAll('[data-material]')].map(card => {
      const m = {};
      card.querySelectorAll('[data-key]').forEach(e => {
        TE.assert(e.value.trim() !== '', 'Complete material fields.');
        const key = e.dataset.key, exponent = Number(e.dataset.exponent ?? 0);
        m[key] = ['name', 'color'].includes(key) ? e.value : exponent ? TE.readScaledInput(e, exponent) : TE.readNumberInput(e);
      });
      return m;
    });
    for (const card of document.querySelectorAll('[data-side]')) {
      const v = {};
      card.querySelectorAll('[data-key]').forEach(e => {
        v[e.dataset.key] = e.dataset.key === 'kind' ? e.value : app.readBoundaryNumber(e, e.dataset.key === 'bias' ? 300 : 0);
      });
      c.thermal[card.dataset.side] = {
        kind: v.kind,
        value: {
          bias: v.bias,
          amplitude: v.amplitude,
          phase: v.phase
        },
        h: v.h
      };
    }
    c.electrical = {
      kind: app.$('electricalKind').value,
      value: {
        bias: app.readBoundaryNumber(app.$('bias')),
        amplitude: app.readBoundaryNumber(app.$('amplitude')),
        phase: app.readBoundaryNumber(app.$('phase'))
      }
    };
    for (const name of ['source', 'sink']) {
      c.electrical[name + 'Side'] = app.$(name + 'Side').value;
      c.electrical[name + 'Range'] = [app.scaledNum(name + 'Start', 2), app.scaledNum(name + 'End', 2)];
    }
    c.sweep = app.$('excitationMode').value === 'sweep' ? {
      enabled: true,
      min: app.num('sweepMin'),
      max: app.num('sweepMax'),
      points: app.num('sweepPoints'),
      spacing: app.$('sweepSpacing').value
    } : {
      enabled: false
    };
    c.magneticField = app.num('magneticField');
    c.hallProbes = {
      plus: {x: app.scaledNum('hallPlusX', 2), y: app.scaledNum('hallPlusY', 2)},
      minus: {x: app.scaledNum('hallMinusX', 2), y: app.scaledNum('hallMinusY', 2)}
    };
    c.mode = TE.inferSimulationMode(c);
    // DC models keep the periodic settings, so a later switch to AC restores them. In DC these fields are
    // inactive and never block a run: an empty or out-of-range entry keeps the model's (or default) value.
    const periodic = c.mode === 'periodic', defaults = TE.default2D(),
      kept = (id, ok, ...fallbacks) => {
        if (periodic) return app.num(id);
        let value;
        try {
          value = app.num(id);
        } catch {}
        return [value, ...fallbacks].find(ok);
      };
    c.frequency = c.sweep.enabled ? c.sweep.min : kept('frequency', v => Number.isFinite(v) && v > 0, app.config.frequency, defaults.frequency);
    c.samples = kept('samples', v => [64, 128, 256, 512, 1024].includes(v), app.config.samples, defaults.samples);
    c.maxPeriods = kept('maxPeriods', v => Number.isInteger(v) && v >= 3 && v <= 1000, app.config.maxPeriods, defaults.maxPeriods);
    return c;
  };
  app.modes = function modes() {
    const dc = app.$('excitationMode').value === 'steady',
      open = app.$('electricalKind').value === 'open_circuit';
    // DC disables the AC fields without erasing them, so switching back to AC restores them.
    // Disabled fields are read as 0 (readBoundaryNumber), so DC still solves without electrical AC.
    app.$('bias').disabled = open;
    app.$('amplitude').disabled = dc || open;
    app.$('phase').disabled = dc || open || Number(app.$('amplitude').value) === 0;
    const thermal = {};
    document.querySelectorAll('[data-side]').forEach(card => {
      const kind = card.querySelector('[data-key="kind"]').value,
        h = card.querySelector('[data-key="h"]'),
        a = card.querySelector('[data-key="amplitude"]'),
        bias = card.querySelector('[data-key="bias"]'),
        phase = card.querySelector('[data-key="phase"]');
      h.disabled = kind !== 'convection';
      const inactiveConvection = kind === 'convection' && h.value.trim() !== '' && Number(h.value) === 0;
      bias.disabled = inactiveConvection;
      // Thermal AC is independent of the electrical DC/AC selector.
      a.disabled = inactiveConvection;
      phase.disabled = inactiveConvection || Number(a.value) === 0;
      thermal[card.dataset.side] = {
        kind,
        h: Number(h.value),
        value: {
          amplitude: Number(a.value)
        }
      };
    });
    const mode = TE.inferSimulationMode({
      electrical: {
        kind: app.$('electricalKind').value,
        value: {
          amplitude: dc ? 0 : Number(app.$('amplitude').value)
        }
      },
      thermal
    });
    app.$('mode').value = mode;
    app.$('solverMethod').textContent = mode === 'steady' ? 'DC stationary' : 'Periodic';
    app.$('periodicSettings').hidden = mode === 'steady';
    app.$('periodicNote').hidden = mode === 'steady';
    for (const id of ['frequency', 'samples', 'maxPeriods']) app.$(id).disabled = mode === 'steady';
    const sweep = app.$('excitationMode').value === 'sweep',
      freqLabel = app.$('singleFrequencyLabel'),
      freqWrap = freqLabel.closest?.('.field-with-tip');
    app.$('sweepSettings').hidden = !sweep;
    freqLabel.hidden = sweep;
    if (freqWrap) freqWrap.hidden = sweep;
    app.$('frequency').disabled = sweep || mode === 'steady';
    for (const id of ['sweepMin', 'sweepMax', 'sweepPoints', 'sweepSpacing']) app.$(id).disabled = !sweep;
    // A sweep needs an AC excitation; without one, say so instead of naming a periodic method whose settings are hidden.
    if (sweep) app.$('solverMethod').textContent = mode === 'steady' ? 'Frequency sweep · needs a nonzero AC peak' : 'Periodic · frequency sweep';
  };
  app.paintAt = function paintAt(e) {
    if (app.busy || app.worker || app.importingProject || !app.geomFrame) return;
    const rect = app.$('geometryCanvas').getBoundingClientRect(),
      x = e.clientX - rect.left,
      y = e.clientY - rect.top,
      f = app.geomFrame;
    if (x < f.left || x >= f.left + f.w || y < f.top || y >= f.top + f.h) return;
    const i = Math.floor((x - f.left) / f.w * app.config.nx),
      j = app.config.ny - 1 - Math.floor((y - f.top) / f.h * app.config.ny);
    app.paintCell(j * app.config.nx + i);
  };
  // Shared by pointer strokes and the keyboard cell cursor of the material grid.
  app.paintCell = function paintCell(k) {
    if (app.busy || app.worker || app.importingProject) return;
    if (app.config.materialMap[k] === app.selected) return;
    app.config.materialMap[k] = app.selected;
    app.paintChanged = true; // validated once when the stroke ends
    app.dirty();
    // Coalesce redraws while dragging: at most one full canvas redraw per frame.
    if (!app.geometryFrame) app.geometryFrame = requestAnimationFrame(() => {
      app.geometryFrame = 0;
      app.drawGeometry();
    });
  };
  app.validationTargets = function validationTargets(path) {
    const direct = {
      lx: 'lx',
      ly: 'ly',
      depth: 'depth',
      nx: 'nx',
      ny: 'ny',
      mode: 'mode',
      frequency: 'frequency',
      samples: 'samples',
      maxPeriods: 'maxPeriods',
      'electrical.kind': 'electricalKind',
      'electrical.value.bias': 'bias',
      'electrical.value.amplitude': 'amplitude',
      'electrical.value.phase': 'phase',
      magneticField: 'magneticField',
      'sweep.min': 'sweepMin',
      'sweep.max': 'sweepMax',
      'sweep.points': 'sweepPoints',
      'sweep.spacing': 'sweepSpacing'
    };
    if (direct[path]) return [app.$(direct[path])];
    if (path === 'sweep.range') return [app.$('sweepMin'), app.$('sweepMax')];
    if (path === 'sweep') return ['sweepMin', 'sweepMax', 'sweepPoints', 'sweepSpacing'].map(app.$);
    const probe = path.match(/^hallProbes\.(plus|minus)$/);
    if (probe) return probe[1] === 'plus' ? [app.$('hallPlusX'), app.$('hallPlusY')] : [app.$('hallMinusX'), app.$('hallMinusY')];
    if (path === 'hallProbes') return ['hallPlusX', 'hallPlusY', 'hallMinusX', 'hallMinusY'].map(app.$);
    const material = path.match(/^materials\.(\d+)\.(\w+)$/);
    if (material) return [...document.querySelectorAll(`[data-material="${material[1]}"] [data-key="${material[2]}"]`)];
    const thermal = path.match(/^thermal\.(left|right|top|bottom)\.(?:value\.)?(\w+)$/);
    if (thermal) return [...document.querySelectorAll(`[data-side="${thermal[1]}"] [data-key="${thermal[2]}"]`)];
    const electrode = path.match(/^electrical\.(source|sink)(Side|Range)$/);
    if (electrode) return electrode[2] === 'Side' ? [app.$(electrode[1] + 'Side')] : [app.$(electrode[1] + 'Start'), app.$(electrode[1] + 'End')];
    return [];
  };
  // The name a user sees for a field: its card (material, thermal side, electrode) and its label text.
  // Empty when the label cannot be read; the validation summary then falls back to the model path.
  app.fieldLabel = function fieldLabel(e) {
    try {
      const label = e.labels?.[0] ?? e.closest?.('label'),
        name = label?.childNodes ? [...label.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim() : '';
      if (!name) return '';
      const card = e.closest?.('[data-material]'), side = e.closest?.('[data-side]'), electrode = e.closest?.('.electrode');
      const where = card ? `Material ${Number(card.dataset.material) + 1}`
        : side ? `${side.dataset.side[0].toUpperCase() + side.dataset.side.slice(1)} thermal boundary`
        : electrode ? electrode.getAttribute?.('aria-label') ?? '' : '';
      return !where || name.startsWith(where) ? name : `${where} · ${name}`;
    } catch { return ''; }
  };
  app.validateUI = function validateUI() {
    const controls = [...document.querySelectorAll('.settings input,.settings select')];
    controls.forEach(e => {
      e.setCustomValidity('');
      e.removeAttribute('aria-invalid');
      e.removeAttribute('aria-describedby');
      e.removeAttribute('title');
    });
    const issues = [];
    // Card fields are named by their model path (materials.1.nernst, thermal.left.value.bias), like the
    // issues of TE.validate2DConfig, never by an element id: the tooltips give some of them generated ids.
    const fieldPath = e => {
      const key = e.dataset.key, card = e.closest?.('[data-material]'), side = e.closest?.('[data-side]');
      if (key && card) return `materials.${card.dataset.material}.${key}`;
      if (key && side) return `thermal.${side.dataset.side}.${key === 'h' ? 'h' : 'value.' + key}`;
      return e.id || key;
    };
    for (const e of controls.filter(e => e.type === 'number' && !e.disabled)) {
      try {
        TE.readNumberInput(e);
      } catch {
        issues.push({
          path: fieldPath(e),
          message: 'Enter a finite numerical value.',
          elements: [e]
        });
      }
    }
    let warnings = [];
    if (!issues.length) {
      try {
        let draft = app.read();
        const g = app.geometryInput();
        if (Number.isInteger(g.nx) && Number.isInteger(g.ny) && g.nx >= 2 && g.ny >= 1 && (g.nx + 1) * (g.ny + 1) <= TE.nodeLimits.steady) draft = TE.remeshConfig(draft, {
          ...g,
          lx: app.config.lx,
          ly: app.config.ly,
          depth: app.config.depth
        });
        Object.assign(draft, g);
        const baseIssues = TE.validate2DConfig(draft);
        issues.push(...(draft.sweep?.enabled ? baseIssues.filter(e => e.path !== 'frequency') : baseIssues));
        warnings = TE.modelWarnings(draft);
        if (draft.sweep?.enabled) {
          try {
            TE.validateSweep(draft);
          } catch (e) {
            if (e.validationIssues) {
              for (const item of e.validationIssues) {
                const path = item.path === 'frequency' ? 'sweep.range' : item.path;
                if (!issues.some(x => x.path === path && x.message === item.message)) issues.push({path, message: item.message});
              }
            } else {
              const path = /minimum|maximum|too close/.test(e.message) ? 'sweep.range' : /points|retained data/.test(e.message) ? 'sweep.points' : /spacing/.test(e.message) ? 'sweep.spacing' : /AC excitation/.test(e.message) ? 'electrical.value.amplitude' : 'sweep';
              issues.push({path, message: e.message});
            }
          }
        }
      } catch (e) {
        issues.push({
          path: 'model',
          message: e.message
        });
      }
    }
    // Each listed issue names its field by the visible label and links to it; the field points back at
    // its line of the summary (aria-describedby), so the message is read with the field, not only in a title.
    const listed = 10, labels = [];
    app.validationIssueTargets = [];
    issues.forEach((issue, index) => {
      const targets = (issue.elements || app.validationTargets(issue.path)).filter(Boolean);
      app.validationIssueTargets.push(targets.find(e => !e.disabled) ?? targets[0] ?? null);
      labels.push(targets[0] ? app.fieldLabel(targets[0]) : '');
      for (const e of targets) {
        e.setCustomValidity(issue.message);
        e.setAttribute('aria-invalid', 'true');
        e.title = issue.message;
        if (index < listed) e.setAttribute('aria-describedby', [e.getAttribute?.('aria-describedby'), 'validationIssue' + index].filter(Boolean).join(' '));
      }
    });
    // Both boxes are polite live regions: rewrite them only when their text changes, so assistive
    // technology announces a new problem once rather than on every keystroke.
    const show = (id, html) => {
      const box = app.$(id);
      box.hidden = !html;
      if (box.dataset.shown !== html) {
        box.innerHTML = html;
        box.dataset.shown = html;
      }
    };
    show('validationSummary', issues.length ? '<strong>Correct these inputs before applying, exporting or running:</strong><ul>' + issues.slice(0, listed).map((e, i) => `<li id="validationIssue${i}">${labels[i] ? `<a href="#" data-issue="${i}">${app.esc(labels[i])}</a>` : `<b>${app.esc(e.path)}</b>`} — ${app.esc(e.message)}</li>`).join('') + '</ul>' + (issues.length > listed ? `<small>${issues.length - listed} more issue(s) are highlighted in the form.</small>` : '') : '');
    show('validationWarnings', warnings.length ? '<strong>Check before running (the model still runs):</strong><ul>' + warnings.map(w => `<li>${app.esc(w.message)}</li>`).join('') + '</ul>' : '');
    for (const id of ['run', 'save']) app.$(id).disabled = Boolean(app.busy || app.worker || app.exporting) || issues.length > 0;
    let pending = false,
      signature = null;
    try {
      const g = app.geometryInput();
      pending = app.meshChanged(g);
      signature = JSON.stringify(g);
    } catch {}
    const apply = app.$('applyGrid');
    apply.disabled = Boolean(app.busy || app.worker) || issues.length > 0 || !pending;
    apply.classList.toggle('mesh-pending', !apply.disabled);
    if (!pending) {
      app.lastMeshEdit = null;
      apply.classList.remove('mesh-flash');
    } else if (!apply.disabled && signature !== app.lastMeshEdit) {
      app.lastMeshEdit = signature;
      apply.classList.remove('mesh-flash');
      void apply.offsetWidth;
      apply.classList.add('mesh-flash');
    }
    return issues.length === 0;
  };
  app.geometryInput = function geometryInput() {
    return {
      nx: app.num('nx'),
      ny: app.num('ny'),
      lx: app.scaledNum('lx', 3),
      ly: app.scaledNum('ly', 3),
      depth: app.scaledNum('depth', 3)
    };
  };
  app.meshChanged = function meshChanged(g) {
    return g.nx !== app.config.nx || g.ny !== app.config.ny || Math.abs(g.lx - app.config.lx) > 1e-14 || Math.abs(g.ly - app.config.ly) > 1e-14 || Math.abs(g.depth - app.config.depth) > 1e-14;
  };
  app.meshPreview = function meshPreview() {
    try {
      const g = app.geometryInput(),
        valid = Number.isInteger(g.nx) && Number.isInteger(g.ny) && g.nx >= 2 && g.ny >= 1;
      app.$('meshSummary').textContent = valid ? `${g.nx} × ${g.ny} = ${g.nx * g.ny} elements / ${(g.nx + 1) * (g.ny + 1)} nodes` : 'Enter whole-number counts: Nx ≥ 2 and Ny ≥ 1.';
      app.$('meshPending').textContent = valid && (g.nx + 1) * (g.ny + 1) > TE.nodeLimits.steady ? `Too large: maximum ${TE.nodeLimits.steady} nodes.` : app.meshChanged(g) ? 'Pending change — Apply mesh, Run simulation or Save project will apply it.' : 'Mesh is up to date.';
    } catch {
      app.$('meshSummary').textContent = 'Enter valid dimensions and element counts.';
      app.$('meshPending').textContent = '';
    }
  };
  app.applyGeometry = function applyGeometry() {
    const c = app.read(),
      g = app.geometryInput(),
      candidate = TE.remeshConfig(c, g);
    TE.assertValid2DConfig(candidate);
    if (candidate.sweep?.enabled) TE.validateSweep(candidate);
    app.config = candidate;
    app.drawGeometry();
    app.meshPreview();
    app.validateUI();
    return app.config;
  };
  app.applyMesh = () => {
    if (app.busy) return;
    try {
      app.applyGeometry();
      app.dirty();
      app.history?.('Edit', `Apply mesh ${app.config.nx} × ${app.config.ny}`);
      app.$('status').textContent = `Mesh applied: ${app.config.nx} × ${app.config.ny} = ${app.config.nx * app.config.ny} elements, ${(app.config.nx + 1) * (app.config.ny + 1)} nodes. Inspect material regions after remeshing.`;
    } catch (e) {
      app.notice(e.message, true);
    }
  };
  app.fillMaterial = () => {
    if (app.busy) return;
    app.config.materialMap.fill(app.selected);
    app.drawGeometry();
    app.dirty();
    app.validateUI(); // the electrode checks depend on the material map
    app.history?.('Edit', `Filled domain with ${app.config.materials[app.selected]?.name || 'selected material'}`);
  };
  app.updateMaterialCap = () => {
    const atLimit = app.config.materials.length >= 12;
    if (app.$('addMaterial')) app.$('addMaterial').disabled = atLimit;
    if (app.$('presetMaterial')) app.$('presetMaterial').disabled = atLimit;
    if (app.$('materialFilesButton')) app.$('materialFilesButton').disabled = atLimit;
  };
  app.removeMaterial = (index) => {
    if (app.busy) return;
    if (app.config.materials.length <= 1) return;
    try {
      try {
        app.config = app.read();
      } catch {
        document.querySelectorAll('[data-material]').forEach(card => {
          const i = Number(card.dataset.material), m = app.config.materials[i];
          if (!m || i === index) return;
          card.querySelectorAll('[data-key]').forEach(e => {
            const key = e.dataset.key, exponent = Number(e.dataset.exponent ?? 0);
            try {
              if (['name', 'color'].includes(key)) m[key] = e.value;
              else if (e.value.trim() !== '') m[key] = exponent ? TE.readScaledInput(e, exponent) : TE.readNumberInput(e);
            } catch {}
          });
        });
      }
      const removed = app.config.materials[index]?.name || `Material ${index + 1}`;
      app.config.materials.splice(index, 1);
      let repainted = 0;
      for (let k = 0; k < app.config.materialMap.length; k++) {
        const m = app.config.materialMap[k];
        if (m === index) {
          app.config.materialMap[k] = 0;
          repainted++;
        } else if (m > index) app.config.materialMap[k] = m - 1;
      }
      if (app.selected === index) app.selected = 0;
      else if (app.selected > index) app.selected--;
      app.materialsForm();
      app.drawGeometry();
      app.dirty();
      app.validateUI();
      // Cells painted with the removed material now use material 1: say so, since the geometry changed.
      const replacement = app.config.materials[0]?.name || 'Material 1',
        summary = `Removed material ${removed}` + (repainted ? `; ${repainted} cell${repainted === 1 ? '' : 's'} painted with it now use ${replacement}.` : '.');
      app.$('status').textContent = summary + (repainted ? ' Inspect the material map on the Geometry tab.' : '');
      app.history?.('Edit', summary);
    } catch (e) {
      app.notice(e.message, true);
    }
  };
  app.addMaterial = () => {
    if (app.busy) return;
    try {
      app.config = app.read();
      TE.assert(app.config.materials.length < 12, 'Maximum 12 materials.');
      app.config.materials.push({
        name: 'New material',
        rho: 2000,
        Cp: 500,
        k: 2,
        sigma: 1e5,
        beta: 0,
        alpha: 0,
        alphaSlope: 0,
        hall: 0,
        nernst: 0,
        righiLeduc: 0,
        magnetoresistance: 0,
        color: ['#96a8f2', '#dd88b8', '#b1c47c'][app.config.materials.length % 3]
      });
      app.materialsForm();
      app.dirty();
      app.validateUI();
      app.history?.('Edit', 'Added material New material');
    } catch (e) {
      app.notice(e.message, true);
    }
  };
  // Material files use SI units, including alpha in V/K and alphaSlope in V/K².
  app.parseMaterialJson = function parseMaterialJson(text) {
    const data = JSON.parse(text);
    TE.assert(data && typeof data === 'object' && !Array.isArray(data), 'Expected a material JSON object.');
    TE.assert(data.referenceTemperature === undefined || data.referenceTemperature === 300,
      'Material properties must be referenced to 300 K.');
    const source = data.material ?? data;
    TE.assert(source && typeof source === 'object' && !Array.isArray(source), 'Expected a material object.');
    TE.assert(source.referenceTemperature === undefined || source.referenceTemperature === 300,
      'Material properties must be referenced to 300 K.');
    TE.assert(typeof source.name === 'string' && source.name.trim().length > 0 && source.name.length <= 200,
      'Material name must contain 1–200 characters.');
    const material = {name: source.name.trim()};
    for (const key of ['rho', 'Cp', 'k', 'sigma', 'alpha', 'beta', 'alphaSlope', 'hall', 'nernst', 'righiLeduc', 'magnetoresistance']) {
      const value = source[key] === undefined && ['beta', 'alphaSlope', 'hall', 'nernst', 'righiLeduc', 'magnetoresistance'].includes(key) ? 0 : source[key];
      TE.assert(typeof value === 'number' && Number.isFinite(value), `Material ${key} must be a finite number in SI units.`);
      if (['rho', 'Cp', 'k', 'sigma'].includes(key)) TE.assert(value > 0, `Material ${key} must be positive.`);
      material[key] = value;
    }
    TE.assert(source.color === undefined || /^#[0-9a-f]{6}$/i.test(source.color), 'Material color must use #RRGGBB.');
    material.color = TE.materialColor(source.color);
    return material;
  };
  app.importMaterialJson = async () => {
    const input = app.$('materialFiles');
    const file = input.files[0];
    if (!file) return;
    try {
      TE.assert(!app.worker && !app.importingProject, 'Wait until the current operation finishes.');
      TE.assert(file.size <= 65536, 'Material JSON must be at most 64 KB.');
      const material = app.parseMaterialJson(await file.text());
      if (app.busy || app.worker || app.importingProject) return;
      const config = app.read();
      TE.assert(config.materials.length < 12, 'Maximum 12 materials.');
      config.materials.push(material);
      app.config = config;
      app.materialsForm();
      app.drawGeometry();
      app.dirty();
      app.validateUI();
      app.history?.('Edit', `Imported material ${material.name}`);
    } catch (error) {
      if (!app.busy) app.notice(error.message, true);
    } finally {
      input.value = '';
    }
  };
  // Thermoelectric module example: one n/p Bi2Te3 couple between alumina plates, cut through the
  // middle of the legs. Cells are 0.2 mm (x) × 0.1 mm (y): legs 1.4 × 1.6 mm, copper 0.3 mm,
  // alumina 0.6 mm, air gap 1 mm. Material indices: 0 p, 1 n, 2 copper, 3 alumina, 4 air.
  app.moduleLayout = function moduleLayout() {
    const lead = 3, leg = 7, gap = 5, ceramic = 6, copper = 3, height = 16,
      nx = 2 * lead + 2 * leg + gap,
      ny = 2 * ceramic + 2 * copper + height,
      P = 0, N = 1, CU = 2, CERAMIC = 3, AIR = 4,
      map = Array(nx * ny).fill(AIR),
      fill = (i0, i1, j0, j1, m) => {
        for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) map[j * nx + i] = m;
      };
    const nStart = lead, pStart = lead + leg + gap, strap = ceramic, legBottom = ceramic + copper, legTop = legBottom + height;
    fill(0, nx, 0, ceramic, CERAMIC);
    fill(0, nx, ny - ceramic, ny, CERAMIC);
    fill(0, nStart + leg, strap, legBottom, CU); // left lead under the n leg
    fill(pStart, nx, strap, legBottom, CU); // right lead under the p leg
    fill(nStart, pStart + leg, legTop, legTop + copper, CU); // top strap joining the legs
    fill(nStart, nStart + leg, legBottom, legTop, N);
    fill(pStart, pStart + leg, legBottom, legTop, P);
    return {nx, ny, lx: 5e-3, ly: 3.4e-3, map, contact: [strap / ny, legBottom / ny]};
  };
  // Library materials used by the examples (the files behind "Select preset…"). Each entry has a
  // role check and a built-in copy that mirrors the library file; the copy is used only when the file
  // is missing, invalid or unsuitable (legs need the right Seebeck sign, copper must conduct, plates
  // and gaps must insulate).
  app.libraryCopies = {
    'Ge_p_reference.json': [m => m.sigma > 0 && m.hall > 0, {name: 'Ge-p, reference', rho: 5323, Cp: 310, k: 58, sigma: 8340.3, alpha: .0003282, beta: .00271, alphaSlope: 4.21e-7, hall: 7.43e-6, nernst: 3.08e-6, righiLeduc: 4.73e-5, magnetoresistance: .00134, color: '#b07a96'}],
    'Bi2Te3.json': [m => m.alpha > 0, {name: 'Bi2Te3 (p-type)', rho: 7740, Cp: 154.4, k: 1.6, sigma: 1.1e5, beta: 0, alpha: 2e-4, alphaSlope: 0, hall: 3.121e-07, nernst: 1.59e-06, righiLeduc: 0.013, magnetoresistance: 0.000307, color: '#73d8d0'}],
    'Bi2Te3_n_type.json': [m => m.alpha < 0, {name: 'Bi2Te3 n-type', rho: 7740, Cp: 154.4, k: 1.6, sigma: 1.1e5, beta: 0, alpha: -2e-4, alphaSlope: 0, hall: -3.121e-07, nernst: 1.59e-06, righiLeduc: -0.013, magnetoresistance: 0.000307, color: '#ae92d9'}],
    'Copper.json': [m => m.sigma > 1e6, TE.libraryCopper], // shared with the startup and Joule examples
    'Alumina.json': [m => m.sigma < 1e-6, {name: 'Alumina (Al2O3)', rho: 3750, Cp: 750, k: 24, sigma: 1e-12, beta: 0, alpha: 0, alphaSlope: 0, hall: 0, nernst: 0, righiLeduc: 0, magnetoresistance: 0, color: '#d9d4c7'}],
    'Air.json': [m => m.sigma < 1e-6, {name: 'Air (1 atm, still)', rho: 1.1614, Cp: 1007, k: .0263, sigma: 1e-14, beta: 0, alpha: 0, alphaSlope: 0, hall: 0, nernst: 0, righiLeduc: 0, magnetoresistance: 0, color: '#46535f'}]
  };
  // Reads one library material. Served over HTTP, the file in lib/ is read (an invalid file is reported,
  // never replaced). Opened from disk, browsers block reading lib/, so the record comes from
  // lib/catalog.js, the offline snapshot that build_catalog.py writes next to index.json.
  app.libraryRecord = async function libraryRecord(file) {
    const catalog = globalThis.TE_MATERIAL_CATALOG,
      offline = globalThis.location?.protocol === 'file:';
    if (!offline) {
      let text = null;
      try {
        const res = await fetch('lib/' + file, {cache: 'no-cache'});
        if (res.ok) text = await res.text();
      } catch {}
      if (text !== null) return {material: app.parseMaterialJson(text), via: 'file'};
    }
    TE.assert(catalog && Object.hasOwn(catalog, file), `Could not load lib/${file}. ${offline ? 'Run python lib/build_catalog.py to rebuild lib/catalog.js, or use Add material json.' : 'Check that the file exists in lib/.'}`);
    return {material: app.parseMaterialJson(JSON.stringify(catalog[file])), via: 'catalog'};
  };
  // Returns the materials in the order given and a description of where each came from.
  app.loadLibraryMaterials = async function loadLibraryMaterials(files) {
    const loaded = await Promise.all(files.map(async file => {
      const [ok, fallback] = app.libraryCopies[file];
      try {
        const {material, via} = await app.libraryRecord(file);
        if (!ok(material)) throw new Error();
        return {material, file, via};
      } catch {
        return {material: {...fallback}, file: null, via: null};
      }
    }));
    const library = loaded.filter(v => v.via === 'file').map(v => 'lib/' + v.file),
      snapshot = loaded.filter(v => v.via === 'catalog').map(v => v.file),
      builtIn = loaded.filter(v => !v.via).map(v => v.material.name),
      parts = [];
    if (library.length) parts.push('from ' + library.join(', '));
    if (snapshot.length) parts.push('from the lib/catalog.js copies of ' + snapshot.join(', '));
    if (builtIn.length) parts.push('built-in copies for ' + builtIn.join(', '));
    return {materials: loaded.map(v => v.material), source: parts.join('; ')};
  };
  app.moduleMaterials = async function moduleMaterials() {
    const result = await app.loadLibraryMaterials(['Bi2Te3.json', 'Bi2Te3_n_type.json', 'Copper.json', 'Alumina.json', 'Air.json']),
      [p, n] = result.materials;
    if (p.color.toLowerCase() === n.color.toLowerCase()) n.color = p.color.toLowerCase() === '#ae92d9' ? '#73d8d0' : '#ae92d9';
    return result;
  };
  app.moduleConfig = async function moduleConfig() {
    const {materials, source} = await app.moduleMaterials(),
      {nx, ny, lx, ly, map, contact} = app.moduleLayout(),
      flux = () => ({kind: 'flux', value: {bias: 0, amplitude: 0, phase: 0}, h: 0});
    return {
      ...TE.default2D(),
      description: 'Thermoelectric module: one Bi2Te3 n/p couple between alumina plates, cut through the middle of the legs (2D, depth 1.4 mm). ' +
        'Current enters the left copper lead, rises through the n leg, crosses the top strap and returns down the p leg to the right lead: the legs are electrically in series and thermally in parallel. ' +
        'Default: Peltier cooler at 4 A DC. The bottom plate sits on a 300 K heat sink and the top plate is insulated, so the top cools to its no-load limit. ' +
        'Try: current arrows on the Results map; more current (cooling improves up to an optimum, then Joule heating wins); a heat load as a negative top flux (positive = outward); a negative current to reverse the heat flow; ' +
        'a generator with bottom 350 K, top temperature 300 K and open circuit (Seebeck voltage). A real module repeats this couple (e.g. 127 times): voltage and heat pumping scale with the number of couples. ' +
        'Idealized: no contact resistance, no radiation or convection in the air gap, insulated side edges. Material properties ' + source + '.',
      mode: 'steady',
      nx,
      ny,
      lx,
      ly,
      depth: 1.4e-3,
      frequency: .5,
      materials,
      materialMap: map,
      thermal: {left: flux(), right: flux(), top: flux(), bottom: {kind: 'temperature', value: {bias: 300, amplitude: 0, phase: 0}, h: 0}},
      electrical: {kind: 'current', value: {bias: 4, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [...contact], sinkRange: [...contact]}
    };
  };
  // RC example: a thermoelectric element whose impedance is a resistor R0 in series with R_TE ∥ C_TE.
  // 1D stack along x (Ny = 1), cross-section 1 mm × 1 mm, cells of 0.05 mm:
  // heat sink at 300 K (source) | Bi2Te3 0.2 mm (R0, R_th) | copper 1 mm (heat capacity) | insulated end (sink).
  app.rcConfig = async function rcConfig() {
    const {materials, source} = await app.loadLibraryMaterials(['Bi2Te3.json', 'Copper.json']),
      layer = 4,
      block = 20,
      nx = layer + block,
      flux = () => ({kind: 'flux', value: {bias: 0, amplitude: 0, phase: 0}, h: 0});
    return {
      ...TE.default2D(),
      description: 'RC circuit from thermoelectricity: 0.1 A AC is driven through a 0.2 mm Bi2Te3 layer on a 300 K heat sink and a 1 mm copper block (1 mm × 1 mm cross-section, 1D). ' +
        'Peltier heat αT·I charges the heat capacity of the copper through the thermal resistance of the layer, and the Seebeck voltage α·ΔT reads the temperature back, so the impedance is Z = R0 + R_TE/(1 + iωτ): ' +
        'a resistor R0 = L/(σA) in series with R_TE = α²T·R_th and C_TE = C_th/(α²T), where R_th = L/(kA), C_th is the copper heat capacity (plus one third of the layer’s) and τ = R_th·C_th. ' +
        'Expected: R0 ≈ 1.84 mΩ, R_TE ≈ 1.50 mΩ (R_TE/R0 ≈ ZT of the layer), C_TE ≈ 294 F, corner frequency ≈ 0.36 Hz. After the sweep, the Bode plots show Impedance as Real/Imaginary parts: Re falls from R0 + R_TE to R0 and −Im peaks at R_TE/2 at the corner frequency. ' +
        'Thicker Bi2Te3 raises R0 and R_TE; a longer copper block raises C_TE and lowers the corner frequency; a larger cross-section divides all impedances. See README for the derivation. Material properties ' + source + '.',
      mode: 'periodic',
      nx,
      ny: 1,
      lx: 1.2e-3,
      ly: 1e-3,
      depth: 1e-3,
      frequency: .003,
      samples: 64,
      maxPeriods: 400,
      materials,
      materialMap: Array.from({length: nx}, (_, i) => i < layer ? 0 : 1),
      thermal: {left: {kind: 'temperature', value: {bias: 300, amplitude: 0, phase: 0}, h: 0}, right: flux(), top: flux(), bottom: flux()},
      electrical: {kind: 'current', value: {bias: 0, amplitude: .1, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]},
      sweep: {enabled: true, min: .003, max: 30, points: 13, spacing: 'log'}
    };
  };
  // Joule heating with contacts: a resistive strip between two copper contact pads held at 300 K, lying
  // on a 300 K substrate through a thermal contact conductance h (bottom side, convection). Side view of
  // a film: x along the strip, y across its thickness t = 0.1 mm, depth = width 1 mm; Ny = 1 (1D fin).
  // h = 0 gives the parabola q·L²/(8k); h > 0 the fin profile θ∞[1 − cosh(x/L_H)/cosh(L/(2L_H))].
  app.jouleContactsConfig = function jouleContactsConfig() {
    const pad = 5, strip = 40, nx = strip + 2 * pad,
      fixed = () => ({kind: 'temperature', value: {bias: 300, amplitude: 0, phase: 0}, h: 0}),
      base = TE.default2D();
    return {
      ...base,
      description: 'Joule heating with contacts: 0.4 A DC through a 2 mm resistive strip (σ = 10⁵ S/m, k = 2 W/(m K)), 0.1 mm thick and 1 mm wide, between two 0.25 mm copper contacts held at 300 K. ' +
        'The strip lies on a 300 K substrate through a thermal contact conductance h = 1000 W/(m² K) (bottom side, convection), so the Joule heat q = J²/σ = 1.6·10⁸ W/m³ leaves both through the contacts and through the substrate. ' +
        'The profile is that of a fin: θ(x) = θ∞[1 − cosh(x/L_H)/cosh(L/(2L_H))], with x from the middle of the strip, the healing length L_H = √(k·t/h) = 0.45 mm and the plateau θ∞ = q·t/h = 16 K. ' +
        'Expected maximum rise 12.6 K (computed 12.6 K on the bottom face, 12.9 K on the top face); 44 % of the heat leaves through the contacts, 56 % through the substrate. ' +
        'Try: h = 0 on the bottom (no substrate: the parabola q·L²/(8k) = 40 K); a larger h (shorter L_H: a flat plateau at q·t/h, set by the substrate alone); ' +
        'convection on the left and right sides (contacts with a finite thermal conductance: the ends rise above 300 K); flux 0 on both ends (thermally floating contacts).',
      mode: 'steady',
      nx,
      ny: 1,
      lx: nx * 5e-5,
      ly: 1e-4,
      depth: 1e-3,
      materials: [{name: 'Resistive strip', rho: 2000, Cp: 500, k: 2, sigma: 1e5, beta: 0, alpha: 0, alphaSlope: 0, color: '#73d8d0'}, {...base.materials[0]}],
      materialMap: Array.from({length: nx}, (_, i) => i < pad || i >= nx - pad ? 1 : 0),
      thermal: {left: fixed(), right: fixed(), top: {kind: 'flux', value: {bias: 0, amplitude: 0, phase: 0}, h: 0},
        bottom: {kind: 'convection', value: {bias: 300, amplitude: 0, phase: 0}, h: 1000}},
      electrical: {kind: 'current', value: {bias: .4, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]},
      sweep: {enabled: false}
    };
  };
  // Hall measurement on p-type Ge (the settings of a saved project): 1 mA DC between narrow contacts at
  // the middle of the top and bottom edges of a 4 mm × 10 mm plate, 0.175 mm thick, in Bz = 1 T; Hall
  // probes at mid-height on the side edges, which are held at 300 K (isothermal Hall voltage).
  app.hallPGeConfig = function hallPGeConfig() {
    const fixed = () => ({kind: 'temperature', value: {bias: 300, amplitude: 0, phase: 0}, h: 0}),
      flux = () => ({kind: 'flux', value: {bias: 0, amplitude: 0, phase: 0}, h: 0});
    return {
      ...TE.default2D(),
      description: 'Hall measurement on p-type germanium (Ge-p, reference: 8.4·10¹⁷ cm⁻³ acceptors, R_H = +7.43·10⁻⁶ m³/C). ' +
        '1 mA DC enters through a 0.4 mm contact at the middle of the top edge and leaves through one at the middle of the bottom edge of a 4 mm × 10 mm plate, 0.175 mm thick, in Bz = 1 T out of the screen. ' +
        'The Hall probes sit at mid-height on the side edges, P+ right and P− left. Holes drifting down are pushed toward the left edge, so V_H = V(P+) − V(P−) = −R_H·I·B/t = −42.5 µV for a long bar; ' +
        'the narrow contacts barely short the Hall field at mid-height, and the computed V_H is −42.2 µV. The side edges are held at 300 K, so no Ettingshausen temperature difference reaches the probes (isothermal Hall voltage). ' +
        'Try: reverse the field or the current (V_H changes sign); widen the contacts to the full edge (they short the Hall field: −41.1 µV); move a probe off mid-height (a misalignment offset appears; isolate the Hall signal with [V(+B) − V(−B)]/2); ' +
        'an AC drive for a lock-in measurement. Material values are model estimates; see the material notes in Ge_p_reference.json.',
      mode: 'steady',
      nx: 20,
      ny: 50,
      lx: .004,
      ly: .01,
      depth: .000175,
      magneticField: 1,
      hallProbes: {plus: {x: 1, y: .5}, minus: {x: 0, y: .5}},
      materials: [{name: 'Ge-p, reference', color: '#b07a96', rho: 5323, Cp: 310, k: 58, sigma: 8340.3, beta: .00271, alpha: .0003282, alphaSlope: 4.21e-7,
        hall: 7.43e-6, nernst: 3.08e-6, righiLeduc: 4.73e-5, magnetoresistance: .00134}],
      materialMap: Array(20 * 50).fill(0),
      thermal: {left: fixed(), right: fixed(), bottom: flux(), top: flux()},
      electrical: {kind: 'current', value: {bias: .001, amplitude: 0, phase: 0}, sourceSide: 'top', sourceRange: [.45, .55], sinkSide: 'bottom', sinkRange: [.45, .55]},
      sweep: {enabled: false}
    };
  };
  // A square van der Pauw geometry places all four terminals on the perimeter.
  app.filmConfig = async function filmConfig() {
    const {materials, source} = await app.loadLibraryMaterials(['Ge_p_reference.json']),
      fixed = () => ({kind: 'temperature', value: {bias: 300, amplitude: 0, phase: 0}, h: 0});
    return {
      ...TE.default2D(),
      description: 'Four-point resistivity of a Ge thin film: a homogeneous 4 mm square, 1 µm thick, using ' + source + '. ' +
        'A 10 µA DC current enters the bottom-left corner and leaves the bottom-right corner through contacts each 1/38 of the side length. ' +
        'Ideal voltage probes P+ and P− sample the top-left and top-right corners without drawing current. Bz = 0; all edges are held at 300 K to minimize thermal offsets. ' +
        'This is a square van der Pauw measurement with perimeter contacts. In Results, read ΔV = V(P+) − V(P−) and R₄ = ΔV/I. ' +
        'For this symmetric square with small corner contacts, sheet resistance R□ ≈ (π/ln 2)|R₄| = 4.5324|R₄|, and resistivity ρ ≈ R□ × depth. ' +
        'The library conductivity predicts ρ ≈ 1.199 × 10⁻⁴ Ω m, R□ ≈ 119.9 Ω/sq, R₄ ≈ 26.45 Ω and ΔV ≈ 264.5 µV. ' +
        'Finite contact size and mesh resolution introduce a small error. These formulas assume a homogeneous square and these corner positions; moving probes or changing the shape requires the corresponding geometry correction. ' +
        'Try the potential map and current arrows, reverse the current, or vary thickness (ΔV scales inversely with thickness).',
      mode: 'steady', nx: 38, ny: 38, lx: .004, ly: .004, depth: 1e-6, magneticField: 0,
      materials, materialMap: Array(38 * 38).fill(0),
      hallProbes: {plus: {x: 0, y: 1}, minus: {x: 1, y: 1}},
      thermal: {left: fixed(), right: fixed(), bottom: fixed(), top: fixed()},
      electrical: {kind: 'current', value: {bias: 1e-5, amplitude: 0, phase: 0}, sourceSide: 'bottom', sinkSide: 'bottom', sourceRange: [0, 1 / 38], sinkRange: [37 / 38, 1]},
      sweep: {enabled: false}
    };
  };
  // The Example selector names the loaded example until the model changes; then it shows Custom
  // (a status-only entry). Choosing any example, including the same one, loads it again.
  app.showPreset = value => {
    app.presetShown = value;
    app.$('preset').value = value;
  };
  app.loadPreset = async () => {
    if (app.exporting) { app.$('preset').value = app.presetShown; return; }
    if (app.busy || app.worker || app.importingProject) return;
    // An edited model ("Custom") is not replaced without asking: with the list closed, each arrow key
    // press selects the next example, which would otherwise discard the edits at once.
    if (app.presetShown === 'custom' && typeof globalThis.confirm === 'function' &&
        !globalThis.confirm('Load this example? It replaces the current model, including your edits.')) {
      app.$('preset').value = app.presetShown;
      return;
    }
    const token = ++app.presetToken,
      p = app.$('preset').value,
      presetLabel = app.$('preset').selectedOptions?.[0]?.textContent ?? p,
      applyPresetBode = name => {
        app.$('bodeQuantity').value = name === 'rc' ? 'impedance' : 'terminalVoltage';
        app.$('bodeRepresentation').value = name === 'rc' ? 'complex' : 'polar';
      },
      build = {dc: app.jouleContactsConfig, module: app.moduleConfig, rc: app.rcConfig, 'hall-pge': app.hallPGeConfig, film: app.filmConfig}[p];
    if (build) {
      try {
        const config = await build();
        // Ignore a slow library load if another preset, a run or an import started meanwhile.
        if (token !== app.presetToken) return;
        if (app.worker || app.importingProject || app.exporting) {
          app.$('preset').value = app.presetShown;
          return;
        }
        TE.assertValid2DConfig(config);
        app.config = config;
        app.selected = 0;
        app.fill();
        app.dirty();
        app.showPreset(p);
        // The RC example is about the terminal impedance (Real/Imaginary); other examples reset Bode defaults.
        applyPresetBode(p);
        app.history?.('Load', 'Example: ' + presetLabel);
      } catch (e) {
        if (token !== app.presetToken) return;
        app.$('preset').value = app.presetShown;
        app.notice('Could not load the example: ' + e.message, true);
      }
      return;
    }
    // The other examples start from TE.default2D(), the Cu / BiTe / Cu leg of 'layers', and set
    // explicitly everything they change: mode, geometry, materials, thermal sides and drive.
    const c = TE.default2D(),
      fixed = T => ({kind: 'temperature', value: {bias: T, amplitude: 0, phase: 0}, h: 0}),
      flux = () => ({kind: 'flux', value: {bias: 0, amplitude: 0, phase: 0}, h: 0});
    if (p !== 'layers') c.description = {
      spreading: 'Current spreading: 0.1 A DC enters through the middle half of the left edge of a 2 mm by 1 mm sample, with copper on the left and BiTe on the right. ' +
        'The left edge is held at 300 K, the right edge exchanges heat with a 300 K environment by convection, and the top and bottom are insulated. ' +
        'Inspect the potential map and current arrows to see how current spreads from the narrow contact, and the temperature map for Joule and thermoelectric effects.',
      joule: 'Homogeneous Joule heating: a zero-bias sinusoidal current of 1 A peak flows through a 1 mm by 1 mm resistive sample with constant electrical conductivity and zero Seebeck coefficient. ' +
        'Both ends are held at 300 K and the top and bottom are insulated. Since heating is proportional to current squared, the temperature has a DC rise and a 2ω response. ' +
        'Compare the DC and 2ω temperature maps and change the excitation frequency to explore thermal inertia.',
      nonlinear: 'Nonlinear resistance: a zero-bias sinusoidal current of 0.2 A peak flows through a 1 mm by 1 mm resistive sample whose resistivity increases with temperature (β = 0.01 K⁻¹). ' +
        'Both ends are held at 300 K and the top and bottom are insulated. Joule heating modulates the resistance at 2ω, mixing with the 1ω current to generate a 3ω terminal voltage. ' +
        'Inspect the terminal harmonics and vary the current or frequency. This example uses 256 time steps per period to better resolve 3ω.',
      seebeck: 'Open-circuit Seebeck voltage: a homogeneous 1 mm by 1 mm thermoelectric sample has its left edge held at 300 K and its right edge at 350 K, with insulated top and bottom edges. ' +
        'No terminal current flows. The Seebeck coefficient is 200 µV/K, giving a source-minus-sink voltage of 10 mV for this 50 K temperature difference with ideal zero-Seebeck leads. ' +
        'Inspect the temperature and potential maps, then reverse the temperature difference to reverse the voltage.'
    }[p];
    if (p === 'spreading') {
      // Copper and BiTe halves on 12 × 8 cells; 0.1 A DC enters through the middle half of the left edge.
      Object.assign(c, {mode: 'steady', nx: 12, ny: 8, lx: .002, ly: .001, materialMap: Array.from({length: 96}, (_, i) => i % 12 < 6 ? 0 : 1)});
      c.thermal = {left: fixed(300), right: {kind: 'convection', value: {bias: 300, amplitude: 0, phase: 0}, h: 10000}, bottom: flux(), top: flux()};
      c.electrical.value = {bias: .1, amplitude: 0, phase: 0};
      c.electrical.sourceRange = [.25, .75];
    }
    if (['joule', 'nonlinear', 'seebeck'].includes(p)) {
      Object.assign(c, {mode: p === 'seebeck' ? 'steady' : 'periodic', nx: 12, ny: 6, lx: .001, ly: .001});
      c.materials = [{
        name: p === 'seebeck' ? 'Thermoelectric material' : 'Resistive material',
        rho: 2000,
        Cp: 500,
        k: 2,
        sigma: 1e5,
        beta: p === 'nonlinear' ? .01 : 0,
        alpha: p === 'seebeck' ? 2e-4 : 0,
        alphaSlope: 0,
        color: '#73d8d0'
      }];
      c.materialMap = Array(c.nx * c.ny).fill(0);
      c.thermal = {left: fixed(300), right: fixed(p === 'seebeck' ? 350 : 300), bottom: flux(), top: flux()};
      c.electrical.value = {bias: 0, amplitude: p === 'nonlinear' ? .2 : p === 'seebeck' ? 0 : 1, phase: 0};
      if (p === 'seebeck') c.electrical.kind = 'open_circuit';
    }
    // BDF2 shifts harmonic n by about (2πn/N)²/3: 0.7 % at 3ω with 128 steps, 0.2 % with 256.
    if (p === 'nonlinear') c.samples = 256;
    if (p === 'hall') {
      Object.assign(c, {
        description: 'Hall bar: 1 mA DC along an 8 mm × 1 mm bar of n-type semiconductor, 0.5 mm thick (depth), in Bz = 1 T out of the screen. ' +
          'Electrons (R_H = −6.24·10⁻⁴ m³/C, n = 10²² m⁻³, mobility 0.1 m²/Vs) are pushed toward the bottom edge, so the Hall voltage between the probes at mid-length is ' +
          'V_H = V(P+) − V(P−) = R_H·I·B/t = −1.248 mV. Try: reverse the field or the current (V_H changes sign); shorten the bar (the current contacts short the Hall voltage); ' +
          'move a probe off-centre (a misalignment offset appears; isolate the Hall signal with [V(+B) − V(−B)]/2); raise B (V_H stays linear while the two-terminal resistance rises: geometric magnetoresistance); ' +
          'add a Nernst coefficient with a temperature difference between the ends (Nernst voltage). Material values are illustrative.',
        mode: 'steady', nx: 64, ny: 8, lx: .008, ly: .001, depth: .0005, magneticField: 1,
        hallProbes: {plus: {x: .5, y: 0}, minus: {x: .5, y: 1}}
      });
      c.materials = [{name: 'n-type semiconductor (illustrative)', rho: 2330, Cp: 700, k: 150, sigma: 160, beta: 0, alpha: 0, alphaSlope: 0, hall: -6.24e-4, nernst: 0, righiLeduc: 0, magnetoresistance: 0, color: '#73d8d0'}];
      c.materialMap = Array(64 * 8).fill(0);
      c.thermal = {left: fixed(300), right: fixed(300), top: flux(), bottom: flux()};
      c.electrical = {kind: 'current', value: {bias: 1e-3, amplitude: 0, phase: 0}, sourceSide: 'left', sinkSide: 'right', sourceRange: [0, 1], sinkRange: [0, 1]};
    }
    // Checked like the library-based examples above before it replaces the model.
    try {
      TE.assertValid2DConfig(c);
    } catch (e) {
      app.$('preset').value = app.presetShown;
      app.notice('Could not load the example: ' + e.message, true);
      return;
    }
    app.config = c;
    app.selected = 0;
    app.fill();
    app.dirty();
    app.showPreset(p);
    applyPresetBode(p);
    app.history?.('Load', 'Example: ' + presetLabel);
  };
})(globalThis.TEApp);
