import {FrozenNetwork} from './engine.mjs';
import loadMuJoCo from './data/mujoco/mujoco.js';
import {FlyBody} from './body/physics.mjs';
let network, ports, body, pendingEye;
let steps=0, knees;
const previousLight={L:null,R:null};
const receptors=[];
// A diffuse background and a lateral light source are sampled in world
// coordinates. The eyes receive tonic input and respond to increased light.
function sense(){
  receptors.length=0;
  const i=body.cfg.thorax, q=body.data.xquat.subarray(i*4,i*4+4);
  const [w,x,y,z]=q;
  const lateralX=2*(x*y-z*w), lateralZ=2*(y*z+x*w);
  for(const [eye,side] of [['L',1],['R',-1]]){
    // Contrast along the flight path models a striped surround (in mm).
    const forwardX=1-2*(y*y+z*z);
    const eyeX=body.data.xpos[i*3]+forwardX+.6*side*lateralX;
    const contrast=.5+.5*Math.sin(2*Math.PI*eyeX/2.5);
    const light=(.45+.55*Math.max(0,side*(.8*lateralX+.6*lateralZ)))*(.25+.75*contrast);
    const adapted=previousLight[eye];
    const onset=adapted===null?0:Math.max(0,(light-adapted)/Math.max(.05,adapted));
    previousLight[eye]=adapted===null?light:adapted+.08*(light-adapted);
    const probability=Math.min(1,.012*light+onset*1.5);
    for(const id of ports[eye]){
      if(eye===pendingEye || Math.random()<probability) receptors.push(id);
    }
  }
  // A simplified population response to the measured knee angle and speed.
  for(const {q,v,limits,afferents} of knees){
    const bend=Math.min(1,Math.max(0,(body.data.qpos[q]-limits[0])/(limits[1]-limits[0])));
    const speed=Math.min(1,Math.abs(body.data.qvel[v])/40);
    const probability=.012+.028*bend+.06*speed;
    for(const id of afferents)if(Math.random()<probability)receptors.push(id);
  }
  pendingEye=null;
  return receptors;
}
async function get(name) {
  const r = await fetch('./data/' + name);
  if (!r.ok) throw Error('Falha ao carregar ' + name + ' (HTTP ' + r.status + ').');
  return r;
}
onmessage = async ({data}) => {
  try {
    if (data?.type === 'load') {
      postMessage({status:'Carregando o corpo articulado…'});
      const [mj, xml, cfg] = await Promise.all([loadMuJoCo(),get('body/body.xml').then(r=>r.text()),get('body/model.json').then(r=>r.json())]);
      body = new FlyBody(mj,xml,cfg);
      const ground=data.start!=='flight';
      if(ground)body.startOnGround();
      const initial=body.pose();
      postMessage({initial},[initial.buffer]);
      ports = await (await get('ports.json')).json();
      knees=ground ? cfg.legs.filter(j=>j.group.endsWith(':femur_tibia_pitch')).map(j=>({
        ...j,afferents:ports.legs[j.group.split(':')[0]]
      })) : [];
      const arrays = [];
      for (const [name, Type] of [['offsets',Uint32Array],['targets',Uint32Array],['strength',Float32Array]]) {
        postMessage({status:'Carregando ' + (arrays.length + 1) + ' de 3 arquivos da rede…'});
        arrays.push(new Type(await (await get(name+'.bin')).arrayBuffer()));
      }
      network = new FrozenNetwork(...arrays, ports.motor);
      postMessage({ready:true});
      return;
    }
    if(data==='L'||data==='R'){pendingEye=data;return;}
    if(data!=='advance'||!network)return;
    const samples=[];
    for(let i=0;i<2;i++){
      samples.push(network.step(sense()));
      body.advance(network.events);
      steps++;
    }
    const pose=body.pose();
    if(!pose.every(Number.isFinite))throw Error('A simulação física perdeu estabilidade.');
    postMessage({samples,pose,steps,milliseconds:steps*10*body.cfg.dt*1000},[pose.buffer]);
  } catch (err) { postMessage({error:err.message}); }
};
