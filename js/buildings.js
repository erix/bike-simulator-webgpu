// Villages, carried over from the current simulator: walls follow the mapped footprints, roofs are gabled
// per wing with overhangs, carved balconies and shutters, roof colours from the aerial photo, a church tower.
import * as THREE from 'three';
import { clamp, rng, pixels, grounded, image } from './common.js';
import { STREET, AREAS } from './streetstyles.js';

const CELL = 512, MAX = true;
// triangles collected per material, merged into one mesh each
class Soup {
  constructor() { this.p = []; this.u = []; this.c = []; }
  tri(a, b, c, ua = [0, 0], ub = [0, 0], uc = [0, 0], col) {
    this.p.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); this.u.push(...ua, ...ub, ...uc);
    if (col) for (let i = 0; i < 3; i++) this.c.push(col.r, col.g, col.b);
  }
  quad(a, b, c, d, ua, ub, uc, ud, col) { this.tri(a, b, c, ua, ub, uc, col); this.tri(a, c, d, ua, uc, ud, col); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    if (this.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeVertexNormals();
    return g;
  }
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// walls get a little light of their own colour back, or those facing away from the low sun turn black
const lambert = ({ emissiveIntensity, ...o }) => { const m = new THREE.MeshLambertNodeMaterial(o); m.emissiveIntensity = (emissiveIntensity || 0) * 0.6; return m; };
export const WALL_GAP = 5.6; // half carriageway 3.4 + gravel shoulder 1.1 + balcony 0.9 + margin

// ---------- footprints ----------
const inside = (x, y, p) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < p[i][0] + (y - p[i][1]) / (p[j][1] - p[i][1]) * (p[j][0] - p[i][0])) c = !c;
  return c;
};
const centroid = p => p.reduce((a, q) => [a[0] + q[0] / p.length, a[1] + q[1] / p.length], [0, 0]);
// metres from the road centreline to the nearest wall (negative when the road runs through)
export function roadClearance(road, poly) {
  const [cx, cy] = centroid(poly), R = Math.max(...poly.map(q => Math.hypot(q[0] - cx, q[1] - cy))) + WALL_GAP + 2;
  let gap = Infinity, away = [1, 0];
  for (let i = 0; i < road.n; i++) {
    const x = road.x[i], y = road.y[i];
    if (Math.abs(x - cx) > R || Math.abs(y - cy) > R) continue;
    let d = Infinity;
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const [ax, ay] = poly[a], dx = poly[b][0] - ax, dy = poly[b][1] - ay;
      const t = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      d = Math.min(d, Math.hypot(x - ax - dx * t, y - ay - dy * t));
    }
    if (inside(x, y, poly)) d = -d;
    if (d < gap) { gap = d; const l = Math.hypot(cx - x, cy - y) || 1; away = [(cx - x) / l, (cy - y) / l]; }
  }
  return { gap, away };
}
// keep a building off the road: slide it back first, then trim it, and drop it only as a last resort
function fitBesideRoad(road, poly) {
  for (let scale = 1; scale > 0.45; scale *= 0.85) {
    const [cx, cy] = centroid(poly);
    let p = poly.map(([x, y]) => [cx + (x - cx) * scale, cy + (y - cy) * scale]), moved = 0;
    for (let k = 0; k < 8 && moved <= 8; k++) {
      const { gap, away } = roadClearance(road, p);
      if (gap >= WALL_GAP) return p;
      const step = Math.min(WALL_GAP - gap + 0.1, 2);
      p = p.map(([x, y]) => [x + away[0] * step, y + away[1] * step]); moved += step;
    }
  }
  return null;
}
// local frame aligned with the longest wall, and the footprint split into rectangular wings
function analyse(p) {
  let ang = 0, best = 0;
  p.forEach((a, i) => { const b = p[(i + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l > best) { best = l; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } });
  const c = Math.cos(ang), s = Math.sin(ang), local = p.map(([x, y]) => [x * c + y * s, -x * s + y * c]);
  const world = (u, v) => [u * c - v * s, u * s + v * c];
  const lines = k => local.map(q => q[k]).sort((a, b) => a - b).reduce((out, v) => { if (!out.length || v - out[out.length - 1] > 1.6) out.push(v); else out[out.length - 1] = (out[out.length - 1] + v) / 2; return out; }, []);
  const us = lines(0), vs = lines(1), box = [us[0], vs[0], us[us.length - 1], vs[vs.length - 1]];
  const nu = us.length - 1, nv = vs.length - 1;
  let wings = [box];
  if (nu > 0 && nv > 0 && nu <= 9 && nv <= 9) {
    const full = [], done = new Set();
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) if (inside((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2, local)) full[i * 16 + j] = true;
    const found = [];
    for (let round = 0; round < 5; round++) {
      let pick = null, score = 0;
      for (let i0 = 0; i0 < nu; i0++) for (let j0 = 0; j0 < nv; j0++) for (let i1 = i0; i1 < nu; i1++) for (let j1 = j0; j1 < nv; j1++) {
        let ok = true, fresh = 0;
        for (let i = i0; i <= i1 && ok; i++) for (let j = j0; j <= j1; j++) {
          if (!full[i * 16 + j]) { ok = false; break; }
          if (!done.has(i * 16 + j)) fresh += (us[i + 1] - us[i]) * (vs[j + 1] - vs[j]);
        }
        if (!ok || fresh < 8) continue;
        const sc = fresh + 0.15 * (us[i1 + 1] - us[i0]) * (vs[j1 + 1] - vs[j0]);
        if (sc > score) { score = sc; pick = [i0, j0, i1, j1]; }
      }
      if (!pick) break;
      const [i0, j0, i1, j1] = pick;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) done.add(i * 16 + j);
      found.push([us[i0], vs[j0], us[i1 + 1], vs[j1 + 1]]);
    }
    if (found.length) wings = found;
  }
  return { local, world, wings, box };
}

export function prepareBuildings(world) {
  world.buildingGrid = new Set();
  world.houses = [];
  for (const b of world.scene.buildings) {
    const p = fitBesideRoad(world.road, b.p);
    if (!p) continue;
    const [ox, oy] = centroid(b.p), look = (STREET[world.id] || []).find(o => Math.hypot(o.at[0] - ox, o.at[1] - oy) < 1.5);
    const village = (AREAS[world.id] || []).find(o => Math.hypot(o.at[0] - ox, o.at[1] - oy) < o.r);
    const local = village && village.looks[Math.abs(Math.round(ox * 7 + oy * 13)) % village.looks.length];
    world.houses.push({ ...b, p, look, villageLook: local && { ...local, shop: !!(b.n || b.a) }, ...analyse(p) });
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    for (let x = Math.min(...xs) - 3; x <= Math.max(...xs) + 3; x += 3) for (let y = Math.min(...ys) - 3; y <= Math.max(...ys) + 3; y += 3)
      if (inside(x, y, p) || [[3, 0], [-3, 0], [0, 3], [0, -3]].some(([a, c]) => inside(x + a, y + c, p))) world.buildingGrid.add(Math.round(x / 6) + ',' + Math.round(y / 6));
  }
  // stretches of road with houses close by
  const built = [], { road } = world;
  for (let s = 0; s < road.length; s += 10) {
    const p = road.at(s);
    let n = 0;
    for (const h of world.houses) { const q = h.p[0]; if (Math.abs(q[0] - p.x) < 45 && Math.abs(q[1] + p.z) < 45) n++; }
    built.push(n >= 3);
  }
  world.village = s => built[clamp(Math.round(s / 10), 0, built.length - 1)];
}

// ---------- textures ----------
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function tinted(g, img, colour, w, h, crop = 1) {
  g.drawImage(img, 0, 0, img.width * crop, img.height * crop, 0, 0, w, h);
  g.globalCompositeOperation = 'multiply'; g.fillStyle = colour; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';
}
// one bay (3.2 m) by one storey (2.9 m)
function facade(tex, { wall, wood, style, shutters }) {
  return canvasTex(256, 232, g => {
    const r = rng(style * 31 + (wood ? 7 : 3));
    tinted(g, wood ? tex.planks.img : tex.plaster.img, wall, 256, 232, wood ? 1 : 0.6);
    if ((style === 3 || shutters) && !wood) { g.globalAlpha = 0.85; g.fillStyle = wall; g.fillRect(0, 0, 256, 232); g.globalAlpha = 1; }
    const glass = (x, y, w, h) => {
      const gr = g.createLinearGradient(x, y, x + w * 0.7, y + h); gr.addColorStop(0, '#a9bfd1'); gr.addColorStop(0.4, '#34475a'); gr.addColorStop(1, '#10161e');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(235,225,205,.35)'; g.fillRect(x, y, w * 0.18, h); g.fillRect(x + w * 0.82, y, w * 0.18, h); // curtains
    };
    const frame = (x, y, w, h, col) => {
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - 8, y - 8, w + 18, h + 20); // reveal shadow
      g.fillStyle = col; g.fillRect(x - 7, y - 7, w + 14, h + 14); glass(x, y, w, h);
      g.fillStyle = col; g.fillRect(x + w / 2 - 3, y, 6, h); g.fillRect(x, y + h * 0.36, w, 4);
      g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(x, y, w, 5);
    };
    if (style === 0) { // shuttered farmhouse window
      for (const sx of [34, 188]) { g.fillStyle = shutters || (wood ? '#3d5a3a' : '#6b4426'); g.fillRect(sx, 52, 34, 124); g.fillStyle = 'rgba(0,0,0,.28)'; for (let y = 58; y < 172; y += 9) g.fillRect(sx + 4, y, 26, 3); }
      frame(78, 52, 100, 124, '#ece6d8');
    } else if (style === 1) { // painted surround, typical Ladin houses
      g.fillStyle = wood ? '#d9cdb2' : '#b98d5e'; g.fillRect(58, 32, 140, 170); frame(76, 50, 104, 134, '#f2eee4');
    } else if (style === 3) { // plain window
      frame(80, 56, 96, 112, wood ? '#4a2f1d' : '#7a6a5a');
    } else { // wide hotel glazing
      frame(34, 46, 188, 142, wood ? '#4a2f1d' : '#e6e1d4'); g.fillStyle = wood ? '#4a2f1d' : '#e6e1d4'; g.fillRect(96, 46, 6, 142); g.fillRect(156, 46, 6, 142);
    }
    g.fillStyle = '#4b3220'; g.fillRect(58, 188, 140, 14);
    if (style < 2) for (let i = 0; i < 90; i++) { g.fillStyle = i % 3 ? ['#c5222c', '#d8434b', '#b3122a'][i % 3] : '#3f7a35'; g.beginPath(); g.arc(62 + r() * 132, 184 + r() * 11, 2 + r() * 4, 0, 7); g.fill(); }
  });
}
// ground floor: stone plinth, door or shop glazing
function groundFloor(tex, door, wall = '#e9e2d3') {
  return canvasTex(256, 232, g => {
    tinted(g, tex.plaster.img, wall, 256, 232, 0.6);
    tinted2(g, tex.stone.img, 0, 196, 256, 36);
    const gr = g.createLinearGradient(0, 40, 200, 232); gr.addColorStop(0, '#8ba3b8'); gr.addColorStop(0.45, '#27333f'); gr.addColorStop(1, '#0f141a');
    if (door) { g.fillStyle = '#5a3a22'; g.fillRect(72, 48, 112, 184); g.fillStyle = gr; g.fillRect(84, 62, 40, 150); g.fillRect(132, 62, 40, 150); g.fillStyle = '#d8b36a'; g.fillRect(120, 136, 5, 24); g.fillRect(131, 136, 5, 24); }
    else { g.fillStyle = '#3f2a1b'; g.fillRect(22, 50, 212, 150); g.fillStyle = gr; g.fillRect(32, 60, 192, 132); g.fillStyle = '#3f2a1b'; g.fillRect(124, 60, 7, 132); g.fillStyle = 'rgba(255,214,140,.22)'; g.fillRect(32, 130, 192, 62); }
  });
}
function tinted2(g, img, x, y, w, h) { g.drawImage(img, 0, 0, img.width, img.height * h / w, x, y, w, h); g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, y, w, h); }
// carved wooden balcony front, 1 m wide
const balconyTex = tex => canvasTex(128, 128, g => {
  tinted(g, tex.planks.img, '#c9986a', 128, 128, 0.5);
  g.globalCompositeOperation = 'destination-out';
  for (let x = 8; x < 128; x += 22) { g.fillRect(x, 30, 7, 70); g.beginPath(); g.arc(x + 3.5, 62, 7, 0, 7); g.fill(); }
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(40,20,8,.55)'; g.fillRect(0, 0, 128, 12); g.fillRect(0, 116, 128, 12);
});
const latticeTex = () => canvasTex(128, 128, g => {
  g.fillStyle = '#ece9e0'; g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'destination-out';
  for (let x = 16; x < 128; x += 32) for (let y = 36; y < 110; y += 32) { g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x + 12, y); g.lineTo(x, y + 12); g.lineTo(x - 12, y); g.fill(); }
  g.globalCompositeOperation = 'source-over';
});
const glassRailTex = () => canvasTex(128, 128, g => {
  g.fillStyle = '#26333d'; g.fillRect(0, 8, 128, 120); g.fillStyle = 'rgba(200,220,235,.25)'; g.fillRect(6, 14, 40, 108); g.fillStyle = '#b9bcbd'; g.fillRect(0, 0, 128, 10);
});
const slateTex = tex => canvasTex(512, 512, g => {
  g.filter = 'grayscale(1) brightness(1.55) contrast(1.15)'; g.drawImage(tex.roof.img, 0, 0, 512, 512);
});
const signTex = name => canvasTex(512, 72, g => {
  g.fillStyle = '#3b2616'; g.fillRect(0, 0, 512, 72); g.strokeStyle = '#d9b45f'; g.lineWidth = 4; g.strokeRect(5, 5, 502, 62);
  g.fillStyle = '#f4e3b5'; g.font = '600 40px Georgia,serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, 256, 38, 480);
}, false);

export function addBuildings(scene, world, tex, photos) {
  const r = rng(303), { road } = world;
  const bank = (map, lift = 0.22) => ({ soup: new Soup(), mat: lambert({ map, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: lift }) }); // lifts shaded walls
  const plasters = ['#f6f1e4', '#efdcb4', '#e6e9e2', '#e3bd9a', '#d8dfd0', '#f1cf8f'];
  const walls = plasters.map((wall, i) => bank(facade(tex, { wall, style: [0, 1, 0, 1, 2, 0][i] })));
  const woods = [['#c08a5c', 0], ['#8d6040', 0], ['#a9764c', 2]].map(([wall, style]) => bank(facade(tex, { wall, wood: true, style })));
  const ground = [bank(groundFloor(tex, true)), bank(groundFloor(tex, false))];
  const slate = slateTex(tex);
  const roof = { soup: new Soup(), mat: lambert({ map: slate, vertexColors: true, side: THREE.DoubleSide, normalMap: tex.roofNormal.t }) };
  tex.roofNormal.t.wrapS = tex.roofNormal.t.wrapT = THREE.RepeatWrapping;
  const balcony = { soup: new Soup(), mat: lambert({ map: balconyTex(tex), alphaTest: 0.5, side: THREE.DoubleSide }) };
  const trim = new Soup(), trimCol = new THREE.Color('#4a2f1d'), stone = new THREE.Color('#9d968a'), white = new THREE.Color('#ece7da'), clock = new THREE.Color('#2a2d33'), flower = new THREE.Color('#b51f28');
  const palette = ['#4a3a32', '#6e332a', '#494c53', '#7a402e', '#3b3e44'].map(c => new THREE.Color(c));

  function roofColour([x, y]) {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL), photo = photos.get(i + ',' + j);
    if (!photo) return null;
    photo.d ||= pixels(photo.img, 1024, 1024);
    const px = clamp(((x - i * CELL) * 2) | 0, 3, 1020), py = clamp(((CELL - (y - j * CELL)) * 2) | 0, 3, 1020);
    let R = 0, G = 0, B = 0;
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const k = ((py + a * 2) * 1024 + px + b * 2) * 4; R += photo.d[k] / 25; G += photo.d[k + 1] / 25; B += photo.d[k + 2] / 25; }
    if ((R > 235 && G > 235) || (G > R * 1.08 && G > B)) return null; // no photo, or we hit grass
    return new THREE.Color().setRGB(R / 255, G / 255, B / 255, THREE.SRGBColorSpace).multiplyScalar(1.35);
  }

  // buildings with a known look get their own materials, shared between equal colours
  const made = new Map(), extra = (key, make) => { if (!made.has(key)) made.set(key, make()); return made.get(key); };
  const paint = (wall, shutters) => extra('w' + wall + shutters, () => bank(facade(tex, { wall, style: shutters ? 0 : 3, shutters }), 0.55));
  const clad = (wall, shutters) => extra('t' + wall + shutters, () => bank(facade(tex, { wall, wood: true, style: shutters ? 0 : 3, shutters }), 0.3));
  const rails = kind => extra('r' + kind, () => ({ soup: new Soup(), mat: lambert({ map: kind === 'lattice' ? latticeTex() : glassRailTex(), alphaTest: 0.5, side: THREE.DoubleSide }) }));
  const blooms = new Map();
  // Houses near the road get windows built out from plain walls, so the sun gives them depth.
  const plain = (map, colour, lift) => canvasTex(256, 232, g => { if (MAX) g.filter = `brightness(${lift})`; tinted(g, map, colour, 256, 232, 0.6); });
  // the matching surface relief, cut the same way as the picture
  const relief = (b, n) => { if (MAX && n) { const t = n.t.clone(); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.6, 0.6); t.offset.set(0, 0.4); b.mat.userData.normal = t; } return b; };
  const render = colour => extra('p' + colour, () => relief(bank(plain(tex.plaster.img, colour, 1.45), 0.3), tex.plasterNormal));
  const lighter = colour => '#' + new THREE.Color(colour).offsetHSL(-0.012, 0, 0.05).getHexString();
  const boards = colour => extra('b' + colour, () => relief(bank(plain(tex.planks.img, MAX ? lighter(colour) : colour, 1.6), MAX ? 0.34 : 0.22), tex.planksNormal));
  const panes = { soup: new Soup(), mat: new THREE.MeshStandardNodeMaterial({ color: MAX ? '#7d8ea3' : '#27384a', roughness: MAX ? 0.03 : 0.08, metalness: MAX ? 0.92 : 0.75, side: THREE.DoubleSide }) };
  panes.mat.userData.mirror = true;
  const colours = new Map(), tone = hex => colours.get(hex) || colours.set(hex, new THREE.Color(hex)).get(hex);
  const uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  // geraniums: a loose heap of small leaves and petals along a box or a rail
  function blossom(at, u0, u1, y, out, colour) {
    const petals = [colour, colour.clone().multiplyScalar(0.7), tone('#3f7a35'), tone('#2c5a26')];
    for (let i = 0, n = (u1 - u0) * 130 | 0; i < n; i++) {
      const u = u0 + r() * (u1 - u0), h = y + r() * r() * 0.22 - r() * 0.05, d = out + (r() - 0.5) * 0.16, k = 0.025 + r() * 0.03, col2 = petals[r() * 4 | 0];
      trim.tri(at(u - k, h, d), at(u + k, h + (r() - 0.5) * k, d + (r() - 0.5) * k), at(u + (r() - 0.5) * k, h + k * 1.6, d), [0, 0], [1, 0], [0, 1], col2);
    }
  }
  // shading worked out once, as soft dark strips: under balconies and eaves, and where walls meet the ground
  const shade = MAX && { soup: new Soup(), mat: new THREE.MeshBasicNodeMaterial({ map: canvasTex(8, 64, g => {
    const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(8,10,18,.62)'); gr.addColorStop(0.35, 'rgba(8,10,18,.28)'); gr.addColorStop(1, 'rgba(8,10,18,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 8, 64);
  }, false), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }) };
  // darkest along the edge p0-p1, gone by the edge p2-p3
  const darken = (p0, p1, p2, p3) => shade.soup.quad(p0, p1, p2, p3, [0, 1], [1, 1], [1, 0], [0, 0]);
  // a board standing `out` metres off the wall, with its four edges so that it casts and catches shadow
  function slab(at, u0, u1, y0, y1, out, colour, back = 0.02) {
    const q = (a, b, c, d) => trim.quad(a, b, c, d, ...uv, colour);
    q(at(u0, y0, out), at(u1, y0, out), at(u1, y1, out), at(u0, y1, out));
    q(at(u0, y1, back), at(u1, y1, back), at(u1, y1, out), at(u0, y1, out));
    q(at(u0, y0, back), at(u1, y0, back), at(u1, y0, out), at(u0, y0, out));
    q(at(u0, y0, back), at(u0, y1, back), at(u0, y1, out), at(u0, y0, out));
    q(at(u1, y0, back), at(u1, y1, back), at(u1, y1, out), at(u1, y0, out));
  }
  // one window: dark glass, a frame and sill standing proud of it, and shutters or flowers where the house has them
  function opening(at, u, y, w, h, { frame, shutter, flowers }) {
    const l = u - w / 2, rt = u + w / 2;
    panes.soup.quad(at(l, y, 0.03), at(rt, y, 0.03), at(rt, y + h, 0.03), at(l, y + h, 0.03), ...uv);
    if (MAX && h < 2) {
      const cloth = tone(['#a9a393', '#978a73', '#b3afa4', '#6f463e'][r() * 4 | 0]), drop = r() < 0.3 ? h * (0.2 + r() * 0.35) : 0;
      for (const [a, b] of [[l, l + w * (0.06 + r() * 0.12)], [rt - w * (0.06 + r() * 0.12), rt]]) trim.quad(at(a, y, 0.04), at(b, y, 0.04), at(b, y + h, 0.04), at(a, y + h, 0.04), ...uv, cloth);
      if (drop) trim.quad(at(l, y + h - drop, 0.045), at(rt, y + h - drop, 0.045), at(rt, y + h, 0.045), at(l, y + h, 0.045), ...uv, cloth);
    }
    slab(at, l - 0.1, l, y, y + h, 0.11, frame);
    slab(at, rt, rt + 0.1, y, y + h, 0.11, frame);
    slab(at, l - 0.14, rt + 0.14, y + h, y + h + 0.13, 0.15, frame);
    slab(at, l - 0.14, rt + 0.14, y - 0.1, y, 0.2, frame);
    slab(at, u - 0.03, u + 0.03, y, y + h, 0.06, frame);
    if (w > 1.7) for (const x of [u - w / 4, u + w / 4]) slab(at, x - 0.03, x + 0.03, y, y + h, 0.06, frame);
    else slab(at, l, rt, y + h * 0.66, y + h * 0.66 + 0.05, 0.06, frame);
    if (shutter) for (const [a, b] of [[l - 0.66, l - 0.14], [rt + 0.14, rt + 0.66]]) slab(at, a, b, y, y + h, 0.07, shutter);
    if (flowers) {
      slab(at, l - 0.08, rt + 0.08, y - 0.3, y - 0.1, 0.3, tone('#4b3220'));
      if (MAX) blossom(at, l - 0.08, rt + 0.08, y - 0.1, 0.3, flowers);
      else for (let x = l; x < rt - 0.1; x += 0.22) slab(at, x, x + 0.18, y - 0.1, y + 0.03 + 0.08 * r(), 0.28 + 0.05 * r(), r() < 0.7 ? flowers : tone('#3f7a35'), 0.14);
    }
  }
  const names = [];
  for (const b of world.houses) {
    let look = b.look;
    const { p, local, wings } = b;
    const n = p.length, c = centroid(p);
    const gs = p.map(([x, y]) => world.height(x, y));
    const g0 = Math.min(...gs) - 0.5, g1 = gs.reduce((a, v) => a + v) / gs.length;
    let area = 0; for (let i = 0; i < n; i++) area += (p[i][0] * p[(i + 1) % n][1] - p[(i + 1) % n][0] * p[i][1]) / 2;
    const ccw = area > 0 ? 1 : -1; area = Math.abs(area);
    const church = b.t === 'church' || b.a === 'place_of_worship', chapel = b.t === 'chapel';
    const shed = !church && !chapel && area < 55, big = area > 180;
    if (!look && !shed && !church && !chapel) look = b.villageLook;
    const floors = look?.floors || +b.l || (shed ? 1 : big ? 3 + (r() < 0.25 ? 1 : 0) : 2 + (r() < 0.3 ? 1 : 0));
    const eave = g1 + (church ? 10 : chapel ? 5 : shed ? 2.7 : floors * 2.9);
    const rd = road.near(c[0], c[1]);
    const hotel = big && !church && (b.t === 'hotel' || !!b.n || r() < 0.4);
    const plaster = walls[church || chapel ? 0 : r() * walls.length | 0];
    const timber = woods[r() * woods.length | 0];
    let upper = shed ? timber : !church && !chapel && r() < 0.5 ? timber : plaster;
    let split = shed || church || chapel ? eave : upper === timber ? g1 + Math.max(1, floors - 1 - (r() < 0.4 ? 1 : 0)) * 2.9 : eave;
    let base = shed ? timber : hotel || (rd && b.a) ? ground[1] : plaster, main = plaster;
    if (look) {
      main = paint(look.wall, look.shutters);
      upper = look.wood ? clad(look.wood, look.shutters) : main;
      split = look.wood ? g1 + Math.min(look.plaster, floors - 1) * 2.9 : eave;
      base = look.shop ? extra('g' + look.wall, () => bank(groundFloor(tex, false, look.wall), 0.55)) : main;
    }
    const P = (x, y, h) => V(x, h, -y);
    const detailed = rd && rd.d < 70 && rd.i > 300 && rd.i < 1020 && !shed && !church && !chapel;
    let windows;
    if (detailed) {
      const wall = look?.wall || plasters[r() * plasters.length | 0], wood = look ? look.wood : upper === timber ? ['#a9704a', '#7c5236', '#8f603f'][r() * 3 | 0] : null;
      main = render(wall);
      upper = wood ? boards(wood) : main;
      split = wood ? g1 + (look ? Math.min(look.plaster, floors - 1) : Math.max(1, floors - 1 - (r() < 0.4 ? 1 : 0))) * 2.9 : eave;
      base = main;
      const shop = look ? look.shop : hotel || !!b.a;
      windows = {
        shop, wide: hotel,
        frame: tone(wood && r() < 0.5 ? '#5a3a26' : '#ece6d8'),
        shutter: look ? look.shutters && tone(look.shutters) : !hotel && r() < 0.5 ? tone(r() < 0.5 ? '#3f6b48' : '#6b4426') : null,
        flowers: look ? look.flowers && tone(look.flowers) : r() < 0.6 ? tone('#c0222c') : null
      };
    }

    // walls around the real outline
    let longest = 0, front = null;
    for (let i = 0; i < n; i++) {
      const a = p[i], e = p[(i + 1) % n], dx = e[0] - a[0], dy = e[1] - a[1], len = Math.hypot(dx, dy);
      if (len < 0.4) continue;
      const nx = dy / len * ccw, ny = -dx / len * ccw; // outward
      const bays = len < 2.2 || church ? len / 32 : Math.max(1, Math.round(len / 3.2));
      const band = (set, lo, hi, u = bays, at = g1) => set.soup.quad(P(a[0], a[1], lo), P(e[0], e[1], lo), P(e[0], e[1], hi), P(a[0], a[1], hi), [0, (lo - at) / 2.9], [u, (lo - at) / 2.9], [u, (hi - at) / 2.9], [0, (hi - at) / 2.9]);
      // stone plinth takes up the slope of the ground
      trim.quad(P(a[0] + nx * 0.06, a[1] + ny * 0.06, g0), P(e[0] + nx * 0.06, e[1] + ny * 0.06, g0), P(e[0] + nx * 0.06, e[1] + ny * 0.06, g1 + 0.25), P(a[0] + nx * 0.06, a[1] + ny * 0.06, g1 + 0.25), [0, 0], [1, 0], [1, 1], [0, 1], stone);
      if (!shed && !church && !chapel) {
        const door = len > 6 && r() < 0.5;
        band(door && !detailed && base !== ground[1] ? ground[0] : base, g1, g1 + 2.9, bays, g1);
        if (split > g1 + 2.9) band(main, g1 + 2.9, split);
      } else band(upper, g1, split);
      if (split < eave) { band(upper, split, eave); trim.quad(P(a[0] + nx * 0.08, a[1] + ny * 0.08, split - 0.12), P(e[0] + nx * 0.08, e[1] + ny * 0.08, split - 0.12), P(e[0] + nx * 0.08, e[1] + ny * 0.08, split + 0.12), P(a[0] + nx * 0.08, a[1] + ny * 0.08, split + 0.12), [0, 0], [1, 0], [1, 1], [0, 1], trimCol); }
      // timber balconies with flower boxes on the sunny sides
      const toRoad = rd ? (road.x[rd.i] - a[0]) * nx + (road.y[rd.i] - a[1]) * ny > 0 || -(road.tx[rd.i] * nx + road.ty[rd.i] * ny) > 0.6 : false;
      if (!shed && !church && !chapel && len > 5 && look?.balc !== 'none' && (nx * 0.55 - ny * 0.52 > 0.05 || (look && toRoad))) {
        const rail = look && look.balc !== 'wood' ? rails(look.balc) : balcony;
        let bloom = flower;
        if (look) bloom = look.flowers ? blooms.get(look.flowers) || blooms.set(look.flowers, new THREE.Color(look.flowers)).get(look.flowers) : null;
        for (let f = 1; f < floors; f++) {
          const y = g1 + f * 2.9, at = (t, o, h) => P(a[0] + dx * t + nx * o, a[1] + dy * t + ny * o, h), m = 0.6 / len;
          const carved = MAX && detailed && rail === balcony;
          if (carved) {
            const wood = tone('#6b4228'), edge = tone('#4a2c19'), out = (u, v, d) => P(a[0] + dx * u / len + nx * d, a[1] + dy * u / len + ny * d, v);
            slab(out, 0.6, len - 0.6, y + 0.94, y + 1.04, 0.92, edge, 0.78);
            slab(out, 0.6, len - 0.6, y - 0.14, y + 0.08, 0.9, edge, 0.74);
            for (let u = 0.68; u < len - 0.68; u += 0.17) { slab(out, u, u + 0.09, y + 0.08, y + 0.94, 0.87, wood, 0.83); slab(out, u - 0.012, u + 0.102, y + 0.38, y + 0.62, 0.885, wood, 0.82); }
            for (let u = 0.8; u < len - 0.8; u += 2.4) slab(out, u, u + 0.14, y - 0.36, y - 0.14, 0.62, edge, 0);
          } else rail.soup.quad(at(m, 0.85, y), at(1 - m, 0.85, y), at(1 - m, 0.85, y + 1), at(m, 0.85, y + 1), [0, 0], [len - 1.2, 0], [len - 1.2, 1], [0, 1]);
          for (const t of [m, 1 - m]) rail.soup.quad(at(t, 0, y), at(t, 0.85, y), at(t, 0.85, y + 1), at(t, 0, y + 1), [0, 0], [0.85, 0], [0.85, 1], [0, 1]);
          trim.quad(at(m, 0, y), at(1 - m, 0, y), at(1 - m, 0.88, y), at(m, 0.88, y), [0, 0], [1, 0], [1, 1], [0, 1], trimCol);
          if (carved && bloom) blossom((u, v, d) => P(a[0] + dx * u / len + nx * d, a[1] + dy * u / len + ny * d, v), 0.65, len - 0.65, y + 1.04, 0.95, bloom);
          else if (bloom && rd && rd.d < 90) trim.quad(at(m, 0.95, y + 0.9), at(1 - m, 0.95, y + 0.9), at(1 - m, 0.95, y + 1.14), at(m, 0.95, y + 1.14), [0, 0], [1, 0], [1, 1], [0, 1], bloom);
        }
      }
      if (windows && len >= 2.2) {
        const at = (u, y, o) => P(a[0] + dx * u / len + nx * o, a[1] + dy * u / len + ny * o, y);
        const count = Math.max(1, Math.round(len / 3.2)), bay = len / count, door = len > 6 && r() < 0.6 ? r() * count | 0 : -1;
        const w = Math.min(windows.wide ? 1.9 : 1.15, bay - 0.6);
        for (let k = 0; k < count && w > 0.5; k++) {
          const u = (k + 0.5) * bay;
          if (k === door) { opening(at, u, g1 + 0.1, Math.min(1.5, bay - 0.5), 2.3, { frame: tone('#5a3a22') }); continue; }
          if (windows.shop) opening(at, u, g1 + 0.45, Math.min(2.5, bay - 0.45), 1.95, { frame: tone('#3f2a1b') });
          else opening(at, u, g1 + 0.95, w, 1.3, windows);
          for (let f = 1; f < floors; f++) opening(at, u, g1 + f * 2.9 + 0.85, w, 1.4, windows);
        }
      }
      if (MAX && detailed) {
        const at = (t, o, h) => P(a[0] + dx * t + nx * o, a[1] + dy * t + ny * o, h);
        darken(at(0, 0.015, eave), at(1, 0.015, eave), at(1, 0.015, eave - 1.3), at(0, 0.015, eave - 1.3)); // under the eaves
        darken(at(0, 0.075, g1 + 0.25), at(1, 0.075, g1 + 0.25), at(1, 0.075, g1 + 1.1), at(0, 0.075, g1 + 1.1)); // foot of the wall
        darken(at(0, 0.06, g1 + 0.05), at(1, 0.06, g1 + 0.05), at(1, 1.5, g1 + 0.05), at(0, 1.5, g1 + 0.05)); // on the ground beside it
        if (len > 5 && look?.balc !== 'none' && (nx * 0.55 - ny * 0.52 > 0.05 || (look && toRoad))) for (let f = 1; f < floors; f++) {
          const y = g1 + f * 2.9, m = 0.6 / len;
          darken(at(m, 0.075, y), at(1 - m, 0.075, y), at(1 - m, 0.075, y - 1.1), at(m, 0.075, y - 1.1));
        }
      }
      // remember the wall that looks at the road, for a name board
      if (rd && rd.d < 45 && len > 6) {
        const mx = (a[0] + e[0]) / 2, my = (a[1] + e[1]) / 2, toX = road.x[rd.i] - mx, toY = road.y[rd.i] - my;
        const facing = (toX * nx + toY * ny) / (Math.hypot(toX, toY) || 1);
        if (facing > 0.3 && len * facing > longest) { longest = len * facing; front = { mx, my, nx, ny, len }; }
      }
    }
    const label = look ? look.sign || b.n : b.n;
    if (label && front && !church) names.push({ name: label, ...front, y: g1 + 2.95 });

    // ceiling closes any sliver the wings do not cover
    const col = look ? new THREE.Color(look.roof).multiplyScalar(1.35) : roofColour(c) || palette[church ? 1 : r() * palette.length | 0];
    const flat = THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(...q)), []);
    for (const t of flat) roof.soup.tri(P(...p[t[0]], eave - 0.02), P(...p[t[1]], eave - 0.02), P(...p[t[2]], eave - 0.02), [0, 0], [0, 0], [0, 0], col);

    // one gabled roof per wing
    let top = eave;
    wings.forEach(([u0, v0, u1, v1], w) => {
      const alongU = u1 - u0 >= v1 - v0, L = (alongU ? u1 - u0 : v1 - v0) / 2, W = (alongU ? v1 - v0 : u1 - u0) / 2;
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      const Q = (a, s, h) => P(...b.world(alongU ? cu + a : cu + s, alongU ? cv + s : cv + a), h);
      const slope = look?.slope || (church ? 1.25 : shed ? 0.45 : 0.5), rise = W * slope, ridge = eave + rise - w * 0.05, o = shed ? 0.4 : 0.85, low = eave - o * slope;
      top = Math.max(top, ridge);
      for (const side of [-1, 1]) {
        const sl = Math.hypot(W + o, ridge - low);
        roof.soup.quad(Q(-L - o, side * (W + o), low), Q(L + o, side * (W + o), low), Q(L + o, 0, ridge), Q(-L - o, 0, ridge), [0, 0], [(L + o) / 1.3, 0], [(L + o) / 1.3, sl / 2.6], [0, sl / 2.6], col);
        if (MAX && detailed) {
          const zinc = tone('#8b8f91'), beam = tone('#5a3822');
          const bar = (a0, a1, s0, s1, h0, h1, col2) => {
            const c = [[a0, s0], [a1, s0], [a1, s1], [a0, s1]];
            for (let k = 0; k < 4; k++) { const p0 = c[k], p1 = c[(k + 1) % 4]; trim.quad(Q(p0[0], p0[1], h0), Q(p1[0], p1[1], h0), Q(p1[0], p1[1], h1), Q(p0[0], p0[1], h1), ...uv, col2); }
            trim.quad(Q(a0, s0, h0), Q(a1, s0, h0), Q(a1, s1, h0), Q(a0, s1, h0), ...uv, col2);
          };
          for (let a = -L; a <= L; a += 0.9) bar(a - 0.07, a + 0.07, side * W, side * (W + o - 0.05), low - 0.02, low + 0.14, beam);
          bar(-L - o, L + o, side * (W + o), side * (W + o + 0.14), low - 0.2, low - 0.08, zinc);
          for (const a of [-L + 0.25, L - 0.25]) bar(a - 0.05, a + 0.05, side * (W + 0.02), side * (W + 0.12), g1, low - 0.1, zinc);
        }
        // fascia boards
        trim.quad(Q(-L - o, side * (W + o), low - 0.22), Q(L + o, side * (W + o), low - 0.22), Q(L + o, side * (W + o), low), Q(-L - o, side * (W + o), low), [0, 0], [1, 0], [1, 1], [0, 1], trimCol);
        for (const end of [-1, 1]) trim.quad(Q(end * (L + o), side * (W + o), low - 0.2), Q(end * (L + o), 0, ridge - 0.2), Q(end * (L + o), 0, ridge + 0.04), Q(end * (L + o), side * (W + o), low + 0.04), [0, 0], [1, 0], [1, 1], [0, 1], trimCol);
      }
      for (const end of [-1, 1]) upper.soup.tri(Q(end * L, -W, eave), Q(end * L, W, eave), Q(end * L, 0, ridge), [0, (eave - g1) / 2.9], [W / 1.6, (eave - g1) / 2.9], [W / 3.2, (ridge - g1) / 2.9]);
      if (!shed && !church && w === 0) for (let k = 0; k < (big ? 2 : 1); k++) {
        const a = (k ? 0.45 : -0.35) * L, s = W * 0.35, hi = ridge + 0.6, lo = eave;
        const c4 = [[-.35, -.35], [.35, -.35], [.35, .35], [-.35, .35]];
        for (let e = 0; e < 4; e++) { const x = c4[e], y = c4[(e + 1) % 4]; trim.quad(Q(a + x[0], s + x[1], lo), Q(a + y[0], s + y[1], lo), Q(a + y[0], s + y[1], hi), Q(a + x[0], s + x[1], hi), [0, 0], [1, 0], [1, 1], [0, 1], stone); }
      }
    });

    // church tower with clock faces and a needle spire
    if (church || chapel) {
      const [u0, v0, u1, v1] = b.box, big2 = church ? 1 : 0.45, s = 2.6 * big2, th = g1 + 30 * big2;
      const spots = [[u1 + s, (v0 + v1) / 2], [u0 - s, (v0 + v1) / 2], [(u0 + u1) / 2, v1 + s]].map(q => ({ q, gap: roadClearance(road, [[-s, -s], [s, -s], [s, s], [-s, s]].map(([a, d]) => b.world(q[0] + a, q[1] + d))).gap }));
      const [tu, tv] = (spots.find(o => o.gap > WALL_GAP) || spots.sort((a, d) => d.gap - a.gap)[0]).q;
      const Q = (a, d, h) => P(...b.world(tu + a, tv + d), h);
      const ring = k => [[-k, -k], [k, -k], [k, k], [-k, k]];
      const sides = (k, lo, hi, colour) => ring(k).forEach((a, i) => { const e = ring(k)[(i + 1) % 4]; trim.quad(Q(a[0], a[1], lo), Q(e[0], e[1], lo), Q(e[0], e[1], hi), Q(a[0], a[1], hi), [0, 0], [1, 0], [1, 1], [0, 1], colour); });
      sides(s, g0, th, white); sides(s * 1.08, th - 0.3, th + 0.1, stone); sides(s * 1.05, th - 7 * big2, th - 6.6 * big2, stone);
      sides(s * 1.01, th - 5.2 * big2, th - 2.2 * big2, white);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2, ca = Math.round(Math.cos(a)), sa = Math.round(Math.sin(a));
        const face = (w, lo, hi, colour) => trim.quad(Q(ca * s * 1.03 - sa * w, sa * s * 1.03 + ca * w, lo), Q(ca * s * 1.03 + sa * w, sa * s * 1.03 - ca * w, lo), Q(ca * s * 1.03 + sa * w, sa * s * 1.03 - ca * w, hi), Q(ca * s * 1.03 - sa * w, sa * s * 1.03 + ca * w, hi), [0, 0], [1, 0], [1, 1], [0, 1], colour);
        face(0.55 * big2, th - 11 * big2, th - 8 * big2, clock); // belfry openings
        face(0.95 * big2, th - 4.6 * big2, th - 2.7 * big2, clock); // clock
      }
      const spire = new THREE.Color('#6a2f26');
      ring(s * 1.15).forEach((a, i) => { const e = ring(s * 1.15)[(i + 1) % 4]; roof.soup.tri(Q(a[0], a[1], th + 0.1), Q(e[0], e[1], th + 0.1), Q(0, 0, th + 15 * big2), [0, 0], [2, 0], [1, 4], spire); });
    }
  }

  const add = (soup, mat, shadow = true) => { if (!soup.p.length) return; if (shadow) grounded(mat, world.ground); const m = new THREE.Mesh(soup.geometry(), mat); m.castShadow = shadow; m.receiveShadow = true; scene.add(m); };
  [...walls, ...woods, ...ground, roof, balcony, panes, ...made.values()].forEach(s => add(s.soup, s.mat));
  add(trim, lambert({ vertexColors: true, side: THREE.DoubleSide }));
  if (shade) add(shade.soup, shade.mat, false);

  for (const s of names) {
    const w = Math.min(s.len * 0.75, 7.5);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.14), lambert({ map: signTex(s.name.split(' - ')[0]) }));
    m.position.set(s.mx + s.nx * 0.14, s.y, -(s.my + s.ny * 0.14));
    m.rotation.y = Math.atan2(s.nx, -s.ny);
    scene.add(m);
  }
  return names.length;
}


// what the builder expects, made from this project's data
export async function makeHouses(scene, world, tex, taken = new Set()) {
  const R = world.info.road, n = R.length;
  const x = R.map(p => p[0]), y = R.map(p => p[1]), tx = [], ty = [];
  for (let i = 0; i < n; i++) { const a = R[Math.max(0, i - 2)], b = R[Math.min(n - 1, i + 2)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; tx.push((b[0] - a[0]) / l); ty.push((b[1] - a[1]) / l); }
  const road = {
    n, x, y, tx, ty, length: (n - 1) * 2,
    at: s => world.road.at(s),
    near: (px, py) => { let best = 120 ** 2, i = -1; for (let k = 0; k < n; k++) { const d = (x[k] - px) ** 2 + (y[k] - py) ** 2; if (d < best) { best = d; i = k; } } return i < 0 ? null : { d: Math.sqrt(best), i }; }
  };
  // the map's footprints (with kind and name), given the heights measured by laser where there are some
  const measured = new Map(world.info.buildings.map(b => [b.p[0].join(), b.h]));
  const buildings = world.map.buildings.filter(b => !taken.has(`${b.p[0][0]},${b.p[0][1]}`) && Math.abs(b.p[0][0] - 300) < 1100 && Math.abs(b.p[0][1] - 2800) < 900).map(b => {
    const h = measured.get(b.p[0].join());
    return { ...b, l: h && h !== 7.5 ? Math.max(1, Math.min(5, Math.round((h - 1.6) / 2.9))) : b.l };
  });
  const view = { id: 'campolongo', road, height: world.height, scene: { buildings }, ground: world };
  prepareBuildings(view);
  // roof colours are read from the aerial photo under each house
  const photos = new Map(), wanted = new Set(view.houses.map(h => Math.floor(h.p[0][0] / CELL) + ',' + Math.floor(h.p[0][1] / CELL)));
  await Promise.all([...wanted].map(async k => { const [i, j] = k.split(','); try { photos.set(k, { img: await image(`./img/c_${i}_${j}.jpg`) }); } catch {} }));
  addBuildings(scene, view, tex, photos);
  return { houses: view.houses.length };
}
