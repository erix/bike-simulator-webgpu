// The ?look=day light: a deep blue sky with soft clouds, a white afternoon sun and plenty of blue light in the shade.
import * as THREE from 'three';
import { floorY } from './common.js';
import { positionWorld, cameraPosition, vec3, float, exp, fog } from 'three/tsl';

// the sky painted once into an all-round picture: drawing the clouds afresh in every frame cost too much
function skyTexture(W = 2048, H = 1024) {
  const hash = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };
  const fbm = (x, y, octaves) => { let sum = 0, a = 1, all = 0; for (let o = 0; o < octaves; o++) { sum += a * noise(x + o * 17.3, y + o * 9.1); all += a; a *= 0.55; x *= 2.1; y *= 2.1; } return sum / all * 2 - 1; };
  const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const data = new Uint16Array(W * H * 4), half = THREE.DataUtils.toHalfFloat, horizon = [0.36, 0.56, 0.86], zenith = [0.03, 0.13, 0.42], dim = [0.55, 0.62, 0.76], bright = [1.6, 1.5, 1.38];
  for (let y = 0; y < H; y++) { // row 0 is straight down
    const e = ((y + 0.5) / H - 0.5) * Math.PI, up = Math.max(0, Math.sin(e)), deep = up ** 0.55;
    for (let x = 0; x < W; x++) {
      const a = (x + 0.5) / W * 2 * Math.PI, px = Math.cos(a) * Math.cos(e) / (up + 0.14), pz = Math.sin(a) * Math.cos(e) / (up + 0.14); // clouds on a flat ceiling
      let cover = 0, lum = 0;
      if (e > 0) {
        const body = fbm(px * 1.2 + 31, pz * 1.2 + 47, 7);
        cover = step(0.04, 0.42, body) * step(0, 0.09, up) * 0.92;
        if (cover) lum = (fbm(px * 2.4 + 5, pz * 2.4 + 71, 4) * 0.8 + 0.5) * (1 - 0.5 * step(0.1, 0.55, body));
      }
      const o = (y * W + x) * 4;
      for (let k = 0; k < 3; k++) { const sky = horizon[k] + (zenith[k] - horizon[k]) * deep; data[o + k] = half(sky + (dim[k] + (bright[k] - dim[k]) * Math.min(1, Math.max(0, lum)) - sky) * cover); }
      data[o + 3] = half(1);
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.needsUpdate = true;
  return t;
}

export function daylight(scene, renderer, sun, sunDir, world) {
  scene.backgroundNode = null;
  scene.background = skyTexture();
  scene.backgroundIntensity = 1;

  // fill light from the whole sky, and a little bounced up from the ground
  const W = 64, H = 32, data = new Float32Array(W * H * 4);
  const top = [0.33, 0.42, 0.6], rim = [0.68, 0.7, 0.74], low = [0.26, 0.22, 0.13];
  for (let y = 0; y < H; y++) { // row 0 is straight down
    const e = (y + 0.5) / H * 2 - 1, c = e > 0 ? rim.map((v, k) => v + (top[k] - v) * e ** 0.5) : rim.map((v, k) => v + (low[k] - v) * Math.min(1, -e * 5));
    for (let x = 0; x < W; x++) data.set([...c, 1], (y * W + x) * 4);
  }
  const env = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  env.mapping = THREE.EquirectangularReflectionMapping; env.magFilter = env.minFilter = THREE.LinearFilter; env.needsUpdate = true;
  scene.environment = env;
  scene.environmentIntensity = 1.8;

  sun.colorNode = vec3(1.0, 0.82, 0.57).mul(5.4).mul(world.light.terrain);

  // a thin blue haze that only the far mountains show
  const ray = positionWorld.sub(cameraPosition), dist = ray.length();
  const depth = exp(cameraPosition.y.sub(floorY).div(900).negate()).mul(dist).mul(0.000028);
  scene.fogNode = fog(vec3(0.27, 0.4, 0.62), float(1).sub(exp(depth.negate())).min(0.8));

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.6;
}
