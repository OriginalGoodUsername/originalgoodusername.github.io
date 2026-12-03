const motion = matchMedia('(prefers-reduced-motion: reduce)');
function initialTarget() {
  // Deferred modules can run before :target is resolved on the initial navigation.
  try {
    return document.getElementById(decodeURIComponent(location.hash.slice(1)));
  } catch {
    return null;
  }
}
for (const frame of document.querySelectorAll('.arm-film')) {
  const video = frame.querySelector('video');
  const button = frame.querySelector('button');
  const poster = frame.querySelector('picture img');
  let visible = false;
  let ready = false;
  let wantsPlayback = !motion.matches;
  let attached = false;
  // A deep link can briefly show the opening while the browser scrolls to its target.
  const target = initialTarget();
  let followingFragment = Boolean(target && target.getBoundingClientRect().top >= innerHeight);

  function sync() {
    button.textContent = video.paused ? 'Play clip' : 'Pause clip';
  }
  function update() {
    if (!ready || !visible || followingFragment || document.hidden || !wantsPlayback) {
      video.autoplay = false;
      video.pause();
      return;
    }
    video.autoplay = !motion.matches;
    if (!attached) {
      for (const source of video.querySelectorAll('source')) source.src = source.dataset.src;
      video.load();
      attached = true;
    }
    video.play().catch(sync);
  }
  async function afterLoad() {
    // Give the opening still a paint before the decoder competes for the main thread.
    await poster.decode().catch(() => {});
    if (motion.matches) video.poster = poster.currentSrc;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      ready = true;
      update();
    }));
  }
  button.hidden = false;
  button.addEventListener('click', () => {
    followingFragment = false;
    wantsPlayback = video.paused;
    update();
  });
  video.addEventListener('playing', () => { frame.classList.add('film-playing'); });
  video.addEventListener('play', sync);
  video.addEventListener('pause', sync);
  video.addEventListener('error', () => { frame.classList.remove('film-playing'); });
  motion.addEventListener('change', () => {
    wantsPlayback = !motion.matches;
    if (motion.matches) {
      frame.classList.remove('film-playing');
      if (poster.currentSrc) video.poster = poster.currentSrc;
    }
    update();
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible) followingFragment = false;
    update();
  }).observe(frame);
  document.addEventListener('visibilitychange', update);
  if (document.readyState === 'complete') afterLoad();
  else window.addEventListener('load', afterLoad, { once: true });
}

