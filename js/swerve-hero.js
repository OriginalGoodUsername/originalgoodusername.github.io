const figure = document.querySelector('[data-swerve-hero]');
if (figure) mount(figure);

function mount(figure) {
  const render = figure.querySelector('.swerve-render');
  const button = figure.querySelector('[data-swerve-pause]');
  const label = figure.querySelector('[data-swerve-view]');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const slide = {
    source: '/media/swerve/module-d.glb',
    draco: true,
    studio: true,
    camera: { azimuth_deg: 35, elevation_deg: 22, target_m: [-.0172, .0985, .0172] },
  };
  let viewer, epoch = 0, frame = 0, previous = 0, rotating = false;
  const state = () => figure.dataset.swerveState;

  function announceOwnership(active) {
    document.documentElement.toggleAttribute('data-swerve-owns-viewer', active);
    document.dispatchEvent(new CustomEvent('swerve:viewer', { detail: active }));
  }

  function release() {
    if (!['live', 'loading'].includes(state())) return;
    epoch++;
    cancelAnimationFrame(frame);
    viewer?.hide();
    viewer?.retain([]);
    render.removeAttribute('tabindex');
    figure.dataset.swerveState = 'poster';
    label.textContent = 'Module D · CAD, work in progress';
    button.disabled = false;
    button.textContent = 'View in 3D';
    announceOwnership(false);
  }

  function tick(now) {
    viewer.tick(Math.min(.1, (now - previous) / 1000), rotating);
    previous = now;
    frame = requestAnimationFrame(tick);
  }

  function rotate(value) {
    rotating = value;
    button.textContent = rotating ? 'Pause rotation' : 'Rotate model';
  }

  function fallback() {
    release();
    figure.dataset.swerveState = 'fallback';
    label.textContent = 'Module D · CAD turntable available';
    button.textContent = 'Open turntable';
  }

  async function open() {
    const token = ++epoch;
    figure.dataset.swerveState = 'loading';
    button.disabled = true;
    label.textContent = 'Loading Module D…';
    announceOwnership(true);
    try {
      viewer = await import('./reel-viewer.js');
      if (token !== epoch) return;
      viewer.retain([slide]);
      const ready = await viewer.show(slide, render, { fitHeight: .8 });
      if (token !== epoch) return;
      if (!ready) { fallback(); return; }
      figure.dataset.swerveState = 'live';
      render.tabIndex = 0;
      render.setAttribute('role', 'group');
      render.setAttribute('aria-label', 'Module D model. Drag or use left and right arrows to orbit.');
      label.textContent = 'Module D · drag or use arrow keys to orbit';
      button.disabled = false;
      rotate(!reduced.matches);
      previous = performance.now();
      frame = requestAnimationFrame(tick);
    } catch {
      if (token === epoch) fallback();
    }
  }

  button.hidden = false;
  button.addEventListener('click', () => {
    if (state() === 'fallback') location.assign('/media/swerve/module-d-turntable.mp4');
    else if (state() === 'live') rotate(!rotating);
    else if (state() === 'poster') open();
  });
  render.addEventListener('keydown', event => {
    if (state() !== 'live' || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    rotate(false);
    viewer.rotate(event.key === 'ArrowLeft' ? -1 : 1);
  });
  render.addEventListener('pointerdown', () => { if (state() === 'live') rotate(false); });
  new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) release(); }).observe(figure);
  new ResizeObserver(() => { if (state() === 'live') viewer.resize(); }).observe(render);
  document.addEventListener('reel:viewer-request', release);
  document.addEventListener('reel:webgl-lost', () => {
    if (state() === 'live' || state() === 'loading') fallback();
  });
  reduced.addEventListener('change', () => { if (reduced.matches && state() === 'live') rotate(false); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  window.addEventListener('pagehide', release);
}
