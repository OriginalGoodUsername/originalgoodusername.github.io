import * as THREE from 'three';
import { GEOMETRY as G, PARTS, COLOURS as C } from './parameters.js';
import { servoToCurl } from './mapping.js';

// Photo-based model with estimated geometry. All lengths are metres.
export function createHand() {
  const root=new THREE.Group();root.name='hand_assembly';
  function material(name,color,roughness=.55,metalness=0) {
    const m=new THREE.MeshStandardMaterial({color,roughness,metalness});m.name=name;return m;
  }
  const purple=material('purple_PLA',C.purple),black=material('black_plastic',C.black);
  const metal=material('steel',C.metal,.36,1),blue=material('blue_servo',C.blueServo);
  const pcb=material('blue_PCB',C.pcb,.4),redPcb=material('red_PCB',C.redPcb,.4);
  const orange=material('orange_lead',C.orange,.7),red=material('red_lead',C.red,.7);
  const brown=material('brown_lead',C.brown,.7),cord=material('tendon',C.tendon,.8);
  const pale=material('connector','#a19c8e',.65),gold=material('header_brass','#b39a5b',.35,1);
  function group(parent,name,at=[0,0,0],moving=false) {
    const n=new THREE.Group();n.name=name;n.position.fromArray(at);n.userData.articulated=moving;parent.add(n);return n;
  }
  function mesh(parent,geometry,mat,at=[0,0,0]) {
    const n=new THREE.Mesh(geometry,mat);n.position.fromArray(at);n.castShadow=n.receiveShadow=true;parent.add(n);return n;
  }
  function shapeMesh(parent,shape,depth,at,mat=purple,bevel=.0008) {
    const geo=new THREE.ExtrudeGeometry(shape,{depth:depth-2*bevel,bevelEnabled:true,
      bevelThickness:bevel,bevelSize:bevel,bevelSegments:1,curveSegments:2,steps:1});
    geo.translate(0,0,-depth/2+bevel);return mesh(parent,geo,mat,at);
  }
  function box(parent,size,at,mat=purple,r=.0008) {
    const [w,h,d]=size;if(!r)return mesh(parent,new THREE.BoxGeometry(w,h,d),mat,at);
    r=Math.min(r,w/5,h/5,d/5);
    const s=new THREE.Shape();s.moveTo(-w/2+r,-h/2);s.lineTo(w/2-r,-h/2);
    s.quadraticCurveTo(w/2,-h/2,w/2,-h/2+r);s.lineTo(w/2,h/2-r);
    s.quadraticCurveTo(w/2,h/2,w/2-r,h/2);s.lineTo(-w/2+r,h/2);
    s.quadraticCurveTo(-w/2,h/2,-w/2,h/2-r);s.lineTo(-w/2,-h/2+r);
    s.quadraticCurveTo(-w/2,-h/2,-w/2+r,-h/2);
    return shapeMesh(parent,s,d,at,mat,r/2);
  }
  function cylinder(parent,r,h,at,mat=purple,axis='y',top=r,sides=12) {
    const n=mesh(parent,new THREE.CylinderGeometry(top,r,h,sides),mat,at);
    if(axis==='x')n.rotation.z=Math.PI/2;if(axis==='z')n.rotation.x=Math.PI/2;return n;
  }
  function wire(parent,points,mat=cord,r=.00055,steps=12) {
    return mesh(parent,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p))),steps,r,5,false),mat);
  }
  function screw(parent,at,axis='z',r=.0017) {
    cylinder(parent,r,.0014,at,metal,axis,r,6);
    const p=[...at];p[axis==='x'?0:axis==='y'?1:2]+=.0008;
    disc(parent,r*.43,p,black,axis,6);
  }
  function disc(parent,r,at,mat,axis='y',sides=8) {
    const n=mesh(parent,new THREE.CircleGeometry(r,sides),mat,at);
    if(axis==='y')n.rotation.x=-Math.PI/2;if(axis==='x')n.rotation.y=Math.PI/2;return n;
  }
  function bundle(parent,points) {
    [brown,red,orange].forEach((mat,i)=>wire(parent,points.map(p=>[p[0]+(i-1)*.0015,p[1],p[2]]),mat,.00065));
  }
  // Hollow tapered shell, open at the front, with a real lower cable outlet.
  function shell(profile,start,end) {
    const segments=28,positions=[];
    function p(row,step,inside) {
      const [radius,y]=profile[row],a=start+(end-start)*step/segments,r=radius-(inside?G.shellWall_m:0);
      return [r*Math.sin(a),y,r*.82*Math.cos(a)];
    }
    function quad(a,b,c,d,reverse=false) {positions.push(...(reverse?[a,c,b,a,d,c]:[a,b,c,a,c,d]).flat());}
    for(let row=0;row<profile.length-1;row++)for(let step=0;step<segments;step++)
      for(const inside of [false,true])quad(p(row,step,inside),p(row+1,step,inside),p(row+1,step+1,inside),p(row,step+1,inside),!inside);
    for(const row of [0,profile.length-1])for(let step=0;step<segments;step++)
      quad(p(row,step,false),p(row,step+1,false),p(row,step+1,true),p(row,step,true),row===0);
    for(const step of [0,segments])for(let row=0;row<profile.length-1;row++)
      quad(p(row,step,false),p(row,step,true),p(row+1,step,true),p(row+1,step,false),step===0);
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.computeVertexNormals();
    // Smooth the elliptical walls while keeping the rim/cut faces flat.
    const normal=geo.attributes.normal;
    for(let row=0;row<profile.length-1;row++)for(let step=0;step<segments;step++)for(let inside=0;inside<2;inside++) {
      const offset=((row*segments+step)*2+inside)*6;
      const slope=(profile[row+1][0]-profile[row][0])/(profile[row+1][1]-profile[row][1]);
      for(let j=0;j<6;j++) {
        const index=offset+j,x=positions[index*3],z=positions[index*3+2];
        const a=Math.atan2(x,z/.82),n=new THREE.Vector3(Math.sin(a),-slope,Math.cos(a)/.82).normalize().multiplyScalar(inside?-1:1);
        normal.setXYZ(index,n.x,n.y,n.z);
      }
    }
    return mesh(root,geo,purple);
  }
  group(root,'forearm_shell');
  shell([[.027,0],[.032,.012],[.037,.030],[.040,.046]],.26,Math.PI*2-.26);
  shell([[.032,.014],[.037,.030],[.040,.046]],-.26,.26);
  shell([[.040,.046],[.039,.070],[.035,.112],[.029,.157]],1.13,Math.PI*2-1.13);
  for(const side of [-1,1])wire(root,[[side*.036,.046,.014],[side*.035,.070,.013],
    [side*.032,.112,.012],[side*.026,.157,.010]],purple,.0012,16);
  const lip=mesh(root,new THREE.TorusGeometry(.039,.0011,5,36),purple,[0,.046,0]);
  lip.rotation.x=Math.PI/2;lip.scale.y=.82;
  function servo(parent,name,at,micro=false,reverse=false) {
    const n=group(parent,name,at);if(reverse)n.rotation.y=Math.PI;
    const [w,h,d]=micro?PARTS.microServo_m:PARTS.standardServo_m,mat=micro?blue:black;
    n.userData.part='servo';n.userData.envelope_m=[w,h,d];
    box(n,[w,h,d],[0,0,0],mat,.0012);
    // Hidden cases retain their size but omit unseen screw and shaft detail.
    if(reverse||name==='wrist_servo')return n;
    box(n,[w+.006,.004,d],[0,h*.27,0],mat);
    box(n,[w+.001,.0015,d+.001],[0,-h*.27,0],mat,.0003);
    for(const x of [-w/2-.002,w/2+.002])for(const y of [-.002,.003])screw(n,[x,h*.27+y,d/2+.0008],'z',micro?.001:.0015);
    cylinder(n,micro?.0035:.0055,.003,[w*.25,h/2+.001,0],mat);
    cylinder(n,micro?.002:.003,.004,[w*.25,h/2+.003,0],metal);return n;
  }
  // Four finger servos in the bay: rear two are a labelled placement estimate.
  servo(root,'finger_servo_index',[0,.121,.004]);
  servo(root,'finger_servo_middle',[0,.069,.008]);
  servo(root,'finger_servo_ring',[0,.121,-.017],false,true);
  servo(root,'finger_servo_pinky',[0,.069,-.013],false,true);
  const wristServo=servo(root,'wrist_servo',[0,.143,-.010],true);
  wristServo.userData.hidden_placement_estimate=true;
  cylinder(root,.030,.018,[0,.156,0],black,'y',.025,32);
  const wrist=group(root,'wrist_axial',[0,G.wristHeight_m,0],true);
  cylinder(wrist,.025,.007,[0,0,0],black,'y',.024,32);
  const palm=new THREE.Shape();palm.moveTo(-.021,.004);palm.lineTo(.021,.004);
  palm.quadraticCurveTo(.032,.015,.035,.040);palm.lineTo(.039,.068);
  palm.quadraticCurveTo(.039,.081,.028,.083);palm.lineTo(-.029,.083);
  palm.quadraticCurveTo(-.040,.080,-.039,.068);palm.lineTo(-.034,.031);
  palm.quadraticCurveTo(-.030,.014,-.021,.004);
  shapeMesh(wrist,palm,G.palmDepth_m,[0,0,0],black,.0014);
  box(wrist,[.009,.051,.029],[-.038,.055,0],black,.0015);
  servo(wrist,'finger_servo_thumb',[-.027,.034,.018],true);
  box(wrist,[.030,.007,.022],[-.029,.014,.018],purple,.0015);
  const fingerJoints=[],digitNames=['thumb','index','middle','ring','pinky'];
  for(let i=0;i<5;i++) {
    const base=group(wrist,`${digitNames[i]}_mount`);
    if(i===0){base.position.set(-.037,.022,.018);base.rotation.z=1.15;}
    else {base.position.set((i-2.5)*.0195,.083-(i===4?.007:i===3?.009:0),0);base.rotation.z=[0,.18,.035,-.04,-.32][i];}
    if(i>0)box(base,[.018,.014,.026],[0,-.004,0],black,.002);
    let parent=base;const joints=[];
    G.fingerLengths_m[i].forEach((length,j)=>{
      const joint=group(parent,`${digitNames[i]}_joint_${j}`,[0,j?G.fingerLengths_m[i][j-1]+G.jointGap_m:0,0],true);
      joints.push(joint);const w=G.fingerWidth_m*(i===0?1.08:1),d=G.fingerDepth_m;
      // Forked base and rounded profile; bores open on the END, not the broad face.
      const s=new THREE.Shape();s.moveTo(-w/2,.003);s.lineTo(-w/2,length-.004);
      s.quadraticCurveTo(-w/2,length,-w/2+.004,length);s.lineTo(w/2-.004,length);
      s.quadraticCurveTo(w/2,length,w/2,length-.004);s.lineTo(w/2,.003);
      s.lineTo(.0017,.003);s.lineTo(.0017,.009);s.lineTo(-.0017,.009);s.lineTo(-.0017,.003);s.closePath();
      shapeMesh(joint,s,d,[0,0,0],purple,.0010);
      for(const x of [-.004,.004])disc(joint,.0013,[x,length+.00075,0],cord);
      cylinder(joint,.005,.010,[0,.003,0],purple,'x',.005,12);
      for(const side of [-1,1]) {const pin=disc(joint,.0016,[side*.0085,.003,0],j===2?cord:metal,'x');if(side===-1)pin.rotation.y=-Math.PI/2;}
      wire(joint,[[0,.001,d/2-.001],[0,.010,d/2+.0006],[0,length-.006,d/2+.0006]],cord,.00045,5);
      parent=joint;
    });fingerJoints.push(joints);
  }
  bundle(root,[[-.015,.115,.018],[-.024,.092,.024],[-.022,.052,.026],[-.008,.014,.024]]);
  bundle(root,[[.018,.070,.021],[.026,.053,.025],[.021,.025,.027],[.007,.010,.028]]);
  bundle(root,[[-.015,.010,.028],[-.024,.005,.047],[.012,.003,.049],[.047,.009,.036],[.072,.016,.018]]);
  box(root,[.007,.004,.009],[.035,.008,.042],pale);
  // Board/pack placement is compressed to keep the hand dominant in the demo.
  const electronics=group(root,'bench_electronics',[.063,.004,0]);
  box(electronics,[.065,.004,.096],[0,0,0],black,.001);
  box(electronics,PARTS.unoBoard_m,[0,.004,-.008],pcb,.0004);
  box(electronics,[.011,.004,.031],[0,.007,-.003],black,.0004);
  box(electronics,[.012,.011,.014],[-.013,.011,-.036],metal,.0005);
  box(electronics,[.011,.010,.012],[.017,.010,-.035],black,.0004);
  for(const x of [-.022,.022]) {
    box(electronics,[.004,.007,.044],[x,.008,-.003],black,.0003);
    for(let i=0;i<14;i++)box(electronics,[.0007,.001,.0007],[x,.012,-.023+i*.003],metal,0);
  }
  box(electronics,PARTS.driverBoard_m,[.004,.008,.027],pcb,.0004).rotation.y=Math.PI/2;
  box(electronics,[.006,.002,.006],[.005,.010,.027],black,.0003);
  for(let i=0;i<16;i++)for(let row=0;row<3;row++)
    box(electronics,[.001,.006,.001],[-.024+i*.0033,.012,.021+row*.0025],gold,0);
  box(electronics,[.012,.009,.008],[.022,.013,.032],blue,.0004);
  cylinder(electronics,.003,.009,[-.018,.013,.034],metal);
  box(electronics,[.022,.0016,.016],[-.015,.005,.044],redPcb,.0003);
  cylinder(electronics,.004,.004,[-.014,.008,.044],gold);
  box(electronics,[.007,.006,.006],[-.006,.010,.044],blue,.0003);
  const pack=group(root,'unidentified_power_pack',[.047,.009,-.023]);
  box(pack,[.018,.016,.064],[0,0,0],metal,.0015);
  box(pack,[.019,.006,.060],[0,.006,0],black,.001);
  for(const side of [-1,1])wire(root,[[.045+side*.002,.011,-.049],[.045+side*.002,.004,-.056],
    [.083+side*.002,.004,-.053],[.094+side*.002,.014,-.036]],side===1?red:black,.0008);
  wire(root,[[.063,.015,-.037],[.061,.010,-.049],[.083,.005,-.053],[.100,.004,-.043]],pale,.0016);
  for(let i=0;i<4;i++)wire(electronics,[[-.021+i*.002,.013,-.010],[-.028+i*.002,.022,.008],
    [-.021+i*.002,.016,.029]],[orange,red,black,pale][i],.0005);
  // Batch static surfaces at each articulated node. No per-frame geometry work.
  // Empty named source groups retain identity while joint axes remain separate.
  root.updateMatrixWorld(true);
  function batch(node) {
    const buckets=new Map(),inverse=node.matrixWorld.clone().invert();
    function collect(parent) {
      for(const child of [...parent.children]) {
        if(child.userData.articulated){batch(child);continue;}
        if(!child.isMesh){collect(child);continue;}
        const geo=child.geometry.index?child.geometry.toNonIndexed():child.geometry.clone();
        geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,child.matrixWorld));
        if(!buckets.has(child.material))buckets.set(child.material,[]);buckets.get(child.material).push(geo);
        child.geometry.dispose();parent.remove(child);
      }
    }
    collect(node);
    for(const [mat,list] of buckets) {
      const size=list.reduce((sum,g)=>sum+g.attributes.position.count,0),geo=new THREE.BufferGeometry();
      for(const key of ['position','normal']) {
        const array=new Float32Array(size*3);let offset=0;
        for(const g of list){array.set(g.attributes[key].array,offset);offset+=g.attributes[key].array.length;}
        geo.setAttribute(key,new THREE.BufferAttribute(array,3));
      }
      mesh(node,geo,mat).name=`${node.name}_${mat.name}`;list.forEach(g=>g.dispose());
    }
  }
  batch(root);
  return {root,wrist,fingerJoints,update(angles) {
    const curls=[...servoToCurl(angles)].reverse();
    wrist.rotation.y=THREE.MathUtils.degToRad(angles[0]-G.wristNeutral_deg);
    fingerJoints.forEach((joints,i)=>joints.forEach((joint,j)=>{
      joint.rotation.x=THREE.MathUtils.degToRad(G.closedJointAngles_deg[j]*curls[i]);
    }));
  },jointRotations(){return fingerJoints.map(j=>j.map(p=>p.rotation.x));},
  fingerWorldPositions(){
    root.updateWorldMatrix(true,true);
    return fingerJoints.map((joints,i)=>({base_m:joints[0].getWorldPosition(new THREE.Vector3()).toArray(),
      tip_m:joints[2].localToWorld(new THREE.Vector3(0,G.fingerLengths_m[i][2],0)).toArray()}));
  }};
}
