/* Workbench shell: workflow-rail summaries, "changes not applied" flag, keyboard shortcuts.
   Loaded last; it only reads the form and wraps TEApp.validateUI, so the model code is untouched. */
(function (app) {
  'use strict';
  if (!app || typeof document === 'undefined') return;
  const $ = id => document.getElementById(id);
  const val = id => String($(id)?.value ?? '').trim();
  const set = (name, text) => {
    const el = document.querySelector(`[data-summary="${name}"]`);
    if (el && el.textContent !== text) el.textContent = text;
  };

  app.updateShell = function updateShell() {
    const mats = document.querySelectorAll('[data-material]').length;
    set('materials', mats ? `${mats} defined · 300 K` : '');
    set('geometry', val('nx') && val('ny') ? `${val('nx')} × ${val('ny')} · ${val('lx')} × ${val('ly')} mm` : '');
    // The solver that will run (the inferred mode), not the selector: AC with a zero peak solves DC, and
    // a thermal AC peak makes a DC electrical drive periodic.
    const mode = val('excitationMode') === 'sweep' ? 'AC sweep' : {periodic: 'AC', steady: 'DC'}[val('mode')] ?? '';
    set('boundaries', mode ? `${mode} · Bz ${val('magneticField') || 0} T` : '');
    set('solver', $('solverMethod')?.textContent.trim() ?? '');
    const state = $('badge')?.textContent.trim().toLowerCase() ?? '';
    set('results', !app.result ? 'no result yet' : (!state || state === 'ready') ? 'result shown' : state);
  };

  // A pending mesh edit is shown on the rail until it is applied (Apply mesh, Run or Save apply it).
  const validate = app.validateUI;
  app.validateUI = function validateUI(...args) {
    const ok = validate.apply(this, args);
    const pending = Boolean($('applyGrid')?.classList.contains('mesh-pending'));
    $('pendingBadge').hidden = !pending;
    document.documentElement.toggleAttribute('data-mesh-pending', pending);
    app.updateShell();
    return ok;
  };

  const observe = id => {
    const el = $(id);
    if (el && globalThis.MutationObserver) new MutationObserver(() => app.updateShell()).observe(el, {childList: true, characterData: true, subtree: true});
  };
  observe('badge');
  observe('solverMethod');
  observe('cycleMetric'); // changes whenever a result is displayed or cleared
  document.addEventListener('change', e => { if (e.target?.id === 'excitationMode') app.updateShell(); });

  // Keep ARIA orientation matched to the CSS layout (vertical rail > 860px, horizontal bar <= 860px).
  const tabs = () => [...document.querySelectorAll('[role=tab]')];
  const narrow = typeof matchMedia === 'function' ? matchMedia('(max-width: 860px)') : null;
  const syncOrientation = () => document.querySelector('.tabs')?.setAttribute('aria-orientation', narrow?.matches ? 'horizontal' : 'vertical');
  syncOrientation();
  narrow?.addEventListener?.('change', syncOrientation);

  // Single-key shortcuts (L, T, ?) can be switched off in the shortcuts dialog: they fire on stray
  // input from speech recognition. The choice is remembered; Alt and Ctrl shortcuts are not affected.
  const keysKey = 'TE_3D_singleKeys';
  let singleKeys = true;
  try { singleKeys = localStorage.getItem(keysKey) !== 'off'; } catch {}
  app.singleKeys = () => singleKeys;
  const keysToggle = $('singleKeys');
  if (keysToggle) {
    keysToggle.checked = singleKeys;
    keysToggle.addEventListener('change', () => {
      singleKeys = Boolean(keysToggle.checked);
      try { localStorage.setItem(keysKey, singleKeys ? 'on' : 'off'); } catch {}
    });
  }
  // The status line is cut with an ellipsis when it does not fit: its full text stays available as a title.
  const statusLine = $('status');
  const syncStatusTitle = () => { if (statusLine && statusLine.title !== statusLine.textContent) statusLine.title = statusLine.textContent; };
  if (statusLine && globalThis.MutationObserver) new MutationObserver(syncStatusTitle).observe(statusLine, {childList: true, characterData: true, subtree: true});
  syncStatusTitle();

  const typing = () => /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
  const help = $('shortcutHelp');
  $('helpButton')?.addEventListener('click', () => help?.showModal?.());
  help?.addEventListener('click', e => { if (e.target === help) help.close?.(); });
  document.addEventListener('keydown', e => {
    if (app.busy || help?.open) return;
    if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-5]$/.test(e.key)) {
      e.preventDefault();
      const tab = tabs()[Number(e.key) - 1];
      if (tab) { app.tab(tab.dataset.tab); tab.focus(); }
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      const run = $('run');
      if (run && !run.disabled && !run.hidden) { e.preventDefault(); run.click(); }
    } else if (singleKeys && !e.ctrlKey && !e.altKey && !e.metaKey && !typing()) {
      if (e.key === 't' || e.key === 'T') $('themeToggle')?.click();
      else if (e.key === '?') help?.showModal?.();
    }
  });

  app.updateShell();
})(globalThis.TEApp);
