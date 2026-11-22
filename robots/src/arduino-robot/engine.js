import config from './config.json' with { type: 'json' };
import { createReceiver, receive, stepReceiver, readToF, F } from './firmware.js';
import { createTransmitter, transmit } from './sticks.js';
import { castRay, collides } from './geometry.js';
export { config };

export function sense(pose, room=config.room) {
  const c=Math.cos(pose.yaw), s=Math.sin(pose.yaw);
  return config.robot.sensors.map(sensor=>{
    const origin={x:pose.x+c*sensor.x-s*sensor.y,y:pose.y+s*sensor.x+c*sensor.y};
    const angle=pose.yaw+sensor.angle_rad;
    const ray=castRay(room,origin,angle,config.sensor.max_range_m);
    return {...ray,origin,angle,cm:ray.hit?readToF(Math.round(ray.range_m*1000)):readToF(8190)};
  });
}
export function createSimulation() {
  const sim={pose:{...config.room.spawn}, receiver:createReceiver(), transmitter:createTransmitter(),
    elapsed_ms:0, accumulator_s:0, steps:0, contacts:0, blocked:false, beams:[], log:[],trail:[], lastAction:null,wheel_angles_rad:[0,0]};
  sim.beams=sense(sim.pose); return sim;
}
export function selectMode(sim, mode) { sim.transmitter.mode=mode==='auto'?1:0; }
export function release(sim) { sim.receiver.left=sim.receiver.right=0;sim.accumulator_s=0; }
export function decisionText(r) {
  const distance=Math.round(Math.min(r.smoothL,r.smoothR));
  const side=r.turnDir>0?'right':'left';
  if(r.action==='backup')return `Obstacle at ${distance} cm. Backing up, then turning ${side}.`;
  if(r.action.startsWith('turn-'))return `Turning ${side}. Holding the turn until the path is clear.`;
  if(r.action.startsWith('steer-'))return `Obstacle at ${distance} cm. Steering ${r.action.slice(6)}.`;
  if(r.action==='slow')return `Obstacle at ${distance} cm. Slowing down.`;
  if(r.action==='cruise')return 'Path clear. Driving forward.';
  if(r.action==='no-link')return 'No control packet. Motors stopped.';
  return 'Manual control. Left stick drives and turns.';
}
export function stepSimulation(sim, report, dt_s) {
  if(!Number.isFinite(dt_s)||dt_s<0)throw new RangeError('Time must be finite and nonnegative.');
  sim.accumulator_s+=Math.min(dt_s,config.timing.catchup_s);
  const dt=config.timing.step_s;
  while(sim.accumulator_s+1e-12>=dt) {
    sim.accumulator_s-=dt;sim.elapsed_ms+=dt*1000;sim.steps++;
    const packet=transmit(sim.transmitter,report);
    receive(sim.receiver,packet,sim.elapsed_ms);
    sim.beams=sense(sim.pose);
    const r=stepReceiver(sim.receiver,{left_cm:sim.beams[0].cm,right_cm:sim.beams[1].cm},sim.elapsed_ms);
    if(r.action!==sim.lastAction) {
      sim.lastAction=r.action;
      sim.log.unshift({at_ms:sim.elapsed_ms,text:decisionText(r)});
      sim.log.length=Math.min(sim.log.length,config.presentation.log_limit);
    }
    // Estimated no-slip differential kinematics about the drive axle. +yaw is left.
    const vL=r.left/F.pwm_max*config.robot.full_pwm_speed_m_s;
    const vR=r.right/F.pwm_max*config.robot.full_pwm_speed_m_s;
    sim.wheel_angles_rad[0]+=vL*dt/(config.robot.wheel_diameter_m/2);
    sim.wheel_angles_rad[1]+=vR*dt/(config.robot.wheel_diameter_m/2);
    const v=(vL+vR)/2, omega=(vR-vL)/config.robot.track_m;
    const next={...sim.pose,yaw:sim.pose.yaw+omega*dt};
    if(Math.abs(omega)<1e-12){next.x+=v*Math.cos(sim.pose.yaw)*dt;next.y+=v*Math.sin(sim.pose.yaw)*dt;}
    else{next.x+=v/omega*(Math.sin(next.yaw)-Math.sin(sim.pose.yaw));next.y-=v/omega*(Math.cos(next.yaw)-Math.cos(sim.pose.yaw));}
    const blocked=collides(config.room,next,config.robot.collision_radius_m);
    if(blocked&&!sim.blocked)sim.contacts++;
    sim.blocked=blocked;
    if(!blocked)sim.pose=next;
    else sim.pose.yaw=next.yaw; // Circular footprint permits a stationary recovery turn.
    sim.trail.push({...sim.pose});
    if(sim.trail.length>config.presentation.trail_limit)sim.trail.shift();
  }
  return sim;
}
