import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// Shared lighting for the demo and comparison renders. Lights stay out of the GLB.
export function lightArmScene(renderer,scene,phone=false) {
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  const room=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer);
  const environment=pmrem.fromScene(room,0.04,.1,100,{size:matchMedia('(pointer: coarse)').matches ? 64 : 128});scene.environment=environment.texture;
  scene.environmentIntensity=0.45;room.dispose();pmrem.dispose();
  const key=new THREE.DirectionalLight(0xffffff,2.8);key.position.set(0.1,-0.4,0.9);key.castShadow=true;
  key.shadow.mapSize.set(phone?1024:2048,phone?1024:2048);
  Object.assign(key.shadow.camera,{left:-0.6,right:0.6,top:0.6,bottom:-0.6,near:0.1,far:2});
  key.shadow.bias=-0.00015;key.shadow.normalBias=0.0005;key.shadow.radius=3;scene.add(key);
  return {key,dispose(){scene.environment=null;environment.dispose();key.shadow.map?.dispose();}};
}
