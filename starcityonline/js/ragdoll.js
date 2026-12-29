// Civili investiti: volano, ruzzolano, strisciano e restano a terra.
const Ragdoll = (() => {
  const HIP = 0.98;          // altezza del baricentro in piedi
  const GROUND = 0.17;       // baricentro da disteso
  const bodies = [];
  const puffs = [];
  const offset = new THREE.Vector3();
  let puffTexture = null;
  const random = (a, b) => a + Math.random() * (b - a);

  function place(body) {
    const m = body.mesh;
    offset.set(0, HIP * m.scale.y, 0).applyEuler(m.rotation);
    m.position.copy(body.center).sub(offset);
  }

  function spawn(mesh, vx, vz) {
    Humans.settle(mesh);
    const speed = Math.hypot(vx, vz) || 1;
    // oltre una certa velocità lo sbalzo non cresce più
    const power = Math.min(13, 3 + speed * 0.55);
    const body = {
      mesh, age: 0, rest: null, bounces: 0,
      center: new THREE.Vector3(mesh.position.x, mesh.position.y + HIP, mesh.position.z),
      velocity: new THREE.Vector3(vx / speed * power + random(-1, 1),
        Math.min(7, 2.5 + speed * 0.18), vz / speed * power + random(-1, 1)),
      spin: -random(4, 7) * Math.min(1.3, 0.5 + speed / 25),
      roll: random(-2.5, 2.5),
      phase: random(0, 6)
    };
    mesh.rotation.order = 'YXZ';
    mesh.rotation.set(0, Math.atan2(-vx, -vz), 0);   // il muso dell'auto lo prende di fronte
    mesh.visible = true;
    if (!mesh.parent) scene.add(mesh);
    bodies.push(body);
  }

  // posa degli arti: rotazione x, e apertura laterale per le braccia
  function pose(mesh, values, blend) {
    const limbs = mesh.userData.limbs;
    if (!limbs) return;
    Object.entries(values).forEach(([name, [x, spread]]) => {
      const part = limbs[name];
      if (!part) return;
      part.rotation.x += (x - part.rotation.x) * blend;
      if (spread !== undefined) {
        part.rotation.z += (Math.sign(part.position.x) * spread - part.rotation.z) * blend;
      }
    });
  }

  function dust(x, z, amount) {
    if (!puffTexture) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const g = canvas.getContext('2d');
      const gradient = g.createRadialGradient(32, 32, 2, 32, 32, 30);
      gradient.addColorStop(0, 'rgba(190,180,165,0.9)');
      gradient.addColorStop(1, 'rgba(190,180,165,0)');
      g.fillStyle = gradient;
      g.fillRect(0, 0, 64, 64);
      puffTexture = new THREE.CanvasTexture(canvas);
    }
    for (let i = 0; i < amount; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({map: puffTexture, transparent: true, depthWrite: false}));
      sprite.position.set(x + random(-0.4, 0.4), 0.2, z + random(-0.4, 0.4));
      scene.add(sprite);
      puffs.push({sprite, age: 0, vx: random(-1.2, 1.2), vz: random(-1.2, 1.2)});
    }
  }

  function step(body, dt) {
    const {mesh, center, velocity} = body;
    body.age += dt;

    velocity.y -= 16 * dt;
    const nx = center.x + velocity.x * dt, nz = center.z + velocity.z * dt;
    if (collidesBuilding(nx, nz, 0.45)) { velocity.x *= -0.25; velocity.z *= -0.25; }
    else { center.x = nx; center.z = nz; }
    center.y += velocity.y * dt;

    const grounded = center.y <= GROUND;
    if (grounded) {
      center.y = GROUND;
      if (velocity.y < -3 && body.bounces < 2) {
        dust(center.x, center.z, 4);
        body.bounces++;
        velocity.y *= -0.28;
        velocity.x *= 0.65; velocity.z *= 0.65;
        body.spin *= 0.5;
      } else {
        velocity.y = 0;
        const friction = Math.exp(-4 * dt);
        velocity.x *= friction; velocity.z *= friction;
        // si assesta sulla schiena o sulla pancia, la più vicina
        if (body.rest === null) {
          body.rest = -Math.PI / 2 + Math.round((mesh.rotation.x + Math.PI / 2) / Math.PI) * Math.PI;
        }
      }
    }

    if (body.rest === null) {
      // in volo: rotola e sbraccia
      mesh.rotation.x += body.spin * dt;
      mesh.rotation.z += body.roll * dt;
      const a = body.age * 13 + body.phase;
      pose(mesh, {
        leftArm: [-1.6 + Math.sin(a) * 1.1, 1.3], rightArm: [-1.4 + Math.cos(a) * 1.1, 1.3],
        leftElbow: [-0.6], rightElbow: [-0.4],
        leftLeg: [Math.sin(a * 0.8) * 0.9], rightLeg: [-Math.sin(a * 0.8) * 0.9],
        leftKnee: [0.9], rightKnee: [0.5]
      }, Math.min(1, dt * 14));
    } else {
      const blend = Math.min(1, dt * 9);
      mesh.rotation.x += (body.rest - mesh.rotation.x) * blend;
      mesh.rotation.z += (0 - mesh.rotation.z) * blend;
      pose(mesh, {
        leftArm: [-0.35, 1.25], rightArm: [0.15, 0.7], leftElbow: [-0.9], rightElbow: [-0.25],
        leftLeg: [-0.15], rightLeg: [0.12], leftKnee: [0.55], rightKnee: [0.08]
      }, blend);
    }
    place(body);
  }

  // ---- colpo d'arma da fuoco: sussulto, ginocchia che cedono, caduta ----
  const slumps = [];
  const clamp = v => Math.max(0, Math.min(1, v));
  const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };

  function shot(mesh, dx, dz) {
    Humans.settle(mesh);
    if (!Number.isFinite(dx) || Math.hypot(dx, dz) < 0.01) {
      const a = random(0, Math.PI * 2);
      dx = Math.sin(a); dz = Math.cos(a);
    }
    const len = Math.hypot(dx, dz);
    dx /= len; dz /= len;
    const yaw = mesh.rotation.y;
    mesh.rotation.order = 'YXZ';
    mesh.rotation.set(0, yaw, 0);
    mesh.visible = true;
    if (!mesh.parent) scene.add(mesh);
    bodies.push({
      kind: 'shot', mesh, age: 0, dx, dz, dusted: false,
      // colpito di fronte cade all'indietro, alle spalle cade in avanti
      sign: dx * Math.sin(yaw) + dz * Math.cos(yaw) < 0 ? -1 : 1,
      lean: (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * 0.35 + random(-0.12, 0.12),
      floor: mesh.position.y, x: mesh.position.x, z: mesh.position.z, slid: 0,
      drop: random(0.24, 0.34), fallTime: random(0.55, 0.75), side: Math.random() < 0.5 ? -1 : 1,
      center: new THREE.Vector3(mesh.position.x, mesh.position.y + HIP, mesh.position.z)
    });
  }

  function stepShot(body, dt) {
    const {mesh, center, dx, dz, sign, side} = body;
    body.age += dt;
    const t = body.age;
    const buckle = smooth((t - 0.1) / 0.4);
    const progress = clamp((t - 0.4) / body.fallTime);
    const fall = progress * progress; // accelera come per gravità
    const flinch = Math.sin(clamp(t / 0.3) * Math.PI) * 0.22;
    const after = t - 0.4 - body.fallTime;
    const bounce = after > 0 ? Math.abs(Math.sin(after * 13)) * Math.exp(-after * 8) : 0;

    mesh.rotation.x = sign * (flinch * (1 - fall) + fall * Math.PI / 2 - bounce * 0.09);
    mesh.rotation.z = body.lean * fall;

    // piccolo scivolamento nella direzione del colpo, senza entrare nei muri
    const target = flinch * 0.25 + smooth(progress) * 0.5;
    const nx = body.x + dx * (target - body.slid), nz = body.z + dz * (target - body.slid);
    if (!collidesBuilding(nx, nz, 0.35)) { body.x = nx; body.z = nz; }
    body.slid = target;
    const crouch = HIP - body.drop * buckle;
    center.set(body.x, body.floor + crouch + (GROUND - crouch) * fall + bounce * 0.08, body.z);

    if (after > 0 && !body.dusted) { body.dusted = true; dust(body.x, body.z, 3); }

    const blend = Math.min(1, dt * 11);
    if (t < 0.18) {
      pose(mesh, {leftArm: [-0.7, 0.55], rightArm: [-0.5, 0.45], leftElbow: [-0.8], rightElbow: [-0.6]}, blend);
    } else if (progress < 0.6) {
      pose(mesh, {
        leftArm: [-0.1, 0.25], rightArm: [0.1, 0.2], leftElbow: [-0.35], rightElbow: [-0.25],
        leftLeg: [-0.85 * buckle], rightLeg: [-0.6 * buckle], leftKnee: [1.6 * buckle], rightKnee: [1.3 * buckle]
      }, blend);
    } else {
      // arti abbandonati, ogni volta un po' diversi
      pose(mesh, {
        leftArm: [-0.3, side > 0 ? 1.3 : 0.35], rightArm: [0.1, side > 0 ? 0.4 : 1.15],
        leftElbow: [side > 0 ? -0.9 : -0.2], rightElbow: [side > 0 ? -0.2 : -0.8],
        leftLeg: [-0.12], rightLeg: [0.08], leftKnee: [side > 0 ? 0.6 : 0.08], rightKnee: [side > 0 ? 0.06 : 0.45]
      }, Math.min(1, dt * 7));
    }
    place(body);
  }

  // ---- autista colpito: resta accasciato nell'abitacolo, l'auto va per inerzia ----
  const rolling = [];
  let pulling = null;

  function shotDriver(vehicle, driver) {
    const u = vehicle.userData;
    const speed = u.currentSpeed || (u.waypoint ? u.driveSpeed : 0) || 0;
    if (Math.abs(speed) > 1) {
      u.coast = {speed, dx: Math.sin(vehicle.rotation.y), dz: Math.cos(vehicle.rotation.y)};
      rolling.push(vehicle);
    }
    u.currentSpeed = 0;
    if (!u.isBike) u.corpse = driver;
    slumps.push({vehicle, driver, age: 0, side: Math.random() < 0.5 ? -1 : 1,
      rx: driver.rotation.x, rz: driver.rotation.z});
  }

  // toglie il corpo dal veicolo senza rimetterlo tra i pedoni vivi
  function pullOut(vehicle, driver) {
    ejectCivilianDriver(vehicle, driver);
    const i = pedestrians.findIndex(p => p.mesh === driver);
    if (i >= 0) pedestrians.splice(i, 1);
  }

  function updateSlumps(dt) {
    for (let i = slumps.length - 1; i >= 0; i--) {
      const s = slumps[i], {vehicle, driver} = s;
      if (!driver.parent) { slumps.splice(i, 1); continue; }
      s.age += dt;
      const k = smooth(s.age / 0.5);
      driver.rotation.x = s.rx + 0.5 * k;
      driver.rotation.z = s.rz + 0.28 * s.side * k;
      pose(driver, {leftArm: [-0.2, 0.3], rightArm: [-0.1, 0.25]}, Math.min(1, dt * 8));
      if (s.age < 1) continue;
      slumps.splice(i, 1);
      if (!vehicle.userData.isBike) continue;   // in auto resta seduto
      pullOut(vehicle, driver);                 // in moto cade dalla sella
      shot(driver, driver.position.x - vehicle.position.x, driver.position.z - vehicle.position.z);
    }
  }

  // veicolo senza controllo: prosegue dritto rallentando
  function updateRolling(dt) {
    for (let i = rolling.length - 1; i >= 0; i--) {
      const v = rolling[i], c = v.userData.coast;
      const stop = () => { v.userData.coast = null; rolling.splice(i, 1); };
      if (!c || v.userData.isWrecked || (v === car && mode === 'car')) { stop(); continue; }
      const x = v.position.x + c.dx * c.speed * dt, z = v.position.z + c.dz * c.speed * dt;
      if (collidesBuildingForVehicle(v, x, z)) {
        playCrashSound(Math.min(Math.abs(c.speed), 10), v.position);
        damageVehicle(v, Math.abs(c.speed));
        stop();
        continue;
      }
      v.position.x = x;
      v.position.z = z;
      for (let k = pedestrians.length - 1; k >= 0; k--) {
        const p = pedestrians[k];
        if (Math.abs(c.speed) < 3 || !vehicleOverlapsCircle(v, p.mesh.position.x, p.mesh.position.z, 0.45)) continue;
        pedestrians.splice(k, 1);
        spawn(p.mesh, c.dx * c.speed, c.dz * c.speed);
        window.PedNet?.hit(p, c.dx * c.speed, c.dz * c.speed);
      }
      c.speed -= Math.sign(c.speed) * (2.5 + Math.abs(c.speed) * 0.25) * dt;
      if (Math.abs(c.speed) < 0.4) stop();
    }
  }

  // ---- il player apre lo sportello e butta il corpo sull'asfalto ----
  function extract(vehicle, done) {
    const driver = vehicle.userData.corpse;
    const seat = driver.getWorldPosition(new THREE.Vector3());
    const side = driver.position.x < 0 ? -1 : 1;
    const out = new THREE.Vector3(Math.cos(vehicle.rotation.y) * side, 0, -Math.sin(vehicle.rotation.y) * side);
    const door = vehicle.position.clone().addScaledVector(out, 2);
    door.x -= Math.sin(vehicle.rotation.y) * 0.8;
    door.z -= Math.cos(vehicle.rotation.y) * 0.8;
    door.y = player.position.y;
    pulling = {vehicle, driver, seat, out, door, from: player.position.clone(), age: 0, done};
    openDoors(vehicle, side < 0 ? 'left' : 'right');
    showToast('Stai tirando fuori il corpo...');
  }

  function updatePull(dt) {
    const p = pulling;
    if (!p) return;
    if (mode !== 'foot' || state.health <= 0) { pulling = null; return; }
    p.age += dt;
    player.position.lerpVectors(p.from, p.door, smooth(p.age / 0.3));
    player.rotation.y = Math.atan2(p.seat.x - player.position.x, p.seat.z - player.position.z);
    const reach = smooth((p.age - 0.2) / 0.25) * (1 - smooth((p.age - 1) / 0.3));
    pose(player, {leftArm: [-1.6 * reach, 0.15], rightArm: [-1.5 * reach, 0.15],
      leftElbow: [-0.4 * reach], rightElbow: [-0.4 * reach]}, Math.min(1, dt * 16));

    if (p.age >= 0.55 && !p.thrown) {
      p.thrown = true;
      const d = p.driver;
      p.vehicle.userData.corpse = null;
      pullOut(p.vehicle, d);
      d.rotation.order = 'YXZ';
      d.rotation.set(0.3, Math.atan2(p.out.x, p.out.z), 0);
      const from = new THREE.Vector3(p.seat.x, p.seat.y + 0.6, p.seat.z);
      const to = p.vehicle.position.clone().addScaledVector(p.out, 3.6);
      to.y = GROUND;
      to.x += Math.sin(p.vehicle.rotation.y) * 0.7;
      to.z += Math.cos(p.vehicle.rotation.y) * 0.7;
      bodies.push({kind: 'toss', mesh: d, age: 0, from, to, center: from.clone()});
      place(bodies[bodies.length - 1]);
    }
    if (p.age >= 1.3) {
      pulling = null;
      p.done();
    }
  }

  function stepToss(body, dt) {
    body.age += dt;
    const {mesh, center, from, to} = body;
    const t = clamp(body.age / 0.6);
    center.lerpVectors(from, to, t);
    center.y += Math.sin(t * Math.PI) * 0.35;
    mesh.rotation.x += (Math.PI / 2 - mesh.rotation.x) * Math.min(1, dt * (t < 1 ? 5 : 14));
    pose(mesh, {leftArm: [-2.2, 0.6], rightArm: [-0.4, 1.1], leftElbow: [-0.5], rightElbow: [-0.6],
      leftLeg: [-0.1], rightLeg: [0.15], leftKnee: [0.5], rightKnee: [0.1]}, Math.min(1, dt * 8));
    if (t === 1 && !body.dusted) { body.dusted = true; dust(to.x, to.z, 4); }
    place(body);
  }

  function update(dt) {
    updateSlumps(dt);
    updateRolling(dt);
    updatePull(dt);
    for (let i = bodies.length - 1; i >= 0; i--) {
      const body = bodies[i];
      if (body.age < 8) (body.kind === 'shot' ? stepShot : body.kind === 'toss' ? stepToss : step)(body, dt);
      else {
        // dopo un po' il corpo sprofonda e sparisce
        body.age += dt;
        body.mesh.position.y -= 0.5 * dt;
        if (body.age > 9.4) {
          scene.remove(body.mesh);
          disposeObjectResources(body.mesh, false);
          bodies.splice(i, 1);
        }
      }
    }
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.age += dt;
      p.sprite.position.x += p.vx * dt;
      p.sprite.position.z += p.vz * dt;
      p.sprite.position.y += 0.5 * dt;
      p.sprite.scale.setScalar(0.5 + p.age * 2.2);
      p.sprite.material.opacity = Math.max(0, 0.7 * (1 - p.age / 0.7));
      if (p.age >= 0.7) {
        scene.remove(p.sprite);
        p.sprite.material.dispose();
        puffs.splice(i, 1);
      }
    }
  }

  return {spawn, shot, shotDriver, extract, busy: () => !!pulling, update};
})();