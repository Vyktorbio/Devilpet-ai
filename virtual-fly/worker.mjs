import {FrozenNetwork} from './engine.mjs';
import loadMuJoCo from './data/mujoco/mujoco.js';
import {FlyBody} from './body/physics.mjs';
let network, ports, body;
async function get(name) {
  const r = await fetch('./data/' + name);
  if (!r.ok) throw Error('Falha ao carregar ' + name + ' (HTTP ' + r.status + ').');
  return r;
}
onmessage = async ({data}) => {
  try {
    if (data === 'load') {
      postMessage({status:'Carregando o corpo articulado…'});
      const [mj, xml, cfg] = await Promise.all([loadMuJoCo(),get('body/body.xml').then(r=>r.text()),get('body/model.json').then(r=>r.json())]);
      body = new FlyBody(mj,xml,cfg);
      ports = await (await get('ports.json')).json();
      const arrays = [];
      for (const [name, Type] of [['offsets',Uint32Array],['targets',Uint32Array],['strength',Float32Array]]) {
        postMessage({status:'Carregando ' + (arrays.length + 1) + ' de 3 arquivos da rede…'});
        arrays.push(new Type(await (await get(name+'.bin')).arrayBuffer()));
      }
      network = new FrozenNetwork(...arrays, ports.motor);
      postMessage({ready:true});
      return;
    }
    network.v.fill(0); network.events.fill(0); network.cooldown.fill(0);
    body.reset();
    const frames=[body.pose()];
    const samples = [], start = performance.now();
    for (let t=0;t<32;t++) {
      samples.push(network.step(t===0 ? ports[data] : []));
      body.advance(network.events);
      frames.push(body.pose());
    }
    postMessage({samples,frames,elapsed:performance.now()-start},frames.map(f=>f.buffer));
  } catch (err) { postMessage({error:err.message}); }
};
