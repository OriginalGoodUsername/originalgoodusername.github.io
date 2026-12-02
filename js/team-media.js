// Native controls remain usable by keyboard and by a single tap.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const compares = new Map();
for (const compare of document.querySelectorAll('[data-qset-compare]')) {
  const range = compare.querySelector('input[type="range"]');
  const update = () => {
    // The value is the divider's position: the original aluminium chassis (base image) shows to
    // its left and ArmChassisV4 (revealed image) to its right, so 100 is all aluminium.
    const position = Number(range.value);
    compare.style.setProperty('--position', `${position}%`);
    range.setAttribute('aria-valuetext', position === 100 ? 'Aluminium chassis, 2.1 kg' :
      position === 0 ? 'Carbon fibre chassis, 1.6 kg' : `${100 - position}% carbon fibre visible`);
    for (const button of compare.querySelectorAll('[data-compare-value]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.compareValue) === position));
    }
  };
  // v10 (T-172): the homepage slider sweeps aluminium to carbon fibre when it comes into view,
  // like the v7 reel wipe. Any touch, key or button stops it for good; reduced motion skips it.
  const state = { touched: false, frame: null };
  const stopSweep = () => {
    if (state.frame) {
      cancelAnimationFrame(state.frame);
      // Interrupted, not touched (the team was hidden or scrolled away): rest at the split.
      if (!state.touched) { range.value = '50'; update(); }
    }
    state.frame = null; delete compare.dataset.sweeping;
  };
  const touch = () => { state.touched = true; stopSweep(); };
  for (const type of ['pointerdown', 'keydown', 'touchstart']) compare.addEventListener(type, touch, { passive: true });
  range.addEventListener('input', () => { if (!compare.dataset.sweeping) touch(); update(); });
  for (const button of compare.querySelectorAll('[data-compare-value]')) {
    button.addEventListener('click', () => { touch(); range.value = button.dataset.compareValue; update(); });
  }
  const sweep = () => {
    if (state.touched || state.frame || reducedMotion.matches || !compare.hasAttribute('data-sweep')) return;
    // 100 shows the aluminium chassis, 0 the carbon fibre one; it rests at the 50% split.
    const keys = [[0, 50], [450, 100], [2250, 0], [2850, 0], [3500, 50]];
    const ease = x => x < .5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
    const start = performance.now();
    compare.dataset.sweeping = 'true';
    const step = now => {
      const t = Math.max(0, now - start);
      const next = keys.findIndex(([at]) => at > t);
      if (next === -1) { range.value = '50'; update(); stopSweep(); compare.dataset.swept = 'true'; return; }
      const [t0, v0] = keys[next - 1], [t1, v1] = keys[next];
      range.value = String(Math.round(v0 + (v1 - v0) * ease((t - t0) / (t1 - t0))));
      update();
      state.frame = requestAnimationFrame(step);
    };
    state.frame = requestAnimationFrame(step);
  };
  compares.set(compare, { sweep, stopSweep });
  update();
}
// A sweep starts only when most of the stage is on screen and visible (not a hidden team).
const sweepObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const control = compares.get(entry.target);
    if (!control) continue;
    if (entry.intersectionRatio >= .6 && entry.target.offsetParent !== null) control.sweep();
    else control.stopSweep();
  }
}, { threshold: [0, .6] });
for (const compare of compares.keys()) if (compare.hasAttribute('data-sweep')) sweepObserver.observe(compare);

// v10 homepage Design Teams: hover or focus a team row to show it on the stage (desktop).
// Clicking a row opens the team page. No automatic cycling between teams.
const teams = document.querySelector('[data-teams]');
if (teams) {
  const wide = matchMedia('(min-width: 960px)');
  const items = [...teams.querySelectorAll('[data-team-item]')];
  let hoverTimer;
  const select = item => {
    for (const other of items) {
      const active = other === item;
      other.classList.toggle('is-active', active);
      const row = other.querySelector('[data-team-row]');
      if (active && wide.matches) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
    }
    for (const [compare, control] of compares) {
      if (!teams.contains(compare)) continue;
      if (item.contains(compare)) {
        // Re-observe so a freshly shown slider sweeps if it is on screen.
        sweepObserver.unobserve(compare); sweepObserver.observe(compare);
      } else control.stopSweep();
    }
  };
  for (const item of items) {
    const row = item.querySelector('[data-team-row]');
    row.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'mouse' || !wide.matches) return;
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => select(item), 120);
    });
    row.addEventListener('pointerleave', () => clearTimeout(hoverTimer));
    row.addEventListener('focus', () => { if (wide.matches) select(item); });
  }
  const sync = () => {
    const current = items.find(item => item.classList.contains('is-active')) || items[0];
    select(current);
  };
  wide.addEventListener('change', sync);
  sync();
}

for (const gears of document.querySelectorAll('[data-gear-toggle]')) {
  const caption = gears.querySelector('[data-gear-caption]');
  for (const button of gears.querySelectorAll('[data-gear-choice]')) {
    button.addEventListener('click', () => {
      const revision = button.dataset.gearChoice;
      gears.dataset.gear = revision;
      for (const choice of gears.querySelectorAll('[data-gear-choice]')) {
        choice.setAttribute('aria-pressed', String(choice === button));
      }
      for (const image of gears.querySelectorAll('[data-gear-image]')) {
        image.setAttribute('aria-hidden', String(image.dataset.gearImage !== revision));
      }
      caption.textContent = caption.dataset[revision === 'old' ? 'captionOld' : 'captionNew'];
    });
  }
}

for (const spin of document.querySelectorAll('[data-spin]')) {
  const stage = spin.querySelector('[data-spin-stage]');
  const displayed = spin.querySelector('[data-spin-image]');
  const start = spin.querySelector('[data-spin-start]');
  const angle = spin.querySelector('[data-spin-angle]');
  const count = Number(spin.dataset.spinCount);
  const coarsePointer = matchMedia('(hover: none), (pointer: coarse)');
  const frames = new Map([[0, displayed]]);
  let loading;
  let current = 0;
  let requested = 0;
  let pointer = null;
  const url = index => `${spin.dataset.spinPrefix}${String(index).padStart(2, '0')}.webp`;
  const normalize = index => (index % count + count) % count;
  const circularDistance = (a, b) => Math.min(normalize(a - b), normalize(b - a));
  const show = index => {
    requested = normalize(index);
    // Coarse frames provide useful rotation while the remaining frames load.
    current = [...frames.keys()].reduce((best, frame) =>
      circularDistance(frame, requested) < circularDistance(best, requested) ? frame : best, current);
    displayed.src = url(current);
    spin.dataset.frame = String(current);
    angle.value = `${Math.round(current * 360 / count)}°`;
    angle.textContent = angle.value;
  };
  const loadFrame = index => new Promise(resolve => {
    if (frames.has(index)) { resolve(); return; }
    const image = new Image();
    image.onload = async () => {
      try { await image.decode(); } catch { /* The decoded image is already usable. */ }
      frames.set(index, image);
      spin.dataset.loadedFrames = String(frames.size);
      show(requested);
      resolve();
    };
    image.onerror = () => resolve();
    image.src = url(index);
  });
  const begin = () => {
    if (loading) return loading;
    spin.dataset.loadState = 'loading';
    const startHadFocus = document.activeElement === start;
    start.hidden = true;
    loading = (async () => {
      const coarse = Array.from({length: count}, (_, index) => index).filter(index => index % 4 === 0);
      await Promise.all(coarse.map(loadFrame));
      spin.dataset.loadState = 'coarse';
      // The coarse pass completes before any intermediate frame is requested.
      for (let offset = 1; offset < 4; offset += 1) {
        await Promise.all(Array.from({length: count}, (_, index) => index)
          .filter(index => index % 4 === offset).map(loadFrame));
      }
      spin.dataset.loadState = frames.size === count ? 'ready' : 'partial';
    })();
    if (startHadFocus) stage.focus({preventScroll: true});
    return loading;
  };
  spin.addEventListener('pointerenter', event => {
    if (!coarsePointer.matches && event.pointerType !== 'touch') begin();
  });
  spin.addEventListener('focusin', () => { if (!coarsePointer.matches) begin(); });
  start.addEventListener('click', () => { begin(); stage.focus({preventScroll: true}); });
  stage.addEventListener('keydown', event => {
    const step = {ArrowLeft: -1, ArrowRight: 1, Home: -requested, End: count - requested - 1}[event.key];
    if (step === undefined) return;
    event.preventDefault();
    begin();
    show(requested + step);
  });
  for (const button of spin.querySelectorAll('[data-spin-step]')) {
    button.addEventListener('click', () => {
      begin();
      show(requested + Number(button.dataset.spinStep));
    });
  }
  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    begin();
    pointer = {id: event.pointerId, x: event.clientX, frame: requested};
    stage.setPointerCapture(event.pointerId);
    stage.classList.add('is-dragging');
    if (event.pointerType !== 'touch') stage.focus({preventScroll: true});
  });
  stage.addEventListener('pointermove', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    show(pointer.frame + Math.round((event.clientX - pointer.x) / 8));
  });
  const release = event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    pointer = null;
    stage.classList.remove('is-dragging');
    if (stage.hasPointerCapture(event.pointerId)) stage.releasePointerCapture(event.pointerId);
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('lostpointercapture', release);
  // There is no animation loop or automatic rotation, including under reduced motion.
}
