import {FrozenNetwork} from './engine.mjs';
let network, ports;
async function get(name) {
  const r = await fetch('./data/' + name);
  if (!r.ok) throw Error('Falha ao carregar ' + name + ' (HTTP ' + r.status + ').');
  return r;
}
onmessage = async ({data}) => {
  try {
    if (data === 'load') {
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
    const samples = [], start = performance.now();
    for (let t = 0; t < 32; t++) samples.push(network.step(t === 0 ? ports[data] : []));
    postMessage({samples,elapsed:performance.now()-start});
  } catch (err) { postMessage({error:err.message}); }
};
