import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import modelConfig from './model_config.json' with { type: 'json' };
export { modelConfig };

// Right-handed model frame: +Y up, +Z forward, +X left. Every length is in metres.
// Small package shapes are illustrative details described in derive_model.py.
export function createModel() {
  const c=modelConfig, r=c.robot, d=c.decks, detail=c.detail;
  const root=new THREE.Group(); root.name='rover';
  const materials={};
  for(const [key,color] of Object.entries(c.palette)) materials[key]=new THREE.MeshStandardMaterial({
    color,metalness:['steel','gold','hub'].includes(key)?1:0,
    roughness:key==='rubber'?.9:['steel','gold','hub'].includes(key)?.38:['pcb','imu'].includes(key)?.4:.55,
  });
  const up=new THREE.Vector3(0,1,0), parts=[];
  function group(name,parent=root,position=[0,0,0]) {const g=new THREE.Group();g.name=name;g.position.fromArray(position);parent.add(g);return g;}
  function mesh(parent,geometry,mat,position=[0,0,0],rotation=null) {
    const m=new THREE.Mesh(geometry,materials[mat]);m.position.fromArray(position);
    if(rotation)m.quaternion.setFromUnitVectors(up,new THREE.Vector3(...rotation).normalize());
    m.castShadow=true;m.receiveShadow=true;parent.add(m);return m;
  }
  function box(parent,size,mat,position) {return mesh(parent,new THREE.BoxGeometry(...size),mat,position);}
  function cylinder(parent,radius,height,mat,position,axis=[0,1,0],segments=12) {
    return mesh(parent,new THREE.CylinderGeometry(radius,radius,height,segments),mat,position,axis);
  }
  function plate(parent,width,length,height,corner,mat,position,holes=[]) {
    const bevel=Math.min(.001,height/4),bevelDepth=Math.min(.0006,height/4),depth=height-2*bevelDepth;
    const s=new THREE.Shape(),x=width/2-bevel,z=length/2-bevel,k=corner;
    s.moveTo(-x+k,-z);s.lineTo(x-k,-z);s.quadraticCurveTo(x,-z,x,-z+k);
    s.lineTo(x,z-k);s.quadraticCurveTo(x,z,x-k,z);s.lineTo(-x+k,z);s.quadraticCurveTo(-x,z,-x,z-k);
    s.lineTo(-x,-z+k);s.quadraticCurveTo(-x,-z,-x+k,-z);
    for(const [a,b,radius] of holes) {const h=new THREE.Path();h.absarc(a,b,radius,0,Math.PI*2,true);s.holes.push(h);}
    const geo=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelSize:bevel,bevelThickness:bevelDepth,bevelSegments:1,steps:1,curveSegments:3});
    geo.rotateX(Math.PI/2);geo.translate(0,depth/2,0);return mesh(parent,geo,mat,position);
  }
  function screw(parent,pos) {cylinder(parent,detail.screw_radius_m,detail.screw_height_m,'steel',pos,[0,1,0],6);}
  function wire(parent,points,color) {mesh(parent,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),12,detail.wire_radius_m,5,false),color);}
  // Merge only within stationary assemblies or each real joint. This cuts draw calls
  // while preserving semantic component markers and the five moving pivot nodes.
  function batch(parent) {
    parent.updateMatrixWorld(true);const byMaterial=new Map(), inv=new THREE.Matrix4().copy(parent.matrixWorld).invert(), meshes=[];
    parent.traverse(node=>{if(node.isMesh){const geo=node.geometry.clone();geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv,node.matrixWorld));geo.deleteAttribute('uv');const list=byMaterial.get(node.material)||[];list.push(geo);byMaterial.set(node.material,list);meshes.push(node);}});
    for(const node of meshes){node.removeFromParent();node.geometry.dispose();}
    let i=0;
    for(const [material,geos] of byMaterial) {const merged=mergeGeometries(geos.map(g=>g.index?g.toNonIndexed():g));const m=new THREE.Mesh(merged,material);m.name=parent.name+'_surface_'+i++;m.castShadow=true;m.receiveShadow=true;parent.add(m);geos.forEach(g=>g.dispose());}
  }
  const chassis=group('chassis');
  // Narrow wheel bays leave space for both tyres and inboard gearbox shafts.
  plate(chassis,r.body_width_m*.79,r.body_length_m,d.thickness_m,d.corner_m,'plate',[0,d.lower_y_m,0]);
  plate(chassis,d.upper_width_m,d.upper_length_m,d.thickness_m,d.corner_m,'plate',[0,d.upper_y_m,0],
    [[-.076,-.081,.004],[.076,-.081,.004],[-.076,.081,.004],[.076,.081,.004],[-.034,.075,.008],[.034,.075,.008]]);
  for(const x of [-.085,.085])for(const z of [-.100,.100]) {
    cylinder(chassis,d.standoff_radius_m,d.upper_y_m-d.lower_y_m,'steel',[x,(d.upper_y_m+d.lower_y_m)/2,z]);
    screw(chassis,[x,d.upper_y_m+d.thickness_m/2+detail.screw_height_m/2,z]);
  }
  const wheels=[],wheelSigns=[];
  for(const [i,label] of ['FL','FR','RL','RR'].entries()) {
    const front=i<2?1:-1,left=i%2===0?1:-1;
    const x=left*r.half_track_m,z=front*r.half_wheelbase_m;
    const motor=group('motor_'+label,chassis,[x-left*.053,r.wheel_radius_m,z]);
    cylinder(motor,c.motor.diameter_m/2,c.motor.can_length_m,'steel',[-left*.012,0,0],[1,0,0]);
    cylinder(motor,c.motor.diameter_m*.52,c.motor.gear_length_m,'hub',[left*.013,0,0],[1,0,0]);
    cylinder(motor,c.motor.diameter_m*.46,c.motor.encoder_length_m,'black',[-left*.031,0,0],[1,0,0]);
    cylinder(motor,c.motor.shaft_radius_m,c.motor.shaft_length_m,'steel',[left*.028,0,0],[1,0,0]);
    box(motor,[.024,.024,detail.bracket_thickness_m],'plate',[0,.003,.015]);
    wire(chassis,[[x-left*.084,.052,z],[x-left*.08,.077,z-front*.02],[left*.042,.09,z*.45],[0,.092,-.05]],'red');
    wire(chassis,[[x-left*.085,.05,z+.004],[x-left*.078,.08,z-front*.025],[left*.039,.095,z*.4],[-.04,.123,.05]],'black');
    const pivot=group('wheel_'+label,root,[x,r.wheel_radius_m,z]);wheels.push(pivot);
    const hand=front*left;wheelSigns.push(hand);pivot.userData={rollerHand:hand,rollerAngle_deg:45,positiveAxis:[1,0,0]};
    cylinder(pivot,c.rollers.hub_radius_m,c.rollers.hub_width_m,'hub',[0,0,0],[1,0,0],16);
    cylinder(pivot,.010,r.wheel_width_m,'steel',[0,0,0],[1,0,0]);
    for(let j=0;j<c.rollers.count;j++) {
      const a=j*2*Math.PI/c.rollers.count,cos=Math.cos(a),sin=Math.sin(a),ring=c.roller_ring_radius_m;
      // Top rollers run toward opposite diagonal corners: an X viewed from above.
      const axis=[Math.SQRT1_2,-hand*sin*Math.SQRT1_2,hand*cos*Math.SQRT1_2];
      const roller=new THREE.LatheGeometry([
        new THREE.Vector2(.003,-c.rollers.length_m/2),new THREE.Vector2(c.rollers.radius_m*.80,-c.rollers.length_m*.32),
        new THREE.Vector2(c.rollers.radius_m,0),new THREE.Vector2(c.rollers.radius_m*.80,c.rollers.length_m*.32),new THREE.Vector2(.003,c.rollers.length_m/2)],8);
      mesh(pivot,roller,'rubber',[0,ring*cos,ring*sin],axis);
      cylinder(pivot,.002,c.rollers.length_m+.004,'steel',[0,ring*cos,ring*sin],axis,6);
      for(const side of [-1,1]) {
        const end=new THREE.Vector3(...axis).multiplyScalar(side*(c.rollers.length_m/2+.002)).add(new THREE.Vector3(0,ring*cos,ring*sin));
        const base=new THREE.Vector3(side*c.rollers.hub_width_m/2,c.rollers.hub_radius_m*cos,c.rollers.hub_radius_m*sin);
        const span=end.clone().sub(base),mid=end.clone().add(base).multiplyScalar(.5);
        cylinder(pivot,detail.screw_radius_m,span.length(),'hub',mid.toArray(),span.toArray(),6);
      }
      for(const side of [-1,1])cylinder(pivot,.002,.003,'steel',[side*c.rollers.hub_width_m/2,.020*cos,.020*sin],[1,0,0],6);
    }
    batch(pivot);
  }
  const battery=group('battery_pack',chassis,c.battery.position_m);
  plate(battery,c.battery.size_m[0],c.battery.size_m[2],c.battery.size_m[1],.004,'black',[0,0,0]);
  for(const z of [-.025,.025])box(battery,[c.battery.size_m[0]+.002,c.battery.size_m[1]+.002,.009],'red',[0,0,z]);
  const pi=group('raspberry_pi_5',chassis,c.placement.pi_m);parts.push(pi);
  const piHoles=[];for(const x of [-1,1])for(const z of [-1,1])piHoles.push([x*c.pi.hole_pitch_m[1]/2,z*c.pi.hole_pitch_m[0]/2,.00135]);
  plate(pi,c.pi.width_m,c.pi.length_m,c.placement.board_thickness_m,.003,'pcb',[0,0,0],piHoles);
  box(pi,[.014,.002,.014],'steel',[-.003,.002,0]);
  box(pi,[.011,.0018,.011],'black',[.010,.002,.019]);
  box(pi,[.012,.0018,.009],'black',[.009,.002,-.017]);
  for(const x of [-.019,0,.019]) {box(pi,[.014,detail.pi_ports_height_m,.018],'steel',[x,.008,-.037]);box(pi,[.010,.009,.001],'black',[x,.008,-.0465]);}
  box(pi,[.005,detail.header_height_m,.051],'black',[-.023,.004,.005]);
  for(let j=0;j<20;j++)for(const x of [-.024,-.0215])cylinder(pi,.00045,.008,'gold',[x,.007,-.019+j*.00254],undefined,5);
  for(const [x,z] of piHoles)screw(pi,[x,.002,z]);
  for(const z of [-.008,.005])box(pi,[.006,.003,.009],'steel',[.028,.002,z]);
  const pico=group('raspberry_pi_pico',chassis,c.placement.pico_m);parts.push(pico);
  plate(pico,c.pico.width_m,c.pico.length_m,c.pico.thickness_m,.001,'pcb',[0,0,0]);
  box(pico,[.007,.0015,.007],'black',[0,.0016,0]);box(pico,[.008,.003,.006],'steel',[0,.002,.024]);
  box(pico,[.004,.002,.003],'white',[0,.002,.014]);
  for(let j=0;j<20;j++)for(const side of [-1,1]) {
    cylinder(pico,.00085,.0004,'gold',[side*c.pico.pin_row_m/2,.0008,(j-9.5)*c.pico.pin_pitch_m],undefined,6);
    box(pico,[.0007,.005,.0007],'steel',[side*c.pico.pin_row_m/2,.003,(j-9.5)*c.pico.pin_pitch_m]);
  }
  const imu=group('bno055_breakout',chassis,c.imu.position_m);parts.push(imu);
  plate(imu,c.imu.size_m[0],c.imu.size_m[2],c.imu.size_m[1],.001,'imu',[0,0,0]);
  box(imu,[.0052,.001,.0038],'black',[0,.002,0]);
  for(let j=0;j<6;j++)cylinder(imu,.0008,.005,'gold',[-.007,.003,(j-2.5)*.00254],undefined,5);
  for(const side of [-1,1])screw(imu,[side*.007,.002,-.010]);
  const lidar=group('rplidar_c1',chassis,c.placement.lidar_m);parts.push(lidar);
  plate(lidar,c.lidar.width_m,c.lidar.width_m,c.lidar.base_height_m,.007,'black',[0,c.lidar.base_height_m/2,0]);
  for(const x of [-1,1])for(const z of [-1,1])screw(lidar,[x*c.lidar.mounting_pitch_m/2,c.lidar.base_height_m+.001,z*c.lidar.mounting_pitch_m/2]);
  const head=group('lidar_head',root,[0,c.placement.lidar_m[1]+c.lidar.base_height_m,0]);
  const headHeight=c.lidar.height_m-c.lidar.base_height_m;
  cylinder(head,detail.lidar_head_radius_m,headHeight-.0015,'black',[0,(headHeight-.0015)/2,0],undefined,24);
  cylinder(head,detail.lidar_head_radius_m*.96,.0015,'plate',[0,headHeight-.00075,0],undefined,24);
  box(head,[.010,.005,.001],'red',[0,c.lidar.optical_height_m-c.lidar.base_height_m,detail.lidar_head_radius_m]);
  batch(head);
  wire(chassis,[[.022,.138,-.015],[.039,.141,-.027],[.034,.143,-.048],[.025,.139,-.060]],'black');
  wire(chassis,[[-.024,.143,-.03],[-.043,.146,-.01],[-.05,.142,.019],[-.062,.139,.03]],'white');
  wire(chassis,[[.054,.138,.05],[.041,.141,.064],[-.031,.141,.068],[-.055,.139,.055]],'red');
  for(const x of [-.043,.039])box(chassis,[.005,.004,.010],'black',[x,.141,-.01]);
  // Small front marker makes heading visible without inventing a sensor.
  box(chassis,[.026,.001,.006],'white',[0,d.lower_y_m+.003,r.body_length_m/2-.014]);
  batch(chassis);
  root.userData={description:'Parts-based reconstruction; chassis, motors, wheels, placement and colours are estimates.',parts:['4 mecanum wheels / 32 rollers','4 encoder gearmotors','2 chassis decks','Raspberry Pi 5','Pico RP2040','BNO055 breakout','battery pack','RPLIDAR C1','cable bundles'],frame:'+Y up / +Z forward / metres'};
  function update(wheelAngles=[0,0,0,0],lidarAngle=0) {wheels.forEach((w,i)=>w.rotation.x=wheelAngles[i]);head.rotation.y=lidarAngle;}
  function dispose(){const gs=new Set();root.traverse(o=>{if(o.isMesh)gs.add(o.geometry);});gs.forEach(g=>g.dispose());Object.values(materials).forEach(m=>m.dispose());}
  return {root,wheels,head,update,dispose,wheelSigns};
}
