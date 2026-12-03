import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {legs,walkPose,drivePose,photoPose,lowestOffset} from './motion.js';
import {viewConfig} from './view-config.js';
import {fitModel} from './frame-model.js';

function concrete(){const c=document.createElement('canvas');c.width=c.height=256;const ctx=c.getContext('2d'),data=ctx.createImageData(256,256);let seed=127;
  for(let i=0;i<data.data.length;i+=4){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const n=132+(seed>>>28);data.data[i]=n;data.data[i+1]=n+3;data.data[i+2]=n+5;data.data[i+3]=255;}ctx.putImageData(data,0,0);
  ctx.strokeStyle='#72787c';ctx.lineWidth=1;ctx.strokeRect(.5,.5,255,255);
  const texture=new T.CanvasTexture(c);texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.repeat.set(18,18);texture.colorSpace=T.SRGBColorSpace;return texture;}
export async function createView(container,{modelUrl,theme='dark',signal,preview=false}={}){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:false,preserveDrawingBuffer:preview});
  let controls,pmrem,env,room,model,floor,texture,scene;
  const cleanup=()=>{controls?.dispose();scene?.traverse(o=>{if(o.isMesh){o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose();}});texture?.dispose();env?.dispose();room?.dispose();pmrem?.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();};
  try{
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
    scene=new T.Scene();const camera=new T.PerspectiveCamera(viewConfig.fov_deg,1,.005,30);camera.position.fromArray(viewConfig.desktop_position_m);
    pmrem=new T.PMREMGenerator(renderer);room=new RoomEnvironment();env=pmrem.fromScene(room,.04,.1,100,{size:matchMedia('(pointer: coarse)').matches ? 64 : 128});scene.environment=env.texture;scene.environmentIntensity=.65;
    const key=new T.DirectionalLight(0xfff1df,2.5);key.position.set(-.5,1,.6);key.castShadow=true;
    key.shadow.mapSize.setScalar(container.clientWidth<600?1024:2048);Object.assign(key.shadow.camera,{left:-.65,right:.65,top:.65,bottom:-.65,near:.01,far:3});key.shadow.bias=-.0003;key.shadow.normalBias=.0004;key.shadow.radius=3;scene.add(key,key.target);
    texture=concrete();floor=new T.Mesh(new T.PlaneGeometry(8,8),new T.MeshStandardMaterial({map:texture,roughness:.94,metalness:0}));floor.rotation.x=-Math.PI/2;floor.position.y=-.001;floor.receiveShadow=true;scene.add(floor);
    const bytes=await fetch(modelUrl,{signal}).then(r=>{if(!r.ok)throw Error('Model unavailable');return r.arrayBuffer();});
    const gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes,'');if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    model=gltf.scene;scene.add(model);
    // Vertex-coloured plastic includes the wire colours in one draw per joint.
    // Metal pins/screws and boards remain visible but skip their shadow draw calls.
    const shadowMaterials=new Set(['plastic','smoke case','rubber']);
    model.traverse(o=>{if(o.isMesh){o.castShadow=shadowMaterials.has(o.material.name);o.receiveShadow=true;
      // Geometry meshes are fixed within their articulated parent nodes.
      o.updateMatrix();o.matrixAutoUpdate=false;}});
    const body=model.getObjectByName('body'),joints=Object.fromEntries(legs.map(leg=>[leg,Object.fromEntries(['hip','femur','tibia','wheel'].map(k=>[k,model.getObjectByName(k+'_'+leg)]))]));
    if(!body||Object.values(joints).some(j=>Object.values(j).some(v=>!v)))throw Error('Model joints missing');
    container.append(renderer.domElement);renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','Robot view. Drag to orbit. Use W A S D to move. Escape stops.');
    controls=new OrbitControls(camera,renderer.domElement);controls.target.fromArray(viewConfig.target_m);controls.enableDamping=false;controls.enablePan=false;controls.minDistance=.28;controls.maxDistance=1.6;controls.maxPolarAngle=Math.PI*.48;controls.update();
    let lastX=0,lastZ=0,framingPoints,userCamera=false;
    controls.addEventListener('start',()=>{userCamera=true;});
    function pose(p,wheels=[0,0,0,0]){legs.forEach((leg,i)=>{const j=joints[leg];j.hip.rotation.set(0,p[i].yaw,0);j.femur.rotation.set(0,0,p[i].shoulder);j.tibia.rotation.set(0,0,p[i].knee);j.wheel.rotation.set(wheels[i]*(i%2===0?-1:1),0,0);});body.position.y=-lowestOffset(p);}
    function update(s){pose(s.pose,s.wheels);model.position.set(s.x,0,s.z);model.rotation.y=s.heading;
      const tile=8/18;floor.position.x=Math.floor(s.x/tile)*tile;floor.position.z=Math.floor(s.z/tile)*tile;
      const dx=s.x-lastX,dz=s.z-lastZ;camera.position.x+=dx;camera.position.z+=dz;controls.target.x+=dx;controls.target.z+=dz;
      key.position.x+=dx;key.position.z+=dz;key.target.position.set(s.x,0,s.z);lastX=s.x;lastZ=s.z;controls.update();}
    function setTheme(t){scene.background=new T.Color('#151b22');scene.fog=new T.Fog(scene.background,1.6,6);floor.material.color.set('#525e68');}
    function resize(){const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;
      camera.updateProjectionMatrix();
      if(!preview&&!userCamera)fitModel(camera,controls,framingPoints,w,h,viewConfig,new T.Vector3(lastX,0,lastZ));
      controls.update();}
    function render(){renderer.render(scene,camera);}
    function reference(which){camera.clearViewOffset();pose(photoPose(which));model.position.set(0,0,0);model.rotation.y=0;floor.visible=false;
      if(which===13){camera.position.set(.01,.21,.52);controls.target.set(0,.052,0);camera.fov=28;}
      else{camera.position.set(.025,.39,.56);controls.target.set(0,.12,0);camera.fov=35;}
      camera.updateProjectionMatrix();controls.update();render();}
    function standalone(){camera.clearViewOffset();floor.visible=false;camera.position.fromArray(viewConfig.desktop_position_m);controls.target.fromArray(viewConfig.target_m);controls.update();render();}
    setTheme(theme);pose(drivePose());
    const bounds = new T.Box3().setFromObject(model, true);
    pose(walkPose());
    bounds.expandByObject(model, true);
    framingPoints = [];
    for (const x of [bounds.min.x, bounds.max.x])
      for (const y of [bounds.min.y, bounds.max.y])
        for (const z of [bounds.min.z, bounds.max.z])
          framingPoints.push(new T.Vector3(x, y, z));
    resize();render();
    return {renderer,scene,camera,controls,model,clips:gltf.animations,update,pose,render,resize,setTheme,reference,standalone,dispose:cleanup};
  }catch(error){cleanup();throw error;}
}
