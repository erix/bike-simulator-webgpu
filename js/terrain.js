// Ground meshes and their material: aerial photos where near, colour by height and slope far off.
import * as THREE from 'three';
import { texture, positionWorld, normalWorld, cameraPosition, vec2, vec3, float, mix, smoothstep, bumpMap, saturation, mx_noise_float, normalGeometry, transformNormalToView, normalize } from 'three/tsl';
import { clamp, smooth, lerp, image, grounded, DAY } from './common.js';

// the province's photo is plain white outside its border: make that clear, so the ground's own colour shows
async function keyed(img) {
  const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0); img.close();
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) if (p[i] > 250 && p[i + 1] > 250 && p[i + 2] > 250) p[i + 3] = 0;
  g.putImageData(d, 0, 0);
  return createImageBitmap(c);
}

// several photo squares painted onto one canvas, north up
async function atlas(x0, y0, size, px, list, renderer) {
  const c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d', { willReadFrequently: true }), k = px / size;
  // where there is no photo the canvas stays clear, and the ground's own colour shows through
  // coarse photos first, so that sharper ones lie on top and no hole stays where a sharp one is missing
  const loaded = await Promise.all(list.map(async ([url, x, y, s]) => { try { const img = await image(url); return [url.includes('/m_') ? await keyed(img) : img, x, y, s]; } catch { return null; } }));
  for (const [img, x, y, s] of loaded.filter(Boolean).sort((a, b) => b[3] - a[3])) { g.drawImage(img, (x - x0) * k, (y0 + size - y - s) * k, s * k, s * k); img.close(); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16;
  const uv = vec2(positionWorld.x.sub(x0).div(size), positionWorld.z.negate().sub(y0).div(size));
  const inside = uv.x.greaterThan(0.001).and(uv.x.lessThan(0.999)).and(uv.y.greaterThan(0.001)).and(uv.y.lessThan(0.999)).select(float(1), float(0));
  return { canvas: c, ctx: g, x0, y0, size, px, t, uv, inside };
}

export async function makeTerrain(scene, world, tex, renderer) {
  const { map, road, height } = world;
  const listing = [], mids = [], fineList = [];
  for (const [i, j] of map.cells) if (i >= -3 && i <= 2 && j >= 1 && j <= 8) listing.push([`./img/c_${i}_${j}.jpg`, i * 512, j * 512, 512]);
  for (const [i, j] of map.mids) mids.push([`./img/m_${i}_${j}.jpg`, -2560 + i * 2560, -3584 + j * 2560, 2560]);
  for (const t of ['0_9', '0_10', '0_11', '1_9', '1_10', '2_8', '2_9', '3_8', '3_9', '-1_10', '-1_11', '-1_12', '-1_13', '0_12', '0_13']) { const [i, j] = t.split('_').map(Number); fineList.push([`./img/${t}.jpg`, i * 256, j * 256, 256]); }
  // the mountains' photo squares, beyond the ones the map lists
  for (let i = -2; i <= 2; i++) for (let j = 0; j <= 4; j++) if (!map.mids.some(([a, b]) => a === i && b === j)) mids.push([`./img/m_${i}_${j}.jpg`, -2560 + i * 2560, -3584 + j * 2560, 2560]);
  const wide = await atlas(-7680, -3584, 12800, 4096, mids, renderer);
  const mid = await atlas(-1536, 1024, 3072, 4096, [...mids, ...listing], renderer);
  // the sharp photos cover only the road's surroundings, so start from the ordinary ones
  const sharp = await atlas(-512, 2048, 1536, 4096, [...mids, ...listing, ...fineList], renderer);

  const material = near => {
    // hardly any shine: a low sun would otherwise turn every slope towards it white
    const m = new THREE.MeshPhysicalNodeMaterial({ roughness: 1, metalness: 0, specularIntensity: 0.08 });
    const P = positionWorld, dist = cameraPosition.sub(P).length();
    const up = normalWorld.y, rockness = smoothstep(0.52, 0.72, up).oneMinus();
    const rockA = texture(tex.rock, P.xy.div(31)).rgb.add(texture(tex.rock, P.zy.div(31)).rgb).mul(0.5);
    const rockBig = texture(tex.rock, P.xy.div(210)).rgb.add(texture(tex.rock, P.zy.div(210)).rgb).mul(0.5);
    const noise = texture(tex.gravel, P.xz.div(900)).g.mul(2.5), patches = texture(tex.gravel, P.xz.div(170)).r.mul(2.5);
    // (the tiles beside the road lie inside the photos, so they skip all of this)
    let col = vec3(0);
    if (!near) {
      // far ground, where there is no photo: forest, meadow, scree, layered dolomite, old snow
      const n2 = (size, stretch = 1) => mx_noise_float(P.mul(vec3(1 / size, stretch / size, 1 / size)));
      const big = n2(520), mid2 = n2(130), fine = n2(34);
      const high = P.y.add(noise.sub(0.5).mul(400)).add(big.mul(110)).add(mid2.mul(45));
      // meadow, broken by darker and drier patches
      col = mix(vec3(0.085, 0.115, 0.032), vec3(0.2, 0.175, 0.065), smoothstep(-0.5, 0.6, big.add(mid2.mul(0.6)).add(smoothstep(1900, 2250, high))));
      // forest up to a ragged tree line, in clumps, not on cliffs
      const wood = smoothstep(-0.12, 0.12, n2(300).add(mid2.mul(0.55)).add(fine.mul(0.25)).add(0.1))
        .mul(smoothstep(1980, 2180, high).oneMinus()).mul(smoothstep(0.55, 0.7, up));
      col = mix(col, mix(vec3(0.022, 0.043, 0.018), vec3(0.06, 0.09, 0.03), smoothstep(-0.5, 0.7, fine.add(n2(9).mul(0.5)))), wood);
      col = mix(col, vec3(0.27, 0.23, 0.17), smoothstep(2250, 2500, high));
      // scree: pale fans below the walls
      const scree = smoothstep(0.66, 0.8, up).oneMinus().mul(smoothstep(2050, 2300, high)).mul(smoothstep(-0.25, 0.35, n2(210).add(fine.mul(0.4))));
      col = mix(col, vec3(0.4, 0.36, 0.3).mul(fine.mul(0.14).add(1)), scree);
      // rock: level strata, and dark water streaks running down it
      const bed = P.y.add(big.mul(30)).add(mid2.mul(8));
      const strata = mx_noise_float(vec2(bed.div(46), 3.7)).add(mx_noise_float(vec2(bed.div(13), 9.1)).mul(0.6));
      const streak = smoothstep(0.05, 0.6, n2(38, 0.12).add(n2(13, 0.1).mul(0.5)));
      let stone = mix(vec3(0.27, 0.25, 0.23), vec3(0.5, 0.42, 0.32), smoothstep(-0.55, 0.55, strata));
      stone = stone.mul(rockBig.mul(1.5).add(0.45)).mul(rockA.mul(0.9).add(0.68)).mul(streak.mul(0.42).oneMinus());
      // (the walls of the Dolomites start about 2200 m: there the rock shows even where the data says the slope is gentle)
      // made-up walls only where there is no true shape
      const made = smoothstep(0, 250, P.x.add(5500).min(float(3500).sub(P.x)).min(P.z.negate().add(3000)).min(float(7500).sub(P.z.negate()))).oneMinus();
      const walls = smoothstep(2190, 2300, P.y.add(big.mul(50)).add(mid2.mul(45)).add(fine.mul(25))).mul(smoothstep(0.9, 0.975, up).oneMinus().max(smoothstep(2350, 2500, high).mul(0.8))).mul(made);
      const bare = rockness.mul(smoothstep(1850, 2100, high)).max(rockness.mul(0.6)).max(walls).max(smoothstep(2500, 2750, high).mul(0.75));
      col = mix(col, stone, bare);
      // snow lies on ledges and in hollows high up
      const snow = smoothstep(2750, 2950, high).mul(smoothstep(0.5, 0.72, up)).mul(smoothstep(0.15, 0.4, n2(160, 2.5).add(fine.mul(0.35))));
      col = mix(col, vec3(0.72, 0.76, 0.82), snow);
    }
    // the photos, the sharper over the coarser; seen from above they only smear a cliff, so high walls keep their rock
    const cliff = near ? float(0) : smoothstep(2190, 2350, P.y).mul(smoothstep(0.6, 0.85, up).oneMinus());
    const lay = (atlas, rich, keep) => { const t = texture(atlas.t, atlas.uv), a = t.a; col = mix(col, saturation(t.rgb.div(a.max(0.02)), rich), atlas.inside.mul(a).mul(keep)); };
    lay(wide, 1.15, rockness.mul(0.75).max(cliff).oneMinus());
    lay(mid, 1.2, cliff.mul(0.85).oneMinus());
    lay(sharp, 1.2, cliff.mul(0.85).oneMinus());
    // the photo's pale scree glares like snow in this low light: warm and darken only the brightest of it
    if (!near) col = col.mul(mix(vec3(1), vec3(0.72, 0.64, 0.52), smoothstep(0.22, 0.45, col.g).mul(smoothstep(2000, 2200, P.y)).mul(smoothstep(0.6, 0.9, up))));
    // by day the high rock is pale grey dolomite, not the tan the evening sun suits
    if (!near && DAY) {
      const stony = smoothstep(2080, 2260, P.y).mul(smoothstep(0.0, 0.03, col.g.sub(col.r.max(col.b))).oneMinus());
      col = mix(col, saturation(col, 0.35).mul(vec3(0.95, 0.98, 1.05)), stony.mul(0.85));
    }
    // in Corvara the photo's bare yards, car parks and paths read as snow in this light: turn what is not green to meadow
    // (only the valley floor where the village stands: the rock of Sassongher behind it must stay pale)
    const village = smoothstep(2880, 2980, P.z.negate()).mul(smoothstep(4800, 5200, P.z.negate()).oneMinus()).mul(smoothstep(1660, 1730, P.y).oneMinus()).mul(smoothstep(900, 1200, P.x.sub(50).abs()).oneMinus());
    const bare = smoothstep(0.005, 0.04, col.g.sub(col.r.max(col.b))).oneMinus();
    col = mix(col, vec3(0.085, 0.125, 0.032).mul(texture(tex.grass, P.xz.div(6)).g.div(tex.grassMean.y).mul(0.5).add(0.5)), village.mul(bare));
    if (near) {
      // grain the photo cannot resolve
      const close = smoothstep(8, 70, dist).oneMinus(), g1 = texture(tex.grass, P.xz.div(1.7)).rgb, g2 = texture(tex.grass, P.xz.div(9.3)).g;
      col = col.mul(mix(vec3(1), g1.div(tex.grassMean), close.mul(0.8))).mul(mix(float(1), g2.div(tex.grassMean.y).mul(0.5).add(0.5), smoothstep(40, 300, dist).oneMinus()));
      m.normalNode = bumpMap(texture(tex.grass, P.xz.div(1.7)).g, close.mul(2.2));
    }
    m.colorNode = col;
    if (!near) {
      // gullies and pillars too small for the mesh: they tilt the light across the high rock, mostly sideways
      const rib = (size, o) => mx_noise_float(P.mul(vec3(1 / size, 0.18 / size, 1 / size)).add(o));
      const k = smoothstep(2150, 2300, P.y).mul(smoothstep(0.93, 0.99, normalGeometry.y).oneMinus().mul(0.8).add(0.2)).mul(0.75);
      const tilt = vec3(rib(46, 0).add(rib(15, 7).mul(0.6)), mx_noise_float(P.y.div(22)).mul(0.5), rib(46, 31).add(rib(15, 53).mul(0.6))).mul(k);
      m.normalNode = transformNormalToView(normalize(normalGeometry.add(tilt)));
    }
    return grounded(m, world);
  };
  const matNear = material(true), matFar = material(false);

  // The ground as drawn: coarse tiles and the cutting for the road put it elsewhere than the survey does,
  // so whatever stands on it asks here.
  const drawn = new Map();
  world.surface = (x, y) => {
    for (const t of drawn.get(Math.floor(x / 64) + ',' + Math.floor(y / 64)) || []) {
      const fx = (x - t.x0) / t.step, fy = (y - t.y0) / t.step;
      if (fx < 0 || fy < 0 || fx > t.n || fy > t.n) continue;
      const i = Math.min(t.n - 1, fx | 0), j = Math.min(t.n - 1, fy | 0), u = fx - i, v = fy - j, k = (j + 1) * t.W + i + 1, h = t.hs;
      return u > v ? h[k] + (h[k + 1] - h[k]) * u + (h[k + t.W + 1] - h[k + 1]) * v : h[k] + (h[k + t.W] - h[k]) * v + (h[k + t.W + 1] - h[k + t.W]) * u;
    }
    return height(x, y);
  };

  // one square tile; its height dips under the road and a skirt hides cracks between tile sizes
  function tile(x0, y0, size, step, mat, heightFn, carve) {
    const n = Math.round(size / step), W = n + 3, pos = new Float32Array(W * W * 3), nor = new Float32Array(W * W * 3), hs = new Float32Array(W * W);
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const x = x0 + (i - 1) * step, y = y0 + (j - 1) * step;
      let h = heightFn(x, y);
      const r = carve && road.near(x, y);
      if (r && r.d < 9) { const bed = road.pts[r.i][2] - 0.22; h = r.d < 5 ? Math.min(h, bed) : lerp(Math.min(h, bed), h, smooth((r.d - 5) / 4)); }
      hs[j * W + i] = h;
    }
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const ci = clamp(i, 1, n + 1), cj = clamp(j, 1, n + 1), k = cj * W + ci, skirt = ci !== i || cj !== j;
      const gx = (hs[k + 1] - hs[k - 1]) / (2 * step), gy = (hs[k + W] - hs[k - W]) / (2 * step), l = Math.hypot(gx, gy, 1);
      pos.set([x0 + (ci - 1) * step, hs[k] - (skirt ? step * 1.5 : 0), -(y0 + (cj - 1) * step)], (j * W + i) * 3);
      nor.set([-gx / l, 1 / l, gy / l], (j * W + i) * 3);
    }
    const kept = { x0, y0, step, n, W, hs };
    for (let a = Math.floor(x0 / 64); a * 64 < x0 + size; a++) for (let b = Math.floor(y0 / 64); b * 64 < y0 + size; b++) (drawn.get(a + ',' + b) || drawn.set(a + ',' + b, []).get(a + ',' + b)).push(kept);
    const idx = new Uint32Array((W - 1) * (W - 1) * 6);
    for (let j = 0, o = 0; j < W - 1; j++) for (let i = 0; i < W - 1; i++, o += 6) { const a = j * W + i; idx.set([a, a + 1, a + W + 1, a, a + W + 1, a + W], o); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; scene.add(mesh);
  }

  // the far height data is smooth at 64 m: break up its steep, high faces into ribs and gullies
  const grad = new THREE.Vector2();
  const hash = (i, j) => { const v = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return v - Math.floor(v); };
  const value = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = smooth(x - i), v = smooth(y - j); return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v); };
  const ridged = (x, y) => 1 - Math.abs(value(x, y) * 2 - 1);
  function craggy(x, y) {
    const t = world.surveyed(x, y);
    if (t >= 1) return height(x, y); // true shape: nothing to make up
    return lerp(shape(x, y), height(x, y), t);
  }
  function shape(x, y) {
    const h = height(x, y);
    if (h < 1950) return h;
    grad.set(height(x + 48, y) - height(x - 48, y), height(x, y + 48) - height(x, y - 48)).divideScalar(96);
    const rough = smooth((grad.length() - 0.35) / 0.45) * smooth((h - 1950) / 250);
    if (!rough && h < 2100) return h;
    // Dolomite shape: scree apron, a wall that stands up, a ledge, another wall. The 64 m data rounds these off.
    const lift = (value(x / 420 + 3, y / 420 + 8) - 0.5) * 90 + (ridged(x / 130, y / 130) - 0.6) * 55; // walls are buttressed and cut
    const wall = (h, foot, tall) => { const t = (h + lift - foot) / tall; return t <= 0 || t >= 1 ? h : foot - lift + tall * smooth(smooth(t)); };
    const shaped = lerp(h, wall(wall(h, 2180, 270), 2480, 210), smooth((h - 2100) / 120));
    return shaped + rough * ((ridged(x / 230, y / 230) - 0.6) * 75 + (ridged(x / 85 + 17, y / 85 + 5) - 0.6) * 30);
  }

  // the measured box, finer the closer a tile is to the ridden road
  const B = world.box, T = 64;
  const stretch = road.pts.slice(300, 1020), village = road.pts.slice(0, 300); // the village's ground is mostly covered: a coarser mesh will do
  const bx1 = B.x0 + Math.floor((B.x1 - B.x0) / T) * T, by1 = B.y0 + Math.floor((B.y1 - B.y0) / T) * T;
  for (let x = B.x0; x < bx1; x += T) for (let y = B.y0; y < by1; y += T) {
    let d = 1e9;
    for (const [px, py] of stretch) d = Math.min(d, Math.hypot(Math.max(x - px, 0, px - x - T), Math.max(y - py, 0, py - y - T)));
    let dv = 1e9;
    for (const [px, py] of village) dv = Math.min(dv, Math.hypot(Math.max(x - px, 0, px - x - T), Math.max(y - py, 0, py - y - T)));
    const step = d < 25 ? 0.5 : d < 110 ? 1 : Math.min(d < 260 ? 2 : 4, dv < 25 ? 1 : dv < 180 ? 2 : 4);
    tile(x, y, T, step, step <= 2 ? matNear : matFar, height, true);
  }
  // around the box out to the edge of the middle-distance data, then the mountains
  const ring = (x0, y0, x1, y1, size, step, hole) => {
    for (let x = x0; x < x1; x += size) for (let y = y0; y < y1; y += size) {
      const xs = [x, ...[hole[0], hole[2]].filter(v => v > x && v < x + size), x + size], ys = [y, ...[hole[1], hole[3]].filter(v => v > y && v < y + size), y + size];
      for (let a = 0; a < xs.length - 1; a++) for (let b = 0; b < ys.length - 1; b++) {
        const w = xs[a + 1] - xs[a], h = ys[b + 1] - ys[b], cx = xs[a] + w / 2, cy = ys[b] + h / 2;
        if (cx > hole[0] && cx < hole[2] && cy > hole[1] && cy < hole[3]) continue;
        const s = Math.max(w, h), nx = Math.max(1, Math.round(s / step));
        rect(xs[a], ys[b], w, h, step);
      }
    }
  };
  // a rectangle made of square tiles no larger than its short side
  function rect(x0, y0, w, h, step) {
    const s = Math.min(w, h);
    for (let x = x0; x < x0 + w - 0.5; x += s) for (let y = y0; y < y0 + h - 0.5; y += s) {
      const tx = Math.min(x, x0 + w - s), ty = Math.min(y, y0 + h - s);
      // half the mesh spacing for mountains within 6 km
      const P = world.peaks, mapped = tx + s > P.x0 && ty + s > P.y0 && tx < P.x0 + (P.w - 1) * P.step && ty < P.y0 + (P.h - 1) * P.step;
      const fineStep = step > 40 ? mapped ? 20 : Math.hypot(tx + s / 2 - 400, ty + s / 2 - 2500) < 6000 ? step / 2 : step : step;
      tile(tx, ty, s, s / Math.max(1, Math.round(s / fineStep)), matFar, step > 20 ? craggy : height, false);
    }
  }
  const N = world.near, nx1 = N.x0 + (N.w - 1) * N.step, ny1 = N.y0 + (N.h - 1) * N.step;
  ring(N.x0, N.y0, nx1, ny1, 512, 12, [B.x0, B.y0, bx1, by1]);
  const F = world.far;
  ring(F.x0, F.y0, F.x0 + (F.w - 1) * F.step, F.y0 + (F.h - 1) * F.step, 2048, 56, [N.x0, N.y0, nx1, ny1]);
  return { sharp, wide };
}
