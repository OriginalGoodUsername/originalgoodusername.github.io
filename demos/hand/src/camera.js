import { CAMERA } from './parameters.js';
import { HAND_CONNECTIONS } from './mapping.js';

// Device lifecycle is separate from rendering. No detector bytes load until consent succeeds.
export function createCamera({video,overlay,onResult,onStatus,onMode}) {
  let generation=0,stream=null,worker=null,timer=0,startTimeout=0,dead=false,busy=false,lastTime=-1;
  const context=overlay.getContext('2d');
  const frameDelay_ms=1000/CAMERA.maxInferenceHz;
  function clearPreview(){context.clearRect(0,0,overlay.width,overlay.height);}
  function stop(message='Camera stopped. Use the sliders or start the camera again.'){
    generation++;clearTimeout(timer);clearTimeout(startTimeout);timer=0;startTimeout=0;
    worker?.terminate();worker=null;busy=false;lastTime=-1;
    if(stream)stream.getTracks().forEach(track=>{track.onended=null;track.stop();});stream=null;
    video.pause();video.srcObject=null;clearPreview();onMode('sliders');if(message)onStatus(message);
  }
  function draw(landmarks){
    clearPreview();if(!landmarks)return;
    const w=overlay.width,h=overlay.height;context.lineWidth=2;context.strokeStyle='#6bffac';
    context.beginPath();for(const [a,b] of HAND_CONNECTIONS){context.moveTo(landmarks[a].x*w,landmarks[a].y*h);context.lineTo(landmarks[b].x*w,landmarks[b].y*h);}context.stroke();
    context.fillStyle='#ffb0c8';for(const p of landmarks){context.beginPath();context.arc(p.x*w,p.y*h,3,0,Math.PI*2);context.fill();}
  }
  async function start(){
    if(dead)return;stop('');const token=generation;
    if(!navigator.mediaDevices?.getUserMedia){onStatus('Camera access needs HTTPS or localhost. The sliders still work.');return;}
    if(typeof Worker==='undefined'||typeof createImageBitmap==='undefined'){onStatus('Camera tracking is unavailable in this browser. The sliders still work.');return;}
    onMode('loading');onStatus('Allow camera access to let the hand follow you.');
    try{
      const candidate=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:'user',width:{ideal:CAMERA.width_px},height:{ideal:CAMERA.height_px}}});
      if(dead||token!==generation){candidate.getTracks().forEach(t=>t.stop());return;}
      stream=candidate;
      stream.getTracks().forEach(track=>{track.onended=()=>stop('The camera disconnected. The sliders still work.');});
      video.srcObject=stream;await video.play();
      if(dead||token!==generation)return;
      overlay.width=video.videoWidth||CAMERA.width_px;overlay.height=video.videoHeight||CAMERA.height_px;
      onStatus('Loading local hand tracking. The first start may take a moment.');
      worker=new Worker(new URL('./camera-worker.js',import.meta.url));
      startTimeout=setTimeout(()=>{if(token===generation)stop('Hand tracking took too long to load. Try again or use the sliders.');},60000);
      worker.onerror=event=>{event.preventDefault();if(token===generation)stop('Hand tracking could not start. The sliders still work.');};
      async function capture(){
        timer=0;if(dead||token!==generation||!worker)return;
        if(busy||video.readyState<2||video.currentTime===lastTime){timer=setTimeout(capture,frameDelay_ms);return;}
        busy=true;lastTime=video.currentTime;
        try{
          const bitmap=await createImageBitmap(video);
          if(dead||token!==generation||!worker){bitmap.close();return;}
          worker.postMessage({type:'frame',bitmap,timestamp_ms:performance.now()},[bitmap]);
        }catch{if(token===generation)stop('The camera frame could not be read. The sliders still work.');}
      }
      worker.onmessage=event=>{
        if(dead||token!==generation)return;
        const result=event.data;
        if(result.type==='ready'){
          clearTimeout(startTimeout);startTimeout=0;onMode('camera');onStatus('Hold one hand in view. Move it left or right to turn the wrist.');capture();
        }else if(result.type==='result'){
          busy=false;onResult(result.landmarks,draw);timer=setTimeout(capture,frameDelay_ms);
        }else if(result.type==='error')stop('Hand tracking could not run here. The sliders still work.');
      };
      worker.postMessage({type:'init'});
    }catch(error){
      if(dead||token!==generation)return;
      const denied=['NotAllowedError','SecurityError'].includes(error?.name);
      stop(denied?'Camera access was not allowed. You can use the sliders.':'No camera could be opened. You can use the sliders.');
    }
  }
  return {start,stop,dispose(){if(dead)return;dead=true;stop('');}};
}
