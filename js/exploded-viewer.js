import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export async function mount(frame, { signal } = {}) {
  const stage = frame.querySelector('.exploded-stage');
  const poster = frame.querySelector('.exploded-poster');
  const slider = frame.querySelector('input[type="range"]');
  const reset = frame.querySelector('.exploded-reset');
  const label = frame.querySelector('.exploded-label');
  const events = new AbortController();
  const scene = new THREE.Scene();
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .9;
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-label', '3D model. Drag sideways to orbit; use arrow keys when focused.');
  canvas.tabIndex = 0;
  const camera = new THREE.PerspectiveCamera(38, 1, .01, 20);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.minDistance = .7;
  controls.maxDistance = 3;
  canvas.style.touchAction = 'pan-y';
  const light = new THREE.DirectionalLight(0xfff5e7, 2);
  light.position.set(-.8, 1.5, .65);
  scene.add(light);
  const room = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, .04);
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = .7;
  let model;
  let disposed = false;
  let visible = true;
  let pending = 0;
  let frameCount = 0;
  const theme = 'dark';
  let resizeObserver;
  let amount = 0;
  const offsets = [];
  const partByNode = new Map();
  const picker = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const materials = new Set();
  const geometries = new Set();

  function dispose() {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(pending);
    events.abort();
    resizeObserver?.disconnect();
    controls.dispose();
    model?.traverse(node => {
      if (node.geometry) geometries.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) materials.add(material);
    });
    geometries.forEach(geometry => geometry.dispose());
    materials.forEach(material => material.dispose());
    environment.dispose();
    renderer.dispose();
    canvas.remove();
    poster.hidden = false;
    label.hidden = true;
  }
  function draw() {
    if (disposed || !visible || document.hidden || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (disposed || !visible || document.hidden) return;
      renderer.render(scene, camera);
      frameCount++;
    });
  }
  function getState() {
    model.updateMatrixWorld(true);
    return { ready: !disposed, amount, theme, frameCount, visible: visible && !document.hidden,
      positions: Object.fromEntries(offsets.map(({ node }) => [node.name, node.getWorldPosition(new THREE.Vector3()).toArray()])) };
  }
  function announce() {
    frame.dispatchEvent(new CustomEvent('exploded:state', { bubbles: true, detail: getState() }));
  }
  function resize() {
    const width = Math.max(1, stage.clientWidth), height = Math.max(1, stage.clientHeight);
    renderer.setSize(width, height);
    camera.aspect = width / height;
    // Preserve the complete exploded model at narrow phone aspect ratios.
    camera.fov = 2 * Math.atan(Math.tan(38 * Math.PI / 360) * Math.max(1, 1.5 / camera.aspect)) * 180 / Math.PI;
    camera.updateProjectionMatrix();
    draw();
  }
  function setBackground() {
    scene.background = new THREE.Color(getComputedStyle(stage).getPropertyValue('--surface').trim());
    scene.environmentIntensity = .9;
    draw();
  }
  function resetCamera() {
    camera.position.set(.8, .7, 1.1);
    controls.target.set(0, .13, 0);
    frameModel();
    controls.update();
    draw();
  }
  function frameModel() {
    const direction = camera.position.clone().sub(controls.target).normalize();
    controls.target.set(0, .055 + .145 * amount, 0);
    camera.position.copy(controls.target).addScaledVector(direction, 1.12 + .30 * amount);
    controls.update();
  }
  function selectAt(event) {
    const bounds = canvas.getBoundingClientRect();
    pointer.set((event.clientX - bounds.left) / bounds.width * 2 - 1, -(event.clientY - bounds.top) / bounds.height * 2 + 1);
    picker.setFromCamera(pointer, camera);
    const hit = picker.intersectObject(model, true)[0];
    let node = hit?.object;
    while (node && !partByNode.has(node)) node = node.parent;
    const part = partByNode.get(node);
    label.textContent = part?.label || '';
    label.hidden = !part;
    if (part) {
      // Keep a label beside the pointer while allowing the stage edge to contain it.
      const left = Math.max(12, Math.min(event.clientX - bounds.left + 12, bounds.width - label.offsetWidth - 12));
      const top = Math.max(12, Math.min(event.clientY - bounds.top + 12, bounds.height - label.offsetHeight - 12));
      label.style.left = `${left}px`;
      label.style.top = `${top}px`;
      label.style.bottom = 'auto';
    }
  }

  try {
    const [buffer, parts] = await Promise.all([
      fetch('/media/models/quadcopter.glb', { signal }).then(response => {
        if (!response.ok) throw new Error('Model unavailable');
        return response.arrayBuffer();
      }),
      fetch('/media/models/quadcopter.parts.json', { signal }).then(response => {
        if (!response.ok) throw new Error('Parts unavailable');
        return response.json();
      }),
    ]);
    model = (await new GLTFLoader().parseAsync(buffer, '/media/models/')).scene;
    if (signal?.aborted) throw new Error('Cancelled');
    scene.add(model);
    model.updateMatrixWorld(true);
    for (const part of parts.parts) {
      for (const name of part.nodes) {
        const node = model.getObjectByName(name);
        if (!node) throw new Error('Missing model part');
        partByNode.set(node, part);
        let delta;
        if (part.explode.mode === 'radial') {
          delta = node.getWorldPosition(new THREE.Vector3());
          delta.y = 0;
          if (delta.length()) delta.normalize().multiplyScalar(part.explode.distance_m);
        } else if (part.explode.mode === 'nodes') {
          delta = new THREE.Vector3(...part.explode.by_node_m[name]);
        } else {
          delta = new THREE.Vector3(...part.explode.by_m);
        }
        // Transform a world displacement before any ancestor moves. Propellers
        // inherit their motor offset as well as their own separation offset.
        const inverse = node.parent.matrixWorld.clone().invert();
        const localZero = new THREE.Vector3().applyMatrix4(inverse);
        delta.applyMatrix4(inverse).sub(localZero);
        offsets.push({ node, rest: node.position.clone(), delta });
      }
    }
    function explode() {
      amount = Number(slider.value) / 100;
      slider.setAttribute('aria-valuetext', amount === 0 ? 'Assembled' : amount === 1 ? 'Fully apart' : `${slider.value} percent apart`);
      for (const { node, rest, delta } of offsets) node.position.copy(rest).addScaledVector(delta, amount);
      frameModel();
      label.hidden = true;
      model.updateMatrixWorld(true);
      draw();
      announce();
    }
    const on = (target, type, handler) => target.addEventListener(type, handler, { signal: events.signal });
    on(slider, 'input', explode);
    on(reset, 'click', () => { slider.value = '0'; explode(); resetCamera(); });
    on(canvas, 'pointermove', event => { if (event.buttons === 0 && event.pointerType !== 'touch') selectAt(event); });
    let down;
    on(canvas, 'pointerdown', event => { down = { x: event.clientX, y: event.clientY }; });
    on(canvas, 'pointerup', event => {
      if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) < 8) selectAt(event);
      down = null;
    });
    // Touch emits pointerleave as soon as the finger lifts. A tapped label
    // stays readable until the next selection, Escape or slider movement.
    on(canvas, 'pointerleave', event => { if (event.pointerType !== 'touch') label.hidden = true; });
    on(canvas, 'pointercancel', () => { down = null; label.hidden = true; });
    on(canvas, 'keydown', event => {
      if (event.key === 'Escape') { label.hidden = true; return; }
      const directions = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, -.12], ArrowDown: [0, .12] };
      const delta = directions[event.key];
      if (!delta) return;
      event.preventDefault();
      const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      spherical.theta += delta[0];
      spherical.phi = Math.max(.05, Math.min(Math.PI - .05, spherical.phi + delta[1]));
      camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
      controls.update();
      draw();
    });
    on(canvas, 'webglcontextlost', event => {
      event.preventDefault();
      dispose();
      frame.dataset.state = 'error';
      slider.disabled = reset.disabled = true;
      frame.querySelector('.exploded-status').textContent = 'The 3D view stopped. The model image is still available.';
    });
    controls.addEventListener('change', draw);
    stage.append(canvas);
    poster.hidden = true;
    resetCamera();
    resize();
    setBackground();
    explode();
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    return { dispose, getState, setVisible(value) { visible = value; if (!visible || document.hidden) cancelAnimationFrame(pending), pending = 0; else draw(); } };
  } catch (error) {
    dispose();
    throw error;
  }
}
