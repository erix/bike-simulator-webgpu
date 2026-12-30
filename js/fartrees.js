// ?look=day: small trees on the far hills, standing where the aerial photo shows forest. Each is a plain cone.
import * as THREE from 'three';
import { grounded } from './common.js';

export function makeFarTrees(scene, world, photo) {
  const { ctx, x0, y0, size, px } = photo, k = px / size;
  const pixels = ctx.getImageData(0, 0, px, px).data;
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  // forest is the dark, green part of the photo; meadows are pale, shadowed rock is blue-grey
  const forest = (x, y) => {
    const i = Math.round((x - x0) * k), j = Math.round((y0 + size - y) * k);
    if (i < 1 || j < 1 || i >= px - 1 || j >= px - 1) return false;
    let r = 0, g = 0, b = 0, a = 0;
    for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) { const o = ((j + v) * px + i + u) * 4; r += pixels[o]; g += pixels[o + 1]; b += pixels[o + 2]; a += pixels[o + 3]; }
    return a > 2200 && g / 9 < 98 && g > r * 1.02 && g > b * 1.02;
  };
  const chunks = new Map();
  let count = 0;
  for (let x = -5400; x < 3400; x += 17) for (let y = -2900; y < 7400; y += 17) {
    const px_ = x + rnd() * 15, py = y + rnd() * 15, tall = 11 + rnd() * 9, shade = rnd();
    if (px_ > -900 && px_ < 1900 && py > 1300 && py < 3900) continue; // the trees round the road are already there
    if (!forest(px_, py)) continue;
    const z = world.height(px_, py);
    if (z > 2200) continue;
    const key = Math.floor(px_ / 1200) + ',' + Math.floor(py / 1200);
    (chunks.get(key) || chunks.set(key, []).get(key)).push([px_, z - 1.5, -py, tall, shade]);
    count++;
  }

  const cone = new THREE.ConeGeometry(0.27, 1, 5, 1, true).translate(0, 0.5, 0);
  const material = grounded(new THREE.MeshLambertNodeMaterial(), world);
  const m = new THREE.Matrix4(), colour = new THREE.Color();
  for (const list of chunks.values()) {
    const mesh = new THREE.InstancedMesh(cone, material, list.length);
    list.forEach(([x, y, z, tall, shade], i) => {
      mesh.setMatrixAt(i, m.makeScale(tall, tall, tall).setPosition(x, y, z));
      mesh.setColorAt(i, colour.setRGB(0.022 + shade * 0.022, 0.055 + shade * 0.035, 0.028 + shade * 0.012));
    });
    mesh.computeBoundingSphere(); mesh.receiveShadow = true;
    scene.add(mesh);
  }
  return count;
}
