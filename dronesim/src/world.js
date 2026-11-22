import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createDrone, animateRotors, batchStatic } from './drone.js';
import { simToThreeVector, simToThreeQuaternion } from './math.js';
import { fitOrbitDistance } from './framing.js';
import config from '../config/world.json' with { type: 'json' };

const palettes = {

  dark: { sky: 0x272e3b, ground: '#33383e', minor: '#3c4248', major: '#464d54', pad: 0x24292f },
};
const v = values => new THREE.Vector3(...simToThreeVector(values));

function primitive(scene, geometry, color, position) {
  const materials = scene.userData.materials ??= new Map();
  if (!materials.has(color)) materials.set(color, new THREE.MeshLambertMaterial({ color }));
  const mesh = new THREE.Mesh(geometry, materials.get(color));
  mesh.position.copy(v(position));
  mesh.castShadow = mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function buildWorld(scene) {
  const flightDetails = new THREE.Group(); scene.add(flightDetails);
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const grid = new THREE.CanvasTexture(canvas);
  grid.wrapS = grid.wrapT = THREE.RepeatWrapping; grid.repeat.set(50, 50); grid.colorSpace = THREE.SRGBColorSpace;
  const ground = primitive(scene, new THREE.PlaneGeometry(200, 200), 0xffffff, [0, 0, -0.002]);
  ground.rotation.x = -Math.PI / 2; ground.material.map = grid; ground.castShadow = false;
  const pad = primitive(scene, new THREE.CylinderGeometry(0.56, 0.56, 0.006, 80), 0x60696a, [0, 0, 0]);
  pad.castShadow = false;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.47, 0.485, 80), new THREE.MeshBasicMaterial({ color: 0xcdd2d0 }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004; scene.add(ring);
  for (const [x, y, sx, sy] of [[-0.12, 0, 0.035, 0.32], [0.12, 0, 0.035, 0.32], [0, 0, 0.24, 0.035]]) {
    primitive(scene, new THREE.BoxGeometry(sy, 0.001, sx), 0xe4e6e2, [x, y, 0.004]);
  }
  const origin = new THREE.Vector3(0, 0.01, 0);
  for (const [direction, color] of [[[0, 0, -1], 0xb84943], [[-1, 0, 0], 0x4c8b5a], [[0, 1, 0], 0x4979aa]]) {
    flightDetails.add(new THREE.ArrowHelper(new THREE.Vector3(...direction), origin, direction[1] ? 0.42 : 0.84, color, 0.07, 0.035));
  }
  const obstacles = [];
  const addBox = (center, size, color) => {
    const mesh = primitive(flightDetails, new THREE.BoxGeometry(size[1], size[2], size[0]), color, center);
    obstacles.push({ kind: 'box', center, size }); return mesh;
  };
  addBox([4, 4.3, 0.55], [1.4, 1.1, 1.1], 0x929d9e);
  addBox([7, -4, 0.9], [1.2, 1.5, 1.8], 0xa5a999);
  addBox([-5, -4, 0.45], [1.3, 1.7, 0.9], 0xad9c90);
  for (const [x, y, r, h, color] of [[3, -3.1, 0.46, 1.5, 0x8fa3ae], [-3, 4, 0.6, 1.1, 0xa69c8b]]) {
    primitive(flightDetails, new THREE.CylinderGeometry(r, r, h, 40), color, [x, y, h / 2]);
    obstacles.push({ kind: 'cylinder', center: [x, y, h / 2], radius_m: r, height_m: h });
  }
  for (const [x, y, width, height] of [[1, -0.2, 1.2, 0.60], [5, 0, 2.1, 1.6], [9, 1, 2.4, 1.8], [-6, 2, 2.2, 1.7]]) {
    const thickness = 0.085, color = 0x77878a;
    for (const side of [-1, 1]) addBox([x, y + side * width / 2, height / 2], [thickness, thickness, height], color);
    addBox([x, y, height], [thickness, width + thickness, thickness], color);
    for (const side of [-1, 1]) addBox([x, y + side * width / 2, 0.035], [0.5, 0.27, 0.07], color);
  }
  function setTheme(theme) {
    const colors = palettes[theme];
    ctx.fillStyle = colors.ground; ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i <= 16; i++) {
      ctx.strokeStyle = i % 4 ? colors.minor : colors.major; ctx.lineWidth = i % 4 ? 1 : 1.5;
      ctx.beginPath(); ctx.moveTo(i * 32, 0); ctx.lineTo(i * 32, 512); ctx.moveTo(0, i * 32); ctx.lineTo(512, i * 32); ctx.stroke();
    }
    grid.needsUpdate = true; pad.material.color.set(colors.pad);
    scene.background.set(colors.sky); scene.fog.color.set(colors.sky);
  }
  return { obstacles, grid, flightDetails, pad, setTheme };
}

const corners = box => [0, 1].flatMap(x => [0, 1].flatMap(y => [0, 1].map(z =>
  new THREE.Vector3(x ? box.max.x : box.min.x, y ? box.max.y : box.min.y, z ? box.max.z : box.min.z))));

export async function createWorld(stage, settings = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.85;
  renderer.domElement.setAttribute('aria-label', 'F450 above a landing pad in a grey test world');
  renderer.domElement.className = 'sim-canvas';
  const scene = new THREE.Scene(); scene.background = new THREE.Color();
  scene.fog = new THREE.Fog(0, 10, 38);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.015, 220);
  const sun = new THREE.DirectionalLight(0xfff7e8, 2.5);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 30 });
  sun.shadow.bias = -0.0001; sun.shadow.normalBias = 0.012; sun.shadow.radius = 3;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xe4edf2, 0x9b9e95, 1.3));
  const room = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(room, 0.04); scene.environment = environment.texture;
  scene.environmentIntensity = 0.45; room.dispose(); pmrem.dispose();
  const { obstacles, grid, flightDetails, pad, setTheme } = buildWorld(scene);
  setTheme('dark');
  const padCorners = corners(new THREE.Box3().setFromObject(pad));
  batchStatic(flightDetails); batchStatic(scene, new Set([flightDetails]));
  let drone;
  try { drone = await createDrone(settings); }
  catch (error) { environment.dispose(); grid.dispose(); renderer.dispose(); throw error; }
  scene.add(drone.root);
  // Body box and swept props.
  const detached = drone.rotors.flatMap(r => [r.prop, r.blur]).map(node => [node, node.parent]);
  detached.forEach(([node, parent]) => parent.remove(node));
  const dronePoints = corners(new THREE.Box3().setFromObject(drone.root, true));
  detached.forEach(([node, parent]) => parent.add(node));
  for (const rotor of drone.rotors) {
    const center = rotor.node.getWorldPosition(new THREE.Vector3());
    const bounds = new THREE.Box3().setFromObject(rotor.prop, true), point = new THREE.Vector3();
    let radius = 0;
    rotor.prop.traverse(mesh => {
      const vertices = mesh.geometry?.attributes.position;
      for (let i = 0; i < (vertices?.count ?? 0); i++) {
        point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
        radius = Math.max(radius, Math.hypot(point.x - center.x, point.z - center.z));
      }
    });
    const n = config.hero_outline_segments;
    radius /= Math.cos(Math.PI / n);
    for (let i = 0; i < n; i++) for (const y of [bounds.min.y, bounds.max.y])
      dronePoints.push(new THREE.Vector3(center.x + radius * Math.cos(i * 2 * Math.PI / n), y,
        center.z + radius * Math.sin(i * 2 * Math.PI / n)));
  }
  const droneCenter = new THREE.Box3().setFromPoints(dronePoints).getCenter(new THREE.Vector3());
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableZoom = controls.enablePan = false;
  controls.enableDamping = false; controls.minPolarAngle = 0.25; controls.maxPolarAngle = Math.PI / 2 - 0.03;
  controls.target.set(0, 0.72, 0); camera.position.set(0.64, 2, 0.64); controls.update();
  stage.appendChild(renderer.domElement);
  let name = 'orbit', changed = true, dragging = false;
  let lastMode = 'showcase', reduced = Boolean(settings.reducedMotion);
  const target = controls.target.clone(), chase = new THREE.Vector3(), look = new THREE.Vector3();
  let heroAngle = Math.PI / 4;
  const heroDirection = new THREE.Vector3();
  const abort = new AbortController();
  renderer.domElement.addEventListener('pointerdown', () => { dragging = true; }, { signal: abort.signal });
  window.addEventListener('pointerup', () => { dragging = false; }, { signal: abort.signal });
  window.addEventListener('pointercancel', () => { dragging = false; }, { signal: abort.signal });

  function setCamera(value) {
    if (!['chase', 'orbit', 'nose'].includes(value)) throw new RangeError('Unknown camera.');
    if (name !== value) { name = value; changed = true; updateLens(); }
  }
  function updateLens() {
    // Keep phone orbit width.
    camera.fov = settings.heroMode && name === 'orbit' && lastMode === 'showcase' ? config.hero_camera_fov_deg
      : name === 'orbit' ? 360 / Math.PI * Math.atan(Math.tan(27 * Math.PI / 180)
      * Math.max(1, 1.75 / camera.aspect)) : 50;
    camera.updateProjectionMatrix();
  }
  function resize() {
    const width = Math.max(1, stage.clientWidth), height = Math.max(1, stage.clientHeight);
    renderer.setSize(width, height); camera.aspect = width / height; changed = true; updateLens();
  }
  function render(state, dt = 0, view = {}) {
    const mode = view.mode ?? lastMode;
    if (mode !== lastMode) { lastMode = mode; setCamera(mode === 'showcase' ? 'orbit' : 'chase'); updateLens(); }
    if (view.camera) setCamera(view.camera);
    reduced = view.reducedMotion ?? reduced;
    drone.root.position.copy(v(state.position));
    drone.root.quaternion.set(...simToThreeQuaternion(state.attitude));
    animateRotors(drone.rotors, state.rotorSpeeds, dt);
    const hero = settings.heroMode && mode === 'showcase';
    flightDetails.visible = !hero;
    controls.enabled = name === 'orbit' && mode === 'fly';
    renderer.domElement.style.touchAction = controls.enabled ? 'none' : 'auto';
    const position = drone.root.position;
    if (!reduced || changed) {
      if (hero) {
        if (!reduced) heroAngle += Math.min(dt, config.frame_catchup_s) * config.hero_orbit_rad_s;
        const elevation = THREE.MathUtils.degToRad(config.hero_camera_elevation_deg);
        heroDirection.set(Math.cos(heroAngle) * Math.cos(elevation), Math.sin(elevation), Math.sin(heroAngle) * Math.cos(elevation));
        drone.root.updateMatrixWorld(true);
        target.copy(droneCenter).applyMatrix4(drone.root.matrixWorld);
        const points = dronePoints.map(point => point.clone().applyMatrix4(drone.root.matrixWorld).toArray());
        const bottomMargin = Math.min(0.8, config.hero_frame_margin + 2 * config.hero_button_clearance_px / stage.clientHeight);
        const width = camera.aspect < config.hero_portrait_aspect ? config.hero_phone_width_fraction : config.hero_desktop_width_fraction;
        const distance = fitOrbitDistance(points, target.toArray(), heroDirection.toArray(),
          THREE.MathUtils.degToRad(camera.fov), camera.aspect, config.hero_frame_margin, bottomMargin, width);
        camera.position.copy(target).addScaledVector(heroDirection, distance); camera.lookAt(target);
      } else if (name === 'nose') {
        camera.position.copy(position).add(new THREE.Vector3(0, 0.025, -0.30).applyQuaternion(drone.root.quaternion));
        camera.quaternion.copy(drone.root.quaternion); target.copy(position).add(new THREE.Vector3(0, 0, -1).applyQuaternion(drone.root.quaternion));
      } else if (name === 'chase') {
        const heading = new THREE.Euler().setFromQuaternion(drone.root.quaternion, 'YXZ').y;
        chase.set(0.3, 0.65, 1.65).applyAxisAngle(new THREE.Vector3(0, 1, 0), heading).add(position);
        look.copy(position).add(new THREE.Vector3(0, 0.08, 0));
        camera.position.lerp(chase, changed ? 1 : 1 - Math.exp(-dt * 4));
        target.lerp(look, changed ? 1 : 1 - Math.exp(-dt * 6)); camera.lookAt(target);
      } else {
        if (changed) { controls.target.set(0, 0.72, 0); camera.position.set(0.64, 2, 0.64); }
        controls.autoRotate = !reduced && mode === 'showcase' && !dragging;
        controls.autoRotateSpeed = 0.35; controls.update(dt); target.copy(controls.target);
      }
    } else if (name === 'orbit' && !hero) {
      controls.autoRotate = false; controls.update(dt); target.copy(controls.target);
    }
    changed = false;
    sun.position.copy(position).add(new THREE.Vector3(-3, 7, 4)); sun.target.position.copy(position);
    renderer.render(scene, camera);
  }
  resize();
  return {
    render, resize, setCamera, setTheme, getCamera: () => name,
    getTheme: () => ({ sky: scene.background.getHexString(), sunShadow: sun.castShadow }),
    cycleCamera() { setCamera(['chase', 'orbit', 'nose'][(['chase', 'orbit', 'nose'].indexOf(name) + 1) % 3]); return name; },
    getCameraPose: () => ({ position: camera.position.toArray(), target: target.toArray(), quaternion: camera.quaternion.toArray() }),
    getFraming: () => {
      const project = point => point.clone().project(camera).toArray();
      return { drone: dronePoints.map(point => project(point.clone().applyMatrix4(drone.root.matrixWorld))),
        center: project(droneCenter.clone().applyMatrix4(drone.root.matrixWorld)), pad: padCorners.map(project) };
    },
    canvas: renderer.domElement, renderer, modelKind: drone.modelKind, obstacles,
    dispose() {
      abort.abort(); controls.dispose();
      const geometries = new Set(), materials = new Set(), textures = new Set();
      scene.traverse(node => {
        if (node.geometry) geometries.add(node.geometry);
        for (const material of Array.isArray(node.material) ? node.material : node.material ? [node.material] : []) materials.add(material);
      });
      for (const material of materials) { for (const value of Object.values(material)) if (value?.isTexture) textures.add(value); material.dispose(); }
      for (const geometry of geometries) geometry.dispose();
      for (const texture of textures) texture.dispose();
      environment.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
