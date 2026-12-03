// Lightweight entry point: three.js and the solver load only after Start.
export async function mount(element, options = {}) {
  if (!(element instanceof HTMLElement)) throw new TypeError('mount needs an element');
  const root=document.createElement('section'); root.className='arm-demo';
  root.setAttribute('aria-label','Interactive robotic arm');
  root.innerHTML=`<div class="arm-poster"><img loading="lazy" width="1100" height="620" alt="Model of my blue robotic arm with its black vented base and curved gripper" />
    <div class="arm-start-modes" role="group" aria-label="Start in a control mode">
      <div class="arm-start"><button type="button" data-start-mode="reach">Move the arm</button></div>
      <button type="button" data-start-mode="joint">Joints</button>
    </div></div>
    <p class="arm-failure" role="status" hidden></p><div class="arm-live" hidden></div>`;
  element.append(root);
  const poster=root.querySelector('.arm-poster');
  const starts=[...root.querySelectorAll('[data-start-mode]')];
  let opener=starts[0];
  const live=root.querySelector('.arm-live'), failure=root.querySelector('.arm-failure');
  const posterURL=new URL(options.posterUrl || '../media/poster.webp',import.meta.url);
  if(posterURL.origin!==location.origin) { root.remove(); throw new Error('The poster must share the page origin'); }
  poster.querySelector('img').src=posterURL.href;
  const fallback=element.querySelector(':scope > [data-arm-fallback]');
  const fallbackWasHidden=fallback?.hidden;
  if(fallback) fallback.hidden=true;
  let active=null, disposed=false, generation=0, pending=false;
  let onScreen=false;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const reduced=()=>typeof options.reducedMotion==='boolean'?options.reducedMotion:motion.matches;
  function theme() {
    active?.setTheme();
  }
  theme();
  
  
  function visibility() { active?.setActive(onScreen&&!document.hidden); }
  const observer=new IntersectionObserver(entries=>{onScreen=entries[0].isIntersecting;visibility();});
  observer.observe(root);
  document.addEventListener('visibilitychange',visibility);
  const updateMotion=()=>active?.setReducedMotion(reduced());
  motion.addEventListener('change',updateMotion);
  function stop(message='',focus=true) {
    generation++; pending=false;
    active?.dispose(); active=null; live.replaceChildren(); live.hidden=true;
    poster.hidden=false; poster.removeAttribute('aria-busy');
    starts.forEach(button=>{button.disabled=false;});
    root.dataset.state='stopped'; failure.textContent=message; failure.hidden=!message;
    if(focus&&!disposed) opener.focus();
  }
  function escape(e) { if(e.key==='Escape'&&(active||pending)) { e.preventDefault(); stop(); } }
  async function begin(event) {
    if(disposed||active||pending) return;
    const token=++generation; pending=true;
    opener=event.currentTarget;
    poster.setAttribute('aria-busy','true');
    starts.forEach(button=>{button.disabled=true;});
    failure.hidden=true;
    try {
      const {createExperience}=await import('./experience.js');
      if(disposed||token!==generation) return;
      live.hidden=false;
      active=createExperience(live,{root,initialMode:opener.dataset.startMode,reducedMotion:reduced(),onStop:()=>stop(),
        onFailure:()=>stop('The 3D view could not run here. Try a browser with WebGL enabled.')});
      poster.hidden=true; root.dataset.state='running'; pending=false;
      poster.removeAttribute('aria-busy');
      live.querySelector('.arm-viewport').scrollIntoView({block:'nearest',behavior:'instant'});
      visibility(); active.focus();
    } catch {
      if(!disposed&&token===generation) stop('The 3D view could not load. You can try again.');
    }
  }
  starts.forEach(button=>button.addEventListener('click',begin));
  // Escape is the only document key listener and never captures keys before Start.
  document.addEventListener('keydown',escape);
  return {dispose() {
    if(disposed) return; disposed=true; stop('',false);
    observer.disconnect(); motion.removeEventListener('change',updateMotion);
    document.removeEventListener('visibilitychange',visibility); document.removeEventListener('keydown',escape);
    starts.forEach(button=>button.removeEventListener('click',begin)); root.remove();
    if(fallback) fallback.hidden=fallbackWasHidden;
  }};
}
