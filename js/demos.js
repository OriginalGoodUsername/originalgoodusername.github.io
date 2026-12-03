// Modules are imported only after Start. Each demo also owns its internal pause logic.
for (const frame of document.querySelectorAll('[data-demo-entry]')) {
  if (frame.dataset.nativeGate === 'true') {
    // These entries supply their own poster and gesture gate. Importing index.js
    // does not import audio, physics or rendering code.
    const host = frame.querySelector('.demo-mount');
    const status = frame.querySelector('.demo-status');
    const fallback = host.innerHTML;
    const posterSize = ['width', 'height'].map(name => host.querySelector('img').getAttribute(name));
    let generation = 0;
    async function mountNative() {
      const current = ++generation;
      try {
        const entry = new URL(frame.dataset.demoEntry, location.origin);
        if (entry.origin !== location.origin || !['/demos/', '/pedalamp/', '/robots/'].some(path => entry.pathname.startsWith(path))) throw new Error('Invalid demo');
        const module = await import(entry.href);
        if (current !== generation) return;
        // Arm and hand retain a static image if the entry fails or is disposed.
        host.innerHTML = fallback;
        if (!host.querySelector('[data-arm-fallback], [data-hand-fallback]')) host.replaceChildren();
        // Keep each native demo's live reduced-motion preference.
        const options = { theme: 'dark' };
        const instance = await module.mount(host, options);
        if (current !== generation) { instance.dispose(); return; }
        for (const image of host.querySelectorAll('img')) {
          if (!image.hasAttribute('width')) image.setAttribute('width', posterSize[0]);
          if (!image.hasAttribute('height')) image.setAttribute('height', posterSize[1]);
        }
        frame.demoInstance = instance;
        status.textContent = '';
      } catch {
        if (current !== generation) return;
        host.innerHTML = fallback;
        status.textContent = 'The demo is unavailable. You can still read the build below.';
      }
    }
    // Keep Start available to keyboard and assistive technology throughout the document.
    // The small gate can mount after the opening paints. Its renderer still requires Start.
    if (frame.closest('[data-project="robotic-arm"], [data-project="lidar-rover"]')
        && document.readyState !== 'complete') {
      window.addEventListener('load', mountNative, { once: true });
    } else {
      void mountNative();
    }
    window.addEventListener('pagehide', () => {
      generation++;
      frame.demoInstance?.dispose();
      frame.demoInstance = undefined;
    });
    window.addEventListener('pageshow', event => { if (event.persisted) void mountNative(); });
    continue;
  }
  const start = frame.querySelector('.demo-start');
  const stop = frame.querySelector('.demo-stop');
  const rest = frame.querySelector('.demo-rest');
  const host = frame.querySelector('.demo-mount');
  const status = frame.querySelector('.demo-status');
  let instance;
  let generation = 0;
  let started = false;
  function dispose(focus = false) {
    generation++;
    started = false;
    instance?.dispose();
    instance = undefined;
    host.replaceChildren();
    host.hidden = true;
    rest.hidden = false;
    stop.hidden = true;
    start.disabled = false;
    status.textContent = '';
    if (focus) start.focus({ preventScroll: true });
  }
  start.addEventListener('click', async () => {
    const current = ++generation;
    started = true;
    start.disabled = true;
    status.textContent = 'Loading demo.';
    stop.hidden = false;
    stop.focus({ preventScroll: true });
    try {
      const entry = new URL(frame.dataset.demoEntry, location.origin);
      if (entry.origin !== location.origin || !entry.pathname.startsWith('/demos/')) throw new Error('Invalid demo');
      const module = await import(entry.href);
      if (current !== generation) return;
      host.hidden = false;
      const mounted = await module.mount(host, {
        theme: 'dark',
        reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      });
      if (current !== generation) { mounted?.dispose(); return; }
      if (!mounted || typeof mounted.dispose !== 'function') throw new Error('Missing lifecycle');
      instance = mounted;
      rest.hidden = true;
      status.textContent = '';
    } catch {
      if (current !== generation) return;
      dispose();
      status.textContent = 'The demo is unavailable. You can still read the build below.';
    }
  });
  stop.addEventListener('click', () => dispose(true));
  frame.addEventListener('keydown', event => {
    if (event.key === 'Escape' && started) { event.preventDefault(); dispose(true); }
  });
  const observer = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting && started) dispose();
  });
  observer.observe(frame);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && started) dispose();
  });
  window.addEventListener('pagehide', () => dispose());
}
