// Finish the signature after the last stroke. The pre-paint gate owns skip and teardown.
const root = document.documentElement;
const DURATION_MS = 800;
if (root.classList.contains('intro-play')) {
  setTimeout(() => root.dispatchEvent(new Event('intro:finish')), DURATION_MS);
}
