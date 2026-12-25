import * as T from 'three';

// A clipped rectangular section, inset to preserve the dimensions after beveling.
export function shell(w,h,d) {
  const bevel=Math.min(w,h,d)*.065;
  const x=w/2-bevel,y=h/2-bevel,c=Math.min(x,y)*.42;
  const shape=new T.Shape([[-x+c,-y],[x-c,-y],[x,-y+c],[x,y-c],[x-c,y],[-x+c,y],[-x,y-c],[-x,-y+c]].map(p=>new T.Vector2(...p)));
  return new T.ExtrudeGeometry(shape,{depth:d-2*bevel,bevelSize:bevel,bevelThickness:bevel,bevelSegments:2}).translate(0,0,bevel-d/2);
}

export function tube(points,r,segments=12) {
  const curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  return new T.TubeGeometry(curve,segments,r,9);
}

// Bake only opaque siblings. Animation pivots and transparent optics stay independent.
export function batch(root) {
  const sets=new Map();
  for(const child of root.children){
    if(child.isGroup) batch(child);
    if(!child.isMesh || child.material.transparent || child.children.length) continue;
    if(!sets.has(child.material)) sets.set(child.material,[]);
    sets.get(child.material).push(child);
  }
  for(const [material,parts] of sets){
    if(parts.length<2) continue;
    const merged=new T.BufferGeometry();
    const chunks=parts.map(m=>{
      m.updateMatrix();
      return (m.geometry.index?m.geometry.toNonIndexed():m.geometry.clone()).applyMatrix4(m.matrix);
    });
    for(const attr of ['position','normal','uv']){
      const arrays=chunks.map(g=>g.attributes[attr].array);
      const out=new Float32Array(arrays.reduce((sum,a)=>sum+a.length,0));
      let offset=0;
      for(const a of arrays){out.set(a,offset);offset+=a.length}
      merged.setAttribute(attr,new T.BufferAttribute(out,attr==='uv'?2:3));
    }
    root.remove(...parts);
    const mesh=new T.Mesh(merged,material);
    mesh.castShadow=parts[0].castShadow;
    mesh.receiveShadow=parts[0].receiveShadow;
    root.add(mesh);
  }
}

export function cycleAction(vm,progress,kick,empty){
  const {magazine,action,support}=vm.userData;
  if(!action)return;
  const fade=(a,b)=>T.MathUtils.smoothstep(progress,a,b);
  const pull=fade(.18,.46)-fade(.52,.78);
  const rack=empty?fade(.77,.86)-fade(.86,.96):0;
  action.position.z=.048*Math.max(rack,kick);
  magazine.position.set(-.055*pull,-.21*pull,.045*pull);
  magazine.rotation.x=-.22*pull;
  if(support){
    const reach=fade(.02,.2)-fade(.78,.97);
    const home=support.userData.home;
    support.position.copy(home).lerp(magazine.userData.grasp,reach).add(magazine.position);
    support.rotation.x=-.22*pull;
  }
}
