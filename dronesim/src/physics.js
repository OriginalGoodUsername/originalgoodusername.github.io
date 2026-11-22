import parameters from './params.json' with { type: 'json' };
import {add, scale, cross, rotate, inverseRotate, quaternionMultiply, interpolate, clamp} from './math.js';
export {eulerFromQuaternion, quaternionFromEuler} from './math.js';
export const physical = parameters.physical;
const p = physical;

export function createState({position=[0,0,-Math.min(...p.feet_m.map(f=>f[2]))], velocity=[0,0,0],
  attitude=[1,0,0,0], bodyRates=[0,0,0], rotorSpeeds=[0,0,0,0]} = {}) {
  return {position:[...position], velocity:[...velocity], attitude:[...attitude], bodyRates:[...bodyRates],
    rotorSpeeds:[...rotorSpeeds], time:0, crashed:false, crashReason:null, onGround:false,
    motorThrusts:[0,0,0,0], contactForces:[0,0,0,0]};
}

export const commandToThrustFraction = command => interpolate(p.throttle_curve, clamp(command,0,1));
export const thrustFractionToCommand = fraction => interpolate(p.throttle_curve.map(([x,y])=>[y,x]), clamp(fraction,0,1));

// SI rigid body: semi-implicit Euler, quaternion exponential. Generated inputs.
export function step(state, motorCommands, dt) {
  if (!(dt > 0 && dt <= p.dt_s) || !Number.isFinite(dt)) throw new RangeError('Physics dt must be positive and at most the fixed step.');
  if (motorCommands.length !== 4 || motorCommands.some(v=>!Number.isFinite(v))) throw new TypeError('Four finite motor commands required.');
  let torque=[0,0,0], thrust=0;
  const motorBlend=1-Math.exp(-dt/p.motor_time_constant_s);
  for (let i=0;i<4;i++) {
    const target=state.crashed ? 0 : p.max_rotor_speed_rad_s*Math.sqrt(commandToThrustFraction(motorCommands[i]));
    state.rotorSpeeds[i] += (target-state.rotorSpeeds[i])*motorBlend;
    const speedSquared=state.rotorSpeeds[i]**2;
    const force=p.thrust_coefficient_n_s2*speedSquared;
    state.motorThrusts[i]=force;
    thrust+=force;
    torque=add(torque, cross(p.motor_positions_m[i],[0,0,force]));
    torque[2] += -p.motor_spin[i]*p.torque_coefficient_nm_s2*speedSquared;
  }
  let force=rotate(state.attitude,[0,0,thrust]);
  force[2]-=p.mass_kg*p.gravity_m_s2;
  // Body drag to world axes.
  const bodyVelocity=inverseRotate(state.attitude,state.velocity);
  const bodyDrag=bodyVelocity.map((v,i)=>-p.linear_drag_n_s_m[i]*v-p.quadratic_drag_n_s2_m2[i]*v*Math.abs(v));
  force=add(force,rotate(state.attitude,bodyDrag));
  torque=torque.map((t,i)=>t-p.angular_drag_nm_s[i]*state.bodyRates[i]);
  state.onGround=false;
  for (let i=0;i<p.feet_m.length;i++) {
    const foot=p.feet_m[i], worldLever=rotate(state.attitude,foot);
    const height=state.position[2]+worldLever[2];
    state.contactForces[i]=0;
    if (height > 0) continue;
    state.onGround=true;
    const footVelocity=add(state.velocity, rotate(state.attitude,cross(state.bodyRates,foot)));
    const normal=Math.max(0,-p.contact_stiffness_n_m*height-p.contact_damping_n_s_m*footVelocity[2]);
    state.contactForces[i]=normal;
    const horizontalSpeed=Math.hypot(footVelocity[0],footVelocity[1]);
    // Regularized Coulomb friction.
    const friction=Math.min(p.contact_friction*normal, p.contact_damping_n_s_m*horizontalSpeed);
    const contact=[horizontalSpeed ? -friction*footVelocity[0]/horizontalSpeed : 0,
      horizontalSpeed ? -friction*footVelocity[1]/horizontalSpeed : 0,normal];
    force=add(force,contact);
    torque=add(torque,cross(foot,inverseRotate(state.attitude,contact)));
    const upright=rotate(state.attitude,[0,0,1])[2];
    if (-footVelocity[2] > p.crash_speed_m_s || upright < Math.cos(p.crash_tilt_rad)) {
      state.crashed=true;
      state.crashReason= -footVelocity[2] > p.crash_speed_m_s ? 'Hard ground contact' : 'Tipped on ground';
    }
  }
  const angularMomentum=state.bodyRates.map((v,i)=>v*p.inertia_kg_m2[i]);
  const gyroscopic=cross(state.bodyRates,angularMomentum);
  state.bodyRates=state.bodyRates.map((v,i)=>v+dt*(torque[i]-gyroscopic[i])/p.inertia_kg_m2[i]);
  state.velocity=state.velocity.map((v,i)=>v+dt*force[i]/p.mass_kg);
  state.position=state.position.map((v,i)=>v+dt*state.velocity[i]);
  const speed=Math.hypot(...state.bodyRates);
  const halfAngle=speed*dt/2;
  const delta=speed ? [Math.cos(halfAngle),...scale(state.bodyRates,Math.sin(halfAngle)/speed)] : [1,0,0,0];
  const q=quaternionMultiply(state.attitude,delta), norm=Math.hypot(...q);
  state.attitude=q.map(v=>v/norm);
  state.time+=dt;
  return state;
}
