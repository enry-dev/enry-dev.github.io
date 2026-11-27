// PEDESTRIANS
// ---------------------------------------------------------------------
function addHumanoidLimbs(group, material, bodyHeight = 1.1) {
  const legHeight = 0.72;
  const legMaterial = material.clone();
  const shoeMaterial = new THREE.MeshStandardMaterial({color: 0x171717, roughness: 0.8});
  group.userData.limbs = {leftLeg: null, rightLeg: null, leftArm: null, rightArm: null, leftHand: null, rightHand: null};

  [-1, 1].forEach(side => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.16, legHeight, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, legHeight, 0.22), legMaterial);
    leg.position.y = -legHeight / 2;
    leg.castShadow = true;
    legPivot.add(leg);

    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.38), shoeMaterial);
    shoe.position.set(0, -legHeight + 0.065, 0.08);
    shoe.castShadow = true;
    legPivot.add(shoe);
    group.add(legPivot);

    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.43, bodyHeight * 1.25, 0);
    armPivot.rotation.z = side * -0.12;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, bodyHeight * 0.62, 0.18), legMaterial);
    arm.position.y = -(bodyHeight * 0.62) / 2;
    arm.castShadow = true;
    armPivot.add(arm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshStandardMaterial({color: 0xffd9b3}));
    hand.position.set(0, -(bodyHeight * 0.62) - 0.05, 0);
    hand.castShadow = true;
    armPivot.add(hand);
    group.add(armPivot);

    if (side < 0) {
      group.userData.limbs.leftLeg = legPivot;
      group.userData.limbs.leftArm = armPivot;
      group.userData.limbs.leftHand = hand;
    } else {
      group.userData.limbs.rightLeg = legPivot;
      group.userData.limbs.rightArm = armPivot;
      group.userData.limbs.rightHand = hand;
    }
  });
}

function addSimpleFace(group, headY, scale = 1) {
  const face = new THREE.Group();
  face.position.set(0, headY, 0.23 * scale);
  const eyeMaterial = new THREE.MeshBasicMaterial({color: 0x111111});
  const mouthMaterial = new THREE.MeshBasicMaterial({color: 0x331818});
  [-0.1, 0.1].forEach(x => {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035 * scale, 6, 6), eyeMaterial);
    eye.position.set(x * scale, 0.045 * scale, 0);
    face.add(eye);
  });
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.11 * scale, 0.025 * scale, 0.025 * scale), mouthMaterial);
  mouth.position.set(0, -0.065 * scale, 0);
  face.add(mouth);
  group.add(face);
}

function animateHumanoid(group, movement, dt) {
  const limbs = group.userData.limbs;
  if (!limbs) return;
  group.userData.walkPhase = (group.userData.walkPhase || 0) + movement * dt * 1.7;
  const walking = Math.abs(movement) > 0.05;
  const swing = walking ? Math.sin(group.userData.walkPhase) * 0.55 : 0;
  limbs.leftLeg.rotation.x += (swing - limbs.leftLeg.rotation.x) * Math.min(1, dt * 10);
  limbs.rightLeg.rotation.x += (-swing - limbs.rightLeg.rotation.x) * Math.min(1, dt * 10);
  const aimingPlayer = group === player && typeof aiming !== 'undefined' && aiming;
  const civilianPose = group.userData.isCivilian && !aimingPlayer;
  const leftArmTarget = aimingPlayer ? -0.68 : civilianPose ? -swing * 0.45 : -0.58;
  const rightArmTarget = aimingPlayer ? -0.68 : -swing * 0.45;
  limbs.leftArm.rotation.x += (leftArmTarget - limbs.leftArm.rotation.x) * Math.min(1, dt * 10);
  limbs.rightArm.rotation.x += (rightArmTarget - limbs.rightArm.rotation.x) * Math.min(1, dt * 10);

  if (group === player && aimingPlayer) {
    limbs.rightArm.rotation.z += (-0.42 - limbs.rightArm.rotation.z) * Math.min(1, dt * 10);
  } else if (group === player) {
    limbs.rightArm.rotation.z += (-0.12 - limbs.rightArm.rotation.z) * Math.min(1, dt * 10);
  }

  if (group === player && group.userData.weaponMesh) {
    group.userData.weaponMesh.rotation.x = -limbs.leftArm.rotation.x;
    group.userData.weaponMesh.rotation.z = -limbs.leftArm.rotation.z;
  }
}

function spawnDeathAnimation(character) {
  scene.updateMatrixWorld(true);
  const fragments = [];

  character.traverse(part => {
    if (!part.isMesh || !part.geometry) return;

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
    materials.forEach(mat => {
      mat.transparent = true;
      mat.depthWrite = false;
    });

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
      fragment.velocity.y -= 13 * dt;
      fragment.mesh.position.addScaledVector(fragment.velocity, dt);
      fragment.mesh.position.y = Math.max(0.06, fragment.mesh.position.y);
      fragment.mesh.rotation.x += fragment.spin.x * dt;
      fragment.mesh.rotation.y += fragment.spin.y * dt;
      fragment.mesh.rotation.z += fragment.spin.z * dt;
      const materials = Array.isArray(fragment.mesh.material) ? fragment.mesh.material : [fragment.mesh.material];
      materials.forEach(mat => {mat.opacity = fade;});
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

function buildPlayer() {
  player = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({color: 0x2255cc});
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.2, 10), bodyMat);
  body.position.y = 1.0; body.castShadow = true;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), new THREE.MeshStandardMaterial({color: 0xffd9b3}));
  head.position.y = 1.85; head.castShadow = true;
  player.add(body, head);
  addHumanoidLimbs(player, bodyMat, 1.2);
  addSimpleFace(player, 1.85, 1.12);
  player.position.copy(PLAYER_HOME);
  scene.add(player);
  updatePlayerWeaponMesh();
}

function createPlayerWeaponMesh(weaponKey) {
  const weapon = new THREE.Group();
  const bodyMaterial = new THREE.MeshStandardMaterial({color: 0x252a30, metalness: 0.7, roughness: 0.3});
  const darkMaterial = new THREE.MeshStandardMaterial({color: 0x080a0c, metalness: 0.85, roughness: 0.2});
  const gripMaterial = new THREE.MeshStandardMaterial({color: 0x15191d, roughness: 0.8});
  const redMaterial = new THREE.MeshStandardMaterial({color: 0xb51f2a, roughness: 0.5});

  const box = (size, position, material = bodyMaterial) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    mesh.castShadow = true;
    weapon.add(mesh);
    return mesh;
  };
  const barrel = (radius, length, position, material = darkMaterial) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 8), material);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.set(...position);
    mesh.castShadow = true;
    weapon.add(mesh);
    return mesh;
  };

  if (weaponKey === 'pistol') {
    box([0.24, 0.22, 0.42], [0, 0.08, 0.05]);
    box([0.16, 0.34, 0.18], [0, -0.17, -0.08], gripMaterial);
    box([0.18, 0.12, 0.28], [0, 0.1, 0.39], darkMaterial);
  } else if (weaponKey === 'smg') {
    box([0.3, 0.25, 0.55], [0, 0.1, 0.05]);
    box([0.2, 0.4, 0.22], [0, -0.2, -0.08], gripMaterial);
    barrel(0.06, 0.5, [0, 0.1, 0.54]);
    box([0.15, 0.22, 0.18], [0, -0.08, 0.26], gripMaterial);
  } else if (weaponKey === 'rifle') {
    box([0.28, 0.24, 0.68], [0, 0.1, 0.02]);
    box([0.2, 0.42, 0.22], [0, -0.22, -0.1], gripMaterial);
    barrel(0.045, 0.82, [0, 0.1, 0.76]);
    box([0.16, 0.22, 0.18], [0, -0.11, 0.32], gripMaterial);
    box([0.18, 0.1, 0.24], [0, 0.27, 0.02], darkMaterial);
  } else if (weaponKey === 'shotgun') {
    box([0.32, 0.26, 0.48], [0, 0.1, 0]);
    box([0.22, 0.42, 0.24], [0, -0.22, -0.08], gripMaterial);
    barrel(0.08, 0.9, [0, 0.1, 0.62]);
    box([0.24, 0.2, 0.26], [0, -0.02, 0.3], gripMaterial);
  } else if (weaponKey === 'dynamite') {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.58, 8), redMaterial);
    body.rotation.z = Math.PI / 2;
    body.castShadow = true;
    weapon.add(body);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.08, 8), darkMaterial);
    band.rotation.z = Math.PI / 2;
    band.position.x = -0.15;
    band.castShadow = true;
    weapon.add(band);
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.16, 6), gripMaterial);
    fuse.position.set(-0.3, 0.11, 0);
    fuse.rotation.z = Math.PI / 2;
    fuse.castShadow = true;
    weapon.add(fuse);
  }

  const muzzlePositions = {
    pistol: [0, 0.1, 0.56],
    smg: [0, 0.1, 0.8],
    rifle: [0, 0.1, 1.18],
    shotgun: [0, 0.1, 1.08],
    dynamite: [0, 0.11, 0.3]
  };
  weapon.userData.muzzlePosition = new THREE.Vector3(...muzzlePositions[weaponKey]);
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
  player.userData.weaponMesh = createPlayerWeaponMesh(currentWeapon);
  const leftHand = player.userData.limbs && player.userData.limbs.leftHand;
  if (leftHand) {
    leftHand.add(player.userData.weaponMesh);
  } else {
    player.add(player.userData.weaponMesh);
  }
}

function spawnPedestrians(n) {
  const colors = [0xffa500, 0x66cc66, 0xcc6699, 0xffffff, 0x999999, 0x00cccc];
  for (let i = 0; i < n; i++) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({color: colors[Math.floor(Math.random() * colors.length)]});
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.1, 8), mat);
    body.position.y = 0.9; body.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 8), new THREE.MeshStandardMaterial({color: 0xffd9b3}));
    head.position.y = 1.65;
    g.add(body, head);
    addHumanoidLimbs(g, mat, 1.1);
    g.userData.isCivilian = true;
    addSimpleFace(g, 1.65, 1);
    const pos = randomSidewalkPoint();
    g.position.set(pos.x, 0, pos.z);
    scene.add(g);
    pedestrians.push({mesh: g, dir: pos.dir, speed: 1 + Math.random() * 1.2, timer: Math.random() * 4, alive: true});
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

function randomSidewalkPoint() {
  for (let attempt = 0; attempt < 20; attempt++) {
    const i = Math.floor(Math.random() * (BLOCKS + 1));
    const alongRoad = (Math.random() - 0.5) * BLOCKS * BLOCK_SIZE * 0.86;
    const road = -CITY_HALF + i * BLOCK_SIZE;
    const side = Math.random() < 0.5 ? -1 : 1;
    const offset = ROAD_WIDTH / 2 + 1.8;
    const vertical = Math.random() < 0.5;
    const x = vertical ? road + side * offset : alongRoad;
    const z = vertical ? alongRoad : road + side * offset;
    if (!collidesBuilding(x, z, 0.7)) {
      return {x, z, dir: vertical ? 0 : Math.PI / 2};
    }
  }
  const fallback = randomRoadPoint();
  return {x: fallback.x, z: fallback.z, dir: 0};
}

// ---------------------------------------------------------------------
// COINS (denaro raccoglibile)
// ---------------------------------------------------------------------
function spawnCoins(n) {
  for (let i = 0; i < n; i++) {
    const coin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.45, 0.12, 16),
      new THREE.MeshStandardMaterial({color: 0xffd633, metalness: 0.8, roughness: 0.2, emissive: 0x554400})
    );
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
function spawnMissionMarker() {
  if (missionMarker) scene.remove(missionMarker);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.25, 8, 24),
    new THREE.MeshBasicMaterial({color: 0xffce33})
  );
  ring.rotation.x = Math.PI / 2;
  const p = randomRoadPoint();
  ring.position.set(p.x, 0.4, p.z);
  scene.add(ring);
  missionMarker = ring;
  document.getElementById('mission-text').textContent = 'Missione: guida l\'auto fino al cerchio giallo sulla minimappa';
}

// ---------------------------------------------------------------------
