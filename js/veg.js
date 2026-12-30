// Firs (a model near the road, pictures further off) and grass clumps along the verge.
import * as THREE from 'three';
import { Fn, texture, uv, vec3, float, attribute, positionLocal, positionGeometry, positionWorld, cameraPosition, vec2, mix, sin, time, dot, normalize, pow, transformNormalToView, saturation, smoothstep } from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { rng, grounded, pixels, breathe } from './common.js';
import { bakeFirs, ASPECT } from './impostor.js';

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), S = new THREE.Vector3(), T = new THREE.Vector3();

// instances of one shape, in one patch of ground, each with its own share of sun
function patch(scene, base, mat, list, cast) {
  if (!list.length) return null;
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(base.attributes)) g.setAttribute(k, a);
  g.setIndex(base.index);
  const vis = new Float32Array(list.length), mesh = new THREE.InstancedMesh(g, mat, list.length);
  list.forEach((t, i) => { mesh.setMatrixAt(i, M.compose(T.set(t.x, t.y, t.z), Q.setFromAxisAngle(UP, t.turn), S.set(t.w, t.h, t.w))); vis[i] = t.vis; });
  g.setAttribute('vis', new THREE.InstancedBufferAttribute(vis, 1));
  mesh.castShadow = cast; mesh.receiveShadow = true; mesh.computeBoundingSphere(); scene.add(mesh);
  return mesh;
}

let firFiles, firCards;
const keep = t => { t.userData.shared = true; return t; }; // outlives the section that first used it
export async function makeTrees(scene, world, sun) {
  const q = new URLSearchParams(location.search);
  const rnd = rng(23), road = world.road;
  const stretch = road.pts;
  // on a slope a tree stands at the lowest ground round its trunk, a little sunk: thin trunks vanish far off
  const foot = (x, y, h) => { const r = 0.07 * h; return Math.min(world.surface(x, y), world.surface(x - r, y), world.surface(x + r, y), world.surface(x, y - r), world.surface(x, y + r)) - 0.25 - 0.03 * h; };
  const trees = [];
  for (const [x, y, z, h, v] of world.info.trees) {
    await breathe();
    let d = 1e9;
    for (let i = 0; i < stretch.length; i += 4) { const e = (stretch[i][0] - x) ** 2 + (stretch[i][1] - y) ** 2; if (e < d) d = e; }
    d = Math.sqrt(d);
    if (d < 1400) trees.push({ x, y: foot(x, y, h), z: -y, h, vis: v / 100, turn: rnd() * 6.3, kind: rnd() * 3 | 0, d });
  }
  const loader = new THREE.TextureLoader(), get = async (f, srgb = true) => { const t = await loader.loadAsync(f); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const sunV = vec3(sun.x, sun.y, sun.z);
  const toEye = normalize(positionWorld.sub(cameraPosition));
  const glow = pow(dot(toEye, sunV).max(0), 8).mul(0.45).add(0.04); // light through the needles
  const vis = attribute('vis', 'float');

  // the model, for trees beside the road
  const { parts, bin, maps } = await (firFiles ||= (async () => ({
    parts: await (await fetch('./assets/fir/fir.json', { cache: 'no-cache' })).json(), bin: await (await fetch('./assets/fir/fir.bin', { cache: 'no-cache' })).arrayBuffer(),
    maps: (await Promise.all([get('./assets/fir/twigs_diff.jpg'), get('./assets/fir/twigs_nor_gl.jpg', false), get('./assets/fir/branches_diff.jpg'), get('./assets/fir/branches_nor_gl.jpg', false)])).map(keep) }))());
  const [twigs, twigsN, wood, woodN] = maps;
  for (const t of [twigs, twigsN, wood, woodN]) { t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  const needleMat = new THREE.MeshPhysicalNodeMaterial({ side: THREE.DoubleSide, roughness: 1, specularIntensity: 0 });
  const nc = texture(twigs).rgb.mul(vec3(0.72, 0.9, 0.7));
  needleMat.colorNode = nc; needleMat.emissiveNode = nc.mul(world.backlight).mul(glow).mul(vis).mul(world.light.terrain);
  needleMat.receivedShadowNode = Fn(([shadow]) => shadow.mul(vis));
  const woodMat = new THREE.MeshStandardNodeMaterial({ map: wood, normalMap: woodN, roughness: 1 });
  woodMat.receivedShadowNode = Fn(([shadow]) => shadow.mul(vis));
  const models = {};
  for (const p of parts) {
    const g = new THREE.BufferGeometry(), view = (T, [at, n]) => new T(bin, at, n);
    g.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, p.position), 3)); g.setAttribute('normal', new THREE.BufferAttribute(view(Float32Array, p.normal), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(view(Float32Array, p.uv), 2)); g.setIndex(new THREE.BufferAttribute(view(Uint32Array, p.index), 1));
    (models[p.tree] ||= []).push({ g, needles: p.kind === 'needles', m: p.kind === 'needles' ? needleMat : woodMat });
  }
  const variants = Object.values(models).map(list => { let top = 0; for (const { g } of list) { g.computeBoundingBox(); top = Math.max(top, g.boundingBox.max.y); } return { list, top }; });

  // further off: one card per tree that turns to face the rider, with the baked colour and roundness
  const pic = t => ({ d: pixels(t.image), w: t.image.width, h: t.image.height });
  const baked = firCards ||= bakeFirs(variants, { needles: pic(twigs), wood: pic(wood) });
  const itree = attribute('itree', 'vec4'), idata = attribute('idata', 'vec4'); // foot and height; sun, shade of green, which tree, mirrored
  const away = itree.xz.sub(cameraPosition.xz).normalize();
  const right = vec3(away.y.negate(), 0, away.x), front = vec3(away.x.negate(), 0, away.y.negate());
  const card = new (q.has('phys') ? THREE.MeshPhysicalNodeMaterial : THREE.MeshLambertNodeMaterial)();
  card.positionNode = itree.xyz.add(right.mul(positionGeometry.x.mul(itree.w).mul(ASPECT))).add(vec3(0, positionGeometry.y.mul(itree.w), 0));
  const at = vec2(mix(uv().x, uv().x.oneMinus(), idata.w).add(idata.z).div(3), uv().y);
  const t = texture(baked.albedo, at);
  // dark blue-green spruce, and here and there a lighter larch
  const green = mix(mix(vec3(0.55, 0.78, 0.66), vec3(0.95, 1.0, 0.62), idata.y), vec3(1.7, 1.6, 0.7), idata.y.greaterThan(0.93).select(float(1), float(0)));
  const col = t.rgb.mul(green);
  card.colorNode = col.mul(world.foliage); card.opacityNode = t.a; card.alphaTest = 0.45; card.alphaToCoverage = true;
  const n = texture(baked.normal, at).xyz.mul(2).sub(1);
  card.normalNode = transformNormalToView(normalize(right.mul(mix(n.x, n.x.negate(), idata.w)).add(vec3(0, n.y, 0)).add(front.mul(n.z))));
  card.emissiveNode = col.mul(world.fill).add(col.mul(world.backlight).mul(glow).mul(idata.x).mul(world.light.terrain));
  card.receivedShadowNode = Fn(([shadow]) => shadow.mul(idata.x));

  const quad = new THREE.BufferGeometry(); // a spruce's outline, not a rectangle: the empty corners would still cost
  const hull = [[-0.5, 0], [0.5, 0], [0.5, 0.3], [0.13, 1], [-0.13, 1], [-0.5, 0.3]];
  quad.setAttribute('position', new THREE.Float32BufferAttribute(hull.flatMap(([x, y]) => [x, y, 0]), 3));
  quad.setAttribute('uv', new THREE.Float32BufferAttribute(hull.flatMap(([x, y]) => [x + 0.5, y]), 2));
  quad.setAttribute('normal', new THREE.Float32BufferAttribute(hull.flatMap(() => [0, 0, 1]), 3));
  quad.setIndex([0, 1, 2, 0, 2, 5, 5, 2, 3, 5, 3, 4]);
  const cards = (list, narrow = 1) => {
    if (!list.length) return null;
    list = [...list].sort((a, b) => a.d - b.d);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv); g.setAttribute('normal', quad.attributes.normal); g.setIndex(quad.index);
    const a = new Float32Array(list.length * 4), b = new Float32Array(list.length * 4), box = new THREE.Box3();
    list.forEach((t, i) => {
      a.set([t.x, t.y, t.z, t.h * narrow], i * 4); b.set([t.vis, t.tint, t.kind, t.mirror], i * 4);
      box.expandByPoint(T.set(t.x, t.y, t.z)); box.expandByPoint(T.set(t.x, t.y + t.h, t.z));
    });
    g.setAttribute('itree', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('idata', new THREE.InstancedBufferAttribute(b, 4));
    g.instanceCount = list.length; g.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 8;
    const mesh = new THREE.Mesh(g, card); mesh.receiveShadow = true; scene.add(mesh);
    return mesh;
  };

  // the trees the survey and the map give, and no more: filling between them made a solid wall of the woods
  for (const t of trees) { t.tint = rnd(); t.mirror = rnd() < 0.5 ? 1 : 0; }

  const chunks = new Map();
  for (const t of trees) {
    const size = t.d < 30 ? 40 : t.d < 300 ? 96 : 320, key = size + ':' + Math.floor(t.x / size) + ',' + Math.floor(t.z / size);
    (chunks.get(key) || chunks.set(key, []).get(key)).push(t);
  }
  const lods = [];
  let modelled = 0;
  for (const list of chunks.values()) {
    await breathe();
    const cx = list.reduce((a, t) => a + t.x, 0) / list.length, cz = list.reduce((a, t) => a + t.z, 0) / list.length;
    const beside = list.filter(t => t.d < 22);
    cards(list.filter(t => t.d >= 22));
    if (!beside.length) continue;
    const near = [];
    variants.forEach((v, k) => { const of = beside.filter(t => t.kind === k).map(t => ({ ...t, w: t.h / v.top, h: t.h / v.top })); for (const { g, m } of v.list) near.push(patch(scene, g, m, of, true)); });
    near.push(cards(beside, 0.72)); // fills the middle of the thin model
    lods.push({ cx, cz, near: near.filter(Boolean), far: [cards(beside)] });
    modelled += beside.length;
  }
  return {
    count: trees.length, modelled,
    update(eye) { for (const l of lods) { const close = Math.hypot(eye.x - l.cx, eye.z - l.cz) < 75; l.near.forEach(m => m.visible = close); l.far.forEach(m => m.visible = !close); } }
  };
}

let grassFiles;
async function loadGrass() {
  const loader = new THREE.TextureLoader();
  const pics = await Promise.all(['large_b', 'mid_a', 'tall_a'].map(n => loader.loadAsync(`./assets/tex/grass_${n}.png`)));
  // a few clumps side by side make one tuft, on two crossed planes
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const g2 = c.getContext('2d');
  [[0, 0, 56, 220], [1, 200, 40, 230], [2, 130, 0, 256], [0, 290, 60, 215], [1, 80, 90, 180]].forEach(([i, x, y, size]) => g2.drawImage(pics[i].image, x, y, size, size));
  const tuftMap = new THREE.CanvasTexture(c); tuftMap.colorSpace = THREE.SRGBColorSpace; tuftMap.anisotropy = 8;
  const pos = [], uvs = [], idx = [];
  for (const [ax, az] of [[1, 0.25], [-0.25, 1]]) {
    const o = pos.length / 3, x = ax * 0.2, z = az * 0.2;
    pos.push(-x, 0, -z, x, 0, z, x, 0.3, z, -x, 0.3, -z); uvs.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const tuft = new THREE.BufferGeometry();
  tuft.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); tuft.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  tuft.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(8).fill([0, 1, 0]).flat(), 3)); tuft.setIndex(idx);
  // and real blades among them
  const gltf = await new GLTFLoader().loadAsync('./assets/grass/grass_medium_01_1k.gltf');
  const pick = ['tall_a', 'mid_b', 'tall_c', 'small_b', 'mid_c'], shapes = [];
  gltf.scene.traverse(o => { const k = pick.findIndex(p => o.name.includes(p)); if (o.isMesh && k >= 0) shapes[k] = o.geometry; });
  const bladeMap = await gltf.parser.getDependency('texture', 0);

  return { tuftMap: keep(tuftMap), tuft, shapes, bladeMap: keep(bladeMap) };
}
export async function makeGrass(scene, world, photo, sun) {
  const { tuftMap, tuft, shapes, bladeMap } = await (grassFiles ||= loadGrass()); // the same for every section
  const toEye = normalize(positionWorld.sub(cameraPosition));
  const lowSun = pow(dot(toEye, vec3(sun.x, sun.y, sun.z)).max(0), 5).mul(1.2).add(0.05);
  // tinted towards the colour of the ground photo underneath, so the clumps belong to the meadow
  const ground = texture(photo.t, photo.uv).level(5).rgb;
  // as on the ground itself, what is pale in Corvara's photo counts as meadow there
  const under = mix(ground, vec3(0.085, 0.125, 0.032), smoothstep(2880, 2980, positionWorld.z.negate()).mul(smoothstep(0.005, 0.04, ground.g.sub(ground.r.max(ground.b))).oneMinus()));
  const sway = sin(time.mul(1.7).add(positionLocal.x.mul(0.4)).add(positionLocal.z.mul(0.33))).mul(positionGeometry.y).mul(0.12);
  const make = (t, alpha) => {
    const m = grounded(new THREE.MeshPhysicalNodeMaterial({ side: THREE.DoubleSide, roughness: 1, specularIntensity: 0 }), world);
    const col = under.mul(t.g.mul(5).add(0.55)).mul(vec3(1.05, 1.08, 0.85)).mul(positionGeometry.y.mul(2.2).add(0.55));
    m.colorNode = col;
    if (alpha) { m.opacityNode = t.a; m.alphaTest = 0.35; m.alphaToCoverage = true; }
    m.emissiveNode = col.mul(world.backlight).mul(lowSun).mul(world.light.terrain).mul(world.light.cast).mul(positionGeometry.y.mul(4).min(1));
    m.positionNode = positionLocal.add(vec3(sway, 0, sway.mul(0.6)));
    m.normalNode = transformNormalToView(vec3(0, 1, 0));
    return m;
  };
  const tuftMat = make(texture(tuftMap), true), bladeMat = make(texture(bladeMap), false);

  const rnd = rng(5), px = photo.ctx.getImageData(0, 0, photo.px, photo.px).data, k = photo.px / photo.size;
  const green = (x, y) => {
    const i = Math.floor((x - photo.x0) * k), j = Math.floor((photo.y0 + photo.size - y) * k);
    if (i < 0 || j < 0 || i >= photo.px || j >= photo.px) return true;
    const o = (j * photo.px + i) * 4;
    return !px[o + 3] || px[o + 1] > px[o] * 0.96 && px[o + 1] > px[o + 2] * 1.08;
  };
  const chunks = new Map(), p = new THREE.Vector3();
  let count = 0;
  for (let s = world.info.village ? 12 : 2; s < world.road.length - 2; s += 0.5) { await breathe(); for (const side of [-1, 1]) for (let n = 0; n < 26; n++) {
    const village = world.info.village && s < 560, off = side * (village ? 6.3 + rnd() ** 1.6 * 12 : 3.95 + rnd() ** 1.6 * 14); // beyond the pavement in Corvara
    world.road.at(s + rnd() * 0.5, off, p);
    const x = p.x, y = -p.z, r = world.road.near(x, y);
    if (r && r.d < 3.9) continue;
    if (world.canopy(x, y) > 1.5 || (!village && Math.abs(off) > 5.2 && !green(x, y))) continue;
    const h = world.surface(x, y);
    const blade = n < 4, key = Math.floor(s / 24) + ':' + (blade ? rnd() * 5 | 0 : 'tuft');
    const tall = Math.abs(off) < 4.8 ? 0.35 + rnd() * 0.3 : 0.45 + rnd() ** 2 * 0.9;
    (chunks.get(key) || chunks.set(key, []).get(key)).push({ x, y: h - 0.06, z: -y, w: blade ? 1.8 + rnd() * 1.6 : 0.8 + rnd() * 0.7, h: blade ? tall * 1.4 : tall, turn: rnd() * 6.3, vis: 1, s });
    count++;
  } }
  const meshes = [];
  for (const [key, list] of chunks) {
    const which = key.split(':')[1], mesh = which === 'tuft' ? patch(scene, tuft, tuftMat, list, false) : patch(scene, shapes[+which], bladeMat, list, false);
    meshes.push({ mesh, s: list[0].s });
  }
  return { count, update(s) { for (const c of meshes) c.mesh.visible = c.s > s - 24 && c.s < s + 48; } };
}
