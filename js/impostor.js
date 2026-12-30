// Pictures of the three fir models, drawn once at start-up: colour (with the shade inside the crown) and a rounded
// normal map, so that a flat card catches the low sun on one side and falls into shade on the other.
import * as THREE from 'three';

const W = 384, H = 768, SS = 2, N = 3, CUT = 0.45;
export const ASPECT = 0.46; // width of a tree over its height, as a narrow mountain spruce

export function bakeFirs(models, pics) { // models: [{ list: [{ g, needles }], top }], pics: { needles, wood }: { d, w, h }
  const albedo = new Uint8Array(W * N * H * 4), normal = new Uint8Array(W * N * H * 4);
  models.forEach((model, cell) => {
    const rw = W * SS, rh = H * SS, depth = new Float32Array(rw * rh).fill(-1e9), col = new Uint8Array(rw * rh * 3), nor = new Float32Array(rw * rh * 3);
    // how far the branches reach at each height, to shade the inside of the crown
    const reach = new Float32Array(24), top = model.top;
    let widest = 0;
    for (const { g } of model.list) { const p = g.attributes.position.array; for (let i = 0; i < p.length; i += 3) {
      const r = Math.hypot(p[i], p[i + 2]), k = Math.max(0, Math.min(23, p[i + 1] / top * 24 | 0)); reach[k] = Math.max(reach[k], r); widest = Math.max(widest, r); } }
    const squeeze = ASPECT / 2 * top / widest;
    // three turns of the same model, a little apart in height, make a full crown out of a sapling's thin one
    for (let turn = 0; turn < 3; turn++) {
      const ca = Math.cos(turn * 2.2), sa = Math.sin(turn * 2.2), lift = turn * top * 0.019;
      for (const { g, needles } of model.list) {
        const P = g.attributes.position.array, U = g.attributes.uv.array, NN = g.attributes.normal.array, I = g.index.array, pic = needles ? pics.needles : pics.wood;
        for (let t = 0; t < I.length; t += 3) {
          const v = [0, 1, 2].map(k => { const i = I[t + k], x = P[i * 3] * ca + P[i * 3 + 2] * sa, z = P[i * 3 + 2] * ca - P[i * 3] * sa, y = P[i * 3 + 1] * 0.97 + lift;
            return { x, y, z, sx: (x * squeeze / (top * ASPECT) + 0.5) * rw, sy: y / top * rh, u: U[i * 2], v: U[i * 2 + 1],
              nx: NN[i * 3] * ca + NN[i * 3 + 2] * sa, ny: NN[i * 3 + 1], nz: NN[i * 3 + 2] * ca - NN[i * 3] * sa }; });
          const [a, b, c] = v, area = (b.sx - a.sx) * (c.sy - a.sy) - (c.sx - a.sx) * (b.sy - a.sy);
          if (!area) continue;
          const x0 = Math.max(0, Math.floor(Math.min(a.sx, b.sx, c.sx))), x1 = Math.min(rw - 1, Math.ceil(Math.max(a.sx, b.sx, c.sx)));
          const y0 = Math.max(0, Math.floor(Math.min(a.sy, b.sy, c.sy))), y1 = Math.min(rh - 1, Math.ceil(Math.max(a.sy, b.sy, c.sy)));
          for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
            const w1 = ((px + 0.5 - a.sx) * (c.sy - a.sy) - (c.sx - a.sx) * (py + 0.5 - a.sy)) / area;
            const w2 = ((b.sx - a.sx) * (py + 0.5 - a.sy) - (px + 0.5 - a.sx) * (b.sy - a.sy)) / area, w0 = 1 - w1 - w2;
            if (w0 < 0 || w1 < 0 || w2 < 0) continue;
            const z = w0 * a.z + w1 * b.z + w2 * c.z, k = py * rw + px;
            if (z <= depth[k]) continue;
            depth[k] = z;
            const x = w0 * a.x + w1 * b.x + w2 * c.x, y = w0 * a.y + w1 * b.y + w2 * c.y, u = w0 * a.u + w1 * b.u + w2 * c.u, q = w0 * a.v + w1 * b.v + w2 * c.v;
            const at = ((q - Math.floor(q)) * pic.h | 0) * pic.w * 4 + ((u - Math.floor(u)) * pic.w | 0) * 4;
            const r = Math.hypot(x, z) || 1e-3, out = Math.min(1, r / (reach[Math.max(0, Math.min(23, y / top * 24 | 0))] || r));
            const shade = needles ? (0.22 + 0.78 * out * out) * (0.7 + 0.3 * Math.min(1, y / top * 1.3)) : 0.6;
            for (let j = 0; j < 3; j++) col[k * 3 + j] = pic.d[at + j] * shade;
            // mostly the shape of the whole crown, a little of the needle's own direction
            const flip = w0 * a.nz + w1 * b.nz + w2 * c.nz < 0 ? -1 : 1;
            const nx = x / r * out + flip * (w0 * a.nx + w1 * b.nx + w2 * c.nx) * 0.35, ny = 0.45 + flip * (w0 * a.ny + w1 * b.ny + w2 * c.ny) * 0.35;
            const nz = z / r * out + flip * (w0 * a.nz + w1 * b.nz + w2 * c.nz) * 0.35, l = Math.hypot(nx, ny, nz) || 1;
            nor[k * 3] = nx / l; nor[k * 3 + 1] = ny / l; nor[k * 3 + 2] = nz / l;
          }
        }
      }
    }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let n = 0, r = 0, g = 0, b = 0, nx = 0, ny = 0, nz = 0;
      for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) { const k = (y * SS + j) * rw + x * SS + i; if (depth[k] < -1e8) continue; n++;
        r += col[k * 3]; g += col[k * 3 + 1]; b += col[k * 3 + 2]; nx += nor[k * 3]; ny += nor[k * 3 + 1]; nz += nor[k * 3 + 2]; }
      const o = (y * W * N + cell * W + x) * 4;
      if (!n) continue;
      albedo.set([r / n, g / n, b / n, n / SS / SS * 255], o);
      const l = Math.hypot(nx, ny, nz) || 1;
      normal.set([nx / l * 127.5 + 127.5, ny / l * 127.5 + 127.5, nz / l * 127.5 + 127.5, 255], o);
    }
  });
  const a = chain(albedo, true), b = chain(normal, false, a);
  return { albedo: asTexture(a, THREE.SRGBColorSpace), normal: asTexture(b, THREE.NoColorSpace) };
}

// Smaller copies for the distance. Ordinary halving makes thin needles fade away and far trees turn to lace,
// so each level's alpha is raised until as much of it passes the cut as in the full picture.
function chain(data, coverage, weights) {
  const share = (d, s) => { let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] * s > CUT * 255) n++; return n * 4 / d.length; };
  const want = coverage ? share(data, 1) : 0, levels = [{ data, width: W * N, height: H }];
  let raw = data;
  for (let level = 1; levels.at(-1).width > 1 || levels.at(-1).height > 1; level++) {
    const { width, height } = levels.at(-1), w = Math.max(1, width >> 1), h = Math.max(1, height >> 1), next = new Uint8Array(w * h * 4);
    const by = weights ? weights[level - 1].raw : raw;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const at = [0, 1, 2, 3].map(k => (Math.min(height - 1, y * 2 + (k >> 1)) * width + Math.min(width - 1, x * 2 + (k & 1))) * 4);
      let sum = 0; const c = [0, 0, 0]; let alpha = 0;
      for (const i of at) { const a = by[i + 3]; sum += a; alpha += raw[i + 3]; for (let j = 0; j < 3; j++) c[j] += raw[i + j] * a; }
      for (let j = 0; j < 3; j++) next[(y * w + x) * 4 + j] = sum ? c[j] / sum : (raw[at[0] + j] + raw[at[3] + j]) / 2;
      next[(y * w + x) * 4 + 3] = alpha / 4;
    }
    raw = next;
    let out = next;
    if (coverage) {
      let lo = 1, hi = 8;
      for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (share(next, mid) < want) lo = mid; else hi = mid; }
      out = next.slice(); for (let i = 3; i < out.length; i += 4) out[i] = Math.min(255, out[i] * lo);
    }
    levels.push({ data: out, width: w, height: h, raw: next });
  }
  levels[0].raw = data;
  return levels;
}
function asTexture(levels, space) {
  const t = new THREE.DataTexture(levels[0].data, levels[0].width, levels[0].height);
  t.mipmaps = levels.map(({ data, width, height }) => ({ data, width, height }));
  t.generateMipmaps = false; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.colorSpace = space; t.needsUpdate = true;
  return t;
}
