// End on the final painted animation (the sim settling, REVIEW_V10 #15). The gate also handles
// input and a stalled module.
const root = document.documentElement;
if (root.classList.contains('intro-play')) {
  function onEnd(event) {
    if (event.animationName === 'copy-settle' && event.target.matches('.hero-sim')) {
      root.dispatchEvent(new Event('intro:finish'));
    }
  }
  root.addEventListener('animationend', onEnd);
  root.addEventListener('intro:ended', () => root.removeEventListener('animationend', onEnd), { once: true });
}
