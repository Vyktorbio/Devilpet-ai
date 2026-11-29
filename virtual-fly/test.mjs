import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {FrozenNetwork} from './engine.mjs';
const folder=process.argv[2];
const read = async (name,Type) => {
  const bytes=await readFile(folder+'/'+name+'.bin');
  return new Type(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
};
const args=await Promise.all([read('offsets',Uint32Array),read('targets',Uint32Array),read('strength',Float32Array)]);
const ports=JSON.parse(await readFile(folder+'/ports.json','utf8'));
for (const eye of ['L','R','baseline']) {
  const net=new FrozenNetwork(...args,ports.motor);
  const series=Array.from({length:32},(_,t)=>net.step(t===0 ? ports[eye] : []));
  assert.equal(series[0].positive,ports[eye]?.length ?? 0);
  if (eye==='baseline') assert(series.every(x=>x.positive===0));
  else assert(series.slice(1).some(x=>x.positive>0));
  console.log(JSON.stringify({eye, series}));
}
