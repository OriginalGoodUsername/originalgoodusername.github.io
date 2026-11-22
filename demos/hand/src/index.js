// Poster-only entry. WebGL waits for either Start button; tracking waits for camera consent.
export async function mount(element, options = {}) {
  if (!(element instanceof HTMLElement)) throw new TypeError('mount needs an element');
  const root=document.createElement('section');root.className='hand-demo';root.dataset.state='poster';
  root.setAttribute('aria-label','Interactive robotic hand');
  root.innerHTML=`<div class="hand-poster"><img width="1100" height="700" alt="Rendered model of my purple robotic hand" />
    <div class="hand-start"><p>Move a finger. Or let the hand follow yours.</p><div><button type="button" data-start="sliders">Use sliders</button>
    <button type="button" data-start="camera">Use my camera</button></div><p class="hand-privacy">Camera images stay on your device.</p></div></div>
    <p class="hand-failure" role="status" hidden></p><div class="hand-live" hidden></div>`;
  element.append(root);
  const poster=root.querySelector('.hand-poster'),live=root.querySelector('.hand-live'),failure=root.querySelector('.hand-failure');
  const buttons=[...root.querySelectorAll('[data-start]')];
  const posterURL=new URL(options.posterUrl||'../media/poster.webp',import.meta.url);
  if(posterURL.origin!==location.origin){root.remove();throw new Error('The poster must share the page origin');}
  poster.querySelector('img').src=posterURL.href;
  const fallback=element.querySelector(':scope > [data-hand-fallback]'),wasHidden=fallback?.hidden;
  if(fallback)fallback.hidden=true;
  let active=null,disposed=false,pending=false,generation=0,onScreen=true;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const reduced=()=>typeof options.reducedMotion==='boolean'?options.reducedMotion:motion.matches;
  function theme(){active?.setTheme();}
  function stop(message='',focus=false){
    generation++;pending=false;active?.dispose();active=null;live.replaceChildren();live.hidden=true;
    poster.hidden=false;buttons.forEach(b=>{b.disabled=false;});root.dataset.state='stopped';
    failure.textContent=message;failure.hidden=!message;if(focus&&!disposed)buttons[0].focus({preventScroll:true});
  }
  function inViewport(){ const bounds = root.getBoundingClientRect(); return bounds.width > 0 && bounds.height > 0 && bounds.bottom > 0 && bounds.right > 0 && bounds.top < innerHeight && bounds.left < innerWidth; }
  function visibility(){
    onScreen=inViewport();
    const visible=onScreen&&!document.hidden;
    if(!visible&&pending)stop('The hand paused. Start again when you are ready.');
    active?.setActive(visible);
  }
  theme();
  
  const observer=new IntersectionObserver(entries=>{
    // One delivery can include an exit followed by re-entry. Apply every change:
    // the exit must stop capture, while the last entry controls renderer sleep.
    for(const entry of entries){onScreen=entry.isIntersecting;visibility();}
  });observer.observe(root);
  document.addEventListener('visibilitychange',visibility);
  const updateMotion=()=>active?.setReducedMotion(reduced());motion.addEventListener('change',updateMotion);
  const escape=e=>{if(e.key==='Escape'&&(active||pending)){e.preventDefault();stop('',true);}};
  document.addEventListener('keydown',escape);
  async function begin(event){
    if(disposed||active||pending)return;
    event.currentTarget.scrollIntoView({block:'nearest',behavior:'instant'});
    const camera=event.currentTarget.dataset.start==='camera',token=++generation;pending=true;
    buttons.forEach(b=>{b.disabled=true;});failure.hidden=false;failure.textContent='Loading the hand...';
    try{
      const {createExperience}=await import('./experience.js');
      if(disposed||token!==generation)return;
      live.hidden=false;
      active=createExperience(live,{root,reducedMotion:reduced(),onStop:()=>stop('',true),
        onFailure:()=>stop('The 3D view could not run here. Try a browser with WebGL enabled.',true)});
      poster.hidden=true;failure.hidden=true;pending=false;root.dataset.state='running';visibility();active.focus();
      if(camera&&onScreen&&!document.hidden)active.startCamera();
    }catch{if(!disposed&&token===generation)stop('The 3D view could not load. You can try again.',true);}
  }
  buttons.forEach(b=>b.addEventListener('click',begin));
  return {dispose(){
    if(disposed)return;disposed=true;stop();observer.disconnect();motion.removeEventListener('change',updateMotion);document.removeEventListener('visibilitychange',visibility);
    document.removeEventListener('keydown',escape);buttons.forEach(b=>b.removeEventListener('click',begin));root.remove();
    if(fallback)fallback.hidden=wasHidden;
  }};
}
