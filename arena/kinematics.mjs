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
  const contact = {weights: LEGS.map(() => 0)};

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

  // Wing grooming: each hind tarsus sweeps over the folded wing on its side.
  const wingBodies = ['l','r'].map(side => mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, 'virtual_fly/'+side+'_wing'));
  const thoraxId = cfg.thorax, groomTargets = LEGS.map(() => new T.Vector3()), groomQ = new Map();
  const local = new T.Vector3(), frame = new T.Quaternion(), pitchQ = new T.Quaternion(), bankQ = new T.Quaternion();
  const sideAxis = new T.Vector3(0,1,0), forward = new T.Vector3(1,0,0), airAttitude = new T.Quaternion();
  // The real stroke (≈200 Hz) cannot be drawn at 60 frames per second; a slower
  // visible beat keeps the recorded wing trajectory recognisable.
  const VISIBLE_WINGBEAT_HZ = 19;


  // The recorded steps do not sweep the feet at a constant speed. Remap the gait
  // phase so that the stance tripod moves backwards uniformly; the body then
  // advances exactly as far as its supporting feet push it.
  let remap = u => u;
  const feet = LEGS.map(leg => mj.mj_name2id(model, mj.mjtObj.mjOBJ_BODY.value, 'virtual_fly/'+leg+'_tarsus5'));
  const SAMPLES = 200, half = SAMPLES/2;
  const trace = [];
  for (let i = 0; i <= SAMPLES; i++) {
    freePose({x:0, z:0, heading:0, speed:4, altitude:0, gait:Math.PI*i/SAMPLES}, 'explorar', {}, 0, 1);
    trace.push(feet.map(id => [pose[7*id], pose[7*id+2]]));
  }
  // Backward sweep of the three lowest feet, folded onto one tripod period.
  const rate = new Float64Array(half);
  for (let i = 0; i < SAMPLES; i++) {
    const order = feet.map((_, k) => k).sort((a, b) => trace[i][a][1]-trace[i][b][1]).slice(0, 3);
    rate[i % half] += Math.max(1e-4, order.reduce((sum, k) => sum + trace[i][k][0]-trace[i+1][k][0], 0)/3);
  }
  // Which feet carry the body at each sampled phase (the three lowest tarsi).
  const stance = LEGS.map(() => new Float32Array(SAMPLES));
  for (let i = 0; i < SAMPLES; i++) {
    feet.map((_, k) => k).sort((a, b) => trace[i][a][1]-trace[i][b][1]).slice(0, 3).forEach(k => { stance[k][i] = 1; });
  }
  const cumulative = new Float64Array(half+1);
  for (let i = 0; i < half; i++) cumulative[i+1] = cumulative[i] + rate[i]/2;
  const sweep = cumulative[half];
  remap = u => {
    const halfCycle = Math.floor(2*u), target = (2*u - halfCycle) * sweep;
    let lo = 0, hi = half;
    while (hi - lo > 1) { const mid = (lo+hi) >> 1; if (cumulative[mid] <= target) lo = mid; else hi = mid; }
    const f = (target - cumulative[lo]) / Math.max(1e-9, cumulative[lo+1]-cumulative[lo]);
    return (halfCycle + (lo + Math.min(1, f)) / half) / 2;
  };

  // Stance feet stay where they touched down: a small damped least-squares
  // correction of the measured leg angles pins them to the floor.
  const anchors = LEGS.map(() => null), foot = LEGS.map(() => new T.Vector3());
  const plantState = {x:NaN, y:NaN, time:NaN};
  const DELTA = 1e-3, DAMPING = .05;
  function feetNow() {
    mj.mj_kinematics(model, data);
    feet.forEach((id, k) => foot[k].set(data.xpos[3*id], data.xpos[3*id+1], data.xpos[3*id+2]));
  }
  function plant(weights, targets = anchors, iterations = 2) {
    const active = legs.filter((_, k) => weights[k] > 0);
    if (!active.length) return;
    for (let iteration = 0; iteration < iterations; iteration++) {
      feetNow();
      const base = foot.map(v => v.clone()), jac = legs.map(() => []);
      for (let j = 0; j < walking.dofs.length; j++) {
        for (const leg of active) data.qpos[leg.joints[j].q] += DELTA;
        feetNow();
        legs.forEach((leg, k) => { if (weights[k] > 0) jac[k].push(foot[k].clone().sub(base[k]).divideScalar(DELTA)); });
        for (const leg of active) data.qpos[leg.joints[j].q] -= DELTA;
      }
      legs.forEach((leg, k) => {
        if (!(weights[k] > 0)) return;
        const e = targets[k].clone().sub(base[k]).multiplyScalar(weights[k]), J = jac[k];
        // (J Jt + λ² I) y = e, then Δq = Jt y.
        const m = [[0,0,0],[0,0,0],[0,0,0]];
        for (const c of J) { const v = [c.x,c.y,c.z]; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) m[a][b] += v[a]*v[b]; }
        for (let a = 0; a < 3; a++) m[a][a] += DAMPING*DAMPING;
        const y = new T.Vector3(e.x, e.y, e.z).applyMatrix3(new T.Matrix3().set(...m.flat()).invert());
        J.forEach((c, j) => leg.joints[j].set(data.qpos[leg.joints[j].q] + c.dot(y)));
      });
    }
  }

  function freePose(fly, mode, action, time, scale, {planted = false} = {}) {
    const q = data.qpos;
    q.set(rest);
    // Solve locally first. World placement is applied once after support fitting.
    q[2] = 0;
    const airborne = clamp(fly.altitude / 1.2);
    const stride = clamp(Math.max(fly.speed, Math.abs(fly.turnRate || 0)*.35) / .8) * (1-airborne);
    for (const leg of legs) {
      const u = fly.gait / Math.PI, cycles = Math.floor(u) + remap(u - Math.floor(u)) + leg.offset;
      const phase = cycles - Math.floor(cycles);
      const grooming = mode === 'limpar' && leg.position === 'f' && action.groom !== 'asas';
      // Coming down to land the legs reach for the floor; on the way up they tuck.
      const air = (fly.climb || 0) < -.05 ? rest : cfg.qpos;
      for (const joint of leg.joints) {
        const {samples} = joint, bin = phase * samples.length, first = Math.floor(bin);
        const angle = lerp(samples[first], samples[(first+1)%samples.length], bin-first);
        let target = lerp(rest[joint.q], angle, stride);
        // Reuse the measured front-leg swing for the reach towards the head.
        if (grooming) {
          const t = .14 + .045 * Math.sin(time*11 + (leg.side==='l' ? 0 : Math.PI));
          target = samples[Math.floor(t*samples.length)];
        }
        joint.set(lerp(target, air[joint.q], airborne));
      }
    }
    const beat = ((time * VISIBLE_WINGBEAT_HZ) % 1) * cfg.pattern.length, i = Math.floor(beat);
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
    // In flight the body pitches nose-up and banks into turns.
    pitchQ.setFromAxisAngle(sideAxis, -.32 + .12*clamp(fly.speed/11));
    bankQ.setFromAxisAngle(forward, clamp((fly.turnRate || 0)*.12, -.7, .7));
    airAttitude.copy(attitude).multiply(pitchQ).multiply(bankQ);
    if (airborne < 1) {
      mj.mj_kinematics(model, data);
      height = lerp(support(normal, 1-airborne), height, airborne);
      attitude.multiply(tilt.setFromUnitVectors(normal, up));
    }
    if (airborne > 0) attitude.slerp(airAttitude, airborne);
    q[0] = fly.x / scale;
    q[1] = -fly.z / scale;
    q[2] = height + fly.altitude*1.2 / scale;
    q.set([attitude.w, attitude.x, attitude.y, attitude.z], 3);
    if (planted) {
      // A jump in position or time (new fly, restore, fast forward) releases every foot.
      const jump = !(Math.hypot(q[0]-plantState.x, q[1]-plantState.y) < .6 && time >= plantState.time && time - plantState.time < .5);
      Object.assign(plantState, {x:q[0], y:q[1], time});
      const u = fly.gait / Math.PI, phase = remap(u - Math.floor(u));
      feetNow();
      const weights = legs.map((leg, k) => {
        const table = stance[k], i = Math.floor(phase*SAMPLES);
        let w = 0;
        for (let d = -4; d <= 4; d++) w += table[(i+d+SAMPLES) % SAMPLES];
        w = clamp((w/9 - .25) / .5) * (1-airborne) * (mode === 'limpar' && leg.position === 'f' ? 0 : 1);
        if (jump || w <= 0) { anchors[k] = null; return 0; }
        // Touch-down: keep the point where the foot met the floor.
        if (!anchors[k] || anchors[k].distanceTo(foot[k]) > .7) anchors[k] = foot[k].clone();
        return w;
      });
      plant(weights);
      contact.weights = weights;
    }
    if (mode === 'limpar' && action.groom === 'asas' && airborne === 0) groomWings(time);
    return body.pose(pose);
  }
  function groomWings(time) {
    mj.mj_kinematics(model, data);
    frame.set(data.xquat[4*thoraxId+1], data.xquat[4*thoraxId+2], data.xquat[4*thoraxId+3], data.xquat[4*thoraxId]);
    const weights = LEGS.map(() => 0);
    legs.forEach((leg, k) => {
      if (leg.position !== 'h') return;
      const wing = wingBodies[leg.side === 'l' ? 0 : 1], sweep = .5 + .5*Math.sin(time*6 + (leg.side === 'l' ? 0 : 1.3));
      local.set(-.75 - 1.05*sweep, (leg.side === 'l' ? 1 : -1)*(.2 + .15*sweep), .2 - .2*sweep).applyQuaternion(frame);
      groomTargets[k].set(data.xpos[3*wing], data.xpos[3*wing+1], data.xpos[3*wing+2]).add(local);
      // Start from the previous solution so the leg glides instead of re-solving from the floor.
      const saved = groomQ.get(k);
      if (saved && time - saved.time < .3) leg.joints.forEach((j, n) => j.set(saved.q[n]));
      weights[k] = 1;
    });
    plant(weights, groomTargets, 6);
    legs.forEach((leg, k) => { if (weights[k]) groomQ.set(k, {time, q: leg.joints.map(j => data.qpos[j.q])}); });
  }

  // Distance (model units) the body covers in one full stepping cycle.
  return {freePose, parents, stride: 2*sweep, contact, remap};
}
