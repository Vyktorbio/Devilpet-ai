// Integration test against the actual deployed anatomy, network and MuJoCo WASM.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=resolve(process.argv[2]);
const rig=JSON.parse(await readFile(resolve(root,'data/body/arena-rig.json')));
assert.equal(rig.names.length*7,rig.pose.length);
assert.equal(rig.parents.length,rig.names.length);
assert.equal(rig.names.filter(n=>/^[lr][fmh]_coxa$/.test(n)).length,6);
globalThis.fetch=async file=>new Response(await readFile(resolve(root,file)));
globalThis.onmessage=null;
let packet,ready=false,steps=0;
globalThis.postMessage=p=>{assert.ifError(p.error);if(p.ready)ready=true;if(p.pose||p.initial)packet=p;};
await import(pathToFileURL(resolve(root,'worker.mjs')));
const habitat={x:5,z:-7,heading:.48,radius:30,scale:1.15};
await onmessage({data:{type:'load',start:'ground',arena:habitat}});
assert(ready);
const i=7*packet.thorax;
assert(Math.abs(packet.initial[i]*habitat.scale-habitat.x)<1e-4);
assert(Math.abs(-packet.initial[i+1]*habitat.scale-habitat.z)<1e-4);
assert(Math.abs(-2*Math.atan2(packet.initial[i+6],packet.initial[i+3])-habitat.heading)<1e-4);
let motor=0;
for(let n=0;n<64;n++){
  if(n%9===0)await onmessage({data:n%2?'L':'R'});
  await onmessage({data:{type:'advance',light:{L:(n%8)/8,R:.45}}});
  assert(packet.pose.length===rig.pose.length&&packet.pose.every(Number.isFinite));
  assert(packet.steps>steps);steps=packet.steps;motor+=packet.samples.reduce((s,x)=>s+x.motor,0);
}
assert(motor>0);console.log('FlyBody arena: pose, placement, retinal inputs and motor events verified.');

// The articulated display must reproduce each absolute MuJoCo pose after the
// Y-up basis conversion, even when its hierarchy was previously animated.
const {createRequire}=await import('node:module');
globalThis.THREE=createRequire(import.meta.url)(resolve(root,'../vendor/three.min.js'));
globalThis.fetch=async file=>new Response(await readFile(file));
const {loadArenaFly,BODY_SCALE}=await import(pathToFileURL(resolve(root,'../arena/fly.mjs')));
const body=await loadArenaFly();
body.free({x:2,z:4,heading:.7,speed:2,flying:false,altitude:0,gait:.7},'explorar',{},.2);
const left=body.nodes[rig.names.indexOf('lf_tarsus5')],legPos=new THREE.Vector3();
left.getWorldPosition(legPos);
body.free({x:2,z:4,heading:.7,speed:2,flying:false,altitude:0,gait:1.4},'explorar',{},.4);
assert(left.getWorldPosition(new THREE.Vector3()).distanceTo(legPos)>.01);
body.physical(packet.pose);body.group.updateMatrixWorld(true);
for(let i=1;i<body.nodes.length;i++){
  const p=packet.pose.subarray(7*i,7*i+3);
  const actual=body.nodes[i].getWorldPosition(new THREE.Vector3());
  const expected=new THREE.Vector3(p[0],p[2],-p[1]).multiplyScalar(BODY_SCALE);
  assert(actual.distanceTo(expected)<1e-4,'Pose mismatch for '+rig.names[i]);
}
