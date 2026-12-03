/** Lightweight entry. Simulation code loads only after Start mapping. */
export async function mount(element, options = {}) {
  if (!element || !['dark', undefined].includes(options.theme)) throw new TypeError('Expected a mount element and a valid theme.');
  const posterUrl = new URL(options.posterUrl || '../media/poster.webp', options.posterUrl ? document.baseURI : import.meta.url);
  if (posterUrl.origin !== location.origin) throw new TypeError('The poster must share the page origin.');
  const root = document.createElement('section');
  root.className = 'rover-demo'; root.setAttribute('aria-label', 'Rover mapping simulation');
  root.dataset.ready = 'false'; root.dataset.running = 'false'; root.dataset.paused = 'true';
  root.innerHTML = `<div class="rover-gate"><button type="button" class="rover-start">Start mapping</button></div>
    <img loading="lazy" class="rover-poster" alt="A simulated mecanum rover scanning rooms beside its occupancy map">
<div class="rover-phone-preview"><figure><figcaption>Laser scan</figcaption><img src="/media/projects/lidar-rover/engineering/preview-scan.webp" alt="Simulated rover in the scanned room." loading="lazy"></figure><figure><figcaption>The map</figcaption><img src="/media/projects/lidar-rover/engineering/preview-map.webp" alt="Finished occupancy grid with the estimated rover position." loading="lazy"></figure></div><p class="rover-preview-caption">Finished-map preview</p>
    <p class="rover-status" role="status">Drive through the rooms and watch the map appear.</p>`;
  const poster = root.querySelector('.rover-poster');
  poster.src = posterUrl.href;
  const button = root.querySelector('.rover-start'), status = root.querySelector('.rover-status');
  const abort = new AbortController();
  let instance = null, loading = false, disposed = false, timer, finalState;
  const theme = () => 'dark';
  const syncTheme = () => { instance?.setTheme(theme()); };
  
  
  syncTheme(); element.append(root);
  function failure(error) {
    root.dataset.failure = error?.message || 'Loading or rendering failed.';
    instance?.dispose(); instance = null; root.dataset.ready = 'false'; root.dataset.running = 'false';
    root.querySelector('.rover-live')?.remove();
    root.dataset.paused = 'true'; button.hidden = false; button.disabled = false;
    status.textContent = 'The simulation could not start. The room image is still here. Try again.';
  }
  async function start() {
    if (disposed || loading) return;
    if (instance) { instance.start(); button.hidden = true; return; }
    loading = true; button.disabled = true; status.textContent = 'Opening the room…';
    let expired = false;
    timer = setTimeout(() => { expired = true; loading = false; failure(); }, 15000);
    try {
      const { createRover } = await import('./runtime.js');
      if (disposed || expired) return;
      instance = createRover(root, { ...options, theme: theme(),
        onStop() { button.hidden = false; }, onFailure: failure,
        onStatus(text) { status.textContent = text; } });
      instance.start(); button.hidden = true; root.dataset.ready = 'true';
    } catch(error) { if (!disposed && !expired) failure(error); }
    finally { clearTimeout(timer); loading = false; button.disabled = false; }
  }
  button.addEventListener('click', start, { signal: abort.signal });
  return { start, stop: () => instance?.stop(),
    getState: () => instance?.getState() ?? finalState ?? { running: false, paused: true, theme: theme(), knownCells: 0, scanCount: 0, frameCount: 0 },
    dispose() {
      if (disposed) return; disposed = true; clearTimeout(timer); abort.abort(); finalState = { ...instance?.getState(), running: false, paused: true };
      instance?.dispose(); instance = null; root.remove();
    } };
}
