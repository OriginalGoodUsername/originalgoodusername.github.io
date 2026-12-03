const images = [...document.querySelectorAll('[data-gallery-image]')];
if (images.length) {
  let dialog, image, caption, count, opener, index = 0;
  function show(next) {
    index = (next + images.length) % images.length;
    const link = images[index];
    const original = link.querySelector('img') || link.querySelector('template').content.querySelector('img');
    image.src = link.href;
    image.alt = original.alt;
    image.width = original.width;
    image.height = original.height;
    caption.textContent = link.closest('figure').querySelector('figcaption')?.textContent ?? '';
    count.textContent = `${index + 1} of ${images.length}`;
  }
  function create() {
    dialog = document.createElement('dialog');
    dialog.className = 'gallery-dialog';
    dialog.setAttribute('aria-label', 'Image gallery');
    dialog.innerHTML = `<div class="gallery-toolbar"><output aria-live="polite"></output><button type="button" data-close autofocus>Close</button></div>
      <figure><img alt="" width="1" height="1"><figcaption></figcaption></figure>
      <div class="gallery-controls"><button type="button" data-previous>Previous image</button><button type="button" data-next>Next image</button></div>`;
    document.body.append(dialog);
    image = dialog.querySelector('img');
    caption = dialog.querySelector('figcaption');
    count = dialog.querySelector('output');
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    dialog.querySelector('[data-previous]').addEventListener('click', () => show(index - 1));
    dialog.querySelector('[data-next]').addEventListener('click', () => show(index + 1));
    dialog.querySelector('.gallery-controls').hidden = images.length === 1;
    dialog.addEventListener('keydown', event => {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        show(index + (event.key === 'ArrowRight' ? 1 : -1));
      }
    });
    dialog.addEventListener('close', () => {
      document.body.classList.remove('gallery-open');
      opener?.focus({ preventScroll: true });
    });
    dialog.addEventListener('click', event => {
      const box = dialog.getBoundingClientRect();
      if (event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom)) dialog.close();
    });
    let start;
    image.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch') return;
      start = { x: event.clientX, y: event.clientY };
      image.setPointerCapture(event.pointerId);
    });
    image.addEventListener('pointerup', event => {
      if (!start) return;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) show(index + (dx < 0 ? 1 : -1));
      start = null;
    });
    image.addEventListener('pointercancel', () => { start = null; });
    window.addEventListener('pagehide', () => dialog.close());
  }
  for (const [number, link] of images.entries()) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      if (!dialog) create();
      show(number);
      dialog.showModal();
      document.body.classList.add('gallery-open');
    });
  }
}
