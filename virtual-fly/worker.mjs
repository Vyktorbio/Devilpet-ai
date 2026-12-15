import {FrozenNetwork} from './engine.mjs';
import {Conditioning} from './conditioning.mjs';
import loadMuJoCo from './data/mujoco/mujoco.js';
import {FlyBody} from './body/physics.mjs';
let network, ports, body, pendingEye, school=null, odor=null;
let puff=null, puffSteps=0;
let steps=0, knees, arenaLight=null;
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
    const light=arenaLight?.[eye] ?? (.45+.55*Math.max(0,side*(.8*lateralX+.6*lateralZ)))*(.25+.75*contrast);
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
  if(school){
    for(const cue of ['A','B']){
      const level=Math.max(0,Math.min(1,Number(odor?.[cue])||0));
      if((puff===cue&&puffSteps>0&&steps%4===0)||((level>0)&&Math.random()<level*.16))
        receptors.push(...school.groups[cue]);
    }
    if(puffSteps>0)puffSteps--;
  }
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
      const habitat=data.arena;
      let geometry=xml;
      if(habitat){
        // The published fly uses explicit collision pairs, including for the floor.
        const r=habitat.radius/habitat.scale,count=32,walls=[],pairs=[];
        for(let i=0;i<count;i++){
          const a=2*Math.PI*i/count;
          walls.push(`<geom name="arena_wall_${i}" type="box" pos="${(r+.15)*Math.cos(a)} ${(r+.15)*Math.sin(a)} 1.5" euler="0 0 ${a}" size=".15 ${(r+.15)*Math.tan(Math.PI/count)} 1.5" contype="0" conaffinity="0"/>`);
          for(const part of ['c_thorax_body','c_head_body','c_abdomen4_body'])
            pairs.push(`<pair geom1="arena_wall_${i}" geom2="virtual_fly/${part}"/>`);
        }
        geometry=xml.replace('</worldbody>',walls.join('')+'</worldbody>').replace('</contact>',pairs.join('')+'</contact>');
      }
      body = new FlyBody(mj,geometry,cfg);
      const ground=data.start!=='flight';
      if(ground)body.startOnGround();
      if(habitat){
        const q=body.data.qpos,half=-habitat.heading/2;
        q[0]=habitat.x/habitat.scale;q[1]=-habitat.z/habitat.scale;
        q.set([Math.cos(half),0,0,Math.sin(half)],3);
        mj.mj_forward(body.model,body.data);
      }
      const initial=body.pose();
      postMessage({initial,thorax:cfg.thorax},[initial.buffer]);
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
      school=null;odor=null;puff=null;puffSteps=0;
      if(data.training){
        const response=await fetch(new URL('./training-ports.json',import.meta.url));
        if(!response.ok)throw Error('O mapa de neurônios do treino não carregou.');
        school=new Conditioning(network,await response.json());
      }
      postMessage({ready:true,lesson:school?.status()});
      return;
    }
    if(data==='L'||data==='R'){pendingEye=data;return;}
    if(data?.type==='condition'&&school){
      if(data.action==='reset'){school.reset();postMessage({lesson:school.status(),result:{action:'reset'}});return;}
      if(data.action==='puff' && ['A','B'].includes(data.cue)){
        puff=data.cue;puffSteps=48;postMessage({lesson:school.status(),result:{action:'puff',cue:puff}});return;
      }
      if(data.action==='probe'){
        const readings=['A','B'].map(cue=>school.simulate(cue));
        postMessage({lesson:school.status(),result:{action:'probe',readings}});return;
      }
      if(data.action==='reward'){
        const reading=school.simulate(data.cue,{pair:true});
        postMessage({lesson:school.status(),result:{action:'reward',reading}});return;
      }
    }
    if((data!=='advance'&&data?.type!=='advance')||!network)return;
    arenaLight=data?.light??null;
    odor=data?.odor??null;
    const samples=[];
    for(let i=0;i<2;i++){
      samples.push(network.step(sense()));
      body.advance(network.events);
      steps++;
    }
    const pose=body.pose();
    if(!pose.every(Number.isFinite))throw Error('A simulação física perdeu estabilidade.');
    postMessage({samples,pose,thorax:body.cfg.thorax,steps,milliseconds:steps*10*body.cfg.dt*1000},[pose.buffer]);
  } catch (err) { postMessage({error:err.message}); }
};
