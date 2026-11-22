// Only this small controller loads with the page. Three.js waits for intent.
const root = document.querySelector('[data-pcb-viewer]');
if (root) {
  const boards = JSON.parse(root.dataset.pcbConfig);
  const stage = root.querySelector('.pcb-stage');
  const poster = root.querySelector('.pcb-poster');
  const status = root.querySelector('.pcb-status');
  const start = root.querySelector('[data-pcb-start]');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  let board = boards[0], viewer, promise, visible = false, token = 0, failed = false;

  function setPoster() {
    poster.src = board.poster;
    poster.alt = `CAD render of my ${board.label} PCB layout with its component footprints.`;
    stage.setAttribute('aria-label', `${board.label} board model. Drag to orbit or use the arrow keys.`);
    root.dataset.board = board.id;
    root.querySelectorAll('[data-pcb-board]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.pcbBoard === board.id)));
  }
  async function load() {
    if (failed) return;
    const request = ++token;
    status.textContent = 'Loading board…';
    root.setAttribute('aria-busy', 'true');
    try {
      promise ||= import('./pcb-viewer.js').then(module => module.createPCBViewer(stage, root));
      viewer = await promise;
      viewer.setVisible(visible && !document.hidden);
      const shown = await viewer.show(board);
      if (request !== token || !shown) return;
      root.dataset.ready = 'true';
      status.textContent = board.label + ' board loaded.';
      root.removeAttribute('aria-busy');
    } catch {
      if (request !== token) return;
      failed = true;
      root.dataset.ready = 'false';
      root.removeAttribute('aria-busy');
      viewer?.dispose();
      status.textContent = 'The 3D view is unavailable. The board render is shown.';
      start.hidden = true;
    }
  }
  root.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse' && fine.matches && !promise) load();
  });
  root.addEventListener('focusin', () => { if (fine.matches && !promise) load(); });
  start.addEventListener('click', load);
  root.querySelectorAll('[data-pcb-board]').forEach(button => button.addEventListener('click', () => {
    board = boards.find(item => item.id === button.dataset.pcbBoard);
    setPoster(); load();
  }));
  async function control(action) {
    if (!viewer) await load();
    if (viewer && !failed) action(viewer);
  }
  root.querySelectorAll('[data-pcb-turn]').forEach(button => button.addEventListener('click', () => control(v => v.rotate(Number(button.dataset.pcbTurn), 0))));
  root.querySelectorAll('[data-pcb-view]').forEach(button => button.addEventListener('click', () => control(v => v.view(button.dataset.pcbView))));
  stage.addEventListener('keydown', event => {
    const turns = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (turns[event.key]) { event.preventDefault(); control(v => v.rotate(...turns[event.key])); }
    else if (event.key === 'Home') { event.preventDefault(); control(v => v.view('reset')); }
  });
  stage.addEventListener('pcb:contextlost', () => {
    failed = true; root.dataset.ready = 'false'; start.hidden = true;
    root.removeAttribute('aria-busy');
    status.textContent = 'The 3D view is unavailable. The board render is shown.';
  });
  const observer = new IntersectionObserver(entries => {
    visible = entries[0].isIntersecting;
    viewer?.setVisible(visible && !document.hidden);
  }, { threshold: 0 });
  observer.observe(stage);
  document.addEventListener('visibilitychange', () => viewer?.setVisible(visible && !document.hidden));
  window.addEventListener('pagehide', event => {
    viewer?.setVisible(false);
    if (!event.persisted) { observer.disconnect(); viewer?.dispose(); }
  });
  window.addEventListener('pageshow', () => viewer?.setVisible(visible && !document.hidden));
}
