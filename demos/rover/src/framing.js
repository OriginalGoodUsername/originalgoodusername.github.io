// Fit a perspective camera to a projected fraction of the stage width.
// Coordinates and lengths are in the same metre-scale renderer frame.
export function fitWidth(points, target, direction, fovRad, aspect, fraction) {
  const dot=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
  const horizontal=Math.hypot(direction[0],direction[2]);
  const right=[direction[2]/horizontal,0,-direction[0]/horizontal];
  const tanHorizontal=Math.tan(fovRad/2)*aspect;
  const rows=points.map(point=>{
    const delta=point.map((v,i)=>v-target[i]);
    return [dot(delta,right)/tanHorizontal,dot(delta,direction)];
  });
  let low=Math.max(...rows.map(([,z])=>z))+1e-6;
  let high=Math.max(...rows.map(([x,z])=>z+Math.abs(x)/fraction));
  for(let i=0;i<24;i++) {
    const middle=(low+high)/2,xs=rows.map(([x,z])=>x/(middle-z));
    if(Math.max(...xs)-Math.min(...xs)>2*fraction)low=middle;else high=middle;
  }
  return high;
}
