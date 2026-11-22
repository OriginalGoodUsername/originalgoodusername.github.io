import * as THREE from 'three';

// Keep the original viewing direction, fitting the visible mesh vertices in
// camera space. Padding is a fraction of each viewport edge, independent of size.
export function fitArmCamera(camera, root, target, padding = 0.10) {
  camera.position.set(0.52, -0.83, 0.34);
  camera.lookAt(0, 0, 0);
  const inverseRotation = camera.quaternion.clone().invert();
  const bounds = new THREE.Box3(), point = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  function vertices(visit) {
    root.traverseVisible(node => {
      if (!node.isMesh) return;
      const positions = node.geometry.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        point.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld).applyQuaternion(inverseRotation);
        visit(point);
      }
    });
  }
  vertices(p => bounds.expandByPoint(p));
  const centre = bounds.getCenter(new THREE.Vector3());
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2);
  const usable = 1 - 2 * padding, tanX = tanY * camera.aspect;
  let distance = 0;
  vertices(p => {
    p.sub(centre);
    distance = Math.max(distance, p.z + Math.max(
      Math.abs(p.x) / (tanX * usable), Math.abs(p.y) / (tanY * usable), camera.near * 2));
  });
  target.copy(centre).applyQuaternion(camera.quaternion);
  camera.position.set(0, 0, distance).applyQuaternion(camera.quaternion).add(target);
  camera.updateMatrixWorld(true);
  camera.updateProjectionMatrix();
}
