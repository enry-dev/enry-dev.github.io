// =====================================================================
// VEICOLI v3  (auto, camion, MOTO)  +  TRAFFICO v4
// ---------------------------------------------------------------------
// Novita':
//  - 4 tipi di auto (sedan, hatch, suv, supercar) + camion, con abitacolo
//    sagomato (parabrezza/lunotto inclinati), vetri semitrasparenti,
//    cerchi con razze, fari, fanali, targhe, specchietti, parafanghi
//  - 4 tipi di moto: scooter, naked, cruiser e SUPERMOTO (la piu'
//    veloce), con inclinazione in curva, pilota visibile, relitto a terra
//  - materiali e geometrie condivisi (molto meno carico su CPU/GPU)
//  - ruote che girano nel verso giusto + sterzo sulle ruote anteriori
//  - rollio/beccheggio della carrozzeria (updateVehicleDynamics)
//  - portiere con molla (apertura/chiusura morbida)
//  - sistema di danni a vita (health): carrozzeria che si annerisce,
//    fumo, scintille, fuoco, esplosione e relitto carbonizzato
//  - luci dei freni e fari accendibili (setVehicleHeadlights / Brake)
//
// TRAFFICO v4 (sezione "TRAFFICO" + helper prima di buildVehicleOfType):
//  - rete a incroci: ogni veicolo percorre la griglia stradale scegliendo
//    ad ogni incrocio se andare dritto, a sinistra o a destra
//  - corsie: si guida sulla destra, quindi niente piu' frontali nella
//    stessa linea (prima le due direzioni usavano il centro strada)
//  - precedenze agli incroci: un solo "gruppo" di veicoli (stessa
//    direzione) alla volta; gli altri si fermano alla linea di stop;
//    non si entra in un incrocio se l'uscita e' occupata
//  - distanza di sicurezza e frenata progressiva (si adatta alla
//    velocita' del veicolo che precede, tiene conto della lunghezza)
//  - risoluzione degli incastri: chi ha meno priorita' fa retromarcia,
//    sorpasso di ostacoli fermi (auto rubate, relitti, pedoni, giocatore),
//    ridotta area di collisione se bloccati a lungo e, in ultima istanza,
//    ricollocamento del veicolo lontano dal giocatore
//
// NOTA: le funzioni del giocatore a piedi (buildPlayer,
// createPlayerWeaponMesh, updatePlayerWeaponMesh) NON sono in questo file:
// lasciale come sono nel tuo codice.
// =====================================================================

const TRAFFIC_BRAKES_FOR_PEDESTRIANS = true; // false = le auto non si fermano per i pedoni

let VEHICLE_ASSETS = null;
const _boxCache = {};
const _planeCache = {};

function vBox(w, h, d) {
  const k = w + ',' + h + ',' + d;
  return _boxCache[k] || (_boxCache[k] = new THREE.BoxGeometry(w, h, d));
}

function vPlane(w, h) {
  const k = w + ',' + h;
  return _planeCache[k] || (_planeCache[k] = new THREE.PlaneGeometry(w, h));
}

// scorciatoia: box dentro un parent
function vb(parent, mat, w, h, d, x, y, z, shadow = true) {
  const m = new THREE.Mesh(vBox(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}

// "tubo" (box sottile) tra due punti, nel sistema locale del parent
const _vecZ = new THREE.Vector3(0, 0, 1);
const _vecTmp = new THREE.Vector3();
function vTube(parent, mat, ax, ay, az, bx, by, bz, t) {
  _vecTmp.set(bx - ax, by - ay, bz - az);
  const len = Math.round(_vecTmp.length() * 1000) / 1000;
  const m = new THREE.Mesh(vBox(t, t, len), mat);
  m.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  m.quaternion.setFromUnitVectors(_vecZ, _vecTmp.normalize());
  parent.add(m);
  return m;
}

// ---------------------------------------------------------------------
// FORME REALISTICHE: riflessi, superfici raccordate, archi
// ---------------------------------------------------------------------
let _vehicleEnv = null;
function vehicleEnv() {
  if (_vehicleEnv) return _vehicleEnv;
  const face = i => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 0, 64);
    const stops = i === 2 ? ['#dcecff', '#9fc0e8'] : i === 3 ? ['#2b2a28', '#1b1a19']
      : ['#8fb2dc', '#e8eef4', '#4a4640', '#262422'];
    const at = stops.length === 2 ? [0, 1] : [0, 0.48, 0.54, 1];
    stops.forEach((col, k) => g.addColorStop(at[k], col));
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    return c;
  };
  _vehicleEnv = new THREE.CubeTexture([0, 1, 2, 3, 4, 5].map(face));
  _vehicleEnv.needsUpdate = true;
  return _vehicleEnv;
}

const _geoCache = {};
const vGeo = (key, make) => _geoCache[key] || (_geoCache[key] = make());

// superficie che unisce sezioni successive lungo z (ogni anello e' antiorario visto da davanti)
function loftGeometry(zs, rings) {
  const pos = [], idx = [], n = rings[0].length;
  rings.forEach((r, i) => r.forEach(p => pos.push(p[0], p[1], zs[i])));
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  }
  [[0, false], [rings.length - 1, true]].forEach(([i, front]) => {
    const r = rings[i], start = pos.length / 3;
    r.forEach(p => pos.push(p[0], p[1], zs[i]));
    const mid = pos.length / 3;
    pos.push(0, r.reduce((t, p) => t + p[1], 0) / n, zs[i]);
    for (let j = 0; j < n; j++) {
      const a = start + j, b = start + (j + 1) % n;
      if (front) idx.push(mid, a, b); else idx.push(mid, b, a);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// solido bombato: rear/front = quanto si restringono le estremita', e = squadratura (0 = box)
function vShape(parent, mat, w, h, l, x, y, z, rear = 0.6, front = 0.7, e = 0.55) {
  const geo = vGeo(['s', w, h, l, rear, front, e].join(), () => {
    const zs = [], rings = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12 - 0.5;
      const k = 1 - Math.pow(Math.abs(t * 2), 4) * (1 - (t < 0 ? rear : front));
      const ring = [];
      for (let j = 0; j < 20; j++) {
        const a = j / 20 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        ring.push([Math.sign(c) * Math.pow(Math.abs(c), e) * w / 2 * k,
          Math.sign(s) * Math.pow(Math.abs(s), e) * h / 2 * k]);
      }
      zs.push(t * l);
      rings.push(ring);
    }
    return loftGeometry(zs, rings);
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// arco sopra una ruota (parafango / passaruota)
function vArc(parent, mat, r, tube, span, width, x, y, z) {
  const geo = vGeo(['a', r, tube, span].join(), () => {
    const g = new THREE.TorusGeometry(r, tube, 6, 24, span);
    g.rotateZ((Math.PI - span) / 2);
    g.rotateY(Math.PI / 2);
    return g;
  });
  const m = new THREE.Mesh(geo, mat);
  m.scale.x = width / (tube * 2);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

// fondo dell'abitacolo: ribassato dentro la scocca, rialzato solo sui passaruota
function cabinFloor(spec, z) {
  const {bh, lowY, wheelR, wheelBase} = spec, top = lowY + bh, arch = wheelR * 1.18;
  const d = Math.min(Math.abs(z - wheelBase), Math.abs(z + wheelBase));
  const wheel = d < arch ? wheelR + Math.sqrt(arch * arch - d * d) : 0;
  return Math.min(top - 0.06, Math.max(top - Math.min(0.42, bh * 0.65), wheel + 0.1));
}

// scocca: fiancate bombate, muso e coda rastremati, veri passaruota
function carBodyGeometry(type, spec) {
  return vGeo('car_' + type, () => {
    const {bw, bh, bl, lowY, wheelR, wheelBase} = spec;
    const top = lowY + bh, arch = wheelR * 1.18, zs = [], rings = [];
    const steps = Math.ceil(bl / 0.09);
    for (let i = 0; i <= steps; i++) {
      const z = (i / steps - 0.5) * bl, q = Math.abs(z) / (bl / 2);
      const end = Math.pow(Math.max(0, (q - 0.72) / 0.28), 2);
      const hw = bw / 2 * (1 - 0.14 * end);
      const yt = top - 0.08 * Math.pow(Math.max(0, (q - 0.84) / 0.16), 2);
      const d = Math.min(Math.abs(z - wheelBase), Math.abs(z + wheelBase));
      const wheel = d < arch ? wheelR + Math.sqrt(arch * arch - d * d) : 0;
      const ys = Math.max(yt - 0.02, wheel + 0.08);
      const yb = Math.min(Math.max(lowY + 0.1 * end, wheel), ys - 0.1);
      const h = ys - yb;
      const half = [[hw * 0.9, yb], [hw * 0.98, yb + h * 0.2], [hw, yb + h * 0.55],
        [hw * 0.98, ys - Math.min(0.08, h * 0.3)], [hw * 0.92, ys], [hw * 0.68, yt], [hw * 0.35, yt]];
      let roof = yt;
      if (spec.cabin && z > spec.cabin[3][0] - 0.05 && z < spec.cabin[1][0] - 0.12) {
        roof = cabinFloor(spec, z);
        half[5] = [hw * 0.86, roof]; half[6] = [hw * 0.35, roof];
      }
      zs.push(z);
      rings.push([[0, yb], ...half, [0, roof], ...half.slice().reverse().map(p => [-p[0], p[1]])]);
    }
    return loftGeometry(zs, rings);
  });
}

// unisce piu' pezzi in un'unica geometria (meno draw call)
function mergeParts(parts) {
  const pos = [], nor = [];
  parts.forEach(([g, x, y, z, rx = 0, ry = 0, rz = 0]) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    c.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    for (const v of c.attributes.position.array) pos.push(v);
    for (const v of c.attributes.normal.array) nor.push(v);
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

function getVehicleAssets() {
  if (VEHICLE_ASSETS) return VEHICLE_ASSETS;
  const std = (color, metalness, roughness) =>
    new THREE.MeshStandardMaterial({color, metalness, roughness});
  VEHICLE_ASSETS = {
    glass: new THREE.MeshStandardMaterial({
      color: 0x1b2a38, metalness: 0.7, roughness: 0.1,
      transparent: true, opacity: 0.38, depthWrite: false
    }),
    glassClear: new THREE.MeshBasicMaterial({
      color: 0xdfeaf7, transparent: true, opacity: 0.52,
      side: THREE.DoubleSide, depthWrite: false
    }),
    interior: std(0x14171c, 0.1, 0.9),
    rubber: std(0x0a0a0a, 0.05, 0.85),
    rim: std(0xc3c7cf, 0.95, 0.2),
    black: std(0x08090b, 0.15, 0.65),
    trim: std(0x242931, 0.65, 0.32),
    darkSteel: std(0x11151b, 0.5, 0.32),
    chrome: std(0x8a8d93, 0.9, 0.2),
    plate: std(0xf1f1ec, 0.1, 0.6),
    amber: new THREE.MeshBasicMaterial({color: 0xffa31a}),
    spark: new THREE.MeshBasicMaterial({color: 0xffe9a0}),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
    sphere: new THREE.SphereGeometry(1, 8, 8),
    cabin: {}
  };
  [['glass', 0.9], ['chrome', 0.8], ['rim', 0.7]].forEach(([k, i]) => {
    VEHICLE_ASSETS[k].envMap = vehicleEnv();
    VEHICLE_ASSETS[k].envMapIntensity = i;
  });
  return VEHICLE_ASSETS;
}

function registerBodyMat(vehicle, mat) {
  const u = vehicle.userData;
  (u.bodyMats = u.bodyMats || []).push(mat);
  (u.ownedMaterials = u.ownedMaterials || []).push(mat);
  mat.userData.baseColor = mat.color.clone();
  mat.envMap = vehicleEnv();
  mat.envMapIntensity = 0.45;
}

function makeCabinGeometry(profile, width) {
  const shape = new THREE.Shape();
  profile.forEach((p, i) => (i ? shape.lineTo(p[0], p[1]) : shape.moveTo(p[0], p[1])));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {depth: width, bevelEnabled: false});
  geo.rotateY(-Math.PI / 2);        // x forma -> z mondo, estrusione lungo x
  geo.translate(width / 2, 0, 0);
  return geo;
}

// Profili laterali dell'abitacolo: [z, y] con z>0 = davanti
const VEHICLE_TYPES = {
  sedan: {
    bw: 2.0, bh: 0.72, bl: 4.5, lowY: 0.34, wheelR: 0.42, wheelW: 0.32, wheelBase: 1.4,
    cabin: [[-1.45, 0], [1.05, 0], [0.4, 0.6], [-0.85, 0.6], [-1.3, 0.2]],
    doorL: 1.15, collisionRadius: 2.2,
    seat: {x: 0.4, y: -0.18, z: 0.3, s: 0.9}
  },
  hatch: {
    bw: 1.9, bh: 0.7, bl: 3.9, lowY: 0.34, wheelR: 0.4, wheelW: 0.3, wheelBase: 1.2,
    cabin: [[-1.7, 0], [0.95, 0], [0.35, 0.68], [-1.45, 0.72], [-1.7, 0.1]],
    doorL: 1.1, collisionRadius: 1.95,
    seat: {x: 0.4, y: -0.18, z: 0.25, s: 0.9}
  },
  suv: {
    bw: 2.1, bh: 0.9, bl: 4.7, lowY: 0.45, wheelR: 0.48, wheelW: 0.36, wheelBase: 1.5,
    cabin: [[-2.05, 0], [1.1, 0], [0.7, 0.8], [-1.9, 0.85], [-2.05, 0.7]],
    doorL: 1.25, collisionRadius: 2.3,
    seat: {x: 0.45, y: 0.1, z: 0.4, s: 1}
  },
  supercar: {
    bw: 2.05, bh: 0.5, bl: 5.0, lowY: 0.2, wheelR: 0.38, wheelW: 0.36, wheelBase: 1.6,
    cabin: [[-1.5, 0], [0.8, 0], [0.05, 0.42], [-0.75, 0.46], [-1.5, 0.1]],
    doorL: 1.0, collisionRadius: 2.25,
    seat: {x: 0.38, y: 0, z: 0.1, s: 0.62}
  }
};

// ---------------------------------------------------------------------
// RUOTE
// ---------------------------------------------------------------------
function createVehicleWheel(A, radius, width, side) {
  const pivot = new THREE.Group();   // sterzo (rotation.y)
  const spin = new THREE.Group();    // rotazione (rotation.x)
  const R = radius, W = width, Q = Math.PI / 2;
  const geo = vGeo('wheel_' + R + '_' + W, () => {
    const tire = new THREE.LatheGeometry([[0.66, -0.42], [0.74, -0.5], [0.92, -0.49], [0.99, -0.36],
      [1, -0.14], [0.97, -0.11], [1, -0.08], [1, 0.08], [0.97, 0.11], [1, 0.14], [0.99, 0.36],
      [0.92, 0.49], [0.74, 0.5], [0.66, 0.42]].map(p => new THREE.Vector2(p[0] * R, p[1] * W)), 28);
    tire.computeVertexNormals();
    const ring = new THREE.TorusGeometry(R * 0.62, R * 0.05, 6, 28);
    const spoke = new THREE.BoxGeometry(0.03, R * 0.52, R * 0.11);
    const hub = new THREE.CylinderGeometry(R * 0.15, R * 0.17, 0.05, 12);
    const disc = new THREE.CylinderGeometry(R * 0.46, R * 0.46, W * 0.5, 20);
    const rim = [];
    [-1, 1].forEach(s => {
      const x = s * W * 0.45;
      rim.push([ring, x, 0, 0, 0, Q], [hub, x, 0, 0, 0, 0, Q]);
      for (let k = 0; k < 5; k++) {
        const a = k * Math.PI * 2 / 5;
        rim.push([spoke, x, Math.cos(a) * R * 0.36, Math.sin(a) * R * 0.36, a]);
      }
    });
    const barrel = new THREE.CylinderGeometry(R * 0.64, R * 0.64, W * 0.8, 24, 1, true);
    return {
      tire: mergeParts([[tire, 0, 0, 0, 0, 0, Q]]),
      rim: mergeParts(rim),
      dark: mergeParts([[disc, 0, 0, 0, 0, 0, Q], [barrel, 0, 0, 0, 0, 0, Q]])
    };
  });
  const tire = new THREE.Mesh(geo.tire, A.rubber);
  tire.castShadow = true;
  spin.add(tire, new THREE.Mesh(geo.rim, A.rim), new THREE.Mesh(geo.dark, A.darkSteel));
  pivot.add(spin);
  return {pivot, spin};
}

// positions: [[x, z], ...]  (le prime con z>0 sono sterzanti)
function addVehicleWheels(group, positions, radius, width) {
  const A = getVehicleAssets();
  const u = group.userData;
  u.wheels = [];
  u.wheelPivots = [];
  u.frontWheelPivots = [];
  u.wheelRadius = radius;
  positions.forEach(([x, z]) => {
    const w = createVehicleWheel(A, radius, width, Math.sign(x) || 1);
    w.pivot.position.set(x, radius, z);
    group.add(w.pivot);
    u.wheels.push(w.spin);
    u.wheelPivots.push(w.pivot);
    if (z > 0) u.frontWheelPivots.push(w.pivot);
  });
}

// Da chiamare ogni frame per qualunque veicolo in movimento (anche quello del giocatore):
//   updateVehicleDynamics(car, dt, carSpeed, steerInput -1..1 (+ = sinistra), accel)
// Per le moto: u.leanScale (negativo) = inclinazione in curva, u.rollScale = beccheggio.
// Se il segno dello sterzo del giocatore ti risulta invertito, cambia il segno a leanScale.
function updateVehicleLean(vehicle, dt, speed, steer = 0) {
  const u = vehicle.userData;
  const ch = u.chassis;
  if (!ch) return;

  const isBike = u.isBike && !u.isQuad;
  const rollScale = u.rollScale === undefined ? 1 : u.rollScale;
  const leanScale = u.leanScale === undefined ? rollScale : u.leanScale;
  const speedFactor = Math.min(1, Math.abs(speed) / (isBike ? 20 : 25));
  const targetRoll = steer * speedFactor * (isBike ? 0.07 : 0.05) * leanScale;
  const blend = Math.min(1, dt * 6);
  u.roll = (u.roll || 0) + (targetRoll - (u.roll || 0)) * blend;
  ch.rotation.z = u.roll;
}

function updateVehicleDynamics(vehicle, dt, speed, steer = 0, accel = 0) {
  const u = vehicle.userData;
  if (u.isWrecked || !u.wheels) return;
  const spin = (speed / (u.wheelRadius || 0.42)) * dt;
  for (const w of u.wheels) w.rotation.x = (w.rotation.x + spin) % (Math.PI * 2);

  const s = Math.max(-1, Math.min(1, steer));
  u.steerAngle = (u.steerAngle || 0) + (s * 0.45 - (u.steerAngle || 0)) * Math.min(1, dt * 10);
  for (const p of u.frontWheelPivots) p.rotation.y = u.steerAngle;
  if (u.steeringWheel) u.steeringWheel.rotation.z = -u.steerAngle * 4;

  const ch = u.chassis;
  if (ch) {
    const rs = u.rollScale === undefined ? 1 : u.rollScale;
    const tPitch = -Math.max(-1, Math.min(1, accel / 25)) * 0.04 * rs;
    updateVehicleLean(vehicle, dt, speed, s);
    const k = Math.min(1, dt * 6);
    u.pitch = (u.pitch || 0) + (tPitch - (u.pitch || 0)) * k;
    ch.rotation.x = u.pitch;
  }
}

// ---------------------------------------------------------------------
// PORTIERE (apertura/chiusura animata con molla)
// ---------------------------------------------------------------------
// opts opzionali: {x (semi-larghezza), y, z (cerniera), h (altezza), l (lunghezza)}
function createDoors(bw, height, length, doorColor, opts = {}) {
  const A = getVehicleAssets();
  function makeDoor(sign) {
    const pivot = new THREE.Group();
    const h = opts.h !== undefined ? opts.h : height * 0.62;
    const l = opts.l !== undefined ? opts.l : length * 0.4;
    pivot.position.set(
      sign * (opts.x !== undefined ? opts.x : bw / 2),
      opts.y !== undefined ? opts.y : height * 0.62,
      opts.z !== undefined ? opts.z : length * 0.14
    );
    const material = new THREE.MeshStandardMaterial({color: doorColor, metalness: 0.5, roughness: 0.35});
    const panel = new THREE.Mesh(vBox(opts.t || 0.08, h, l), material);
    panel.position.set(sign * 0.02, 0, -l / 2);
    panel.castShadow = true;
    pivot.add(panel);
    const handle = new THREE.Mesh(vBox(0.05, 0.05, 0.22), A.chrome);
    handle.position.set(sign * (opts.t ? 0.05 : 0.07), h * 0.25, -l * 0.8);
    pivot.add(handle);
    return {pivot, current: 0, target: 0, vel: 0, openAngle: sign * -1.15, material};
  }
  return {left: makeDoor(-1), right: makeDoor(1)};
}

function openDoors(vehicle, side) {
  const doors = vehicle.userData.doors;
  if (!doors) return;
  if (side === 'left' || side === 'both') doors.left.target = doors.left.openAngle;
  if (side === 'right' || side === 'both') doors.right.target = doors.right.openAngle;
}

function closeDoors(vehicle) {
  const doors = vehicle.userData.doors;
  if (!doors) return;
  doors.left.target = 0;
  doors.right.target = 0;
}

function updateVehicleDoors(vehicle, dt) {
  const doors = vehicle.userData.doors;
  if (!doors) return;
  dt = Math.min(dt, 0.05);
  ['left', 'right'].forEach(side => {
    const d = doors[side];
    const vel = d.vel || 0;
    if (Math.abs(d.target - d.current) < 0.0005 && Math.abs(vel) < 0.0005) {
      if (d.target === 0 && d.current !== 0) { d.current = 0; d.pivot.rotation.y = 0; }
      return;
    }
    d.vel = vel + ((d.target - d.current) * 70 - vel * 17) * dt; // molla smorzata
    d.current += d.vel * dt;
    d.pivot.rotation.y = d.current;
  });
}

function getNearSide(vehicle, worldPos) {
  const local = vehicle.worldToLocal(worldPos.clone());
  return local.x < 0 ? 'left' : 'right';
}

// ---------------------------------------------------------------------
// FARI e FRENI
// ---------------------------------------------------------------------
function addVehicleBeam(vehicle, position, power = 0, aim = [0, 0.1, 18]) {
  const beam = new THREE.SpotLight(0xfff0c2, power, 26, Math.PI / 4, 0.85, 1.3);
  beam.position.set(position[0], position[1], position[2]);
  beam.castShadow = false;
  beam.visible = false; // la accende updateHeadlights solo se serve
  const target = new THREE.Object3D();
  target.position.set(aim[0], aim[1], aim[2]);
  vehicle.add(beam, target);
  beam.target = target;
  vehicle.userData.headlight = beam;
  return beam;
}

// compatibilita' con il vecchio codice
function addVehicleHeadlights(vehicle) {
  const bulbMaterial = new THREE.MeshBasicMaterial({color: 0xfff7cc});
  vehicle.userData.headlightBulbs = [];
  [[-0.7, 0.75, 2.15], [0.7, 0.75, 2.15]].forEach(p => {
    const geometry = addVehicleHeadlights.geometry ||
      (addVehicleHeadlights.geometry = new THREE.SphereGeometry(0.15, 8, 8));
    const bulb = new THREE.Mesh(geometry, bulbMaterial.clone());
    (vehicle.userData.ownedMaterials || (vehicle.userData.ownedMaterials = [])).push(bulb.material);
    bulb.position.set(p[0], p[1], p[2]);
    vehicle.add(bulb);
    vehicle.userData.headlightBulbs.push(bulb);
  });
  addVehicleBeam(vehicle, [0, 0.82, 2.05]);
}

function setVehicleHeadlights(vehicle, on) {
  const u = vehicle.userData;
  u.headlightsOn = on;
  if (u.headlight) u.headlight.intensity = on ? (u.beamPower || 30) : 0;
  (u.headlightBulbs || []).forEach(b => b.material.color.setHex(on ? 0xfff7cc : 0xaab0b6));
}

function setVehicleBrakeLights(vehicle, on) {
  const u = vehicle.userData;
  if (!u.brakeMat || u.brakeOn === on) return;
  u.brakeOn = on;
  u.brakeMat.color.setHex(on ? 0xff2a1a : 0x6e0f0f);
}

// ---------------------------------------------------------------------
// VEICOLI (auto guidabili: quella del giocatore + quelle civili rubabili)
// type: 'sedan' | 'hatch' | 'suv' | 'supercar'
// ---------------------------------------------------------------------
// il SUV è ridotto dell'8% per stare in proporzione con i personaggi
(function shrinkSuv(spec, k) {
  ['bw', 'bh', 'bl', 'lowY', 'wheelR', 'wheelW', 'wheelBase', 'doorL', 'collisionRadius'].forEach(name => { spec[name] *= k; });
  spec.cabin = spec.cabin.map(([z, y]) => [z * k, y * k]);
  spec.seat = {x: spec.seat.x * k, y: spec.seat.y * k, z: spec.seat.z * k, s: spec.seat.s};
})(VEHICLE_TYPES.suv, 0.92);

// ABITACOLO: modellato una volta per tipo e poi clonato (geometrie condivise)
function addCarInterior(chassis, A, type, spec, cw, base, top, pr) {
  const cache = A.interiors || (A.interiors = {});
  if (!cache[type]) {
    const leather = new THREE.MeshStandardMaterial({color: 0x9a6844, roughness: 0.55});
    const screen = new THREE.MeshStandardMaterial({color: 0x07090c, roughness: 0.25});
    const needle = new THREE.MeshBasicMaterial({color: 0xff5533});
    const carpet = new THREE.MeshStandardMaterial({color: 0x17181c, roughness: 1});
    const room = new THREE.Group(), wheel = new THREE.Group(), body = new WorldKit.Batch(), rim = new WorldKit.Batch();
    const box = (m, w, h, d, x, y, z, rx = 0, ry = 0) => body.box(w, h, d, m, x, y, z, ry, rx);
    const driver = spec.seat.x, sz = spec.seat.z, dashZ = pr[1][0] + (pr[2][0] - pr[1][0]) * Math.min(0.22, top * 0.45) / top - 0.14;
    // cuscino dagli spigoli arrotondati
    const soft = (m, w, h, d, x, y, z, rx = 0) => {
      const g = new THREE.BoxGeometry(w, h, d, 6, 6, 6), p = g.attributes.position, n = g.attributes.normal;
      const r = Math.min(w, h, d) * 0.45, half = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
      const v = new THREE.Vector3(), core = new THREE.Vector3(), min = half.clone().negate();
      for (let i = 0; i < p.count; i++) {
        core.fromBufferAttribute(p, i).clamp(min, half);
        v.fromBufferAttribute(p, i).sub(core).normalize();
        n.setXYZ(i, v.x, v.y, v.z);
        v.multiplyScalar(r).add(core);
        p.setXYZ(i, v.x, v.y, v.z);
      }
      body.add(g, m, x, y, z, 0, rx);
    };
    // moquette e rivestimenti: seguono il fondo scavato
    const zf = pr[1][0] - 0.2, zr = pr[3][0] + 0.04, n = Math.ceil((zf - zr) / 0.09), len = (zf - zr) / n;
    for (let i = 0; i < n; i++) {
      const z = zr + (i + 0.5) * len, y = cabinFloor(spec, z);
      box(carpet, cw - 0.02, 0.02, len + 0.01, 0, y + 0.012, z);
      [-1, 1].forEach(o => box(A.interior, 0.02, base - y - 0.02, len + 0.01, o * (cw / 2 - 0.012), (base + y) / 2 - 0.01, z));
    }
    [zf, zr].forEach(z => {
      const y = cabinFloor(spec, z);
      box(A.interior, cw - 0.02, base - y - 0.02, 0.03, 0, (base + y) / 2 - 0.01, z);
    });
    // pedali sotto la plancia
    [-0.07, 0.07].forEach(o => box(A.chrome, 0.07, 0.11, 0.02, driver + o, cabinFloor(spec, sz) + 0.08, pr[1][0] - 0.25, -0.5));
    const floor = cabinFloor(spec, sz), shoulder = base + Math.min(0.28, top * 0.5);
    const dash = base - 0.11;
    // plancia imbottita, quadro, bocchette e schermo
    soft(A.interior, cw - 0.1, 0.17, 0.24, 0, dash + 0.085, dashZ);
    soft(leather, cw - 0.14, 0.04, 0.18, 0, dash + 0.165, dashZ + 0.02);
    soft(A.interior, 0.4, 0.08, 0.17, driver, dash + 0.2, dashZ - 0.05);
    [-0.07, 0.07].forEach(o => {
      body.add(new THREE.TorusGeometry(0.048, 0.007, 6, 16), A.chrome, driver + o, dash + 0.135, dashZ - 0.126);
      box(needle, 0.007, 0.04, 0.006, driver + o, dash + 0.15, dashZ - 0.13);
    });
    soft(A.interior, 0.29, 0.17, 0.05, 0, dash + 0.2, dashZ - 0.09);
    box(screen, 0.24, 0.12, 0.008, 0, dash + 0.2, dashZ - 0.118);
    [-cw * 0.38, cw * 0.38].forEach(x => box(A.chrome, 0.12, 0.03, 0.012, x, dash + 0.11, dashZ - 0.124));
    // tunnel centrale, leva del cambio e specchietto
    soft(A.interior, 0.2, 0.2, 0.78, 0, floor + 0.11, sz + 0.1);
    body.cylinder(0.011, 0.015, 0.2, A.chrome, 0, floor + 0.3, sz + 0.22, 8, -0.2);
    body.add(new THREE.SphereGeometry(0.033, 10, 8), leather, 0, floor + 0.41, sz + 0.2);
    soft(A.interior, 0.22, 0.07, 0.04, 0, base + top - 0.1, pr[2][0] - 0.06);
    // sedili: basamento, seduta, schienale, fianchetti e poggiatesta
    const seat = (x, z, w) => {
      const y = cabinFloor(spec, z) + 0.08, back = shoulder - y, mid = y + back / 2;
      box(A.interior, w * 0.8, 0.07, 0.34, x, y - 0.06, z + 0.02);
      soft(leather, w, 0.11, 0.42, x, y, z + 0.02);
      soft(leather, w * 0.9, back, 0.13, x, mid, z - 0.21, -0.14);
      [-w * 0.47, w * 0.47].forEach(o => soft(A.interior, 0.08, back * 0.85, 0.16, x + o, mid - 0.02, z - 0.18, -0.14));
      soft(leather, 0.2, 0.12, 0.1, x, Math.min(shoulder + 0.05, base + top - 0.13), z - 0.26);
    };
    [driver, -driver].forEach(x => seat(x, sz - 0.1, 0.38));
    if (pr[3][0] + 0.32 < sz - 0.55) [-cw * 0.22, cw * 0.22].forEach(x => seat(x, pr[3][0] + 0.34, cw * 0.36));
    body.flush({parent: room, cast: false, receive: false});
    // volante (ruota insieme allo sterzo)
    rim.add(new THREE.TorusGeometry(0.15, 0.022, 8, 24), A.interior);
    [0, Math.PI, -Math.PI / 2].forEach(a => rim.box(0.14, 0.025, 0.02, A.chrome, Math.cos(a) * 0.07, Math.sin(a) * 0.07, 0, 0, 0, a));
    rim.cylinder(0.045, 0.045, 0.035, leather, 0, 0, 0, 12, Math.PI / 2);
    rim.flush({parent: wheel, cast: false, receive: false});
    const column = new THREE.Group();
    column.name = 'column';
    column.position.set(driver, base + 0.04, Math.max(dashZ - 0.19, sz + 0.22));
    column.rotation.x = 0.3;
    wheel.name = 'wheel';
    column.add(wheel);
    room.add(column);
    cache[type] = room;
  }
  const interior = cache[type].clone();
  chassis.add(interior);
  return interior;
}

function buildVehicle(colorHex, type = 'sedan') {
  const spec = VEHICLE_TYPES[type] || VEHICLE_TYPES.sedan;
  const A = getVehicleAssets();
  const {bw, bh, bl, lowY} = spec;
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);
  const u = group.userData;
  u.chassis = chassis;
  u.ownedMaterials = [];
  u.bodyMats = [];

  const bodyMat = new THREE.MeshStandardMaterial({color: colorHex, metalness: 0.55, roughness: 0.3});
  registerBodyMat(group, bodyMat);
  const hlMat = new THREE.MeshBasicMaterial({color: 0xaab0b6});
  const brakeMat = new THREE.MeshBasicMaterial({color: 0x6e0f0f});
  u.ownedMaterials.push(hlMat, brakeMat);
  u.brakeMat = brakeMat;
  u.headlightBulbs = [];

  const shell = new THREE.Mesh(carBodyGeometry(type, spec), bodyMat);
  shell.castShadow = true;
  chassis.add(shell);
  bodyMat.roughness = 0.24;
  bodyMat.metalness = 0.6;

  // fondo, paraurti, griglia a listelli, targhe
  vb(chassis, A.black, bw - 0.72, bh * 0.6, bl * 0.8, 0, lowY + bh * 0.35, 0, false);
  [-1, 1].forEach(e => {
    vShape(chassis, A.black, bw * 0.88, 0.2, 0.24, 0, lowY + 0.13, e * (bl / 2 - 0.05), 0.85, 0.85, 0.3);
    vb(chassis, A.plate, 0.5, 0.12, 0.02, 0, lowY + 0.18, e * (bl / 2 + 0.08), false);
  });
  vb(chassis, A.black, bw * 0.44, 0.18, 0.03, 0, lowY + bh * 0.55, bl / 2 + 0.005, false);
  [-1, 0, 1].forEach(k => vb(chassis, A.chrome, bw * 0.42, 0.014, 0.02, 0, lowY + bh * 0.55 + k * 0.05, bl / 2 + 0.024, false));
  [-1, 1].forEach(s => vb(chassis, A.black, 0.06, 0.1, (spec.wheelBase - spec.wheelR * 1.2) * 2,
    s * (bw / 2 - 0.02), lowY + 0.05, 0, false));

  // --- abitacolo rastremato verso il tetto ---
  const cw = bw * 0.86, pr = spec.cabin;
  const top = Math.max(pr[2][1], pr[3][1]);
  const narrow = y => 1 - 0.16 * Math.max(0, y) / top;
  const cabinGeo = A.cabin[type] || (A.cabin[type] = (() => {
    const g = makeCabinGeometry(pr, cw), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * narrow(p.getY(i)));
    g.computeVertexNormals();
    return g;
  })());
  const base = lowY + bh;
  const cabin = new THREE.Mesh(cabinGeo, A.glass);
  cabin.position.y = base;
  chassis.add(cabin);

  u.cabinFloorY = lowY;
  u.cabinSeatY = cabinFloor(spec, spec.seat.z - 0.1) + 0.04;
  u.cabinPedalZ = spec.cabin[1][0] - 0.32;
  u.cabinRoofY = base + top;
  vShape(chassis, bodyMat, cw * narrow(top) + 0.05, 0.08, pr[2][0] - pr[3][0] + 0.12,
    0, base + top, (pr[2][0] + pr[3][0]) / 2, 0.98, 0.98, 0.4);
  // montanti che seguono il profilo dei vetri
  const pillarZ = (pr[2][0] + pr[3][0]) / 2 - 0.05;
  [-1, 1].forEach(s => {
    const edge = (mat, a, b, t) => vTube(chassis, mat,
      s * cw / 2 * narrow(a[1]), base + a[1], a[0], s * cw / 2 * narrow(b[1]), base + b[1], b[0], t);
    edge(bodyMat, pr[1], pr[2], 0.08);
    edge(bodyMat, pr[2], pr[3], 0.06);
    edge(bodyMat, pr[3], pr[4], 0.11);
    edge(bodyMat, pr[4], pr[0], 0.11);
    edge(A.black, [pillarZ, 0], [pillarZ, top], 0.07);
    edge(A.chrome, pr[0], pr[1], 0.03);
    const mz = pr[1][0] - 0.3;
    vTube(chassis, A.black, s * cw / 2, base + 0.08, mz, s * (bw / 2 + 0.08), base + 0.13, mz, 0.04);
    vShape(chassis, bodyMat, 0.22, 0.13, 0.14, s * (bw / 2 + 0.13), base + 0.14, mz, 0.8, 0.5);
  });
  u.interior = addCarInterior(chassis, A, type, spec, cw, base, top, pr);
  u.steeringWheel = u.interior.getObjectByName('wheel');

  // --- fari e fanali ---
  const hy = lowY + bh * 0.72;
  [-1, 1].forEach(s => {
    const hl = vb(chassis, hlMat, 0.38, 0.11, 0.08, s * (bw / 2 - 0.42), hy, bl / 2 - 0.022, false);
    u.headlightBulbs.push(hl);
    vb(chassis, A.black, 0.44, 0.17, 0.08, s * (bw / 2 - 0.42), hy, bl / 2 - 0.035, false);
    vb(chassis, brakeMat, 0.42, 0.12, 0.06, s * (bw / 2 - 0.4), hy, -bl / 2 + 0.015, false);
  });

  // --- archi passaruota ---
  const t = bw / 2 - 0.12;
  const wb = spec.wheelBase;
  [[-1, wb], [1, wb], [-1, -wb], [1, -wb]].forEach(([s, z]) =>
    vArc(chassis, A.black, spec.wheelR * 1.18, 0.025, Math.PI, 0.07, s * (bw / 2 - 0.02), spec.wheelR, z));

  // --- extra supercar ---
  if (type === 'supercar') {
    vb(chassis, A.black, bw * 0.9, 0.05, 0.42, 0, lowY + bh + 0.42, -bl / 2 + 0.5);
    vb(chassis, A.black, 0.06, 0.4, 0.1, -0.55, lowY + bh + 0.2, -bl / 2 + 0.5);
    vb(chassis, A.black, 0.06, 0.4, 0.1, 0.55, lowY + bh + 0.2, -bl / 2 + 0.5);
    vb(chassis, A.black, bw * 0.84, 0.05, 0.34, 0, lowY + 0.05, bl / 2 - 0.08);
    [-1, 1].forEach(s => {
      vb(chassis, A.black, 0.04, 0.16, 0.7, s * (bw / 2 + 0.01), lowY + bh * 0.55, -0.9, false);
      const ex = new THREE.Mesh(A.cyl, A.chrome);
      ex.scale.set(0.07, 0.2, 0.07);
      ex.rotation.x = Math.PI / 2;
      ex.position.set(s * 0.45, lowY + 0.15, -bl / 2 - 0.05);
      chassis.add(ex);
    });
  }

  // --- ruote ---
  addVehicleWheels(group, [[-t, wb], [t, wb], [-t, -wb], [t, -wb]], spec.wheelR, spec.wheelW);

  // --- fari dinamici ---
  u.beamPower = 30;
  addVehicleBeam(group, [0, hy, bl / 2], 0);

  // --- portiere ---
  const doors = createDoors(bw, bh, bl, new THREE.Color(colorHex).multiplyScalar(0.92).getHex(), {
    x: bw / 2 - 0.012, y: lowY + bh * 0.58, h: bh * 0.7, t: 0.03, l: spec.doorL,
    z: Math.min(pr[1][0] - 0.1, wb - spec.wheelR * 1.18)
  });
  registerBodyMat(group, doors.left.material);
  registerBodyMat(group, doors.right.material);
  chassis.add(doors.left.pivot, doors.right.pivot);
  u.doors = doors;

  // --- dati di gioco ---
  u.vehicleType = type;
  u.collisionRadius = spec.collisionRadius;
  u.seat = spec.seat;
  u.engineAnchor = [0, lowY + bh + 0.05, bl / 2 * 0.55];
  u.hasDriver = false;
  u.driverMesh = null;
  u.vx = 0;
  u.vz = 0;
  u.health = 100;            // 100 = integra, 0 = distrutta (vedi damageVehicle)
  u.speedMult = 1;           // moltiplicatore velocita' massima, dipende dalla salute
  u.collisionCooldown = 0;
  u.isWrecked = false;
  u.breakEffects = null;
  u.currentSpeed = 0;

  scene.add(group);
  return group;
}

function buildSupercar(colorHex) {
  const group = buildVehicle(colorHex, 'supercar');
  group.userData.vehicleType = 'supercar';
  group.userData.isSupercar = true;
  group.userData.playerDrivable = true;
  group.userData.collisionRadius = 2.25;
  return group;
}

// ---------------------------------------------------------------------
// MOTO
// ---------------------------------------------------------------------
// Tipi: scooter | cruiser | supermoto (la piu' veloce)
// R raggio ruote, W/Wr larghezza gomma ant./post., wb = |z| degli assi ruota
// rake inclinazione forcella (rad), forkLen lunghezza forcella
// barUp/barBack: posizione manubrio rispetto alla piastra forcella
// seatY/seatZ/seatL: sella; tank, tail, peg, exhaust: componenti
// driveSpeed [min,max] per il traffico; accel/brake: m/s^2; lean: inclinazione in curva
// SEDUTA: seat.z = posizione del bacino sulla sella, seat.s = scala del pilota,
//         peg = appoggio dei piedi (x = distanza dal centro), riderLean = busto
const BIKE_SCALE = 1.3;
const BIKE_TYPES = {
  scooter: {
    R: 0.27, W: 0.13, Wr: 0.16, wb: 0.62, rake: 0.2, forkLen: 0.6,
    barUp: 0.2, barBack: -0.22, barW: 0.62, head: 'cowl',
    seatY: 0.76, seatZ: -0.3, seatL: 0.66,
    peg: {x: 0.11, y: 0.42, z: 0.1},
    exhaust: [{x: 0.17, y: 0.3, z: -0.5, len: 0.5}],
    seat: {x: 0, y: -0.1, z: -0.2, s: 0.9},
    collisionHalfWidth: 0.45, collisionHalfLength: 1.05,
    collisionRadius: 1.0, bodyRadius: 0.8, riderLean: 0.06,
    driveSpeed: [10, 13], accel: 9, brake: 24, lean: 4.5, turnRate: 3.0, beamPower: 16
  },
  naked: {
    R: 0.32, W: 0.14, Wr: 0.2, wb: 0.78, rake: 0.28, forkLen: 0.84,
    barUp: 0.18, barBack: -0.08, barW: 0.78, head: 'round', headS: 1,
    seatY: 0.84, seatZ: -0.24, seatL: 0.68,
    tank: {y: 0.92, z: 0.22, w: 0.32, h: 0.22, l: 0.52},
    tail: {y: 0.92, z: -0.75},
    peg: {x: 0.26, y: 0.48, z: -0.1},
    exhaust: [{x: 0.2, y: 0.42, z: -0.4, len: 0.72}],
    seat: {x: 0, y: -0.04, z: -0.24, s: 0.92},
    collisionHalfWidth: 0.52, collisionHalfLength: 1.2,
    collisionRadius: 1.1, bodyRadius: 0.88, riderLean: 0.08,
    driveSpeed: [12, 16], accel: 16, brake: 32, lean: 6, turnRate: 3, beamPower: 22
  },
  cruiser: {
    R: 0.33, W: 0.15, Wr: 0.27, wb: 0.98, rake: 0.62, forkLen: 0.95,
    barUp: 0.14, barBack: -0.2, barW: 0.86, head: 'round', headS: 1.3, fenderW: 0.2,
    seatY: 0.68, seatZ: -0.3, seatL: 0.78,
    tank: {y: 0.9, z: 0.28, w: 0.38, h: 0.28, l: 0.55},
    tail: {y: 0.6, z: -1.07},
    peg: {x: 0.28, y: 0.4, z: 0.08},
    exhaust: [{x: 0.22, y: 0.34, z: -0.45, len: 1.2}, {x: -0.22, y: 0.4, z: -0.45, len: 1.2}],
    seat: {x: 0, y: -0.27, z: -0.3, s: 0.95},
    collisionHalfWidth: 0.56, collisionHalfLength: 1.6, collisionCenterZ: -0.12,
    collisionRadius: 1.25, bodyRadius: 1.0, riderLean: 0,
    driveSpeed: [11, 14], accel: 12, brake: 28, lean: 4.5, turnRate: 2.6, beamPower: 24
  },
  supermoto: {
    R: 0.32, W: 0.14, Wr: 0.2, wb: 0.72, rake: 0.38, forkLen: 0.95,
    barUp: 0.1, barBack: -0.06, barW: 0.8, head: 'mask',
    fenderUp: 0.27, goldForks: true, handGuards: true,
    seatY: 0.92, seatZ: -0.32, seatL: 0.72,
    tank: {y: 1.06, z: 0.28, w: 0.28, h: 0.18, l: 0.5},
    tail: {y: 0.98, z: -0.72},
    peg: {x: 0.26, y: 0.62, z: -0.08},
    exhaust: [{x: 0.2, y: 0.78, z: -0.35, len: 0.55}],
    seat: {x: 0, y: -0.05, z: -0.32, s: 0.95},
    collisionHalfWidth: 0.55, collisionHalfLength: 1.15,
    collisionRadius: 1.1, bodyRadius: 0.9, riderLean: 0.18,
    // la piu' veloce di tutte (supercar nel traffico: 35-47)
    driveSpeed: [14, 18], accel: 30, brake: 40, lean: 8.5, turnRate: 3.6, beamPower: 24
  }
};

// Le ruote vanno nel chassis (cosi' si inclinano con la moto).
function addBikeWheels(group, spec) {
  const A = getVehicleAssets();
  const u = group.userData;
  u.wheels = [];
  u.wheelPivots = [];
  u.frontWheelPivots = [];
  u.wheelRadius = spec.R;
  [[spec.wb, spec.W], [-spec.wb, spec.Wr]].forEach(([z, w]) => {
    const wh = createVehicleWheel(A, spec.R, w, 1);
    wh.pivot.position.set(0, spec.R, z);
    u.chassis.add(wh.pivot);
    u.wheels.push(wh.spin);
    u.wheelPivots.push(wh.pivot);
    if (z > 0) u.frontWheelPivots.push(wh.pivot);
  });
  return u.frontWheelPivots[0];
}

// Forcella, manubrio, faro: tutto figlio del pivot sterzante.
// asta tonda tra due punti
function vRod(parent, mat, a, b, r) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const m = new THREE.Mesh(getVehicleAssets().cyl, mat);
  m.scale.set(r, d.length(), r);
  m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  parent.add(m);
  return m;
}

// tubo curvo (scarichi, manubrio)
function vPipe(parent, mat, points, r) {
  const geo = vGeo(['pipe', r, points.join()].join(), () => new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 24, r, 8, false));
  const m = new THREE.Mesh(geo, mat);
  parent.add(m);
  return m;
}

function addBikeFork(pivot, spec, m, u) {
  const A = m.A;
  const {R, W, rake, forkLen: L, wb} = spec;
  const topY = L * Math.cos(rake), topZ = -L * Math.sin(rake);
  const at = (x, t) => [x, topY * t, topZ * t];

  // forcella telescopica, piastre, perno
  [-1, 1].forEach(sd => {
    vRod(pivot, A.chrome, at(sd * 0.11, 0), at(sd * 0.11, 0.55), 0.024);
    vRod(pivot, m.forkMat, at(sd * 0.11, 0.48), at(sd * 0.11, 1.02), 0.038);
  });
  [0.72, 1].forEach(t => vRod(pivot, A.darkSteel, at(-0.15, t), at(0.15, t), 0.032));
  vRod(pivot, A.chrome, [-0.14, 0, 0], [0.14, 0, 0], 0.022);
  // disco freno e pinza
  const disc = new THREE.Mesh(vGeo('disc' + R, () => new THREE.TorusGeometry(R * 0.43, R * 0.07, 4, 28)), A.chrome);
  disc.rotation.y = Math.PI / 2;
  disc.scale.z = 0.15;
  disc.position.x = W / 2 + 0.012;
  pivot.add(disc);
  vShape(pivot, m.accentMat, 0.05, 0.14, 0.09, W / 2 + 0.03, R * 0.3, -R * 0.32);
  // parafango
  const fr = R + (spec.fenderUp || 0.035);
  const [a0, a1] = spec.fenderUp ? [62, 135] : [35, 155];
  vPanel(pivot, m.bodyMat, [...vArch(0, 0, fr + 0.035, a0, a1), ...vArch(0, 0, fr, a1, a0)],
    spec.fenderW || 0.13, 0.012);
  const ft = Math.min(1, fr / topY), fz = topZ * ft;
  [-1, 1].forEach(sd => vRod(pivot, A.darkSteel, at(sd * 0.11, ft),
    [sd * 0.045, Math.sqrt(Math.max(0, (fr + 0.015) ** 2 - fz * fz)), fz], 0.016));

  // manubrio con manopole, leve, specchietti e cruscotto
  const by = topY + spec.barUp, bz = topZ + spec.barBack, bw = spec.barW;
  [-1, 1].forEach(sd => vRod(pivot, A.chrome, [sd * 0.08, topY, topZ], [sd * 0.09, by, bz + 0.02], 0.022));
  vPipe(pivot, A.black, [[-bw / 2, by, bz], [-bw * 0.28, by, bz + 0.035], [0, by - 0.01, bz + 0.02],
    [bw * 0.28, by, bz + 0.035], [bw / 2, by, bz]], 0.018);
  vRod(pivot, A.chrome, [0, by - 0.02, bz + 0.07], [0, by + 0.03, bz + 0.05], 0.065);
  [-1, 1].forEach(sd => {
    const x = sd * bw / 2;
    vRod(pivot, A.rubber, [x - sd * 0.11, by, bz], [x, by, bz], 0.028);
    vRod(pivot, A.chrome, [x - sd * 0.15, by, bz + 0.05], [x - sd * 0.02, by - 0.015, bz + 0.085], 0.009);
    if (spec.mirrors !== false) {
      vRod(pivot, A.black, [x - sd * 0.13, by, bz], [x - sd * 0.06, by + 0.17, bz - 0.03], 0.009);
      vShape(pivot, A.black, 0.13, 0.075, 0.05, x - sd * 0.05, by + 0.19, bz - 0.04, 0.7, 0.9, 0.9);
    }
    if (spec.handGuards) vShape(pivot, m.accentMat, 0.14, 0.1, 0.06, x - sd * 0.04, by, bz + 0.11);
  });

  // faro
  if (spec.head === 'round') {
    const k = spec.headS || 1, y = topY - 0.04, z = topZ + 0.1;
    [-1, 1].forEach(sd => vRod(pivot, A.darkSteel, at(sd * 0.11, y / topY), [sd * 0.1 * k, y, z], 0.015));
    vShape(pivot, A.chrome, 0.27 * k, 0.27 * k, 0.2 * k, 0, y, z, 0.35, 0.95, 1);
    u.headlightBulbs.push(vRod(pivot, m.hlMat, [0, y, z + 0.08 * k], [0, y, z + 0.108 * k], 0.11 * k));
  } else if (spec.head === 'cowl') {
    vShape(pivot, m.bodyMat, 0.42, 0.28, 0.28, 0, topY + 0.04, topZ + 0.1, 0.6, 0.65, 0.75);
    u.headlightBulbs.push(vShape(pivot, m.hlMat, 0.2, 0.1, 0.05, 0, topY + 0.04, topZ + 0.23, 0.8, 0.8, 0.8));
  } else if (spec.head === 'mask') {
    vPanel(pivot, m.bodyMat, [[topZ + 0.07, topY - 0.16], [topZ + 0.17, topY - 0.11],
      [topZ + 0.15, topY + 0.12], [topZ + 0.05, topY + 0.23]], 0.27, 0.025);
    u.headlightBulbs.push(vShape(pivot, m.hlMat, 0.17, 0.11, 0.04, 0, topY, topZ + 0.175, 0.8, 0.8, 0.8));
  }

  return {gripY: R + by, gripZ: wb + bz, headY: R + topY, headZ: wb + topZ};
}

function buildMotorcycle(colorHex, type = 'scooter') {
  if (!BIKE_TYPES[type]) type = 'scooter';
  const spec = BIKE_TYPES[type];
  const A = getVehicleAssets();
  const {R, wb} = spec;
  const group = new THREE.Group();
  group.scale.setScalar(BIKE_SCALE);
  const chassis = new THREE.Group();
  group.add(chassis);
  const u = group.userData;
  u.chassis = chassis;
  u.ownedMaterials = [];
  u.bodyMats = [];

  const bodyMat = new THREE.MeshStandardMaterial({color: colorHex, metalness: 0.6, roughness: 0.28});
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex).multiplyScalar(0.3), metalness: 0.5, roughness: 0.4
  });
  registerBodyMat(group, bodyMat);
  registerBodyMat(group, accentMat);
  const hlMat = new THREE.MeshBasicMaterial({color: 0xaab0b6});
  const brakeMat = new THREE.MeshBasicMaterial({color: 0x6e0f0f});
  u.ownedMaterials.push(hlMat, brakeMat);
  u.brakeMat = brakeMat;
  u.headlightBulbs = [];

  let forkMat = A.chrome;
  if (spec.goldForks) {
    forkMat = new THREE.MeshStandardMaterial({color: 0xd9a81e, metalness: 0.9, roughness: 0.25});
    u.ownedMaterials.push(forkMat);
  }

  // --- ruote + forcella ---
  const frontPivot = addBikeWheels(group, spec);
  const rig = addBikeFork(frontPivot, spec, {A, bodyMat, accentMat, hlMat, forkMat}, u);

  // --- forcellone, catena e mono ---
  const {Wr} = spec, sy = spec.seatY, sz = spec.seatZ, p = spec.peg;
  [-1, 1].forEach(sd => vRod(chassis, A.darkSteel, [sd * (Wr / 2 + 0.045), R, -wb], [sd * 0.1, R + 0.1, -0.2], 0.034));
  const cx = -(Wr / 2 + 0.025);
  [-1, 1].forEach(k => vRod(chassis, A.black, [cx, R + k * 0.07, -wb], [cx, R + 0.1 + k * 0.05, -0.1], 0.011));
  vRod(chassis, A.darkSteel, [cx - 0.01, R, -wb], [cx + 0.01, R, -wb], 0.085);

  // --- scarichi: collettore curvo e silenziatore ---
  spec.exhaust.forEach(e => {
    const sd = Math.sign(e.x), start = e.z + e.len * 0.2;
    vPipe(chassis, A.chrome, type === 'scooter' ? [[0.06, 0.3, 0], [0.13, 0.27, -0.15], [e.x, e.y, start]] :
      [[sd * 0.08, R + 0.2, 0.2], [sd * 0.14, R * 0.75, 0.2], [e.x * 0.95, Math.min(e.y, R + 0.1), 0], [e.x, e.y, start]], 0.028);
    vShape(chassis, A.chrome, 0.12, 0.12, e.len * 0.65, e.x, e.y, start - e.len * 0.3, 0.9, 0.55, 1);
    vRod(chassis, A.black, [e.x, e.y, start - e.len * 0.6], [e.x, e.y, start - e.len * 0.67], 0.043);
  });

  const t = spec.tail;
  if (type !== 'scooter') {
    // --- telaio ---
    [[[rig.headY, rig.headZ], [R + 0.2, 0.25]], [[rig.headY - 0.05, rig.headZ - 0.02], [sy - 0.08, sz + 0.3]],
      [[R + 0.2, 0.25], [R + 0.08, -0.25]], [[sy - 0.08, sz + 0.3], [sy - 0.06, sz - 0.3]],
      [[R + 0.08, -0.25], [sy - 0.08, sz - 0.1]]]
      .forEach(([a, b]) => vRod(chassis, A.darkSteel, [0, ...a], [0, ...b], 0.032));
    const ra = (fr => fr)(R + 0.075), aa = 135 * Math.PI / 180;
    [-1, 1].forEach(sd => {
      vRod(chassis, A.darkSteel, [sd * (Wr / 2 + 0.045), R, -wb],
        [sd * Wr * 0.45, R + ra * Math.sin(aa), -wb + ra * Math.cos(aa)], 0.014);
      if (type !== 'cruiser') vRod(chassis, A.darkSteel, [sd * 0.07, R + 0.2, -0.22], [sd * 0.07, t.y - 0.03, t.z + 0.05], 0.022);
    });
    vRod(chassis, A.black, [0, t.y - 0.02, t.z - 0.18], [0, t.y - 0.16, t.z - 0.27], 0.018);

    // --- motore: carter, coperchi e cilindri alettati ---
    vRod(chassis, A.darkSteel, [-0.16, R + 0.08, -0.02], [0.16, R + 0.08, -0.02], 0.15);
    [-1, 1].forEach(sd => {
      vRod(chassis, A.chrome, [sd * 0.16, R + 0.08, -0.02], [sd * 0.19, R + 0.08, -0.02], 0.1);
      vRod(chassis, A.trim, [sd * 0.19, R + 0.08, -0.02], [sd * 0.2, R + 0.08, -0.02], 0.05);
    });
    const ew = {cruiser: 0.22, naked: 0.34, supermoto: 0.2}[type];
    (type === 'cruiser' ? [-0.5, 0.5] : [0.3]).forEach(tilt => {
      const cyl = new THREE.Group();
      cyl.position.set(0, R + 0.14, 0.02);
      cyl.rotation.x = tilt;
      chassis.add(cyl);
      vShape(cyl, A.darkSteel, ew * 0.75, 0.3, 0.14, 0, 0.14, 0);
      for (let k = 0; k < 6; k++) vb(cyl, type === 'cruiser' ? A.chrome : A.trim, ew, 0.012, 0.2, 0, 0.07 + k * 0.036, 0, false);
      vShape(cyl, A.chrome, ew * 0.8, 0.08, 0.16, 0, 0.31, 0);
    });

    // --- serbatoio, sella, codino ---
    const k = spec.tank, L = spec.seatL;
    vLoft(chassis, bodyMat, 'tank_' + type, [
      [k.z - k.l * 0.55, k.w * 0.22, k.y - k.h * 0.45, k.y + k.h * 0.1],
      [k.z - k.l * 0.2, k.w * 0.4, k.y - k.h * 0.5, k.y + k.h * 0.45],
      [k.z + k.l * 0.18, k.w * 0.56, k.y - k.h * 0.5, k.y + k.h * 0.62],
      [k.z + k.l * 0.5, k.w * 0.32, k.y - k.h * 0.3, k.y + k.h * 0.35]], 0.75);
    vRod(chassis, A.chrome, [0, k.y + k.h * 0.5, k.z + k.l * 0.12], [0, k.y + k.h * 0.66, k.z + k.l * 0.12], 0.04);
    if (type !== 'cruiser') vLoft(chassis, bodyMat, 'tail_' + type, [[t.z - 0.28, 0.04, t.y - 0.01, t.y + 0.05],
      [t.z - 0.05, 0.12, t.y - 0.07, t.y + 0.06], [t.z + 0.32, 0.12, t.y - 0.09, t.y + 0.02]]);

    // --- parafango posteriore, targa, fanalino ---
    const fat = !!spec.fenderW, rr = R + 0.06;
    vPanel(chassis, fat ? bodyMat : A.black, [...vArch(-wb, R, rr + 0.035, fat ? 25 : 65, fat ? 165 : 145),
      ...vArch(-wb, R, rr, fat ? 165 : 145, fat ? 25 : 65)], Wr + (fat ? 0.08 : 0.02), 0.012);
    vShape(chassis, brakeMat, 0.14, 0.055, 0.05, 0, t.y, t.z - 0.28, 0.8, 0.8, 0.8);
    vb(chassis, A.plate, 0.24, 0.14, 0.02, 0, t.y - 0.15, t.z - 0.27, false);
    [-1, 1].forEach(sd => {
      vShape(chassis, A.amber, 0.07, 0.04, 0.05, sd * 0.14, t.y - 0.05, t.z - 0.2, 0.7, 0.7, 1);
      // --- pedane ---
      vRod(chassis, A.darkSteel, [sd * 0.08, p.y - 0.06, p.z], [sd * p.x, p.y - 0.01, p.z], 0.018);
      vRod(chassis, A.rubber, [sd * (p.x - 0.05), p.y, p.z], [sd * (p.x + 0.07), p.y, p.z], 0.022);
    });
  }
  const L = spec.seatL;
  vLoft(chassis, A.interior, 'seat_' + type, [[sz - L / 2, 0.08, sy - 0.02, sy + 0.075],
    [sz - L * 0.2, type === 'scooter' ? 0.18 : 0.15, sy - 0.06, sy + 0.045],
    [sz + L * 0.2, 0.12, sy - 0.07, sy + 0.04], [sz + L / 2, 0.06, sy - 0.01, sy + 0.065]], 0.7);

  // --- dettagli per tipo ---
  if (type === 'scooter') {
    vPanel(chassis, accentMat, [[-0.2, p.y - 0.09], [0.3, p.y - 0.09], [0.36, p.y], [-0.2, p.y]], 0.38, 0.025);
    vPanel(chassis, bodyMat, [[0.24, 0.36], [0.34, 0.38], [0.46, 0.62], [0.4, 0.93], [0.31, 0.93], [0.36, 0.64]], 0.46, 0.04);
    vLoft(chassis, bodyMat, 'scooterRear', [[-0.92, 0.09, 0.56, 0.72], [-0.72, 0.22, 0.43, 0.79],
      [-0.42, 0.24, 0.35, 0.76], [-0.05, 0.15, 0.34, 0.75]]);
    vShape(chassis, A.darkSteel, 0.14, 0.2, 0.52, -0.15, 0.3, -0.42);
    vShape(chassis, accentMat, 0.4, 0.28, 0.38, 0, 0.9, -0.8, 0.75, 0.75, 0.6);
    vShape(chassis, bodyMat, 0.26, 0.24, 0.26, 0, 0.87, 0.43, 0.8, 0.8, 0.7); // copristerzo
    vRod(chassis, A.black, [0, 0.64, -0.86], [0, 0.5, -0.88], 0.02);
    vShape(chassis, brakeMat, 0.2, 0.06, 0.05, 0, 0.64, -0.92, 0.8, 0.8, 0.8);
    vb(chassis, A.plate, 0.24, 0.14, 0.02, 0, 0.5, -0.88, false);
  }
  if (type === 'cruiser') {
    [-1, 1].forEach(sd => {
      vRod(chassis, A.chrome, [sd * 0.09, 0.6, -0.8], [sd * 0.09, 1.14, -0.94], 0.018);
      vb(chassis, accentMat, 0.12, 0.03, 0.34, sd * p.x, p.y - 0.035, p.z, false);
    });
    vShape(chassis, A.interior, 0.24, 0.14, 0.08, 0, 1.08, -0.92);
  }
  if (type === 'naked') {
    vShape(chassis, A.black, 0.3, 0.24, 0.05, 0, R + 0.36, 0.3);
    [-1, 1].forEach(sd => {
      vPanel(chassis, accentMat, [[0.06, R + 0.46], [0.36, R + 0.54], [0.3, R + 0.66], [0.06, R + 0.62]], 0.06, 0.02, sd * 0.15);
      vPanel(chassis, bodyMat, [[-0.44, R + 0.49], [-0.1, R + 0.4], [-0.1, R + 0.5], [-0.44, R + 0.56]], 0.05, 0.015, sd * 0.11);
    });
  }
  if (type === 'supermoto') {
    [-1, 1].forEach(sd => {
      vPanel(chassis, bodyMat, [[-0.02, 0.98], [0.08, 0.86], [0.3, 0.9], [0.4, 1.08], [0.12, 1.14]], 0.07, 0.022, sd * 0.16);
      vPanel(chassis, A.plate, [[-0.62, 0.93], [-0.4, 0.88], [-0.3, 0.98], [-0.58, 1.0]], 0.02, 0.006, sd * 0.125);
    });
    vRod(chassis, A.darkSteel, [0.2, 0.78, -0.48], [0.06, 0.88, -0.5], 0.018);
    vRod(chassis, forkMat, [0, R + 0.6, -0.3], [0, R + 0.12, -0.42], 0.028);
    for (let k = 1; k < 6; k++) vRod(chassis, accentMat, [0, R + 0.6 - k * 0.08, -0.3 - k * 0.02],
      [0, R + 0.575 - k * 0.08, -0.306 - k * 0.02], 0.055);
  }

  // --- fari dinamici ---
  u.beamPower = spec.beamPower;
  addVehicleBeam(group, [0, rig.headY - 0.03, rig.headZ + 0.3], 0, [0, 0.4, 18]);

  // --- dati di gioco ---
  u.isBike = true;
  u.isSupermoto = type === 'supermoto';
  u.bikeSpec = spec;
  u.bikeRig = {
    gripX: spec.barW / 2 - 0.05, gripY: rig.gripY, gripZ: rig.gripZ,
    pegX: spec.peg.x, pegY: spec.peg.y, pegZ: spec.peg.z
  };
  u.vehicleType = type;
  u.collisionRadius = spec.collisionRadius * BIKE_SCALE;
  u.bodyRadius = spec.bodyRadius * BIKE_SCALE;
  u.seat = spec.seat;
  u.engineAnchor = [0, R + 0.5, 0.3];
  u.hasDriver = false;
  u.driverMesh = null;
  u.vx = 0;
  u.vz = 0;
  u.health = 100;
  u.speedMult = 1;
  u.collisionCooldown = 0;
  u.isWrecked = false;
  u.breakEffects = null;
  u.currentSpeed = 0;
  u.driveSpeedRange = spec.driveSpeed;
  u.accelRate = spec.accel;
  u.brakeRate = spec.brake;
  u.turnRate = spec.turnRate;
  u.rollScale = 2;              // beccheggio (impennata/affondo) piu' marcato
  u.leanScale = -spec.lean;     // inclinazione in curva (negativa = verso l'interno)

  scene.add(group);
  return group;
}

// Supermoto guidabile dal giocatore
function buildSupermoto(colorHex = 0xff6a00) {
  const g = buildMotorcycle(colorHex, 'supermoto');
  g.userData.playerDrivable = true;
  return g;
}

// pannello sagomato con spigoli arrotondati (profilo laterale [z, y])
function vPanel(parent, mat, profile, width, b, x = 0) {
  const geo = vGeo(['p', width, b, profile.join()].join(), () => {
    const shape = new THREE.Shape(profile.map(p => new THREE.Vector2(p[0], p[1])));
    const g = new THREE.ExtrudeGeometry(shape, {depth: width - 2 * b, bevelThickness: b,
      bevelSize: b, bevelOffset: -b, bevelSegments: 3});
    g.rotateY(-Math.PI / 2);
    g.translate(width / 2 - b, 0, 0);
    return g;
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.x = x;
  m.castShadow = true;
  parent.add(m);
  return m;
}

const vArch = (z, y, r, from, to) => Array.from({length: 13}, (_, i) => {
  const a = (from + (to - from) * i / 12) * Math.PI / 180;
  return [z + Math.cos(a) * r, y + Math.sin(a) * r];
});

// carena morbida: sezioni [z, mezzaLarghezza, yBasso, yAlto] raccordate con spline
function vLoft(parent, mat, key, secs, e = 0.6) {
  const geo = vGeo(key, () => {
    const zs = [], rings = [], last = secs.length - 1;
    for (let n = 0; n <= last * 4; n++) {
      const i = Math.min(last - 1, Math.floor(n / 4)), t = n / 4 - i;
      const [z, hw, lo, hi] = [0, 1, 2, 3].map(c => {
        const a = secs[Math.max(0, i - 1)][c], b = secs[i][c], d = secs[i + 1][c], f = secs[Math.min(last, i + 2)][c];
        return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - f) * t * t + (3 * b - a - 3 * d + f) * t * t * t);
      });
      const bend = v => Math.sign(v) * Math.pow(Math.abs(v), e);
      zs.push(z);
      rings.push(Array.from({length: 20}, (_, j) => {
        const a = j / 20 * Math.PI * 2;
        return [bend(Math.cos(a)) * hw, (lo + hi) / 2 + bend(Math.sin(a)) * (hi - lo) / 2];
      }));
    }
    return loftGeometry(zs, rings);
  });
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  parent.add(m);
  return m;
}

function buildQuad(colorHex = 0x2e7d32) {
  const A = getVehicleAssets();
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);
  const u = group.userData;
  u.chassis = chassis;
  u.ownedMaterials = [];
  u.bodyMats = [];

  const bodyMat = new THREE.MeshStandardMaterial({color: colorHex, metalness: 0.55, roughness: 0.28});
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex).multiplyScalar(0.38), metalness: 0.42, roughness: 0.42
  });
  const springMat = new THREE.MeshStandardMaterial({color: 0xe0b21c, metalness: 0.5, roughness: 0.35});
  const headlightMat = new THREE.MeshBasicMaterial({color: 0xaab0b6});
  const brakeMat = new THREE.MeshBasicMaterial({color: 0x6e0f0f});
  const screenMat = new THREE.MeshBasicMaterial({color: 0x39e6a0});
  registerBodyMat(group, bodyMat);
  registerBodyMat(group, accentMat);
  registerBodyMat(group, springMat);
  u.ownedMaterials.push(headlightMat, brakeMat, screenMat);
  u.brakeMat = brakeMat;
  u.headlightBulbs = [];

  const wheelRadius = 0.37;
  const wheelWidth = 0.32;
  const wheelX = 0.77;
  const frontZ = 0.91;
  const rearZ = -0.91;
  const spec = {
    wb: 0.91,
    seatY: 1.04,
    seat: {x: 0, y: 0.6, z: -0.28, s: 0.92},
    peg: {x: 0.4, y: 0.58, z: 0.02},
    riderLean: 0.26,
    collisionHalfWidth: 1.08,
    collisionHalfLength: 1.42,
    collisionRadius: 1.8,
    bodyRadius: 1.25,
    driveSpeed: [9, 12]
  };
  const grip = {x: 0.38, y: 1.45, z: 0.42};

  // ---- helper locali ---------------------------------------------------
  const box = (mat, w, h, d, x, y, z) => vb(chassis, mat, w, h, d, x, y, z, false);
  const solid = (mat, w, h, d, x, y, z) => vb(chassis, mat, w, h, d, x, y, z, true);
  const tube = (mat, a, b, t) => vTube(chassis, mat, a[0], a[1], a[2], b[0], b[1], b[2], t);
  // cilindro lungo l'asse 'x', 'y' o 'z'
  const cyl = (parent, mat, radius, length, x, y, z, axis = 'y') => {
    const m = new THREE.Mesh(A.cyl, mat);
    m.scale.set(radius, length, radius);
    if (axis === 'x') m.rotation.z = Math.PI / 2;
    if (axis === 'z') m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  // carena sagomata: profilo laterale [z, y] estruso in larghezza.
  // Le geometrie sono condivise tra tutti i quad (nessuno spreco di memoria).
  const cache = buildQuad.geometries || (buildQuad.geometries = {});
  const shell = (name, mat, profile, width, x = 0, y = 0, z = 0) => {
    const geometry = cache[name] || (cache[name] = makeCabinGeometry(profile, width));
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    chassis.add(m);
    return m;
  };

  // ---- ruote tassellate -------------------------------------------------
  const positions = [
    [-wheelX, frontZ], [wheelX, frontZ],
    [-wheelX, rearZ], [wheelX, rearZ]
  ];
  addVehicleWheels(group, positions, wheelRadius, wheelWidth);
  // Le ruote del quad devono seguire il telaio durante l'impennata.
  u.wheelPivots.forEach(pivot => chassis.add(pivot));
  u.wheels.forEach((spin, i) => {
    const side = Math.sign(positions[i][0]);
    const lugs = vGeo('quadLugs', () => {
      const parts = [];
      for (let k = 0; k < 14; k++) [-1, 1].forEach(h => {
        const a = (k + (h > 0 ? 0.5 : 0)) * Math.PI / 7, r = wheelRadius;
        parts.push([vBox(wheelWidth * 0.5, 0.05, 0.065), h * wheelWidth * 0.23,
          Math.cos(a) * r, Math.sin(a) * r, a, h * 0.45, 0]);
      });
      return mergeParts(parts);
    });
    spin.add(new THREE.Mesh(lugs, A.rubber));
    // mozzo colorato con dado centrale
    cyl(spin, bodyMat, wheelRadius * 0.27, 0.04, side * (wheelWidth / 2 + 0.035), 0, 0, 'x');
    cyl(spin, A.chrome, wheelRadius * 0.1, 0.05, side * (wheelWidth / 2 + 0.065), 0, 0, 'x');
  });

  // ---- telaio, sospensioni e parafanghi ---------------------------------
  [-1, 1].forEach(side => {
    tube(A.darkSteel, [side * 0.26, 0.4, 0.95], [side * 0.26, 0.4, -0.95], 0.07);
    tube(A.darkSteel, [side * 0.26, 0.4, 0.95], [side * 0.22, 0.82, 0.68], 0.06);
    tube(A.darkSteel, [side * 0.26, 0.4, -0.95], [side * 0.22, 0.86, -0.7], 0.06);
    tube(A.darkSteel, [side * 0.22, 0.82, 0.68], [side * 0.2, 0.96, -0.7], 0.055);

    [frontZ, rearZ].forEach(z => {
      const front = z > 0;
      // bracci a "A"
      tube(A.trim, [side * 0.24, 0.36, z + 0.2], [side * 0.62, 0.35, z], 0.05);
      tube(A.trim, [side * 0.24, 0.36, z - 0.2], [side * 0.62, 0.35, z], 0.05);
      // ammortizzatore con molla
      const lo = [side * 0.55, 0.39, z];
      const hi = [side * 0.28, 0.78, z + (front ? -0.1 : 0.1)];
      tube(A.chrome, lo, hi, 0.045);
      for (let k = 1; k <= 5; k++) {
        const t = 0.18 + k * 0.12;
        const ring = box(springMat, 0.12, 0.028, 0.12,
          lo[0] + (hi[0] - lo[0]) * t, lo[1] + (hi[1] - lo[1]) * t, lo[2] + (hi[2] - lo[2]) * t);
        ring.rotation.z = side * 0.6;
      }
      // parafango avvolgente con bordo in plastica
      const R = wheelRadius;
      vPanel(chassis, bodyMat, [...vArch(z, R, 0.55, 150, 28), ...vArch(z, R, 0.47, 28, 150)],
        0.44, 0.035, side * wheelX);
      vPanel(chassis, A.black, [...vArch(z, R, 0.53, 158, 22), ...vArch(z, R, 0.465, 22, 158)],
        0.07, 0.02, side * (wheelX + 0.22));
      tube(A.black, [side * 0.28, 0.76, z], [side * 0.56, 0.79, z], 0.07);
      box(A.black, 0.4, 0.2, 0.03, side * wheelX, 0.55, z - 0.46);
      // frecce (davanti) e catarifrangenti (dietro)
      box(front ? A.amber : brakeMat, 0.11, 0.05, 0.03,
        side * (wheelX + 0.14), 0.685, z + (front ? 0.44 : -0.45));
    });

    // pedane in gomma con griglia antiscivolo e paratacco laterale
    const deckY = spec.peg.y - 0.005;
    solid(A.black, 0.32, 0.04, 0.56, side * 0.42, deckY, 0.02);
    for (let k = -3; k <= 3; k++) {
      box(A.trim, 0.27, 0.012, 0.024, side * 0.42, deckY + 0.024, 0.02 + k * 0.07);
    }
    tube(A.chrome, [side * 0.6, deckY, 0.34], [side * 0.6, deckY, -0.3], 0.05);
    tube(A.chrome, [side * 0.6, deckY, 0.34], [side * 0.3, 0.42, 0.46], 0.045);
    tube(A.chrome, [side * 0.6, deckY, -0.3], [side * 0.3, 0.42, -0.44], 0.045);
    // fianchetti con presa d'aria
    shell('sidePanel', accentMat, [
      [-0.62, 0.74], [0.2, 0.66], [0.62, 0.78], [0.55, 0.96], [-0.62, 0.99]
    ], 0.06, side * 0.25);
    [0, 1, 2].forEach(k => {
      box(A.black, 0.015, 0.025, 0.2, side * 0.287, 0.76 + k * 0.055, 0.28);
    });
  });
  tube(A.darkSteel, [-0.26, 0.4, 0.95], [0.26, 0.4, 0.95], 0.07);
  tube(A.darkSteel, [-0.26, 0.4, -0.95], [0.26, 0.4, -0.95], 0.07);
  cyl(chassis, A.darkSteel, 0.05, 1.2, 0, wheelRadius, rearZ, 'x');      // assale
  box(A.trim, 0.5, 0.04, 1.2, 0, 0.35, 0.05);                            // paracoppa

  // ---- motore e scarico -------------------------------------------------
  solid(A.darkSteel, 0.4, 0.26, 0.46, 0, 0.52, 0.05);
  cyl(chassis, A.trim, 0.14, 0.24, 0, 0.72, 0.16);
  for (let k = 0; k < 4; k++) box(A.chrome, 0.36, 0.014, 0.3, 0, 0.65 + k * 0.05, 0.16);
  [-1, 1].forEach(side => cyl(chassis, A.chrome, 0.11, 0.04, side * 0.22, 0.52, -0.04, 'x'));
  tube(A.chrome, [0.12, 0.66, 0.3], [0.3, 0.55, 0.34], 0.065);
  tube(A.chrome, [0.3, 0.55, 0.34], [0.32, 0.55, -0.45], 0.065);
  tube(A.chrome, [0.32, 0.55, -0.45], [0.32, 0.68, -0.8], 0.065);
  cyl(chassis, A.chrome, 0.095, 0.48, 0.32, 0.69, -1.02, 'z');
  cyl(chassis, A.black, 0.105, 0.06, 0.32, 0.69, -1.25, 'z');
  cyl(chassis, A.darkSteel, 0.05, 0.03, 0.32, 0.69, -1.29, 'z');

  // ---- carrozzeria ------------------------------------------------------
  vLoft(chassis, bodyMat, 'quadNose', [[0.52, 0.22, 0.74, 1.04], [0.75, 0.34, 0.72, 1.08],
    [0.98, 0.38, 0.72, 1.02], [1.2, 0.29, 0.75, 0.94]]);
  vLoft(chassis, bodyMat, 'quadTank', [[0.02, 0.17, 0.84, 1.05], [0.2, 0.25, 0.8, 1.18],
    [0.38, 0.29, 0.76, 1.21], [0.62, 0.21, 0.76, 1.08]], 0.75);
  vLoft(chassis, bodyMat, 'quadTail', [[-1.18, 0.27, 0.86, 0.97], [-0.98, 0.36, 0.8, 1.03],
    [-0.7, 0.33, 0.74, 1.02], [-0.35, 0.2, 0.68, 0.98], [0.05, 0.19, 0.66, 0.96]]);
  vLoft(chassis, A.interior, 'quadSeat', [[-0.95, 0.12, 1.01, 1.12], [-0.72, 0.21, 0.98, 1.12],
    [-0.35, 0.18, 0.95, 1.09], [-0.05, 0.14, 0.95, 1.1], [0.18, 0.09, 1.02, 1.13]], 0.7);
  box(A.chrome, 0.12, 0.025, 0.1, 0, 1.2, 0.34);                         // tappo serbatoio
  // fari anteriori "cattivi" nella mascherina
  box(A.black, 0.52, 0.15, 0.04, 0, 0.84, 1.19);
  [-1, 1].forEach(side => {
    const lamp = vb(chassis, headlightMat, 0.19, 0.085, 0.04, side * 0.18, 0.855, 1.215, false);
    lamp.rotation.z = side * 0.18;
    u.headlightBulbs.push(lamp);
  });
  [0, 1, 2].forEach(k => box(A.chrome, 0.1, 0.014, 0.02, 0, 0.8 + k * 0.04, 1.215));

  // paraurti anteriore con verricello
  [-1, 1].forEach(side => {
    tube(A.black, [side * 0.26, 0.42, 0.95], [side * 0.34, 0.52, 1.37], 0.06);
    tube(A.black, [side * 0.34, 0.52, 1.37], [side * 0.34, 0.78, 1.36], 0.06);
    tube(A.black, [side * 0.34, 0.76, 1.36], [side * 0.58, 0.68, 1.34], 0.05);
  });
  tube(A.black, [-0.36, 0.78, 1.36], [0.36, 0.78, 1.36], 0.06);
  tube(A.black, [-0.36, 0.52, 1.37], [0.36, 0.52, 1.37], 0.06);
  cyl(chassis, A.chrome, 0.065, 0.28, 0, 0.62, 1.29, 'x');
  box(springMat, 0.06, 0.07, 0.04, 0, 0.55, 1.38);                       // gancio

  // portapacchi anteriore e posteriore
  const rack = (z0, z1, y, standY) => {
    [-0.34, -0.11, 0.11, 0.34].forEach(x => tube(A.darkSteel, [x, y, z0], [x, y, z1], 0.032));
    [z0, z1].forEach(z => tube(A.darkSteel, [-0.36, y, z], [0.36, y, z], 0.04));
    [-0.3, 0.3].forEach(x => [z0, z1].forEach(z => tube(A.darkSteel, [x, standY, z], [x, y, z], 0.03)));
  };
  rack(0.75, 1.15, 1.13, 0.96);
  rack(-1.32, -1.0, 1.11, 0.93);

  // fanale posteriore, targa e gancio traino
  box(A.black, 0.54, 0.12, 0.03, 0, 0.9, -1.19);
  [-0.18, 0.18].forEach(x => box(brakeMat, 0.14, 0.08, 0.035, x, 0.9, -1.205));
  box(A.plate, 0.26, 0.14, 0.02, -0.03, 0.72, -1.17);
  tube(A.black, [0, 0.45, -0.95], [0, 0.45, -1.3], 0.06);
  cyl(chassis, A.chrome, 0.045, 0.07, 0, 0.49, -1.3);

  // ---- manubrio ---------------------------------------------------------
  tube(A.darkSteel, [0, 1.0, 0.66], [0, 1.36, grip.z + 0.05], 0.085);
  [-1, 1].forEach(side => {
    tube(A.chrome, [side * 0.08, 1.33, grip.z + 0.05], [side * 0.14, grip.y, grip.z], 0.04);
    tube(A.black, [side * 0.14, grip.y, grip.z], [side * 0.47, grip.y, grip.z], 0.04);
    cyl(chassis, A.rubber, 0.036, 0.15, side * grip.x, grip.y, grip.z, 'x');
    cyl(chassis, A.chrome, 0.032, 0.025, side * 0.475, grip.y, grip.z, 'x');
    // leve, paramani e specchietti
    tube(A.chrome, [side * 0.29, grip.y, grip.z + 0.05], [side * 0.43, grip.y - 0.01, grip.z + 0.08], 0.018);
    const guard = box(bodyMat, 0.18, 0.11, 0.035, side * 0.4, grip.y, grip.z + 0.07);
    guard.rotation.y = side * 0.3;
    tube(A.black, [side * 0.26, grip.y, grip.z], [side * 0.33, grip.y + 0.19, grip.z + 0.04], 0.018);
    box(A.black, 0.13, 0.08, 0.03, side * 0.36, grip.y + 0.22, grip.z + 0.04);
    box(A.chrome, 0.11, 0.06, 0.008, side * 0.36, grip.y + 0.22, grip.z + 0.022);
  });
  tube(A.black, [-0.14, grip.y, grip.z], [0.14, grip.y, grip.z], 0.04);
  box(springMat, 0.18, 0.055, 0.06, 0, grip.y, grip.z);                  // imbottitura centrale
  const dash = box(A.black, 0.2, 0.1, 0.07, 0, 1.38, grip.z + 0.11);
  dash.rotation.x = 0.5;
  const screen = box(screenMat, 0.12, 0.045, 0.01, 0, 1.4, grip.z + 0.072);
  screen.rotation.x = 0.5;

  addVehicleBeam(group, [0, 0.86, 1.22], 0, [0, 0.3, 18]);

  u.isBike = true;
  u.isQuad = true;
  u.bikeSpec = spec;
  u.bikeRig = {
    gripX: grip.x, gripY: grip.y, gripZ: grip.z,
    pegX: spec.peg.x, pegY: spec.peg.y, pegZ: spec.peg.z
  };
  u.vehicleType = 'quad';
  u.seat = spec.seat;
  u.engineAnchor = [0, 0.85, 0.18];
  u.hasDriver = false;
  u.driverMesh = null;
  u.vx = 0;
  u.vz = 0;
  u.health = 100;
  u.speedMult = 1;
  u.collisionCooldown = 0;
  u.isWrecked = false;
  u.breakEffects = null;
  u.currentSpeed = 0;
  u.collisionRadius = spec.collisionRadius;
  u.bodyRadius = spec.bodyRadius;
  u.driveSpeedRange = spec.driveSpeed;
  u.accelRate = 12;
  u.brakeRate = 24;
  u.turnRate = 2.3;
  u.rollScale = 0.35;
  u.leanScale = 0;
  u.beamPower = 18;
  u.playerDrivable = true;

  // ---- ottimizzazione -----------------------------------------------------
  // tutti i pezzi fissi con lo stesso materiale diventano un'unica mesh:
  // tanti dettagli, ma pochissime draw call (e nessun calo di FPS)
  const bake = (parent, name) => {
    const byMaterial = new Map();
    parent.children.filter(c => c.geometry).forEach(c => {
      if (!byMaterial.has(c.material)) byMaterial.set(c.material, []);
      byMaterial.get(c.material).push(c);
    });
    let index = 0;
    byMaterial.forEach((meshes, material) => {
      const key = name + '_' + index++;
      let geometry = cache[key];
      if (!geometry) {
        const positions = [], normals = [];
        meshes.forEach(mesh => {
          mesh.updateMatrix();
          const part = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
          part.applyMatrix4(mesh.matrix);
          const p = part.attributes.position.array, n = part.attributes.normal.array;
          for (let i = 0; i < p.length; i++) {
            positions.push(p[i]);
            normals.push(n[i]);
          }
          part.dispose();
        });
        geometry = cache[key] = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      }
      const merged = new THREE.Mesh(geometry, material);
      merged.castShadow = meshes.some(m => m.castShadow);
      meshes.forEach(m => parent.remove(m));
      parent.add(merged);
    });
  };
  bake(chassis, 'chassis');
  u.wheels.forEach((spin, i) => bake(spin, positions[i][0] < 0 ? 'wheelL' : 'wheelR'));
  u.headlightBulbs = chassis.children.filter(m => m.material === headlightMat);

  scene.add(group);
  return group;
}

// ---------------------------------------------------------------------
// SEDUTA SULLA MOTO (player e civili)
// Bacino sulla sella, mani sulle manopole, piedi sulle pedane: ginocchia
// e gomiti vengono calcolati per ogni moto e per ogni corporatura.
// ---------------------------------------------------------------------
const RIDER_SOLE = 0.068;     // dal centro della scarpa alla suola
const _down = new THREE.Vector3(0, -1, 0);

// salva (una sola volta) la posa "a piedi" di una parte del corpo
function rememberRiderPart(rider, part) {
  const saved = rider.userData.savedPose || (rider.userData.savedPose = []);
  if (!part || saved.some(e => e.part === part)) return;
  saved.push({
    part, position: part.position.clone(), quaternion: part.quaternion.clone(),
    scale: part.scale.clone(), visible: part.visible
  });
}

// posto guida del camion
const TRUCK_SEAT = {x: 0.55, y: 0.86, z: -0.2, s: 1.05};

// al volante: gambe nascoste nella carrozzeria e braccia piegate in avanti
function fitCarDriver(vehicle, rider) {
  const u = vehicle.userData, seat = u.seat, limbs = rider.userData.limbs;
  const head = rider.userData.headTopY || 1.87;
  const hip = limbs && limbs.leftLeg ? limbs.leftLeg.position.y : 0.95;
  // il bacino va sul cuscino; la statura si riduce solo se la testa toccherebbe il tetto
  const hipY = u.cabinSeatY + 0.16, hipZ = seat.z - 0.06;
  const scale = Math.min(seat.s, (u.cabinRoofY - 0.05 - hipY) / (head - hip));
  rider.position.set(seat.x, hipY - hip * scale, hipZ);
  rider.scale.setScalar(scale);
  if (!limbs || !limbs.leftKnee) return;
  // gambe piegate: angoli di anca e ginocchio per portare i piedi sui pedali
  rider.userData.carLegs = ['left', 'right'].map(side => {
    const leg = limbs[side + 'Leg'], knee = limbs[side + 'Knee'];
    rememberRiderPart(rider, leg);
    rememberRiderPart(rider, knee);
    const thigh = -knee.position.y, shin = -knee.userData.shoe.position.y;
    const dy = ((u.cabinPedalY ?? u.cabinSeatY + 0.06) - hipY) / scale, dz = (u.cabinPedalZ - hipZ) / scale;
    const d = Math.min(Math.max(Math.hypot(dy, dz), Math.abs(thigh - shin) + 0.01), thigh + shin - 0.001);
    const lift = Math.acos((thigh * thigh + d * d - shin * shin) / (2 * thigh * d));
    const bend = Math.PI - Math.acos((thigh * thigh + shin * shin - d * d) / (2 * thigh * shin));
    leg.rotation.set(-(Math.atan2(dz, -dy) + lift), 0, 0);
    knee.rotation.set(bend, 0, 0);
    leg.visible = true;
    return leg;
  });
}

function poseCarDriver(rider) {
  const limbs = rider.userData.limbs;
  if (!limbs) return;
  [['left', -1], ['right', 1]].forEach(([side, sd]) => {
    const leg = limbs[side + 'Leg'], arm = limbs[side + 'Arm'], elbow = limbs[side + 'Elbow'];
    [leg, arm, elbow].forEach(part => rememberRiderPart(rider, part));
    if (leg) leg.visible = false;
    if (arm) arm.rotation.set(-0.5, 0, sd * 0.06);
    if (elbow) elbow.rotation.set(-1.0, 0, 0);
  });
  rider.userData.driving = true;
  if (rider.userData.weaponMesh) rider.userData.weaponMesh.visible = false;
}

// riporta il personaggio in piedi (quando scende, viene espulso o va in auto)
function resetRiderPose(rider) {
  Humans.settle(rider);
  if (rider && rider.userData.driving) {
    rider.userData.driving = false;
    if (rider.userData.weaponMesh) rider.userData.weaponMesh.visible = true;
  }
  const saved = rider && rider.userData.savedPose;
  if (!saved) return;
  saved.forEach(e => {
    e.part.position.copy(e.position);
    e.part.quaternion.copy(e.quaternion);
    e.part.scale.copy(e.scale);
    e.part.visible = e.visible;
  });
  rider.userData.savedPose = null;
}

// arto a due segmenti: orienta "upper" e "joint" in modo che l'estremita'
// arrivi su "target"; "pole" indica da che parte piegare ginocchio/gomito
function solveRiderLimb(upper, joint, l1, l2, target, pole) {
  const toTarget = target.clone().sub(upper.position);
  const dist = Math.max(Math.abs(l1 - l2) + 0.001, Math.min(l1 + l2 - 0.001, toTarget.length()));
  const dir = toTarget.normalize();
  const cosA = Math.max(-1, Math.min(1, (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist)));
  const side = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const upperDir = dir.clone().multiplyScalar(cosA)
    .add(side.multiplyScalar(Math.sqrt(1 - cosA * cosA)));
  const lowerDir = dir.clone().multiplyScalar(dist)
    .sub(upperDir.clone().multiplyScalar(l1)).normalize();
  upper.quaternion.setFromUnitVectors(_down, upperDir);
  lowerDir.applyQuaternion(upper.quaternion.clone().conjugate());
  joint.quaternion.setFromUnitVectors(_down, lowerDir);
}

function poseBikeRider(vehicle, rider) {
  const u = vehicle.userData, spec = u.bikeSpec, rig = u.bikeRig, seat = u.seat;
  const limbs = rider.userData.limbs;
  const k = seat.s / vehicle.scale.x;                 // scala del pilota nel chassis
  const hipLocal = limbs ? limbs.leftLeg.position.y : 0.72;
  const hipY = spec.seatY + 0.05 + 0.1 * k;           // bacino appoggiato sulla sella
  const hipZ = seat.z;

  // lunghezze di braccia (dipendono dalla corporatura)
  let upperArm = 0, foreArm = 0;
  if (limbs && limbs.leftElbow) {
    upperArm = -limbs.leftElbow.position.y;
    foreArm = -limbs.leftHand.position.y;
  }

  // inclinazione del busto: quella tipica della moto, aumentata o ridotta
  // quanto basta perche' le mani arrivino comode al manubrio
  let lean = spec.riderLean || 0;
  if (upperArm) {
    const shoulder = limbs.leftArm.position;
    const height = (shoulder.y - hipLocal) * k;
    let best = Infinity;
    for (let step = -12; step <= 24; step++) {
      const test = (spec.riderLean || 0) + step * 0.02;
      const dy = rig.gripY - (hipY + height * Math.cos(test));
      const dz = rig.gripZ - (hipZ + height * Math.sin(test));
      const dx = rig.gripX - Math.abs(shoulder.x) * k;
      const reach = Math.hypot(dx, dy, dz) / ((upperArm + foreArm) * k);
      const cost = Math.max(0, reach - 0.93) * 8 + Math.max(0, 0.75 - reach) * 3 +
        Math.abs(step * 0.02);
      if (cost < best) { best = cost; lean = test; }
    }
  }

  rider.position.set(seat.x, hipY - hipLocal * k * Math.cos(lean), hipZ - hipLocal * k * Math.sin(lean));
  rider.scale.setScalar(k);
  rider.rotation.set(lean, 0, 0);
  if (!limbs) return;

  // da coordinate della moto (chassis) a coordinate del pilota
  const toRider = (x, y, z) => {
    const dy = y - rider.position.y, dz = z - rider.position.z;
    return new THREE.Vector3(
      (x - rider.position.x) / k,
      (dy * Math.cos(lean) + dz * Math.sin(lean)) / k,
      (dz * Math.cos(lean) - dy * Math.sin(lean)) / k
    );
  };

  [[-1, 'left'], [1, 'right']].forEach(([sd, name]) => {
    const leg = limbs[name + 'Leg'], arm = limbs[name + 'Arm'];
    const knee = limbs[name + 'Knee'], elbow = limbs[name + 'Elbow'], hand = limbs[name + 'Hand'];
    [leg, arm, knee, elbow].forEach(part => rememberRiderPart(rider, part));
    leg.visible = true;
    arm.visible = true;

    const foot = toRider(sd * rig.pegX, rig.pegY + 0.015 + RIDER_SOLE * k, rig.pegZ - 0.04 * k);
    const grip = toRider(sd * rig.gripX, rig.gripY + 0.02, rig.gripZ);

    if (knee) {
      const shoe = knee.userData.shoe;
      const shoeY = -shoe.position.y;    // dal ginocchio al centro della scarpa
      rememberRiderPart(rider, shoe);
      const thigh = -knee.position.y;
      // se la pedana e' lontana la gamba si allunga leggermente
      const stretch = Math.max(1, Math.min(1.2,
        foot.distanceTo(leg.position) / ((thigh + shoeY) * 0.95)));
      leg.scale.setScalar(stretch);
      solveRiderLimb(leg, knee, thigh * stretch, shoeY * stretch,
        foot, new THREE.Vector3(sd * 0.25, 0.4, 1));
      // scarpa sempre piatta sulla pedana
      shoe.quaternion.copy(leg.quaternion).multiply(knee.quaternion).conjugate();
      shoe.quaternion.multiply(rider.quaternion.clone().conjugate());
    } else {
      leg.quaternion.setFromUnitVectors(_down, foot.sub(leg.position).normalize());
    }

    if (elbow) {
      const stretch = Math.max(1, Math.min(1.2,
        grip.distanceTo(arm.position) / ((upperArm + foreArm) * 0.97)));
      arm.scale.setScalar(stretch);
      solveRiderLimb(arm, elbow, upperArm * stretch, foreArm * stretch,
        grip, new THREE.Vector3(sd * 0.7, -0.7, -0.2));
    } else if (hand) {
      arm.quaternion.setFromUnitVectors(_down, grip.sub(arm.position).normalize());
    }
  });

  // la testa resta dritta, lo sguardo sulla strada
  const head = rider.userData.head;
  if (head) {
    const neckY = limbs.leftArm.position.y + 0.1;
    const tilt = -lean * 0.75;
    rememberRiderPart(rider, head);
    const dy = head.position.y - neckY, dz = head.position.z;
    head.position.y = neckY + dy * Math.cos(tilt) - dz * Math.sin(tilt);
    head.position.z = dy * Math.sin(tilt) + dz * Math.cos(tilt);
    head.rotation.x += tilt;
  }

  // l'arma in mano sparisce mentre si guida
  const weapon = rider.userData.weaponMesh;
  if (weapon) {
    rememberRiderPart(rider, weapon);
    weapon.visible = false;
  }
}

// busto corto (autisti civili): aggiunge il bacino, altrimenti in moto si vede un buco
function addRiderPelvis(rider) {
  if (rider.userData.hasPelvis) return;
  const body = rider.children.find(c => c.isMesh && c.geometry.type !== 'SphereGeometry');
  if (!body) return;
  body.geometry.computeBoundingBox();
  const bottom = body.position.y + body.geometry.boundingBox.min.y;
  if (bottom <= 0.74) return;
  const height = bottom - 0.66 + 0.06;
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.2, height, 12), body.material);
  pelvis.scale.z = 0.75;
  pelvis.position.y = 0.66 + height / 2;
  pelvis.castShadow = true;
  rider.add(pelvis);
  rider.userData.hasPelvis = true;
}

function mountBikeRider(vehicle, driver) {
  const u = vehicle.userData;

  if (u.driverMesh && u.driverMesh !== driver) {
    resetRiderPose(u.driverMesh);
    if (u.driverMesh.parent) u.driverMesh.parent.remove(u.driverMesh);
  }

  resetRiderPose(driver);
  addRiderPelvis(driver);
  poseBikeRider(vehicle, driver);
  (u.chassis || vehicle).add(driver);
  u.hasDriver = true;
  u.driverMesh = driver;
}

function mountPlayerInVehicle(vehicle) {
  if (vehicle.userData.isBike) {
    mountBikeRider(vehicle, player);
    return;
  }
  resetRiderPose(player);

  const seat = vehicle.userData.seat;
  if (seat && Number.isFinite(vehicle.userData.cabinSeatY)) {
    fitCarDriver(vehicle, player);
  } else if (seat) {
    const headTopY = player.userData.headTopY || 2.17;
    const bodyBottomY = player.userData.bodyBottomY || 0.4;
    const floorY = Number.isFinite(vehicle.userData.cabinFloorY)
      ? vehicle.userData.cabinFloorY
      : seat.y;
    const roofY = vehicle.userData.cabinRoofY;
    const cabinScale = Number.isFinite(roofY)
      ? (roofY - floorY - 0.1) / (headTopY - bodyBottomY)
      : seat.s;
    const occupantScale = Number.isFinite(cabinScale) ? Math.min(seat.s, cabinScale) : seat.s;
    player.position.set(seat.x, floorY + 0.02 - bodyBottomY * occupantScale, seat.z);
    player.scale.setScalar(occupantScale);
  } else if (vehicle.userData.isTruck) {
    player.position.set(TRUCK_SEAT.x, TRUCK_SEAT.y, TRUCK_SEAT.z);
    player.scale.setScalar(TRUCK_SEAT.s);
  } else {
    throw new Error(`Missing driver seat for vehicle type "${vehicle.userData.vehicleType || 'unknown'}"`);
  }
  player.rotation.set(0, 0, 0);
  poseCarDriver(player);
  if (seat && Number.isFinite(vehicle.userData.cabinSeatY)) fitCarDriver(vehicle, player);
  vehicle.add(player);
  vehicle.userData.hasDriver = true;
  vehicle.userData.driverMesh = player;
}

// ---------------------------------------------------------------------
// DANNI, FUMO, FUOCO, ESPLOSIONE
// ---------------------------------------------------------------------
// Usa damageVehicle(v, 12) al posto di "speedMult *= 0.9" nelle collisioni.
const _burntColor = new THREE.Color(0x1a1715);

function damageVehicle(vehicle, amount) {
  const u = vehicle && vehicle.userData;
  if (!u || u.isWrecked) return;
  if (u.health === undefined) u.health = 100;
  u.health = Math.max(0, u.health - amount);
  const f = u.health / 100;
  u.speedMult = 0.35 + 0.65 * f;

  (u.bodyMats || []).forEach(m => {
    m.color.copy(m.userData.baseColor).lerp(_burntColor, (1 - f) * 0.55);
  });

  const level = u.health < 15 ? 3 : u.health < 35 ? 2 : u.health < 60 ? 1 : 0;
  if (level) createVehicleBreakEffects(vehicle, level);
  if (u.health <= 0) breakVehicle(vehicle);
}

function setVehicleEffectLevel(vehicle, level) {
  const fx = vehicle.userData.breakEffects;
  if (!fx || level <= fx.userData.level) return;
  fx.userData.level = level;
  const dark = level >= 3;
  fx.userData.smoke.forEach(p => p.material.color.setHex(dark ? 0x222222 : 0x6a6a6a));
}

// level 1 = fumo leggero, 2 = fumo forte + scintille, 3 = fuoco
function createVehicleBreakEffects(vehicle, level = 3) {
  const u = vehicle.userData;
  if (u.breakEffects) {
    setVehicleEffectLevel(vehicle, level);
    return u.breakEffects;
  }
  const A = getVehicleAssets();
  const owned = u.ownedMaterials || (u.ownedMaterials = []);
  const fx = new THREE.Group();
  const a = u.engineAnchor || [0, 1.1, 1.2];
  fx.position.set(a[0], a[1], a[2]);
  const smoke = [], fire = [], sparks = [];

  for (let i = 0; i < 8; i++) {
    const mat = new THREE.MeshBasicMaterial({color: 0x6a6a6a, transparent: true, opacity: 0.4, depthWrite: false});
    owned.push(mat);
    const puff = new THREE.Mesh(A.sphere, mat);
    const life = 1.6 + (i % 3) * 0.35;
    puff.userData = {life, age: (i / 8) * life, dx: (Math.random() - 0.5) * 0.6};
    fx.add(puff);
    smoke.push(puff);
  }
  for (let i = 0; i < 4; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i % 2 ? 0xffcc33 : 0xff6a1a, transparent: true, opacity: 0.85,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    owned.push(mat);
    const f = new THREE.Mesh(A.sphere, mat);
    f.userData = {phase: i * 1.9, ox: (i - 1.5) * 0.28, oz: ((i % 2) - 0.5) * 0.5};
    f.visible = false;
    fx.add(f);
    fire.push(f);
  }
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Mesh(vBox(0.06, 0.06, 0.22), A.spark);
    s.position.set((Math.random() - 0.5) * 1.4, -0.2 + Math.random() * 0.4, 0.2 + Math.random() * 0.3);
    s.rotation.set(Math.random(), Math.random(), Math.random());
    s.userData.phase = i * 0.8;
    s.visible = false;
    fx.add(s);
    sparks.push(s);
  }
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xffd27a, transparent: true, opacity: 0.9,
    depthWrite: false, blending: THREE.AdditiveBlending
  });
  owned.push(flashMat);
  const flash = new THREE.Mesh(A.sphere, flashMat);
  flash.visible = false;
  fx.add(flash);

  fx.userData = {smoke, fire, sparks, flash, level: 0, flashAge: 0};
  u.breakEffects = fx;
  // sulle moto gli effetti stanno nel chassis (seguono l'inclinazione)
  (u.isBike && u.chassis ? u.chassis : vehicle).add(fx);
  setVehicleEffectLevel(vehicle, level);
  return fx;
}

function applyWreckLook(vehicle) {
  const u = vehicle.userData;
  (u.bodyMats || []).forEach(m => {
    m.color.setHex(0x1a1715);
    m.metalness = 0.25;
    m.roughness = 0.9;
  });
  if (u.isBike && !u.isQuad) {
    // la moto cade su un fianco
    if (u.chassis) {
      u.chassis.position.y = 0.12;
      u.chassis.rotation.x = 0;
      u.chassis.rotation.z = (Math.random() < 0.5 ? -1 : 1) * 1.4;
    }
  } else {
    if (u.chassis) {
      u.chassis.position.y = -0.05;
      u.chassis.rotation.z = (Math.random() - 0.5) * 0.12;
      u.chassis.rotation.x = (Math.random() - 0.5) * 0.06;
    }
    (u.wheelPivots || []).forEach(p => {
      p.scale.y = 0.8;
      p.position.y = (u.wheelRadius || 0.42) * 0.8;
    });
  }
  if (u.doors) {
    u.doors.left.target = u.doors.left.openAngle * 0.4;
    u.doors.right.target = u.doors.right.openAngle * 0.25;
  }
  setVehicleHeadlights(vehicle, false);
  setVehicleBrakeLights(vehicle, false);
}

function breakVehicle(vehicle) {
  if (!vehicle || vehicle.userData.isWrecked) return;
  const driver = vehicle.userData.driverMesh;
  if (driver) {
    if (driver === player && vehicle === car) unmountPlayerFromVehicle(vehicle);
    else ejectCivilianDriver(vehicle, driver);
  }
  vehicle.userData.isWrecked = true;
  vehicle.userData.wreckedAt = clock.elapsedTime;
  vehicle.userData.speedMult = 0;
  vehicle.userData.health = 0;
  vehicle.userData.hasDriver = false;
  vehicle.userData.driverMesh = null;
  applyWreckLook(vehicle);
  const fx = createVehicleBreakEffects(vehicle, 3);
  fx.userData.flash.visible = true;
  fx.userData.flashAge = 0;
  if (vehicle === car) {
    carSpeed = 0;
    carDriftVelocity.set(0, 0, 0);
    aiming = false;
    mouseHeld = false;
    mode = 'foot';
    placePlayerBesideVehicle(vehicle, 3.2);
    updatePlayerVisibility();
    document.getElementById('mode-badge').textContent = 'A PIEDI';
    showToast('AUTO DISTRUTTA: non e piu utilizzabile');
  }
}

function ejectCivilianDriver(vehicle, driver) {
  setVehicleBrakeLights(vehicle, false);
  const worldPosition = new THREE.Vector3();
  driver.getWorldPosition(worldPosition);
  const side = driver.position.x < 0 ? -1 : 1; // scende dal lato in cui era seduto
  if (driver.parent) driver.parent.remove(driver); // sulle moto e' figlio del chassis
  resetRiderPose(driver);                          // gambe, braccia e testa in posa normale
  worldPosition.x += Math.cos(vehicle.rotation.y) * 2.4 * side;
  worldPosition.z -= Math.sin(vehicle.rotation.y) * 2.4 * side;
  worldPosition.y = 0;
  driver.position.copy(worldPosition);
  driver.rotation.y = vehicle.rotation.y;
  driver.scale.set(1, 1, 1);                       // ripristina scala (seduto/camion)
  driver.rotation.x = 0;                           // ripristina postura (moto)
  const limbs = driver.userData.limbs;
  if (limbs) {                                      // ripristina gambe e braccia
    ['leftLeg', 'rightLeg', 'leftArm', 'rightArm'].forEach(k => {
      if (limbs[k]) { limbs[k].visible = true; limbs[k].rotation.x = 0; }
    });
  }
  driver.userData.seated = false;
  scene.add(driver);
  if (driver !== player) {
    pedestrians.push({
      mesh: driver,
      dir: vehicle.rotation.y,
      speed: 1.2 + Math.random() * 0.5,
      timer: 0,
      alive: true
    });
  }
}

function unmountPlayerFromVehicle(vehicle) {
  if (!vehicle) return;
  if (vehicle.userData.driverMesh !== player) return;
  setVehicleBrakeLights(vehicle, false);
  if (player.parent) player.parent.remove(player);
  resetRiderPose(player);
  player.scale.set(1, 1, 1);
  player.rotation.set(0, vehicle.rotation.y, 0);
  const limbs = player.userData.limbs;
  if (limbs) {
    ['leftLeg', 'rightLeg', 'leftArm', 'rightArm'].forEach(key => {
      if (limbs[key]) limbs[key].visible = true;
    });
  }
  vehicle.userData.hasDriver = false;
  vehicle.userData.driverMesh = null;
  scene.add(player);
}

function disposeVehicle(vehicle) {
  Damage.restore(vehicle);
  (vehicle.userData.ownedMaterials || []).forEach(m => m.dispose());
  vehicle.userData.ownedMaterials = [];
}

function removeDestroyedVehicles() {
  const now = clock.elapsedTime;
  const wreckLifetime = 25;

  for (let i = worldVehicles.length - 1; i >= 0; i--) {
    const vehicle = worldVehicles[i];
    if (!vehicle.userData.isWrecked || now - vehicle.userData.wreckedAt < wreckLifetime) continue;
    scene.remove(vehicle);
    disposeVehicle(vehicle);
    worldVehicles.splice(i, 1);
  }

  for (let i = policeCars.length - 1; i >= 0; i--) {
    const unit = policeCars[i];
    const vehicle = unit.mesh;
    if (!vehicle.userData.isWrecked || now - vehicle.userData.wreckedAt < wreckLifetime) continue;
    removePoliceUnit(unit);
    disposeVehicle(vehicle);
    policeCars.splice(i, 1);
  }
}

function updateVehicleDamageEffects(dt) {
  Damage.update(dt);
  const t = clock.elapsedTime;
  const updateEffects = vehicle => {
    const u = vehicle.userData;
    if (!u.isWrecked && u.health < 15) damageVehicle(vehicle, dt * 5); // il motore in fiamme finisce per esplodere
    const fx = u.breakEffects;
    if (!fx) return;
    const d = fx.userData;
    const lvl = d.level;

    const smokeCount = lvl >= 2 ? 8 : 4;
    d.smoke.forEach((puff, i) => {
      puff.visible = i < smokeCount;
      if (!puff.visible) return;
      const p = puff.userData;
      p.age += dt;
      if (p.age >= p.life) { p.age = 0; p.dx = (Math.random() - 0.5) * 0.6; }
      const k = p.age / p.life;
      puff.position.set(p.dx * k * 1.5 + Math.sin(t * 1.3 + i) * 0.1 + k * 0.3, k * 2.6, 0);
      puff.scale.setScalar(0.3 + k * 0.9);
      puff.material.opacity = (1 - k) * (lvl >= 3 ? 0.55 : 0.38);
    });

    d.fire.forEach((f, i) => {
      f.visible = lvl >= 3;
      if (!f.visible) return;
      const p = f.userData;
      const flick = 0.3 + 0.12 * Math.sin(t * 14 + p.phase) + 0.05 * Math.sin(t * 31 + p.phase * 2);
      f.scale.set(flick, flick * 1.5, flick);
      f.position.set(p.ox, 0.1 + Math.abs(Math.sin(t * 9 + p.phase)) * 0.25, p.oz);
    });

    d.sparks.forEach((spark, i) => {
      spark.visible = lvl >= 2 && Math.sin(t * 8 + spark.userData.phase) > 0.25;
      if (!spark.visible) return;
      spark.rotation.x += dt * (4 + i);
      spark.rotation.z += dt * 3;
    });

    if (d.flash.visible) {
      d.flashAge += dt;
      const k = d.flashAge / 0.55;
      if (k >= 1) d.flash.visible = false;
      else {
        d.flash.scale.setScalar(1 + k * 3.5);
        d.flash.material.opacity = (1 - k) * 0.9;
      }
    }
  };
  worldVehicles.forEach(updateEffects);
  policeCars.forEach(unit => updateEffects(unit.mesh));
}

// ---------------------------------------------------------------------
// CAMION CHIUSO (motrice + rimorchio)
// ---------------------------------------------------------------------
// abitacolo del camion: rivestimenti, plancia, volante, sedili e cuccetta
function addTruckInterior(chassis, A) {
  const cache = A.interiors || (A.interiors = {});
  if (!cache.truck) {
    const leather = new THREE.MeshStandardMaterial({color: 0x9a6844, roughness: 0.55});
    const carpet = new THREE.MeshStandardMaterial({color: 0x17181c, roughness: 1});
    const fabric = new THREE.MeshStandardMaterial({color: 0x3d4a63, roughness: 0.95});
    const screen = new THREE.MeshStandardMaterial({color: 0x07090c, roughness: 0.25});
    const needle = new THREE.MeshBasicMaterial({color: 0xff5533});
    const room = new THREE.Group();
    const box = (m, w, h, d, x, y, z) => vb(room, m, w, h, d, x, y, z, false);
    const soft = (m, w, h, d, x, y, z, rx = 0) => {
      vShape(room, m, w, h, d, x, y, z, 0.94, 0.94, 0.3);
      room.children[room.children.length - 1].rotation.x = rx;
    };
    // pavimento, fiancate e parete di fondo
    box(carpet, 2.34, 0.03, 2.15, 0, 1.36, -0.18);
    [-1, 1].forEach(s => box(A.interior, 0.06, 0.7, 2.15, s * 1.17, 1.71, -0.18));
    box(A.interior, 2.34, 0.7, 0.05, 0, 1.71, -1.23);
    box(A.interior, 2.34, 0.62, 0.05, 0, 1.67, 0.88);
    // plancia, quadro strumenti, schermo e bocchette
    soft(A.interior, 2.3, 0.22, 0.36, 0, 2.02, 0.72);
    soft(leather, 2.24, 0.04, 0.3, 0, 2.14, 0.73);
    soft(A.interior, 0.55, 0.13, 0.2, 0.55, 2.19, 0.66);
    [0.45, 0.65].forEach(x => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.009, 6, 18), A.chrome);
      ring.position.set(x, 2.19, 0.553);
      room.add(ring);
      box(needle, 0.008, 0.05, 0.006, x, 2.21, 0.55);
    });
    box(A.interior, 0.42, 0.24, 0.06, 0, 2.17, 0.58);
    box(screen, 0.36, 0.19, 0.01, 0, 2.17, 0.545);
    [-1, -0.3, 0.3, 1].forEach(x => box(A.chrome, 0.16, 0.035, 0.012, x, 2.04, 0.535));
    // tunnel, leva del cambio lunga e pedali
    soft(A.interior, 0.34, 0.28, 0.9, 0, 1.5, 0.3);
    vRod(room, A.chrome, [0.04, 1.62, 0.25], [0.12, 2.0, 0.12], 0.018);
    soft(leather, 0.09, 0.09, 0.09, 0.12, 2.03, 0.11);
    [0.37, 0.55, 0.73].forEach(x => box(A.chrome, 0.1, 0.14, 0.025, x, 1.47, 0.72));
    // due sedili ammortizzati con fianchetti, poggiatesta e braccioli
    [0.55, -0.55].forEach(x => {
      box(A.black, 0.34, 0.22, 0.34, x, 1.48, -0.22);
      soft(leather, 0.54, 0.13, 0.52, x, 1.65, -0.2);
      soft(leather, 0.48, 0.74, 0.15, x, 2.04, -0.5, -0.1);
      [-0.26, 0.26].forEach(o => soft(A.interior, 0.09, 0.62, 0.19, x + o, 2, -0.47, -0.1));
      soft(leather, 0.26, 0.17, 0.11, x, 2.48, -0.57);
      soft(A.interior, 0.07, 0.06, 0.34, x - Math.sign(x) * 0.31, 1.92, -0.3);
    });
    // cuccetta con materasso e cuscino, mensola sopra il parabrezza
    box(A.interior, 2.3, 0.3, 0.52, 0, 1.55, -0.96);
    soft(fabric, 2.24, 0.13, 0.5, 0, 1.76, -0.96);
    soft(leather, 0.42, 0.1, 0.34, -0.85, 1.87, -0.96);
    box(A.interior, 2.3, 0.14, 0.3, 0, 2.86, -1.1);
    // volante grande e inclinato (ruota insieme allo sterzo)
    const column = new THREE.Group(), wheel = new THREE.Group();
    column.name = 'column';
    column.position.set(0.55, 2.14, 0.4);
    column.rotation.x = 0.55;
    wheel.name = 'wheel';
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.028, 8, 28), A.black));
    [0, Math.PI, -Math.PI / 2].forEach(a => {
      vb(wheel, A.chrome, 0.21, 0.032, 0.025, Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0, false).rotation.z = a;
    });
    soft(leather, 0.11, 0.11, 0.06, 0.55, 2.14, 0.4);
    column.add(wheel);
    room.add(column);
    vRod(room, A.black, [0.55, 2.13, 0.42], [0.55, 1.95, 0.66], 0.03);
    cache.truck = room;
  }
  const interior = cache.truck.clone();
  chassis.add(interior);
  return interior;
}

function buildClosedTruck(colorHex) {
  const A = getVehicleAssets();
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);
  const u = group.userData;
  u.chassis = chassis;
  u.ownedMaterials = [];
  u.bodyMats = [];

  const base = new THREE.Color(colorHex);
  const bodyMat = new THREE.MeshStandardMaterial({color: base, metalness: 0.45, roughness: 0.32});
  const bodyDarkMat = new THREE.MeshStandardMaterial({color: base.clone().multiplyScalar(0.72), metalness: 0.5, roughness: 0.38});
  registerBodyMat(group, bodyMat);
  registerBodyMat(group, bodyDarkMat);
  const hlMat = new THREE.MeshBasicMaterial({color: 0xaab0b6});
  const brakeMat = new THREE.MeshBasicMaterial({color: 0x6e0f0f});
  u.ownedMaterials.push(hlMat, brakeMat);
  u.brakeMat = brakeMat;
  u.headlightBulbs = [];

  const tractor = new THREE.Group();
  const trailer = new THREE.Group();
  chassis.add(tractor, trailer);
  const {trim, chrome, black, darkSteel, glassClear, amber, plate} = A;

  // --- telaio e cabina bassa con passaruota ---
  vb(tractor, darkSteel, 1.5, 0.4, 3.3, 0, 0.82, -0.3);
  vPanel(tractor, bodyMat, [[-1.38, 1], [0.21, 1], ...vArch(0.72, 0.55, 0.68, 138.6, 41.4),
    [1.23, 1], [1.56, 1], [1.58, 1.55], [1.47, 1.98], [1.12, 2.06], [0.9, 2.06],
    [0.9, 1.34], [-1.25, 1.34], [-1.25, 2.06], [-1.38, 2.06]], 2.5, 0.09);   // vano abitacolo
  u.interior = addTruckInterior(chassis, A);
  u.steeringWheel = u.interior.getObjectByName('wheel');
  // --- tetto, deflettore e fiancate posteriori ---
  vPanel(tractor, bodyMat, [[-1.4, 2.9], [0.98, 2.9], [0.93, 3.14], [0.7, 3.38],
    [0.3, 3.46], [-1.22, 3.46], [-1.4, 3.3]], 2.56, 0.16);
  vPanel(tractor, bodyMat, [[-1.36, 3.4], [0.45, 3.42], [0.1, 3.6], [-0.8, 3.95], [-1.3, 4]], 2.4, 0.12);
  [-1, 1].forEach(s => {
    vPanel(tractor, bodyMat, [[-1.38, 2], [-0.8, 2], [-0.8, 2.95], [-1.38, 2.95]], 0.18, 0.06, s * 1.17);
    vTube(tractor, bodyMat, s * 1.19, 2.02, 1.04, s * 1.19, 2.95, 0.9, 0.14);
    vPanel(tractor, black, [...vArch(0.72, 0.55, 0.78, 160, 20), ...vArch(0.72, 0.55, 0.66, 20, 160)],
      0.32, 0.04, s * 1.27);
    vTube(tractor, black, s * 0.15, 2.07, 1.05, s * 0.65, 2.5, 0.98, 0.03);
  });
  vShape(tractor, trim, 2.4, 0.1, 0.4, 0, 2.99, 1.05, 0.9, 0.7, 0.3);
  [-0.7, 0, 0.7].forEach(x => vb(tractor, amber, 0.2, 0.08, 0.08, x, 3.3, 0.91, false));

  // --- vetri ---
  const glassPane = (w, h, x, y, z, ry, rx = 0) => {
    const m = new THREE.Mesh(vPlane(w, h), glassClear);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.rotation.x = rx;
    tractor.add(m);
  };
  glassPane(1.9, 0.86, 0, 2.48, 0.94, 0, -0.08);
  glassPane(1.25, 0.9, -1.255, 2.45, -0.18, Math.PI / 2);
  glassPane(1.25, 0.9, 1.255, 2.45, -0.18, -Math.PI / 2);
  glassPane(1.65, 0.72, 0, 2.45, -1.34, Math.PI);
  vb(tractor, trim, 1.95, 0.09, 0.14, 0, 2.94, 0.92);
  vb(tractor, trim, 0.1, 1.05, 0.12, -1.25, 2.43, 0.72);
  vb(tractor, trim, 0.1, 1.05, 0.12, 1.25, 2.43, 0.72);

  // --- griglia ---
  vb(tractor, chrome, 1.8, 0.78, 0.12, 0, 1.72, 1.55);
  vb(tractor, black, 1.5, 0.56, 0.08, 0, 1.72, 1.62);
  for (let i = -4; i <= 4; i++) vb(tractor, chrome, 0.045, 0.48, 0.04, i * 0.17, 1.72, 1.66, false);
  vb(tractor, chrome, 0.38, 0.16, 0.05, 0, 1.72, 1.70, false);

  // --- paraurti, fari ---
  vb(tractor, trim, 2.6, 0.3, 0.5, 0, 0.92, 1.55);
  vb(tractor, chrome, 2.25, 0.1, 0.3, 0, 1.04, 1.68);
  [[-0.78, 1.72, 1.64, 0.52, 0.3], [0.78, 1.72, 1.64, 0.52, 0.3], [-0.94, 1.18, 1.62, 0.24, 0.17], [0.94, 1.18, 1.62, 0.24, 0.17]]
    .forEach(([x, y, z, w, h]) => u.headlightBulbs.push(vb(tractor, hlMat, w, h, 0.1, x, y, z, false)));
  vb(tractor, plate, 0.55, 0.14, 0.02, 0, 0.92, 1.82, false);

  // --- specchi, pedane, serbatoi, fumaioli ---
  [-1, 1].forEach(s => {
    vRod(tractor, trim, [s * 1.2, 2.75, 0.96], [s * 1.57, 2.72, 0.68], 0.035);
    vb(tractor, black, 0.2, 0.38, 0.14, s * 1.57, 2.6, 0.68);
    vb(tractor, trim, 0.3, 0.18, 1.55, s * 1.3, 0.98, -0.3);
    const tank = new THREE.Mesh(A.cyl, chrome);
    tank.scale.set(0.28, 1.1, 0.28);
    tank.rotation.x = Math.PI / 2;
    tank.position.set(s * 1.05, 0.9, -0.75);
    tank.castShadow = true;
    tractor.add(tank);
    const stack = new THREE.Mesh(A.cyl, chrome);
    stack.scale.set(0.07, 2.4, 0.07);
    stack.position.set(s * 1.05, 2.2, -1.55);
    tractor.add(stack);
  });

  // --- selletta ---
  vb(chassis, darkSteel, 1.35, 0.38, 1.35, 0, 1.05, -1.55);
  const fifth = new THREE.Mesh(A.cyl, chrome);
  fifth.scale.set(0.55, 0.12, 0.55);
  fifth.position.set(0, 1.2, -1.7);
  chassis.add(fifth);

  // --- rimorchio ---
  vb(trailer, darkSteel, 2.45, 0.28, 6.8, 0, 0.86, -5.05);
  vPanel(trailer, bodyMat, [[-8.35, 0.85], [-1.85, 0.85], [-1.65, 1.1], [-1.65, 2.95],
    [-1.8, 3.18], [-2.1, 3.3], [-8.35, 3.3]], 2.72, 0.09);
  // minigonne aerodinamiche e assali
  [-1, 1].forEach(s => vPanel(trailer, bodyDarkMat,
    [[-3.75, 0.45], [-2.95, 0.45], [-2.3, 0.82], [-3.75, 0.82]], 0.08, 0.025, s * 1.3));
  [-4.45, -5.75, -7.0].forEach(z => vb(trailer, darkSteel, 2.5, 0.14, 0.14, 0, 0.55, z, false));
  [-1, 1].forEach(s => {
    [-4.45, -5.75, -7.0].forEach(z => vArc(trailer, black, 0.64, 0.04, 2.3, 0.45, s * 1.37, 0.55, z));
    vb(trailer, darkSteel, 0.14, 0.75, 0.14, s * 0.95, 0.42, -2.6);          // piedini d'appoggio
    vb(trailer, chrome, 0.06, 0.09, 1.6, s * 1.34, 0.62, -3.25, false);      // barra paraincastro
  });
  vb(trailer, bodyDarkMat, 2.76, 0.32, 6.78, 0, 0.95, -5.0);
  vb(trailer, trim, 2.76, 0.12, 6.3, 0, 3.32, -5.2);
  [-1, 1].forEach(s => {
    vb(trailer, chrome, 0.06, 0.14, 6.45, s * 1.37, 2.72, -5.0, false);
    for (let i = 0; i < 6; i++) vb(trailer, trim, 0.045, 2.05, 0.035, s * 1.385, 2.0, -2.35 - i * 1.05, false);
    for (let i = 0; i < 5; i++) vb(trailer, amber, 0.04, 0.08, 0.16, s * 1.41, 1.0, -3.0 - i * 1.2, false); // luci di ingombro
    vb(trailer, black, 0.7, 0.45, 0.03, s * 1.1, 0.45, -7.7, false); // paraspruzzi
  });

  // --- retro ---
  vb(trailer, bodyDarkMat, 2.62, 2.35, 0.1, 0, 2.05, -8.38);
  vb(trailer, bodyMat, 1.27, 2.15, 0.08, -0.66, 2.05, -8.45);
  vb(trailer, bodyMat, 1.27, 2.15, 0.08, 0.66, 2.05, -8.45);
  vb(trailer, trim, 0.05, 2.05, 0.1, 0, 2.05, -8.5);
  vb(trailer, chrome, 0.08, 0.42, 0.08, -0.1, 2.0, -8.55, false);
  vb(trailer, chrome, 0.08, 0.42, 0.08, 0.1, 2.0, -8.55, false);
  vb(trailer, trim, 2.72, 0.25, 0.35, 0, 0.72, -8.55);
  vb(trailer, chrome, 2.35, 0.1, 0.25, 0, 0.82, -8.72);
  vb(trailer, plate, 0.55, 0.14, 0.02, 0, 0.72, -8.74, false);
  vb(trailer, plate, 2.3, 0.08, 0.03, 0, 1.15, -8.6, false); // strisce catarifrangenti
  vb(trailer, brakeMat, 0.25, 0.42, 0.08, -1.1, 1.45, -8.58, false);
  vb(trailer, brakeMat, 0.25, 0.42, 0.08, 1.1, 1.45, -8.58, false);

  // --- ruote (le prime due sono le anteriori sterzanti) ---
  addVehicleWheels(group, [
    [-1.35, 0.72], [1.35, 0.72],
    [-1.37, -4.45], [1.37, -4.45],
    [-1.37, -5.75], [1.37, -5.75],
    [-1.37, -7.0], [1.37, -7.0]
  ], 0.55, 0.46);

  // --- fari dinamici ---
  u.beamPower = 35;
  addVehicleBeam(group, [0, 1.72, 1.66], 0, [0, 1.0, 18]);

  // --- portiere ---
  const doors = createDoors(2.8, 2.4, 3.0, bodyDarkMat.color.getHex(), {x: 1.25, y: 1.62, z: 0.2, h: 0.8, l: 1.05, t: 0.05});
  registerBodyMat(group, doors.left.material);
  registerBodyMat(group, doors.right.material);
  chassis.add(doors.left.pivot, doors.right.pivot);
  u.doors = doors;

  // --- dati di gioco ---
  u.hasDriver = false;
  u.driverMesh = null;
  u.vx = 0;
  u.vz = 0;
  u.health = 100;
  u.speedMult = 1;
  u.collisionCooldown = 0;
  u.isWrecked = false;
  u.breakEffects = null;
  u.currentSpeed = 0;
  u.rollScale = 0.35;
  u.engineAnchor = [0, 2.1, 1.2];
  u.isClosedTruck = true;
  u.isTruck = true;
  u.playerDrivable = true;
  u.vehicleType = 'closedTruck';
  u.collisionRadius = 2.8;
  u.seat = TRUCK_SEAT;
  u.cabinFloorY = 1.36;
  u.cabinSeatY = 1.7;
  u.cabinRoofY = 2.9;
  u.cabinPedalY = 1.45;
  u.cabinPedalZ = 0.65;

  scene.add(group);
  return group;
}

function buildCar() {
  car = buildVehicle(0xdd2b2b);
  car.userData.isPlayerOwned = true;
  const spawn = findSafeVehiclePosition(car, attempt => {
    const angle = attempt * 0.7;
    const distance = attempt === 0 ? 0 : 4 + Math.floor(attempt / 8) * 2;
    return {x: CAR_SPAWN.x + Math.cos(angle) * distance, z: CAR_SPAWN.z + Math.sin(angle) * distance, rot: 0};
  }, 80);
  if (spawn) car.position.set(spawn.x, 0, spawn.z);
  car.position.y = 0;
  worldVehicles.push(car);
}

// ---------------------------------------------------------------------
// >>> QUI lascia le TUE buildPlayer / createPlayerWeaponMesh /
// >>> updatePlayerWeaponMesh, invariate.
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// AUTO E MOTO CIVILI RUBABILI
// ---------------------------------------------------------------------
function createCivilianDriverMesh() {
  // niente zaini o borse in auto
  const look = randomCharacterLook({bag: null});
  const g = new THREE.Group();
  g.userData.isCivilian = true;
  Humans.build(g, look);
  g.userData.seated = true;
  poseCarDriver(g);
  return g;
}

function randomParkingSpot() {
  const i = Math.floor(Math.random() * (BLOCKS + 1));
  const alongRoad = (Math.random() - 0.5) * BLOCKS * BLOCK_SIZE * 0.85;
  const pos = -CITY_HALF + i * BLOCK_SIZE;
  if (Math.random() < 0.5) {
    return {x: pos + ROAD_WIDTH * 0.28, z: alongRoad, rot: 0};
  } else {
    return {x: alongRoad, z: pos + ROAD_WIDTH * 0.28, rot: Math.PI / 2};
  }
}

// ---------------------------------------------------------------------
// TRAFFICO v4 - helper: rete a incroci, corsie, precedenze
// ---------------------------------------------------------------------
// La citta' e' una griglia di strade con incroci agli indici (i, j) in 0..BLOCKS.
// Ogni veicolo ha un "nodo target" (tI, tJ) = prossimo incrocio e una
// direzione di marcia (hx, hz) in {-1,0,1}. Ad ogni segmento sceglie in anticipo
// cosa fare all'incrocio (dritto / sinistra / destra) e genera i waypoint:
//   dritto: [uscita incrocio]
//   curva : [ingresso incrocio (turn=1), uscita nella nuova strada (turn=2)]
// Si guida sulla destra: la corsia e' spostata di "laneOffset" dal centro strada.
const TRAFFIC_LANE_FRACTION = 0.24;   // corsia = ROAD_WIDTH * 0.24 dal centro
const trafficNodes = new Map();       // incrocio -> {members, hkey, waitSince}

function trafficNodeCoord(index) {
  return -CITY_HALF + index * BLOCK_SIZE;
}

function trafficRoadIndex(coordinate) {
  return Math.max(0, Math.min(BLOCKS, Math.round((coordinate + CITY_HALF) / BLOCK_SIZE)));
}

function trafficLaneOffset(vehicle) {
  const u = vehicle.userData;
  if (!Number.isFinite(u.laneOffset)) {
    const {halfWidth} = getVehicleCollisionSize(vehicle);
    u.laneOffset = Math.max(0.6, Math.min(ROAD_WIDTH * TRAFFIC_LANE_FRACTION, ROAD_WIDTH / 2 - halfWidth - 0.4));
  }
  return u.laneOffset;
}

// Imposta rotta iniziale in base a posizione e orientamento attuali
function initTrafficRoute(vehicle) {
  const u = vehicle.userData;
  const sin = Math.sin(vehicle.rotation.y), cos = Math.cos(vehicle.rotation.y);
  let hx = 0, hz = 0;
  if (Math.abs(sin) > Math.abs(cos)) hx = Math.sign(sin) || 1;
  else hz = Math.sign(cos) || 1;

  const px = vehicle.position.x, pz = vehicle.position.z;
  const nextIndex = (a, s) => s > 0
    ? Math.floor((a + 2 + CITY_HALF) / BLOCK_SIZE) + 1
    : Math.ceil((a - 2 + CITY_HALF) / BLOCK_SIZE) - 1;
  let tI = 0, tJ = 0;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (hx) { tJ = trafficRoadIndex(pz); tI = nextIndex(px, hx); }
    else { tI = trafficRoadIndex(px); tJ = nextIndex(pz, hz); }
    if (tI >= 0 && tI <= BLOCKS && tJ >= 0 && tJ <= BLOCKS) break;
    hx = -hx; hz = -hz;        // fine strada: si va dall'altra parte
  }
  u.hx = hx; u.hz = hz;
  u.tI = Math.max(0, Math.min(BLOCKS, tI));
  u.tJ = Math.max(0, Math.min(BLOCKS, tJ));
  if (u.prio === undefined) u.prio = Math.random();   // chi ha priorita' bassa cede nei vicoli ciechi
  u.stuck = 0;
  u.stuckTotal = 0;
  u.reverseTimer = 0;
  u.overtakeObj = null;
  releaseTrafficNode(vehicle);
  planTrafficSegment(vehicle);
}

// Sceglie cosa fare al prossimo incrocio e costruisce i waypoint del segmento
function planTrafficSegment(vehicle) {
  const u = vehicle.userData;
  const lane = trafficLaneOffset(vehicle);
  const hx = u.hx, hz = u.hz;
  const tx = trafficNodeCoord(u.tI), tz = trafficNodeCoord(u.tJ);
  const half = ROAD_WIDTH / 2;
  const valid = (dx, dz) => {
    const i = u.tI + dx, j = u.tJ + dz;
    return i >= 0 && i <= BLOCKS && j >= 0 && j <= BLOCKS;
  };

  const options = [];
  [[hx, hz, 0.56], [hz, -hx, 0.22], [-hz, hx, 0.22]].forEach(([dx, dz, w]) => {
    if (valid(dx, dz)) options.push({dx, dz, w});
  });
  if (!options.length) options.push({dx: -hx, dz: -hz, w: 1});
  let r = Math.random() * options.reduce((sum, o) => sum + o.w, 0);
  let pick = options[options.length - 1];
  for (const o of options) {
    r -= o.w;
    if (r <= 0) { pick = o; break; }
  }
  u.h2x = pick.dx;
  u.h2z = pick.dz;

  const rx = -hz, rz = hx;                   // destra rispetto alla marcia
  const wps = [];
  if (pick.dx === hx && pick.dz === hz) {
    wps.push({x: tx + hx * (half + 2) + rx * lane, z: tz + hz * (half + 2) + rz * lane});
  } else {
    const nrx = -pick.dz, nrz = pick.dx;     // destra rispetto alla nuova strada
    wps.push({x: tx - hx * half + rx * lane, z: tz - hz * half + rz * lane, turn: 1});
    wps.push({x: tx + pick.dx * (half + 2) + nrx * lane, z: tz + pick.dz * (half + 2) + nrz * lane, turn: 2});
  }
  u.wps = wps;
  u.exitPt = wps[wps.length - 1];
  u.waypoint = u.wps.shift();
  u.trafficAxis = hx ? 'horizontal' : 'vertical';
  u.trafficRoadCenter = hx ? tz : tx;
}

// Raggiunto il waypoint: passa al successivo oppure al segmento seguente
function advanceTrafficRoute(vehicle) {
  const u = vehicle.userData;
  if (u.wps && u.wps.length) {
    u.waypoint = u.wps.shift();
    return;
  }
  releaseTrafficNode(vehicle);
  u.hx = u.h2x; u.hz = u.h2z;
  u.tI += u.hx; u.tJ += u.hz;
  planTrafficSegment(vehicle);
}

function releaseTrafficNode(vehicle) {
  const u = vehicle.userData;
  if (u.heldNode === undefined) return;
  const node = trafficNodes.get(u.heldNode);
  if (node) {
    node.members.delete(vehicle);
    if (!node.members.size) { node.hkey = null; node.waitSince = null; }
  }
  u.heldNode = undefined;
}

function pruneTrafficNode(node, key, now) {
  node.members.forEach((stamp, o) => {
    const ou = o.userData;
    if (!o.parent || ou.isWrecked || !ou.hasDriver || ou.heldNode !== key || now - stamp > 8) {
      node.members.delete(o);
      if (ou.heldNode === key) ou.heldNode = undefined;
    }
  });
  if (!node.members.size) { node.hkey = null; node.waitSince = null; }
}

// Non si entra in un incrocio se l'uscita e' occupata da un veicolo fermo
function trafficExitBlocked(vehicle, node) {
  const p = vehicle.userData.exitPt;
  if (!p) return false;
  for (const o of worldVehicles) {
    if (o === vehicle || node.members.has(o)) continue;
    if (Math.abs(o.userData.currentSpeed || 0) > 3) continue;
    if (Math.hypot(o.position.x - p.x, o.position.z - p.z) < 5) return true;
  }
  return false;
}

// Velocita' massima consentita dall'incrocio che il veicolo sta per impegnare.
// Un solo "gruppo" (stessa direzione) per volta; gli altri si fermano alla linea di stop.
function trafficIntersectionLimit(vehicle, now) {
  const u = vehicle.userData;
  if (now < (u.ignoreNodeUntil || 0) || !Number.isFinite(u.tI)) return Infinity;
  const key = u.tI * 1000 + u.tJ;
  const half = ROAD_WIDTH / 2 + 2.5;
  const s = (trafficNodeCoord(u.tI) - vehicle.position.x) * u.hx +
            (trafficNodeCoord(u.tJ) - vehicle.position.z) * u.hz;   // distanza dal centro incrocio
  const speed = Math.abs(u.currentSpeed || 0);
  const decel = (u.brakeRate || 28) * 0.55;

  let node = trafficNodes.get(key);
  if (u.heldNode === key) {
    if (node && speed > 0.5) node.members.set(vehicle, now);   // rinnova il possesso finche' si muove
    return Infinity;
  }
  if (u.heldNode !== undefined) releaseTrafficNode(vehicle);
  if (s < -half) return Infinity;

  const lookahead = half + 8 + speed * 0.4 + (speed * speed) / (2 * decel);
  if (s > lookahead) return Infinity;

  if (!node) {
    node = {members: new Map(), hkey: null, waitSince: null};
    trafficNodes.set(key, node);
  }
  pruneTrafficNode(node, key, now);

  const hk = u.hx * 2 + u.hz;
  // se qualcuno aspetta da piu' di 1.5 s, il gruppo corrente non accetta nuovi arrivati
  const busy = node.members.size > 0 &&
    (node.hkey !== hk || (node.waitSince !== null && now - node.waitSince > 1.5));
  const claim = () => {
    if (node.members.size === 0) { node.hkey = hk; node.waitSince = null; }
    node.members.set(vehicle, now);
    u.heldNode = key;
    return Infinity;
  };

  if (s < half) return claim();                       // gia' dentro: non fermarti in mezzo all'incrocio
  if (!busy) {
    if (s > half + 6 + speed * 0.5) return Infinity;  // ancora lontano: nessun limite
    if (!trafficExitBlocked(vehicle, node)) return claim();
  } else if (node.waitSince === null) {
    node.waitSince = now;
  }

  // da fermare prima della linea di stop
  const me = getVehicleCollisionSize(vehicle);
  const gap = s - (half + me.halfLength + 0.3);
  return gap <= 0 ? 0 : Math.sqrt(2 * decel * gap);
}

// Ostacolo piu' vicino davanti (dir=1) o dietro (dir=-1) al veicolo.
// Usa le dimensioni reali (anche camion/moto) e la velocita' dell'ostacolo.
function scanTrafficObstacle(v, dir = 1, ignore = null) {
  const u = v.userData;
  const rot = v.rotation.y;
  const fx = Math.sin(rot) * dir, fz = Math.cos(rot) * dir;
  const me = getVehicleCollisionSize(v);
  const center = getVehicleCollisionCenter(v);
  const speed = Math.abs(u.currentSpeed || 0);
  const brake = u.brakeRate || 28;
  const reach = me.halfLength + 6 + speed * 0.7 + (speed * speed) / (brake * 1.2);
  const halfW = me.halfWidth + 0.35;
  const res = {dist: Infinity, speed: 0, obj: null};

  const consider = (px, pz, extAlong, extLat, oSpeed, obj) => {
    if (obj === ignore) return;
    const rx = px - center.x, rz = pz - center.z;
    const along = rx * fx + rz * fz;
    if (along < 0.2) return;
    const d = along - extAlong;
    if (d > reach || d >= res.dist) return;
    if (Math.abs(rx * fz - rz * fx) > halfW + extLat) return;
    res.dist = d; res.speed = oSpeed; res.obj = obj;
  };

  for (const o of trafficBodies()) {
    if (o === v) continue;
    const size = getVehicleCollisionSize(o);
    const c = getVehicleCollisionCenter(o);
    const phi = o.rotation.y - rot;
    const ca = Math.abs(Math.cos(phi)), sa = Math.abs(Math.sin(phi));
    const oSpeed = dir > 0 ? Math.max(0, (o.userData.currentSpeed || 0) * Math.cos(phi)) : 0;
    consider(c.x, c.z, size.halfLength * ca + size.halfWidth * sa,
      size.halfLength * sa + size.halfWidth * ca, oSpeed, o);
  }
  if (TRAFFIC_BRAKES_FOR_PEDESTRIANS) {
    for (const p of pedestrians) {
      if (p.alive) consider(p.mesh.position.x, p.mesh.position.z, 0.5, 0.5, 0, p.mesh);
    }
    if (mode === 'foot' && player) consider(player.position.x, player.position.z, 0.5, 0.5, 0, player);
  }
  return res;
}

// Sorpasso possibile? Nessun veicolo nella corsia opposta nei prossimi metri
function trafficCanOvertake(vehicle, blockerObj) {
  const lane = trafficLaneOffset(vehicle);
  const fx = Math.sin(vehicle.rotation.y), fz = Math.cos(vehicle.rotation.y);
  const lx = fz, lz = -fx;                              // sinistra
  for (const o of trafficBodies()) {
    if (o === vehicle || o === blockerObj) continue;
    const rx = o.position.x - vehicle.position.x, rz = o.position.z - vehicle.position.z;
    const along = rx * fx + rz * fz;
    if (along < -8 || along > 34) continue;
    const left = rx * lx + rz * lz;
    if (left > lane * 0.5 && left < lane * 3.5) return false;
  }
  return true;
}

// Punto casuale in corsia (per ricollocare veicoli bloccati)
function randomTrafficLanePoint(vehicle) {
  const lane = trafficLaneOffset(vehicle);
  const dir = Math.random() < 0.5 ? 1 : -1;
  const c = trafficNodeCoord(Math.floor(Math.random() * (BLOCKS + 1)));
  const along = (Math.random() - 0.5) * BLOCKS * BLOCK_SIZE * 0.85;
  if (Math.random() < 0.5) return {x: c - dir * lane, z: along, rot: dir > 0 ? 0 : Math.PI};
  return {x: along, z: c + dir * lane, rot: dir > 0 ? Math.PI / 2 : -Math.PI / 2};
}

// Ultima risorsa per un veicolo incastrato: rimettilo in strada (lontano dal giocatore)
function relocateTrafficVehicle(vehicle) {
  const u = vehicle.userData;
  const spot = findSafeVehiclePosition(vehicle, () => {
    let p = randomTrafficLanePoint(vehicle);
    for (let t = 0; t < 12 && player; t++) {
      if (Math.hypot(p.x - player.position.x, p.z - player.position.z) > 50) break;
      p = randomTrafficLanePoint(vehicle);
    }
    return p;
  }, 40);
  if (!spot) { u.stuckTotal = 6; return false; }       // riprova tra un po'
  releaseTrafficNode(vehicle);
  vehicle.position.set(spot.x, 0, spot.z);
  vehicle.rotation.y = spot.rot;
  u.currentSpeed = 0;
  u.tI = undefined;
  u.waypoint = null;
  u.obstacle = null;
  u.stuck = 0;
  u.stuckTotal = 0;
  u.reverseTimer = 0;
  u.overtakeObj = null;
  u.panic = 0;
  return true;
}

// Compatibilita': ritorna il waypoint corrente (crea la rotta se manca)
function randomTrafficWaypoint(vehicle) {
  const u = vehicle.userData;
  if (!Number.isFinite(u.tI) || !u.waypoint) initTrafficRoute(vehicle);
  return u.waypoint;
}

function getTrafficRoadCenter(vehicle) {
  const u = vehicle.userData;
  if (!u.trafficAxis) {
    u.trafficAxis = Math.abs(Math.sin(vehicle.rotation.y)) < 0.5 ? 'vertical' : 'horizontal';
  }
  if (!Number.isFinite(u.trafficRoadCenter)) {
    const coordinate = u.trafficAxis === 'vertical' ? vehicle.position.x : vehicle.position.z;
    const roadIndex = Math.max(0, Math.min(BLOCKS, Math.round((coordinate + CITY_HALF) / BLOCK_SIZE)));
    u.trafficRoadCenter = -CITY_HALF + roadIndex * BLOCK_SIZE;
  }
  return u.trafficRoadCenter;
}

function keepTrafficVehicleOnRoad(vehicle) {
  const u = vehicle.userData;
  const roadCenter = getTrafficRoadCenter(vehicle);
  const verticalRoad = u.trafficAxis === 'vertical';
  const {halfWidth, halfLength} = getVehicleCollisionSize(vehicle);
  const center = getVehicleCollisionCenter(vehicle);
  const along = verticalRoad ? center.z : center.x;
  const across = verticalRoad ? center.x : center.z;

  // dentro un incrocio (si sta curvando) la corsia non vincola
  if (Math.abs(along - trafficNodeCoord(trafficRoadIndex(along))) < ROAD_WIDTH / 2 + 4) return;
  // lontano da questa strada (appena ricollocato): non tirare
  if (Math.abs(across - roadCenter) > ROAD_WIDTH) return;

  const sin = Math.abs(Math.sin(vehicle.rotation.y));
  const cos = Math.abs(Math.cos(vehicle.rotation.y));
  const halfAcross = verticalRoad
    ? halfWidth * cos + halfLength * sin
    : halfWidth * sin + halfLength * cos;
  const maxOffset = Math.max(0, ROAD_WIDTH / 2 - halfAcross);
  const constrained = Math.max(roadCenter - maxOffset, Math.min(roadCenter + maxOffset, across));

  if (verticalRoad) vehicle.position.x += constrained - across;
  else vehicle.position.z += constrained - across;
}

// Fabbrica generica: 'supercar' | 'truck' | tipi moto | tipi auto
function buildVehicleOfType(type, color) {
  let vehicle;
  if (type === 'supercar') vehicle = buildSupercar(color);
  else if (type === 'truck') vehicle = buildClosedTruck(color);
  else if (type === 'quad') vehicle = buildQuad(color);
  else if (BIKE_TYPES[type]) vehicle = buildMotorcycle(color, type);
  else vehicle = buildVehicle(color, type);
  Workshop.initializeFuel(vehicle, true);
  return vehicle;
}

function pickCivilianVehicleType() {
  const r = Math.random();
  if (r < 0.06) return 'supercar';
  if (r < 0.11) return 'supermoto';
  if (r < 0.21) return 'scooter';
  if (r < 0.30) return 'cruiser';
  if (r < 0.35) return 'quad';
  if (r < 0.50) return 'truck';
  if (r < 0.66) return 'suv';
  if (r < 0.83) return 'hatch';
  if (r < 0.91) return 'naked';
  return 'sedan';
}

function spawnCivilianCars(n, candidateFactory = randomParkingSpot, forcedType = null, withDrivers = true) {
  const palette = [0x2f6fd9, 0xdadada, 0x2fa85a, 0xd9c62f, 0x8a4fd9, 0xd96b2f, 0x2f2f2f, 0xb5231f, 0x1f3d7a];
  const bikePalette = [0xd32f2f, 0x1565c0, 0xf5f5f5, 0x212121, 0xff6a00, 0xffd600, 0x2e7d32];
  for (let i = 0; i < n; i++) {
    const type = (Array.isArray(forcedType) ? forcedType[i] : forcedType) || pickCivilianVehicleType();
    const isTruck = type === 'truck';
    const isBike = !!BIKE_TYPES[type] || type === 'quad';
    const pal = isBike ? bikePalette : palette;
    const color = pal[Math.floor(Math.random() * pal.length)];
    const v = buildVehicleOfType(type, color);
    const spot = findSafeVehiclePosition(v, attempt => candidateFactory(attempt, i));
    if (!spot) {
      scene.remove(v);
      disposeVehicle(v);
      continue;
    }
    v.position.set(spot.x, 0, spot.z);
    v.rotation.y = spot.rot;

    if (withDrivers) {
      const driver = createCivilianDriverMesh();
      if (isBike) {
        mountBikeRider(v, driver);
      } else {
        const seat = v.userData.seat;
        if (Number.isFinite(v.userData.cabinSeatY)) fitCarDriver(v, driver);
        else {
          driver.position.set(seat.x, seat.y, seat.z);
          driver.scale.setScalar(seat.s);
        }
        v.add(driver);
        v.userData.hasDriver = true;
        v.userData.driverMesh = driver;
      }
    }

    // traffico: il veicolo gira per la citta' finche' ha un autista vivo a bordo
    v.userData.trafficAxis = Math.abs(Math.sin(spot.rot)) < 0.5 ? 'vertical' : 'horizontal';
    v.userData.waypoint = randomTrafficWaypoint(v);
    if (isBike) {
      const [lo, hi] = v.userData.driveSpeedRange;
      v.userData.driveSpeed = lo + Math.random() * (hi - lo);
    } else {
      // m/s: nel traffico si va a circa 30-65 KM/H
      v.userData.driveSpeed = type === 'supercar' ? 14 + Math.random() * 5
        : isTruck ? 8 + Math.random() * 3
        : type === 'suv' ? 10 + Math.random() * 4
        : 11 + Math.random() * 4;
    }

    // ogni tanto il civile ha un veicolo modificato in officina
    if (withDrivers) Workshop.randomCivilianMods(v);

    worldVehicles.push(v);
  }
}

// ---------------------------------------------------------------------
// TRAFFICO
// ---------------------------------------------------------------------
// Distanza dall'ostacolo piu' vicino davanti al veicolo (Infinity se libero)
function scanObstacleAhead(v) {
  return scanTrafficObstacle(v, 1).dist;
}

// Fa fuggire l'auto per un po' (da chiamare quando viene sparata/urtata)
function panicVehicle(vehicle, seconds = 6) {
  const u = vehicle.userData;
  if (!u.hasDriver || u.isWrecked) return;
  u.panic = seconds;
}

function updateTraffic(dt) {
  const now = clock.elapsedTime;
  dt = Math.min(dt, 0.05);

  for (const v of worldVehicles) {
    const u = v.userData;
    if (!u.hasDriver || u.isWrecked || (v === car && mode === 'car')) {
      releaseTrafficNode(v);   // autista morto, veicolo rubato o guidato dal giocatore
      continue;
    }
    if (!Number.isFinite(u.tI) || !u.waypoint) initTrafficRoute(v);

    const me = getVehicleCollisionSize(v);
    const lane = trafficLaneOffset(v);
    const prev = u.currentSpeed || 0;
    const reversing = (u.reverseTimer || 0) > 0;

    // scansione ostacoli a intervalli (risparmia CPU)
    if (!u.nextScan || now >= u.nextScan) {
      u.nextScan = now + 0.08 + Math.random() * 0.05;
      u.scanTime = now;
      u.obstacle = scanTrafficObstacle(v, 1, u.overtakeObj);
    }

    // --- waypoint: arrivo (o superato) -> prossimo -------------------------
    const fx = Math.sin(v.rotation.y), fz = Math.cos(v.rotation.y);
    let wp = u.waypoint;
    let dx = wp.x - v.position.x, dz = wp.z - v.position.z;
    let dist = Math.hypot(dx, dz);
    if (!reversing && (dist < Math.max(wp.turn ? 1.5 : 3.5, Math.abs(prev) * dt * 2) ||
        (dist < 12 && dx * fx + dz * fz < 0))) {
      advanceTrafficRoute(v);
      wp = u.waypoint;
      dx = wp.x - v.position.x; dz = wp.z - v.position.z;
      dist = Math.hypot(dx, dz);
    }

    // --- aggiramento di un ostacolo fermo (vedi traffic-ai.js)
    let aimX = wp.x, aimZ = wp.z;
    // la svolta blocca la manovra solo quando l'incrocio e' davvero vicino
    const turningSoon = !!wp.turn && (trafficNodeCoord(u.tI) - v.position.x) * u.hx +
      (trafficNodeCoord(u.tJ) - v.position.z) * u.hz < ROAD_WIDTH / 2 + 7;
    const pass = updateOvertake(v, now, turningSoon);
    if (pass) { aimX = pass.aimX; aimZ = pass.aimZ; }

    // --- sirene: accosta a destra per far passare la volante ---------------
    const yielding = shouldYieldToSiren(v, dt) && !wp.turn && !u.overtakeObj && !(u.panic > 0);
    if (yielding) {
      aimX -= u.hz * 1.4;
      aimZ += u.hx * 1.4;
    }

    let diff = Math.atan2(aimX - v.position.x, aimZ - v.position.z) - v.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    // --- velocita' desiderata -----------------------------------------------
    const panicking = (u.panic || 0) > 0;
    if (panicking) u.panic -= dt;
    // modifiche d'officina: nel traffico l'effetto è attenuato per restare guidabile
    const perf = u.mods ? Workshop.getPerformance(v, false) : null;
    const boost = key => perf ? 1 + (perf[key] - 1) * 0.6 : 1;
    const base = u.driveSpeed * boost('speed') * vehicleSpeedMult(v) * (panicking ? 1.35 : 1);

    let target = base * (1 - 0.6 * Math.min(1, Math.abs(diff) / 1.2));   // rallenta in curva
    if (wp.turn === 1) target = Math.min(target, 7 + dist * 0.7);        // si avvicina all'incrocio per girare
    else if (wp.turn === 2) target = Math.min(target, 8 + dist * 0.25);  // chiude la curva

    const nodeCap = trafficIntersectionLimit(v, now);                    // precedenze agli incroci
    target = Math.min(target, nodeCap);
    u.nodeCap = nodeCap;
    u.idleTime = Math.abs(prev) < 0.6 ? (u.idleTime || 0) + dt : 0;
    if (yielding) target = Math.min(target, 5);
    updateDriverHorn(v, dt, nodeCap);

    // distanza di sicurezza e frenata progressiva dietro chi precede
    const ob = u.obstacle;
    const blocker = ob && ob.dist < Infinity ? ob.obj : null;
    const bu = blocker && blocker.userData;
    const isVehicle = !!(bu && bu.collisionRadius !== undefined);
    const live = isVehicle && bu.hasDriver && bu.driverMesh !== player && !bu.isWrecked &&
      !isStrandedDriver(blocker);
    const queuedBehindLiveVehicle = live &&
      Math.cos(blocker.rotation.y - v.rotation.y) > 0.7;
    if (blocker && !reversing) {
      const travelled = Math.max(0, prev) * Math.max(0, now - (u.scanTime || now)) * 0.5;
      const gap = ob.dist - travelled - me.halfLength - 1.2;
      const decel = (u.brakeRate || 28) * 0.55;
      let allowed = gap > 0 ? ob.speed * 0.85 + Math.sqrt(2 * decel * gap) : ob.speed * 0.6;
      target = Math.min(target, allowed);
    }

    if (pass) target = Math.min(target, pass.cap);

    // --- incastri: attesa, retromarcia a priorita', sorpasso, rimedi -------
    const wantsToMove = base > 3 && nodeCap > 0.5;
    if (!reversing) {
      if (wantsToMove && target < 0.6 && Math.abs(prev) < 1) u.stuck = (u.stuck || 0) + dt;
      else u.stuck = Math.max(0, (u.stuck || 0) - dt * 2);
    }
    if (wantsToMove && Math.abs(prev) < 1.2 && !queuedBehindLiveVehicle) {
      u.stuckTotal = (u.stuckTotal || 0) + dt;
    } else if (Math.abs(prev) > 3 || queuedBehindLiveVehicle) {
      u.stuckTotal = Math.max(0, (u.stuckTotal || 0) - dt * 3);
    }

    // attesa a un incrocio troppo a lungo: ignora le precedenze per un po'
    if (nodeCap <= 0.5 && Math.abs(prev) < 1) {
      u.nodeWait = (u.nodeWait || 0) + dt;
      if (u.nodeWait > 9) { u.ignoreNodeUntil = now + 5; u.nodeWait = 0; }
    } else {
      u.nodeWait = 0;
    }

    if ((u.stuck || 0) > 0.8 && !u.overtakeObj && !reversing && now >= (u.nextEscape || 0)) {
      if (blocker && !live && u.stuck > (isVehicle ? 1.2 : 3) + (u.prio || 0) && !turningSoon &&
          startOvertake(v, blocker, now)) {
        u.stuck = 0;
        u.nextScan = 0;
      } else if (isVehicle && !queuedBehindLiveVehicle && u.stuck > 2 + u.prio * 2.5) {
        // frontale o ingorgo: cede chi ha meno priorita' (tempi sfalsati)
        if (scanTrafficObstacle(v, -1).dist > me.halfLength + 3) u.reverseTimer = 0.7 + Math.random() * 0.7;
        u.stuck = 0;
        u.nextEscape = now + 1.5;
      }
    }

    // incastrato da troppo: area di collisione ridotta, poi ricollocamento
    if ((u.stuckTotal || 0) > 16) {
      const far = !player || Math.hypot(v.position.x - player.position.x, v.position.z - player.position.z) > 45;
      if (!queuedBehindLiveVehicle && (far || u.stuckTotal > 26) && relocateTrafficVehicle(v)) continue;
    }
    const squeeze = (u.stuckTotal || 0) > 8 ? 0.55 : 1;

    // --- retromarcia di recupero ---------------------------------------------
    let steerDir = 1;
    if (pass && pass.reverse) {
      u.reverseTimer = 0;
      steerDir = 1;                                  // si riallinea alla strada
      if (scanTrafficObstacle(v, -1).dist < me.halfLength + 1) {
        target = 0;                                  // coda dietro: manovra stretta sul posto
        sidestepVehicle(v, pass.shift, dt);
      } else {
        target = -3;
      }
    } else if (reversing) {
      u.reverseTimer -= dt;
      if (scanTrafficObstacle(v, -1).dist < me.halfLength + 1) {
        u.reverseTimer = 0;                          // dietro e' occupato: non retrocedere
      } else {
        target = -Math.min(base * 0.35, 5);
        steerDir = -0.6;
      }
    }

    // --- accelerazione / frenata ---------------------------------------------
    const rate = target > prev ? (u.accelRate || 14) * boost('accel') : (u.brakeRate || 28) * boost('brake');
    const cs = prev + Math.max(-rate * dt, Math.min(rate * dt, target - prev));
    u.currentSpeed = cs;
    u.engineAcceleration = (cs - prev) / Math.max(dt, 0.001);

    // lo sterzo agisce in proporzione alla velocita'
    const grip = Math.min(1, Math.abs(cs) / 6 + (u.overtakeObj ? 0.5 : 0.15));
    v.rotation.y += diff * steerDir * Math.min(1, dt * (u.turnRate || 2.2) * boost('turn')) * grip;

    const step = cs * dt;
    const mv = slideMove(v.position.x, v.position.z, Math.sin(v.rotation.y) * step, Math.cos(v.rotation.y) * step,
      (u.bodyRadius || 1.6) * squeeze, v);
    v.position.x = mv.x; v.position.z = mv.z;
    keepTrafficVehicleOnRoad(v);

    if (mv.blocked) {
      u.currentSpeed *= 0.25;
      u.blockedFor = (u.blockedFor || 0) + dt;
      if (!queuedBehindLiveVehicle) u.stuckTotal = (u.stuckTotal || 0) + dt;
      if (u.blockedFor > 0.4 && !(u.reverseTimer > 0) &&
          !queuedBehindLiveVehicle &&
          scanTrafficObstacle(v, -1).dist > me.halfLength + 2.5) {
        u.reverseTimer = 0.6 + Math.random() * 0.6;
        u.blockedFor = 0;
      }
    } else {
      u.blockedFor = 0;
    }

    updateVehicleDynamics(v, dt, u.currentSpeed, Math.max(-1, Math.min(1, diff * 1.2)) * (steerDir < 0 ? -1 : 1),
      (u.currentSpeed - prev) / Math.max(dt, 0.001));
    setVehicleBrakeLights(v, !(u.reverseTimer > 0) && target < prev - 0.1);
  }
}

// ---------------------------------------------------------------------