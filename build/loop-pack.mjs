// Cuts the loop into sections of 1.6 km that the page loads one after another: ground, baked light, road,
// trees and buildings for each.   node build/loop-pack.mjs [leg] [first] [last]
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { toLatLon, utm } from './geo.mjs';
const root = new URL('..', import.meta.url).pathname, sim = root + '../bike-simulator/site/', raw = root + 'raw/loop/';
export const SPAN = 1600, LEAD = 500, BACK = 100;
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
  const m = tags[34264], tie = tags[33922], sc = tags[33550]; // a 4x4 matrix, or a tie point and a scale
  return { w, h, v, step: m ? m[0] : sc[0], E0: m ? m[3] : tie[3], N0: m ? m[7] : tie[4] };
}
const sample = (g, E, N) => { // bilinear, pixel centres
  const px = Math.min(Math.max((E - g.E0) / g.step - 0.5, 0), g.w - 1.001), py = Math.min(Math.max((g.N0 - N) / g.step - 0.5, 0), g.h - 1.001);
  const i = px | 0, j = py | 0, fx = px - i, fy = py - j, k = j * g.w + i;
  return (g.v[k] * (1 - fx) + g.v[k + 1] * fx) * (1 - fy) + (g.v[k + g.w] * (1 - fx) + g.v[k + g.w + 1] * fx) * fy;
};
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
const LEG = process.argv[2] || 'campolongo';
const scene = JSON.parse(readFileSync(sim + `data/${LEG}.json`));
const demGrid = (meta, file) => { const p = png(sim + 'data/' + file), v = new Float32Array(meta.w * meta.h); for (let i = 0; i < v.length; i++) v[i] = (p.d[i * p.bpp] * 256 + p.d[i * p.bpp + 1]) / 10; return { ...meta, v }; };
const nearDem = demGrid(scene.grids.near, `${LEG}_dem.png`), farDem = demGrid(scene.grids.far, 'dem_far.png');
const grid = (g, x, y) => { const px = Math.min(Math.max((x - g.x0) / g.step, 0), g.w - 1.001), py = Math.min(Math.max((y - g.y0) / g.step, 0), g.h - 1.001), i = px | 0, j = py | 0, fx = px - i, fy = py - j, k = j * g.w + i;
  return (g.v[k] * (1 - fx) + g.v[k + 1] * fx) * (1 - fy) + (g.v[k + g.w] * (1 - fx) + g.v[k + g.w + 1] * fx) * fy; };
const coarse = (x, y) => grid(x > nearDem.x0 && y > nearDem.y0 && x < nearDem.x0 + (nearDem.w - 1) * nearDem.step && y < nearDem.y0 + (nearDem.h - 1) * nearDem.step ? nearDem : farDem, x, y);
mkdirSync(root + 'data/loop', { recursive: true }); // neither folder is in the repo
mkdirSync(root + 'img', { recursive: true });
const OFFSET = JSON.parse(readFileSync(root + 'data/world.json')).offset; // old heights to surveyed ones, measured on the first stretch

// the province's 250 m height tiles; 0 where it has none
const tiles = new Map();
function surveyed(kind, x, y) {
  const [E, N] = utm(...toLatLon(x, y)), key = `${kind}/${Math.floor(E / 250)}_${Math.floor(N / 250)}`;
  if (!tiles.has(key)) tiles.set(key, existsSync(raw + key + '.tif') ? geotiff(raw + key + '.tif') : null);
  const t = tiles.get(key);
  if (!t) return 0;
  const v = sample(t, E, N);
  return v > 500 && v < 4000 ? v : 0;
}

// the mountains round the whole loop at 10 m, from the 2.5 m tiles (0 where there is no ground)
const peaks = (() => {
  const file = root + 'data/loop/mountains.u16', meta = root + 'data/loop/mountains.json';
  if (existsSync(file)) return { ...JSON.parse(readFileSync(meta)), z: readFileSync(file) };
  const pts = ['campolongo', 'livinallongo', 'falzarego', 'valparola', 'labadia'].flatMap(l => JSON.parse(readFileSync(sim + `data/${l}.json`)).route);
  const STEP = 10, x0 = Math.floor((Math.min(...pts.map(p => p[0])) - 4000) / 100) * 100, y0 = Math.floor((Math.min(...pts.map(p => p[1])) - 4000) / 100) * 100;
  const w = Math.ceil((Math.max(...pts.map(p => p[0])) + 4000 - x0) / STEP), h = Math.ceil((Math.max(...pts.map(p => p[1])) + 4000 - y0) / STEP);
  const big = new Map(), out = new Uint16Array(w * h);
  const tile = (i, j) => { const k = i + '_' + j; if (!big.has(k)) big.set(k, existsSync(`${raw}dtm25/${k}.tif`) ? geotiff(`${raw}dtm25/${k}.tif`) : null); return big.get(k); };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [E, N] = utm(...toLatLon(x0 + i * STEP, y0 + j * STEP)), t = tile(Math.floor(E / 2500), Math.floor(N / 2500));
    if (!t) continue;
    const z = sample(t, E, N);
    if (z > 500 && z < 4000) out[j * w + i] = Math.round(z * 10);
  }
  const m = { x0, y0, step: STEP, w, h };
  writeFileSync(file, Buffer.from(out.buffer)); writeFileSync(meta, JSON.stringify(m));
  console.log('mountains', w, 'x', h);
  return { ...m, z: Buffer.from(out.buffer) };
})();
const relief = (x, y) => { const i = Math.round((x - peaks.x0) / peaks.step), j = Math.round((y - peaks.y0) / peaks.step);
  const z = i < 0 || j < 0 || i >= peaks.w || j >= peaks.h ? 0 : peaks.z.readUInt16LE((j * peaks.w + i) * 2); return z ? z / 10 : coarse(x, y) + OFFSET; };

// where the 0.5 m survey has nothing (most of the loop): the province's 10 m mountain grid, faded over 200 m
// into the older heights where the province ends
const share = (() => {
  const { w, h } = peaks, d = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) { const i = k % w, j = k / w | 0; d[k] = i && j && i < w - 1 && j < h - 1 && peaks.z.readUInt16LE(k * 2) ? 20 : 0; }
  for (const dir of [1, -1]) for (let n = 0; n < w * h; n++) { const k = dir > 0 ? n : w * h - 1 - n; if (!d[k]) continue;
    d[k] = Math.min(d[k], d[k - dir] + 1, d[k - dir * w] + 1, d[k - dir * (w + 1)] + 1.4, d[k - dir * (w - 1)] + 1.4); }
  return d;
})();
function base(x, y) {
  const old = coarse(x, y) + OFFSET, px = (x - peaks.x0) / peaks.step, py = (y - peaks.y0) / peaks.step, i = Math.floor(px), j = Math.floor(py);
  if (i < 0 || j < 0 || i >= peaks.w - 1 || j >= peaks.h - 1) return old;
  const k = j * peaks.w + i, fx = px - i, fy = py - j, z = o => peaks.z.readUInt16LE((k + o) * 2) / 10, t = Math.min(share[k], share[k + 1], share[k + peaks.w], share[k + peaks.w + 1]) / 20;
  if (!t) return old;
  return old + ((z(0) * (1 - fx) + z(1) * fx) * (1 - fy) + (z(peaks.w) * (1 - fx) + z(peaks.w + 1) * fx) * fy - old) * t;
}
const measuredAt = (x, y) => surveyed('dtm', x, y) || base(x, y);

// the whole leg's road, a sample every 2 m, smoothed once so that neighbouring sections agree
const route = scene.route, pts = [];
{ let carry = 0; for (let i = 0; i < route.length - 1; i++) { const [ax, ay] = route[i], [bx, by] = route[i + 1], len = Math.hypot(bx - ax, by - ay);
  for (; carry < len; carry += 2) pts.push([ax + (bx - ax) * carry / len, ay + (by - ay) * carry / len]); carry -= len; } }
const gauss = (a, s) => { const r = Math.ceil(s * 2.5), k = []; for (let i = -r; i <= r; i++) k.push(Math.exp(-i * i / 2 / s / s));
  return a.map((_, i) => { let t = 0, n = 0; for (let j = -r; j <= r; j++) { t += k[j + r] * a[Math.min(a.length - 1, Math.max(0, i + j))]; n += k[j + r]; } return t / n; }); };
const rx = gauss(pts.map(p => p[0]), 1.6), ry = gauss(pts.map(p => p[1]), 1.6), rz = gauss(rx.map((x, i) => measuredAt(x, ry[i])), 4);
const legRoad = rx.map((x, i) => [+x.toFixed(2), +ry[i].toFixed(2), +(rz[i] + 0.06).toFixed(2)]);
const length = (legRoad.length - 1) * 2;
const count = Math.max(1, Math.ceil((length - LEAD) / SPAN));

const smooth = t => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const SUNS = { '': { azimuth: 284, elevation: 13.5 }, '-day': { azimuth: 232, elevation: 39 } };
const bake = (x0, y0, x1, y1, step, fn) => { const W = Math.round((x1 - x0) / step), H = Math.round((y1 - y0) / step), out = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) out.set(fn(x0 + (i + 0.5) * step, y0 + (j + 0.5) * step), (j * W + i) * 4);
  return { meta: { x0, y0, x1, y1, w: W, h: H }, out }; };
const inside = (p, x, y) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
const forests = scene.land.filter(l => l[0] === 'forest').map(l => { const xs = l[1].map(p => p[0]), ys = l[1].map(p => p[1]); return { p: l[1], x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; });
mkdirSync(root + 'img', { recursive: true });
const photo = name => { // copied into img/ the first time it is wanted
  if (existsSync(root + 'img/' + name)) return true;
  for (const from of [raw + 'ortho/', raw + 'mids/', sim + 'img/']) if (existsSync(from + name)) { copyFileSync(from + name, root + 'img/' + name); return true; }
  return false;
};

function section(n) {
  const t0 = Date.now(), start = n * SPAN, from = Math.max(0, start - BACK), to = n === count - 1 ? length : start + SPAN + LEAD;
  const road = legRoad.slice(from / 2, to / 2 + 1), dir = `${root}data/loop/${LEG}-${n}/`;
  mkdirSync(dir, { recursive: true });
  const bounds = m => ({ x0: Math.floor((Math.min(...road.map(p => p[0])) - m) / 16) * 16, y0: Math.floor((Math.min(...road.map(p => p[1])) - m) / 16) * 16,
    x1: Math.ceil((Math.max(...road.map(p => p[0])) + m) / 16) * 16, y1: Math.ceil((Math.max(...road.map(p => p[1])) + m) / 16) * 16 });
  const BOX = bounds(200);
  const STEP = 1, w = Math.round((BOX.x1 - BOX.x0) / STEP) + 1, h = Math.round((BOX.y1 - BOX.y0) / STEP) + 1;
  const ground = new Float32Array(w * h), canopy = new Float32Array(w * h), have = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = BOX.x0 + i * STEP, y = BOX.y0 + j * STEP, k = j * w + i, g = surveyed('dtm', x, y);
    if (!g) continue;
    ground[k] = g; have[k] = 1; const top = surveyed('dsm', x, y); canopy[k] = top ? Math.max(0, top - g) : 0;
  }
  // a 30 m blend where the fine data ends
  const dist = new Float32Array(w * h); for (let k = 0; k < w * h; k++) dist[k] = have[k] ? 1e9 : 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (i === 0 || j === 0 || i === w - 1 || j === h - 1) dist[j * w + i] = 0;
  for (const d of [1, -1]) for (let m = 0; m < w * h; m++) { const k = d > 0 ? m : w * h - 1 - m, i = k % w, j = k / w | 0; if (!dist[k]) continue;
    for (const [dx, dy, c] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.414], [1, -1, 1.414]]) { const a = i + dx * d, b = j + dy * d; if (a >= 0 && b >= 0 && a < w && b < h) dist[k] = Math.min(dist[k], dist[b * w + a] + c * STEP); } }
  let covered = 0;
  for (let k = 0; k < w * h; k++) { const c = base(BOX.x0 + (k % w) * STEP, BOX.y0 + (k / w | 0) * STEP), t = Math.min(1, dist[k] / 30);
    ground[k] = have[k] ? c + (ground[k] - c) * t : c; if (!have[k] || dist[k] < 3) canopy[k] = 0; covered += have[k]; }
  const fine = { x0: BOX.x0, y0: BOX.y0, step: STEP, w, h, v: ground };
  const inBox = (x, y) => x > BOX.x0 && y > BOX.y0 && x < BOX.x1 && y < BOX.y1;
  const height = (x, y) => inBox(x, y) ? grid(fine, x, y) : base(x, y);
  const above = (x, y) => inBox(x, y) ? canopy[Math.round((y - BOX.y0) / STEP) * w + Math.round((x - BOX.x0) / STEP)] || 0 : 0;
  let lo = Infinity; for (const z of ground) lo = Math.min(lo, z);
  const g16 = new Uint16Array(w * h), c8 = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) { g16[k] = Math.round((ground[k] - lo) * 100); c8[k] = Math.min(255, Math.round(canopy[k] * 5)); }
  writeFileSync(dir + 'ground.u16', Buffer.from(g16.buffer)); writeFileSync(dir + 'above.u8', Buffer.from(c8.buffer));

  // buildings: the map's footprints round the road, with laser heights where there are any
  const houses = scene.buildings.map(b => b.p).filter(p => p[0][0] > BOX.x0 - 300 && p[0][0] < BOX.x1 + 300 && p[0][1] > BOX.y0 - 300 && p[0][1] < BOX.y1 + 300);
  const near = (x, y, r) => houses.some(p => Math.hypot(p[0][0] - x, p[0][1] - y) < 40 && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].some(([a, b]) => inside(p, x + a, y + b)));
  const buildings = houses.map(p => { const hs = []; for (let k = 0; k < 40; k++) { const x = p.reduce((a, q) => a + q[0], 0) / p.length + ((k % 7) - 3) * 1.1, y = p.reduce((a, q) => a + q[1], 0) / p.length + ((k / 7 | 0) - 3) * 1.1; if (inside(p, x, y) && above(x, y) > 2) hs.push(above(x, y)); }
    hs.sort((a, b) => a - b); return { p, h: hs.length ? +hs[Math.floor(hs.length * 0.7)].toFixed(1) : 7.5 }; });

  // where the trees are; their share of sun is worked out for each light below
  const trees = [], cell = new Map();
  const cands = []; for (let j = 2; j < h - 2; j++) for (let i = 2; i < w - 2; i++) { const c = canopy[j * w + i]; if (c > 2.5 && c < 40) cands.push([c, BOX.x0 + i * STEP, BOX.y0 + j * STEP]); }
  cands.sort((a, b) => b[0] - a[0]);
  const free = (x, y, r) => { const ci = Math.floor(x / 8), cj = Math.floor(y / 8); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, py] of cell.get(ci + a + ',' + (cj + b)) || []) if (Math.hypot(px - x, py - y) < r) return false; return true; };
  const roadCells = new Map(); for (const [x, y] of road) { const k = Math.floor(x / 16) + ',' + Math.floor(y / 16); (roadCells.get(k) || roadCells.set(k, []).get(k)).push([x, y]); }
  const offRoad = (x, y, r) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const [px, py] of roadCells.get(Math.floor(x / 16) + a + ',' + (Math.floor(y / 16) + b)) || []) if (Math.hypot(px - x, py - y) < r) return false; return true; };
  const plant = (x, y, th) => { const k = Math.floor(x / 8) + ',' + Math.floor(y / 8); (cell.get(k) || cell.set(k, []).get(k)).push([x, y]); trees.push([+x.toFixed(1), +y.toFixed(1), +height(x, y).toFixed(1), +th.toFixed(1), 100]); };
  for (const [c, x, y] of cands) if (free(x, y, 1.6 + c * 0.09) && offRoad(x, y, 5.5) && !near(x, y, 2.5)) plant(x, y, c);
  const measured = trees.length;
  let seed = 7 + n; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let x = BOX.x0; x < BOX.x1; x += 8) for (let y = BOX.y0; y < BOX.y1; y += 8) { const px = x + rnd() * 6, py = y + rnd() * 6;
    const known = inBox(px, py) && have[Math.round((py - BOX.y0) / STEP) * w + Math.round((px - BOX.x0) / STEP)];
    if (!known && offRoad(px, py, 7) && forests.some(f => px > f.x0 && px < f.x1 && py > f.y0 && py < f.y1 && inside(f.p, px, py))) plant(px, py, 9 + rnd() * 12); }

  // baked light, for the evening sun and the afternoon one
  const openSky = (x, y, z) => { let s = 0; for (let a = 0; a < 8; a++) { const cx = Math.cos(a * Math.PI / 4), cy = Math.sin(a * Math.PI / 4); let m = 0;
    for (const d of [1.5, 3, 6, 12, 25, 50]) { const t = height(x + cx * d, y + cy * d) + above(x + cx * d, y + cy * d) * 0.8 - z; m = Math.max(m, t / Math.hypot(t, d)); } s += m; } return 1 - s / 8; };
  const cx = (BOX.x0 + BOX.x1) / 2, cy = (BOX.y0 + BOX.y1) / 2, far = 6000;
  const meta = {}, sunOfTree = {};
  for (const [tag, SUN] of Object.entries(SUNS)) {
    const az = SUN.azimuth * Math.PI / 180, sx = Math.sin(az), sy = Math.cos(az), rise = Math.tan(SUN.elevation * Math.PI / 180);
    const lit = (x, y, z, things, from, at = height) => {
      let worst = -1;
      for (let d = from; d < 9000; d += Math.max(1, d * 0.035)) {
        const px = x + sx * d, py = y + sy * d;
        const top = at(px, py) + (things && d < 700 ? above(px, py) : 0);
        const over = (top - (z + rise * d)) / (0.4 + d * 0.008);
        if (over > worst) { worst = over; if (worst >= 1) return 0; }
        if (z + rise * d > 3400) break;
      }
      return 1 - smooth((worst + 1) / 2);
    };
    const nearLight = bake(BOX.x0, BOX.y0, BOX.x1, BOX.y1, 2, (x, y) => { const z = height(x, y) + 0.5, r = lit(x, y, z, false, 6); return [r * 255, (r ? Math.min(r, lit(x, y, z, true, 1.5)) : 0) * 255, openSky(x, y, z) * 255, 255]; });
    const farLight = bake(cx - far, cy - far, cx + far, cy + far, 24, (x, y) => { const r = lit(x, y, relief(x, y) + 3, false, 40, relief) * 255; return [r, r, 255, 255]; });
    writeFileSync(`${dir}light-near${tag}.rgba`, nearLight.out); writeFileSync(`${dir}light-far${tag}.rgba`, farLight.out);
    meta.lightNear = nearLight.meta; meta.lightFar = farLight.meta;
    sunOfTree[tag] = trees.map(t => Math.round(lit(t[0], t[1], t[2] + t[3] * 0.65, false, 8) * 100));
  }
  trees.forEach((t, i) => t[4] = sunOfTree[''][i]);

  // which photo squares each of the three layers paints: sharp by the road, coarser further out
  const layer = (size, px) => { const x0 = Math.round((BOX.x0 + BOX.x1 - size) / 2), y0 = Math.round((BOX.y0 + BOX.y1 - size) / 2); return { x0, y0, size, px, list: [] }; };
  const span = Math.max(BOX.x1 - BOX.x0, BOX.y1 - BOX.y0);
  const sharp = layer(Math.max(1536, span), 4096), mid = layer(Math.max(3072, span + 1200), 4096), wide = layer(12800, 4096);
  const add = (l, name, x, y, s) => { if (x + s > l.x0 && y + s > l.y0 && x < l.x0 + l.size && y < l.y0 + l.size && photo(name)) l.list.push([name, x, y, s]); };
  for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) for (const l of [sharp, mid, wide]) add(l, `m_${i}_${j}.jpg`, -2560 + i * 2560, -3584 + j * 2560, 2560);
  for (const [i, j] of scene.cells) for (const l of [sharp, mid]) add(l, `c_${i}_${j}.jpg`, i * 512, j * 512, 512);
  for (let i = Math.floor(sharp.x0 / 256); i * 256 < sharp.x0 + sharp.size; i++) for (let j = Math.floor(sharp.y0 / 256); j * 256 < sharp.y0 + sharp.size; j++) add(sharp, `${i}_${j}.jpg`, i * 256, j * 256, 256);

  writeFileSync(dir + 'world.json', JSON.stringify({ sun: SUNS[''], offset: OFFSET, lo, grid: { x0: BOX.x0, y0: BOX.y0, step: STEP, w, h }, ...meta, road, trees, buildings,
    leg: LEG, n, start: start - from, village: LEG === 'campolongo' && n === 0, photos: { sharp, mid, wide } }));
  writeFileSync(dir + 'day.json', JSON.stringify({ sun: SUNS['-day'], lit: sunOfTree['-day'] }));
  console.log(`${LEG} ${n}: ${(from / 1000).toFixed(1)}-${(to / 1000).toFixed(1)} km, ${w}x${h} m, ${Math.round(covered / w / h * 100)}% surveyed, trees ${measured}+${trees.length - measured}, buildings ${buildings.length}, photos ${sharp.list.length}/${mid.list.length}/${wide.list.length}, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  tiles.clear();
}
const first = +(process.argv[3] ?? 0), last = +(process.argv[4] ?? count - 1);
for (let n = first; n <= Math.min(last, count - 1); n++) section(n);
for (const f of [`${LEG}.json`, `${LEG}_dem.png`, 'dem_far.png']) copyFileSync(sim + 'data/' + f, root + 'data/loop/' + f);
let index = {}; try { index = JSON.parse(readFileSync(root + 'data/loop/index.json')); } catch {}
index[LEG] = { length, span: SPAN, back: BACK, count };
writeFileSync(root + 'data/loop/index.json', JSON.stringify(index));
