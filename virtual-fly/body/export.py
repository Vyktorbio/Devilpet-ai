"""Build a portable FlyBody v7 and display meshes from its compiled anatomy.

Run from the pinned virtual-fly checkout. Only the displayed triangles are
decimated. Native dynamics are compared against the browser in verify.mjs.
"""
import json
import sys
from pathlib import Path

import fast_simplification
import mujoco as mj
import numpy as np
from flygym.compose import ActuatorType
from virtual_fly.embodiment.body.v7 import FlyBodyV7NeuromuscularAdapter
from virtual_fly.embodiment.periphery import WholeBodyPeriphery
from virtual_fly.embodiment.body.muscle import STEERING_STROKE_EFFECT
from virtual_fly.embodiment.body.neuromuscular import LEG_TORQUE_SCALE

out, snapshot = map(Path, sys.argv[1:3])
out.mkdir(parents=True, exist_ok=True)
trim = Path("artifacts/derived/wing-pattern-neutral-trim-v1.npy")
body = FlyBodyV7NeuromuscularAdapter(tethered=False, measured_wing_pattern=trim,
    spawn_position_mm=(0, 0, 5), initial_linear_velocity_mm_s=(400,0,0))
body.reset()
m, d = body.sim.mj_model, body.sim.mj_data
periphery = WholeBodyPeriphery(snapshot/'wing.json', snapshot/'body.json')
ids = np.fromfile(snapshot/'body_ids.u64le', '<u8')
def joint(name):
    return dict(zip(('q','v'),map(int,body.joint_state_addresses(name))), limits=body.joint_range_rad(name))
units = []
for u in periphery.wing.units:
    tau, inc = periphery.wing._class_parameters(u.muscle_class)
    power = u.muscle_class == 'power'
    target = u.target_muscle[:3] if power else u.target_muscle
    units.append(dict(index=int(np.searchsorted(ids,u.body_id)), side=u.side, group=target,
        initial=0.35 if power else 0,tau=tau,inc=inc))
for u in periphery.units:
    haltere = u.subclass=='hm'
    group = 'haltere' if haltere else f'{u.leg_prefix}:{u.joint_role}:{u.action}'
    units.append(dict(index=int(np.searchsorted(ids,u.body_id)), side='left' if u.side=='L' else 'right',
        group=group,initial=.35 if haltere else 0,tau=.25 if haltere else .025,inc=.12 if haltere else .8))
assert len({u['index'] for u in units})==268
legs=[]
for leg, direction in body._protraction_sign.items():
    for role, scale in LEG_TORQUE_SCALE.items():
        yaw=role=='thorax_coxa_yaw'
        legs.append(dict(**joint(body._joint_name(leg,role)),group=leg+':'+role,
            side='left' if leg[0]=='l' else 'right',actions=['protract','retract'] if yaw else ['extend','flex'],
            scale=scale*(direction if yaw else 1)))
wings=[]
for (side,axis),i in body._wing_indices.items():
    dof=body._actuated_dofs[i]
    q,v=body._wing_state_addresses(dof)
    act=body.sim._intern_actuatorids_by_type_by_fly[ActuatorType.POSITION][body.fly.name][i]
    wings.append(dict(side=side,axis=['yaw','roll','pitch'].index(axis),q=int(q),v=int(v),act=int(act)))
def write(name,obj):
    (out/name).write_text(json.dumps(obj,separators=(',',':'),allow_nan=False))
def pose():
    mj.mj_forward(m,d)
    return np.column_stack((d.xpos,d.xquat)).tolist()
cfg=dict(legs=legs,wings=wings,units=units,haltere={s:joint(f'c_thorax-{s[0]}_haltere-pitch') for s in ('left','right')},
    dt=body.timestep,hz=body.wingbeat_hz,kp=body.virtual_power_kp,steering=STEERING_STROKE_EFFECT,pattern=np.load(trim).tolist(),
    stride=body._virtual_control_stride,qpos=d.qpos.tolist(),qvel=d.qvel.tolist(),ctrl=d.ctrl.tolist(),pose=pose(),
    nbody=m.nbody,njnt=m.njnt,thorax=next(i for i in range(m.nbody) if m.body(i).name.endswith('c_thorax')))
write('model.json',cfg)
geoms=[]
with (out/'surface.bin').open('wb') as f:
    for i in range(m.ngeom):
        if m.geom_type[i]!=mj.mjtGeom.mjGEOM_MESH: continue
        k=m.geom_dataid[i]
        a,b=m.mesh_vertadr[k],m.mesh_faceadr[k]
        verts=m.mesh_vert[a:a+m.mesh_vertnum[k]].astype('f8')
        faces=m.mesh_face[b:b+m.mesh_facenum[k]].copy()
        # MuJoCo can split every triangle at its OBJ normals. Weld coincident
        # corners first so the surface decimator preserves connected anatomy.
        verts, inverse=np.unique(verts,axis=0,return_inverse=True)
        faces=inverse[faces].astype(np.int32)
        limit=max(220,min(5200,int(len(faces)*.24)))
        if len(faces)>limit: verts,faces=fast_simplification.simplify(verts,faces,target_count=limit)
        rotation=np.empty(9); mj.mju_quat2Mat(rotation,m.geom_quat[i])
        verts=verts@rotation.reshape(3,3).T+m.geom_pos[i]
        rgba=m.geom_rgba[i] if m.geom_matid[i]<0 else m.mat_rgba[m.geom_matid[i]]
        geoms.append(dict(body=int(m.geom_bodyid[i]),name=m.geom(i).name,rgba=rgba.tolist(),
            offset=f.tell(),vertices=len(verts),faces=len(faces)))
        f.write(verts.astype('<f4').tobytes()); f.write(faces.astype('<u4').tobytes())
write('surface.json',geoms)
# Build a portable MJCF with explicit inertials. Visual mesh geometry is drawn
# separately. Each mesh keeps its convex collision hull and native local pose.
import xml.etree.ElementTree as ET
root=ET.fromstring(body.world.mjcf_root.copy().to_xml())
for b in root.iter('body'):
    name=b.get('name')
    if not name: continue
    try: idx=m.body(name).id
    except KeyError: continue
    if m.body_mass[idx]<=0: continue
    el=b.find('inertial')
    if el is None: el=ET.Element('inertial'); b.insert(0,el)
    el.attrib.clear()
    for key,arr in [('pos',m.body_ipos[idx]),('quat',m.body_iquat[idx]),('diaginertia',m.body_inertia[idx])]:
        el.set(key,' '.join(map(str,arr)))
    el.set('mass',str(m.body_mass[idx]))
from scipy.spatial import ConvexHull
physics_meshes = {}
for b in root.iter():
    for el in list(b):
        if el.tag=='geom' and 'mesh' in el.attrib:
            i=m.geom(el.get('name')).id
            key=el.get('mesh')
            k=m.geom_dataid[i]
            if key not in physics_meshes:
                start=m.mesh_vertadr[k]
                points=m.mesh_vert[start:start+m.mesh_vertnum[k]]
                hull=ConvexHull(points)
                physics_meshes[key]=' '.join(map(str,points[hull.vertices].ravel().astype(float)))
            el.set('pos',' '.join(map(str,m.geom_pos[i])))
            el.set('quat',' '.join(map(str,m.geom_quat[i])))
            el.attrib.pop('material',None)
        elif el.tag in ('mesh','texture','material'): b.remove(el)
        elif 'material' in el.attrib: el.attrib.pop('material')
asset=root.find('asset')
for key,vertices in physics_meshes.items():
    ET.SubElement(asset,'mesh',name=key,vertex=vertices)
root.find('option').set('timestep',str(body.timestep))
root.find('compiler').set('inertiafromgeom','false')
xml=ET.tostring(root,encoding='unicode')
compact=mj.MjModel.from_xml_string(xml)
assert (m.nbody,m.nq,m.nv,m.nu)==(compact.nbody,compact.nq,compact.nv,compact.nu)
assert all(m.body(i).name==compact.body(i).name for i in range(m.nbody))
(out/'body.xml').write_text(xml)
# Fixed test trajectory with separately identified, time-varying motor inputs.
refs=[]
for step in range(32):
    spike={key:(j+step)%7==0 for j,key in enumerate(periphery.body_ids)}
    state=periphery.step(spike,dt_s=10*body.timestep)
    body.step_muscles(state,physics_steps=10)
    refs.append(d.qpos.tolist())
write('reference.json',refs)
print('FlyBody',m.nbody,m.njnt,len(geoms),flush=True)
