const root = new URL('../data/body/', import.meta.url);

export async function bodyAsset(name, binary = false) {
  const response = await fetch(new URL(name, root));
  if (!response.ok) throw Error('Não foi possível carregar a anatomia (' + name + ').');
  return binary ? response.arrayBuffer() : response.json();
}

// Both the laboratory and arena use the very same per-body, local-space meshes.
export async function loadSurface() {
  const T = globalThis.THREE;
  const [config, parts, buffer] = await Promise.all([
    bodyAsset('model.json'), bodyAsset('surface.json'), bodyAsset('surface.bin', true)
  ]);
  const nodes = Array.from({length: config.nbody}, () => new T.Group());
  for (const p of parts) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(buffer, p.offset, p.vertices * 3), 3));
    geometry.setIndex(new T.BufferAttribute(new Uint32Array(buffer, p.offset + p.vertices * 12, p.faces * 3), 1));
    geometry.computeVertexNormals();
    const [r, g, b, a] = p.rgba;
    const material = new T.MeshPhongMaterial({color: new T.Color(r,g,b), transparent: a < .99,
      opacity: a, depthWrite: a >= .99, side: T.DoubleSide, shininess: 8, specular: 0x171310});
    const mesh = new T.Mesh(geometry, material);
    mesh.name = p.name;
    nodes[p.body].add(mesh);
  }
  return {config, nodes};
}

export function setAbsolutePose(nodes, pose) {
  nodes.forEach((node, i) => {
    const p = i * 7;
    node.position.fromArray(pose, p);
    node.quaternion.set(pose[p+4], pose[p+5], pose[p+6], pose[p+3]);
  });
}
