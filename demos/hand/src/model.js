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
  const blueLead=material('blue_lead','#2f62b5',.6),yellow=material('yellow_XT60','#d9a822',.5);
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
  function bundle(parent,points,steps=12) {
    [brown,red,orange].forEach((mat,i)=>wire(parent,points.map(p=>[p[0]+(i-1)*.0015,p[1],p[2]]),mat,.00065,steps));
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
  // Servo leads run down the bay, leave the lower front outlet and drop into PCA9685 channels 0-5.
  bundle(root,[[-.015,.115,.018],[-.024,.092,.024],[-.022,.052,.026],[-.008,.014,.024],[-.0055,.008,.0285],
    [-.0058,.014,.0312],[-.0060,.023,.0316],[-.0062,.0292,.0338],[-.0062,.0272,.0366]],20);
  bundle(root,[[.018,.070,.021],[.026,.053,.025],[.021,.025,.027],[.0045,.009,.0285],
    [.0030,.014,.0312],[.0020,.023,.0316],[.0014,.0292,.0338],[.0014,.0272,.0366]],20);
  // Electronics plate in front of the forearm: Uno and PCA9685 side by side on 5 mm standoffs,
  // power module and XT60 lead in front of the driver. Board outlines are maker sizes; parts on
  // them follow the Uno R3 reference layout approximately. Plate, module and pin use are estimates.
  const [plateW,plateT,plateD]=PARTS.plate_m,[unoL,pcbT,unoW]=PARTS.unoBoard_m,[pcaL,,pcaW]=PARTS.driverBoard_m;
  const electronics=group(root,'bench_electronics',[.0237,0,.0579]);
  const plate=new THREE.Shape(),pr=.004,[px,pz]=[plateW/2,plateD/2];
  plate.moveTo(-px+pr,-pz);plate.lineTo(px-pr,-pz);plate.quadraticCurveTo(px,-pz,px,-pz+pr);plate.lineTo(px,pz-pr);
  plate.quadraticCurveTo(px,pz,px-pr,pz);plate.lineTo(-px+pr,pz);plate.quadraticCurveTo(-px,pz,-px,pz-pr);
  plate.lineTo(-px,-pz+pr);plate.quadraticCurveTo(-px,-pz,-px+pr,-pz);
  mesh(electronics,new THREE.ExtrudeGeometry(plate,{depth:plateT-.001,bevelEnabled:true,bevelThickness:.0005,
    bevelSize:.0005,bevelSegments:1,curveSegments:3,steps:1}).rotateX(-Math.PI/2).translate(0,.0005,0),black);
  const pcbTop=plateT+PARTS.standoff_m+pcbT,back=-pz+.0015,unoEnd=px-.003,pcaStart=-px+.003,pcaFront=back+pcaW;
  // Board frame: u along the length, v across, z0 above the PCB top, all in mm.
  function board(name,at,turn) {const n=group(electronics,name,at);n.rotation.y=turn;return n;}
  function part(n,[du,h,dv],[u,v,z0=0],mat,r=0) {return box(n,[du/1e3,h/1e3,dv/1e3],[u/1e3,(z0+h/2)/1e3,-v/1e3],mat,r);}
  function post(n,u,v,head=true) {
    cylinder(n,.0023,PARTS.standoff_m,[u/1e3,-pcbT-PARTS.standoff_m/2,-v/1e3],gold,'y',.0023,6);
    if(head)cylinder(n,.0021,.0011,[u/1e3,.00055,-v/1e3],metal,'y',.0019,8);
  }
  function pins(n,us,vs,z0=2.5) {for(const u of us)for(const v of vs)part(n,[.64,6,.64],[u,v,z0],gold);}
  // Uno, USB end at the plate's right edge, power/analog header along the back.
  const uno=board('arduino_uno',[unoEnd,pcbTop,back],Math.PI),[L,W]=[unoL*1e3,unoW*1e3];
  const outline=new THREE.Shape();
  [[0,0],[L-2.54,0],[L,2.54],[L,W-17.8],[L-2.54,W-15.2],[L-2.54,W-1.5],[L-4,W],[0,W]]
    .forEach(([u,v],i)=>outline[i?'lineTo':'moveTo'](u/1e3,v/1e3));
  mesh(uno,new THREE.ExtrudeGeometry(outline,{depth:pcbT,bevelEnabled:false}).rotateX(-Math.PI/2).translate(0,-pcbT,0),pcb);
  part(uno,[16.2,10.9,12],[1.8,37.8],metal,.0006);part(uno,[.5,7.2,8.4],[-6.5,37.8,1.8],black);
  part(uno,[14.2,11,9],[5.2,7.75],black,.0008);
  for(const [len,u,v] of [[25.4,30.2,50.8],[20.3,54.6,50.8],[20.3,36.8,2.54],[15.2,57.2,2.54]])part(uno,[len,8.5,2.54],[u,v],black);
  part(uno,[36.6,3,10.2],[45.6,12],black);part(uno,[35.4,3.4,7.4],[45.6,12,3],black,.0006);
  part(uno,[5.08,2.5,7.62],[64.1,27],black);pins(uno,[62.83,65.37],[24.46,27,29.54]);
  part(uno,[11,3.6,4.6],[31,26],metal,.0012);part(uno,[5,1.2,7],[18,33],black);
  part(uno,[6,3.4,6],[6.5,48],black);cylinder(uno,.0016,.0014,[.0065,.0041,-.048],red,'y',.0016,8);
  for(const u of [16.5,22.8])cylinder(uno,.0031,.0066,[u/1e3,.0033,-.0085],metal,'y',.0031,10);
  for(const [u,v] of [[14,2.5],[15.3,50.7],[66.1,7.6],[66.1,35.5]])post(uno,u,v);
  // PCA9685: servo header block along the back, control header at the end facing the Uno.
  const pca=board('pca9685_driver',[pcaStart,pcbTop,pcaFront],0),columns=[],rows=[17.06,19.6,22.14];
  for(let k=0;k<16;k++)columns.push(pcaL*500+(k-7.5)*2.54);
  part(pca,[pcaL*1e3,pcbT*1e3,pcaW*1e3],[pcaL*500,pcaW*500,-pcbT*1e3],pcb);
  part(pca,[40.64,2.5,7.62],[pcaL*500,19.6],black);pins(pca,columns.slice(0,10),rows);
  for(const u of columns.slice(10))part(pca,[2.4,14,7.4],[u,19.6,2.5],black);
  const ends=[6.35,8.89,11.43,13.97,16.51,19.05],endU=[2.2,pcaL*1e3-2.2];
  for(const u of endU)part(pca,[2.54,2.5,15.24],[u,12.7],black);
  pins(pca,[endU[0]],ends);pins(pca,[endU[1]],ends.slice(0,2));
  for(const v of ends.slice(2))part(pca,[2.5,14,2.5],[endU[1],v,2.5],black);
  part(pca,[10.2,10,7.6],[pcaL*500,4.3],blue,.0006);
  for(const du of [-2.5,2.5])disc(pca,.0014,[(pcaL*500+du)/1e3,.01005,-.0043],metal);
  cylinder(pca,.004,.010,[.043,.005,-.0065],black,'y',.004,10);disc(pca,.0036,[.043,.01005,-.0065],metal,'y',10);
  part(pca,[9.7,1.2,4.4],[20,11],black);
  for(const [u,v] of [[3,2.6],[3,22.4],[pcaL*1e3-3,2.6],[pcaL*1e3-3,22.4]])post(pca,u,v);
  // Power: XT60 lead into a small buck module, whose output feeds the driver's servo terminal.
  const buck=board('power_module',[-.0382,plateT+.002+pcbT,.0133],0);
  box(buck,[.016,.002,.012],[0,-.001-pcbT,0],black,0);box(buck,[.022,pcbT,.017],[0,-pcbT/2,0],redPcb,0);
  cylinder(buck,.0038,.0042,[-.003,.0021,-.002],gold,'y',.0038,10);
  box(buck,[.0068,.0055,.0068],[.0065,.00275,.003],blueLead,0);box(buck,[.005,.0014,.004],[.006,.0007,-.0045],black,0);
  const plug=group(electronics,'xt60_lead',[-.0632,plateT+.004,.0133]);
  box(plug,[.016,.008,.015],[0,0,0],yellow,.0012);
  for(const dz of [-.0036,.0036]){const hole=disc(plug,.0017,[-.0081,0,dz],black,'x',8);hole.rotation.y=-Math.PI/2;}
  for(const [mat,dz] of [[red,.0025],[black,-.0025]])wire(electronics,[[-.0552,.007,.0133+dz],[-.0532,.0088,.0133+dz],
    [-.0508,.0088,.0133+dz],[-.0484,.0068,.0133+dz]],mat,.0009,8);
  for(const [mat,x0,x1] of [[red,-.0300,-.0363],[black,-.0320,-.0413]])wire(electronics,[[x0,.0068,.0062],
    [x0-.001,.0098,.0032],[(x0+x1)/2-.002,.0124,.0004],[x1,.0134,-.0019]],mat,.0008,8);
  // Four jumpers (power and I2C) as a flat run from the driver's end header to the Uno's back header.
  [[19.05,63.5,pale],[16.51,60.96,blueLead],[13.97,40.64,black],[11.43,38.1,red]].forEach(([v,u,mat])=>{
    const z=pcaFront-v/1e3,x=unoEnd-u/1e3,zt=back+.00254;
    part(uno,[2.5,5,2.5],[u,2.54,8.5],black);
    wire(electronics,[[pcaStart+endU[1]/1e3,pcbTop+.016,z],[pcaStart+endU[1]/1e3+.0012,pcbTop+.0176,z],
      [-.003,pcbTop+.0172,z],[x-.005,pcbTop+.0160,z],[x-.0008,pcbTop+.0152,(z+zt)/2],[x,pcbTop+.0143,zt+.0003],
      [x,pcbTop+.0132,zt]],mat,.0006,16);
  });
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
