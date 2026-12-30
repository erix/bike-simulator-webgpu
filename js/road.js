// The road surface with its lines, the gravel shoulders, posts and guard rails.
import * as THREE from 'three';
import { texture, uv, vec2, vec3, float, mix, smoothstep, fract, abs, step, normalMap } from 'three/tsl';
import { grounded } from './common.js';

function ribbon(world, scene, cols, mat) {
  const R = world.road, n = R.n, pos = new Float32Array(n * cols.length * 3), uvs = new Float32Array(n * cols.length * 2), idx = [], p = new THREE.Vector3();
  for (let i = 0; i < n; i++) cols.forEach(([off, dy, drop], c) => {
    R.at(i * 2, off, p);
    const y = drop ? Math.min(p.y - 0.05, world.height(p.x, -p.z) + 0.03) : p.y + dy, k = i * cols.length + c;
    pos.set([p.x, y, p.z], k * 3); uvs.set([off, i * 2], k * 2);
    if (i < n - 1 && c < cols.length - 1) idx.push(k, k + 1, k + cols.length + 1, k, k + cols.length + 1, k + cols.length);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
}

export function makeRoad(scene, world, tex) {
  const u = uv().x, s = uv().y, tuv = vec2(u, s).div(3.2);
  const asphalt = grounded(new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }), world);
  const base = texture(tex.asphalt, tuv).rgb, patch = texture(tex.asphalt, vec2(u, s).div(47)).g, tracks = smoothstep(0.15, 0.75, abs(abs(abs(u).sub(1.6)).sub(0.75))).oneMinus();
  const col = base.mul(patch.mul(2.2).add(0.45)).mul(tracks.mul(-0.14).add(0.95));
  // paint: solid edges, dashed centre
  const line = (at, w) => smoothstep(w, w + 0.012, abs(u.sub(at))).oneMinus();
  const paint = line(3.0, 0.055).add(line(-3.0, 0.055)).add(line(0, 0.055).mul(step(fract(s.div(9)), 0.34))).min(1);
  const worn = paint.mul(texture(tex.asphalt, tuv.mul(2.3)).r.mul(1.6).add(0.55).min(1));
  asphalt.colorNode = mix(col, vec3(0.62, 0.6, 0.55), worn);
  // polished wheel tracks catch the low sun
  asphalt.roughnessNode = mix(mix(float(0.74), float(0.55), tracks), float(0.5), worn);
  asphalt.normalNode = normalMap(texture(tex.asphaltNor, tuv), vec2(0.9));
  ribbon(world, scene, [[-3.3, -0.04], [-1.65, 0.02], [0, 0.045], [1.65, 0.02], [3.3, -0.04]], asphalt);

  const gravel = grounded(new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 1 }), world);
  gravel.colorNode = texture(tex.gravel, vec2(u, s).div(1.6)).rgb.mul(vec3(0.85, 0.8, 0.7));
  ribbon(world, scene, [[3.28, -0.045], [3.9, -0.07], [4.7, 0, true]], gravel);
  ribbon(world, scene, [[-4.7, 0, true], [-3.9, -0.07], [-3.28, -0.045]], gravel);

  // snow posts every 25 m, rail where the ground falls away
  const R = world.road, p = new THREE.Vector3(), q = new THREE.Vector3(), M = new THREE.Matrix4(), E = new THREE.Euler();
  const std = (color, roughness, metalness = 0) => grounded(new THREE.MeshStandardNodeMaterial({ color, roughness, metalness }), world);
  const place = (geo, mat, list) => {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([x, y, z, ry, sx, rx], i) => mesh.setMatrixAt(i, M.makeRotationFromEuler(E.set(rx || 0, ry, 0, 'YXZ')).scale(q.set(1, 1, sx || 1)).setPosition(x, y, z)));
    mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere(); scene.add(mesh);
  };
  const posts = [], reflectors = [], rails = [], legs = [];
  for (const side of [-1, 1]) {
    for (let at = world.info.village ? 587 : 12; at < R.length - 12; at += 25) { R.at(at, side * 4.0, p); R.at(at + 1, side * 4.0, q); const a = Math.atan2(q.x - p.x, q.z - p.z); posts.push([p.x, p.y + 0.45, p.z, a]); reflectors.push([p.x, p.y + 0.82, p.z, a]); }
    for (let at = world.info.village ? 562 : 4; at < R.length - 4; at += 4) {
      R.at(at, side * 4.3, p); R.at(at, side * 10, q);
      if (p.y - world.height(q.x, -q.z) < 2.2) continue;
      R.at(at + 4, side * 4.3, q);
      const a = Math.atan2(q.x - p.x, q.z - p.z);
      rails.push([(p.x + q.x) / 2, (p.y + q.y) / 2 + 0.62, (p.z + q.z) / 2, a, p.distanceTo(q) / 4, -Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z))]); legs.push([p.x, p.y + 0.3, p.z, a]);
    }
  }
  place(new THREE.BoxGeometry(0.1, 0.95, 0.12), std('#e8e6de', 0.6), posts);
  place(new THREE.BoxGeometry(0.11, 0.14, 0.125), std('#8c1d12', 0.3), reflectors);
  place(new THREE.BoxGeometry(0.06, 0.3, 4.05), std('#b9bec4', 0.38, 0.85), rails);
  place(new THREE.BoxGeometry(0.08, 0.75, 0.12), std('#8d9298', 0.5, 0.7), legs);
}
