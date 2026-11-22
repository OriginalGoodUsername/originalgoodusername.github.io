// Native controls remain usable by keyboard and by a single tap.
for (const compare of document.querySelectorAll('[data-qset-compare]')) {
  const range = compare.querySelector('input[type="range"]');
  const update = () => {
    const position = Number(range.value);
    compare.style.setProperty('--position', `${position}%`);
    range.setAttribute('aria-valuetext', position === 0 ? 'Aluminium chassis, 2.1 kg' :
      position === 100 ? 'Carbon fibre chassis, 1.6 kg' : `${position}% carbon fibre visible`);
    for (const button of compare.querySelectorAll('[data-compare-value]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.compareValue) === position));
    }
  };
  range.addEventListener('input', update);
  for (const button of compare.querySelectorAll('[data-compare-value]')) {
    button.addEventListener('click', () => { range.value = button.dataset.compareValue; update(); });
  }
  update();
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
