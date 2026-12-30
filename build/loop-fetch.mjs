// Downloads what the Province of Bolzano has along the whole 53.5 km loop: 0.5 m ground and surface heights
// by the road, 2.5 m ground heights for the mountains round it, and aerial photos. The Veneto side of the
// loop lies outside that data.   node build/loop-fetch.mjs [--count]
import { readFileSync, mkdirSync, existsSync, renameSync, statSync, readdirSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { toLatLon, utm, mercator } from './geo.mjs';
const run = promisify(execFile), root = new URL('..', import.meta.url).pathname, out = root + 'raw/loop/';
for (const d of ['dtm', 'dsm', 'dtm25', 'ortho', 'mids']) mkdirSync(out + d, { recursive: true });
const LEGS = ['campolongo', 'livinallongo', 'falzarego', 'valparola', 'labadia'];
const curl = async (url, path) => {
  if (existsSync(path)) return;
  await run('curl', ['-sSf', '--retry', '3', '-m', '900', '-A', 'terrain-drive-build/1.0', '-o', path + '.part', url]);
  renameSync(path + '.part', path);
};
const WMS = 'https://geoservices.buergernetz.bz.it/mapproxy/ows?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=p_bz-Orthoimagery:Aerial-2023-RGB&STYLES=&CRS=EPSG:3857&FORMAT=image/jpeg';
const photo = (x0, y0, size, px) => { const [a, b] = mercator(...toLatLon(x0, y0)), [c, d] = mercator(...toLatLon(x0 + size, y0 + size)); return `${WMS}&BBOX=${a},${b},${c},${d}&WIDTH=${px}&HEIGHT=${px}`; };
// (the server pads its tiles, so ask for the grid we use: 1 m by the road, 10 m for the mountains)
const wcs = (layer, E, N, size, scale) => `https://geoservices9.civis.bz.it/geoserver/ows?service=WCS&version=2.0.1&request=GetCoverage&coverageId=p_bz-Elevation__${layer}&format=image/tiff&subset=E(${E},${E + size})&subset=N(${N},${N + size})&scalefactor=${scale}`;

// the route, a point every 10 m
const road = [];
for (const leg of LEGS) {
  const r = JSON.parse(readFileSync(`${root}../bike-simulator/site/data/${leg}.json`)).route;
  for (let i = 1; i < r.length; i++) { const [ax, ay] = r[i - 1], [bx, by] = r[i], L = Math.hypot(bx - ax, by - ay); for (let d = 0; d < L; d += 10) road.push([ax + (bx - ax) * d / L, ay + (by - ay) * d / L]); }
}
// where the province has data: its photo is plain white outside the border. One overview picture, 20 m a pixel
const xs = road.map(p => p[0]), ys = road.map(p => p[1]), SPAN = Math.ceil(Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 8000);
const ox = (Math.min(...xs) + Math.max(...xs) - SPAN) / 2, oy = (Math.min(...ys) + Math.max(...ys) - SPAN) / 2, PX = Math.min(2048, Math.ceil(SPAN / 20));
await curl(photo(ox, oy, SPAN, PX), out + 'coverage.jpg');
execFileSync('sips', ['-s', 'format', 'bmp', out + 'coverage.jpg', '--out', out + 'coverage.bmp'], { stdio: 'ignore' });
const bmp = readFileSync(out + 'coverage.bmp'), off = bmp.readUInt32LE(10), bh = bmp.readInt32LE(22), bpp = bmp.readUInt16LE(28) / 8, stride = Math.ceil(PX * bpp / 4) * 4;
const inside = (x, y) => {
  const i = Math.floor((x - ox) / SPAN * PX), j = Math.floor((oy + SPAN - y) / SPAN * PX);
  if (i < 0 || j < 0 || i >= PX || j >= PX) return false;
  const o = off + (bh > 0 ? PX - 1 - j : j) * stride + i * bpp;
  return Math.min(bmp[o], bmp[o + 1], bmp[o + 2]) < 249;
};
const ridden = road.filter(p => inside(...p));
console.log('route', (road.length / 100).toFixed(1), 'km, in South Tyrol', (ridden.length / 100).toFixed(1), 'km');

const squares = (points, size, reach, at = p => p) => {
  const set = new Set();
  for (const p of points) for (const dx of [-reach, 0, reach]) for (const dy of [-reach, 0, reach]) { const [x, y] = at([p[0] + dx, p[1] + dy]); set.add(Math.floor(x / size) + ',' + Math.floor(y / size)); }
  return [...set].map(k => k.split(',').map(Number));
};
const inUtm = p => utm(...toLatLon(...p));
const jobs = [];
const near = squares(ridden, 250, 70, inUtm);
for (const [i, j] of near) for (const [dir, layer] of [['dtm', 'DigitalTerrainModel-0.5m'], ['dsm', 'DigitalElevationModel-0.5m']]) jobs.push(['heights', wcs(layer, i * 250, j * 250, 250, 0.5), `${out}${dir}/${i}_${j}.tif`, 0.26]);
const hills = squares(ridden, 2500, 1800, inUtm);
for (const [i, j] of hills) jobs.push(['mountains', wcs('DigitalTerrainModel-2.5m', i * 2500, j * 2500, 2500, 0.25), `${out}dtm25/${i}_${j}.tif`, 0.26]);
for (const [i, j] of squares(ridden, 256, 90)) jobs.push(['photos', photo(i * 256, j * 256, 256, 1024), `${out}ortho/${i}_${j}.jpg`, 0.25]);
for (const [i, j] of squares(ridden, 2560, 1800, p => [p[0] + 2560, p[1] + 3584])) if (!existsSync(`${root}img/m_${i}_${j}.jpg`)) jobs.push(['photos', photo(-2560 + i * 2560, -3584 + j * 2560, 2560, 1024), `${out}mids/m_${i}_${j}.jpg`, 0.3]);

jobs.splice(0, jobs.length, ...jobs.filter(j => !existsSync(j[2])));
const plan = {};
for (const [kind, , , mb] of jobs) { plan[kind] ||= [0, 0]; plan[kind][0]++; plan[kind][1] += mb; }
for (const [kind, [n, mb]] of Object.entries(plan)) console.log('to fetch:', kind, n, 'files, about', Math.round(mb), 'MB');
if (process.argv.includes('--count')) process.exit();

let done = 0, failed = 0, next = 0;
await Promise.all([0, 1, 2].map(async () => {
  while (next < jobs.length) {
    const [, url, path] = jobs[next++];
    try { await curl(url, path); } catch (e) { failed++; console.log('failed', path.replace(root, ''), String(e.stderr || e).slice(0, 200)); }
    if (++done % 50 === 0) console.log(done, 'of', jobs.length);
  }
}));
let bytes = 0; for (const d of ['dtm', 'dsm', 'dtm25', 'ortho', 'mids']) for (const f of readdirSync(out + d)) bytes += statSync(out + d + '/' + f).size;
console.log('done:', jobs.length - failed, 'files,', failed, 'failed,', Math.round(bytes / 1e6), 'MB');
