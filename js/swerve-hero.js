const hero = document.querySelector('[data-swerve-hero]');
if (hero) mount(hero);

function mount(figure) {
  const root = document.documentElement;
  const stage = figure.querySelector('[data-swerve-stage]');
  const render = stage.querySelector('.swerve-render');
  const poster = stage.querySelector('.swerve-poster');
  const button = figure.querySelector('[data-swerve-pause]');
  const viewLabel = figure.querySelector('[data-swerve-view]');
  const phone = matchMedia('(max-width: 959px), (pointer: coarse)');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const connection = navigator.connection;
  const slides = [
    { id: 'module', label: 'Assembled module', alt: 'CAD render of the assembled differential swerve module.' },
    { id: 'chassis', label: 'Full chassis', alt: 'CAD render of the chassis with four swerve modules.' },
    { id: 'module-exploded', label: 'Exploded module', fit: .84, alt: 'Exploded CAD render of the differential swerve module.' },
  ].map(slide => ({
    ...slide,
    source: `/media/swerve/${slide.id}.glb`,
    poster: `/media/swerve/${slide.id}.png`,
  }));
  const slideSeconds = 6;
  let viewer, ownsViewer = false, generation = 0, index = null;
  let changing = false, failed = false, departed = false, paused = false, yielded = false;
  let frame = null, last = 0, elapsed = 0;

  const canRotate = () => !phone.matches && !reduced.matches && !connection?.saveData;
  const current = token => ownsViewer && token === generation;
  const nextIndex = index => (index + 1) % slides.length;

  function visibleHeight(element) {
    const { top, bottom } = element.getBoundingClientRect();
    return Math.max(0, Math.min(innerHeight, bottom) - Math.max(0, top));
  }

  function updateButton() {
    button.hidden = !canRotate() || failed || (index === null && !paused);
    button.textContent = paused ? 'Play' : 'Pause';
    button.setAttribute('aria-label', paused ? 'Play CAD rotation' : 'Pause CAD rotation');
  }

  function describe(slide) {
    figure.dataset.swerveModel = slide.id;
    viewLabel.textContent = slide.label;
    poster.alt = slide.alt;
  }

  function signalViewer() {
    document.dispatchEvent(new CustomEvent('swerve:viewer', { detail: ownsViewer }));
  }

  function stopFrames() {
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  }

  function release() {
    if (!ownsViewer) return;
    ownsViewer = false;
    generation++;
    stopFrames();
    viewer?.hide();
    viewer?.retain([]);
    render.replaceChildren();
    delete root.dataset.swerveOwnsViewer;
    figure.dataset.swerveState = 'poster';
    describe(slides[0]);
    index = null;
    changing = false;
    updateButton();
    signalViewer();
  }

  function fallback() {
    const slide = slides[index ?? 0];
    failed = true;
    release();
    poster.srcset = slide.poster.replace(/\.png$/, '.webp');
    poster.src = slide.poster;
    figure.dataset.swerveState = 'fallback';
    describe(slide);
  }

  function run() {
    if (index === null || paused || frame !== null) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  function tick(now) {
    const seconds = (now - last) / 1000;
    last = now;
    elapsed += seconds;
    viewer.tick(Math.min(.1, seconds), true);
    frame = requestAnimationFrame(tick);
    if (elapsed >= slideSeconds && !changing) present(nextIndex(index), generation);
  }

  async function present(newIndex, token) {
    const slide = slides[newIndex];
    changing = true;
    try {
      await viewer.preload(slide);
      if (!current(token) || paused) return;
      // Preserve the exact outgoing angle while the shared canvas draws the incoming model.
      const outgoing = index === null ? poster.cloneNode() : viewer.snapshot();
      if (outgoing) await outgoing.decode().catch(() => {});
      if (!current(token) || paused) return;
      const shown = await viewer.show(slide, render, { fitHeight: slide.fit ?? .78 });
      if (!current(token)) return;
      if (!shown) throw new Error('Swerve model was superseded');
      if (outgoing?.naturalWidth) {
        outgoing.className = 'swerve-outgoing';
        outgoing.alt = '';
        outgoing.addEventListener('animationend', () => outgoing.remove(), { once: true });
        render.append(outgoing);
      }
      index = newIndex;
      elapsed = 0;
      figure.dataset.swerveState = 'live';
      describe(slide);
      updateButton();
      const next = slides[nextIndex(index)];
      viewer.retain(slides);
      viewer.preload(next).catch(() => {});
      run();
    } catch {
      if (current(token)) fallback();
    } finally {
      if (current(token)) changing = false;
    }
  }

  async function acquire() {
    ownsViewer = true;
    root.dataset.swerveOwnsViewer = 'true';
    figure.dataset.swerveState = 'loading';
    signalViewer();
    const token = ++generation;
    try {
      const module = await import('./reel-viewer.js');
      if (!current(token)) return;
      viewer = module;
      viewer.retain([slides[0]]);
      await present(0, token);
    } catch {
      if (current(token)) fallback();
    }
  }

  function sync() {
    const heroVisible = visibleHeight(stage);
    const inView = heroVisible > 0 && heroVisible >= stage.clientHeight / 2;
    if (!inView) yielded = false;
    const eligible = inView && canRotate() && document.readyState === 'complete' && !document.hidden
      && !departed && !failed && !yielded && !root.classList.contains('intro-play');
    if (!eligible) {
      release();
      updateButton();
    } else if (!ownsViewer && !paused) acquire();
    else updateButton();
  }

  button.addEventListener('click', () => {
    paused = !paused;
    figure.dataset.swervePaused = String(paused);
    updateButton();
    if (paused) stopFrames();
    else { sync(); run(); }
  });
  const observer = new IntersectionObserver(sync, { threshold: [0, .5] });
  observer.observe(stage);
  phone.addEventListener('change', sync);
  reduced.addEventListener('change', sync);
  connection?.addEventListener?.('change', sync);
  root.addEventListener('intro:ended', sync, { once: true });
  window.addEventListener('load', sync, { once: true });
  window.addEventListener('scroll', sync, { passive: true });
  window.addEventListener('resize', () => {
    sync();
    if (ownsViewer && index !== null) { viewer.resize(); viewer.tick(0, false); }
  });
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('reel:viewer-request', () => {
    if (!ownsViewer) return;
    yielded = true;
    release();
  });
  document.addEventListener('reel:webgl-lost', () => { if (ownsViewer) fallback(); });
  window.addEventListener('pagehide', () => { departed = true; release(); });
  window.addEventListener('pageshow', () => { departed = false; sync(); });
  sync();
}
