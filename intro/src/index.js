export const SESSION_KEY='vraj.lidar-intro.v1', DEADLINE=1400;
const M=Math,C=n=>M.max(0,M.min(1,n)), TAU=M.PI*2;
const inputs=['keydown','pointerdown','touchstart','wheel','scroll'];
const font='700 16px "Barlow Condensed"',now=w=>w.performance.now();
function listen(t,e,f){t.addEventListener(e,f,{passive:true,capture:true});return ()=>t.removeEventListener(e,f,true);}
export function timeline(ms) {
return {axes:C(ms/350),sweep:C((ms-250)/700),solid:C((ms-950)/250),fade:1-C((ms-1200)/200),done:ms>=DEADLINE};}
function gate(w) {
return ['/','/index.html'].includes(w.location.pathname)&&!w.location.hash&&!w.location.search&&!w.document.hidden&&!w.scrollY&&
!w.matchMedia('(prefers-reduced-motion: reduce)').matches&&!w.navigator.connection?.saveData&&
w.performance.getEntriesByType('navigation')[0]?.type!=='back_forward';
}
export async function shouldShowIntro(w) {
try {
if(!gate(w)||w.sessionStorage.getItem(SESSION_KEY))return false;
w.sessionStorage.setItem(SESSION_KEY,'1');
const t0=now(w);let touched=false;
const cancel=()=>{touched=true;};const off=inputs.map(e=>listen(w,e,cancel));
try {
while(!w.document.fonts.check(font)){
if(touched||now(w)-t0>=250)return false;
await new Promise(r=>w.setTimeout(r,10));
}
return !touched&&gate(w)&&now(w)-t0<=250;
} finally {off.forEach(f=>f());}} catch {return false;}}
function make(d,w,h) {
const c=d.createElement('canvas');c.width=M.ceil(w);c.height=M.ceil(h);return c;
}
export function scan(pts,ox,oy,W,H,rgba){
const ink=(x,y)=>rgba[(M.floor(y)*W+M.floor(x))*4+3]>100;
while(ox>0&&(ink(ox,oy)||ink(ox-2,oy)||ink(ox+2,oy)))ox--;
const hits=[],seen=new Set();
for(const [u,v] of pts){
const dx=u-ox,dy=v-oy;
for(let t=0;t<=1;){
const x=M.floor(ox+dx*t),y=M.floor(oy+dy*t),key=y*W+x;
if(x<0||y<0||x>=W||y>=H)break;
if(rgba[key*4+3]>100){if(!seen.has(key)){seen.add(key);hits.push([ox+dx*t,oy+dy*t]);}break;}
t=M.min(dx?(x+(dx>0)-ox)/dx:Infinity,dy?(y+(dy>0)-oy)/dy:Infinity)+1e-7;
}}
return {pts:hits,ox,oy};}
function sample(n,w,ink) {
const d=n.ownerDocument,gs=[],walker=d.createTreeWalker(n,4);
for(let node;(node=walker.nextNode());){
const s=w.getComputedStyle(node.parentElement),r=d.createRange();
for(let i=0;i<node.length;){
let text=String.fromCodePoint(node.textContent.codePointAt(i));
r.setStart(node,i);i+=text.length;r.setEnd(node,i);
const b=r.getBoundingClientRect();
if(!text.trim()||!b.width||!b.height)continue;
if(s.textTransform==='uppercase')text=text.toUpperCase();
if(s.textTransform==='lowercase')text=text.toLowerCase();
gs.push([text,b,s]);
}}
const x=M.floor(M.min(...gs.map(g=>g[1].left)))-2,y=M.floor(M.min(...gs.map(g=>g[1].top)))-2;
const mask=make(d,M.max(...gs.map(g=>g[1].right))-x+2,M.max(...gs.map(g=>g[1].bottom))-y+2);
const c=mask.getContext('2d',{willReadFrequently:true});c.fillStyle=ink;
for(const [text,b,s] of gs){
c.font=s.font;
const m=c.measureText(text),a=m.fontBoundingBoxAscent,z=m.fontBoundingBoxDescent;
c.fillText(text,b.left-x,b.top-y+(b.height-a-z)/2+a);
}
const {width:W,height:H}=mask,rgba=c.getImageData(0,0,W,H).data;
const alpha=(u,v)=>u<0||v<0||u>=W||v>=H?0:rgba[(v*W+u)*4+3];
const step=M.max(3,M.round(parseFloat(w.getComputedStyle(n).fontSize)/45)),pts=[];
for(let v=0;v<H;v+=step)for(let u=0;u<W;u+=step)
if(alpha(u,v)>100&&M.min(alpha(u-step,v),alpha(u+step,v),alpha(u,v-step),alpha(u,v+step))<100)pts.push([x+u,y+v]);
return {mask,x,y,pts,ox:x+W/2,oy:y+H/2};}
export function startIntro({nameElement:n,colours={},onDone=()=>{}}) {
const w=n?.ownerDocument.defaultView,d=w?.document,off=[];
let end=false,raf,timer,fadeID,el,btn,fade=false;
function done(){
if(end)return;end=true;
w?.cancelAnimationFrame(raf);w?.clearTimeout(timer);w?.clearTimeout(fadeID);off.forEach(fn=>fn());
if(btn&&d.activeElement===btn){
const old=n.getAttribute('tabindex');n.setAttribute('tabindex','-1');n.focus({preventScroll:true});
n.addEventListener('blur',()=>{if(old===null)n.removeAttribute('tabindex');else n.setAttribute('tabindex',old);},{once:true});
}
el?.remove();btn?.remove();onDone();
}
function skip(){
if(end||fade)return;fade=true;
for(const e of [el,btn])if(e){e.style.transition='opacity 120ms linear';e.style.opacity='0';}
fadeID=w.setTimeout(done,120);
}
try {
if(!n?.isConnected||!gate(w)||!d.fonts.check(font)){done();return {skip};}
const t0=now(w);timer=w.setTimeout(done,DEADLINE);
const c={background:'#151b22',red:'#e57e70',green:'#6cbe91',blue:'#80b4ee',scan:'#ff5548',text:w.getComputedStyle(n).color,...colours};const s=sample(n,w,c.text),W=w.innerWidth,H=w.innerHeight,R=M.hypot(W,H),b=n.getBoundingClientRect();
const {ox,oy}=s,cloud=make(d,W,H),r=cloud.getContext('2d');
const rect=(x,y,w,h)=>{
for(let edge=0;edge<4;edge++){
const horiz=edge%2===0,count=M.ceil((horiz?w:h)/8);
for(let i=0;i<count;i++){
const u=x+(horiz?w*i/count:edge===1?w:0),v=y+(horiz?edge===2?h:0:h*i/count);
if(u<b.left-12||u>b.right+12||v<b.top-12||v>b.bottom+12)s.pts.push([u,v]);
}}};rect(W*.06,H*.06,W*.88,H*.88);
const top=M.max(H*.38,b.bottom+32),room=H*.94-top;
for(const [x,y,w,h] of (W<680?[[.12,.12,.25,.22],[.59,.58,.25,.24]]:[[.12,.12,.17,.25],[.65,.16,.19,.24],[.39,.63,.14,.22]]))
if(room>80)rect(W*x,top+room*y,W*w,room*h);
const pts=s.pts.map(([x,y])=>[x+.35*M.sin(x*7+y*3),y+.35*M.sin(x*3-y*7),(M.atan2(y-oy,x-ox)+TAU)%TAU]).sort((a,b)=>a[2]-b[2]);
const dot=make(d,16,16),dc=dot.getContext('2d');
dc.fillStyle=dc.shadowColor=c.scan;dc.shadowBlur=4;dc.fillRect(6.75,6.75,2.5,2.5);
const fan=make(d,256,112),f=fan.getContext('2d'),cone=f.createConicGradient(0,0,112);
cone.addColorStop(0,'transparent');cone.addColorStop(1-.43633/TAU,'transparent');cone.addColorStop(1,c.scan);
f.fillStyle=cone;f.globalAlpha=.2;f.fillRect(0,0,256,112);
const grid=new Path2D(),gap=M.max(24,M.min(64,W/20));
for(let x=0;x<W;x+=gap){grid.moveTo(x,0);grid.lineTo(x,H);}
for(let y=0;y<H;y+=gap){grid.moveTo(0,y);grid.lineTo(W,y);}
if(now(w)-t0>=DEADLINE){done();return {skip};}
el=d.createElement('div');el.className='lidar-intro';el.setAttribute('aria-hidden','true');
const cv=make(d,W,H),g=cv.getContext('2d');el.append(cv);
btn=d.createElement('button');btn.className='lidar-intro-skip';btn.type='button';btn.textContent='Skip';btn.style.color=c.text;
for(const e of [el,btn]){e.dataset.active='';e.style.background=c.background;}
btn.addEventListener('click',skip);d.body.append(el,btn);
const on=(...args)=>off.push(listen(...args));
inputs.forEach(e=>on(w,e,skip));on(w,'resize',()=>{if(w.innerWidth!==W||w.innerHeight!==H)done();});on(w,'pagehide',done);
on(w,'pageshow',e=>{if(e.persisted)done();});on(d,'visibilitychange',done);on(w.matchMedia('(prefers-reduced-motion: reduce)'),'change',done);
let hit=0;
function draw(){
const ms=now(w)-t0,t=timeline(ms),angle=t.sweep*TAU;
if(t.done||!n.isConnected){done();return;}
if(!fade)el.style.opacity=btn.style.opacity=String(t.fade);
g.clearRect(0,0,W,H);g.globalAlpha=.1*t.axes;g.strokeStyle=c.blue;g.lineWidth=1;g.stroke(grid);
if(ms>=250){
while(hit<pts.length&&pts[hit][2]<=angle){const p=pts[hit++];r.drawImage(dot,p[0]-8,p[1]-8);}
g.globalAlpha=.85+.15*t.solid;g.drawImage(cloud,0,0);
}
g.save();g.translate(ox,oy);
if(ms>=250&&ms<950){
g.save();g.rotate(angle);g.globalAlpha=1;g.drawImage(fan,0,-R*.4375,R,R*.4375);g.restore();
g.globalAlpha=.9;g.strokeStyle=c.scan;g.lineWidth=1.5;g.beginPath();g.moveTo(0,0);
g.lineTo(M.cos(angle)*R,M.sin(angle)*R);g.stroke();
}
g.globalAlpha=1-t.solid;g.lineWidth=2;
for(const [a,col] of [[.25,c.red],[2.55,c.green],[-M.PI/2,c.blue]]){
g.save();g.rotate(a);g.strokeStyle=g.fillStyle=col;
const L=M.max(40,M.min(64,W/22.5))*t.axes;
g.beginPath();g.moveTo(0,0);g.lineTo(L,0);g.stroke();
g.beginPath();g.moveTo(L,0);g.lineTo(L-6,-3);g.lineTo(L-6,3);g.fill();g.restore();
}
g.fillStyle=c.text;g.fillRect(-2,-2,4,4);g.restore();
g.globalAlpha=t.solid;g.drawImage(s.mask,s.x,s.y);g.globalAlpha=1;
raf=w.requestAnimationFrame(draw);
}
draw();
} catch {done();}
return {skip};}
