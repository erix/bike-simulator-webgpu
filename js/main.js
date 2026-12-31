// One stretch of the Campolongo climb at golden hour, drawn with three.js's WebGPU renderer and TSL.
import * as THREE from 'three';
import { pass, mrt, output, velocity, uniform, texture, positionWorld, cameraPosition, vec2, vec3, vec4, float, mix, pow, dot, normalize, exp, fog, renderOutput, screenUV, saturation, int, screenSize } from 'three/tsl';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { loadWorld, useLight, light, floorY, breathe, pixels, clamp, DAY } from './common.js';
import { daylight } from './daylight.js';
import { makeFarTrees } from './fartrees.js';
import { makeTerrain } from './terrain.js';
import { makeRoad } from './road.js';
import { makeHouses } from './buildings.js';
import { makeCorvara } from './corvara.js';
import { makeTrees, makeGrass } from './veg.js';
import { makeCockpit } from './rider.js';
import { makeAvatar } from './avatar.js';
import { NetBike } from './bike.js';

const $ = id => document.getElementById(id), q = new URLSearchParams(location.search);
const say = async t => { $('msg').textContent = t; await new Promise(r => setTimeout(r, 20)); };
// the loop: five legs, each cut into sections of which only one or two are in memory (build/loop-pack.mjs).
// A leg's road runs on 250 m into the next one; the next takes over where that run-on begins
const index = await (await fetch('./data/loop/index.json', { cache: 'no-cache' })).json();
const ORDER = ['campolongo', 'livinallongo', 'falzarego', 'valparola', 'labadia'].filter(l => index[l]), RUN_ON = 250;
const SECTIONS = [], legStart = {};
let LENGTH = 0;
for (const leg of ORDER) {
  const { length, span, count } = index[leg], own = length - RUN_ON;
  legStart[leg] = LENGTH;
  for (let n = 0; n < count; n++) SECTIONS.push({ leg, n, from: LENGTH + n * span });
  LENGTH += own;
}
const START = 12, END = LENGTH - 2;
const sectionOf = s => Math.max(0, SECTIONS.findLastIndex(e => e.from <= s));
// ?s= metres round the loop, or with ?leg= metres into that leg
const wanted = (legStart[q.get('leg')] || 0) + (+q.get('s') || START);
const state = { s: clamp(wanted, START, END), v: 4, playing: !q.has('still'), watts: 250, yaw: +q.get('yaw') || 0 };

if (!navigator.gpu) await say('This browser has no WebGPU; trying WebGL 2 instead…');
const renderer = new THREE.WebGPURenderer({ antialias: false, forceWebGL: q.has('webgl') });
await renderer.init();
const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
renderer.setPixelRatio(+q.get('pr') || Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = +q.get('exp') || 1.2;
document.body.prepend(renderer.domElement);

const sunInfo = (await (await fetch(`./data/loop/${ORDER[0]}-0/${DAY ? 'day' : 'world'}.json`, { cache: 'no-cache' })).json()).sun;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.3, 40000);
const az = sunInfo.azimuth * Math.PI / 180, el = sunInfo.elevation * Math.PI / 180;
let skySun;
const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));

await say('Loading the evening sky…');
// the photographed sky, turned so its sun stands where ours does; the sun itself is capped for the fill light
{
  const hdr = await new HDRLoader().loadAsync(`./assets/sky/${q.has('clear') ? 'qwantani_sunset' : 'kloppenheim_06'}_puresky_4k.hdr`);
  const { data, width: W, height: H } = hdr.image, H2 = THREE.DataUtils;
  let best = 0, at = 0;
  for (let i = 0; i < data.length; i += 4) { const v = H2.fromHalfFloat(data[i + 1]); if (v > best) { best = v; at = i / 4; } }
  const want = (Math.atan2(sunDir.z, sunDir.x) / (2 * Math.PI) + 0.5) * W, shift = ((Math.round(want - at % W) % W) + W) % W;
  const turned = cap => {
    const out = new data.constructor(data.length), top = H2.toHalfFloat(cap);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const from = (y * W + (x - shift + W) % W) * 4, to = (y * W + x) * 4;
      for (let k = 0; k < 4; k++) out[to + k] = k < 3 && H2.fromHalfFloat(data[from + k]) > cap ? top : data[from + k];
    }
    const t = hdr.clone(); t.source = new THREE.TextureSource({ data: out, width: W, height: H }); t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true;
    return t;
  };
  scene.background = turned(30);
  scene.environment = turned(3);
  skySun = { elevation: (0.5 - Math.floor(at / W) / H) * 180, peak: best };
}
scene.environmentIntensity = 0.5;
scene.backgroundIntensity = 0.5;

// the low sun: warm, and hidden wherever a ridge or hillside stands in front of it
const sun = new THREE.DirectionalLight('#ffffff', 1);
sun.colorNode = vec3(1.0, 0.52, 0.2).mul(9).mul(light.terrain);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 38, bottom: -38, near: 1, far: 400 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.08; sun.shadow.radius = 2;
scene.add(sun, sun.target);

// haze: thick in the valley bottom, thinning with height, glowing towards the sun
{
  const ray = positionWorld.sub(cameraPosition), dist = ray.length(), dir = ray.div(dist);
  const H = float(190);
  const dy = ray.y.div(H), shape = dy.abs().greaterThan(0.001).select(float(1).sub(exp(dy.negate())).div(dy), float(1));
  const depth = exp(cameraPosition.y.sub(floorY).div(H).negate()).mul(dist).mul(shape).mul(0.000085);
  // banks of thicker air lying at two levels
  const banks = exp(positionWorld.y.sub(1585).div(28).pow(2).negate()).add(exp(positionWorld.y.sub(1760).div(45).pow(2).negate()).mul(0.6)).mul(dist.sub(350).div(2200).clamp(0, 1)).mul(0.28);
  const toSun = pow(dot(dir, vec3(sunDir.x, sunDir.y, sunDir.z)).max(0), 3);
  const colour = mix(vec3(0.16, 0.25, 0.45), vec3(0.95, 0.47, 0.17), toSun);
  scene.fogNode = fog(colour, float(1).sub(exp(depth.add(banks).negate())).min(0.93));
}

if (DAY) daylight(scene, renderer, sun, sunDir, { light });

await say('Laying out the ground and photos…');
const loader = new THREE.TextureLoader();
const load = async (f, srgb = true) => { const t = await loader.loadAsync('./assets/tex/' + f); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; t.userData.shared = true; return t; };
const [asphalt, asphaltNor, grass, gravel, rock, plaster, roof, planks] = await Promise.all([load('asphalt_diff.jpg'), load('asphalt_nor.jpg', false), load('sparse_grass_diff.jpg'), load('gravel_stones_diff.jpg'), load('rock_face_03_diff.jpg'), load('plaster_diff.jpg'), load('roof_diff.jpg'), load('planks_diff.jpg')]);
const mean = t => { const d = pixels(t.image, 64, 64), m = [0, 0, 0], c = new THREE.Color(); for (let i = 0; i < d.length; i += 4) { c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); m[0] += c.r; m[1] += c.g; m[2] += c.b; } return new THREE.Vector3(...m).divideScalar(d.length / 4); };
const gm = mean(grass), tex = { asphalt, asphaltNor, grass, gravel, rock, plaster, roof, planks, grassMean: vec3(gm.x, gm.y, gm.z) };
// ---------- one section of the leg: its ground, road, houses, trees and grass in a group of their own ----------
async function buildSection(k, tell = async () => {}) {
  const { leg, n, from } = SECTIONS[k];
  await tell('Reading the measured ground…');
  const world = await loadWorld(leg, n), group = new THREE.Group();
  await tell('Laying out the ground and photos…');
  const { sharp, mid, wide } = await makeTerrain(group, world, tex, renderer);
  const farTrees = DAY ? await makeFarTrees(group, world, wide) : 0;
  makeRoad(group, world, tex);
  await breathe();
  await tell('Building the houses…');
  const village = world.info.village ? await makeCorvara(group, world, surfaces) : null;
  await makeHouses(group, world, houseTex, village ? village.footprints : new Set());
  await tell('Planting trees and grass…');
  const trees = await makeTrees(group, world, sunDir);
  const meadow = await makeGrass(group, world, sharp, sunDir);
  return { k, from, world, group, trees, meadow, village, atlases: [sharp.t, mid.t, wide.t], farTrees, offset: from - world.info.start };
}
const nor = f => load(f, false), pic = t => ({ t, img: t.image });
const surface = async (map, file) => ({ map, normal: file && await nor(file) });
const surfaces = { plaster: await surface(plaster, 'plaster_nor.jpg'), planks: await surface(planks, 'planks_nor.jpg'), roof: await surface(roof, 'roof_nor.jpg'), stone: await surface(gravel), grass: await surface(grass) };
const houseTex = {
  plaster: pic(plaster), planks: pic(planks), roof: pic(roof), stone: pic(gravel),
  plasterNormal: { t: await nor('plaster_nor.jpg') }, planksNormal: { t: await nor('planks_nor.jpg') }, roofNormal: { t: await nor('roof_nor.jpg') }
};

let sec, next = null, holding = false;
function drop(old) {
  const own = new Set(); // pictures drawn for this section's houses and signs
  old.group.traverse(o => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { for (const t of [m.map, m.normalMap, m.emissiveMap]) if (t && !t.userData.shared) own.add(t); m.dispose(); } if (o.isInstancedMesh) o.dispose(); });
  for (const t of own) t.dispose();
  for (const t of [...old.atlases, ...old.world.lightTextures]) t.dispose();
}
function show(made) {
  if (sec) { scene.remove(sec.group); drop(sec); }
  sec = made;
  useLight(sec.world);
  scene.add(sec.group);
}
// build a section out of sight, a few milliseconds at a time, and have the graphics card ready for it
function prepare(k) {
  if (next && (next.k === k || !next.done)) return;
  if (next) drop(next.done);
  const job = next = { k, done: null };
  buildSection(k).then(async made => { await renderer.compileAsync(made.group, camera, scene); job.done = made; })
    .catch(e => { console.error(e); setTimeout(() => { if (next === job) next = null; }, 5000); });
}
// which section should be on screen: the next one takes over when ready; until then the old one's run-on serves
function follow() {
  const want = sectionOf(state.s);
  holding = false;
  if (want !== sec.k) {
    if (next?.k === want && next.done) { const made = next.done; next = null; show(made); }
    else { prepare(want); const at = state.s - sec.offset; holding = at < 8 || at > sec.world.road.length - 30; }
  } else if (state.s - sec.from > 500) prepare((sec.k + 1) % SECTIONS.length);
  $('msg').hidden = !holding;
  if (holding) $('msg').textContent = 'Loading the next stretch…';
}

const cockpit = makeCockpit(), mount = new THREE.Group();
mount.add(cockpit); scene.add(mount);
cockpit.traverse(o => { o.receiveShadow = false; });
const avatar = await makeAvatar(scene);
// two views, as in the Unreal version: following the rider, or through their eyes (?view=eyes, the button, or C)
let eyes = q.get('view') === 'eyes';
const FOLLOW = { behind: 3.7, high: 2.0, aside: 0.4, ahead: 4 }, EYES_FOV = 66, FOLLOW_FOV = 52;
const bikeAt = new THREE.Vector3(), bikeTo = new THREE.Vector3();
let rolled = 0;

// Smooth edges, a touch of glow, then the film curve. Edges are smoothed within each frame (4x multisampling):
// smoothing over several frames (?taa, with motion blur) made the forest flicker and left ghost trees in the sky.
const grade = { lift: uniform(0.12), gain: uniform(0.88), sat: uniform(1.18), gamma: uniform(1.3) };
function pipeline(mode) {
  const P = new THREE.RenderPipeline(renderer), scenePass = pass(scene, camera, { samples: mode === 'msaa' ? 4 : 0 });
  let colour = scenePass.getTextureNode('output');
  if (mode === 'msaa') {
    const glow = bloom(colour, DAY ? 0.28 : 0.16, 0.45, DAY ? 1.0 : 1.3);
    if (DAY) { // soften the hard edges a little: half the pixel, half the average of its corners
      const o = vec2(0.75).div(screenSize), at = (x, y) => scenePass.getTextureNode('output').sample(screenUV.add(o.mul(vec2(x, y))));
      colour = mix(colour, at(1, 1).add(at(-1, 1)).add(at(1, -1)).add(at(-1, -1)).mul(0.25), 0.55);
    }
    colour = colour.add(glow);
  }
  if (mode === 'taa') {
    scenePass.setMRT(mrt({ output, velocity }));
    const vel = scenePass.getTextureNode('velocity');
    const smoothed = traa(colour, scenePass.getTextureNode('depth'), vel, camera);
    colour = motionBlur(smoothed.getTextureNode(), vel.mul(uniform(0.45)), int(8)).add(bloom(smoothed, 0.16, 0.45, 1.3));
  }
  const film = renderOutput(colour);
  const corner = screenUV.sub(0.5).dot(screenUV.sub(0.5));
  P.outputColorTransform = false;
  const warm = DAY ? vec3(1.04, 1.0, 0.92) : vec3(1);
  // by day: blacks lifted and whites held back, for the Unreal version's gentle contrast
  const lift = DAY ? grade.lift : float(0), gain = DAY ? grade.gain : float(1), sat = DAY ? grade.sat : float(1.3);
  P.outputNode = vec4(saturation(film.rgb.mul(warm).pow(vec3(DAY ? grade.gamma : float(1.12))), sat).mul(gain).add(lift).mul(float(1).sub(corner.mul(DAY ? 0.25 : 0.3))), 1);
  return P;
}
const post = pipeline(q.has('plain') ? 'plain' : q.has('taa') ? 'taa' : 'msaa');

const gradeAt = s => { const road = sec.world.road, at = s - sec.offset, a = road.at(clamp(at - 30, 0, road.length)).y; return (road.at(clamp(at + 30, 0, road.length)).y - a) / 60 * 100; };
const here = new THREE.Vector3(), look = new THREE.Vector3(), dir = new THREE.Vector3();
let time = 0, crank = 0, last = performance.now(), frames = 0, since = performance.now(), fps = 0;
// with a bike connected its pedals give the power and cadence, and the road gives it its slope
const bike = new NetBike(() => {
  $('bike').textContent = bike.on ? 'Disconnect bike' : 'Connect bike';
  tellBike();
  $('demo').hidden = bike.on; $('feelBox').hidden = !bike.control;
});
function tellBike() {
  const slope = !bike.control ? '' : state.playing ? ` · slope ${bike.grade.toFixed(1)}%` : ' · paused, bike is flat';
  $('bikeStatus').textContent = bike.on || bike.status !== 'Not connected' ? bike.status + slope : '';
}
let feel = +q.get('feel') || 100; // per cent of the true gradient that the bike is given
$('feel').value = feel;
$('feel').oninput = e => { feel = +e.target.value; $('fl').textContent = `Gradient feel ${feel}%`; };
$('bike').onclick = () => { if (bike.on) bike.disconnect(); else { state.v = 0; ride(true); bike.connect(); } };
const power = () => bike.on ? bike.power : state.watts;
const cadence = () => bike.on ? bike.cadence || (bike.power > 0 ? 80 : 0) : state.playing ? 82 : 0; // legs turn with any power
function update(dt) {
  follow();
  if (state.playing && !holding) {
    const slope = Math.atan(gradeAt(state.s) / 100), m = 83;
    const force = power() * 0.97 / Math.max(state.v, 2) - m * 9.81 * (Math.sin(slope) + 0.004 * Math.cos(slope)) - 0.5 * 1.03 * 0.32 * state.v ** 2;
    state.v = clamp(state.v + force / m * dt, 0, 19);
    state.s += state.v * dt; rolled += state.v * dt; crank += cadence() / 60 * Math.PI * 2 * dt; time += dt;
    if (state.s > END) state.s = START;
  }
  bike.grade = state.playing && !holding ? gradeAt(state.s + 8) * feel / 100 : 0;
  bike.ride = { playing: state.playing, speed: Math.round(state.v * 36) / 10, at: Math.round(state.s) };
  const at = clamp(state.s - sec.offset, 0, sec.world.road.length - 18);
  sec.world.road.at(at, 1.7, here);
  sec.world.road.at(at + 17, 1.55, look);
  dir.subVectors(look, here).normalize();
  sec.world.road.at(at - 0.6, 1.7, bikeAt); sec.world.road.at(at + 0.6, 1.7, bikeTo);
  sec.world.road.at(at, 1.7, avatar.group.position);
  avatar.place(avatar.group.position, bikeTo.sub(bikeAt).add(avatar.group.position), crank, rolled);
  const fov = eyes ? EYES_FOV : FOLLOW_FOV;
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  if (eyes) {
    camera.position.copy(here); camera.position.y += 1.55;
    look.y += 1.0;
  } else {
    sec.world.road.at(at - FOLLOW.behind, 1.7 + FOLLOW.aside, camera.position); camera.position.y += FOLLOW.high;
    sec.world.road.at(at + FOLLOW.ahead, 1.55, look);
    look.y += 0.95;
  }
  camera.lookAt(look);
  mount.position.copy(camera.position); mount.quaternion.copy(camera.quaternion);
  mount.visible = eyes; avatar.group.visible = !eyes;
  camera.rotateOnWorldAxis(camera.up, state.yaw);
  // ?az=150&el=6&fov=30 looks at a compass bearing instead, to study the scenery
  if (q.has('az')) {
    const a = q.get('az') * Math.PI / 180, e = (+q.get('el') || 6) * Math.PI / 180;
    camera.lookAt(look.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)).add(camera.position));
    camera.fov = +q.get('fov') || 40; camera.updateProjectionMatrix(); mount.visible = avatar.group.visible = false;
  }
  cockpit.place(document.body.classList.contains('clean') ? 0.03 : 0.1, crank, state.playing ? 1 : 0);
  sun.target.position.copy(here).addScaledVector(dir.setY(0).normalize(), 22);
  sun.position.copy(sun.target.position).addScaledVector(sunDir, 180);
  sec.trees.update(camera.position);
  sec.meadow.update(at);
  sec.village?.update(camera.position);
}
function hud() {
  fit();
  const speed = (state.playing ? state.v * 3.6 : 0).toFixed(0), grade = gradeAt(state.s).toFixed(0), km = (state.s / 1000).toFixed(2);
  $('spd').textContent = speed; $('pow').textContent = power(); $('grd').textContent = grade; $('dst').textContent = km;
  $('perf').textContent = `${backend} · ${fps ? fps.toFixed(0) + ' fps' : '…'} · ${renderer.domElement.width}×${renderer.domElement.height}`;
  cockpit.show({ watts: power(), speed, grade, cadence: cadence(), km });
}
$('look').textContent = DAY ? 'Evening light' : 'Day light';
$('look').onclick = () => { const u = new URL(location.href); if (DAY) u.searchParams.delete('look'); else u.searchParams.set('look', 'day'); u.searchParams.set('s', Math.round(state.s)); location.href = u; };
const viewName = () => { $('view').textContent = eyes ? 'Follow rider' : 'First person'; };
$('view').onclick = () => { eyes = !eyes; viewName(); update(0); };
viewName();
function ride(on) { state.playing = on; $('play').textContent = on ? 'Pause' : 'Ride'; }
$('play').onclick = () => ride(!state.playing);
ride(state.playing);
$('watts').oninput = e => { state.watts = +e.target.value; $('wl').textContent = state.watts + ' W'; };
addEventListener('keydown', e => { if (e.key === 'c') $('view').click(); if (e.key === 'h') document.body.classList.toggle('clean'); if (e.key === ' ') { e.preventDefault(); $('play').click(); } if (e.key === 'ArrowRight') state.s = Math.min(END, state.s + 100); if (e.key === 'ArrowLeft') state.s = Math.max(START, state.s - 100); });
let drag = null;
renderer.domElement.onpointerdown = e => drag = e.clientX;
addEventListener('pointerup', () => drag = null);
addEventListener('pointermove', e => { if (drag !== null) { state.yaw = clamp(state.yaw + (e.clientX - drag) * 0.004, -3.1, 3.1); drag = e.clientX; } });
// (checked once a second too: not every browser says when the window or an iPad's orientation changed)
let shown = [innerWidth, innerHeight];
function fit() {
  if (shown[0] === innerWidth && shown[1] === innerHeight) return;
  shown = [innerWidth, innerHeight];
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', fit);

show(await buildSection(sectionOf(state.s), say));
await say('Preparing the graphics card…');
update(0);
// draw everything once behind the loading text, so that nothing is first sent to the graphics card mid-ride (a stutter)
{
  const was = [];
  scene.traverse(o => { was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; });
  post.render();
  if (renderer.backend.device) await renderer.backend.device.queue.onSubmittedWorkDone();
  for (const [o, visible, culled] of was) { o.visible = visible; o.frustumCulled = culled; }
  renderer._nodes.nodeFrame.update();
}
post.render();
$('msg').hidden = true;
renderer.setAnimationLoop(now => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  update(dt);
  post.render();
  frames++;
  if (now - since > 1000) { fps = frames * 1000 / (now - since); frames = 0; since = now; hud(); }
});
hud();
window.drive = {
  grade, state, renderer, scene, camera, backend,
  get world() { return sec.world; }, get section() { return sec.k; }, get ready() { return next?.done ? next.k : null; }, sections: SECTIONS,
  get info() { return { trees: sec.trees.count, farTrees: sec.farTrees, modelled: sec.trees.modelled, grass: sec.meadow.count, skySun }; },
  jump: s => { state.s = s; },
  // draw exactly n frames of riding and stop, to look at one of them
  // how much the upper half of the picture changes from frame to frame: flicker, when the ride stands still
  flicker(n = 40, play = false) {
    renderer.setAnimationLoop(null);
    state.playing = play;
    const w = 640, h = 180, g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    let before = null, changed = 0, sum = 0;
    for (let i = 0; i < n + 30; i++) {
      renderer.info.reset(); renderer._nodes.nodeFrame.update(); update(1 / 60); post.render();
      if (i < 30) continue;
      const c = renderer.domElement; g.drawImage(c, 0, 0, c.width, c.height / 2, 0, 0, w, h);
      const d = g.getImageData(0, 0, w, h).data;
      if (before) for (let k = 0; k < d.length; k += 4) { const e = Math.abs(d[k + 1] - before[k + 1]); sum += e; if (e > 8) changed++; }
      before = d;
    }
    return { changedPercent: +(changed / (w * h * (n - 1)) * 100).toFixed(3), mean: +(sum / (w * h * (n - 1))).toFixed(3) };
  },
  step(n = 60, play = true) {
    renderer.setAnimationLoop(null);
    state.playing = play;
    for (let i = 0; i < n; i++) { renderer.info.reset(); renderer._nodes.nodeFrame.update(); update(1 / 60); post.render(); }
    return state.s;
  },
  // milliseconds per frame, waiting for the graphics card to finish; works with the page out of sight
  async bench(n = 40, moving = true) {
    renderer.setAnimationLoop(null);
    const s0 = state.s, was = state.playing;
    state.playing = moving;
    // outside the animation loop the frame counter must be advanced by hand, or the scene is not redrawn
    const draw = () => { renderer.info.reset(); renderer._nodes.nodeFrame.update(); update(1 / 60); post.render(); };
    for (let i = 0; i < 5; i++) draw();
    const done = () => renderer.backend.device ? renderer.backend.device.queue.onSubmittedWorkDone() : (renderer.backend.gl.finish(), 0);
    await done();
    const t = performance.now();
    for (let i = 0; i < n; i++) { draw(); await done(); }
    const ms = (performance.now() - t) / n;
    state.s = s0; state.playing = was; update(0);
    renderer.setAnimationLoop(now => { const dt = Math.min(0.05, (now - last) / 1000); last = now; update(dt); post.render(); frames++; if (now - since > 1000) { fps = frames * 1000 / (now - since); frames = 0; since = now; hud(); } });
    return ms;
  }
};
