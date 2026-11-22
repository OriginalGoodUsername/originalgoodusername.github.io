// Keep the existing sensor, kinematics and log-odds engine off the rendering thread.
// Work is demand-driven: no timers, polling or autonomous loop in this worker.
import { createSimulation, stepSimulation } from './engine.js';
let sim=createSimulation();
globalThis.onmessage=({data})=>{
  try {
    if(data.type==='replace') {
      sim=data.state;
      if(sim.scanPacked){
        const packed=sim.scanPacked;sim.scan=[];
        for(let i=0;i<packed.length;i+=7)sim.scan.push({angle_rad:packed[i],range_m:packed[i+1],hit:Boolean(packed[i+2]),valid:Boolean(packed[i+3]),origin:{x:packed[i+4],y:packed[i+5],yaw:packed[i+6]}});
        delete sim.scanPacked;
      }
      globalThis.postMessage({type:'replaced',epoch:data.epoch});return;
    }
    stepSimulation(sim,data.command,data.dt_s);
    // Transfer copies of the map buffers. The engine retains its authoritative map.
    const grid={...sim.grid,logOdds:sim.grid.logOdds.slice(),seen:sim.grid.seen.slice()};
    // Numeric scan packets avoid reconstructing a thousand small objects on the
    // UI thread per reply. Float64 preserves the engine's values without rounding.
    const scanPacked=new Float64Array(sim.scan.length*7);
    sim.scan.forEach((ray,index)=>{const i=index*7;scanPacked[i]=ray.angle_rad;scanPacked[i+1]=ray.range_m;scanPacked[i+2]=Number(ray.hit);scanPacked[i+3]=Number(ray.valid);scanPacked[i+4]=ray.origin.x;scanPacked[i+5]=ray.origin.y;scanPacked[i+6]=ray.origin.yaw;});
    const {layout,scan,...state}=sim;
    globalThis.postMessage({type:'state',epoch:data.epoch,state:{...state,grid,scanPacked}},[grid.logOdds.buffer,grid.seen.buffer,scanPacked.buffer]);
  } catch(error) {globalThis.postMessage({type:'error',epoch:data.epoch,message:error.message});}
};
