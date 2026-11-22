// FRAMES.md is the sign and quaternion contract. No browser dependencies.
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
export const dot = (a, b) => a.reduce((s, v, i) => s + v*b[i], 0);
export const add = (a, b) => a.map((v, i) => v+b[i]);
export const scale = (a, k) => a.map(v => v*k);
// Proper basis change into three.js; keeping it pure makes the renderer signs testable.
export const simToThreeVector = ([x,y,z]) => [-y,z,-x];
export const simToThreeQuaternion = ([w,x,y,z]) => [-y,z,-x,w];
export function rotate(q, v) {
  const t = scale(cross(q.slice(1), v), 2);
  return add(v, add(scale(t, q[0]), cross(q.slice(1), t)));
}
export const inverseRotate = (q, v) => rotate([q[0], -q[1], -q[2], -q[3]], v);
export function quaternionMultiply(a, b) {
  return [a[0]*b[0]-dot(a.slice(1),b.slice(1)),
    a[0]*b[1]+a[1]*b[0]+a[2]*b[3]-a[3]*b[2],
    a[0]*b[2]-a[1]*b[3]+a[2]*b[0]+a[3]*b[1],
    a[0]*b[3]+a[1]*b[2]-a[2]*b[1]+a[3]*b[0]];
}
export function quaternionFromEuler(roll, pitch, yaw) {
  const cr=Math.cos(roll/2),sr=Math.sin(roll/2),cp=Math.cos(pitch/2),sp=Math.sin(pitch/2),cy=Math.cos(yaw/2),sy=Math.sin(yaw/2);
  return [cr*cp*cy+sr*sp*sy, sr*cp*cy-cr*sp*sy, cr*sp*cy+sr*cp*sy, cr*cp*sy-sr*sp*cy];
}
export function eulerFromQuaternion([w,x,y,z]) {
  return [Math.atan2(2*(w*x+y*z),1-2*(x*x+y*y)),
    Math.asin(clamp(2*(w*y-z*x),-1,1)),
    Math.atan2(2*(w*z+x*y),1-2*(y*y+z*z))];
}
export function interpolate(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i=1; i<points.length; i++) {
    const [x1,y1]=points[i], [x0,y0]=points[i-1];
    if (x <= x1) return y0+(y1-y0)*(x-x0)/(x1-x0);
  }
  return points.at(-1)[1];
}
