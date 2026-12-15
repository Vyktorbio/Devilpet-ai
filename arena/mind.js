/* DevilPet Arena — a mente da mosca: vontades, escolha e aprendizado.
 *
 * Cada vontade é um estado interno que cresce ou diminui com o tempo e com o
 * que acontece (fome, sede, sono, medo, curiosidade, vontade de se limpar).
 * As vontades competem; a mais forte assume o corpo, com um pouco de inércia
 * para a mosca não ficar trocando de ideia a cada instante. Isso segue a ideia
 * clássica de "seleção de ação por motivação" da etologia, não um conectoma.
 *
 * Cada comportamento só usa sinais sensoriais:
 *  - comida: quimiotaxia (compara o cheiro entre as antenas e no tempo);
 *  - água: higrotaxia (umidade);
 *  - descanso: procura o lado mais escuro, para e dorme;
 *  - fuga: vira para longe da sombra que cresce e decola;
 *  - exploração: anda em retas, faz giros bruscos e pausas, segue paredes.
 * Ao provar um alimento, ela associa o cheiro ao gosto: doce reforça, amargo
 * pune. Essa memória enfraquece com o tempo, mais devagar durante o sono.
 */
(function(root){
'use strict';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,Number.isFinite(v)?v:0));

const MODES=Object.freeze({
  explorar:Object.freeze({label:'Explorar',icon:'🧭'}),
  comer:Object.freeze({label:'Procurar comida',icon:'🍌'}),
  beber:Object.freeze({label:'Procurar água',icon:'💧'}),
  dormir:Object.freeze({label:'Descansar',icon:'💤'}),
  limpar:Object.freeze({label:'Limpar-se',icon:'🧼'}),
  fugir:Object.freeze({label:'Fugir',icon:'⚡'})
});
const INNATE_ODOR=.55;   // atração inata por cheiro de fruta/fermentação
const NUMBERS=['energy','water','sleep','fear','boredom','groom','time','modeTime','stillTime',
  'seekTime','prevOdor','prevMoist','walkTimer','walkBias','escapeTimer','escapeDir','disgustTimer'];
// Campos novos: memórias antigas sem eles recebem estes valores.
const EXTRA={flightTimer:0,flightHeight:0,saccadeTimer:0,saccadeDir:0,flightCooldown:0,
  selfX:0,selfZ:0,selfHeading:0,foodX:0,foodZ:0,foodMemory:0,groomTime:0};
const FLIGHT_GOALS=['passeio','busca','fuga'];
const SPEED_SCALE=11;   // a velocidade chega normalizada; a integração usa a escala do corpo

class FlyMind{
  constructor({seed=7}={}){
    this.rngState=(seed>>>0)||7;
    this.energy=.75;this.water=.8;this.sleep=.2;this.fear=0;this.boredom=.4;this.groom=.1;
    this.valence={};
    this.mode='explorar';this.asleep=false;this.walkPhase='run';
    this.time=0;this.modeTime=0;this.stillTime=0;this.seekTime=0;
    this.prevOdor=0;this.prevMoist=0;
    this.walkTimer=0;this.walkBias=0;
    this.escapeTimer=0;this.escapeDir=1;this.disgustTimer=0;
    this.tasting=null;this.wasEating=false;this.wasDrinking=false;
    Object.assign(this,EXTRA);this.flightGoal=null;
    this.thoughts=[];
    this.stats={meals:0,drinks:0,escapes:0,sleeps:0,learned:0,flights:0,returns:0};
  }
  random(){
    let s=this.rngState|0;s^=s<<13;s^=s>>>17;s^=s<<5;this.rngState=s|0;
    return (s>>>0)/4294967296;
  }
  think(text){
    this.thoughts.push({t:Math.round(this.time*10)/10,text});
    if(this.thoughts.length>12)this.thoughts.shift();
  }

  drives(frame){
    const night=clamp((.35-frame.light.ambient)/.3);
    // Moscas são crepusculares: há uma sesta quando a luz é máxima.
    const noon=clamp((frame.light.ambient-.85)/.15);
    return {
      fome:clamp(1-this.energy),
      sede:clamp(1-this.water),
      sono:clamp(this.sleep*.75+night*.5+noon*.18),
      medo:clamp(this.fear),
      curiosidade:clamp(this.boredom),
      limpeza:clamp(this.groom)
    };
  }
  utilities(d){
    return {
      fugir:d.medo>.25?1+d.medo:0,
      comer:Math.pow(d.fome,1.4)*1.6,
      beber:Math.pow(d.sede,1.4)*1.6,
      dormir:d.sono,
      limpar:d.limpeza>.5?d.limpeza*.9:d.limpeza*.3,
      explorar:.22+d.curiosidade*.45
    };
  }

  // Atualiza o corpo interno: gasto de energia, perda de água, pressão de sono…
  metabolism(frame,dt){
    const activity=clamp(frame.body.speed*SPEED_SCALE/4);
    const flying=frame.body.flying;
    const rest=this.asleep?.5:1;
    this.energy=clamp(this.energy-dt*(.0018+.003*activity+(flying?.008:0))*rest);
    this.water=clamp(this.water-dt*(.0022+.0015*frame.light.here+(flying?.005:0))*(this.asleep?.6:1));
    this.sleep=clamp(this.asleep?this.sleep-dt*.012:this.sleep+dt*(.0018+.0012*activity));
    const loom=Math.max(frame.looming.left,frame.looming.right)*(this.asleep?.45:1);
    this.fear=clamp(Math.max(this.fear*Math.exp(-dt/2.5),loom*1.4));
    if(this.mode==='explorar'&&activity>.3)this.boredom=clamp(this.boredom-dt*.03*activity);
    else{
      // Inquietação ao amanhecer e ao entardecer (picos de atividade).
      const dusk=frame.light.ambient>.2&&frame.light.ambient<.7?.006:0;
      this.boredom=clamp(this.boredom+dt*(this.asleep?.001:.006+dusk));
    }
    this.integratePath(frame,dt);
    this.flightCooldown=Math.max(0,this.flightCooldown-dt);
    this.foodMemory=Math.max(0,this.foodMemory-dt);
    this.groom=clamp(this.groom+dt*(.003+(this.wasEating?.02:0))-(this.mode==='limpar'?dt*.12:0));
    const tau=this.asleep?4000:900;
    for(const k of Object.keys(this.valence)){
      this.valence[k]*=Math.exp(-dt/tau);
      if(Math.abs(this.valence[k])<.005)delete this.valence[k];
    }
  }

  choose(frame,dt){
    const d=this.drives(frame),u=this.utilities(d);
    if(this.asleep){
      const urgent=Math.max(u.comer,u.beber);
      if(d.medo>.5){this.asleep=false;this.think('Acordei assustada!');}
      else if(urgent>d.sono+.35){this.asleep=false;this.think(u.comer>=u.beber?'Acordei com fome.':'Acordei com sede.');}
      else if(d.sono<.12){this.asleep=false;this.think('Acordei descansada.');}
      else return;
    }
    u[this.mode]+=.12;
    // Momento consumatório: quem começou a comer/beber continua até saciar.
    if(this.wasEating&&this.energy<.95)u.comer+=.7;
    if(this.wasDrinking&&this.water<.95)u.beber+=.7;
    for(const k in u)u[k]+=this.random()*.04;
    let best=this.mode;
    for(const k in u)if(u[k]>u[best])best=k;
    const locked=this.modeTime<2&&best!=='fugir'&&this.mode!=='fugir';
    if(best!==this.mode&&!locked)this.enter(best,frame,d);
  }
  enter(mode,frame,d){
    this.mode=mode;this.modeTime=0;this.stillTime=0;this.seekTime=0;this.groomTime=0;
    // Uma nova vontade no meio do voo encurta o voo (pousa em seguida).
    if(this.flightGoal&&this.flightGoal!=='fuga'&&mode!=='fugir'&&!(mode==='comer'||mode==='beber'))this.flightTimer=Math.min(this.flightTimer,.5);
    this.prevOdor=0;this.prevMoist=0;this.walkPhase='run';this.walkTimer=0;
    if(mode==='fugir'){
      this.escapeDir=frame.looming.left>=frame.looming.right?-1:1;
      this.escapeTimer=1.4+this.random();this.stats.escapes++;
      this.think('Uma sombra! Fugindo!');
    }else if(mode==='comer'){
      const smell=this.strongestOdor(frame);
      this.think('Estou com fome.'+(smell?` Sinto cheiro de ${smell}.`:' Vou procurar comida.'));
    }else if(mode==='beber')this.think('Estou com sede.');
    else if(mode==='dormir')this.think(frame.light.ambient<.3?'Escureceu, hora de descansar.':'Estou cansada.');
    else if(mode==='limpar')this.think('Preciso limpar as patas e as asas.');
    else this.think(d.curiosidade>.5?'Que tédio… vou explorar.':'Vou dar uma volta pela arena.');
  }
  strongestOdor(frame){
    let best=null,max=.02;
    for(const o of frame.odors){
      const a=INNATE_ODOR+(this.valence[o.identity]||0),c=(o.left+o.right)/2*a;
      if(c>max){max=c;best=o.identity;}
    }
    return best;
  }

  // Evita bater de frente nas paredes, virando para o lado mais livre.
  wallTurn(frame){
    const w=frame.walls;
    let turn=(w.right-w.left)*1.3;
    if(w.front>.55&&Math.abs(turn)<.3)turn+=(this.walkBias>=0?1:-1)*w.front;
    return turn;
  }
  // Caminhada exploratória: retas, giros bruscos (sacadas) e pausas curtas.
  wander(frame,dt,{speed=.7,pauses=true}={}){
    this.walkTimer-=dt;
    if(this.walkTimer<=0){
      const r=this.random();
      if(pauses&&r<.15){this.walkPhase='pause';this.walkTimer=.6+this.random()*1.6;}
      else if(r<.45){this.walkPhase='saccade';this.walkTimer=.25+this.random()*.25;this.walkBias=(this.random()<.5?-1:1)*(.7+this.random()*.3);}
      else{this.walkPhase='run';this.walkTimer=1+this.random()*3;this.walkBias=(this.random()-.5)*.3;}
    }
    if(this.walkPhase==='pause')return {forward:0,turn:0};
    return {forward:this.walkPhase==='saccade'?speed*.5:speed,turn:clamp(this.walkBias+this.wallTurn(frame),-1,1)};
  }
  // Segue um gradiente comparando os dois lados e a mudança no tempo.
  // `total` pode ser negativo (cheiro aprendido como ruim); `presence` mede
  // quanto cheiro relevante existe, bom ou ruim.
  taxis(frame,dt,signal,total,prevKey,speed,presence=total){
    const rate=(total-this[prevKey])/dt;
    this[prevKey]=total;
    if(presence<.025){this.seekTime+=dt;return this.wander(frame,dt,{speed:.8,pauses:false});}
    let turn=clamp(signal*7,-1,1);
    if(rate<-.002&&this.random()<dt*3)this.walkBias=this.random()<.5?-1:1;
    if(rate<-.002)turn+=this.walkBias*.6;
    return {forward:clamp(speed-total*.35,.25,1),turn:clamp(turn+this.wallTurn(frame)*.7,-1,1)};
  }

  // Integração de caminho: a mosca soma os próprios giros e deslocamentos num
  // referencial interno. Não sabe onde está no mundo, só quanto andou desde
  // um ponto marcado. O erro cresce com a distância, como nos insetos.
  integratePath(frame,dt){
    const b=frame.body;
    this.selfHeading+=(b.turn||0)*dt*(1+(this.random()-.5)*.04);
    const v=b.speed*SPEED_SCALE*dt;
    this.selfX+=Math.cos(this.selfHeading)*v;this.selfZ+=Math.sin(this.selfHeading)*v;
  }
  markFood(){
    this.foodX=this.selfX;this.foodZ=this.selfZ;this.foodMemory=90;
  }
  // Volta ao último lugar onde comeu e circula em torno dele (busca local).
  localSearch(frame,dt){
    const dx=this.foodX-this.selfX,dz=this.foodZ-this.selfZ,dist=Math.hypot(dx,dz);
    const radius=2.5+(90-this.foodMemory)*.08;
    if(dist>radius){
      const bearing=Math.atan2(dz,dx)-this.selfHeading,turn=Math.atan2(Math.sin(bearing),Math.cos(bearing));
      if(this.walkPhase!=='return'){this.walkPhase='return';this.stats.returns++;}
      return {forward:.8,turn:clamp(turn*1.6+this.wallTurn(frame)*.6,-1,1)};
    }
    if(this.walkPhase==='return'){this.walkPhase='run';this.walkBias=(this.random()<.5?-1:1)*.45;this.walkTimer=2+this.random()*2;}
    // Perto do ponto: laços com viradas e reversões.
    this.walkTimer-=dt;
    if(this.walkTimer<=0){this.walkTimer=1+this.random()*2.5;this.walkBias=(this.random()<.5?-1:1)*(.3+this.random()*.4);}
    return {forward:.65,turn:clamp(this.walkBias+this.wallTurn(frame)*.6,-1,1)};
  }

  takeoff(goal,seconds,height,thought){
    this.flightGoal=goal;this.flightTimer=seconds;this.flightHeight=height;
    this.saccadeTimer=.3+this.random()*.5;this.saccadeDir=0;this.stats.flights++;
    if(thought)this.think(thought);
  }
  // Voo livre: retas interrompidas por sacadas (giros de ~90° em décimos de
  // segundo), afastando-se do lado em que a parede cresce na visão.
  flight(frame,dt,steer){
    this.flightTimer-=dt;
    const b=frame.body,w=frame.walls;
    if(this.flightTimer<=0){
      // Pouso: desce devagar até as patas tocarem o chão.
      if(b.height<.03){this.flightGoal=null;this.flightCooldown=4;return null;}
      return {forward:clamp(.15+b.height),turn:clamp(this.wallTurn(frame)*.5,-1,1),fly:true,height:0};
    }
    this.saccadeTimer-=dt;
    const looming=w.front>.45&&this.saccadeDir===0;
    if(this.saccadeTimer<=0||looming){
      if(this.saccadeDir!==0||looming&&this.saccadeDir!==0){this.saccadeDir=0;this.saccadeTimer=.5+this.random()*1.2;}
      else{
        this.saccadeDir=w.left+w.front*.2>w.right?-1:w.right>w.left?1:(this.random()<.5?-1:1);
        if(!looming&&Math.abs(w.left-w.right)<.05)this.saccadeDir=this.random()<.5?-1:1;
        this.saccadeTimer=.14+this.random()*.08;
      }
    }
    if(this.saccadeDir!==0)return {forward:.85,turn:this.saccadeDir,saccade:true,fly:true,height:this.flightHeight};
    const turn=steer==null?(this.random()-.5)*.2:steer;
    return {forward:.95,turn:clamp(turn+this.wallTurn(frame)*.4,-1,1),fly:true,height:this.flightHeight};
  }
  // Mede o sinal de comida (cheiro com valor aprendido) dos dois lados.
  odorSignal(frame){
    let signal=0,total=0,presence=0;
    for(const o of frame.odors){
      const a=INNATE_ODOR+(this.valence[o.identity]||0);
      const c=(o.left+o.right)/2;
      total+=a*c;presence+=Math.abs(a)*c;
      signal+=a*(o.left-o.right)/(c+.03);
    }
    return {signal,total,presence};
  }
  canFly(frame){
    return frame.light.ambient>.25&&this.flightCooldown===0&&this.energy>.12;
  }

  learn(identity,delta){
    const before=this.valence[identity]||0;
    this.valence[identity]=clamp(before+delta,-1,1);
    if(Math.abs(before)<.2&&Math.abs(this.valence[identity])>=.2)this.stats.learned++;
  }

  act(frame,dt){
    const t=frame.taste;
    const idle={motor:{forward:0,turn:0,fly:false},act:{}};
    if(this.asleep)return idle;
    this.disgustTimer=Math.max(0,this.disgustTimer-dt);
    // Provar é automático: qualquer contato com comida ensina algo.
    if(t.identity&&!frame.body.flying&&this.disgustTimer===0){
      if(t.bitter>.3){
        if(this.tasting!==t.identity){
          this.learn(t.identity,-.7*t.bitter);
          this.think(`Eca! ${t.identity} tem gosto amargo. Vou lembrar desse cheiro.`);
        }
        this.tasting=t.identity;this.disgustTimer=2.5;
        this.walkBias=this.random()<.5?-1:1;
      }else if(this.tasting!==t.identity){
        this.tasting=t.identity;
      }
    }else if(!t.identity)this.tasting=null;

    if(this.disgustTimer>0&&this.mode!=='fugir'&&!frame.body.flying)return {motor:{forward:.9,turn:this.walkBias*.8+this.wallTurn(frame),fly:false},act:{}};

    // Em voo (exceto a fuga, que tem controle próprio).
    if(this.flightGoal&&this.mode!=='fugir'){
      let steer=null;
      if(this.mode==='comer'||this.mode==='beber'){
        const food=this.mode==='comer',o=food?this.odorSignal(frame):null,m=frame.moisture;
        const presence=food?o.presence:(m.left+m.right)/2,total=food?o.total:presence;
        const signal=food?o.signal:(m.left-m.right)/(presence+.03);
        // Cheiro ou umidade fortes embaixo: pouso guiado pelo estímulo.
        const key=food?'prevOdor':'prevMoist',rising=total>=this[key];this[key]=total;
        if(total>(food?.4:.5)&&this.flightTimer>0){
          this.flightTimer=0;
          this.think(food?`Senti cheiro de ${this.strongestOdor(frame)||'comida'} aqui embaixo. Pousando.`:'Ar úmido aqui embaixo. Pousando.');
        }else if(total>.02&&this.flightTimer>0){
          // Seguindo a pluma: enquanto o sinal sobe, o voo continua; vira para o lado mais forte.
          steer=clamp(signal*3,-1,1);
          if(rising)this.flightTimer=Math.max(this.flightTimer,1.2);
          else if(this.saccadeDir===0&&this.saccadeTimer>.2)this.saccadeTimer=.2;
        }
      }
      const motor=this.flight(frame,dt,steer);
      if(motor)return {motor,act:{}};
    }

    switch(this.mode){
      case 'fugir':{
        this.escapeTimer-=dt;
        const early=this.modeTime<.35,airborne=this.fear>.35&&this.escapeTimer>0;
        if(airborne&&this.flightGoal!=='fuga'){this.flightGoal='fuga';this.stats.flights++;}
        if(!airborne&&this.flightGoal==='fuga'){this.flightGoal=null;this.flightCooldown=3;}
        return {motor:{forward:1,turn:this.escapeDir*(early?1:.15)+this.wallTurn(frame)*.5,saccade:early,fly:airborne||frame.body.height>.03,height:airborne?3:0},act:{}};
      }
      case 'comer':{
        if(t.identity&&t.sugar>0&&t.bitter<=.3&&(this.valence[t.identity]||0)>-.3){
          if(!this.wasEating){this.stats.meals++;this.think(`Achei ${t.identity}! Comendo.`);}
          this.learn(t.identity,.06*t.sugar*dt);
          this.markFood();
          return {motor:{forward:0,turn:0,fly:false},act:{eat:true}};
        }
        const {signal,total,presence}=this.odorSignal(frame);
        if(presence<.025){
          this.seekTime+=dt;
          // Comeu aqui há pouco: volta e procura em volta do ponto lembrado.
          if(this.foodMemory>0&&this.seekTime<40){
            if(this.seekTime<dt*1.5)this.think('A comida acabou… procuro em volta de onde comi.');
            this.prevOdor=total;
            return {motor:{...this.localSearch(frame,dt),fly:false},act:{}};
          }
          if(this.seekTime>6&&this.canFly(frame)&&this.random()<dt*.5){
            this.takeoff('busca',3+this.random()*4,2+this.random(),'Não sinto cheiro de comida. Vou voar para procurar.');
            return {motor:{forward:.6,turn:0,fly:true,height:this.flightHeight},act:{}};
          }
        }
        return {motor:{...this.taxis(frame,dt,signal,total,'prevOdor',total<0?.95:.85,presence),fly:false},act:{}};
      }
      case 'beber':{
        if(t.water){
          if(!this.wasDrinking){this.stats.drinks++;this.think('Água! Bebendo.');}
          return {motor:{forward:0,turn:0,fly:false},act:{drink:true}};
        }
        const m=frame.moisture,c=(m.left+m.right)/2;
        if(c<.025&&this.seekTime>6&&this.canFly(frame)&&this.random()<dt*.5){
          this.takeoff('busca',3+this.random()*4,2+this.random(),'O ar está seco. Vou voar atrás de água.');
          return {motor:{forward:.6,turn:0,fly:true,height:this.flightHeight},act:{}};
        }
        return {motor:{...this.taxis(frame,dt,(m.left-m.right)/(c+.03),c,'prevMoist',.85),fly:false},act:{}};
      }
      case 'dormir':{
        const l=frame.light,dark=l.here<=l.ambient*.5+.02||l.ambient<.12;
        this.seekTime+=dt;
        if(dark||this.seekTime>25){
          this.stillTime+=dt;
          if(this.stillTime>3){this.asleep=true;this.stats.sleeps++;this.think('Zzz… dormindo.');}
          return idle;
        }
        // Fototaxia negativa: vira para o lado mais escuro.
        const turn=clamp((l.right-l.left)/(l.ambient+.05)*4,-1,1);
        return {motor:{forward:.5,turn:clamp(turn+this.wallTurn(frame)*.6,-1,1),fly:false},act:{}};
      }
      case 'limpar':{
        // Sequência da drosófila: primeiro cabeça e olhos, depois asas e abdômen.
        this.groomTime+=dt;
        return {motor:{forward:0,turn:0,fly:false},act:{groom:this.groomTime%7<3.5?'cabeça':'asas'}};
      }
      default:{
        // Voos espontâneos: mais comuns quando está entediada e de dia.
        if(this.canFly(frame)&&this.random()<dt*(.012+.05*this.boredom)){
          this.takeoff('passeio',2.5+this.random()*4,1.4+this.random()*1.4,this.random()<.5?'Vou dar um voo.':'Que tal ver a arena do alto?');
          return {motor:{forward:.6,turn:0,fly:true,height:this.flightHeight},act:{}};
        }
        return {motor:{...this.wander(frame,dt),fly:false},act:{}};
      }
    }
  }

  step(frame,dt){
    if(!frame||!Array.isArray(frame.odors)||!frame.light||!frame.walls||!frame.taste||!frame.looming||!frame.body)
      throw new TypeError('quadro sensorial inválido');
    if(!(dt>0&&dt<=1))throw new RangeError('dt');
    this.time+=dt;this.modeTime+=dt;
    this.metabolism(frame,dt);
    this.choose(frame,dt);
    const out=this.act(frame,dt);
    this.wasEating=!!out.act.eat;this.wasDrinking=!!out.act.drink;
    return out;
  }
  ingest({energy=0,water=0}={}){
    this.energy=clamp(this.energy+Math.max(0,energy));
    this.water=clamp(this.water+Math.max(0,water));
  }
  status(frame){
    const d=frame?this.drives(frame):null;
    return {mode:this.mode,...MODES[this.mode],asleep:this.asleep,flight:this.flightGoal,drives:d,
      valence:{...this.valence},thoughts:this.thoughts.slice(),stats:{...this.stats}};
  }
  snapshot(){
    const s={version:1,rngState:this.rngState,mode:this.mode,asleep:this.asleep,valence:{...this.valence},
      thoughts:this.thoughts.slice(),stats:{...this.stats}};
    for(const k of NUMBERS)s[k]=this[k];
    for(const k of Object.keys(EXTRA))s[k]=this[k];
    s.flightGoal=this.flightGoal;
    return s;
  }
  restore(s){
    if(s?.version!==1||!MODES[s.mode]||!Number.isInteger(s.rngState))throw new TypeError('memória inválida');
    for(const k of NUMBERS)if(!Number.isFinite(s[k]))throw new TypeError('memória inválida: '+k);
    const valence={};
    for(const [k,v] of Object.entries(s.valence||{})){
      if(!Number.isFinite(v))throw new TypeError('memória inválida: '+k);
      valence[String(k).slice(0,64)]=clamp(v,-1,1);
    }
    for(const k of NUMBERS)this[k]=s[k];
    for(const [k,v] of Object.entries(EXTRA))this[k]=Number.isFinite(s[k])?s[k]:v;
    this.flightGoal=FLIGHT_GOALS.includes(s.flightGoal)?s.flightGoal:null;
    this.rngState=s.rngState;this.mode=s.mode;this.asleep=!!s.asleep;this.valence=valence;
    this.thoughts=Array.isArray(s.thoughts)?s.thoughts.slice(-12).map(x=>({t:Number(x.t)||0,text:String(x.text).slice(0,160)})):[];
    this.stats={...this.stats,...s.stats};
  }
}

const api=Object.freeze({FlyMind,MODES,INNATE_ODOR});
if(typeof module==='object'&&module.exports)module.exports=api;
if(root)root.DevilPetMind=api;
})(typeof window!=='undefined'?window:typeof globalThis!=='undefined'?globalThis:this);
