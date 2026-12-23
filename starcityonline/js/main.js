// UPDATE LOOP PIECES
// ---------------------------------------------------------------------
const daySkyColor = new THREE.Color(0x8ec9ff);
const nightSkyColor = new THREE.Color(0x050515);
const currentSkyColor = new THREE.Color();
const nearbyHeadlightVehicles = [];
// Numero di veicoli vicini che possono avere il faro "reale" (luce dinamica)
// acceso contemporaneamente. Tenerlo basso (4-6) perché ogni luce attiva ha
// un costo per-pixel; oltre le ~8-10 su hardware modesto si può ricominciare
// a percepire lag. Le ombre restano disattivate apposta (vedi sotto).
const LOW_PERF_MOBILE = window.matchMedia('(pointer: coarse)').matches;
const HUD_UPDATE_INTERVAL = 1 / 30;
const DAY_NIGHT_CYCLE_SECONDS = 240;
const driftSmokeParticles = [];
const DRIFT_SMOKE_POOL_SIZE = LOW_PERF_MOBILE ? 36 : 84;
let driftSmokeTexture = null;
let driftSmokeTimer = 0;
let driftSmokeCar = null;
let driftSmokeRearWheels = [];
let currentDriftIntensity = 0;
let playerJumpVelocity = 0;
let spaceJumpKeyDown = false;
let hudUpdateTimer = 0;
let lastHudWanted = null;
let animationFrameId = null;
const carForwardScratch = new THREE.Vector3();
const carSideScratch = new THREE.Vector3();
const playerForwardScratch = new THREE.Vector3();
const playerRightScratch = new THREE.Vector3();
const cameraWorldUp = new THREE.Vector3(0, 1, 0);
const cameraRightScratch = new THREE.Vector3();
const cameraPivotScratch = new THREE.Vector3();
const cameraPositionScratch = new THREE.Vector3();
const cameraLookAtScratch = new THREE.Vector3();

function disposeObjectResources(object, disposeGeometry = true) {
  object.traverse(part => {
    if (disposeGeometry && part.geometry) part.geometry.dispose();
    if (!part.material) return;
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    materials.forEach(material => material.dispose());
  });
}

function getVehicleDisplaySpeedFactor(vehicleType) {
  if (vehicleType === 'supercar') return 280 / 52;
  if (vehicleType === 'closedTruck' || vehicleType === 'truck' || vehicleType === 'quad') return 80 / 15;
  if (vehicleType === 'police') return 120 / 22;
  return 130 / 24;
}

function getDisplayedSpeedKmh(speedValue, vehicleType) {
  const v = Math.abs(speedValue);
  return Math.round(v * getVehicleDisplaySpeedFactor(vehicleType));
}

function getVehicleDisplayMaxKmh(vehicle) {
  // include il motore potenziato comprato in officina
  // senza il boost temporaneo del nitro
  return Math.round(getVehicleStockMaxKmh(vehicle) * Workshop.getPerformance(vehicle, false).speed);
}

function getVehicleStockMaxKmh(vehicle) {
  if (!vehicle || !vehicle.userData) return 130;
  if (Number.isFinite(vehicle.userData.commandMaxKmh)) return vehicle.userData.commandMaxKmh;
  if (vehicle.userData.isBike) return Math.round(130 * (vehicle.userData.topSpeedMult || 1));
  const vehicleType = vehicle.userData.vehicleType || 'standard';
  if (vehicleType === 'supercar') return 280;
  if (vehicleType === 'closedTruck' || vehicle.userData.isTruck) return 80;
  if (vehicle.userData.isPolice) return 120;
  return 130;
}

// --- FIX LAG FARI NOTTURNI ---
// Prima, il ricalcolo colore fari + distanza + sort veniva fatto per OGNI
// veicolo, OGNI frame (fino a 60 volte al secondo). Ora:
// 1) il colore dei fari (bulb) si aggiorna solo quando cambia giorno/notte
// 2) la selezione dei veicoli vicini + il sort vengono throttlati
let lastActiveHeadlights = null;
let headlightUpdateTimer = 0;
const HEADLIGHT_UPDATE_INTERVAL = 0.15; // ricalcola ~6-7 volte al secondo invece di 60

function updateCar(dt) {
  currentDriftIntensity = 0;
  playerJumpVelocity = 0;
  spaceJumpKeyDown = !!keys[' '];
  const defaultAccel = 14, defaultReverseMax = -12, friction = 0.98, baseBrakeForce = 22, turnRate = 1.9;

  if (collidesBuildingForVehicle(car, car.position.x, car.position.z)) {
    recoverVehicleFromBuilding(car);
    carDriftVelocity.set(0, 0, 0);
  }

  if (car.userData.isWrecked) {
    carSpeed = 0;
    document.getElementById('speed-val').textContent = '0';
    return;
  }

  const vehicleType = car.userData.vehicleType || 'standard';
  const isTruck = vehicleType === 'closedTruck' || car.userData.isTruck;
  const isSupercar = vehicleType === 'supercar';
  const bikeTopSpeedMult = car.userData.isBike ? car.userData.topSpeedMult || 1 : 1;

  const accelBase = isTruck ? 18 : isSupercar ? 42 : defaultAccel;
  const reverseBase = isTruck ? -12 : isSupercar ? -28 : defaultReverseMax;
  const maxBaseSpeed = (isTruck ? PLAYER_TRUCK_MAX_SPEED : isSupercar ? PLAYER_SUPERCAR_MAX_SPEED : PLAYER_BASE_MAX_SPEED) * bikeTopSpeedMult;

  // più la carrozzeria è ammaccata, più il motore rende poco: accelerazione,
  // velocità massima e retromarcia scendono tutte in base al danno accumulato
  const dmgFactor = vehicleSpeedMult(car);
  const perf = Workshop.getPerformance(car); // modifiche comprate in officina
  const accel = accelBase * dmgFactor * perf.accel;
  const maxSpeed = (Number.isFinite(car.userData.commandMaxKmh)
    ? car.userData.commandMaxKmh / getVehicleDisplaySpeedFactor(vehicleType)
    : maxBaseSpeed) * dmgFactor * perf.speed;
  const reverseMax = reverseBase * dmgFactor;
  const brakeForce = baseBrakeForce * perf.brake;
  car.userData.maxSpeedNow = maxSpeed; // usata dall'officina: l'impennata richiede la velocità massima

  if (keys['w']) carSpeed += accel * touchMoveIntensity * dt;
  else if (keys['s']) carSpeed -= brakeForce * touchMoveIntensity * dt;
  else carSpeed *= Math.pow(friction, dt * 60);

  const isFlying = car.userData.flyEnabled === true;
  if (isFlying) {
    if (keys[' ']) car.position.y = Math.min(100, car.position.y + 12 * dt);
    else if (keys['shift']) car.position.y = Math.max(0, car.position.y - 12 * dt);
  } else if (keys[' ']) {
    carSpeed *= Math.pow(0.9, dt * 60 * perf.brake);
  }
  setVehicleBrakeLights(
    car,
    (keys['s'] && !keys['w']) || (!isFlying && keys[' '])
  );

  // dopo il nitro la velocità in eccesso cala gradualmente invece di tagliarsi di colpo
  if (perf.coast && carSpeed > maxSpeed) carSpeed = Math.max(maxSpeed, carSpeed - (22 + accel) * dt);
  else carSpeed = Math.max(reverseMax, Math.min(maxSpeed, carSpeed));

  const speedFactor = Math.min(1, Math.abs(carSpeed) / 8);
  if (keys['a']) car.rotation.y += turnRate * perf.turn * dt * speedFactor;
  if (keys['d']) car.rotation.y -= turnRate * perf.turn * dt * speedFactor;

  const steerInput = (keys['a'] ? 1 : 0) - (keys['d'] ? 1 : 0);
  if (car.userData.isBike && car.userData.chassis) {
    updateVehicleLean(car, dt, carSpeed, steerInput);
  }
  if (isFlying) {
    carDriftVelocity.set(0, 0, 0);
  } else {
    if (keys['shift'] && steerInput !== 0 && Math.abs(carSpeed) > 4) {
      carSideScratch.set(Math.cos(car.rotation.y), 0, -Math.sin(car.rotation.y));
      const lateralAcceleration = -carSpeed * turnRate * speedFactor * steerInput;
      carDriftVelocity.addScaledVector(carSideScratch, lateralAcceleration * dt);
    }

    const tireGrip = (keys['shift'] ? 0.8 : 4.5) * perf.grip;
    carDriftVelocity.multiplyScalar(Math.exp(-tireGrip * dt));
    const maxDriftSpeed = 36;
    if (carDriftVelocity.length() > maxDriftSpeed) {
      carDriftVelocity.setLength(maxDriftSpeed);
    }
  }

  carForwardScratch.set(Math.sin(car.rotation.y), 0, Math.cos(car.rotation.y));
  const nx = car.position.x + (carForwardScratch.x * carSpeed + carDriftVelocity.x) * dt;
  const nz = car.position.z + (carForwardScratch.z * carSpeed + carDriftVelocity.z) * dt;

  if (!collidesBuildingForVehicle(car, nx, nz)) {
    car.position.x = nx;
    car.position.z = nz;
  } else {
    // Gli urti contro i palazzi usano lo stesso danno permanente degli scontri
    // fra veicoli: integrita e velocita massima scendono insieme.
    if (Math.abs(carSpeed) > 7) playCrashSound(Math.abs(carSpeed), car.position);
    registerBuildingImpact(car, Math.abs(carSpeed));
    carSpeed *= -0.3;
    carDriftVelocity.multiplyScalar(-0.3);
  }

  // limiti mappa
  const lim = CITY_HALF + 15;
  car.position.x = Math.max(-lim - 180, Math.min(lim, car.position.x));
  car.position.z = Math.max(-lim, Math.min(lim, car.position.z));

  car.userData.wheels.forEach(w => w.rotation.x -= carSpeed * dt * 2);

  // investimento pedoni
  if (Math.abs(carSpeed) > 6 && car.position.y <= 2.5) {
    for (let i = pedestrians.length - 1; i >= 0; i--) {
      const pedestrian = pedestrians[i].mesh.position;
      const hit = car.userData.isBike
        ? vehicleOverlapsCircle(car, pedestrian.x, pedestrian.z, 0.45)
        : dist2D(car.position, pedestrian) < 1.45;
      if (hit) {
        spawnDeathAnimation(pedestrians[i].mesh);
        scene.remove(pedestrians[i].mesh);
        pedestrians.splice(i, 1);
        addWanted(1);
        playKillSound();
        showToast('Hai investito un pedone! +ricercato');
      }
    }
  }

  const speedKmh = getDisplayedSpeedKmh(carSpeed, vehicleType);
  const speedGaugeFill = document.getElementById('speed-gauge-fill');
  const capKmh = getVehicleDisplayMaxKmh(car);
  const speedPct = Math.min(100, (speedKmh / Math.max(1, capKmh)) * 100);
  if (speedGaugeFill) speedGaugeFill.style.width = speedPct + '%';
  document.getElementById('speed-val').textContent = speedKmh;
  emitDriftSmoke(dt);

  // missione: raggiungi il marker
  if (missionMarker && dist2D(car.position, missionMarker.position) < 3.5) {
    state.money += 200;
    showToast('Consegna completata! +$200');
    spawnMissionMarker();
  }
}

function createDriftSmokePool() {
  if (driftSmokeParticles.length) return;

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d');
  const image = context.createImageData(canvas.width, canvas.height);
  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const nx = (x + 0.5) / 64 - 1;
      const ny = (y + 0.5) / 64 - 1;
      const turbulence =
        Math.sin(nx * 8 + ny * 4) * 0.13 +
        Math.sin(ny * 11 - nx * 5) * 0.09 +
        Math.sin((nx + ny) * 17) * 0.045;
      const distance = Math.hypot(nx, ny * 1.12) + turbulence;
      const edge = Math.max(0, Math.min(1, (1.02 - distance) / 0.32));
      const density = Math.pow(edge, 1.25) * (0.72 + Math.random() * 0.28);
      const index = (y * canvas.width + x) * 4;
      const shade = 210 + Math.floor(Math.random() * 36);
      image.data[index] = shade;
      image.data[index + 1] = Math.min(255, shade + 2);
      image.data[index + 2] = Math.min(255, shade + 5);
      image.data[index + 3] = Math.round(density * 220);
    }
  }
  context.putImageData(image, 0, 0);
  driftSmokeTexture = new THREE.CanvasTexture(canvas);
  driftSmokeTexture.encoding = THREE.sRGBEncoding;

  for (let i = 0; i < DRIFT_SMOKE_POOL_SIZE; i++) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: driftSmokeTexture,
      color: 0xc8ced2,
      transparent: true,
      opacity: 0,
      depthWrite: false
    }));
    sprite.visible = false;
    sprite.userData.velocity = new THREE.Vector3();
    sprite.userData.active = false;
    scene.add(sprite);
    driftSmokeParticles.push(sprite);
  }
}

function emitDriftSmoke(dt) {
  currentDriftIntensity = 0;
  if (carDriftVelocity.lengthSq() < 0.001) {
    driftSmokeTimer = 0;
    return;
  }

  carForwardScratch.set(Math.sin(car.rotation.y), 0, Math.cos(car.rotation.y));
  carSideScratch.set(Math.cos(car.rotation.y), 0, -Math.sin(car.rotation.y));
  const forwardSpeed = carSpeed + carDriftVelocity.dot(carForwardScratch);
  const lateralSpeed = carDriftVelocity.dot(carSideScratch);
  const speed = Math.hypot(forwardSpeed, lateralSpeed);
  const slipAngle = Math.atan2(Math.abs(lateralSpeed), Math.max(1, Math.abs(forwardSpeed)));
  const speedFactor = Math.max(0, Math.min(1, (speed - 7) / 15));
  const intensity = Math.max(0, Math.min(1, (slipAngle - 0.12) / 0.55)) * speedFactor;
  currentDriftIntensity = intensity;

  if (intensity <= 0.02 || car.position.y > 1.5) {
    driftSmokeTimer = 0;
    return;
  }

  createDriftSmokePool();
  if (driftSmokeCar !== car) {
    driftSmokeCar = car;
    driftSmokeRearWheels = (car.userData.wheels || [])
      .filter(wheel => wheel.parent && wheel.parent.position.z < 0)
      .sort((a, b) => a.parent.position.z - b.parent.position.z)
      .slice(0, 2);
  }
  const rearWheels = driftSmokeRearWheels;
  if (rearWheels.length === 0) return;

  const interval = 0.09 - intensity * 0.06;
  const activeLimit = Math.min(getGraphicsSettings().smoke, DRIFT_SMOKE_POOL_SIZE);
  driftSmokeTimer -= dt;
  while (driftSmokeTimer <= 0) {
    rearWheels.forEach(wheel => {
      let particle = null;
      for (let i = 0; i < activeLimit; i++) {
        if (!driftSmokeParticles[i].userData.active) {
          particle = driftSmokeParticles[i];
          break;
        }
      }
      if (!particle) return;

      wheel.getWorldPosition(particle.position);
      particle.position.y = Math.max(0.42, particle.position.y);
      const data = particle.userData;
      data.active = true;
      data.age = 0;
      data.life = 1.35 + intensity * 0.8 + Math.random() * 0.4;
      data.startSize = 0.55 + Math.random() * 0.3;
      data.endSize = 2.2 + intensity * 2.7;
      data.opacity = 0.28 + intensity * 0.32;
      data.phase = Math.random() * Math.PI * 2;
      data.velocity.set(
        (carForwardScratch.x * forwardSpeed + carSideScratch.x * lateralSpeed) * 0.35 + (Math.random() - 0.5) * 0.8,
        0.5 + Math.random() * 0.65,
        (carForwardScratch.z * forwardSpeed + carSideScratch.z * lateralSpeed) * 0.35 + (Math.random() - 0.5) * 0.8
      );
      particle.material.opacity = data.opacity;
      particle.scale.set(data.startSize, data.startSize, 1);
      particle.visible = true;
    });
    driftSmokeTimer += interval;
  }
}

function updateDriftSmoke(dt) {
  driftSmokeParticles.forEach(particle => {
    const data = particle.userData;
    if (!data.active) return;

    data.age += dt;
    const progress = Math.min(1, data.age / data.life);
    data.velocity.y += 0.5 * dt;
    data.velocity.x += Math.sin(clock.elapsedTime * 2.2 + data.phase) * dt * 0.35;
    data.velocity.z += Math.cos(clock.elapsedTime * 1.9 + data.phase) * dt * 0.35;
    data.velocity.x *= Math.exp(-0.65 * dt);
    data.velocity.z *= Math.exp(-0.65 * dt);
    particle.position.addScaledVector(data.velocity, dt);

    const growth = progress * (2 - progress);
    const size = data.startSize + (data.endSize - data.startSize) * growth;
    particle.scale.set(size, size, 1);
    const fadeIn = Math.min(1, progress * 8);
    particle.material.opacity = data.opacity * fadeIn * Math.pow(1 - progress, 1.65);
    if (progress >= 1) {
      data.active = false;
      particle.visible = false;
    }
  });
}

function updatePlayerFoot(dt) {
  const isFlying = player.userData.flyEnabled === true;
  const moveSpeed = isFlying ? 24 : (keys['shift'] ? 7 : 4);
  player.rotation.y = yaw; // il personaggio guarda sempre dove punta il mirino

  if (isFlying) {
    spaceJumpKeyDown = !!keys[' '];
    if (keys[' ']) player.position.y = Math.min(100, player.position.y + 24 * dt);
    else if (keys['shift']) player.position.y = Math.max(0, player.position.y - 24 * dt);
  } else {
    const jumpPressed = keys[' '] && !spaceJumpKeyDown;
    spaceJumpKeyDown = !!keys[' '];
    if (jumpPressed && player.position.y <= 0) playerJumpVelocity = 8.5;
    if (player.position.y > 0 || playerJumpVelocity > 0) {
      player.position.y = Math.max(0, player.position.y + playerJumpVelocity * dt);
      playerJumpVelocity -= 23 * dt;
      if (player.position.y === 0) playerJumpVelocity = 0;
    }
  }

  playerForwardScratch.set(Math.sin(yaw), 0, Math.cos(yaw));
  playerRightScratch.set(Math.sin(yaw + Math.PI / 2), 0, Math.cos(yaw + Math.PI / 2));

  let mvx = 0, mvz = 0;
  if (keys['w']) {mvx += playerForwardScratch.x; mvz += playerForwardScratch.z;}
  if (keys['s']) {mvx -= playerForwardScratch.x; mvz -= playerForwardScratch.z;}
  if (keys['a']) {mvx += playerRightScratch.x; mvz += playerRightScratch.z;}
  if (keys['d']) {mvx -= playerRightScratch.x; mvz -= playerRightScratch.z;}

  const len = Math.sqrt(mvx * mvx + mvz * mvz);
  if (len > 0) {mvx /= len; mvz /= len;}

  if (isFlying) {
    player.position.x += mvx * moveSpeed * touchMoveIntensity * dt;
    player.position.z += mvz * moveSpeed * touchMoveIntensity * dt;
  } else {
    const mv = slideMove(player.position.x, player.position.z, mvx * moveSpeed * touchMoveIntensity * dt, mvz * moveSpeed * touchMoveIntensity * dt, 0.6);
    player.position.x = mv.x; player.position.z = mv.z;
    animateHumanoid(player, len * moveSpeed, dt);
  }
  document.getElementById('speed-val').textContent = len > 0 ? Math.round(moveSpeed * 3.6) : 0;
}

function updateCoins(dt) {
  const target = mode === 'car' ? car.position : player.position;
  coins.forEach(c => {
    c.rotation.z += dt * 3;
    if (dist2D(target, c.position) < 2.2) {
      const val = 10 + Math.floor(Math.random() * 40);
      state.money += val;
      playCoinPickupSound();
      respawnCoin(c);
      showToast('+ $' + val);
    }
  });
}

function updatePedestrians(dt) {
  for (let i = pedestrians.length - 1; i >= 0; i--) {
    const p = pedestrians[i];
    const userData = p.mesh.userData;

    if (userData.dyingAt) {
      if (clock.elapsedTime >= userData.dyingAt) {
        spawnDeathAnimation(p.mesh);
        scene.remove(p.mesh);
        pedestrians.splice(i, 1);
        playKillSound();
      } else {
        animateHumanoid(p.mesh, 0, dt);
      }
      continue;
    }

    if (userData.knockdownStartedAt !== undefined) {
      if (clock.elapsedTime < userData.knockdownUntil) {
        const progress = Math.min(1, (clock.elapsedTime - userData.knockdownStartedAt) / 0.28);
        const eased = progress * progress * (3 - 2 * progress);
        p.mesh.rotation.x = -Math.PI / 2 * eased;
        p.mesh.position.y = 0.32 * eased;
      } else {
        const progress = Math.min(1, (clock.elapsedTime - userData.knockdownUntil) / 0.32);
        p.mesh.rotation.x = -Math.PI / 2 * (1 - progress);
        p.mesh.position.y = 0.32 * (1 - progress);
        if (progress >= 1) {
          p.mesh.rotation.x = 0;
          p.mesh.position.y = 0;
          p.dir = userData.knockdownDirection;
          p.speed = userData.knockdownRestoreSpeed;
          p.timer = 1.2;
          delete userData.knockdownStartedAt;
          delete userData.knockdownUntil;
          delete userData.knockdownDirection;
          delete userData.knockdownRestoreSpeed;
        }
      }
      animateHumanoid(p.mesh, 0, dt);
      continue;
    }

    if (p.sidewalkTarget) {
      const dx = p.sidewalkTarget.x - p.mesh.position.x;
      const dz = p.sidewalkTarget.z - p.mesh.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= p.speed * dt) {
        p.mesh.position.set(p.sidewalkTarget.x, 0, p.sidewalkTarget.z);
        p.sidewalkRoute = p.sidewalkTarget.sidewalkRoute;
        p.sidewalkTarget = null;
        p.timer = 0;
      } else {
        p.dir = Math.atan2(dx, dz);
        const mv = slideMove(
          p.mesh.position.x,
          p.mesh.position.z,
          Math.sin(p.dir) * p.speed * dt,
          Math.cos(p.dir) * p.speed * dt,
          0.8
        );
        if (!mv.blocked) p.mesh.position.set(mv.x, 0, mv.z);
        p.mesh.rotation.y = p.dir;
        animateHumanoid(p.mesh, p.speed, dt);
        continue;
      }
    }

    if (!p.sidewalkRoute) {
      p.sidewalkTarget = findNearestSidewalkPoint(p.mesh.position.x, p.mesh.position.z);
      continue;
    }

    p.timer -= dt;
    if (p.timer <= 0) {
      const sidewalkDirection = p.sidewalkRoute.axis === 'vertical' ? 0 : Math.PI / 2;
      p.dir = sidewalkDirection + (Math.random() < 0.5 ? 0 : Math.PI);
      p.timer = 2 + Math.random() * 4;
    }
    const mv = slideMove(p.mesh.position.x, p.mesh.position.z, Math.sin(p.dir) * p.speed * dt, Math.cos(p.dir) * p.speed * dt, 0.8);
    const vertical = p.sidewalkRoute.axis === 'vertical';
    const along = vertical ? mv.z : mv.x;
    const alongMin = -CITY_HALF + ROAD_WIDTH / 2 + 0.8;
    const alongMax = CITY_HALF - ROAD_WIDTH / 2 - 0.8;
    if (mv.blocked || along < alongMin || along > alongMax) {
      p.dir += Math.PI;
      p.timer = 1.2;
    } else {
      const across = p.sidewalkRoute.roadCenter + p.sidewalkRoute.side * p.sidewalkRoute.offset;
      if (vertical) mv.x = across;
      else mv.z = across;
      p.mesh.position.x = mv.x;
      p.mesh.position.z = mv.z;
      p.mesh.rotation.y = p.dir;
    }
    animateHumanoid(p.mesh, p.speed, dt);
  }
}

function updateBullets(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    bullets[i].life -= dt;
    if (bullets[i].life <= 0) {
      scene.remove(bullets[i].mesh);
      // il materiale è condiviso: liberarlo costringerebbe a ricompilare lo shader
      bullets[i].mesh.geometry.dispose();
      bullets.splice(i, 1);
    }
  }
}

function updateWantedDecay() {
  if (state.permanentWanted) {
    state.wanted = MAX_STARS + 1;
    return;
  }
  if (state.wanted > 0 && clock.elapsedTime - lastCrimeTime > 9) {
    state.wanted -= 1;
    lastCrimeTime = clock.elapsedTime + 4; // spazia i decadimenti successivi
  }
}

function updateCamera(dt) {
  if (Workshop.updateCamera(dt)) return; // inquadratura fissa con il menu officina aperto

  const target = mode === 'car' ? car : player;
  const dist = mode === 'car' ? 8.5 : 4.6;
  const height = mode === 'car' ? 1.7 : 1.7;

  // direzione di mira calcolata da yaw/pitch (mouse look) — usata anche per sparare
  aimDir.set(
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    Math.cos(yaw) * Math.cos(pitch)
  ).normalize();

  cameraRightScratch.crossVectors(aimDir, cameraWorldUp).normalize();

  cameraPivotScratch.copy(target.position);
  cameraPivotScratch.y += height;

  // scarto laterale "da spalla": la camera si sposta di lato così il personaggio
  // non ti blocca più la visuale del mirino, come nelle sparatutto in 3ª persona
  const shoulderOffset = mode === 'car' ? 0.15 : 0.9;
  const viewDirection = cameraFrontView ? 1 : -1;
  cameraPositionScratch.copy(cameraPivotScratch)
    .addScaledVector(cameraRightScratch, shoulderOffset)
    .addScaledVector(aimDir, dist * viewDirection);

  Workshop.constrainCamera(cameraPositionScratch);
  camera.position.lerp(cameraPositionScratch, Math.min(1, dt * 10));
  Workshop.constrainCamera(camera.position);

  if (cameraFrontView) {
    cameraLookAtScratch.copy(cameraPivotScratch);
    cameraLookAtScratch.y += 0.8;
  } else {
    cameraLookAtScratch.copy(camera.position).addScaledVector(aimDir, 20);
  }
  camera.lookAt(cameraLookAtScratch);

  // zoom centrale quando si mira: riduce il campo visivo (effetto mirino/binocolo)
  const targetFov = aiming ? 32 : 65 + Workshop.getFovBoost(); // il nitro allarga il campo visivo
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 9);
  camera.updateProjectionMatrix();
}

function updateHUD() {
  document.getElementById('health-fill').style.width = Math.max(0, state.health) + '%';
  document.getElementById('money').textContent = '$ ' + Math.floor(state.money).toLocaleString('it-IT');
  if (lastHudWanted !== state.wanted) {
    let starsHTML = '';
    const extremeWanted = state.wanted > MAX_STARS;
    for (let i = 0; i < Math.max(MAX_STARS, state.wanted); i++) {
      const starClass = i < state.wanted
        ? `star-on${extremeWanted ? ' star-extreme' : ''}`
        : 'star-off';
      starsHTML += `<span class="${starClass}">★</span>`;
    }
    document.getElementById('stars').innerHTML = starsHTML;
    lastHudWanted = state.wanted;
  }
  const gameMinutes = Math.floor(((dayTime * 24 + 6) % 24) * 60);
  const gameHours = Math.floor(gameMinutes / 60);
  const minutePart = gameMinutes % 60;
  document.getElementById('game-time').textContent = `${String(gameHours).padStart(2, '0')}:${String(minutePart).padStart(2, '0')}`;
  const speedWrap = document.getElementById('speed-wrap');
  const carStatus = document.getElementById('car-status');
  if (mode === 'car') {
    speedWrap.style.display = 'block';
    carStatus.style.display = 'block';
    const pct = Math.max(0, vehicleSpeedMult(car) * 100);
    const vehicleType = car.userData.vehicleType || 'standard';
    const maxSpeed = getVehicleDisplayMaxKmh(car);
    document.getElementById('car-health-fill').style.width = pct + '%';
    document.getElementById('car-health-pct').textContent = Math.round(pct) + '%';
    document.getElementById('car-max-speed').textContent = maxSpeed + ' KM/H';
  } else {
    speedWrap.style.display = 'none';
    carStatus.style.display = 'none';
  }
}

let debugLastTime = performance.now();
let debugFrameCount = 0;
let debugFps = 0;
let debugFrameMs = 0;

function updateDebugPanel() {
  if (document.getElementById('debug-panel').style.display === 'none') return;
  const now = performance.now();
  debugFrameCount++;
  const elapsed = now - debugLastTime;
  if (elapsed < HUD_UPDATE_INTERVAL * 1000) return;
  debugFps = Math.round(debugFrameCount * 1000 / elapsed);
  debugFrameMs = elapsed / debugFrameCount;
  debugFrameCount = 0;
  debugLastTime = now;

  const target = mode === 'car' ? car : player;
  const x = target ? target.position.x.toFixed(1) : '0.0';
  const z = target ? target.position.z.toFixed(1) : '0.0';
  const speed = mode === 'car' ? getDisplayedSpeedKmh(carSpeed, car.userData.vehicleType || 'standard') : 0;
  const heading = target ? Math.round(THREE.MathUtils.radToDeg(target.rotation.y)) : 0;
  const cameraFov = Math.round(camera.fov);
  const daylight = Math.round(Math.max(0, Math.sin(dayTime * Math.PI * 2)) * 100);
  const vehicleState = car && car.userData.isWrecked ? 'WRECKED' : 'READY';
  const multiplayerDebug = window.getStarCityMultiplayerDebugInfo
    ? window.getStarCityMultiplayerDebugInfo()
    : '';
  document.getElementById('debug-readout').textContent =
    `FPS    ${debugFps || '--'}  ${debugFrameMs ? debugFrameMs.toFixed(1) : '--'} MS\n` +
    `MODE   ${mode.toUpperCase()}  HEAD ${heading}\n` +
    `POS    X ${x} / Z ${z}\n` +
    `SPEED  ${speed} KM/H  CAR ${vehicleState}\n` +
    `HEALTH ${Math.round(state.health)}\n` +
    `WANTED ${state.wanted}/${Math.max(MAX_STARS, state.wanted)}  AIM ${aiming ? 'ON' : 'OFF'}\n` +
    `CAMERA FOV ${cameraFov}  LOCK ${pointerLocked ? 'ON' : 'OFF'}\n` +
    `WORLD  DAY ${daylight}%  BUILD ${buildingsAABB.length}\n` +
    `ACTORS P:${pedestrians.length} C:${policeCars.length} V:${worldVehicles.length}\n` +
    `FX     BULLETS ${bullets.length}  COINS ${coins.length}` +
    (multiplayerDebug ? `\n${multiplayerDebug}` : '');
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {el.style.opacity = 0;}, 1800);
}

function updateDayNight(dt) {
  dayTime = (dayTime + dt / DAY_NIGHT_CYCLE_SECONDS) % 1;
  const settings = getGraphicsSettings();
  const angle = dayTime * Math.PI * 2;
  const radius = 300;
  const sunX = Math.cos(angle) * radius, sunY = Math.sin(angle) * radius + 40, sunZ = 60;
  const focus = mode === 'car' ? car.position : player.position;

  // l'area delle ombre segue il giocatore (allineata ai texel per ridurre lo sfarfallio)
  const texel = settings.shadowRange * 2 / settings.shadowMapSize;
  const focusX = Math.round(focus.x / texel) * texel;
  const focusZ = Math.round(focus.z / texel) * texel;
  sun.position.set(focusX + sunX, sunY, focusZ + sunZ);
  sun.target.position.set(focusX, 0, focusZ);
  sunMesh.position.set(sunX, sunY, sunZ);

  const daylight = Math.max(0, Math.sin(angle));
  sun.intensity = 0.15 + daylight * 1.1;
  hemi.intensity = 0.25 + daylight * 0.5;
  // di notte il sole è sotto l'orizzonte: inutile ricalcolare le ombre
  renderer.shadowMap.autoUpdate = daylight > 0;

  currentSkyColor.copy(nightSkyColor).lerp(daySkyColor, daylight);
  scene.background = currentSkyColor;
  if (!scene.fog) scene.fog = new THREE.Fog(currentSkyColor, 60, settings.viewDistance);
  else scene.fog.color.copy(currentSkyColor);
  scene.fog.far = settings.viewDistance;
  updateStarField(daylight, clock.elapsedTime);
  updateHeadlights(dt, daylight, settings);

  sunMesh.material.color.setHex(daylight > 0.15 ? 0xfff2c0 : 0xdfe6ff);
}

// Fari: il numero di luci accese resta costante per tutta la notte, perché
// ogni variazione obbliga Three.js a ricalcolare gli shader (scatti).
function updateHeadlights(dt, daylight, settings) {
  const maxLights = LOW_PERF_MOBILE ? Math.min(1, settings.headlights) : settings.headlights;
  const intensity = Math.max(0, 1 - daylight * 3.2) * 1.8;
  const lightTarget = mode === 'car' ? car.position : player.position;
  const isNight = daylight < 0.35;
  const activeCount = intensity > 0.01 ? maxLights : 0;

  headlightUpdateTimer += dt;
  const recompute = headlightUpdateTimer >= HEADLIGHT_UPDATE_INTERVAL || activeCount !== lastActiveHeadlights;
  if (recompute) {
    headlightUpdateTimer = 0;
    lastActiveHeadlights = activeCount;
    nearbyHeadlightVehicles.length = 0;
  }

  const processVehicle = vehicle => {
    const u = vehicle.userData;
    // colore delle lampadine: solo quando cambia (vale anche per i veicoli appena creati)
    if (u.bulbNight !== isNight && !u.isWrecked) {
      u.bulbNight = isNight;
      u.headlightBulbs?.forEach(bulb => bulb.material.color.setHex(isNight ? 0xfff7cc : 0x77736a));
    }
    const beam = u.headlight;
    if (!beam) return;
    if (recompute) {
      beam.visible = false;
      if (activeCount && vehicle.visible && !u.isWrecked) nearbyHeadlightVehicles.push(vehicle);
    } else if (beam.visible) {
      beam.intensity = u.headlightInRange ? intensity : 0;
    }
  };

  worldVehicles.forEach(processVehicle);
  policeCars.forEach(unit => processVehicle(unit.mesh));
  if (!recompute) return;

  nearbyHeadlightVehicles.sort((a, b) => {
    if (mode === 'car') {
      if (a === car) return -1;
      if (b === car) return 1;
    }
    return a.position.distanceToSquared(lightTarget) - b.position.distanceToSquared(lightTarget);
  });
  for (let i = 0; i < Math.min(activeCount, nearbyHeadlightVehicles.length); i++) {
    const vehicle = nearbyHeadlightVehicles[i];
    const beam = vehicle.userData.headlight;
    vehicle.userData.headlightInRange = dist2D(vehicle.position, lightTarget) < 85;
    beam.visible = true;
    beam.castShadow = false; // con più luci attive le ombre farebbero laggare
    beam.intensity = vehicle.userData.headlightInRange ? intensity : 0;
  }
}

// veicoli e persone nascosti nella nebbia non vengono disegnati
function updateDistanceCulling() {
  const limit = getGraphicsSettings().viewDistance;
  const focus = mode === 'car' ? car.position : player.position;
  const near = object => {
    const dx = object.position.x - focus.x, dz = object.position.z - focus.z;
    return dx * dx + dz * dz < limit * limit;
  };
  worldVehicles.forEach(vehicle => {vehicle.visible = vehicle === car || near(vehicle);});
  pedestrians.forEach(p => {p.mesh.visible = near(p.mesh);});
  policeCars.forEach(unit => {
    unit.mesh.visible = near(unit.mesh);
    unit.officers.forEach(officer => {officer.mesh.visible = near(officer.mesh);});
  });
}

function drawShopMarker(ctx, label, x, y) {
  ctx.save();
  ctx.fillStyle = '#ffd34d';
  ctx.strokeStyle = '#201d16';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(x, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#302819';
  ctx.strokeStyle = '#302819';

  if (label === 'BAR') {
    ctx.fillRect(x - 3, y - 2, 5, 5);
    ctx.beginPath();
    ctx.arc(x + 2.4, y - 0.5, 1.5, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 1.5, y - 3.2);
    ctx.lineTo(x - 1.5, y - 4.5);
    ctx.moveTo(x + 1, y - 3.2);
    ctx.lineTo(x + 1, y - 4.5);
    ctx.stroke();
  } else if (label === 'MARKET') {
    ctx.beginPath();
    ctx.moveTo(x - 3.5, y - 1.5);
    ctx.lineTo(x + 3.5, y - 1.5);
    ctx.lineTo(x + 2.8, y + 4);
    ctx.lineTo(x - 2.8, y + 4);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 1.5, y - 1.5);
    ctx.lineTo(x - 1, y - 3.8);
    ctx.lineTo(x + 1, y - 3.8);
    ctx.lineTo(x + 1.5, y - 1.5);
    ctx.stroke();
  } else if (label === 'FARMACIA') {
    ctx.fillRect(x - 1.5, y - 4, 3, 8);
    ctx.fillRect(x - 4, y - 1.5, 8, 3);
  } else if (label === 'PIZZERIA') {
    ctx.fillStyle = '#a94435';
    ctx.beginPath();
    ctx.moveTo(x - 4, y - 4);
    ctx.lineTo(x + 4, y - 2);
    ctx.lineTo(x + 1, y + 4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f6df92';
    [[-1.5, -1.5], [1, -0.5], [0, 1.5]].forEach(([dx, dy]) => {
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, 0.7, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (label === 'PANETTERIA') {
    ctx.fillStyle = '#b77b35';
    ctx.beginPath();
    ctx.ellipse(x, y + 0.5, 4, 2.7, -0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 1.7, y - 1);
    ctx.lineTo(x - 0.8, y + 0.2);
    ctx.moveTo(x + 0.5, y - 1.5);
    ctx.lineTo(x + 1.4, y - 0.3);
    ctx.stroke();
  } else if (label === 'OFFICINA') {
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(x, y, 2.4, 0, Math.PI * 2);
    ctx.stroke();
    for (let tooth = 0; tooth < 8; tooth++) {
      const angle = tooth * Math.PI / 4;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(angle) * 3, y + Math.sin(angle) * 3);
      ctx.lineTo(x + Math.cos(angle) * 4.3, y + Math.sin(angle) * 4.3);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawMinimap() {
  const canvas = document.getElementById('minimap');
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const scale = W / (BLOCKS * BLOCK_SIZE * 1.5);
  const target = mode === 'car' ? car.position : player.position;

  function toMap(x, z) {
    return [W / 2 + x * scale, H / 2 + z * scale];
  }

  // strade
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= BLOCKS; i++) {
    const pos = -CITY_HALF + i * BLOCK_SIZE;
    let [x1, y1] = toMap(pos, -CITY_HALF); let [x2, y2] = toMap(pos, CITY_HALF);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    [x1, y1] = toMap(-CITY_HALF, pos);[x2, y2] = toMap(CITY_HALF, pos);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }

  // mission marker
  if (missionMarker) {
    const [mx, my] = toMap(missionMarker.position.x, missionMarker.position.z);
    ctx.fillStyle = '#ffce33';
    ctx.beginPath(); ctx.arc(mx, my, 5, 0, Math.PI * 2); ctx.fill();
  }

  mapLocations.forEach(location => {
    const [x, y] = toMap(location.x, location.z);
    if (location.type === 'station') {
      ctx.fillStyle = '#2469c8';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y - 8);
      ctx.lineTo(x + 7, y - 5);
      ctx.lineTo(x + 6, y + 2);
      ctx.lineTo(x, y + 8);
      ctx.lineTo(x - 6, y + 2);
      ctx.lineTo(x - 7, y - 5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9px Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('P', x, y);
      return;
    }

    drawShopMarker(ctx, location.label, x, y);
  });

  // polizia
  ctx.fillStyle = '#3b7bff';
  policeCars.forEach(p => {
    const [x, y] = toMap(p.mesh.position.x, p.mesh.position.z);
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
  });
  ctx.fillStyle = '#ff3344';
  policeHelicopters.forEach(helicopter => {
    const [x, y] = toMap(helicopter.position.x, helicopter.position.z);
    ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
  });

  const multiplayer = window.StarCityMultiplayer;
  if (multiplayer?.isActive()) {
    // Multiplayer: sulla minimappa compaiono solo puntini bianchi per gli altri giocatori.
    ctx.fillStyle = '#ffffff';
    multiplayer.getPlayers().forEach(playerPosition => {
      const [x, y] = toMap(playerPosition.x, playerPosition.z);
      ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
    });
  } else {
    // Fuori dal multiplayer mostrano i civili a bordo dei veicoli.
    ctx.fillStyle = '#f2a65a';
    worldVehicles.forEach(vehicle => {
      if (!vehicle.userData.hasDriver || vehicle.userData.driverMesh === player) return;
      const [x, y] = toMap(vehicle.position.x, vehicle.position.z);
      ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
    });
  }

  // player
  const heading = mode === 'car' ? car.rotation.y : player.rotation.y;
  const directionX = Math.sin(heading);
  const directionY = Math.cos(heading);
  const sideX = directionY;
  const sideY = -directionX;
  const [centerX, centerY] = toMap(target.x, target.z);
  ctx.fillStyle = '#33ff77';
  ctx.beginPath();
  ctx.moveTo(centerX + directionX * 8, centerY + directionY * 8);
  ctx.lineTo(centerX - directionX * 5 + sideX * 5, centerY - directionY * 5 + sideY * 5);
  ctx.lineTo(centerX - directionX * 5 - sideX * 5, centerY - directionY * 5 - sideY * 5);
  ctx.closePath(); ctx.fill();

  // bordo cerchio
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.beginPath(); ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2); ctx.stroke();
}

// ---------------------------------------------------------------------
// BUSTED / DANNO
// ---------------------------------------------------------------------
function showBustedScreen(died) {
  document.getElementById('busted-title').textContent = died ? 'MORTO' : 'ARRESTATO';
  document.getElementById('busted-message').textContent = died
    ? 'Sei morto. Hai perso metà dei tuoi contanti...'
    : 'La polizia ti ha arrestato. Hai perso metà dei tuoi contanti...';
  const overlay = document.getElementById('busted-overlay');
  overlay.style.display = 'flex';
  setTimeout(() => {overlay.style.display = 'none';}, BUSTED_SCREEN_DURATION);
}

function doArrest(showOverlay = true) {
  const died = state.health <= 0;
  state.money = Math.floor(state.money / 2);
  state.health = 100;
  state.wanted = 0;
  state.permanentWanted = false;
  worldVehicles.forEach(vehicle => {
    if (vehicle.userData.isAbandonedPolice) {
      vehicle.userData.policeSixStarEligible = false;
    }
  });
  // se arrestato al volante, il giocatore va prima staccato dal veicolo
  if (mode === 'car') unmountPlayerFromVehicle(car);
  policeCars.forEach(p => removePoliceUnit(p));
  policeCars = [];
  if (car.userData.isAbandonedPolice) {
    const personalCar = worldVehicles.find(vehicle => vehicle.userData.isPlayerOwned);
    if (personalCar) car = personalCar;
  }
  if (!car.userData.isAbandonedPolice) {
    car.position.copy(CAR_SPAWN);
    car.rotation.y = 0;
  }
  carSpeed = 0; carDriftVelocity.set(0, 0, 0);
  player.position.copy(PLAYER_HOME); yaw = Math.PI; pitch = 0.08;
  playerJumpVelocity = 0; spaceJumpKeyDown = !!keys[' '];
  mode = 'foot'; updatePlayerVisibility();
  document.getElementById('mode-badge').textContent = 'A PIEDI';
  if (showOverlay) showBustedScreen(died);
}

function checkBusted() {
  if (state.health <= 0) {
    doArrest();
  }
}

// ---------------------------------------------------------------------
// MAIN LOOP
// ---------------------------------------------------------------------
function animate() {
  animationFrameId = null;
  if (!running || paused || window.__gameFatalError) return;

  const dt = Math.min(0.05, clock.getDelta());
  animationFrameId = requestAnimationFrame(animate);

  updateDayNight(dt);
  updateDistanceCulling();
  Workshop.update(dt);

  // con il menu officina aperto il resto del gioco è in attesa
  if (Workshop.isOpen()) {
    currentDriftIntensity = 0;
    updateVehicleEngine();
    updateDriftSound();
    updateSiren(dt);
    updateCamera(dt);
    renderer.render(scene, camera);
    return;
  }

  if (mode === 'car') updateCar(dt);
  else {
    currentDriftIntensity = 0;
    updatePlayerFoot(dt);
  }

  updateMedkitHealing(dt);
  updateDriftSmoke(dt);
  updateAutoFire(dt);
  worldVehicles.forEach(v => updateVehicleDoors(v, dt));
  updateTraffic(dt);
  updatePedestrians(dt);
  updatePolice(dt);
  updatePoliceHelicopters(dt);
  updateDeathAnimations(dt);
  resolveVehicleCollisions(dt);
  updateVehicleDamageEffects(dt);
  removeDestroyedVehicles();
  updateCoins(dt);
  updateBullets(dt);
  updateDynamites(dt);
  updateExplosionEffects(dt);
  updateWantedDecay();
  updateVehicleEngine();
  updateDriftSound();
  updateSiren(dt);
  updateCamera(dt);
  updateDebugPanel();
  hudUpdateTimer += dt;
  if (hudUpdateTimer >= HUD_UPDATE_INTERVAL) {
    hudUpdateTimer %= HUD_UPDATE_INTERVAL;
    updateHUD();
    drawMinimap();
  }
  if (window.StarCityMods) StarCityMods.update(dt);
  checkBusted();

  renderer.render(scene, camera);
}

function startAnimationLoop() {
  if (animationFrameId === null && running && !paused && !window.__gameFatalError) {
    animationFrameId = requestAnimationFrame(animate);
  }
}

window.addEventListener('gamefatalerror', () => {
  if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
  animationFrameId = null;
});

function syncPauseButton() {
  const pauseButton = document.getElementById('pause-button');
  if (!pauseButton) return;
  pauseButton.textContent = paused ? 'RIPRENDI' : 'PAUSA';
}

function togglePause(forceState) {
  if (!running || window.__gameFatalError) return;
  paused = typeof forceState === 'boolean' ? forceState : !paused;
  if (window.StarCityMods) StarCityMods.onPause(paused);
  const overlay = document.getElementById('pause-overlay');
  overlay.classList.toggle('visible', paused);
  document.body.classList.toggle('paused', paused);
  syncPauseButton();

  if (paused) {
    // i tasti rilasciati durante la pausa non devono restare "premuti"
    Object.keys(keys).forEach(key => {keys[key] = false;});
    aiming = false;
    mouseHeld = false;
    if (document.pointerLockElement) document.exitPointerLock();
    document.getElementById('crosshair').classList.remove('aiming');
    document.getElementById('scope-vignette').classList.remove('active');
    updatePlayerVisibility();
  } else {
    clock.getDelta();
    startAnimationLoop();
    if (!Workshop.isOpen() && renderer && document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) {
      const lockRequest = renderer.domElement.requestPointerLock();
      if (lockRequest && lockRequest.catch) lockRequest.catch(() => {});
    }
  }
}

function exitToMenu() {
  paused = false;
  running = false;
  if (document.pointerLockElement) document.exitPointerLock();
  window.location.reload();
}

function enterMobileFullscreen() {
  const isMobile = window.matchMedia('(pointer: coarse)').matches;
  if (!isMobile || document.fullscreenElement) return;
  const root = document.documentElement;
  const request = root.requestFullscreen || root.webkitRequestFullscreen;
  if (!request) return;
  Promise.resolve(request.call(root)).then(() => {
    if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
  }).catch(() => {});
}

// ---------------------------------------------------------------------
// START
// ---------------------------------------------------------------------
init();

const startButton = document.getElementById('start-btn');
let startInProgress = false;

function startGame(showLoading = true) {
  if (running || startInProgress) return;
  startInProgress = true;
  enterMobileFullscreen();

  const overlay = document.getElementById('start-overlay');
  const loading = document.getElementById('start-loading');
  const progressTrack = document.getElementById('start-progress-track');
  const progressFill = document.getElementById('start-progress-fill');
  const loadingStatus = document.getElementById('start-loading-status');
  const setProgress = (value, status) => {
    progressTrack.setAttribute('aria-valuenow', String(value));
    progressFill.style.width = value + '%';
    loadingStatus.textContent = status;
  };

  const stages = [
    {progress: 8, status: 'Preparazione della scena...', run: () => {
      document.getElementById('hud').style.display = 'block';
      document.body.classList.add('playing');
      clock.start();
      dayTime = 0;
      hudUpdateTimer = 0;
      debugLastTime = performance.now();
      debugFrameCount = 0;
    }},
    {progress: 18, status: 'Ottimizzazione degli oggetti visibili...', run: updateDistanceCulling},
    {progress: 30, status: 'Compilazione shader e materiali...', loadingOnly: true, run: () => renderer.compile(scene, camera)},
    {progress: 44, status: 'Aggiornamento ambiente e illuminazione...', run: () => updateDayNight(0)},
    {progress: 58, status: 'Aggiornamento interfaccia e HUD...', run: updateHUD},
    {progress: 70, status: 'Generazione minimappa...', run: drawMinimap},
    {progress: 82, status: 'Rendering del primo fotogramma...', run: () => renderer.render(scene, camera)},
    {progress: 92, status: 'Inizializzazione audio e mirino...', run: () => {
      initAudio();
      GameAudio.resume();
      updateCrosshairShape(WEAPONS[currentWeapon].crosshair);
    }}
  ];

  const finishStart = () => {
    running = true;
    paused = false;
    if (window.StarCityMods) StarCityMods.onStart();
    startAnimationLoop();
    setTimeout(() => {
      document.getElementById('controls-hint').classList.add('is-hidden');
    }, 4000);
    startInProgress = false;
  };

  if (!showLoading) {
    stages.filter(stage => !stage.loadingOnly).forEach(stage => stage.run());
    finishStart();
    overlay.style.display = 'none';
    return;
  }

  startButton.disabled = true;
  loading.hidden = false;
  const runLoadingStages = async () => {
    for (const stage of stages) {
      setProgress(stage.progress, stage.status);
      await new Promise(resolve => requestAnimationFrame(resolve));
      stage.run();
    }
    finishStart();
    setProgress(100, 'Gioco pronto!');
    setTimeout(() => {overlay.style.display = 'none';}, 300);
  };
  runLoadingStages().catch(error => {
    startInProgress = false;
    startButton.disabled = false;
    loadingStatus.textContent = 'Caricamento non riuscito. Riprova.';
    console.error('Errore durante il caricamento del gioco.', error);
  });
}

startButton.addEventListener('click', () => startGame());

document.getElementById('resume-btn').addEventListener('click', e => {
  e.preventDefault();
  e.stopPropagation();
  togglePause(false);
});

document.getElementById('pause-button').addEventListener('click', e => {
  e.preventDefault();
  e.stopPropagation();
  togglePause();
});

document.getElementById('exit-btn').addEventListener('click', exitToMenu);