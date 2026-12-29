// STAR CITY TRAILER — regia automatica sopra il codice reale del gioco
// VERSIONE OTTIMIZZATA: niente mix-blend-mode, un solo overlay vignetta+color grade,
// risoluzione di rendering adattiva, trail senza shift() per frame,
// poliziotti spawnati uno per fotogramma, project() senza allocazioni, pre-compilazione shader.
(() => {
const $ = id => document.getElementById(id);
const TRAILER_SEEN_KEY = 'starcityTrailerSeen';
const START_AFTER_TRAILER_KEY = 'starcityStartAfterTrailerReload';
// Metti true SOLO se il logo ha sfondo nero e non puoi renderlo trasparente (pesa molto sul GPU)
const LOGO_BLEND = false;
if (localStorage.getItem(TRAILER_SEEN_KEY) === 'true') {
  sessionStorage.removeItem('starcityStartAfterTrailer');
  const startAfterReset = sessionStorage.getItem(START_AFTER_TRAILER_KEY) === 'true';
  sessionStorage.removeItem(START_AFTER_TRAILER_KEY);
  if (startAfterReset) $('start-btn').click();
  return;
}
if (location.hash === '#play') {
  localStorage.setItem(TRAILER_SEEN_KEY, 'true');
  history.replaceState(null, '', location.pathname + location.search);
  return;
}
const bc = (i, j) => ({x: -CITY_HALF + i * BLOCK_SIZE + BLOCK_SIZE / 2, z: -CITY_HALF + j * BLOCK_SIZE + BLOCK_SIZE / 2});
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const lerp = (a, b, u) => a + (b - a) * u;
const ease = u => u * u * (3 - 2 * u);
let T = 0, cur = -1, S = {}, tScale = 1, tTarget = 1, slowUntil = 0, driving = false, pi = 0, stuck = 0, started = false;
let lastNow = 0, rdt = 0.016, spawnQ = 0, goQ = 0, lgOn = false, rollS = 0, lastVig = -1;
let menuUp = false, audioOrig = null;
let px, pz, Fx, Fz, Rx, Rz, sp;
let trimC = 0;
const trail = [];
const ring = [{x: 50, z: 0}, {x: 50, z: 50}, {x: 0, z: 50}, {x: 0, z: 0}];
const _v = new THREE.Vector3(); // vettore riusato (niente clone() a ogni frame)

// --- risoluzione di rendering adattiva ---------------------------------
let fAvg = 16, adaptPR = 1, lastPr = 0, origPR = 1, adaptOn = false;
function adaptInit() {
  try {
    origPR = renderer.getPixelRatio();
    adaptPR = Math.min(origPR, 1.5);
    if (adaptPR !== origPR) renderer.setPixelRatio(adaptPR);
    adaptOn = true;
  } catch (e) {adaptOn = false;}
}
function adaptRes(now) {
  if (!adaptOn || T < 1.5) return;
  fAvg += (rdt * 1000 - fAvg) * 0.06;
  if (now - lastPr < 0.8) return;
  if (fAvg > 24 && adaptPR > 0.6) {
    adaptPR = Math.max(0.6, adaptPR - 0.15);
    try {renderer.setPixelRatio(adaptPR);} catch (e) {adaptOn = false;}
    lastPr = now;
    fAvg = 16; // dà tempo alla nuova risoluzione di stabilizzarsi
  }
}
function adaptRestore() {
  if (!adaptOn) return;
  adaptOn = false;
  try {renderer.setPixelRatio(origPR);} catch (e) {}
}

// --- camera: ogni inquadratura imposta un bersaglio, poi viene ammorbidito ---
const tpos = new THREE.Vector3(), tlook = new THREE.Vector3(), tup = new THREE.Vector3(0, 1, 0);
const cpos = new THREE.Vector3(), clook = new THREE.Vector3();
let tfov = 65, cfov = 65;
const set = (x, y, z, lx, ly, lz, fov) => {tpos.set(x, y, z); tlook.set(lx, ly, lz); tfov = fov || 65;};
const wob = (f, s) => Math.sin(T * f + s) + 0.5 * Math.sin(T * f * 2.31 + s * 1.7);

function applyCam(lag, roll, punch, amp) {
  if (S.first || !lag) {cpos.copy(tpos); clook.copy(tlook); cfov = tfov; S.first = false;}
  else {
    const a = 1 - Math.exp(-rdt / lag);
    cpos.lerp(tpos, a); clook.lerp(tlook, a); cfov += (tfov - cfov) * a;
  }
  camera.position.copy(cpos);
  if (amp) {
    camera.position.x += amp * wob(7, 0);
    camera.position.y += amp * 0.7 * wob(9, 2.1);
    camera.position.z += amp * wob(6.3, 4.2);
  }
  keepCameraOutside();
  camera.up.copy(tup); camera.lookAt(clook); camera.up.set(0, 1, 0);
  if (roll) camera.rotateZ(roll);
  camera.fov = cfov + punch; camera.updateProjectionMatrix();
}

const insideBuilding = (x, y, z) => buildingsAABB.some(b =>
  x > b.minX - 0.4 && x < b.maxX + 0.4 && z > b.minZ - 0.4 && z < b.maxZ + 0.4 && y < (b.maxY ?? Infinity));
function keepCameraOutside() {
  const p = camera.position;
  let free = 1;
  for (let k = 1; k <= 24; k++) {
    _v.copy(clook).lerp(p, k / 24);
    if (insideBuilding(_v.x, _v.y, _v.z)) {free = Math.max(0.15, (k - 1) / 24); break;}
  }
  if (free < 1) p.lerp(clook, 1 - free);
}

const trailAt = age => {
  const target = T - age;
  for (let i = trail.length - 1; i >= 0; i--) if (trail[i].t <= target) return trail[i];
  return null;
};

// --- shot library ---------------------------------------------------
const chase = (d, y, sd, fov) => () => set(px - Fx * d + Rx * sd, y, pz - Fz * d + Rz * sd, px + Fx * 8, 1.2, pz + Fz * 8, fov + sp * 0.25);
const front = (d, y, sd, fov) => () => set(px + Fx * d + Rx * sd, y, pz + Fz * d + Rz * sd, px, 1, pz, fov + sp * 0.2);
const lowRear = () => set(px - Fx * 4.2 + Rx * 1.8, 0.6, pz - Fz * 4.2 + Rz * 1.8, px - Fx * 0.5, 0.5, pz - Fz * 0.5, 78);
const hood = () => set(px + Fx * 1.3, 0.85, pz + Fz * 1.3, px + Fx * 22, 1.1, pz + Fz * 22, 84 + sp * 0.35);
const top = () => {
  const th = (T - SHOTS[cur].start) * 0.35, c = Math.cos(th), s = Math.sin(th);
  tup.set(Fx * c - Fz * s, 0, Fx * s + Fz * c);
  set(px - Fx * 6, 44, pz - Fz * 6, px + Fx * 4, 0, pz + Fz * 4, 55);
};
const whoosh = () => {
  S.p = S.p || [px + Fx * 34 + Rx * 9, 1.3, pz + Fz * 34 + Rz * 9];
  set(S.p[0], S.p[1], S.p[2], px, 1, pz, 42);
};
const copCam = () => {
  const m = policeCars[0] && policeCars[0].mesh;
  if (!m) return chase(9, 2.6, 0, 62)();
  const h = m.rotation.y;
  set(m.position.x + Math.sin(h) * 1.4, 1.35, m.position.z + Math.cos(h) * 1.4, px, 1, pz, 70);
};
const orbitCar = (r, y, turns, fov) => u => {
  S.a = S.a === undefined ? Math.atan2(Rz, Rx) : S.a;
  const a = S.a + ease(u) * turns;
  set(px + Math.cos(a) * r, y, pz + Math.sin(a) * r, px, 0.9, pz, fov);
};
const orbitB = (i, j, r, a0, a1, y, ly, fov, r1) => u => {
  const b = bc(i, j), e = ease(u), a = lerp(a0, a1, e), rr = lerp(r, r1 === undefined ? r : r1, e);
  set(b.x + Math.cos(a) * rr, y, b.z + Math.sin(a) * rr, b.x, ly, b.z, fov);
};

const SHOTS = [];
const usedT = [];
const pickTraffic = () => {
  let best = null, bd = 1e9;
  worldVehicles.forEach(v => {
    const w = v.userData;
    if (v === car || !w.hasDriver || w.isWrecked || usedT.includes(v)) return;
    const d = Math.hypot(v.position.x - 25, v.position.z - 25);
    if (d < bd) {bd = d; best = v;}
  });
  return best;
};
const tcam = f => () => {
  if (!S.v) {S.v = pickTraffic(); S.v && usedT.push(S.v);}
  const v = S.v;
  if (!v) return set(25, 30, -30, 25, 0, 25, 60);
  const x = v.position.x, z = v.position.z, h = v.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
  f(x, z, fx, fz, fz, -fx);
};
const followPolice = () => {
  const m = policeCars[0] && policeCars[0].mesh;
  if (!m) return set(POLICE_STATION_POSITION.x, 6, POLICE_STATION_POSITION.z - 30, POLICE_STATION_POSITION.x, 1, POLICE_STATION_POSITION.z, 60);
  const h = m.rotation.y, fx = Math.sin(h), fz = Math.cos(h);
  set(m.position.x - fx * 9 + fz * 2, 2.6, m.position.z - fz * 9 - fx * 2, m.position.x + fx * 6, 1.2, m.position.z + fz * 6, 66);
};
// supercar e polizia escono di scena; il gioco si ferma prima del menu finale
const vanish = () => {
  if (S.vanished) return; S.vanished = true;
  running = false;
  paused = false;
  driving = false;
  Object.keys(keys).forEach(k => {keys[k] = false;});
  state.wanted = 0;
  for (let i = policeCars.length - 1; i >= 0; i--) {removePoliceUnit(policeCars[i]); policeCars.splice(i, 1);}
  for (let i = policeHelicopters.length - 1; i >= 0; i--) {scene.remove(policeHelicopters[i]); policeHelicopters.splice(i, 1);}
  car.visible = false; carSpeed = 0; carDriftVelocity.set(0, 0, 0);
  car.position.set(-(CITY_HALF + 150), 0, -(CITY_HALF + 150));
  // il motore del giocatore tace; il traffico civile resta udibile
  try {
    if (!audioOrig) {
      audioOrig = GameAudio.updateVehicleEngine;
      GameAudio.updateVehicleEngine = c => audioOrig.call(GameAudio, Object.assign({}, c, {mode: 'foot'}));
    }
  } catch (e) {}
  end();
};
const finalTop = () => {
  if (!S.W) {
    let k = pi % 4;
    if (Math.hypot(ring[k].x - px, ring[k].z - pz) < 26) k = (k + 1) % 4;
    const W = ring[k], P = ring[(k + 3) % 4], N = ring[(k + 1) % 4];
    let fx = W.x - P.x, fz = W.z - P.z, l = Math.hypot(fx, fz); fx /= l; fz /= l;
    let ex = N.x - W.x, ez = N.z - W.z; l = Math.hypot(ex, ez); ex /= l; ez /= l;
    S.W = {x: W.x + ex * 10, z: W.z + ez * 10, ux: fz, uz: -fx};
  }
  const w = S.W;
  tup.set(w.ux, 0, w.uz); set(w.x, 40, w.z, w.x, 0, w.z, 60);
  applyCam(0, 0, 0, 0); camera.updateMatrixWorld(true);
  if (S.vanished) return;
  const inF = p => {
    _v.copy(p).project(camera);
    return Math.abs(_v.x) < 1 && Math.abs(_v.y) < 1 && _v.z >= -1 && _v.z <= 1;
  };
  const cIn = inF(car.position);
  if (cIn) S.carSeen = true;
  if (S.carSeen && !cIn && !S.carExited) {
    S.carExited = true;
    driving = false;
    Object.keys(keys).forEach(key => {keys[key] = false;});
    car.visible = false;
    carSpeed = 0;
    carDriftVelocity.set(0, 0, 0);
    car.position.set(-(CITY_HALF + 150), 0, -(CITY_HALF + 150));
  }

  S.polSeen = S.polSeen || new Set();
  S.polExited = S.polExited || new Set();
  const alive = policeCars.filter(unit => !unit.mesh.userData.isWrecked);
  alive.forEach(unit => {
    const policeIn = inF(unit.mesh.position);
    if (policeIn) S.polSeen.add(unit);
    else if (S.polSeen.has(unit)) S.polExited.add(unit);
  });
  const policeExited = alive.every(unit =>
    S.polExited.has(unit) ||
    (!S.polSeen.has(unit) && Math.hypot(unit.mesh.position.x - w.x, unit.mesh.position.z - w.z) > 90)
  );
  if (!S.carExited || !policeExited) {
    S.exitAt = undefined;
    return;
  }
  if (S.exitAt === undefined) S.exitAt = T;
  if (T - S.exitAt >= 1) vanish();
};
const SP = POLICE_STATION_POSITION;
const NEW2 = [
  // 1 · logo su sorvolo della città
  [3.0, u => {const e = ease(u); set(lerp(-130, 60, e), lerp(95, 70, e), lerp(-90, 50, e), 25, 12, 25, 62);}, {day: 0.42}],
  // 2 · piazza centrale
  [1.7, u => {const e = ease(u); set(25, lerp(2.2, 3.6, e), lerp(46, 31, e), 25, 6.5, 9.5, lerp(70, 60, e));}, {}],
  [1.5, orbitB(5, 5, 34, 0.3, 1.3, 4, 3, 64, 26), {}],
  [1.4, u => {const e = ease(u); set(lerp(-25, 75, e), lerp(26, 34, e), lerp(-35, -15, e), 25, 0, 25, 60);}, {}],
  // 3 · grattacieli
  [1.6, orbitB(5, 5, 80, 3.0, 4.3, 42, 15, 58, 66), {}],
  [1.6, u => {const e = ease(u); set(lerp(-90, 110, e), lerp(30, 44, e), lerp(-10, 60, e), 25, 18, 25, 64);}, {}],
  [1.4, u => {const e = ease(u); set(25, lerp(6, 60, e), lerp(-85, -60, e), 25, lerp(16, 10, e), 25, lerp(70, 62, e));}, {}],
  // 4 · il criminale accanto alla supercar
  [1.3, orbitCar(6, 1.5, 0.45, 50), {day: 0.55}],
  [1.2, u => {const e = ease(u), d = lerp(4.4, 2.7, e); set(px + Rx * 3.6 + Fx * d, 1.5, pz + Rz * 3.6 + Fz * d, px + Rx * 2.4, 1.45, pz + Rz * 2.4, lerp(48, 38, e));}, {}],
  [1.0, u => {const e = ease(u); set(px + Fx * 7 + Rx * 4, lerp(0.45, 1.0, e), pz + Fz * 7 + Rz * 4, px + Rx * 1.2, 1.0, pz + Rz * 1.2, 58);}, {}],
  // 5 · traffico (un claxon vero del gioco)
  [1.2, tcam((x, z, fx, fz, rx, rz) => set(x + rx * 7 + fx * 2, 1.1, z + rz * 7 + fz * 2, x + fx * 2, 0.9, z + fz * 2, 56)), {honk: 1, lag: 0.05}],
  [1.2, tcam((x, z, fx, fz, rx, rz) => set(x + fx * 11 + rx * 3, 0.9, z + fz * 11 + rz * 3, x, 0.9, z, 50)), {lag: 0.05}],
  [1.1, tcam((x, z, fx, fz, rx, rz) => set(x - fx * 9 - rx * 2, 7, z - fz * 9 - rz * 2, x + fx * 10, 0, z + fz * 10, 64)), {lag: 0.12}],
  // 6 · la polizia esce dalla centrale
  [1.2, () => set(SP.x, 1.6, SP.z - 28, SP.x, 1.8, SP.z + 3, 52), {station: 1, day: 0.62}],
  [1.0, () => set(SP.x + 34, 12, SP.z - 12, SP.x - 4, 1, SP.z - 14, 58), {}],
  [0.8, followPolice, {lag: 0.1}],
  // 7 · inseguimento
  [1.0, () => set(px + 9, 0.8, pz + 2.5, px, 0.9, pz, 55), {go: 1}],
  [1.3, chase(9, 2.6, 0, 62), {chase: 1, lag: 0.14}],
  [0.9, hood, {chase: 1, lag: 0.05}],
  [1.2, lowRear, {chase: 1, lag: 0.08, ts: 0.6}],
  [1.1, copCam, {chase: 1, lag: 0.08}],
  [1.2, front(7, 1.1, 1.2, 62), {chase: 1, lag: 0.12}],
  [1.1, whoosh, {chase: 1, lag: 0.04}],
  [2.6, front(14, 1.7, 2, 60), {chase: 1, blast: 1, lag: 0.1}],
  // 8 · dall'alto + 9 · freeze
  [1.8, top, {chase: 1, lag: 0.1}],
  [14, finalTop, {chase: 1, final: 1}]
];
SHOTS.length = 0; SHOTS.push(...NEW2);
let acc = 0;
SHOTS.forEach(s => {s.start = acc; acc += s[0];});
const END = acc;
const MAX_TRAILER_DURATION = 40;

// --- pilota automatico ----------------------------------------------
function nearestRing(x, z) {
  const cx = Math.min(50, Math.max(0, x)), cz = Math.min(50, Math.max(0, z));
  if (cx !== x || cz !== z) return {x: cx, z: cz};
  const m = Math.min(x, 50 - x, z, 50 - z);
  if (m === x) return {x: 0, z};
  if (m === 50 - x) return {x: 50, z};
  if (m === z) return {x, z: 0};
  return {x, z: 50};
}

function drive() {
  const t = ring[pi % ring.length], dx = t.x - px, dz = t.z - pz, d = Math.hypot(dx, dz);
  if (d < 11) {pi++; return;}
  const diff = wrap(Math.atan2(dx, dz) - car.rotation.y);
  keys.a = diff > 0.05; keys.d = diff < -0.05;
  keys.shift = Math.abs(diff) > 0.3 && carSpeed > 6;
  const tgt = d < 26 ? 14 : 24;
  keys.w = carSpeed < tgt; keys.s = false; keys[' '] = carSpeed > tgt + 5;
  car.userData.speedMult = 1;
  car.userData.health = Math.max(car.userData.health || 100, 60);
  state.health = 100; state.wanted = 5;
  car.userData.isWrecked = false;
  if (pi >= 1) {
    const q = nearestRing(car.position.x, car.position.z);
    const ex = car.position.x - q.x, ez = car.position.z - q.z, e = Math.hypot(ex, ez);
    const cp = car.position, lim = cp.x > 0 && cp.x < 50 && cp.z > 0 && cp.z < 50 ? 7 : 6.2;
    if (e > lim) {car.position.x = q.x + ex / e * lim; car.position.z = q.z + ez / e * lim;}
    if (e > 0.5 && collidesBuildingForVehicle(car, cp.x + Fx * carSpeed * 0.12, cp.z + Fz * carSpeed * 0.12)) {cp.x -= ex / e * 0.6; cp.z -= ez / e * 0.6;}
  }
  stuck = Math.abs(carSpeed) < 3 ? stuck + rdt : 0;
  if (stuck > 1.2) {
    const r = trailAt(3);
    if (r) {car.position.x = r.x; car.position.z = r.z; car.rotation.y = r.r; carSpeed = 14; carDriftVelocity.set(0, 0, 0);}
    stuck = 0;
  }
}

function snapPolice(force) {
  policeCars.forEach((u, i) => {
    const m = u.mesh; if (m.userData.isWrecked) return;
    const r = trailAt(1.2 + i * 0.75); if (!r) return;
    const d = Math.hypot(m.position.x - px, m.position.z - pz);
    if (force || d > 30) {m.position.set(r.x, 0, r.z); m.rotation.y = r.r; u.state = 'chasing';}
  });
}

function enter(i) {
  const o = SHOTS[i][2]; S = {first: true};
  if (i > 0) {
    // stacchi netti: lampo forte solo sui momenti chiave
    const fl = $('fl'); fl.style.transition = 'none'; fl.style.opacity = o.go || o.blast || o.station ? 0.55 : o.chase ? 0.18 : 0.12;
    requestAnimationFrame(() => {fl.style.transition = 'opacity .3s'; fl.style.opacity = 0;});
  }
  if (o.day !== undefined) dayTime = o.day;
  if (o.go) {
    driving = true; state.wanted = 5; mode = 'car'; mountPlayerInVehicle(car); updatePlayerVisibility();
    policeCars.forEach((p, k) => {const m = p.mesh; if (m.userData.isWrecked) return; m.position.set(px - 14 - k * 7, 0, pz + (k % 2 ? 1.5 : -1.5)); m.rotation.y = Math.PI / 2; p.state = 'chasing';});
    // se non ci sono volanti, ne spawna una per fotogramma (niente blocco unico)
    if (policeCars.length === 0) goQ = 5;
  }
  // le volanti compaiono una per fotogramma: niente scatti nel video
  if (o.station) {state.wanted = 5; spawnQ = 5;}
  if (o.chase) snapPolice(false);
  if (o.blast) {
    const r = trailAt(2.2);
    if (r) explodeDynamite(new THREE.Vector3(r.x, 0, r.z));
    slowUntil = T + 1.4; S.bt = T;
  }
  $('hud').style.display = 'none';
}

function cam() {
  const now = performance.now() / 1000;
  rdt = Math.min(0.05, Math.max(0.001, now - lastNow)); lastNow = now;
  T += rdt;
  if (T >= MAX_TRAILER_DURATION) {vanish(); return;}
  adaptRes(now);
  const c = car.position; px = c.x; pz = c.z;
  Fx = Math.sin(car.rotation.y); Fz = Math.cos(car.rotation.y); Rx = Fz; Rz = -Fx; sp = Math.abs(carSpeed);
  trail.push({t: T, x: px, z: pz, r: car.rotation.y});
  // pulizia a blocchi ogni 30 frame (un solo splice invece di uno shift() per frame)
  if (++trimC % 30 === 0) {
    let k = 0;
    while (k < trail.length && trail[k].t < T - 8) k++;
    if (k) trail.splice(0, k);
  }
  if (spawnQ > 0) {spawnQ--; spawnPoliceCar();}
  if (goQ > 0) {
    const k = 5 - goQ; goQ--;
    spawnPoliceCar(a => ({x: px - 14 - k * 7 - a * 3, z: pz + (k % 2 ? 3 : -3) * 0.5, rot: Math.PI / 2}));
  }
  if (T >= END) {finalTop(); return;}
  const i = SHOTS.findIndex(s => T >= s.start && T < s.start + s[0]);
  if (i !== cur) {cur = i; enter(i);}
  const sh = SHOTS[i], o = sh[2], u = (T - sh.start) / sh[0];

  // rallenty morbido: entra veloce, esce piano
  {
    tTarget = slowUntil > T ? 0.28 : (o.ts || 1);
    tScale += (tTarget - tScale) * (1 - Math.exp(-rdt * (tTarget < tScale ? 14 : 4)));
  }

  tup.set(0, 1, 0);
  if (driving) drive();
  sh[1](u);
  if (o.honk && S.v && !S.honked) {
    S.honked = true;
    try {GameAudio.playVehicleHorn(S.v.position, S.v.userData.vehicleType);} catch (e) {}
  }

  // inclinazione in curva, scossa "a mano" morbida e zoom d'impatto ai tagli
  const still = o.final;
  const rollT = o.chase && !still ? ((keys.a ? 1 : 0) - (keys.d ? 1 : 0)) * 0.05 * Math.min(1, sp / 25) * (keys.shift ? 1.7 : 1) : 0;
  rollS += (rollT - rollS) * (1 - Math.exp(-rdt / 0.18));
  const amp = still ? 0 : (o.chase ? 0.03 + sp * 0.0022 : 0.008) + (S.bt !== undefined ? 0.6 * Math.exp(-(T - S.bt) * 2.5) : 0);
  const punch = still ? 0 : (o.chase ? 10 : 4) * Math.exp(-(T - sh.start) * 8);
  applyCam(o.lag || 0, rollS, punch, amp);

  const on = T > 0.3 && T < 2.8;
  if (on !== lgOn) {
    lgOn = on;
    const lg = $('lg'); lg.style.opacity = on ? 1 : 0;
    if (on) lg.style.transform = 'translate(-50%,-50%) scale(1)';
  }
  // la vignetta cambia opacità solo a scatti ≥ 0.05 (meno ricomposizioni a schermo intero)
  const vig = o.chase ? 0.45 + Math.min(0.45, sp / 70) : 0.4;
  if (Math.abs(vig - lastVig) > 0.05) {lastVig = vig; $('vig').style.opacity = vig;}
}

function end() {
  if (S.ended) return; S.ended = true;
  localStorage.setItem(TRAILER_SEEN_KEY, 'true');
  unblockTrailerInput();
  menuUp = true;
  paused = false;
  if (document.pointerLockElement) document.exitPointerLock();
  document.body.classList.remove('playing', 'paused');
  $('skipx').style.display = 'none';
  document.body.insertAdjacentHTML('beforeend', `<img id='lg2' src='images/starcitynobg.png' alt='Star City' style='position:fixed;top:11vh;left:50%;transform:translateX(-50%);width:min(44vw,400px);${LOGO_BLEND ? 'mix-blend-mode:screen;' : ''}z-index:63;pointer-events:none'>`);
  const ov = $('start-overlay'), sb = $('start-btn');
  document.head.insertAdjacentHTML('beforeend', '<style id="trailer-menu-styles">#start-overlay{background:transparent!important;z-index:64!important}#start-overlay .brand-logo{visibility:hidden}</style>');
  sb.innerHTML = '<span>▶</span> INIZIA A GIOCARE';
  const startAfterReset = event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    sessionStorage.setItem(START_AFTER_TRAILER_KEY, 'true');
    location.reload();
  };
  sb.addEventListener('click', startAfterReset, true);
  ov.style.display = 'flex';
  requestAnimationFrame(() => {
    const r = ov.querySelector('.brand-logo').getBoundingClientRect(), l = $('lg2');
    if (!r.width) return;
    l.style.width = r.width + 'px'; l.style.left = (r.left + r.width / 2) + 'px'; l.style.top = (r.top - innerHeight * 0.05) + 'px';
  });
}

function start() {
  if (started) return; started = true;
  Object.keys(keys).forEach(key => {keys[key] = false;});
  mouseHeld = false;
  aiming = false;
  if (document.pointerLockElement) document.exitPointerLock();
  // #cg è stato fuso dentro #vig: un solo layer a schermo intero invece di due
  document.body.insertAdjacentHTML('beforeend', `<style id="trailer-styles">
    #hud,#workshop-prompt,#busted-overlay,#pause-overlay,#workshop-hud,#hud #controls-hint,#hud #inventory-bar,#hud #weapon-wheel,#hud #command-console,#hud #pause-button,#hud #mobile-controls,#hud .version-label,#hud #weapon-wrap,#hud #lock-hint,#hud #crosshair,#hud #mission-text,#hud #toast,#hud #mode-badge,#hud #debug-panel{display:none!important}
    .tb{position:fixed;left:0;right:0;height:9vh;background:#000;z-index:60;pointer-events:none}
    #fl{position:fixed;inset:0;background:#fff;opacity:0;z-index:61;pointer-events:none}
    #vig{position:fixed;inset:0;background:radial-gradient(ellipse at center,transparent 52%,rgba(0,0,0,.6) 100%),linear-gradient(180deg,rgba(20,60,130,.10),rgba(0,0,0,0) 45%,rgba(255,120,40,.08));opacity:.4;transition:opacity .4s;z-index:58;pointer-events:none}
    #lg{${LOGO_BLEND ? 'mix-blend-mode:screen;' : ''}position:fixed;left:50%;top:50%;width:min(60vw,520px);transform:translate(-50%,-50%) scale(1.12);opacity:0;transition:opacity .6s,transform 3.4s cubic-bezier(.2,.7,.2,1);z-index:62;pointer-events:none}
    #cap{position:fixed;left:0;right:0;bottom:14vh;text-align:center;color:#fff;font:900 clamp(18px,4.5vw,44px) 'Segoe UI',Arial,sans-serif;letter-spacing:.18em;z-index:62;pointer-events:none}
    #skipx{display:none;position:fixed;top:calc(env(safe-area-inset-top,0px) + 5px);right:calc(env(safe-area-inset-right,0px) + 12px);z-index:90;width:40px;height:40px;border-radius:50%;border:2px solid rgba(255,255,255,.85);background:rgba(0,0,0,.55);color:#fff;font:700 20px/1 Arial,sans-serif;padding:0;cursor:pointer}
    #trailer-input-shield{position:fixed;inset:0;z-index:89;background:transparent;pointer-events:auto;touch-action:none}
    @media (hover:none) and (pointer:coarse){#skipx{display:block}}
  </style><button id="skipx" aria-label="Salta il trailer">✕</button><div id="vig"></div><div class="tb" style="top:0"></div><div class="tb" style="bottom:0"></div><div id="fl"></div>
  <img id="lg" src="images/starcitynobg.png" alt="Star City"><div id="cap"></div><div id="trailer-input-shield" aria-hidden="true"></div>`);
  TRAILER_INPUT_EVENTS.forEach(type => window.addEventListener(type, blockTrailerInput, {capture: true, passive: false}));

  const _dv = damageVehicle, _bv = breakVehicle, _rb = registerBuildingImpact;
  damageVehicle = (v, a) => {if (v !== car) _dv(v, a);};
  breakVehicle = v => {if (v !== car) _bv(v);};
  registerBuildingImpact = (v, ...a) => {if (v !== car) _rb(v, ...a);};
  Crash.impact = () => {};
  const graphics = getGraphicsSettings;
  getGraphicsSettings = () => Object.assign({}, graphics(), {effectLights: false});
  gearbox.manual = false;
  // un errore nella regia non deve congelare il rendering
  updateCamera = () => {
    try {cam();} catch (e) {console.error('Trailer:', e); skip();}
  };
  checkBusted = () => {}; updateWantedDecay = () => {}; showToast = () => {};
  // finché il trailer gira, blur / uscita dal pointer lock non devono mettere il gioco in pausa
  togglePause = () => {};
  const gd = clock.getDelta.bind(clock); clock.getDelta = () => gd() * tScale;

  spawnCivilianCars(1, () => ({x: -20, z: 2.5, rot: Math.PI / 2}), 'supercar', false);
  car = worldVehicles[worldVehicles.length - 1];
  carSpeed = 0; mode = 'foot';
  car.rotation.y = Math.PI / 2; car.position.set(-20, 0, 2.5);
  player.position.x = -20; player.position.z = 0.1; yaw = 0; updatePlayerVisibility();
  dayTime = 0.47; $('hud').style.display = 'none';

  // risoluzione adattiva + pre-compilazione degli shader prima del primo frame
  adaptInit();
  if (!policeHelicopterModel) policeHelicopterModel = PoliceModels.createHelicopter();
  scene.add(policeHelicopterModel);
  try {renderer.compile(scene, camera);} catch (e) {}
  scene.remove(policeHelicopterModel);

  T = 0;
  lastNow = lastPr = performance.now() / 1000;
}

// --- avvio automatico; ESC (o X su mobile) salta al menu ---------------
const skip = () => {
  localStorage.setItem(TRAILER_SEEN_KEY, 'true');
  adaptRestore();
  location.reload();
};
const TRAILER_INPUT_EVENTS = [
  'keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'mousemove',
  'click', 'dblclick', 'contextmenu', 'wheel', 'pointerdown', 'pointerup',
  'pointermove', 'pointercancel', 'touchstart', 'touchmove', 'touchend'
];
const blockTrailerInput = event => {
  const target = event.target;
  const isSkipButton = target instanceof Element && target.closest('#skipx');
  if (isSkipButton && !event.type.startsWith('key')) return;
  if (event.cancelable) event.preventDefault();
  event.stopImmediatePropagation();
};
function unblockTrailerInput() {
  TRAILER_INPUT_EVENTS.forEach(type => window.removeEventListener(type, blockTrailerInput, true));
  const shield = $('trailer-input-shield');
  if (shield) shield.remove();
}
window.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !S.ended) {e.stopImmediatePropagation(); e.preventDefault(); skip();}
}, true);
document.addEventListener('click', e => {if (e.target && e.target.id === 'skipx') skip();});
// con il menu aperto i tasti non comandano il gioco sotto
['keydown', 'keyup'].forEach(ev => window.addEventListener(ev, e => {if (menuUp) e.stopImmediatePropagation();}, true));
// l'audio del browser parte solo dopo il primo gesto dell'utente
const wake = () => {try {GameAudio.resume();} catch (err) {}};
['keydown', 'pointerdown', 'touchstart'].forEach(ev => window.addEventListener(ev, wake, {once: true, capture: true}));
startGame(false); // avvia il motore senza mostrare il caricamento del menu
start();
})();