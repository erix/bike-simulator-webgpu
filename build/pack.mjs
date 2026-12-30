// Turns the downloaded GeoTIFFs into compact height grids on the simulator's local axes.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { toLatLon, utm, BOX } from './geo.mjs';
const root = new URL('..', import.meta.url).pathname;
function geotiff(file) {
  const b = readFileSync(file), le = b.toString('ascii', 0, 2) === 'II';
  const u16 = o => le ? b.readUInt16LE(o) : b.readUInt16BE(o), u32 = o => le ? b.readUInt32LE(o) : b.readUInt32BE(o);
  const f32 = o => le ? b.readFloatLE(o) : b.readFloatBE(o), f64 = o => le ? b.readDoubleLE(o) : b.readDoubleBE(o);
  const ifd = u32(4), tags = {};
  for (let i = 0; i < u16(ifd); i++) {
    const e = ifd + 2 + i * 12, id = u16(e), type = u16(e + 2), n = u32(e + 4), size = { 2: 1, 3: 2, 4: 4, 12: 8 }[type] || 1;
    const at = n * size > 4 ? u32(e + 8) : e + 8;
    tags[id] = Array.from({ length: n }, (_, k) => type === 3 ? u16(at + k * 2) : type === 4 ? u32(at + k * 4) : type === 12 ? f64(at + k * 8) : b[at + k]);
  }
  const w = tags[256][0], h = tags[257][0], v = new Float32Array(w * h);
  if (tags[259][0] !== 1) throw new Error('compressed TIFF');
  if (tags[322]) { // tiled
    const tw = tags[322][0], th = tags[323][0], across = Math.ceil(w / tw);
    tags[324].forEach((off, t) => { const x0 = (t % across) * tw, y0 = Math.floor(t / across) * th;
      for (let y = 0; y < th && y0 + y < h; y++) for (let x = 0; x < tw && x0 + x < w; x++) v[(y0 + y) * w + x0 + x] = f32(off + (y * tw + x) * 4); });
  } else { const rows = tags[278][0]; tags[273].forEach((off, s) => { for (let y = 0; y < rows && s * rows + y < h; y++) for (let x = 0; x < w; x++) v[(s * rows + y) * w + x] = f32(off + (y * w + x) * 4); }); }
  const m = tags[34264]; // 4x4 pixel-to-ground matrix
  return { w, h, v, step: m[0], E0: m[3], N0: m[7] };
}
const sample = (g, E, N) => { // bilinear, pixel centres
  const px = Math.min(Math.max((E - g.E0) / g.step - 0.5, 0), g.w - 1.001), py = Math.min(Math.max((g.N0 - N) / g.step - 0.5, 0), g.h - 1.001);
  const i = px | 0, j = py | 0, fx = px - i, fy = py - j, k = j * g.w + i;
  return (g.v[k] * (1 - fx) + g.v[k + 1] * fx) * (1 - fy) + (g.v[k + g.w] * (1 - fx) + g.v[k + g.w + 1] * fx) * fy;
};
const dtm = geotiff(root + 'raw/dtm/dtm.tif'), dsm = geotiff(root + 'raw/dsm/dsm.tif');
const STEP = 0.5, w = Math.round((BOX.x1 - BOX.x0) / STEP) + 1, h = Math.round((BOX.y1 - BOX.y0) / STEP) + 1;
const ground = new Float32Array(w * h), canopy = new Float32Array(w * h);
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
  const [E, N] = utm(...toLatLon(BOX.x0 + i * STEP, BOX.y0 + j * STEP)), k = j * w + i;
  ground[k] = sample(dtm, E, N); canopy[k] = Math.max(0, sample(dsm, E, N) - ground[k]);
}
// ---------- the older, coarser elevation fills everything the fine data does not cover ----------
function png(file) {
  const b = readFileSync(file); let o = 8, w, h, bpp, idat = [];
  while (o < b.length) { const n = b.readUInt32BE(o), t = b.toString('ascii', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n);
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); bpp = d[9] === 6 ? 4 : d[9] === 2 ? 3 : 1; } if (t === 'IDAT') idat.push(d); o += n + 12; }
  const raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * bpp), line = w * bpp;
  for (let y = 0; y < h; y++) { const f = raw[y * (line + 1)]; for (let x = 0; x < line; x++) {
    const a = x >= bpp ? out[y * line + x - bpp] : 0, u = y ? out[(y - 1) * line + x] : 0, c = x >= bpp && y ? out[(y - 1) * line + x - bpp] : 0;
    const p = a + u - c, pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
    out[y * line + x] = raw[y * (line + 1) + 1 + x] + [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f]; } }
  return { w, h, bpp, d: out };
}
const scene = JSON.parse(readFileSync(root + 'data/campolongo.json'));
const demGrid = (meta, file) => { const p = png(root + file), v = new Float32Array(meta.w * meta.h); for (let i = 0; i < v.length; i++) v[i] = (p.d[i * p.bpp] * 256 + p.d[i * p.bpp + 1]) / 10; return { ...meta, v }; };
const nearDem = demGrid(scene.grids.near, 'data/campolongo_dem.png'), farDem = demGrid(scene.grids.far, 'data/dem_far.png');
const grid = (g, x, y) => { const px = Math.min(Math.max((x - g.x0) / g.step, 0), g.w - 1.001), py = Math.min(Math.max((y - g.y0) / g.step, 0), g.h - 1.001), i = px | 0, j = py | 0, fx = px - i, fy = py - j, k = j * g.w + i;
  return (g.v[k] * (1 - fx) + g.v[k + 1] * fx) * (1 - fy) + (g.v[k + g.w] * (1 - fx) + g.v[k + g.w + 1] * fx) * fy; };
const coarse = (x, y) => grid(x > nearDem.x0 && y > nearDem.y0 && x < nearDem.x0 + (nearDem.w - 1) * nearDem.step && y < nearDem.y0 + (nearDem.h - 1) * nearDem.step ? nearDem : farDem, x, y);
const have = new Uint8Array(w * h), diffs = [];
for (let k = 0; k < w * h; k++) if (ground[k] > 0) { have[k] = 1; if (k % 97 === 0) diffs.push(ground[k] - coarse(BOX.x0 + (k % w) * STEP, BOX.y0 + (k / w | 0) * STEP)); }
diffs.sort((a, b) => a - b); const offset = diffs[diffs.length >> 1];
// distance into the covered area (chamfer), for a 30 m blend at its edge and at the box edge
const dist = new Float32Array(w * h); for (let k = 0; k < w * h; k++) dist[k] = have[k] ? 1e9 : 0;
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (i === 0 || j === 0 || i === w - 1 || j === h - 1) dist[j * w + i] = 0;
for (const dir of [1, -1]) for (let n = 0; n < w * h; n++) { const k = dir > 0 ? n : w * h - 1 - n, i = k % w, j = k / w | 0; if (!dist[k]) continue;
  for (const [dx, dy, c] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]) { const a = i + dx * dir, b = j + dy * dir; if (a >= 0 && b >= 0 && a < w && b < h) dist[k] = Math.min(dist[k], dist[b * w + a] + c * STEP); } }
let covered = 0;
for (let k = 0; k < w * h; k++) { const c = coarse(BOX.x0 + (k % w) * STEP, BOX.y0 + (k / w | 0) * STEP) + offset, t = Math.min(1, dist[k] / 30);
  ground[k] = have[k] ? c + (ground[k] - c) * t : c; if (!have[k] || dist[k] < 3) canopy[k] = 0; covered += have[k]; }
const fine = { x0: BOX.x0, y0: BOX.y0, step: STEP, w, h, v: ground };
const inBox = (x, y) => x > BOX.x0 && y > BOX.y0 && x < BOX.x1 && y < BOX.y1;
const height = (x, y) => inBox(x, y) ? grid(fine, x, y) : coarse(x, y) + offset;
const above = (x, y) => inBox(x, y) ? canopy[Math.round((y - BOX.y0) / STEP) * w + Math.round((x - BOX.x0) / STEP)] || 0 : 0;
let lo = Infinity, hi = -Infinity; for (const z of ground) { lo = Math.min(lo, z); hi = Math.max(hi, z); }
console.log('fine data covers', (covered / w / h * 100).toFixed(0) + '%', 'offset to old data', offset.toFixed(2), 'm, ground', lo.toFixed(1), hi.toFixed(1));
const g16 = new Uint16Array(w * h), c8 = new Uint8Array(w * h);
for (let k = 0; k < w * h; k++) { g16[k] = Math.round((ground[k] - lo) * 100); c8[k] = Math.min(255, Math.round(canopy[k] * 5)); }
writeFileSync(root + 'data/ground.u16', Buffer.from(g16.buffer)); writeFileSync(root + 'data/above.u8', Buffer.from(c8.buffer));

// ---------- golden-hour sun and what it can reach ----------
// `node build/pack.mjs day` bakes a second set of light for ?look=day: an afternoon sun, as in the Unreal version
const DAY = process.argv[2] === 'day', TAG = DAY ? '-day' : '';
const SUN = DAY ? { azimuth: 232, elevation: 39 } : { azimuth: 284, elevation: 13.5 }; // else early evening in summer
const az = SUN.azimuth * Math.PI / 180, sx = Math.sin(az), sy = Math.cos(az), rise = Math.tan(SUN.elevation * Math.PI / 180);
const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
// 1 = in the sun. March towards it; soft by how far the blocker rises above the ray
function lit(x, y, z, things, from, ground = height) {
  let worst = -1;
  for (let d = from; d < 9000; d += Math.max(1, d * 0.035)) {
    const px = x + sx * d, py = y + sy * d;
    const top = ground(px, py) + (things && d < 700 ? above(px, py) : 0);
    const over = (top - (z + rise * d)) / (0.4 + d * 0.008);
    if (over > worst) { worst = over; if (worst >= 1) return 0; }
    if (z + rise * d > 3400) break;
  }
  return 1 - smooth((worst + 1) / 2);
}
const bake = (x0, y0, x1, y1, step, fn) => { const W = Math.round((x1 - x0) / step), H = Math.round((y1 - y0) / step), out = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) out.set(fn(x0 + (i + 0.5) * step, y0 + (j + 0.5) * step), (j * W + i) * 4);
  return { meta: { x0, y0, x1, y1, w: W, h: H }, out }; };
// r: sun past the terrain, g: sun past terrain, trees and roofs, b: how much sky is open overhead
const openSky = (x, y, z) => { let s = 0; for (let a = 0; a < 8; a++) { const cx = Math.cos(a * Math.PI / 4), cy = Math.sin(a * Math.PI / 4); let m = 0;
  for (const d of [1.5, 3, 6, 12, 25, 50]) { const t = height(x + cx * d, y + cy * d) + above(x + cx * d, y + cy * d) * 0.8 - z; m = Math.max(m, t / Math.hypot(t, d)); } s += m; } return 1 - s / 8; };
const t0 = Date.now();
const nearLight = bake(BOX.x0, BOX.y0, BOX.x1, BOX.y1, 1, (x, y) => { const z = height(x, y) + 0.5, r = lit(x, y, z, false, 6); return [r * 255, (r ? Math.min(r, lit(x, y, z, true, 1.5)) : 0) * 255, openSky(x, y, z) * 255, 255]; });
// the mountains at their true shape (build/mountains.mjs) throw the far shadows
const peaks = JSON.parse(readFileSync(root + 'data/mountains.json')), pz = readFileSync(root + 'data/mountains.u16');
const relief = (x, y) => { const i = Math.round((x - peaks.x0) / peaks.step), j = Math.round((y - peaks.y0) / peaks.step);
  const z = i < 0 || j < 0 || i >= peaks.w || j >= peaks.h ? 0 : pz.readUInt16LE((j * peaks.w + i) * 2); return z ? z / 10 : coarse(x, y) + offset; };
const farLight = bake(-6000, -4000, 6000, 8000, 24, (x, y) => { const r = lit(x, y, relief(x, y) + 3, false, 40, relief) * 255; return [r, r, 255, 255]; });
console.log('light baked in', ((Date.now() - t0) / 1000).toFixed(0), 's');
writeFileSync(root + `data/light-near${TAG}.rgba`, nearLight.out); writeFileSync(root + `data/light-far${TAG}.rgba`, farLight.out);

// ---------- road, trees, buildings ----------
const route = scene.route, pts = []; { let carry = 0; for (let i = 0; i < route.length - 1; i++) { const [ax, ay] = route[i], [bx, by] = route[i + 1], len = Math.hypot(bx - ax, by - ay);
  for (; carry < len; carry += 2) pts.push([ax + (bx - ax) * carry / len, ay + (by - ay) * carry / len]); carry -= len; } }
const gauss = (a, s) => { const r = Math.ceil(s * 2.5), k = []; for (let i = -r; i <= r; i++) k.push(Math.exp(-i * i / 2 / s / s));
  return a.map((_, i) => { let t = 0, n = 0; for (let j = -r; j <= r; j++) { t += k[j + r] * a[Math.min(a.length - 1, Math.max(0, i + j))]; n += k[j + r]; } return t / n; }); };
const rx = gauss(pts.map(p => p[0]), 1.6), ry = gauss(pts.map(p => p[1]), 1.6), rz = gauss(rx.map((x, i) => height(x, ry[i])), 4);
const road = rx.slice(0, 1600).map((x, i) => [+x.toFixed(2), +ry[i].toFixed(2), +(rz[i] + 0.06).toFixed(2)]);
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const houses = scene.buildings.map(b => b.p).filter(p => Math.abs(p[0][0] - 300) < 1100 && Math.abs(p[0][1] - 2800) < 900);
const near = (x, y, r) => houses.some(p => Math.hypot(p[0][0] - x, p[0][1] - y) < 40 && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => inside(p, x + a, y + b)));
const buildings = houses.map(p => { const hs = []; for (let k = 0; k < 40; k++) { const x = p.reduce((a, q) => a + q[0], 0) / p.length + ((k % 7) - 3) * 1.1, y = p.reduce((a, q) => a + q[1], 0) / p.length + ((k / 7 | 0) - 3) * 1.1; if (inside(p, x, y) && above(x, y) > 2) hs.push(above(x, y)); }
  hs.sort((a, b) => a - b); return { p, h: hs.length ? +hs[Math.floor(hs.length * 0.7)].toFixed(1) : 7.5 }; });
const trees = [], cell = new Map();
const cands = []; for (let j = 4; j < h - 4; j += 2) for (let i = 4; i < w - 4; i += 2) { const c = canopy[j * w + i]; if (c > 2.5 && c < 40) cands.push([c, BOX.x0 + i * STEP, BOX.y0 + j * STEP]); }
cands.sort((a, b) => b[0] - a[0]);
const free = (x, y, r) => { const ci = Math.floor(x / 8), cj = Math.floor(y / 8); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, py] of cell.get(ci + a + ',' + (cj + b)) || []) if (Math.hypot(px - x, py - y) < r) return false; return true; };
const roadCells = new Map(); for (const [x, y] of road) { const k = Math.floor(x / 16) + ',' + Math.floor(y / 16); (roadCells.get(k) || roadCells.set(k, []).get(k)).push([x, y]); }
const offRoad = (x, y, r) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, py] of roadCells.get(Math.floor(x / 16) + a + ',' + (Math.floor(y / 16) + b)) || []) if (Math.hypot(px - x, py - y) < r) return false; return true; };
const plant = (x, y, th) => { const k = Math.floor(x / 8) + ',' + Math.floor(y / 8); (cell.get(k) || cell.set(k, []).get(k)).push([x, y]); trees.push([+x.toFixed(1), +y.toFixed(1), +height(x, y).toFixed(1), +th.toFixed(1), Math.round(lit(x, y, height(x, y) + th * 0.65, false, 8) * 100)]); };
for (const [c, x, y] of cands) if (free(x, y, 1.6 + c * 0.09) && offRoad(x, y, 5.5) && !near(x, y, 2.5)) plant(x, y, c);
const measured = trees.length;
// beyond the fine data: trees on the map's forest areas, as before
const forests = scene.land.filter(l => l[0] === 'forest').map(l => l[1]);
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
for (let x = -900; x < 1900; x += 8) for (let y = 1300; y < 3900; y += 8) { const px = x + rnd() * 6, py = y + rnd() * 6;
  const covered = inBox(px, py) && have[Math.round((py - BOX.y0) / STEP) * w + Math.round((px - BOX.x0) / STEP)];
  if (!covered && offRoad(px, py, 7) && forests.some(p => inside(p, px, py))) plant(px, py, 9 + rnd() * 12); }
console.log('trees', measured, 'measured,', trees.length - measured, 'from the map; buildings', buildings.length);
if (DAY) writeFileSync(root + 'data/day.json', JSON.stringify({ sun: SUN, lit: trees.map(t => t[4]) }));
else writeFileSync(root + 'data/world.json', JSON.stringify({ sun: SUN, offset, lo, grid: { x0: BOX.x0, y0: BOX.y0, step: STEP, w, h }, lightNear: nearLight.meta, lightFar: farLight.meta, road, trees, buildings }));
// a shaded-relief picture with the map's road drawn on it, to check that data and map agree
const pw = Math.floor(w / 2), ph = Math.floor(h / 2), px = Buffer.alloc((pw * 3 + 1) * ph);
for (let j = 0; j < ph; j++) for (let i = 0; i < pw; i++) {
  const x = Math.min(i * 2, w - 2), y = Math.min((ph - 1 - j) * 2, h - 2), k = y * w + x;
  const s = Math.max(0, Math.min(255, 140 - (ground[k + 1] - ground[k]) * 180 + (ground[k + w] - ground[k]) * -180));
  const t = Math.min(1, canopy[k] / 12), o = j * (pw * 3 + 1) + 1 + i * 3;
  px[o] = s * (1 - t * 0.7); px[o + 1] = s * (1 - t * 0.2); px[o + 2] = s * (1 - t * 0.7);
}
for (let i = 1; i < route.length; i++) { const [ax, ay] = route[i - 1], [bx, by] = route[i];
  for (let t = 0; t <= 1; t += 0.02) { const x = Math.round((ax + (bx - ax) * t - BOX.x0) / STEP / 2), y = ph - 1 - Math.round((ay + (by - ay) * t - BOX.y0) / STEP / 2);
    if (x >= 0 && y >= 0 && x < pw && y < ph) { const o = y * (pw * 3 + 1) + 1 + x * 3; px[o] = 255; px[o + 1] = 40; px[o + 2] = 40; } } }
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const chunk = (type, data) => { const d = Buffer.concat([Buffer.from(type), data]); let c = 0xffffffff; for (const x of d) c = crcT[(c ^ x) & 255] ^ (c >>> 8);
  const o = Buffer.alloc(12 + data.length); o.writeUInt32BE(data.length, 0); d.copy(o, 4); o.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + data.length); return o; };
const head = Buffer.alloc(13); head.writeUInt32BE(pw, 0); head.writeUInt32BE(ph, 4); head[8] = 8; head[9] = 2;
writeFileSync(root + 'raw/check.png', Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(px)), chunk('IEND', Buffer.alloc(0))]));
