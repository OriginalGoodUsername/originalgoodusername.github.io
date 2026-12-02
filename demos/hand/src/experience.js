import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createHand } from './model.js';
import { lightHandScene } from './lighting.js';
import { createCamera } from './camera.js';
import { CHANNELS, OPEN_ANGLES, CLOSED_ANGLES, clampServo, createTrackingState, stepTracking } from './mapping.js';

let mountSequence=0;

export function createExperience(host,{root,reducedMotion,onStop,onFailure}) {
  host.innerHTML=`<div class="hand-toolbar"><div><button type="button" class="hand-camera-button">Use my camera</button>
      <button type="button" class="hand-sliders-button" hidden>Use sliders</button><p>Camera images stay on your device.</p></div><button type="button" class="hand-stop">Stop</button></div>
    <div class="hand-workspace"><div class="hand-viewport" tabindex="0" aria-label="3D robotic hand. Drag to orbit or use the view buttons.">
      <div class="hand-view-tools"><button type="button" data-view="reset">Reset view</button><button type="button" data-view="front">Front view</button><button type="button" data-view="left" aria-label="Rotate view left">&#8592;</button><button type="button" data-view="right" aria-label="Rotate view right">&#8594;</button></div>
      <p class="hand-view-hint">Drag to look around. Scroll the page as usual.</p></div>
      <div class="hand-controls"><h3>Six servo channels</h3><p>Move a slider to change the hand.</p>
        ${CHANNELS.map((j,i)=>`<div class="hand-channel"><label for="hand-channel-placeholder-${i}"><span>CH ${j.channel} &middot; ${j.name}</span><output data-angle="${i}"></output></label>
          <input type="range" data-channel="${i}" aria-label="CH ${j.channel} ${j.name}" min="${j.min_deg}" max="${j.max_deg}" step="1">
          <progress max="180" value="${j.open_deg}" aria-label="CH ${j.channel} ${j.name} servo value"></progress></div>`).join('')}
        <div class="hand-presets"><button type="button" data-pose="open">Open hand</button><button type="button" data-pose="fist">Fist</button><button type="button" data-pose="point">Point</button></div>
      </div></div>
    <div class="hand-camera-panel"><div class="hand-preview" hidden><video playsinline muted aria-label="Mirrored camera preview"></video><canvas aria-hidden="true"></canvas></div>
      <div class="hand-camera-copy"><p class="hand-status" role="status">Slider mode. No camera is running.</p><p>Camera images stay on your device. Nothing is stored or sent.</p><button type="button" class="hand-stop-camera" hidden>Stop camera</button></div></div>
    <details class="hand-notes"><summary>About this model</summary><p>The purple shells and servo frame follow my hand's photo. Dimensions, finger joint motion and the wrist's visible axis are estimates.</p>
      <p>Tracking uses my finger mapping and servo directions. The wrist follows your hand's position across the image. Thumb tracking depends on the viewing angle. Servo commands run from 0 to 180 degrees; they are not measured joint angles.</p>
      <p>The camera stops when this block leaves the screen or the tab is hidden. Press Use my camera to restart. No hardware is connected.</p></details>`;
  const viewport=host.querySelector('.hand-viewport'),sliders=[...host.querySelectorAll('[data-channel]')];
  // Unique native labels permit multiple independently mounted hand blocks.
  const uid=++mountSequence;sliders.forEach((slider,i)=>{slider.id=`hand-${uid}-${i}`;slider.previousElementSibling.htmlFor=slider.id;});
  const outputs=[...host.querySelectorAll('[data-angle]')],bars=[...host.querySelectorAll('progress')];
  const status=host.querySelector('.hand-status'),preview=host.querySelector('.hand-preview');
  const cameraButton=host.querySelector('.hand-camera-button'),sliderButton=host.querySelector('.hand-sliders-button'),stopCameraButton=host.querySelector('.hand-stop-camera');
  const abort=new AbortController(),listen=(el,event,fn)=>el.addEventListener(event,fn,{signal:abort.signal});
  const renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,viewport.clientWidth<500?1.25:2));
  viewport.prepend(renderer.domElement);const canvas=renderer.domElement;canvas.setAttribute('aria-hidden','true');
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(34,1,0.005,4);
  const controls=new OrbitControls(camera,canvas);controls.enableZoom=false;controls.enablePan=false;controls.enableDamping=false;
  controls.minPolarAngle=0.12;controls.maxPolarAngle=Math.PI*.70;
  function resetCamera(){
    const narrow=viewport.clientWidth<500;
    // v10: lower target and slightly wider default view keep the whole electronics plate in frame.
    controls.target.set(.01,narrow?.178:.158,.012);
    camera.position.set(.20,.12,.59).multiplyScalar(narrow?1.31:1.07).add(controls.target);controls.update();
  }
  function frontCamera(){
    const narrow=viewport.clientWidth<500;
    controls.target.set(0,narrow?.185:.165,0);
    camera.position.set(0,controls.target.y,narrow?.82:.66);controls.update();
  }
  resetCamera();
  const lighting=lightHandScene(renderer,scene,viewport.clientWidth<500);
  const floorMaterial=new THREE.ShadowMaterial({color:0x000000,opacity:.19}),floor=new THREE.Mesh(new THREE.PlaneGeometry(3,3),floorMaterial);
  floor.rotation.x=-Math.PI/2;floor.position.y=-.003;floor.receiveShadow=true;scene.add(floor);
  const grid=new THREE.GridHelper(1.2,24);grid.position.y=-.002;grid.material.transparent=true;grid.material.opacity=.09;scene.add(grid);
  const model=createHand();scene.add(model.root);
  let angles=[...OPEN_ANGLES],tracking=createTrackingState(),mode='sliders',active=true,dead=false,raf=0,frames=0,inferences=0,trackedFrames=0,readoutPending=true;
  function report(){
    root.dataset.frames=String(frames);root.dataset.camera=mode;root.dataset.paused=String(!active);
    root.dispatchEvent(new CustomEvent('hand:state',{bubbles:true,detail:{angles_deg:[...angles],mode,frames,inferences,trackedFrames,
      paused:!active,reducedMotion,jointRotations_rad:model.jointRotations(),wristRotation_rad:model.wrist.rotation.y,
      renderInfo:{triangles:renderer.info.render.triangles,calls:renderer.info.render.calls,geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures},
      fingerWorldPositions_m:model.fingerWorldPositions(),
      cameraPosition_m:camera.position.toArray()}}));
  }
  function render(){raf=0;if(dead||!active)return;try{
    model.update(angles);
    if(readoutPending){
      sliders.forEach((slider,i)=>{slider.value=angles[i];outputs[i].textContent=`${angles[i]}°`;bars[i].value=angles[i];});
      readoutPending=false;
    }
    renderer.render(scene,camera);frames++;report();
  }catch{onFailure();}}
  function schedule(){if(!dead&&active&&!raf)raf=requestAnimationFrame(render);}
  function readout(){
    // Coalesce channel changes into one DOM update and one render per frame.
    readoutPending=true;schedule();
  }
  function setStatus(message){if(status.textContent!==message)status.textContent=message;}
  function setMode(value){
    mode=value;cameraButton.disabled=value==='loading';cameraButton.hidden=value==='camera';
    sliderButton.hidden=value==='sliders';stopCameraButton.hidden=value==='sliders';preview.hidden=value==='sliders';
    sliders.forEach(s=>{s.disabled=value!=='sliders';});host.querySelectorAll('[data-pose]').forEach(b=>{b.disabled=value!=='sliders';});
    host.querySelector('.hand-controls>p').textContent=value==='sliders'?'Move a slider to change the hand.':'Live commands from the camera.';report();
  }
  const cameraControl=createCamera({video:host.querySelector('video'),overlay:preview.querySelector('canvas'),onStatus:setStatus,onMode:setMode,
    onResult(landmarks,draw){
      if(dead||!active)return;inferences++;if(landmarks)trackedFrames++;
      tracking=stepTracking(tracking,landmarks);angles=[...tracking.angles];draw(landmarks?tracking.landmarks:null);readout();
      setStatus(landmarks?'Tracking one hand. Move it left or right to turn the wrist.':tracking.framesNoHand<=15?'No hand in view. Holding the last pose.':'No hand in view. Returning to the open pose.');
    }});
  function startCamera(){if(!active||dead)return;tracking=createTrackingState(angles);cameraControl.start();}
  function setTheme(){const css=getComputedStyle(root);scene.background=new THREE.Color(css.getPropertyValue('--hand-scene').trim());grid.material.color.set(css.getPropertyValue('--hand-grid').trim());schedule();}
  function resize(){const {width,height}=viewport.getBoundingClientRect();if(!width||!height)return;camera.aspect=width/height;camera.updateProjectionMatrix();renderer.setSize(width,height);schedule();}
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(viewport);controls.addEventListener('change',schedule);
  listen(cameraButton,'click',startCamera);listen(sliderButton,'click',()=>cameraControl.stop());listen(stopCameraButton,'click',()=>cameraControl.stop());listen(host.querySelector('.hand-stop'),'click',onStop);
  // A visible input can arrive before the observer delivers re-entry. Keep the
  // command; schedule() still prevents any rendering until the view resumes.
  sliders.forEach((slider,i)=>listen(slider,'input',()=>{if(mode!=='sliders'||dead)return;const next=[...angles];next[i]=Number(slider.value);angles=clampServo(next);readout();}));
  host.querySelectorAll('[data-pose]').forEach(button=>listen(button,'click',()=>{
    if(mode!=='sliders'||dead)return;
    angles=button.dataset.pose==='open'?[...OPEN_ANGLES]:[...CLOSED_ANGLES];
    if(button.dataset.pose==='point')angles[4]=OPEN_ANGLES[4];readout();
  }));
  host.querySelectorAll('[data-view]').forEach(button=>listen(button,'click',()=>{
    if(!active)return;if(button.dataset.view==='reset')resetCamera();
    else if(button.dataset.view==='front')frontCamera();
    else {const offset=camera.position.clone().sub(controls.target);offset.applyAxisAngle(new THREE.Vector3(0,1,0),button.dataset.view==='left'?-.35:.35);camera.position.copy(controls.target).add(offset);controls.update();}schedule();
  }));
  listen(canvas,'webglcontextlost',event=>{event.preventDefault();onFailure();});
  readout();setTheme();resize();
  return {focus(){viewport.focus({preventScroll:true});},startCamera,setTheme,
    setReducedMotion(value){reducedMotion=value;report();},
    setActive(value){
      if(active===value)return;active=value;
      if(!value){cameraControl.stop('Camera stopped while the hand was out of view. Start it again when you are ready.');cancelAnimationFrame(raf);raf=0;controls.disconnect();controls.enabled=false;}
      else{controls.connect(canvas);controls.enabled=true;schedule();}report();
    },
    dispose(){
      if(dead)return;dead=true;active=false;cameraControl.dispose();cancelAnimationFrame(raf);abort.abort();resizeObserver.disconnect();controls.removeEventListener('change',schedule);controls.dispose();
      const geometries=new Set(),materials=new Set();scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m));});
      geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());lighting.dispose();renderer.dispose();renderer.forceContextLoss();host.replaceChildren();
    }};
}
