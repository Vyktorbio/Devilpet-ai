// DevilPet Arena — corpo articulado FlyBody animado pelas vontades da mosca.
//
// O modelo anatômico (68 segmentos, 103 juntas, Vaxenburg et al.) é o mesmo
// da Virtual Fly. Aqui o MuJoCo só calcula a cinemática: este módulo decide o
// ângulo de cada junta a partir do que a mente está fazendo.
//  - Pernas: marcha em tripé; os pés seguem alvos e a cinemática inversa
//    (mínimos quadrados amortecidos) acha os ângulos de coxa, fêmur e tíbia.
//  - Asas: padrão real de batimento do FlyBody (3 eixos por asa), em câmera
//    lenta para ser visível; dobradas sobre o abdome em repouso.
//  - Halteres em antifase no voo, cabeça acompanha as curvas, probóscide
//    estende ao comer ou beber, patas esfregam ao se limpar.
// Unidades do modelo: milímetros, z para cima, x para a frente, y à esquerda.

const LEGS=['lf','lm','lh','rf','rm','rh'];
const IK_JOINTS=['c_thorax-L_coxa-yaw','c_thorax-L_coxa-roll','c_thorax-L_coxa-pitch','L_coxa-L_trochanterfemur-pitch','L_trochanterfemur-L_tibia-pitch'];
const TRIPOD={lf:0,rm:0,lh:0,rf:.5,lm:.5,rh:.5};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);

export class FlyPuppet{
  constructor(mj,xml,cfg){
    this.mj=mj;this.cfg=cfg;
    this.model=mj.MjModel.from_xml_string(xml);
    this.data=new mj.MjData(this.model);
    const m=this.model;
    const objJoint=mj.mjtObj.mjOBJ_JOINT.value??mj.mjtObj.mjOBJ_JOINT;
    const objBody=mj.mjtObj.mjOBJ_BODY.value??mj.mjtObj.mjOBJ_BODY;
    const joint=name=>{
      const j=mj.mj_name2id(m,objJoint,'virtual_fly/'+name);
      if(j<0)throw Error('junta ausente no modelo: '+name);
      return {q:m.jnt_qposadr[j],lo:m.jnt_range[2*j],hi:m.jnt_range[2*j+1]};
    };
    const body=name=>{const b=mj.mj_name2id(m,objBody,'virtual_fly/'+name);if(b<0)throw Error('segmento ausente: '+name);return b;};
    this.nbody=m.nbody;
    this.rest=Float64Array.from(m.qpos_spring);
    this.rest.set([0,0,0,1,0,0,0],0);
    this.q=Float64Array.from(this.rest);
    this.j={
      headYaw:joint('c_thorax-c_head-yaw'),headPitch:joint('c_thorax-c_head-pitch'),
      rostrum:joint('c_head-c_rostrum-pitch'),haustellum:joint('c_rostrum-c_haustellum-pitch'),
      labrumL:joint('c_haustellum-l_labrum-pitch'),labrumR:joint('c_haustellum-r_labrum-pitch'),
      abdomen:joint('c_thorax-c_abdomen1-pitch'),
      antennaL:joint('c_head-l_antenna-pitch'),antennaR:joint('c_head-r_antenna-pitch'),
      haltereL:joint('c_thorax-l_haltere-pitch'),haltereR:joint('c_thorax-r_haltere-pitch')
    };
    this.wings=cfg.wings.map(w=>({q:w.q,axis:w.axis,side:w.side}));
    this.legs=LEGS.map(name=>({
      name,front:name[1]==='f',hind:name[1]==='h',left:name[0]==='l',
      joints:IK_JOINTS.map(t=>joint(t.replaceAll('L',name))),
      foot:body(name+'_tarsus5'),offset:TRIPOD[name]
    }));
    // Pose de pé: pés na posição anatômica de repouso.
    this.kinematics(this.rest);
    for(const leg of this.legs)leg.home=this.footPos(leg);
    this.groundZ=this.legs.reduce((s,l)=>s+l.home[2],0)/this.legs.length;
    this.gait=0;this.wingPhase=0;this.flight=0;this.time=0;this.crouch=0;
    this.out=new Float32Array(this.nbody*7);
  }
  kinematics(q){this.data.qpos.set(q);this.mj.mj_kinematics(this.model,this.data);}
  footPos(leg){const p=this.data.xpos,i=leg.foot*3;return [p[i],p[i+1],p[i+2]];}

  // Alvo de cada pé no referencial do tórax.
  targets(s,dt){
    const v=s.speed||0,w=s.turnRate||0;
    const motion=clamp(Math.abs(v)/2.5+Math.abs(w)/3,0,1);
    const freq=3+6*motion,duty=.58;
    if(motion>.02)this.gait=(this.gait+dt*freq)%1;
    // No apoio o pé precisa recuar exatamente à velocidade do corpo.
    const stride=clamp(v*duty/freq,-.8,.8);
    const swingAngle=clamp(w*duty/freq,-.5,.5)*motion;
    const t=this.time;
    this.crouch=lerp(this.crouch,s.asleep?.28:0,Math.min(1,dt*2));
    return this.legs.map(leg=>{
      const [hx,hy,hz]=leg.home;
      // Marcha: apoio (pé no chão, desliza para trás) e balanço (pé sobe e volta).
      const ph=(this.gait+leg.offset)%1;
      let u,lift=0;
      if(ph<duty)u=.5-ph/duty;
      else{const k=(ph-duty)/(1-duty);u=-.5+smooth(k);lift=.32*Math.sin(Math.PI*k)*motion;}
      const a=u*swingAngle,ca=Math.cos(a),sa=Math.sin(a);
      let x=hx*ca-hy*sa+u*stride,y=hx*sa+hy*ca,z=hz+lift+this.crouch;
      if(s.groom&&!s.flying){
        const side=leg.left?1:-1;
        if(leg.front){x=.62+.06*Math.sin(t*15);y=side*(.1+.05*Math.sin(t*15+side));z=-.32+.06*Math.cos(t*15);}
        else if(leg.hind&&Math.sin(t*1.4)>0){x=-1.15+.3*Math.sin(t*9);y=side*.42;z=-.38+.12*Math.cos(t*9);}
      }
      // Voo: pernas recolhidas sob o corpo.
      const tuck=leg.front?[.5,(leg.left?1:-1)*.32,-.72]:leg.hind?[-.75,(leg.left?1:-1)*.28,-.78]:[-.05,(leg.left?1:-1)*.36,-.82];
      const f=this.flight;
      return [lerp(x,tuck[0],f),lerp(y,tuck[1],f),lerp(z,tuck[2],f)];
    });
  }

  // Cinemática inversa das seis pernas ao mesmo tempo: as pernas são cadeias
  // independentes, então perturbar a mesma junta nas seis exige uma só chamada.
  solveLegs(targets,iterations=2){
    const q=this.q,h=1e-3,lambda=.08,J=this.legs.length,K=IK_JOINTS.length;
    for(let it=0;it<iterations;it++){
      this.kinematics(q);
      const base=this.legs.map(l=>this.footPos(l));
      const jac=this.legs.map(()=>[]);
      for(let k=0;k<K;k++){
        for(const leg of this.legs)q[leg.joints[k].q]+=h;
        this.kinematics(q);
        this.legs.forEach((leg,i)=>{const p=this.footPos(leg);jac[i].push([(p[0]-base[i][0])/h,(p[1]-base[i][1])/h,(p[2]-base[i][2])/h]);});
        for(const leg of this.legs)q[leg.joints[k].q]-=h;
      }
      for(let i=0;i<J;i++){
        const e=targets[i].map((t,d)=>t-base[i][d]);
        const cols=jac[i];
        // A = J Jᵀ + λ² I  (3×3), resolve A y = e, Δq = Jᵀ y.
        const A=[[0,0,0],[0,0,0],[0,0,0]];
        for(let r=0;r<3;r++)for(let c=0;c<3;c++){let s=0;for(const col of cols)s+=col[r]*col[c];A[r][c]=s+(r===c?lambda*lambda:0);}
        const y=solve3(A,e);
        const leg=this.legs[i];
        cols.forEach((col,k)=>{
          const jt=leg.joints[k];
          const dq=col[0]*y[0]+col[1]*y[1]+col[2]*y[2];
          // Leve preferência pela postura anatômica para evitar dobras estranhas.
          const pull=.04*(this.rest[jt.q]-q[jt.q]);
          q[jt.q]=clamp(q[jt.q]+clamp(dq,-.35,.35)+pull,jt.lo,jt.hi);
        });
      }
    }
  }

  set(j,v){this.q[j.q]=clamp(v,j.lo,j.hi);}

  // state: speed (mm/s, para a frente), turnRate (rad/s), flying, eating,
  // groom, asleep, alert (0..1).
  update(state,dt){
    dt=clamp(dt,0,.1);
    this.time+=dt;
    const t=this.time;
    this.flight=lerp(this.flight,state.flying?1:0,Math.min(1,dt*(state.flying?7:3)));
    this.solveLegs(this.targets(state,dt));
    // Asas: padrão real em câmera lenta (o batimento real é ~218 Hz).
    const f=this.flight;
    this.wingPhase=(this.wingPhase+dt*(18*f+.001))%1;
    const P=this.cfg.pattern,n=P.length,pos=this.wingPhase*n,i0=Math.floor(pos)%n,mix=pos-Math.floor(pos);
    for(const w of this.wings){
      const beat=lerp(P[i0][w.axis],P[(i0+1)%n][w.axis],mix);
      let folded=this.rest[w.q];
      if(state.groom&&!state.flying&&Math.sin(t*1.4)>0)folded=lerp(folded,beat*.15+(w.axis===0?.9:0),.5);
      this.q[w.q]=lerp(folded,beat,f);
    }
    const halt=Math.PI/2*Math.sin(2*Math.PI*this.wingPhase+Math.PI)*f;
    this.set(this.j.haltereL,halt);this.set(this.j.haltereR,halt);
    // Cabeça acompanha a curva; abaixa para comer.
    const feeding=state.eating?1:0;
    this.set(this.j.headYaw,lerp(this.q[this.j.headYaw.q],clamp((state.turnRate||0)*.18,-.4,.4),Math.min(1,dt*6)));
    this.set(this.j.headPitch,lerp(this.q[this.j.headPitch.q],feeding*.25-(state.asleep?-.15:0),Math.min(1,dt*4)));
    const pump=feeding*(.5+.5*Math.sin(t*9));
    this.set(this.j.rostrum,lerp(this.q[this.j.rostrum.q],-1.05*feeding,Math.min(1,dt*6)));
    this.set(this.j.haustellum,lerp(this.q[this.j.haustellum.q],.25*feeding+.15*pump,Math.min(1,dt*8)));
    this.set(this.j.labrumL,.7*pump);this.set(this.j.labrumR,.7*pump);
    // Antenas e abdome: pequenos movimentos de vida.
    const ant=state.asleep?-.15:.12*Math.sin(t*3.1)+.08*(state.alert||0);
    this.set(this.j.antennaL,ant);this.set(this.j.antennaR,.12*Math.sin(t*3.1+1)+(state.asleep?-.15:0));
    this.set(this.j.abdomen,-.04+.05*Math.sin(t*(state.asleep?1.4:2.2))+.08*f);
    this.kinematics(this.q);
    return this.pose();
  }
  pose(){
    const p=this.data.xpos,q=this.data.xquat,out=this.out;
    for(let i=0;i<this.nbody;i++){
      out[7*i]=p[3*i];out[7*i+1]=p[3*i+1];out[7*i+2]=p[3*i+2];
      out[7*i+3]=q[4*i];out[7*i+4]=q[4*i+1];out[7*i+5]=q[4*i+2];out[7*i+6]=q[4*i+3];
    }
    return out;
  }
  footError(targets){
    this.kinematics(this.q);
    return Math.max(...this.legs.map((l,i)=>{const p=this.footPos(l);return Math.hypot(p[0]-targets[i][0],p[1]-targets[i][1],p[2]-targets[i][2]);}));
  }
}

function solve3(A,b){
  const [[a,bb,c],[d,e,f],[g,h,i]]=A;
  const det=a*(e*i-f*h)-bb*(d*i-f*g)+c*(d*h-e*g);
  if(Math.abs(det)<1e-12)return [0,0,0];
  const inv=[[e*i-f*h,c*h-bb*i,bb*f-c*e],[f*g-d*i,a*i-c*g,c*d-a*f],[d*h-e*g,bb*g-a*h,a*e-bb*d]];
  return inv.map(r=>(r[0]*b[0]+r[1]*b[1]+r[2]*b[2])/det);
}

// Carrega tudo o que o navegador precisa e monta as malhas na cena.
export async function loadFlyBody(THREE,base){
  const get=async(name,kind='json')=>{
    const r=await fetch(new URL(name,base));
    if(!r.ok)throw Error('Falha ao carregar '+name+' (HTTP '+r.status+')');
    return kind==='json'?r.json():kind==='text'?r.text():r.arrayBuffer();
  };
  const [{default:loadMuJoCo},xml,cfg,parts,buf]=await Promise.all([
    import(new URL('mujoco/mujoco.js',base).href),get('body/body.xml','text'),get('body/model.json'),
    get('body/surface.json'),get('body/surface.bin','bin')
  ]);
  const mj=await loadMuJoCo();
  const puppet=new FlyPuppet(mj,xml,cfg);
  const root=new THREE.Group(),inner=new THREE.Group();
  inner.rotation.x=-Math.PI/2; // z do MuJoCo para y do Three
  root.add(inner);
  const nodes=Array.from({length:puppet.nbody},()=>new THREE.Group());
  nodes.forEach(n=>inner.add(n));
  for(const p of parts){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(buf,p.offset,p.vertices*3),3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf,p.offset+p.vertices*12,p.faces*3),1));
    g.computeVertexNormals();
    const [r,gg,b,a]=p.rgba;
    const mesh=new THREE.Mesh(g,new THREE.MeshPhongMaterial({color:new THREE.Color(r,gg,b),transparent:a<.99,opacity:a,
      depthWrite:a>=.99,side:THREE.DoubleSide,shininess:18,specular:0x2a2218}));
    mesh.castShadow=a>=.99;
    nodes[p.body].add(mesh);
  }
  function apply(pose){
    nodes.forEach((n,i)=>{n.position.set(pose[7*i],pose[7*i+1],pose[7*i+2]);n.quaternion.set(pose[7*i+4],pose[7*i+5],pose[7*i+6],pose[7*i+3]);});
  }
  apply(puppet.pose());
  return {puppet,root,inner,apply};
}
