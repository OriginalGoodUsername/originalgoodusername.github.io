// Set the homepage gate before first paint and accept skip input before modules load.
(function () {
  try {
    const root = document.documentElement;
    const nav = performance.getEntriesByType('navigation')[0];
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    if (location.pathname !== '/' && location.pathname !== '/index.html') return;
    if (location.hash || location.search || motion.matches) return;
    if (navigator.connection && navigator.connection.saveData) return;
    if (nav && (nav.type === 'back_forward' || nav.type === 'reload')) return;
    if (sessionStorage.getItem('vp-intro-v9')) return;
    sessionStorage.setItem('vp-intro-v9', '1');

    const listeners = new AbortController();
    const options = { capture: true, passive: true, signal: listeners.signal };
    function finish() {
      root.classList.remove('intro-play');
      listeners.abort();
      clearTimeout(fallback);
      performance.mark('intro:removed');
      root.dispatchEvent(new Event('intro:ended'));
    }
    const fallback = setTimeout(finish, 1200);
    for (const type of ['keydown', 'pointerdown', 'touchstart', 'wheel', 'scroll', 'click', 'pagehide']) {
      addEventListener(type, finish, options);
    }
    motion.addEventListener('change', finish, options);
    root.addEventListener('intro:finish', finish, options);
    root.classList.add('intro-play');
    performance.mark('intro:start');
  } catch (error) { /* Storage unavailable: show the static logo. */ }
}());
