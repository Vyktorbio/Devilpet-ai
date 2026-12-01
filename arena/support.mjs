// Find the supporting plane under the thorax using the tarsal collision hulls
// of the compiled FlyBody. All coordinates here are in the model's Z-up frame.
export function createFootSupport(model, data, legs) {
  const T = globalThis.THREE;
  const footMeshes = legs.map(leg => {
    const meshes = [];
    for (let segment = 1; segment <= 5; segment++) {
      const id = model.body('virtual_fly/' + leg + '_tarsus' + segment).id;
      const end = model.body_geomadr[id] + model.body_geomnum[id];
      for (let geom = model.body_geomadr[id]; geom < end; geom++) {
        const mesh = model.geom_dataid[geom];
        if (mesh < 0) continue;
        const start = 3 * model.mesh_vertadr[mesh];
        meshes.push({geom, vertices: model.mesh_vert.slice(start, start + 3 * model.mesh_vertnum[mesh])});
      }
    }
    return meshes;
  });
  const points = legs.map(() => new T.Vector3());
  const edge = new T.Vector3(), cross = new T.Vector3(), up = new T.Vector3(0, 0, 1);

  function lowest(meshes, normal, out) {
    const pos = data.geom_xpos, mat = data.geom_xmat;
    let minimum = Infinity;
    for (const {geom, vertices} of meshes) {
      const m = 9 * geom, p = 3 * geom;
      // Project in mesh coordinates. Transform only the lowest vertex back.
      const nx = normal.x * mat[m] + normal.y * mat[m+3] + normal.z * mat[m+6];
      const ny = normal.x * mat[m+1] + normal.y * mat[m+4] + normal.z * mat[m+7];
      const nz = normal.x * mat[m+2] + normal.y * mat[m+5] + normal.z * mat[m+8];
      const offset = normal.x * pos[p] + normal.y * pos[p+1] + normal.z * pos[p+2];
      let best = Infinity, index = 0;
      for (let j = 0; j < vertices.length; j += 3) {
        const height = nx * vertices[j] + ny * vertices[j+1] + nz * vertices[j+2];
        if (height < best) { best = height; index = j; }
      }
      if (offset + best >= minimum) continue;
      minimum = offset + best;
      if (out) {
        const x = vertices[index], y = vertices[index+1], z = vertices[index+2];
        out.set(pos[p]+mat[m]*x+mat[m+1]*y+mat[m+2]*z,
          pos[p+1]+mat[m+3]*x+mat[m+4]*y+mat[m+5]*z,
          pos[p+2]+mat[m+6]*x+mat[m+7]*y+mat[m+8]*z);
      }
    }
    return minimum;
  }

  return function support(normal, grounded) {
    for (let i = 0; i < legs.length; i++) lowest(footMeshes[i], up, points[i]);
    normal.copy(up);
    let highest = -Infinity;
    // The highest plane under all six points is the lower hull at (0, 0).
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 5; b++) for (let c = b + 1; c < 6; c++) {
      cross.subVectors(points[b], points[a]).cross(edge.subVectors(points[c], points[a]));
      if (cross.z < 0) cross.negate();
      if (cross.z < 1e-6) continue;
      cross.normalize();
      const offset = cross.dot(points[a]), height = offset / cross.z;
      if (height <= highest || points.some(p => cross.dot(p) < offset - 1e-7)) continue;
      highest = height;
      normal.copy(cross);
    }
    // Bound body inclination during transitions between sampled postures.
    const slope = Math.hypot(normal.x, normal.y) / normal.z;
    const mix = grounded * Math.min(1, Math.tan(Math.PI/10) / (slope || 1e-9));
    normal.set(mix * normal.x / normal.z, mix * normal.y / normal.z, 1).normalize();
    let floor = Infinity;
    for (const meshes of footMeshes) floor = Math.min(floor, lowest(meshes, normal));
    return -floor;
  };
}
