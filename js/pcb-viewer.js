import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function createPCBViewer(stage, root) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .85;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  stage.append(renderer.domElement);
  root.dataset.webglContexts = '1';
  root.dataset.renderCount = '0';
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x272e3b);
  scene.add(new THREE.HemisphereLight(0xe4edf2, 0x9b9e95, 1.3));
  const sun = new THREE.DirectionalLight(0xfff7e8, 2.5);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -.0001; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, .04);
  scene.environment = environment.texture; scene.environmentIntensity = .45;
  room.dispose(); pmrem.dispose();
  const gridCanvas = document.createElement('canvas');
  gridCanvas.width = gridCanvas.height = 512;
  const context = gridCanvas.getContext('2d');
  context.fillStyle = '#33383e'; context.fillRect(0, 0, 512, 512);
  for (let index = 0; index <= 16; index++) {
    context.strokeStyle = index % 4 ? '#3c4248' : '#464d54';
    context.lineWidth = index % 4 ? 1 : 1.5;
    context.beginPath(); context.moveTo(index * 32, 0); context.lineTo(index * 32, 512);
    context.moveTo(0, index * 32); context.lineTo(512, index * 32); context.stroke();
  }
  const grid = new THREE.CanvasTexture(gridCanvas);
  grid.colorSpace = THREE.SRGBColorSpace;
  grid.wrapS = grid.wrapT = THREE.RepeatWrapping; grid.repeat.set(50, 50);
  const camera = new THREE.PerspectiveCamera(35, 1, .001, 10);
  const controls = new OrbitControls(camera, renderer.domElement);
  // Changes draw one frame. No idle loop, damping or auto-rotation is needed.
  controls.enableDamping = false; controls.enablePan = false; controls.enableZoom = false;
  controls.minPolarAngle = .02; controls.maxPolarAngle = Math.PI - .02;
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  renderer.domElement.style.touchAction = 'pan-y';
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const cache = new Map();
  let model, floor, current, defaultPosition, defaultTarget, visible = true;
  let request = 0, generation = 0, disposed = false, lost = false;

  function draw() {
    request = 0;
    if (!visible || disposed || lost || !model) return;
    if (floor) floor.visible = camera.position.y >= controls.target.y;
    renderer.render(scene, camera);
    root.dataset.renderCount = String(Number(root.dataset.renderCount) + 1);
    stage.dataset.cameraPosition = JSON.stringify(camera.position.toArray());
    stage.dataset.azimuth = String(controls.getAzimuthalAngle());
    stage.dataset.polar = String(controls.getPolarAngle());
  }
  function invalidate() { if (!request && visible && !disposed && !lost) request = requestAnimationFrame(draw); }
  function resize() {
    if (disposed || lost) return;
    const rect = stage.getBoundingClientRect();
    renderer.setSize(rect.width, rect.height, false);
    camera.aspect = rect.width / Math.max(1, rect.height); camera.updateProjectionMatrix();
    invalidate();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  controls.addEventListener('change', invalidate);
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    if (disposed) return;
    lost = true;
    cancelAnimationFrame(request); request = 0;
    renderer.domElement.hidden = true;
    stage.dispatchEvent(new CustomEvent('pcb:contextlost'));
  });

  async function show(board) {
    const token = ++generation;
    if (!cache.has(board.source)) cache.set(board.source, loader.loadAsync(board.source));
    const gltf = await cache.get(board.source);
    if (token !== generation || disposed || lost) return false;
    if (model) scene.remove(model);
    model = gltf.scene; current = board;
    model.traverse(node => { if (node.isMesh) node.castShadow = node.receiveShadow = true; });
    scene.add(model);
    const box = new THREE.Box3().setFromObject(model);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const config = board.camera;
    const target = new THREE.Vector3(...(config.target_m || sphere.center.toArray()));
    const azimuth = THREE.MathUtils.degToRad(config.azimuth_deg || 12);
    const elevation = THREE.MathUtils.degToRad(config.elevation_deg || 65);
    const rect = stage.getBoundingClientRect();
    camera.fov = config.fov_deg || 35; camera.aspect = rect.width / rect.height;
    // Manifest framing is for a landscape stage. Widen the distance when the
    // page gives us a narrower viewport so the entire board still fits.
    const verticalHalfAngle = THREE.MathUtils.degToRad(camera.fov / 2);
    const horizontalHalfAngle = Math.atan(Math.tan(verticalHalfAngle) * camera.aspect);
    const distance = Math.max(config.distance_m, sphere.radius / Math.sin(Math.min(verticalHalfAngle, horizontalHalfAngle)) * 1.1);
    camera.near = config.near_m; camera.far = config.far_m;
    camera.position.copy(target).add(new THREE.Vector3(
      Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)
    ).multiplyScalar(distance));
    camera.updateProjectionMatrix();
    controls.target.copy(target); controls.update();
    defaultPosition = camera.position.clone(); defaultTarget = target.clone();
    if (floor) { scene.remove(floor); floor.geometry.dispose(); floor.material.dispose(); }
    floor = new THREE.Mesh(new THREE.PlaneGeometry(distance * 80, distance * 80), new THREE.MeshLambertMaterial({ color: 0xffffff, map: grid }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = box.min.y - sphere.radius * .01;
    floor.receiveShadow = true; scene.add(floor);
    scene.fog = new THREE.Fog(0x272e3b, distance * 10, distance * 38);
    sun.position.copy(sphere.center).add(new THREE.Vector3(-3, 7, 4).multiplyScalar(distance));
    sun.target.position.copy(sphere.center);
    Object.assign(sun.shadow.camera, { left: -distance * 2, right: distance * 2, top: distance * 2, bottom: -distance * 2, near: distance / 10, far: distance * 30 });
    sun.shadow.camera.updateProjectionMatrix(); sun.shadow.normalBias = distance * .002;
    stage.dataset.modelSource = board.source;
    stage.dataset.modelBounds = JSON.stringify(box.getSize(new THREE.Vector3()).toArray());
    stage.dataset.modelReady = 'true';
    resize(); invalidate();
    return true;
  }
  function rotate(horizontal, vertical) {
    if (!model || disposed || lost) return;
    const offset = camera.position.clone().sub(controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.theta += horizontal * Math.PI / 12;
    spherical.phi = THREE.MathUtils.clamp(spherical.phi + vertical * Math.PI / 12, .02, Math.PI - .02);
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
    controls.update(); invalidate();
  }
  function view(direction) {
    if (!current || disposed || lost) return;
    if (direction === 'reset') {
      controls.target.copy(defaultTarget); camera.position.copy(defaultPosition);
    } else {
      const distance = defaultPosition.distanceTo(defaultTarget);
      camera.position.copy(controls.target).add(new THREE.Vector3(0, direction === 'bottom' ? -distance : distance, distance * .025));
    }
    controls.update(); invalidate();
  }
  function setVisible(value) {
    visible = value;
    root.dataset.rendering = String(value && !disposed && !lost);
    if (!value) { cancelAnimationFrame(request); request = 0; }
    else invalidate();
  }
  function dispose() {
    disposed = true; ++generation;
    cancelAnimationFrame(request); resizeObserver.disconnect(); controls.dispose();
    for (const item of cache.values()) item.then(gltf => gltf.scene.traverse(node => {
      node.geometry?.dispose();
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) material?.dispose();
    })).catch(() => {});
    cache.clear(); floor?.geometry.dispose(); floor?.material.dispose(); grid.dispose(); environment.dispose();
    renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    root.dataset.webglContexts = '0'; root.dataset.rendering = 'false';
  }
  return { show, rotate, view, setVisible, dispose };
}
