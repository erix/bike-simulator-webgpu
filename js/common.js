// Data shared by the scene: the measured ground, the baked light and the road.
import * as THREE from 'three';
import { vec3, texture, positionWorld, vec2, float, Fn, mix } from 'three/tsl';

export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const lerp = (a, b, t) => a + (b - a) * t;
export function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; }
// ?look=day: a higher, whiter sun under a blue sky, after the Unreal version; otherwise golden hour
export const DAY = new URLSearchParams(location.search).get('look') === 'day';
const TAG = DAY ? '-day' : '';
const get = async (url, as) => { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r[as](); };
export const image = async url => createImageBitmap(await get(url, 'blob'), { colorSpaceConversion: 'none' });
export function pixels(img, w = img.width, h = img.height) {
  const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}
const sample = (g, x, y) => {
  const px = clamp((x - g.x0) / g.step, 0, g.w - 1.001), py = clamp((y - g.y0) / g.step, 0, g.h - 1.001), i = px | 0, j = py | 0, fx = px - i, fy = py - j, k = j * g.w + i, v = g.v;
  return lerp(lerp(v[k], v[k + 1], fx), lerp(v[k + g.w], v[k + g.w + 1], fx), fy);
};

export async function loadWorld() {
  const [info, map, g16, above, nearRGBA, farRGBA] = await Promise.all([get('./data/world.json', 'json'), get('./data/campolongo.json', 'json'),
    get('./data/ground.u16', 'arrayBuffer'), get('./data/above.u8', 'arrayBuffer'), get(`./data/light-near${TAG}.rgba`, 'arrayBuffer'), get(`./data/light-far${TAG}.rgba`, 'arrayBuffer')]);
  if (DAY) { const d = await get('./data/day.json', 'json'); info.sun = d.sun; info.trees.forEach((t, i) => { t[4] = d.lit[i]; }); }
  const dem = async (meta, url) => { const d = pixels(await image(url)), v = new Float32Array(meta.w * meta.h); for (let i = 0; i < v.length; i++) v[i] = (d[i * 4] * 256 + d[i * 4 + 1]) / 10 + info.offset; return { ...meta, v }; };
  const near = await dem(map.grids.near, './data/campolongo_dem.png'), far = await dem(map.grids.far, './data/dem_far.png');
  const G = info.grid, u = new Uint16Array(g16), fine = { ...G, v: new Float32Array(u.length) };
  for (let i = 0; i < u.length; i++) fine.v[i] = u[i] / 100 + info.lo;
  const box = { x0: G.x0, y0: G.y0, x1: G.x0 + (G.w - 1) * G.step, y1: G.y0 + (G.h - 1) * G.step };
  const inside = (g, x, y) => x > g.x0 && y > g.y0 && x < g.x0 + (g.w - 1) * g.step && y < g.y0 + (g.h - 1) * g.step;
  // the mountains around at 10 m (build/mountains.mjs); 0 where the province's data ends, faded in over 200 m from there
  const [peaks, raw] = await Promise.all([get('./data/mountains.json', 'json'), get('./data/mountains.u16', 'arrayBuffer')]);
  const z = new Uint16Array(raw), M = { ...peaks, v: new Float32Array(z.length) }, share = new Float32Array(z.length);
  for (let i = 0; i < z.length; i++) { M.v[i] = z[i] / 10; share[i] = z[i] ? 20 : 0; }
  for (let j = 0; j < M.h; j++) for (let i = 0; i < M.w; i++) if (!i || !j || i === M.w - 1 || j === M.h - 1) share[j * M.w + i] = 0;
  for (const dir of [1, -1]) for (let n = 0; n < z.length; n++) {
    const k = dir > 0 ? n : z.length - 1 - n, i = k % M.w, j = k / M.w | 0;
    if (i && j && i < M.w - 1 && j < M.h - 1) share[k] = Math.min(share[k], share[k - dir] + 1, share[k - dir * M.w] + 1, share[k - dir * (M.w + 1)] + 1.4, share[k - dir * (M.w - 1)] + 1.4);
  }
  for (let i = 0; i < z.length; i++) share[i] /= 20;
  const blend = { ...M, v: share };
  const surveyed = (x, y) => inside(M, x, y) ? sample(blend, x, y) : 0; // 0 to 1: how much the mountain data counts here
  const height = (x, y) => {
    if (inside(fine, x, y)) return sample(fine, x, y);
    const old = sample(inside(near, x, y) ? near : far, x, y), t = surveyed(x, y);
    return t ? lerp(old, sample(M, x, y), t) : old;
  };
  const ab = new Uint8Array(above);
  const canopy = (x, y) => inside(fine, x, y) ? ab[Math.round((y - G.y0) / G.step) * G.w + Math.round((x - G.x0) / G.step)] / 5 : 0;

  // road: a sample every 2 m, [x, y, height]
  const R = info.road, road = { pts: R, n: R.length, length: (R.length - 1) * 2 };
  road.at = (s, off = 0, out = new THREE.Vector3()) => {
    const f = clamp(s / 2, 0, R.length - 1.001), i = f | 0, t = f - i, a = R[i], b = R[i + 1];
    const p = R[Math.max(0, i - 2)], q = R[Math.min(R.length - 1, i + 3)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, tx = (q[0] - p[0]) / l, ty = (q[1] - p[1]) / l;
    return out.set(lerp(a[0], b[0], t) + ty * off, lerp(a[2], b[2], t), -(lerp(a[1], b[1], t) - tx * off));
  };
  const hash = new Map();
  R.forEach(([x, y], i) => { const k = Math.floor(x / 16) + ',' + Math.floor(y / 16); (hash.get(k) || hash.set(k, []).get(k)).push(i); });
  // nearest road sample within 16 m
  road.near = (x, y) => {
    let best = 256, at = -1;
    const cx = Math.floor(x / 16), cy = Math.floor(y / 16);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of hash.get(cx + a + ',' + (cy + b)) || []) { const d = (R[i][0] - x) ** 2 + (R[i][1] - y) ** 2; if (d < best) { best = d; at = i; } }
    return at < 0 ? null : { d: Math.sqrt(best), i: at };
  };

  // the baked light, as textures looked up by ground position
  const data = (buf, m) => { const t = new THREE.DataTexture(new Uint8Array(buf), m.w, m.h); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  const lightNear = data(nearRGBA, info.lightNear), lightFar = data(farRGBA, info.lightFar);
  const areaUV = m => vec2(positionWorld.x.sub(m.x0).div(m.x1 - m.x0), positionWorld.z.negate().sub(m.y0).div(m.y1 - m.y0));
  const inArea = uv => uv.x.greaterThan(0).and(uv.x.lessThan(1)).and(uv.y.greaterThan(0)).and(uv.y.lessThan(1)).select(float(1), float(0));
  const nuv = areaUV(info.lightNear), here = inArea(nuv), nearT = texture(lightNear, nuv), farT = texture(lightFar, areaUV(info.lightFar));
  const light = {
    terrain: mix(farT.r, nearT.r, here), // ridges and hillsides
    cast: mix(float(1), nearT.g.div(nearT.r.max(0.004)).min(1), here), // what trees and roofs add
    sky: mix(float(1), nearT.b, here)
  };
  // light shining through needles and grass: orange from a low sun, a faint yellow-green by day
  const backlight = DAY ? vec3(0.22, 0.26, 0.08) : vec3(1.0, 0.63, 0.25);
  // by day the spruces are a lighter green and never fall to black, as in the Unreal version
  const foliage = DAY ? vec3(2.3, 2.7, 1.9) : vec3(1), fill = DAY ? 0.6 : 0;
  return { foliage, fill, backlight, info, map, height, surveyed, peaks, canopy, road, fine, box, near, far, light };
}
// materials of things standing on or lying on the ground also take the baked tree and roof shadows
export function grounded(m, world) {
  m.receivedShadowNode = Fn(([shadow]) => shadow.mul(world.light.cast));
  m.aoNode = world.light.sky.mul(0.75).add(0.25);
  return m;
}
