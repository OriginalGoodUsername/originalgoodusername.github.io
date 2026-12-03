import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createModel, modelConfig as c } from './model.js';
import { createMap } from './map.js';
import { fitWidth } from './framing.js';

// Right-handed engine x forward, y left, z up -> render (y, z, x).
export const worldPoint=(pose,height=0)=>new THREE.Vector3(pose.y,height,pose.x);
export function createRenderer(room,map,config) {
  const occupancy=createMap(map);
  const renderer=new THREE.WebGLRenderer({canvas:room,antialias:true,alpha:false,powerPreference:'high-performance'});
  renderer.setPixelRatio(Math.min(devicePixelRatio||1,c.scene.pixel_ratio_cap));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(c.scene.camera_fov_deg,1,.015,45);
  const pmrem=new THREE.PMREMGenerator(renderer),environment=new RoomEnvironment();
  const envTarget=pmrem.fromScene(environment,.04,.1,100,{size:matchMedia('(pointer: coarse)').matches ? 64 : 128});scene.environment=envTarget.texture;scene.environmentIntensity=.9;
  environment.dispose();pmrem.dispose();
  const key=new THREE.DirectionalLight(0xffefda,3);key.castShadow=true;
  key.shadow.mapSize.setScalar(matchMedia('(max-width:640px)').matches?c.scene.shadow_phone_px:c.scene.shadow_desktop_px);
  key.shadow.camera.left=-1.2;key.shadow.camera.right=1.2;key.shadow.camera.top=1.2;key.shadow.camera.bottom=-1.2;
  key.shadow.camera.near=.1;key.shadow.camera.far=12;key.shadow.normalBias=.002;key.shadow.bias=-.00015;
  scene.add(key,key.target,new THREE.HemisphereLight(0xc7dff9,0x35312c,.8));
  const model=createModel();scene.add(model.root);
  const modelBox=new THREE.Box3().setFromObject(model.root),bounds=[];
  for(const x of [modelBox.min.x,modelBox.max.x])for(const y of [modelBox.min.y,modelBox.max.y])for(const z of [modelBox.min.z,modelBox.max.z])bounds.push(new THREE.Vector3(x,y,z));
  // Preserve each surface's PBR response and linear colour while sharing draws
  // between colours with the same metalness/roughness. Export stays unchanged.
  const pbrMaterials=new Map();
  function packColors(group) {
    const buckets=new Map(),surfaces=group.children.filter(o=>o.isMesh);
    for(const surface of surfaces) {
      const m=surface.material,key=m.metalness+'/'+m.roughness;
      if(!pbrMaterials.has(key))pbrMaterials.set(key,new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,metalness:m.metalness,roughness:m.roughness}));
      const geometry=surface.geometry.clone(),colors=new Float32Array(geometry.attributes.position.count*3);
      for(let i=0;i<colors.length;i+=3){colors[i]=m.color.r;colors[i+1]=m.color.g;colors[i+2]=m.color.b;}
      geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
      const list=buckets.get(key)||[];list.push(geometry);buckets.set(key,list);
      surface.removeFromParent();surface.geometry.dispose();
    }
    for(const [key,geos] of buckets){const mesh=new THREE.Mesh(mergeGeometries(geos),pbrMaterials.get(key));mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);geos.forEach(g=>g.dispose());}
  }
  for(const group of [model.root.getObjectByName('chassis'),...model.wheels,model.head])packColors(group);
  // Equal-handed wheels share geometry. Keep the model's real joint pivots, but
  // submit their identical surfaces in pairs instead of twelve separate draws.
  const wheelBatches=[];
  for(const pair of [[0,3],[1,2]])for(const surface of model.wheels[pair[0]].children.filter(o=>o.isMesh)) {
    const batch=new THREE.InstancedMesh(surface.geometry,surface.material,2);
    batch.castShadow=true;batch.receiveShadow=true;batch.frustumCulled=false;model.root.add(batch);
    wheelBatches.push({batch,pair});
    for(const index of pair)model.wheels[index].children.filter(o=>o.isMesh&&o.material===surface.material).forEach(o=>o.visible=false);
  }
  model.root.traverse(node=>{node.updateMatrix();node.matrixAutoUpdate=false;});
  model.root.matrixAutoUpdate=true;model.head.matrixAutoUpdate=true;
  const floorMat=new THREE.MeshStandardMaterial({color:0x202a35,roughness:.95});
  const wallMat=new THREE.MeshStandardMaterial({color:0x566777,roughness:.82});
  const furnitureMat=new THREE.MeshStandardMaterial({color:0x655246,roughness:.72});
  const trimMat=new THREE.MeshStandardMaterial({color:0x93a3a9,roughness:.55});
  // Cut only the foreground room surfaces in follow view. Sensor geometry and
  // collision footprints remain complete, and top-down shows the whole room.
  renderer.localClippingEnabled=true;
  const cutaway=new THREE.Plane(),roomMaterials=[wallMat,furnitureMat,trimMat];
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(24,24),floorMat);floor.rotation.x=-Math.PI/2;floor.position.y=c.scene.floor_y_m;floor.receiveShadow=true;scene.add(floor);
  const grid=new THREE.GridHelper(24,48,0x3b4d60,0x2d3b4b);grid.position.y=.0001;scene.add(grid);
  const overlayTexture=new THREE.CanvasTexture(occupancy.raster);overlayTexture.colorSpace=THREE.SRGBColorSpace;overlayTexture.magFilter=THREE.NearestFilter;overlayTexture.minFilter=THREE.NearestFilter;
  const overlay=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshBasicMaterial({map:overlayTexture,transparent:true,opacity:.52,depthWrite:false}));
  overlay.rotation.x=-Math.PI/2;overlay.rotation.z=-Math.PI/2;overlay.position.y=.002;scene.add(overlay);
  let world=new THREE.Group();scene.add(world);
  const axes=new THREE.Group();axes.name='robot_axes';
  const axisPositions=[],axisColors=[],arrowHeads=[];
  for(const [direction,color] of [[[0,0,1],0xff514d],[[1,0,0],0x55d486],[[0,1,0],0x5a9eff]]) {
    const dir=new THREE.Vector3(...direction),rgb=new THREE.Color(color).toArray();
    axisPositions.push(0,0,0,...dir.clone().multiplyScalar(.23).toArray());axisColors.push(...rgb,...rgb);
    const cone=new THREE.ConeGeometry(.017,.038,8).toNonIndexed();cone.deleteAttribute('uv');
    cone.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),dir));cone.translate(...dir.multiplyScalar(.211).toArray());
    cone.setAttribute('color',new THREE.Float32BufferAttribute(Array.from({length:cone.attributes.position.count},()=>rgb).flat(),3));arrowHeads.push(cone);
  }
  const axisGeometry=new THREE.BufferGeometry();axisGeometry.setAttribute('position',new THREE.Float32BufferAttribute(axisPositions,3));axisGeometry.setAttribute('color',new THREE.Float32BufferAttribute(axisColors,3));
  axes.add(new THREE.LineSegments(axisGeometry,new THREE.LineBasicMaterial({vertexColors:true})),new THREE.Mesh(mergeGeometries(arrowHeads),new THREE.MeshBasicMaterial({vertexColors:true})));arrowHeads.forEach(g=>g.dispose());
  scene.add(axes);
  const ghost=new THREE.Group();ghost.name='estimated_pose';
  ghost.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-.11,.01,-.17),new THREE.Vector3(.11,.01,-.17),new THREE.Vector3(.11,.01,.17),new THREE.Vector3(0,.01,.21),new THREE.Vector3(-.11,.01,.17)]),new THREE.LineBasicMaterial({color:0xffcc76,depthTest:false})));scene.add(ghost);
  const pointData=new Float32Array(config.lidar.samples_per_scan*3),pointsGeo=new THREE.BufferGeometry();
  pointsGeo.setAttribute('position',new THREE.BufferAttribute(pointData,3).setUsage(THREE.DynamicDrawUsage));
  // No stride, interpolation or round sprite: every valid C1 hit is one square.
  const points=new THREE.Points(pointsGeo,new THREE.PointsMaterial({color:0xff3028,size:c.scene.point_size_px,sizeAttenuation:false,depthTest:false,toneMapped:false}));points.frustumCulled=false;scene.add(points);
  function dynamicLine(color,max,opacity=1) {const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(max*3),3).setUsage(THREE.DynamicDrawUsage));const line=new THREE.Line(g,new THREE.LineBasicMaterial({color,transparent:opacity<1,opacity,depthWrite:false}));line.frustumCulled=false;scene.add(line);return line;}
  const path=dynamicLine(0x58beaa,c.scene.trail_limit),estimatedPath=dynamicLine(0xe9b66c,c.scene.trail_limit),sweep=dynamicLine(0xff5a54,2,.18);
  let layoutId='',theme='',cameraMode='follow',azimuth=THREE.MathUtils.degToRad(c.scene.camera_azimuth_deg),elevation=THREE.MathUtils.degToRad(c.scene.camera_elevation_deg),zoomScale=1;
  let framingWidth=0,scanSamples=0,framingBounds=null;
  let fitKey='',followDistance=1;
  let wheelAngles=[0,0,0,0],lastElapsed=0,drawCount=0,pointCount=0,width=0,height=0,lastShadow=-Infinity;
  const phone=matchMedia('(max-width:640px)').matches;
  if(phone)renderer.shadowMap.autoUpdate=false;
  function disposeTree(tree,materials=false) {const gs=new Set(),ms=new Set();tree.traverse(o=>{if(o.geometry)gs.add(o.geometry);if(o.material)ms.add(o.material);});gs.forEach(g=>g.dispose());if(materials)ms.forEach(m=>m.dispose());}
  function buildWorld(layout) {
    disposeTree(world);scene.remove(world);world=new THREE.Group();scene.add(world);const batches=new Map();
    function add(geo,material,pos,rotation=0) {const matrix=new THREE.Matrix4().compose(pos,new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),rotation),new THREE.Vector3(1,1,1));geo.applyMatrix4(matrix);geo.deleteAttribute('uv');const list=batches.get(material)||[];list.push(geo.index?geo.toNonIndexed():geo.clone());batches.set(material,list);geo.dispose();}
    for(const w of layout.walls) {
      const dx=w.x2-w.x1,dy=w.y2-w.y1,len=Math.hypot(dx,dy),p={x:(w.x1+w.x2)/2,y:(w.y1+w.y2)/2};
      add(new THREE.BoxGeometry(c.scene.wall_thickness_m,c.scene.wall_height_m,len),wallMat,worldPoint(p,c.scene.wall_height_m/2),Math.atan2(dy,dx));
      add(new THREE.BoxGeometry(c.scene.wall_thickness_m+.01,.012,len),trimMat,worldPoint(p,c.scene.wall_height_m),Math.atan2(dy,dx));
    }
    for(const r of layout.rectangles) {
      const p={x:r.x+r.width/2,y:r.y+r.height/2},h=c.scene.furniture_height_m;
      add(new THREE.BoxGeometry(r.height,h,r.width),furnitureMat,worldPoint(p,h/2));
      add(new THREE.BoxGeometry(r.height+.016,.022,r.width+.016),trimMat,worldPoint(p,h));
      add(new THREE.BoxGeometry(.006,h*.67,r.width*.82),wallMat,worldPoint({x:p.x,y:r.y-.004},h/2));
    }
    for(const r of layout.circles) {
      add(new THREE.CylinderGeometry(r.radius,r.radius,c.scene.furniture_height_m,24),furnitureMat,worldPoint(r,c.scene.furniture_height_m/2));
      add(new THREE.CylinderGeometry(r.radius+.008,r.radius+.008,.018,24),trimMat,worldPoint(r,c.scene.furniture_height_m));
    }
    for(const [material,geos] of batches){const m=new THREE.Mesh(mergeGeometries(geos),material);m.receiveShadow=true;world.add(m);geos.forEach(g=>g.dispose());}
    overlay.scale.set(layout.width_m,layout.height_m,1);overlay.position.set(layout.height_m/2,.002,layout.width_m/2);
    layoutId=layout.id;wheelAngles.fill(0);lastElapsed=0;lastShadow=-Infinity;
  }
  function linePoints(line,positions,height) {const attr=line.geometry.attributes.position;positions.forEach((p,i)=>attr.setXYZ(i,p.y,height,p.x));attr.needsUpdate=true;line.geometry.setDrawRange(0,positions.length);}
  function draw(sim,options) {
    if(layoutId!==sim.layout.id)buildWorld(sim.layout);
    if(theme!==options.theme) {theme=options.theme;scene.background=new THREE.Color(0x151b22);floorMat.color.set(0x202a35);wallMat.color.set(0x566777);}
    const rect=room.getBoundingClientRect();
    if(rect.width&&rect.height&&(rect.width!==width||rect.height!==height)) {width=rect.width;height=rect.height;renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();}
    const delta=Math.max(0,Math.min(config.timing.frame_catchup_s,sim.elapsed_s-lastElapsed));lastElapsed=sim.elapsed_s;
    if(!options.reducedMotion)wheelAngles=wheelAngles.map((angle,i)=>angle+sim.wheels[i]*delta);
    model.update(wheelAngles,options.reducedMotion?0:sim.sweepAngle_rad);
    for(const {batch,pair} of wheelBatches){pair.forEach((index,i)=>{model.wheels[index].updateMatrix();batch.setMatrixAt(i,model.wheels[index].matrix);});batch.instanceMatrix.needsUpdate=true;}
    model.root.position.copy(worldPoint(sim.pose));model.root.rotation.y=sim.pose.yaw;
    axes.position.copy(worldPoint(sim.pose,.065));axes.rotation.y=sim.pose.yaw;
    ghost.position.copy(worldPoint(sim.estimatedPose));ghost.rotation.y=sim.estimatedPose.yaw;
    ghost.visible=sim.drift&&(Math.hypot(sim.pose.x-sim.estimatedPose.x,sim.pose.y-sim.estimatedPose.y)+Math.abs(sim.pose.yaw-sim.estimatedPose.yaw)>.005);
    let n=0;const scan=sim.scanPacked;scanSamples=(scan?.length||0)/7;
    if(scan)for(let i=0;i<scan.length;i+=7){if(!scan[i+2]||!scan[i+3])continue;const a=scan[i+6]+scan[i],range=scan[i+1];pointData[n++]=scan[i+5]+Math.sin(a)*range;pointData[n++]=c.scan_height_m;pointData[n++]=scan[i+4]+Math.cos(a)*range;}
    pointCount=n/3;pointsGeo.attributes.position.needsUpdate=true;pointsGeo.setDrawRange(0,pointCount);
    const rayIndex=sim._scanIndex===0?config.lidar.samples_per_scan-1:sim._scanIndex-1,range=scan?.[rayIndex*7+1]||1,a=sim.pose.yaw+sim.sweepAngle_rad;
    linePoints(sweep,[sim.pose,{x:sim.pose.x+Math.cos(a)*range,y:sim.pose.y+Math.sin(a)*range}],c.scan_height_m);sweep.visible=!options.reducedMotion;
    linePoints(path,options.truthTrail,c.scene.path_y_m);linePoints(estimatedPath,options.estimateTrail,c.scene.path_y_m+.001);estimatedPath.visible=sim.drift;
    if(occupancy.draw(sim,options,options.forceMap))overlayTexture.needsUpdate=true;
    overlay.visible=options.view==='overlay';
    const target=worldPoint(sim.pose,.08);
    model.root.updateMatrix();
    const worldBounds=bounds.map(point=>point.clone().applyMatrix4(model.root.matrix));
    if(cameraMode==='top') {target.set(sim.layout.height_m/2,0,sim.layout.width_m/2);camera.position.copy(target).add(new THREE.Vector3(0,Math.max(sim.layout.height_m,sim.layout.width_m/Math.max(camera.aspect,.1))*1.42,.001));camera.up.set(1,0,0);}
    else {
      const direction=new THREE.Vector3(Math.sin(azimuth)*Math.cos(elevation),Math.sin(elevation),Math.cos(azimuth)*Math.cos(elevation));
      const key=[sim.pose.yaw,camera.aspect,azimuth,elevation,zoomScale].join('/');
      if(key!==fitKey){followDistance=fitWidth(worldBounds.map(p=>p.toArray()),target.toArray(),direction.toArray(),THREE.MathUtils.degToRad(camera.fov),camera.aspect,c.scene.camera_width_fraction)*zoomScale;fitKey=key;}
      camera.up.set(0,1,0);camera.position.copy(target).addScaledVector(direction,followDistance);
      cutaway.setFromNormalAndCoplanarPoint(new THREE.Vector3(-direction.x,0,-direction.z).normalize(),model.root.position);
    }
    for(const material of roomMaterials)material.clippingPlanes=cameraMode==='follow'?[cutaway]:[];
    camera.lookAt(target);camera.updateMatrixWorld();
    const projected=worldBounds.map(p=>p.project(camera)),xs=projected.map(p=>p.x),ys=projected.map(p=>p.y);
    framingWidth=(Math.max(...xs)-Math.min(...xs))/2;
    framingBounds={left:Math.min(...xs),right:Math.max(...xs),bottom:Math.min(...ys),top:Math.max(...ys)};
    key.target.position.copy(model.root.position);key.position.copy(model.root.position).add(new THREE.Vector3(-2,4,3));
    if(phone&&(sim.elapsed_s-lastShadow>=1/c.scene.shadow_phone_hz||sim.elapsed_s<lastShadow)){renderer.shadowMap.needsUpdate=true;lastShadow=sim.elapsed_s;}
    if(options.view!=='map'&&width&&height){renderer.render(scene,camera);drawCount++;}
  }
  function orbit(dx,dy) {cameraMode='follow';azimuth-=dx*.008;elevation=THREE.MathUtils.clamp(elevation+dy*.006,.20,1.35);}
  return {draw,orbit,setCamera(mode){cameraMode=mode;},zoom(factor){zoomScale=THREE.MathUtils.clamp(zoomScale*factor,c.scene.camera_zoom_min,c.scene.camera_zoom_max);},
    exportMap:occupancy.exportMap,
    getState:()=>({kind:'three.js WebGL2',cameraMode,cameraPosition:camera.position.toArray(),framingWidth,framingBounds,wheelAngles:[...wheelAngles],lidarAngle:model.head.rotation.y,points:pointCount,scanSamples,scanSpacingDeg:THREE.MathUtils.radToDeg(config.lidar.angular_resolution_rad),pointSizePx:c.scene.point_size_px,pointShape:'square',ghostVisible:ghost.visible,drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,drawCount,background:scene.background?.getHexString(),shadowSize:key.shadow.mapSize.x}),
    dispose(){model.dispose();disposeTree(world);disposeTree(scene,true);overlayTexture.dispose();envTarget.dispose();renderer.dispose();renderer.forceContextLoss();},
  };
}
