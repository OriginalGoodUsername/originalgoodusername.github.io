// Runs before first paint on the homepage only. It marks the page for the v8 intro once per
// visit. Reduced motion, Save-Data, a deep link, a reload mid-page or blocked storage skip it.
(function () {
  try {
    var root = document.documentElement;
    var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
    if (location.pathname !== '/' && location.pathname !== '/index.html') return;
    if (location.hash || location.search) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (navigator.connection && navigator.connection.saveData) return;
    if (nav && (nav.type === 'back_forward' || nav.type === 'reload')) return;
    if (sessionStorage.getItem('vp-intro-v8')) return;
    sessionStorage.setItem('vp-intro-v8', '1');
    root.classList.add('intro-play');
    // Hard fallback: the class never outlives 2 s, even if js/intro.js fails to load.
    setTimeout(function () { root.classList.remove('intro-play'); }, 2000);
  } catch (error) { /* No storage: no intro. */ }
}());
