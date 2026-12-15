/* DevilPet Arena — mundo, órgãos dos sentidos e corpo.
 * Sem DOM e sem Three.js: roda igual no navegador e no Node.
 *
 * Regra central: a mente da mosca nunca recebe coordenadas. Ela só recebe o
 * que os sentidos captam do ponto de vista do corpo (cheiro em cada antena,
 * umidade, luz em cada olho, paredes próximas, gosto ao tocar, sombras que se
 * aproximam). Tudo o que ela "quer" precisa ser achado por esses sinais.
 *
 * Unidades virtuais (1 unidade ≈ 1 comprimento de corpo). Não é física
 * calibrada de Drosophila.
 */
(function(root){
'use strict';
const TAU=Math.PI*2;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,Number.isFinite(v)?v:0));
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));

// Tipos de alimento. "fruta amarga" tem açúcar, mas também um amargor que a
// mosca detecta ao provar, e com o qual ela aprende a evitar o cheiro.
const KINDS=Object.freeze({
  banana:Object.freeze({identity:'banana',sugar:1,bitter:0,odor:1}),
  levedura:Object.freeze({identity:'levedura',sugar:.75,bitter:0,odor:1.25}),
  amarga:Object.freeze({identity:'fruta amarga',sugar:.2,bitter:1,odor:1.1})
});
const LIMITS=Object.freeze({foods:12,waters:6,threats:4});

function nextRandom(world){
  let s=world.rngState|0||0x9e3779b9;
  s^=s<<13;s^=s>>>17;s^=s<<5;
  world.rngState=s|0;
  return (s>>>0)/4294967296;
}

function createWorld({seed=1,radius=30,dayLength=360,startHour=9,layout=true,respawn=true}={}){
  if(!(radius>=10&&radius<=200))throw new RangeError('radius');
  if(!(dayLength>=30))throw new RangeError('dayLength');
  const world={
    version:1,radius,dayLength,
    time:clamp(startHour,0,24)/24*dayLength,
    rngState:(seed>>>0)||1,nextId:1,lastSpawn:0,respawn:!!respawn,
    shade:{x:-radius*.45,z:radius*.38,r:radius*.27},
    foods:[],waters:[],threats:[]
  };
  world.lastSpawn=world.time;
  if(layout){
    addFood(world,'banana',radius*.55,-radius*.3);
    addFood(world,'levedura',-radius*.35,-radius*.5);
    addFood(world,'amarga',radius*.2,radius*.6);
    addWater(world,-radius*.6,radius*.05);
  }
  return world;
}

function inside(world,x,z,margin=2){
  const r=Math.hypot(x,z),lim=world.radius-margin;
  return r<=lim?[x,z]:[x*lim/r,z*lim/r];
}
function addFood(world,kind,x,z){
  if(!KINDS[kind])throw new TypeError('tipo de alimento desconhecido: '+kind);
  [x,z]=inside(world,x,z);
  world.foods.push({id:world.nextId++,kind,x,z,amount:1});
  while(world.foods.length>LIMITS.foods)world.foods.shift();
  return world.foods[world.foods.length-1];
}
function addWater(world,x,z){
  [x,z]=inside(world,x,z);
  world.waters.push({id:world.nextId++,x,z,amount:1});
  while(world.waters.length>LIMITS.waters)world.waters.shift();
  return world.waters[world.waters.length-1];
}
function addThreat(world,x,z){
  world.threats.push({id:world.nextId++,x,z,age:0,duration:1.6});
  while(world.threats.length>LIMITS.threats)world.threats.shift();
}

// Ciclo dia/noite: 0 à meia-noite, 1 ao meio-dia.
function daylight(world){
  const phase=(world.time/world.dayLength)%1;
  const sun=.5-.5*Math.cos(TAU*phase);
  return .04+.96*clamp((sun-.12)/.76);
}
function clock(world){
  const phase=(world.time/world.dayLength)%1,h=phase*24;
  return {day:Math.floor(world.time/world.dayLength)+1,hour:Math.floor(h),minute:Math.floor((h%1)*60),light:daylight(world)};
}
function shadeAt(world,x,z){
  const s=world.shade;
  return clamp((s.r-Math.hypot(x-s.x,z-s.z))/2.5+.5);
}
function lightAt(world,x,z){return daylight(world)*(1-.78*shadeAt(world,x,z));}

function contact(world,fly){
  if(fly.altitude>.3)return {food:null,water:null};
  let food=null,water=null,best=1.2,bestW=1.2;
  for(const f of world.foods){
    const d=Math.hypot(f.x-fly.x,f.z-fly.z);
    if(f.amount>.02&&d<best){best=d;food=f;}
  }
  for(const w of world.waters){
    const d=Math.hypot(w.x-fly.x,w.z-fly.z);
    if(w.amount>.02&&d<bestW){bestW=d;water=w;}
  }
  return {food,water};
}

function wallDistance(world,x,z,angle){
  const dx=Math.cos(angle),dz=Math.sin(angle);
  const b=x*dx+z*dz,c=x*x+z*z-world.radius*world.radius;
  return Math.max(0,-b+Math.sqrt(Math.max(0,b*b-c)));
}

// Converte o mundo em sinais sensoriais egocêntricos. Nenhuma posição sai daqui.
function sense(world,fly){
  const h=fly.heading,c=Math.cos(h),s=Math.sin(h);
  const at=(ahead,left)=>[fly.x+c*ahead-s*left,fly.z+s*ahead+c*left];
  const [alx,alz]=at(.8,.6),[arx,arz]=at(.8,-.6);
  const noise=()=>1+(nextRandom(world)-.5)*.03;
  const byIdentity=new Map();
  for(const f of world.foods){
    const k=KINDS[f.kind],strength=k.odor*f.amount;
    if(strength<=0)continue;
    const conc=(x,z)=>strength/(1+((x-f.x)**2+(z-f.z)**2)/64);
    const o=byIdentity.get(k.identity)||{identity:k.identity,left:0,right:0};
    o.left+=conc(alx,alz);o.right+=conc(arx,arz);
    byIdentity.set(k.identity,o);
  }
  const odors=[...byIdentity.values()].map(o=>({identity:o.identity,left:o.left*noise(),right:o.right*noise()}));
  const moist=(x,z)=>world.waters.reduce((sum,w)=>sum+w.amount/(1+((x-w.x)**2+(z-w.z)**2)/49),0);
  const [elx,elz]=at(2,2.5),[erx,erz]=at(2,-2.5),[eax,eaz]=at(3,0);
  const wall=a=>clamp(1-wallDistance(world,fly.x,fly.z,h+a)/6);
  const touching=contact(world,fly);
  const food=touching.food?KINDS[touching.food.kind]:null;
  let loomL=0,loomR=0;
  for(const t of world.threats){
    const d=Math.hypot(t.x-fly.x,t.z-fly.z);
    if(d>=12||t.age>t.duration)continue;
    const growth=t.age/t.duration;
    const intensity=clamp((1-d/12)*(.45+growth));
    const bearing=wrap(Math.atan2(t.z-fly.z,t.x-fly.x)-h);
    if(bearing>=0)loomL=Math.max(loomL,intensity);else loomR=Math.max(loomR,intensity);
  }
  return {
    odors,
    moisture:{left:moist(alx,alz),right:moist(arx,arz)},
    light:{left:lightAt(world,elx,elz),right:lightAt(world,erx,erz),ahead:lightAt(world,eax,eaz),
      here:lightAt(world,fly.x,fly.z),ambient:daylight(world)},
    walls:{left:wall(.7),front:wall(0),right:wall(-.7)},
    taste:{identity:food?food.identity:null,sugar:food?food.sugar:0,bitter:food?food.bitter:0,water:!!touching.water},
    looming:{left:loomL,right:loomR},
    body:{speed:clamp(fly.speed/11),turn:fly.turnRate||0,flying:!!fly.flying,height:clamp(fly.altitude/3)}
  };
}

// Distância que o corpo percorre num ciclo completo de passos (dois tripés).
// Vem da reprodução dos passos medidos no FlyBody; tests/arena-walking.mjs
// confere este valor com o corpo carregado.
const WALK_STRIDE=1.74;

function createFly({x=0,z=0,heading=0}={}){
  return {x,z,heading,speed:0,turnRate:0,climb:0,altitude:0,flying:false,gait:0,odometer:0,wallHits:0};
}

// Corpo: recebe só comandos motores (andar, virar, voar).
function stepBody(world,fly,motor,dt){
  const wantsFlight=!!motor.fly;
  const maxV=wantsFlight?11:4;
  const target=clamp(motor.forward)*maxV;
  fly.speed+=(target-fly.speed)*Math.min(1,dt*(wantsFlight?4:8));
  // A rotação também tem inércia. Em voo, a sacada é um giro rápido e curto.
  const turnTarget=clamp(motor.turn,-1,1)*(wantsFlight?(motor.saccade?9:2.4):4.5);
  fly.turnRate=(fly.turnRate||0)+(turnTarget-(fly.turnRate||0))*Math.min(1,dt*(wantsFlight?(motor.saccade?20:6):12));
  fly.heading=wrap(fly.heading+fly.turnRate*dt);
  const height=wantsFlight?clamp(Number.isFinite(motor.height)?motor.height:3,0,3):0;
  const before=fly.altitude;
  fly.altitude+=(height-fly.altitude)*Math.min(1,dt*(height>fly.altitude?2.5:1.6));
  if(!wantsFlight&&fly.altitude<.02)fly.altitude=0;
  fly.climb=(fly.altitude-before)/dt;
  fly.flying=wantsFlight||fly.altitude>.15;
  let nx=fly.x+Math.cos(fly.heading)*fly.speed*dt;
  let nz=fly.z+Math.sin(fly.heading)*fly.speed*dt;
  const lim=world.radius-.7,r=Math.hypot(nx,nz);
  if(r>lim){
    nx*=lim/r;nz*=lim/r;
    // Ao bater na parede, a mosca desliza ao longo dela (tigmotaxia).
    const out=Math.atan2(nz,nx),t1=out+Math.PI/2,t2=out-Math.PI/2;
    fly.heading=wrap(Math.abs(wrap(fly.heading-t1))<Math.abs(wrap(fly.heading-t2))?t1:t2);
    fly.wallHits++;
  }
  fly.odometer+=Math.hypot(nx-fly.x,nz-fly.z);
  fly.x=nx;fly.z=nz;
  // Um ciclo de passos (gait += π) cobre WALK_STRIDE. Abaixo de 0,8 a passada
  // encurta, então a cadência não cai a zero. Girar no lugar também exige passos.
  if(fly.altitude<1.2){
    const amplitude=clamp(fly.speed/.8,.3,1);
    fly.gait=(fly.gait+Math.PI*dt*(fly.speed+Math.abs(fly.turnRate)*.35)/(WALK_STRIDE*amplitude))%TAU;
  }
}

function stepWorld(world,dt){
  world.time+=dt;
  for(const t of world.threats)t.age+=dt;
  world.threats=world.threats.filter(t=>t.age<=t.duration+.4);
  world.foods=world.foods.filter(f=>f.amount>.02);
  world.waters=world.waters.filter(w=>w.amount>.02);
  // Para a arena não ficar vazia: comida doce e água voltam a aparecer.
  if(world.respawn&&world.time-world.lastSpawn>45){
    const spot=()=>{const a=nextRandom(world)*TAU,r=Math.sqrt(nextRandom(world))*(world.radius-4);return [Math.cos(a)*r,Math.sin(a)*r];};
    if(!world.foods.some(f=>KINDS[f.kind].bitter===0)){addFood(world,nextRandom(world)<.6?'banana':'levedura',...spot());world.lastSpawn=world.time;}
    if(!world.waters.length){addWater(world,...spot());world.lastSpawn=world.time;}
  }
}

// Reconstrói um mundo salvo (por exemplo, do localStorage) validando cada campo.
function loadWorld(data){
  if(data?.version!==1)throw new TypeError('mundo inválido');
  const num=(v,name)=>{if(!Number.isFinite(v))throw new TypeError('mundo inválido: '+name);return v;};
  const world=createWorld({radius:num(data.radius,'radius'),dayLength:num(data.dayLength,'dayLength'),layout:false,respawn:data.respawn!==false});
  world.time=Math.max(0,num(data.time,'time'));
  world.rngState=num(data.rngState,'rngState')|0;
  world.lastSpawn=num(data.lastSpawn,'lastSpawn');
  if(data.shade)world.shade={x:num(data.shade.x,'shade'),z:num(data.shade.z,'shade'),r:Math.max(1,num(data.shade.r,'shade'))};
  for(const f of (Array.isArray(data.foods)?data.foods:[]).slice(-LIMITS.foods)){
    if(!KINDS[f?.kind])continue;
    const item=addFood(world,f.kind,num(f.x,'food'),num(f.z,'food'));
    item.id=num(f.id,'food')|0;item.amount=clamp(f.amount);
  }
  for(const w of (Array.isArray(data.waters)?data.waters:[]).slice(-LIMITS.waters)){
    const item=addWater(world,num(w?.x,'water'),num(w?.z,'water'));
    item.id=num(w.id,'water')|0;item.amount=clamp(w.amount);
  }
  for(const t of (Array.isArray(data.threats)?data.threats:[]).slice(-LIMITS.threats)){
    const duration=num(t.duration,'threat'),age=num(t.age,'threat');
    if(duration<=0||age<0||age>duration+.4)continue;
    world.threats.push({id:num(t.id,'threat')|0,x:num(t.x,'threat'),z:num(t.z,'threat'),age,duration});
  }
  const ids=[...world.foods,...world.waters,...world.threats].map(x=>x.id);
  world.nextId=Math.max(1,num(data.nextId,'nextId')|0,...ids.map(i=>i+1));
  return world;
}
function loadFly(data,world){
  const fly=createFly();
  for(const k of Object.keys(fly)){
    if(k==='flying')continue;
    if((k==='turnRate'||k==='climb')&&data?.[k]===undefined)continue;
    if(!Number.isFinite(data?.[k]))throw new TypeError('mosca inválida: '+k);
    fly[k]=data[k];
  }
  const r=Math.hypot(fly.x,fly.z),lim=world.radius-.7;
  if(r>lim){fly.x*=lim/r;fly.z*=lim/r;}
  fly.altitude=clamp(fly.altitude,0,3);fly.speed=clamp(fly.speed,0,11);fly.flying=fly.altitude>.15;
  return fly;
}

class Arena{
  constructor({mind,world,fly,seed=1}={}){
    if(!mind||typeof mind.step!=='function'||typeof mind.ingest!=='function')throw new TypeError('arena requer uma mente');
    this.mind=mind;
    this.world=world||createWorld({seed});
    this.fly=fly||createFly();
    this.lastFrame=null;this.lastOutput=null;
  }
  step(dt=1/30){
    if(!(dt>0&&dt<=.25))throw new RangeError('dt');
    const frame=sense(this.world,this.fly);
    const out=this.mind.step(frame,dt);
    const touching=contact(this.world,this.fly);
    const intake={energy:0,water:0};
    if(out.act?.eat&&touching.food){
      const bite=Math.min(touching.food.amount,.03*dt);
      touching.food.amount-=bite;
      intake.energy=bite*6*KINDS[touching.food.kind].sugar;
    }
    if(out.act?.drink&&touching.water){
      const sip=Math.min(touching.water.amount,.025*dt);
      touching.water.amount-=sip;
      intake.water=sip*8;
    }
    this.mind.ingest(intake);
    stepBody(this.world,this.fly,out.motor,dt);
    stepWorld(this.world,dt);
    this.lastFrame=frame;this.lastOutput=out;
    return out;
  }
}

const api=Object.freeze({KINDS,LIMITS,WALK_STRIDE,createWorld,createFly,addFood,addWater,addThreat,
  daylight,clock,lightAt,shadeAt,sense,contact,stepBody,stepWorld,loadWorld,loadFly,Arena});
if(typeof module==='object'&&module.exports)module.exports=api;
if(root)root.DevilPetArena=api;
})(typeof window!=='undefined'?window:typeof globalThis!=='undefined'?globalThis:this);
