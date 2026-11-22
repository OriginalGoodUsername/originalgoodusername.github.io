import * as T from 'three';

export function modelPoints(model){
  model.updateMatrixWorld(true);
  const points=[];
  model.traverse(node=>{
    if(!node.isMesh)return;
    const positions=node.geometry.attributes.position;
    for(let i=0;i<positions.count;i++)points.push(new T.Vector3().fromBufferAttribute(positions,i).applyMatrix4(node.matrixWorld));
  });
  return points;
}

export function fitModel(camera,controls,points,width,height,config,translation){
  const centre=new T.Box3().setFromPoints(points).getCenter(new T.Vector3());
  const direction=new T.Vector3().fromArray(config.desktop_position_m).sub(new T.Vector3().fromArray(config.target_m)).normalize();
  camera.clearViewOffset();
  camera.position.copy(centre).add(direction);
  camera.lookAt(centre);camera.updateMatrixWorld(true);
  const inverse=camera.quaternion.clone().invert();
  const local=points.map(p=>p.clone().sub(centre).applyQuaternion(inverse));
  const inset=width<600?config.phone_inset_px:config.desktop_inset_px;
  const availableHeight=Math.max(1,height-inset.top-inset.bottom);
  const tanY=Math.tan(T.MathUtils.degToRad(camera.fov/2)),tanX=tanY*camera.aspect;
  const limits={x:config.fill_fraction,y:config.fill_fraction*availableHeight/height};
  function bounds(distance){
    let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
    for(const p of local){
      const depth=distance-p.z,x=p.x/(depth*tanX),y=p.y/(depth*tanY);
      left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);
    }
    return {left,right,bottom,top};
  }
  let near=local.reduce((z,p)=>Math.max(z,p.z),-Infinity)+camera.near,far=near+1;
  while(true){const b=bounds(far);if(b.right-b.left<=2*limits.x&&b.top-b.bottom<=2*limits.y)break;far*=2;}
  for(let i=0;i<40;i++){
    const distance=(near+far)/2,b=bounds(distance);
    if(b.right-b.left>2*limits.x||b.top-b.bottom>2*limits.y)near=distance;else far=distance;
  }
  const b=bounds(far),centreY=1-2*(inset.top+availableHeight/2)/height;
  camera.setViewOffset(width,height,(b.left+b.right)*width/4,(centreY-(b.bottom+b.top)/2)*height/2,width,height);
  centre.add(translation);controls.target.copy(centre);camera.position.copy(centre).addScaledVector(direction,far);
  controls.update();camera.updateMatrixWorld(true);
}
