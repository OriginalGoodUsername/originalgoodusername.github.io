/** Defer heavy imports until consent/visibility. */
export function mountFlightSim(stage, options = {}) {
  stage.classList.add('flight-stage');
  stage.dataset.hero = String(Boolean(options.heroMode));
  if (options.theme) stage.dataset.simTheme = options.theme;
  let sim = null, loading = false, disposed = false, visible = false, timer;
  const abort = new AbortController();
  let poster = stage.querySelector('.sim-poster');
  if (!poster) {
    const picture = document.createElement('picture'), source = document.createElement('source');
    source.media = '(max-width: 680px)';
    source.srcset = options.posterPhoneUrl || options.posterUrl || new URL('../media/sim-poster-phone.webp', import.meta.url).href;
    poster = document.createElement('img'); poster.className = 'sim-poster';
    poster.src = options.posterUrl || new URL('../media/sim-poster.webp', import.meta.url).href;
    poster.alt = 'Rendered F450 model hovering above a landing pad';
    picture.append(source, poster); stage.appendChild(picture);
  }
  const loadButton = document.createElement('button');
  loadButton.className = 'sim-load'; loadButton.textContent = options.heroMode ? 'Fly it' : 'Load the sim';
  loadButton.type = 'button'; stage.appendChild(loadButton);
  const manual = matchMedia('(pointer: coarse), (max-width: 959px)').matches || navigator.connection?.saveData;
  loadButton.hidden = !manual;
  function fallback(reason = 'load') {
    clearTimeout(timer); sim?.dispose(); sim = null; loading = false;
    stage.dataset.ready = 'false'; loadButton.hidden = true;
    if (reason !== 'render') stage.dispatchEvent(new CustomEvent('sim:failure', { detail: { reason }, bubbles: true }));
    options.onFailure?.();
  }
  async function load(flyAfterLoad = false) {
    if (loading || sim || disposed) return;
    loading = true; loadButton.hidden = true;
    let expired = false;
    timer = setTimeout(() => { expired = true; fallback('timeout'); }, 15000);
    try {
      const { createFlightSim } = await import('./sim.js');
      if (disposed || expired) return;
      const model = await options.resolveModel?.() || {};
      const instance = await createFlightSim(stage, { ...options, ...model, onFailure:() => fallback('render'),
        onState(state) {
          if (stage.dataset.ready === 'true') clearTimeout(timer);
          options.onState?.(state);
        } });
      if (disposed || expired) { instance.dispose(); return; }
      sim = instance; loading = false;
      if (flyAfterLoad) sim.fly();
    } catch { fallback(); }
  }
  loadButton.addEventListener('click', () => load(Boolean(options.heroMode)), { signal:abort.signal });
  const observer = new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    if (visible && !manual && !document.hidden) load();
  });
  document.addEventListener('visibilitychange', () => {
    if (visible && !manual && !document.hidden) load();
  }, { signal:abort.signal });
  observer.observe(stage);
  return { get sim() { return sim; }, get loaded() { return !!sim && stage.dataset.ready === 'true'; },
    load, fly: () => sim?.fly(), showcase: () => sim?.showcase(), reset: () => sim?.reset(),
    dispose() { disposed = true; clearTimeout(timer); observer.disconnect(); abort.abort();
      sim?.dispose(); sim = null; loadButton.remove(); } };
}
