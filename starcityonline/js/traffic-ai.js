// =====================================================================
// COMPORTAMENTO DEI CIVILI AL VOLANTE: clacson, spavento e sirene
// (richiamato da updateTraffic in vehicles.js; i colpi di clacson in coda
// vengono suonati da resolveVehicleCollisions in physics.js)
// =====================================================================

// colpi: quanti; durata: moltiplicatore della durata del clacson
const HORN_PATTERNS = {
  tap:    {honks: 1, length: 0.45, cooldown: 2.0},  // "ehi, muoviti"
  double: {honks: 2, length: 0.55, cooldown: 2.5},  // insistente
  long:   {honks: 1, length: 1.9,  cooldown: 3.0},  // pericolo / esasperazione
  scared: {honks: 3, length: 0.6,  cooldown: 4.0}   // fuga
};

function requestHorn(vehicle, patternName) {
  const u = vehicle.userData;
  if (!u.hasDriver || u.isWrecked || u.driverMesh === player) return false;
  if (u.hornReaction || u.hornReactionCooldown > 0) return false;
  const p = HORN_PATTERNS[patternName];
  u.hornReaction = {delay: 0.05 + Math.random() * 0.2, honksRemaining: p.honks, length: p.length};
  u.hornReactionCooldown = p.cooldown + Math.random() * 1.5;
  return true;
}

// ogni autista ha il suo carattere: 0 = molto paziente, 1 = nervoso
function driverTemper(u) {
  if (u.temper === undefined) u.temper = Math.random();
  return u.temper;
}

// Chiamata ogni frame per ogni civile al volante
function updateDriverHorn(v, dt, nodeCap) {
  const u = v.userData;
  const temper = driverTemper(u);
  const speed = Math.abs(u.currentSpeed || 0);
  const ob = u.obstacle;
  const blocker = ob && ob.dist < Infinity ? ob.obj : null;
  const gap = blocker ? ob.dist - getVehicleCollisionSize(v).halfLength : Infinity;
  const playerCar = mode === 'car' ? car : null;
  const isPerson = !!blocker && (blocker === player || !blocker.userData.collisionRadius);

  // 1) strada sbarrata (non per precedenza): un colpetto, poi sempre piu' insistente
  if (blocker && gap < 6 && speed < 1.5 && nodeCap > 0.5) {
    u.blockedWait = (u.blockedWait || 0) + dt;
    // dietro a un altro civile in coda si aspetta molto di piu'
    const queued = blocker !== playerCar && blocker.userData.hasDriver;
    const patience = (queued ? 7 : 0.5) + (1 - temper) * 1.2;
    if (u.blockedWait > patience) {
      const late = u.blockedWait - patience;
      requestHorn(v, late > 5 ? 'long' : late > 2 ? 'double' : 'tap');
    }
  } else {
    u.blockedWait = Math.max(0, (u.blockedWait || 0) - dt * 2);
  }

  // 2) qualcosa sbuca all'improvviso: pedone, giocatore o veicolo di traverso
  if (blocker && speed > 8 && gap < speed * 0.45 && speed - ob.speed > 7) {
    const crossing = !isPerson && Math.cos(blocker.rotation.y - v.rotation.y) < 0.7;
    if (isPerson || blocker === playerCar || crossing) requestHorn(v, 'long');
  }

  // 3) il giocatore sta per venirgli addosso (contromano, taglio, sfiorata)
  if (playerCar && v !== playerCar && !playerCar.userData.isWrecked && Math.abs(carSpeed) > 10 &&
      playerCar.position.y < 2.5) {
    const rx = playerCar.position.x - v.position.x, rz = playerCar.position.z - v.position.z;
    if (rx * rx + rz * rz < 400) {
      const mine = {x: Math.sin(v.rotation.y) * (u.currentSpeed || 0), z: Math.cos(v.rotation.y) * (u.currentSpeed || 0)};
      const his = getVehicleVelocity(playerCar);
      const vx = his.x - mine.x, vz = his.z - mine.z;
      const v2 = vx * vx + vz * vz;
      const t = v2 > 64 ? -(rx * vx + rz * vz) / v2 : -1;  // istante di massimo avvicinamento
      if (t > 0 && t < 0.8 && Math.hypot(rx + vx * t, rz + vz * t) < 3.2) requestHorn(v, 'long');
    }
  }
}

// Spari ed esplosioni: chi e' vicino scappa suonando
function frightenDrivers(position, radius) {
  for (const v of worldVehicles) {
    const u = v.userData;
    if (!u.hasDriver || u.isWrecked || u.driverMesh === player) continue;
    if (dist2D(position, v.position) > radius) continue;
    const alreadyScared = (u.panic || 0) > 0;
    panicVehicle(v, 5 + Math.random() * 3);
    if (!alreadyScared && Math.random() < 0.7) requestHorn(v, 'scared');
  }
}

// true per un attimo se dietro arriva una volante in inseguimento
function shouldYieldToSiren(v, dt) {
  const u = v.userData;
  u.yielding = Math.max(0, (u.yielding || 0) - dt);
  const fx = Math.sin(v.rotation.y), fz = Math.cos(v.rotation.y);
  for (const unit of policeCars) {
    if (unit.state !== 'chasing') continue;
    const m = unit.mesh;
    const rx = m.position.x - v.position.x, rz = m.position.z - v.position.z;
    const along = rx * fx + rz * fz;
    if (along > -2 || along < -35 || Math.abs(rx * fz - rz * fx) > 6) continue;
    if (Math.sin(m.rotation.y) * fx + Math.cos(m.rotation.y) * fz < 0.7) continue;
    u.yielding = 1.2;
    break;
  }
  return u.yielding > 0;
}

// ---------------------------------------------------------------------
// AGGIRAMENTO di un ostacolo fermo (giocatore, pedone, auto, relitto)
// Coordinate di strada: "across" = distanza dalla mezzeria verso destra.
// ---------------------------------------------------------------------
function overtakeGeometry(v, obj) {
  const u = v.userData;
  const me = getVehicleCollisionSize(v);
  const mine = getVehicleCollisionCenter(v);
  const isVehicle = !!obj.userData.collisionRadius;
  const his = isVehicle ? getVehicleCollisionCenter(obj) : obj.position;
  let extAlong = 0.5, extAcross = 0.5;
  if (isVehicle) {
    const size = getVehicleCollisionSize(obj);
    const phi = obj.rotation.y - Math.atan2(u.hx, u.hz);
    const c = Math.abs(Math.cos(phi)), s = Math.abs(Math.sin(phi));
    extAlong = size.halfLength * c + size.halfWidth * s;
    extAcross = size.halfLength * s + size.halfWidth * c;
  }
  const across = p => u.hx ? (p.z - u.trafficRoadCenter) * u.hx : (p.x - u.trafficRoadCenter) * -u.hz;
  const along = (his.x - mine.x) * u.hx + (his.z - mine.z) * u.hz;
  return {
    along,
    gap: along - extAlong - me.halfLength,
    past: along < -(extAlong + me.halfLength + 1),
    mineAcross: across(mine),
    hisAcross: across(his),
    need: me.halfWidth + extAcross + 0.5,
    max: ROAD_WIDTH / 2 - me.halfWidth - 0.1
  };
}

// Sceglie il lato libero (prima a sinistra). Ritorna false se non ci passa.
function startOvertake(v, obj, now) {
  const u = v.userData;
  const g = overtakeGeometry(v, obj);
  let side = 0;
  if (g.hisAcross - g.need >= -g.max) {
    if (trafficCanOvertake(v, obj)) side = -1;
  } else if (g.hisAcross + g.need <= g.max) {
    side = 1;
  }
  if (!side) return false;
  u.overtakeObj = obj;
  u.overtakeSide = side;
  u.overtakeUntil = now + 12;
  u.overtakeBack = false;
  return true;
}

// Guida durante la manovra: punto da puntare, velocita' massima, retromarcia
function updateOvertake(v, now, turning) {
  const u = v.userData;
  const obj = u.overtakeObj;
  if (!obj) return null;
  // sparito, oppure il civile fermo e' ripartito
  const gone = !obj.parent || (obj === player && mode !== 'foot') ||
    (obj.userData.hasDriver && obj.userData.driverMesh !== player && !obj.userData.isWrecked &&
      Math.abs(obj.userData.currentSpeed || 0) > 3);
  const g = gone ? null : overtakeGeometry(v, obj);
  if (!g || turning || g.past || g.along > 25 || now > u.overtakeUntil) {
    u.overtakeObj = null;
    return null;
  }
  const target = Math.max(-g.max, Math.min(g.max, g.hisAcross + u.overtakeSide * g.need));
  const shift = target - g.mineAcross;
  const clear = Math.abs(g.mineAcross - g.hisAcross) >= g.need - 0.35;
  // troppo vicino per sterzare: prima un po' di retromarcia
  if (!clear && g.gap < 2.5) u.overtakeBack = true;
  if (clear || g.gap > 7.5) u.overtakeBack = false;
  // destra rispetto alla marcia = (-hz, hx)
  return {
    // in retromarcia si raddrizza, altrimenti perderebbe lo spostamento fatto
    aimX: v.position.x + u.hx * 3 - u.hz * (u.overtakeBack ? 0 : shift),
    aimZ: v.position.z + u.hz * 3 + u.hx * (u.overtakeBack ? 0 : shift),
    cap: clear ? 7 : g.gap > 0.8 ? 3.5 : 0,
    reverse: u.overtakeBack,
    shift
  };
}

// Senza spazio per la retromarcia: si sfila di lato piano piano,
// solo se il posto accanto e' libero
function sidestepVehicle(v, shift, dt) {
  const u = v.userData;
  const step = Math.sign(shift) * Math.min(Math.abs(shift), 1.6 * dt);
  const x = v.position.x - u.hz * step, z = v.position.z + u.hx * step;
  if (collidesBuildingForVehicle(v, x, z) || vehiclePositionIsOccupied(v, x, z)) return;
  v.position.x = x;
  v.position.z = z;
}

// tutti i veicoli che il traffico deve vedere, volanti comprese
function trafficBodies() {
  return policeCars.length ? worldVehicles.concat(policeCars.map(unit => unit.mesh)) : worldVehicles;
}

// Civile al volante piantato senza motivo: fermo da parecchio, ma non per
// semaforo/precedenza (nodeCap), sirena o coda (niente di fermo davanti a lui)
const STRANDED_SECONDS = 8;
function isStrandedDriver(vehicle) {
  const u = vehicle.userData;
  if ((u.idleTime || 0) < STRANDED_SECONDS || !(u.nodeCap > 0.5) || u.yielding > 0 || u.overtakeObj) return false;
  const ob = u.obstacle;
  return !ob || !ob.obj || ob.dist - getVehicleCollisionSize(vehicle).halfLength > 12;
}