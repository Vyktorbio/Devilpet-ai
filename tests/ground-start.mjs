// Exercise the packaged worker, including real weights, sensory IDs and physics.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(process.argv[2]);
globalThis.fetch=async file=>new Response(await readFile(resolve(root,file)));
globalThis.onmessage=null;
let seed=13;
Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
let steps=0, motorEvents=0;
const cfg=JSON.parse(await readFile(resolve(root,'data/body/model.json'),'utf8'));
globalThis.postMessage=packet=>{
  if(packet.error)throw Error(packet.error);
  if(!packet.pose)return;
  const index=7*cfg.thorax;
  const up=1-2*(packet.pose[index+4]**2+packet.pose[index+5]**2);
  assert(up>.8,'Thorax tipped over during the ground trial');
  motorEvents+=packet.samples.reduce((sum,sample)=>sum+sample.motor,0);
  steps+=packet.samples.length;
  assert.equal(packet.steps,steps);
};
await import(pathToFileURL(resolve(root,'worker.mjs')));
await onmessage({data:{type:'load',start:'ground'}});
for(let i=0;i<1000;i++){
  if(i===600)await onmessage({data:'R'});
  await onmessage({data:'advance'});
}
assert(steps>=2000 && motorEvents>0);
