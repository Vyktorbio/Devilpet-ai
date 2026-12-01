import {bodyAsset, loadSurface, setAbsolutePose} from './surface.mjs';
export async function mountBody(canvas) {
  const T=globalThis.THREE;
  const [{config:cfg,nodes},rig]=await Promise.all([loadSurface(),bodyAsset('arena-rig.json')]);
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.setClearColor(0x556567);
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(32,1,.05,100);
  camera.up.set(0,0,1);
  nodes.forEach(n=>scene.add(n));
  // The physical ground is at z=0. Match the stimulus period in millimetres.
  const pixels=new Uint8Array(64*4);
  for(let i=0;i<64;i++){
    const light=Math.round(110+9*Math.sin(2*Math.PI*i/64));
    pixels.set([light,light+9,light+7,255],4*i);
  }
  const stripes=new T.DataTexture(pixels,64,1,T.RGBAFormat);
  stripes.wrapS=T.RepeatWrapping;stripes.repeat.x=800;
  stripes.magFilter=T.LinearFilter;stripes.needsUpdate=true;
  const floor=new T.Mesh(new T.PlaneGeometry(2000,2000),new T.MeshBasicMaterial({map:stripes}));
  const target=new T.Vector3(), offset=new T.Vector3();
  let fitted=false;
  const hemi=new T.HemisphereLight(0xfff7df,0x889da7,1.25);
  const sun=new T.DirectionalLight(0xfff1d8,1.2);
  sun.position.set(3,-4,8);scene.add(hemi,sun);
  let theta=-1.23, phi=.20, distance=7.7;
  function draw(){
    camera.position.set(target.x+distance*Math.cos(phi)*Math.cos(theta),
      target.y+distance*Math.cos(phi)*Math.sin(theta),target.z+distance*Math.sin(phi));
    camera.lookAt(target);renderer.render(scene,camera);
  }
  function pose(p){
    setAbsolutePose(nodes,p);
    if(!fitted){
      scene.updateMatrixWorld(true);
      const bounds=new T.Box3().setFromObject(scene);
      bounds.getCenter(offset).sub(nodes[cfg.thorax].position);
      scene.add(floor);
      fitted=true;
    }
    target.copy(nodes[cfg.thorax].position).add(offset); draw();
  }
  function resize(){
    const {width,height}=canvas.getBoundingClientRect();
    renderer.setSize(width,height,false);camera.aspect=width/height;camera.updateProjectionMatrix();draw();
  }
  const flightPose=cfg.pose.flat();
  const preview=mode=>pose(mode==='flight' ? flightPose : rig.pose);
  new ResizeObserver(resize).observe(canvas);resize();preview('ground');
  for(const button of document.querySelectorAll('[data-zoom]')){
    button.disabled=false;
    button.onclick=()=>{distance=Math.max(3,Math.min(16,distance*Number(button.dataset.zoom)));draw();};
  }
  let drag=null;
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,id:e.pointerId};};
  canvas.onpointermove=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    theta-=(e.clientX-drag.x)*.012;phi=Math.max(-1.4,Math.min(1.4,phi+(e.clientY-drag.y)*.012));
    drag.x=e.clientX;drag.y=e.clientY;draw();
  };
  canvas.onlostpointercapture=()=>drag=null;
  return {pose,preview};
}
