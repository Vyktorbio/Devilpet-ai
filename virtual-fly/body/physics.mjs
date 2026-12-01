// Frozen v7 motor periphery and muscle torques, ported from virtual-fly.
// Mechanics integrate at 50 microseconds; the wing controller holds for 4 steps.
const clamp = x => Math.max(0,Math.min(1,x));
export class FlyBody {
  constructor(mj,xml,cfg) {
    this.mj=mj;
    this.model=mj.MjModel.from_xml_string(xml);
    this.data=new mj.MjData(this.model);
    this.cfg=cfg;
    this.meanStroke=cfg.pattern.reduce((s,p)=>s+p[0],0)/cfg.pattern.length;
    this.reset();
  }
  reset() {
    const {mj,model,data,cfg}=this;
    mj.mj_resetData(model,data);
    data.qpos.set(cfg.qpos); data.qvel.set(cfg.qvel); data.ctrl.set(cfg.ctrl);
    mj.mj_forward(model,data);
    this.activation=cfg.units.map(u=>u.initial);
    this.held=new Float64Array(cfg.wings.length);
    this.tick=0;
    this.ground=false;
  }
  startOnGround() {
    const {data,model,mj,cfg}=this;
    this.ground=true;
    data.qvel.fill(0);
    data.qpos.set([0,0,1,1,0,0,0],0);
    for(const wing of cfg.wings){
      data.qpos[wing.q]=model.qpos_spring[wing.q];
      data.ctrl[wing.act]=data.qpos[wing.q];
    }
    // Use the model's anatomical spring reference rather than the flight pose.
    this.stance = cfg.legs.map(j => {
      const [low, high] = j.limits;
      const rest = model.qpos_spring[j.q];
      const target = Math.max(low, Math.min(high, Number.isFinite(rest) ? rest : data.qpos[j.q]));
      data.qpos[j.q] = target;
      return target;
    });
    // Preserve the original initial motor-unit activation.
    this.held.fill(0);
    // Ground mode uses passive wing posture and no flight oscillator.
    mj.mj_forward(model,data);
    // Start with the lowest tarsus at the physical floor.
    let lowest=Infinity;
    for(let i=1;i<model.nbody;i++){
      if(model.body(i).name.includes('tarsus')) lowest=Math.min(lowest,data.xpos[i*3+2]);
    }
    if(Number.isFinite(lowest)) data.qpos[2]+=.035-lowest;
    mj.mj_forward(model,data);
  }
  advance(events) {
    const {cfg,data,model,mj}=this;
    const groups=new Map();
    cfg.units.forEach((unit,i)=>{
      let value=this.activation[i]*Math.exp(-10*cfg.dt/unit.tau);
      if (events[unit.index]===1) value=1-(1-value)*(1-unit.inc);
      this.activation[i]=value;
      const key=unit.side+':'+unit.group;
      if (!groups.has(key)) groups.set(key,{off:1,sum:0,n:0});
      const group=groups.get(key);
      group.off*=1-value; group.sum+=value; group.n++;
    });
    const drive=(side,target)=>1-(groups.get(side+':'+target)?.off??1);
    const wingDrive={};
    for (const side of ['left','right']) {
      const mean=target=>{const g=groups.get(side+':'+target);return g.sum/g.n;};
      const proxy=(mean('DLM')+mean('DVM'))/2;
      wingDrive[side]={amplitude:1+.075*clamp((proxy-.35)/.65),
        steering:Object.entries(cfg.steering).reduce((s,[key,v])=>s+v*drive(side,key),0)};
    }
    const legDrive=cfg.legs.map(leg=>leg.scale*(drive(leg.side,leg.group+':'+leg.actions[0])-drive(leg.side,leg.group+':'+leg.actions[1])));
    for (let sub=0;sub<10;sub++,this.tick++) {
      const phase=(this.tick*cfg.dt*cfg.hz%1)*2*Math.PI;
      const q=data.qpos, v=data.qvel, f=data.qfrc_applied, ctrl=data.ctrl;
      f.fill(0);
      const position=phase/(2*Math.PI)*cfg.pattern.length;
      const base=Math.floor(position)%cfg.pattern.length, mix=position-Math.floor(position);
      for (const [i,w] of cfg.wings.entries()) {
        if(this.ground){
          ctrl[w.act]=model.qpos_spring[w.q];
          this.held[i]=0;
          continue;
        }
        ctrl[w.act]=q[w.q];
        if (this.tick%cfg.stride===0) {
          let target=(1-mix)*cfg.pattern[base][w.axis]+mix*cfg.pattern[(base+1)%cfg.pattern.length][w.axis];
          let steer=0;
          if (w.axis===0) {
            target=this.meanStroke+wingDrive[w.side].amplitude*(target-this.meanStroke);
            steer=wingDrive[w.side].steering*1.1*Math.sin(phase-Math.PI/2);
          }
          const power=drive(w.side,Math.sin(phase)>=0?'DLM':'DVM');
          if(this.ground){
            const rest=model.qpos_spring[w.q];
            target=rest+.08*(target-rest);
            steer*=.08;
          }
          this.held[i]=cfg.kp*(power*(target-q[w.q])+steer);
        }
        f[w.v]+=this.held[i];
      }
      const taper=(joint,torque,fraction)=>{
        const [low,high]=joint.limits;
        return torque*clamp((torque>0?high-q[joint.q]:q[joint.q]-low)/((high-low)*fraction));
      };
      cfg.legs.forEach((j,i)=>{
        let torque=legDrive[i];
        if(this.ground){
          // Local muscle tone: compliant joint feedback, not a scripted gait.
          // Bound the reflex by the original motor torque scale.
          const limit=Math.abs(j.scale);
          const span=Math.max(1e-6,j.limits[1]-j.limits[0]);
          const reflex=limit*(2*(this.stance[i]-q[j.q])/span-.015*v[j.v]);
          torque=Math.max(-limit,Math.min(limit,torque+reflex));
        }
        f[j.v]+=taper(j,torque,.1);
      });
      if(!this.ground) for (const [side,j] of Object.entries(cfg.haltere)) {
        const target=Math.PI/2*Math.sin(phase+Math.PI);
        const velocity=Math.PI/2*2*Math.PI*cfg.hz*Math.cos(phase+Math.PI);
        const torque=drive(side,'haltere')*(20*(target-q[j.q])+.02*(velocity-v[j.v]));
        f[j.v]+=taper(j,Math.min(200,Math.max(-200,torque)),.08);
      }
      if(this.ground){
        // Temporary compliant vestibular assistance: counter roll and pitch,
        // leaving translation and yaw entirely to the physical model.
        // MuJoCo free-joint angular velocity is expressed in the body frame.
        const [w,x,y,z]=q.subarray(3,7);
        const upX=2*(x*z-w*y), upY=2*(y*z+w*x);
        const mass=model.body_mass[cfg.thorax];
        const inertia=model.body_inertia;
        const ix=inertia[3*cfg.thorax], iy=inertia[3*cfg.thorax+1];
        if(Number.isFinite(mass)&&ix>0&&iy>0){
          f[3]+=ix*(900*upY*-1-60*v[3]);
          f[4]+=iy*(900*upX-60*v[4]);
        }
      }
      mj.mj_step(model,data);
    }
  }
  pose(result = new Float32Array(this.model.nbody*7)) {
    const {data,model,mj}=this;
    mj.mj_kinematics(model,data);
    const p=data.xpos,q=data.xquat;
    for(let i=0;i<model.nbody;i++){
      result.set(p.subarray(3*i,3*i+3),7*i);
      result.set(q.subarray(4*i,4*i+4),7*i+3);
    }
    return result;
  }
}
