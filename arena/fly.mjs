import {loadSurface} from '../virtual-fly/body/surface.mjs';
import {createKinematics} from './kinematics.mjs';

export const BODY_SCALE = 1.15;

async function resource(path) {
  const response = await fetch(new URL(path, import.meta.url));
  if (!response.ok) throw Error('Não foi possível carregar '+path);
  return response;
}

export async function loadArenaFly() {
  const T = globalThis.THREE;
  const [{nodes, config}, mj, xml, walking] = await Promise.all([
    loadSurface(),
    import('../virtual-fly/data/mujoco/mujoco.js').then(module => module.default()),
    resource('../virtual-fly/data/body/body.xml').then(r => r.text()),
    resource('../virtual-fly/body/walking.json').then(r => r.json())
  ]);
  const kinematics = createKinematics(mj, xml, config, walking);
  const group = new T.Group();
  group.rotation.x = -Math.PI/2;
  group.scale.setScalar(BODY_SCALE);
  // Each surface stays attached to its anatomical parent in both modes.
  const {parents} = kinematics;
  for (let i = 1; i < nodes.length; i++) {
    const parent = parents[i] ? nodes[parents[i]] : group;
    parent.add(nodes[i]);
  }

  const inverse = new T.Quaternion(), origin = new T.Vector3();
  function physical(pose) {
    for (let i = 1; i < nodes.length; i++) {
      const node = nodes[i], child = 7*i;
      node.position.fromArray(pose, child);
      node.quaternion.set(pose[child+4],pose[child+5],pose[child+6],pose[child+3]);
      if (parents[i]) {
        const p = 7*parents[i];
        inverse.set(pose[p+4],pose[p+5],pose[p+6],pose[p+3]).invert();
        node.position.sub(origin.fromArray(pose,p)).applyQuaternion(inverse);
        node.quaternion.premultiply(inverse);
      }
    }
  }
  function free(fly, mode, action, time, options = {planted:true}) {
    physical(kinematics.freePose(fly, mode, action, time, BODY_SCALE, options));
  }
  return {group, nodes, thorax:config.thorax, free, physical, stride:kinematics.stride*BODY_SCALE, contact:kinematics.contact, phase:kinematics.remap};
}
