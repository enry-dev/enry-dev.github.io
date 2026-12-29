// COLLISION HELPERS
// ---------------------------------------------------------------------
function dist2D(a, b) {
  const dx = a.x - b.x, dz = a.z - b.z; return Math.sqrt(dx * dx + dz * dz);
}

function collidesBuilding(x, z, margin) {
  return Perf.someBuilding(x, z, margin, b => {
    const dx = x - Math.max(b.minX, Math.min(x, b.maxX));
    const dz = z - Math.max(b.minZ, Math.min(z, b.maxZ));
    return dx * dx + dz * dz < margin * margin;
  });
}

function vehicleOverlapsBuilding(vehicle, building, x, z) {
  const sin = Math.sin(vehicle.rotation.y);
  const cos = Math.cos(vehicle.rotation.y);
  const {halfWidth, halfLength} = getVehicleCollisionSize(vehicle);
  const center = getVehicleCollisionCenter(vehicle, x, z);
  const projectionX = halfWidth * Math.abs(cos) + halfLength * Math.abs(sin);
  const projectionZ = halfWidth * Math.abs(sin) + halfLength * Math.abs(cos);

  const buildingTop = Number.isFinite(building.maxY) ? building.maxY : 3.2;
  if (vehicle.userData.flyEnabled && vehicle.position.y > buildingTop + 0.5) return false;

  const halfX = (building.maxX - building.minX) / 2;
  const halfZ = (building.maxZ - building.minZ) / 2;
  const deltaX = center.x - (building.minX + building.maxX) / 2;
  const deltaZ = center.z - (building.minZ + building.maxZ) / 2;

  return Math.abs(deltaX * sin + deltaZ * cos) <= halfLength + halfX * Math.abs(sin) + halfZ * Math.abs(cos) &&
    Math.abs(deltaX * cos - deltaZ * sin) <= halfWidth + halfX * Math.abs(cos) + halfZ * Math.abs(sin) &&
    Math.abs(deltaX) <= projectionX + halfX &&
    Math.abs(deltaZ) <= projectionZ + halfZ;
}

function collidesBuildingForVehicle(vehicle, x, z) {
  const {halfWidth, halfLength} = getVehicleCollisionSize(vehicle);
  const c = getVehicleCollisionCenter(vehicle, x, z);
  return Perf.someBuilding(c.x, c.z, halfWidth + halfLength, b => vehicleOverlapsBuilding(vehicle, b, x, z));
}

function vehiclePositionIsOccupied(vehicle, x, z) {
  const originalX = vehicle.position.x;
  const originalZ = vehicle.position.z;
  vehicle.position.set(x, vehicle.position.y, z);
  const bodies = [...worldVehicles, ...policeCars.map(unit => unit.mesh)];
  const occupied = bodies.some(other => other !== vehicle && getVehicleOverlap(vehicle, other));
  vehicle.position.set(originalX, vehicle.position.y, originalZ);
  return occupied;
}

function findSafeVehiclePosition(vehicle, candidateFactory, attempts = 60) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const candidate = candidateFactory(attempt);
    if (candidate.rot !== undefined) vehicle.rotation.y = candidate.rot;
    if (collidesBuildingForVehicle(vehicle, candidate.x, candidate.z)) continue;
    if (vehiclePositionIsOccupied(vehicle, candidate.x, candidate.z)) continue;
    return candidate;
  }
  return null;
}

function recoverVehicleFromBuilding(vehicle) {
  if (!collidesBuildingForVehicle(vehicle, vehicle.position.x, vehicle.position.z)) return;
  const origin = {x: vehicle.position.x, z: vehicle.position.z};
  const {halfWidth, halfLength} = getVehicleCollisionSize(vehicle);
  const sin = Math.sin(vehicle.rotation.y);
  const cos = Math.cos(vehicle.rotation.y);
  const projectionX = halfWidth * Math.abs(cos) + halfLength * Math.abs(sin);
  const projectionZ = halfWidth * Math.abs(sin) + halfLength * Math.abs(cos);
  const center = getVehicleCollisionCenter(vehicle);
  const intersecting = buildingsAABB.filter(building =>
    vehicleOverlapsBuilding(vehicle, building, origin.x, origin.z));
  const candidates = [];

  intersecting.forEach(building => {
    candidates.push(
      {x: origin.x + building.minX - projectionX - 0.05 - center.x, z: origin.z},
      {x: origin.x + building.maxX + projectionX + 0.05 - center.x, z: origin.z},
      {x: origin.x, z: origin.z + building.minZ - projectionZ - 0.05 - center.z},
      {x: origin.x, z: origin.z + building.maxZ + projectionZ + 0.05 - center.z}
    );
  });
  candidates.sort((a, b) => (a.x - origin.x) ** 2 + (a.z - origin.z) ** 2 -
    ((b.x - origin.x) ** 2 + (b.z - origin.z) ** 2));

  let safe = candidates.find(candidate =>
    !collidesBuildingForVehicle(vehicle, candidate.x, candidate.z) &&
      !vehiclePositionIsOccupied(vehicle, candidate.x, candidate.z));
  if (!safe) {
    safe = candidates.find(candidate =>
      !collidesBuildingForVehicle(vehicle, candidate.x, candidate.z));
  }
  if (!safe) {
    const directionCount = 16;
    for (let distance = 0.5; distance <= 12 && !safe; distance += 0.5) {
      for (let i = 0; i < directionCount; i++) {
        const angle = (i / directionCount) * Math.PI * 2;
        const candidate = {
          x: origin.x + Math.cos(angle) * distance,
          z: origin.z + Math.sin(angle) * distance
        };
        if (!collidesBuildingForVehicle(vehicle, candidate.x, candidate.z)) {
          safe = candidate;
          break;
        }
      }
    }
  }

  if (safe) vehicle.position.set(safe.x, vehicle.position.y, safe.z);
  vehicle.userData.vx = 0;
  vehicle.userData.vz = 0;
}

function slideMove(px, pz, dx, dz, margin, vehicle = null) {
  if (vehicle && collidesBuildingForVehicle(vehicle, px, pz)) {
    recoverVehicleFromBuilding(vehicle);
    px = vehicle.position.x;
    pz = vehicle.position.z;
  }
  const collides = (x, z) => vehicle ? collidesBuildingForVehicle(vehicle, x, z) : collidesBuilding(x, z, margin);
  const nx = px + dx, nz = pz + dz;
  if (!collides(nx, nz)) return {x: nx, z: nz, blocked: false};
  if (!collides(nx, pz)) return {x: nx, z: pz, blocked: true};
  if (!collides(px, nz)) return {x: px, z: nz, blocked: true};
  return {x: px, z: pz, blocked: true};
}

// ---------------------------------------------------------------------
// DANNI DA SCONTRO: proporzionali alla velocità d'impatto (vedi damage.js)
// ---------------------------------------------------------------------
const VEHICLE_CRASH_SOUND_COOLDOWN = 0.45;
let lastVehicleCrashSound = -Infinity;
const collisionBodies = [];

// Registra un singolo evento d'urto. Il cooldown vale anche se l'urto non
// danneggia il veicolo, evitando più tentativi nello stesso impatto prolungato.
function registerVehicleCollision(v, impactSpeed, dirX, dirZ) {
  if (!v || !v.userData) return false;
  if (v.userData.isWrecked) return false;
  if (v.userData.collisionCooldown > 0) return false;
  if (!Damage.collide(v, impactSpeed, dirX, dirZ)) return false;
  v.userData.collisionCooldown = 0.8;
  return true;
}

function registerBuildingImpact(vehicle, impactSpeed, dirX, dirZ) {
  if (!vehicle || impactSpeed <= 1.2) return false;
  const hit = registerVehicleCollision(vehicle, impactSpeed, dirX, dirZ);
  if (hit && vehicle === car && mode === 'car') {
    carSpeed *= 0.9;
    showToast('Impatto: integrita auto ridotta');
  }
  return hit;
}

// moltiplicatore attuale di velocità massima del veicolo (1 = nessuno scontro subito)
function vehicleSpeedMult(v) {
  if (!v || !v.userData) return 1;
  return v.userData.speedMult === undefined ? 1 : v.userData.speedMult;
}

function getVehicleAxes(vehicle) {
  const angle = vehicle.rotation.y;
  return {
    forward: {x: Math.sin(angle), z: Math.cos(angle)},
    side: {x: Math.cos(angle), z: -Math.sin(angle)}
  };
}

function getVehicleCollisionSize(vehicle) {
  if (!vehicle || !vehicle.userData) return {halfWidth: VEHICLE_HALF_WIDTH, halfLength: VEHICLE_HALF_LENGTH, centerOffset: {x: 0, z: 0}};
  if (vehicle.userData.isBike && vehicle.userData.bikeSpec) {
    const spec = vehicle.userData.bikeSpec;
    const scale = vehicle.scale.x;
    return {
      halfWidth: spec.collisionHalfWidth * scale,
      halfLength: spec.collisionHalfLength * scale,
      centerOffset: {x: 0, z: (spec.collisionCenterZ || 0) * scale}
    };
  }
  if (vehicle.userData.vehicleType === 'closedTruck') {
    return {halfWidth: 1.7, halfLength: 5.35, centerOffset: {x: 0, z: -3.5}};  // da z=-8.85 (paraurti posteriore) a z=1.85
  }
  const k = vehicle.userData.vehicleType === 'suv' ? 0.92 : 1;
  return {halfWidth: VEHICLE_HALF_WIDTH * k, halfLength: VEHICLE_HALF_LENGTH * k, centerOffset: {x: 0, z: 0}};
}

function getVehicleCollisionCenter(vehicle, x = vehicle.position.x, z = vehicle.position.z) {
  const {centerOffset} = getVehicleCollisionSize(vehicle);
  const axes = getVehicleAxes(vehicle);
  return {
    x: x + centerOffset.x * axes.side.x + centerOffset.z * axes.forward.x,
    z: z + centerOffset.x * axes.side.z + centerOffset.z * axes.forward.z
  };
}

function vehicleOverlapsCircle(vehicle, x, z, radius) {
  const {halfWidth, halfLength} = getVehicleCollisionSize(vehicle);
  const center = getVehicleCollisionCenter(vehicle);
  const axes = getVehicleAxes(vehicle);
  const dx = x - center.x, dz = z - center.z;
  const side = dx * axes.side.x + dz * axes.side.z;
  const forward = dx * axes.forward.x + dz * axes.forward.z;
  const nearestSide = Math.max(-halfWidth, Math.min(side, halfWidth));
  const nearestForward = Math.max(-halfLength, Math.min(forward, halfLength));
  const sideGap = side - nearestSide, forwardGap = forward - nearestForward;
  return sideGap * sideGap + forwardGap * forwardGap < radius * radius;
}

// I veicoli sono solidi per tutti i personaggi a piedi: chi finisce dentro
// la sagoma viene spostato fuori dal lato più vicino. Il margine resta sotto
// 0.45 così gli investimenti continuano a essere rilevati.
const CHARACTER_RADIUS = 0.35;

function pushOutOfVehicle(vehicle, pos) {
  if (pos.y > (vehicle.userData.isTruck ? 3.5 : 1.6)) return false;   // ci sta volando/saltando sopra
  if (!vehicleOverlapsCircle(vehicle, pos.x, pos.z, CHARACTER_RADIUS)) return false;
  const {halfWidth, halfLength} = getVehicleCollisionSize(vehicle);
  const c = getVehicleCollisionCenter(vehicle), axes = getVehicleAxes(vehicle);
  const dx = pos.x - c.x, dz = pos.z - c.z;
  let side = dx * axes.side.x + dz * axes.side.z;
  let ahead = dx * axes.forward.x + dz * axes.forward.z;
  const w = halfWidth + CHARACTER_RADIUS, l = halfLength + CHARACTER_RADIUS;
  if (w - Math.abs(side) < l - Math.abs(ahead)) side = (side < 0 ? -w : w);
  else ahead = (ahead < 0 ? -l : l);
  const x = c.x + side * axes.side.x + ahead * axes.forward.x;
  const z = c.z + side * axes.side.z + ahead * axes.forward.z;
  if (collidesBuilding(x, z, 0.1)) return false;                       // mai dentro un muro
  pos.x = x; pos.z = z;
  return true;
}

function separateCharactersFromVehicles() {
  const vehicles = [...worldVehicles, ...policeCars.map(unit => unit.mesh)];
  const free = mode === 'foot' && !Crash.isBusy() && !Ragdoll.busy();
  vehicles.forEach(v => {
    if (free && !v.userData.runningOver) pushOutOfVehicle(v, player.position);
    pedestrians.forEach(p => {
      if (p.mesh.userData.dyingAt || p.mesh.userData.knockdownStartedAt !== undefined) return;
      if (pushOutOfVehicle(v, p.mesh.position)) {p.dir += Math.PI; p.timer = 1.5;}
    });
    policeCars.forEach(unit => unit.officers.forEach(o => pushOutOfVehicle(v, o.mesh.position)));
  });
}

function projectVehicle(vehicle, axis) {
  const axes = getVehicleAxes(vehicle);
  const {halfWidth, halfLength} = getVehicleCollisionSize(vehicle);
  return halfWidth * Math.abs(axes.side.x * axis.x + axes.side.z * axis.z) +
    halfLength * Math.abs(axes.forward.x * axis.x + axes.forward.z * axis.z);
}

function getVehicleOverlap(a, b) {
  const axesA = getVehicleAxes(a), axesB = getVehicleAxes(b);
  const axes = [axesA.forward, axesA.side, axesB.forward, axesB.side];
  let smallestOverlap = Infinity;
  let smallestAxis = null;
  const centerA = getVehicleCollisionCenter(a);
  const centerB = getVehicleCollisionCenter(b);
  const centerDelta = {x: centerB.x - centerA.x, z: centerB.z - centerA.z};

  for (const axis of axes) {
    const distance = Math.abs(centerDelta.x * axis.x + centerDelta.z * axis.z);
    const overlap = projectVehicle(a, axis) + projectVehicle(b, axis) - distance;
    if (overlap <= 0) return null;
    if (overlap < smallestOverlap) {
      smallestOverlap = overlap;
      smallestAxis = axis;
    }
  }

  if (centerDelta.x * smallestAxis.x + centerDelta.z * smallestAxis.z < 0) {
    smallestAxis = {x: -smallestAxis.x, z: -smallestAxis.z};
  }
  return {overlap: smallestOverlap, nx: smallestAxis.x, nz: smallestAxis.z};
}

// ---------------------------------------------------------------------
// COLLISIONE FISICA FRA VEICOLI
// ---------------------------------------------------------------------
// stima la velocità "guidata" attuale di un veicolo (non il knockback residuo)
function getVehicleVelocity(v) {
  if (v === car) {
    if (mode === 'car') {
      return {
        x: Math.sin(car.rotation.y) * carSpeed + carDriftVelocity.x,
        z: Math.cos(car.rotation.y) * carSpeed + carDriftVelocity.z
      };
    }
    return {x: 0, z: 0};
  }
  const c = v.userData.coast;
  if (c) return {x: c.dx * c.speed, z: c.dz * c.speed};
  if (v.userData.hasDriver && v.userData.waypoint) {
    const s = v.userData.driveSpeed * vehicleSpeedMult(v);
    return {x: Math.sin(v.rotation.y) * s, z: Math.cos(v.rotation.y) * s};
  }
  const pu = policeCars.find(p => p.mesh === v);
  if (pu && pu.state === 'chasing') {
    const s = pu.speed * vehicleSpeedMult(v);
    return {x: Math.sin(v.rotation.y) * s, z: Math.cos(v.rotation.y) * s};
  }
  if (pu && pu.state === 'patrol') {
    const s = pu.patrolSpeed * vehicleSpeedMult(v);
    return {x: Math.sin(v.rotation.y) * s, z: Math.cos(v.rotation.y) * s};
  }
  return {x: 0, z: 0};
}

// veicoli fermi/abbandonati sono "più pesanti" da spostare di quelli guidati
function getVehicleMass(v) {
  if (v === car && mode === 'car') return 1;
  if (v.userData.hasDriver && v.userData.waypoint) return 1;
  const pu = policeCars.find(p => p.mesh === v);
  if (pu && pu.state === 'chasing') return 1.15;
  if (pu && pu.state === 'patrol') return 1;
  return 2.4;
}

// risolve tutte le collisioni fra coppie di veicoli: separa i corpi che si
// compenetrano e applica un rimbalzo fisico (knockback) in base alla massa
// e alla velocità d'impatto, con danno/suono se coinvolto il giocatore
function resolveVehicleCollisions(dt) {
  collisionBodies.length = 0;
  worldVehicles.forEach(vehicle => collisionBodies.push(vehicle));
  policeCars.forEach(p => collisionBodies.push(p.mesh));
  const bodies = collisionBodies;
  const policeMeshes = new Set(policeCars.map(unit => unit.mesh));

  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i];
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j];
      const isPolicePair = policeMeshes.has(a) || policeMeshes.has(b);
      const isDrivenPair = a.userData.hasDriver && b.userData.hasDriver;
      if (!(a === car || b === car || isPolicePair || isDrivenPair || a.userData.coast || b.userData.coast)) continue;
      if ((a === car || b === car) && car.position.y > 2.5) continue;
      const collision = getVehicleOverlap(a, b);
      if (!collision) continue;
      const {nx, nz, overlap} = collision;

      const massA = getVehicleMass(a), massB = getVehicleMass(b);
      const totalMass = massA + massB;

      // separazione posizionale: chi pesa meno viene spinto via di più
      const pushA = overlap * (massB / totalMass);
      const pushB = overlap * (massA / totalMass);
      a.position.x -= nx * pushA; a.position.z -= nz * pushA;
      b.position.x += nx * pushB; b.position.z += nz * pushB;
      a.userData.needsBuildingRecovery = true;
      b.userData.needsBuildingRecovery = true;

      // rimbalzo fisico in base alla velocità d'impatto lungo la normale
      const velA = getVehicleVelocity(a), velB = getVehicleVelocity(b);
      const closingSpeed = (velA.x - velB.x) * nx + (velA.z - velB.z) * nz;
      const impactSpeed = Math.abs(closingSpeed);

      if (impactSpeed > 1.2) {
        // il guidatore è proiettato nella direzione del moto relativo
        if (a === car) Crash.impact(car, velA.x - velB.x, velA.z - velB.z);
        else if (b === car) Crash.impact(car, velB.x - velA.x, velB.z - velA.z);

        const struckVehicle = closingSpeed >= 0 ? b : a;
        if (impactSpeed > 3.5 && worldVehicles.includes(struckVehicle) &&
            struckVehicle.userData.hasDriver && struckVehicle.userData.driverMesh !== player &&
            !struckVehicle.userData.hornReaction &&
            !(struckVehicle.userData.hornReactionCooldown > 0)) {
          struckVehicle.userData.hornReaction = {
            delay: 0.12 + Math.random() * 0.16,
            honksRemaining: 2 + Math.floor(Math.random() * 2)
          };
          struckVehicle.userData.hornReactionCooldown = 4;
        }

        const kick = Math.min(impactSpeed * 0.55, 11);
        a.userData.vx -= nx * kick * (massB / totalMass);
        a.userData.vz -= nz * kick * (massB / totalMass);
        b.userData.vx += nx * kick * (massA / totalMass);
        b.userData.vz += nz * kick * (massA / totalMass);

        // ogni scontro fra 2 veicoli: -10% alla velocità attuale e -10%
        // (permanente e cumulativo) alla loro velocità massima
        const aHit = registerVehicleCollision(a, impactSpeed * Math.min(1.6, 2 * massB / totalMass), nx, nz);
        const bHit = registerVehicleCollision(b, impactSpeed * Math.min(1.6, 2 * massA / totalMass), -nx, -nz);
        if (aHit && a === car && mode === 'car') carSpeed *= 0.9;
        if (bHit && b === car && mode === 'car') carSpeed *= 0.9;

        if ((a === car || b === car) && mode === 'car' && (aHit || bHit)) {
          showToast('Scontro: integrita auto ridotta');
        }

        if (impactSpeed > 3.5 && clock.elapsedTime - lastVehicleCrashSound >= VEHICLE_CRASH_SOUND_COOLDOWN) {
          playCrashSound(Math.min(impactSpeed, 10), {
            x: (a.position.x + b.position.x) / 2,
            y: (a.position.y + b.position.y) / 2,
            z: (a.position.z + b.position.z) / 2
          });
          lastVehicleCrashSound = clock.elapsedTime;
        }
      }
    }
  }

  // applica e smorza gradualmente il knockback residuo di ogni veicolo (senza
  // farli attraversare i palazzi), e fa scorrere il tempo di immunità da scontro
  for (const v of bodies) {
    if (v.userData.collisionCooldown > 0) v.userData.collisionCooldown -= dt;
    if (v.userData.hornReactionCooldown > 0) {
      v.userData.hornReactionCooldown = Math.max(0, v.userData.hornReactionCooldown - dt);
    }
    if (v.userData.hornReaction) {
      const reaction = v.userData.hornReaction;
      reaction.delay -= dt;
      if (!v.userData.hasDriver || v.userData.isWrecked) {
        v.userData.hornReaction = null;   // autista morto o sceso: niente clacson
      } else if (reaction.delay <= 0) {
        playVehicleHorn(v.position, v.userData.vehicleType, reaction.length);
        reaction.honksRemaining--;
        if (reaction.honksRemaining <= 0) {
          v.userData.hornReaction = null;
        } else {
          reaction.delay = (v.userData.vehicleType === 'closedTruck' ? 0.95 : 0.55) * (reaction.length || 1) + 0.1 + Math.random() * 0.15;
        }
      }
    }
    const vx = v.userData.vx, vz = v.userData.vz;
    if (Math.abs(vx) > 0.02 || Math.abs(vz) > 0.02) {
      const nx = v.position.x + vx * dt, nz = v.position.z + vz * dt;
      if (!collidesBuildingForVehicle(v, nx, nz)) {
        v.position.x = nx; v.position.z = nz;
      } else {
        v.userData.vx = 0; v.userData.vz = 0;
      }
      v.userData.vx *= 0.85;
      v.userData.vz *= 0.85;
    } else {
      v.userData.vx = 0; v.userData.vz = 0;
    }
    if (v.userData.needsBuildingRecovery) {
      v.userData.needsBuildingRecovery = false;
      recoverVehicleFromBuilding(v);
    }
    if (v.userData.hasDriver && v !== car) keepTrafficVehicleOnRoad(v);
  }
}

// ---------------------------------------------------------------------