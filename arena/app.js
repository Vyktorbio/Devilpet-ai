import {createScene} from './scene.mjs';
import {drawLocator} from './locator.mjs';
import {createMap} from './map.mjs';
import {loadArenaFly} from './fly.mjs';
import {startNeural} from './neural.mjs';
const A=window.DevilPetArena,{FlyMind}=window.DevilPetMind;
const DT=1/30,SAVE_KEY='devilpet-arena-v1',SPEEDS=[1,4,16];
const $=s=>document.querySelector(s);
function freshArena(){
  const seed=(Math.random()*2**31)>>>0;
  return new A.Arena({mind:new FlyMind({seed}),world:A.createWorld({seed}),fly:A.createFly()});
}
function loadArena(){
  try{
    const raw=localStorage.getItem(SAVE_KEY);
    if(!raw)return null;
    const s=JSON.parse(raw);
    if(s?.version!==1)return null;
    const mind=new FlyMind();mind.restore(s.mind);
    const world=A.loadWorld(s.world);
    return new A.Arena({mind,world,fly:A.loadFly(s.fly,world)});
  }catch(err){console.warn('Memória salva ignorada:',err);return null;}
}
function saveArena(){
  try{localStorage.setItem(SAVE_KEY,JSON.stringify({version:1,world:neural?.state?.milliseconds>0?neural.world:arena.world,fly:neural?.state?.milliseconds>0?neural.state.fly:arena.fly,mind:arena.mind.snapshot()}));}
  catch(err){/* armazenamento indisponível: a mosca vive só nesta aba */}
}
let arena=loadArena()||freshArena();
let speedIndex=0,paused=false,tool='banana',follow=true;


let canvas=$('#scene'),view,body,neural=null;
function notice(message,retry=false){
  $('#notice').hidden=!message;
  $('#notice span').textContent=message;
  $('#retry').hidden=!retry;
}
function mapView(){
  // A canvas that obtained a WebGL context cannot be switched to a 2D context.
  const replacement=canvas.cloneNode(false);canvas.replaceWith(replacement);canvas=replacement;
  view=createMap(canvas);$('#view-name').textContent=view.name;
}
try{view=createScene(canvas,arena.world);}
catch(error){mapView();}
$('#view-name').textContent=view.name;
async function loadBody(){
  $('#retry').disabled=true;notice('Carregando a anatomia FlyBody…');
  try{body=await loadArenaFly();view.attach(body);notice('');}
  catch(err){notice('A anatomia não carregou. A posição da Diabinha continua no mapa.',true);
    if(view.name!=='Vista dorsal 2D'){mapView();bindCanvas();}}
  finally{$('#retry').disabled=false;}
}
$('#retry').onclick=loadBody;
const TOOL_NAMES={banana:'banana',levedura:'levedura',amarga:'fruta amarga',agua:'água',sombra:'uma sombra'};
function chooseTool(name){
  tool=name;
  document.querySelectorAll('[data-tool]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tool===name)));
  $('#hint').textContent='Toque no chão para colocar '+TOOL_NAMES[name]+'.';
}
function place(cx,cy){
  const hit=view.point(cx,cy),world=neural?.world??arena.world;
  if(!hit||Math.hypot(...hit)>world.radius-1.5)return;
  if(tool==='sombra')A.addThreat(world,...hit);
  else if(tool==='agua')A.addWater(world,...hit);
  else A.addFood(world,tool,...hit);
  if(!neural)saveArena();
}
function bindCanvas(){
  const pointers=new Map();
  let moved=false,pinch=0;
  canvas.addEventListener('pointerdown',e=>{
    canvas.setPointerCapture(e.pointerId);
    if(!pointers.size)moved=false;
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,travel:0});
    if(pointers.size>1)moved=true;
  });
  canvas.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId);if(!p)return;
    const dx=e.clientX-p.x,dy=e.clientY-p.y;p.travel+=Math.abs(dx)+Math.abs(dy);p.x=e.clientX;p.y=e.clientY;
    if(p.travel>6)moved=true;
    if(pointers.size===2){
      const [a,b]=[...pointers.values()],d=Math.hypot(a.x-b.x,a.y-b.y);
      if(pinch&&d)view.zoom(pinch/d,follow);pinch=d;
    }else if(moved)view.drag(dx,dy,follow);
  });
  canvas.addEventListener('pointerup',e=>{
    if(!pointers.has(e.pointerId))return;
    pointers.delete(e.pointerId);pinch=0;if(!moved&&!pointers.size)place(e.clientX,e.clientY);
  });
  canvas.addEventListener('lostpointercapture',e=>{pointers.delete(e.pointerId);pinch=0;});
  canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);moved=true;pinch=0;});
  canvas.addEventListener('wheel',e=>{e.preventDefault();view.zoom(Math.exp(Math.sign(e.deltaY)*.12),follow);},{passive:false});
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();mapView();if(body)view.attach(body);bindCanvas();
  },{once:true});
}
bindCanvas();
function setPaused(value){
  paused=value;
  for(const b of document.querySelectorAll('[data-eye]'))b.disabled=paused||neural?.state?.status!=='Rede ativa';
  $('#pause').setAttribute('aria-pressed',String(paused));$('#pause').textContent=paused?'Retomar':'Pausar';
}
$('#pause').onclick=()=>setPaused(!paused);
$('#follow').onclick=()=>{follow=!follow;$('#follow').setAttribute('aria-pressed',String(follow));};
$('#closer').onclick=()=>view.zoom(.8,follow);$('#farther').onclick=()=>view.zoom(1.25,follow);
$('#speed').onclick=()=>{speedIndex=(speedIndex+1)%SPEEDS.length;$('#speed').textContent=SPEEDS[speedIndex]+'×';};
document.querySelectorAll('[data-tool]').forEach(b=>b.onclick=()=>chooseTool(b.dataset.tool));
document.querySelectorAll('[data-eye]').forEach(b=>b.onclick=()=>neural?.session?.eye(b.dataset.eye));
$('#reset').onclick=()=>{
  if(!confirm('Começar com uma mosca nova e apagar as memórias desta arena?'))return;
  arena=freshArena();lastThoughtCount=-1;lastThoughtTime=-1;acc=0;saveArena();updateHud();
};
function modeUI(active){
  $('#mode').value=active?'neural':'free';
  for(const b of document.querySelectorAll('[data-tool]'))b.hidden=active&&!['banana','levedura','sombra'].includes(b.dataset.tool);
  $('#training').hidden=!active;
  for(const b of document.querySelectorAll('[data-eye]')){b.hidden=!active;b.disabled=true;}
  $('#neural-info').hidden=!active;$('#behavior').hidden=active;
  $('#speed').hidden=active;$('#reset').hidden=active;
  chooseTool('banana');setPaused(false);
}
function leaveNeural(){
  if(neural?.state?.milliseconds>0){
    arena.world=neural.world;arena.fly=A.loadFly(neural.state.fly,arena.world);
    arena.lastFrame=null;arena.lastOutput=null;
  }
  neural?.session?.stop();neural=null;acc=0;modeUI(false);saveArena();updateHud();
}
let lastResult=null, baseline=null;
function lessonHud(state){
  for(const b of document.querySelectorAll('[data-condition]'))
    b.disabled=state.status!=='Rede ativa'||!!state.trainingBusy;
  const s=state.lesson;
  if(state.trainingBusy)$('#training-state').textContent='Executando o ensaio…';
  else if(s)$('#training-state').textContent='Pareamentos A: '+s.pairings.A+' · B: '+s.pairings.B+' · '+s.adjusted+' sinapses alteradas.';
  const result=state.result;
  if(!result||result===lastResult)return;
  lastResult=result;
  const report=$('#training-report');
  if(result.action==='reset'){baseline=null;report.textContent='Treino zerado. Pesos originais restaurados.';}
  if(result.action==='puff')report.textContent='Cheiro '+result.cue+' solto na arena, sem prêmio.';
  if(result.action==='reward')report.textContent='Cheiro '+result.reading.label+' pareado. Meça A e B sem prêmio para comparar.';
  if(result.action==='probe'){
    if(!s.adjusted)baseline=result.readings;
    report.replaceChildren();
    for(const [i,x] of result.readings.entries()){
      const row=document.createElement('p');
      const ref=baseline?.[i];
      const delta=ref?x.profile.reduce((a,b,j)=>a+Math.abs(b-ref.profile[j]),0):null;
      row.textContent='Cheiro '+x.label+': '+x.mbon+' eventos na saída olfativa · '+x.motor+' motores'+
        (delta===null?'':' · diferença do perfil: '+delta);
      report.append(row);
    }
    const foot=document.createElement('small');
    foot.textContent=baseline?'Comparação com a primeira medição. Uma mudança em A e B não prova aprendizado seletivo.':
      'Para ter referência inicial, zere o treino e meça antes de premiar.';
    report.append(foot);
  }
}
for(const button of document.querySelectorAll('[data-condition]')){
  button.onclick=()=>neural?.session?.condition(button.dataset.condition,$('#training-cue').value);
}
$('#mode').onchange=()=>{
  if($('#mode').value==='free'){leaveNeural();return;}
  saveArena();
  const trial={world:structuredClone(arena.world),state:null};
  neural=trial;lastResult=null;baseline=null;modeUI(true);updateHud();
  $('#training-report').textContent='';
  $('#training-state').textContent='Carregando a rede. O treino fica só nesta sessão.';
  for(const b of document.querySelectorAll('[data-condition]'))b.disabled=true;
  const fail=message=>{
    if(neural!==trial)return;
    trial.state={status:'Rede indisponível',milliseconds:0,motors:0};
    setPaused(true);lessonHud(trial.state);updateHud();
    notice(message+' Recarregue para tentar de novo ou escolha Arena livre manualmente.');
  };
  try{
    trial.session=startNeural(trial.world,arena.fly,state=>{
      if(neural!==trial)return;
      trial.state=state;lessonHud(state);
      for(const b of document.querySelectorAll('[data-eye]'))b.disabled=paused||state.status!=='Rede ativa';
      updateHud();
    },fail,arena.mind);
  }catch(err){fail(err.message);}
};
const DRIVES=[['fome','Fome'],['sede','Sede'],['sono','Sono'],['medo','Medo'],['curiosidade','Curiosidade'],['limpeza','Limpeza']];
const driveRows=DRIVES.map(([key,name])=>{
  const row=document.createElement('div');row.className='drive';
  const label=document.createElement('span');label.textContent=name;
  const bar=document.createElement('div');bar.className='bar';const fill=document.createElement('i');fill.style.background=`var(--${key})`;bar.append(fill);
  const out=document.createElement('output');
  row.append(label,bar,out);$('#drives').append(row);
  return {key,fill,out};
});
let lastThoughtCount=-1,lastThoughtTime=-1;
function updateHud(){
  if(neural){
    const packet=neural.state;
    $('#clock').textContent=(packet?.milliseconds??0).toFixed(1)+' ms';
    $('#want-icon').textContent='◉';$('#want-label').textContent=packet?.status||'Carregando a rede…';
    $('#hint').textContent=packet?.milliseconds ? 'Eventos motores no último avanço: '+packet.motors : 'A retina responde à luz e à sombra do habitat.';
    return;
  }
  const frame=arena.lastFrame||A.sense({...arena.world},arena.fly);
  const st=arena.mind.status(frame),c=A.clock(arena.world);
  const pad=n=>String(n).padStart(2,'0');
  $('#clock').textContent=`Dia ${c.day} · ${pad(c.hour)}:${pad(c.minute)} ${c.light>.35?'☀️':'🌙'}`;
  const doing=st.asleep?['💤','Dormindo']:arena.fly.flying?['🪽',st.flight==='fuga'?'Fugindo em voo':st.flight==='busca'?'Voando para procurar':'Voando']
    :arena.lastOutput?.act?.eat?['🍌','Comendo']:arena.lastOutput?.act?.drink?['💧','Bebendo']
    :st.mode==='limpar'?['🧼',arena.lastOutput?.act?.groom==='asas'?'Limpando as asas':'Limpando a cabeça']:[st.icon,st.label];
  $('#want-icon').textContent=doing[0];
  $('#want-label').textContent=doing[1];
  const last=st.thoughts[st.thoughts.length-1];
  $('#thought').textContent=last?last.text:'…';
  for(const r of driveRows){const v=st.drives[r.key];r.fill.style.width=(v*100).toFixed(0)+'%';r.out.textContent=Math.round(v*100);}
  const mem=$('#memory');mem.replaceChildren();
  const entries=Object.entries(st.valence).sort((a,b)=>b[1]-a[1]);
  if(!entries.length){const li=document.createElement('li');li.className='empty';li.textContent='Ainda não provou nada.';mem.append(li);}
  for(const [name,v] of entries){
    const li=document.createElement('li'),a=document.createElement('span'),b=document.createElement('span');
    a.textContent=name;
    b.textContent=v>.15?'😋 gosta':v<-.15?'🤢 evita':'🤔 em dúvida';
    li.append(a,b);mem.append(li);
  }
  if(st.thoughts.length!==lastThoughtCount||last?.t!==lastThoughtTime){
    lastThoughtCount=st.thoughts.length;lastThoughtTime=last?.t;
    const log=$('#log');log.replaceChildren();
    for(const th of st.thoughts.slice().reverse()){const li=document.createElement('li');li.textContent=th.text;log.append(li);}
  }
  const s=st.stats;
  $('#stats').textContent=`Refeições ${s.meals} · Goles ${s.drinks} · Sonecas ${s.sleeps} · Fugas ${s.escapes} · Voos ${s.flights||0} · Andou ${Math.round(arena.fly.odometer)} corpos`;
}


// The simulation runs at 30 Hz; the screen shows the body between two steps.
const shown={prev:null};
const unwrap=(a,b)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a));
function interpolated(fly,t){
  const p=shown.prev;
  if(!p||Math.hypot(fly.x-p.x,fly.z-p.z)>2)return fly;
  const mix=(a,b)=>a+(b-a)*t;
  return {...fly,x:mix(p.x,fly.x),z:mix(p.z,fly.z),altitude:mix(p.altitude,fly.altitude),speed:mix(p.speed,fly.speed),
    turnRate:mix(p.turnRate||0,fly.turnRate||0),heading:mix(p.heading,unwrap(p.heading,fly.heading)),
    gait:mix(p.gait,unwrap(p.gait,fly.gait)),bank:mix(p.bank||0,fly.bank||0),pitch:mix(p.pitch||0,fly.pitch||0)};
}
const locator=$('#locator canvas');
$('#locator').onclick=()=>$('#follow').click();
let prev=performance.now(),acc=0,lastHud=0,lastSave=prev,lastDraw=0,lastMap=0;
function frame(now){
  requestAnimationFrame(frame);
  const elapsed=Math.min(.25,(now-prev)/1000);prev=now;
  if(document.hidden)return;
  if(!paused){
    if(neural)neural.session?.advance();
    else{
      acc+=elapsed*SPEEDS[speedIndex];
      if(acc>=DT)shown.prev={...arena.fly};
      while(acc>=DT){arena.step(DT);acc-=DT;if(acc>=DT)shown.prev={...arena.fly};}
    }
  }
  if(view.name!=='Vista dorsal 2D'||now-lastDraw>=32){
    const w=neural?.world??arena.world;
    const f=neural?.state?.fly??interpolated(arena.fly,paused?1:acc/DT);
    if(body){
      if(neural?.state?.pose)body.physical(neural.state.pose);
      else if(!neural)body.free(f,arena.mind.mode,arena.lastOutput?.act??{},w.time-(paused?0:DT-acc));
    }
    view.draw({world:w,fly:f,follow});lastDraw=now;
    if(now-lastMap>120){drawLocator(locator,w,f);lastMap=now;}
  }
  if(!neural&&now-lastHud>220){updateHud();lastHud=now;}
  if(now-lastSave>5000){saveArena();lastSave=now;}
}
addEventListener('pagehide',saveArena);
document.addEventListener('visibilitychange',()=>{prev=performance.now();if(document.hidden)saveArena();});
chooseTool('banana');updateHud();loadBody();$('#mode').onchange();requestAnimationFrame(frame);
window.devilpetArena=()=>arena;
