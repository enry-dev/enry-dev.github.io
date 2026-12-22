// Multiplayer P2P (WebRTC), senza server di gioco. Tappa 4: giocatori con nome, veicoli, traffico, pedoni, armi, esplosioni, vita, ora del giorno.
// PeerJS serve solo a far incontrare i browser: poi i dati viaggiano diretti.
// Caricare DOPO vehicles.js e PRIMA di main.js.
(() => {
  // ricorda tipo e colore di ogni veicolo, per poterlo ricreare sugli altri computer
  ['buildVehicle', 'buildSupercar', 'buildClosedTruck', 'buildQuad', 'buildMotorcycle'].forEach(name => {
    const original = window[name];
    window[name] = function (...args) {
      const v = original.apply(this, args);
      v.userData.net = [name, ...args];
      return v;
    };
  });

  let myName = '';
  let online = 1, wasRunning = false, isHost = false, peer = null, room = '', busy = false, lastHeard = 0, restore = null, myId = 'host', seq = 0, worldSeq = 0, nextVehicle = 0, mirrored = false;
  const peers = new Map();    // id -> connessione
  const remotes = new Map();  // id -> {avatar, state, seen}
  const PREFIX = 'starcity-v7-';
  const OPTIONS = {reliable: false, serialization: 'raw'};  // non ordinato: meno attese
  const round = n => Math.round(n * 100) / 100;
  const guest = () => !isHost && peers.size > 0;

  // ---------- pedoni ----------
  // aspetto casuale ma ripetibile: stesso seme = stesso personaggio su ogni computer
  function seeded(seed, fn) {
    const real = Math.random;
    let a = seed >>> 0;
    Math.random = () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    try { return fn(); } finally { Math.random = real; }
  }
  const makers = {};
  function person(kind, seed) {
    const mesh = seeded(seed, makers[kind]);
    mesh.userData.look3d = [kind, seed];
    return mesh;
  }
  ['createPedestrianMesh', 'createCivilianDriverMesh'].forEach(kind => {
    makers[kind] = window[kind];
    window[kind] = () => person(kind, Math.random() * 1e9 | 0);
  });

  let nextPed = 0, pedsMirrored = false;
  const known = new Set(), gone = new Set();

  function addPed(look, x, z) {
    const mesh = person(...look);
    mesh.position.set(x, 0, z);
    scene.add(mesh);
    const p = {mesh, dir: 0, speed: 1.5, timer: 0, alive: true};
    pedestrians.push(p);
    return p;
  }

  function dropPed(p) {
    scene.remove(p.mesh);
    pedestrians.splice(pedestrians.indexOf(p), 1);
  }

  function applyPeds(list) {
    if (!pedsMirrored) { [...pedestrians].forEach(dropPed); pedsMirrored = true; }
    const byId = new Map(pedestrians.map(p => [p.netId, p]));
    for (const [id, kind, seed, x, z, r, y, rx] of list) {
      if (gone.has(id)) continue;
      let p = byId.get(id);
      byId.delete(id);
      if (!p) { p = addPed([kind, seed], x, z); p.netId = id; known.add(id); }
      const u = p.mesh.userData;
      if (u.dyingAt || u.knockdownStartedAt !== undefined) continue;
      p.target = {x, z, r, y, rx};
    }
    byId.forEach((p, id) => {  // sparito presso l'host = morto
      if (id === undefined) return;
      known.delete(id);
      spawnDeathAnimation(p.mesh);
      dropPed(p);
    });
  }

  function reportPeds() {
    if (!pedsMirrored) return;
    const present = new Set();
    for (const p of [...pedestrians]) {
      const u = p.mesh.userData;
      if (!p.netId) {  // es. autista trascinato fuori dall'ospite: lo crea l'host
        sendAll({k: 'padd', l: u.look3d, x: p.mesh.position.x, z: p.mesh.position.z});
        dropPed(p);
        continue;
      }
      present.add(p.netId);
      if (u.dyingAt && !gone.has(p.netId)) { gone.add(p.netId); sendAll({k: 'pdead', i: p.netId}); }
      const down = u.knockdownStartedAt !== undefined;
      if (down && !p.reported) {
        sendAll({k: 'pknock', i: p.netId, s: u.knockdownUntil - clock.elapsedTime,
          d: u.knockdownDirection, v: u.knockdownRestoreSpeed});
      }
      p.reported = down;
    }
    known.forEach(id => {
      if (present.has(id)) return;
      known.delete(id);
      if (!gone.has(id)) { gone.add(id); sendAll({k: 'pdead', i: id}); }
    });
  }

  function hostPedEvent(msg) {
    if (msg.k === 'padd') return void (msg.l && addPed(msg.l, msg.x, msg.z));
    const p = pedestrians.find(q => q.netId === msg.i);
    if (!p) return;
    const u = p.mesh.userData, now = clock.elapsedTime;
    if (msg.k === 'pdead') u.dyingAt ||= now;
    else Object.assign(u, {knockdownStartedAt: now, knockdownUntil: now + msg.s,
      knockdownDirection: msg.d, knockdownRestoreSpeed: msg.v});
  }

  // main.js viene caricato dopo: si aggancia a pagina pronta
  document.addEventListener('DOMContentLoaded', () => {
    const walk = window.updatePedestrians;
    window.updatePedestrians = dt => {
      if (!guest()) return walk(dt);
      // l'ospite simula solo chi ha appena colpito (caduta o morte)
      const all = pedestrians;
      const hit = all.filter(p => p.mesh.userData.dyingAt || p.mesh.userData.knockdownStartedAt !== undefined);
      pedestrians = [...hit];
      walk(dt);
      const left = new Set(pedestrians);
      pedestrians = all.filter(p => !hit.includes(p) || left.has(p));
    };
  });

  // ---------- nomi sopra la testa ----------
  function nameTag(name) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.font = 'bold 52px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 10;
    g.strokeStyle = '#000';
    g.strokeText(name, 256, 48, 500);
    g.fillStyle = '#fff';
    g.fillText(name, 256, 48, 500);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({map: new THREE.CanvasTexture(c),
      depthTest: false, sizeAttenuation: false, fog: false}));
    tag.scale.set(0.32, 0.06, 1);
    tag.renderOrder = 999;
    scene.add(tag);
    return tag;
  }

  function disposeTag(tag) {
    scene.remove(tag);
    tag.material.map.dispose();
    tag.material.dispose();
  }

  // ---------- connessione: nessun host fisso ----------
  // Il mondo lo calcola un giocatore qualsiasi; se esce, subentra in automatico un altro.
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const load = () => { try { return JSON.parse(localStorage.getItem('starcity-room-' + room)); } catch (e) { return null; } };

  function wire(conn, asHost) {
    const id = asHost ? conn.peer : 'host';
    const ready = () => {
      peers.set(id, conn);
      lastWorld = lastHeard = 0;
      say(running ? 'Collegato.' : 'Collegato! Premi INIZIA A GIOCARE.');
    };
    if (conn.open) ready(); else conn.on('open', ready);
    conn.on('data', text => receive(id, JSON.parse(text)));
    conn.on('close', () => drop(id));
    conn.on('error', () => drop(id));
  }

  const makePeer = id => new Promise((resolve, reject) => {
    const p = id ? new Peer(id) : new Peer();
    let opened = false;
    p.on('open', () => { if (!opened) { opened = true; resolve(p); } });
    p.on('error', e => { if (!opened) { p.destroy(); reject(e); } });
    p.on('disconnected', () => setTimeout(() => { if (opened && !p.destroyed) p.reconnect(); }, 1000));
  });

  // prende in carico il mondo (riesce solo se nessun altro lo sta già tenendo)
  async function claim() {
    let p;
    try { p = await makePeer(PREFIX + room); } catch (e) { return false; }
    if (peer) peer.destroy();
    peer = p;
    isHost = true;
    myId = 'host';
    nextVehicle = Math.max(0, ...worldVehicles.map(v => v.userData.netId || 0));
    nextPed = Math.max(0, ...pedestrians.map(q => q.netId || 0));
    if (!mirrored) restore = load();  // stanza rimasta vuota: si riparte dal salvataggio
    mirrored = pedsMirrored = false;
    known.clear();
    worldVehicles.forEach(v => { v.userData.netDriver = v.userData.target = null; });
    pedestrians.forEach(q => { q.target = null; });
    peer.on('connection', conn => wire(conn, true));
    say('Partita aperta. Codice: ' + room);
    return true;
  }

  async function connect() {
    let p;
    try { p = await makePeer(); } catch (e) { return false; }
    return new Promise(resolve => {
      const fail = () => { clearTimeout(timer); p.destroy(); resolve(false); };
      const conn = p.connect(PREFIX + room, OPTIONS);
      const timer = setTimeout(fail, 10000);
      p.on('error', fail);
      conn.on('open', () => {
        clearTimeout(timer);
        p.off('error', fail);
        if (peer) peer.destroy();
        peer = p;
        myId = p.id;
        wire(conn, false);
        resolve(true);
      });
    });
  }

  function opened() {
    try { localStorage.setItem('starcity-last', room); } catch (e) {}
    if (running) panel.style.display = 'none';
  }

  async function host() {
    if (!checkName() || busy || room) return;
    if (!window.Peer) return say('Libreria di rete non caricata: controlla internet.');
    busy = true;
    room = Array.from({length: 5}, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random() * 32 | 0]).join('');
    pvp = find('mp-pvp').checked;
    if (await claim()) { input.value = room; opened(); }
    else { room = ''; say('Servizio non raggiungibile, riprova.'); }
    busy = false;
  }

  async function join() {
    if (!checkName() || busy || room) return;
    if (!window.Peer) return say('Libreria di rete non caricata: controlla internet.');
    const code = input.value.trim().toUpperCase();
    if (code.length !== 5) return say('Il codice ha 5 caratteri.');
    busy = true;
    room = code;
    say('Collegamento...');
    // se la stanza è vuota ma questo dispositivo ha il salvataggio, la riapre
    if (await connect() || (load() && await claim())) opened();
    else { room = ''; say('Partita non trovata o rete non compatibile.'); }
    busy = false;
  }

  async function takeOver() {
    if (busy) return;
    busy = true;
    say('Cambio di guida in corso...');
    // prima chi ha già il mondo caricato
    await sleep((running && mirrored ? 300 : 8000) + Math.random() * 2000);
    while (!peers.size && !(await connect()) && !(await claim())) await sleep(2000 + Math.random() * 2000);
    busy = false;
  }

  // ---------- veicoli ----------
  const modsOf = v => Workshop.net.read(v);

  function addDriver(v) {
    const driver = createCivilianDriverMesh();
    const [builder] = v.userData.net;
    if (builder === 'buildMotorcycle' || builder === 'buildQuad') mountBikeRider(v, driver);
    else {
      const seat = builder === 'buildClosedTruck' ? {x: 0, y: 0.7, z: 0.1, s: 1.12} : v.userData.seat;
      driver.position.set(seat.x, seat.y, seat.z);
      driver.scale.setScalar(seat.s);
      v.add(driver);
    }
    Object.assign(v.userData, {hasDriver: true, driverMesh: driver});
  }

  function removeDriver(v) {
    const d = v.userData.driverMesh;
    if (d && d !== player && d.parent) d.parent.remove(d);
    if (d !== player) Object.assign(v.userData, {hasDriver: false, driverMesh: null});
  }

  function leaveCar(text) {
    if (mode !== 'car') return;
    unmountPlayerFromVehicle(car);
    mode = 'foot';
    carSpeed = 0;
    placePlayerBesideVehicle(car, 2.5);
    document.getElementById('mode-badge').textContent = 'A PIEDI';
    updatePlayerVisibility();
    showToast(text);
  }

  function discard(v) {
    if (v === car) leaveCar('Il veicolo non c\'è più');
    scene.remove(v);
    disposeVehicle(v);
    const i = worldVehicles.indexOf(v);
    if (i >= 0) worldVehicles.splice(i, 1);
  }

  // l'ospite copia il mondo di chi ospita
  function applyWorld(list) {
    if (!mirrored) {
      leaveCar('Ti sei unito alla partita');
      [...worldVehicles].forEach(discard);
      mirrored = true;
    }
    const byId = new Map(worldVehicles.map(v => [v.userData.netId, v]));
    for (const [id, net, x, z, r, h, d, mods] of list) {
      let v = byId.get(id);
      byId.delete(id);
      if (!v) {
        const [name, ...args] = net;
        v = window[name](...args);
        v.position.set(x, 0, z);
        v.rotation.y = r;
        Object.assign(v.userData, {netId: id, health: 100, netHealth: 100, driveSpeed: 20,
          isPlayerOwned: id === 1});
        worldVehicles.push(v);
        if (id === 1) car = v;
      }
      const u = v.userData;
      const mine = v === car && mode === 'car';
      if (h > u.snapHealth && !mine) Workshop.net.repair(v);
      if (!mine) Workshop.net.write(v, mods);
      u.snapHealth = h;
      u.netDriver = typeof d === 'string' && d !== myId ? d : null;
      if (u.netDriver && v === car) leaveCar('Veicolo già occupato');
      if (d === 1 && !u.hasDriver && !u.civilGone && !u.isWrecked) addDriver(v);
      else if (d !== 1 && u.driverMesh !== player) removeDriver(v);
      // una riparazione non ancora ricevuta dagli altri non va annullata
      if (!((u.health ?? 100) > u.netHealth)) {
        if (h < (u.health ?? 100) && !(performance.now() - u.repairedAt < 1000)) damageVehicle(v, (u.health ?? 100) - h);
        u.netHealth = u.health ?? 100;
      }
      if (!mine) u.target = {p: [x, z], r};
    }
    byId.forEach((v, id) => { if (id !== undefined) discard(v); });
  }

  // l'ospite segnala all'host ciò che ha fatto ai veicoli
  function reportChanges() {
    for (const v of worldVehicles) {
      const u = v.userData;
      if (!u.netId) continue;
      const h = u.health ?? 100;
      if (h > u.netHealth) { sendAll({k: 'repair', v: u.netId}); u.netHealth = h; u.repairedAt = performance.now(); }
      if (h < u.netHealth) { sendAll({k: 'dmg', v: u.netId, a: u.netHealth - h}); u.netHealth = h; }
      if (!u.civilGone && !u.hasDriver && u.wasCivil) { u.civilGone = true; sendAll({k: 'nodrv', v: u.netId}); }
      u.wasCivil = u.hasDriver && u.driverMesh !== player;
    }
  }

  function release(id) {
    worldVehicles.forEach(v => { if (v.userData.netDriver === id) v.userData.netDriver = v.userData.target = null; });
  }

  // solo chi ospita simula traffico e rimozione dei rottami
  const traffic = window.updateTraffic, cleanup = window.removeDestroyedVehicles;
  window.updateTraffic = dt => { if (!guest()) traffic(dt); };
  window.removeDestroyedVehicles = () => { if (!guest()) cleanup(); };

  // ---------- chi guida: figura in sella e assetto (impennata, piega) ----------
  const poseOf = v => {
    const c = v.userData.chassis;
    return c ? [c.rotation.x, c.rotation.z, c.position.y, c.position.z].map(round) : null;
  };

  function setPose(v, a, k) {
    const c = v.userData.chassis;
    if (!c || !a || v.userData.isWrecked) return;
    c.rotation.x += (a[0] - c.rotation.x) * k;
    c.rotation.z += (a[1] - c.rotation.z) * k;
    c.position.y += (a[2] - c.position.y) * k;
    c.position.z += (a[3] - c.position.z) * k;
  }

  // usa la stessa posa del gioco, scambiando per un attimo il personaggio locale
  function mount(avatar, v) {
    const me = player, {hasDriver, driverMesh} = v.userData;
    v.userData.driverMesh = null;
    player = avatar;
    try { mountPlayerInVehicle(v); }
    catch (error) { console.warn(error); v.add(avatar); }
    finally {
      player = me;
      Object.assign(v.userData, {hasDriver, driverMesh});
    }
  }

  // sale o scende: la figura viene ricreata, così la posa riparte pulita
  function seat(r, v) {
    const old = r.avatar;
    if (old.parent) old.parent.remove(old);
    if (r.ride) {
      setPose(r.ride, [0, 0, 0, 0], 1);
      if (!(r.ride === car && mode === 'car')) Workshop.net.nitro(r.ride, false);
    }
    r.avatar = person('createPedestrianMesh', r.seed);
    r.ride = v;
    if (v) mount(r.avatar, v);
    else {
      r.avatar.position.fromArray(r.state.p);
      scene.add(r.avatar);
    }
  }

  // ---------- armi, esplosioni, vita ----------
  const DAMAGE = {unarmed: 10, pistol: 25, smg: 12, rifle: 34, shotgun: 50};
  let pvp = true, caughtUp = false;
  const blasts = [];
  const arr = v => [v.x, v.y, v.z].map(round);

  const shoot = window.fireWeapon;
  window.fireWeapon = () => {
    const weapon = currentWeapon, before = ammo[weapon], count = activeDynamites.length;
    const punch = player.userData.nextPunchTime;
    shoot();
    if (!peers.size) return;
    if (activeDynamites.length > count) {
      const d = activeDynamites[activeDynamites.length - 1];
      return sendAll({k: 'dyn', o: arr(d.mesh.position), v: arr(d.velocity)});
    }
    const punched = weapon === 'unarmed' && player.userData.nextPunchTime !== punch;
    if (!punched && !(ammo[weapon] < before)) return;
    const origin = (mode === 'car' ? car.position : player.position).clone();
    origin.y += 1.2;
    if (!punched) sendAll({k: 'shot', o: arr(origin), d: arr(aimDir)});
    if (!pvp) return;
    // decide chi spara: si colpisce ciò che si vede sul proprio schermo
    let hit = null, best = Infinity;
    remotes.forEach((r, id) => {
      const target = (r.ride || r.avatar).position.clone();
      target.y += 0.95;
      const dist = origin.distanceTo(target);
      if (dist < best && hitTest(origin, aimDir, target, 0.7, punched ? 2.3 : WEAPONS[weapon].range)) {
        hit = id;
        best = dist;
      }
    });
    if (hit) sendAll({k: 'hurt', to: hit, by: myName, a: DAMAGE[weapon] || 25});
  };

  function hurt(amount, by) {
    const absorbed = Math.min(state.armor, amount);
    state.armor -= absorbed;
    state.health = Math.max(0, state.health - (amount - absorbed));
    updateHUD();
    showToast(`${String(by).slice(0, 16)} ti ha colpito`);
  }

  function remoteDynamite(msg) {
    const mesh = createDynamiteMesh();
    mesh.position.fromArray(msg.o);
    mesh.position.foreign = true;
    scene.add(mesh);
    activeDynamites.push({mesh, velocity: new THREE.Vector3().fromArray(msg.v), remaining: 6, settled: false});
  }

  function tracer(msg) {
    const from = new THREE.Vector3().fromArray(msg.o);
    const to = new THREE.Vector3().fromArray(msg.d).multiplyScalar(30).add(from);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]),
      new THREE.LineBasicMaterial({color: 0xffe27a}));
    scene.add(line);
    setTimeout(() => {
      scene.remove(line);
      line.geometry.dispose();
      line.material.dispose();
    }, 70);
  }

  const explode = window.explodeDynamite;
  window.explodeDynamite = position => {
    const health = state.health;
    const standing = destructibleStructures.map(b => b.destroyed);
    explode(position);
    if (position.foreign && !pvp) state.health = health;  // fuoco amico spento
    if (isHost) blasts.push([...arr(position), destructibleStructures.findIndex((b, i) => b.destroyed && !standing[i])]);
  };

  // chi entra dopo ritrova le esplosioni già avvenute
  function catchUp(list) {
    if (caughtUp) return;
    caughtUp = true;
    for (const [x, y, z, i] of list) {
      const at = new THREE.Vector3(x, y, z);
      createEnvironmentDamageMark(at, 8);
      if (i >= 0 && !destructibleStructures[i].destroyed) destroyStructureAt(at, 8);
    }
  }

  function arm(r, weapon) {
    if (r.weapon === weapon && r.armed === r.avatar) return;
    if (r.gun && r.gun.parent) r.gun.parent.remove(r.gun);
    r.weapon = weapon;
    r.armed = r.avatar;
    r.gun = weapon && weapon !== 'unarmed' && WEAPONS[weapon] ? createPlayerWeaponMesh(weapon) : null;
    const limbs = r.avatar.userData.limbs;
    if (r.gun) ((limbs && limbs.leftHand) || r.avatar).add(r.gun);
  }

  // ---------- sincronizzazione ----------
  function sendAll(msg, except) {
    const text = JSON.stringify(msg);
    peers.forEach((c, id) => {
      if (id !== except && c.open && (c.dataChannel?.bufferedAmount || 0) < 64000) c.send(text);
    });
  }

  setInterval(() => {  // giocatori: 30 volte al secondo
    if (!running || !peers.size) return;
    if (!isHost) { reportChanges(); reportPeds(); }
    const driving = mode === 'car' && car;
    const o = driving ? car : player;
    sendAll({k: 'p', w: currentWeapon, h: Math.round(state.health), name: myName, id: myId, n: ++seq, p: [round(o.position.x), round(o.position.y), round(o.position.z)],
      r: round(o.rotation.y), v: driving ? car.userData.netId || null : null,
      c: driving ? modsOf(car) : null, x: driving && !!car.userData.nitroActive,
      a: driving ? poseOf(car) : null});
  }, 1000 / 30);

  function listVehicles() {
    const list = [];
    for (const v of worldVehicles) {
      const u = v.userData;
      if (!u.net) continue;
      u.netId ||= ++nextVehicle;
      const d = v === car && mode === 'car' ? 'host' : u.netDriver || (u.hasDriver ? 1 : 0);
      list.push([u.netId, u.net, round(v.position.x), round(v.position.z), round(v.rotation.y),
        round(u.health ?? 100), d, modsOf(v)]);
    }
    return list;
  }

  setInterval(() => {  // mondo: 15 volte al secondo, solo host
    if (!isHost || !running || restore || !peers.size) return;
    if (mode === 'car' && car.userData.netDriver) leaveCar('Veicolo già occupato');
    const q = pedestrians.map(p => {
      const m = p.mesh;
      p.netId ||= ++nextPed;
      return [p.netId, ...(m.userData.look3d || ['createPedestrianMesh', p.netId]),
        round(m.position.x), round(m.position.z), round(m.rotation.y), round(m.position.y), round(m.rotation.x)];
    });
    const list = listVehicles();
    sendAll({q, online: peers.size + 1, pvp, b: blasts, k: 'w', n: ++worldSeq, t: Math.round(dayTime * 10000) / 10000, l: list});
  }, 1000 / 15);

  let lastWorld = 0;
  function receive(from, msg) {
    if (!running) return;
    if (msg.k === 'w') {
      if (isHost || msg.n <= lastWorld) return;
      lastWorld = msg.n;
      lastHeard = performance.now();
      blasts.length = 0;
      blasts.push(...msg.b);
      if (Math.abs(msg.t - dayTime) > 0.002) dayTime = msg.t;
      pvp = msg.pvp;
      online = msg.online;
      applyPeds(msg.q);
      catchUp(msg.b);
      return applyWorld(msg.l);
    }
    if (msg.k === 'shot' || msg.k === 'dyn' || msg.k === 'hurt') {
      if (isHost) sendAll(msg, from);
      if (msg.k === 'shot') tracer(msg);
      else if (msg.k === 'dyn') remoteDynamite(msg);
      else if (pvp && msg.to === myId) hurt(msg.a, msg.by);
      return;
    }
    if (['pdead', 'pknock', 'padd'].includes(msg.k)) return void (isHost && hostPedEvent(msg));
    const target = worldVehicles.find(v => v.userData.netId === msg.v);
    if (msg.k === 'repair') return void (isHost && target && Workshop.net.repair(target));
    if (msg.k === 'dmg') return void (isHost && target && damageVehicle(target, msg.a));
    if (msg.k === 'nodrv') return void (isHost && target && removeDriver(target));

    if (isHost) msg.id = from;
    let r = remotes.get(msg.id);
    if (r && msg.n <= r.state.n) return;
    if (!r) {
      const name = String(msg.name || '?').slice(0, 16);
      const seed = [...name].reduce((h, ch) => h * 31 + ch.charCodeAt(0) | 0, 7);
      r = {seed, avatar: person('createPedestrianMesh', seed), ride: null, tag: nameTag(name)};
      r.avatar.position.fromArray(msg.p);
      scene.add(r.avatar);
      remotes.set(msg.id, r);
    }
    r.state = msg;
    r.seen = performance.now();
    if (!isHost) return;
    sendAll(msg, from);  // inoltro immediato agli altri
    if (!target || target.userData.netDriver !== msg.id) release(msg.id);
    const busy = target && (target === car && mode === 'car' || target.userData.netDriver && target.userData.netDriver !== msg.id);
    if (target && !busy) {
      removeDriver(target);
      target.userData.netDriver = msg.id;
      target.userData.target = {p: [msg.p[0], msg.p[2]], r: msg.r};
      Workshop.net.write(target, msg.c);
    }
  }

  function removeRemote(id) {
    const r = remotes.get(id);
    if (r) {
      if (r.ride) seat(r, null);
      scene.remove(r.avatar);
      disposeTag(r.tag);
    }
    remotes.delete(id);
    release(id);
  }

  function drop(id) {
    const conn = peers.get(id);
    if (!peers.delete(id)) return;
    conn.close();
    showToast('Un giocatore si è disconnesso');
    if (isHost) return removeRemote(id);
    [...remotes.keys()].forEach(removeRemote);
    worldVehicles.forEach(v => { v.userData.netDriver = v.userData.target = null; });
    takeOver();
  }

  // ---------- salvataggio: chi rientra ritrova mondo e progressi ----------
  let meRestored = false;
  function save() {
    if (!room || !running || restore || !meRestored) return;
    const old = load();
    const world = isHost || mirrored ? {t: dayTime, pvp, b: blasts, l: listVehicles()} : old && old.world;
    const o = mode === 'car' ? car.position : player.position;
    const me = {money: state.money, health: state.health, armor: state.armor, wanted: state.wanted,
      ammo: {...ammo}, pos: [o.x, 0, o.z]};
    try { localStorage.setItem('starcity-room-' + room, JSON.stringify({world, me})); } catch (e) {}
  }

  setInterval(() => {
    if (!room || !running) return;
    if (!meRestored) {
      const me = load()?.me;
      if (me) {
        const {ammo: saved, pos, ...stats} = me;
        Object.assign(state, stats, {health: Math.max(1, stats.health)});
        Object.assign(ammo, saved);
        if (mode === 'foot') player.position.fromArray(pos);
        updateHUD();
        updateAmmoHUD();
      }
      meRestored = true;
    }
    if (restore) {
      const w = restore.world;
      restore = null;
      if (w) {
        applyWorld(w.l.map(e => e.map((x, i) => i === 6 && typeof x === 'string' ? 0 : x)));
        mirrored = false;
        worldVehicles.forEach(v => { v.userData.target = null; });
        nextVehicle = Math.max(0, ...w.l.map(e => e[0]));
        dayTime = w.t;
        pvp = w.pvp;
        catchUp(w.b);
        blasts.push(...w.b);
      }
    }
    // chi guida il mondo non risponde più: si cambia
    if (!isHost && lastHeard && performance.now() - lastHeard > 6000) drop('host');
  }, 500);
  setInterval(save, 3000);
  window.addEventListener('pagehide', () => { save(); if (peer) peer.destroy(); });

  function approach(o, x, z, angle, k) {
    const f = Math.hypot(x - o.position.x, z - o.position.z) > 15 ? 1 : k;
    o.position.x += (x - o.position.x) * f;
    o.position.z += (z - o.position.z) * f;
    o.rotation.y += Math.atan2(Math.sin(angle - o.rotation.y), Math.cos(angle - o.rotation.y)) * f;
  }

  let last = performance.now();
  (function smooth(now = last) {
    requestAnimationFrame(smooth);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    const k = 1 - Math.exp(-dt * 20);
    for (const v of worldVehicles) {
      const t = v.userData.target;
      if (t && !(v === car && mode === 'car')) approach(v, t.p[0], t.p[1], t.r, k);
    }
    if (guest()) for (const p of pedestrians) {
      const t = p.target, m = p.mesh;
      if (!t || m.userData.dyingAt || m.userData.knockdownStartedAt !== undefined) continue;
      const dist = Math.hypot(t.x - m.position.x, t.z - m.position.z);
      approach(m, t.x, t.z, t.r, k);
      m.position.y = t.y;
      m.rotation.x = t.rx;
      animateHumanoid(m, Math.min(2.2, dist * 10), dt);
    }
    remotes.forEach((r, id) => {
      if (performance.now() - r.seen > 8000) return removeRemote(id);
      const s = r.state;
      const v = s.v ? worldVehicles.find(w => w.userData.netId === s.v && !w.userData.isWrecked) || null : null;
      if (v !== r.ride) seat(r, v);
      arm(r, v ? null : s.w);
      const label = `${String(s.name || '?').slice(0, 16)}  ${s.h}❤`;
      if (label !== r.label) {
        disposeTag(r.tag);
        r.tag = nameTag(label);
        r.label = label;
      }
      if (v && !(v === car && mode === 'car')) {
        v.userData.target = {p: [s.p[0], s.p[2]], r: s.r};
        setPose(v, s.a, k);
        if (!isHost) Workshop.net.write(v, s.c);
        Workshop.net.nitro(v, !!s.x);
      }
      const a = r.avatar;
      if (!v) {
        const dist = Math.hypot(s.p[0] - a.position.x, s.p[2] - a.position.z);
        approach(a, s.p[0], s.p[2], s.r, k);
        a.position.y = s.p[1];
        animateHumanoid(a, Math.min(10, dist * 20), dt);
      }
      const at = v || a;
      r.tag.position.set(at.position.x, at.position.y + 2.7, at.position.z);
    });
  })();

  // ---------- interfaccia ----------
  const panel = document.createElement('div');
  panel.id = 'mp-panel';
  const style = document.createElement('style');
  style.textContent = `
    #mp-panel{position:fixed;z-index:10000;display:none;width:min(280px,80vw);overflow:auto;padding:9px 12px;color:#fff;
      background:rgba(0,0,0,.76);border:1px solid rgba(255,255,255,.62);box-shadow:3px 3px 0 rgba(0,0,0,.6);
      font:12px Consolas,'Courier New',monospace;text-shadow:1px 1px 0 #000;letter-spacing:1px}
    #mp-panel button,#mp-panel input:not([type=checkbox]){box-sizing:border-box;border:1px solid rgba(255,255,255,.62);
      border-radius:0;background:#242424;color:#fff;font-family:inherit;padding:7px 10px}
    #mp-panel button{font-weight:700;font-size:11px;letter-spacing:1.5px;cursor:pointer}
    #mp-panel button:hover{background:#444}
    #mp-panel input[type=checkbox]{accent-color:#fff}
    #hud #mp-hud{position:fixed;pointer-events:none;box-sizing:border-box;color:#fff;text-align:center;white-space:pre-line;
      font:700 10px Consolas,'Courier New',monospace;letter-spacing:1px;text-shadow:1px 1px 0 #000;z-index:22}
    #hud #mp-hud{padding:3px 2px}`;
  document.head.appendChild(style);
  panel.innerHTML = `<b>MULTIPLAYER</b><p id="mp-status">Crea una partita o entra con un codice.</p>
    <input id="mp-name" maxlength="16" placeholder="IL TUO NOME (obbligatorio)" style="width:100%;margin-bottom:8px;font-size:16px">
    <label style="display:block;margin-bottom:8px"><input id="mp-pvp" type="checkbox" checked> I giocatori possono ferirsi</label>
    <button id="mp-host" type="button">CREA PARTITA</button>
    <input id="mp-in" maxlength="5" placeholder="CODICE" style="width:100%;margin:8px 0;text-transform:uppercase;font-size:20px">
    <button id="mp-ok" type="button">ENTRA</button>
    <button id="mp-copy" type="button">COPIA LINK</button>`;
  document.body.appendChild(panel);
  const find = id => panel.querySelector('#' + id);
  const input = find('mp-in');
  function say(text) { find('mp-status').textContent = text; }
  const nameInput = find('mp-name');
  try { input.value = localStorage.getItem('starcity-last') || ''; } catch (e) {}
  try { nameInput.value = localStorage.getItem('starcity-name') || ''; } catch (e) {}
  function checkName() {
    const name = nameInput.value.trim();
    if (name.length < 2) { say('Scrivi un nome di almeno 2 caratteri.'); nameInput.focus(); return false; }
    if (!room) myName = name;
    try { localStorage.setItem('starcity-name', name); } catch (e) {}
    return true;
  }
  find('mp-host').onclick = host;
  find('mp-ok').onclick = join;
  find('mp-copy').onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('stanza', input.value.toUpperCase());
    navigator.clipboard.writeText(url.href).then(() => say('Link copiato: ' + input.value));
  };
  ['keydown', 'keyup', 'mousedown', 'touchstart'].forEach(type => panel.addEventListener(type, e => e.stopPropagation()));

  // in partita: solo codice e giocatori online, senza pulsanti né pannello
  function place() {
    if (running && !wasRunning) panel.style.display = 'none';
    wasRunning = running;
    hud.style.display = running && room ? 'block' : 'none';
    const map = document.getElementById('minimap-wrap').getBoundingClientRect();
    if (!map.width) return;
    const count = isHost ? peers.size + 1 : peers.size ? online : 1;
    hud.textContent = `CODICE ${room}\nONLINE: ${count}`;
    Object.assign(hud.style, {left: map.left + 'px', bottom: innerHeight - map.top + 10 + 'px', width: map.width + 'px'});
  }
  const toggle = () => {
    if (running && room) return;
    panel.style.display = panel.style.display === 'block' ? 'none' : 'block';
    place();
    if (document.pointerLockElement) document.exitPointerLock();
  };
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'MULTIPLAYER (F2)';
  button.onclick = toggle;
  document.getElementById('start-btn').after(button);
  // riquadro in partita, di sola lettura
  const hud = document.createElement('div');
  hud.id = 'mp-hud';
  hud.className = 'hud-panel';
  document.getElementById('hud').appendChild(hud);  // eredita il tema delle altre HUD
  setInterval(place, 500);
  window.addEventListener('resize', place);

  window.addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); toggle(); } });
  // chi apre un link di invito entra da solo
  const invited = new URLSearchParams(location.search).get('stanza');
  if (invited) { input.value = invited; toggle(); say('Scrivi il tuo nome e premi ENTRA.'); }
})();