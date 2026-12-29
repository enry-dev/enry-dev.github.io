// ---------------------------------------------------------------------
// DANNI DA IMPATTO: ammaccature localizzate sulla carrozzeria e detriti
// ---------------------------------------------------------------------
const Damage = (() => {
  const MIN_KMH = 15;      // sotto questa velocità è solo un tocco
  const PER_KMH = 0.35;    // punti salute persi per ogni km/h oltre la soglia
  const MAX_SHIFT = 0.8;   // rientro massimo di un punto della lamiera
  const debris = [];
  let shard = null, mats = null;

  // Danno e ammaccatura. (dx, dz) va dal veicolo verso l'ostacolo.
  function collide(vehicle, speed, dx, dz) {
    const u = vehicle.userData;
    const kmh = getDisplayedSpeedKmh(speed);
    if (kmh < MIN_KMH) return false;
    const fragile = u.isBike ? 1.4 : u.isTruck ? 0.6 : 1;
    // il telaio rinforzato dell'officina (damageChanceMult) assorbe parte del colpo
    const amount = (kmh - MIN_KMH) * PER_KMH * fragile * (u.damageChanceMult || 1);
    const before = u.health === undefined ? 100 : u.health;
    damageVehicle(vehicle, amount);
    if ((u.health === undefined ? 100 : u.health) >= before) return false; // veicolo invulnerabile
    const len = Math.hypot(dx, dz);
    if (len > 0.001) dent(vehicle, dx / len, dz / len, Math.min(1, amount / 40));
    return true;
  }

  function panels(vehicle) {
    const u = vehicle.userData, out = [];
    const skip = new Set([...(u.wheels || []), u.driverMesh, u.breakEffects]);
    (function walk(o) {
      if (skip.has(o)) return;
      const m = o.material;
      if (o.isMesh && m && !(m.transparent && m.opacity < 0.3) && m.blending !== THREE.AdditiveBlending) out.push(o);
      o.children.forEach(walk);
    })(vehicle);
    return out;
  }

  // le geometrie sono condivise fra veicoli: prima di piegarle se ne fa una copia suddivisa
  function ownGeometry(mesh) {
    if (mesh.userData.intactGeometry) return mesh.geometry;
    const g = mesh.geometry, p = g.parameters || {};
    const seg = s => Math.max(1, Math.min(8, Math.ceil(s / 0.3)));
    mesh.userData.intactGeometry = g;
    mesh.geometry = g.type === 'BoxGeometry' || g.type === 'BoxBufferGeometry'
      ? new THREE.BoxGeometry(p.width, p.height, p.depth, seg(p.width), seg(p.height), seg(p.depth))
      : g.clone();
    return mesh.geometry;
  }

  // rumore legato alla posizione: vertici coincidenti si muovono insieme, senza crepe
  const noise = (x, y, z) => {
    const n = Math.sin(Math.round(x * 100) * 0.1291 + Math.round(y * 100) * 0.7817 + Math.round(z * 100) * 0.3773) * 43758.5453;
    return n - Math.floor(n) - 0.5;
  };

  function dent(vehicle, wx, wz, strength) {
    vehicle.updateMatrixWorld(true);
    const a = vehicle.rotation.y;
    const dx = wx * Math.cos(a) - wz * Math.sin(a); // direzione in coordinate del veicolo
    const dz = wx * Math.sin(a) + wz * Math.cos(a);
    const toLocal = new THREE.Matrix4().copy(vehicle.matrixWorld).invert();
    const v = new THREE.Vector3();
    let face = -Infinity, side = 0;
    const list = panels(vehicle).map(mesh => {
      const matrix = new THREE.Matrix4().multiplyMatrices(toLocal, mesh.matrixWorld);
      const pos = mesh.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        const along = v.x * dx + v.z * dz;
        if (along > face) { face = along; side = v.x * dz - v.z * dx; }
      }
      return {mesh, matrix};
    });

    const bike = vehicle.userData.isBike;
    const depth = (0.12 + 0.55 * strength) * (bike ? 0.35 : 1);
    const reach = 0.7 + 1.3 * strength;   // quanto si accartoccia in profondità
    const width = 1.2 + 1.2 * strength;   // larghezza della zona colpita
    const centre = side * 0.3 + (Math.random() - 0.5) * 0.8;

    list.forEach(({mesh, matrix}) => {
      const inverse = new THREE.Matrix4().copy(matrix).invert();
      let geo = mesh.geometry, pos = null;
      // si suddivide solo ciò che sta vicino al punto d'urto
      geo.computeBoundingSphere();
      const s = geo.boundingSphere.clone().applyMatrix4(matrix);
      if (s.center.x * dx + s.center.z * dz + s.radius < face - reach) return;
      geo = ownGeometry(mesh);
      pos = geo.attributes.position;
      const intact = geo.userData.rest || (geo.userData.rest = pos.array.slice());
      const rest = new THREE.Vector3(), moved = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        const near = 1 - (face - (v.x * dx + v.z * dz)) / reach;
        const across = 1 - Math.abs(v.x * dz - v.z * dx - centre) / width;
        if (near <= 0 || across <= 0) continue;
        const w = near * across;
        const n = noise(v.x, v.y, v.z);
        const push = depth * w * (1 + n * 0.7);
        const crumple = depth * w * noise(v.z, v.x, v.y) * 0.7;
        v.x -= dx * push - dz * crumple * 0.5;
        v.z -= dz * push + dx * crumple * 0.5;
        v.y += crumple;
        moved.copy(v).applyMatrix4(inverse);
        rest.fromArray(intact, i * 3);
        moved.sub(rest).clampLength(0, MAX_SHIFT).add(rest);
        pos.setXYZ(i, moved.x, moved.y, moved.z);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
      geo.computeBoundingSphere();
    });

    const point = new THREE.Vector3(dx * face + dz * centre, 0.8, dz * face - dx * centre)
      .applyMatrix4(vehicle.matrixWorld);
    spawnDebris(point, wx, wz, strength);
  }

  function spawnDebris(point, wx, wz, strength) {
    if (!shard) {
      shard = new THREE.BoxGeometry(0.12, 0.03, 0.09);
      mats = [0xbfe3ee, 0x222222, 0x8a8d92].map(c => new THREE.MeshStandardMaterial({color: c, metalness: 0.5, roughness: 0.3}));
    }
    const count = Math.round(5 + strength * 25);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(shard, mats[i % mats.length]);
      mesh.position.copy(point);
      mesh.scale.setScalar(0.5 + Math.random() * 1.5);
      scene.add(mesh);
      debris.push({mesh, age: 0,
        vx: -wx * 2 + (Math.random() - 0.5) * 6, vy: 1 + Math.random() * 4,
        vz: -wz * 2 + (Math.random() - 0.5) * 6});
    }
    while (debris.length > 150) scene.remove(debris.shift().mesh);
  }

  // i detriti cadono, restano a terra per un po' e spariscono
  function update(dt) {
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i], p = d.mesh.position;
      if ((d.age += dt) > 8) { scene.remove(d.mesh); debris.splice(i, 1); continue; }
      if (p.y <= 0.05 && d.vy <= 0) continue;
      d.vy -= 18 * dt;
      p.x += d.vx * dt; p.y = Math.max(0.05, p.y + d.vy * dt); p.z += d.vz * dt;
      d.mesh.rotation.x += 9 * dt; d.mesh.rotation.z += 7 * dt;
      if (p.y === 0.05) d.mesh.rotation.set(0, d.mesh.rotation.y, 0);
    }
  }

  // riparazione o rimozione: torna la lamiera originale
  function restore(vehicle) {
    vehicle.traverse(o => {
      if (!o.userData.intactGeometry) return;
      o.geometry.dispose();
      o.geometry = o.userData.intactGeometry;
      delete o.userData.intactGeometry;
    });
  }

  return {collide, dent, update, restore};
})();