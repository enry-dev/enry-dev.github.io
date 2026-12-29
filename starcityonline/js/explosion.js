// ESPLOSIONI: onda d'urto, fisica di detriti e veicoli, crolli, fuoco e fumo.
// Sostituisce le funzioni di combat.js (va caricato prima di multiplayer.js).
const Blast = (() => {
  const G = 16, LETHAL = 3.5, REACH = 15;
  const parts = [], chunks = [], flyers = [], timers = [], rings = [];
  const rnd = (a, b) => a + Math.random() * (b - a);
  const quality = () => getGraphicsSettings().smoke / 84;
  const cache = {};

  function canvasTexture(key, size, draw) {
    if (!cache[key]) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      draw(c.getContext('2d'), size);
      cache[key] = new THREE.CanvasTexture(c);
    }
    return cache[key];
  }
  // nuvola irregolare: tanti aloni sovrapposti
  const puffMap = () => canvasTexture('puff', 128, g => {
    for (let i = 0; i < 26; i++) {
      const x = 64 + rnd(-28, 28), y = 64 + rnd(-28, 28), r = rnd(14, 34);
      const f = g.createRadialGradient(x, y, 0, x, y, r);
      f.addColorStop(0, 'rgba(255,255,255,0.35)');
      f.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = f;
      g.fillRect(0, 0, 128, 128);
    }
  });
  const scorchMap = () => canvasTexture('scorch', 256, g => {
    const f = g.createRadialGradient(128, 128, 8, 128, 128, 100);
    f.addColorStop(0, 'rgba(5,4,3,1)');
    f.addColorStop(0.45, 'rgba(22,18,15,0.9)');
    f.addColorStop(1, 'rgba(30,25,20,0)');
    g.fillStyle = f;
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(8,6,5,0.75)';
    for (let i = 0; i < 46; i++) {           // raggiere e crepe
      let a = rnd(0, 6.28), r = rnd(20, 50);
      g.lineWidth = rnd(1, 4);
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
      for (let k = 0; k < 4; k++) {
        r += rnd(8, 20); a += rnd(-0.12, 0.12);
        g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r);
      }
      g.stroke();
    }
  });

  function particle(p, color, o) {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: puffMap(), color, transparent: true, depthWrite: false, opacity: 0,
      blending: o.add ? THREE.AdditiveBlending : THREE.NormalBlending, rotation: rnd(0, 6.28)
    }));
    sprite.position.copy(p);
    scene.add(sprite);
    parts.push({sprite, age: -(o.delay || 0), life: o.life, v: o.v, size: o.size, grow: o.grow,
      alpha: o.alpha, drag: o.drag || 0, lift: o.lift || 0, cool: o.cool && new THREE.Color(o.cool)});
  }

  const materials = {};
  function material(color) {
    return materials[color] || (materials[color] = new THREE.MeshStandardMaterial({color, roughness: 0.85}));
  }
  let unit = null;
  function chunk(mesh, p, v, half, life = rnd(14, 24)) {
    mesh.position.copy(p);
    scene.add(mesh);
    chunks.push({mesh, v, half, life, age: 0, rest: false,
      spin: new THREE.Vector3(rnd(-9, 9), rnd(-9, 9), rnd(-9, 9))});
    while (chunks.length > Math.round(120 + 280 * quality())) scene.remove(chunks.shift().mesh);
  }
  function rubble(p, v, color, w, h, d) {
    unit = unit || new THREE.BoxGeometry(1, 1, 1);
    const mesh = new THREE.Mesh(unit, material(color));
    mesh.scale.set(w, h, d);
    mesh.castShadow = w > 0.5;
    chunk(mesh, p, v, Math.min(w, h, d) / 2);
  }

  // palla di fuoco, fumo, polvere, scintille, schegge, onda d'urto
  function visuals(at, s) {
    const q = quality(), up = at.clone();
    up.y += 0.8;
    const dir = (h, y0, y1) => {
      const a = rnd(0, 6.28), r = rnd(0, h);
      return new THREE.Vector3(Math.cos(a) * r, rnd(y0, y1), Math.sin(a) * r);
    };
    const n = x => Math.max(3, Math.round(x * q * s));
    particle(up, 0xfff6d8, {add: true, life: 0.16, v: new THREE.Vector3(), size: 7 * s, grow: 60 * s, alpha: 1});
    for (let i = 0; i < n(26); i++) particle(up, i % 3 ? 0xffa024 : 0xffe28a, {add: true, life: rnd(0.35, 0.8),
      v: dir(11 * s, 1, 11 * s), size: 1.6 * s, grow: 5 * s, alpha: 0.95, drag: 5, lift: 4, cool: 0x8a1c00});
    for (let i = 0; i < n(30); i++) particle(up, 0x2a2623, {life: rnd(3, 6.5), delay: rnd(0.05, 0.5),
      v: dir(3.5 * s, 1.5, 7 * s), size: 2 * s, grow: 1.3 * s, alpha: 0.75, drag: 0.9, lift: 1.3, cool: 0x77726c});
    for (let i = 0; i < n(28); i++) {
      const a = i * 6.28 / n(28) + rnd(-0.1, 0.1);
      particle(new THREE.Vector3(at.x, 0.4, at.z), 0xa89a84, {life: rnd(1.4, 2.6),
        v: new THREE.Vector3(Math.cos(a) * 22 * s, 0.4, Math.sin(a) * 22 * s), size: 1.2, grow: 2.4, alpha: 0.55, drag: 3});
    }
    for (let i = 0; i < n(60); i++) particle(up, 0xffc15a, {add: true, life: rnd(0.5, 1.6),
      v: dir(17 * s, 2, 18 * s), size: 0.22, grow: 0, alpha: 1, drag: 0.5, lift: -G});
    for (let i = 0; i < n(55); i++) {
      const size = rnd(0.07, 0.35);
      rubble(up, dir(13 * s, 3, 13 * s), [0x3a3a3e, 0x6b665f, 0x1c1a18, 0x8a7a66][i % 4], size, size * rnd(0.3, 1), size * rnd(0.6, 1.6));
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 48), new THREE.MeshBasicMaterial(
      {color: 0xfff1d6, transparent: true, depthWrite: false, side: THREE.DoubleSide}));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(at.x, 0.25, at.z);
    scene.add(ring);
    rings.push({mesh: ring, age: 0, s});
    Perf.flash(up, 0xff8a30, 9, 45 * s, 0.6);
    const focus = mode === 'car' ? car.position : player.position;
    const d = dist2D(at, focus);
    Crash.shock(Math.max(0, 1.3 * s * (1 - d / 60)));
    GameAudio.playExplosion(at, d, s);
  }

  // un muro in mezzo ripara dall'onda d'urto
  function exposure(a, b) {
    const steps = Math.ceil(dist2D(a, b) / 0.6);
    for (let i = 2; i < steps - 2; i++) {
      const t = i / steps;
      if (collidesBuilding(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, 0.05)) return 0.2;
    }
    return 1;
  }

  function launch(v, dx, dz, force) {
    const u = v.userData;
    const mass = u.isTruck || u.vehicleType === 'closedTruck' ? 3.5 : u.isBike ? 0.5 : 1;
    const f = Math.min(1.5, force / mass);
    if (f < 0.12 || flyers.some(x => x.v === v)) return;
    const yaw = v.rotation.y;
    v.rotation.order = 'YXZ';
    // lato e muso colpiti decidono come rolla e beccheggia
    const side = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const front = dx * Math.sin(yaw) + dz * Math.cos(yaw);
    flyers.push({v, yaw, pitch: 0, roll: 0, age: 0,
      c: new THREE.Vector3(v.position.x, v.position.y + 0.8, v.position.z),
      vel: new THREE.Vector3(dx * 13 * f, 10 * f, dz * 13 * f),
      wp: front * 3 * f, wr: -side * 6.5 * f, wy: rnd(-2.5, 2.5) * f});
    if (f > 0.7) (u.wheels || []).slice(0, 4).forEach(wheel => {
      if (!wheel.isObject3D || Math.random() > f * 0.35) return;
      const copy = wheel.clone(), p = new THREE.Vector3();
      wheel.updateWorldMatrix(true, false);
      wheel.matrixWorld.decompose(p, copy.quaternion, copy.scale);
      wheel.visible = false;
      chunk(copy, p, new THREE.Vector3(dx * rnd(4, 12) + rnd(-4, 4), rnd(4, 10), dz * rnd(4, 12) + rnd(-4, 4)), 0.35);
    });
  }

  function wave(at, s, foreign) {
    visuals(at, s);
    frightenDrivers(at, 45);
    const reach = REACH * s;
    const measure = p => {
      const d = dist2D(at, p), dx = (p.x - at.x) / (d || 1), dz = (p.z - at.z) / (d || 1);
      const k = d >= reach ? 0 : Math.min(1, (reach - d) / (reach - LETHAL * s));
      return {d, dx, dz, k: k && k * exposure(at, p)};
    };

    // giocatore: ferite in base a distanza e riparo, poi sbalzo
    const inCar = mode === 'car';
    const me = measure(inCar ? car.position : player.position);
    if (me.k > 0.03 && state.health > 0) {
      let damage = me.d < LETHAL * s && me.k >= 1 ? 200 : 130 * Math.pow(me.k, 1.6);
      if (inCar) damage *= 0.6;
      const absorbed = Math.min(state.armor || 0, damage);
      state.armor -= absorbed;
      state.health = Math.max(0, state.health - (damage - absorbed));
      updateHUD();
      if (!inCar && me.k > 0.2 && (state.health > 0 || !foreign)) Crash.blast(me.dx, me.dz, me.k);
    }

    for (let i = pedestrians.length - 1; i >= 0; i--) {
      const p = pedestrians[i], h = measure(p.mesh.position), data = p.mesh.userData;
      if (h.k > 0.3) {
        Ragdoll.spawn(p.mesh, h.dx * 24 * h.k, h.dz * 24 * h.k);
        pedestrians.splice(i, 1);
      } else if (h.k > 0.04 && data.knockdownStartedAt === undefined) {
        Object.assign(data, {knockdownStartedAt: clock.elapsedTime, knockdownUntil: clock.elapsedTime + 2.5,
          knockdownDirection: Math.atan2(h.dx, h.dz), knockdownRestoreSpeed: p.speed});
        p.speed = 0;
      }
    }
    policeCars.forEach(unitCar => {
      unitCar.officers = unitCar.officers.filter(o => {
        const h = measure(o.mesh.position);
        if (h.k <= 0.35) return true;
        Ragdoll.spawn(o.mesh, h.dx * 24 * h.k, h.dz * 24 * h.k);
        recordOfficerKill(unitCar);
        return false;
      });
    });

    [...worldVehicles, ...policeCars.map(p => p.mesh)].forEach(v => {
      const h = measure(v.position), u = v.userData;
      if (h.k <= 0.03) return;
      Damage.dent(v, -h.dx, -h.dz, Math.min(1, h.k * 1.3));
      if (h.k > 0.7) Damage.dent(v, -h.dx, -h.dz, h.k);
      const wasWrecked = u.isWrecked;
      damageVehicle(v, 190 * Math.pow(h.k, 1.5));
      if (v === car && inCar) carSpeed = 0;
      launch(v, h.dx, h.dz, h.k);
      // il serbatoio di un mezzo distrutto esplode poco dopo (reazione a catena)
      if (!wasWrecked && u.isWrecked && !u.cooked) {
        u.cooked = true;
        timers.push({t: rnd(1.2, 3), run: () => v.parent && wave(v.position.clone(), 0.65, foreign)});
      }
    });
  }

  // crollo: monconi frastagliati (più bassi verso lo scoppio) e macerie che cadono
  function collapse(s, at) {
    const b = s.bounds, w = b.maxX - b.minX, d = b.maxZ - b.minZ, height = b.maxY;
    const source = Array.isArray(s.building.material) ? s.building.material[0] : s.building.material;
    const wall = source.clone();
    wall.color.multiplyScalar(0.7);
    if (wall.emissive) wall.emissiveIntensity = 0;
    const tint = source.map ? 0x8d8278 : source.color.getHex();
    const nx = Math.max(3, Math.min(8, Math.round(w / 3))), nz = Math.max(3, Math.min(8, Math.round(d / 3)));
    const cw = w / nx, cd = d / nz, span = Math.hypot(w, d);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = b.minX + cw * (i + 0.5), z = b.minZ + cd * (j + 0.5);
      const far = Math.min(1, Math.hypot(x - at.x, z - at.z) / span);
      if (i === 0 || j === 0 || i === nx - 1 || j === nz - 1) {
        const h = Math.max(0.5, Math.min(height, 14) * far * far * rnd(0.5, 1.2));
        const geo = new THREE.BoxGeometry(i === 0 || i === nx - 1 ? 0.6 : cw, h, j === 0 || j === nz - 1 ? 0.6 : cd);
        WorldKit.scaleUV(geo, cw / 24, h / 27);
        const mesh = new THREE.Mesh(geo, wall);
        mesh.position.set(i === 0 ? b.minX + 0.3 : i === nx - 1 ? b.maxX - 0.3 : x, h / 2,
          j === 0 ? b.minZ + 0.3 : j === nz - 1 ? b.maxZ - 0.3 : z);
        mesh.castShadow = mesh.receiveShadow = true;
        scene.add(mesh);
        if (h > 1.2) buildingsAABB.push({minX: mesh.position.x - geo.parameters.width / 2, maxX: mesh.position.x + geo.parameters.width / 2,
          minZ: mesh.position.z - geo.parameters.depth / 2, maxZ: mesh.position.z + geo.parameters.depth / 2, maxY: h});
      }
      for (let k = 0; k < 3; k++) {
        const size = rnd(0.5, 1.8);
        rubble(new THREE.Vector3(x, rnd(0.2, 0.9) * Math.min(height, 24), z),
          new THREE.Vector3((x - at.x) * rnd(0, 0.5), rnd(-2, 3), (z - at.z) * rnd(0, 0.5)),
          k ? tint : 0x55504a, size, size * rnd(0.25, 0.7), size * rnd(0.5, 1.4));
      }
      particle(new THREE.Vector3(x, rnd(0.5, 4), z), 0x9c9184, {life: rnd(3, 6), delay: rnd(0, 1.1),
        v: new THREE.Vector3((i - nx / 2) * 1.2, rnd(0.5, 2.5), (j - nz / 2) * 1.2), size: 3, grow: 1.6, alpha: 0.7, drag: 1});
    }
  }

  function update(dt) {
    for (let i = timers.length - 1; i >= 0; i--) {
      if ((timers[i].t -= dt) <= 0) timers.splice(i, 1)[0].run();
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i], s = p.sprite;
      if ((p.age += dt) < 0) continue;
      const k = p.age / p.life;
      if (k >= 1) {
        scene.remove(s);
        s.material.dispose();
        parts.splice(i, 1);
        continue;
      }
      p.v.multiplyScalar(Math.exp(-p.drag * dt));
      p.v.y += p.lift * dt;
      s.position.addScaledVector(p.v, dt);
      s.position.y = Math.max(0.15, s.position.y);
      s.scale.setScalar(p.size + p.grow * Math.sqrt(p.age));
      s.material.opacity = p.alpha * (1 - k) * Math.min(1, p.age * 25);
      if (p.cool) s.material.color.lerp(p.cool, Math.min(1, dt * 3));
    }
    for (let i = chunks.length - 1; i >= 0; i--) {
      const c = chunks[i], p = c.mesh.position;
      if ((c.age += dt) > c.life) {
        p.y -= dt * 0.5;
        if (c.age > c.life + 3) { scene.remove(c.mesh); chunks.splice(i, 1); }
        continue;
      }
      if (c.rest) continue;
      c.v.y -= G * dt;
      const x = p.x + c.v.x * dt, z = p.z + c.v.z * dt;
      if (p.y < 6 && collidesBuilding(x, z, 0.1)) { c.v.x *= -0.35; c.v.z *= -0.35; }
      else { p.x = x; p.z = z; }
      p.y += c.v.y * dt;
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      if (p.y <= c.half) {                       // rimbalzo e attrito
        p.y = c.half;
        c.v.y *= -0.32; c.v.x *= 0.65; c.v.z *= 0.65;
        c.spin.multiplyScalar(0.55);
        if (Math.abs(c.v.y) < 0.9 && Math.hypot(c.v.x, c.v.z) < 0.6) {
          c.rest = true;
          c.mesh.rotation.x = c.mesh.rotation.z = 0;
        }
      }
    }
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i], v = f.v;
      if (!v.parent) { flyers.splice(i, 1); continue; }
      f.age += dt;
      f.vel.y -= G * dt;
      const x = f.c.x + f.vel.x * dt, z = f.c.z + f.vel.z * dt;
      if (collidesBuilding(x, z, 1.1)) { f.vel.x *= -0.3; f.vel.z *= -0.3; }
      else { f.c.x = x; f.c.z = z; }
      f.c.y += f.vel.y * dt;
      f.pitch += f.wp * dt; f.roll += f.wr * dt; f.yaw += f.wy * dt;
      // altezza minima del baricentro per la carrozzeria inclinata
      const floor = Math.abs(Math.sin(f.roll)) * 1.1 + Math.abs(Math.sin(f.pitch)) * 2
        + Math.abs(Math.cos(f.roll) * Math.cos(f.pitch)) * 0.8;
      if (f.c.y <= floor) {
        f.c.y = floor;
        if (f.vel.y < -4) {
          playCrashSound(Math.min(10, -f.vel.y), v.position);
          f.vel.y *= -0.25; f.wr *= 0.55; f.wp *= 0.4;
        } else f.vel.y = 0;
        const friction = Math.exp(-2.5 * dt);
        f.vel.x *= friction; f.vel.z *= friction; f.wy *= friction;
        // cade sul lato stabile più vicino: ruote, fianco o tetto
        const rest = Math.round(f.roll / (Math.PI / 2)) * Math.PI / 2;
        f.wr += ((rest - f.roll) * 22 - f.wr * 4) * dt;
        f.wp += (-Math.sin(f.pitch) * 22 - f.wp * 5) * dt;
      }
      v.rotation.set(f.pitch, f.yaw, f.roll);
      v.position.copy(f.c).sub(new THREE.Vector3(0, 0.8, 0).applyEuler(v.rotation));
      if (f.age > 4) {
        flyers.splice(i, 1);
        if (Math.cos(f.roll) < 0.7) breakVehicle(v);   // ribaltato: fuori uso
        else {
          v.rotation.order = 'XYZ';
          v.rotation.set(0, f.yaw, 0);
          v.position.y = 0;
        }
      }
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.age += dt;
      const k = r.age / 0.4, o = r.mesh || r.light;
      if (r.light) r.light.intensity = 9 * Math.max(0, 1 - k);
      else {
        r.mesh.scale.setScalar(1 + k * 24 * r.s);
        r.mesh.material.opacity = 0.7 * Math.max(0, 1 - k);
      }
      if (k < 1) continue;
      scene.remove(o);
      if (r.mesh) disposeObjectResources(r.mesh);
      rings.splice(i, 1);
    }
  }

  return {wave, collapse, update, scorchMap};
})();

function explodeDynamite(position) {
  const at = position.clone();
  createEnvironmentDamageMark(at, 8);
  Blast.wave(at, 1, !!position.foreign);   // prima l'onda (i muri riparano), poi il crollo
  destroyStructureAt(at, 8);
}
function updateExplosionEffects(dt) { Blast.update(dt); }

function createEnvironmentDamageMark(position, radius) {
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(radius * 1.4, radius * 1.4), new THREE.MeshBasicMaterial(
    {map: Blast.scorchMap(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2}));
  mark.rotation.set(-Math.PI / 2, 0, Math.random() * 6.28);
  mark.position.set(position.x, 0.08, position.z);
  scene.add(mark);
  environmentDamageMarks.push(mark);
  if (environmentDamageMarks.length > 15) {
    const oldest = environmentDamageMarks.shift();
    scene.remove(oldest);
    disposeObjectResources(oldest);
  }
}

function destroyStructureAt(position, radius) {
  let closest = null, best = radius;
  destructibleStructures.forEach(s => {
    if (s.destroyed) return;
    const b = s.bounds;
    const d = Math.hypot(position.x - Math.max(b.minX, Math.min(position.x, b.maxX)),
      position.z - Math.max(b.minZ, Math.min(position.z, b.maxZ)));
    if (d <= best) { closest = s; best = d; }
  });
  if (!closest) return;
  closest.destroyed = true;
  closest.meshes.forEach(mesh => scene.remove(mesh));
  if (closest.colliders) ShopInteriors.destroy(closest.colliders);
  [closest.bounds, ...(closest.colliders || [])].forEach(box => {
    const i = buildingsAABB.indexOf(box);
    if (i >= 0) buildingsAABB.splice(i, 1);
  });
  Blast.collapse(closest, position);
}