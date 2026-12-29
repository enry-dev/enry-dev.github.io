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
  let roomGeneration = '', roomSessionReady = false;
  const peers = new Map();    // id -> connessione
  const remotes = new Map();  // id -> {avatar, state, seen}
  const peerDiagnostics = new Map();
  const PREFIX = 'starcity-v15-';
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
      pedestrians.splice(pedestrians.indexOf(p), 1);
      Ragdoll.shot(p.mesh);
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

  // investito: cade a terra su tutti gli schermi, senza andare in pezzi
  window.PedNet = {
    hit(p, vx, vz) {
      if (!p.netId) return;
      known.delete(p.netId);
      gone.add(p.netId);
      sendAll({k: 'phit', i: p.netId, v: [vx, vz]});
    },
    receive(msg) {
      const p = pedestrians.find(q => q.netId === msg.i);
      if (!p || !Array.isArray(msg.v) || !msg.v.every(Number.isFinite)) return;
      known.delete(p.netId);
      gone.add(p.netId);
      pedestrians.splice(pedestrians.indexOf(p), 1);
      Ragdoll.spawn(p.mesh, msg.v[0], msg.v[1]);
      playKillSound();
    }
  };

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
  // cartellino compatto nello stile della HUD: nome, stelle e barra della vita
  function nameTag(name, health = 100, stars = 0) {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    const font = "bold 26px Consolas, 'Courier New', monospace";
    const text = name + (stars ? ' ★' + stars : '');
    g.font = font;
    c.width = Math.ceil(Math.max(90, g.measureText(text).width + 20));
    c.height = 46;
    g.fillStyle = 'rgba(0,0,0,.6)';
    g.fillRect(0, 0, c.width, c.height);
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.fillText(text, c.width / 2, 18);
    g.fillStyle = '#444';
    g.fillRect(8, 35, c.width - 16, 5);
    g.fillStyle = '#fff';
    g.fillRect(8, 35, (c.width - 16) * Math.max(0, Math.min(100, health)) / 100, 5);
    const texture = new THREE.CanvasTexture(c);
    texture.minFilter = THREE.LinearFilter;
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({map: texture,
      depthTest: false, sizeAttenuation: false, fog: false}));
    const height = 0.032;  // circa il 2-3% dello schermo
    tag.scale.set(height * c.width / c.height, height, 1);
    tag.center.set(0.5, 0);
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
  const roomStorageKey = () => 'starcity-room-' + room;
  const load = () => { try { return JSON.parse(localStorage.getItem(roomStorageKey())); } catch (e) { return null; } };
  const newRoomGeneration = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const clearRoomSave = () => { try { localStorage.removeItem(roomStorageKey()); } catch (e) {} };

  function getPeerDiagnostics(id) {
    let stats = peerDiagnostics.get(id);
    if (!stats) {
      stats = {
        rttSamples: [], pendingPings: new Map(), pingsSent: 0, timeouts: 0,
        txPackets: 0, txChars: 0, rxPackets: 0, rxChars: 0, dropped: 0,
        lastPingAt: 0, lastTxAt: 0, lastRxAt: 0, lastRtcPoll: 0,
        rtcRtt: null, route: '--', outgoingKbps: null, rtcError: ''
      };
      peerDiagnostics.set(id, stats);
    }
    return stats;
  }

  function notePeerTraffic(stats, direction, text) {
    if (direction === 'tx') {
      stats.txPackets++;
      stats.txChars += text.length;
      stats.lastTxAt = performance.now();
    } else {
      stats.rxPackets++;
      stats.rxChars += text.length;
      stats.lastRxAt = performance.now();
    }
  }

  function receivePeerData(id, conn, text) {
    const stats = getPeerDiagnostics(id);
    notePeerTraffic(stats, 'rx', text);
    const msg = JSON.parse(text);
    if (msg.k === 'debug-ping') {
      const reply = JSON.stringify({k: 'debug-pong', t: msg.t});
      if (conn.open) {
        conn.send(reply);
        notePeerTraffic(stats, 'tx', reply);
      }
      return;
    }
    if (msg.k === 'debug-pong') {
      if (!stats.pendingPings.delete(msg.t)) return;
      const rtt = Math.max(0, performance.now() - msg.t);
      stats.rttSamples.push(rtt);
      if (stats.rttSamples.length > 12) stats.rttSamples.shift();
      return;
    }
    if (msg.k === 'room-session') {
      if (!isHost && typeof msg.g === 'string' && msg.g) {
        const saved = load();
        if (!saved || saved.generation !== msg.g) clearRoomSave();
        roomGeneration = msg.g;
        roomSessionReady = true;
      }
      return;
    }
    receive(id, msg);
  }

  function wire(conn, asHost) {
    const id = asHost ? conn.peer : 'host';
    const ready = () => {
      peers.set(id, conn);
      getPeerDiagnostics(id);
      lastWorld = lastHeard = 0;
      if (asHost && roomGeneration) {
        const text = JSON.stringify({k: 'room-session', g: roomGeneration});
        conn.send(text);
        notePeerTraffic(peerDiagnostics.get(id), 'tx', text);
      }
      say(running ? 'Collegato.' : 'Collegato! Premi INIZIA A GIOCARE.');
    };
    if (conn.open) ready(); else conn.on('open', ready);
    conn.on('data', text => receivePeerData(id, conn, text));
    conn.on('close', () => drop(id));
    conn.on('error', () => drop(id));
  }

  function refreshRtcDiagnostics(id, conn, stats, now) {
    const pc = conn.peerConnection || conn._peerConnection;
    if (!pc || typeof pc.getStats !== 'function' || now - stats.lastRtcPoll < 2000) return;
    stats.lastRtcPoll = now;
    pc.getStats().then(report => {
      if (peerDiagnostics.get(id) !== stats) return;
      let pair = null;
      report.forEach(item => {
        if (item.type === 'candidate-pair' && item.state === 'succeeded' && (item.selected || item.nominated)) {
          pair = item;
        }
      });
      if (!pair) {
        stats.route = '--';
        stats.rtcRtt = null;
        stats.outgoingKbps = null;
        return;
      }
      const local = pair.localCandidateId ? report.get(pair.localCandidateId) : null;
      const remote = pair.remoteCandidateId ? report.get(pair.remoteCandidateId) : null;
      stats.rtcRtt = Number.isFinite(pair.currentRoundTripTime)
        ? Math.round(pair.currentRoundTripTime * 1000)
        : null;
      stats.outgoingKbps = Number.isFinite(pair.availableOutgoingBitrate)
        ? Math.round(pair.availableOutgoingBitrate / 1000)
        : null;
      stats.route = local && remote
        ? `${local.candidateType || '?'}:${local.protocol || '?'}>${remote.candidateType || '?'}:${remote.protocol || '?'}`
        : '--';
      stats.rtcError = '';
    }).catch(error => {
      if (peerDiagnostics.get(id) !== stats) return;
      stats.rtcError = String(error && error.message || error).replace(/\s+/g, ' ').slice(0, 40);
      console.warn('Statistiche WebRTC non disponibili per il peer ' + id, error);
    });
  }

  function getMultiplayerDebugInfo() {
    if (!room) return '';
    const now = performance.now();
    const localId = String(peer && peer.id || myId || '--').slice(0, 18);
    const lines = [`NET ${isHost ? 'HOST' : 'CLIENT'} ROOM ${room} ID ${localId} PEERS ${peers.size} ONLINE ${online}`];
    if (!peers.size) {
      lines.push(`LINK ${busy ? 'RECONNECTING' : isHost ? 'WAITING FOR PLAYER' : 'CONNECTING'}`);
      return lines.join('\n');
    }

    peers.forEach((conn, id) => {
      const stats = getPeerDiagnostics(id);
      for (const [sentAt] of stats.pendingPings) {
        if (now - sentAt > 3500) {
          stats.pendingPings.delete(sentAt);
          stats.timeouts++;
        }
      }
      if (conn.open && now - stats.lastPingAt >= 1000) {
        const sentAt = now;
        const ping = JSON.stringify({k: 'debug-ping', t: sentAt});
        stats.pendingPings.set(sentAt, sentAt);
        stats.pingsSent++;
        stats.lastPingAt = now;
        conn.send(ping);
        notePeerTraffic(stats, 'tx', ping);
      }
      refreshRtcDiagnostics(id, conn, stats, now);

      const state = remotes.get(id);
      const name = String(state && state.state && state.state.name || id).replace(/[\r\n]/g, ' ').slice(0, 14);
      const channel = conn.dataChannel;
      const pc = conn.peerConnection || conn._peerConnection;
      const samples = stats.rttSamples;
      const avg = samples.length ? Math.round(samples.reduce((sum, value) => sum + value, 0) / samples.length) : null;
      const jitter = samples.length > 1
        ? Math.round(samples.slice(1).reduce((sum, value, index) => sum + Math.abs(value - samples[index]), 0) / (samples.length - 1))
        : null;
      const lastRx = stats.lastRxAt ? ((now - stats.lastRxAt) / 1000).toFixed(1) + 's' : '--';

      lines.push(`${name} ${conn.open ? 'OPEN' : 'CONNECTING'} RTT ${samples.length ? Math.round(samples[samples.length - 1]) : '--'}ms AVG ${avg === null ? '--' : avg} JIT ${jitter === null ? '--' : jitter} LOSS ${stats.timeouts}/${stats.pingsSent}`);
      lines.push(`  PC ${pc && pc.connectionState || '--'} ICE ${pc && pc.iceConnectionState || '--'} DC ${channel && channel.readyState || '--'}`);
      lines.push(`  LINK ${stats.route} RTC ${stats.rtcRtt === null ? '--' : stats.rtcRtt + 'ms'} OUT ${stats.outgoingKbps === null ? '--' : stats.outgoingKbps + 'kbps'}`);
      lines.push(`  DATA ${conn.reliable ? 'RELIABLE' : 'UNORDERED'} BUF ${channel && channel.bufferedAmount || 0} TX ${stats.txPackets}/${stats.txChars} RX ${stats.rxPackets}/${stats.rxChars} DROP ${stats.dropped} LAST ${lastRx}`);
      if (stats.rtcError) lines.push(`  RTC ERROR ${stats.rtcError}`);
    });
    return lines.join('\n');
  }
  window.getStarCityMultiplayerDebugInfo = getMultiplayerDebugInfo;

  const makePeer = id => new Promise((resolve, reject) => {
    const p = id ? new Peer(id) : new Peer();
    let opened = false;
    p.on('open', () => { if (!opened) { opened = true; resolve(p); } });
    p.on('error', e => {
      if (!opened) { p.destroy(); return reject(e); }
      // codice preso da un altro mentre ero senza rete: rientro come giocatore
      if (e.type !== 'unavailable-id' || p !== peer) return;
      p.destroy();
      peer = null;
      isHost = false;
      peers.clear();
      peerDiagnostics.clear();
      [...remotes.keys()].forEach(removeRemote);
      takeOver();
    });
    p.on('disconnected', () => setTimeout(() => { if (opened && !p.destroyed) p.reconnect(); }, 1000));
  });

  // prende in carico il mondo (riesce solo se nessun altro lo sta già tenendo)
  async function claim(restoreSnapshot = true) {
    let p;
    try { p = await makePeer(PREFIX + room); } catch (e) { return false; }
    if (peer) peer.destroy();
    peer = p;
    isHost = true;
    myId = 'host';
    nextVehicle = Math.max(0, ...worldVehicles.map(v => v.userData.netId || 0));
    nextPed = Math.max(0, ...pedestrians.map(q => q.netId || 0));
    const saved = restoreSnapshot ? load() : null;
    restore = restoreSnapshot && !mirrored ? saved : null;
    roomGeneration = saved && typeof saved.generation === 'string'
      ? saved.generation
      : newRoomGeneration();
    roomSessionReady = true;
    if (!restoreSnapshot) clearRoomSave();
    mirrored = pedsMirrored = false;
    known.clear();
    worldVehicles.forEach(v => { v.userData.netDriver = v.userData.target = null; });
    pedestrians.forEach(q => { q.target = null; });
    peer.on('connection', conn => wire(conn, true));
    say('Partita aperta. Codice: ' + room);
    return true;
  }

  async function connect() {
    roomSessionReady = false;
    let p;
    try { p = await makePeer(); } catch (e) { return false; }
    return new Promise(resolve => {
      const fail = () => { clearTimeout(timer); p.destroy(); resolve(false); };
      const conn = p.connect(PREFIX + room, OPTIONS);
      const timer = setTimeout(fail, 10000);
      p.on('error', fail);
      wire(conn, false);
      conn.on('open', () => {
        clearTimeout(timer);
        p.off('error', fail);
        if (peer) peer.destroy();
        peer = p;
        myId = p.id;
        resolve(true);
      });
    });
  }

  function opened() {
    try { localStorage.setItem('starcity-last', room); } catch (e) {}
    if (running) setMultiplayerPanel(false, false);
  }

  // in multiplayer le mod non esistono: se ne è già girata una si riparte da una pagina pulita
  function modsBlocked() {
    if (!window.StarCityMods?.lock()) return false;
    try { sessionStorage.setItem('starcity-mp', '1'); } catch (e) {}
    const url = new URL(location.href), code = input.value.trim().toUpperCase();
    if (code) url.searchParams.set('stanza', code);
    else url.searchParams.delete('stanza');
    say('Disattivo le mod e ricarico...');
    setTimeout(() => location.replace(url.href), 600);
    return true;
  }

  async function host() {
    if (!checkName() || busy || room) return;
    input.value = '';
    if (modsBlocked()) return;
    if (!window.Peer) return say('Libreria di rete non caricata: controlla internet.');
    busy = true;
    room = Array.from({length: 5}, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.random() * 32 | 0]).join('');
    if (await claim(false)) { input.value = room; opened(); }
    else { room = ''; say('Servizio non raggiungibile, riprova.'); }
    busy = false;
  }

  async function join() {
    if (!checkName() || busy || room) return;
    if (!window.Peer) return say('Libreria di rete non caricata: controlla internet.');
    const code = input.value.trim().toUpperCase();
    if (code.length !== 5) return say('Il codice ha 5 caratteri.');
    if (modsBlocked()) return;
    busy = true;
    room = code;
    say('Collegamento...');
    if (await connect()) opened();
    else { room = ''; say('Nessuna partita attiva con questo codice.'); }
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
      const seat = builder === 'buildClosedTruck' ? TRUCK_SEAT : v.userData.seat;
      driver.position.set(seat.x, seat.y, seat.z);
      driver.scale.setScalar(seat.s);
      v.add(driver);
    }
    Object.assign(v.userData, {hasDriver: true, driverMesh: driver, wasCivil: true});
  }

  function removeDriver(v) {
    const d = v.userData.driverMesh;
    if (d && d !== player && d.parent) d.parent.remove(d);
    if (d !== player) Object.assign(v.userData, {hasDriver: false, driverMesh: null, wasCivil: false});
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
        Object.assign(v.userData, {netId: id, health: 100, netHealth: 100, driveSpeed: 13,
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
      if (d === 1 && !u.hasDriver && !u.wasCivil && !u.civilGone && !u.isWrecked) addDriver(v);
      else if (d !== 1 && u.driverMesh !== player) removeDriver(v);
      // una riparazione non ancora ricevuta dagli altri non va annullata
      if (!((u.health ?? 100) > u.netHealth)) {
        if (h < (u.health ?? 100) && !(performance.now() - u.repairedAt < 1000)) damageVehicle(v, (u.health ?? 100) - h);
        u.netHealth = u.health ?? 100;
      }
      if (!mine && !u.netDriver) u.target = {p: [x, z], r};
    }
    byId.forEach((v, id) => { if (id !== undefined && !(performance.now() - v.userData.addedAt < 2000)) discard(v); });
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
  function seat(r, v, index = 0) {
    const old = r.avatar;
    if (old.parent) old.parent.remove(old);
    if (r.ride) {
      setPose(r.ride, [0, 0, 0, 0], 1);
      if (!(r.ride === car && mode === 'car')) Workshop.net.nitro(r.ride, false);
    }
    r.avatar = person('createPedestrianMesh', r.seed);
    r.ride = v;
    r.seat = index;
    if (v && index) sit(r.avatar, v, index);
    else if (v) mount(r.avatar, v);
    else {
      r.avatar.position.fromArray(r.state.p);
      scene.add(r.avatar);
    }
  }

  // ---------- armi, esplosioni, vita ----------
  const DAMAGE = {unarmed: 10, pistol: 25, smg: 12, rifle: 34, shotgun: 9};  // fucile a pompa: per pallettone
  let caughtUp = false;
  const blasts = [];
  const arr = v => [v.x, v.y, v.z].map(round);

  // annota le direzioni reali dei colpi, dispersione compresa
  let pellets = null;
  const spread = window.spreadDir;
  window.spreadDir = (...args) => {
    const dir = spread(...args);
    if (pellets) pellets.push(dir.clone());
    return dir;
  };

  // distanza lungo il colpo se attraversa il corpo (una capsula verticale), altrimenti null
  function rayHit(origin, dir, base, inVehicle) {
    const low = inVehicle ? 0.5 : 0.25, high = inVehicle ? 1.5 : 1.75;
    const a = new THREE.Vector3(base.x, base.y + low, base.z);
    const b = new THREE.Vector3(base.x, base.y + high, base.z);
    const onRay = new THREE.Vector3(), onBody = new THREE.Vector3();
    const end = dir.clone().multiplyScalar(200).add(origin);
    const gap = new THREE.Ray(origin, end.sub(origin).normalize()).distanceSqToSegment(a, b, onRay, onBody);
    const radius = inVehicle ? 1.1 : 0.45;
    return gap <= radius * radius ? origin.distanceTo(onRay) : null;
  }

  // un muro tra chi spara e il bersaglio ferma il colpo
  function covered(from, to) {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.5);
    for (let i = 2; i < steps - 1; i++) {
      const t = i / steps;
      if (collidesBuilding(from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t, 0.05)) return true;
    }
    return false;
  }

  const shoot = window.fireWeapon;
  window.fireWeapon = () => {
    const weapon = currentWeapon, before = ammo[weapon], count = activeDynamites.length;
    const punch = player.userData.nextPunchTime;
    pellets = [];
    let dirs;
    try { shoot(); } finally { dirs = pellets; pellets = null; }
    if (!peers.size) return;
    if (activeDynamites.length > count) {
      const d = activeDynamites[activeDynamites.length - 1];
      return sendAll({k: 'dyn', o: arr(d.mesh.position), v: arr(d.velocity)});
    }
    const punched = weapon === 'unarmed' && player.userData.nextPunchTime !== punch;
    if (!punched && !(ammo[weapon] < before)) return;
    const self = (mode === 'car' ? car.position : player.position).clone();
    // come nel gioco: i proiettili partono dalla telecamera, sotto il mirino
    const origin = punched ? self.clone().setY(self.y + 1) : camera.position.clone();
    const reach = punched ? 2.3 : WEAPONS[weapon].range;
    const skip = punched ? 0 : Math.max(0, origin.distanceTo(self) - 1);  // niente colpi alle spalle
    const hits = new Map();
    for (const dir of punched ? [aimDir.clone().setY(0).normalize()] : dirs) {
      let victim = null, best = reach;
      remotes.forEach((r, id) => {
        if (r.state.h <= 0) return;
        const base = (r.ride || r.avatar).position;
        const dist = rayHit(origin, dir, base, !!r.ride);
        if (dist !== null && dist > skip && dist < best && !covered(self, base)) {
          victim = id;
          best = dist;
        }
      });
      if (victim) hits.set(victim, (hits.get(victim) || 0) + (DAMAGE[weapon] || 25));
      if (!punched) {
        const end = dir.clone().multiplyScalar(best).add(origin);
        sendAll({k: 'shot', o: arr(getWeaponMuzzlePosition()), e: arr(end)});
      }
    }
    hits.forEach((amount, id) => {
      sendAll({k: 'hurt', to: id, by: myName, a: amount});
      showToast(`Colpito ${String(remotes.get(id).state.name).slice(0, 16)}!`);
    });
  };

  // ucciso da un altro giocatore: si va in pezzi come i civili, su tutti gli schermi
  let diedAt = 0;
  let selfDeathInProgress = false;
  let selfDeathCameraPose = null;
  let respawnPending = false;
  function showLocalDeathAnimation() {
    if (selfDeathInProgress) return;
    selfDeathInProgress = true;
    selfDeathCameraPose = {
      position: camera.position.clone(),
      quaternion: camera.quaternion.clone()
    };
    const deathCharacter = riding && standIn ? standIn : player;
    deathCharacter.visible = true;
    spawnDeathAnimation(deathCharacter);
    deathCharacter.visible = false;
    player.visible = false;
  }

  function die() {
    if (Crash.isFatal()) return; // già morto in un incidente
    if (performance.now() - diedAt < 1500) return;
    diedAt = performance.now();
    showLocalDeathAnimation();
    stopRiding(false);
    player.visible = false;
    sendAll({k: 'die', id: myId});
  }

  function showDeath(id) {
    const r = remotes.get(id);
    if (!r) return;
    spawnDeathAnimation(r.avatar);
    r.hiddenUntil = performance.now() + 1500;  // poi ricompare a casa
    playKillSound();
  }

  function hurt(amount, by) {
    const absorbed = Math.min(state.armor, amount);
    state.armor -= absorbed;
    state.health = Math.max(0, state.health - (amount - absorbed));
    updateHUD();
    showToast(`${String(by).slice(0, 16)} ti ha colpito`);
    if (state.health <= 0) die();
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
    const to = new THREE.Vector3().fromArray(msg.e);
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
    if (position.foreign && health > 0 && state.health <= 0) die();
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

  // ---------- polizia ----------
  // ognuno calcola gli inseguitori del proprio ricercato; gli altri ne vedono una copia
  const cops = new Map();  // id giocatore -> {c: volanti, o: agenti, h: elicotteri}
  const newPoliceCar = PoliceModels.createCar;
  PoliceModels.createCar = (...args) => {
    const g = newPoliceCar(...args);
    g.userData.net = ['buildPoliceNet'];
    return g;
  };
  // volante abbandonata o rubata: diventa un veicolo del mondo condiviso
  window.buildPoliceNet = () => {
    const g = PoliceModels.createCar();
    Object.assign(g.userData, {vx: 0, vz: 0, speedMult: 1, collisionCooldown: 0, vehicleType: 'police',
      isPolice: true, isAbandonedPolice: true, hasDriver: false, driverMesh: null,
      seat: {x: 0.4, y: -0.18, z: 0.3, s: 0.9}, cabinFloorY: 0.3, cabinRoofY: 1.8,
      collisionRadius: 2.2, health: 100});
    scene.add(g);
    return g;
  };

  function sendPolice() {
    if (!running || !peers.size) return;
    const row = o => [o.position.x, o.position.y, o.position.z, o.rotation.y].map(round);
    sendAll({k: 'cop', id: myId,
      c: policeCars.map(u => row(u.mesh)),
      o: policeCars.flatMap(u => u.officers.map(a => row(a.mesh))),
      h: policeHelicopters.map(row)});
  }
  setInterval(sendPolice, 100);

  const ghostMakers = {
    c: () => PoliceModels.createCar(),
    o: () => createOfficerMesh(),
    h: () => PoliceModels.createHelicopter()
  };

  function applyPolice(msg) {
    let group = cops.get(msg.id);
    if (!group) cops.set(msg.id, group = {c: [], o: [], h: []});
    for (const kind of ['c', 'o', 'h']) {
      const list = group[kind], rows = msg[kind];
      while (list.length > rows.length) scene.remove(list.pop().mesh);
      rows.forEach((row, i) => {
        if (!list[i]) {
          const mesh = ghostMakers[kind]();
          mesh.position.fromArray(row);
          if (mesh.userData.searchLight) mesh.userData.searchLight.visible = false;
          scene.add(mesh);
          list[i] = {mesh};
        }
        list[i].row = row;
      });
    }
  }

  function removePolice(id) {
    const group = cops.get(id);
    if (group) [...group.c, ...group.o, ...group.h].forEach(g => scene.remove(g.mesh));
    cops.delete(id);
  }

  function animatePolice(dt, k) {
    const on = Math.floor(performance.now() / 160) % 2 === 0;
    cops.forEach(group => {
      for (const kind of ['c', 'o', 'h']) for (const {mesh, row} of group[kind]) {
        const dist = Math.hypot(row[0] - mesh.position.x, row[2] - mesh.position.z);
        approach(mesh, row[0], row[2], row[3], k);
        mesh.position.y = row[1];
        const u = mesh.userData;
        if (kind === 'o') animateHumanoid(mesh, Math.min(3, dist * 10), dt);
        if (kind === 'c' && u.lightL) {
          u.lightL.material.color.setHex(on ? 0xff0000 : 0x330000);
          u.lightR.material.color.setHex(on ? 0x000033 : 0x0000ff);
        }
        if (kind === 'h' && u.rotor) {
          u.rotor.rotation.y += dt * 24;
          u.tailRotor.rotation.x += dt * 32;
        }
      }
    });
  }

  // l'ospite consegna al mondo condiviso le volanti lasciate dalla sua polizia
  function reportPoliceCars() {
    if (!mirrored) return;
    for (const v of worldVehicles) {
      const u = v.userData;
      if (u.netId || !u.net || u.net[0] !== 'buildPoliceNet') continue;
      u.netId = 1e6 + Math.floor(Math.random() * 1e9);
      u.netHealth = u.health;
      u.addedAt = performance.now();
      sendAll({k: 'vadd', i: u.netId, x: v.position.x, z: v.position.z, r: v.rotation.y});
    }
  }

  function addPoliceCar(msg) {
    if (worldVehicles.some(v => v.userData.netId === msg.i)) return;
    const v = window.buildPoliceNet();
    v.position.set(msg.x, 0, msg.z);
    v.rotation.y = msg.r;
    Object.assign(v.userData, {netId: msg.i, driveSpeed: 13});
    worldVehicles.push(v);
  }

  // ---------- derapata degli altri ----------
  // stesso fumo del gioco: si presta per un attimo il veicolo altrui a emitDriftSmoke
  function driftSmoke(r, v, dt) {
    const keep = [car, carSpeed, carDriftVelocity.x, carDriftVelocity.z, driftSmokeTimer, currentDriftIntensity];
    const [speed, x, z] = r.state.f;
    car = v;
    carSpeed = speed;
    carDriftVelocity.set(x, 0, z);
    driftSmokeTimer = r.smoke || 0;
    try { emitDriftSmoke(dt); }
    finally {
      r.smoke = driftSmokeTimer;
      [car, carSpeed, , , driftSmokeTimer, currentDriftIntensity] = keep;
      carDriftVelocity.set(keep[2], 0, keep[3]);
    }
  }

  // posizione stimata "adesso": compensa il ritardo tra un pacchetto e l'altro
  function predicted(r) {
    const s = r.state;
    if (!s.f) return [s.p[0], s.p[2]];
    const age = Math.min(0.1, (performance.now() - r.seen) / 1000 + 0.04);
    return [s.p[0] + (Math.sin(s.r) * s.f[0] + s.f[1]) * age, s.p[2] + (Math.cos(s.r) * s.f[0] + s.f[2]) * age];
  }

  // ---------- passeggeri (moto e quad esclusi) ----------
  const SEATS = {buildVehicle: 3, buildPoliceNet: 3, buildSupercar: 1, buildClosedTruck: 1};
  let riding = null, standIn = null;  // riding = {id, seat} quando sono passeggero
  const capacity = v => (v.userData.net && SEATS[v.userData.net[0]]) || 0;
  const byNet = id => worldVehicles.find(v => v.userData.netId === id && !v.userData.isWrecked);

  function sit(mesh, v, index) {
    mesh.userData.driving = true; // seduto: nessun ingrandimento
    const d = v.userData.net[0] === 'buildClosedTruck' ? TRUCK_SEAT : v.userData.seat;
    const side = Math.abs(d.x) || 0.45;
    mesh.position.set(index === 2 ? side : -side, d.y, index > 1 ? d.z - 0.95 : d.z);
    mesh.rotation.set(0, 0, 0);
    mesh.scale.setScalar(d.s);
    const limbs = mesh.userData.limbs;
    if (limbs) ['leftLeg', 'rightLeg'].forEach(k => { if (limbs[k]) limbs[k].visible = false; });
    v.add(mesh);
  }

  function stopRiding(stepOut) {
    if (!riding) return;
    const v = worldVehicles.find(w => w.userData.netId === riding.id);
    riding = null;
    if (standIn && standIn.parent) standIn.parent.remove(standIn);
    standIn = null;
    if (stepOut && v) placePlayerBesideVehicle(v, 2.5);
    updatePlayerVisibility();
  }

  const visibility = window.updatePlayerVisibility;
  window.updatePlayerVisibility = () => {
    visibility();
    if (riding || selfDeathInProgress) player.visible = false;
  };
  const updateCamera = window.updateCamera;
  window.updateCamera = dt => {
    if (selfDeathCameraPose && selfDeathInProgress) {
      camera.position.copy(selfDeathCameraPose.position);
      camera.quaternion.copy(selfDeathCameraPose.quaternion);
      return;
    }
    updateCamera(dt);
  };

  const interact = window.toggleVehicle;
  window.toggleVehicle = () => {
    if (riding) return stopRiding(true);
    if (mode === 'foot') {
      let ride = null, best = 5;
      remotes.forEach(r => {
        if (!r.ride || !r.state.v || !capacity(r.ride)) return;
        const d = dist2D(player.position, r.ride.position);
        if (d < best) { ride = r.ride; best = d; }
      });
      if (ride) {
        const id = ride.userData.netId;
        const taken = [...remotes.values()].filter(r => r.state.q && r.state.q[0] === id).map(r => r.state.q[1]);
        let index = 1;
        while (taken.includes(index)) index++;
        if (index > capacity(ride)) return showToast('Veicolo pieno');
        riding = {id, seat: index};
        standIn = person('createPedestrianMesh', [...myName].reduce((h, ch) => h * 31 + ch.charCodeAt(0) | 0, 7));
        sit(standIn, ride, index);
        updatePlayerVisibility();
        return showToast('Sei salito come passeggero (E per scendere)');
      }
    }
    interact();
  };

  function followRide() {
    if (!riding) return;
    const v = byNet(riding.id);
    if (!v || mode !== 'foot') return stopRiding(!!v && mode === 'foot');
    if (standIn.parent !== v) sit(standIn, v, riding.seat);
    player.position.set(v.position.x, 0, v.position.z);
    player.visible = false;
  }

  // da passeggero non si cammina; un arresto fa scendere
  document.addEventListener('DOMContentLoaded', () => {
    const walk = window.updatePlayerFoot, arrest = window.doArrest;
    window.updatePlayerFoot = dt => { if (riding) followRide(); else walk(dt); };
    window.doArrest = () => {
      if (state.health <= 0) {
        if (respawnPending) return;
        respawnPending = true;
        // negli incidenti niente frantumazione: il corpo resta disteso
        if (!Crash.isFatal()) showLocalDeathAnimation();
        Object.keys(keys).forEach(key => {keys[key] = false;});
        mouseHeld = false;
        stopRiding(false);
        showBustedScreen(true);
        setTimeout(() => {
          Object.keys(keys).forEach(key => {keys[key] = false;});
          respawnPending = false;
          selfDeathInProgress = false;
          selfDeathCameraPose = null;
          Crash.reset();
          arrest(false);
        }, BUSTED_SCREEN_DURATION);
        return;
      }
      stopRiding(false);
      arrest();
    };
  });

  // ---------- investimenti ----------
  // decide la vittima: se un veicolo guidato da un altro mi travolge, vado in pezzi
  function runOver() {
    if (mode !== 'foot' || riding || state.health <= 0) return;
    remotes.forEach(r => {
      const v = r.ride, f = r.state.f;
      if (!v || !r.state.v || !f || state.health <= 0) return;
      const h = v.rotation.y;
      v.userData.runningOver = Math.hypot(Math.sin(h) * f[0] + f[1], Math.cos(h) * f[0] + f[2]) >= 1;
      if (!v.userData.runningOver) return;  // veicolo praticamente fermo
      const dx = player.position.x - v.position.x, dz = player.position.z - v.position.z;
      const side = dx * Math.cos(h) - dz * Math.sin(h);
      let ahead = dx * Math.sin(h) + dz * Math.cos(h);
      const kind = v.userData.net ? v.userData.net[0] : '';
      const [width, length] = kind === 'buildClosedTruck' ? [1.7, 5.35]
        : kind === 'buildMotorcycle' || kind === 'buildQuad' ? [0.6, 1.1] : [1.05, 2.3];
      if (kind === 'buildClosedTruck') ahead += 3.5;  // centro della sagoma, rimorchio compreso
      // di striscio o fuori dalla sagoma: si azzera
      if (Math.abs(side) > width || Math.abs(ahead) > length + 1) { r.entry = 0; return; }
      if (!r.entry) { r.entry = Math.sign(ahead) || 1; return; }
      // si muore solo quando il veicolo è passato da un capo all'altro
      if (Math.sign(ahead) === r.entry || Math.abs(ahead) < length * 0.6) return;
      r.entry = 0;
      state.health = 0;
      updateHUD();
      showToast(`${String(r.state.name).slice(0, 16)} ti ha investito`);
      die();
    });
  }

  // ---------- monete: stesse per tutti, soldi personali ----------
  const respawn = window.respawnCoin;
  window.respawnCoin = coin => {
    if (!guest()) return respawn(coin);
    coin.userData.taken = [round(coin.position.x), round(coin.position.z)];
    sendAll({k: 'coin', i: coins.indexOf(coin)});
    coin.position.x = 1e5;  // nascosta finché non arriva il posto nuovo
  };

  function applyCoins(list) {
    (list || []).forEach(([x, z], i) => {
      const c = coins[i];
      if (!c) return;
      const old = c.userData.taken;
      if (old && old[0] === x && old[1] === z) return;
      c.userData.taken = null;
      c.position.x = x;
      c.position.z = z;
    });
  }

  // ---------- pausa e scheda nascosta: il mondo non si ferma ----------
  let lastTick = performance.now(), lastSent = 0;
  function backgroundTick() {
    const now = performance.now(), dt = Math.min(0.05, (now - lastTick) / 1000);
    lastTick = now;
    if (!running || !peers.size || !(paused || document.hidden)) return;
    clock.getDelta();  // fa avanzare il tempo di gioco
    if (isHost) {
      updateDayNight(dt);
      worldVehicles.forEach(v => updateVehicleDoors(v, dt));
      updateTraffic(dt);
      updatePedestrians(dt);
      removeDestroyedVehicles();
    }
    updateDynamites(dt);
    updateExplosionEffects(dt);
    updateDeathAnimations(dt);
    checkBusted();
    if (document.hidden) {  // qui il browser rallenta i timer della pagina
      sendPlayer();
      if (now - lastSent > 60) { sendWorld(); lastSent = now; }
    } else {
      renderer.render(scene, camera);
    }
  }
  try {  // il timer di un worker non viene rallentato quando la scheda è nascosta
    const code = 'setInterval(() => postMessage(0), 33)';
    new Worker(URL.createObjectURL(new Blob([code], {type: 'text/javascript'}))).onmessage = backgroundTick;
  } catch (e) {
    setInterval(backgroundTick, 33);
  }

  // ---------- sincronizzazione ----------
  function sendAll(msg, except) {
    const text = JSON.stringify(msg);
    peers.forEach((c, id) => {
      if (id === except || !c.open) return;
      const stats = peerDiagnostics.get(id);
      if ((c.dataChannel?.bufferedAmount || 0) >= 64000) {
        if (stats) stats.dropped++;
        return;
      }
      c.send(text);
      if (stats) notePeerTraffic(stats, 'tx', text);
    });
  }

  function sendHorn() {
    if (!room || !running || mode !== 'car' || !car || car.userData.isWrecked || !peers.size) return;
    sendAll({k: 'horn', id: myId, p: [round(car.position.x), round(car.position.y), round(car.position.z)],
      t: car.userData.vehicleType});
  }

  function sendPlayer() {  // 30 volte al secondo
    if (!running || !peers.size) return;
    if (!isHost) { reportPoliceCars(); reportChanges(); reportPeds(); }
    const driving = mode === 'car' && car;
    const o = driving ? car : player;
    sendAll({k: 'p', q: riding ? [riding.id, riding.seat] : null, s: state.wanted, w: currentWeapon, h: Math.round(state.health), name: myName, id: myId, n: ++seq, p: [round(o.position.x), round(o.position.y), round(o.position.z)],
      r: round(o.rotation.y), v: driving ? car.userData.netId || null : null,
      c: driving ? modsOf(car) : null, x: driving && !!car.userData.nitroActive,
      f: driving ? [carSpeed, carDriftVelocity.x, carDriftVelocity.z].map(round) : null,
      a: driving ? poseOf(car) : null, z: !driving && Crash.isFatal() ? 1 : 0});
  }
  setInterval(sendPlayer, 1000 / 30);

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

  function sendWorld() {  // 15 volte al secondo, solo chi guida il mondo
    if (!isHost || !running || restore || !peers.size) return;
    if (mode === 'car' && car.userData.netDriver) leaveCar('Veicolo già occupato');
    const q = pedestrians.map(p => {
      const m = p.mesh;
      p.netId ||= ++nextPed;
      return [p.netId, ...(m.userData.look3d || ['createPedestrianMesh', p.netId]),
        round(m.position.x), round(m.position.z), round(m.rotation.y), round(m.position.y), round(m.rotation.x)];
    });
    const list = listVehicles();
    sendAll({q, online: peers.size + 1, b: blasts, m: coins.map(c => [round(c.position.x), round(c.position.z)]), k: 'w', n: ++worldSeq, t: Math.round(dayTime * 10000) / 10000, l: list});
  }
  setInterval(sendWorld, 1000 / 15);

  let lastWorld = 0;
  function receive(from, msg) {
    if (!running) return;
    if (msg.k === 'horn') {
      if (!Array.isArray(msg.p) || msg.p.length < 3 || !msg.p.slice(0, 3).every(Number.isFinite)) return;
      if (isHost) {
        msg.id = from;
        sendAll(msg, from);
      }
      playVehicleHorn({x: msg.p[0], y: msg.p[1], z: msg.p[2]}, msg.t);
      return;
    }
    if (msg.k === 'w') {
      if (isHost || msg.n <= lastWorld) return;
      lastWorld = msg.n;
      lastHeard = performance.now();
      blasts.length = 0;
      blasts.push(...msg.b);
      if (Math.abs(msg.t - dayTime) > 0.002) dayTime = msg.t;
      online = msg.online;
      applyPeds(msg.q);
      applyCoins(msg.m);
      catchUp(msg.b);
      return applyWorld(msg.l);
    }
    if (msg.k === 'cop') {
      if (isHost) { msg.id = from; sendAll(msg, from); }
      return applyPolice(msg);
    }
    if (msg.k === 'coin') return void (isHost && coins[msg.i] && respawn(coins[msg.i]));
    if (msg.k === 'vadd') return void (isHost && addPoliceCar(msg));
    if (msg.k === 'shot' || msg.k === 'dyn' || msg.k === 'hurt' || msg.k === 'die') {
      if (isHost) sendAll(msg, from);
      if (msg.k === 'shot') tracer(msg);
      else if (msg.k === 'dyn') remoteDynamite(msg);
      else if (msg.k === 'die') showDeath(msg.id);
      else if (msg.to === myId) hurt(msg.a, msg.by);
      return;
    }
    if (msg.k === 'phit') {
      if (isHost) sendAll(msg, from);
      return PedNet.receive(msg);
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
    removePolice(id);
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
    peerDiagnostics.delete(id);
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
    if (!room || !running || restore || !meRestored || !roomSessionReady) return;
    const old = load();
    const world = isHost || mirrored ? {t: dayTime, b: blasts, l: listVehicles()} : old && old.world;
    const o = mode === 'car' ? car.position : player.position;
    const me = {money: state.money, health: state.health, armor: state.armor, wanted: state.wanted,
      ammo: {...ammo}, pos: [o.x, 0, o.z]};
    try { localStorage.setItem(roomStorageKey(), JSON.stringify({world, me, generation: roomGeneration})); } catch (e) {}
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
        catchUp(w.b);
        blasts.push(...w.b);
      }
    }
    // chi guida il mondo non risponde più: si cambia
    if (!isHost && lastHeard && performance.now() - lastHeard > 6000) drop('host');
  }, 500);
  setInterval(save, 3000);
  window.addEventListener('pagehide', () => {
    if (room && isHost && peers.size === 0) clearRoomSave();
    else save();
    if (peer) peer.destroy();
  });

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
    animatePolice(dt, k);
    followRide();
    runOver();
    remotes.forEach((r, id) => {
      if (performance.now() - r.seen > 8000) return removeRemote(id);
      const s = r.state;
      const index = s.q ? s.q[1] : 0;
      const v = (s.q ? byNet(s.q[0]) : s.v ? byNet(s.v) : null) || null;
      if (v !== r.ride || index !== r.seat) seat(r, v, v ? index : 0);
      if (v && !index && !(v === car && mode === 'car')) {
        v.userData.target = {p: predicted(r), r: s.r};
        if (s.f) driftSmoke(r, v, dt);
        setPose(v, s.a, k);
        if (!isHost) Workshop.net.write(v, s.c);
        Workshop.net.nitro(v, !!s.x);
      }
      arm(r, v ? null : s.w);
      const name = String(s.name || '?').slice(0, 16), label = `${name}|${s.h}|${s.s}`;
      if (label !== r.label) {
        disposeTag(r.tag);
        r.tag = nameTag(name, s.h, s.s | 0);
        r.label = label;
      }
      if (v && !(v === car && mode === 'car')) {
        v.userData.target = {p: predicted(r), r: s.r};
        if (s.f) driftSmoke(r, v, dt);
        setPose(v, s.a, k);
        if (!isHost) Workshop.net.write(v, s.c);
        Workshop.net.nitro(v, !!s.x);
      }
      const a = r.avatar;
      if (!v) {
        const dist = Math.hypot(s.p[0] - a.position.x, s.p[2] - a.position.z);
        approach(a, s.p[0], s.p[2], s.r, k);
        a.position.y = s.p[1];
        if (!s.z) animateHumanoid(a, Math.min(10, dist * 20), dt);
      }
      lieDown(r, !v && !!s.z);
      const at = v || a;
      r.avatar.visible = r.tag.visible = !(performance.now() < r.hiddenUntil);
      r.tag.position.set(at.position.x, at.position.y + 2.5 + r.seat * 0.4, at.position.z);
    });
  })();

  // posa del corpo di chi è morto in un incidente (la stessa che vede lui)
  function lieDown(r, down) {
    if (down === !!r.down) return;
    r.down = down;
    const a = r.avatar, limbs = a.userData.limbs || {};
    a.rotation.order = down ? 'YXZ' : 'XYZ';
    a.rotation.x = down ? Math.PI / 2 : 0;
    const pose = {leftArm: [-2.6, -0.8], rightArm: [-0.4, 0.9], leftLeg: [0.25, -0.2], rightLeg: [-0.1, 0.25]};
    for (const [name, [x, z]] of Object.entries(pose)) {
      if (limbs[name]) limbs[name].rotation.set(down ? x : 0, 0, down ? z : 0);
    }
  }

  // ---------- interfaccia ----------
  // struttura in index.html, stile in css/style.css
  const panel = document.getElementById('mp-panel');
  const startOverlay = document.getElementById('start-overlay');
  let startOverlayDisplayBeforeMp = null;
  const find = id => panel.querySelector('#' + id);
  const input = find('mp-in');
  const status = find('mp-status');
  function say(text) {
    status.textContent = text;
    status.hidden = !text;
  }
  const nameInput = find('mp-name');
  function setMultiplayerPanel(open, restoreStartOverlay) {
    if (open) {
      say('');
      startOverlayDisplayBeforeMp = startOverlay.style.display;
      startOverlay.style.display = 'none';
      document.body.classList.add('mp-menu-open');
      panel.style.display = 'block';
      return;
    }
    panel.style.display = 'none';
    document.body.classList.remove('mp-menu-open');
    if (startOverlayDisplayBeforeMp !== null) {
      startOverlay.style.display = restoreStartOverlay ? startOverlayDisplayBeforeMp : 'none';
      startOverlayDisplayBeforeMp = null;
    }
  }
  try { input.value = localStorage.getItem('starcity-last') || ''; } catch (e) {}
  try { nameInput.value = localStorage.getItem('starcity-name') || ''; } catch (e) {}
  function checkName() {
    const name = nameInput.value.trim();
    if (name.length < 2) { say('Scrivi un nome di almeno 2 caratteri.'); nameInput.focus(); return false; }
    if (!room) myName = name;
    try { localStorage.setItem('starcity-name', name); } catch (e) {}
    return true;
  }
  async function connectAndStart(action) {
    await action();
    if (!room || busy) return;
    const start = document.getElementById('start-btn');
    if (start.disabled) return say('Il gioco sta ancora caricando, riprova tra un attimo.');
    setMultiplayerPanel(false, true);
    start.click();
  }
  find('mp-host').onclick = () => connectAndStart(host);
  find('mp-ok').onclick = () => connectAndStart(join);
  find('mp-copy').onclick = () => {
    const url = new URL(location.href);
    url.searchParams.set('stanza', input.value.toUpperCase());
    navigator.clipboard.writeText(url.href).then(() => say('Link copiato: ' + input.value));
  };
  ['keydown', 'keyup', 'mousedown', 'touchstart'].forEach(type => panel.addEventListener(type, e => e.stopPropagation()));

  // in partita: solo codice e giocatori online, senza pulsanti né pannello
  function place() {
    if (running && !wasRunning) setMultiplayerPanel(false, false);
    wasRunning = running;
    const hasRoom = !!room && !busy;
    panel.classList.toggle('has-room', hasRoom);
    find('mp-join-title').textContent = hasRoom ? 'CODICE DELLA PARTITA' : 'UNISCITI ALLA PARTITA';
    find('mp-new').hidden = find('mp-ok').hidden = hasRoom;
    find('mp-copy').hidden = !hasRoom;
    input.readOnly = nameInput.readOnly = hasRoom;
    hud.style.display = running && room ? 'block' : 'none';
    const map = document.getElementById('minimap-wrap').getBoundingClientRect();
    if (!map.width) return;
    const count = isHost ? peers.size + 1 : peers.size ? online : 1;
    hud.textContent = `CODICE ${room}\n${busy && !peers.size ? 'RICONNESSIONE...' : 'ONLINE: ' + count}`;
    Object.assign(hud.style, {left: map.left + 'px', bottom: innerHeight - map.top + 10 + 'px', width: map.width + 'px'});
  }
  const toggle = () => {
    if (running && room) return;
    setMultiplayerPanel(panel.style.display !== 'block', true);
    place();
    if (document.pointerLockElement) document.exitPointerLock();
  };
  document.getElementById('mp-open').onclick = toggle;
  find('mp-close').onclick = () => setMultiplayerPanel(false, true);
  // riquadro in partita, di sola lettura
  const hud = document.getElementById('mp-hud');
  setInterval(place, 500);
  window.addEventListener('resize', place);

  window.addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); toggle(); } });
  // chi apre un link di invito entra da solo
  const invited = new URLSearchParams(location.search).get('stanza');
  let reloaded = false;
  try { reloaded = sessionStorage.getItem('starcity-mp') === '1'; } catch (e) {}
  if (reloaded && !invited) {
    input.value = '';
    toggle();
    say('Mod disattivate. Premi di nuovo CREA PARTITA.');
  }
  if (invited) { input.value = invited; toggle(); say('Scrivi il tuo nome e premi ENTRA.'); }

  window.StarCityMultiplayer = {
    isActive: () => !!room,
    honk: sendHorn,
    getPlayers: () => {
      const now = performance.now();
      return [...remotes.values()]
        .filter(remote => remote.state && now - remote.seen <= 8000 && !(now < (remote.hiddenUntil || 0)))
        .map(remote => {
          const target = remote.ride || remote.avatar;
          return {x: target.position.x, z: target.position.z};
        });
    }
  };
})();