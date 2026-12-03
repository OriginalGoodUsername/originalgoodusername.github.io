import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createArm } from './model.js';
import { lightArmScene } from './lighting.js';
import { fitArmCamera } from './framing.js';
import { forward, inverse, interpolate, distance } from './kinematics.js';
import { JOINTS, HOME_DEG, MOVE_DURATION_S } from './parameters.js';

const MIN_TARGET_HIT_RADIUS_PX = 22;

export function createExperience(host,{root,initialMode='reach',reducedMotion,onStop,onFailure}) {
  host.innerHTML=`<div class="arm-workspace"><div class="arm-viewport" tabindex="0" aria-label="3D arm. Drag the sphere to move the target. Drag elsewhere to orbit.">
      <div class="arm-view-tools"><button type="button" data-view="reset">Reset view</button>
        <button type="button" data-view="in" aria-label="Zoom in">+</button><button type="button" data-view="out" aria-label="Zoom out">−</button></div>
      <p class="arm-view-hint">Drag the sphere to reach. Drag elsewhere to orbit.</p>
      <div class="arm-axis-key"><span>X</span><span>Y</span><span>Z up</span></div></div>
      <div class="arm-controls">
      <div class="arm-toolbar"><div class="arm-modes" role="group" aria-label="Arm control mode">
        <button type="button" data-mode="reach" aria-pressed="true">Move the arm</button>
        <button type="button" data-mode="joint" aria-pressed="false">Joints</button></div>
        <button type="button" class="arm-stop">Stop</button></div>
      <div class="arm-reach-controls"><h3>Move to a point</h3>
        <p>Coordinates in mm, from the base.</p><form class="arm-coordinates">
        ${['x','y','z'].map(axis=>`<label>${axis.toUpperCase()}<input name="${axis}" aria-label="Target ${axis.toUpperCase()} in millimetres" type="number" step="1" min="-1000" max="1000" required></label>`).join('')}
        <button type="submit">Reach point</button></form>
        <label class="arm-plane">Drag sphere in<select aria-label="Target drag plane"><option value="xz">X / Z · vertical</option><option value="xy">X / Y · horizontal</option><option value="yz">Y / Z · side</option></select></label>
        <p class="arm-status" role="status" aria-live="polite"></p></div>
      <div class="arm-joint-controls" hidden><h3>Move each joint</h3>
        ${JOINTS.map((j,i)=>`<label class="arm-slider"><span>${j.label}<output data-angle="${i}"></output></span><input aria-label="${j.label} angle" type="range" data-joint="${i}" min="${j.limits_deg[0]}" max="${j.limits_deg[1]}" step="1"></label>`).join('')}
      </div>
      <button class="arm-home" type="button">Reset pose</button>
      <details class="arm-notes"><summary>About this model</summary><p>The dimensions and mechanical limits are estimates. The solver uses a standard method. Wrist roll and grip are separate controls.</p><p>Sliders show model joint angles. The shoulder servos move together. This model has no collision or load simulation.</p></details>
      </div></div>
    <div class="arm-readout" aria-label="Current arm position"><div><span>Joint angles · degrees</span><output class="arm-angle-list"></output></div>
      <div><span>Gripper centre · mm</span><output class="arm-position"></output></div></div>`;
  const viewport=host.querySelector('.arm-viewport'), status=host.querySelector('.arm-status');
  const reachPanel=host.querySelector('.arm-reach-controls'), jointPanel=host.querySelector('.arm-joint-controls');
  const fields=[...host.querySelectorAll('.arm-coordinates input')], sliders=[...host.querySelectorAll('[data-joint]')];
  const angleList=host.querySelector('.arm-angle-list'), positionOut=host.querySelector('.arm-position');
  const abort=new AbortController(), listen=(el,event,fn,extra={})=>el.addEventListener(event,fn,{signal:abort.signal,...extra});
  const renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2)); renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap; renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.setClearColor(0x171d25); viewport.prepend(renderer.domElement);
    viewport.before(viewport.querySelector('.arm-view-tools'));
    viewport.after(viewport.querySelector('.arm-view-hint'));
  const canvas=renderer.domElement; canvas.setAttribute('aria-hidden','true');
  const scene=new THREE.Scene();
  scene.fog=new THREE.Fog(0x19212b,0.9,2.1);
  const camera=new THREE.PerspectiveCamera(37,1,0.005,5); camera.up.set(0,0,1);
  const controls=new OrbitControls(camera,canvas); controls.enableDamping=false;
  controls.enableZoom=false; controls.enablePan=false; controls.minPolarAngle=0.08; controls.maxPolarAngle=Math.PI*0.49;
  let defaultView=true;
  function resetCamera() {
    arm.update(current);fitArmCamera(camera,arm.root,controls.target);controls.update();defaultView=true;
  }
  const lighting=lightArmScene(renderer,scene,matchMedia('(max-width: 600px)').matches);
  const floorMaterial=new THREE.MeshStandardMaterial({roughness:1});
  const floor=new THREE.Mesh(new THREE.PlaneGeometry(3,3),floorMaterial); floor.position.z=-0.003;floor.receiveShadow=true;scene.add(floor);
  const grid=new THREE.GridHelper(1.4,28,0x657384,0x414b59); grid.rotation.x=Math.PI/2;grid.position.z=-0.002;scene.add(grid);
  const axes=new THREE.AxesHelper(0.12); axes.position.set(-0.13,-0.13,0.001); scene.add(axes);
  const arm=createArm();scene.add(arm.root);
  const targetMaterial=new THREE.MeshStandardMaterial({color:0x6cdbc0,roughness:0.25,metalness:0.25,
    transparent:true,opacity:0.85,depthTest:false});
  const targetMesh=new THREE.Mesh(new THREE.SphereGeometry(0.012,24,16),targetMaterial);targetMesh.renderOrder=2;scene.add(targetMesh);
  const hitMesh=new THREE.Mesh(new THREE.SphereGeometry(0.024,12,8),new THREE.MeshBasicMaterial({visible:false}));scene.add(hitMesh);
  const guideMaterial=new THREE.LineDashedMaterial({color:0x6cdbc0,dashSize:0.006,gapSize:0.005,transparent:true,opacity:0.5});
  const guide=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3()]),guideMaterial);scene.add(guide);
  let current=[...HOME_DEG], destination=[...HOME_DEG], from=[...HOME_DEG], target=forward(current).position;
  let mode=initialMode, moving=false, elapsed_s=0, lastTime=0, raf=0, active=true, dead=false, frameCount=0;
  let dragging=null, pendingTarget=null, reachable=true, reason='Target reached.';
  const raycaster=new THREE.Raycaster(), plane=new THREE.Plane(), pointer=new THREE.Vector2();
  const p=new THREE.Vector3(), dragOffset=new THREE.Vector3();

  function schedule() { if(!dead&&active&&!raf) raf=requestAnimationFrame(tick); }
  function setTheme() {
    const css=getComputedStyle(root), get=name=>css.getPropertyValue(name).trim();
    scene.background=new THREE.Color(get('--arm-scene')); scene.fog.color.copy(scene.background);floorMaterial.color.set(get('--arm-floor'));
    grid.material.color.set(get('--arm-grid')); grid.material.opacity=0.45;grid.material.transparent=true;
    targetMaterial.color.set(get(reachable?'--arm-target':'--arm-danger'));guideMaterial.color.copy(targetMaterial.color);
    schedule();
  }
  function syncFields() { fields.forEach((f,i)=>{f.value=(target[i]*1000).toFixed(0);}); }
  function readout() {
    const fk=forward(current);
    angleList.textContent=current.map(v=>`${v.toFixed(0)}°`).join(' / ');
    positionOut.textContent=fk.position.map((v,i)=>`${'XYZ'[i]} ${ (v*1000).toFixed(1)}`).join('   ');
    sliders.forEach((s,i)=>{
      host.querySelector(`[data-angle="${i}"]`).textContent=`${current[i].toFixed(0)}°`;
    });
    root.dataset.moving=String(moving); root.dataset.frames=String(frameCount);
    root.dataset.reachable=String(reachable);
    root.dispatchEvent(new CustomEvent('arm:state',{bubbles:true,detail:{angles_deg:[...current],target_m:[...target],
      position_m:fk.position,mode,reachable,moving,paused:!active,frames:frameCount,
      targetNdc:new THREE.Vector3(...target).project(camera).toArray(),cameraPosition_m:camera.position.toArray(),
      cameraTarget_m:controls.target.toArray(),cameraFov_deg:camera.fov,cameraAspect:camera.aspect}}));
  }
  function moveTo(angles) {
    from=[...current]; destination=[...angles]; elapsed_s=0;lastTime=0;
    moving=!reducedMotion&&current.some((v,i)=>Math.abs(v-destination[i])>0.0001);
    // Commit control/readout state in this input task, even if the next GPU frame
    // is delayed. Rendering must not overwrite a native slider while it is edited.
    sliders.forEach((s,i)=>{s.value=destination[i];});
    if(!moving) current=[...destination];readout();schedule();
  }
  function solve() {
    const result=inverse(target,destination); reachable=result.reachable;reason=result.reason;
    status.textContent=reason+(reachable?'':` Misses by ${(result.error_m*1000).toFixed(1)} mm.`);
    status.dataset.valid=String(reachable);setTheme();moveTo(result.angles_deg);
  }
  function updateTarget() {
    targetMesh.position.fromArray(target);hitMesh.position.copy(targetMesh.position);
    const attr=guide.geometry.attributes.position;
    attr.setXYZ(0,...target);attr.setXYZ(1,target[0],target[1],0);attr.needsUpdate=true;
    guide.computeLineDistances();
    targetMesh.visible=hitMesh.visible=guide.visible=mode==='reach';
  }
  function tick(time) {
    raf=0;if(dead||!active)return;
    try {
      if(pendingTarget) {target=pendingTarget;pendingTarget=null;syncFields();solve();}
      if(moving) {
        if(lastTime) elapsed_s+=Math.min((time-lastTime)/1000,0.05);
        lastTime=time;const fraction=Math.min(1,elapsed_s/MOVE_DURATION_S);
        current=interpolate(from,destination,fraction);if(fraction===1)moving=false;
      }
      arm.update(current);updateTarget();renderer.render(scene,camera);frameCount++;readout();
      if(moving||pendingTarget) schedule();
    }catch{onFailure();}
  }
  function resize() {
    const {width,height}=viewport.getBoundingClientRect();
    if(!width||!height)return;camera.aspect=width/height;camera.updateProjectionMatrix();
    if(defaultView)resetCamera();renderer.setSize(width,height);schedule();
  }
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(viewport);
  controls.addEventListener('change',schedule);
  const manualView=()=>{defaultView=false;};
  controls.addEventListener('start',manualView);
  function endDrag() {
    if(dragging!==null&&canvas.hasPointerCapture(dragging)) canvas.releasePointerCapture(dragging);
    dragging=null;canvas.classList.remove('arm-dragging');controls.enabled=active;
  }
  function ray(e) {
    const b=canvas.getBoundingClientRect();pointer.set((e.clientX-b.left)/b.width*2-1,1-(e.clientY-b.top)/b.height*2);
    raycaster.setFromCamera(pointer,camera);
    return b;
  }
  listen(canvas,'pointerdown',e=>{
    if(!active||mode!=='reach'||e.button!==0||dragging!==null)return;
    const bounds=ray(e);
    if(!bounds.width||!bounds.height)return;
    scene.updateMatrixWorld(true);
    // Pick in CSS pixels so the target stays draggable when the camera zooms out.
    const projected=p.copy(targetMesh.position).project(camera);
    const dx=(pointer.x-projected.x)*bounds.width/2;
    const dy=(pointer.y-projected.y)*bounds.height/2;
    const nearTarget=Math.abs(projected.z)<=1&&Math.hypot(dx,dy)<=MIN_TARGET_HIT_RADIUS_PX;
    if(!nearTarget&&!raycaster.intersectObject(hitMesh).length)return;
    const choice=host.querySelector('select').value;
    const normal=new THREE.Vector3(...(choice==='xy'?[0,0,1]:choice==='yz'?[1,0,0]:[0,1,0]));
    plane.setFromNormalAndCoplanarPoint(normal,targetMesh.position);
    if(!raycaster.ray.intersectPlane(plane,p))return;
    dragOffset.copy(targetMesh.position).sub(p);controls.enabled=false;dragging=e.pointerId;
    canvas.setPointerCapture(dragging);canvas.classList.add('arm-dragging');
    e.preventDefault();e.stopImmediatePropagation();
  },{capture:true});
  listen(canvas,'pointermove',e=>{
    if(dragging!==e.pointerId)return;ray(e);
    if(raycaster.ray.intersectPlane(plane,p)) pendingTarget=p.clone().add(dragOffset).toArray().map(v=>Math.max(-1,Math.min(1,v)));
    e.preventDefault();e.stopImmediatePropagation();schedule();
  },{capture:true});
  for(const name of ['pointerup','pointercancel','lostpointercapture']) listen(canvas,name,e=>{
    if(dragging!==e.pointerId)return;endDrag();e.stopImmediatePropagation();
  },{capture:true});
  listen(canvas,'webglcontextlost',e=>{e.preventDefault();onFailure();});
  listen(host.querySelector('form'),'submit',e=>{
    e.preventDefault();const values=fields.map(f=>Number(f.value)/1000);
    if(fields.some(f=>f.value.trim()==='')||!values.every(Number.isFinite)) {status.textContent='Enter three coordinates.';return;}
    target=values;solve();
  });
  sliders.forEach((s,i)=>listen(s,'input',()=>{
    const q=[...destination];q[i]=Number(s.value);moveTo(q);
  }));
  const modes=[...host.querySelectorAll('[data-mode]')];
  function syncMode() {
    modes.forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
    const reaching=mode==='reach';
    reachPanel.hidden=!reaching;jointPanel.hidden=reaching;
    const hint=reaching?'Drag the sphere to reach. Drag elsewhere to orbit.':'Drag to orbit. Use the sliders to move the arm.';
    host.querySelector('.arm-view-hint').textContent=hint;
    viewport.setAttribute('aria-label',`3D arm. ${hint}`);
  }
  for(const button of modes) listen(button,'click',()=>{
    endDrag();pendingTarget=null;mode=button.dataset.mode;syncMode();
    if(mode==='reach'){target=forward(destination).position;syncFields();solve();}schedule();
  });
  listen(host.querySelector('.arm-stop'),'click',onStop);
  listen(host.querySelector('.arm-home'),'click',()=>{
    pendingTarget=null;target=forward(HOME_DEG).position;syncFields();reachable=true;status.textContent='Target reached.';
    status.dataset.valid='true';setTheme();moveTo(HOME_DEG);
  });
  for(const b of host.querySelectorAll('[data-view]'))listen(b,'click',()=>{
    if(b.dataset.view==='reset')resetCamera();
    else {defaultView=false;const offset=camera.position.clone().sub(controls.target).multiplyScalar(b.dataset.view==='in'?0.85:1.18);
      offset.clampLength(0.4,2);camera.position.copy(controls.target).add(offset);controls.update();}
    schedule();
  });
  root.dataset.paused='false';
  sliders.forEach((s,i)=>{s.value=destination[i];});
  syncMode();syncFields();status.textContent=reason;status.dataset.valid='true';setTheme();resize();
  return {
    focus(){viewport.focus({preventScroll:true});},setTheme,
    setReducedMotion(value){reducedMotion=value;if(value){current=[...destination];moving=false;}schedule();},
    setActive(value){
      if(active===value)return;active=value;root.dataset.paused=String(!value);lastTime=0;
      endDrag();controls.enabled=value;
      if(!value){cancelAnimationFrame(raf);raf=0;controls.disconnect();}
      else {controls.connect(canvas);schedule();}
    },
    dispose(){
      if(dead)return;dead=true;active=false;cancelAnimationFrame(raf);abort.abort();endDrag();
      resizeObserver.disconnect();controls.removeEventListener('change',schedule);controls.removeEventListener('start',manualView);controls.dispose();
      const geometries=new Set(),materials=new Set();
      scene.traverse(o=>{if(o.geometry)geometries.add(o.geometry);if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>materials.add(m));});
      geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());lighting.dispose();
      renderer.dispose();renderer.forceContextLoss();host.replaceChildren();
    },
  };
}
