import { castRay } from './lidar.js';
import modelConfig from './model_config.json' with { type: 'json' };

/** Simple obstacle avoidance for presentation. This is not the project's ROS navigation. */
export function autoCommand(sim) {
  const c=modelConfig.scene;
  const front=castRay(sim.layout,sim.pose,sim.pose.yaw).range_m;
  const left=castRay(sim.layout,sim.pose,sim.pose.yaw+.65).range_m;
  const right=castRay(sim.layout,sim.pose,sim.pose.yaw-.65).range_m;
  if(front<c.auto_clearance_m||sim.blocked)return {forward:0,left:0,turn:(left>=right?1:-1)*c.auto_turn};
  return {forward:c.auto_speed,left:0,turn:left<c.auto_clearance_m?-.25:right<c.auto_clearance_m?.25:0};
}
