// INPUT
// ---------------------------------------------------------------------
const PUNCHES_TO_KILL = 5;
const MEDKIT_HEAL_RATE = 12.5;
let medkitHealing = false;

function handleKeyDown(e) {
  const k = e.key.toLowerCase();
  if (k === 'r') {
    reloadWeapon();
    return;
  }
  if (k === 'e') {
    toggleVehicle();
  }
  if (k === 'f') {
    togglePlayerView();
    return;
  }
  if (k === 'c') {
    if (!e.repeat && running && !paused && mode === 'car' && !car.userData.isWrecked) {
      startVehicleHorn(car.position, car.userData.vehicleType);
      if (window.StarCityMultiplayer) window.StarCityMultiplayer.honk();
    }
    return;
  }
  if (k === '0') {
    if (!e.repeat) switchWeapon('unarmed');
    return;
  }
  if (WEAPON_ORDER.includes(WEAPON_ORDER[Number(k) - 1])) {
    switchWeapon(WEAPON_ORDER[Number(k) - 1]);
  }
}

function handleKeyUp(e) {
  if (e.key.toLowerCase() === 'c') stopVehicleHorn();
}

function toggleVehicle() {
  if (Ragdoll.busy()) return;
  if (mode === 'foot') {
    let occupied = null, occupiedDist = 5;
    for (const vehicle of worldVehicles) {
      const u = vehicle.userData;
      if (!u.hasDriver || !u.driverMesh || u.driverMesh === player || u.isWrecked ||
          u.isBike || !u.doors) continue;
      const d = dist2D(player.position, vehicle.position);
      if (d < occupiedDist) {occupied = vehicle; occupiedDist = d;}
    }
    if (occupied) {
      if (!occupied.userData.forcedExitPending) forceCivilianExit(occupied);
      return;
    }

    // cerca il veicolo guidabile più vicino (senza autista vivo dentro)
    let nearest = null, nearestDist = 7;
    let blockedPoliceNearby = false;
    for (const v of worldVehicles) {
      if (v.userData.hasDriver) continue; // c'è ancora un autista: va ucciso prima
      if (v.userData.isWrecked || v.userData.coast) continue; // non si sale in corsa
      const d = dist2D(player.position, v.position);
      if (v.userData.isAbandonedPolice &&
          (!v.userData.policeSixStarEligible || state.wanted < MAX_STARS)) {
        if (d < nearestDist) blockedPoliceNearby = true;
        continue;
      }
      if (d < nearestDist) {nearest = v; nearestDist = d;}
    }
    if (nearest) {
      if (nearest.userData.corpse?.parent) {
        Ragdoll.extract(nearest, toggleVehicle);
        return;
      }
      const side = getNearSide(nearest, player.position);
      openDoors(nearest, side);
      setTimeout(() => closeDoors(nearest), 500);
      const earnedSixStars = nearest.userData.policeSixStarEligible;
      if (earnedSixStars) {
        state.wanted = MAX_STARS + 1;
        state.permanentWanted = true;
        lastCrimeTime = clock.elapsedTime;
        nearest.userData.policeSixStarEligible = false;
      }
      car = nearest;
      carDriftVelocity.set(0, 0, 0);
      mode = 'car';
      mountPlayerInVehicle(nearest);
      playVehicleEnterSound();
      document.getElementById('mode-badge').textContent = 'IN AUTO';
      showToast(earnedSixStars
        ? 'Volante rubata! Hai ottenuto 6 stelle permanenti fino all\'arresto.'
        : 'Sei salito in auto');
    } else {
      // controlla se c'è un'auto con autista ancora vivo nelle vicinanze
      const withDriver = worldVehicles.find(v => v.userData.hasDriver && dist2D(player.position, v.position) < 7);
      if (withDriver) showToast('C\'è un autista a bordo: uccidilo per rubare l\'auto!');
      else if (blockedPoliceNearby) {
        showToast('Servono 5 stelle e l\'intera squadra eliminata per rubare la volante.');
      }
    }
  } else {
    const speedKmh = getDisplayedSpeedKmh(carSpeed);
    const driftSpeedKmh = getDisplayedSpeedKmh(carDriftVelocity.length());
    if (speedKmh > 5 || driftSpeedKmh > 5) {
      showToast('Fermati prima di scendere dall\'auto');
      return;
    }
    const side = getNearSide(car, player.position.clone());
    openDoors(car, 'both');
    setTimeout(() => closeDoors(car), 500);
    carDriftVelocity.set(0, 0, 0);
    mode = 'foot';
    unmountPlayerFromVehicle(car);
    playVehicleExitSound();
    placePlayerBesideVehicle(car, 2.5);
    document.getElementById('mode-badge').textContent = 'A PIEDI';
    showToast('Sei sceso dall\'auto');
  }
  updatePlayerVisibility();
}

function forceCivilianExit(vehicle) {
  const driver = vehicle.userData.driverMesh;
  if (!driver) return;
  const side = driver.position.x < 0 ? 'left' : 'right';
  vehicle.userData.forcedExitPending = true;
  openDoors(vehicle, side);
  showToast('Stai trascinando fuori il civile...');
  setTimeout(() => {
    vehicle.userData.forcedExitPending = false;
    if (!vehicle.userData.hasDriver || vehicle.userData.driverMesh !== driver || vehicle.userData.isWrecked) {
      closeDoors(vehicle);
      return;
    }
    ejectCivilianDriver(vehicle, driver);
    vehicle.userData.hasDriver = false;
    vehicle.userData.driverMesh = null;
    setTimeout(() => closeDoors(vehicle), 450);
    showToast('Civile trascinato fuori dall\'auto');
  }, 300);
}

// fa scendere il giocatore in un punto libero, mai dentro un muro
function placePlayerBesideVehicle(vehicle, distance) {
  const left = [Math.cos(vehicle.rotation.y), -Math.sin(vehicle.rotation.y)]; // lato guida
  const offsets = [left, [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]];
  for (const reach of [distance, distance + 1.5, distance + 3.5]) {
    for (const [x, z] of offsets) {
      const px = vehicle.position.x + x * reach, pz = vehicle.position.z + z * reach;
      if (!collidesBuilding(px, pz, 0.6)) {
        player.position.set(px, 0, pz);
        return;
      }
    }
  }
  player.position.set(vehicle.position.x, 0, vehicle.position.z);
}

function useMedkit() {
  if (medkitHealing) {
    showToast('Medikit già in uso');
    return;
  }
  if (state.health >= 100) {
    showToast('Salute già al massimo');
    return;
  }
  if (ammo.medkit <= 0) {
    playEmptyAmmoSound();
    showToast('Medikit esaurito');
    return;
  }

  ammo.medkit--;
  medkitHealing = true;
  updateAmmoHUD();
  showToast('Medikit attivato: cura in corso');
}

function updateMedkitHealing(dt) {
  if (!medkitHealing) return;
  if (state.health >= 100) {
    medkitHealing = false;
    updateAmmoHUD();
    return;
  }

  state.health = Math.min(100, state.health + MEDKIT_HEAL_RATE * dt);
  if (state.health >= 100) {
    medkitHealing = false;
    updateAmmoHUD();
    showToast('Salute ripristinata');
  }
}

function fireWeapon() {
  if (currentWeapon === 'medkit') {
    useMedkit();
    return;
  }
  if (currentWeapon === 'unarmed') {
    throwPunch();
    return;
  }
  const weapon = WEAPONS[currentWeapon];
  if (isReloading) return;
  if (ammo[currentWeapon] <= 0) {
    if (clock.elapsedTime - emptyClickTime > 0.25) {
      playEmptyAmmoSound();
      emptyClickTime = clock.elapsedTime;
      showToast('Munizioni esaurite: premi R per ricaricare');
    }
    return;
  }

  ammo[currentWeapon]--;
  updateAmmoHUD();
  if (weapon.explosive) {
    throwDynamite();
    return;
  }
  // il colpo parte dalla telecamera: è l'unico modo per far coincidere sempre
  // il punto colpito con quello che vedi esattamente sotto il mirino
  const origin = camera.position.clone();

  playGunshot(currentWeapon);
  frightenDrivers(mode === 'car' ? car.position : player.position, 25);

  for (let pellet = 0; pellet < weapon.pellets; pellet++) {
    const dir = spreadDir(aimDir, weapon.spread);

    // linea tracer visiva (parte visivamente dall'arma del personaggio/auto)
    const muzzle = getWeaponMuzzlePosition();
    const points = [muzzle, origin.clone().add(dir.clone().multiplyScalar(weapon.range))];
    
    const material = fireWeapon.tracerMaterial ||
      (fireWeapon.tracerMaterial = new THREE.LineBasicMaterial({color: 0xffff66}));
    const pool = fireWeapon.pool || (fireWeapon.pool = []);
    const line = pool.pop() || new THREE.Line(new THREE.BufferGeometry(), material);
    line.geometry.setFromPoints(points);
    line.frustumCulled = false;
    scene.add(line);
    bullets.push({mesh: line, life: 0.08});

    tryHit(origin, dir, weapon);
  }
}

function throwPunch() {
  if (mode !== 'foot' || !player || clock.elapsedTime < (player.userData.nextPunchTime || 0)) return;
  player.userData.nextPunchTime = clock.elapsedTime + WEAPONS.unarmed.fireDelay;
  player.userData.punchTimer = 0.34;

  const direction = aimDir.clone().setY(0);
  if (direction.lengthSq() < 0.01) return;
  direction.normalize();
  const origin = player.position.clone();
  origin.y += 1;

  for (let i = pedestrians.length - 1; i >= 0; i--) {
    const pedestrian = pedestrians[i];
    if (pedestrian.mesh.userData.dyingAt) continue;
    const alreadyDown = pedestrian.mesh.userData.knockdownStartedAt !== undefined;
    const target = pedestrian.mesh.position.clone();
    target.y += alreadyDown ? 0.6 : 0.95;
    if (!hitTest(origin, direction, target, 0.72, 2.3)) continue;

    const userData = pedestrian.mesh.userData;
    userData.punchHits = (userData.punchHits || 0) + 1;
    if (!alreadyDown) {
      const pushedPosition = pedestrian.mesh.position.clone().addScaledVector(direction, 0.25);
      if (!collidesBuilding(pushedPosition.x, pushedPosition.z, 0.45)) {
        pedestrian.mesh.position.copy(pushedPosition);
      }
      userData.knockdownStartedAt = clock.elapsedTime;
      userData.knockdownUntil = clock.elapsedTime + 2.5;
      userData.knockdownDirection = Math.atan2(-direction.x, -direction.z);
      userData.knockdownRestoreSpeed = pedestrian.speed;
      pedestrian.speed = 0;
    }

    if (userData.punchHits === 1) {
      addWanted(1);
    }
    if (userData.punchHits >= PUNCHES_TO_KILL) {
      userData.dyingAt = clock.elapsedTime + 1.1;
      showToast('Il civile è gravemente ferito');
    } else {
      const crimeNotice = userData.punchHits === 1 ? ' · +ricercato' : '';
      showToast(`Pugno ${userData.punchHits}/${PUNCHES_TO_KILL}${crimeNotice}`);
    }
    return;
  }
}

function getWeaponMuzzlePosition() {
  if (mode === 'foot' && player?.userData.weaponMesh) {
    const weapon = player.userData.weaponMesh;
    const localMuzzle = weapon.userData.muzzlePosition;
    if (localMuzzle) {
      const muzzle = localMuzzle.clone();
      weapon.localToWorld(muzzle);
      return muzzle;
    }
  }
  return car.position.clone().setY(1.5);
}

function createDynamiteMesh() {
  const dynamite = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.13, 0.13, 0.58, 8),
    new THREE.MeshStandardMaterial({color: 0xb51f2a, roughness: 0.5})
  );
  body.rotation.z = Math.PI / 2;
  body.castShadow = true;
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.145, 0.145, 0.08, 8),
    new THREE.MeshStandardMaterial({color: 0x252525, metalness: 0.4, roughness: 0.4})
  );
  band.rotation.z = Math.PI / 2;
  band.position.x = -0.15;
  const fuse = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.16, 6),
    new THREE.MeshStandardMaterial({color: 0x171717})
  );
  fuse.position.set(-0.3, 0.11, 0);
  fuse.rotation.z = Math.PI / 2;
  dynamite.add(body, band, fuse);
  return dynamite;
}

function throwDynamite() {
  const origin = (mode === 'car' ? car.position : player.position).clone();
  origin.y += 1.15;
  origin.addScaledVector(aimDir, 0.8);
  const mesh = createDynamiteMesh();
  mesh.position.copy(origin);
  scene.add(mesh);
  activeDynamites.push({
    mesh,
    velocity: aimDir.clone().multiplyScalar(10).setY(6),
    remaining: 6,
    settled: false
  });
  showToast('Dinamite lanciata: esplode tra 6 secondi');
}

function updateDynamites(dt) {
  for (let i = activeDynamites.length - 1; i >= 0; i--) {
    const dynamite = activeDynamites[i];
    dynamite.remaining -= dt;
    if (!dynamite.settled) {
      dynamite.velocity.y -= 16 * dt;
      const next = dynamite.mesh.position.clone().addScaledVector(dynamite.velocity, dt);
      if (next.y <= 0.2 || collidesBuilding(next.x, next.z, 0.14)) {
        dynamite.mesh.position.y = 0.2;
        dynamite.velocity.set(0, 0, 0);
        dynamite.settled = true;
      } else {
        dynamite.mesh.position.copy(next);
        dynamite.mesh.rotation.z += dt * 8;
      }
    }
    if (dynamite.remaining <= 0) {
      explodeDynamite(dynamite.mesh.position);
      scene.remove(dynamite.mesh);
      disposeObjectResources(dynamite.mesh);
      activeDynamites.splice(i, 1);
    }
  }
}

function createExplosionEffect(position) {
  const group = new THREE.Group();
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.7, 16, 10),
    new THREE.MeshBasicMaterial({color: 0xff6a24, transparent: true, opacity: 0.8, wireframe: true})
  );
  // il lampo di luce solo in qualità alta: aggiungere una luce causa uno scatto
  Perf.flash(position, 0xff5a22, 3.5, 16, 0.7);
  const light = null;
  group.add(sphere);
  if (light) group.add(light);
  group.position.copy(position);
  scene.add(group);
  explosionEffects.push({group, age: 0, sphere, light});
}

function createEnvironmentDamageMark(position, radius) {
  const crater = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.65, 12),
    new THREE.MeshBasicMaterial({color: 0x18181b, transparent: true, opacity: 0.95, depthWrite: false})
  );
  const inner = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.42, 10),
    new THREE.MeshBasicMaterial({color: 0x050505, transparent: true, opacity: 0.98, depthWrite: false})
  );
  outer.rotation.x = inner.rotation.x = -Math.PI / 2;
  outer.position.y = inner.position.y = 0.045;
  crater.add(outer, inner);
  crater.position.set(position.x, 0, position.z);
  scene.add(crater);
  environmentDamageMarks.push(crater);
  if (environmentDamageMarks.length > 15) {   // limite ai crateri accumulati
    const oldest = environmentDamageMarks.shift();
    scene.remove(oldest);
    disposeObjectResources(oldest);
  }
}

function destroyStructureAt(position, radius) {
  let closest = null;
  let closestDistance = Infinity;
  destructibleStructures.forEach(structure => {
    if (structure.destroyed) return;
    const x = Math.max(structure.bounds.minX, Math.min(position.x, structure.bounds.maxX));
    const z = Math.max(structure.bounds.minZ, Math.min(position.z, structure.bounds.maxZ));
    const distance = Math.hypot(position.x - x, position.z - z);
    if (distance <= radius && distance < closestDistance) {
      closest = structure;
      closestDistance = distance;
    }
  });
  if (!closest) return;
  closest.destroyed = true;
  closest.meshes.forEach(mesh => scene.remove(mesh));
  if (closest.colliders) ShopInteriors.destroy(closest.colliders);
  const index = buildingsAABB.indexOf(closest.bounds);
  if (index >= 0) buildingsAABB.splice(index, 1);

  const bounds = closest.bounds;
  const height = bounds.maxY;
  const holeHalfX = Math.min(radius * 0.45, (bounds.maxX - bounds.minX) * 0.28);
  const holeHalfZ = Math.min(radius * 0.45, (bounds.maxZ - bounds.minZ) * 0.28);
  const holeCenterX = Math.max(bounds.minX + holeHalfX, Math.min(position.x, bounds.maxX - holeHalfX));
  const holeCenterZ = Math.max(bounds.minZ + holeHalfZ, Math.min(position.z, bounds.maxZ - holeHalfZ));
  const holeMinX = holeCenterX - holeHalfX;
  const holeMaxX = holeCenterX + holeHalfX;
  const holeMinZ = holeCenterZ - holeHalfZ;
  const holeMaxZ = holeCenterZ + holeHalfZ;
  const fragments = [
    {minX: bounds.minX, maxX: holeMinX, minZ: bounds.minZ, maxZ: bounds.maxZ},
    {minX: holeMaxX, maxX: bounds.maxX, minZ: bounds.minZ, maxZ: bounds.maxZ},
    {minX: holeMinX, maxX: holeMaxX, minZ: bounds.minZ, maxZ: holeMinZ},
    {minX: holeMinX, maxX: holeMaxX, minZ: holeMaxZ, maxZ: bounds.maxZ}
  ];

  fragments.forEach(fragment => {
    const width = fragment.maxX - fragment.minX;
    const depth = fragment.maxZ - fragment.minZ;
    if (width <= 0.2 || depth <= 0.2) return;
    const geometry = new THREE.BoxGeometry(width, height, depth);
    const material = Array.isArray(closest.building.material)
      ? closest.building.material.map(faceMaterial => faceMaterial.clone())
      : closest.building.material.clone();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(
      (fragment.minX + fragment.maxX) / 2,
      height / 2,
      (fragment.minZ + fragment.maxZ) / 2
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({color: 0x120b0b, transparent: true, opacity: 0.8})
    );
    edges.position.copy(mesh.position);
    scene.add(edges);
    buildingsAABB.push({
      minX: fragment.minX,
      maxX: fragment.maxX,
      minZ: fragment.minZ,
      maxZ: fragment.maxZ,
      maxY: height
    });
  });
}

function explodeDynamite(position) {
  const explosionRadius = 8;
  createExplosionEffect(position);
  frightenDrivers(position, 35);
  createEnvironmentDamageMark(position, explosionRadius);
  destroyStructureAt(position, explosionRadius);

  const target = mode === 'car' ? car.position : player.position;
  const playerDistance = dist2D(position, target);
  if (playerDistance <= explosionRadius) {
    state.health = 0;
  }

  for (let i = pedestrians.length - 1; i >= 0; i--) {
    if (dist2D(position, pedestrians[i].mesh.position) > explosionRadius) continue;
    const away = pedestrians[i].mesh.position;
    Ragdoll.spawn(pedestrians[i].mesh, (away.x - position.x) * 4, (away.z - position.z) * 4);
    pedestrians.splice(i, 1);
  }

  policeCars.forEach(unit => {
    unit.officers = unit.officers.filter(officer => {
      if (dist2D(position, officer.mesh.position) > explosionRadius) return true;
      spawnDeathAnimation(officer.mesh);
      scene.remove(officer.mesh);
      recordOfficerKill(unit);
      return false;
    });
  });

  worldVehicles.forEach(vehicle => {
    if (dist2D(position, vehicle.position) <= explosionRadius) breakVehicle(vehicle);
  });
  policeCars.forEach(unit => {
    if (dist2D(position, unit.mesh.position) <= explosionRadius) breakVehicle(unit.mesh);
  });
}

function updateExplosionEffects(dt) {
  for (let i = explosionEffects.length - 1; i >= 0; i--) {
    const effect = explosionEffects[i];
    effect.age += dt;
    const progress = Math.min(1, effect.age / 0.7);
    effect.sphere.scale.setScalar(1 + progress * 8);
    effect.sphere.material.opacity = 0.8 * (1 - progress);
    if (effect.light) effect.light.intensity = 3.5 * (1 - progress);
    if (progress >= 1) {
      scene.remove(effect.group);
      disposeObjectResources(effect.group);
      explosionEffects.splice(i, 1);
    }
  }
}

function reloadWeapon() {
  const weaponKey = currentWeapon;
  const weapon = WEAPONS[weaponKey];
  if (weapon.consumable) return;
  if (isReloading || ammo[weaponKey] >= weapon.magazine) return;
  isReloading = true;
  const token = ++reloadToken;
  playReloadStartSound();
  showToast('Ricarica in corso...');
  setTimeout(() => {
    if (token !== reloadToken) return;
    ammo[weaponKey] = weapon.magazine;
    isReloading = false;
    playReloadCompleteSound();
    updateAmmoHUD();
    showToast('Arma ricaricata');
  }, weapon.reloadTime * 1000);
  updateAmmoHUD();
}

function tryHit(origin, dir, weapon) {
  const maxRange = weapon.range;

  // check colpiti: pedoni (il bersaglio è al livello del busto, non dei piedi)
  for (let i = pedestrians.length - 1; i >= 0; i--) {
    const ped = pedestrians[i];
    const targetPos = ped.mesh.position.clone(); targetPos.y += 0.95;
    if (hitTest(origin, dir, targetPos, 0.62, maxRange)) {
      Ragdoll.shot(ped.mesh, dir.x, dir.z);
      pedestrians.splice(i, 1);
      addWanted(weapon.pedWanted);
      playKillSound();
      showToast('Hai sparato a un civile! +ricercato');
      return;
    }
  }
  // check colpiti: autisti delle auto civili (per poterle rubare)
  for (const v of worldVehicles) {
    if (!v.userData.hasDriver || v.userData.driverMesh === player) continue;
    const worldPos = new THREE.Vector3();
    v.userData.driverMesh.getWorldPosition(worldPos);
    worldPos.y += 1.2;
    if (hitTest(origin, dir, worldPos, 0.7, maxRange)) {
      Ragdoll.shotDriver(v, v.userData.driverMesh);
      v.userData.hasDriver = false;
      v.userData.driverMesh = null;
      addWanted(weapon.pedWanted);
      playKillSound();
      showToast('Autista eliminato!');
      return;
    }
  }
  // check colpiti: agenti a piedi e auto della polizia
  for (let ui = policeCars.length - 1; ui >= 0; ui--) {
    const unit = policeCars[ui];
    let hitSomething = false;
    for (let oi = unit.officers.length - 1; oi >= 0; oi--) {
      const off = unit.officers[oi];
      const offTarget = off.mesh.position.clone(); offTarget.y += 0.95;
      if (hitTest(origin, dir, offTarget, 0.62, maxRange)) {
        spawnDeathAnimation(off.mesh);
        scene.remove(off.mesh);
        unit.officers.splice(oi, 1);
        recordOfficerKill(unit);
        addWanted(weapon.copWanted);
        playKillSound();
        showToast('Agente neutralizzato!');
        hitSomething = true;
        break;
      }
    }
    if (hitSomething) return;
    const carTarget = unit.mesh.position.clone(); carTarget.y += 0.8;
    if (hitTest(origin, dir, carTarget, 2.4, maxRange)) {
      if (unit.state === 'patrol') {
        unit.state = 'chasing';
        unit.exitTimer = 0;
        addWanted(1);
        showToast('Volante attivata! +1 stella');
        return;
      }

      // l'auto della polizia è blindata: il colpo viene assorbito, non si distrugge sparandole.
      // va eliminata uccidendo gli agenti quando scendono per arrestarti.
      const now = clock.elapsedTime;
      if (now - lastArmorToast > 1.2) {
        lastArmorToast = now;
        showToast('L\'auto della paolozia è blindata! Aspetta che scendano gli agenti e falli fuori.');
      }
      return;
    }
  }
}

function hitTest(origin, dir, targetPos, radius, maxRange) {
  const toTarget = targetPos.clone().sub(origin);
  const dist = toTarget.length();
  if (dist > (maxRange || 90)) return false;
  const dirN = dir.clone().normalize();
  const projLen = toTarget.dot(dirN);
  if (projLen < 0) return false;
  const closest = origin.clone().add(dirN.clone().multiplyScalar(projLen));
  // un minimo di tolleranza in più a lunga distanza, per compensare le
  // micro-imprecisioni del mirino quando il bersaglio è molto lontano
  const effectiveRadius = radius + dist * 0.012;
  return closest.distanceTo(targetPos) < effectiveRadius;
}

function addWanted(n) {
  if (state.permanentWanted) {
    state.wanted = MAX_STARS + 1;
    lastCrimeTime = clock.elapsedTime;
    return;
  }
  state.wanted = Math.min(MAX_STARS, state.wanted + n);
  lastCrimeTime = clock.elapsedTime;
}

// ---------------------------------------------------------------------