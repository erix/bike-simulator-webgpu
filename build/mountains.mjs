// The mountains around Corvara at their true shape: the Province of Bolzano's 2.5 m ground model, thinned to
// 10 m for the page, and its aerial photo.  node build/mountains.mjs
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, statSync, copyFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { toLatLon, utm, mercator } from './geo.mjs';
const root = new URL('..', import.meta.url).pathname;
export const AREA = { x0: -5500, y0: -3000, x1: 3500, y1: 7500 }, STEP = 10;

function get(url, path) {
  if (existsSync(path)) return;
  execFileSync('curl', ['-sSf', '--retry', '3', '-m', '900', '-A', 'terrain-drive-build/1.0', '-o', path + '.part', url]);
  renameSync(path + '.part', path);
  console.log(path.replace(root, ''), (statSync(path).size / 1e6).toFixed(1), 'MB');
}
mkdirSync(root + 'raw/mountains', { recursive: true });
const corners = [[AREA.x0, AREA.y0], [AREA.x1, AREA.y0], [AREA.x0, AREA.y1], [AREA.x1, AREA.y1]].map(c => utm(...toLatLon(...c)));
const E = corners.map(c => c[0]), N = corners.map(c => c[1]);
const tif = root + 'raw/mountains/dtm25.tif';
get('https://geoservices9.civis.bz.it/geoserver/ows?service=WCS&version=2.0.1&request=GetCoverage&coverageId=p_bz-Elevation__DigitalTerrainModel-2.5m&format=image/tiff'
  + `&subset=E(${Math.floor(Math.min(...E) - 10)},${Math.ceil(Math.max(...E) + 10)})&subset=N(${Math.floor(Math.min(...N) - 10)},${Math.ceil(Math.max(...N) + 10)})`, tif);

// the photo, in the same 2.56 km squares as the tiles already there
for (let i = -2; i <= 2; i++) for (let j = 0; j <= 4; j++) {
  const name = `m_${i}_${j}.jpg`;
  if (existsSync(root + 'img/' + name)) continue;
  const x = -2560 + i * 2560, y = -3584 + j * 2560;
  const [a, b] = mercator(...toLatLon(x, y)), [c, d] = mercator(...toLatLon(x + 2560, y + 2560));
  get('https://geoservices.buergernetz.bz.it/mapproxy/ows?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=p_bz-Orthoimagery:Aerial-2023-RGB&STYLES=&CRS=EPSG:3857'
    + `&BBOX=${a},${b},${c},${d}&WIDTH=1024&HEIGHT=1024&FORMAT=image/jpeg`, root + 'raw/mountains/' + name);
  copyFileSync(root + 'raw/mountains/' + name, root + 'img/' + name);
}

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
  if (tags[322]) {
    const tw = tags[322][0], th = tags[323][0], across = Math.ceil(w / tw);
    tags[324].forEach((off, t) => { const x0 = (t % across) * tw, y0 = Math.floor(t / across) * th;
      for (let y = 0; y < th && y0 + y < h; y++) for (let x = 0; x < tw && x0 + x < w; x++) v[(y0 + y) * w + x0 + x] = f32(off + (y * tw + x) * 4); });
  } else { const rows = tags[278][0]; tags[273].forEach((off, s) => { for (let y = 0; y < rows && s * rows + y < h; y++) for (let x = 0; x < w; x++) v[(s * rows + y) * w + x] = f32(off + (y * w + x) * 4); }); }
  const m = tags[34264], tie = tags[33922], sc = tags[33550];
  return { w, h, v, step: m ? m[0] : sc[0], E0: m ? m[3] : tie[3], N0: m ? m[7] : tie[4] };
}
const g = geotiff(tif);
const at = (E, N) => { // the mean of the 4 x 4 cells round a point; 0 where there is no ground
  const i = Math.round((E - g.E0) / g.step), j = Math.round((g.N0 - N) / g.step);
  let sum = 0, n = 0;
  for (let b = -2; b < 2; b++) for (let a = -2; a < 2; a++) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue; const z = g.v[y * g.w + x]; if (z > 500 && z < 4000) { sum += z; n++; } }
  return n > 8 ? sum / n : 0;
};
const w = (AREA.x1 - AREA.x0) / STEP + 1, h = (AREA.y1 - AREA.y0) / STEP + 1, out = new Uint16Array(w * h);
let have = 0, lo = 1e9, hi = 0;
for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
  const z = at(...utm(...toLatLon(AREA.x0 + i * STEP, AREA.y0 + j * STEP)));
  if (!z) continue;
  have++; lo = Math.min(lo, z); hi = Math.max(hi, z); out[j * w + i] = Math.round(z * 10); // decimetres
}
writeFileSync(root + 'data/mountains.u16', Buffer.from(out.buffer));
writeFileSync(root + 'data/mountains.json', JSON.stringify({ x0: AREA.x0, y0: AREA.y0, step: STEP, w, h }));
console.log('mountains', w, 'x', h, 'covered', (have / w / h * 100).toFixed(0) + '%', 'heights', lo.toFixed(0), 'to', hi.toFixed(0), 'source', g.w, 'x', g.h, 'at', g.step, 'm');
