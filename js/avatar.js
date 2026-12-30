// The whole cyclist, seen from behind: the model made for the Unreal version (its scripts/rider.py), skinned and
// pedalling, with the two wheels apart so that they can turn with the road.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { grounded, light } from './common.js';

const AXLES = { wheel_rear: -0.405, wheel_front: 0.585 }, RADIUS = 0.335;
const LOOP = 3, TURNS = 4; // the pedalling animation: seconds, and turns of the cranks in them

export async function makeAvatar(scene) {
  const loader = new GLTFLoader(), bike = new THREE.Group(), wheels = [];
  // materials that take the hills' and trees' shade like everything else on the road
  const made = new Map(), shaded = m => made.get(m) || made.set(m, grounded(new THREE.MeshStandardNodeMaterial({ color: m.color, roughness: m.roughness, metalness: m.metalness, side: m.side }), { light })).get(m);
  const part = async name => {
    const gltf = await loader.loadAsync(`./assets/rider/${name}.glb`);
    gltf.scene.traverse(o => { if (o.isMesh) { o.material = shaded(o.material); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    bike.add(gltf.scene);
    return gltf;
  };
  const rider = await part('rider'), mixer = new THREE.AnimationMixer(rider.scene);
  mixer.clipAction(rider.animations[0]).play();
  for (const [name, x] of Object.entries(AXLES)) { const w = (await part(name)).scene; w.position.set(x, RADIUS, 0); wheels.push(w); }
  scene.add(bike);
  const forward = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), basis = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);
  return {
    group: bike,
    // on the road at `here`, pointing at `ahead`; crank in radians, rolled in metres
    place(here, ahead, crank, rolled) {
      forward.subVectors(ahead, here).normalize();
      right.crossVectors(forward, UP).normalize();
      up.crossVectors(right, forward);
      bike.position.copy(here);
      bike.quaternion.setFromRotationMatrix(basis.makeBasis(forward, up, right));
      mixer.setTime(crank / (2 * Math.PI) * LOOP / TURNS % LOOP);
      for (const w of wheels) w.rotation.z = -rolled / RADIUS;
    }
  };
}
