const video = document.querySelector('video[data-turntable]');
const button = document.querySelector('.module-playback');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let visible = false;
let enabled = !reduced.matches;

function updateLabel() {
  button.textContent = video.paused ? 'Play turntable' : 'Pause turntable';
}
function sync() {
  if (!enabled || !visible || document.hidden) {
    video.pause();
    return;
  }
  if (!video.hasAttribute('src')) video.src = video.dataset.turntable;
  video.play().catch(updateLabel);
}
button.hidden = false;
button.addEventListener('click', () => {
  enabled = video.paused;
  sync();
});
video.addEventListener('play', updateLabel);
video.addEventListener('pause', updateLabel);
reduced.addEventListener('change', () => { enabled = !reduced.matches; sync(); });
document.addEventListener('visibilitychange', sync);
new IntersectionObserver(([entry]) => {
  visible = entry.isIntersecting;
  if (visible && !video.hasAttribute('poster')) video.poster = video.dataset.poster;
  sync();
}).observe(video);

const images = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const link = entry.target;
    const template = link.querySelector('[data-viewport-image]');
    template.replaceWith(template.content);
    images.unobserve(link);
  }
});
document.querySelectorAll('[data-viewport-image]').forEach(template => images.observe(template.parentElement));
