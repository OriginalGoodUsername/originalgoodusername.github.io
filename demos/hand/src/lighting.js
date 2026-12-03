import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// One PMREM per mounted renderer; no screen-space passes.
export function lightHandScene(renderer,scene,phone=false) {
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
  renderer.shadowMap.enabled=!phone;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const room=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer);
  const environment=pmrem.fromScene(room,.04,.1,100,{size:matchMedia('(pointer: coarse)').matches ? 64 : 128});scene.environment=environment.texture;
  scene.environmentIntensity=.60;room.dispose();pmrem.dispose();
  const key=new THREE.DirectionalLight(0xffffff,2.5);key.position.set(-.25,.65,.55);key.castShadow=!phone;
  key.shadow.mapSize.set(phone?1024:2048,phone?1024:2048);
  Object.assign(key.shadow.camera,{left:-.23,right:.23,top:.26,bottom:-.26,near:.1,far:1.5});
  key.target.position.set(0,.15,0);scene.add(key.target);
  key.shadow.bias=-.0001;key.shadow.normalBias=.00035;scene.add(key);
  // The research handoff prefers a baked contact patch on phones. It stays under
  // the fixed forearm and costs one pass without rerendering articulated shadows.
  let patchTexture=null;
  if(phone) {
    const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
    const context=canvas.getContext('2d'),gradient=context.createRadialGradient(64,64,8,64,64,64);
    gradient.addColorStop(0,'rgba(0,0,0,0.26)');gradient.addColorStop(.5,'rgba(0,0,0,0.15)');gradient.addColorStop(1,'rgba(0,0,0,0)');
    context.fillStyle=gradient;context.fillRect(0,0,128,128);patchTexture=new THREE.CanvasTexture(canvas);
    const patch=new THREE.Mesh(new THREE.PlaneGeometry(.16,.12),new THREE.MeshBasicMaterial({map:patchTexture,transparent:true,depthWrite:false}));
    patch.rotation.x=-Math.PI/2;patch.position.set(.014,-.001,0);scene.add(patch);
  }
  return {key,dispose(){scene.environment=null;environment.dispose();key.shadow.map?.dispose();patchTexture?.dispose();}};
}
