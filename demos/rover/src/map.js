/** Readable occupancy panel and optional floor texture. */
export function createMap(canvas) {
  const raster=document.createElement('canvas'),buffer=raster.getContext('2d'),ctx=canvas.getContext('2d');
  if(!buffer||!ctx)throw new Error('Map canvas is unavailable.');
  let lastSample=-1,lastTheme='',lastView='',lastWidth=0,image=null,pixels=null;
  const colors=[[136,146,152],[31,42,48],[241,242,237]].map(rgb=>new Uint32Array(new Uint8Array([...rgb,255]).buffer)[0]);
  function draw(sim,{theme,estimateTrail,view},force=false) {
    const bounds=canvas.getBoundingClientRect(),ratio=Math.min(devicePixelRatio||1,2);
    const width=Math.max(1,Math.round(bounds.width*ratio)),height=Math.max(1,Math.round(bounds.height*ratio));
    if(!force&&sim.sampleCount-lastSample<500&&lastSample<=sim.sampleCount&&lastTheme===theme&&lastView===view&&lastWidth===width)return false;
    lastSample=sim.sampleCount;lastTheme=theme;lastView=view;lastWidth=width;
    if(raster.width!==sim.grid.width||raster.height!==sim.grid.height||!image){raster.width=sim.grid.width;raster.height=sim.grid.height;image=buffer.createImageData(raster.width,raster.height);pixels=new Uint32Array(image.data.buffer);}
    const {grid}=sim;
    for(let y=0;y<grid.height;y++)for(let x=0;x<grid.width;x++) {
      const i=y*grid.width+x,j=(grid.height-1-y)*grid.width+x;
      pixels[j]=colors[!grid.seen[i]?0:grid.logOdds[i]>0?1:2];
    }
    buffer.putImageData(image,0,0);if(canvas.width!==width)canvas.width=width;if(canvas.height!==height)canvas.height=height;
    ctx.fillStyle=theme==='light'?'#e2e7e9':'#151b22';ctx.fillRect(0,0,width,height);
    const padding=10*ratio,scale=Math.min((width-2*padding)/sim.layout.width_m,(height-2*padding)/sim.layout.height_m);
    const ox=(width-sim.layout.width_m*scale)/2,oy=(height+sim.layout.height_m*scale)/2;
    const xy=p=>[ox+p.x*scale,oy-p.y*scale];
    ctx.imageSmoothingEnabled=false;ctx.drawImage(raster,ox,oy-sim.layout.height_m*scale,sim.layout.width_m*scale,sim.layout.height_m*scale);
    ctx.strokeStyle='#c37940';ctx.lineWidth=1.5*ratio;ctx.beginPath();
    estimateTrail.forEach((p,i)=>{const q=xy(p);if(i)ctx.lineTo(...q);else ctx.moveTo(...q);});ctx.stroke();
    for(const [pose,color] of [[sim.pose,'#158879'],[sim.estimatedPose,'#bc493d']]) {
      ctx.save();ctx.translate(...xy(pose));ctx.rotate(-pose.yaw);ctx.fillStyle=color;
      ctx.beginPath();ctx.moveTo(7*ratio,0);ctx.lineTo(-4*ratio,-4*ratio);ctx.lineTo(-2*ratio,0);ctx.lineTo(-4*ratio,4*ratio);ctx.closePath();ctx.fill();ctx.restore();
    }
    return true;
  }
  return {draw,raster,exportMap:()=>raster.toDataURL('image/png')};
}
