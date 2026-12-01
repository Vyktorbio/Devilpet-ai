// Confere o corpo articulado da arena com o modelo FlyBody gerado no build.
// Uso: node tests/arena-body.mjs <pasta data da Virtual Fly>
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {FlyPuppet} from '../arena/flybody.mjs';

const dir=resolve(process.argv[2]||'_site/virtual-fly/data');
const {default:loadMuJoCo}=await import(pathToFileURL(resolve(dir,'mujoco/mujoco.js')).href);
const mj=await loadMuJoCo();
const puppet=new FlyPuppet(mj,readFileSync(resolve(dir,'body/body.xml'),'utf8'),
  JSON.parse(readFileSync(resolve(dir,'body/model.json'),'utf8')));
const dt=1/60;

// Pés de pé: na mesma altura (chão plano) e abaixo do tórax.
const heights=puppet.legs.map(l=>l.home[2]);
assert.ok(Math.max(...heights)-Math.min(...heights)<.1,'pés na mesma altura');
assert.ok(puppet.groundZ<-.8,'pés abaixo do tórax');

// Andando em linha reta: pés de apoio não escorregam em relação ao chão.
let bodyX=0,slip=0,worst=0;const last={};
const start=performance.now();
for(let f=0;f<300;f++){
  const s={speed:3,turnRate:0};
  puppet.update(s,dt);bodyX+=s.speed*dt;
  worst=Math.max(worst,puppet.footError(puppet.targets(s,0)));
  puppet.legs.forEach(l=>{
    const ph=(puppet.gait+l.offset)%1,x=puppet.footPos(l)[0]+bodyX;
    if(ph>.05&&ph<.5&&last[l.name]!==undefined)slip=Math.max(slip,Math.abs(x-last[l.name]));
    last[l.name]=ph<.58?x:undefined;
  });
}
const ms=(performance.now()-start)/300;
assert.ok(worst<.35,`pés longe dos alvos: ${worst.toFixed(3)} mm`);
assert.ok(slip<.01,`pés escorregando: ${slip.toFixed(4)} mm por quadro`);
assert.ok(ms<5,`lento demais: ${ms.toFixed(2)} ms por quadro`);

// Curvas, voo, limpeza, alimentação e sono produzem poses válidas.
for(const state of [{speed:2,turnRate:2},{flying:true},{groom:true},{eating:true},{asleep:true}]){
  for(let f=0;f<90;f++)puppet.update(state,dt);
  assert.ok(puppet.pose().every(Number.isFinite),JSON.stringify(state));
}
// No voo as asas batem: o ângulo de batida varia ao longo do tempo.
const wing=puppet.wings.find(w=>w.axis===0);
const seen=new Set();
for(let f=0;f<30;f++){puppet.update({flying:true},dt);seen.add(puppet.q[wing.q].toFixed(2));}
assert.ok(seen.size>10,'asas batendo no voo');
console.log(`OK: corpo articulado (${puppet.nbody} segmentos), erro ${worst.toFixed(3)} mm, escorregamento ${slip.toFixed(4)} mm/quadro, ${ms.toFixed(2)} ms/quadro.`);
