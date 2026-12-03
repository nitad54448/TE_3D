(function (app) {
  'use strict';
  app.plotColors = () => globalThis.TETheme?.colors() ?? {
    text: '#a5bac8', grid: '#3e5668', line: '#73d8d0', point: '#f0ad72', background: '#121c26',
    source: '#ffffff', sink: '#ef95df', halo: '#101820', mesh: '#0b141d'
  };
  // gutter: extra margin on every side, used by the geometry view for electrode labels.
  app.canvasFrame = function canvasFrame(id, c, gutter = 0) {
    const canvas = app.$(id),
      width = canvas.clientWidth || 700,
      height = canvas.clientHeight || 400,
      dpr = devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const boxW = Math.max(1, width - 80 - 2 * gutter),
      boxH = Math.max(1, height - 65 - 2 * gutter);
    let w = boxW,
      h = boxH;
    if (w / h > c.lx / c.ly) w = h * c.lx / c.ly;else h = w * c.ly / c.lx;
    // Clamp extreme aspect ratios so thin-film or tall-column cross-sections remain clickable and legible.
    const minSpan = Math.min(20, boxW, boxH),
      scaled = w < minSpan || h < minSpan;
    if (w < minSpan) w = minSpan;
    if (h < minSpan) h = minSpan;
    const left = 50 + gutter + (boxW - w) / 2,
      top = 22 + gutter + (boxH - h) / 2;
    ctx.fillStyle = app.plotColors().text;
    ctx.font = '10px monospace';
    let tickWidth = 0;
    const xSteps = w < 140 ? [0, 4] : [0, 1, 2, 3, 4],
      ySteps = h < 64 ? [0, 4] : [0, 1, 2, 3, 4];
    for (const i of xSteps) {
      const label = app.fmt(c.lx * 1000 * i / 4);
      if (w < 48) {
        ctx.textAlign = i === 0 ? 'right' : 'left';
        ctx.fillText(label, i === 0 ? left - 2 : left + w + 2, top + h + 19);
      } else {
        ctx.textAlign = 'center';
        ctx.fillText(label, left + w * i / 4, top + h + 19);
      }
    }
    ctx.textAlign = 'right';
    for (const i of ySteps) {
      const yTick = app.fmt(c.ly * 1000 * i / 4);
      tickWidth = Math.max(tickWidth, ctx.measureText(yTick).width);
      ctx.fillText(yTick, left - 9, top + h - h * i / 4 + 3);
    }
    ctx.textAlign = 'center';
    ctx.fillText('x · mm' + (scaled ? ' (display aspect scaled)' : ''), left + w / 2, top + h + 37);
    ctx.textAlign = 'left';
    ctx.fillText('y · mm', left - 25, top - 9);
    return {
      ctx,
      left,
      top,
      w,
      h,
      tickWidth
    };
  };
  // labels: name each electrode outside the domain, beside its bar (needs a frame with a gutter).
  app.contacts = function contacts(frame, c, {labels = false} = {}) {
    const {
      ctx,
      left,
      top,
      w,
      h
    } = frame;
    const colors = app.plotColors();
    ctx.lineWidth = 5;
    for (const name of ['source', 'sink']) {
      const side = c.electrical[name + 'Side'],
        range = c.electrical[name + 'Range'],
        count = ['left', 'right'].includes(side) ? c.ny : c.nx,
        extent = TE.electrodeExtent(count, range); // the solver's nodes
      if (!extent) continue;
      const [start, end] = extent;
      ctx.strokeStyle = name === 'source' ? colors.source : colors.sink;
      ctx.beginPath();
      if (side === 'left' || side === 'right') {
        const x = left + (side === 'right' ? w : 0);
        ctx.moveTo(x, top + h * (1 - start));
        ctx.lineTo(x, top + h * (1 - end));
      } else {
        const y = top + (side === 'bottom' ? h : 0);
        ctx.moveTo(left + w * start, y);
        ctx.lineTo(left + w * end, y);
      }
      const stroke = ctx.strokeStyle;
      ctx.lineWidth = 8; ctx.strokeStyle = colors.halo; ctx.stroke();
      ctx.lineWidth = 5; ctx.strokeStyle = stroke; ctx.stroke();
      if (labels) app.contactLabel(frame, name, side, (start + end) / 2, stroke);
    }
    ctx.lineWidth = 1;
  };
  // Left/right labels run along the edge (outside the y tick labels); top/bottom labels sit on
  // their own row above the domain or below the x-axis title.
  app.contactLabel = function contactLabel({ctx, left, top, w, h, tickWidth}, name, side, middle, color) {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (side === 'left' || side === 'right') {
      const x = side === 'left' ? Math.max(7, left - 9 - tickWidth - 10) : left + w + 13;
      ctx.translate(x, top + h * (1 - middle));
      ctx.rotate(side === 'left' ? -Math.PI / 2 : Math.PI / 2);
      ctx.fillText(name, 0, 0);
    } else {
      const half = ctx.measureText(name).width / 2;
      // Keep a top label clear of the "y · mm" axis title at the top-left corner.
      const x = side === 'top' ? Math.max(left + w * middle, left + 16 + half) : left + w * middle;
      ctx.fillText(name, x, side === 'top' ? top - 12 : top + h + 50);
    }
    ctx.restore();
  };
  app.drawGeometry = function drawGeometry() {
    if (app.$('geometry').hidden) return;
    const c = app.config,
      f = app.canvasFrame('geometryCanvas', c, 16),
      colors = app.plotColors();
    app.geomFrame = f;
    const {
      ctx,
      left,
      top,
      w,
      h
    } = f;
    // Mesh lines are drawn while cells are at least 5 px wide; on finer meshes they would hide the colours.
    const lines = Math.min(w / c.nx, h / c.ny) >= 5;
    for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) {
      ctx.fillStyle = TE.materialColor(c.materials[c.materialMap[j * c.nx + i]]?.color);
      ctx.globalAlpha = .75;
      ctx.fillRect(left + i * w / c.nx, top + (c.ny - 1 - j) * h / c.ny, w / c.nx + (lines ? 0 : .4), h / c.ny + (lines ? 0 : .4));
      ctx.globalAlpha = 1;
      if (!lines) continue;
      ctx.strokeStyle = colors.mesh;
      ctx.strokeRect(left + i * w / c.nx, top + (c.ny - 1 - j) * h / c.ny, w / c.nx, h / c.ny);
    }
    app.contacts(f, c, {labels: true});
    app.hallMarkers(f, c);
    // Keyboard cell cursor, shown while the grid has focus (see the keydown handler in app.js).
    if (app.geomCursor && document.activeElement === app.$('geometryCanvas')) {
      const i = Math.min(app.geomCursor.i, c.nx - 1), j = Math.min(app.geomCursor.j, c.ny - 1),
        cw = Math.max(w / c.nx, 6), ch = Math.max(h / c.ny, 6),
        x = left + (i + .5) * w / c.nx - cw / 2, y = top + (c.ny - j - .5) * h / c.ny - ch / 2;
      ctx.lineWidth = 5; ctx.strokeStyle = colors.halo; ctx.strokeRect(x, y, cw, ch);
      ctx.lineWidth = 2; ctx.strokeStyle = colors.source; ctx.strokeRect(x, y, cw, ch);
      ctx.lineWidth = 1;
    }
    app.$('gridInfo').textContent = `${c.nx} × ${c.ny} = ${c.nx * c.ny} elements · ${(c.nx + 1) * (c.ny + 1)} nodes`;
  };
  // Hall voltage probes P+ and P− (small squares), with collision-aware labels shared with SVG exports.
  app.hallMarkers = function hallMarkers({ctx, left, top, w, h}, c) {
    ctx.save();
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const {label, x, y, tx, ty, anchor} of TE.hallProbeLayout(c, {left, top, w, h})) {
      ctx.textAlign = {middle: 'center', start: 'left', end: 'right'}[anchor];
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#142f43';
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.strokeRect(x - 4, y - 4, 8, 8);
      ctx.lineWidth = 3;
      ctx.strokeText?.(label, tx, ty);
      ctx.fillText(label, tx, ty);
    }
    ctx.restore();
  };
  app.color = TE.heatColor; // shared with the exported figures
  app.chart = function chart(id, x, y, label, xLabel = 'Time · ms') {
    const colors = app.plotColors(), el = app.$(id),
      W = el.clientWidth || 450,
      H = 210,
      T = 20,
      B = 38;
    if (!x.length || !y.length) {
      el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${app.esc(label)}"><text x="68" y="11" fill="${colors.text}" font-size="9">${app.esc(label)}</text><text x="68" y="100" fill="${colors.text}" font-size="11">No values to display.</text></svg>`;
      return;
    }
    let lo = Math.min(...y),
      hi = Math.max(...y);
    // The accessible name carries what the curve shows: its range and the span of the x axis.
    const rf = app.rangeFormat(lo, hi),
      summary = `${label}, from ${rf(lo)} to ${rf(hi)}; ${xLabel} ${app.fmt(x[0])} to ${app.fmt(x.at(-1))}`;
    if (hi - lo <= 1e-9 * Math.max(Math.abs(lo), Math.abs(hi), 1e-12)) {
      const mid = (lo + hi) / 2,
        pad = Math.max(Math.abs(mid) * 1e-5, 1e-8);
      lo = mid - pad;
      hi = mid + pad;
    } else {
      const d = (hi - lo) * .12;
      lo -= d;
      hi += d;
    }
    const ticks = Array.from({length: 5}, (_, i) => {
      // Rounding leaves a tick at e.g. -1.4E-14 instead of 0 for a symmetric waveform: label it 0.
      const tick = lo + (hi - lo) * i / 4,
        v = Math.abs(tick) < 1e-9 * (hi - lo) ? 0 : tick,
        xx = x[0] + (x.at(-1) - x[0]) * i / 4;
      return {v, xx, yText: app.tick(v, lo, hi), xText: app.fmt(xx)};
    });
    const maxYChars = Math.max(...ticks.map(t => t.yText.length)),
      lastXChars = ticks.at(-1).xText.length,
      L = Math.min(Math.floor(W * 0.4), Math.max(68, Math.ceil(maxYChars * 6 + 14))),
      R = Math.min(Math.floor(W * 0.15), Math.max(24, Math.ceil(lastXChars * 3 + 6)));
    const X = v => L + (v - x[0]) / (x.at(-1) - x[0] || 1) * (W - L - R),
      Y = v => H - B - (v - lo) / (hi - lo) * (H - B - T);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${app.esc(summary)}"><text x="${L}" y="11" fill="${colors.text}" font-size="9">${app.esc(label)}</text>`;
    for (const {v, xx, yText, xText} of ticks) {
      s += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="${colors.grid}" stroke-dasharray="3 5"/><text x="${L - 8}" y="${Y(v) + 3}" text-anchor="end" fill="${colors.text}" font-size="9">${yText}</text><text x="${X(xx)}" y="${H - 18}" text-anchor="middle" fill="${colors.text}" font-size="9">${xText}</text>`;
    }
    if (x.length === 1) s += `<circle cx="${X(x[0])}" cy="${Y(y[0])}" r="3" fill="${colors.line}"/>`;
    el.innerHTML = s + `<path d="${x.map((v, i) => `${i ? 'L' : 'M'}${X(v)},${Y(y[i])}`).join(' ')}" fill="none" stroke="${colors.line}" stroke-width="2"/><text x="${W - R}" y="${H - 2}" text-anchor="end" fill="${colors.text}" font-size="9">${app.esc(xLabel)}</text></svg>`;
  };
  // The ends of the colour scale are close to the canvas background (dark blue on the dark theme, pale
  // yellow on the light one): a hairline in the axis colour keeps the edge of the domain visible.
  app.domainOutline = function domainOutline({ctx, left, top, w, h}) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = app.plotColors().text;
    ctx.strokeRect(left - .5, top - .5, w + 1, h + 1);
  };
  app.drawResults = function drawResults() {
    if (!app.result || app.$('results').hidden) return;
    const r = app.result,
      c = r.config,
      periodic = r.method !== 'steady',
      n = periodic ? Number(app.$('harmonic').value) : 0,
      field = app.$('field').value,
      representation = app.$('representation').value;
    const valuesFor = key => periodic ? r.harmonics[key][n] : r[key].map(v => ({
      re: v,
      im: 0
    }));
    const vecX = valuesFor('Jx'),
      vecY = valuesFor('Jy');
    const map = TE.harmonicMap(r, field, n, representation), values = map.values;
    app.$('representation').disabled = field === 'J' || !n;
    // A steady (DC) result is one real state: no harmonics, phasors or representations to mention.
    app.$('representationHelp').textContent = !periodic
      ? (field === 'J' ? 'Steady result: current density magnitude √(Jx² + Jy²).' : 'Steady result: signed values.')
      : field === 'J'
      ? 'Vector norm √(|Jx|² + |Jy|²); not a harmonic of instantaneous |J|. Choose Jx or Jy for phase, Re or Im.'
      : !n ? 'DC is the signed mean value. Select 1ω, 2ω or 3ω for Amplitude, Phase, Re or Im.'
      : 'Complex nodal phasors are averaged per cell before Amplitude, Phase, Re or Im is calculated. Peak convention: u(t) = DC + Re(U exp(inωt)); Im multiplies −sin(nωt).';
    const nodeField = field === 'temperature' || field === 'voltage',
      isPhase = n && representation === 'phase' && field !== 'J',
      unit = isPhase ? '°' : field === 'temperature' ? 'K' : field === 'voltage' ? 'V' : ['qx', 'qy'].includes(field) ? 'W/m²' : 'A/m²';
    // Nodal fields: the scale spans the nodal extremes, which cell averages never reach.
    const lo = isPhase ? -180 : map.range.lo, hi = isPhase ? 180 : map.range.hi;
    const phaseMap = isPhase ? map : null;
    const f = app.canvasFrame('resultCanvas', c);
    app.resultFrame = f;
    const {
      ctx,
      left,
      top,
      w,
      h
    } = f;
    for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) {
      const idx = j * c.nx + i;
      const v = values[idx];
      ctx.fillStyle = v === null ? '#56616d' : app.color(hi === lo ? .5 : (v - lo) / (hi - lo));
      ctx.fillRect(left + i * w / c.nx, top + (c.ny - 1 - j) * h / c.ny, w / c.nx + .4, h / c.ny + .4);
    }
    app.domainOutline(f);
    const arrowPhase = TE.arrowPhase(r, n),
      cos = Math.cos(arrowPhase.theta),
      sin = Math.sin(arrowPhase.theta),
      at = z => z.re * cos - z.im * sin; // Re(Ĵ·exp(iθ))
    // Arrows need current in the displayed component (DC or one harmonic, over any field map). Without it,
    // e.g. the mean of an AC run without DC bias, the checkbox is disabled and greyed; its choice is kept.
    const vmax = vecX.reduce((s, z, i) => Math.max(s, Math.hypot(at(z), at(vecY[i]))), 0),
      noiseFloor = TE.arrowNoiseFloor(r),
      hasCurrent = vmax > noiseFloor;
    app.$('arrows').disabled = !hasCurrent;
    app.$('arrows').title = hasCurrent ? '' : 'No current in the displayed component.';
    if (app.$('arrows').checked) {
      const stride = Math.max(1, Math.ceil(Math.max(c.nx, c.ny) / 18));
      if (hasCurrent) {
        ctx.save();
        ctx.lineJoin = 'round';
        // A dark casing under the light arrow: the light stroke alone is 1.7:1 on the yellow band.
        for (const [stroke, width] of [['#0b141d', 3.2], ['#f8fafc', 1.15]])
        for (let j = 0; j < c.ny; j += stride) for (let i = 0; i < c.nx; i += stride) {
          const k = j * c.nx + i,
            u = at(vecX[k]),
            v = at(vecY[k]),
            length = Math.hypot(u, v);
          // Hidden: vectors below the noise floor (as documented), and those under 0.5 % of the longest.
          if (length < Math.max(noiseFloor, vmax * .005)) continue;
          const L = Math.min(w / c.nx, h / c.ny) * stride * .72 * Math.sqrt(length / vmax),
            dx = u / length * L,
            dy = -v / length * L,
            x = left + (i + .5) * w / c.nx,
            y = top + (c.ny - j - .5) * h / c.ny;
          ctx.strokeStyle = stroke;
          ctx.fillStyle = stroke;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.moveTo(x - dx / 2, y - dy / 2);
          ctx.lineTo(x + dx / 2, y + dy / 2);
          ctx.stroke();
          const a = Math.atan2(dy, dx),
            tipx = x + dx / 2,
            tipy = y + dy / 2;
          ctx.beginPath();
          ctx.moveTo(tipx, tipy);
          ctx.lineTo(tipx - 4 * Math.cos(a - .5), tipy - 4 * Math.sin(a - .5));
          ctx.lineTo(tipx - 4 * Math.cos(a + .5), tipy - 4 * Math.sin(a + .5));
          ctx.closePath();
          // The casing pass outlines the head; only the light pass fills it.
          if (width > 2) { ctx.lineWidth = 2.4; ctx.stroke(); }
          else ctx.fill();
        }
        ctx.restore();
      }
    }
    app.contacts(f, c);
    app.hallMarkers(f, c);
    const pi = app.probe % (c.nx + 1),
      pj = Math.floor(app.probe / (c.nx + 1));
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(left + pi / c.nx * w, top + h - pj / c.ny * h, 5, 0, 2 * Math.PI);
    ctx.strokeStyle = '#142f43'; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
    // Scale ends and probe value share one unit prefix and one last digit, set by the span of the scale.
    const scale = app.fieldFormat(lo, hi, unit);
    app.$('scaleMin').textContent = scale.format(lo);
    app.$('scaleMax').textContent = scale.format(hi);
    app.$('scaleUnit').textContent = scale.unit;
    app.$('resultSummary').textContent = `Colour scale from ${scale.format(lo)} to ${scale.format(hi)} ${scale.unit}. The arrow keys move the probe; its values are read out as it moves.`;
    app.$('fieldCaption').textContent = `${app.$('field').selectedOptions[0].text} · ${n ? n + 'ω' : 'DC'}${n ? ' · ' + (field === 'J' ? 'vector amplitude' : representation) : ''} · ${nodeField ? (n ? 'complex phasors' : 'nodal values') + ' averaged per cell; scale spans nodal values' : 'cell-centered field'}${isPhase ? ` · gray: ${phaseMap.masked} cells at/below ${app.fmt(phaseMap.threshold)} field units` : ''}`;
    const arrowTime = `${n === 1 ? 'ωt' : n + 'ωt'} = ${app.fmt(Number((arrowPhase.theta * 180 / Math.PI).toFixed(1)))}°`;
    const legend = `${globalThis.TETheme && document.documentElement.dataset.theme === 'light' ? 'Dark blue' : 'White'} = source electrode; magenta = sink. Click, or use the arrow keys on the focused map, to move the probe.`;
    app.$('vectorNote').textContent = hasCurrent
      ? `Arrows: ${arrowPhase.basis === 'dc' ? 'mean (DC) current' : arrowPhase.basis === 'terminal' ? `current at ${arrowTime}, when the terminal current of this harmonic peaks` : `current at ${arrowTime}, where the current pattern is largest`} (direction and relative magnitude). ${legend} Vectors below 1E-8 of the strongest current harmonic (or 1E-12 A/m²) are hidden to avoid magnifying numerical noise.`
      : `No current arrows: this component carries no current above 1E-8 of the strongest current harmonic (or 1E-12 A/m²). ${legend}`;
    app.$('probeLabel').textContent = `x = ${app.fmt(pi * c.lx / c.nx * 1000)} mm, y = ${app.fmt(pj * c.ly / c.ny * 1000)} mm`;
    // Probe readout under the map: the displayed field at the probe (same harmonic and representation);
    // DC results also list temperature and potential there.
    let probeValue;
    if (field === 'J') {
      const x = TE.probePhasor(r, 'Jx', n, app.probe), y = TE.probePhasor(r, 'Jy', n, app.probe);
      probeValue = Math.hypot(x.re, x.im, y.re, y.im);
    } else {
      const z = TE.probePhasor(r, field, n, app.probe);
      probeValue = !n || representation === 'real' ? z.re : representation === 'imaginary' ? z.im
        : representation === 'phase' ? (app.amp(z) > phaseMap.threshold ? app.phase(z) : null) : app.amp(z);
    }
    const shown = `${app.$('field').selectedOptions[0].text} · ${n ? n + 'ω' : 'DC'}${n ? ' ' + (field === 'J' ? 'vector amplitude' : {amplitude: 'amplitude', phase: 'phase', real: 'real part', imaginary: 'imaginary part'}[representation]) : ''}`,
      extras = periodic ? [] : [['temperature', 'T', 'K'], ['voltage', 'V', 'V']].filter(([key]) => key !== field)
        .map(([key, symbol, u]) => {
          const {lo: a, hi: b} = app.extent(r[key]);
          return ` · ${symbol} = ${app.fieldFormat(a, b, u).text(r[key][app.probe])}`;
        });
    app.$('probeReadout').hidden = false;
    app.$('probeReadout').textContent = `Probe x = ${app.fmt(r.mesh.x[app.probe] * 1000)} mm, y = ${app.fmt(r.mesh.y[app.probe] * 1000)} mm · ${shown} = ${probeValue === null ? '— (below the phase threshold)' : scale.text(probeValue)}${extras.join('')}`;
    app.$('timeCharts').hidden = !periodic;
    const current = app.$('terminalTrace').value === 'current';
    app.$('terminalTraceNote').textContent = current ? 'Current I, entering the source' : 'V(source) − V(sink)';
    if (periodic) {
      const thermal = TE.historyForPlot(r, r.temperature.map(T => T[app.probe])),
        electric = TE.historyForPlot(r, (current ? r.current : r.terminalVoltage).map(v => v * 1000));
      app.chart('probeChart', thermal.time, thermal.values, 'Temperature · K');
      app.chart('voltageChart', electric.time, electric.values, current ? 'Terminal current · mA' : 'Terminal voltage · mV');
    } else {
      const {lo: a, hi: b} = app.extent(r.temperature);
      app.$('probeChart').textContent = `Steady temperature: ${app.fieldFormat(a, b, 'K').text(r.temperature[app.probe])}`;
      app.$('voltageChart').textContent = current ? `Steady terminal current: ${app.si(r.current, 'A')}` : `Steady terminal voltage: ${app.si(r.terminalVoltage, 'V')}`;
    }
  };
  app.drawProfile = function drawProfile() {
    // Hidden for DC results (see app.showTimePanel): nothing to draw.
    if (!app.result || app.$('results').hidden || app.$('profileCard').hidden) return;
    const r = app.result,
      c = r.config,
      periodic = r.method !== 'steady';
    app.$('profileTimeControls').hidden = !periodic;
    app.$('profileTime').max = periodic ? r.samples - 1 : 0;
    const sample = periodic ? Number(app.$('profileTime').value) : 0,
      field = app.$('profileField').value,
      surface = TE.surfaceField(r, field, sample),
      lo = surface.range.lo,
      hi = surface.range.hi,
      f = app.canvasFrame('profileCanvas', c),
      {
        ctx,
        left,
        top,
        w,
        h
      } = f;
    for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) {
      const v = surface.cells[j * c.nx + i];
      ctx.fillStyle = app.color(hi === lo ? .5 : (v - lo) / (hi - lo));
      ctx.fillRect(left + i * w / c.nx, top + (c.ny - j - 1) * h / c.ny, w / c.nx + .4, h / c.ny + .4);
    }
    app.domainOutline(f);
    app.contacts(f, c);
    app.hallMarkers(f, c);
    const scale = app.fieldFormat(lo, hi, surface.unit);
    app.$('surfaceMin').textContent = scale.format(lo);
    app.$('surfaceMax').textContent = scale.format(hi);
    app.$('surfaceUnit').textContent = scale.unit;
    app.$('surfaceSummary').textContent = `Colour scale from ${scale.format(lo)} to ${scale.format(hi)} ${scale.unit}.`;
    if (periodic) app.$('profileTime').setAttribute('aria-valuetext', `${app.fmt(r.time[sample] * 1000)} ms, phase ${app.fmt(360 * r.frequency * r.time[sample])}°`);
    app.$('profileCaption').textContent = (periodic ? `t = ${app.fmt(r.time[sample] * 1000)} ms · phase ${app.fmt(360 * r.frequency * r.time[sample])}° · sample ${sample + 1}/${r.samples}` : 'DC stationary') + ` · ${surface.nodal ? 'nodal values averaged per cell; scale spans nodal values' : 'cell-centered values'}` + (r.converged ? '' : ' · UNCONVERGED');
  };
})(globalThis.TEApp);
