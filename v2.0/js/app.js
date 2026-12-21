/* Точка входа: создаёт аппарат, экран, панели; главный цикл; вкладки; масштабирование. */
(function (G) {
  'use strict';
  const CV1 = G.CV1;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  const dev = new CV1.Device(Date.now() % 100000);
  const audio = new CV1.AlarmAudio();
  const patient = new CV1.PatientEngine(dev);
  const patientMonitor = new CV1.PatientMonitor(patient, $('#card-patient'));
  const screen = new CV1.Screen(dev, audio);
  const panels = new CV1.Panels(dev, patient);
  const runner = new CV1.ScenarioRunner(dev);
  runner.assignment = CV1.Attempts.readAssignment(location.href, runner.list.map(s=>s.id));

  /* ---------- вкладки ---------- */
  function showView(name) {
    if(name!=='sim'&&runner.active&&!runner.active.done&&runner.active.mode==='check'){
      if(!window.confirm('Выйти из самопроверки? Попытка будет сохранена как прерванная.')) return;
      runner.abort();
    }
    $$('.view').forEach(v => v.classList.toggle('is-active', v.id === 'view-' + name));
    $$('.tab').forEach(t => {
      const on = t.dataset.view === name;
      t.classList.toggle('is-active', on); t.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (name === 'sim') requestAnimationFrame(fitDevice);
    try { history.replaceState(null, '', '#' + name); } catch (e) { /* file:// */ }
    window.scrollTo(0, 0);
  }
  $$('[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));

  const scenUI = new CV1.ScenarioUI(runner, { goSim: () => showView('sim'), goScen: () => showView('scen'), goHistory: () => showView('history') });
  const clinicalUI = new CV1.ClinicalLibrary($('#clinical-root'), id => {
    if ((dev.power === 'vent' || (runner.active&&!runner.active.done)) &&
        !window.confirm('Загрузить нового пациента? Текущее состояние и анализы будут сброшены, активное задание будет прервано.')) return;
    if(runner.active&&!runner.active.done)runner.abort();
    if(CV1.CLINICAL.load(dev,id)){showView('sim');patientMonitor.render();}
  });
  new CV1.Quiz();
  new CV1.Reference();
  runner.on(() => { panels.logDirty = true; document.body.classList.toggle('guided-scenario', !!(runner.active && !runner.active.done)); });

  /* ---------- звук ---------- */
  const btnSound = $('#btn-sound');
  btnSound.addEventListener('click', () => {
    audio.enabled = !audio.enabled;
    if (audio.enabled) audio.unlock();
    btnSound.setAttribute('aria-pressed', audio.enabled ? 'true' : 'false');
    btnSound.textContent = 'Звук: ' + (audio.enabled ? 'вкл' : 'выкл');
  });

  /* ---------- 1.1: explicit transform geometry with a measured stage ---------- */
  const fit = $('#device-fit'), devEl = $('#device'), stage = $('#device-stage');
  const viewButtons = Array.from(document.querySelectorAll('[data-device-view]'));
  let deviceView = 'fit';
  try { deviceView = localStorage.getItem('comen-device-view-2.0') === 'scroll' ? 'scroll' : 'fit'; } catch (_) {}
  let lastScale = 1;
  let resizePending = false;
  function fitDevice() {
    if (!fit || !devEl || !stage) return;
    const width = fit.clientWidth;
    if (!width) return;
    // Reset geometry before measuring. Device itself never changes its layout dimensions.
    devEl.style.zoom = '1';
    devEl.style.transform = 'none';
    const naturalWidth = devEl.offsetWidth;
    const naturalHeight = devEl.offsetHeight;
    if (!naturalWidth || !naturalHeight) return;
    // Fit mode respects BOTH available width and viewport height, not width alone.
    const availableHeight = Math.max(300, window.innerHeight - fit.getBoundingClientRect().top - 22);
    const k = deviceView === 'fit'
      ? Math.min(1, (width - 4) / naturalWidth, availableHeight / naturalHeight)
      : 1;
    lastScale = Math.max(.1, k);
    stage.style.width = (naturalWidth * lastScale) + 'px';
    stage.style.height = (naturalHeight * lastScale) + 'px';
    devEl.style.transformOrigin = 'top left';
    devEl.style.transform = 'scale(' + lastScale + ')';
    fit.style.overflowX = deviceView === 'scroll' ? 'auto' : 'hidden';
    fit.style.overflowY = deviceView === 'scroll' ? 'auto' : 'visible';
    fit.style.maxHeight = deviceView === 'scroll' ? Math.max(320, window.innerHeight - fit.getBoundingClientRect().top - 22) + 'px' : 'none';
    if (deviceView === 'fit') { fit.scrollLeft = 0; fit.scrollTop = 0; }
    viewButtons.forEach(btn => {
      const active = btn.dataset.deviceView === deviceView;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }
  viewButtons.forEach(btn => btn.addEventListener('click', () => {
    deviceView = btn.dataset.deviceView === 'scroll' ? 'scroll' : 'fit';
    try { localStorage.setItem('comen-device-view-2.0', deviceView); } catch (_) {}
    fitDevice();
  }));
  window.addEventListener('resize', fitDevice);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => {
    if (resizePending) return;
    resizePending = true;
    requestAnimationFrame(() => { resizePending = false; fitDevice(); });
  }).observe(fit);
  fitDevice();
  G.CV1.deviceViewport = () => ({ mode: deviceView, scale: lastScale,
    viewport: fit.clientWidth, content: stage.getBoundingClientRect().width,
    scrollWidth: fit.scrollWidth, scrollLeft: fit.scrollLeft,
    deviceWidth: devEl.getBoundingClientRect().width });

  /* ---------- главный цикл ---------- */
  let last = performance.now(), scenT = 0, panelT = 0;
  function loop(now) {
    const dt = Math.min(0.25, (now - last) / 1000); last = now;
    if (!document.hidden) {
      dev.update(dt);
      screen.frame(dt);
      scenT += dt; panelT += dt;
      if (scenT > 0.25) { scenT = 0; runner.tick(); scenUI.frame(); }
      if (panelT > 0.4) { panelT = 0; panels.frame(); patientMonitor.render(); }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  /* ---------- адрес ---------- */
  const h = (location.hash || '').replace('#', '');
  if (['patients','scen', 'quiz', 'ref','history'].includes(h)) showView(h);
  else if (runner.assignment) showView('scen');

  G.CV1.app = { dev, screen, runner, audio, panels, patient, patientMonitor, showView, scenUI, clinicalUI };
})(window);

