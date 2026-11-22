/** Same-origin poster and start gate. Heavy modules load only after Start robot. */
export async function mount(element,options={}){
  if(!element||!['dark', undefined].includes(options.theme))throw new TypeError('Expected an element and valid theme.');
  function local(value,fallback){const url=new URL(value||fallback,value?document.baseURI:import.meta.url);if(url.origin!==location.origin)throw new TypeError('Demo assets must share the page origin.');return url.href;}
  const posterUrl=local(options.posterUrl,'../../media/arduino-robot-poster.webp'),modelUrl=local(options.modelUrl,'../../media/arduino-robot-demo.glb');
  const root=document.createElement('section');root.className='arduino-demo';root.setAttribute('aria-label','Arduino robot simulation');
  root.dataset.ready='false';root.dataset.running='false';root.dataset.paused='true';
  root.innerHTML='<img class="arduino-poster" alt="3D model of my black wedge robot in a simulated room"><div class="arduino-gate"><h2>Drive my robot</h2><p>Try the two-sensor avoidance code in a simulated room.</p><button type="button" class="arduino-start">Start robot</button></div><p class="arduino-status" role="status">Simulation. Geometry and speed are estimates.</p>';
  root.querySelector('img').src=posterUrl;element.append(root);
  const button=root.querySelector('button'),status=root.querySelector('.arduino-status'),events=new AbortController();
  const theme=()=>'dark';
  let instance=null,disposed=false,loading=false,generation=0,request,timer,finalState;
  const sync=()=>{instance?.setTheme(theme());};
  sync();
  function failure(error){instance?.dispose();instance=null;root.dataset.ready='false';root.dataset.running='false';root.dataset.paused='true';root.querySelector('.arduino-live')?.remove();button.disabled=false;button.hidden=false;status.textContent='The simulation could not start. The preview is still here. Try again.';options.onFailure?.(error);}
  async function start(){if(disposed||loading)return;if(instance){instance.start();button.hidden=true;return;}
    loading=true;button.disabled=true;status.textContent='Opening the room...';const current=++generation;request=new AbortController();
    timer=setTimeout(()=>{generation++;request.abort();loading=false;failure(Error('Load timeout'));},20000);
    try{const {createRobot}=await import('./runtime.js');if(disposed||current!==generation)return;
      const candidate=await createRobot(root,{...options,modelUrl,signal:request.signal,theme:theme(),onFailure:failure,onStop(){button.hidden=false;},onStatus(text){status.textContent=text;}});
      if(disposed||current!==generation){candidate.dispose();return;}instance=candidate;instance.setTheme(theme());root.dataset.ready='true';instance.start();button.hidden=true;
    }catch(error){if(!disposed&&current===generation)failure(error);}
    finally{if(current===generation){clearTimeout(timer);loading=false;button.disabled=false;}}
  }
  function stop(){generation++;clearTimeout(timer);request?.abort();loading=false;button.disabled=false;instance?.stop();}
  button.addEventListener('click',start,{signal:events.signal});
  return{start,stop,getState:()=>instance?.getState()??finalState??{running:false,paused:true,loading,theme:theme(),frameCount:0,steps:0,reducedMotion:options.reducedMotion??matchMedia('(prefers-reduced-motion: reduce)').matches},
    dispose(){if(disposed)return;disposed=true;stop();events.abort();finalState={...instance?.getState(),running:false,paused:true};instance?.dispose();instance=null;root.remove();}};
}
