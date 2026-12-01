import {bodyAsset,loadSurface,setAbsolutePose} from '../virtual-fly/body/surface.mjs';

export const BODY_SCALE = 1.15;
const T = globalThis.THREE;

export async function loadArenaFly() {
  const [{nodes,config},rig] = await Promise.all([loadSurface(),bodyAsset('arena-rig.json')]);
  const group=new T.Group(), axes=new T.Group();
  // MuJoCo is Z-up. Keep the anatomical coordinate system inside this group.
  axes.rotation.x=-Math.PI/2;
  axes.scale.setScalar(BODY_SCALE);
  group.add(axes);
  const root=new T.Group();
  axes.add(root);
  setAbsolutePose(nodes,rig.pose);
  const links=[], origin=new T.Vector3(), axisRotation=new T.Quaternion();
  nodes.forEach((node,i)=>{
    if(!i)return;
    const parent=rig.parents[i];
    const base=parent ? nodes[parent] : root;
    // Compute local coordinates from the exported absolute pose, including orientation.
    const parentQuat=new T.Quaternion();
    if(parent){
      const p=7*parent;
      origin.fromArray(rig.pose,p);
      parentQuat.set(rig.pose[p+4],rig.pose[p+5],rig.pose[p+6],rig.pose[p+3]).invert();
      node.position.sub(origin).applyQuaternion(parentQuat);
      node.quaternion.premultiply(parentQuat);
    }
    base.add(node);
    const name=rig.names[i];
    links.push({i,parent,node,name,rest:node.quaternion.clone(),basePosition:node.position.clone(),
      lateral:new T.Vector3(0,1,0).applyQuaternion(parentQuat),
      forward:new T.Vector3(1,0,0).applyQuaternion(parentQuat),
      vertical:new T.Vector3(0,0,1).applyQuaternion(parentQuat)});
  });
  function rotate(link,axis,angle){
    axisRotation.setFromAxisAngle(axis,angle);
    link.node.quaternion.premultiply(axisRotation);
  }
  function free(f,mode,act,time){
    group.position.set(f.x,f.altitude*1.2,f.z);
    group.rotation.y=-f.heading;
    const moving=!f.flying&&f.speed>.15;
    for(const link of links){
      const {name,node}=link;
      node.quaternion.copy(link.rest);
      node.position.copy(link.basePosition);
      const side=name[0]==='l'?1:-1;
      if(name.endsWith('_coxa')){
        const triplet=((name[1]==='m')!==(side===1))?Math.PI:0;
        const phase=2*f.gait+triplet;
        if(moving){
          rotate(link,link.vertical,side*.30*Math.sin(phase));
          rotate(link,link.forward,side*.24*Math.max(0,Math.cos(phase)));
        }else if(f.flying){
          rotate(link,link.lateral,-.32);
          rotate(link,link.forward,side*.29);
        }else if(mode==='limpar'&&name[1]==='f'){
          rotate(link,link.forward,side*(.43+.13*Math.sin(time*12+side)));
          rotate(link,link.vertical,-side*.28);
        }
      }else if(name.endsWith('_tibia')&&moving){
        const alternate=(name[1]==='m')!==(side===1);
        rotate(link,link.lateral,.16*Math.max(0,Math.cos(2*f.gait+(alternate?Math.PI:0))));
      }else if(name.endsWith('_wing')&&f.flying){
        rotate(link,link.vertical,side*.7);
        rotate(link,link.forward,side*.72*Math.sin(time*55));
      }else if(name==='c_rostrum'&&(act.eat||act.drink)){
        rotate(link,link.lateral,.25+.09*Math.sin(time*9));
      }else if(name==='c_head'&&(act.eat||act.drink)){
        rotate(link,link.lateral,.13);
      }
    }
  }
  const inv=new T.Quaternion(),position=new T.Vector3();
  function physical(pose) {
    group.position.set(0,0,0);group.rotation.y=0;
    for(const {i,parent,node} of links){
      const j=7*i,k=7*parent;
      node.position.fromArray(pose,j);
      node.quaternion.set(pose[j+4],pose[j+5],pose[j+6],pose[j+3]);
      if(parent){
        inv.set(pose[k+4],pose[k+5],pose[k+6],pose[k+3]).invert();
        node.position.sub(position.fromArray(pose,k)).applyQuaternion(inv);
        node.quaternion.premultiply(inv);
      }
    }
  }
  return {group,nodes,thorax:config.thorax,free,physical};
}
