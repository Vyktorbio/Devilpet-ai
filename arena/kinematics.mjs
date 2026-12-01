import {FlyBody} from '../virtual-fly/body/physics.mjs';
import {createFootSupport} from './support.mjs';

const LEGS = ['lf','lm','lh','rf','rm','rh'];
const TAU = 2 * Math.PI;
const clamp = (x, lo=0, hi=1) => Math.max(lo, Math.min(hi, x));
const lerp = (a, b, t) => a + (b-a)*t;

export function createKinematics(mj, xml, cfg, walking) {
  const T = globalThis.THREE;
  const body = new FlyBody(mj, xml, cfg);
  body.startOnGround();
  const {model, data} = body;
  const rest = data.qpos.slice(), pose = new Float32Array(model.nbody*7);
  const normal = new T.Vector3(), up = new T.Vector3(0,0,1);
  const tilt = new T.Quaternion(), attitude = new T.Quaternion();
  const support = createFootSupport(model, data, LEGS);

  function hinge(name) {
    const id = mj.mj_name2id(model, mj.mjtObj.mjOBJ_JOINT.value, 'virtual_fly/'+name);
    if (id < 0) throw Error('Articulação ausente no FlyBody: '+name);
    const q = model.jnt_qposadr[id], low = model.jnt_range[2*id], high = model.jnt_range[2*id+1];
    return {q, set: target => { data.qpos[q] = clamp(target, low, high); }};
  }

  const legs = LEGS.map(leg => {
    const side = leg[0], position = leg[1], channels = walking.angles[position];
    const joints = walking.dofs.map(([parent, child, axis], i) => {
      const from = parent === 'thorax' ? 'c_thorax' : leg+'_'+parent;
      return {...hinge(from+'-'+leg+'_'+child+'-'+axis), samples: channels[i]};
    });
    return {joints, position, side, offset: (position === 'm') !== (side === 'l') ? .5 : 0};
  });
  const head = hinge('c_thorax-c_head-pitch'), rostrum = hinge('c_head-c_rostrum-pitch');
  const tip = hinge('c_rostrum-c_haustellum-pitch');
  const wings = cfg.wings.map(w => ({...w, ...hinge('c_thorax-'+w.side[0]+'_wing-'+['yaw','roll','pitch'][w.axis])}));
  const halteres = ['l','r'].map(s => hinge('c_thorax-'+s+'_haltere-pitch'));
  const parents = Array.from(model.body_parentid);

  function freePose(fly, mode, action, time, scale) {
    const q = data.qpos;
    q.set(rest);
    // Solve locally first. World placement is applied once after support fitting.
    q[2] = 0;
    const airborne = clamp(fly.altitude / 1.2);
    const stride = clamp(fly.speed / .8) * (1-airborne);
    for (const leg of legs) {
      const cycles = fly.gait / Math.PI + leg.offset;
      const phase = cycles - Math.floor(cycles);
      const grooming = mode === 'limpar' && leg.position === 'f';
      for (const joint of leg.joints) {
        const {samples} = joint, bin = phase * samples.length, first = Math.floor(bin);
        const angle = lerp(samples[first], samples[(first+1)%samples.length], bin-first);
        let target = lerp(rest[joint.q], angle, stride);
        // Reuse the measured front-leg swing for the reach towards the head.
        if (grooming) {
          const t = .14 + .045 * Math.sin(time*11 + (leg.side==='l' ? 0 : Math.PI));
          target = samples[Math.floor(t*samples.length)];
        }
        joint.set(lerp(target, cfg.qpos[joint.q], airborne));
      }
    }
    const beat = ((time * cfg.hz) % 1) * cfg.pattern.length, i = Math.floor(beat);
    for (const w of wings) {
      const sample = lerp(cfg.pattern[i][w.axis], cfg.pattern[(i+1)%cfg.pattern.length][w.axis], beat-i);
      w.set(lerp(rest[w.q], sample, airborne));
    }
    for (const h of halteres) h.set(lerp(rest[h.q], .5*Math.PI*Math.sin(TAU*beat/cfg.pattern.length+Math.PI), airborne));
    if (action.eat || action.drink) {
      head.set(.12);
      rostrum.set(-.72);
      tip.set(.32 + .09*Math.sin(time*9));
    }
    attitude.setFromAxisAngle(up, -fly.heading);
    let height = rest[2];
    if (airborne < 1) {
      mj.mj_kinematics(model, data);
      height = lerp(support(normal, 1-airborne), height, airborne);
      attitude.multiply(tilt.setFromUnitVectors(normal, up));
    }
    q[0] = fly.x / scale;
    q[1] = -fly.z / scale;
    q[2] = height + fly.altitude*1.2 / scale;
    q.set([attitude.w, attitude.x, attitude.y, attitude.z], 3);
    return body.pose(pose);
  }
  return {freePose, parents};
}
