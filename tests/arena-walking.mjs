// Check the free arena against independent MuJoCo poses driven by FlyGym samples.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const root = resolve(process.argv[2]);
const path = name => pathToFileURL(resolve(root, name));
globalThis.THREE = createRequire(import.meta.url)(resolve(root, '../vendor/three.min.js'));
globalThis.fetch = async url => new Response(await readFile(url));
const {default: load} = await import(path('data/mujoco/mujoco.js'));
const {FlyBody} = await import(path('body/physics.mjs'));
const {loadArenaFly, BODY_SCALE} = await import(path('../arena/fly.mjs'));
const cfg = JSON.parse(await readFile(path('data/body/model.json')));
const walk = JSON.parse(await readFile(path('body/walking.json')));
const body = await loadArenaFly();
const mj = await load();
const reference = new FlyBody(mj, await readFile(path('data/body/body.xml'), 'utf8'), cfg);
reference.startOnGround();
const {model, data} = reference;
const legs = ['lf','lm','lh','rf','rm','rh'];
const tripod = new Set(['lf','rm','lh']);
const joints = legs.flatMap(leg => walk.dofs.map(([from,to,axis], i) => {
  const name = (from === 'thorax' ? 'c_thorax' : leg+'_'+from)+'-'+leg+'_'+to+'-'+axis;
  const id = mj.mj_name2id(model, mj.mjtObj.mjOBJ_JOINT.value, 'virtual_fly/'+name);
  assert(id > 0, name);
  const samples = walk.angles[leg[1]][i];
  assert.equal(samples.length, 200);
  return {id, q:model.jnt_qposadr[id], samples, phase:tripod.has(leg) ? 100 : 0};
}));
assert.equal(new Set(joints.map(j=>j.id)).size, 42);
const tarsi = legs.map(leg => body.nodes[model.body('virtual_fly/'+leg+'_tarsus5').id]);
const vector = new THREE.Vector3(), actual = new THREE.Quaternion(), inverse = new THREE.Quaternion();
const basis = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0), -Math.PI/2);
const expected = new THREE.Quaternion(), pos = new THREE.Vector3();
const local = new THREE.Vector3(), previous = tarsi.map(()=>new THREE.Vector3()), travel = legs.map(()=>0);
const fly = {x:4,z:-3,heading:.91,speed:2,flying:false,altitude:0,gait:0};
let maxError = 0;
for (let sample = 0; sample <= 200; sample += 4) {
  fly.gait = Math.PI * sample / 200;
  body.free(fly,'explorar',{},sample/100,{planted:false});
  body.group.updateMatrixWorld(true);
  const rootNode = body.nodes[cfg.thorax];
  rootNode.getWorldPosition(pos);
  assert(Math.abs(pos.x-fly.x)<1e-5 && Math.abs(pos.z-fly.z)<1e-5);
  rootNode.getWorldQuaternion(actual).premultiply(inverse.copy(basis).invert());
  assert(1-2*(actual.x**2+actual.y**2) > .94, 'thorax rolled over');
  data.qpos.set([pos.x/BODY_SCALE,-pos.z/BODY_SCALE,pos.y/BODY_SCALE,actual.w,actual.x,actual.y,actual.z],0);
  // The arena remaps the stepping phase so the stance tripod sweeps uniformly.
  const u = sample/200, mapped = 200*(Math.floor(u) + body.phase(u - Math.floor(u)));
  for (const j of joints) {
    const bin = (mapped + j.phase) % 200, first = Math.floor(bin);
    const value = j.samples[first] + (j.samples[(first+1)%200] - j.samples[first]) * (bin - first);
    data.qpos[j.q] = Math.max(model.jnt_range[2*j.id], Math.min(model.jnt_range[2*j.id+1],value));
  }
  mj.mj_kinematics(model,data);
  for (let i=1; i<model.nbody; i++) {
    const k=3*i, q=4*i;
    pos.set(data.xpos[k],data.xpos[k+2],-data.xpos[k+1]).multiplyScalar(BODY_SCALE);
    maxError=Math.max(maxError,body.nodes[i].getWorldPosition(vector).distanceTo(pos));
    expected.set(data.xquat[q+1],data.xquat[q+2],data.xquat[q+3],data.xquat[q]).premultiply(basis);
    body.nodes[i].getWorldQuaternion(actual);
    assert(1-Math.abs(actual.dot(expected))<1e-5,'orientation of '+model.body(i).name);
  }

  const heights = [];
  for (const [legIndex,foot] of tarsi.entries()) {
    foot.getWorldPosition(vector);
    if(sample) travel[legIndex]+=vector.distanceTo(previous[legIndex]);
    previous[legIndex].copy(vector);
    let lowest=Infinity;
    for (let n=1;n<=5;n++) {
      const node=body.nodes[model.body('virtual_fly/'+legs[legIndex]+'_tarsus'+n).id];
      for(const mesh of node.children.filter(c=>c.isMesh)) {
        const vertices=mesh.geometry.attributes.position;
        for(let j=0;j<vertices.count;j++){
          local.fromBufferAttribute(vertices,j).applyMatrix4(mesh.matrixWorld);
          lowest=Math.min(lowest,local.y);
        }
      }
    }
    heights.push(lowest);
  }
  heights.sort((a,b)=>a-b);
  assert(Math.abs(heights[0]) < .035, 'foot/floor clearance '+heights);
  assert(heights[2] < .10, 'tripod missing floor '+heights);
}
assert(maxError < 1e-4, 'MuJoCo position error '+maxError);
assert(travel.every(mm=>mm>1), 'all six tarsi must travel during a stride');
// The world's stepping cadence must match the stride of the loaded body.
const world = createRequire(import.meta.url)(resolve(root, '../arena/world.js'));
assert(Math.abs(body.stride - world.WALK_STRIDE) < .02*world.WALK_STRIDE, 'stride '+body.stride);
// Planted feet: while the body walks and turns, fully loaded tarsi barely move.
{
  const walker = {...fly, x:0, z:0, heading:0, speed:2.4, turnRate:0, gait:0};
  let last = null, lastWeights = null; const slips = [];
  for (let i = 0; i < 360; i++) {
    const dt = 1/60;
    walker.turnRate = 1.2*Math.sin(i/40);
    walker.heading += walker.turnRate*dt;
    walker.x += Math.cos(walker.heading)*walker.speed*dt; walker.z += Math.sin(walker.heading)*walker.speed*dt;
    walker.gait += Math.PI*dt*(walker.speed+Math.abs(walker.turnRate)*.35)/world.WALK_STRIDE;
    body.free(walker,'explorar',{},i*dt);
    body.group.updateMatrixWorld(true);
    const feet = tarsi.map(t => t.getWorldPosition(new THREE.Vector3()));
    const weights = body.contact.weights.slice();
    if (last) for (let k = 0; k < 6; k++) if (weights[k] > .99 && lastWeights[k] > .99)
      slips.push(Math.hypot(feet[k].x-last[k].x, feet[k].z-last[k].z)/(walker.speed*dt));
    last = feet; lastWeights = weights;
  }
  slips.sort((a,b)=>a-b);
  assert(slips.length > 300, 'stance samples '+slips.length);
  assert(slips[slips.length>>1] < .05, 'median stance slip '+slips[slips.length>>1]);
  assert(slips[Math.floor(.9*slips.length)] < .35, 'p90 stance slip '+slips[Math.floor(.9*slips.length)]);
}
body.free({...fly, flying:true, altitude:3},'fugir',{},1.123);
for(const foot of tarsi) assert(foot.getWorldPosition(vector).y > 1);
console.log('Validated 42 walking channels, 6 moving feet, tripod support and '+(model.nbody-1)+' segment poses.');
