import { createSimulation, stepSimulation, selectMode, release, config } from './engine.js';
import { browserReport } from './sticks.js';
import { createView } from './render.js';

export async function createRobot(root,options) {
  const panel=document.createElement('div');panel.className='arduino-live';
  panel.innerHTML=`<div class="arduino-toolbar">
    <div class="arduino-modes" role="group" aria-label="Driving mode"><button type="button" data-mode="manual" aria-pressed="true">Manual</button><button type="button" data-mode="auto" aria-pressed="false">Auto</button></div>
    <label>Speed <select aria-label="Manual speed"><option value="normal">Normal</option><option value="slow">Slow (LB)</option><option value="turbo">Turbo (RB)</option></select></label>
    <div class="arduino-actions"><button type="button" data-action="reset">Reset</button><button type="button" data-action="stop">Stop</button></div>
  </div>
  <div class="arduino-stage" tabindex="0" aria-label="Drive robot. W S forward and back, A D turn, Escape stops.">
    <div class="arduino-visuals"><div class="arduino-room"></div>
      <aside class="arduino-sidebar"><div class="arduino-sensor-values"><span class="arduino-left">Left <b></b></span><span class="arduino-right">Right <b></b></span></div>
      <p class="arduino-reading-kind">Range preview</p><h3>What it is doing</h3><ol class="arduino-log" aria-label="Robot decisions"></ol>
      <p class="arduino-sensor-note">Two front ToF sensors steer it. The centre ultrasonic module is unused in this code.</p></aside></div>
    <div class="arduino-touch"><div class="arduino-stick" role="group" aria-label="Drive and steer touch stick"><i></i></div><p>Drag to drive and steer.<br>Release to stop.<br>Auto drives on its own.</p></div>
  </div>
  <p class="arduino-contact" hidden>Touching an obstacle. Reverse or turn, or press Reset.</p>
  <p class="arduino-help"><span class="demo-key-guide">Drag the view to orbit. W/S drive, A/D turn. Shift turbo, Ctrl slow, Esc stops.<br>Gamepad: left stick drives and turns. LB slow, RB turbo. LT manual, RT auto.</span><span class="demo-touch-guide">Drag the stick to drive and steer. Release to stop. Choose Auto to watch the sensor readings.</span></p>
  <p class="arduino-note">Simulation using my control code. Size and speed are estimates. The cones illustrate sensor direction; decisions use ideal centre rays.</p>`;
  root.insertBefore(panel,root.querySelector('.arduino-status'));
  const stage=panel.querySelector('.arduino-stage'),speed=panel.querySelector('select'),stick=panel.querySelector('.arduino-stick');
  const abort=new AbortController(),signal=abort.signal,keys=new Set(),touch={x:0,y:0};
  const pref=matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion=options.reducedMotion??pref.matches,sim=createSimulation(),running=false,visible=false,disposed=false;
  let frame=0,last=null,frameCount=0,pointer=null,previousPad=null,theme=options.theme,renderedLog='';
  let renderer;
  try{renderer=await createView(panel.querySelector('.arduino-room'),{modelUrl:options.modelUrl,theme:options.theme,signal:options.signal});}catch(error){panel.remove();throw error;}
  const paused=()=>!running||!visible||document.hidden||disposed;
  const focused=()=>stage.contains(document.activeElement);
  const focus=()=>stage.focus({preventScroll:true});
  function clear(){
    keys.clear();touch.x=touch.y=0;release(sim);
    const id=pointer;pointer=null;
    if(id!==null&&stick.hasPointerCapture(id))stick.releasePointerCapture(id);
    stick.querySelector('i').style.transform='';
  }
  function getState(){return {running,paused:paused(),theme,reducedMotion,frameCount,steps:sim.steps,pose:{...sim.pose},
    wheel_angles_rad:[...sim.wheel_angles_rad],renderMetrics:renderer.metrics(),mode:sim.transmitter.mode?'auto':'manual',receiver:{...sim.receiver,packet:{...sim.receiver.packet}},
    contacts:sim.contacts,blocked:sim.blocked,elapsed_ms:sim.elapsed_ms,log:sim.log.map(row=>({...row}))};}
  function draw(){
    if(disposed)return;
    renderer.update(sim);renderer.render();frameCount++;
    const auto=sim.transmitter.mode===1;
    for(const button of panel.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String((button.dataset.mode==='auto')===auto));
    speed.disabled=auto;stick.setAttribute('aria-disabled',String(auto));
    panel.querySelector('.arduino-reading-kind').textContent=auto?'Filtered range used by the code':'Range preview (manual ignores sensors)';
    for(const [i,side] of ['left','right'].entries()){
      const cm=auto?(i?sim.receiver.smoothR:sim.receiver.smoothL):sim.beams[i].cm;
      panel.querySelector('.arduino-'+side+' b').textContent=cm<0?'No return':`${Math.round(cm)} cm`;
    }
    const log=JSON.stringify(sim.log);
    if(log!==renderedLog){renderedLog=log;const list=panel.querySelector('.arduino-log');list.replaceChildren();
      for(const row of sim.log){const li=document.createElement('li');li.textContent=row.text;list.append(li);}}
    panel.querySelector('.arduino-contact').hidden=!sim.blocked;
    root.dataset.paused=String(paused());root.dataset.reducedMotion=String(reducedMotion);
  }
  function command(){
    if(!focused())return browserReport();
    const pad=[...(navigator.getGamepads?.()??[])].find(p=>p?.connected&&p.mapping==='standard');
    if(previousPad!==null&&(!pad||pad.index!==previousPad)){stop();return browserReport();}
    previousPad=pad?.index??null;
    const pressed=i=>!!pad?.buttons[i]?.pressed;
    if(pad)return browserReport({x:pad.axes[0],y:pad.axes[1],slow:pressed(4),turbo:pressed(5),manual:pressed(6),auto:pressed(7)});
    return browserReport({x:touch.x||Number(keys.has('KeyD'))-Number(keys.has('KeyA')),
      y:touch.y||Number(keys.has('KeyS'))-Number(keys.has('KeyW')),
      slow:speed.value==='slow'||keys.has('ControlLeft')||keys.has('ControlRight'),
      turbo:speed.value==='turbo'||keys.has('ShiftLeft')||keys.has('ShiftRight')});
  }
  function tick(now){
    frame=0;if(paused())return;
    const dt=last===null?0:Math.min(config.timing.catchup_s,(now-last)/1000);last=now;
    try{const report=command();if(paused())return;stepSimulation(sim,report,dt);draw();}
    catch{options.onFailure();return;}
    frame=requestAnimationFrame(tick);
  }
  function resume(){root.dataset.paused=String(paused());renderer.controls.enabled=!paused();if(!paused()&&!frame){last=null;frame=requestAnimationFrame(tick);}}
  function pause(){renderer.controls.enabled=false;cancelAnimationFrame(frame);frame=0;last=null;clear();root.dataset.paused='true';}
  function inViewport(){ const bounds = stage.getBoundingClientRect(); return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.right > 0 && bounds.top < innerHeight && bounds.left < innerWidth; }
  function start(){if(disposed)return;stage.scrollIntoView({block:'nearest',behavior:'instant'});visible=inViewport();running=true;root.dataset.running='true';renderer.resize();focus();resume();options.onStatus('Robot on. Choose Manual or Auto. Escape or Stop releases the controls.');}
  function stop(){if(disposed)return;running=false;root.dataset.running='false';previousPad=null;pause();options.onStop();options.onStatus('Stopped. Start robot to continue, or Reset to return to the start.');}
  function setMode(mode){clear();selectMode(sim,mode);sim.lastAction=null;focus();if(visible&&!document.hidden)draw();}
  panel.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.mode),{signal}));
  panel.querySelector('[data-action=reset]').addEventListener('click',()=>{clear();sim=createSimulation();renderer.home(sim.pose);speed.value='normal';renderedLog='';focus();if(visible&&!document.hidden)draw();},{signal});
  panel.querySelector('[data-action=stop]').addEventListener('click',()=>{stop();root.querySelector('.arduino-start').focus();},{signal});
  speed.addEventListener('change',()=>{clear();focus();},{signal});
  root.addEventListener('keydown',e=>{
    if(e.code==='Escape'&&running){e.preventDefault();stop();root.querySelector('.arduino-start').focus();return;}
    if(paused()||!focused()||e.target.matches('input,select,button'))return;
    if(!['KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','ControlLeft','ControlRight'].includes(e.code))return;
    e.preventDefault();keys.add(e.code);
  },{signal});
  window.addEventListener('keyup',e=>keys.delete(e.code),{signal});
  stage.addEventListener('focusout',e=>{if(!stage.contains(e.relatedTarget))clear();},{signal});
  window.addEventListener('blur',()=>{if(running)stop();},{signal});
  window.addEventListener('gamepaddisconnected',()=>{if(previousPad!==null)stop();},{signal});
  function move(e){
    const box=stick.getBoundingClientRect(),r=box.width*.38;
    let x=(e.clientX-box.x-box.width/2)/r,y=(e.clientY-box.y-box.height/2)/r;
    const length=Math.max(1,Math.hypot(x,y));x/=length;y/=length;
    touch.x=x;touch.y=y;stick.querySelector('i').style.transform=`translate(${x*r}px,${y*r}px)`;
  }
  stick.addEventListener('pointerdown',e=>{if(paused()||pointer!==null||sim.transmitter.mode)return;e.preventDefault();focus();pointer=e.pointerId;stick.setPointerCapture(pointer);move(e);},{signal});
  stick.addEventListener('pointermove',e=>{if(e.pointerId===pointer){e.preventDefault();move(e);}},{signal});
  for(const event of ['pointerup','pointercancel','lostpointercapture'])stick.addEventListener(event,e=>{if(e.pointerId===pointer)clear();},{signal});
  document.addEventListener('visibilitychange',()=>document.hidden?pause():resume(),{signal});
  pref.addEventListener('change',()=>{if(options.reducedMotion===undefined)reducedMotion=pref.matches;},{signal});
  const intersection=new IntersectionObserver(entries=>{visible=inViewport();if(visible)resume();else pause();});
  const resize=new ResizeObserver(()=>{if(!paused()){renderer.resize();draw();}});
  function dispose(){if(disposed)return;pause();disposed=true;abort.abort();intersection.disconnect();resize.disconnect();renderer.dispose();panel.remove();}
  try{renderer.resize();draw();intersection.observe(stage);resize.observe(stage);}catch(error){dispose();throw error;}
  return {start,stop,getState,dispose,setTheme(value){theme=value;renderer.setTheme(value);if(!paused())draw();}};
}
