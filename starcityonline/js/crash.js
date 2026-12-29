// ---------------------------------------------------------------------
// INCIDENTI: ferite al guidatore, contraccolpo e sbalzo dal veicolo
// ---------------------------------------------------------------------
const Crash = (() => {
  // soglie in KM/H (velocità d'impatto)
  const CAR = {minKmh: 50, damagePerKmh: 0.4, ejectKmh: 110};
  const BIKE = {minKmh: 30, damagePerKmh: 0.5, ejectKmh: 45};
  const TRUCK = {minKmh: 50, damagePerKmh: 0.22, ejectKmh: Infinity};
  const EJECT_EXTRA_DAMAGE = 10;
  const GRAVITY = 18;

  let pending = null;   // urto da elaborare a fine frame
  let anim = null;      // animazione in corso: 'jolt' (in abitacolo) o 'thrown'
  let cooldown = 0;
  let shake = 0;
  let flash = 0;
  let flashEl = null;
  let fatal = false;    // morto in un incidente: il corpo resta dov'è fino al rientro

  // Chiamata dalla fisica nel momento dell'urto. (vx, vz) è la velocità
  // d'impatto in unità di gioco, orientata verso l'ostacolo.
  function impact(vehicle, vx, vz) {
    if (mode !== 'car' || vehicle !== car || anim || fatal || cooldown > 0) return;
    const speed = Math.hypot(vx, vz);
    const type = vehicle.userData.vehicleType || 'standard';
    const kmh = getDisplayedSpeedKmh(speed);
    const rules = vehicle.userData.isBike ? BIKE
      : (type === 'closedTruck' || vehicle.userData.isTruck) ? TRUCK : CAR;
    if (kmh < rules.minKmh || (pending && pending.kmh >= kmh)) return;
    pending = {vehicle, rules, kmh, dirX: vx / speed, dirZ: vz / speed};
  }

  function applyImpact(hit) {
    const {vehicle, rules, kmh, dirX, dirZ} = hit;
    // si vola fuori dalla moto in qualsiasi urto forte, dall'auto solo in uno frontale
    const frontal = dirX * Math.sin(vehicle.rotation.y) + dirZ * Math.cos(vehicle.rotation.y) > 0.6;
    const thrown = kmh >= rules.ejectKmh && (vehicle.userData.isBike || frontal);
    const damage = Math.round((kmh - rules.minKmh) * rules.damagePerKmh + (thrown ? EJECT_EXTRA_DAMAGE : 0));

    cooldown = 1.2;
    shake = Math.min(0.7, 0.15 + kmh / 300);
    flash = Math.min(0.75, 0.25 + damage / 100);

    const absorbed = Math.min(state.armor || 0, damage);
    if (absorbed) state.armor -= absorbed;
    state.health = Math.max(0, state.health - (damage - absorbed));
    updateHUD();
    fatal = state.health <= 0;

    // con un urto mortale dalla moto il corpo cade sempre a terra
    if (thrown || (fatal && vehicle.userData.isBike)) {
      throwPlayer(vehicle, kmh, dirX, dirZ);
      showToast(`Incidente a ${kmh} KM/H: sbalzato fuori! -${damage} salute`);
    } else {
      // se l'urto ha distrutto il veicolo il giocatore è già a terra: niente contraccolpo
      if (mode === 'car') anim = {type: 'jolt', time: 0, vehicle};
      else if (fatal) {
        // morto quando il veicolo è già distrutto: disteso accanto
        player.rotation.order = 'YXZ';
        player.rotation.x = Math.PI / 2;
        player.position.y = 0.3;
        anim = {type: 'thrown', phase: 'dead'};
        fitBody();
      }
      if (damage > 0) showToast(`Incidente a ${kmh} KM/H: -${damage} salute`);
    }
  }

  function throwPlayer(vehicle, kmh, dirX, dirZ) {
    const wasInside = mode === 'car';
    if (wasInside) {
      unmountPlayerFromVehicle(vehicle);
      mode = 'foot';
      carSpeed = 0;
      carDriftVelocity.set(0, 0, 0);
      setVehicleBrakeLights(vehicle, false);
      document.getElementById('mode-badge').textContent = 'A PIEDI';
    }
    aiming = false;
    mouseHeld = false;
    document.getElementById('crosshair').classList.remove('aiming');
    document.getElementById('scope-vignette').classList.remove('active');

    // parte appena davanti al veicolo, senza finire dentro un palazzo
    const start = wasInside
      ? slideMove(vehicle.position.x, vehicle.position.z, dirX * 1.6, dirZ * 1.6, 0.6)
      : {x: player.position.x, z: player.position.z};
    player.position.set(start.x, vehicle.position.y + 1.1, start.z);
    player.rotation.order = 'YXZ';
    player.rotation.set(0, Math.atan2(dirX, dirZ), 0);
    updatePlayerVisibility();

    const power = Math.min(15, 4 + kmh / 14);
    anim = {type: 'thrown', phase: 'air', time: 0, vx: dirX * power, vz: dirZ * power,
      vy: Math.min(8, 3.5 + kmh / 50), spin: 0, restAngle: Math.PI / 2};
  }

  function poseLimbs(values, blend) {
    const limbs = player.userData.limbs;
    if (!limbs) return;
    for (const [name, [x, z]] of Object.entries(values)) {
      const part = limbs[name];
      if (!part) continue;
      part.rotation.x += (x - part.rotation.x) * blend;
      part.rotation.z += (z - part.rotation.z) * blend;
    }
  }

  // il corpo disteso va dai piedi (posizione del giocatore) in avanti fino a braccia e testa
  const BODY_POINTS = [0, 0.6, 1.2, 1.8, 2.4];
  const BODY_RADIUS = 0.65;

  // true se disteso lì non entra nei muri (e, a richiesta, nei veicoli)
  function bodyFree(x, z, angle, withVehicles) {
    const vehicles = withVehicles ? [...worldVehicles, ...policeCars.map(unit => unit.mesh)] : [];
    return BODY_POINTS.every(d => {
      const px = x + Math.sin(angle) * d, pz = z + Math.cos(angle) * d;
      return !collidesBuilding(px, pz, BODY_RADIUS) &&
        !vehicles.some(v => vehicleOverlapsCircle(v, px, pz, BODY_RADIUS));
    });
  }

  // cerca il punto e l'orientamento liberi più vicini a quelli di caduta
  function fitBody() {
    const {x, z} = player.position, angle = player.rotation.y;
    const options = [];
    for (let r = 0; r <= 6; r += 0.3) {
      for (let dir = 0; dir < (r ? 16 : 1); dir++) {
        for (let turn = -5; turn <= 6; turn++) {
          const a = dir * Math.PI / 8;
          options.push({x: x + Math.sin(a) * r, z: z + Math.cos(a) * r, angle: angle + turn * Math.PI / 6,
            cost: r + Math.abs(turn) * 0.4});
        }
      }
    }
    options.sort((a, b) => a.cost - b.cost);
    // niente "salti" dall'altra parte di un muro
    const reachable = o => [0.25, 0.5, 0.75, 1].every(t =>
      !collidesBuilding(x + (o.x - x) * t, z + (o.z - z) * t, 0.05));
    const spot = options.find(o => reachable(o) && bodyFree(o.x, o.z, o.angle, true));
    if (!spot) return;
    player.position.x = spot.x;
    player.position.z = spot.z;
    player.rotation.y = spot.angle;
  }

  function move(dt) {
    const next = slideMove(player.position.x, player.position.z, anim.vx * dt, anim.vz * dt, 0.6);
    // ci si ferma quando testa o braccia arrivano contro un ostacolo (in volo si scavalcano i veicoli)
    const grounded = anim.phase === 'slide';
    if (next.blocked || !bodyFree(next.x, next.z, player.rotation.y, grounded)) {
      anim.vx = 0;
      anim.vz = 0;
      return;
    }
    player.position.x = next.x;
    player.position.z = next.z;
  }

  function updateThrown(dt) {
    const blend = Math.min(1, dt * 12);
    anim.time += dt;

    if (anim.phase === 'air') {
      move(dt);
      anim.vy -= GRAVITY * dt;
      player.position.y += anim.vy * dt;
      anim.spin += 9 * dt;
      player.rotation.x = anim.spin;
      const wave = Math.sin(anim.time * 18) * 0.6;
      poseLimbs({leftArm: [-2.4 + wave, -0.5], rightArm: [-2.4 - wave, 0.5],
        leftLeg: [wave, 0], rightLeg: [-wave, 0]}, blend);
      if (player.position.y <= 0.3 && anim.vy < 0) {
        player.position.y = 0.3;
        anim.phase = 'slide';
        anim.time = 0;
        fitBody();
        // si ferma disteso, completando il giro in avanti
        anim.restAngle = Math.PI / 2 + Math.ceil((anim.spin - Math.PI / 2) / (Math.PI * 2)) * Math.PI * 2;
        shake = Math.max(shake, 0.25);
        playCrashSound(3, player.position);
        // urto mortale: si muore appena si tocca terra, senza attese
        if (state.health <= 0) {
          anim.phase = 'dead';
          player.rotation.x = Math.PI / 2;
          poseLimbs({leftArm: [-2.6, -0.8], rightArm: [-0.4, 0.9], leftLeg: [0.25, -0.2], rightLeg: [-0.1, 0.25]}, 1);
        }
      }
    } else if (anim.phase === 'slide') {
      move(dt);
      const friction = Math.exp(-4.5 * dt);
      anim.vx *= friction;
      anim.vz *= friction;
      player.rotation.x += (anim.restAngle - player.rotation.x) * blend;
      poseLimbs({leftArm: [-2.6, -0.8], rightArm: [-0.4, 0.9], leftLeg: [0.25, -0.2], rightLeg: [-0.1, 0.25]}, blend);
      // se la salute si azzera mentre si striscia, si muore subito
      if (state.health <= 0) { player.rotation.x = Math.PI / 2; anim.phase = 'dead'; return; }
      if (anim.time > 1.5) {
        anim.phase = 'getup';
        anim.time = 0;
      }
    } else if (anim.phase === 'getup') {
      const t = Math.min(1, anim.time / 0.9);
      const ease = t * t * (3 - 2 * t);
      player.rotation.x = anim.restAngle - (Math.PI / 2) * ease;
      player.position.y = 0.3 * (1 - ease);
      const bend = Math.sin(Math.PI * t);
      poseLimbs({leftArm: [-1.2 * bend, 0], rightArm: [-1.2 * bend, 0],
        leftLeg: [-0.9 * bend, 0], rightLeg: [0.3 * bend, 0]}, blend);
      if (t >= 1) reset();
    }
  }

  // aggiorna urti e animazioni; va chiamata a ogni frame
  function update(dt) {
    cooldown = Math.max(0, cooldown - dt);
    if (pending) {
      const hit = pending;
      pending = null;
      applyImpact(hit);
    }
    if (fatal) { // da morti non si guida e non si spara
      Object.keys(keys).forEach(key => { keys[key] = false; });
      mouseHeld = false;
      if (mode === 'car') { carSpeed = 0; carDriftVelocity.set(0, 0, 0); }
    }
    if (!anim || anim.phase === 'dead') return;
    if (anim.type === 'thrown') {
      updateThrown(dt);
      return;
    }
    // contraccolpo: il busto scatta in avanti e torna indietro
    anim.time += dt;
    const inside = mode === 'car' && car === anim.vehicle;
    if (inside && !car.userData.isBike) player.rotation.x = 0.5 * Math.sin(Math.PI * Math.min(1, anim.time / 0.5));
    if (anim.time >= (fatal ? 0.25 : 0.5)) {
      // morto in abitacolo: resta accasciato al posto di guida
      if (fatal) { anim.phase = 'dead'; return; }
      if (inside && !car.userData.isBike) player.rotation.x = 0;
      anim = null;
    }
  }

  // scossa della telecamera e lampo rosso
  function updateEffects(dt) {
    if (shake > 0.01) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
      camera.position.z += (Math.random() - 0.5) * shake;
      shake *= Math.exp(-6 * dt);
    }
    if (!flashEl) {
      flashEl = document.createElement('div');
      flashEl.style.cssText = 'position:fixed;inset:0;pointer-events:none;opacity:0;' +
        'background:radial-gradient(circle,transparent 35%,rgba(190,0,0,0.95) 100%);';
      document.body.appendChild(flashEl);
    }
    flash = Math.max(0, flash - dt * 0.9);
    flashEl.style.opacity = flash;
  }

  function reset() {
    pending = null;
    fatal = false;
    if (anim && player) {
      player.rotation.x = 0;
      player.rotation.z = 0;
      if (anim.type === 'thrown') {
        player.rotation.order = 'XYZ';
        player.position.y = 0;
        poseLimbs({leftArm: [0, 0], rightArm: [0, 0], leftLeg: [0, 0], rightLeg: [0, 0]}, 1);
      }
    }
    anim = null;
  }

  // true mentre il personaggio è in volo, a terra o si sta rialzando
  const isThrown = () => !!anim && anim.type === 'thrown';
  // true finché c'è un'animazione: la schermata di morte aspetta
  const isBusy = () => !!pending || (!!anim && anim.phase !== 'dead');

  // dopo tutti gli altri script (anche il multiplayer avvolge queste funzioni)
  document.addEventListener('DOMContentLoaded', () => {
    const interact = window.toggleVehicle, fire = window.fireWeapon, arrest = window.doArrest;
    window.toggleVehicle = (...args) => { if (!isThrown() && !fatal) return interact(...args); };
    window.fireWeapon = (...args) => { if (!isThrown() && !fatal) return fire(...args); };
    window.doArrest = (...args) => { if (!fatal) reset(); return arrest(...args); };
  });

  const shock = amount => { shake = Math.max(shake, amount); };
  // sbalzo dovuto a un'esplosione (solo a piedi); k = intensità 0..1
  function blast(dirX, dirZ, k) {
    if (anim || fatal || mode !== 'foot') return;
    fatal = state.health <= 0;
    flash = Math.min(0.8, 0.2 + k * 0.6);
    throwPlayer({position: {x: player.position.x, y: player.position.y, z: player.position.z}}, 20 + 140 * k, dirX, dirZ);
  }

  return {shock, blast, impact, update, updateEffects, isThrown, isBusy, reset, isFatal: () => fatal};
})();