/** Metres, +Y up, +Z forward. Firmware dimensions are parameters, not measurements.
 * SunFounder / Regis Hsu / Anuchit gait, adapted by Vraj for FreeRTOS.
 * The blocking forward sequence is represented as nonblocking waypoint interpolation.
 * Source: references/spider_servo_only.ino, step_forward and cartesian_to_polar.
 */
export const legs=['FL','FR','RL','RR'];
export const cfg={coxa_m:.04565,femur_m:.05445,tibia_m:.09205,hip_spacing_m:.0616,
  wheel_radius_m:.019,wheel_axial_m:.060,walk_speed_m_s:.045,drive_speed_m_s:.20,
  turn_rad_s:.65,transition_s:1.1,cycle_s:4.8};
export const servoChannels=[[5,6,4],[1,2,0],[9,10,8],[13,14,12]];
// Physical corner assignment is provisional. Firmware itself only numbers its legs.
export const firmwareCorners=['FL','RL','FR','RR'];
export const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export const mix=(a,b,t)=>a+(b-a)*t;
export const smooth=t=>t*t*(3-2*t);
const rad=d=>d*Math.PI/180;
// Photo 14 display stance. These angles are not servo calibration values.
export const restAngles={shoulder:rad(-38),knee:rad(-47)};
export const restSplay_deg={front:60,rear:35};
export function fk({yaw,shoulder,knee},lengths=cfg){
  const r=lengths.coxa_m+lengths.femur_m*Math.cos(shoulder)+lengths.tibia_m*Math.cos(shoulder+knee);
  return [r*Math.cos(yaw),lengths.femur_m*Math.sin(shoulder)+lengths.tibia_m*Math.sin(shoulder+knee),-r*Math.sin(yaw)];
}
export function ik([x,y,z],lengths=cfg){
  if(![x,y,z].every(Number.isFinite)) throw new TypeError('Finite target required');
  const a=lengths.femur_m,b=lengths.tibia_m;
  let r=Math.hypot(x,z)-lengths.coxa_m,v=y,d=Math.hypot(r,v);
  const reach=clamp(d,Math.abs(a-b)+1e-9,a+b-1e-9);
  const reachable=Math.abs(reach-d)<1e-8;
  if(d<1e-12){r=0;v=-reach;}else {r*=reach/d;v*=reach/d;}
  const knee=-Math.acos(clamp((reach*reach-a*a-b*b)/(2*a*b),-1,1));
  return {yaw:-Math.atan2(z,x),shoulder:Math.atan2(v,r)-Math.atan2(b*Math.sin(knee),a+b*Math.cos(knee)),knee,reachable};
}
const xDefault=Math.sqrt((cfg.coxa_m+cfg.femur_m)**2/2), yStep=.070, zDown=.09205,zUp=.050;
// Same 14 commands as two iterations of step_forward(), in the same order.
const frames=[];
let sites=[[xDefault,yStep,zDown],[xDefault,yStep,zDown],[xDefault,0,zDown],[xDefault,0,zDown]];
function waypoint(changes,speed){const before=sites.map(v=>[...v]);for(const [i,y,z] of changes) sites[i]=[xDefault,y,z];
  const after=sites.map(v=>[...v]);const distance=Math.max(...after.map((p,i)=>Math.hypot(...p.map((v,j)=>v-before[i][j]))));
  frames.push({before,after,duration:distance/(speed*.001/.020)});}
waypoint([[2,0,zUp]],8);waypoint([[2,2*yStep,zUp]],8);waypoint([[2,2*yStep,zDown]],8);
waypoint([[0,0,zDown],[1,2*yStep,zDown],[2,yStep,zDown],[3,yStep,zDown]],3);
waypoint([[1,2*yStep,zUp]],8);waypoint([[1,0,zUp]],8);waypoint([[1,0,zDown]],8);
waypoint([[0,0,zUp]],8);waypoint([[0,2*yStep,zUp]],8);waypoint([[0,2*yStep,zDown]],8);
waypoint([[0,yStep,zDown],[1,yStep,zDown],[2,0,zDown],[3,2*yStep,zDown]],3);
waypoint([[3,2*yStep,zUp]],8);waypoint([[3,0,zUp]],8);waypoint([[3,0,zDown]],8);
export const crawlFrames=frames;
export const firmwareCycle_s=frames.reduce((s,f)=>s+f.duration,0);
export function crawlSites(phase){let t=((phase%1+1)%1)*firmwareCycle_s;
  for(const f of frames){if(t<=f.duration) return f.before.map((p,i)=>p.map((v,j)=>mix(v,f.after[i][j],t/f.duration)));t-=f.duration;}
  return frames.at(-1).after.map(v=>[...v]);}
export function walkPose(phase=0,activity=0,reverse=false){
  const sites=crawlSites(reverse?1-phase:phase);
  return legs.map((leg,i)=>{const side=i%2===0?-1:1,front=i<2?1:-1;
    const rest=fk({yaw:-rad(front>0?restSplay_deg.front:restSplay_deg.rear),...restAngles});
    const n=firmwareCorners.indexOf(leg),s=sites[n];
    // Centre the firmware's 0..140 mm travel on each corner's radial stance.
    // A 0.40 display stroke keeps the unmeasured foot extensions clear of each other.
    const z=front*rest[2]+(s[1]-yStep)*.40*(front>0?1:-1)*activity;
    return ik([side*rest[0],rest[1]+(zDown-s[2])*activity,z]);});
}
export function drivePose(){return legs.map((_,i)=>({yaw:i%2===0?Math.PI:0,shoulder:rad(-18),knee:rad(18)}));}
export function photoPose(which){
  if(which===13)return legs.map((_,i)=>({yaw:-Math.atan2((i<2?1:-1)*.32,i%2===0?-1:1),shoulder:rad(-12),knee:rad(12)}));
  return walkPose();
}
export function blendPose(a,b,t){return a.map((p,i)=>Object.fromEntries(['yaw','shoulder','knee'].map(k=>{
  let d=b[i][k]-p[k];if(k==='yaw')d=Math.atan2(Math.sin(d),Math.cos(d));return [k,p[k]+d*t];})));}
export function lowestOffset(pose){
  return Math.min(...pose.map(p=>{const angle=p.shoulder+p.knee;
    const kneeY=cfg.femur_m*Math.sin(p.shoulder);
    const toe=kneeY+cfg.tibia_m*Math.sin(angle);
    const wheel=kneeY+cfg.wheel_axial_m*Math.sin(angle)-cfg.wheel_radius_m*Math.abs(Math.cos(angle))-.008*Math.abs(Math.sin(angle));
    return Math.min(toe,wheel);}));
}
export function wheelRates(forward,turn,track=.32){return legs.map((_,i)=>(forward+(i%2===0?-1:1)*turn*track/2)/cfg.wheel_radius_m);}
export function createState(){return {mode:'walk',blend:0,phase:0,x:0,z:0,heading:0,wheels:[0,0,0,0],pose:walkPose(),height:-lowestOffset(walkPose())};}
export function step(state,input,dt){
  if(!Number.isFinite(dt)||dt<0)throw new RangeError('Nonnegative finite dt required');
  dt=Math.min(dt,.05);const forward=clamp(input.forward||0,-1,1),turn=clamp(input.turn||0,-1,1);
  const target=state.mode==='drive'?1:0;state.blend+=clamp(target-state.blend,-dt/cfg.transition_s,dt/cfg.transition_s);
  const moving=Math.max(Math.abs(forward),Math.abs(turn));state.phase=(state.phase+dt/cfg.cycle_s*moving)%1;
  state.pose=blendPose(walkPose(state.phase,moving,forward<0),drivePose(),smooth(state.blend));
  state.height=-lowestOffset(state.pose);
  const speed=forward*mix(cfg.walk_speed_m_s,cfg.drive_speed_m_s,state.blend),yaw=turn*cfg.turn_rad_s;
  state.heading+=yaw*dt;state.x+=Math.sin(state.heading)*speed*dt;state.z+=Math.cos(state.heading)*speed*dt;
  wheelRates(speed,yaw).forEach((v,i)=>state.wheels[i]+=v*dt*state.blend);
  return state;
}
