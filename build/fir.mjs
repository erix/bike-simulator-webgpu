// A lighter fir from Poly Haven's fir_sapling_medium: every few needle sprigs is kept, a little larger.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname, src = root + 'assets/fir_sapling_medium/';
const g = JSON.parse(readFileSync(src + 'model.gltf')), bin = readFileSync(src + g.buffers[0].uri);
const read = i => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
  const start = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || n * T.BYTES_PER_ELEMENT, out = new T(a.count * n);
  for (let k = 0; k < a.count; k++) out.set(new T(bin.buffer.slice(start + k * stride, start + k * stride + n * T.BYTES_PER_ELEMENT)), k * n);
  return out; };
const parts = [], chunks = []; let at = 0;
const push = arr => { chunks.push(Buffer.from(arr.buffer)); const r = [at, arr.length]; at += arr.byteLength; return r; };
for (const node of g.nodes) {
  if (node.mesh === undefined) continue;
  for (const p of g.meshes[node.mesh].primitives) {
    const mat = g.materials[p.material].name;
    if (mat.includes('dead')) continue;
    const pos = read(p.attributes.POSITION), uv = read(p.attributes.TEXCOORD_0), nor = read(p.attributes.NORMAL), idx = read(p.indices);
    const n = pos.length / 3, up = Int32Array.from({ length: n }, (_, i) => i), find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
    for (let t = 0; t < idx.length; t += 3) for (const k of [1, 2]) up[find(idx[t + k])] = find(idx[t]);
    const needles = mat.includes('twigs'), keep = needles ? 10 : 1, grow = needles ? 2.5 : 1;
    const comp = new Map(); for (let i = 0; i < n; i++) { const r = find(i); (comp.get(r) || comp.set(r, []).get(r)).push(i); }
    const map = new Int32Array(n).fill(-1), P = [], U = [], N = [], I = []; let c = 0;
    for (const verts of comp.values()) {
      if (needles && (c++ * 7919) % keep) continue;
      const mid = [0, 1, 2].map(a => verts.reduce((s, i) => s + pos[i * 3 + a], 0) / verts.length);
      for (const i of verts) { map[i] = P.length / 3; for (let a = 0; a < 3; a++) { P.push(mid[a] + (pos[i * 3 + a] - mid[a]) * grow); N.push(nor[i * 3 + a]); } U.push(uv[i * 2], uv[i * 2 + 1]); }
    }
    for (let t = 0; t < idx.length; t += 3) if (map[idx[t]] >= 0) I.push(map[idx[t]], map[idx[t + 1]], map[idx[t + 2]]);
    console.log(node.name, mat, 'pieces', comp.size, 'triangles', idx.length / 3, '->', I.length / 3);
    parts.push({ tree: node.name.split('_')[3], kind: needles ? 'needles' : 'wood', position: push(new Float32Array(P)), uv: push(new Float32Array(U)), normal: push(new Float32Array(N)), index: push(new Uint32Array(I)) });
  }
}
mkdirSync(root + 'assets/fir', { recursive: true });
writeFileSync(root + 'assets/fir/fir.bin', Buffer.concat(chunks)); writeFileSync(root + 'assets/fir/fir.json', JSON.stringify(parts));
for (const f of ['twigs_diff', 'twigs_nor_gl', 'branches_diff', 'branches_nor_gl']) copyFileSync(`${src}textures/fir_sapling_medium_${f}_1k.jpg`, `${root}assets/fir/${f}.jpg`);
