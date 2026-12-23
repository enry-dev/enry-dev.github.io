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

function getVehicleAssets() {
  if (VEHICLE_ASSETS) return VEHICLE_ASSETS;
  const std = (color, metalness, roughness) =>
    new THREE.MeshStandardMaterial({color, metalness, roughness});
  VEHICLE_ASSETS = {
    glass: new THREE.MeshStandardMaterial({
      color: 0x1b2a38, metalness: 0.7, roughness: 0.1,
      transparent: true, opacity: 0.62, depthWrite: false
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
  return VEHICLE_ASSETS;
}

function registerBodyMat(vehicle, mat) {
  const u = vehicle.userData;
  (u.bodyMats = u.bodyMats || []).push(mat);
  (u.ownedMaterials = u.ownedMaterials || []).push(mat);
  mat.userData.baseColor = mat.color.clone();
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
    seat: {x: -0.4, y: -0.18, z: 0.3, s: 0.9}
  },
  hatch: {
    bw: 1.9, bh: 0.7, bl: 3.9, lowY: 0.34, wheelR: 0.4, wheelW: 0.3, wheelBase: 1.2,
    cabin: [[-1.7, 0], [0.95, 0], [0.35, 0.68], [-1.45, 0.72], [-1.7, 0.1]],
    doorL: 1.1, collisionRadius: 1.95,
    seat: {x: -0.4, y: -0.18, z: 0.25, s: 0.9}
  },
  suv: {
    bw: 2.1, bh: 0.9, bl: 4.7, lowY: 0.45, wheelR: 0.48, wheelW: 0.36, wheelBase: 1.5,
    cabin: [[-2.05, 0], [1.1, 0], [0.7, 0.8], [-1.9, 0.85], [-2.05, 0.7]],
    doorL: 1.25, collisionRadius: 2.3,
    seat: {x: -0.45, y: 0.1, z: 0.4, s: 1}
  },
  supercar: {
    bw: 2.05, bh: 0.5, bl: 5.0, lowY: 0.2, wheelR: 0.38, wheelW: 0.36, wheelBase: 1.6,
    cabin: [[-1.5, 0], [0.8, 0], [0.05, 0.42], [-0.75, 0.46], [-1.5, 0.1]],
    doorL: 1.0, collisionRadius: 2.25,
    seat: {x: -0.38, y: 0, z: 0.1, s: 0.62}
  }
};

// ---------------------------------------------------------------------
// RUOTE
// ---------------------------------------------------------------------
function createVehicleWheel(A, radius, width, side) {
  const pivot = new THREE.Group();   // sterzo (rotation.y)
  const spin = new THREE.Group();    // rotazione (rotation.x)
  const tire = new THREE.Mesh(A.cyl, A.rubber);
  tire.scale.set(radius, width, radius);
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;
  const rim = new THREE.Mesh(A.cyl, A.rim);
  rim.scale.set(radius * 0.62, width + 0.03, radius * 0.62);
  rim.rotation.z = Math.PI / 2;
  spin.add(tire, rim);
  for (let k = 0; k < 3; k++) {
    const spoke = new THREE.Mesh(vBox(0.03, radius * 1.05, 0.07), A.black);
    spoke.position.x = side * (width / 2 + 0.016);
    spoke.rotation.x = k * Math.PI / 3;
    spin.add(spoke);
  }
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
    const panel = new THREE.Mesh(vBox(0.08, h, l), material);
    panel.position.set(sign * 0.02, 0, -l / 2);
    panel.castShadow = true;
    pivot.add(panel);
    const handle = new THREE.Mesh(vBox(0.05, 0.05, 0.22), A.chrome);
    handle.position.set(sign * 0.07, h * 0.25, -l * 0.8);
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

  // --- scocca a due livelli (linea di cintura) ---
  const lowerH = bh * 0.55, upperH = bh - lowerH;
  vb(chassis, bodyMat, bw, lowerH, bl, 0, lowY + lowerH / 2, 0);
  vb(chassis, bodyMat, bw - 0.1, upperH, bl - 0.18, 0, lowY + lowerH + upperH / 2, 0);

  // paraurti, griglia, targhe
  vb(chassis, A.black, bw + 0.04, 0.24, 0.22, 0, lowY + 0.16, bl / 2 - 0.02);
  vb(chassis, A.black, bw + 0.04, 0.24, 0.22, 0, lowY + 0.16, -bl / 2 + 0.02);
  vb(chassis, A.black, bw * 0.5, 0.16, 0.03, 0, lowY + bh * 0.38, bl / 2 + 0.005, false);
  vb(chassis, A.plate, 0.5, 0.12, 0.02, 0, lowY + 0.16, bl / 2 + 0.1, false);
  vb(chassis, A.plate, 0.5, 0.12, 0.02, 0, lowY + 0.16, -bl / 2 - 0.1, false);

  // --- abitacolo sagomato ---
  const cw = bw * 0.84;
  const key = type + '_' + cw;
  const cabinGeo = A.cabin[key] || (A.cabin[key] = makeCabinGeometry(spec.cabin, cw));
  const base = lowY + bh;
  const cabin = new THREE.Mesh(cabinGeo, A.glass);
  cabin.position.y = base;
  chassis.add(cabin);

  const pr = spec.cabin;
  const top = Math.max(pr[2][1], pr[3][1]);
  u.cabinFloorY = lowY;
  u.cabinRoofY = base + top;
  const roofLen = pr[2][0] - pr[3][0];
  vb(chassis, bodyMat, cw + 0.02, 0.07, roofLen + 0.04, 0, base + top, (pr[2][0] + pr[3][0]) / 2);
  const pillarZ = (pr[2][0] + pr[3][0]) / 2 - 0.1;
  [-1, 1].forEach(s => {
    vb(chassis, A.black, 0.05, top * 0.92, 0.1, s * cw / 2, base + top * 0.46, pillarZ, false);
    vb(chassis, A.black, 0.18, 0.1, 0.12, s * (bw / 2 + 0.08), base + 0.12, pr[1][0] - 0.35, false); // specchietti
  });
  vb(chassis, A.interior, cw - 0.06, 0.02, (pr[1][0] - 0.1) - (pr[0][0] + 0.1), 0, base + 0.01, (pr[1][0] + pr[0][0]) / 2, false);

  // --- fari e fanali ---
  const hy = lowY + bh * 0.72;
  [-1, 1].forEach(s => {
    const hl = vb(chassis, hlMat, 0.42, 0.15, 0.08, s * (bw / 2 - 0.38), hy, bl / 2 - 0.07, false);
    u.headlightBulbs.push(hl);
    vb(chassis, brakeMat, 0.45, 0.14, 0.06, s * (bw / 2 - 0.3), hy, -bl / 2 + 0.07, false);
  });

  // --- parafanghi ---
  const t = bw / 2 - 0.12;
  const wb = spec.wheelBase;
  [[-1, wb], [1, wb], [-1, -wb], [1, -wb]].forEach(([s, z]) => {
    vb(chassis, A.black, 0.12, 0.1, spec.wheelR * 2.5, s * (bw / 2), spec.wheelR * 2 + 0.02, z, false);
  });

  // --- extra supercar ---
  if (type === 'supercar') {
    vb(chassis, A.black, bw * 0.9, 0.05, 0.42, 0, lowY + bh + 0.42, -bl / 2 + 0.5);
    vb(chassis, A.black, 0.06, 0.4, 0.1, -0.55, lowY + bh + 0.2, -bl / 2 + 0.5);
    vb(chassis, A.black, 0.06, 0.4, 0.1, 0.55, lowY + bh + 0.2, -bl / 2 + 0.5);
    vb(chassis, A.black, bw + 0.06, 0.05, 0.4, 0, lowY + 0.03, bl / 2 + 0.12);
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
    x: bw / 2, y: lowY + bh * 0.475 + 0.02, h: bh * 0.95, l: spec.doorL, z: pr[1][0] - 0.1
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
    driveSpeed: [21.8, 26.4], accel: 9, brake: 24, lean: 4.5, turnRate: 3.0, beamPower: 16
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
    driveSpeed: [22, 30], accel: 16, brake: 32, lean: 6, turnRate: 3, beamPower: 22
  },
  cruiser: {
    R: 0.33, W: 0.15, Wr: 0.27, wb: 0.98, rake: 0.62, forkLen: 0.95,
    barUp: 0.14, barBack: -0.2, barW: 0.86, head: 'round', headS: 1.3, fenderW: 0.2,
    seatY: 0.68, seatZ: -0.3, seatL: 0.78,
    tank: {y: 0.9, z: 0.28, w: 0.38, h: 0.28, l: 0.55},
    tail: {y: 0.74, z: -1.3},
    peg: {x: 0.28, y: 0.4, z: 0.08},
    exhaust: [{x: 0.22, y: 0.34, z: -0.45, len: 1.2}, {x: -0.22, y: 0.4, z: -0.45, len: 1.2}],
    seat: {x: 0, y: -0.27, z: -0.3, s: 0.95},
    collisionHalfWidth: 0.56, collisionHalfLength: 1.6, collisionCenterZ: -0.12,
    collisionRadius: 1.25, bodyRadius: 1.0, riderLean: 0,
    driveSpeed: [17, 23], accel: 12, brake: 28, lean: 4.5, turnRate: 2.6, beamPower: 24
  },
  supermoto: {
    R: 0.32, W: 0.14, Wr: 0.2, wb: 0.72, rake: 0.38, forkLen: 0.95,
    barUp: 0.1, barBack: -0.06, barW: 0.8, head: 'mask',
    fenderUp: 0.3, goldForks: true, handGuards: true,
    seatY: 0.92, seatZ: -0.32, seatL: 0.72,
    tank: {y: 1.06, z: 0.28, w: 0.28, h: 0.18, l: 0.5},
    tail: {y: 0.98, z: -0.72},
    peg: {x: 0.26, y: 0.62, z: -0.08},
    exhaust: [{x: 0.2, y: 0.78, z: -0.35, len: 0.55}],
    seat: {x: 0, y: -0.05, z: -0.32, s: 0.95},
    collisionHalfWidth: 0.55, collisionHalfLength: 1.15,
    collisionRadius: 1.1, bodyRadius: 0.9, riderLean: 0.18,
    // la piu' veloce di tutte (supercar nel traffico: 35-47)
    driveSpeed: [46, 58], accel: 30, brake: 40, lean: 8.5, turnRate: 3.6, beamPower: 24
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
// Ritorna le coordinate (in spazio chassis) di cannotto e manopole.
function addBikeFork(pivot, spec, m, u) {
  const A = m.A;
  const {R, rake, forkLen: L, wb} = spec;
  const c = Math.cos(rake), s = Math.sin(rake);
  const topY = L * c, topZ = -L * s;

  [-1, 1].forEach(sd => {
    const leg = new THREE.Mesh(vBox(0.05, L, 0.05), m.forkMat);
    leg.position.set(sd * 0.11, topY / 2, topZ / 2);
    leg.rotation.x = -rake;                      // la cima va indietro
    pivot.add(leg);
  });
  vb(pivot, A.darkSteel, 0.3, 0.05, 0.1, 0, topY, topZ, false);                       // piastra
  vb(pivot, m.accentMat, spec.fenderW || 0.12, 0.035, spec.R * 1.5, 0, R + (spec.fenderUp || 0.06), 0.04, false); // parafango

  // manubrio
  const by = topY + spec.barUp, bz = topZ + spec.barBack, bw = spec.barW;
  if (spec.barUp > 0.06) {
    [-1, 1].forEach(sd => vTube(pivot, A.black, sd * 0.1, topY, topZ, sd * 0.1, by, bz, 0.035));
  }
  vb(pivot, A.black, bw, 0.035, 0.035, 0, by, bz, false);
  [-1, 1].forEach(sd => {
    vb(pivot, A.rubber, 0.12, 0.05, 0.05, sd * (bw / 2 - 0.04), by, bz, false);       // manopole
    if (spec.mirrors !== false) {
      vTube(pivot, A.black, sd * (bw / 2 - 0.08), by, bz, sd * (bw / 2 - 0.12), by + 0.16, bz - 0.04, 0.02);
      vb(pivot, A.black, 0.12, 0.08, 0.02, sd * (bw / 2 - 0.14), by + 0.2, bz - 0.05, false);
    }
    if (spec.handGuards) vb(pivot, m.accentMat, 0.03, 0.12, 0.16, sd * (bw / 2 + 0.01), by + 0.05, bz + 0.06, false);
  });

  // faro
  if (spec.head === 'round') {
    const hs = spec.headS || 1;
    const shell = new THREE.Mesh(A.sphere, A.chrome);
    shell.scale.set(0.16 * hs, 0.16 * hs, 0.12 * hs);
    shell.position.set(0, topY - 0.03, topZ + 0.14);
    const bulb = new THREE.Mesh(A.sphere, m.hlMat);
    bulb.scale.set(0.12 * hs, 0.12 * hs, 0.06 * hs);
    bulb.position.set(0, topY - 0.03, topZ + 0.14 + 0.09 * hs);
    pivot.add(shell, bulb);
    u.headlightBulbs.push(bulb);
  } else if (spec.head === 'cowl') {
    vb(pivot, m.bodyMat, 0.5, 0.3, 0.25, 0, topY + 0.05, topZ + 0.12);
    u.headlightBulbs.push(vb(pivot, m.hlMat, 0.2, 0.13, 0.04, 0, topY + 0.04, topZ + 0.26, false));
  } else if (spec.head === 'mask') {
    vb(pivot, m.bodyMat, 0.36, 0.3, 0.06, 0, topY + 0.02, topZ + 0.12);
    u.headlightBulbs.push(vb(pivot, m.hlMat, 0.22, 0.12, 0.04, 0, topY + 0.04, topZ + 0.16, false));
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

  // --- forcellone posteriore ---
  [-1, 1].forEach(sd =>
    vb(chassis, A.darkSteel, 0.07, 0.08, wb - 0.1, sd * (spec.Wr / 2 + 0.07), R + 0.02, -(wb + 0.1) / 2, false));

  // --- scarichi ---
  spec.exhaust.forEach(e => {
    const ex = new THREE.Mesh(A.cyl, A.chrome);
    ex.scale.set(0.055, e.len, 0.055);
    ex.rotation.x = Math.PI / 2;
    ex.position.set(e.x, e.y, e.z);
    chassis.add(ex);
  });

  const sy = spec.seatY, sz = spec.seatZ;

  if (type !== 'scooter') {
    // --- telaio ---
    vTube(chassis, A.darkSteel, 0, rig.headY, rig.headZ, 0, R + 0.2, 0.25, 0.07);
    vTube(chassis, A.darkSteel, 0, rig.headY - 0.05, rig.headZ - 0.02, 0, sy - 0.08, sz + 0.3, 0.06);
    vTube(chassis, A.darkSteel, 0, R + 0.2, 0.25, 0, R + 0.1, -0.35, 0.07);
    vTube(chassis, A.darkSteel, 0, sy - 0.08, sz + 0.3, 0, sy - 0.06, sz - 0.3, 0.05);
    vTube(chassis, A.darkSteel, 0, R + 0.1, -0.35, 0, sy - 0.08, sz - 0.1, 0.05);

    // --- motore, serbatoio, sella ---
    vb(chassis, A.darkSteel, 0.36, 0.38, 0.5, 0, R + 0.2, 0);
    vb(chassis, A.trim, 0.3, 0.2, 0.3, 0, R + 0.48, 0.22);
    const tk = spec.tank;
    vb(chassis, bodyMat, tk.w, tk.h, tk.l, 0, tk.y, tk.z);
    vb(chassis, A.interior, 0.3, 0.1, spec.seatL, 0, sy, sz);

    // --- parafango posteriore, codino, targa, fanalino ---
    const t = spec.tail;
    vb(chassis, accentMat, spec.Wr + (spec.fenderW ? 0.12 : 0.06), 0.03, spec.fenderW ? 0.9 : 0.6, 0, R * 2 + 0.06, -wb - 0.05, false);
    vb(chassis, bodyMat, 0.22, 0.1, 0.5, 0, t.y, t.z);
    vb(chassis, brakeMat, 0.2, 0.06, 0.04, 0, t.y, t.z - 0.26, false);
    vb(chassis, A.plate, 0.26, 0.15, 0.02, 0, t.y - 0.14, t.z - 0.27, false);

    // --- pedane ---
    const p = spec.peg;
    [-1, 1].forEach(sd => {
      vb(chassis, A.chrome, 0.1, 0.03, 0.14, sd * p.x, p.y, p.z, false);
      vTube(chassis, A.darkSteel, sd * 0.08, p.y - 0.06, p.z, sd * p.x, p.y - 0.01, p.z, 0.035); // staffa
    });
  }

  // --- dettagli per tipo ---
  if (type === 'scooter') {
    vb(chassis, accentMat, 0.38, 0.06, 0.48, 0, spec.peg.y - 0.03, 0.08);       // pedana
    vb(chassis, A.darkSteel, 0.22, 0.14, 0.4, 0, spec.peg.y - 0.12, 0.04);      // sottopedana
    const shield = vb(chassis, bodyMat, 0.44, 0.5, 0.08, 0, 0.6, 0.38);         // scudo
    shield.rotation.x = -0.25;
    vb(chassis, bodyMat, 0.4, 0.14, 0.55, 0, 0.65, -0.5);                       // gobba posteriore
    [-1, 1].forEach(sd => vb(chassis, bodyMat, 0.07, 0.3, 0.6, sd * 0.19, 0.46, -0.48));
    vb(chassis, A.darkSteel, 0.12, 0.28, 0.5, -0.17, 0.3, -0.4);                // gruppo CVT
    vb(chassis, A.interior, 0.38, 0.1, spec.seatL, 0, spec.seatY, spec.seatZ);  // sella
    vb(chassis, accentMat, 0.38, 0.28, 0.4, 0, 0.98, -0.82);                    // bauletto
    vb(chassis, brakeMat, 0.22, 0.07, 0.04, 0, 0.64, -0.82, false);
    vb(chassis, A.plate, 0.26, 0.15, 0.02, 0, 0.5, -0.84, false);
  }

  if (type === 'cruiser') {
    vb(chassis, A.chrome, 0.3, 0.14, 0.28, 0, R + 0.5, 0.28);                   // teste motore
    [-1, 1].forEach(sd => vb(chassis, A.chrome, 0.12, 0.26, 0.14, sd * 0.1, R + 0.4, 0.14));
    vTube(chassis, A.chrome, 0, 0.8, -0.7, 0, 1.28, -0.78, 0.03);               // sissy bar
    vb(chassis, A.interior, 0.26, 0.1, 0.1, 0, 1.28, -0.8, false);
    [-1, 1].forEach(sd => vb(chassis, accentMat, 0.12, 0.03, 0.34,
      sd * spec.peg.x, spec.peg.y - 0.025, spec.peg.z, false));                 // pedane
  }

  if (type === 'naked') {
    [-1, 1].forEach(sd => {
      vb(chassis, accentMat, 0.12, 0.34, 0.36, sd * 0.2, R + 0.54, 0.18);
      vb(chassis, bodyMat, 0.08, 0.22, 0.28, sd * 0.2, R + 0.55, -0.3);
    });
  }

  if (type === 'supermoto') {
    [-1, 1].forEach(sd => {
      vb(chassis, bodyMat, 0.1, 0.3, 0.42, sd * 0.17, 1.0, 0.36);               // convogliatori
      vb(chassis, A.plate, 0.02, 0.2, 0.24, sd * 0.15, 0.98, -0.5, false);      // portanumero
    });
    vTube(chassis, forkMat, 0, R + 0.6, -0.3, 0, R + 0.12, -0.55, 0.06);        // mono posteriore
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
  // moltiplicatore per la velocita' massima quando la guida il giocatore
  u.topSpeedMult = type === 'supermoto' ? 1.9 : 1;
  if (type === 'cruiser') u.commandMaxKmh = 130;
  if (type === 'naked') u.commandMaxKmh = 130;

  scene.add(group);
  return group;
}

// Supermoto guidabile dal giocatore
function buildSupermoto(colorHex = 0xff6a00) {
  const g = buildMotorcycle(colorHex, 'supermoto');
  g.userData.playerDrivable = true;
  return g;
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
    seatY: 1.04,
    seat: {x: 0, y: 0.6, z: -0.28, s: 0.92},
    peg: {x: 0.4, y: 0.58, z: 0.02},
    riderLean: 0.26,
    collisionHalfWidth: 1.08,
    collisionHalfLength: 1.42,
    collisionRadius: 1.8,
    bodyRadius: 1.25,
    driveSpeed: [12, 16]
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
  u.wheels.forEach((spin, i) => {
    const side = Math.sign(positions[i][0]);
    for (let k = 0; k < 12; k++) {
      const angle = k * Math.PI / 6;
      [-1, 1].forEach(half => {
        const a = angle + (half > 0 ? Math.PI / 14 : 0);
        const r = wheelRadius - 0.012;
        const knob = new THREE.Mesh(vBox(wheelWidth * 0.52, 0.045, 0.085), A.rubber);
        knob.position.set(half * wheelWidth * 0.26, Math.cos(a) * r, Math.sin(a) * r);
        knob.rotation.set(a, half * 0.3, 0);
        spin.add(knob);
      });
    }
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
      // parafango arcuato, con striscia e paraspruzzi
      shell('fender', bodyMat, [
        [-0.47, 0.64], [-0.3, 0.83], [0.28, 0.83], [0.49, 0.69],
        [0.47, 0.645], [0.26, 0.775], [-0.27, 0.775], [-0.43, 0.61]
      ], 0.46, side * wheelX, 0, z);
      box(A.plate, 0.07, 0.014, 0.52, side * (wheelX + 0.06), 0.838, z - 0.01);
      box(accentMat, 0.05, 0.04, 0.56, side * (wheelX + 0.22), 0.815, z - 0.01);
      tube(A.black, [side * 0.28, 0.76, z], [side * 0.56, 0.79, z], 0.07);
      box(A.black, 0.4, 0.2, 0.03, side * wheelX, 0.55, z - 0.46);
      // frecce (davanti) e catarifrangenti (dietro)
      box(front ? A.amber : brakeMat, 0.11, 0.05, 0.03,
        side * (wheelX + 0.14), 0.675, z + (front ? 0.49 : -0.47));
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
    box(A.plate, 0.012, 0.07, 0.34, side * 0.286, 0.88, -0.32);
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
  shell('nose', bodyMat, [
    [0.56, 0.74], [1.17, 0.74], [1.2, 0.93], [0.98, 1.03], [0.56, 1.07]
  ], 0.64);
  shell('tank', bodyMat, [
    [0.1, 0.9], [0.66, 0.9], [0.6, 1.09], [0.36, 1.21], [0.13, 1.11]
  ], 0.42);
  shell('tail', bodyMat, [
    [-1.14, 0.8], [-0.6, 0.75], [-0.6, 0.99], [-1.02, 1.03], [-1.19, 0.94]
  ], 0.64);
  shell('seat', A.interior, [
    [-0.92, 0.97], [0.12, 0.96], [0.19, 1.07], [-0.02, spec.seatY + 0.06],
    [-0.7, spec.seatY + 0.06], [-0.95, 1.14]
  ], 0.38);
  box(A.trim, 0.39, 0.014, 0.03, 0, 1.105, -0.58);                       // cucitura sella
  box(A.chrome, 0.12, 0.025, 0.1, 0, 1.2, 0.34);                         // tappo serbatoio
  // fascia sportiva sul muso e sul serbatoio
  [-1, 1].forEach(side => {
    tube(A.plate, [side * 0.1, 1.072, 0.58], [side * 0.1, 1.035, 0.97], 0.04);
    box(accentMat, 0.012, 0.07, 0.4, side * 0.325, 0.87, 0.82);
  });

  // fari anteriori "cattivi" nella mascherina
  box(A.black, 0.6, 0.15, 0.04, 0, 0.84, 1.19);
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
    const guard = box(bodyMat, 0.18, 0.11, 0.035, side * 0.4, grip.y + 0.005, grip.z + 0.13);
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
  u.topSpeedMult = 1;
  u.commandMaxKmh = 80;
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
const RIDER_SHOE_Y = 0.285;   // dal ginocchio al centro della scarpa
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

// riporta il personaggio in piedi (quando scende, viene espulso o va in auto)
function resetRiderPose(rider) {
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
      const shoe = knee.children[knee.children.length - 1];
      rememberRiderPart(rider, shoe);
      const thigh = -knee.position.y;
      // se la pedana e' lontana la gamba si allunga leggermente
      const stretch = Math.max(1, Math.min(1.2,
        foot.distanceTo(leg.position) / ((thigh + RIDER_SHOE_Y) * 0.95)));
      leg.scale.setScalar(stretch);
      solveRiderLimb(leg, knee, thigh * stretch, RIDER_SHOE_Y * stretch,
        foot, new THREE.Vector3(sd * 0.25, 0.4, 1));
      // scarpa sempre piatta sulla pedana
      shoe.quaternion.copy(leg.quaternion).multiply(knee.quaternion).conjugate();
      shoe.quaternion.multiply(rider.quaternion.clone().conjugate());
      shoe.position.set(0, -RIDER_SHOE_Y, 0);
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
  const neckY = limbs.leftArm.position.y + 0.08;
  const tilt = -lean * 0.75;
  rider.children.forEach(part => {
    if (part.position.y <= neckY) return;
    rememberRiderPart(rider, part);
    const dy = part.position.y - neckY, dz = part.position.z;
    part.position.y = neckY + dy * Math.cos(tilt) - dz * Math.sin(tilt);
    part.position.z = dy * Math.sin(tilt) + dz * Math.cos(tilt);
    part.rotation.x += tilt;
  });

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
  if (seat) {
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
    player.position.set(0, 0.7, 0.1);
    player.scale.set(1.12, 1.12, 1.12);
  } else {
    throw new Error(`Missing driver seat for vehicle type "${vehicle.userData.vehicleType || 'unknown'}"`);
  }
  player.rotation.set(0, 0, 0);
  const limbs = player.userData.limbs;
  if (limbs) {
    ['leftLeg', 'rightLeg', 'leftArm', 'rightArm'].forEach(key => {
      if (limbs[key]) limbs[key].visible = false;
    });
  }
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
  (vehicle.userData.ownedMaterials || []).forEach(m => m.dispose());
  vehicle.userData.ownedMaterials = [];
}

function removeDestroyedVehicles() {
  const now = clock.elapsedTime;
  const wreckLifetime = 5;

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

  // --- telaio e cofano ---
  vb(tractor, bodyDarkMat, 2.5, 0.55, 2.35, 0, 1.25, -0.25);
  vb(tractor, bodyMat, 2.5, 0.45, 1.0, 0, 1.7, 0.45);
  vb(tractor, bodyMat, 2.5, 0.45, 0.55, 0, 1.7, -1.1);

  // --- struttura cabina ---
  [[-1.11, 0.72], [1.11, 0.72], [-1.11, -1.12], [1.11, -1.12]].forEach(([x, z]) =>
    vb(tractor, bodyMat, 0.28, 1.65, 0.42, x, 2.4, z));
  vb(tractor, bodyMat, 2.5, 0.42, 2.35, 0, 3.12, -0.2);
  vb(tractor, trim, 2.48, 0.18, 2.38, 0, 3.38, -0.2);
  // deflettore sul tetto + luci di posizione
  vb(tractor, bodyMat, 2.3, 0.45, 0.5, 0, 3.7, -0.9);
  [-0.7, 0, 0.7].forEach(x => vb(tractor, amber, 0.2, 0.1, 0.1, x, 3.5, 0.95, false));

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
  vb(tractor, chrome, 1.8, 0.78, 0.12, 0, 1.72, 1.48);
  vb(tractor, black, 1.5, 0.56, 0.08, 0, 1.72, 1.56);
  for (let i = -4; i <= 4; i++) vb(tractor, chrome, 0.045, 0.48, 0.04, i * 0.17, 1.72, 1.61, false);
  vb(tractor, chrome, 0.38, 0.16, 0.05, 0, 1.72, 1.66, false);

  // --- paraurti, fari ---
  vb(tractor, trim, 2.6, 0.3, 0.5, 0, 0.92, 1.55);
  vb(tractor, chrome, 2.25, 0.1, 0.5, 0, 1.04, 1.73);
  [[-0.78, 1.72, 1.59, 0.52, 0.3], [0.78, 1.72, 1.59, 0.52, 0.3], [-0.94, 1.18, 1.62, 0.24, 0.17], [0.94, 1.18, 1.62, 0.24, 0.17]]
    .forEach(([x, y, z, w, h]) => u.headlightBulbs.push(vb(tractor, hlMat, w, h, 0.1, x, y, z, false)));
  vb(tractor, plate, 0.55, 0.14, 0.02, 0, 0.92, 1.82, false);

  // --- specchi, pedane, serbatoi, fumaioli ---
  [-1, 1].forEach(s => {
    vb(tractor, trim, 0.12, 0.12, 0.7, s * 1.43, 2.48, 0.65);
    vb(tractor, black, 0.2, 0.38, 0.14, s * 1.57, 2.6, 0.68);
    vb(tractor, trim, 0.3, 0.18, 1.55, s * 1.3, 0.98, -0.3);
    const tank = new THREE.Mesh(A.cyl, chrome);
    tank.scale.set(0.28, 1.55, 0.28);
    tank.rotation.z = Math.PI / 2;
    tank.position.set(s * 1.3, 0.92, -0.72);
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
  fifth.rotation.x = Math.PI / 2;
  fifth.position.set(0, 1.2, -1.7);
  chassis.add(fifth);

  // --- rimorchio ---
  vb(trailer, darkSteel, 2.45, 0.28, 6.8, 0, 0.86, -5.05);
  vb(trailer, bodyMat, 2.72, 2.45, 6.7, 0, 2.05, -5.0);
  vb(trailer, bodyDarkMat, 2.76, 0.32, 6.78, 0, 0.95, -5.0);
  vb(trailer, trim, 2.8, 0.18, 6.85, 0, 3.34, -5.0);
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
  const doors = createDoors(2.8, 2.4, 3.0, bodyDarkMat.color.getHex(), {x: 1.27, y: 2.0, z: 0.85, h: 1.55, l: 1.3});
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
  const g = new THREE.Group();
  const colors = [0xffa500, 0x66cc66, 0xcc6699, 0xffffff, 0x999999, 0x00cccc];
  // pelle, capelli e pantaloni arrivano da actors.js: l'aspetto va scelto
  // PRIMA di arti e volto, cosi' testa e mani hanno lo stesso colore
  const look = randomCharacterLook();
  g.userData.look = look;
  g.userData.isCivilian = true;
  const mat = new THREE.MeshStandardMaterial({color: colors[Math.floor(Math.random() * colors.length)]});
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.6, 8), mat);
  body.position.y = 1.15;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 8, 8),
    new THREE.MeshStandardMaterial({color: look.skin})
  );
  head.position.y = 1.62;
  g.add(body, head);
  addHumanoidLimbs(g, mat, 1.1);
  g.userData.seated = true;
  g.userData.limbs.leftLeg.visible = false;
  g.userData.limbs.rightLeg.visible = false;
  g.userData.limbs.leftArm.visible = false;
  g.userData.limbs.rightArm.visible = false;
  addSimpleFace(g, 1.62, 0.86);     // aggiunge anche i capelli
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
  if (type === 'supercar') return buildSupercar(color);
  if (type === 'truck') return buildClosedTruck(color);
  if (type === 'quad') return buildQuad(color);
  if (BIKE_TYPES[type]) return buildMotorcycle(color, type);
  return buildVehicle(color, type);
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
        if (isTruck) {
          driver.position.set(0, 0.7, 0.1);
          driver.scale.set(1.12, 1.12, 1.12);
        } else {
          const seat = v.userData.seat;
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
      v.userData.driveSpeed = type === 'supercar' ? 35 + Math.random() * 12
        : isTruck ? 12 + Math.random() * 4
        : type === 'suv' ? 17 + Math.random() * 7
        : 18 + Math.random() * 8;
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