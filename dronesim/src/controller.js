import controlParameters from './control_params.json' with { type: 'json' };
import {physical as p, thrustFractionToCommand} from './physics.js';
import {clamp, eulerFromQuaternion, rotate, cross} from './math.js';
export const control = controlParameters.control;
const c=control;
const maxThrust=p.thrust_coefficient_n_s2*p.max_rotor_speed_rad_s**2;

// Allocate thrust: shift collective, then scale saturated attitude uniformly.
export function mix(collective, differential) {
  if (!Number.isFinite(collective) || differential.length!==4 || differential.some(v=>!Number.isFinite(v))) throw new TypeError('Finite mixer inputs required.');
  const low=Math.min(...differential), high=Math.max(...differential);
  const attitudeScale=high-low>1 ? 1/(high-low) : 1;
  const d=differential.map(v=>v*attitudeScale);
  const shifted=clamp(collective,-Math.min(...d),1-Math.max(...d));
  return {fractions:d.map(v=>clamp(shifted+v,0,1)), collective:shifted, attitudeScale,
    saturated:attitudeScale<1 || Math.abs(shifted-collective)>1e-12};
}

export function createController(state, {mode='altitude', armed=false}={}) {
  return {mode,armed,heightTarget:state.position[2],rateIntegral:[0,0,0],previousRates:[...state.bodyRates],
    derivative:[0,0,0],verticalIntegral:0,motorOutputs:[0,0,0,0],saturated:false,
    targetAngles:[0,0],targetRates:[0,0,0],lastMode:mode};
}

function clearIntegrators(fc,state) {
  fc.rateIntegral.fill(0); fc.verticalIntegral=0; fc.derivative.fill(0);
  fc.previousRates=[...state.bodyRates]; fc.heightTarget=state.position[2]; fc.saturated=false;
}

export function updateController(fc,state,pilot,dt) {
  if (!(dt>0 && dt<=p.dt_s)) throw new RangeError('Controller dt exceeds fixed step.');
  const disconnected=pilot.connected===false;
  if (state.crashed || disconnected || pilot.disarmRequested || pilot.armed===false) fc.armed=false;
  // Arm against unslewed throttle.
  if (!fc.armed && !state.crashed && !disconnected && !pilot.disarmRequested && pilot.armed!==false &&
      pilot.armRequested && (pilot.rawThrottle ?? pilot.throttle ?? 0.5)<c.arm_throttle_threshold) {
    fc.armed=true; clearIntegrators(fc,state);
  }
  if (typeof pilot.altitudeHold==='boolean') fc.mode=pilot.altitudeHold ? 'altitude' : 'manual';
  if (fc.mode!==fc.lastMode) { clearIntegrators(fc,state); fc.lastMode=fc.mode; }
  if (!fc.armed) {
    clearIntegrators(fc,state);
    fc.motorOutputs=[0,0,0,0];
    return fc.motorOutputs;
  }
  const [roll,pitch]=eulerFromQuaternion(state.attitude);
  fc.targetAngles=[clamp(pilot.roll ?? 0,-1,1)*c.angle_limit_rad,clamp(pilot.pitch ?? 0,-1,1)*c.angle_limit_rad];
  // Roll right, pitch down, yaw right (-z): FRAMES.md.
  fc.targetRates=[c.angle_gain_s_inv*(fc.targetAngles[0]-roll),c.angle_gain_s_inv*(fc.targetAngles[1]-pitch),
    -clamp(pilot.yaw ?? 0,-1,1)*c.yaw_rate_limit_rad_s].map(v=>clamp(v,-c.body_rate_limit_rad_s,c.body_rate_limit_rad_s));
  const rateErrors=fc.targetRates.map((v,i)=>v-state.bodyRates[i]);
  const filter=1-Math.exp(-dt/c.derivative_filter_s);
  const integralBefore=[...fc.rateIntegral];
  const verticalBefore=fc.verticalIntegral;
  for(let i=0;i<3;i++) {
    fc.derivative[i]+=filter*((state.bodyRates[i]-fc.previousRates[i])/dt-fc.derivative[i]);
    if (!fc.saturated) fc.rateIntegral[i]=clamp(fc.rateIntegral[i]+rateErrors[i]*dt,-c.rate_integral_limit_rad,c.rate_integral_limit_rad);
  }
  fc.previousRates=[...state.bodyRates];
  const gyroscopic=cross(state.bodyRates,state.bodyRates.map((v,i)=>p.inertia_kg_m2[i]*v));
  const torque=rateErrors.map((e,i)=>p.inertia_kg_m2[i]*(c.rate_gain_s_inv*e+c.rate_integral_gain_s_inv2*fc.rateIntegral[i]-c.rate_derivative_gain*fc.derivative[i])+gyroscopic[i]);
  let collective=clamp(pilot.throttle ?? 0.5,0,1);
  if(fc.mode==='altitude') {
    let stick=2*collective-1;
    stick=Math.abs(stick)<=c.throttle_center_deadband ? 0 : Math.sign(stick)*(Math.abs(stick)-c.throttle_center_deadband)/(1-c.throttle_center_deadband);
    const climb=stick*c.climb_speed_limit_m_s;
    const groundHeight=-Math.min(...p.feet_m.map(f=>f[2]));
    // Clamp ground targets.
    fc.heightTarget=Math.max(groundHeight,fc.heightTarget+climb*dt);
    const desiredVelocity=clamp(c.altitude_gain_s_inv*(fc.heightTarget-state.position[2])+climb,-c.climb_speed_limit_m_s,c.climb_speed_limit_m_s);
    const error=desiredVelocity-state.velocity[2];
    if(!fc.saturated) fc.verticalIntegral=clamp(fc.verticalIntegral+error*dt,-c.vertical_integral_limit_m,c.vertical_integral_limit_m);
    const acceleration=clamp(c.vertical_velocity_gain_s_inv*error+c.vertical_integral_gain_s_inv2*fc.verticalIntegral,-c.vertical_accel_limit_m_s2,c.vertical_accel_limit_m_s2);
    const up=Math.max(c.minimum_tilt_compensation_cos,rotate(state.attitude,[0,0,1])[2]);
    collective=p.mass_kg*(p.gravity_m_s2+acceleration)/(4*maxThrust*up);
    // Low stick on ground idles.
    if(state.onGround && stick<0) {collective=0;clearIntegrators(fc,state);}
  }
  const arm=Math.abs(p.motor_positions_m[0][0]);
  const yawRatio=p.torque_coefficient_nm_s2/p.thrust_coefficient_n_s2;
  const differential=p.motor_positions_m.map((r,i)=>
    (Math.sign(r[1])*torque[0]/arm-Math.sign(r[0])*torque[1]/arm-p.motor_spin[i]*torque[2]/yawRatio)/(4*maxThrust));
  const mixed=mix(collective,differential);
  fc.saturated=mixed.saturated;
  // Anti-windup: reject integration on saturation.
  if(fc.saturated) {fc.rateIntegral=integralBefore;fc.verticalIntegral=verticalBefore;}
  fc.motorOutputs=mixed.fractions.map(thrustFractionToCommand);
  return fc.motorOutputs;
}
