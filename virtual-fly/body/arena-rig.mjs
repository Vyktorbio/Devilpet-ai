// Build the arena's resting pose from the exact same packaged MuJoCo model as the lab.
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FlyBody} from './physics.mjs';

const root = resolve(process.argv[2]);
const {default:loadMuJoCo} = await import(pathToFileURL(resolve(root,'mujoco/mujoco.js')));
const mj = await loadMuJoCo();
const config = JSON.parse(await readFile(resolve(root,'body/model.json'),'utf8'));
const body = new FlyBody(mj, await readFile(resolve(root,'body/body.xml'),'utf8'), config);
body.startOnGround();
const {model}=body;
const data = {
  parents: Array.from(model.body_parentid),
  names: Array.from({length:model.nbody}, (_,i)=>model.body(i).name.split('/').pop()),
  pose: Array.from(body.pose())
};
await writeFile(resolve(root,'body/arena-rig.json'),JSON.stringify(data));
