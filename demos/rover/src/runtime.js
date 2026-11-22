import { createSimulation, resetMap, setDrift, config } from './engine.js';
import { layouts } from './layouts.js';
import { createRenderer } from './render.js';
import { autoCommand } from './explore.js';

const movementKeys = new Set(['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Escape']);
export function createRover(root, options) {
  const panel = document.createElement('div'); panel.className = 'rover-live';
  panel.innerHTML = `<div class="rover-primary">
    <button type="button" data-action="auto" aria-pressed="false">Auto-explore</button><button type="button" data-action="camera">Top-down</button><button type="button" data-action="reset">Reset map</button><button type="button" data-action="stop">Stop</button>
  </div>
  <details class="rover-options"><summary>Options</summary><div class="rover-toolbar">
    <label>Layout <select aria-label="Layout"></select></label>
    <label>View <select aria-label="View"><option value="split">Side by side</option><option value="overlay">Overlay</option><option value="map">Map only</option></select></label>
    <label class="rover-slip"><input type="checkbox" aria-label="Wheel slip"> Wheel slip</label>
    <div class="rover-actions"><button type="button" data-action="save">Save map</button><button type="button" data-action="near" aria-label="Zoom in">+</button><button type="button" data-action="far" aria-label="Zoom out">−</button></div>
    <span class="rover-orbit-help">Drag the view to orbit.</span>
  </div></details>
  <div class="rover-stage" tabindex="0" aria-label="Drive rover: W A S D to move, Q E to turn, Escape to stop">
    <div class="rover-visuals" data-view="split">
      <figure class="rover-truth"><figcaption>Laser scan <span>3D reconstruction</span></figcaption><canvas class="rover-room" aria-label="3D rover, room and red laser returns"></canvas><span class="rover-pose-label" hidden>Amber: estimated pose</span></figure>
      <figure class="rover-estimate"><figcaption>The map <span>Estimated position</span></figcaption><canvas class="rover-map" aria-label="Occupancy grid from laser readings"></canvas></figure>
    </div>
    <div class="rover-touch">
      <label>Move<div class="rover-stick" data-stick="translation" role="group" aria-label="Move rover touch stick"><i></i></div></label>
      <label>Turn<div class="rover-stick" data-stick="yaw" role="group" aria-label="Turn rover touch stick"><i></i></div></label>
    </div>
  </div>
  <div class="rover-readout"><span class="rover-known"></span><span class="rover-legend"><i class="rover-unknown"></i>Unknown <i class="rover-free"></i>Free <i class="rover-occupied"></i>Occupied</span></div>
  <p class="rover-help"><span class="rover-key-help">W A S D move · Q E turn · Esc stops.</span> <span class="rover-pad-help">Gamepad: left stick moves, right stick turns.</span> Axes: x red, y green, z blue. Teal line: driven path.</p>
  <p class="rover-explanation">Wheel slip makes the estimated position drift and the map smear. My real rover uses slam_toolbox to correct its pose. This demo does not run slam_toolbox.</p>
  <p class="rover-detail">Parts-based reconstruction at metre scale. Chassis, wheels, motors and placement are estimates. C1 scan: 360°, 10 Hz, 0.72° spacing and up to 12 m for light targets. Auto-explore is illustrative obstacle avoidance. Follow view cuts away foreground walls and furniture.</p>
  <figure class="rover-saved" hidden><figcaption>Saved map <span>Unknown grey, free light, occupied dark</span></figcaption><img class="rover-saved-map" alt="Saved occupancy map from this simulation"></figure>`;
  root.insertBefore(panel, root.querySelector('.rover-status'));
  const stage = panel.querySelector('.rover-stage'), visuals = panel.querySelector('.rover-visuals');
  const layoutSelect = panel.querySelector('[aria-label="Layout"]'), viewSelect = panel.querySelector('[aria-label="View"]');
  for (const layout of layouts) { const opt = document.createElement('option'); opt.value = layout.id; opt.textContent = layout.name; layoutSelect.append(opt); }
  let sim = createSimulation(layouts[0].id), running = false, disposed = false, visible = false, frame = 0, last = null, frameCount = 0;
  let theme = options.theme, truthTrail = [], estimateTrail = [], lastTrail = 0, previousPad = null, autoExplore=false;
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = options.reducedMotion ?? preference.matches;
  root.dataset.reducedMotion = String(reducedMotion);
  const renderer = createRenderer(panel.querySelector('.rover-room'), panel.querySelector('.rover-map'), config);
  let worker;
  try {worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});}
  catch(error){renderer.dispose();throw error;}
  let pending=false,epoch=0,timeDebt=0,simulationUpdates=0;
  const knownLabel=panel.querySelector('.rover-known'),poseLabel=panel.querySelector('.rover-pose-label');
  let displayedKnown=-1,lastReadout_s=-Infinity;
  const keys = new Set(), abort = new AbortController(), signal = abort.signal;
  const touch = {forward:0,left:0,turn:0}, pointers = new Map();
  const focus = () => stage.focus({preventScroll:true});
  const paused = () => !running || !visible || document.hidden || disposed;
  const active = () => !paused() && stage.contains(document.activeElement);
  function getState() {
    return {knownCells:sim.knownCells,pose:{...sim.pose},estimatedPose:{...sim.estimatedPose},wheels:[...sim.wheels],
      scanCount:sim.scanCount,theme,running,paused:paused(),frameCount,reducedMotion,layout:sim.layout.id,drift:sim.drift,autoExplore,simulationUpdates,elapsed_s:sim.elapsed_s,render:renderer.getState()};
  }
  function synchronize() {
    epoch++;timeDebt=0;pending=true;
    worker.postMessage({type:'replace',epoch,state:sim});
  }
  worker.onmessage=({data})=>{
    if(disposed||data.epoch!==epoch)return;
    pending=false;
    if(data.type==='error'){options.onFailure(new Error(data.message));return;}
    if(data.type==='state'&&!paused()){Object.assign(sim,data.state);simulationUpdates++;}
  };
  worker.onerror=error=>{error.preventDefault();if(!disposed)options.onFailure(error);};
  function release() {
    keys.clear(); Object.assign(touch,{forward:0,left:0,turn:0});
    sim.wheels.fill(0);
    if(orbitPointer&&room.hasPointerCapture(orbitPointer.id))room.releasePointerCapture(orbitPointer.id);
    orbitPointer=null;
    for (const [id,pad] of pointers) if (pad.hasPointerCapture(id)) pad.releasePointerCapture(id);
    pointers.clear(); panel.querySelectorAll('.rover-stick i').forEach(i=>i.style.transform='');
  }
  function draw(forceMap=false) {
    if (disposed) return;
    renderer.draw(sim,{theme,view:viewSelect.value,reducedMotion,truthTrail,estimateTrail,forceMap}); frameCount++;
    const hidePose=!renderer.getState().ghostVisible;if(poseLabel.hidden!==hidePose)poseLabel.hidden=hidePose;
    if(displayedKnown!==sim.knownCells&&(forceMap||sim.elapsed_s-lastReadout_s>=.1||sim.elapsed_s<lastReadout_s)){knownLabel.textContent = `${sim.knownCells.toLocaleString()} cells observed`;displayedKnown=sim.knownCells;lastReadout_s=sim.elapsed_s;}
  }
  function command() {
    const pad = [...(navigator.getGamepads?.() ?? [])].find(p=>p?.connected && p.mapping==='standard');
    if (previousPad !== null && (!pad || pad.index !== previousPad)) { previousPad=null; stop(); return {forward:0,left:0,turn:0}; }
    if(active())previousPad = pad?.index ?? null;
    const deadzone = n => Math.abs(n || 0) < .15 ? 0 : Math.sign(n)*Math.min(1,(Math.abs(n)-.15)/.85);
    const padInput=active()&&pad&&{forward:-deadzone(pad.axes[1]),left:-deadzone(pad.axes[0]),turn:-deadzone(pad.axes[2])};
    if(padInput&&Object.values(padInput).some(Boolean)){setAuto(false);return padInput;}
    if(autoExplore&&!reducedMotion)return autoCommand(sim);
    if (!active()) return {forward:0,left:0,turn:0};
    return {forward:touch.forward || Number(keys.has('KeyW'))-Number(keys.has('KeyS')),
      left:touch.left || Number(keys.has('KeyA'))-Number(keys.has('KeyD')),
      turn:touch.turn || Number(keys.has('KeyQ'))-Number(keys.has('KeyE'))};
  }
  function tick(now) {
    frame=0; if (paused()) return;
    const dt = last === null ? 0 : Math.min(config.timing.frame_catchup_s, (now-last)/1000); last=now;
    try {
      const input = command(); if (paused()) return;
      timeDebt=Math.min(config.timing.frame_catchup_s,timeDebt+dt);
      if(!pending&&timeDebt>0){pending=true;worker.postMessage({type:'step',epoch,command:input,dt_s:timeDebt});timeDebt=0;}
      if (sim.elapsed_s-lastTrail > .1) {
        lastTrail=sim.elapsed_s; truthTrail.push({...sim.pose}); estimateTrail.push({...sim.estimatedPose});
        if (truthTrail.length>800) {truthTrail.shift();estimateTrail.shift();}
      }
      draw();
    } catch(error) { options.onFailure(error); return; }
    frame=requestAnimationFrame(tick);
  }
  function resume() { root.dataset.paused=String(paused()); if (!paused()&&!frame) {last=null;frame=requestAnimationFrame(tick);} }
  function pause() { cancelAnimationFrame(frame);frame=0;last=null;release();synchronize();root.dataset.paused='true'; }
  function inViewport() { const bounds = stage.getBoundingClientRect(); return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.right > 0 && bounds.top < innerHeight && bounds.left < innerWidth; }
  function start() {
    stage.scrollIntoView({block: 'nearest', behavior: 'instant'});
    visible = inViewport();
    if(disposed) return; running=true; root.dataset.running='true'; setAuto(true); focus(); resume();
    options.onStatus(reducedMotion ? 'Mapping is on. Scan animation is hidden for reduced motion.' : 'Auto-explore is on. Use a key or stick to take control.');
  }
  function stop() {
    if(disposed) return; running=false;root.dataset.running='false';previousPad=null;pause();if(visible&&!document.hidden)draw();options.onStop();
    options.onStatus('Stopped. The map is kept. Start mapping to continue.');
  }
  function reset() { resetMap(sim);delete sim.scanPacked;synchronize();truthTrail=[];estimateTrail=[];lastTrail=0;panel.querySelector('.rover-saved').hidden=true;draw(true); }
  function setAuto(value) {const next=Boolean(value)&&!reducedMotion;if(next===autoExplore)return;autoExplore=next;panel.querySelector('[data-action=auto]').setAttribute('aria-pressed',String(autoExplore));if(running)options.onStatus(autoExplore?'Auto-explore is on. Use a key or stick to take control.':'You have control. Use the keys or sticks to drive.');}
  panel.querySelector('[data-action=auto]').addEventListener('click',()=>{setAuto(!autoExplore);focus();},{signal});
  panel.querySelector('[data-action=camera]').addEventListener('click',e=>{const top=renderer.getState().cameraMode!=='top';renderer.setCamera(top?'top':'follow');e.target.textContent=top?'Follow camera':'Top-down';draw();},{signal});
  for(const [action,factor] of [['near',.8],['far',1.25]])panel.querySelector('[data-action='+action+']').addEventListener('click',()=>{renderer.zoom(factor);draw();},{signal});
  const room=panel.querySelector('.rover-room');let orbitPointer=null;
  room.addEventListener('pointerdown',e=>{if(paused())return;focus();orbitPointer={id:e.pointerId,x:e.clientX,y:e.clientY};room.setPointerCapture(e.pointerId);},{signal});
  room.addEventListener('pointermove',e=>{if(paused()||orbitPointer?.id!==e.pointerId)return;renderer.orbit(e.clientX-orbitPointer.x,e.clientY-orbitPointer.y);orbitPointer.x=e.clientX;orbitPointer.y=e.clientY;panel.querySelector('[data-action=camera]').textContent='Top-down';},{signal});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])room.addEventListener(event,()=>{orbitPointer=null;},{signal});
  room.addEventListener('webglcontextlost',e=>{e.preventDefault();if(!disposed)options.onFailure();},{signal});
  panel.querySelector('[data-action=stop]').addEventListener('click',stop,{signal});
  panel.querySelector('[data-action=reset]').addEventListener('click',()=>{reset();focus();},{signal});
  panel.querySelector('[data-action=save]').addEventListener('click',()=>{
    draw(true);panel.querySelector('.rover-saved-map').src=renderer.exportMap();panel.querySelector('.rover-saved').hidden=false;
    options.onStatus('Map saved below as an image. It stays on this page.');
  },{signal});
  layoutSelect.addEventListener('change',()=>{release();sim=createSimulation(layoutSelect.value);panel.querySelector('[aria-label="Wheel slip"]').checked=false;reset();focus();},{signal});
  viewSelect.value='split';
  const applyView = () => {visuals.dataset.view=viewSelect.value;draw(true);};
  viewSelect.addEventListener('change',applyView,{signal});
  panel.querySelector('[aria-label="Wheel slip"]').addEventListener('change',e=>{
    setDrift(sim,e.target.checked);delete sim.scanPacked;synchronize();truthTrail=[];estimateTrail=[];lastTrail=sim.elapsed_s;
    panel.querySelector('.rover-saved').hidden=true;focus();draw();
  },{signal});
  root.addEventListener('keydown',e=>{
    if(e.code==='Escape'&&running) {e.preventDefault();stop();root.querySelector('.rover-start').focus();return;}
    if (!active()) return;
    if(e.target.matches('select,input,button')) return;
    setAuto(false);
    if(!movementKeys.has(e.code))return;
    e.preventDefault();keys.add(e.code);
  },{signal});
  window.addEventListener('keyup',e=>{keys.delete(e.code);},{signal});
  stage.addEventListener('focusout',e=>{if(!stage.contains(e.relatedTarget)) release();},{signal});
  window.addEventListener('blur',release,{signal});
  window.addEventListener('gamepaddisconnected',()=>{if(previousPad!==null)stop();},{signal});
  for(const pad of panel.querySelectorAll('.rover-stick')) {
    const update=e=>{
      const box=pad.getBoundingClientRect(), radius=box.width*.38;
      let x=(e.clientX-box.x-box.width/2)/radius,y=(e.clientY-box.y-box.height/2)/radius;
      const length=Math.max(1,Math.hypot(x,y));x/=length;y/=length;
      if(pad.dataset.stick==='translation'){touch.forward=-y;touch.left=-x;}else{touch.turn=-x;y=0;}
      pad.querySelector('i').style.transform=`translate(${x*radius}px,${y*radius}px)`;
    };
    pad.addEventListener('pointerdown',e=>{
      if(paused()||[...pointers.values()].includes(pad))return;
      e.preventDefault();setAuto(false);focus();pad.setPointerCapture(e.pointerId);pointers.set(e.pointerId,pad);update(e);
    },{signal});
    pad.addEventListener('pointermove',e=>{if(pointers.get(e.pointerId)===pad){e.preventDefault();update(e);}},{signal});
    const up=e=>{if(pointers.get(e.pointerId)!==pad)return;pointers.delete(e.pointerId);
      if(pad.dataset.stick==='translation'){touch.forward=0;touch.left=0;}else touch.turn=0;
      pad.querySelector('i').style.transform='';};
    for(const type of ['pointerup','pointercancel','lostpointercapture']) pad.addEventListener(type,up,{signal});
  }
  document.addEventListener('visibilitychange',()=>document.hidden?pause():resume(),{signal});
  preference.addEventListener('change',()=>{if(options.reducedMotion===undefined){reducedMotion=preference.matches;root.dataset.reducedMotion=String(reducedMotion);if(reducedMotion)setAuto(false);}},{signal});
  const visibility = new IntersectionObserver(entries=>{visible=inViewport();if(visible)resume();else pause();});
  const size = new ResizeObserver(()=>{if(!document.hidden && visible)draw();});
  function dispose(){if(disposed)return;pause();disposed=true;worker.terminate();abort.abort();visibility.disconnect();size.disconnect();renderer.dispose();panel.remove();}
  try { visuals.dataset.view=viewSelect.value;draw();visibility.observe(stage);size.observe(stage); }
  catch(error) { dispose();throw error; }
  return {start,stop,getState,dispose,setTheme(value){theme=value;if(visible&&!document.hidden)draw();}};
}
