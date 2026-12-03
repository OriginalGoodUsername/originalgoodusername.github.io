import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import config from './config.json' with {type:'json'};

export async function createView(container,{modelUrl,theme='dark',signal,preview=false}={}){
  const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:preview});
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(42,1,.005,20);
  let controls,pmrem,environment,room,model;
  const dispose=()=>{controls?.dispose();const geometries=new Set(),materials=new Set();scene.traverse(o=>{if(o.isMesh||o.isLine){geometries.add(o.geometry);for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());environment?.dispose();room?.dispose();pmrem?.dispose();renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove();};
  try{
    const phone=container.clientWidth<600;
    renderer.setPixelRatio(Math.min(devicePixelRatio,phone?1.25:2));renderer.outputColorSpace=T.SRGBColorSpace;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
    renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;
    pmrem=new T.PMREMGenerator(renderer);room=new RoomEnvironment();environment=pmrem.fromScene(room,.04,.1,100,{size:matchMedia('(pointer: coarse)').matches ? 64 : 128});scene.environment=environment.texture;scene.environmentIntensity=.65;
    const key=new T.DirectionalLight(0xfff2df,2.5);key.position.set(-.3,1.7,1);key.castShadow=true;key.shadow.mapSize.setScalar(phone?1024:2048);
    Object.assign(key.shadow.camera,{left:-1.6,right:1.6,top:1.6,bottom:-1.6,near:.1,far:4});key.shadow.normalBias=.0005;key.shadow.bias=-.00005;scene.add(key,key.target);
    const floor=new T.Mesh(new T.PlaneGeometry(8,8),new T.MeshStandardMaterial({color:'#303b43',roughness:.94}));floor.rotation.x=-Math.PI/2;floor.position.set(1,-.001,1.3);floor.receiveShadow=true;scene.add(floor);
    const grid=new T.GridHelper(8,32,0x53606b,0x45515c);grid.position.set(1,.0001,1.3);grid.material.transparent=true;grid.material.opacity=.25;scene.add(grid);
    const obstacles=new T.Group();scene.add(obstacles);
    function block(w,h,d,x,z){const o=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial({color:'#485662',roughness:.8}));o.position.set(x,h/2,z);o.castShadow=o.receiveShadow=true;obstacles.add(o);return o;}
    for(const r of config.room.rectangles)block(r.height,.16,r.width,r.y+r.height/2,r.x+r.width/2);
    for(const c of config.room.circles){const o=new T.Mesh(new T.CylinderGeometry(c.radius,c.radius,.18,32),new T.MeshStandardMaterial({color:'#65737b',roughness:.83}));o.position.set(c.y,.09,c.x);o.castShadow=o.receiveShadow=true;obstacles.add(o);}
    // Low perimeter walls leave the robot visible while matching the engine's room boundary.
    for(const w of config.room.walls){const dx=w.x2-w.x1,dy=w.y2-w.y1;block(Math.abs(dy)||.02,.045,Math.abs(dx)||.02,(w.y1+w.y2)/2,(w.x1+w.x2)/2);}
    const bytes=await fetch(modelUrl,{signal}).then(r=>{if(!r.ok)throw Error('Robot model unavailable');return r.arrayBuffer();});
    const gltf=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes,'');
    model=gltf.scene;scene.add(model);if(signal?.aborted)throw new DOMException('Aborted','AbortError');
    model.traverse(o=>{if(o.isMesh){o.castShadow=['plastic','tyre'].includes(o.material.name);o.receiveShadow=true;o.updateMatrix();o.matrixAutoUpdate=false;}});
    const wheels=['left','right'].map(s=>model.getObjectByName('wheel_'+s)),sensors=['left','right'].map(s=>model.getObjectByName('tof_'+s));
    if([...wheels,...sensors].some(o=>!o))throw Error('Wheel or sensor node missing');
    model.updateMatrixWorld(true);const axle=new T.Vector3().addVectors(wheels[0].getWorldPosition(new T.Vector3()),wheels[1].getWorldPosition(new T.Vector3())).multiplyScalar(.5);
    const mover=new T.Group();scene.remove(model);mover.add(model);scene.add(mover);model.position.x-=axle.x;model.position.z-=axle.z;
    const coneGroup=new T.Group();scene.add(coneGroup);const beams=[];
    for(const color of [0x65c9b1,0xf2bc68]){
      const geo=new T.ConeGeometry(1,1,20,1,true);geo.rotateX(-Math.PI/2);geo.translate(0,0,.5);
      const cone=new T.Mesh(geo,new T.MeshBasicMaterial({color,transparent:true,opacity:.055,depthWrite:false,side:T.DoubleSide}));coneGroup.add(cone);
      const line=new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(),new T.Vector3(0,0,1)]),new T.LineBasicMaterial({color,transparent:true,opacity:.9}));coneGroup.add(line);beams.push({cone,line});
    }
    container.append(renderer.domElement);renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','Robot view. Drag to orbit, scroll to zoom. W A S D drive. Escape stops.');
    controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;controls.enablePan=false;controls.minDistance=.25;controls.maxDistance=3.8;controls.maxPolarAngle=Math.PI*.47;controls.enabled=false;
    let lastPose=null,follow=true;
    function home(pose=config.room.spawn){controls.target.set(pose.y,.025,pose.x);camera.position.copy(controls.target).add(new T.Vector3(phone?.35:.28,phone?.42:.29,phone?.47:.38));controls.update();lastPose={...pose};}
    function update(sim){mover.position.set(sim.pose.y,0,sim.pose.x);mover.rotation.y=sim.pose.yaw;
      wheels.forEach((w,i)=>w.rotation.x=sim.wheel_angles_rad?.[i]??0);mover.updateMatrixWorld(true);
      beams.forEach(({cone,line},i)=>{const b=sim.beams[i],origin=sensors[i].getWorldPosition(new T.Vector3()),r=b.range_m;
        for(const o of [cone,line]){o.position.copy(origin);o.rotation.y=b.angle;}
        const radius=Math.tan(config.sensor.display_cone_half_angle_rad)*r;cone.scale.set(radius,radius,r);line.scale.set(1,1,r);});
      if(lastPose&&follow){const dx=sim.pose.y-lastPose.y,dz=sim.pose.x-lastPose.x;camera.position.x+=dx;camera.position.z+=dz;controls.target.x+=dx;controls.target.z+=dz;}
      key.position.set(sim.pose.y-.3,1.7,sim.pose.x+.7);key.target.position.set(sim.pose.y,0,sim.pose.x);lastPose={...sim.pose};controls.update();}
    function resize(){const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
    function render(){renderer.render(scene,camera);}
    function setTheme(t){scene.background=new T.Color('#151b22');scene.fog=new T.Fog(scene.background,3,7);floor.material.color.set('#303b43');}
    function standalone(){floor.visible=grid.visible=obstacles.visible=coneGroup.visible=false;follow=false;mover.position.set(0,0,0);mover.rotation.y=0;model.position.set(0,0,0);wheels.forEach(w=>w.rotation.x=0);key.position.set(-.3,.7,.5);key.target.position.set(0,.02,0);Object.assign(key.shadow.camera,{left:-.2,right:.2,top:.2,bottom:-.2});
      camera.position.set(.27,.32,.43);controls.target.set(0,.028,0);camera.fov=32;camera.updateProjectionMatrix();controls.update();render();}
    function reference(number){standalone();if(number===263){camera.position.set(0,.35,.22);controls.target.set(0,.022,0);camera.fov=30;}
      else if(number===265){camera.position.set(-.28,.22,-.085);controls.target.set(0,.024,-.005);camera.fov=32;}
      else{camera.position.set(-.22,.39,.30);controls.target.set(0,.024,0);camera.fov=33;}
      camera.updateProjectionMatrix();controls.update();render();}
    setTheme(theme);resize();home();
    return {renderer,scene,camera,controls,model,mover,wheels,sensors,clips:gltf.animations,update,render,resize,setTheme,home,standalone,reference,dispose,
      metrics(){return{triangles:renderer.info.render.triangles,drawCalls:renderer.info.render.calls,camera:camera.position.toArray(),target:controls.target.toArray(),sensorOrigins:sensors.map(s=>s.getWorldPosition(new T.Vector3()).toArray())};}};
  }catch(error){dispose();throw error;}
}
