// Prestazioni: il preset scelto (alta/media/bassa) è il tetto, qui si scende soltanto
const Perf = (() => {
  const LEVELS = [[1, 1, 0], [0.9, 1, 0], [0.8, 0.9, 1], [0.75, 0.82, 1], [0.7, 0.75, 2]]; // risoluzione, distanza, salto ombre
  let level = 0, base = 1, last = 0, time = 0, frames = 0, good = 0, count = 0;
  const casters = new WeakMap(), sight = new WeakMap();
  const lights = [], rig = new THREE.Group();
  let compiled = false;

  // luci dei lampi: numero fisso, così Three.js non ricompila gli shader a ogni esplosione
  function flash(position, color, intensity, distance, duration) {
    if (!rig.visible || !lights.length) return;
    const slot = lights.reduce((a, b) => a.left <= b.left ? a : b);
    slot.light.color.setHex(color);
    slot.light.position.copy(position);
    slot.light.distance = distance;
    Object.assign(slot, {peak: intensity, left: duration, duration});
  }

  // occlusion culling: nascosto solo se tre visuali sono coperte da edifici alti
  function blocked(from, x, y, z) {
    const dx = x - from.x, dy = y - from.y, dz = z - from.z;
    const hit = b => {
      if (!(b.maxY >= 6) || b.maxX - b.minX < 8 || b.maxZ - b.minZ < 8) return false;
      let t0 = 0, t1 = 1;
      for (const [o, d, lo, hi] of [[from.x, dx, b.minX, b.maxX], [from.z, dz, b.minZ, b.maxZ]]) {
        const a = (lo - o) / d, c = (hi - o) / d;
        t0 = Math.max(t0, Math.min(a, c)); t1 = Math.min(t1, Math.max(a, c));
      }
      return t0 < t1 && from.y + dy * t0 < b.maxY && from.y + dy * t1 < b.maxY;
    };
    const steps = Math.ceil(Math.hypot(dx, dz) / 16);
    for (let i = 1; i < steps; i++)
      if (someBuilding(from.x + dx * i / steps, from.z + dz * i / steps, 0, hit)) return true;
    return false;
  }
  function occluded(object, distanceSq) {
    if (distanceSq < 900 || object.position.y > 4) return false;
    let e = sight.get(object);
    if (!e) sight.set(object, e = {next: count + Math.floor(Math.random() * 8), hidden: false});
    if (count >= e.next) {
      e.next = count + 8;
      const p = object.position, c = camera.position;
      const length = Math.hypot(p.x - c.x, p.z - c.z) || 1;
      const sx = -(p.z - c.z) / length * 3.5, sz = (p.x - c.x) / length * 3.5;
      e.hidden = [-1, 0, 1].every(k => blocked(c, p.x + sx * k, p.y + 2.5, p.z + sz * k));
    }
    return e.hidden;
  }

  function setLevel(next) {
    level = next;
    renderer.setPixelRatio(base * LEVELS[level][0]);
  }
  function reset(pixelRatio) {
    base = pixelRatio; level = time = frames = good = 0;
    compiled = false;
    rig.visible = getGraphicsSettings().effectLights;
  }
  function frame() {
    const now = performance.now(), ms = now - last;
    last = now; count++;
    if (!compiled) {
      if (!lights.length) {
        for (let i = 0; i < 3; i++) {
          const light = new THREE.PointLight(0xff8a30, 0, 30);
          rig.add(light); lights.push({light, left: 0, peak: 0, duration: 1});
        }
        scene.add(rig);
      }
      renderer.compile(scene, camera); // shader pronti prima di giocare
      compiled = true;
    }
    for (const slot of lights) {
      slot.left = Math.max(0, slot.left - Math.min(ms, 50) / 1000);
      slot.light.intensity = slot.peak * slot.left / slot.duration;
    }
    if (ms > 250) return; // pausa o scheda in background
    time += ms; frames++;
    if (time < 2000) return;
    const fps = frames * 1000 / time;
    time = frames = 0;
    if (fps < 50) { good = 0; if (level < LEVELS.length - 1) setLevel(level + 1); }
    else if (fps > 57 && level > 0) { if (++good >= 4) { good = 0; setLevel(level - 1); } }
    else good = 0;
  }
  const viewDistance = () => getGraphicsSettings().viewDistance * LEVELS[level][1];
  const shadowFrame = () => count % ((graphicsQuality === 'high' ? 1 : 2) + LEVELS[level][2]) === 0;

  // LOD ombre: oltre la soglia l'oggetto resta visibile ma non proietta ombra
  function shadowLOD(object, distanceSq) {
    let entry = casters.get(object);
    if (!entry) {
      const meshes = [];
      object.traverse(o => { if (o.isMesh && o.castShadow) meshes.push(o); });
      casters.set(object, entry = {meshes, on: true});
    }
    const limit = graphicsQuality === 'high' ? 80 : 45;
    const on = distanceSq < limit * limit;
    if (on !== entry.on) { entry.on = on; entry.meshes.forEach(m => { m.castShadow = on; }); }
  }

  // Griglia spaziale per le collisioni con gli edifici
  const CELL = 32, key = (i, j) => (i + 4096) * 8192 + j + 4096;
  let grid = null, big = [], source = null, size = -1;
  function build(list) {
    grid = new Map(); big = []; source = list; size = list.length;
    for (const b of list) {
      const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL);
      const z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
      if (!((x1 - x0 + 1) * (z1 - z0 + 1) <= 400)) { big.push(b); continue; }
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const k = key(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(b);
      }
    }
    // push e splice invalidano la griglia
    if (!list.watched) {
      for (const name of ['push', 'splice']) Object.defineProperty(list, name, {value(...args) {
        grid = null; return Array.prototype[name].apply(this, args);
      }});
      Object.defineProperty(list, 'watched', {value: true});
    }
  }
  function someBuilding(x, z, r, test) {
    if (!grid || source !== buildingsAABB || size !== buildingsAABB.length) build(buildingsAABB);
    if (big.some(test)) return true;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++)
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const cell = grid.get(key(i, j));
        if (cell && cell.some(test)) return true;
      }
    return false;
  }
  return {flash, occluded, frame, reset, viewDistance, shadowFrame, shadowLOD, someBuilding};
})();