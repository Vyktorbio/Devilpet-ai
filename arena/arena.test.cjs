// Testes da arena: rodar com `node --test arena/`.
const test=require('node:test');
const assert=require('node:assert/strict');
const W=require('./world.js');
const {FlyMind}=require('./mind.js');
const DT=1/30;

function arena({seed=3,startHour=10,layout=false,respawn=layout,mind={}}={}){
  const m=new FlyMind({seed});Object.assign(m,mind);
  const world=W.createWorld({seed,startHour,layout,respawn});
  return new W.Arena({mind:m,world,fly:W.createFly()});
}
function run(a,seconds,until){
  for(let i=0;i<seconds/DT;i++){a.step(DT);if(until&&until(a))return i*DT;}
  return null;
}

test('mesma semente, mesma vida',()=>{
  const a=arena({layout:true}),b=arena({layout:true});
  run(a,60);run(b,60);
  assert.deepEqual(a.fly,b.fly);
  assert.deepEqual(a.mind.snapshot(),b.mind.snapshot());
});

test('a mente nunca recebe coordenadas do mundo',()=>{
  const a=arena({layout:true});
  run(a,5);
  const keys=[];
  (function walk(o){for(const [k,v] of Object.entries(o)){keys.push(k);if(v&&typeof v==='object')walk(v);}})(a.lastFrame);
  for(const forbidden of ['x','z','y','id','position','distance','bearing'])assert.ok(!keys.includes(forbidden),forbidden);
});

test('com fome, segue o cheiro e come',()=>{
  const a=arena({mind:{energy:.2}});
  W.addFood(a.world,'banana',18,-6);
  const t=run(a,90,x=>x.mind.wasEating);
  assert.ok(t!==null,'deveria encontrar a banana');
  const before=a.mind.energy;run(a,4);
  assert.ok(a.mind.energy>before,'comer devolve energia');
});

test('quimiotaxia supera andar ao acaso',()=>{
  let found=0,blind=0;
  for(let seed=1;seed<=12;seed++){
    const a=arena({seed,mind:{energy:.2}});W.addFood(a.world,'banana',16,10);
    if(run(a,60,x=>x.mind.wasEating)!==null)found++;
    // Controle: mesma comida, mas sem cheiro chegando às antenas.
    const b=arena({seed,mind:{energy:.2}});W.addFood(b.world,'banana',16,10);
    const sense=W.sense;
    b.step=dt=>{const f=sense(b.world,b.fly);f.odors=[];const out=b.mind.step(f,dt);
      const c=W.contact(b.world,b.fly);if(out.act.eat&&c.food)b.mind.wasEating=true;
      W.stepBody(b.world,b.fly,out.motor,dt);W.stepWorld(b.world,dt);return out;};
    if(run(b,60,x=>x.mind.wasEating)!==null)blind++;
  }
  assert.ok(found>=10,`achou ${found}/12 com olfato`);
  assert.ok(found>blind+3,`olfato ${found} vs sem olfato ${blind}`);
});

test('com sede, encontra água e bebe',()=>{
  const a=arena({mind:{water:.15,energy:.95}});
  W.addWater(a.world,-15,12);
  assert.ok(run(a,90,x=>x.mind.wasDrinking)!==null);
  const before=a.mind.water;run(a,3);
  assert.ok(a.mind.water>before);
});

test('aprende que a fruta amarga é ruim e passa a evitá-la',()=>{
  const a=arena({mind:{energy:.15}});
  W.addFood(a.world,'amarga',10,0);
  assert.ok(run(a,60,x=>(x.mind.valence['fruta amarga']||0)<-.3)!==null,'deveria provar e aprender');
  assert.ok(a.mind.thoughts.some(t=>/amarga/.test(t.text)));
  // Depois de aprender, passa pouco tempo perto dela, mesmo com fome.
  let near=0;
  for(let i=0;i<40/DT;i++){a.step(DT);if(Math.hypot(a.fly.x-10,a.fly.z)<3)near++;}
  assert.ok(near*DT<6,`ficou ${(near*DT).toFixed(1)}s perto`);
  assert.equal(a.mind.stats.meals,0);
});

test('uma sombra que se aproxima provoca fuga em voo',()=>{
  const a=arena({mind:{energy:.9,water:.9}});
  run(a,3);
  W.addThreat(a.world,a.fly.x+2,a.fly.z+1);
  const t=run(a,1.5,x=>x.mind.mode==='fugir');
  assert.ok(t!==null&&t<.5,'reação rápida');
  run(a,.6);
  assert.ok(a.fly.flying,'decola');
  assert.equal(a.mind.stats.escapes,1);
});

test('à noite procura o escuro e dorme; acorda com o dia',()=>{
  const a=arena({startHour:21,mind:{sleep:.5,energy:1,water:1}});
  assert.ok(run(a,40,x=>x.mind.asleep)!==null,'deveria dormir');
  const asleepAt=a.mind.time;
  run(a,200,x=>!x.mind.asleep);
  assert.ok(a.mind.time-asleepAt>30,'dorme um tempo de verdade');
});

test('sono pesado: estímulo fraco não acorda, forte acorda',()=>{
  const a=arena({startHour:23,mind:{sleep:.6,energy:1,water:1}});
  run(a,40,x=>x.mind.asleep);
  assert.ok(a.mind.asleep);
  W.addThreat(a.world,a.fly.x+11,a.fly.z);run(a,1.5);
  assert.ok(a.mind.asleep,'sombra distante não acorda');
  W.addThreat(a.world,a.fly.x+1,a.fly.z);run(a,1.5);
  assert.ok(!a.mind.asleep,'sombra em cima acorda');
});

test('sem vontades urgentes, explora e muda de lugar',()=>{
  const a=arena({mind:{energy:1,water:1,sleep:0,boredom:.8}});
  run(a,30);
  assert.ok(a.fly.odometer>30,`andou ${a.fly.odometer.toFixed(1)}`);
  assert.ok(Math.hypot(a.fly.x,a.fly.z)<a.world.radius);
});

test('voa sozinha para explorar, em várias alturas, e pousa',()=>{
  const a=arena({seed:4,mind:{energy:1,water:1,sleep:0,boredom:.7}});
  let air=0,maxAlt=0;
  for(let i=0;i<120/DT;i++){a.step(DT);if(a.fly.flying)air+=DT;maxAlt=Math.max(maxAlt,a.fly.altitude);}
  assert.ok(a.mind.stats.flights>=3,`voos: ${a.mind.stats.flights}`);
  assert.ok(air>8&&air<90,`tempo no ar: ${air.toFixed(1)}s`);
  assert.ok(maxAlt>2&&maxAlt<=5);
  assert.ok(a.mind.thoughts.some(t=>/voo|voar/.test(t.text)));
  run(a,10,x=>!x.fly.flying);
  assert.ok(Math.hypot(a.fly.x,a.fly.z)<a.world.radius,'não escapa da arena');
});

test('com fome e sem cheiro, voa para procurar e pousa quando sente a comida',()=>{
  let ok=0;
  for(let seed=1;seed<=10;seed++){
    const a=arena({seed,mind:{energy:.2,water:1}});
    // Comida longe, do outro lado da arena: quase nenhum cheiro chega.
    a.fly.x=-24;a.fly.z=0;W.addFood(a.world,'banana',25,0);
    let flew=false;
    const t=run(a,120,x=>{if(x.fly.flying)flew=true;return x.mind.wasEating;});
    if(flew&&t!==null)ok++;
  }
  assert.ok(ok>=8,`voou e comeu em ${ok}/10`);
});

test('a arena repõe comida doce e água quando acabam',()=>{
  const world=W.createWorld({seed:2,layout:false});
  const t0=world.time;
  W.stepWorld(world,10);assert.equal(world.foods.length,0,'não repõe na hora');
  for(let i=0;i<40;i++)W.stepWorld(world,1);
  assert.equal(world.foods.length,1);assert.equal(world.waters.length,1);
  assert.ok(world.time-t0>45);
});

test('dois dias de vida sem travar e com rotina variada',()=>{
  const a=arena({seed:5,startHour:9,layout:true});
  const time={};
  for(let i=0;i<720/DT;i++){
    a.step(DT);
    for(const v of [a.fly.x,a.fly.z,a.fly.heading,a.mind.energy,a.mind.water])assert.ok(Number.isFinite(v));
    const k=a.mind.asleep?'sono':a.mind.mode;time[k]=(time[k]||0)+DT;
  }
  for(const k of ['explorar','comer','beber','sono'])assert.ok((time[k]||0)>10,`${k}: ${time[k]}`);
  assert.ok(a.mind.energy>.2&&a.mind.water>.2,'consegue se manter viva');
});

test('memória salva e restaurada',()=>{
  const a=arena({layout:true});run(a,30);
  const saved=JSON.parse(JSON.stringify(a.mind.snapshot()));
  const m=new FlyMind();m.restore(saved);
  assert.deepEqual(m.snapshot(),saved);
  assert.throws(()=>m.restore({...saved,energy:NaN}));
  // Memória salva antes do voo existir continua valendo.
  const old={...saved};for(const k of ['flightTimer','flightHeight','flightBias','flightBiasTimer'])delete old[k];
  const m2=new FlyMind();m2.restore(old);assert.equal(m2.flightTimer,0);assert.equal(m2.energy,saved.energy);
  assert.throws(()=>m.restore({...saved,mode:'voar-para-lua'}));
  assert.throws(()=>m.step({},DT));
});

test('mundo e mosca salvos voltam iguais; dados corrompidos são recusados',()=>{
  const a=arena({layout:true});run(a,20);
  const data=JSON.parse(JSON.stringify({world:a.world,fly:a.fly}));
  const world=W.loadWorld(data.world),fly=W.loadFly(data.fly,world);
  assert.deepEqual(JSON.parse(JSON.stringify(world)),data.world);
  assert.deepEqual(fly,data.fly);
  assert.throws(()=>W.loadWorld({...data.world,time:'meio-dia'}));
  assert.throws(()=>W.loadFly({...data.fly,x:null},world));
  const far=W.loadFly({...data.fly,x:999,z:0},world);
  assert.ok(Math.hypot(far.x,far.z)<world.radius);
});
