// Classic worker intentionally: the unmodified MediaPipe loader uses importScripts.
let detector=null;
self.onmessage=async event=>{
  const message=event.data;
  try{
    if(message.type==='init'){
      const {HandLandmarker}=await import('../vendor/mediapipe/vision_bundle.mjs');
      const assets={
        'wasm/vision_wasm_nosimd_internal.js':new URL('../vendor/mediapipe/wasm/vision_wasm_nosimd_internal.js',self.location.href).href,
        'wasm/vision_wasm_nosimd_internal.wasm':new URL('../vendor/mediapipe/wasm/vision_wasm_nosimd_internal.wasm',self.location.href).href,
        'hand_landmarker.task':new URL('../vendor/mediapipe/hand_landmarker.task',self.location.href).href
      };
      const asset=path=>assets[path];
      self.Module = { printErr(line) {
        if (line.startsWith('INFO: ')) console.info(line);
        else if (line.startsWith('WARNING: ')) console.warn(line);
        else console.error(line);
      } };
      detector=await HandLandmarker.createFromOptions({
        wasmLoaderPath:asset('wasm/vision_wasm_nosimd_internal.js'),
        wasmBinaryPath:asset('wasm/vision_wasm_nosimd_internal.wasm'),
      },{baseOptions:{modelAssetPath:asset('hand_landmarker.task'),delegate:'CPU'},
        runningMode:'VIDEO',numHands:1,minHandDetectionConfidence:0.5,
        minHandPresenceConfidence:0.5,minTrackingConfidence:0.5});
      self.postMessage({type:'ready'});
    }else if(message.type==='frame'){
      try{
        const result=detector.detectForVideo(message.bitmap,message.timestamp_ms);
        self.postMessage({type:'result',landmarks:result.landmarks[0]||null});
      }finally{message.bitmap.close();}
    }
  }catch(error){self.postMessage({type:'error',message:String(error?.message||error)});}
};
