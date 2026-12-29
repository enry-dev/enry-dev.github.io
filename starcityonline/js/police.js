// POLICE
// ---------------------------------------------------------------------
// i modelli (volante, agenti, elicottero) sono in police-models.js
let nextPoliceSpawnTime = 0;
let policeHelicopterModel = null;

function spawnPoliceCar(candidateFactory = null) {
  const g = PoliceModels.createCar();

  // velocità residua da urto, usata dalla fisica delle collisioni fra veicoli
  g.userData.vx = 0;
  g.userData.vz = 0;

  // danno alla carrozzeria (0=integra, 100=distrutta): più è alto, più il veicolo va lento
  g.userData.speedMult = 1;
  g.userData.collisionCooldown = 0;
  g.userData.vehicleType = 'police';
  g.userData.isPolice = true;
  g.userData.hasDriver = false;
  g.userData.driverMesh = null;
  g.userData.seat = {x: 0.4, y: -0.18, z: 0.3, s: 0.9};
  g.userData.cabinFloorY = 0.3;
  g.userData.cabinRoofY = 1.8;
  g.userData.collisionRadius = 2.2;
  g.userData.health = 100;

  const spawn = findSafeVehiclePosition(g, candidateFactory || (attempt => {
    const parkingSlot = policeCars.length + attempt;
    const column = parkingSlot % 5;
    const row = Math.floor(parkingSlot / 5);
    return {
      x: POLICE_STATION_POSITION.x + (column - 2) * 6,
      z: POLICE_STATION_POSITION.z + 3 - row * 6,
      rot: Math.PI
    };
  }));
  if (!spawn) return;
  g.position.set(spawn.x, 0, spawn.z);
  g.rotation.y = spawn.rot;
  scene.add(g);
  policeCars.push({mesh: g, speed: POLICE_BASE_MAX_SPEED, state: 'chasing', exitTimer: 0, officers: [], returnedCount: 0});
}

// con 4 o più stelle scende il reparto speciale
function createOfficerMesh() {
  return PoliceModels.createOfficer(state.wanted >= 4);
}

function deployOfficers(unit) {
  const officersCount = getPoliceProfile().officers;
  unit.officersDeployed = officersCount;
  unit.officersKilled = 0;
  unit.returnedCount = 0;
  for (let i = 0; i < officersCount; i++) {
    const mesh = createOfficerMesh();
    const side = i === 0 ? -1 : 1;
    mesh.position.set(unit.mesh.position.x + side * 1.6, 0, unit.mesh.position.z);
    scene.add(mesh);
    unit.officers.push({mesh, speed: getPoliceProfile().officerSpeed + Math.random() * 0.6, returning: false});
  }
  showToast('La paolozia scende dall\'auto!');
}

function recordOfficerKill(unit) {
  unit.officersKilled = (unit.officersKilled || 0) + 1;
  if (unit.officersKilled >= unit.officersDeployed && state.wanted >= MAX_STARS) {
    unit.squadKilledAtFiveStars = true;
  }
}

function removePoliceUnit(unit) {
  scene.remove(unit.mesh);
  unit.officers.forEach(o => scene.remove(o.mesh));
  disposeVehicle(unit.mesh);
}

function spawnPoliceHelicopter() {
  // il modello viene costruito una volta sola e poi riutilizzato
  const helicopter = policeHelicopterModel || (policeHelicopterModel = PoliceModels.createHelicopter());

  // ================================================================
  // SPAWN
  // ================================================================
  const target = mode === 'car'
    ? car.position
    : player.position;

  const angle = Math.random() * Math.PI * 2;

  helicopter.position.set(
    target.x + Math.cos(angle) * 18,
    28,
    target.z + Math.sin(angle) * 18
  );

  helicopter.rotation.y = angle + Math.PI;

  scene.add(helicopter);
  policeHelicopters.push(helicopter);
}

function removePoliceHelicopters() {
  policeHelicopters.forEach(helicopter => scene.remove(helicopter));
  policeHelicopters = [];
}

function updatePoliceHelicopters(dt) {
  if (state.wanted >= MAX_STARS && policeHelicopters.length === 0) spawnPoliceHelicopter();
  if (state.wanted < MAX_STARS && policeHelicopters.length > 0) removePoliceHelicopters();

  const target = mode === 'car' ? car.position : player.position;
  policeHelicopters.forEach(helicopter => {
    const dx = target.x - helicopter.position.x;
    const dz = target.z - helicopter.position.z;
    const distance = Math.sqrt(dx * dx + dz * dz);
    const desiredAngle = Math.atan2(dx, dz);
    let angleDiff = desiredAngle - helicopter.rotation.y;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    helicopter.rotation.y += angleDiff * Math.min(1, dt * 2.5);
    const speed = Math.min(32, distance * 0.9);
    helicopter.position.x += Math.sin(helicopter.rotation.y) * speed * dt;
    helicopter.position.z += Math.cos(helicopter.rotation.y) * speed * dt;
    helicopter.position.y = 25 + Math.sin(clock.elapsedTime * 1.8) * 1.2;
    helicopter.userData.rotor.rotation.y += dt * 24;
    helicopter.userData.tailRotor.rotation.x += dt * 32;

    helicopter.userData.blink += dt * 8;

    const on = Math.sin(helicopter.userData.blink) > 0;

    helicopter.userData.beaconRed.visible = on;
    helicopter.userData.beaconBlue.visible = !on;

    helicopter.userData.searchLight.intensity = on ? 5 : 1;
    helicopter.userData.searchLight.visible = graphicsQuality !== 'low';
    // fascio visibile dal faro fino a terra, solo al buio
    const beam = helicopter.userData.beam;
    beam.visible = graphicsQuality !== 'low' && Math.sin(dayTime * Math.PI * 2) < 0.3;
    beam.scale.y = Math.max(1, helicopter.position.y - 1.4);
  });
}

// richiama subito eventuali agenti scesi e mette l'auto in perlustrazione:
// non insegue più nessuno, ma continua a girare per la città invece di sparire
function startPolicePatrol(unit) {
  unit.officers.forEach(o => scene.remove(o.mesh));
  unit.officers = [];
  unit.returnedCount = 0;
  closeDoors(unit.mesh);
  unit.state = 'patrol';
  unit.patrolWaypoint = randomRoadPoint();
  unit.patrolSpeed = 5 + Math.random() * 3;
}

const POLICE_LEVELS = [
  {maxUnits: 1, carSpeed: 20, turnRate: 2.0, officers: 1, officerSpeed: 2.2, stopDist: 11, fleeDist: 28, resumeDist: 18, recallDist: 50},

  {maxUnits: 2, carSpeed: 23, turnRate: 2.2, officers: 2, officerSpeed: 2.5, stopDist: 10, fleeDist: 26, resumeDist: 17, recallDist: 47},

  {maxUnits: 3, carSpeed: 26, turnRate: 2.3, officers: 2, officerSpeed: 2.6, stopDist: 10, fleeDist: 26, resumeDist: 17, recallDist: 46},

  {maxUnits: 4, carSpeed: 30, turnRate: 2.5, officers: 2, officerSpeed: 2.8, stopDist: 9, fleeDist: 24, resumeDist: 15, recallDist: 43},

  {maxUnits: 5, carSpeed: 34, turnRate: 2.7, officers: 3, officerSpeed: 3.0, stopDist: 8, fleeDist: 22, resumeDist: 14, recallDist: 40},
];

const MAX_ACTIVE_POLICE_UNITS = 20;

function getPoliceProfile() {
  const baseLevel = Math.min(MAX_STARS, state.wanted);
  const baseProfile = POLICE_LEVELS[Math.max(0, baseLevel) - 1] || POLICE_LEVELS[0];
  if (state.wanted <= MAX_STARS) return baseProfile;

  const extraStarMultiplier = 2 ** (state.wanted - MAX_STARS);
  return {
    ...baseProfile,
    carSpeed: baseProfile.carSpeed * (1 + 0.05 * (state.wanted - MAX_STARS)),
    maxUnits: Math.min(MAX_ACTIVE_POLICE_UNITS, baseProfile.maxUnits * extraStarMultiplier)
  };
}

function getPoliceInterceptPoint() {
  const forward = {
    x: Math.sin(car.rotation.y),
    z: Math.cos(car.rotation.y)
  };
  const leadDistance = Math.max(7, Math.min(16, Math.abs(carSpeed) * 0.45 + 7));
  return {
    x: car.position.x + forward.x * leadDistance,
    z: car.position.z + forward.z * leadDistance
  };
}

// anima ruote e carrozzeria delle volanti in base allo spostamento reale
function updatePoliceCarMotion(dt) {
  if (dt <= 0) return;
  policeCars.forEach(unit => {
    const m = unit.mesh;
    // a bordo: tutta la squadra in marcia, solo chi è già risalito durante un fermo
    const aboard = m.userData.isWrecked ? 0
      : unit.state === 'busting' ? unit.returnedCount : getPoliceProfile().officers;
    PoliceModels.setCrew(m, aboard, state.wanted >= 4);
    const last = unit.lastPose || (unit.lastPose = {x: m.position.x, z: m.position.z, rot: m.rotation.y, speed: 0});
    const speed = ((m.position.x - last.x) * Math.sin(m.rotation.y) +
      (m.position.z - last.z) * Math.cos(m.rotation.y)) / dt;
    let turn = m.rotation.y - last.rot;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn)) / dt;
    const clamped = Math.max(-40, Math.min(40, speed));
    updateVehicleDynamics(m, dt, clamped, Math.max(-1, Math.min(1, turn * 0.7)), (clamped - last.speed) / dt);
    last.x = m.position.x; last.z = m.position.z; last.rot = m.rotation.y; last.speed = clamped;
  });
}

function updatePolice(dt) {
  updatePoliceCarMotion(dt);
  const target = mode === 'car' ? car.position : player.position;
  const profile = getPoliceProfile();

  // spawn in base al wanted level: reagisce subito, senza ritardi casuali.
  // le unità già in perlustrazione non contano ai fini dello spawn: se il
  // ricercato risale, ne arrivano comunque di fresche in inseguimento.
  const desired = state.wanted > 0 ? profile.maxUnits : 0;
  let activeCount = policeCars.filter(p => p.state !== 'patrol').length;

  if (activeCount < desired && clock.elapsedTime >= nextPoliceSpawnTime) {
    const before = policeCars.length;
    spawnPoliceCar();
    // se non c'è spazio, riprova tra un secondo invece che a ogni fotogramma
    if (policeCars.length === before) nextPoliceSpawnTime = clock.elapsedTime + 1;
    activeCount = policeCars.filter(p => p.state !== 'patrol').length;
  }

  // se il livello desiderato scende, le volanti in eccesso non devono continuare
  // a inseguire: restano sul campo ma in pattugliamento, senza scomparire.
  if (activeCount > desired) {
    for (let ui = policeCars.length - 1; ui >= 0 && activeCount > desired; ui--) {
      const p = policeCars[ui];
      if (p.state !== 'patrol') {
        startPolicePatrol(p);
        activeCount = policeCars.filter(unit => unit.state !== 'patrol').length;
      }
    }
  }

  if (state.wanted === 0) {
    policeCars.forEach(p => {if (p.state !== 'patrol') startPolicePatrol(p);});
  }

  for (let ui = policeCars.length - 1; ui >= 0; ui--) {
    const p = policeCars[ui];
    const m = p.mesh;
    p.speed = profile.carSpeed;

    if (p.state === 'patrol') {
      // luci spente, nessun inseguimento: gira semplicemente per le strade
      m.userData.lightL.material.color.setHex(0x330000);
      m.userData.lightR.material.color.setHex(0x000033);
      updateVehicleDoors(m, dt);

      // se il giocatore torna a farsi notare, l'unità riprende subito l'inseguimento
      // solo se il numero di volanti attive è ancora sotto il livello richiesto dalle stelle.
      const chasingCount = policeCars.filter(unit => unit.state !== 'patrol').length;
      if (state.wanted > 0 && chasingCount < desired) {
        p.state = 'chasing';
        continue;
      }

      const wp = p.patrolWaypoint;
      const dx = wp.x - m.position.x, dz = wp.z - m.position.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      if (dist < 3.5) {p.patrolWaypoint = randomRoadPoint(); continue;}

      const targetAngle = Math.atan2(dx, dz);
      let diff = targetAngle - m.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      m.rotation.y += diff * Math.min(1, dt * profile.turnRate * 0.7);

      const mv = slideMove(m.position.x, m.position.z, Math.sin(m.rotation.y) * p.patrolSpeed * vehicleSpeedMult(m) * dt, Math.cos(m.rotation.y) * p.patrolSpeed * vehicleSpeedMult(m) * dt, 1.6, m);
      m.position.x = mv.x; m.position.z = mv.z;
      if (mv.blocked) {
        p.patrolWaypoint = randomRoadPoint();
        m.rotation.y += (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2;
      }
      continue;
    }

    // lampeggio sirene (attivo quando l'unità è in servizio attivo)
    m.userData.blink += dt * 10;
    const on = Math.sin(m.userData.blink) > 0;
    m.userData.lightL.material.color.setHex(on ? 0xff0000 : 0x330000);
    m.userData.lightR.material.color.setHex(on ? 0x0033ff : 0x000033);
    updateVehicleDoors(m, dt);

    if (p.state === 'chasing') {
      const targetPoint = mode === 'car' ? getPoliceInterceptPoint() : target;
      const dx = targetPoint.x - m.position.x;
      const dz = targetPoint.z - m.position.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const targetAngle = Math.atan2(dx, dz);
      let diff = targetAngle - m.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      m.rotation.y += diff * Math.min(1, dt * profile.turnRate);

      if (dist > profile.stopDist) {
        const mv = slideMove(m.position.x, m.position.z, Math.sin(m.rotation.y) * p.speed * vehicleSpeedMult(m) * dt, Math.cos(m.rotation.y) * p.speed * vehicleSpeedMult(m) * dt, 1.6, m);
        m.position.x = mv.x; m.position.z = mv.z;
        if (mv.blocked) {
          p.patrolWaypoint = randomRoadPoint();
          m.rotation.y += (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2;
        }
      } else {
        // l'auto si ferma, apre le portiere e dopo un attimo scendono gli agenti
        p.state = 'exiting';
        p.exitTimer = 0.45;
        openDoors(m, 'both');
      }
      continue;
    }

    if (p.state === 'exiting') {
      p.exitTimer -= dt;
      if (p.exitTimer <= 0) {
        deployOfficers(p);
        p.state = 'busting';
      }
      continue;
    }

    if (p.state === 'busting') {
      // le portiere si aprono/chiudono in base a quanto sono vicini gli agenti all'auto
      const anyNear = p.officers.some(o => dist2D(o.mesh.position, m.position) < 3.2);
      if (anyNear) openDoors(m, 'both'); else closeDoors(m);

      const distCarTarget = dist2D(target, m.position);

      // se scappi troppo lontano (es. in auto), niente inseguimenti a piedi
      // infiniti: gli agenti risalgono subito e l'auto riparte a rincorrerti
      if (distCarTarget > profile.recallDist && p.officers.length > 0) {
        p.officers.forEach(o => scene.remove(o.mesh));
        p.returnedCount += p.officers.length;
        p.officers = [];
      }

      for (let oi = p.officers.length - 1; oi >= 0; oi--) {
        const off = p.officers[oi];
        off.speed = profile.officerSpeed;

        // se il giocatore scappa lontano, gli agenti tornano in auto;
        // se si riavvicina, riprendono l'inseguimento a piedi
        if (!off.returning && distCarTarget > profile.fleeDist) off.returning = true;
        if (off.returning && distCarTarget < profile.resumeDist) off.returning = false;

        const goal = off.returning ? m.position : target;
        const dx = goal.x - off.mesh.position.x;
        const dz = goal.z - off.mesh.position.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        const angle = Math.atan2(dx, dz);
        off.mesh.rotation.y = angle;

        const stopDist = off.returning ? 1.6 : 1.3;
        // l'auto è solida: l'agente si ferma quando ne raggiunge la fiancata
        const goalCar = off.returning ? m : (mode === 'car' ? car : null);
        const atCar = goalCar && vehicleOverlapsCircle(goalCar, off.mesh.position.x, off.mesh.position.z, 0.7);
        if (dist > stopDist && !atCar) {
          const mv = slideMove(off.mesh.position.x, off.mesh.position.z, Math.sin(angle) * off.speed * dt, Math.cos(angle) * off.speed * dt, 0.7);
          off.mesh.position.x = mv.x; off.mesh.position.z = mv.z;
          animateHumanoid(off.mesh, off.speed, dt);
        } else if (off.returning) {
          scene.remove(off.mesh);
          p.officers.splice(oi, 1);
          p.returnedCount++;
        } else {
          animateHumanoid(off.mesh, 0, dt);
          if (mode === 'car' && car.userData.flyEnabled) continue;
          doArrest();
          return; // stato resettato ovunque, esci subito dal ciclo
        }
      }

      if (p.officers.length === 0) {
        if (p.returnedCount > 0) {
          // tutti gli agenti sono rientrati: l'auto riparte all'inseguimento
          p.state = 'chasing';
          p.returnedCount = 0;
          closeDoors(m);
        } else if (p.officersDeployed > 0 && p.officersKilled >= p.officersDeployed) {
          m.userData.crew.forEach(officer => {officer.visible = false;});
          m.userData.lightL.material.color.setHex(0x330000);
          m.userData.lightR.material.color.setHex(0x000033);
          m.userData.isAbandonedPolice = true;
          m.userData.policeSixStarEligible = p.squadKilledAtFiveStars === true;
          worldVehicles.push(m);
          policeCars.splice(ui, 1);
          if (m.userData.policeSixStarEligible) {
            showToast('Squadra eliminata! Ruba la volante per ottenere 6 stelle.');
          }
        } else {
          // nessun agente è sopravvissuto: l'auto abbandonata se ne va
          removePoliceUnit(p);
          policeCars.splice(ui, 1);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------