/* Offline reports and ZIP archives. Always consumes an immutable computed result. */
(function (TE) {
  'use strict';

  const esc = TE.escapeHtml;
  const fmt = v => v === null || v === undefined ? '—' : typeof v === 'number' ? v === 0 ? '0' : Number(v.toPrecision(6)).toString() : String(v);
  const periodic = r => r.method !== 'steady',
    orders = r => periodic(r) ? [0, 1, 2, 3] : [0];
  const fields = [['temperature', 'Temperature', 'K', true], ['voltage', 'Voltage', 'V', true], ['Jx', 'Current density Jx', 'A/m²', false], ['Jy', 'Current density Jy', 'A/m²', false], ['qx', 'Heat flux qx', 'W/m²', false], ['qy', 'Heat flux qy', 'W/m²', false], ['J', 'Current vector magnitude', 'A/m²', false]];
  const zfield = (r, k, n) => periodic(r) ? r.harmonics[k][n] : r[k].map(re => ({
    re,
    im: 0
  }));
  const mag = z => Math.hypot(z.re, z.im),
    phase = z => mag(z) === 0 ? 0 : Math.atan2(z.im, z.re) * 180 / Math.PI;
  const rgb = TE.heatColor;
  const svg = (body, h = 270) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 ${h}" role="img" font-family="Arial,sans-serif"><rect width="520" height="${h}" fill="white"/>${body}</svg>`;
  function gridSvg(r, key, n = 0, representation = 'amplitude') {
    const c = r.config,
      geometry = key === 'materials',
      isPhase = n > 0 && representation === 'phase';
    const map = geometry ? {values: []} : TE.harmonicMap(r, key, n, representation);
    const values = map.values, phaseMap = isPhase ? map : null;
    // Nodal fields: the scale spans the nodal extremes, which cell averages never reach.
    const lo = isPhase ? -180 : geometry ? 0 : map.range.lo,
      hi = isPhase ? 180 : geometry ? 0 : map.range.hi;
    let w = 400,
      h = 150;
    if (w / h > c.lx / c.ly) w = h * c.lx / c.ly;else h = w * c.ly / c.lx;
    const minSpan = 16,
      scaled = w < minSpan || h < minSpan;
    if (w < minSpan) w = minSpan;
    if (h < minSpan) h = minSpan;
    const x = 70 + (400 - w) / 2,
      y = 35 + (150 - h) / 2;
    let b = `<text x="15" y="18" font-size="12" fill="#17394b">${esc(geometry ? 'Material map' : `${fields.find(f => f[0] === key)[1]} · ${n ? n + 'ω' : 'DC'} · ${n ? representation : key === 'J' ? 'magnitude' : 'signed mean'} · ${isPhase ? '°' : fields.find(f => f[0] === key)[2]}`)}</text>`;
    // One rectangle per run of equal colour along a row, with coordinates to 0.01 unit: large meshes
    // would otherwise make every figure several megabytes.
    const px = v => String(Math.round(v * 100) / 100),
      fillOf = k => geometry ? TE.materialColor(c.materials[c.materialMap[k]].color) : values[k] === null ? '#56616d' : rgb(hi === lo ? .5 : (values[k] - lo) / (hi - lo));
    for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx;) {
      const fill = fillOf(j * c.nx + i);
      let end = i + 1;
      while (end < c.nx && fillOf(j * c.nx + end) === fill) end++;
      b += `<rect x="${px(x + i * w / c.nx)}" y="${px(y + (c.ny - j - 1) * h / c.ny)}" width="${px((end - i) * w / c.nx + .03)}" height="${px(h / c.ny + .03)}" fill="${fill}"/>`;
      i = end;
    }
    const xEnd = w < 70 ? `<text x="${x + w + 4}" y="${y + h + 15}" font-size="10">${esc(fmt(c.lx * 1000))} mm · x${scaled ? ' (aspect scaled)' : ''}</text>` : `<text x="${x + w}" y="${y + h + 15}" font-size="10" text-anchor="end">${esc(fmt(c.lx * 1000))} mm · x${scaled ? ' (aspect scaled)' : ''}</text>`;
    b += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#555" stroke-width=".5"/><text x="${x}" y="${y + h + 15}" font-size="10">0</text>${xEnd}<text x="8" y="${y + 7}" font-size="10">${esc(fmt(c.ly * 1000))} mm</text><text x="8" y="${y + 20}" font-size="10">y ↑</text>`;
    for (const name of ['source', 'sink']) {
      const side = c.electrical[name + 'Side'],
        range = c.electrical[name + 'Range'],
        vertical = ['left', 'right'].includes(side),
        count = vertical ? c.ny : c.nx,
        extent = TE.electrodeExtent(count, range); // the solver's nodes
      if (!extent) continue;
      const [a, d] = extent;
      const pts = vertical ? [x + (side === 'right' ? w : 0), y + h * (1 - a), x + (side === 'right' ? w : 0), y + h * (1 - d)] : [x + w * a, y + (side === 'bottom' ? h : 0), x + w * d, y + (side === 'bottom' ? h : 0)];
      b += `<line x1="${pts[0]}" y1="${pts[1]}" x2="${pts[2]}" y2="${pts[3]}" stroke="${name === 'source' ? '#111' : '#c23c91'}" stroke-width="3"/>`;
    }
    // Hall probes and labels use the same collision rule as the interactive maps.
    for (const {label, x: px, y: py, tx, ty, anchor} of TE.hallProbeLayout(c, {left: x, top: y, w, h}, {fontSize: 8, lowerOffset: -5, upperOffset: 11})) {
      b += `<rect x="${px - 3}" y="${py - 3}" width="6" height="6" fill="#ffd166" stroke="#142f43" stroke-width="1"/><text x="${tx}" y="${ty}" font-size="8" font-weight="bold" text-anchor="${anchor}" fill="#142f43" stroke="#ffffff" stroke-width="2.5" stroke-linejoin="round" paint-order="stroke">${label}</text>`;
    }
    if (!geometry) {
      for (let i = 0; i < 100; i++) b += `<rect x="${70 + 4 * i}" y="222" width="4.1" height="10" fill="${rgb(i / 99)}"/>`;
      b += `<text x="70" y="247" font-size="10">${esc(fmt(lo))}</text><text x="470" y="247" text-anchor="end" font-size="10">${esc(fmt(hi))}</text>`;
    }
    if (isPhase) b += `<text x="70" y="265" font-size="8">Gray: amplitude ≤ ${esc(fmt(phaseMap.threshold))} ${esc(fields.find(f => f[0] === key)[2])}</text>`;
    return svg(b);
  }
  function plotSvg(x, values, label) {
    let lo = Math.min(...values),
      hi = Math.max(...values);
    if (hi - lo <= 1e-9 * Math.max(Math.abs(lo), Math.abs(hi), 1e-12)) {
      const mid = (lo + hi) / 2,
        delta = Math.max(Math.abs(mid) * 1e-6, 1e-12);
      lo = mid - delta;
      hi = mid + delta;
    }
    const X = v => 75 + 420 * (v - x[0]) / (x.at(-1) - x[0] || 1),
      Y = v => 205 - 165 * (v - lo) / (hi - lo);
    let b = `<text x="15" y="18" font-size="12">${esc(label)}</text>`;
    for (let i = 0; i < 5; i++) {
      const tick = lo + (hi - lo) * i / 4,
        v = Math.abs(tick) < 1e-9 * (hi - lo) ? 0 : tick,
        t = x[0] + (x.at(-1) - x[0]) * i / 4;
      b += `<path d="M75 ${Y(v)}H495" stroke="#ddd"/><text x="70" y="${Y(v) + 3}" text-anchor="end" font-size="9">${esc(fmt(v))}</text><text x="${X(t)}" y="222" text-anchor="middle" font-size="9">${esc(fmt(t))}</text>`;
    }
    b += `<path d="${x.map((v, i) => (i ? 'L' : 'M') + X(v) + ' ' + Y(values[i])).join(' ')}" fill="none" stroke="#187d98" stroke-width="1.5"/><text x="495" y="246" text-anchor="end" font-size="10">Time within saved cycle · s</text>`;
    return svg(b);
  }
  const table = (heads, rows) => `<table><thead><tr>${heads.map(v => `<th>${esc(v)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(v => `<td>${esc(fmt(v))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  TE.resultReport = (r, {
    probe = 0,
    createdAt = new Date().toISOString()
  } = {}) => {
    TE.assert(r && r.config && r.mesh, 'No computed result available.');
    TE.assert(Number.isInteger(probe) && probe >= 0 && probe < r.mesh.x.length, 'Invalid report probe.');
    const c = r.config,
      status = r.converged ? 'CONVERGED' : 'UNCONVERGED — PROVISIONAL RESULTS',
      figures = [],
      add = (name, data) => {
        figures.push({
          name: 'figures/' + name + '.svg',
          data
        });
        return data;
      };
    const footer = `<p class="foot">${esc(status)} · Peak phasors (not RMS) · Computed model; current input edits are excluded.</p>`;
    const page = (title, body) => `<section class="page"><header>THERMOELECTRIC LAB · FULL RESULTS</header><h1>${esc(title)}</h1>${body}${footer}</section>`;
    let html = page('Model and convergence', `${c.description ? '<p>' + esc(c.description) + '</p>' : ''}<p class="status">${esc(status)}</p><p>Exported ${esc(createdAt)}</p>${table(['Setting', 'Value'], [['Mode / method', periodic(r) ? 'Periodic · BDF2 / nonlinear Picard' : 'Steady · nonlinear Picard'], ['Linear solvers', TE.linearSolvers(c)], ['Dimensions Lx × Ly × depth (m)', [c.lx, c.ly, c.depth].map(fmt).join(' × ')], ['Elements Nx × Ny', c.nx + ' × ' + c.ny], ['Node count', r.mesh.x.length], ['Magnetic field Bz (T)', c.magneticField ?? 0], ['Hall probes P+ / P− (x, y in %)', (({plus, minus}) => `(${fmt(100 * plus.x)}, ${fmt(100 * plus.y)}) / (${fmt(100 * minus.x)}, ${fmt(100 * minus.y)})`)(c.hallProbes ?? {plus: {x: .5, y: 0}, minus: {x: .5, y: 1}})], ['Drive frequency (Hz)', periodic(r) ? r.frequency : 0], ['Samples per cycle', periodic(r) ? r.samples : 'Not applicable'], ['Completed cycles / budget', periodic(r) ? r.periods + ' / ' + c.maxPeriods : 'Not applicable'], ['Normalized cycle error (converged ≤ 1)', r.periodicError], ['Temperature cycle error', r.diagnostics?.temperatureCycleError], ['Terminal harmonic error', r.diagnostics?.terminalHarmonicError], ['Normalized heat residual', r.diagnostics?.heatResidualNormalized], ['Maximum free-node heat residual (W)', r.diagnostics?.heatResidualWatts], ['Terminal voltage tolerance (V)', periodic(r) ? r.diagnostics?.harmonicVoltageAtol : 'Not applicable'], ['Cycle extrapolations', periodic(r) ? r.diagnostics?.cycleExtrapolations ?? 0 : 'Not applicable'], [periodic(r) ? 'Cycle energy balance: mean heat out − mean U·I (W)' : 'Steady energy residual: heat out − U·I (W)', periodic(r) ? r.diagnostics?.cycleEnergyResidualWatts : r.energyResidual], ['Saved cycle start (s)', periodic(r) ? r.cycleStartTime ?? (r.periods - 1) / r.frequency : 0], ['Selected probe node', probe], ['Probe x, y (m)', fmt(r.mesh.x[probe]) + ', ' + fmt(r.mesh.y[probe])]])}${add('materials', gridSvg(r, 'materials'))}<p>${c.materials.map((m, i) => `<span style="display:inline-block;margin-right:12px"><b style="color:${TE.materialColor(m.color)}">■</b> ${i}: ${esc(m.name)}</span>`).join('')}</p><p>Black contact: source; pink: sink; yellow squares: Hall probes P+ and P−. Coordinates use x right, y up. Depth is constant. All reported fields belong to the saved solution.</p><p>${r.converged ? 'Check spatial/time refinement before interpreting small harmonics.' : 'These harmonics describe a transient cycle, not an established periodic state. Stopped plots are not closed artificially.'}</p>`);
    html += page('Materials and boundary conditions', table(['ID', 'Name', 'ρ kg/m³', 'Cp J/(kg K)', 'k W/(m K)', 'σ S/m', 'α V/K', 'β 1/K', 'α′ V/K²'], c.materials.map((m, i) => [i, m.name, m.rho, m.Cp, m.k, m.sigma, m.alpha, m.beta ?? 0, m.alphaSlope ?? 0])) + table(['ID', 'Name', 'Hall R_H m³/C', 'Nernst N V/(K·T)', 'Righi–Leduc S 1/T', 'Magnetoresistance m 1/T²'], c.materials.map((m, i) => [i, m.name, m.hall ?? 0, m.nernst ?? 0, m.righiLeduc ?? 0, m.magnetoresistance ?? 0])) + `<p>Properties referenced to 300 K. ρₑ(T) = [1 + β(T − 300)] / σ₃₀₀; α(T) = α₃₀₀ + α′(T − 300). Other properties are constant in the editor. In a field Bz the resistivity along the current is ρₑ(T)(1 + mB²); R_H, N and S are constant (see the Magnetic field page).</p>` + table(['Thermal side', 'Kind', 'DC', 'AC peak', 'Phase °', 'h W/(m² K)'], Object.entries(c.thermal).map(([s, b]) => [s, b.kind, typeof b.value === 'number' ? b.value : b.value.bias ?? 0, typeof b.value === 'number' ? 0 : b.value.amplitude ?? 0, typeof b.value === 'number' ? 0 : b.value.phase ?? 0, b.h ?? 0])) + `<p>Temperature/ambient values in K; flux in W/m², positive outward and including Peltier transport (and, in a field, Ettingshausen transport). Steady mode ignores AC terms.</p>` + table(['Electrical setting', 'Value'], [['Mode', c.electrical.kind], ['DC drive', typeof c.electrical.value === 'number' ? c.electrical.value : c.electrical.value.bias ?? 0], ['AC peak', typeof c.electrical.value === 'number' ? 0 : c.electrical.value.amplitude ?? 0], ['Phase (°)', typeof c.electrical.value === 'number' ? 0 : c.electrical.value.phase ?? 0], ...['source', 'sink'].map(s => [s, c.electrical[s + 'Side'] + '; ' + c.electrical[s + 'Range'].map(v => fmt(100 * v) + '%').join(' to ')])]) + `<p>Drive units: A for current, V for voltage. Open circuit enforces zero net terminal current. Sink V = 0; terminal voltage U = V(source) − V(sink). Positive current I enters the source; absorbed power = U·I (passive sign convention). External leads have zero Seebeck coefficient.</p>`);
    const hz = orders(r),
      terminalData = TE.terminalQuantities(r),
      hs = terminalData.voltage;
    const hall = TE.hallVoltage(r),
      hallInfo = TE.hallSummary(r),
      four = periodic(r) ? null : TE.fourTerminal(r),
      polar = z => `${fmt(mag(z))} ∠ ${fmt(phase(z))}° (${fmt(z.re)} ${z.im < 0 ? '−' : '+'} ${fmt(Math.abs(z.im))}i)`,
      // As on the page: a harmonic below 1E-9 of the largest harmonic of its quantity (or below the absolute
      // floor) is rounding noise, and its phase is left blank.
      spectrum = (rows, unit, floor) => {
        const threshold = Math.max(floor, 1e-9 * Math.max(...rows.map(mag)));
        return table(['Order', 'Hz', 'Magnitude ' + unit, 'Phase °', 'Real ' + unit, 'Imag ' + unit], rows.map((z, n) => [n, n * (r.frequency ?? 0), mag(z), mag(z) > threshold ? phase(z) : null, z.re, z.im]));
      };
    let terminal = (periodic(r) ? '<p>Terminal voltage U = V(source) − V(sink):</p>' : '') + spectrum(hs, 'V', 1e-16);
    if (periodic(r)) {
      terminal += '<p>Terminal current I, entering the source:</p>' + spectrum(terminalData.current, 'A', terminalData.currentFloor);
      terminal += table(['Terminal quantity', 'Value'], [['Impedance Z = U₁/I₁ (Ω)', terminalData.impedance ? polar(terminalData.impedance) : 'Not applicable: no terminal current at 1ω'], ['Mean absorbed power over the saved cycle (W)', terminalData.meanPower]]);
      // As on the page (TE.historyForPlot): a converged cycle is closed back to t = 1/f; a stopped one is not.
      const cycle = (values, label) => {
        const h = TE.historyForPlot(r, values);
        return plotSvg(h.time.map(t => t / 1000), h.values, label);
      };
      terminal += add('temperature-probe', cycle(r.temperature.map(T => T[probe]), 'Probe temperature · K'));
      terminal += add('terminal-voltage', cycle(r.terminalVoltage, 'Terminal voltage · V'));
      terminal += add('terminal-current', cycle(r.current, 'Terminal current · A'));
      if (hallInfo.active) {
        // Hall harmonics below 1E-12 of the 1ω terminal voltage are rounding noise, as on the page.
        terminal += `<p>Hall voltage V(P+) − V(P−) in Bz = ${esc(fmt(c.magneticField ?? 0))} T:</p>` + spectrum(hall.harmonics, 'V', Math.max(1e-16, 1e-12 * Math.max(mag(hs[1]), 1e-15)));
        terminal += table(['Hall quantity', 'Value'], [['Hall resistance R_xy = V_H₁/I₁ (Ω)', hallInfo.resistance ? polar(hallInfo.resistance) : 'Not applicable: no terminal current at 1ω']]);
        terminal += add('hall-voltage', cycle(hall.history, 'Hall voltage V(P+) − V(P−) · V'));
      } else terminal += `<p>Hall voltage: not applicable. ${esc(hallInfo.reason)}</p>`;
    } else terminal += table(['Steady quantity', 'Value'], [['Probe temperature (K)', r.temperature[probe]], ['Terminal voltage (V)', r.terminalVoltage], ['Terminal current (A)', r.current], ['Electrical power absorbed (W)', r.electricalPower], ['Magnetic field Bz (T)', c.magneticField ?? 0],
      ['Voltage probes ΔV = V(P+) − V(P−) (V)', four.voltage],
      ['Four-terminal resistance R₄ = ΔV/I (Ω)', four.resistance ?? 'Not applicable: no terminal current'],
      ['Hall voltage V(P+) − V(P−) (V)', hallInfo.active ? hall.value : 'Not applicable: ' + hallInfo.reason],
      ...(hallInfo.active ? [['Hall resistance R_xy = V_H/I (Ω)', hallInfo.resistance ? hallInfo.resistance.re : 'Not applicable: no terminal current']] : [])]);
    html += page('Terminal spectrum and probe', terminal);
    for (const section of TE.equationGuide) html += page(section.title, section.html);
    for (const [key, title, unit, nodal] of fields) {
      for (const rep of periodic(r) && key !== 'J' ? ['amplitude', 'phase', 'real', 'imaginary'] : ['amplitude']) {
        const ns = rep === 'amplitude' ? hz : [1, 2, 3];
        // Steady results have a single DC map per field: head and describe the page as DC.
        const intro = !periodic(r)
          ? (key === 'J' ? 'Vector norm √(Jx² + Jy²) of the steady current density.' : nodal ? 'Nodal values are averaged per cell; the colour scale spans the nodal extremes.' : 'Cell-centered field.') + (key === 'J' ? '' : ' Values are signed.')
          : `${key === 'J' ? 'Vector norm √(|Jx|² + |Jy|²); not a harmonic of instantaneous |J|.' : nodal ? 'Complex nodal phasors are averaged per cell before amplitude, phase, real or imaginary parts are calculated; the colour scale spans the nodal values too.' : 'Cell-centered field.'} ${rep === 'phase' ? 'Gray cells have amplitude below the shared absolute/relative phase threshold; compare amplitude maps.' : (key === 'J' ? 'DC shows the magnitude of the mean vector.' : 'DC is signed. Harmonics use peak phasors; Re and Im are signed components (Im multiplies −sin(nωt)).') + ' Each map has its own scale.'}`;
        html += page(title + ' · ' + (periodic(r) ? rep : 'DC') + ' · ' + (rep === 'phase' ? '°' : unit), `<p>${intro}</p><div class="maps">${ns.map(n => `<figure>${add(key + '-' + n + '-' + rep, gridSvg(r, key, n, rep))}<figcaption>${n ? n + 'ω' : 'DC'} · ${rep === 'phase' ? 'degrees' : esc(unit)}</figcaption></figure>`).join('')}</div>`);
      }
    }
    const css = `@page{size:A4;margin:13mm}*{box-sizing:border-box}body{font:11px Arial,sans-serif;color:#193242;margin:0;background:#e6ebef}header{font-size:10px;letter-spacing:2px;color:#527184;border-bottom:1px solid #c8d5dd;padding-bottom:8px}h1{font-size:23px;margin:14px 0}p{line-height:1.45}table{border-collapse:collapse;width:100%;table-layout:fixed;margin:10px 0;font-size:9px}th,td{text-align:left;padding:6px 4px;border-bottom:1px solid #d8e0e5;overflow-wrap:anywhere}th{background:#eaf2f5}tr,figure{break-inside:avoid}thead{display:table-header-group}.page{background:white;max-width:190mm;margin:14px auto;padding:10mm;break-after:page}.page:last-child{break-after:auto}.status{font-weight:bold;border-left:4px solid #be6733;padding:8px;background:#fff5e9}.foot{border-top:1px solid #ccc;padding-top:8px;font-size:9px;color:#526777}.maps{display:grid;grid-template-columns:1fr 1fr;gap:10px}figure{margin:0}figcaption{font-size:10px;text-align:center}svg{display:block;width:100%;height:auto}.page>svg{width:125mm;max-width:100%;margin:0 auto}button{padding:12px 18px;margin:12px;font-size:15px}.actions{position:sticky;top:0;background:#fff;box-shadow:0 1px 5px #aaa;text-align:center}@media print{body{background:white}.actions{display:none}.page{max-width:none;margin:0;padding:0}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}}`;
    return {
      html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Thermoelectric full results report</title><style>${css}</style></head><body><div class="actions"><button onclick="window.print()">Save as PDF / Print</button><span>Select “Save as PDF” in the print dialog. A4 portrait recommended.</span></div>${html}</body></html>`,
      figures,
      createdAt,
      probe
    };
  };
  // Standard ZIP (no external dependencies). Entries are Deflate-compressed with the browser's own
  // CompressionStream: results are numbers written as text, which shrink about fourfold. An entry that
  // does not shrink, or any entry in a browser without CompressionStream, is stored. compress: false
  // stores everything. CRC computed incrementally per Blob, over the uncompressed data.
  async function deflated(blob) {
    if (typeof CompressionStream !== 'function' || blob.size === 0) return null;
    try {
      const reader = blob.stream().pipeThrough(new CompressionStream('deflate-raw')).getReader(),
        chunks = [];
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      const packed = new Blob(chunks);
      return packed.size < blob.size ? packed : null;
    } catch {
      return null; // 'deflate-raw' unsupported: store
    }
  }
  const crcTable = Uint32Array.from({
    length: 256
  }, (_, i) => {
    for (let j = 0; j < 8; j++) i = i & 1 ? 0xedb88320 ^ i >>> 1 : i >>> 1;
    return i >>> 0;
  });
  TE.zipFiles = async (files, {compress = true} = {}) => {
    const enc = new TextEncoder(),
      parts = [],
      directory = [];
    let offset = 0;
    for (const file of files) {
      const name = enc.encode(file.name),
        blob = file.data instanceof Blob ? file.data : new Blob([file.data]);
      TE.assert(name.length < 65536 && blob.size < 0xffffffff, 'Archive entry is too large.');
      let crc = 0xffffffff;
      const reader = blob.stream().getReader();
      while (true) {
        const {
          done,
          value
        } = await reader.read();
        if (done) break;
        for (let i = 0, n = value.length; i < n; i++) crc = crcTable[(crc ^ value[i]) & 255] ^ crc >>> 8;
      }
      crc = (crc ^ 0xffffffff) >>> 0;
      const packed = compress ? await deflated(blob) : null,
        body = packed ?? blob,
        method = packed ? 8 : 0;
      const header = new Uint8Array(30 + name.length),
        v = new DataView(header.buffer);
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 20, true);
      v.setUint16(6, 0x800, true);
      v.setUint16(8, method, true);
      v.setUint16(12, 33, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, body.size, true);
      v.setUint32(22, blob.size, true);
      v.setUint16(26, name.length, true);
      header.set(name, 30);
      parts.push(header, body);
      const cd = new Uint8Array(46 + name.length),
        d = new DataView(cd.buffer);
      d.setUint32(0, 0x02014b50, true);
      d.setUint16(4, 20, true);
      d.setUint16(6, 20, true);
      d.setUint16(8, 0x800, true);
      d.setUint16(10, method, true);
      d.setUint16(14, 33, true);
      d.setUint32(16, crc, true);
      d.setUint32(20, body.size, true);
      d.setUint32(24, blob.size, true);
      d.setUint16(28, name.length, true);
      d.setUint32(42, offset, true);
      cd.set(name, 46);
      directory.push(cd);
      offset += header.length + body.size;
      TE.assert(offset < 0xffffffff, 'Archive exceeds the ZIP32 size limit.');
    }
    const size = directory.reduce((s, a) => s + a.length, 0),
      end = new Uint8Array(22),
      e = new DataView(end.buffer);
    TE.assert(files.length < 65536 && offset + size < 0xffffffff, 'Archive exceeds ZIP32 limits.');
    e.setUint32(0, 0x06054b50, true);
    e.setUint16(8, files.length, true);
    e.setUint16(10, files.length, true);
    e.setUint32(12, size, true);
    e.setUint32(16, offset, true);
    return new Blob([...parts, ...directory, end], {
      type: 'application/zip'
    });
  };
  const csvCell = v => {
    let s = v === undefined || v === null ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  async function csvBlob(rows) {
    const parts = [];
    let batch = [];
    for (const row of rows) {
      batch.push(row.map(csvCell).join(',') + '\r\n');
      if (batch.length === 4096) {
        parts.push(batch.join(''));
        batch = [];
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    parts.push(batch.join(''));
    return new Blob(parts, {
      type: 'text/csv;charset=utf-8'
    });
  }
  // figures: false omits report.html and figures/ (sweep points other than the selected one); the
  // archive root report and the selected point's folder hold them.
  TE.completeResultsFiles = async (r, options = {}) => {
    const {figures = true} = options,
      report = figures ? TE.resultReport(r, options) : null,
      probe = options.probe ?? 0,
      createdAt = report?.createdAt ?? options.createdAt ?? new Date().toISOString(),
      c = r.config,
      p = periodic(r),
      files = [{
        name: 'model.json',
        data: JSON.stringify(c, null, 2)
      }, {
        name: 'results.json',
        data: JSON.stringify(r)
      }, ...report ? [{
        name: 'report.html',
        data: report.html
      }, ...report.figures] : []];
    TE.assert(Number.isInteger(probe) && probe >= 0 && probe < r.mesh.x.length, 'Invalid report probe.');
    async function add(name, rows) {
      files.push({
        name,
        data: await csvBlob(rows)
      });
    }
    await add('nodes.csv', function* () {
      yield ['node', 'x_m', 'y_m'];
      for (let i = 0; i < r.mesh.x.length; i++) yield [i, r.mesh.x[i], r.mesh.y[i]];
    }());
    await add('cells.csv', function* () {
      yield ['cell', 'i', 'j', 'x_center_m', 'y_center_m', 'material_id'];
      for (let j = 0; j < c.ny; j++) for (let i = 0; i < c.nx; i++) yield [j * c.nx + i, i, j, (i + .5) * c.lx / c.nx, (j + .5) * c.ly / c.ny, r.mesh.materialMap[j * c.nx + i]];
    }());
    await add('terminal.csv', function* () {
      yield ['sample', 'time_in_cycle_s', 'absolute_time_s', 'voltage_V', 'current_A', 'hall_voltage_V'];
      const hall = TE.hallVoltage(r);
      for (let j = 0; j < (p ? r.samples : 1); j++) yield [j, p ? r.time[j] : 0, p ? (r.cycleStartTime ?? (r.periods - 1) / r.frequency) + r.time[j] : 0, p ? r.terminalVoltage[j] : r.terminalVoltage, p ? r.current[j] : r.current, p ? hall.history[j] : hall.value];
    }());
    await add('terminal_harmonics.csv', function* () {
      yield ['order', 'frequency_Hz', 'real_V', 'imag_V', 'peak_V', 'phase_deg', 'converged', 'real_A', 'imag_A', 'peak_A', 'current_phase_deg'];
      const t = TE.terminalQuantities(r);
      for (const n of orders(r)) {
        const z = t.voltage[n],
          i = t.current[n];
        yield [n, n * (r.frequency ?? 0), z.re, z.im, mag(z), mag(z) > t.voltageFloor ? phase(z) : null, r.converged, i.re, i.im, mag(i), mag(i) > t.currentFloor ? phase(i) : null];
      }
    }());
    for (const [key,, unit, nodal] of fields.filter(f => f[0] !== 'J')) {
      await add('histories/' + key + '.csv', function* () {
        yield ['sample', 'time_in_cycle_s', nodal ? 'node' : 'cell', 'value_' + unit];
        for (let j = 0; j < (p ? r.samples : 1); j++) {
          const row = p ? r[key][j] : r[key];
          for (let i = 0; i < row.length; i++) yield [j, p ? r.time[j] : 0, i, row[i]];
        }
      }());
      await add('harmonics/' + key + '.csv', function* () {
        yield ['order', nodal ? 'node' : 'cell', 'real_' + unit, 'imag_' + unit, 'peak_' + unit, 'phase_deg'];
        for (const n of orders(r)) {
          const row = zfield(r, key, n);
          for (let i = 0; i < row.length; i++) {
            const z = row[i];
            yield [n, i, z.re, z.im, mag(z), mag(z) === 0 ? null : phase(z)];
          }
        }
      }());
    }
    files.push({
      name: 'manifest.json',
      data: JSON.stringify({
        formatVersion: 3,
        exportedAt: createdAt,
        converged: r.converged,
        completedCycles: r.periods ?? 0,
        probeNode: probe,
        files: [...files.map(f => f.name), 'manifest.json', 'README.txt']
      }, null, 2)
    });
    files.push({
      name: 'README.txt',
      data: `THERMOELECTRIC LAB - COMPLETE RESULTS\n${r.converged ? 'CONVERGED' : 'UNCONVERGED - PROVISIONAL RESULTS'}\n\nmodel.json is the computed input model, not current UI edits.\nresults.json contains all retained solver outputs at full numerical precision.\nPeriodic histories cover ONLY the last saved complete cycle, not all startup cycles.\n${report ? 'report.html is the full offline report: open it and choose Save as PDF / Print.\nfigures/ contains standalone SVG maps and plots.' : 'This sweep point has no report.html or figures/: the archive root report.html and the folder of the selected point hold them.'}\nCSV values use SI units; node/cell identifiers are zero based.\nNode = j*(Nx+1)+i; cell = j*Nx+i; j=0 is the bottom.\nHistories use time within the saved cycle; terminal.csv also gives absolute time.\nHarmonics are peak complex phasors: u=U0+Re(sum(Un*exp(i*n*omega*t))).\nTerminal voltage U = V(source) - V(sink); the sink is at 0 V; positive current enters the source; absorbed power = U*I.\nterminal_harmonics.csv gives the terminal voltage and current phasors (current entering the source).\nhall_voltage_V in terminal.csv is V(P+) - V(P-) at the Hall probes; it is a Hall voltage only when Bz is nonzero and a painted material has a Hall, Nernst or Righi-Leduc coefficient (magnetic field Bz in model.json).\nDC is signed in the real column; peak is its absolute magnitude.\nPhase is undefined at zero amplitude and unreliable near numerical noise.\nCurrent magnitude is derivable from Jx/Jy.\nThe selected report probe is recorded in manifest.json.\nZIP entries are Deflate-compressed by the browser itself; no external dependencies are used.\n`
    });
    return files;
  };
})(globalThis.TE);
