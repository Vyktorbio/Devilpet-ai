export function createScene(canvas,world){
const renderer=new THREE.WebGLRenderer({canvas,antialias:true});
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
const DAY_SKY=new THREE.Color(0xd7e1c3),NIGHT_SKY=new THREE.Color(0x192733);
scene.background=DAY_SKY.clone();

const R=world.radius;
function canvasTexture(size,draw){
  const c=document.createElement('canvas');c.width=c.height=size;draw(c.getContext('2d'),size);
  const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=4;return t;
}
// Chão da arena: papel claro com círculos de referência a cada 5 unidades.
const floorTex=canvasTexture(1024,(g,n)=>{
  const grd=g.createRadialGradient(n/2,n/2,0,n/2,n/2,n/2);
  grd.addColorStop(0,'#ae9974');grd.addColorStop(1,'#6a7650');
  g.fillStyle=grd;g.fillRect(0,0,n,n);
  g.strokeStyle='rgba(88,70,46,.08)';g.lineWidth=2;
  for(let r=5;r<R;r+=5){g.beginPath();g.arc(n/2,n/2,r/R*n/2,0,Math.PI*2);g.stroke();}
  // Thin leaf litter and moss speckles give the fly a visible scale while walking.
  for(let i=0;i<420;i++){
    const x=Math.random()*n,y=Math.random()*n;
    g.save();g.translate(x,y);g.rotate(Math.random()*Math.PI);
    g.fillStyle=i%3?'rgba(85,67,38,.18)':'rgba(211,185,127,.28)';
    g.beginPath();g.ellipse(0,0,3+Math.random()*11,1+Math.random()*3,0,0,Math.PI*2);g.fill();g.restore();
  }
  for(let i=0;i<5000;i++){g.fillStyle=`rgba(90,70,40,${Math.random()*.06})`;g.fillRect(Math.random()*n,Math.random()*n,2,2);}
});
const floor=new THREE.Mesh(new THREE.CircleGeometry(R,128),new THREE.MeshStandardMaterial({map:floorTex,roughness:.95}));
floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;scene.add(floor);
const outer=new THREE.Mesh(new THREE.CircleGeometry(R*4,64),new THREE.MeshStandardMaterial({color:0x27392e,roughness:1}));
outer.rotation.x=-Math.PI/2;outer.position.y=-.05;scene.add(outer);
const wall=new THREE.Mesh(new THREE.CylinderGeometry(R,R,3.2,128,1,true),
  new THREE.MeshStandardMaterial({color:0xd9e9cb,transparent:true,opacity:.10,side:THREE.DoubleSide,depthWrite:false}));
wall.position.y=1.6;scene.add(wall);
const rim=new THREE.Mesh(new THREE.TorusGeometry(R,.12,8,128),new THREE.MeshStandardMaterial({color:0x819785}));
rim.rotation.x=Math.PI/2;rim.position.y=3.2;scene.add(rim);

// Sombra: uma copa de folhas suspensa sobre parte da arena.
const shade=world.shade;
const canopy=new THREE.Group();

// A low canopy of individually curved leaves over the actual shade field.
const leafGeometry=new THREE.PlaneGeometry(1,1,12,6);
const vertices=leafGeometry.attributes.position;
for(let i=0;i<vertices.count;i++){
  const u=vertices.getX(i)+.5,v=vertices.getY(i)*2;
  vertices.setXYZ(i,u,.14*Math.sin(u*Math.PI)-.10*v*v*Math.sin(u*Math.PI),v*.25*Math.pow(Math.max(0,Math.sin(Math.PI*u)),.72));
}
leafGeometry.computeVertexNormals();
for(let i=0;i<7;i++){
  const spray=new THREE.Group(), length=shade.r*(.72+.20*(i%3));
  const material=new THREE.MeshStandardMaterial({color:[0x618359,0x426f51,0x72955b][i%3],
    side:THREE.DoubleSide,roughness:.8,transparent:true});
  const leaf=new THREE.Mesh(leafGeometry,material);
  leaf.scale.setScalar(length);
  const rib=new THREE.CatmullRomCurve3([new THREE.Vector3(0,.04,0),new THREE.Vector3(.48,.16,0),new THREE.Vector3(1,.02,0)]);
  const vein=new THREE.Mesh(new THREE.TubeGeometry(rib,12,.008,4,false),new THREE.MeshBasicMaterial({color:0xa9b787,transparent:true}));
  leaf.add(vein);spray.add(leaf);
  spray.rotation.set(0,i*2.4,i%2?.20:-.19);
  spray.position.set(Math.cos(i*2.4)*.45,(i%3)*.27,Math.sin(i*2.4)*.45);
  canopy.add(spray);
}
canopy.position.set(shade.x,4.4,shade.z);scene.add(canopy);
const shadeDisc=new THREE.Mesh(new THREE.CircleGeometry(shade.r,64),new THREE.MeshBasicMaterial({color:0x10200f,transparent:true,opacity:.25,depthWrite:false}));
shadeDisc.rotation.x=-Math.PI/2;shadeDisc.position.set(shade.x,.02,shade.z);scene.add(shadeDisc);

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
function syncItems(world){
  const seen=new Set();
  const place=(key,factory,item,scale)=>{
    seen.add(key);
    let mesh=itemMeshes.get(key);
    if(!mesh){mesh=factory();itemMeshes.set(key,mesh);scene.add(mesh);}
    mesh.position.set(item.x,0,item.z);
    mesh.scale.setScalar(scale);
    return mesh;
  };
  for(const f of world.foods)place('f'+f.id,()=>makeFood(f.kind),f,.45+.55*Math.sqrt(f.amount));
  for(const w of world.waters)place('w'+w.id,makeWater,w,.35+.65*Math.sqrt(w.amount));
  for(const t of world.threats){
    const m=place('t'+t.id,makeThreat,t,1);
    const p=Math.min(1,t.age/t.duration),fade=t.age>t.duration?1-(t.age-t.duration)/.4:1;
    const r=1+p*6;m.userData.disc.scale.setScalar(r);m.userData.ring.scale.setScalar(r);
    m.userData.disc.material.opacity=.45*p*fade;m.userData.ring.material.opacity=.8*fade;
  }
  for(const [key,mesh] of itemMeshes)if(!seen.has(key)){scene.remove(mesh);mesh.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose();}});itemMeshes.delete(key);}
}


const view={az:-.95,el:.48,dist:10,overview:70,wideEl:1.0,target:new THREE.Vector3()};
const goal=new THREE.Vector3(), ray=new THREE.Raycaster(), plane=new THREE.Plane(new THREE.Vector3(0,1,0),0);
const hit=new THREE.Vector3();
const shadow=new THREE.Mesh(new THREE.CircleGeometry(1.1,32),new THREE.MeshBasicMaterial({color:0x252018,transparent:true,opacity:.22,depthWrite:false}));
shadow.rotation.x=-Math.PI/2;scene.add(shadow);
function resize(){
  const {width,height}=canvas.getBoundingClientRect();
  renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);resize();
function draw({world,fly,follow}){
  syncItems(world);
  const light=DevilPetArena.daylight(world);
  scene.background.copy(NIGHT_SKY).lerp(DAY_SKY,light);
  hemi.intensity=.54+.57*light;sun.intensity=.18+.97*light;
  const ang=world.time/world.dayLength*2*Math.PI;
  sun.position.set(Math.cos(ang)*15,45,Math.sin(ang)*8+9);
  const shade=world.shade;
  canopy.position.set(shade.x,4.4,shade.z);
  shadeDisc.position.set(shade.x,.02,shade.z);shadeDisc.material.opacity=.12+.22*light;
  const alpha=follow||DevilPetArena.shadeAt(world,fly.x,fly.z)>.1?.25:.90;
  canopy.traverse(o=>{if(o.isMesh){o.material.opacity=alpha;o.material.depthWrite=alpha>.8;}});
  const h=fly.height??(1.05+fly.altitude*1.2);
  shadow.position.set(fly.x,.035,fly.z);shadow.material.opacity=.22/(1+Math.max(0,h-1)*.4);
  goal.set(follow?fly.x:0,follow?h:0,follow?fly.z:0);
  view.target.lerp(goal,.18);
  // Em tela retrato a câmera recua para a mosca inteira caber na largura.
  const d=follow?view.dist/Math.pow(Math.min(1,camera.aspect),.75):view.overview/Math.min(1,camera.aspect),el=follow?view.el:view.wideEl;
  camera.position.set(view.target.x+d*Math.cos(el)*Math.cos(view.az),view.target.y+d*Math.sin(el),view.target.z+d*Math.cos(el)*Math.sin(view.az));
  camera.lookAt(view.target);renderer.render(scene,camera);
}
return {
  name:'Habitat 3D',attach:body=>scene.add(body.group),draw,
  point(cx,cy){
    const r=canvas.getBoundingClientRect();ray.setFromCamera({x:2*(cx-r.left)/r.width-1,y:1-2*(cy-r.top)/r.height},camera);
    if(ray.ray.intersectPlane(plane,hit))return [hit.x,hit.z];
  },
  drag(dx,dy,follow){
    view.az+=dx*.006;
    const key=follow?'el':'wideEl';
    view[key]=Math.max(.18,Math.min(1.52,view[key]+dy*.005));
  },
  zoom(f,follow){
    const key=follow?'dist':'overview';
    view[key]=Math.max(follow?5:24,Math.min(follow?45:140,view[key]*f));
  }
};
}
