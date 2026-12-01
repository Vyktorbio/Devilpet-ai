/* DevilPet Arena — cena 3D, interface e laço da simulação.
 * Este arquivo só desenha e recebe toques. O comportamento está em mind.js,
 * e o mundo e os sentidos estão em world.js.
 */
/* global THREE, DevilPetArena, DevilPetMind */
(function(){
'use strict';
const A=DevilPetArena,{FlyMind,MODES}=DevilPetMind;
const DT=1/30,SAVE_KEY='devilpet-arena-v1',SPEEDS=[1,4,16];
const $=s=>document.querySelector(s);
const errorBox=$('#error');
function showError(message){errorBox.textContent=message;errorBox.style.display='block';}

// ---------------- simulação e memória no navegador ----------------
function freshArena(){
  const seed=(Math.random()*2**31)>>>0;
  return new A.Arena({mind:new FlyMind({seed}),world:A.createWorld({seed}),fly:A.createFly()});
}
function loadArena(){
  try{
    const raw=localStorage.getItem(SAVE_KEY);
    if(!raw)return null;
    const s=JSON.parse(raw);
    if(s?.version!==1)return null;
    const mind=new FlyMind();mind.restore(s.mind);
    const world=A.loadWorld(s.world);
    return new A.Arena({mind,world,fly:A.loadFly(s.fly,world)});
  }catch(err){console.warn('Memória salva ignorada:',err);return null;}
}
function saveArena(){
  try{localStorage.setItem(SAVE_KEY,JSON.stringify({version:1,world:arena.world,fly:arena.fly,mind:arena.mind.snapshot()}));}
  catch(err){/* armazenamento indisponível: a mosca vive só nesta aba */}
}
let arena=loadArena()||freshArena();
let acc=0,simDt=0,frameDt=1/60;
let speedIndex=0,paused=false,tool='banana',follow=false;

// ---------------- cena ----------------
let renderer;
try{
  renderer=new THREE.WebGLRenderer({canvas:$('#scene'),antialias:true});
}catch(err){showError('Seu navegador não conseguiu abrir o 3D (WebGL): '+err.message);throw err;}
renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
renderer.outputEncoding=THREE.sRGBEncoding;
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=THREE.PCFSoftShadowMap;
const scene=new THREE.Scene();
const camera=new THREE.PerspectiveCamera(48,1,.1,500);
const hemi=new THREE.HemisphereLight(0xffffff,0x8a7a60,.5);scene.add(hemi);
const sun=new THREE.DirectionalLight(0xfff1dc,1.1);
sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
Object.assign(sun.shadow.camera,{left:-36,right:36,top:36,bottom:-36,near:1,far:160});
scene.add(sun,sun.target);
const DAY_SKY=new THREE.Color(0xcfe3ea),NIGHT_SKY=new THREE.Color(0x0b1020);
scene.background=DAY_SKY.clone();

const R=arena.world.radius;
function canvasTexture(size,draw){
  const c=document.createElement('canvas');c.width=c.height=size;draw(c.getContext('2d'),size);
  const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=4;return t;
}
// Chão da arena: papel claro com círculos de referência a cada 5 unidades.
const floorTex=canvasTexture(1024,(g,n)=>{
  const grd=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);
  grd.addColorStop(0,'#cdbf9f');grd.addColorStop(1,'#b5a682');
  g.fillStyle=grd;g.fillRect(0,0,n,n);
  g.strokeStyle='rgba(90,70,40,.22)';g.lineWidth=2;
  for(let r=5;r<R;r+=5){g.beginPath();g.arc(n/2,n/2,r/R*n/2,0,Math.PI*2);g.stroke();}
  for(let i=0;i<5000;i++){g.fillStyle=`rgba(90,70,40,${Math.random()*.06})`;g.fillRect(Math.random()*n,Math.random()*n,2,2);}
});
const floor=new THREE.Mesh(new THREE.CircleGeometry(R,128),new THREE.MeshStandardMaterial({map:floorTex,roughness:.95}));
floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
const outer=new THREE.Mesh(new THREE.CircleGeometry(R*4,64),new THREE.MeshStandardMaterial({color:0x3b4a3f,roughness:1}));
outer.rotation.x=-Math.PI/2;outer.position.y=-.05;scene.add(outer);
const WALL_H=6;
const wall=new THREE.Mesh(new THREE.CylinderGeometry(R,R,WALL_H,128,1,true),
  new THREE.MeshStandardMaterial({color:0xdfeef2,transparent:true,opacity:.22,side:THREE.DoubleSide,depthWrite:false}));
wall.position.y=WALL_H/2;scene.add(wall);
const rim=new THREE.Mesh(new THREE.TorusGeometry(R,.12,8,128),new THREE.MeshStandardMaterial({color:0x9fb3b6}));
rim.rotation.x=Math.PI/2;rim.position.y=WALL_H;scene.add(rim);

// Sombra: uma copa de folhas suspensa sobre parte da arena.
const shade=arena.world.shade;
const canopy=new THREE.Group();
for(let i=0;i<9;i++){
  const a=i/9*Math.PI*2,rr=i?shade.r*.55:0;
  const leaf=new THREE.Mesh(new THREE.SphereGeometry(shade.r*(i?.48:.6),16,10),
    new THREE.MeshStandardMaterial({color:i%2?0x3f7d3a:0x4f9445,roughness:.9,transparent:true,opacity:.95}));
  // A copa não projeta sombra própria: o disco abaixo é a sombra que a simulação usa.
  leaf.scale.y=.28;leaf.position.set(Math.cos(a)*rr,(i%3)*.35,Math.sin(a)*rr);canopy.add(leaf);
}
canopy.position.set(shade.x,13,shade.z);scene.add(canopy);
const shadeDisc=new THREE.Mesh(new THREE.CircleGeometry(shade.r,64),new THREE.MeshBasicMaterial({color:0x10200f,transparent:true,opacity:.25,depthWrite:false}));
shadeDisc.rotation.x=-Math.PI/2;shadeDisc.position.set(shade.x,.02,shade.z);scene.add(shadeDisc);

// ---------------- itens ----------------
const std=(color,extra={})=>new THREE.MeshStandardMaterial({color,roughness:.6,...extra});
function makeFood(kind){
  const g=new THREE.Group();
  if(kind==='banana'){
    const m=new THREE.Mesh(new THREE.TorusGeometry(1.1,.36,12,24,Math.PI*.85),std(0xf2cf4a));
    m.rotation.x=Math.PI/2;m.rotation.z=Math.PI*.58;m.position.set(.1,.36,-.55);g.add(m);
    const tip=new THREE.Mesh(new THREE.SphereGeometry(.16,8,6),std(0x5a4022));tip.position.set(-.95,.36,-.2);g.add(tip);
  }else if(kind==='levedura'){
    for(let i=0;i<7;i++){const a=i*2.4,r=i?.55:0;
      const b=new THREE.Mesh(new THREE.SphereGeometry(.42+.1*(i%2),12,8),std(0xe4d3a8,{roughness:.9}));
      b.scale.y=.6;b.position.set(Math.cos(a)*r,.22,Math.sin(a)*r);g.add(b);}
  }else{
    const b=new THREE.Mesh(new THREE.SphereGeometry(.75,18,12),std(0x6b3d8f,{roughness:.35}));b.position.y=.7;g.add(b);
    const leaf=new THREE.Mesh(new THREE.SphereGeometry(.3,8,6),std(0x3f7d3a));leaf.scale.set(1.4,.25,.7);leaf.position.set(.2,1.45,0);g.add(leaf);
  }
  g.traverse(o=>{if(o.isMesh)o.castShadow=true;});
  return g;
}
function makeWater(){
  const m=new THREE.Mesh(new THREE.SphereGeometry(1.2,24,12),
    new THREE.MeshStandardMaterial({color:0x6fc3f2,transparent:true,opacity:.7,roughness:.05,metalness:.1}));
  m.scale.y=.32;m.position.y=.2;
  const g=new THREE.Group();g.add(m);return g;
}
function makeThreat(){
  const g=new THREE.Group();
  const disc=new THREE.Mesh(new THREE.CircleGeometry(1,40),new THREE.MeshBasicMaterial({color:0x000000,transparent:true,opacity:.0,depthWrite:false}));
  disc.rotation.x=-Math.PI/2;disc.position.y=.04;g.add(disc);
  const ring=new THREE.Mesh(new THREE.RingGeometry(.92,1,48),new THREE.MeshBasicMaterial({color:0xf0606a,transparent:true,opacity:.8,depthWrite:false}));
  ring.rotation.x=-Math.PI/2;ring.position.y=.05;g.add(ring);
  g.userData={disc,ring};return g;
}
const itemMeshes=new Map();
function syncItems(){
  const seen=new Set();
  const place=(key,factory,item,scale)=>{
    seen.add(key);
    let mesh=itemMeshes.get(key);
    if(!mesh){mesh=factory();itemMeshes.set(key,mesh);scene.add(mesh);mesh.position.set(item.x,0,item.z);}
    mesh.scale.setScalar(scale);
    return mesh;
  };
  for(const f of arena.world.foods)place('f'+f.id,()=>makeFood(f.kind),f,.45+.55*Math.sqrt(f.amount));
  for(const w of arena.world.waters)place('w'+w.id,makeWater,w,.35+.65*Math.sqrt(w.amount));
  for(const t of arena.world.threats){
    const m=place('t'+t.id,makeThreat,t,1);
    const p=Math.min(1,t.age/t.duration),fade=t.age>t.duration?1-(t.age-t.duration)/.4:1;
    const r=1+p*6;m.userData.disc.scale.setScalar(r);m.userData.ring.scale.setScalar(r);
    m.userData.disc.material.opacity=.45*p*fade;m.userData.ring.material.opacity=.8*fade;
  }
  for(const [key,mesh] of itemMeshes)if(!seen.has(key)){scene.remove(mesh);itemMeshes.delete(key);}
}

// ---------------- a mosca ----------------
// O corpo aponta para +x; o lado esquerdo da mosca é +z.
function makeFly(){
  const g=new THREE.Group(),body=new THREE.Group();g.add(body);
  const tan=std(0xa27e4e,{roughness:.55});
  const stripes=canvasTexture(128,(c,n)=>{
    c.fillStyle='#b48a52';c.fillRect(0,0,n,n);c.fillStyle='#3a2615';
    for(let i=0;i<5;i++)c.fillRect(0,n*(.18+i*.15),n,n*.07);
  });
  const thorax=new THREE.Mesh(new THREE.SphereGeometry(.32,20,14),tan);thorax.scale.set(1.15,.9,.9);thorax.position.y=.42;
  const abdomen=new THREE.Mesh(new THREE.SphereGeometry(.36,20,14),new THREE.MeshStandardMaterial({map:stripes,roughness:.5}));
  abdomen.rotation.z=Math.PI/2;abdomen.scale.set(.82,1.45,.85);abdomen.position.set(-.6,.4,0);
  const head=new THREE.Mesh(new THREE.SphereGeometry(.24,18,12),tan);head.position.set(.44,.46,0);
  const eyeMat=new THREE.MeshStandardMaterial({color:0xc2262e,roughness:.3,metalness:.1});
  const eyes=[1,-1].map(s=>{const e=new THREE.Mesh(new THREE.SphereGeometry(.15,14,10),eyeMat);e.scale.set(.8,1,.7);e.position.set(.5,.5,s*.17);return e;});
  const proboscis=new THREE.Mesh(new THREE.CylinderGeometry(.03,.05,.3,6),std(0x5a3c22));proboscis.position.set(.6,.27,0);
  body.add(thorax,abdomen,head,...eyes,proboscis);
  const wingMat=new THREE.MeshStandardMaterial({color:0xdff2ff,transparent:true,opacity:.42,roughness:.1,side:THREE.DoubleSide,depthWrite:false});
  const wings=[1,-1].map(s=>{
    const hinge=new THREE.Group();hinge.position.set(-.05,.62,s*.12);
    const w=new THREE.Mesh(new THREE.SphereGeometry(.5,18,8),wingMat);w.scale.set(1,.03,.36);w.position.set(-.48,0,0);
    hinge.add(w);hinge.userData.side=s;body.add(hinge);return hinge;
  });
  // Seis pernas: anterior, média e posterior de cada lado.
  const legMat=std(0x4a3420,{roughness:.7});
  const legs=[];
  for(const s of [1,-1])for(const [i,x] of [[0,.22],[1,0],[2,-.2]]){
    const hip=new THREE.Group();hip.position.set(x,.32,s*.18);
    const femur=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.45,5),legMat);femur.rotation.x=s*1.0;femur.position.set(0,.06,s*.19);
    const knee=new THREE.Group();knee.position.set(0,.13,s*.38);
    const tibia=new THREE.Mesh(new THREE.CylinderGeometry(.03,.02,.5,5),legMat);tibia.position.set(0,-.24,0);tibia.rotation.x=-s*.25;
    knee.add(tibia);hip.add(femur,knee);body.add(hip);
    hip.userData={side:s,pair:i,phase:((i%2===0)===(s===1))?0:Math.PI,baseY:[.45,0,-.45][i]};
    legs.push(hip);
  }
  g.traverse(o=>{if(o.isMesh)o.castShadow=true;});
  const shadowBlob=new THREE.Mesh(new THREE.CircleGeometry(.7,24),new THREE.MeshBasicMaterial({color:0,transparent:true,opacity:.3,depthWrite:false}));
  shadowBlob.rotation.x=-Math.PI/2;shadowBlob.position.y=.03;
  return {group:g,body,head,abdomen,wings,legs,proboscis,shadowBlob};
}
const FLY_SCALE=2.6;
const fly=makeFly();fly.group.scale.setScalar(FLY_SCALE);scene.add(fly.group,fly.shadowBlob);

// Rótulo flutuante com o ícone da vontade atual.
const labelCanvas=document.createElement('canvas');labelCanvas.width=labelCanvas.height=128;
const labelTex=new THREE.CanvasTexture(labelCanvas);
const label=new THREE.Sprite(new THREE.SpriteMaterial({map:labelTex,depthTest:false,transparent:true}));
label.scale.set(3.4,3.4,1);label.renderOrder=10;scene.add(label);
let labelIcon='';
function drawLabel(icon){
  if(icon===labelIcon)return;labelIcon=icon;
  const g=labelCanvas.getContext('2d');g.clearRect(0,0,128,128);
  g.fillStyle='rgba(16,22,23,.82)';g.beginPath();g.arc(64,60,46,0,Math.PI*2);g.fill();
  g.beginPath();g.moveTo(52,100);g.lineTo(76,100);g.lineTo(64,118);g.fill();
  g.font='52px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';g.textAlign='center';g.textBaseline='middle';
  g.fillText(icon,64,63);labelTex.needsUpdate=true;
}

// Posição interpolada entre dois passos da simulação (30 Hz) para o desenho a 60 Hz.
let prevFly=null;
function shownFly(){
  const f=arena.fly;
  if(!prevFly)return f;
  const a=Math.min(1,Math.max(0,acc/DT)),dh=Math.atan2(Math.sin(f.heading-prevFly.heading),Math.cos(f.heading-prevFly.heading));
  return {...f,x:prevFly.x+(f.x-prevFly.x)*a,z:prevFly.z+(f.z-prevFly.z)*a,
    altitude:prevFly.altitude+(f.altitude-prevFly.altitude)*a,heading:prevFly.heading+dh*a};
}
function animateFly(now){
  const f=shownFly(),mind=arena.mind,t=now/1000;
  const act=arena.lastOutput?.act||{};
  const asleep=mind.asleep,mode=mind.mode;
  fly.group.position.set(f.x,f.altitude*1.2,f.z);
  if(articulated)animateArticulated(f);
  fly.group.rotation.y=-f.heading;
  fly.shadowBlob.position.set(f.x,.03,f.z);
  fly.shadowBlob.scale.setScalar(1+f.altitude*.4);fly.shadowBlob.material.opacity=.3/(1+f.altitude);
  const walking=f.speed>.15&&!f.flying;
  // Pernas: marcha em tripé ao andar, recolhidas no voo, esfregando no asseio.
  for(const leg of fly.legs){
    const u=leg.userData;
    let swing=0,lift=0;
    if(f.flying){swing=-.5;lift=.5;}
    else if(walking){swing=Math.sin(f.gait*2+u.phase)*.45;lift=Math.max(0,Math.cos(f.gait*2+u.phase))*.25;}
    else if(mode==='limpar'&&!asleep){
      if(u.pair===0){swing=.5+Math.sin(t*14+u.side)*.25;lift=.6;}
      if(u.pair===2&&Math.sin(t*1.3)>0){swing=-.6+Math.sin(t*12)*.2;lift=.7;}
    }
    leg.rotation.y=u.side*(u.baseY+swing);
    leg.rotation.x=-u.side*lift;
  }
  // Asas: batem rápido no voo; em repouso ficam sobre o abdome.
  for(const w of fly.wings){
    const s=w.userData.side;
    if(f.flying){w.rotation.x=s*Math.sin(t*60)*.9;w.rotation.y=s*.9;}
    else if(mode==='limpar'&&!asleep&&Math.sin(t*1.3)>0){w.rotation.x=s*.25;w.rotation.y=s*.35;}
    else{w.rotation.x=0;w.rotation.y=s*.12;}
  }
  fly.proboscis.visible=!!act.eat||!!act.drink;
  fly.head.rotation.z=act.eat||act.drink?-.25+Math.sin(t*9)*.08:0;
  fly.body.position.y=asleep?-.1:0;
  fly.abdomen.scale.y=1.45*(asleep?1+Math.sin(t*1.6)*.03:1);
  const labelSize=Math.min(3.4,Math.max(1.3,camera.position.distanceTo(fly.group.position)*.05));
  label.scale.set(labelSize,labelSize,1);
  label.position.set(f.x,f.altitude*1.2+(articulated?2.7:1.7)+labelSize*.45,f.z);
  // A copa fica translúcida quando a mosca está embaixo dela ou a câmera a acompanha.
  const see=follow||A.shadeAt(arena.world,f.x,f.z)>.1?.28:.95;
  canopy.children.forEach(l=>{l.material.opacity+=(see-l.material.opacity)*.1;l.material.depthWrite=l.material.opacity>.9;});
  drawLabel(doing().icon);
}

// O que ela está fazendo agora (mais específico que a vontade).
function doing(){
  const m=arena.mind,act=arena.lastOutput?.act||{};
  if(m.asleep)return {icon:'💤',label:'Dormindo'};
  if(act.eat)return {icon:'😋',label:'Comendo'};
  if(act.drink)return {icon:'💧',label:'Bebendo'};
  if(m.mode==='fugir')return MODES.fugir;
  if(arena.fly.flying)return {icon:'🪰',label:m.mode==='comer'?'Voando atrás de comida':m.mode==='beber'?'Voando atrás de água':'Voando'};
  return MODES[m.mode];
}

// ---------------- corpo articulado (FlyBody) ----------------
// O mesmo corpo anatômico da Virtual Fly (68 segmentos, 103 juntas). Enquanto
// carrega, ou se o navegador não conseguir, aparece a mosca simplificada.
const BODY_SCALE=1.25;
let articulated=null,pitch=0,bank=0;
const qYaw=new THREE.Quaternion(),qPitch=new THREE.Quaternion(),qBank=new THREE.Quaternion();
const AX_X=new THREE.Vector3(1,0,0),AX_Y=new THREE.Vector3(0,1,0),AX_Z=new THREE.Vector3(0,0,1);
const bodyStatus=$('#body-status');
bodyStatus.textContent='Carregando o corpo articulado (cerca de 12 MB)…';
import('./flybody.mjs')
  .then(m=>m.loadFlyBody(THREE,new URL('../virtual-fly/data/',location.href)))
  .then(b=>{
    articulated=b;b.root.scale.setScalar(BODY_SCALE);scene.add(b.root);
    fly.group.traverse(o=>{if(o.isMesh)o.visible=false;});
    bodyStatus.textContent='';
  })
  .catch(err=>{console.warn('Corpo articulado indisponível:',err);bodyStatus.textContent='Corpo simplificado: o corpo articulado não carregou.';});
function animateArticulated(f){
  const mind=arena.mind,act=arena.lastOutput?.act||{};
  const pose=articulated.puppet.update({
    speed:f.flying?0:f.speed/BODY_SCALE,turnRate:-(f.turnRate||0),flying:f.flying,
    eating:!!(act.eat||act.drink),groom:mind.mode==='limpar'&&!mind.asleep,asleep:mind.asleep,alert:mind.fear
  },Math.min(.1,simDt));
  articulated.apply(pose);
  const k=Math.min(1,simDt*5);
  pitch+=((f.flying?.35:0)-pitch)*k;
  bank+=((f.flying?Math.max(-.7,Math.min(.7,(f.turnRate||0)*.3)):0)-bank)*k;
  qYaw.setFromAxisAngle(AX_Y,-f.heading);qPitch.setFromAxisAngle(AX_Z,pitch);qBank.setFromAxisAngle(AX_X,bank);
  const r=articulated.root;
  r.quaternion.copy(qYaw).multiply(qPitch).multiply(qBank);
  r.position.set(f.x,f.altitude*1.2-articulated.puppet.groundZ*BODY_SCALE,f.z);
}

// ---------------- luz do dia ----------------
function updateDaylight(){
  const light=A.daylight(arena.world),c=A.clock(arena.world);
  scene.background.copy(NIGHT_SKY).lerp(DAY_SKY,light);
  hemi.intensity=.15+.4*light;
  hemi.color.setHSL(.6-.05*light,.4,.55+.25*light);
  sun.intensity=.04+.8*light;
  const ang=((c.hour+c.minute/60)/24)*Math.PI*2-Math.PI/2;
  sun.position.set(Math.cos(ang)*14,45,Math.sin(ang)*6+8);
  shadeDisc.material.opacity=.4*light;
}

// ---------------- câmera e toques ----------------
const view={az:-.9,el:.95,followEl:.55,dist:62,followDist:15,target:new THREE.Vector3()};
function resize(){
  const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);camera.aspect=w/h;
  view.dist=w<h?84:62;camera.updateProjectionMatrix();
}
addEventListener('resize',resize);resize();
function updateCamera(){
  const f=shownFly();
  const goal=follow?new THREE.Vector3(f.x,f.altitude*1.2+1,f.z):new THREE.Vector3(0,0,0);
  // Suavização pelo tempo real, igual em qualquer taxa de quadros.
  view.target.lerp(goal,1-Math.exp(-frameDt*(follow?9:5)));
  const d=follow?view.followDist:view.dist,el=follow?view.followEl:view.el;
  camera.position.set(view.target.x+d*Math.cos(el)*Math.cos(view.az),view.target.y+d*Math.sin(el),view.target.z+d*Math.cos(el)*Math.sin(view.az));
  camera.lookAt(view.target);
}
const pointers=new Map();let gesture=null;
const canvas=renderer.domElement;
canvas.addEventListener('pointerdown',e=>{
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  gesture={start:performance.now(),x:e.clientX,y:e.clientY,moved:0,multi:pointers.size>1,pinch:null};
});
canvas.addEventListener('pointermove',e=>{
  const p=pointers.get(e.pointerId);if(!p||!gesture)return;
  const dx=e.clientX-p.x,dy=e.clientY-p.y;p.x=e.clientX;p.y=e.clientY;
  gesture.moved+=Math.abs(dx)+Math.abs(dy);
  if(pointers.size===2){
    gesture.multi=true;
    const [a,b]=[...pointers.values()],dist=Math.hypot(a.x-b.x,a.y-b.y);
    if(gesture.pinch)zoom(gesture.pinch/dist);
    gesture.pinch=dist;
  }else if(pointers.size===1){
    view.az+=dx*.006;
    if(follow)view.followEl=Math.min(1.3,Math.max(.15,view.followEl+dy*.005));
    else view.el=Math.min(1.45,Math.max(.25,view.el+dy*.005));
  }
});
function endPointer(e){
  pointers.delete(e.pointerId);
  if(gesture&&pointers.size===0){
    if(!gesture.multi&&gesture.moved<8&&performance.now()-gesture.start<600)placeAt(e.clientX,e.clientY);
    gesture=null;
  }
}
canvas.addEventListener('pointerup',endPointer);
canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);gesture=null;});
function zoom(f){
  if(follow)view.followDist=Math.min(60,Math.max(8,view.followDist*f));
  else view.dist=Math.min(140,Math.max(25,view.dist*f));
}
canvas.addEventListener('wheel',e=>{e.preventDefault();zoom(1+Math.sign(e.deltaY)*.1);},{passive:false});

const raycaster=new THREE.Raycaster(),ground=new THREE.Plane(new THREE.Vector3(0,1,0),0);
function placeAt(cx,cy){
  const rect=canvas.getBoundingClientRect();
  raycaster.setFromCamera({x:(cx-rect.left)/rect.width*2-1,y:-(cy-rect.top)/rect.height*2+1},camera);
  const hit=new THREE.Vector3();
  if(!raycaster.ray.intersectPlane(ground,hit))return;
  if(Math.hypot(hit.x,hit.z)>R-1.5)return;
  if(tool==='agua')A.addWater(arena.world,hit.x,hit.z);
  else if(tool==='sombra')A.addThreat(arena.world,hit.x,hit.z);
  else A.addFood(arena.world,tool,hit.x,hit.z);
  saveArena();
}

// ---------------- interface ----------------
const TOOL_NAMES={banana:'banana',levedura:'levedura',amarga:'fruta amarga',agua:'água',sombra:'uma sombra que assusta'};
document.querySelectorAll('[data-tool]').forEach(b=>b.addEventListener('click',()=>{
  tool=b.dataset.tool;
  document.querySelectorAll('[data-tool]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  $('#hint-tool').textContent=TOOL_NAMES[tool];
}));
$('#speed').onclick=()=>{speedIndex=(speedIndex+1)%SPEEDS.length;$('#speed').textContent=SPEEDS[speedIndex]+'×';};
$('#pause').onclick=()=>{paused=!paused;$('#pause').setAttribute('aria-pressed',String(paused));$('#pause').textContent=paused?'▶':'❚❚';};
$('#follow').onclick=()=>{follow=!follow;$('#follow').setAttribute('aria-pressed',String(follow));};
$('#reset').onclick=()=>{
  if(!confirm('Começar com uma mosca nova? A Diabinha atual e as memórias dela serão apagadas.'))return;
  arena=freshArena();saveArena();
  for(const [,mesh] of itemMeshes)scene.remove(mesh);itemMeshes.clear();
};
$('#toggle-hud').onclick=()=>{
  const hud=$('#hud'),open=hud.classList.toggle('collapsed')===false;
  $('#toggle-hud').setAttribute('aria-expanded',String(open));$('#toggle-hud').textContent=open?'Fechar':'Detalhes';
};
if(innerWidth>700)$('#hud').classList.remove('collapsed');

const DRIVES=[['fome','Fome'],['sede','Sede'],['sono','Sono'],['medo','Medo'],['curiosidade','Curiosidade'],['limpeza','Limpeza']];
const driveRows=DRIVES.map(([key,name])=>{
  const row=document.createElement('div');row.className='drive';
  const label=document.createElement('span');label.textContent=name;
  const bar=document.createElement('div');bar.className='bar';const fill=document.createElement('i');fill.style.background=`var(--${key})`;bar.append(fill);
  const out=document.createElement('output');
  row.append(label,bar,out);$('#drives').append(row);
  return {key,fill,out};
});
let lastThoughtCount=-1,lastThoughtTime=-1;
function updateHud(){
  const frame=arena.lastFrame||A.sense(arena.world,arena.fly);
  const st=arena.mind.status(frame),c=A.clock(arena.world);
  const pad=n=>String(n).padStart(2,'0');
  $('#clock').textContent=`Dia ${c.day} · ${pad(c.hour)}:${pad(c.minute)} ${c.light>.35?'☀️':'🌙'}`;
  const now=doing();
  $('#want-icon').textContent=now.icon;
  $('#want-label').textContent=now.label;
  const last=st.thoughts[st.thoughts.length-1];
  $('#thought').textContent=last?last.text:'…';
  for(const r of driveRows){const v=st.drives[r.key];r.fill.style.width=(v*100).toFixed(0)+'%';r.out.textContent=Math.round(v*100);}
  const mem=$('#memory');mem.replaceChildren();
  const entries=Object.entries(st.valence).sort((a,b)=>b[1]-a[1]);
  if(!entries.length){const li=document.createElement('li');li.className='empty';li.textContent='Ainda não provou nada.';mem.append(li);}
  for(const [name,v] of entries){
    const li=document.createElement('li'),a=document.createElement('span'),b=document.createElement('span');
    a.textContent=name;
    b.textContent=v>.15?'😋 gosta':v<-.15?'🤢 evita':'🤔 em dúvida';
    li.append(a,b);mem.append(li);
  }
  if(st.thoughts.length!==lastThoughtCount||last?.t!==lastThoughtTime){
    lastThoughtCount=st.thoughts.length;lastThoughtTime=last?.t;
    const log=$('#log');log.replaceChildren();
    for(const th of st.thoughts.slice().reverse()){const li=document.createElement('li');li.textContent=th.text;log.append(li);}
  }
  const s=st.stats;
  $('#stats').textContent=`Refeições ${s.meals} · Goles ${s.drinks} · Sonecas ${s.sleeps} · Voos ${s.flights||0} · Fugas ${s.escapes} · Percorreu ${Math.round(arena.fly.odometer)} corpos`;
}

// ---------------- laço principal ----------------
let prev=performance.now(),lastHud=0,lastSave=performance.now();
function frame(now){
  simDt=0;
  requestAnimationFrame(frame);
  const elapsed=Math.min(.25,(now-prev)/1000);prev=now;frameDt=elapsed;
  if(!paused&&!document.hidden){
    acc+=elapsed*SPEEDS[speedIndex];
    let n=0;
    simDt=elapsed*SPEEDS[speedIndex];
    try{while(acc>=DT&&n++<80){const f=arena.fly;prevFly={x:f.x,z:f.z,heading:f.heading,altitude:f.altitude};arena.step(DT);acc-=DT;}}
    catch(err){showError('A simulação parou: '+err.message);paused=true;console.error(err);}
    if(n>=80)acc=0;
  }
  syncItems();updateDaylight();animateFly(now);updateCamera();
  renderer.render(scene,camera);
  if(now-lastHud>200){updateHud();lastHud=now;}
  if(now-lastSave>5000){saveArena();lastSave=now;}
}
addEventListener('pagehide',saveArena);
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveArena();prev=performance.now();});
updateHud();
requestAnimationFrame(frame);
window.devilpetArena=()=>arena; // para testes automatizados no navegador
})();
