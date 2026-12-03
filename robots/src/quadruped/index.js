// This module stays small. three.js, the GLB and the renderer load only on Start.
export async function mount(element,options={}){
  const posterUrl=options.posterUrl??new URL('../../media/quadruped-poster.webp',import.meta.url).href;
  const posterPhoneUrl=options.posterPhoneUrl??options.posterUrl??new URL('../../media/quadruped-poster-phone.webp',import.meta.url).href;
  const modelUrl=options.modelUrl??new URL('../../media/quadruped-demo.glb',import.meta.url).href;
  const root=document.createElement('section');root.className='quad-demo';root.setAttribute('aria-label','Hybrid quadruped model');
  root.innerHTML=`<div class="quad-view"></div><img class="quad-poster" alt="Green quadruped with jointed legs and omni wheels"/><div class="quad-intro"><h2>Walk or roll</h2><p>A model of my hybrid quadruped. The dimensions and motion are estimates.</p><button type="button" class="quad-start">Start model</button><p class="quad-error" role="status"></p></div><div class="quad-toolbar" hidden><div class="quad-modes" role="group" aria-label="Movement mode"><button type="button" data-mode="walk" aria-pressed="true">Walk</button><button type="button" data-mode="drive" aria-pressed="false">Drive</button></div><button type="button" class="quad-reset">Reset</button><button type="button" class="quad-stop">Stop</button></div><p class="quad-help" hidden><span class="demo-key-guide">WASD or arrows to move. Drag to orbit. Escape stops.</span><span class="demo-touch-guide">Hold a direction to move. Drag the model to turn the view.</span></p><div class="quad-touch" role="group" aria-label="Touch movement" hidden><button type="button" data-input="forward" aria-label="Move forward">Forward</button><div><button type="button" data-input="left" aria-label="Turn left">Left</button><button type="button" data-input="back" aria-label="Move backward">Back</button><button type="button" data-input="right" aria-label="Turn right">Right</button></div></div><span class="quad-status" role="status" hidden>Walk mode</span>`;
  element.append(root);const $=s=>root.querySelector(s),poster=$('.quad-poster'),intro=$('.quad-intro'),startButton=$('.quad-start'),viewHost=$('.quad-view');
  const picture=document.createElement('picture'),source=document.createElement('source');source.media='(max-width: 600px)';source.srcset=posterPhoneUrl;
  poster.replaceWith(picture);picture.append(source,poster);poster.src=posterUrl;
  let disposed=false,active=false,visible=true,view=null,state=null,api=null,loading=null,request=null,raf=0,previous=0,frameCount=0,renderCount=0,lastRender=0,dirty=true,transition=false,token=0;
  const keys=new Set(),touch=new Set(),listeners=[];let gamepadEnabled=false;
  const on=(target,type,fn,opts)=>{target.addEventListener(type,fn,opts);listeners.push(()=>target.removeEventListener(type,fn,opts));};
  const theme=()=>'dark';
  const preference=matchMedia('(prefers-reduced-motion: reduce)');
  let reduced=options.reducedMotion??preference.matches;
  on(preference,'change',()=>{reduced=options.reducedMotion??preference.matches;dirty=true;emit();});
  function syncTheme(){view?.setTheme(theme());dirty=true;}syncTheme();
  
  const resize=new ResizeObserver(()=>{view?.resize();dirty=true;});resize.observe(viewHost);
  function clear(){keys.clear();touch.clear();gamepadEnabled=false;}
  function canRun(){return active&&visible&&!document.hidden&&!disposed;}
  function schedule(){if(canRun()&&!raf)raf=requestAnimationFrame(tick);}
  function pause(){cancelAnimationFrame(raf);raf=0;previous=0;clear();}
  const intersection=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(!visible)pause();else schedule();},{threshold:.01});intersection.observe(root);
  on(document,'visibilitychange',()=>{if(document.hidden)pause();else schedule();});
  on(window,'blur',clear);on(root,'focusout',e=>{if(!root.contains(e.relatedTarget))clear();});
  function inputs(){let forward=Number(keys.has('w')||keys.has('arrowup')||touch.has('forward'))-Number(keys.has('s')||keys.has('arrowdown')||touch.has('back'));
    let turn=Number(keys.has('a')||keys.has('arrowleft')||touch.has('left'))-Number(keys.has('d')||keys.has('arrowright')||touch.has('right'));
    if(gamepadEnabled&&navigator.getGamepads){const g=Array.from(navigator.getGamepads()).find(g=>g?.mapping==='standard');if(g){const dead=v=>Math.abs(v)>.18?v:0;forward=forward||-dead(g.axes[1]??0);turn=turn||-dead(g.axes[0]??0);}}
    return {forward,turn};}
  function emit(){root.dispatchEvent(new CustomEvent('quadruped:state',{bubbles:true,detail:getState()}));}
  function tick(now){raf=0;if(!canRun())return;const dt=previous?Math.min((now-previous)/1000,.05):0;previous=now;
    const input=inputs(),moving=input.forward||input.turn;transition=state.blend!==(state.mode==='drive'?1:0);
    if(moving||transition){api.step(state,input,dt);view.update(state);dirty=true;}
    if(dirty){view.render();renderCount++;lastRender=now;dirty=false;}frameCount++;schedule();}
  function reveal(running){poster.hidden=running;intro.hidden=running;for(const q of ['.quad-toolbar','.quad-help','.quad-touch','.quad-status'])$(q).hidden=!running;root.classList.toggle('is-active',running);}
  async function start(){if(disposed||active)return;if(loading)return loading;const attempt=++token;startButton.disabled=true;startButton.textContent='Loading model';$('.quad-error').textContent='';
    loading=(async()=>{try{
      if(!view){request=new AbortController();const [render,motion]=await Promise.all([import('./render.js'),import('./motion.js')]);api=motion;
        const created=await render.createView(viewHost,{modelUrl,theme:theme(),signal:request.signal});
        if(disposed||attempt!==token){created.dispose();return;}view=created;state=api.createState();
        view.controls.addEventListener('change',()=>{dirty=true;});
        on(view.renderer.domElement,'webglcontextlost',e=>{e.preventDefault();stop();view.dispose();view=null;$('.quad-error').textContent='The 3D view stopped. Try starting it again.';});
      }
      if(disposed||attempt!==token)return;active=true;view.controls.enabled=true;view.update(state);view.render();reveal(true);view.renderer.domElement.focus({preventScroll:true});gamepadEnabled=true;previous=0;dirty=true;schedule();emit();
    }catch(error){if(!disposed&&attempt===token){active=false;reveal(false);$('.quad-error').textContent='The model could not load. You can still view the robot above.';options.onFailure?.(error);}}
    finally{if(attempt===token){loading=null;startButton.disabled=false;startButton.textContent='Start model';}}})();return loading;
  }
  function stop(){active=false;pause();if(view)view.controls.enabled=false;reveal(false);if(!disposed)startButton.focus({preventScroll:true});emit();}
  function reset(){if(!state)return;clear();state=api.createState();view.update(state);dirty=true;syncMode();emit();}
  function syncMode(){root.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===state?.mode)));$('.quad-status').textContent=state?.mode==='drive'?'Drive mode':'Walk mode';}
  function setMode(mode){if(!active||!['walk','drive'].includes(mode))return;state.mode=mode;clear();gamepadEnabled=true;dirty=true;syncMode();emit();}
  function getState(){return {active,paused:!canRun(),loading:!!loading,mode:state?.mode??'walk',blend:state?.blend??0,position:[state?.x??0,state?.z??0],heading:state?.heading??0,wheels:state?.wheels??[0,0,0,0],frameCount,renderCount,lastRender,reducedMotion:reduced};}
  on(startButton,'click',start);on($('.quad-stop'),'click',stop);on($('.quad-reset'),'click',reset);
  root.querySelectorAll('[data-mode]').forEach(b=>on(b,'click',()=>{setMode(b.dataset.mode);view?.renderer.domElement.focus({preventScroll:true});}));
  on(root,'keydown',e=>{if(!active)return;if(e.key==='Escape'){e.preventDefault();stop();return;}const key=e.key.toLowerCase();if(['w','a','s','d','arrowup','arrowdown','arrowleft','arrowright'].includes(key)){e.preventDefault();keys.add(key);gamepadEnabled=true;}});
  on(root,'keyup',e=>{if(keys.has(e.key.toLowerCase()))e.preventDefault();keys.delete(e.key.toLowerCase());});
  root.querySelectorAll('[data-input]').forEach(b=>{on(b,'pointerdown',e=>{if(!active)return;e.preventDefault();b.setPointerCapture(e.pointerId);touch.add(b.dataset.input);});for(const event of ['pointerup','pointercancel','lostpointercapture'])on(b,event,()=>touch.delete(b.dataset.input));});
  function dispose(){if(disposed)return;disposed=true;active=false;token++;request?.abort();pause();resize.disconnect();intersection.disconnect();listeners.forEach(f=>f());view?.dispose();view=null;root.remove();}
  return {dispose,start,stop,reset,setMode,getState};
}
