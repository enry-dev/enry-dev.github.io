// =====================================================================
// ACTORS.JS — personaggi, armi, oggetti di gioco
// ---------------------------------------------------------------------
//  1. ActorKit      geometrie e materiali condivisi
//  2. Personaggi    (i modelli delle persone sono in humans.js)
//  3. Animazioni    camminata, morte
//  4. Giocatore     modello e armi
//  5. Pedoni        spawn e punti sul marciapiede
//  6. Monete e marker missione
// =====================================================================

// distanza dei pedoni dal centro strada (oltre il bordo carreggiata)
const SIDEWALK_MARGIN = 2.3;

// ---------------------------------------------------------------------
// 1. ACTORKIT
// ---------------------------------------------------------------------
const ActorKit = (() => {
  const cache = new Map();
  const cached = (key, factory) => {
    if (!cache.has(key)) cache.set(key, factory());
    return cache.get(key);
  };
  const pick = list => list[Math.floor(Math.random() * list.length)];

  const material = (color, roughness = 0.82, metalness = 0.02) =>
    cached(`m|${color}|${roughness}|${metalness}`,
      () => new THREE.MeshStandardMaterial({color, roughness, metalness}));
  const vertexMaterial = (roughness = 0.7, metalness = 0.05) =>
    cached(`v|${roughness}|${metalness}`,
      () => new THREE.MeshStandardMaterial({vertexColors: true, roughness, metalness}));

  function place(geometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    if (rx) geometry.rotateX(rx);
    if (ry) geometry.rotateY(ry);
    if (rz) geometry.rotateZ(rz);
    geometry.translate(x, y, z);
    return geometry;
  }
  const box = (w, h, d, ...at) => place(new THREE.BoxGeometry(w, h, d), ...at);
  const ball = (r, ...at) => place(new THREE.SphereGeometry(r, 12, 9), ...at);
  const cyl = (top, bottom, h, ...at) => place(new THREE.CylinderGeometry(top, bottom, h, 12), ...at);

  // fonde più pezzi in una geometria; con "colors" li colora per vertice
  function merge(list, colors) {
    const parts = list.map((g, i) => {
      const part = g.index ? g.toNonIndexed() : g;
      if (colors) {
        const c = new THREE.Color(colors[i]);
        const array = new Float32Array(part.attributes.position.count * 3);
        for (let v = 0; v < array.length; v += 3) { array[v] = c.r; array[v + 1] = c.g; array[v + 2] = c.b; }
        part.setAttribute('color', new THREE.BufferAttribute(array, 3));
      }
      return part;
    });
    const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
    const layout = [['position', 3], ['normal', 3], ['uv', 2]];
    if (colors) layout.push(['color', 3]);
    const result = new THREE.BufferGeometry();
    layout.forEach(([name, size]) => {
      const array = new Float32Array(total * size);
      let offset = 0;
      parts.forEach(g => {
        array.set(g.attributes[name].array, offset);
        offset += g.attributes[name].array.length;
      });
      result.setAttribute(name, new THREE.BufferAttribute(array, size));
    });
    result.computeBoundingSphere();
    return result;
  }

  // pezzi colorati [geometria, colore] fusi in un'unica geometria
  const painted = pieces => merge(pieces.map(p => p[0]), pieces.map(p => p[1]));

  function mesh(parent, geometry, mat, castShadow = true) {
    const m = new THREE.Mesh(geometry, mat);
    m.castShadow = castShadow;
    parent.add(m);
    return m;
  }

  const glowTexture = () => cached('glow', () => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,225,120,0.5)');
    g.addColorStop(1, 'rgba(255,200,60,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  });

  return {cached, pick, material, vertexMaterial, place, box, ball, cyl, merge, painted,
          mesh, glowTexture};
})();

// ---------------------------------------------------------------------
// 2. PERSONAGGI
// ---------------------------------------------------------------------
function randomCharacterLook(overrides) {
  return Humans.randomLook(overrides);
}

// ---------------------------------------------------------------------
// 3. ANIMAZIONI
// ---------------------------------------------------------------------
function animateHumanoid(group, movement, dt) {
  Humans.animate(group, movement, dt);
}

function spawnDeathAnimation(character) {
  scene.updateMatrixWorld(true);
  const fragments = [];

  character.traverse(part => {
    if (!part.isMesh || !part.geometry) return;
    // le parti nascoste (es. arti dell'autista) non devono comparire
    for (let node = part; node && node !== character; node = node.parent) {
      if (!node.visible) return;
    }

    const material = Array.isArray(part.material)
      ? part.material.map(mat => mat.clone())
      : part.material.clone();
    const fragment = new THREE.Mesh(part.geometry, material);
    const worldPosition = new THREE.Vector3();
    const worldQuaternion = new THREE.Quaternion();
    const worldScale = new THREE.Vector3();
    part.getWorldPosition(worldPosition);
    part.getWorldQuaternion(worldQuaternion);
    part.getWorldScale(worldScale);
    fragment.position.copy(worldPosition);
    fragment.quaternion.copy(worldQuaternion);
    fragment.scale.copy(worldScale);
    fragment.castShadow = true;

    const materials = Array.isArray(fragment.material) ? fragment.material : [fragment.material];
    materials.forEach(mat => { mat.transparent = true; });

    const outward = new THREE.Vector3(
      (worldPosition.x - character.position.x) * 0.45 + (Math.random() - 0.5),
      0,
      (worldPosition.z - character.position.z) * 0.45 + (Math.random() - 0.5)
    ).normalize();
    fragments.push({
      mesh: fragment,
      velocity: new THREE.Vector3(outward.x * (1.5 + Math.random() * 2.5), 4 + Math.random() * 3, outward.z * (1.5 + Math.random() * 2.5)),
      spin: new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 10)
    });
    scene.add(fragment);
  });

  deathAnimations.push({fragments, age: 0, duration: 1.45});
}

function updateDeathAnimations(dt) {
  Ragdoll.update(dt);
  for (let i = deathAnimations.length - 1; i >= 0; i--) {
    const animation = deathAnimations[i];
    animation.age += dt;
    const fade = Math.max(0, 1 - Math.max(0, animation.age - 0.8) / 0.65);

    animation.fragments.forEach(fragment => {
      const {mesh, velocity, spin} = fragment;
      velocity.y -= 13 * dt;
      mesh.position.addScaledVector(velocity, dt);
      if (mesh.position.y < 0.12) {                // rimbalzo smorzato
        mesh.position.y = 0.12;
        if (velocity.y < 0) velocity.y *= -0.32;
        const friction = Math.max(0, 1 - dt * 7);
        velocity.x *= friction;
        velocity.z *= friction;
        spin.multiplyScalar(friction);
      }
      mesh.rotation.x += spin.x * dt;
      mesh.rotation.y += spin.y * dt;
      mesh.rotation.z += spin.z * dt;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach(mat => {
        mat.opacity = fade;
        mat.depthWrite = fade > 0.95;
      });
    });

    if (animation.age >= animation.duration) {
      animation.fragments.forEach(fragment => {
        scene.remove(fragment.mesh);
        disposeObjectResources(fragment.mesh, false);
      });
      deathAnimations.splice(i, 1);
    }
  }
}

// ---------------------------------------------------------------------
// 4. GIOCATORE E ARMI
// ---------------------------------------------------------------------
// Aspetto da criminale: giubbotto di pelle, berretto, barba incolta,
// cicatrice, collana d'oro, guanti senza dita e anfibi.
function buildPlayer() {
  player = new THREE.Group();
  const look = Humans.randomLook({
    sex: 'm', age: 'adult', build: 'average', tone: 2, skin: 0xd6a07c,
    hair: 0x1a110c, hairStyle: 'buzz', beard: 'stubble', eyes: 0x4a3018, face: 1, freckles: false,
    top: 'jacket', jacketColor: 0x222227, innerColor: 0x74141b, topColor: 0x222227, stripes: false,
    bottom: 'trousers', pants: 0x2c3029, shoes: 0x141312, shoeStyle: 'boot',
    glasses: false, sunglasses: false, hat: 'beanie', hatColor: 0x23252b, bag: null, watch: false,
    detailed: true,
    height: 1.02, gait: {stride: 1.02, arm: 0.95, sway: 1.1, lean: 0.015}
  });
  Humans.build(player, look);
  player.scale.setScalar(1);
  addCriminalOutfit(player);
  addCriminalHead(player);

  player.position.copy(PLAYER_HOME);
  scene.add(player);
  updatePlayerWeaponMesh();
}

// vestiti e accessori del giocatore
function addCriminalOutfit(group) {
  const {box, ball, cyl, place, painted, mesh, vertexMaterial} = ActorKit;
  const black = 0x0e0e10, silver = 0xb9bec4, bone = 0xd9d4c4, leather = 0x17171b;
  const chest = group.userData.chest;
  const shape = Humans.torsoShape(group.userData.look);
  const front = (x, y, g) => shape.front(x, y, g);
  const back = (x, y, g) => shape.surf(y, Math.PI - Math.asin(x / shape.at(y).w), g)[2];

  const pieces = [];
  // zip aperte, tasche e teschio sulla schiena
  [-1, 1].forEach(s => {
    Humans.span(1.0, 1.36, 9).forEach(y => {
      const x = s * (0.096 + (y - 1.08) * 0.2);
      pieces.push([box(0.007, 0.042, 0.008, x, y, front(x, y, 0.013)), silver]);
    });
    pieces.push([box(0.06, 0.007, 0.012, s * 0.115, 1.17, front(s * 0.115, 1.17, 0.008), 0, s * 0.5, s * 0.6), silver]);
  });
  const bz = back(0, 1.36, 0.012);
  pieces.push(
    [place(new THREE.CylinderGeometry(0.066, 0.066, 0.012, 20), 0, 1.385, bz, Math.PI / 2), bone],
    [box(0.072, 0.046, 0.012, 0, 1.318, bz), bone],
    [ball(0.017, -0.025, 1.385, bz - 0.006), black],
    [ball(0.017, 0.025, 1.385, bz - 0.006), black],
    [box(0.007, 0.03, 0.014, -0.014, 1.31, bz), black],
    [box(0.007, 0.03, 0.014, 0.014, 1.31, bz), black],
    [box(0.21, 0.019, 0.01, 0, 1.268, back(0, 1.268, 0.012), 0, 0, 0.45), bone],
    [box(0.21, 0.019, 0.01, 0, 1.268, back(0, 1.268, 0.012), 0, 0, -0.45), bone]
  );
  mesh(chest, painted(pieces), vertexMaterial(0.5, 0.3), false);

  // collana d'oro con medaglione
  const curve = new THREE.CatmullRomCurve3(Humans.span(-1, 1, 8).map(k => {
    const x = k * 0.062, y = 1.445 + k * k * 0.13;
    return new THREE.Vector3(x, y, front(x, Math.min(y, 1.57), 0.016));
  }));
  mesh(chest, painted([
    [new THREE.TubeGeometry(curve, 28, 0.0055, 6, false), 0xffc83d],
    [place(new THREE.CylinderGeometry(0.022, 0.022, 0.009, 16), 0, 1.425, front(0, 1.425, 0.022), Math.PI / 2), 0xffc83d]
  ]), vertexMaterial(0.22, 0.75), false);

  const limbs = group.userData.limbs;

  // guanti senza dita e orologio
  const glove = painted([
    [place(new THREE.CylinderGeometry(0.031, 0.024, 0.085, 12), 0, 0.004, 0).scale(0.78, 1, 1.66), black],
    [cyl(0.03, 0.03, 0.035, 0, 0.055, 0), leather]
  ]);
  [limbs.leftHand, limbs.rightHand].forEach(hand => mesh(hand, glove, vertexMaterial(0.6, 0.1), false));
  mesh(limbs.rightElbow, painted([
    [cyl(0.034, 0.034, 0.022, 0, -0.232, 0).scale(1, 1, 1.12), 0xffc83d],
    [box(0.01, 0.034, 0.034, 0.035, -0.232, 0), 0x16181c]
  ]), vertexMaterial(0.25, 0.7), false);

  // tasconi sui pantaloni e bordo degli anfibi
  [[-1, limbs.leftLeg, limbs.leftKnee], [1, limbs.rightLeg, limbs.rightKnee]].forEach(([side, leg, knee]) => {
    mesh(leg, painted([
      [box(0.03, 0.12, 0.095, side * 0.072, -0.25, 0), 0x363b32],
      [box(0.036, 0.025, 0.102, side * 0.073, -0.19, 0), 0x1f221d]
    ]), vertexMaterial(0.9));
    mesh(knee, painted([
      [cyl(0.056, 0.059, 0.13, 0, -0.34, 0), black],
      [cyl(0.06, 0.06, 0.018, 0, -0.275, 0), 0x3a3c41]
    ]), vertexMaterial(0.5, 0.2));
    // la scarpa resta l'ultimo elemento del ginocchio
    knee.add(knee.userData.shoe);
  });
}

// cicatrice sulla guancia e orecchino
function addCriminalHead(group) {
  const {box, place, painted, mesh, vertexMaterial} = ActorKit;
  const z = (x, y) => Humans.headPoint(y, frontAngle(x, y), false)[2] + 0.001;
  // angolo (parametro della testa) del punto frontale x
  function frontAngle(x, y) {
    let low = -1.6, high = 1.6;
    for (let i = 0; i < 20; i++) {
      const mid = (low + high) / 2;
      if (Humans.headPoint(y, mid, false)[0] < x) low = mid; else high = mid;
    }
    return (low + high) / 2;
  }
  const scar = (x, y, w, h, tilt) => box(w, h, 0.0025, x, y, z(x, y), 0, x * 9, tilt);
  mesh(group.userData.head, painted([
    [scar(0.047, -0.028, 0.0045, 0.036, -0.38), 0xa4554e],
    [scar(0.044, -0.021, 0.014, 0.0028, -0.38), 0xa4554e],
    [scar(0.050, -0.037, 0.014, 0.0028, -0.38), 0xa4554e],
    [place(new THREE.TorusGeometry(0.009, 0.0022, 6, 14), -0.087, -0.031, -0.012, 0, Math.PI / 2), 0xffc83d]
  ]), vertexMaterial(0.5, 0.3), false);
}

// modelli rivolti verso +z; ogni arma è un'unica mesh in cache
function weaponGeometry(weaponKey) {
  return ActorKit.cached(`weapon|${weaponKey}`, () => {
    const {box, place, painted} = ActorKit;
    const steel = 0x3b424a, black = 0x15171a, grip = 0x262a2f, wood = 0x7a4a26, red = 0xc0242f;
    const pieces = [];
    const part = (size, position, color = steel, tilt = 0) => pieces.push([box(...size, ...position, tilt), color]);
    const barrel = (radius, length, position, color = black) => pieces.push([
      place(new THREE.CylinderGeometry(radius, radius, length, 12), ...position, Math.PI / 2), color]);
    const guard = (z, y) => pieces.push([
      place(new THREE.TorusGeometry(0.075, 0.016, 6, 14), 0, y, z, 0, Math.PI / 2), black]);

    if (weaponKey === 'pistol') {
      part([0.15, 0.13, 0.6], [0, 0.13, 0.2], steel);
      part([0.13, 0.08, 0.5], [0, 0.035, 0.16], black);
      part([0.13, 0.32, 0.17], [0, -0.13, -0.05], grip, 0.22);
      part([0.145, 0.2, 0.1], [0, -0.14, -0.05], wood, 0.22);
      barrel(0.035, 0.08, [0, 0.12, 0.52]);
      part([0.03, 0.04, 0.04], [0, 0.215, 0.45], black);
      [-0.04, 0.04].forEach(x => part([0.025, 0.04, 0.04], [x, 0.215, -0.07], black));
      for (let i = 0; i < 4; i++) part([0.16, 0.1, 0.012], [0, 0.13, -0.02 + i * 0.03], black);
      guard(0.09, -0.05);
    } else if (weaponKey === 'smg') {
      part([0.2, 0.22, 0.6], [0, 0.1, 0.08]);
      part([0.14, 0.34, 0.16], [0, -0.17, -0.08], grip, 0.2);
      part([0.12, 0.42, 0.13], [0, -0.2, 0.24], black, -0.12);
      barrel(0.06, 0.34, [0, 0.1, 0.5], steel);
      barrel(0.035, 0.12, [0, 0.1, 0.73]);
      for (let i = 0; i < 4; i++) barrel(0.068, 0.025, [0, 0.1, 0.42 + i * 0.065]);
      part([0.08, 0.05, 0.4], [0, 0.235, 0.05], black);
      [-0.09, 0.09].forEach(x => part([0.025, 0.04, 0.32], [x, 0.14, -0.36], black));
      part([0.22, 0.2, 0.05], [0, 0.07, -0.52], black);
      guard(0.07, -0.05);
    } else if (weaponKey === 'rifle') {
      part([0.18, 0.2, 0.6], [0, 0.1, 0.02]);
      part([0.17, 0.17, 0.34], [0, 0.09, 0.48], wood);
      part([0.14, 0.34, 0.16], [0, -0.15, -0.1], grip, 0.25);
      part([0.12, 0.2, 0.17], [0, -0.08, 0.24], black, -0.2);
      part([0.12, 0.2, 0.16], [0, -0.23, 0.29], black, -0.42);
      barrel(0.032, 0.5, [0, 0.12, 0.9]);
      barrel(0.05, 0.1, [0, 0.12, 1.12]);
      part([0.025, 0.12, 0.03], [0, 0.19, 0.98], black);
      barrel(0.065, 0.34, [0, 0.31, 0.04], black);
      barrel(0.045, 0.02, [0, 0.31, 0.22], 0x4fb4e8);
      [-0.08, 0.14].forEach(z => part([0.04, 0.08, 0.05], [0, 0.23, z], black));
      part([0.13, 0.15, 0.32], [0, 0.07, -0.42], wood, -0.12);
      part([0.14, 0.24, 0.06], [0, 0.03, -0.58], black);
      guard(0.05, -0.05);
    } else if (weaponKey === 'shotgun') {
      part([0.2, 0.22, 0.46], [0, 0.1, 0]);
      barrel(0.055, 0.84, [0, 0.14, 0.63], steel);
      barrel(0.042, 0.64, [0, 0.04, 0.54]);
      barrel(0.085, 0.28, [0, 0.04, 0.5], wood);
      for (let i = 0; i < 4; i++) barrel(0.092, 0.02, [0, 0.04, 0.41 + i * 0.06], black);
      part([0.025, 0.04, 0.025], [0, 0.215, 1.03], 0xd8b04a);
      part([0.14, 0.3, 0.16], [0, -0.13, -0.14], wood, 0.35);
      part([0.15, 0.2, 0.38], [0, 0.01, -0.4], wood, -0.22);
      for (let i = 0; i < 3; i++) part([0.22, 0.05, 0.05], [0, 0.1, -0.1 + i * 0.1], red);
      guard(0.01, -0.05);
    } else if (weaponKey === 'dynamite') {
      [[0, 0], [0, 0.17], [0.15, 0.085]].forEach(([y, z]) => {
        pieces.push([place(new THREE.CylinderGeometry(0.095, 0.095, 0.56, 12), 0, y, z, 0, 0, Math.PI / 2), red]);
        pieces.push([place(new THREE.CylinderGeometry(0.075, 0.075, 0.585, 12), 0, y, z, 0, 0, Math.PI / 2), 0xd9c9a0]);
      });
      [-0.16, 0.16].forEach(x => part([0.07, 0.36, 0.38], [x, 0.075, 0.085], black));
      pieces.push([place(new THREE.CylinderGeometry(0.018, 0.018, 0.22, 6), -0.34, 0.2, 0.085, 0, 0, 0.8), 0x8b7a5a]);
      pieces.push([ActorKit.ball(0.04, -0.42, 0.28, 0.085), 0xffc23a]);
    } else if (weaponKey === 'medkit') {
      part([0.42, 0.3, 0.34], [0, 0.08, 0.02], 0xe9ecef);
      part([0.08, 0.025, 0.24], [0, 0.08, 0.205], red);
      part([0.025, 0.14, 0.24], [0, 0.08, 0.205], red);
      part([0.22, 0.035, 0.04], [0, 0.25, -0.04], black);
    }
    return pieces.length ? painted(pieces) : null;
  });
}

function createPlayerWeaponMesh(weaponKey) {
  const weapon = new THREE.Group();
  const geometry = weaponGeometry(weaponKey);
  if (geometry) ActorKit.mesh(weapon, geometry, ActorKit.vertexMaterial(0.38, 0.55));

  const muzzlePositions = {
    pistol: [0, 0.1, 0.56],
    smg: [0, 0.1, 0.8],
    rifle: [0, 0.1, 1.18],
    shotgun: [0, 0.1, 1.08],
    dynamite: [0, 0.11, 0.3]
  };
  weapon.userData.muzzlePosition = new THREE.Vector3(...(muzzlePositions[weaponKey] || [0, 0.1, 0.5]));
  weapon.userData.weaponKey = weaponKey;
  Humans.holdWeapon(weapon, null);       // nel palmo, in scala con la mano
  return weapon;
}

function updatePlayerWeaponMesh() {
  if (!player) return;
  if (player.userData.weaponMesh && player.userData.weaponMesh.parent) {
    player.userData.weaponMesh.parent.remove(player.userData.weaponMesh);
  }
  if (currentWeapon === 'unarmed') {
    player.userData.weaponMesh = null;
    return;
  }
  player.userData.weaponMesh = createPlayerWeaponMesh(currentWeapon);
  const leftHand = player.userData.limbs && player.userData.limbs.leftHand;
  if (leftHand) {
    leftHand.add(player.userData.weaponMesh);
    Humans.holdWeapon(player.userData.weaponMesh, player.userData.limbs);
  } else {
    player.add(player.userData.weaponMesh);
  }
  if (player.userData.driving) player.userData.weaponMesh.visible = false;   // cambio arma al volante
}

// ---------------------------------------------------------------------
// 5. PEDONI
// ---------------------------------------------------------------------
function createPedestrianMesh() {
  const look = randomCharacterLook();     // tutte le scelte casuali stanno qui
  const g = new THREE.Group();
  g.userData.isCivilian = true;
  Humans.build(g, look);
  g.scale.setScalar(look.height);          // altezze diverse
  return g;
}

function spawnPedestrians(n) {
  for (let i = 0; i < n; i++) {
    const g = createPedestrianMesh();
    const pos = randomSidewalkPoint();
    g.position.set(pos.x, 0, pos.z);
    scene.add(g);
    const dir = pos.dir + (Math.random() < 0.5 ? 0 : Math.PI);
    pedestrians.push({
      mesh: g,
      dir,
      speed: 1 + Math.random() * 1.2,
      timer: Math.random() * 4,
      sidewalkRoute: pos.sidewalkRoute,
      alive: true
    });
  }
}

function randomRoadPoint() {
  // punto casuale allineato a una "strada" della griglia
  const i = Math.floor(Math.random() * (BLOCKS + 1));
  const alongRoad = (Math.random() - 0.5) * BLOCKS * BLOCK_SIZE * 0.9;
  const pos = -CITY_HALF + i * BLOCK_SIZE;
  if (Math.random() < 0.5) {
    return new THREE.Vector3(pos + (Math.random() - 0.5) * ROAD_WIDTH, 0, alongRoad);
  } else {
    return new THREE.Vector3(alongRoad, 0, pos + (Math.random() - 0.5) * ROAD_WIDTH);
  }
}

// lati del marciapiede disponibili per una strada (nessuno fuori città)
function sidewalkSides(roadIndex) {
  const sides = [];
  if (roadIndex > 0) sides.push(-1);
  if (roadIndex < BLOCKS) sides.push(1);
  return sides;
}

// intervallo percorribile lungo un isolato
function sidewalkRange(blockIndex) {
  const min = -CITY_HALF + blockIndex * BLOCK_SIZE + ROAD_WIDTH / 2 + 0.8;
  return {min, max: min + BLOCK_SIZE - ROAD_WIDTH - 1.6};
}

function makeSidewalkPoint(vertical, roadCenter, side, along) {
  const offset = ROAD_WIDTH / 2 + SIDEWALK_MARGIN;
  const across = roadCenter + side * offset;
  return {
    x: vertical ? across : along,
    z: vertical ? along : across,
    dir: vertical ? 0 : Math.PI / 2,
    sidewalkRoute: {axis: vertical ? 'vertical' : 'horizontal', roadCenter, side, offset}
  };
}

function randomSidewalkPoint() {
  const {pick} = ActorKit;
  for (let attempt = 0; attempt < 40; attempt++) {
    const vertical = Math.random() < 0.5;
    const roadIndex = Math.floor(Math.random() * (BLOCKS + 1));
    const {min, max} = sidewalkRange(Math.floor(Math.random() * BLOCKS));
    const point = makeSidewalkPoint(vertical, -CITY_HALF + roadIndex * BLOCK_SIZE,
      pick(sidewalkSides(roadIndex)), min + Math.random() * (max - min));
    if (!collidesBuilding(point.x, point.z, 0.7)) return point;
  }
  return findNearestSidewalkPoint(0, 0);
}

function findNearestSidewalkPoint(x, z) {
  let nearest = null;
  let nearestDistanceSq = Infinity;

  [true, false].forEach(vertical => {
    for (let roadIndex = 0; roadIndex <= BLOCKS; roadIndex++) {
      const roadCenter = -CITY_HALF + roadIndex * BLOCK_SIZE;
      sidewalkSides(roadIndex).forEach(side => {
        for (let blockIndex = 0; blockIndex < BLOCKS; blockIndex++) {
          const {min, max} = sidewalkRange(blockIndex);
          const along = Math.max(min, Math.min(max, vertical ? z : x));
          const point = makeSidewalkPoint(vertical, roadCenter, side, along);
          if (collidesBuilding(point.x, point.z, 0.7)) continue;
          const distanceSq = (point.x - x) ** 2 + (point.z - z) ** 2;
          if (distanceSq < nearestDistanceSq) {
            nearestDistanceSq = distanceSq;
            nearest = point;
          }
        }
      });
    }
  });

  return nearest || makeSidewalkPoint(true, -CITY_HALF, 1, -CITY_HALF + ROAD_WIDTH / 2 + 0.8);
}

// ---------------------------------------------------------------------
// 6. MONETE (denaro raccoglibile)
// ---------------------------------------------------------------------
function coinResources() {
  return ActorKit.cached('coin', () => {
    const {place, merge} = ActorKit;
    const star = new THREE.Shape();
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.11 : 0.27;
      star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
    }
    star.closePath();
    const details = [place(new THREE.TorusGeometry(0.43, 0.055, 8, 28), 0, 0, 0, Math.PI / 2)];
    [-1, 1].forEach(side => {
      const g = new THREE.ExtrudeGeometry(star, {depth: 0.04, bevelEnabled: false});
      g.translate(0, 0, -0.02);
      details.push(place(g, 0, side * 0.07, 0, -side * Math.PI / 2));
    });
    return {
      disc: new THREE.CylinderGeometry(0.42, 0.42, 0.1, 28),
      details: merge(details),
      gold: new THREE.MeshStandardMaterial({color: 0xffc928, metalness: 0.75, roughness: 0.25, emissive: 0x5c3f00}),
      bright: new THREE.MeshStandardMaterial({color: 0xffeb8a, metalness: 0.6, roughness: 0.2, emissive: 0x8a6a10}),
      glow: new THREE.SpriteMaterial({
        map: ActorKit.glowTexture(), color: 0xffd45a, transparent: true, opacity: 0.45,
        depthWrite: false, blending: THREE.AdditiveBlending
      })
    };
  });
}

function spawnCoins(n) {
  const res = coinResources();
  for (let i = 0; i < n; i++) {
    const coin = new THREE.Mesh(res.disc, res.gold);
    coin.castShadow = true;
    ActorKit.mesh(coin, res.details, res.bright, false);
    const glow = new THREE.Sprite(res.glow);
    glow.scale.set(1.9, 1.9, 1);
    coin.add(glow);
    const p = randomRoadPoint();
    coin.position.set(p.x, 1.0, p.z);
    coin.rotation.x = Math.PI / 2;
    scene.add(coin);
    coins.push(coin);
  }
}

function respawnCoin(coin) {
  const p = randomRoadPoint();
  coin.position.set(p.x, 1.0, p.z);
}

// ---------------------------------------------------------------------
// MISSION MARKER
// ---------------------------------------------------------------------
// L'anello è ruotato di 90° sull'asse X: in coordinate locali "su" è -z.
function createMissionMarkerMesh() {
  const {mesh} = ActorKit;
  const glowing = (color, opacity) => new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false,
    side: THREE.DoubleSide, blending: THREE.AdditiveBlending
  });
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.2, 10, 40),
    new THREE.MeshBasicMaterial({color: 0xffce33})
  );
  const inner = mesh(ring, new THREE.TorusGeometry(1.45, 0.07, 8, 36), glowing(0xffe58a, 0.9), false);

  // colonna di luce a strati, visibile da lontano
  [[2.15, 4, 0.2], [1.7, 9, 0.12], [0.5, 22, 0.2]].forEach(([radius, height, opacity]) => {
    const g = new THREE.CylinderGeometry(radius, radius, height, 28, 1, true);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -height / 2);
    mesh(ring, g, glowing(0xffc21f, opacity), false);
  });

  const arrowGeo = new THREE.ConeGeometry(0.8, 1.4, 4);
  arrowGeo.rotateX(Math.PI / 2);                     // punta verso il basso
  const arrow = mesh(ring, arrowGeo, new THREE.MeshBasicMaterial({color: 0xffe066}), false);
  arrow.position.z = -4;

  // animazione autonoma: pulsa e ruota mentre viene disegnato
  ring.frustumCulled = false;
  ring.onBeforeRender = () => {
    const t = performance.now() / 1000;
    inner.scale.setScalar(1 + Math.sin(t * 4) * 0.14);
    arrow.position.z = -4 - Math.sin(t * 3) * 0.5;
    arrow.rotation.z = t * 1.8;
  };
  return ring;
}

function spawnMissionMarker() {
  if (missionMarker) scene.remove(missionMarker);
  const ring = createMissionMarkerMesh();
  ring.rotation.x = Math.PI / 2;
  const p = randomRoadPoint();
  ring.position.set(p.x, 0.4, p.z);
  scene.add(ring);
  missionMarker = ring;
  document.getElementById('mission-text').textContent = 'Missione: guida l\'auto fino al cerchio giallo sulla minimappa';
}