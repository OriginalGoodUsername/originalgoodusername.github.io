import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import parameters from './params.json' with { type: 'json' };
import { simToThreeVector } from './math.js';

const p = parameters.physical;
const inputs = parameters.inputs;
const radius = inputs.prop_diameter_in.value * inputs.inch_m.value / 2;
const material = (color, metalness = 0) => new THREE.MeshStandardMaterial({ color, metalness, roughness: metalness ? 0.32 : 0.7 });

// Batch static materials.
export function batchStatic(root, excluded = new Set()) {
  root.updateMatrixWorld(true);
  const batches = new Map();
  root.traverse(node => {
    if (!node.isMesh || Array.isArray(node.material)) return;
    for (let parent = node; parent; parent = parent.parent) if (excluded.has(parent)) return;
    const key = `${node.material.uuid}/${node.castShadow}/${node.receiveShadow}`;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(node);
  });
  for (const nodes of batches.values()) {
    if (nodes.length < 2) continue;
    const geometries = nodes.map(node => node.geometry.clone().applyMatrix4(node.matrixWorld));
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach(item => item.dispose());
    if (!geometry) continue;
    const combined = new THREE.Mesh(geometry, nodes[0].material);
    combined.castShadow = nodes[0].castShadow; combined.receiveShadow = nodes[0].receiveShadow;
    root.add(combined);
    for (const node of nodes) { node.parent.remove(node); node.geometry.dispose(); }
  }
}

function mesh(parent, geometry, mat, position) {
  const item = new THREE.Mesh(geometry, mat);
  if (position) item.position.set(...position);
  item.castShadow = item.receiveShadow = true;
  parent.add(item);
  return item;
}

function box(parent, dimensions, mat, position) {
  return mesh(parent, new THREE.BoxGeometry(...dimensions), mat, position);
}

function tube(parent, points, mat, thickness = 0.0014) {
  const curve = new THREE.CatmullRomCurve3(points.map(v => new THREE.Vector3(...v)));
  return mesh(parent, new THREE.TubeGeometry(curve, 12, thickness, 5, false), mat);
}

function rotorVisual(node, prop, index, direction) {
  const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(node.getWorldQuaternion(new THREE.Quaternion()).invert());
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d'), fade = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, '#ffffff00'); fade.addColorStop(0.25, '#ffffffff');
  fade.addColorStop(0.75, '#ffffff88'); fade.addColorStop(1, '#ffffff00');
  context.fillStyle = fade; context.fillRect(0, 0, 64, 64);
  const blur = mesh(node, new THREE.CircleGeometry(radius, 48),
    new THREE.MeshBasicMaterial({ color: 0xb8372b, map: new THREE.CanvasTexture(canvas), transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false }));
  blur.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis);
  if (prop) {
    const bounds = new THREE.Box3().setFromObject(prop);
    const center = node.worldToLocal(bounds.getCenter(new THREE.Vector3()));
    blur.position.copy(center);
  }
  blur.castShadow = false;
  blur.visible = false;
  return { node, prop, blur, index, direction, axis };
}

// Visual stand-in; no flight inputs.
function standIn() {
  const root = new THREE.Group(), rotors = [];
  const black = material(0x23262a), red = material(0xb8372b), white = material(0xdcdad3);
  const silver = material(0xc3c6c7, 0.85), gold = material(0xaa833c, 0.65);
  const blue = material(0x2f738d), yellow = material(0xd4b24b), wire = material(0x292725);
  const plate = inputs.centre_plate_dimensions_m.value;
  const frameY = -p.centre_of_mass_frame_m[2];
  for (const height of [-0.012, 0.014]) {
    const disc = mesh(root, new THREE.CylinderGeometry(plate[0] / 1.48, plate[0] / 1.48, 0.003, 8), black, [0, frameY + height, 0]);
    disc.rotation.y = Math.PI / 8;
  }
  for (let i = 0; i < p.motor_positions_m.length; i++) {
    const [x, y, z] = simToThreeVector(p.motor_positions_m[i]);
    const arm = new THREE.Group();
    arm.position.y = frameY - 0.006;
    arm.rotation.y = Math.atan2(-z, x);
    root.add(arm);
    const length = Math.hypot(x, z), armMat = p.motor_positions_m[i][0] > 0 ? red : white;
    for (const side of [-1, 1]) {
      box(arm, [length, 0.006, 0.006], armMat, [length / 2, -0.001, side * 0.014]);
      box(arm, [length, 0.005, 0.006], armMat, [length / 2, 0.019, side * 0.014]);
      for (let j = 0; j < 5; j++) {
        const brace = box(arm, [length / 5, 0.004, 0.005], armMat, [(j + 0.5) * length / 5, 0.009, side * 0.014]);
        brace.rotation.z = (j % 2 ? -1 : 1) * 0.43;
      }
    }
    box(arm, [0.035, 0.006, 0.039], armMat, [length - 0.008, 0.002, 0]);
    const esc = box(arm, [0.054, 0.012, 0.024], black, [length * 0.53, 0.031, 0]);
    box(esc, [0.034, 0.001, 0.020], yellow, [0, 0.0065, 0]);
    for (const tie of [-0.021, 0.021]) box(esc, [0.002, 0.014, 0.026], white, [tie, 0, 0]);
    for (let w = -1; w <= 1; w++) tube(arm, [[length * 0.65, 0.031, w * 0.004], [length * 0.79, 0.017, w * 0.005], [length, 0.02, w * 0.004]], wire);
    mesh(root, new THREE.CylinderGeometry(0.015, 0.017, 0.006, 20), gold, [x, y - 0.026, z]);
    const rotor = new THREE.Group(); rotor.position.set(x, y, z); root.add(rotor);
    mesh(rotor, new THREE.CylinderGeometry(0.014, 0.014, 0.021, 24), silver, [0, -0.013, 0]);
    mesh(rotor, new THREE.CylinderGeometry(0.007, 0.01, 0.003, 18), black, [0, -0.002, 0]);
    mesh(rotor, new THREE.ConeGeometry(0.006, 0.018, 20), silver, [0, 0.012, 0]);
    const prop = new THREE.Group(); rotor.add(prop);
    for (const side of [-1, 1]) {
      const shape = new THREE.Shape();
      shape.moveTo(0.006, -0.004); shape.bezierCurveTo(radius * 0.5, -0.017, radius * 0.92, -0.009, radius, -0.002);
      shape.bezierCurveTo(radius, 0.009, radius * 0.35, 0.015, 0.006, 0.004);
      const blade = mesh(prop, new THREE.ExtrudeGeometry(shape, { depth: 0.0015, bevelEnabled: false, curveSegments: 8 }), red);
      blade.rotation.set(-Math.PI / 2, 0, side < 0 ? Math.PI : 0);
      blade.rotation.x += 0.08 * p.motor_spin[i];
    }
    rotors.push(rotorVisual(rotor, prop, i, p.motor_spin[i]));
    const foot = simToThreeVector(p.feet_m[i]);
    tube(root, [[x, frameY, z], [foot[0], foot[1] + 0.025, foot[2]], foot], armMat, 0.004);
  }
  const battery = inputs.battery_dimensions_m.value;
  box(root, [battery[1], battery[2], battery[0]], black, [0, frameY - 0.036, 0]);
  box(root, [battery[1] + 0.002, battery[2] + 0.004, 0.014], white, [0, frameY - 0.036, 0]);
  box(root, [0.07, 0.003, 0.09], blue, [0, frameY + 0.038, 0]);
  box(root, [0.028, 0.005, 0.052], black, [0.009, frameY + 0.043, -0.008]);
  box(root, [0.022, 0.004, 0.021], silver, [0.009, frameY + 0.047, -0.008]);
  box(root, [0.017, 0.012, 0.023], black, [-0.02, frameY + 0.046, 0.019]);
  box(root, [0.014, 0.003, 0.015], blue, [-0.022, frameY + 0.043, -0.022]);
  for (const sign of [-1, 1]) {
    tube(root, [[sign * 0.012, frameY + 0.04, 0.03], [sign * 0.035, frameY + 0.06, 0.06], [0.055, frameY + 0.01, 0.075]], sign > 0 ? red : wire, 0.002);
    for (const side of [-1, 1]) mesh(root, new THREE.CylinderGeometry(0.003, 0.003, 0.026, 8), silver, [sign * 0.028, frameY + 0.025, side * 0.035]);
  }
  box(root, [0.013, 0.012, 0.019], yellow, [0.055, frameY + 0.01, 0.075]);
  batchStatic(root, new Set(rotors.map(rotor => rotor.node)));
  return { root, rotors, modelKind: 'stand-in' };
}

export async function createDrone(settings) {
  if (!settings.modelUrl && !settings.partsUrl) return standIn();
  if (!settings.modelUrl || !settings.partsUrl) throw new Error('Model and parts are required together.');
  const local = value => {
    const url = new URL(value, document.baseURI);
    if (url.origin !== location.origin) throw new Error('Model assets must share the page origin.');
    return url.href;
  };
  const response = await fetch(local(settings.partsUrl), { signal: settings.signal });
  if (!response.ok) throw new Error('Parts file unavailable.');
  const parts = await response.json();
  if (!Array.isArray(parts.rotors) || parts.rotors.length !== 4) throw new Error('Four rotor entries required.');
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => url.startsWith('data:') || url.startsWith('blob:') ? url : local(url));
  const gltf = await new GLTFLoader(manager).loadAsync(local(settings.modelUrl));
  const root = new THREE.Group(), model = gltf.scene; root.add(model);
  model.rotation.y = Math.PI; // Website GLB +Z nose becomes simulator -Z nose.
  model.updateMatrixWorld(true);
  const nodes = parts.rotors.map(entry => {
    const node = model.getObjectByName(entry.node);
    if (!node || typeof entry.clockwise_from_above !== 'boolean') throw new Error('Invalid rotor metadata.');
    return node;
  });
  const props = nodes.map((node, i) => {
    const prop = node.getObjectByName(parts.rotors[i].prop ?? parts.rotors[i].node.replace('rotor_', 'prop_'));
    if (!prop) throw new Error('Named rotor needs its prop child.');
    return prop;
  });
  const meanY = props.reduce((sum, prop) => sum + new THREE.Box3().setFromObject(prop).getCenter(new THREE.Vector3()).y, 0) / 4;
  model.position.y = p.motor_positions_m[0][2] - meanY;
  root.updateMatrixWorld(true);
  const used = new Set();
  const rotors = nodes.map((node, i) => {
    const point = node.getWorldPosition(new THREE.Vector3());
    const distances = p.motor_positions_m.map(v => { const [x, , z] = simToThreeVector(v); return Math.hypot(x - point.x, z - point.z); });
    const index = distances.indexOf(Math.min(...distances));
    if (used.has(index) || distances[index] > 0.04) throw new Error('Rotor positions do not match the F450.');
    used.add(index);
    return rotorVisual(node, props[i], index, parts.rotors[i].clockwise_from_above ? -1 : 1);
  });
  root.traverse(node => { if (node.isMesh && !node.material.transparent) node.castShadow = node.receiveShadow = true; });
  return { root, rotors, modelKind: 'model' };
}

export function animateRotors(rotors, speeds, dt) {
  for (const rotor of rotors) {
    const speed = speeds[rotor.index];
    rotor.node.rotateOnAxis(rotor.axis, speed * rotor.direction * dt);
    const blurred = speed > 150;
    rotor.prop.visible = !blurred;
    rotor.blur.visible = blurred;
  }
}
