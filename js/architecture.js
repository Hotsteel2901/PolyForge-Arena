import * as T from 'three';

const districts = {
  vertex:['VX   /   TRANSFER', '#de743d'],
  containment:['C  09   /   ISOLATION', '#daa433'],
  obsidian:['OB   /   UPPER RING', '#7368ba'],
  foundry:['F  04   /   CASTING', '#cd4927'],
  hive:['H  03   /   RESEARCH', '#419569'],
  pit:['P  01   /   CIRCUIT', '#167ca2'],
  citadel:['C  17   /   REACTOR', '#345e9c'],
  sanctum:['S  07   /   ATRIUM', '#92723f'],
  metro:['M  02   /   PLATFORM', '#117c86'],
};

// A repeated five-metre facade bay. Trim stays on the existing collision plane.
export function facade(map) {
  const [name,accent]=districts[map.id];
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=512;
  const c=canvas.getContext('2d');
  const rect=(color,...args)=>{c.fillStyle=color;c.fillRect(...args)};
  rect('#'+(map.wallColor??0x88929c).toString(16).padStart(6,'0'),0,0,512,512);
  rect('#16212c',0,0,512,28);
  rect(accent,0,110,512,66);
  rect('#263645',0,396,512,116);
  rect(accent,0,398,512,8);
  rect('#101921',0,486,512,26);
  c.fillStyle='white'; c.font='bold 26px sans-serif'; c.fillText(name,46,152);
  for(let i=0;i<4;i++){
    rect('#172333',350+i*27,129,17,27);
    rect('#ebeff1',350+i*27,129,17,4);
  }
  if(map.id==='metro'){
    for(const x of [54,282]){
      rect('#233240',x,196,175,137);
      rect('#466173',x+7,203,161,123);
      rect('#7292a2',x+7,203,161,22);
    }
  } else {
    for(let i=0;i<7;i++){
      rect('#354049',344,248+i*13,112,7);
      rect('#bec8c4',344,255+i*13,112,2);
    }
    for(let i=0;i<5;i++) rect('#d6d5ca',48+i*17,337,9,i%2?20:29);
  }
  for(const x of [0,256,508]){
    rect('#171e2666',x,0,4,512);
    rect('#ffffff55',x+4,0,2,512);
    for(const y of [50,193,370,432])rect('#17212b',x+12,y,6,6);
  }
  const tex=new T.CanvasTexture(canvas);
  tex.colorSpace=T.SRGBColorSpace;
  tex.wrapS=tex.wrapT=T.RepeatWrapping;
  tex.anisotropy=4;
  return tex;
}

export function fittings(group,map) {
  const fixtures=[], braces=[];
  const dummy=new T.Object3D();
  function record(list,x,y,z,w,h,d,turn=0){
    dummy.position.set(x,y,z);
    dummy.rotation.y=turn;
    dummy.scale.set(w,h,d);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  }
  for(const {min:a,max:b,type} of map.colliders){
    if(type!=='wall'||b.y-a.y<2.8)continue;
    const along=b.x-a.x>b.z-a.z;
    const length=along?b.x-a.x:b.z-a.z;
    const bays=Math.max(1,Math.round(length/5));
    const width=length/bays;
    if(width<2) continue;
    for(let i=0;i<bays;i++){
      const at=(i+.5)*width;
      for(const side of [-1,1]){
        const x=along?a.x+at:side===1?b.x:a.x;
        const z=along?side===1?b.z:a.z:a.z+at;
        if(Math.abs(x)>=map.size.x/2 || Math.abs(z)>=map.size.z/2) continue;
        const turn=along?0:Math.PI/2;
        record(braces,x,b.y-.15,z,width,.25,.15,turn);
        record(braces,x,a.y+.21,z,width,.36,.09,turn);
        record(braces,along?x-width/2:x,(a.y+b.y)/2,along?z:z-width/2,.13,b.y-a.y,.12,turn);
        if(i%2===0) record(fixtures,x,b.y-.36,z,1.65,.075,.14,turn);
      }
    }
  }
  function instances(list,material){
    if(!list.length)return;
    const mesh=new T.InstancedMesh(new T.BoxGeometry(),material,list.length);
    list.forEach((matrix,i)=>mesh.setMatrixAt(i,matrix));
    mesh.userData.detail=true;
    group.add(mesh);
  }
  instances(braces,new T.MeshStandardMaterial({color:0x34414d,roughness:.48,metalness:.52}));
  instances(fixtures,new T.MeshStandardMaterial({color:0xffedce,emissive:0xffe5bf,emissiveIntensity:1.3}));
}
