(function (app) {
  'use strict';
  app.sweepReport = function sweepReport(s, r, options = app.bodeOptions(), reportProbe = app.probe) {
    TE.assert(options.scale !== 'db' || Number.isFinite(options.dbReference) && options.dbReference > 0, 'The dB reference must be strictly positive.');
    const rows = TE.bodeRows(s.results, options),
      report = TE.resultReport(r, {
        probe: reportProbe
      }),
      complex = options.representation === 'complex',
      charts = app.bodeCharts(rows, {
        representation: complex ? 'complex' : 'polar',
        log: s.config.sweep.spacing === 'log',
        db: !complex && options.scale === 'db',
        dbReference: options.dbReference ?? 1,
        colors: app.reportPlotColors
      }),
      tableRows = complex ? app.complexBodeRows(rows) : rows,
      value = v => v === null ? '—' : app.fmt(v),
      scaleNote = complex
        ? 'Graphs show the real and imaginary parts of the referenced phasor, magnitude × cos/sin(phase), in physical units (dB does not apply).'
        : options.scale === 'db'
          ? `Graphs use the dB scale (reference: ${app.fmt(options.dbReference ?? 1)} in module units).`
          : 'Graphs use physical units.';
    const page = `<section class="page"><header>THERMOELECTRIC LAB · FREQUENCY SWEEP</header><h1>Bode summary</h1><p>${app.esc(s.status)} · ${s.results.filter(r => r.converged).length}/${s.frequencies.length} converged points. Detailed report below: ${app.fmt(r.frequency)} Hz.</p><p>Quantity: ${app.esc(options.quantity)} · harmonic ${options.harmonic} · reference ${app.esc(options.reference)} · normalization ${app.esc(options.normalization)} · phase threshold ${options.phaseFloor}. Phase ${options.unwrap ? 'unwrapped' : 'wrapped'}.</p><p>Table magnitudes use physical units. ${scaleNote}</p><p>Probe X/Y: ${app.fmt(options.x * 100)}% / ${app.fmt(options.y * 100)}%. Impedance is (source − sink voltage) / current at 1ω. Other phases subtract n times the reference phase. Unconverged points are excluded.</p>${charts.join('')}<table><thead><tr><th>Hz</th><th>Module</th><th>Unit</th><th>Phase °</th>${complex ? '<th>Real</th><th>Imag</th>' : ''}<th>Status</th></tr></thead><tbody>${tableRows.map(v => `<tr><td>${app.fmt(v.frequency)}</td><td>${value(v.magnitude)}</td><td>${app.esc(v.unit)}</td><td>${value(v.phase)}</td>${complex ? `<td>${value(v.real)}</td><td>${value(v.imag)}</td>` : ''}<td>${app.esc(v.reason || 'Converged')}</td></tr>`).join('')}</tbody></table></section>`;
    report.html = report.html.replace('<section class="page">', page + '<section class="page">');
    return report;
  };
  app.sweepFiles = async function sweepFiles(s, options, selected, selectedProbe) {
    const rows = TE.bodeRows(s.results, options),
      report = app.sweepReport(s, selected, options, selectedProbe);
    const files = [{
      name: 'sweep-model.json',
      data: JSON.stringify(s.config, null, 2)
    }, {
      name: 'sweep-status.json',
      data: JSON.stringify({
        status: s.status,
        message: s.message,
        requestedFrequencies: s.frequencies,
        retainedFrequencies: s.results.map(r => r.frequency),
        bodeOptions: options
      }, null, 2)
    }, {
      name: 'bode.csv',
      data: TE.bodeCsv(rows)
    }, {
      name: 'report.html',
      data: report.html
    }];
    // Full reports and SVG figures for the selected point only: for every other point they would add ~80
    // files and several MB each. Each folder keeps the model, results.json and CSV data.
    for (let i = 0; i < s.results.length; i++) {
      const part = await TE.completeResultsFiles(s.results[i], {
        probe: selectedProbe,
        figures: s.results[i] === selected,
        createdAt: report.createdAt
      });
      for (const file of part) files.push({
        name: `frequency-${String(i + 1).padStart(3, '0')}/` + file.name,
        data: file.data
      });
    }
    files.push({
      name: 'README.txt',
      data: 'Frequency sweep results. Each frequency-NNN folder contains the complete model, all field histories and harmonics (results.json and CSV) for that point; the folder of the selected frequency also holds its printable report and SVG figures. Root report.html contains the Bode summary and the selected frequency detailed report. bode.csv records physical magnitudes and the selected phase/normalization settings are in sweep-status.json. Only the last complete cycle per frequency is retained. Unconverged cycles are retained but excluded from Bode. Requested but uncomputed frequencies are recorded in sweep-status.json. Terminal voltage U = V(source) - V(sink), with the sink at 0 V and positive current entering the source; impedance = U/I at the fundamental.\n'
    });
    return files;
  };
  app.download = function download(name, data, type = 'application/json') {
    const url = URL.createObjectURL(new Blob([data], {
        type
      })),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    // Revoke late: a browser may still be reading a large archive, or waiting for the user to allow
    // downloads from this page (Safari), and a revoked URL makes the download fail.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  app.projectFileName = () => {
    const now = new Date(),
      pad = value => String(value).padStart(2, '0'),
      date = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-'),
      time = [pad(now.getHours()), pad(now.getMinutes()), pad(now.getSeconds())].join('-');
    return `TE_3D_${date}_${time}.zip`;
  };
  // Save project is always available. When the displayed results belong to the current inputs it saves
  // the complete project; otherwise (nothing computed, or inputs edited since) the model and settings only.
  app.saveProject = () => app.result && !app.inputsChanged ? app.exportZip() : app.exportModelProject();
  app.setProjectExporting = value => {
    app.exporting = value;
    if (value) {
      app.presetToken++; // invalidate any example whose materials are still loading
      if (app.presetShown !== undefined) app.$('preset').value = app.presetShown;
      for (const id of ['save', 'run', 'exportZip', 'preset']) app.$(id).disabled = true;
    } else {
      app.$('preset').disabled = Boolean(app.busy || app.worker || app.importingProject);
      app.validateUI(); // use the current inputs, including any edits made while saving
      app.$('exportZip').disabled = app.$('exportMenuButton').disabled;
    }
  };
  app.exportModelProject = async () => {
    if (app.exporting || app.importingProject || app.worker) return;
    app.setProjectExporting(true);
    const savedRevision = app.editRevision;
    app.$('status').textContent = 'Preparing model project archive…';
    try {
      const model = TE.checkEditorModel(JSON.parse(JSON.stringify(app.applyGeometry())));
      const zip = await TE.zipFiles([{
        name: 'project.json',
        data: JSON.stringify({format: 'thermoelectric-lab-project', version: TE.projectVersion, kind: 'model'}, null, 2)
      }, {
        name: 'model.json',
        data: JSON.stringify(model, null, 2)
      }, {
        name: 'README.txt',
        data: 'Thermoelectric Lab project without results: model, materials, boundary conditions and solver settings.\nOpen it with Import project and run it.\n'
      }]);
      app.download(app.projectFileName(), zip, 'application/zip');
      app.history?.('Save', 'Project saved (model only)');
      app.clearNoticeError();
      app.$('status').textContent = app.editRevision !== savedRevision
        ? 'Project saved without results using the inputs at the start of the save. Later input changes are not included; save again to include them.'
        : app.result
        ? 'Project saved without results: the inputs changed after the last run, so only the current model and settings were saved.'
        : 'Project saved without results: the model and all settings. Import project opens it ready to run.';
    } catch (e) {
      app.notice('Save failed: ' + e.message, true);
    } finally {
      app.setProjectExporting(false);
    }
  };
  app.exportPdf = () => {
    if (!app.result) return;
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      app.$('exportStatus').textContent = 'Allow pop-ups for this page, then try the PDF report again.';
      app.log?.('warn', 'project', 'Allow pop-ups for this page, then try the PDF report again.');
      return;
    }
    try {
      const report = app.sweepResult?.results.includes(app.result) ? app.sweepReport(app.sweepResult, app.result) : TE.resultReport(app.result, {
        probe: app.probe
      });
      reportWindow.opener = null;
      reportWindow.document.open();
      reportWindow.document.write(report.html);
      reportWindow.document.close();
      app.clearNoticeError();
      app.$('exportStatus').textContent = 'Full report opened. Click Save as PDF / Print and select Save as PDF.';
      app.log?.('ok', 'project', 'Full PDF report opened.');
    } catch (e) {
      reportWindow.close();
      app.$('exportStatus').textContent = 'Report export failed: ' + e.message;
      app.log?.('error', 'project', 'Report export failed: ' + e.message);
    }
  };
  app.exportZip = async () => {
    if (!app.result || app.exporting || app.importingProject || app.worker) return;
    app.setProjectExporting(true);
    const savedRevision = app.editRevision;
    app.$('exportStatus').textContent = app.$('status').textContent = 'Preparing complete results archive…';
    try {
      const saved = app.result,
        savedProbe = app.probe,
        savedSweep = app.sweepResult?.results.includes(app.result) ? {
          ...app.sweepResult,
          results: [...app.sweepResult.results]
        } : null,
        savedOptions = savedSweep ? app.bodeOptions() : null,
        savedView = app.captureResultView();
      await new Promise(resolve => setTimeout(resolve, 0));
      if (savedOptions) TE.validateProjectBode(savedOptions);
      const files = savedSweep ? await app.sweepFiles(savedSweep, savedOptions, saved, savedProbe) : await TE.completeResultsFiles(saved, {
        probe: savedProbe
      });
      files.push({name: 'project.json', data: JSON.stringify({
        format: 'thermoelectric-lab-project', version: TE.projectVersion,
        kind: savedSweep ? 'sweep' : 'single',
        selectedIndex: savedSweep ? savedSweep.results.indexOf(saved) : 0,
        view: savedView, bodeOptions: savedOptions
      }, null, 2)});
      const manifest = files.find(f => f.name === 'manifest.json');
      if (manifest) { const data = JSON.parse(manifest.data); data.files.push('project.json'); manifest.data = JSON.stringify(data, null, 2); }
      const readme = files.find(f => f.name === 'README.txt');
      if (readme) readme.data += '\nReopen this ZIP using Import project in Thermoelectric Lab. It restores the saved model, all retained results, and the selected view. No recalculation is required.\n';
      const jsonBytes = files.filter(f => f.name.endsWith('.json')).reduce((sum, f) => sum + new Blob([f.data]).size, 0);
      TE.assert(jsonBytes <= TE.projectLimits.jsonBytes, 'Project JSON exceeds the import limit. Reduce retained sweep points or time steps.');
      const zip = await TE.zipFiles(files);
      TE.assert(zip.size <= TE.projectLimits.archiveBytes, 'Project ZIP exceeds the 2 GiB import limit. Reduce retained sweep points or time steps.');
      app.download(app.projectFileName(), zip, 'application/zip');
      app.history?.('Save', savedSweep ? 'Project saved (sweep + results)' : 'Project saved (model + results)');
      app.clearNoticeError();
      app.$('exportStatus').textContent = 'Project ZIP downloaded. Use Import project to reopen the model, saved results and view. Reports, SVG figures and CSV data are also included.';
      app.$('status').textContent = app.inputsChanged || app.editRevision !== savedRevision
        ? 'Project saved with its results using the model and view at the start of the save. Current input changes are not included; save again to include them.'
        : 'Project saved with its results. Import project reopens it without recalculation.';
    } catch (e) {
      app.$('exportStatus').textContent = 'ZIP export failed: ' + e.message;
      app.notice('Project save failed: ' + e.message, true);
    } finally {
      app.setProjectExporting(false);
    }
  };
  app.exportResults = () => {
    if (app.result) app.download('thermoelectric-3d-results.json', JSON.stringify(app.sweepResult?.results.includes(app.result) ? app.sweepResult : app.result));
  };
  app.exportSpectrum = () => {
    if (!app.result) return;
    // Terminal voltage and current phasors; the current columns follow the original voltage columns.
    const t = TE.terminalQuantities(app.result);
    app.download('thermoelectric-3d-spectrum.csv', ['harmonic,frequency_Hz,peak_V,phase_deg,real_V,imag_V,converged,completed_cycles,peak_A,current_phase_deg,real_A,imag_A', ...t.voltage.map((z, n) => {
      const i = t.current[n];
      return [n, n * (app.result.frequency ?? 0), app.amp(z), app.amp(z) > t.voltageFloor ? app.phase(z) : '', z.re, z.im, app.result.converged, app.result.periods ?? 0, app.amp(i), app.amp(i) > t.currentFloor ? app.phase(i) : '', i.re, i.im].join(',');
    })].join('\n'), 'text/csv');
  };
})(globalThis.TEApp);
