import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// One renderer, with only the active item and its adjacent model retained.
THREE.Cache.enabled = false;
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const models = new Map();
let renderer, scene, camera, controls, model, mixer, floor, grid, host, sun, environment;
let studioBackdrop, studioLights;
// Same palette, tone mapping and light colours as dronesim/src/world.js.
const world = { sky: 0x272e3b, ground: '#33383e', minor: '#3c4248', major: '#464d54' };
const framing = { height: .70, width: .92, elevationReductionDeg: 4 };
let generation = 0;
let unavailable = false;
let dragging = false;
let dirty = true, frames = 0, disposedModels = 0, kept = new Set();
export const isDragging = () => dragging;
export const stats = () => ({ frames, cached: [...models.keys()], disposedModels });
function release(gltf) {
  if (model === gltf.scene) {
    scene?.remove(model); mixer?.stopAllAction(); mixer?.uncacheRoot(model);
    model = null; mixer = null;
  }
  const geometries = new Set(), materials = new Set(), textures = new Set();
  gltf.scene.traverse(node => {
    if (node.geometry) geometries.add(node.geometry);
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) if (mat) materials.add(mat);
  });
  for (const mat of materials) for (const value of Object.values(mat)) if (value?.isTexture) textures.add(value);
  for (const resource of [...textures, ...materials, ...geometries]) resource.dispose();
  disposedModels++;
}
export function retain(slides) {
  kept = new Set(slides.filter(Boolean).map(slide => slide.source));
  for (const [source, promise] of models) if (!kept.has(source)) {
    models.delete(source); promise.then(release).catch(() => {});
  }
}
export function preload(slide) {
  if (unavailable) return Promise.reject(new Error('WebGL unavailable'));
  if (!kept.has(slide.source)) return Promise.reject(new Error('Model no longer selected'));
  if (!models.has(slide.source)) models.set(slide.source, loadModel(slide));
  return models.get(slide.source);
}

async function loadModel(slide) {
  if (slide.draco && !loader.dracoLoader) {
    if (typeof WebAssembly !== 'object') throw new Error('WebAssembly unavailable');
    const { DRACOLoader } = await import('three/addons/loaders/DRACOLoader.js');
    loader.setDRACOLoader(new DRACOLoader().setDecoderPath('/vendor/three/examples/jsm/libs/draco/gltf/').setWorkerLimit(1));
  }
  return loader.loadAsync(slide.source);
}

function setup() {
  if (renderer) return;
  try { renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false }); }
  catch (error) { unavailable = true; throw error; }
  renderer.domElement.className = 'reel-canvas';
  renderer.domElement.setAttribute('aria-label', '3D model. Drag horizontally to spin.');
  renderer.domElement.style.touchAction = 'pan-y';
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .85;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(world.sky);
  scene.add(new THREE.HemisphereLight(0xe4edf2, 0x9b9e95, 1.3));
  sun = new THREE.DirectionalLight(0xfff7e8, 2.5);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -.0001; sun.shadow.radius = 3;
  scene.add(sun, sun.target);
  const backdrop = document.createElement('canvas');
  backdrop.width = 2; backdrop.height = 256;
  const paint = backdrop.getContext('2d');
  const sweep = paint.createLinearGradient(0, 0, 0, 256);
  sweep.addColorStop(0, '#111518');
  sweep.addColorStop(.52, '#252a30');
  sweep.addColorStop(1, '#41464d');
  paint.fillStyle = sweep;
  paint.fillRect(0, 0, 2, 256);
  studioBackdrop = new THREE.CanvasTexture(backdrop);
  studioBackdrop.colorSpace = THREE.SRGBColorSpace;
  studioLights = new THREE.Group();
  // Blender coordinates mapped to Three.js Y-up. The key is the shadow-casting sun.
  for (const [color, energy, x, y, z] of [
    [0xc4deff, 1.0, .37, .19, .18], [0xfffaf2, 2.1, .10, .37, -.35],
  ]) {
    const lamp = new THREE.DirectionalLight(color, energy);
    lamp.position.set(x, y, z);
    studioLights.add(lamp, lamp.target);
  }
  scene.add(studioLights);
  const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
  environment = pmrem.fromScene(room, .04);
  scene.environment = environment.texture; scene.environmentIntensity = .45;
  room.dispose(); pmrem.dispose();
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = world.ground; ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i <= 16; i++) {
    ctx.strokeStyle = i % 4 ? world.minor : world.major; ctx.lineWidth = i % 4 ? 1 : 1.5;
    ctx.beginPath(); ctx.moveTo(i * 32, 0); ctx.lineTo(i * 32, 512);
    ctx.moveTo(0, i * 32); ctx.lineTo(512, i * 32); ctx.stroke();
  }
  grid = new THREE.CanvasTexture(canvas); grid.colorSpace = THREE.SRGBColorSpace;
  grid.wrapS = grid.wrapT = THREE.RepeatWrapping; grid.repeat.set(50, 50);
  camera = new THREE.PerspectiveCamera();
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.autoRotateSpeed = .65;
  controls.minPolarAngle = .08;
  controls.maxPolarAngle = Math.PI * .49;
  // Keep vertical touch gestures available for normal page scrolling.
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
  renderer.domElement.style.touchAction = 'pan-y';
  controls.addEventListener('start', () => { dragging = true; });
  controls.addEventListener('end', () => { dragging = false; });
  controls.addEventListener('start', () => document.dispatchEvent(new CustomEvent('reel:model-interact')));
  controls.addEventListener('change', () => { dirty = true; });
  renderer.domElement.addEventListener('webglcontextlost', event => {
    event.preventDefault(); unavailable = true;
    document.dispatchEvent(new CustomEvent('reel:webgl-lost'));
  });
  document.documentElement.dataset.reelContexts = '1';
}

function fitModel(config, sphere, frame, fitHeight = framing.height, useBounds = false) {
  const target = new THREE.Vector3(...(config.target_m || sphere.center.toArray()));
  const azimuth = THREE.MathUtils.degToRad(config.azimuth_deg ?? 35);
  const elevationDeg = Math.max(5, (config.elevation_deg ?? 30) - framing.elevationReductionDeg);
  const elevation = THREE.MathUtils.degToRad(elevationDeg);
  const direction = new THREE.Vector3(Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth));
  const points = [], point = new THREE.Vector3();
  model.updateMatrixWorld(true);
  model.traverse(node => {
    const positions = node.geometry?.attributes.position;
    if (!positions) return;
    node.castShadow = node.receiveShadow = true;
    if (useBounds) {
      if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
      const { min, max } = node.geometry.boundingBox;
      for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
        points.push(new THREE.Vector3(x, y, z).applyMatrix4(node.matrixWorld));
      }
    } else {
      for (let i = 0; i < positions.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld));
    }
  });
  const rect = frame.getBoundingClientRect();
  camera.fov = config.fov_deg || 40; camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  function measure(distance) {
    camera.position.copy(target).addScaledVector(direction, distance);
    camera.lookAt(target); camera.updateMatrixWorld(true);
    const bounds = { left: Infinity, right: -Infinity, bottom: Infinity, top: -Infinity };
    for (const vertex of points) {
      point.copy(vertex).project(camera);
      bounds.left = Math.min(bounds.left, point.x); bounds.right = Math.max(bounds.right, point.x);
      bounds.bottom = Math.min(bounds.bottom, point.y); bounds.top = Math.max(bounds.top, point.y);
    }
    return { ...bounds, height: (bounds.top - bounds.bottom) / 2, width: (bounds.right - bounds.left) / 2 };
  }
  // Start at the handoff camera, then fit the actual projected vertices. Keep
  // the azimuth and FOV, lower elevation slightly and never crop a wide model.
  let low = sphere.radius * 1.05, high = config.distance_m || sphere.radius * 3.5;
  while (measure(high).height > fitHeight || measure(high).width > framing.width) high *= 1.5;
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2, bounds = measure(middle);
    if (bounds.height > fitHeight || bounds.width > framing.width) low = middle;
    else high = middle;
  }
  const bounds = measure(high);
  camera.near = config.near_m || high / 100; camera.far = config.far_m || high * 100;
  controls.target.copy(target); controls.minDistance = high * .75; controls.maxDistance = high * 1.8;
  controls.update();
  controls.saveState();
  frame.dataset.modelFraming = JSON.stringify({ ...bounds, distance_m: high, elevation_deg: elevationDeg,
    source_elevation_deg: config.elevation_deg ?? 30, target_height: fitHeight, ground: world.ground, exposure: renderer.toneMappingExposure });
  return high;
}

// `fitHeight` lets a project page hero fill more of its 4:3 stage than the homepage reel, whose
// framing is tuned for its wide stage (REVIEW_V10 #16: the tall, narrow hand model looked small).
export async function show(slide, frame, { fitHeight } = {}) {
  const token = ++generation;
  setup();
  const gltf = await preload(slide);
  if (token !== generation) return false;
  // Drain any orbit velocity from the outgoing model before fitting this one.
  // A paused project reel can inherit the canvas from the rotating swerve hero.
  controls.autoRotate = false;
  controls.enableDamping = false;
  controls.update(0);
  controls.enableDamping = true;
  if (model) scene.remove(model);
  mixer?.stopAllAction();
  model = gltf.scene;
  scene.add(model);
  const box = new THREE.Box3().setFromObject(model);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const config = slide.camera || {};
  const distance = fitModel(config, sphere, frame, fitHeight ?? framing.height, slide.studio);
  if (floor) { scene.remove(floor); floor.geometry.dispose(); floor.material.dispose(); }
  const sky = slide.studio ? 0x182029 : world.sky;
  scene.background = slide.studio ? studioBackdrop : new THREE.Color(sky);
  studioLights.visible = Boolean(slide.studio);
  studioLights.position.copy(sphere.center);
  sun.color.setHex(slide.studio ? 0xffe8cc : 0xfff7e8);
  renderer.toneMapping = slide.studio ? THREE.AgXToneMapping : THREE.ACESFilmicToneMapping;
  floor = new THREE.Mesh(new THREE.PlaneGeometry(distance * 80, distance * 80),
    slide.studio ? new THREE.ShadowMaterial({ opacity: .42 }) : new THREE.MeshLambertMaterial({ color: 0xffffff, map: grid }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = box.min.y - sphere.radius * .01;
  floor.receiveShadow = true; scene.add(floor);
  // Low cameras can see the floor meet the sky. Fade the floor near the arm
  // while keeping the grid and shadow readable under its base.
  scene.fog = slide.soft_horizon || slide.studio
    ? new THREE.Fog(sky, distance * 1.8, distance * 5.5)
    : new THREE.Fog(world.sky, distance * 10, distance * 38);
  const keyDirection = slide.studio ? new THREE.Vector3(-2.8, 4.8, 3.7) : new THREE.Vector3(-3, 7, 4);
  sun.position.copy(sphere.center).add(keyDirection.multiplyScalar(distance));
  sun.target.position.copy(sphere.center);
  Object.assign(sun.shadow.camera, { left: -distance * 2, right: distance * 2, top: distance * 2, bottom: -distance * 2, near: distance / 10, far: distance * 30 });
  sun.shadow.camera.updateProjectionMatrix(); sun.shadow.normalBias = distance * .002;
  mixer = gltf.animations.length ? new THREE.AnimationMixer(model) : null;
  if (mixer) mixer.clipAction(gltf.animations[0]).setLoop(THREE.LoopRepeat).play();
  host = frame;
  frame.append(renderer.domElement);
  resize(); tick(0, false);
  frame.dataset.modelReady = 'true';
  return true;
}

export function resize() {
  if (!host || !renderer) return;
  const rect = host.getBoundingClientRect();
  renderer.setSize(rect.width, rect.height, false);
  camera.aspect = rect.width / rect.height;
  camera.updateProjectionMatrix();
  dirty = true;
}
export function tick(dt, animate) {
  if (!host || unavailable) return;
  controls.autoRotate = animate && !dragging;
  if (animate) mixer?.update(dt);
  controls.update(dt);
  if (animate || dirty) {
    renderer.render(scene, camera); frames++; dirty = false;
    host.dataset.renderFrames = String(frames);
  }
}
export function rotate(direction) {
  if (!host) return;
  controls.autoRotate = false;
  const offset = camera.position.clone().sub(controls.target);
  offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), direction * Math.PI / 12);
  camera.position.copy(controls.target).add(offset); controls.update(); dirty = true;
}
export function resetView() { controls?.reset(); dirty = true; }
export function snapshot() {
  if (!host || unavailable) return null;
  renderer.render(scene, camera); frames++;
  const image = document.createElement('img');
  image.width = renderer.domElement.width; image.height = renderer.domElement.height;
  image.alt = ''; image.setAttribute('aria-hidden', 'true');
  image.src = renderer.domElement.toDataURL('image/webp');
  return image;
}
export function hide() {
  ++generation;
  if (host) delete host.dataset.modelReady;
  renderer?.domElement.remove(); host = null; dragging = false;
}
export function dispose() {
  hide(); controls?.dispose();
  for (const promise of models.values()) promise.then(release).catch(() => {});
  models.clear();
  floor?.geometry.dispose(); floor?.material.dispose(); grid?.dispose(); environment?.dispose();
  renderer?.dispose(); renderer?.forceContextLoss();
}
