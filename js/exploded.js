// The small gate is the only viewer code loaded before the visitor reaches it.
for (const frame of document.querySelectorAll('[data-exploded]')) {
  const stage = frame.querySelector('.exploded-stage');
  const button = frame.querySelector('.exploded-start');
  const status = frame.querySelector('.exploded-status');
  const slider = frame.querySelector('input[type="range"]');
  const reset = frame.querySelector('.exploded-reset');
  const needsTap = matchMedia('(max-width: 680px), (pointer: coarse)').matches || navigator.connection?.saveData;
  let visible = false;
  let requested = !needsTap;
  let loading = false;
  let generation = 0;
  let request;
  let instance;

  frame.dataset.state = 'idle';
  button.hidden = !needsTap;

  async function load() {
    if (!visible || !requested || loading || instance || document.hidden) return;
    const current = ++generation;
    loading = true;
    frame.dataset.state = 'loading';
    button.disabled = true;
    status.textContent = 'Loading 3D model.';
    const controller = new AbortController();
    request = controller;
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const module = await import('./exploded-viewer.js');
      if (current !== generation || controller.signal.aborted) throw new Error('Cancelled');
      const mounted = await module.mount(frame, { signal: controller.signal });
      if (current !== generation || controller.signal.aborted) { mounted.dispose(); return; }
      instance = mounted;
      frame.explodedViewer = instance;
      frame.dataset.state = 'ready';
      instance.setVisible(visible);
      button.hidden = true;
      slider.disabled = reset.disabled = false;
      status.textContent = '';
      frame.dispatchEvent(new CustomEvent('exploded:state', { bubbles: true, detail: instance.getState() }));
    } catch {
      if (current !== generation) return;
      frame.dataset.state = 'error';
      requested = false;
      button.textContent = 'Try 3D again';
      button.hidden = false;
      status.textContent = 'The 3D view is unavailable. You can still see the model above.';
    } finally {
      clearTimeout(timeout);
      if (current === generation) { loading = false; button.disabled = false; }
    }
  }

  button.addEventListener('click', () => { requested = true; load(); });
  const observer = new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    instance?.setVisible(visible);
    load();
  });
  observer.observe(stage);
  document.addEventListener('visibilitychange', () => {
    instance?.setVisible(visible);
    load();
  });
  window.addEventListener('pagehide', () => {
    generation++;
    request?.abort();
    instance?.dispose();
    instance = undefined;
    delete frame.explodedViewer;
    loading = false;
    frame.dataset.state = 'idle';
    slider.disabled = reset.disabled = true;
    button.disabled = false;
    button.hidden = !needsTap;
    button.textContent = 'Explore in 3D';
    status.textContent = '';
    requested = !needsTap;
  });
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
}
