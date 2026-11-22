import * as THREE from 'three';
import { GEOMETRY as G, APPEARANCE as A } from './parameters.js';
import { rad } from './kinematics.js';

// Photo reconstruction, not source CAD. SI inputs and evidence: parameters.js / REALISM.md.
// +Z up, +X straight reach. Pitch axes remain local +Y, with -q rotation.
export function createArm() {
  const root = new THREE.Group(); root.name = 'arm_root';
  const materials = {
    blue: new THREE.MeshStandardMaterial({color:A.blue_srgb, roughness:0.52, metalness:0}),
    black: new THREE.MeshStandardMaterial({color:A.black_srgb, roughness:0.56, metalness:0}),
    seam: new THREE.MeshStandardMaterial({color:0x07090b, roughness:0.6, metalness:0}),
    steel: new THREE.MeshStandardMaterial({color:0xaeb6bd, roughness:0.38, metalness:1}),
    redCap: new THREE.MeshStandardMaterial({color:0x9b2945, roughness:0.48, metalness:0}),
    orange: new THREE.MeshStandardMaterial({color:0xe68c38, roughness:0.58}),
    red: new THREE.MeshStandardMaterial({color:0xa52d25, roughness:0.58}),
    brown: new THREE.MeshStandardMaterial({color:0x423027, roughness:0.58}),
    tie: new THREE.MeshStandardMaterial({color:0xdad8cb, roughness:0.65}),
  };
  const {blue,black,seam,steel,redCap,tie}=materials;
  function group(parent,name,at=[0,0,0]) {
    const node=new THREE.Group(); node.name=name; node.position.fromArray(at); parent.add(node); return node;
  }
  function mesh(parent,geometry,material,at=[0,0,0]) {
    const node=new THREE.Mesh(geometry,material); node.position.fromArray(at);
    node.castShadow=node.receiveShadow=true; parent.add(node); return node;
  }
  function box(parent,size,at,mat=black) {return mesh(parent,new THREE.BoxGeometry(...size),mat,at);}
  function cylinder(parent,r,length,at,mat=blue,axis='y',segments=16) {
    const node=mesh(parent,new THREE.CylinderGeometry(r,r,length,segments),mat,at);
    if(axis==='z')node.rotation.x=Math.PI/2;
    if(axis==='x')node.rotation.z=Math.PI/2;
    return node;
  }
  function hole(shape,x,z,r) {
    const h=new THREE.Path();h.absarc(x,z,r,0,Math.PI*2,true);shape.holes.push(h);
  }
  function servoWindow(shape,x,z) {
    const points=roundedRect(A.servoLength_m+0.001,A.servoWidth_m+0.001,0.002).getPoints(2);
    shape.holes.push(new THREE.Path(points.reverse().map(p=>new THREE.Vector2(p.x+x,p.y+z))));
  }
  // Profile coordinates are x/z; extrusion thickness is centred on y.
  function profile(parent,shape,depth,at,mat=blue,bevel=A.edgeChamfer_m) {
    const geo=new THREE.ExtrudeGeometry(shape,{depth:depth-2*bevel,steps:1,curveSegments:shape.userData?.curveSegments??4,
      bevelEnabled:bevel>0,bevelThickness:bevel,bevelSize:bevel,bevelSegments:1});
    geo.translate(0,0,-(depth-2*bevel)/2);geo.rotateX(Math.PI/2);
    return mesh(parent,geo,mat,at);
  }
  function outline(points) {
    const shape=new THREE.Shape();points.forEach(([x,z],i)=>i?shape.lineTo(x,z):shape.moveTo(x,z));shape.closePath();return shape;
  }
  function roundedRect(w,h,r) {
    const s=new THREE.Shape(),x=-w/2,z=-h/2;
    s.moveTo(x+r,z);s.lineTo(x+w-r,z);s.quadraticCurveTo(x+w,z,x+w,z+r);
    s.lineTo(x+w,z+h-r);s.quadraticCurveTo(x+w,z+h,x+w-r,z+h);
    s.lineTo(x+r,z+h);s.quadraticCurveTo(x,z+h,x,z+h-r);
    s.lineTo(x,z+r);s.quadraticCurveTo(x,z,x+r,z);s.userData={curveSegments:2};return s;
  }
  function shellBox(parent,size,at,mat=blue) {
    return profile(parent,roundedRect(size[0],size[2],Math.min(0.004,size[0]/4,size[2]/4)),size[1],at,mat);
  }
  function screw(parent,at,axis='y',radius=0.0024) {
    cylinder(parent,radius,0.0012,at,steel,axis,8);
    const mark=box(parent,[radius*1.3,0.0005,0.0006],at,seam);
    if(axis==='y')mark.position.y+=0.00075;
    if(axis==='z'){mark.rotation.x=Math.PI/2;mark.position.z+=0.00075;}
  }
  function ring(parent,r,inner,depth,at,mat=blue,axis='y') {
    const shape=new THREE.Shape();shape.absarc(0,0,r,0,Math.PI*2,false);hole(shape,0,0,inner);
    const node=profile(parent,shape,depth,at,mat,0.0005);
    if(axis==='z')node.rotation.x=Math.PI/2;
    return node;
  }
  function lead(parent,points,mat,radius=0.0009) {
    const curve=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    return mesh(parent,new THREE.TubeGeometry(curve,10,radius,5,false),mat);
  }
  function ribbon(parent,points) {
    [materials.brown,materials.red,materials.orange].forEach((mat,i)=>
      lead(parent,points.map(([x,y,z])=>[x,y+(i-1)*0.0018,z]),mat));
  }
  function servo(parent,name,at,{rotation=0,side=1,cap=black}={}) {
    const body=group(parent,name,at);body.rotation.y=rotation;body.rotation.x=side<0?Math.PI:0;
    const length=A.servoLength_m,width=A.servoWidth_m,depth=A.servoDepth_m;
    shellBox(body,[length,depth-0.014,width],[0.011,depth/2+0.007,0],black);
    box(body,[length+0.009,0.003,width],[0.011,0.01,0],black);
    shellBox(body,[length,0.013,width],[0.011,0.009,0],cap);
    box(body,[length,0.0007,width+0.0005],[0.011,depth-0.005,0],seam);
    cylinder(body,0.006,0.005,[0,0.0005,0],steel);
    for(const x of [-0.006,0.028])for(const z of [-0.007,0.007])screw(body,[x,depth+0.003,z],'y',0.0015);
    return body;
  }
  function horn(parent,at) {
    ring(parent,0.013,0.003,0.003,at,black);
    for(const x of [-0.009,0.009])screw(parent,[at[0]+x,at[1]+0.002,at[2]],'y',0.0017);
    screw(parent,[at[0],at[1]+0.002,at[2]]);
  }
  // Lower drum is fixed. Slots are open between wall sectors, with a recessed interior.
  cylinder(root,G.baseRadius_m-0.002,0.028,[0,0,0.014],black,'z',48);
  cylinder(root,G.baseRadius_m,0.013,[0,0,0.0785],black,'z',48);
  cylinder(root,G.baseRadius_m-0.008,0.045,[0,0,0.049],seam,'z',40);
  for(let i=0;i<32;i++) {
    const geo=new THREE.CylinderGeometry(G.baseRadius_m,G.baseRadius_m,0.043,3,1,true,
      i*Math.PI*2/32,Math.PI*2/32*0.57);
    const wall=mesh(root,geo,black,[0,0,0.0495]);wall.rotation.x=Math.PI/2;
  }
  ring(root,G.baseRadius_m,G.baseRadius_m-0.006,0.004,[0,0,0.029],black,'z');
  // Concealed NEMA-17 uses a cited nominal envelope, not a recovered part number.
  box(root,[A.nemaFace_m,A.nemaFace_m,A.nemaLength_m],[0,0,0.035],black);
  box(root,[A.nemaFace_m,A.nemaFace_m,0.006],[0,0,0.062],steel);
  cylinder(root,A.shaftDiameter_m/2,0.017,[0,0,0.073],steel,'z',12);
  for(const angle of [35,145,215,325]) {
    const a=rad(angle),at=[Math.cos(a)*(G.baseRadius_m+0.002),Math.sin(a)*(G.baseRadius_m+0.002),0.072];
    ring(root,0.006,0.0022,0.015,at,black,'z');
  }
  const yaw=group(root,'base_yaw');
  const lidProfile=[[0,0],[G.baseRadius_m-0.001,0],[G.baseRadius_m+0.001,0.002],
    [G.baseRadius_m+0.001,0.013],[G.baseRadius_m-0.001,0.015],[0,0.015]].map(p=>new THREE.Vector2(...p));
  const lid=mesh(yaw,new THREE.LatheGeometry(lidProfile,48),black,[0,0,G.baseHeight_m+0.003]);lid.rotation.x=Math.PI/2;
  shellBox(yaw,[0.052,0.083,0.024],[0,0,0.11],black);
  for(const side of [-1,1]) {
    const cheek=roundedRect(0.070,0.068,0.030);hole(cheek,0,0.009,0.004);
    profile(yaw,cheek,0.016,[0,side*0.040,0.121]);
    servo(yaw,`shoulder_servo_${side<0?'left':'right'}`,[0,side*0.049,G.shoulderHeight_m],{rotation:Math.PI/2,side,cap:redCap});
  }
  const shoulder=group(yaw,'shoulder_pitch',[0,0,G.shoulderHeight_m]);
  // The folded photos show staggered fork cheeks across the common transverse axle.
  // The offsets are visual estimates; pitch origins remain on the same FK axes.
  const upperShell=group(shoulder,'upper_shell',[0,0.024,0]);
  function linkShape(length,width,window=false) {
    const r=width/2,s=new THREE.Shape();
    s.moveTo(0,-r);s.lineTo(length-0.025,-r);s.lineTo(length+0.005,-r*0.88);
    s.absarc(length,0,r,-Math.PI/2,Math.PI/2,false);
    s.lineTo(length*0.64,r);s.lineTo(length*0.55,r*0.83);s.lineTo(0,r);
    s.absarc(0,0,r,Math.PI/2,Math.PI*1.5,false);
    for(const x of [0,length])hole(s,x,0,0.006);
    if(window)servoWindow(s,length-0.030,0);
    for(const x of [length*0.34,length*0.55])hole(s,x,-r*0.48,0.0025);
    for(const z of [-0.015,0.015])hole(s,length,z,0.0023);
    return s;
  }
  for(const side of [-1,1]) {
    profile(upperShell,linkShape(G.upperArm_m,G.upperWidth_m,side>0),G.plateThickness_m,[0,side*A.upperHalfSpan_m,0]);
    horn(upperShell,[0,side*(A.upperHalfSpan_m+0.010),0]);
    for(const z of [-0.015,0.015])screw(upperShell,[G.upperArm_m,side*(A.upperHalfSpan_m+0.010),z]);
  }
  shellBox(upperShell,[0.039,0.100,0.020],[G.upperArm_m*0.58,0,-0.021]);
  cylinder(shoulder,0.034,0.132,[G.upperArm_m,0,0],blue,'y',24);
  servo(upperShell,'elbow_servo',[G.upperArm_m-0.019,0.016,0],{rotation:Math.PI});
  ribbon(upperShell,[[G.upperArm_m-0.048,0.062,0],[G.upperArm_m-0.025,0.067,0.035],
    [0.1,0.068,0.040],[0.045,0.066,0.008],[0,0.071,-0.022]]);
  shellBox(upperShell,[0.004,0.008,0.004],[0.1,0.068,0.040],tie);
  shellBox(upperShell,[0.004,0.008,0.004],[0.045,0.066,0.008],tie);
  ribbon(upperShell,[[0,-0.064,-0.020],[0.070,-0.064,0.045],[0.110,-0.064,0.035],
    [0.100,-0.065,-0.020],[0.035,-0.064,-0.031]]);
  shellBox(upperShell,[0.004,0.008,0.004],[0.070,-0.064,0.045],tie);
  const elbow=group(shoulder,'elbow_pitch',[G.upperArm_m,0,0]);
  const forearmShell=group(elbow,'forearm_shell',[0,-0.024,0]);
  function forkShape(window=false) {
    const s=new THREE.Shape(),r=G.forearmWidth_m/2;
    s.moveTo(0,-r);s.lineTo(G.forearm_m+0.016,-r);s.lineTo(G.forearm_m+0.016,r);
    s.lineTo(0,r);s.absarc(0,0,r,Math.PI/2,Math.PI*1.5,false);
    hole(s,0,0,0.008);
    if(window)servoWindow(s,0.038,0);
    for(const z of [-0.014,0,0.014])hole(s,G.forearm_m+0.005,z,0.0021);
    for(const z of [-0.017,0.017])hole(s,0,z,0.0022);
    return s;
  }
  for(const side of [-1,1]) {
    profile(forearmShell,forkShape(side>0),0.013,[0,side*A.forearmHalfSpan_m,0]);
    for(const z of [-0.017,0.017])screw(forearmShell,[0,side*(A.forearmHalfSpan_m+0.007),z]);
  }
  shellBox(forearmShell,[0.023,0.079,0.070],[G.forearm_m-0.004,0,0]);
  servo(forearmShell,'wrist_pitch_servo',[0.027,0.002,0]);
  ribbon(forearmShell,[[0.065,0.049,0],[0.075,0.052,0.043],[0.110,0.051,0.033],[G.forearm_m,0.044,0]]);
  shellBox(forearmShell,[0.004,0.009,0.005],[0.110,0.051,0.033],tie);
  const wrist=group(elbow,'wrist_pitch',[G.forearm_m,0,0]);
  for(const side of [-1,1]) {
    const s=roundedRect(0.060,0.046,0.014);hole(s,-0.017,0,0.005);
    profile(wrist,s,0.009,[0.017,side*0.024,0]);
    horn(wrist,[0,side*0.030,0]);
  }
  const rollServo=servo(wrist,'wrist_roll_servo',[0.045,0,0]);rollServo.rotation.z=Math.PI/2;
  const roll=group(wrist,'wrist_roll');
  cylinder(roll,0.023,0.016,[0.044,0,0],blue,'x');
  shellBox(roll,[0.025,0.074,0.014],[0.055,0,0]);
  const gripServo=servo(roll,'grip_servo',[0.059,0,0.010]);gripServo.rotation.x=Math.PI/2;
  ribbon(wrist,[[0.035,0.027,-0.028],[0.02,0.04,-0.031],[-0.023,0.040,-0.022]]);
  const fingers=[];
  for(const side of [-1,1]) {
    const finger=group(roll,`grip_${side<0?'left':'right'}`,[0.060,side*0.015,0]);fingers.push(finger);
    const jaw=outline([[0,-0.017],[0.035,-0.023],[0.065,-0.016],[0.089,-0.003],
      [0.100,0.010],[0.100,0.015],[0.087,0.013],[0.063,0.005],[0.035,0.003],[0,0.008]]);
    hole(jaw,0,0,0.003);
    const body=profile(finger,jaw,0.023,[0,0,0]);body.rotation.x=side*Math.PI/2;
    for(let i=0;i<9;i++) {
      const x=0.037+i*0.006,z=0.003+Math.max(0,x-0.058)*0.33;
      const tooth=profile(finger,outline([[-0.002,0],[0.002,0],[0,0.0035]]),0.021,[x,-side*z,0],blue,0);
      tooth.rotation.x=side*Math.PI/2;
    }
    cylinder(finger,0.014,0.021,[0,0,0],blue,'z');
    for(let i=0;i<14;i++) {
      const a=i*Math.PI*2/14;
      const tooth=box(finger,[0.004,0.003,0.021],[Math.cos(a)*0.014,Math.sin(a)*0.014,0],blue);tooth.rotation.z=a;
    }
    screw(finger,[0,0,0.0115],'z');
    const link=profile(finger,roundedRect(0.033,0.006,0.003),0.003,[0.010,side*0.010,0.016],blue,0.0004);
    link.rotation.x=Math.PI/2;link.rotation.z=side*0.3;
    screw(finger,[0.024,side*0.014,0.018],'z',0.0018);
  }
  const toolCentre=group(roll,'tool_centre',[G.tool_m,0,0]);
  for(const side of [-1,1])ribbon(yaw,[[0.007,side*0.079,0.11],[-0.023,side*0.083,0.12],[-0.049,side*0.078,0.10],[-0.063,side*0.048,0.083]]);
  for(let i=0;i<5;i++)lead(root,[[-0.075,0.02+i*0.002,0.076],[-0.088,0.028+i*0.002,0.055],
    [-0.087,0.055+i*0.002,0.022],[-0.07,0.065+i*0.002,0.006]],black,0.0011);
  shellBox(root,[0.005,0.014,0.004],[-0.088,0.034,0.053],tie);
  shellBox(root,[0.005,0.014,0.004],[-0.087,0.062,0.024],tie);
  // Batch by material inside each rigid node. No per-frame geometry work.
  function batch(node) {
    for(const child of [...node.children])if(!child.isMesh)batch(child);
    const sets=new Map();
    for(const child of [...node.children])if(child.isMesh) {
      child.updateMatrix();const geo=child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone();geo.applyMatrix4(child.matrix);
      if(!sets.has(child.material))sets.set(child.material,[]);sets.get(child.material).push(geo);
      child.geometry.dispose();node.remove(child);
    }
    for(const [material,geometries] of sets) {
      const total=geometries.reduce((n,g)=>n+g.attributes.position.count,0),merged=new THREE.BufferGeometry();
      for(const attribute of ['position','normal']) {
        const array=new Float32Array(total*3);let offset=0;
        for(const geo of geometries){array.set(geo.attributes[attribute].array,offset);offset+=geo.attributes[attribute].array.length;}
        merged.setAttribute(attribute,new THREE.BufferAttribute(array,3));
      }
      const part=mesh(node,merged,material);part.name=`${node.name}_${Object.keys(materials).find(k=>materials[k]===material)}`;
      geometries.forEach(g=>g.dispose());
    }
  }
  batch(root);
  return {root,joints:{yaw,shoulder,elbow,wrist,roll,fingers,toolCentre},
    update(q) {
      yaw.rotation.z=rad(q[0]);shoulder.rotation.y=-rad(q[1]);
      elbow.rotation.y=-rad(q[2]);wrist.rotation.y=-rad(q[3]);roll.rotation.x=rad(q[4]);
      const gap=G.maxJawGap_m*q[5]/90;
      // Fixed centres keep the toothed sectors engaged. Match the requested tip gap.
      // This coupling is illustrative, not a recovered transmission ratio.
      const opening=Math.atan2(0.015,0.100)+Math.asin((gap/2-0.015)/Math.hypot(0.100,0.015));
      fingers.forEach((f,i)=>{f.rotation.z=(i===0?-1:1)*opening;});
    },
  };
}
