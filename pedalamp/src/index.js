// Small mount module: engine, synthesis and UI load only after an explicit Start.
export async function mount(element, options = {}) {
  if (!(element instanceof HTMLElement)) throw new TypeError('mount requires an HTML element');
  const previous = Array.from(element.childNodes);
  const root = document.createElement('section'); root.className = 'amp-demo'; root.setAttribute('aria-label', 'Guitar pedal amp demo');
  root.innerHTML = `<div class="amp-poster"><img width="1120" height="909" alt="Rendered demo of orange, silver and green pedal models above an amp" src="${new URL('../media/poster.webp', import.meta.url).href}"><div class="amp-start-panel"><h2>Try the pedalboard</h2><p>A browser sound model of my three pedal builds.</p><button type="button" data-action="start">Start the amp</button><p>Use headphones. Nothing is recorded or sent.</p><p role="status" data-mount-status></p></div></div><div class="amp-live" hidden></div>`;
  element.replaceChildren(root);
  const poster = root.querySelector('.amp-poster'), live = root.querySelector('.amp-live'), startButton = root.querySelector('[data-action=start]');
  const mountStatus = root.querySelector('[data-mount-status]');
  let disposed = false, active = false, loading = false, generation = 0, ctx = null, engine = null, board = null, visible = true, startupTimer;
  const setTheme = () => { };
  setTheme();
   
  const listenerController = new AbortController();
  function stop(message = 'Stopped. Press Start when you are ready.') {
    clearTimeout(startupTimer); startupTimer = undefined;
    generation++; active = false; loading = false;
    board?.dispose(); board = null;
    const oldEngine = engine, oldContext = ctx; engine = ctx = null;
    if (oldEngine) void oldEngine.dispose(); else if (oldContext && oldContext.state !== 'closed') void oldContext.close();
    live.hidden = true; live.replaceChildren(); poster.hidden = false; startButton.disabled = false; mountStatus.textContent = message;
  }
  function inViewport() { const bounds = root.getBoundingClientRect(); return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.right > 0 && bounds.top < innerHeight && bounds.left < innerWidth; }
  async function start() {
    startButton.scrollIntoView({block: 'nearest', behavior: 'instant'});
    visible = inViewport();
    if (disposed || active || loading || !visible || document.hidden) return;
    const token = ++generation; loading = true; startButton.disabled = true; mountStatus.textContent = 'Starting audio…';
    const timer = startupTimer = setTimeout(() => {
      if (token === generation && !disposed) stop('The amp could not start in time. Check your browser audio settings and try again.');
    }, 8000);
    let currentContext, currentEngine;
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) throw new Error('This browser does not support Web Audio.');
      currentContext = ctx = new AudioContextClass({ latencyHint: 'interactive' });
      await currentContext.resume();
      if (disposed || token !== generation) return;
      const [{ createEngine }, { renderBoard }] = await Promise.all([import('./engine.js'), import('./board.js')]);
      if (disposed || token !== generation) return;
      currentEngine = await createEngine(currentContext, undefined, message => { if (token === generation && !disposed) stop(message); });
      if (disposed || token !== generation) { await currentEngine.dispose(); return; }
      engine = currentEngine;
      board = renderBoard(live, engine, stop, options.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches);
      live.hidden = false; poster.hidden = true; active = true; loading = false;
      live.querySelector('.amp-board').focus({ preventScroll: true });
    } catch (error) {
      if (token === generation && !disposed) stop(`The amp could not start. ${error.message} Try an up-to-date browser on HTTPS or localhost.`);
    } finally {
      clearTimeout(timer); if (startupTimer === timer) startupTimer = undefined;
    }
  }
  startButton.addEventListener('click', start, { signal: listenerController.signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden && (active || loading)) stop('Paused while this tab was hidden. Press Start to play again.'); }, { signal: listenerController.signal });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && (active || loading)) stop('Stopped. Your audio input has been released.'); }, { signal: listenerController.signal });
  window.addEventListener('pagehide', () => stop(), { signal: listenerController.signal });
  const visibilityObserver = new IntersectionObserver(entries => {
    visible = inViewport();
    if (!visible && (active || loading)) stop('Paused while the amp was off screen. Press Start to play again.');
  }, { threshold: 0 });
  visibilityObserver.observe(root);
  return {
    getDiagnostics(includeSpectrum = false) { return { active, loading, ...(engine?.diagnostics(includeSpectrum) || { contextState: 'closed', live: false, outputRms: 0, muted: true }) }; },
    dispose() {
      if (disposed) return; disposed = true; stop(); listenerController.abort(); visibilityObserver.disconnect(); element.replaceChildren(...previous);
    },
  };
}
