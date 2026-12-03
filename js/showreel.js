const phone = matchMedia('(max-width: 959px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let viewer, viewerPromise, noWebGL = false, active = null, disposed = false;
let heroOwnsViewer = document.documentElement.hasAttribute('data-swerve-owns-viewer');
let last = performance.now(), hoverTimer, frameRequest = null;
const nearbyStages = new Set();
const videos = new Map();
const sections = [...document.querySelectorAll('.showreel')].map(root => ({
  root, selected: 0, paused: false,
  desktop: root.querySelector('.reel-desktop'), stage: root.querySelector('.reel-stage'),
  items: [...root.querySelectorAll('[data-reel-item]')].map(card => ({
    card, ...JSON.parse(card.dataset.reelItem), frame: card.querySelector('.reel-frame'),
    initial: card.querySelector('.reel-frame').innerHTML, unlocked: false,
  })),
}));
function allowed(item) { return item.unlocked || (!phone.matches && !reduced.matches && !navigator.connection?.saveData); }
function loadViewer() { return viewerPromise ||= import('./reel-viewer.js').then(module => (viewer = module)); }
function duration(slide) { return slide.kind === 'clip' ? Math.min(6, slide.duration || 6) : 4.5; }
function slides(item) { return noWebGL ? item.slides.filter(s => s.kind !== 'model') : item.slides; }
function firstPhoto(item) { return Math.max(0, slides(item).findIndex(s => s.kind === 'photo')); }
function thumbnailSlide(item, slide) {
  return { ...slide, caption: item.thumbCaption || slide.caption, label: item.thumbLabel || slide.label,
    review_ids: item.thumbCaption && item.thumbCaption !== slide.caption ? [] : slide.review_ids };
}
function make(tag, cls, text) {
  const node = document.createElement(tag); node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}
function image(slide, source = slide.source) {
  if (slide.plate) {
    const plate = make('span', 'reel-plate');
    plate.append(make('strong', '', slide.plate), make('span', '', slide.caption));
    return plate;
  }
  const node = make('img', 'reel-contain'); node.width = 1280; node.height = 800;
  node.alt = slide.caption; node.style.objectPosition = slide.focal_point; node.src = source;
  return node;
}
function scope(state) { return phone.matches ? state.item.card : state.section.desktop; }
function caption(state, slide) {
  const holder = scope(state).querySelector('.reel-caption-area');
  holder.replaceChildren(make('span', 'reel-caption', slide.caption));
  const node = holder.firstChild;
  if (slide.review_ids?.length && document.querySelector('[data-review]')) node.dataset.review = slide.review_ids.join(' ');
  holder.append(make('span', 'reel-kind', slide.label || (slide.kind === 'model' ? '3D' : 'Photo')));
}
function stop(section) {
  section.paused = true;
  if (active?.section === section) {
    active.item.card.dataset.running = 'false';
    for (const video of videos.values()) if (!video.dataset.manual) video.pause();
  }
  updatePause(section);
}
function held(state) { return state.section.paused || state.resting || !allowed(state.item) || (reduced.matches && !state.explicitPlay); }
function reveal(state) {
  // A control can be visible below/above its stage. Keep an explicit request
  // on that item instead of letting the viewport select the next section.
  if (visibleArea(state.frame) < Math.min(innerHeight, state.frame.clientHeight) * .55) {
    state.frame.scrollIntoView({ block: 'center', behavior: 'instant' });
  }
}
function updatePause(section) {
  for (const button of section.root.querySelectorAll('.reel-pause')) {
    const item = section.items.find(i => i.slug === button.dataset.slug);
    const state = active?.item === item ? active : { section, item, resting: item.completed };
    const text = held(state) ? 'Play' : 'Pause';
    button.textContent = text; button.setAttribute('aria-label', `${text} ${item.title} reel`);
  }
}
function retainModels(state) {
  const current = slides(state.item).find(s => s.kind === 'model');
  const adjacent = state.section.items[(state.section.selected + 1) % state.section.items.length];
  const next = slides(adjacent).find(s => s.kind === 'model');
  return [current, next].filter((s, i, list) => s && list.indexOf(s) === i);
}
function prefetch(state) {
  if (!allowed(state.item) || state.resting) return;
  if (phone.matches || document.hidden || visibleArea(state.frame) === 0) return;
  const following = state.section.items[(state.section.selected + 1) % state.section.items.length];
  const next = slides(state.item)[state.index + 1] || (state.section.items.length > 1 ? slides(following)[0] : null);
  if (next?.kind === 'clip' && slides(state.item)[state.index + 1] === next) videoFor(next);
  // Parse the next GLB during this slide, so the model is ready when its caption appears.
  if (next?.kind === 'model') loadViewer().then(v => {
    if (heroOwnsViewer || state !== active) return;
    v.retain(retainModels(state));
    return v.preload(next);
  }).catch(() => {});
}
function videoFor(slide) {
  if (!videos.has(slide.source)) {
    const video = make('video', 'reel-video');
    video.width = 1280; video.height = 800; video.muted = true; video.playsInline = true;
    video.preload = 'auto'; video.poster = slide.poster; video.src = slide.source;
    video.setAttribute('aria-label', slide.caption);
    video.addEventListener('play', () => {
      if (video.dataset.automatic) { delete video.dataset.automatic; return; }
      video.dataset.manual = 'true'; if (active) stop(active.section);
    });
    videos.set(slide.source, video);
  }
  return videos.get(slide.source);
}
function playVideo(video) {
  if (video.dataset.playBlocked || !video.paused) return;
  video.dataset.automatic = 'true';
  video.play().catch(() => {
    delete video.dataset.automatic; video.dataset.playBlocked = 'true'; video.controls = true;
    if (active?.frame.contains(video)) stop(active.section);
  });
}
function controls(state) {
  const root = scope(state), holder = root.querySelector(phone.matches ? '.reel-card-controls' : '.reel-stage-controls');
  // One row under the stage: Pause, then the view chips, then the rotate buttons. The row and
  // the Pause button are built once and kept as items and slides advance, so a focused Play
  // button keeps focus; only the chips are rebuilt for a new item.
  let group = holder.querySelector('.reel-controls');
  if (!group) {
    group = make('div', 'reel-controls');
    const pause = make('button', 'reel-pause'); pause.type = 'button';
    let pointerAction;
    pause.addEventListener('pointerdown', () => { pointerAction = pause.textContent; });
    pause.addEventListener('click', event => {
      const action = event.detail && pointerAction ? pointerAction : pause.textContent; pointerAction = null;
      const item = state.section.items.find(i => i.slug === pause.dataset.slug);
      activate(state.section, state.section.items.indexOf(item));
      if (action === 'Pause') { stop(state.section); return; }
      reveal(active);
      item.unlocked = true; state.section.paused = false; active.explicitPlay = true;
      const video = active.frame.querySelector('video');
      if (video) { delete video.dataset.manual; delete video.dataset.playBlocked; }
      if (active.resting) { item.completed = false; show(active, 0); }
      else if (active.gated) show(active, active.index);
      updatePause(state.section); prefetch(active);
    });
    const orbit = make('div', 'reel-orbit');
    for (const [name, action] of [['Rotate left', () => viewer?.rotate(-1)], ['Rotate right', () => viewer?.rotate(1)], ['Reset view', () => viewer?.resetView()]]) {
      const button = make('button', '', name); button.type = 'button';
      button.addEventListener('click', () => { stop(state.section); action(); }); orbit.append(button);
    }
    const segments = make('div', 'reel-segments'); segments.setAttribute('role', 'group');
    group.append(pause, segments, orbit); holder.replaceChildren(group);
  }
  group.querySelector('.reel-pause').dataset.slug = state.item.slug;
  if (holder.dataset.slug !== state.item.slug || holder.dataset.fallback !== String(noWebGL)) {
    holder.dataset.slug = state.item.slug; holder.dataset.fallback = String(noWebGL);
    const segments = group.querySelector('.reel-segments'); segments.replaceChildren();
    group.dataset.hasModel = String(slides(state.item).some(s => s.kind === 'model'));
    segments.setAttribute('aria-label', state.item.title + ' views');
    slides(state.item).forEach((slide, index) => {
      const button = make('button', 'reel-segment', slide.title); button.type = 'button';
      button.setAttribute('aria-label', slide.title + ': ' + slide.caption);
      button.append(make('span', 'reel-progress'));
      button.addEventListener('click', () => {
        state.item.unlocked = true; stop(state.section);
        activate(state.section, state.section.items.indexOf(state.item)); reveal(active); show(active, index);
      });
      button.addEventListener('keydown', event => {
        const buttons = [...segments.children], current = buttons.indexOf(button);
        const target = event.key === 'ArrowRight' ? (current + 1) % buttons.length : event.key === 'ArrowLeft' ? (current + buttons.length - 1) % buttons.length : null;
        if (target !== null) { event.preventDefault(); buttons[target].focus(); buttons[target].click(); }
      });
      segments.append(button);
    });
  }
  holder.querySelectorAll('.reel-segment').forEach((b, i) => b.setAttribute('aria-pressed', String(i === state.index)));
  holder.querySelector('.reel-orbit').hidden = slides(state.item)[state.index].kind !== 'model';
  updatePause(state.section);
}
function details(section, item) {
  const holder = section.root.querySelector('.reel-stage-details'); holder.replaceChildren(make('h3', '', item.title));
  holder.dataset.slug = item.slug;
  const links = make('div', 'text-links');
  for (const [name, href] of [['Read more', item.route], ...(item.demo ? [['Try it', item.route + '#try-it']] : []),
    ...item.slides.filter(s => s.external_url).map(s => ['Watch video', s.external_url])]) {
    const a = make('a', '', name); a.href = href;
    const context = name === 'Read more' ? ` about the ${item.title} build log` : `: ${item.title}`;
    a.append(make('span', 'visually-hidden', context)); links.append(a);
  }
  holder.append(links);
}
function present(state, slide) {
  controls(state); caption(state, slide);
  if (state.phone) return;
  state.frame.href = state.item.route; state.frame.setAttribute('aria-label', 'Read about ' + state.item.title);
  if (state.section.root.querySelector('.reel-stage-details').dataset.slug !== state.item.slug) details(state.section, state.item);
}
function reset(state) {
  if (!state) return;
  state.token++;
  if (!reduced.matches && !document.hidden && visibleArea(state.frame) > 0) {
    const still = viewer?.snapshot(); if (still) state.frame.append(still);
  }
  viewer?.hide();
  for (const video of videos.values()) { video.pause(); delete video.dataset.manual; }
  state.item.card.dataset.running = 'false'; delete state.item.card.dataset.playing;
  if (state.phone) {
    const index = state.item.completed ? firstPhoto(state.item) : 0;
    const slide = slides(state.item)[index];
    const preview = !slide.poster && !state.item.unlocked && state.item.thumb;
    const displayed = preview ? thumbnailSlide(state.item, slide) : slide;
    state.frame.replaceChildren(image(displayed, slide.poster || (state.item.unlocked ? slide.source : state.item.thumb) || slide.source));
    state.frame.dataset.kind = slide.kind;
    if (phone.matches) {
      state.index = index; state.resting = !!state.item.completed;
      caption(state, displayed); controls(state);
    }
  }
}
async function show(state, index, { resting = false } = {}) {
  if (state !== active) return;
  const token = ++state.token;
  state.index = index; state.elapsed = 0; state.ready = false; state.resting = resting; state.gated = false;
  state.item.card.dataset.resting = String(resting);
  if (!reduced.matches) { const still = viewer?.snapshot(); if (still) state.frame.append(still); }
  viewer?.hide();
  for (const video of videos.values()) { video.pause(); delete video.dataset.manual; }
  const list = slides(state.item), slide = list[index];
  state.frame.dataset.kind = slide.kind; state.frame.dataset.slide = String(index);
  state.item.card.dataset.playing = slide.kind;
  state.frame.querySelectorAll('.reel-outgoing,.reel-wipe,.reel-kind').forEach(n => n.remove());
  const previous = [...state.frame.children];
  let node, shown = slide;
  if (slide.kind === 'photo') {
    state.gated = !allowed(state.item) && !!state.item.thumb;
    shown = state.gated ? thumbnailSlide(state.item, slide) : slide;
    node = image(shown, state.gated ? state.item.thumb : slide.source);
    state.frame.prepend(node);
    if (node.decode) await node.decode().catch(() => {});
    if (slide.wipe) { const wipe = image(slide, slide.wipe); wipe.className = 'reel-wipe'; state.frame.append(wipe); }
  } else if (slide.kind === 'model') {
    if (phone.matches || document.hidden || visibleArea(state.frame) === 0) return;
    try {
      const v = await loadViewer();
      if (state !== active || token !== state.token) return;
      v.retain(retainModels(state));
      if (!await v.show(slide, state.frame) || state !== active || token !== state.token) return;
      node = state.frame.querySelector('canvas'); node.tabIndex = 0;
      node.onkeydown = event => {
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); stop(state.section); v.rotate(event.key === 'ArrowLeft' ? -1 : 1); }
        if (event.key === 'Home') { event.preventDefault(); stop(state.section); v.resetView(); }
      };
    } catch {
      if (state !== active || token !== state.token) return;
      noWebGL = true; document.documentElement.dataset.reelFallback = 'photo';
      show(state, firstPhoto(state.item)); return;
    }
  } else if (!allowed(state.item)) {
    node = image(slide, slide.poster); state.frame.prepend(node); state.gated = true;
  } else {
    node = videoFor(slide); node.currentTime = 0; node.controls = !!node.dataset.playBlocked;
    node.classList.remove('reel-outgoing'); state.frame.prepend(node);
  }
  if (state !== active || token !== state.token) return;
  // The caption, chips and title change with the picture, not before it (REVIEW_V10 #1).
  present(state, shown);
  if (node && !reduced.matches) {
    node.classList.remove('reel-incoming'); void node.offsetWidth; node.classList.add('reel-incoming');
  }
  for (const old of previous) if (old !== node) {
    old.classList.add('reel-outgoing');
    setTimeout(() => { if (old.classList.contains('reel-outgoing')) old.remove(); }, reduced.matches ? 0 : 360);
  }
  state.ready = true; prefetch(state);
  document.dispatchEvent(new CustomEvent('reel:slide', { detail: { section: state.section.root.id, slug: state.item.slug, index, kind: slide.kind, duration: duration(slide), at: performance.now() } }));
}
function activate(section, index) {
  if (heroOwnsViewer) document.dispatchEvent(new Event('reel:viewer-request'));
  const item = section.items[index];
  if (active?.item === item && active.phone === phone.matches) return;
  reset(active); section.selected = index;
  for (const s of sections) for (const i of s.items) {
    const selected = s === section && i === item;
    i.card.classList.toggle('is-active', selected);
    if (selected) i.card.querySelector('.reel-select').setAttribute('aria-current', 'true');
    else i.card.querySelector('.reel-select').removeAttribute('aria-current');
    i.card.querySelector('.reel-preview-button').setAttribute('aria-pressed', String(selected));
  }
  const frame = phone.matches ? item.frame : section.stage;
  active = { section, item, frame, index: 0, token: 0, elapsed: 0, ready: false, phone: phone.matches };
  frame.dataset.slug = item.slug;
  viewer?.retain(retainModels(active));
  const resting = phone.matches && !!item.completed, start = resting ? firstPhoto(item) : 0;
  // Publish the new item's position now: the frame loop only runs while the stage is observed
  // near the viewport, so the next tick can be late or, on phones, never come.
  item.card.dataset.elapsed = String(slides(item).slice(0, start).reduce((sum, s) => sum + duration(s), 0));
  show(active, start, { resting });
}
function visibleArea(node) {
  const r = node.getBoundingClientRect();
  return Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top));
}
function visibility() {
  if (disposed || document.hidden || phone.matches || heroOwnsViewer) return;
  let best, area = 0;
  for (const section of sections) {
    if (!nearbyStages.has(section.desktop)) continue;
    const visible = visibleArea(section.stage);
    if (visible > area) { area = visible; best = { section, index: section.selected }; }
  }
  if (best && area > 40) activate(best.section, best.index);
  else if (active) { reset(active); active = null; }
}
function layout() {
  reset(active); active = null;
  for (const section of sections) {
    section.desktop.hidden = phone.matches;
    for (const item of section.items) {
      item.frame.innerHTML = item.initial;
    }
    if (!phone.matches) {
      const item = section.items[section.selected], slide = item.slides[0];
      section.stage.replaceChildren(image(slide, slide.poster || slide.source));
      const state = { section, item, index: 0, frame: section.stage };
      caption(state, slide); details(section, item); controls(state);
    }
  }
  schedule();
  if (!heroOwnsViewer) viewer?.resize();
}
for (const section of sections) {
  section.root.addEventListener('focusin', event => {
    if (!section.root.contains(event.relatedTarget)) stop(section);
  });
  for (const [index, item] of section.items.entries()) {
    const old = item.card.querySelector('.reel-preview'), wrapper = make('div', 'reel-preview');
    const preview = make('button', 'reel-preview-button');
    preview.type = 'button'; preview.setAttribute('aria-label', 'Preview ' + item.title);
    wrapper.append(...old.childNodes, preview); old.replaceWith(wrapper);
    const anchor = item.card.querySelector('.reel-select');
    const choose = () => {
      if (phone.matches) return;
      clearTimeout(hoverTimer); hoverTimer = setTimeout(() => activate(section, index), 140);
    };
    for (const target of [anchor, preview]) {
      target.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse' && !phone.matches) choose(); });
      target.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
      target.addEventListener('focus', () => { stop(section); if (!phone.matches) activate(section, index); });
    }
    preview.addEventListener('click', () => {
      stop(section); activate(section, index); reveal(active);
      // Explicit preview on a phone reveals the full photo without autoplay.
      item.unlocked = true; if (phone.matches && active.frame.dataset.kind === 'photo') show(active, active.index);
    });
  }
}
for (const frame of document.querySelectorAll('.showreel .reel-frame')) {
  let down;
  frame.addEventListener('pointerdown', event => {
    down = [event.clientX, event.clientY];
    if (event.target.closest('canvas,video') && active) {
      if (event.target.tagName === 'VIDEO') event.target.dataset.manual = 'true';
      stop(active.section);
    }
  });
  frame.addEventListener('click', event => {
    if (event.target.closest('canvas,video') || (down && Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 6)) { event.preventDefault(); event.stopPropagation(); }
  });
}
document.addEventListener('reel:model-interact', () => { if (active) stop(active.section); });
document.addEventListener('reel:webgl-lost', () => { noWebGL = true; if (active) show(active, firstPhoto(active.item)); });
document.addEventListener('swerve:viewer', event => {
  heroOwnsViewer = event.detail;
  if (heroOwnsViewer) {
    clearTimeout(hoverTimer);
    reset(active);
    active = null;
    schedule();
  } else queueMicrotask(schedule);
});
const stageObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (entry.isIntersecting) nearbyStages.add(entry.target);
    else nearbyStages.delete(entry.target);
  }
  schedule();
}, { rootMargin: '200px' });
for (const section of sections) stageObserver.observe(section.desktop);

function schedule() {
  if (phone.matches || document.hidden || disposed || heroOwnsViewer || !nearbyStages.size) {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    frameRequest = null;
    if (active) {
      active.item.card.dataset.running = 'false';
      for (const video of videos.values()) video.pause();
    }
    return;
  }
  visibility();
  if (frameRequest === null) {
    last = performance.now();
    frameRequest = requestAnimationFrame(tick);
  }
}
document.addEventListener('visibilitychange', schedule);
window.addEventListener('scroll', visibility, { passive: true });
window.addEventListener('resize', () => {
  if (!heroOwnsViewer) viewer?.resize();
  visibility();
});
phone.addEventListener('change', layout);
reduced.addEventListener('change', () => {
  if (reduced.matches) for (const section of sections) stop(section);
  if (active) show(active, firstPhoto(active.item));
});
function tick(now) {
  // A slow frame counts as up to 0.25 s, so slides keep their length on slow devices (#2f).
  const dt = Math.min((now - last) / 1000, .25); last = now;
  if (active) {
    const list = slides(active.item), slide = list[active.index];
    const enoughVisible = visibleArea(active.frame) >= Math.min(innerHeight, active.frame.clientHeight) * .55;
    const playing = allowed(active.item) && !held(active) && !document.hidden && enoughVisible && !viewer?.isDragging();
    active.item.card.dataset.running = String(playing);
    const video = active.frame.querySelector('video:not(.reel-outgoing)');
    if (active.ready && playing) active.elapsed = slide.kind === 'clip' ? video?.currentTime || 0 : active.elapsed + dt;
    if (slide.kind === 'model') viewer?.tick(dt, playing && !reduced.matches);
    if (video) {
      if (playing && !video.ended) playVideo(video);
      if ((!playing && !video.dataset.manual) || document.hidden || !enoughVisible) video.pause();
    }
    const progress = Math.min(1, active.elapsed / duration(slide));
    scope(active).querySelector('.reel-segment[aria-pressed=true] .reel-progress')?.style.setProperty('--progress', progress);
    const total = list.reduce((sum, s) => sum + duration(s), 0);
    const elapsed = list.slice(0, active.index).reduce((sum, s) => sum + duration(s), 0) + Math.min(duration(slide), active.elapsed);
    active.item.card.style.setProperty('--item-progress', active.resting ? 1 : elapsed / total);
    active.item.card.dataset.elapsed = String(elapsed);
    const wipe = active.frame.querySelector('.reel-wipe');
    if (wipe && playing) wipe.style.clipPath = `inset(0 ${100 - progress * 100}% 0 0)`;
    if ((active.elapsed >= duration(slide) || (slide.kind === 'clip' && video?.ended)) && playing) {
      if (active.index + 1 < list.length) show(active, active.index + 1);
      else if (phone.matches) {
        active.item.completed = true; show(active, firstPhoto(active.item), { resting: true });
      } else if (active.section.items.length === 1) show(active, 0);
      else activate(active.section, (active.section.selected + 1) % active.section.items.length);
    }
  }
  frameRequest = requestAnimationFrame(tick);
}
layout();
window.addEventListener('pagehide', () => {
  disposed = true; stageObserver.disconnect(); schedule(); clearTimeout(hoverTimer); viewer?.dispose();
  for (const video of videos.values()) { video.pause(); video.removeAttribute('src'); video.load(); }
});
window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
