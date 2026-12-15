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

test('fuga tem prioridade sobre aversão gustativa',()=>{
  const a=arena({mind:{energy:.2,water:.95}});
  W.addFood(a.world,'amarga',0,0);
  a.step(DT);
  assert.ok(a.mind.disgustTimer>0);
  W.addThreat(a.world,a.fly.x+.1,a.fly.z);
  run(a,.5);
  assert.equal(a.mind.mode,'fugir');
  assert.ok(a.fly.flying);
});
test('restauração preserva ameaças ativas e seus identificadores',()=>{
  const a=arena();
  W.addThreat(a.world,2,1);
  W.stepWorld(a.world,.2);
  const saved=JSON.parse(JSON.stringify(a.world));
  const restored=W.loadWorld(saved);
  assert.deepEqual(restored.threats,saved.threats);
  assert.equal(restored.nextId,saved.nextId);
});

test('voa sozinha de vez em quando, com sacadas, e pousa de novo',()=>{
  const a=arena({seed:9,mind:{energy:1,water:1,sleep:0,boredom:1}});
  let air=0,turnAll=0,turnSaccade=0,landings=0,was=false;
  for(let i=0;i<300/DT;i++){
    const h=a.fly.heading;a.step(DT);
    if(a.fly.altitude>1){
      const d=Math.abs(Math.atan2(Math.sin(a.fly.heading-h),Math.cos(a.fly.heading-h)));
      turnAll+=d;if(a.lastOutput.motor.saccade)turnSaccade+=d;air+=DT;
    }
    if(was&&!a.fly.flying)landings++;was=a.fly.flying;
  }
  assert.ok(a.mind.stats.flights>=2,`voos: ${a.mind.stats.flights}`);
  assert.ok(landings>=2,`pousos: ${landings}`);
  assert.ok(air>5&&air<150,`tempo no ar: ${air}`);
  // Como na drosófila, a maior parte da mudança de rumo em voo acontece em sacadas.
  assert.ok(turnSaccade/turnAll>.4,`fração em sacadas: ${(turnSaccade/turnAll).toFixed(2)}`);
});

test('não voa no escuro nem exausta',()=>{
  const night=arena({startHour:23,mind:{energy:1,water:1,sleep:0,boredom:1}});
  run(night,60);
  assert.equal(night.mind.stats.flights,0);
  const tired=arena({mind:{energy:.08,water:1,sleep:0,boredom:1}});
  run(tired,30);
  assert.equal(tired.mind.stats.flights,0);
});

test('com fome e sem cheiro, decola, segue a pluma em voo e pousa perto da comida',()=>{
  let near=0;
  for(let seed=1;seed<=6;seed++){
    const a=arena({seed,mind:{energy:.25,water:1,sleep:0}});
    assert.ok(run(a,60,x=>x.fly.flying)!==null,'decola para procurar');
    assert.equal(a.mind.flightGoal,'busca');
    const fx=Math.max(-20,Math.min(20,a.fly.x+Math.cos(a.fly.heading)*10));
    const fz=Math.max(-20,Math.min(20,a.fly.z+Math.sin(a.fly.heading)*10));
    W.addFood(a.world,'levedura',fx,fz);
    run(a,20,x=>!x.fly.flying);
    if(Math.hypot(a.fly.x-fx,a.fly.z-fz)<8)near++;
    assert.ok(run(a,40,x=>x.mind.wasEating)!==null,'come depois de pousar');
  }
  assert.ok(near>=5,`pousou perto em ${near}/6`);
});

test('integração de caminho: sem a comida, procura em volta de onde comeu',()=>{
  const near=[],control=[];
  for(let seed=1;seed<=6;seed++)for(const memory of [true,false]){
    const a=arena({seed,mind:{energy:.2,water:1,sleep:0}});
    W.addFood(a.world,'banana',4,1);
    assert.ok(run(a,60,x=>x.mind.wasEating)!==null);
    run(a,2);a.world.foods=[];
    if(!memory)a.mind.foodMemory=0;
    let sum=0,n=0;
    for(let i=0;i<25/DT;i++){a.step(DT);if(!a.fly.flying){sum+=Math.hypot(a.fly.x-4,a.fly.z-1);n++;}}
    (memory?near:control).push(sum/n);
  }
  const mean=v=>v.reduce((s,x)=>s+x,0)/v.length;
  assert.ok(mean(near)<5,`distância média ${mean(near).toFixed(1)}`);
  assert.ok(mean(near)<mean(control)/2,`${mean(near).toFixed(1)} vs ${mean(control).toFixed(1)}`);
});

test('limpeza segue a ordem da drosófila: cabeça antes das asas',()=>{
  const a=arena({mind:{energy:1,water:1,sleep:0,groom:1,boredom:0}});
  const seen=[];
  run(a,8,x=>{const g=x.lastOutput?.act?.groom;if(g&&seen[seen.length-1]!==g)seen.push(g);return false;});
  assert.deepEqual(seen.slice(0,2),['cabeça','asas']);
});

test('memória antiga, sem os campos de voo, ainda é aceita',()=>{
  const a=arena();run(a,5);
  const s=a.mind.snapshot();
  for(const k of ['flightTimer','flightHeight','saccadeTimer','saccadeDir','flightCooldown','selfX','selfZ','selfHeading','foodX','foodZ','foodMemory','groomTime','flightGoal'])delete s[k];
  const m=new FlyMind();m.restore(s);
  assert.equal(m.flightGoal,null);assert.equal(m.foodMemory,0);
  const fly=JSON.parse(JSON.stringify(a.fly));delete fly.turnRate;delete fly.climb;
  const back=W.loadFly(fly,a.world);assert.equal(back.turnRate,0);
});
