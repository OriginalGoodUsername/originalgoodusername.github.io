// v10 project pages: the project's 3D model turns beside its photo. It reuses the homepage
// reel renderer (one WebGL context). Desktop loads it after the page has loaded; phones,
// touch screens and Save-Data keep the rendered still until a tap, like the other 3D views.
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const needsTap = matchMedia('(max-width: 680px), (pointer: coarse)').matches || navigator.connection?.saveData;

for (const figure of document.querySelectorAll('[data-project-model]')) {
  const stage = figure.querySelector('.cs-model-stage');
  const button = figure.querySelector('.cs-model-start');
  const status = figure.querySelector('.cs-model-status');
  const slide = JSON.parse(figure.dataset.projectModel);
  const disclosure = figure.closest('.model-disclosure');
  let viewer, visible = false, requested = Boolean(disclosure) || !needsTap, loading = false, frame = null, last = 0;

  function loop(now) {
    const dt = Math.min(.1, (now - last) / 1000);
    last = now;
    viewer.tick(dt, !reduced.matches);
    frame = requestAnimationFrame(loop);
  }
  function run() {
    const active = viewer && visible && !document.hidden;
    if (active && frame === null) { last = performance.now(); frame = requestAnimationFrame(loop); }
    if (!active && frame !== null) { cancelAnimationFrame(frame); frame = null; }
  }
  async function load() {
    if ((disclosure && !disclosure.open) || !visible || !requested || loading || viewer || document.hidden) return;
    loading = true;
    figure.dataset.state = 'loading';
    button.disabled = true;
    try {
      const module = await import('./reel-viewer.js');
      module.retain([slide]);
      if (!await module.show(slide, stage, { fitHeight: slide.fit_height })) throw new Error('Model replaced');
      viewer = module;
      figure.dataset.state = 'ready';
      button.hidden = true;
      status.textContent = '';
      run();
    } catch {
      figure.dataset.state = 'error';
      button.hidden = true;
      status.textContent = 'The 3D view is unavailable here.';
    } finally {
      loading = false;
      button.disabled = false;
    }
  }

  button.hidden = Boolean(disclosure) || !needsTap;
  disclosure?.addEventListener('toggle', () => { run(); load(); });
  button.addEventListener('click', () => { requested = true; load(); });
  new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    run();
    if (document.readyState === 'complete') load();
  }, { rootMargin: '200px' }).observe(stage);
  // Wait for the page's own images and fonts before fetching three.js and the model.
  if (document.readyState === 'complete') load();
  else window.addEventListener('load', () => load(), { once: true });
  document.addEventListener('visibilitychange', () => { run(); load(); });
  window.addEventListener('resize', () => viewer?.resize());
  // The renderer and model stay cached in the module, so a back/forward restore can show them again.
  window.addEventListener('pagehide', () => {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    viewer?.hide();
    viewer = undefined;
    figure.dataset.state = 'idle';
    requested = Boolean(disclosure) || !needsTap;
    button.hidden = Boolean(disclosure) || !needsTap;
  });
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
}
