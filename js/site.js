import { mountFlightSim } from '/dronesim/src/mount.js';

const stage = document.querySelector('#flight');
if (stage) {
  let mounted;
  let startButton;
  const projectFlight = stage.dataset.startMode === 'fly';
  stage.addEventListener('sim:modechange', event => {
    stage.dataset.mode = event.detail.mode;
    if (event.detail.mode === 'fly' && matchMedia('(max-width: 680px)').matches) {
      requestAnimationFrame(() => stage.scrollIntoView({ block: 'center', behavior: 'instant' }));
    }
  });
  const mount = () => {
    if (projectFlight) {
      stage.dataset.mode = 'poster';
      startButton = document.createElement('button');
      startButton.type = 'button';
      startButton.className = 'sim-load project-fly';
      startButton.textContent = 'Fly it';
      stage.append(startButton);
      startButton.addEventListener('click', () => {
        startButton.remove();
        mounted = mountFlightSim(stage, {
          heroMode: false,
          theme: 'dark',
          mode: 'showcase',
          modelUrl: '/media/models/quadcopter.glb',
          partsUrl: '/media/models/quadcopter.parts.json',
          reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
        });
        mounted.load(true);
      }, { once: true });
      return;
    }
    stage.dataset.mode = 'showcase';
    mounted = mountFlightSim(stage, {
      heroMode: true,
      theme: 'dark',
      modelUrl: '/media/models/quadcopter.glb',
      partsUrl: '/media/models/quadcopter.parts.json',
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    });
  };
  mount();
  window.addEventListener('pagehide', () => {
    mounted?.dispose();
    startButton?.remove();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) mount();
  });
}
