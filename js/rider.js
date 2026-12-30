// The cyclist, their bike, and the view over the handlebars.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0), X = V(1, 0, 0);
const matte = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0, ...extra });
const gloss = (color, extra) => new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.35, ...extra });

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// smooth solid swept through cross-sections: [position, half-width, half-depth]
function loft(sections, sides = 16) {
  const pos = [], uv = [], idx = [], n = sections.length;
  sections.forEach(([p, a, b], i) => {
    const t = sections[Math.min(n - 1, i + 1)][0].clone().sub(sections[Math.max(0, i - 1)][0]).normalize();
    const side = X.clone().addScaledVector(t, -X.dot(t)); if (side.lengthSq() < 1e-4) side.set(0, 0, 1); side.normalize();
    const other = t.clone().cross(side);
    for (let k = 0; k <= sides; k++) {
      const an = k / sides * Math.PI * 2, q = p.clone().addScaledVector(side, Math.cos(an) * a).addScaledVector(other, Math.sin(an) * b);
      pos.push(q.x, q.y, q.z); uv.push(k / sides, i / (n - 1));
    }
  });
  const W = sides + 1;
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) { const a = i * W + k; idx.push(a, a + 1, a + W + 1, a, a + W + 1, a + W); }
  for (const [i, flip] of [[0, true], [n - 1, false]]) { // end caps
    const c = pos.length / 3, p = sections[i][0]; pos.push(p.x, p.y, p.z); uv.push(0.5, i / (n - 1));
    for (let k = 0; k < sides; k++) { const a = i * W + k; flip ? idx.push(c, a + 1, a) : idx.push(c, a, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
function add(parent, geo, mat, p) {
  const m = new THREE.Mesh(geo, mat); if (p) m.position.copy(p); m.castShadow = true; parent.add(m); return m;
}
const solid = (parent, sections, mat, sides) => add(parent, loft(sections, sides), mat);
const ball = (parent, r, mat, p, sx = 1, sy = 1, sz = 1) => { const m = add(parent, new THREE.SphereGeometry(r, 18, 12), mat, p); m.scale.set(sx, sy, sz); return m; };
const tube = (parent, pts, r, mat, seg = 36) => add(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), seg, r, 10), mat);
function rod(parent, a, b, r, mat, r2 = r) {
  const d = b.clone().sub(a), m = add(parent, new THREE.CylinderGeometry(r2, r, d.length(), 12), mat, a.clone().addScaledVector(d, 0.5));
  m.quaternion.setFromUnitVectors(UP, d.normalize()); return m;
}
// a limb segment of unit length along +y with a muscle profile, stretched between two joints each frame
function segment(parent, profile, mat) {
  const m = add(parent, loft(profile.map(([y, a, b]) => [V(0, y, 0), a, b])), mat);
  m.userData.moves = true;
  m.between = (a, b) => { const d = b.clone().sub(a), l = d.length(); m.position.copy(a); m.scale.set(1, l, 1); m.quaternion.setFromUnitVectors(UP, d.normalize()); };
  return m;
}

// fuse the fixed parts of each group by material, so a rider costs a few dozen draw calls rather than hundreds
function compact(group) {
  const byMat = new Map();
  for (const child of [...group.children]) {
    if (child.isGroup) { compact(child); continue; }
    if (!child.isMesh || child.userData.moves) continue;
    child.updateMatrix();
    const geo = (child.geometry.index ? child.geometry.toNonIndexed() : child.geometry.clone()).applyMatrix4(child.matrix);
    if (!byMat.has(child.material)) byMat.set(child.material, { geos: [], shadow: child.castShadow });
    byMat.get(child.material).geos.push(geo);
    group.remove(child);
  }
  for (const [mat, { geos, shadow }] of byMat) {
    const out = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const all = new Float32Array(geos.reduce((n, g) => n + g.attributes.position.count, 0) * size);
      let at = 0;
      for (const g of geos) { if (g.attributes[name]) all.set(g.attributes[name].array, at); at += g.attributes.position.count * size; }
      out.setAttribute(name, new THREE.BufferAttribute(all, size));
    }
    const m = new THREE.Mesh(out, mat); m.castShadow = shadow; group.add(m);
  }
}
const jerseyTex = colour => canvasTex(512, 512, (g, w, h) => {
  g.fillStyle = colour; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f4f1ea'; g.fillRect(0, h * 0.34, w, h * 0.075);
  g.fillStyle = '#15161a'; g.fillRect(0, h * 0.415, w, h * 0.025); g.fillRect(0, 0, w, h * 0.05);
  // side panels and the three back pockets (u 0.75 is the middle of the back)
  g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(w * 0.45, 0, w * 0.1, h); g.fillRect(w * 0.95, 0, w * 0.05, h); g.fillRect(0, 0, w * 0.05, h);
  g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4;
  for (let i = 0; i < 3; i++) g.strokeRect(w * (0.6 + i * 0.1), h * 0.7, w * 0.1, h * 0.22);
  for (let i = 0; i < 2600; i++) { g.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; g.fillRect(Math.random() * w, Math.random() * h, 2, 3); }
  g.save(); g.translate(w * 0.75, h * 0.25);
  g.fillStyle = '#fff'; g.font = '800 40px system-ui'; g.textAlign = 'center'; g.fillText('CAMPOLONGO', 0, 0, w * 0.34); g.font = '600 24px system-ui'; g.fillText('1875 m', 0, 30);
  g.restore();
});

// wheel with deep carbon rim, tyre with tan wall, hub and bladed spokes; spins about x
function makeWheel(mats, radius = 0.335) {
  const w = new THREE.Group();
  const ring = (r, tubeR, mat) => { const m = add(w, new THREE.TorusGeometry(r, tubeR, 8, 56), mat); m.rotation.y = Math.PI / 2; return m; };
  ring(radius - 0.014, 0.014, mats.tyre); ring(radius - 0.03, 0.006, mats.tan);
  const rim = canvasTex(1024, 64, (g, W, H) => { g.fillStyle = '#16171b'; g.fillRect(0, 0, W, H); g.fillStyle = '#e9e9ec'; g.font = '800 38px system-ui'; for (let i = 0; i < 2; i++) g.fillText('DOLOMITI  50', 90 + i * 512, 46); });
  for (const s of [-1, 1]) {
    const face = add(w, new THREE.RingGeometry(radius - 0.085, radius - 0.032, 64, 1), matte('#ffffff', { map: rim, roughness: 0.45 }));
    // wrap the lettering around the ring
    const p = face.geometry.attributes.position, uv = face.geometry.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, ((Math.atan2(p.getY(i), p.getX(i)) / (Math.PI * 2) + 1) % 1), Math.hypot(p.getX(i), p.getY(i)) > radius - 0.06 ? 1 : 0);
    face.rotation.y = s * Math.PI / 2; face.position.x = s * 0.011;
  }
  rod(w, V(-0.05, 0, 0), V(0.05, 0, 0), 0.016, mats.alloy);
  const pts = [];
  for (let i = 0; i < 20; i++) {
    const a = i / 20 * Math.PI * 2, b = a + (i % 2 ? 0.25 : -0.25), x = i % 2 ? 0.035 : -0.035;
    pts.push(V(x, Math.sin(b) * 0.018, Math.cos(b) * 0.018), V(0, Math.sin(a) * (radius - 0.08), Math.cos(a) * (radius - 0.08)));
  }
  w.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#b9bdc4' })));
  return w;
}
const bikeMats = () => ({ tyre: matte('#141416', { roughness: 0.95 }), tan: matte('#a58258'), alloy: gloss('#aab0b8', { metalness: 0.8 }), carbon: gloss('#17181d', { roughness: 0.38 }), black: matte('#121316') });

// faces -z; g.pedal(crankAngle, wheelAngle) animates it
export function makeCyclist(colour) {
  const g = new THREE.Group(), M = bikeMats();
  const paint = gloss(colour, { roughness: 0.22 }), jersey = matte('#ffffff', { map: jerseyTex(colour) }), sleeve = matte(colour), shorts = matte('#15161b', { roughness: 0.6 });
  const skin = matte('#b98263'), white = matte('#eef0f2'), glove = matte('#22242a'), lens = gloss('#1c2a3a', { metalness: 0.9, roughness: 0.08 }), hair = matte('#3a281b');
  const wheels = [makeWheel(M), makeWheel(M)];
  wheels[0].position.set(0, 0.335, -0.53); wheels[1].position.set(0, 0.335, 0.5); g.add(...wheels);

  // frame
  const bb = V(0, 0.3, 0.09), seatTop = V(0, 0.81, 0.24), headTop = V(0, 0.83, -0.37), headLow = V(0, 0.69, -0.41), rear = V(0, 0.335, 0.5), front = V(0, 0.335, -0.53);
  const bar = (a, b, w, d, mat = paint) => solid(g, [[a, w, d], [a.clone().lerp(b, 0.5), w * 0.82, d * 0.9], [b, w * 0.9, d * 0.95]], mat, 10);
  bar(headLow, bb, 0.026, 0.038); bar(headTop.clone().add(V(0, -0.02, 0)), seatTop.clone().add(V(0, -0.02, 0)), 0.021, 0.022); bar(bb, seatTop, 0.02, 0.028); rod(g, headLow, headTop, 0.027, paint);
  for (const s of [-1, 1]) {
    const dr = rear.clone().add(V(s * 0.062, 0, 0));
    rod(g, bb.clone().add(V(s * 0.03, 0, 0)), dr, 0.014, paint, 0.01); rod(g, seatTop.clone().add(V(s * 0.015, -0.09, 0)), dr, 0.009, paint, 0.008);
    tube(g, [headLow.clone().add(V(s * 0.03, 0, 0)), V(s * 0.052, 0.55, -0.45), front.clone().add(V(s * 0.052, 0, 0))], 0.013, paint, 12); // fork
  }
  rod(g, seatTop, V(0, 0.93, 0.27), 0.013, M.carbon);
  solid(g, [[V(0, 0.935, 0.4), 0.072, 0.022], [V(0, 0.945, 0.31), 0.058, 0.02], [V(0, 0.945, 0.22), 0.025, 0.015], [V(0, 0.94, 0.11), 0.017, 0.012]], M.black, 12);
  // bars with hoods
  rod(g, headTop, V(0, 0.9, -0.375), 0.015, M.carbon); rod(g, V(0, 0.895, -0.37), V(0, 0.905, -0.46), 0.017, M.carbon);
  tube(g, [V(-0.2, 0.905, -0.46), V(0, 0.905, -0.46), V(0.2, 0.905, -0.46)], 0.013, M.carbon, 4);
  for (const s of [-1, 1]) {
    tube(g, [V(s * 0.19, 0.905, -0.46), V(s * 0.21, 0.9, -0.54), V(s * 0.21, 0.83, -0.565), V(s * 0.21, 0.775, -0.52), V(s * 0.21, 0.772, -0.45)], 0.015, M.black, 24);
    solid(g, [[V(s * 0.21, 0.9, -0.52), 0.019, 0.022], [V(s * 0.21, 0.925, -0.56), 0.018, 0.022], [V(s * 0.21, 0.955, -0.575), 0.012, 0.012]], M.black, 10);
    tube(g, [V(s * 0.21, 0.92, -0.57), V(s * 0.21, 0.85, -0.595), V(s * 0.21, 0.8, -0.57)], 0.007, M.alloy, 10);
  }
  // drivetrain: chainrings with teeth, cassette, chain, derailleur
  for (const [r, x] of [[0.1, 0.052], [0.072, 0.045]]) {
    const ring = add(g, new THREE.TorusGeometry(r, 0.006, 4, 60), M.carbon, V(x, bb.y, bb.z)); ring.rotation.y = Math.PI / 2;
    for (let i = 0; i < 30; i++) { const a = i / 30 * Math.PI * 2; add(g, new THREE.BoxGeometry(0.004, 0.009, 0.009), M.alloy, V(x, bb.y + Math.sin(a) * (r + 0.007), bb.z + Math.cos(a) * (r + 0.007))); }
  }
  for (let i = 0; i < 5; i++) { const c = add(g, new THREE.CylinderGeometry(0.058 - i * 0.008, 0.058 - i * 0.008, 0.005, 24), M.alloy, V(0.035 + i * 0.008, rear.y, rear.z)); c.rotation.z = Math.PI / 2; }
  tube(g, [V(0.052, bb.y + 0.1, bb.z), V(0.052, rear.y + 0.055, rear.z), V(0.052, rear.y, rear.z + 0.058), V(0.052, rear.y - 0.14, rear.z + 0.02), V(0.052, bb.y - 0.1, bb.z), V(0.052, bb.y, bb.z - 0.1), V(0.052, bb.y + 0.1, bb.z)], 0.0045, M.alloy, 60);
  rod(g, V(0.064, rear.y - 0.01, rear.z), V(0.064, rear.y - 0.13, rear.z + 0.025), 0.012, M.carbon);
  // bottles in cages, rear light
  for (const [a, b] of [[V(0, 0.42, -0.02), V(0, 0.56, -0.17)], [V(0, 0.46, 0.11), V(0, 0.62, 0.16)]]) { rod(g, a, b, 0.034, white); rod(g, b, b.clone().lerp(a, -0.22), 0.016, sleeve); rod(g, a.clone().lerp(b, 0.35), a.clone().lerp(b, 0.6), 0.036, M.carbon); }
  add(g, new THREE.BoxGeometry(0.03, 0.055, 0.022), matte('#ff2a20', { emissive: '#c01008' }), V(0, 0.82, 0.285));

  // torso: hips to shoulders, chest wider than waist, rounded back
  const hip = V(0, 1.03, 0.25);
  solid(g, [[V(0, 0.985, 0.29), 0.115, 0.09], [V(0, 1.04, 0.24), 0.145, 0.105], [V(0, 1.11, 0.17), 0.132, 0.092]], shorts, 24);
  solid(g, [[V(0, 1.095, 0.185), 0.134, 0.094], [V(0, 1.2, 0.08), 0.14, 0.1], [V(0, 1.3, -0.03), 0.172, 0.113], [V(0, 1.37, -0.11), 0.19, 0.11], [V(0, 1.415, -0.19), 0.15, 0.085], [V(0, 1.435, -0.23), 0.062, 0.055]], jersey, 32);
  // neck, head, face, glasses, helmet
  rod(g, V(0, 1.42, -0.22), V(0, 1.52, -0.3), 0.052, skin, 0.047);
  const head = V(0, 1.565, -0.34);
  ball(g, 0.098, skin, head, 0.92, 1.08, 1); ball(g, 0.094, hair, head.clone().add(V(0, 0.012, 0.022)), 0.95, 0.95, 0.95);
  ball(g, 0.017, skin, head.clone().add(V(0, -0.012, -0.098)));
  for (const s of [-1, 1]) {
    ball(g, 0.024, skin, head.clone().add(V(s * 0.092, -0.005, 0.005)), 0.5, 1.15, 0.8);
    tube(g, [head.clone().add(V(s * 0.093, 0.02, 0.03)), head.clone().add(V(s * 0.08, -0.07, -0.02)), head.clone().add(V(0, -0.108, -0.045))], 0.004, M.black, 12);
  }
  tube(g, [V(-0.092, 1.575, -0.35), V(-0.062, 1.578, -0.425), V(0, 1.58, -0.444), V(0.062, 1.578, -0.425), V(0.092, 1.575, -0.35)], 0.016, lens, 24);
  const shell = [[V(0, 1.6, -0.455), 0.05, 0.02], [V(0, 1.645, -0.42), 0.1, 0.055], [V(0, 1.67, -0.34), 0.118, 0.066], [V(0, 1.655, -0.26), 0.104, 0.062], [V(0, 1.615, -0.2), 0.05, 0.03]];
  solid(g, shell, white, 28);
  for (const x of [-0.058, -0.02, 0.02, 0.058]) tube(g, [V(x * 0.8, 1.665, -0.418), V(x, 1.733 - Math.abs(x) * 0.35, -0.34), V(x, 1.718 - Math.abs(x) * 0.4, -0.262), V(x * 0.7, 1.652, -0.21)], 0.008, M.black, 16); // vents
  solid(g, [[V(0, 1.6, -0.215), 0.085, 0.012], [V(0, 1.625, -0.2), 0.06, 0.012]], paint, 16);
  // arms: sleeve, bare forearm, gloved hand with thumb and fingers on the hood
  for (const s of [-1, 1]) {
    const shoulder = V(s * 0.165, 1.37, -0.17), elbow = V(s * 0.228, 1.14, -0.32), wrist = V(s * 0.212, 0.99, -0.49);
    ball(g, 0.062, sleeve, shoulder);
    solid(g, [[shoulder, 0.058, 0.058], [shoulder.clone().lerp(elbow, 0.55), 0.052, 0.05], [shoulder.clone().lerp(elbow, 0.78), 0.042, 0.042]], sleeve);
    solid(g, [[shoulder.clone().lerp(elbow, 0.76), 0.038, 0.038], [elbow, 0.036, 0.036], [elbow.clone().lerp(wrist, 0.3), 0.039, 0.037], [elbow.clone().lerp(wrist, 0.85), 0.022, 0.022], [wrist, 0.022, 0.02]], skin);
    solid(g, [[wrist, 0.025, 0.022], [V(s * 0.21, 0.962, -0.525), 0.033, 0.019], [V(s * 0.21, 0.952, -0.565), 0.028, 0.015]], glove, 12);
    tube(g, [V(s * 0.19, 0.965, -0.515), V(s * 0.182, 0.935, -0.55), V(s * 0.19, 0.91, -0.56)], 0.011, skin, 8);
    for (let f = 0; f < 3; f++) { const x = s * (0.198 + f * 0.014); tube(g, [V(x, 0.955, -0.563), V(x, 0.938, -0.598), V(x, 0.9, -0.6)], 0.0075, f < 3 ? skin : glove, 8); }
  }
  // legs follow the cranks: shaped thigh in bib shorts, calf, sock and shoe on a pedal
  const legs = [-1, 1].map(side => {
    const foot = new THREE.Group();
    solid(foot, [[V(0, 0.045, 0.085), 0.034, 0.03], [V(0, 0.04, 0.02), 0.044, 0.038], [V(0, 0.027, -0.07), 0.046, 0.028], [V(0, 0.018, -0.14), 0.028, 0.016]], white, 14);
    add(foot, new THREE.BoxGeometry(0.084, 0.012, 0.21), M.black, V(0, -0.006, -0.03));
    add(foot, new THREE.BoxGeometry(0.075, 0.018, 0.075), M.carbon, V(0, -0.022, -0.05));
    tube(foot, [V(-0.04, 0.052, -0.03), V(0, 0.072, -0.02), V(0.04, 0.052, -0.03)], 0.006, sleeve, 8);
    g.add(foot);
    const l = {
      side, foot,
      thigh: segment(g, [[0, 0.075, 0.082], [0.22, 0.082, 0.09], [0.55, 0.067, 0.072], [0.74, 0.056, 0.058]], shorts),
      band: segment(g, [[0.72, 0.059, 0.061], [0.8, 0.055, 0.057]], sleeve),
      knee: segment(g, [[0.78, 0.051, 0.053], [1.0, 0.045, 0.047]], skin),
      shin: segment(g, [[0, 0.044, 0.046], [0.24, 0.05, 0.064], [0.45, 0.042, 0.048], [0.74, 0.028, 0.03]], skin),
      sock: segment(g, [[0.72, 0.03, 0.032], [0.9, 0.028, 0.032], [1.0, 0.03, 0.035]], white),
      cap: ball(g, 0.045, skin, V(0, 0, 0)), crank: new THREE.Group()
    };
    l.cap.userData.moves = true;
    rod(l.crank, V(0, 0, 0), V(0, 0.17, 0), 0.017, M.carbon, 0.012); g.add(l.crank);
    return l;
  });
  const A = 0.43, B = 0.45;
  g.pedal = (crank, wheel) => {
    wheels.forEach(w => w.rotation.x = -wheel);
    for (const l of legs) {
      const a = crank + (l.side > 0 ? Math.PI : 0), pedal = V(l.side * 0.115, bb.y + Math.cos(a) * 0.17, bb.z - Math.sin(a) * 0.17);
      l.crank.position.set(l.side * 0.075, bb.y, bb.z); l.crank.rotation.x = -a;
      const tilt = -0.18 - 0.22 * Math.cos(a - 1.9); // ankle movement through the stroke
      l.foot.position.copy(pedal).add(V(0, 0.03, 0)); l.foot.rotation.x = tilt;
      const ankle = pedal.clone().add(V(0, 0.095, 0.05));
      const top = V(l.side * 0.092, hip.y - 0.01, hip.z - 0.01), d = ankle.clone().sub(top), len = Math.min(d.length(), A + B - 0.001);
      d.normalize();
      const along = (A * A - B * B + len * len) / (2 * len), out = Math.sqrt(Math.max(0, A * A - along * along));
      const fwd = V(0, d.z, -d.y); if (fwd.z > 0) fwd.negate();
      const knee = top.clone().addScaledVector(d, along).addScaledVector(fwd, out);
      for (const m of [l.thigh, l.band, l.knee]) m.between(top, knee);
      for (const m of [l.shin, l.sock]) m.between(knee, ankle);
      l.cap.position.copy(knee);
    }
  };
  compact(g);
  g.pedal(0, 0);
  return g;
}

const tapeTex = () => canvasTex(64, 512, (g, w, h) => {
  g.fillStyle = '#23252b'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#0c0d10'; g.lineWidth = 3;
  for (let y = -w; y < h; y += 17) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + w * 0.55); g.stroke(); }
  for (let i = 0; i < 1400; i++) { g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
});

// handlebars, hands, stem, head unit and front wheel, fixed in front of the camera
export function makeCockpit() {
  const g = new THREE.Group(), M = bikeMats();
  const own = m => { m.fog = false; return m; };
  Object.values(M).forEach(own);
  const tape = own(matte('#ffffff', { map: tapeTex(), roughness: 0.9 })), hoodRubber = own(matte('#1b1c21', { roughness: 0.65 })), skin = own(matte('#c08a6b')), glove = own(matte('#1f2127')), accent = own(matte('#b3232b')), jersey = own(matte('#b3232b'));
  const paint = own(gloss('#b3232b', { roughness: 0.22 }));

  // flat-topped carbon bar with compact drops
  solid(g, [[V(-0.19, 0, 0), 0.012, 0.012], [V(-0.13, 0, 0), 0.02, 0.0095], [V(-0.045, 0, 0), 0.022, 0.011], [V(0, 0, 0), 0.0165, 0.0165], [V(0.045, 0, 0), 0.022, 0.011], [V(0.13, 0, 0), 0.02, 0.0095], [V(0.19, 0, 0), 0.012, 0.012]].map(([p, a, b]) => [p, b, a]), M.carbon, 18);
  const arms = [];
  for (const s of [-1, 1]) {
    const x = v => s * v;
    tube(g, [V(x(0.165), 0, 0), V(x(0.198), 0, -0.012), V(x(0.21), -0.004, -0.05), V(x(0.212), -0.014, -0.085), V(x(0.212), -0.06, -0.108), V(x(0.212), -0.112, -0.085), V(x(0.212), -0.128, -0.035), V(x(0.212), -0.13, 0.03)], 0.0148, tape, 60);
    ball(g, 0.0155, M.alloy, V(x(0.212), -0.13, 0.033), 1, 1, 0.6);
    // brake hood: body rising to a horn, lever blade curving down in front
    solid(g, [[V(x(0.21), -0.006, -0.055), 0.017, 0.019], [V(x(0.211), 0.006, -0.085), 0.019, 0.024], [V(x(0.212), 0.012, -0.11), 0.0165, 0.022], [V(x(0.213), 0.03, -0.128), 0.0125, 0.0165], [V(x(0.213), 0.045, -0.133), 0.007, 0.008]], hoodRubber, 18);
    solid(g, [[V(x(0.213), 0.008, -0.122), 0.007, 0.006], [V(x(0.214), -0.028, -0.138), 0.0085, 0.0045], [V(x(0.214), -0.075, -0.132), 0.008, 0.004], [V(x(0.213), -0.102, -0.112), 0.006, 0.0035]], M.carbon, 10);
    tube(g, [V(x(0.196), -0.008, -0.04), V(x(0.14), -0.02, -0.11), V(x(0.035), -0.085, -0.105), V(x(0.02), -0.16, -0.07)], 0.0028, M.black, 28); // cable

    // arm resting on the hood
    const arm = new THREE.Group(); g.add(arm); arms.push(arm);
    const wrist = V(x(0.224), 0.038, 0.005), knuckle = V(x(0.214), 0.036, -0.082);
    solid(arm, [[wrist, 0.024, 0.017], [wrist.clone().lerp(knuckle, 0.45), 0.031, 0.016], [knuckle, 0.033, 0.0125], [knuckle.clone().add(V(0, -0.004, -0.012)), 0.027, 0.009]], glove, 18);
    solid(arm, [[wrist.clone().add(V(0, 0.001, 0.012)), 0.0262, 0.0192], [wrist.clone().add(V(0, 0, -0.006)), 0.0258, 0.0186]], accent, 18); // cuff
    for (let f = 0; f < 4; f++) {
      const off = (f - 1.5) * 0.0145, len = f === 0 || f === 3 ? 0.9 : 1, out = x(off);
      const base = V(knuckle.x + out, knuckle.y - 0.002 - Math.abs(off) * 0.12, knuckle.z - 0.004);
      const mid = V(base.x, base.y - 0.012 * len, base.z - 0.036 * len), tip = V(base.x - out * 0.1, base.y - 0.046 * len, base.z - 0.038 * len);
      tube(arm, [base, base.clone().lerp(mid, 0.55).add(V(0, 0.006, 0)), mid], 0.0071, glove, 8);
      tube(arm, [mid, mid.clone().lerp(tip, 0.5).add(V(0, 0.002, -0.006)), tip], 0.0063, skin, 10);
      ball(arm, 0.0071, skin, mid); ball(arm, 0.0063, skin, tip);
    }
    const t0 = V(x(0.198), 0.028, -0.025), t1 = V(x(0.183), 0.01, -0.062), t2 = V(x(0.19), -0.008, -0.09);
    solid(arm, [[t0, 0.012, 0.012], [t1, 0.0095, 0.0095]], glove, 10); tube(arm, [t1, t1.clone().lerp(t2, 0.5).add(V(x(-0.004), 0, 0)), t2], 0.0082, skin, 8); ball(arm, 0.0083, skin, t2);
    const elbow = V(x(0.3), -0.055, 0.275);
    solid(arm, [[wrist.clone().add(V(0, 0, 0.008)), 0.0225, 0.0175], [wrist.clone().lerp(elbow, 0.2), 0.025, 0.0215], [wrist.clone().lerp(elbow, 0.62), 0.037, 0.033], [elbow, 0.036, 0.034]], skin, 20);
    solid(arm, [[wrist.clone().lerp(elbow, 0.82), 0.0385, 0.0365], [elbow.clone().add(V(x(0.015), -0.015, 0.06)), 0.044, 0.043]], jersey, 20);
    if (s < 0) { // watch
      const at = wrist.clone().lerp(elbow, 0.14);
      solid(arm, [[at.clone().add(V(0, 0, -0.011)), 0.0252, 0.0208], [at.clone().add(V(0, 0, 0.011)), 0.0258, 0.0215]], M.black, 20);
      add(arm, new THREE.BoxGeometry(0.022, 0.006, 0.024), M.carbon, at.clone().add(V(0, 0.022, 0)));
    }
  }

  // stem, faceplate bolts, spacers, top tube and fork
  solid(g, [[V(0, -0.001, -0.006), 0.026, 0.019], [V(0, -0.012, 0.03), 0.019, 0.015], [V(0, -0.028, 0.095), 0.022, 0.017]], M.carbon, 14);
  for (const x of [-0.017, 0.017]) for (const y of [-0.011, 0.011]) ball(g, 0.0032, M.alloy, V(x, y, -0.024));
  rod(g, V(0, -0.075, 0.098), V(0, -0.022, 0.095), 0.022, M.carbon);
  add(g, new THREE.CylinderGeometry(0.015, 0.019, 0.005, 20), M.carbon, V(0, -0.012, 0.095));
  rod(g, V(0, -0.17, 0.085), V(0, -0.075, 0.098), 0.026, paint);
  solid(g, [[V(0, -0.1, 0.095), 0.022, 0.02], [V(0, -0.2, 0.45), 0.019, 0.02]], paint, 12);
  for (const s of [-1, 1]) tube(g, [V(s * 0.022, -0.17, 0.085), V(s * 0.05, -0.38, 0.02), V(s * 0.052, -0.58, -0.06)], 0.014, paint, 16);
  const wheel = makeWheel(M); wheel.position.set(0, -0.58, -0.06); g.add(wheel);

  // out-front head unit
  tube(g, [V(0.03, -0.004, -0.01), V(0.03, -0.006, -0.055), V(0, 0.002, -0.07)], 0.0055, M.black, 12);
  const c = document.createElement('canvas'); c.width = 320; c.height = 420;
  const ctx = c.getContext('2d'), tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const unit = new THREE.Group(); unit.position.set(0, 0.024, -0.075); unit.rotation.x = -0.62;
  const outline = new THREE.Shape(), W = 0.033, H = 0.044, R = 0.009;
  outline.moveTo(-W + R, -H); outline.lineTo(W - R, -H); outline.quadraticCurveTo(W, -H, W, -H + R); outline.lineTo(W, H - R); outline.quadraticCurveTo(W, H, W - R, H);
  outline.lineTo(-W + R, H); outline.quadraticCurveTo(-W, H, -W, H - R); outline.lineTo(-W, -H + R); outline.quadraticCurveTo(-W, -H, -W + R, -H);
  const body = add(unit, new THREE.ExtrudeGeometry(outline, { depth: 0.01, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 }), M.carbon); body.position.z = -0.01;
  const screen = add(unit, new THREE.PlaneGeometry(0.058, 0.076), new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false }));
  screen.position.z = 0.0028; g.add(unit);

  g.show = ({ watts, speed, grade, cadence, km }) => {
    ctx.fillStyle = '#0b0f15'; ctx.fillRect(0, 0, 320, 420);
    const cell = (value, label, x, y, size, colour = '#fff') => {
      ctx.textAlign = 'center'; ctx.fillStyle = colour; ctx.font = `800 ${size}px system-ui`; ctx.fillText(value, x, y);
      ctx.fillStyle = '#b9c3d3'; ctx.font = '700 27px system-ui'; ctx.fillText(label, x, y + 29);
    };
    cell(watts, 'WATTS', 160, 118, 124, '#f2c14e');
    cell(speed, 'km/h', 82, 244, 80); cell(grade + '%', 'GRADE', 238, 244, 76);
    cell(cadence, 'rpm', 82, 366, 76); cell(km, 'km', 238, 366, 68);
    ctx.fillStyle = '#242b36'; ctx.fillRect(14, 162, 292, 2); ctx.fillRect(14, 286, 292, 2); ctx.fillRect(159, 172, 2, 220);
    tex.needsUpdate = true;
  };
  // sit just above the control panel, whatever the window size
  const half = Math.tan(33 * Math.PI / 180) * 0.6;
  g.place = (panelShare, pedal, effort) => {
    g.position.set(Math.sin(pedal) * 0.004 * effort, (-1 + 2 * panelShare) * half + 0.085, -0.6);
    g.rotation.z = Math.sin(pedal) * 0.012 * effort;
  };
  g.place(0.1, 0, 0);
  compact(g);
  g.traverse(o => { o.castShadow = false; });
  return g;
}
