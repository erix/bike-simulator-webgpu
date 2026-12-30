// Corvara's main street: houses, pavements, lamps, fences and parked cars from the Unreal version's generators,
// written out by build/corvara.py. The colours are the ones that version gives each material.
import * as THREE from 'three';
import { texture, uv, vec3, float, mix, normalMap } from 'three/tsl';
import { grounded, pixels } from './common.js';

export const VILLAGE = 560; // metres of road it covers

// name: [colour, roughness, metalness, surface picture, metres it covers, how strongly its grain shows]
const M = {};
const set = (names, ...v) => names.split(' ').forEach(n => M[n] = v);
for (const [n, c] of Object.entries({ white: '#e8e5dc', cream: '#e4d2a8', yellow: '#dbb26a', dark: '#43382f', blush: '#e3cdbd', beige: '#cfbc9b' })) set('wall_' + n, c, 0.95, 0, 'plaster', 2.2, 0.55);
set('trim_white', '#e2ded4', 0.9, 0, 'plaster', 1.2, 0.4); set('chimney', '#d8d2c6', 0.95, 0, 'plaster', 1.2, 0.8);
for (const [n, c] of Object.entries({ dark: '#4c3122', mid: '#8a5833', larch: '#bd8d5c', redbrown: '#733a24', weathered: '#6d6156' })) set('wood_' + n, c, 0.85, 0, 'planks', 1.6, 0.9);
set('soffit', '#8c6440', 0.9, 0, 'planks', 1.4, 0.8);
set('stone', '#8d877b', 0.95, 0, 'stone', 1.8, 0.8); set('stone_sill', '#aaa397', 0.9, 0, 'plaster', 0.9, 0.7);
set('paving', '#51672a', 0.95, 0, 'grass', 2.2, 0.9); set('pavement', '#6f6c68', 0.85, 0, 'stone', 1.3, 0.2); set('kerb', '#86827a', 0.85, 0, 'plaster', 0.8, 0.9); // the forecourts are kept green
set('roof_dark', '#4f4c50', 0.75, 0, 'roof', 2.4, 0.9); set('roof_grey', '#77716a', 0.75, 0, 'roof', 2.4, 0.9);
set('roof_brown', '#664638', 0.75, 0, 'roof', 2.2, 1); set('roof_tile', '#96503a', 0.75, 0, 'roof', 2.2, 1);
set('roof_spire', '#6e2c24', 0.45); set('frame_white', '#e6e4de', 0.4); set('paint_line', '#d9d7ce', 0.65); set('paint_yellow', '#d5a51c', 0.65);
set('paint_ochre', '#b9905c', 0.8); set('paint_rose', '#c8877b', 0.8); set('shutter_green', '#3d5e46', 0.55); set('shutter_brown', '#6b4129', 0.55);
set('metal', '#8f9296', 0.4, 1); set('metal_dark', '#393b3f', 0.45, 0.8); set('curtain', '#d6d0c2', 0.9);
for (const [n, c] of Object.entries({ red: '#b3151d', pink: '#d2527c', white: '#e6e4d8', yellow: '#e4b414' })) set('petal_' + n, c, 0.7);
set('leaf', '#3d6426', 0.7); set('hedge_core', '#1d3214', 0.95); set('gilt', '#c39a42', 0.35, 1); set('gilt_dark', '#6e5524', 0.4, 1);
set('sign_board', '#38241a', 0.5); set('sign_white', '#ecece6', 0.5); set('sign_blue', '#1d4f9a', 0.5); set('solar', '#141c30', 0.12, 0.6);
set('awning', '#7e1c24', 0.75); set('lamp_pole', '#6a6e72', 0.45, 0.9); set('lamp_head', '#8b9094', 0.4, 0.9);
set('fence_grey', '#8d7d69', 0.85); set('fence_orange', '#b5723a', 0.8); set('post_white', '#e6e6e2', 0.5); set('post_black', '#151515', 0.5);
for (const [n, c, metal] of [['white', '#d9dbdd', 0.1], ['silver', '#a9acaf', 0.9], ['black', '#16171b', 0.4], ['blue', '#22406c', 0.7], ['red', '#8a1217', 0.6], ['grey', '#565c62', 0.8], ['lightblue', '#6b93b4', 0.7]]) set('car_' + n, c, 0.22, metal);
set('glass', '#39434f', 0.06, 0.7); set('glass_rail', '#1d2327', 0.12, 0.3); set('car_glass', '#20262d', 0.08, 0.7);
set('roof_metal', '#4b4f55', 0.42, 0.65); set('roof_redmetal', '#7c3529', 0.45, 0.4); set('banner', '#1d4638', 0.7);
for (const [n, c] of Object.entries({ black: '#151515', red: '#c01824', gold: '#e8b516', green: '#12804a', white: '#ecece6', blue: '#1f4098' })) set('flag_' + n, c, 0.8);
set('tyre', '#141414', 0.85); set('alloy', '#b4b7ba', 0.3, 1); set('headlight', '#e8eef2', 0.08, 0.9); set('taillight', '#7d0c0c', 0.15, 0.3); set('plate', '#e6e6de', 0.4);

const FLAT = new Set(['paving', 'pavement', 'kerb', 'paint_line', 'paint_yellow', 'glass', 'curtain']); // these cast no shadow
// small things: they cast no shadow worth its cost, and are not drawn more than 140 m away
const SMALL = /^(frame_white|shutter_|petal_|leaf|gilt|metal|alloy|headlight|taillight|plate|curtain|paint_o|paint_r)/;

export async function makeCorvara(scene, world, tex) { // tex: { plaster, planks, roof, stone: { map, normal } }
  const info = await (await fetch('./assets/corvara/corvara.json', { cache: 'no-cache' })).json();
  const grain = {}; // each picture's average brightness, so that only its light and dark is taken
  for (const [k, { map }] of Object.entries(tex)) { const d = pixels(map.image, 32, 32), c = new THREE.Color(); let s = 0; for (let i = 0; i < d.length; i += 4) { c.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); s += c.g; } grain[k] = s * 4 / d.length; }
  const made = new Map();
  const material = name => {
    if (made.has(name)) return made.get(name);
    const [hex, roughness, metalness = 0, pic, metres, contrast] = M[name] || ['#888888', 0.8];
    const m = grounded(new THREE.MeshStandardNodeMaterial({ roughness, metalness }), world);
    const c = new THREE.Color(hex);
    let col = vec3(c.r, c.g, c.b);
    if (pic) {
      const at = uv().div(metres);
      col = col.mul(mix(float(1), texture(tex[pic].map, at).g.div(grain[pic]), contrast));
      if (tex[pic].normal) m.normalNode = normalMap(texture(tex[pic].normal, at), float(0.8));
    }
    m.colorNode = col;
    if (metalness < 0.5) m.emissiveNode = col.mul(0.055); // light off the street, so shaded walls are not black
    made.set(name, m);
    return m;
  };
  let triangles = 0;
  const small = [];
  await Promise.all([...info.chunks.map((file, i) => [file, info.houses[i]]), ['street', info.street]].map(async ([file, parts]) => {
    const bin = await (await fetch(`./assets/corvara/${file}.bin`, { cache: 'no-cache' })).arrayBuffer();
    for (const p of parts) {
      const g = new THREE.BufferGeometry(), view = (T, [at, n]) => new T(bin, at, n);
      g.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, p.position), 3));
      const nor = view(Int8Array, p.normal);
      g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(nor, 4), 3, 0, true));
      g.setAttribute('uv', new THREE.BufferAttribute(view(Float32Array, p.uv), 2));
      g.setIndex(new THREE.BufferAttribute(view(Uint32Array, p.index), 1));
      const mesh = new THREE.Mesh(g, material(p.mat));
      mesh.castShadow = !FLAT.has(p.mat) && !SMALL.test(p.mat); mesh.receiveShadow = true; scene.add(mesh);
      if (SMALL.test(p.mat) && file !== 'street') { g.computeBoundingSphere(); small.push(mesh); }
      triangles += p.index[1] / 3;
    }
  }));
  for (const s of info.signs) {
    const c = document.createElement('canvas'), g = c.getContext('2d'), px = 64, font = `600 ${px}px "Helvetica Neue", Arial, sans-serif`;
    g.font = font; c.width = Math.ceil(g.measureText(s.text).width) + 8; c.height = Math.ceil(px * 1.3);
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = `rgb(${s.color})`; g.fillText(s.text, c.width / 2, c.height / 2);
    const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
    const m = grounded(new THREE.MeshStandardNodeMaterial({ map, transparent: true, depthWrite: false, roughness: 0.6 }), world);
    const high = s.size * 1.3, mesh = new THREE.Mesh(new THREE.PlaneGeometry(high * c.width / c.height, high), m);
    mesh.position.set(s.p[0], s.p[2], -s.p[1]);
    if (s.flat !== undefined) mesh.rotation.set(-Math.PI / 2, 0, (s.flat - 90) * Math.PI / 180, 'XYZ');
    else mesh.lookAt(s.p[0] + s.n[0], s.p[2], -(s.p[1] + s.n[1]));
    scene.add(mesh);
  }
  const update = eye => { for (const m of small) m.visible = m.geometry.boundingSphere.center.distanceTo(eye) - m.geometry.boundingSphere.radius < 140; };
  return { triangles, footprints: new Set(info.footprints), update };
}
