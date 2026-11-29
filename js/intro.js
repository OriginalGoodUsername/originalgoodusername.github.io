// v8 intro. The CSS in styles.css plays it (1.2 s, transform, opacity and clip-path only, so
// nothing reflows). This module only ends it early: any key, click, tap, wheel or scroll
// shows the finished page at once. If this file never loads, the CSS still ends by itself.
const root = document.documentElement;
const INPUTS = ['keydown', 'pointerdown', 'touchstart', 'wheel', 'scroll'];
const DURATION_MS = 1250;

function finish() {
  if (!root.classList.contains('intro-play')) return;
  root.classList.remove('intro-play');
  INPUTS.forEach((type) => removeEventListener(type, finish, true));
  matchMedia('(prefers-reduced-motion: reduce)').removeEventListener('change', finish);
  performance.mark('intro:removed');
}

if (root.classList.contains('intro-play')) {
  performance.mark('intro:start');
  INPUTS.forEach((type) => addEventListener(type, finish, { capture: true, passive: true }));
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', finish);
  addEventListener('pagehide', finish);
  setTimeout(finish, DURATION_MS);
}
