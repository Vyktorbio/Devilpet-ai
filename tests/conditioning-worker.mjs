import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.argv[2]);
globalThis.fetch=async file=>new Response(await readFile(file instanceof URL?file:resolve(root,file)));
globalThis.onmessage=null;
let packets=[];
globalThis.postMessage=p=>{assert.ifError(p.error);packets.push(p);};
const send=async data=>{packets=[];await onmessage({data});return packets.at(-1);};
await import(pathToFileURL(resolve(root,'worker.mjs')));
let p=await send({type:'load',training:true,start:'ground',
  arena:{scale:1.15,radius:30,x:0,z:0,heading:0}});
assert.equal(p.ready,true);assert.equal(p.lesson.adjusted,0);
const a=await send({type:'condition',action:'probe'});
assert.deepEqual(a.result.readings.map(x=>x.label),['A','B']);
assert.equal(a.lesson.adjusted,0);
p=await send({type:'condition',action:'puff',cue:'B'});
assert.equal(p.result.cue,'B');assert.equal(p.lesson.adjusted,0);
for(let i=0;i<16;i++){
  p=await send({type:'advance',light:{L:.5,R:.4},odor:{A:.7,B:0}});
  assert(p.pose.every(Number.isFinite));
}
assert(p.samples.some(x=>x.positive>0));
p=await send({type:'condition',action:'reward',cue:'A'});
assert.equal(p.lesson.pairings.A,1);
assert(p.lesson.adjusted>0);
const b=await send({type:'condition',action:'probe'});
assert.notDeepEqual(a.result.readings[0].profile,b.result.readings[0].profile);
assert.equal(b.lesson.pairings.A,1);
await send({type:'condition',action:'reset'});
assert.deepEqual((await send({type:'condition',action:'probe'})).result.readings,a.result.readings);
console.log('Arena: rede ativa desde o início, pose válida, puff não altera pesos, recompensa altera pesos e reset restaura a referência.');
