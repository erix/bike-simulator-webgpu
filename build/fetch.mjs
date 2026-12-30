// Downloads the fine height data and aerial photo for the stretch. node build/fetch.mjs
import { readFile, access, stat, rename } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { toLatLon, utm, mercator, BOX } from './geo.mjs';
const root = new URL('..', import.meta.url).pathname;
async function get(url, path) {
  try { await access(path); return; } catch {}
  // curl: node's own HTTP/2 client gives up on these servers
  execFileSync('curl', ['-sSf', '--retry', '3', '-m', '600', '-A', 'terrain-drive-build/1.0', '-o', path + '.part', url]);
  await rename(path + '.part', path);
  console.log(path.replace(root, ''), ((await stat(path)).size / 1e6).toFixed(1), 'MB');
}
const corners = [[BOX.x0, BOX.y0], [BOX.x1, BOX.y0], [BOX.x0, BOX.y1], [BOX.x1, BOX.y1]].map(c => utm(...toLatLon(...c)));
const E = corners.map(c => c[0]), N = corners.map(c => c[1]);
const sub = `subset=E(${Math.floor(Math.min(...E) - 5)},${Math.ceil(Math.max(...E) + 5)})&subset=N(${Math.floor(Math.min(...N) - 5)},${Math.ceil(Math.max(...N) + 5)})`;
for (const [dir, layer] of [['dtm', 'DigitalTerrainModel-0.5m'], ['dsm', 'DigitalElevationModel-0.5m']])
  await get(`https://geoservices9.civis.bz.it/geoserver/ows?service=WCS&version=2.0.1&request=GetCoverage&coverageId=p_bz-Elevation__${layer}&format=image/tiff&${sub}`, `${root}raw/${dir}/${dir}.tif`);
// aerial photo: 256 m tiles at 0.25 m per pixel, only those near the ridden road
const route = JSON.parse(await readFile(`${root}data/campolongo.json`)).route;
const tiles = new Set(); let s = 0;
for (let i = 1; i < route.length; i++) {
  const [ax, ay] = route[i - 1], [bx, by] = route[i], L = Math.hypot(bx - ax, by - ay);
  for (let d = 0; d < L; d += 5) if (s + d <= 2350) {
    const x = ax + (bx - ax) * d / L, y = ay + (by - ay) * d / L;
    for (const dx of [-70, 0, 70]) for (const dy of [-70, 0, 70]) tiles.add(Math.floor((x + dx) / 256) + ',' + Math.floor((y + dy) / 256));
  }
  s += L;
}
for (const t of tiles) {
  const [i, j] = t.split(',').map(Number);
  const [a, b] = mercator(...toLatLon(i * 256, j * 256)), [c, d] = mercator(...toLatLon((i + 1) * 256, (j + 1) * 256));
  await get('https://geoservices.buergernetz.bz.it/mapproxy/ows?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=p_bz-Orthoimagery:Aerial-2023-RGB&STYLES=&CRS=EPSG:3857'
    + `&BBOX=${a},${b},${c},${d}&WIDTH=1024&HEIGHT=1024&FORMAT=image/jpeg`, `${root}raw/ortho/${i}_${j}.jpg`);
}
console.log('tiles', tiles.size);
