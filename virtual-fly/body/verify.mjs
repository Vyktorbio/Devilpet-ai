import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
import {FlyBody} from './physics.mjs';
const dir=resolve(process.argv[2]);
const json=async name=>JSON.parse(await readFile(dir+'/body/'+name+'.json','utf8'));
const {default:load}=await import(pathToFileURL(dir+'/mujoco/mujoco.js'));
const mj=await load({wasmBinary:await readFile(dir+'/mujoco/mujoco.wasm')});
const cfg=await json('model');
const fly=new FlyBody(mj,await readFile(dir+'/body/body.xml','utf8'),cfg);
const reference=await json('reference');
let max=0;
const events=new Int8Array(166700);
for(const [step,q] of reference.entries()){
  cfg.units.forEach((u,j)=>{events[u.index]=(j+step)%7===0?1:0});
  fly.advance(events);
  for(const [i,val] of q.entries()) max=Math.max(max,Math.abs(val-fly.data.qpos[i]));
}
console.log('Maximum absolute pose difference over 320 physics steps:',max);
assert(max<.001,'Native v7 and WASM trajectories diverged');
assert(fly.pose().every(Number.isFinite));
