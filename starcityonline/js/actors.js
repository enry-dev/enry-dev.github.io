// =====================================================================
// ACTORS.JS — personaggi, armi, oggetti di gioco
// ---------------------------------------------------------------------
//  1. ActorKit      geometrie e materiali condivisi
//  2. Personaggi    arti, volto, capelli, aspetto casuale
//  3. Animazioni    camminata, morte
//  4. Giocatore     modello e armi
//  5. Pedoni        spawn e punti sul marciapiede
//  6. Monete e marker missione
// =====================================================================

// distanza dei pedoni dal centro strada (oltre il bordo carreggiata)
const SIDEWALK_MARGIN = 2.3;
const SKIN_TONES = [0xffd9b3, 0xf1c08f, 0xd9a06b, 0xa8704a, 0x7a4b31, 0xffe3c9];
const HAIR_COLORS = [0x17120e, 0x3b2416, 0x6e4524, 0xc49a52, 0x8d8d8d, 0x8c2f1b];
const HAIR_STYLES = ['short', 'short', 'long', 'bun', 'cap', 'spiky', 'bald'];
const PANTS_COLORS = [0x27384f, 0x3a4a63, 0x2b2b2e, 0x6b5b45, 0x4d5a45, 0x8b8f96];
const SHOE_COLORS = [0x171717, 0xe8e6df, 0x5a3b26, 0x8f2d2d];
const SHIRT_COLORS = [0xe8892b, 0x4caf62, 0xc25a8e, 0xe9e7e0, 0x7f8c93, 0x14a8b0, 0xc9403a, 0x3558a8, 0xd9b32f, 0x5b4a8a];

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

  // segmento di arto arrotondato che scende da y=0 a y=-length
  const limb = (top, bottom, length) => cached(`limb|${top}|${bottom}|${length}`, () => merge([
    cyl(top, bottom, length, 0, -length / 2, 0),
    ball(top, 0, 0, 0),
    ball(bottom, 0, -length, 0)
  ]));

  // busto sagomato: vita stretta, petto largo, spalle tonde
  const TORSO_PROFILE = [[0, 0], [0.8, 0], [0.88, 0.1], [0.8, 0.28], [0.95, 0.55], [1.08, 0.78], [1, 0.9], [0.65, 0.98], [0, 1]];
  function lathe(profile, radius, bottom, top, segments, start, angle) {
    const points = profile.map(([r, y]) => new THREE.Vector2(r * radius, bottom + y * (top - bottom)));
    const g = new THREE.LatheGeometry(points, segments, start, angle);
    g.scale(1.1, 1, 0.72);
    return g;
  }
  const torso = (radius, bottom, top) => cached(`torso|${radius}|${bottom}|${top}`,
    () => lathe(TORSO_PROFILE, radius, bottom, top, 18));
  // striscia frontale che segue il busto (maglietta, cravatta, zip)
  const torsoPanel = (body, halfAngle, grow) => {
    const {radius, bottom, top} = body.userData.torso;
    return lathe(TORSO_PROFILE.slice(1, -1), radius * grow, bottom, top, 6, -halfAngle, halfAngle * 2);
  };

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
          mesh, limb, torso, torsoPanel, glowTexture};
})();

// ---------------------------------------------------------------------
// 2. PERSONAGGI
// ---------------------------------------------------------------------
function randomCharacterLook() {
  const {pick} = ActorKit;
  return {
    skin: pick(SKIN_TONES),
    hair: pick(HAIR_COLORS),
    hairStyle: pick(HAIR_STYLES),
    pants: pick(PANTS_COLORS),
    shoes: pick(SHOE_COLORS),
    glasses: Math.random() < 0.18
  };
}

// Aggiunge gambe (con ginocchia), braccia (con gomiti) e mani. Se il gruppo
// ha già un busto cilindrico, lo sostituisce con uno sagomato.
// Aspetto facoltativo in group.userData.look.
function addHumanoidLimbs(group, material, bodyHeight = 1.1) {
  const {cached, mesh, limb, painted, box, torso, material: shared, vertexMaterial} = ActorKit;
  const look = group.userData.look || {};
  const legHeight = 0.72;
  const thigh = 0.37, shin = legHeight - thigh;

  const head = group.children.find(c => c.isMesh && c.geometry.type === 'SphereGeometry');
  const skinColor = look.skin !== undefined ? look.skin : head ? head.material.color.getHex() : SKIN_TONES[0];
  const skinMaterial = shared(skinColor, 0.75);

  const pantsMaterial = material.clone();
  if (look.pants !== undefined) pantsMaterial.color.setHex(look.pants);
  else pantsMaterial.color.multiplyScalar(0.5);
  const sleeveMaterial = material.clone();

  // busto
  const body = group.children.find(c => c.isMesh && c.geometry.parameters &&
    c.geometry.parameters.radiusTop !== undefined);
  if (body) {
    const {radiusTop, height} = body.geometry.parameters;
    const top = height / 2;
    const bottom = Math.max(-height / 2, legHeight - 0.08 - body.position.y);
    body.geometry = torso(radiusTop, bottom, top);
    body.userData.torso = {radius: radiusTop, bottom, top};
    // cintura, bacino e collo
    mesh(body, cached(`hips|${radiusTop}|${bottom}`, () => painted([
      [ActorKit.place(new THREE.CylinderGeometry(radiusTop * 0.9, radiusTop * 0.9, 0.07, 18), 0, bottom + 0.03, 0), 0x1b1714],
      [box(0.09, 0.06, 0.03, 0, bottom + 0.03, radiusTop * 0.93), 0xc8a64a]
    ])), vertexMaterial(0.5, 0.3), false).scale.set(1.1, 1, 0.74);
    mesh(body, cached(`neck|${top}`, () => ActorKit.cyl(0.1, 0.11, 0.2, 0, top + 0.02, 0)), skinMaterial, false);
  }

  group.userData.limbs = {leftLeg: null, rightLeg: null, leftArm: null, rightArm: null, leftHand: null, rightHand: null};
  const limbs = group.userData.limbs;
  const shoeColor = look.shoes !== undefined ? look.shoes : 0x171717;
  const shoeGeometry = cached(`shoe|${shoeColor}`, () => painted([
    [box(0.22, 0.1, 0.3, 0, 0.01, -0.02), shoeColor],
    [ActorKit.place(new THREE.SphereGeometry(0.115, 12, 8), 0, -0.01, 0.13), shoeColor],
    [box(0.24, 0.045, 0.4, 0, -0.045, 0.03), 0x0d0d0d]
  ]));

  [-1, 1].forEach(side => {
    const prefix = side < 0 ? 'left' : 'right';

    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.16, legHeight, 0);
    mesh(legPivot, limb(0.125, 0.1, thigh), pantsMaterial);
    const knee = new THREE.Group();
    knee.position.y = -thigh;
    legPivot.add(knee);
    mesh(knee, limb(0.1, 0.08, shin - 0.08), pantsMaterial);
    mesh(knee, shoeGeometry, vertexMaterial(0.6)).position.set(0, -shin + 0.065, 0.04);
    group.add(legPivot);

    const armLength = bodyHeight * 0.62;
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.43, bodyHeight * 1.25, 0);
    armPivot.rotation.z = side * -0.12;
    mesh(armPivot, limb(0.11, 0.085, armLength / 2), sleeveMaterial);
    const elbow = new THREE.Group();
    elbow.position.y = -armLength / 2;
    armPivot.add(elbow);
    mesh(elbow, limb(0.085, 0.065, armLength / 2 - 0.04), sleeveMaterial);

    const hand = mesh(elbow, cached('hand', () => ActorKit.merge([
      ActorKit.ball(0.095),
      box(0.05, 0.1, 0.07, 0.055, 0.015, 0.045, 0, 0, 0.5)
    ])), skinMaterial);
    hand.position.set(0, -armLength / 2 - 0.05, 0);
    group.add(armPivot);

    limbs[`${prefix}Leg`] = legPivot;
    limbs[`${prefix}Arm`] = armPivot;
    limbs[`${prefix}Hand`] = hand;
    limbs[`${prefix}Knee`] = knee;
    limbs[`${prefix}Elbow`] = elbow;
  });
}

function hairGeometry(style, r, color) {
  return ActorKit.cached(`hair|${style}|${r}|${color}`, () => {
    const {box, ball, place, painted} = ActorKit;
    // calotta inclinata all'indietro, per lasciare libera la fronte
    const cap = (scale, angle, tilt = -0.42) => place(
      new THREE.SphereGeometry(r * scale, 18, 10, 0, Math.PI * 2, 0, Math.PI * angle), 0, 0, 0, tilt);
    if (style === 'cap') {
      return painted([
        [cap(1.1, 0.42, -0.12), color],
        [box(r * 1.15, r * 0.1, r * 0.75, 0, r * 0.55, r * 1.1, 0.1), color],
        [ball(r * 0.1, 0, r * 1.1, 0), 0xf2f2f2]
      ]);
    }
    const pieces = [[cap(1.07, 0.46), color]];
    if (style === 'long') {
      pieces.push([box(r * 1.7, r * 1.6, r * 0.45, 0, -r * 0.45, -r * 0.85), color]);
      [-1, 1].forEach(s => pieces.push([box(r * 0.3, r * 1.3, r * 0.7, s * r * 0.95, -r * 0.35, -r * 0.35), color]));
    } else if (style === 'bun') {
      pieces.push([ball(r * 0.45, 0, r * 0.75, -r * 0.85), color]);
    } else if (style === 'spiky') {
      for (let i = 0; i < 9; i++) {
        const x = (i % 3 - 1) * r * 0.5, z = (Math.floor(i / 3) - 1.3) * r * 0.45;
        pieces.push([place(new THREE.ConeGeometry(r * 0.2, r * 0.6, 6), x, r * 1.1, z, z * 1.4, 0, -x * 1.4), color]);
      }
    }
    return painted(pieces);
  });
}

// occhi, sopracciglia, naso, bocca e (per civili e giocatore) capelli
function addSimpleFace(group, headY, scale = 1) {
  const {cached, mesh, painted, box, ball, vertexMaterial, material} = ActorKit;
  if (!group.userData.look && group.userData.isCivilian) group.userData.look = randomCharacterLook();
  const look = group.userData.look;

  const head = group.children.find(c => c.isMesh && c.geometry.type === 'SphereGeometry' &&
    Math.abs(c.position.y - headY) < 0.2);
  const r = head ? head.geometry.parameters.radius : 0.27 * scale;
  let skin = look ? look.skin : head ? head.material.color.getHex() : SKIN_TONES[0];
  if (head) {
    head.geometry = cached(`head|${r}`, () => new THREE.SphereGeometry(r, 20, 16));
    head.material = material(skin, 0.75);
  }

  const face = new THREE.Group();
  face.position.set(0, headY, 0);
  const glasses = !!(look && look.glasses);
  mesh(face, cached(`face|${r}|${skin}|${glasses}`, () => {
    // z sulla superficie della testa, così i dettagli non restano sepolti
    const front = (x, y) => Math.sqrt(Math.max(0, r * r - x * x - y * y));
    const pieces = [];
    [-0.34, 0.34].forEach(k => {
      const x = k * r, y = r * 0.12;
      const eye = new THREE.SphereGeometry(r * 0.15, 10, 8);
      eye.scale(1, 0.85, 0.45);
      eye.translate(x, y, front(x, y));
      pieces.push([eye, 0xf7f5f0]);
      pieces.push([ball(r * 0.075, x, y, front(x, y) + r * 0.05), 0x1d1410]);
      pieces.push([box(r * 0.32, r * 0.07, r * 0.08, x, r * 0.35, front(x, r * 0.35), 0, 0, -k * 0.25), 0x33221a]);
      pieces.push([ball(r * 0.17, k * r * 2.9, 0, -r * 0.02), skin]);   // orecchie
      if (glasses) {
        pieces.push([ActorKit.place(new THREE.TorusGeometry(r * 0.21, r * 0.028, 6, 16), x, y, front(x, y) + r * 0.1), 0x16181b]);
      }
    });
    if (glasses) pieces.push([box(r * 0.28, r * 0.04, r * 0.04, 0, r * 0.15, front(0, r * 0.15) + r * 0.1), 0x16181b]);
    pieces.push([ball(r * 0.12, 0, -r * 0.1, front(0, -r * 0.1)), skin]);
    pieces.push([box(r * 0.38, r * 0.075, r * 0.07, 0, -r * 0.4, front(0, -r * 0.4)), 0x7a3a34]);
    return painted(pieces);
  }), vertexMaterial(0.55), false);

  if (look && look.hairStyle !== 'bald') {
    mesh(face, hairGeometry(look.hairStyle, r, look.hair), vertexMaterial(0.9));
  }
  group.add(face);
}

// ---------------------------------------------------------------------
// 3. ANIMAZIONI
// ---------------------------------------------------------------------
function animateHumanoid(group, movement, dt) {
  const limbs = group.userData.limbs;
  if (!limbs) return;
  group.userData.walkPhase = (group.userData.walkPhase || 0) + movement * dt * 1.7;
  const walking = Math.abs(movement) > 0.05;
  const phase = group.userData.walkPhase;
  const stride = walking ? Math.min(0.75, 0.45 + Math.abs(movement) * 0.035) : 0;
  const swing = Math.sin(phase) * stride;
  const blend = Math.min(1, dt * 10);
  const ease = (part, target, axis = 'x') => {
    if (part) part.rotation[axis] += (target - part.rotation[axis]) * blend;
  };

  if (group === player && group.userData.punchTimer > 0) {
    group.userData.punchTimer = Math.max(0, group.userData.punchTimer - dt);
  }
  const punchProgress = group === player ? 1 - (group.userData.punchTimer || 0) / 0.34 : 0;
  const punchPower = Math.max(0, 1 - Math.abs(punchProgress * 2 - 1));
  const punchingPlayer = group === player && currentWeapon === 'unarmed' && punchPower > 0;
  const aimingPlayer = group === player && currentWeapon !== 'unarmed' &&
    typeof aiming !== 'undefined' && aiming;
  const civilianPose = group.userData.isCivilian && !aimingPlayer;

  ease(limbs.leftLeg, swing);
  ease(limbs.rightLeg, -swing);
  // il ginocchio si piega mentre la gamba torna in avanti
  ease(limbs.leftKnee, walking ? Math.max(0, -Math.cos(phase)) * stride * 1.5 : 0);
  ease(limbs.rightKnee, walking ? Math.max(0, Math.cos(phase)) * stride * 1.5 : 0);

  ease(limbs.leftArm, punchingPlayer ? -1.2 - punchPower * 0.55 :
    aimingPlayer ? -0.68 : civilianPose ? -swing * 0.75 : -0.58);
  ease(limbs.rightArm, aimingPlayer ? -0.68 : civilianPose ? swing * 0.75 : -swing * 0.45);
  // il braccio con l'arma resta teso (la mira non cambia)
  ease(limbs.leftElbow, punchingPlayer ? -0.2 - punchPower * 0.25 :
    civilianPose ? -0.2 - Math.max(0, swing) * 0.5 : 0);
  ease(limbs.rightElbow, aimingPlayer ? 0 : -0.2 - (walking ? Math.max(0, -swing) * 0.5 : 0));

  if (group === player) ease(limbs.rightArm, aimingPlayer ? -0.42 : -0.12, 'z');

  if (group === player && group.userData.weaponMesh) {
    const elbow = limbs.leftElbow ? limbs.leftElbow.rotation.x : 0;
    group.userData.weaponMesh.rotation.x = -(limbs.leftArm.rotation.x + elbow);
    group.userData.weaponMesh.rotation.z = -limbs.leftArm.rotation.z;
  }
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
  player.userData.look = {
    skin: 0xe0ac82, hair: 0x120d0a, hairStyle: 'bald',   // i capelli li copre il berretto
    pants: 0x262a24, shoes: 0x111111, glasses: false
  };
  const bodyMat = new THREE.MeshStandardMaterial({color: 0x1b1b1f, roughness: 0.42, metalness: 0.28});
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.2, 10), bodyMat);
  body.position.y = 1.0; body.castShadow = true;
  player.userData.bodyBottomY = body.position.y - 0.6;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), new THREE.MeshStandardMaterial({color: 0xe0ac82}));
  head.position.y = 1.85; head.castShadow = true;
  player.userData.headTopY = head.position.y + 0.32;
  player.add(body, head);
  addHumanoidLimbs(player, bodyMat, 1.2);
  addSimpleFace(player, 1.85, 1.12);

  addCriminalOutfit(player, body);
  addCriminalHead(player, 1.85, 0.32);

  player.position.copy(PLAYER_HOME);
  scene.add(player);
  updatePlayerWeaponMesh();
}

// vestiti e accessori del giocatore
function addCriminalOutfit(group, body) {
  const {box, ball, cyl, place, painted, mesh, vertexMaterial, torsoPanel} = ActorKit;
  const leather = 0x2b2b31, black = 0x0e0e10, shirt = 0x7d1418, silver = 0xb9bec4, bone = 0xd9d4c4;

  // giubbotto aperto sulla maglia rossa scura, con risvolti, zip e cappuccio
  mesh(body, painted([
    [torsoPanel(body, 0.46, 1.025), black],
    [torsoPanel(body, 0.34, 1.04), shirt],
    [box(0.2, 0.09, 0.07, -0.15, 0.5, 0.22, 0, 0, 0.75), leather],
    [box(0.2, 0.09, 0.07, 0.15, 0.5, 0.22, 0, 0, -0.75), leather],
    [box(0.014, 0.34, 0.014, -0.15, 0.08, 0.235), silver],
    [box(0.014, 0.34, 0.014, 0.15, 0.08, 0.235), silver],
    [place(new THREE.TorusGeometry(0.17, 0.075, 8, 18), 0, 0.55, -0.07, Math.PI / 2 - 0.25), 0x3a3c40],
    // teschio sulla schiena
    [place(new THREE.CylinderGeometry(0.12, 0.12, 0.025, 18), 0, 0.27, -0.265, Math.PI / 2), bone],
    [box(0.13, 0.09, 0.025, 0, 0.15, -0.262), bone],
    [ball(0.03, -0.045, 0.27, -0.275), black],
    [ball(0.03, 0.045, 0.27, -0.275), black],
    [box(0.012, 0.06, 0.03, -0.025, 0.13, -0.265), black],
    [box(0.012, 0.06, 0.03, 0.025, 0.13, -0.265), black],
    [box(0.36, 0.035, 0.025, 0, 0.09, -0.255, 0, 0, 0.5), bone],
    [box(0.36, 0.035, 0.025, 0, 0.09, -0.255, 0, 0, -0.5), bone]
  ]), vertexMaterial(0.55, 0.2));

  // collana d'oro con medaglione
  const chain = new THREE.TorusGeometry(0.14, 0.017, 8, 24, Math.PI);
  chain.rotateZ(Math.PI);
  mesh(body, painted([
    [place(chain, 0, 0.52, 0.262, -0.22), 0xffc83d],
    [place(new THREE.CylinderGeometry(0.05, 0.05, 0.025, 14), 0, 0.355, 0.302, Math.PI / 2), 0xffc83d]
  ]), vertexMaterial(0.22, 0.75));

  const limbs = group.userData.limbs;

  // guanti senza dita e orologio
  const glove = painted([
    [new THREE.SphereGeometry(0.105, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.6), black],
    [cyl(0.088, 0.088, 0.07, 0, 0.085, 0), black]
  ]);
  [limbs.leftHand, limbs.rightHand].forEach(hand => mesh(hand, glove, vertexMaterial(0.6, 0.1)));
  mesh(limbs.rightHand, painted([
    [cyl(0.092, 0.092, 0.035, 0, 0.14, 0), 0xffc83d],
    [box(0.025, 0.07, 0.07, 0.095, 0.14, 0), 0x16181c]
  ]), vertexMaterial(0.25, 0.7));

  // tasconi sui pantaloni e anfibi
  [[-1, limbs.leftLeg, limbs.leftKnee], [1, limbs.rightLeg, limbs.rightKnee]].forEach(([side, leg, knee]) => {
    mesh(leg, painted([
      [box(0.06, 0.17, 0.15, side * 0.11, -0.22, 0), 0x31362d],
      [box(0.07, 0.035, 0.16, side * 0.113, -0.14, 0), black]
    ]), vertexMaterial(0.9));
    mesh(knee, painted([
      [cyl(0.11, 0.115, 0.17, 0, -0.23, 0), black],
      [cyl(0.118, 0.118, 0.022, 0, -0.17, 0), 0x44464b]
    ]), vertexMaterial(0.5, 0.2));
  });
}

// berretto, sguardo accigliato, barba incolta, cicatrice e orecchino
function addCriminalHead(group, headY, r) {
  const {box, ball, place, painted, mesh, vertexMaterial} = ActorKit;
  const details = new THREE.Group();
  details.position.set(0, headY, 0);
  // distanza della superficie del viso nel punto (x, y)
  const front = (x, y) => Math.sqrt(Math.max(0, r * r - x * x - y * y));
  // pezzo appoggiato sul viso, orientato come la superficie
  const onFace = (w, h, x, y, tilt) =>
    box(w, h, r * 0.07, x, y, front(x, y) + r * 0.025, 0, Math.atan2(x, front(x, y)), tilt);

  const beanie = new THREE.SphereGeometry(r * 1.09, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.36);
  beanie.rotateX(-0.25);
  const brim = new THREE.TorusGeometry(r * 0.99, r * 0.085, 8, 28);
  brim.rotateX(Math.PI / 2);
  brim.translate(0, r * 0.46, 0);
  brim.rotateX(-0.25);
  mesh(details, painted([[beanie, 0x202228], [brim, 0x121316]]), vertexMaterial(0.95));

  mesh(details, painted([
    // sopracciglia aggrottate
    [onFace(r * 0.42, r * 0.15, -r * 0.34, r * 0.34, -0.28), 0x140c08],
    [onFace(r * 0.42, r * 0.15, r * 0.34, r * 0.34, 0.28), 0x140c08],
    // cicatrice sulla guancia
    [onFace(r * 0.05, r * 0.4, r * 0.56, -r * 0.14, -0.35), 0x9c4a45],
    [onFace(r * 0.17, r * 0.035, r * 0.52, -r * 0.08, -0.35), 0x9c4a45],
    [onFace(r * 0.17, r * 0.035, r * 0.59, -r * 0.23, -0.35), 0x9c4a45],
    // orecchino
    [place(new THREE.TorusGeometry(r * 0.1, r * 0.025, 6, 14), -r * 1.07, -r * 0.2, 0, 0, Math.PI / 2), 0xffc83d],
    // pizzetto
    [ball(r * 0.13, 0, -r * 0.66, front(0, -r * 0.66) - r * 0.05), 0x1c120c]
  ]), vertexMaterial(0.7));

  // barba di qualche giorno
  mesh(details, new THREE.SphereGeometry(r * 1.008, 24, 8,
    Math.PI / 2 - 1.25, 2.5, Math.PI * 0.6, Math.PI * 0.24),
    new THREE.MeshStandardMaterial({color: 0x241710, transparent: true, opacity: 0.5, roughness: 1}), false);

  group.add(details);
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
  weapon.position.set(0, 0.18, 0.08);
  weapon.rotation.set(0, 0, 0);
  weapon.userData.weaponKey = weaponKey;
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
  } else {
    player.add(player.userData.weaponMesh);
  }
}

// ---------------------------------------------------------------------
// 5. PEDONI
// ---------------------------------------------------------------------
function createPedestrianMesh() {
  const {pick, box, painted, mesh, vertexMaterial} = ActorKit;
  const g = new THREE.Group();
  g.userData.look = randomCharacterLook();
  const mat = new THREE.MeshStandardMaterial({color: pick(SHIRT_COLORS), roughness: 0.85});
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.1, 8), mat);
  body.position.y = 0.9; body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), new THREE.MeshStandardMaterial({color: g.userData.look.skin}));
  head.position.y = 1.65; head.castShadow = true;
  g.add(body, head);
  addHumanoidLimbs(g, mat, 1.1);
  g.userData.isCivilian = true;
  addSimpleFace(g, 1.65, 1);

  // un accessorio ogni tanto: zaino, cravatta o giubbotto aperto
  const extra = Math.random();
  const color = pick(SHIRT_COLORS);
  let pieces = null;
  if (extra < 0.2) pieces = [[box(0.38, 0.45, 0.17, 0, 0.18, -0.29), color], [box(0.26, 0.16, 0.06, 0, 0.08, -0.39), 0x24272b]];
  else if (extra < 0.35) pieces = [[ActorKit.torsoPanel(body, 0.34, 1.025), 0xf4f2ec], [ActorKit.torsoPanel(body, 0.09, 1.045), color]];
  else if (extra < 0.55) pieces = [[ActorKit.torsoPanel(body, 0.28, 1.025), color]];
  if (pieces) mesh(body, painted(pieces), vertexMaterial(0.8));

  g.scale.setScalar(0.93 + Math.random() * 0.12);     // altezze diverse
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