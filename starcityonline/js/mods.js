// STAR CITY — SISTEMA MOD
// Pannello nascosto nel menu iniziale (tasto M) per caricare mod .js.
// Ogni mod DEVE dichiarare: name, description, version, author.
// Guida completa per chi scrive mod: MOD-GUIDE.txt
(() => {
'use strict';

const STORAGE_KEY = 'starcity-mods-v1';
const MAX_ERRORS = 5;            // dopo tot errori a runtime la mod viene sospesa
const MAX_FILE_BYTES = 1024 * 1024; // 1 MB per file mod
const REQUIRED_FIELDS = [
  ['name', 'nome'],
  ['description', 'descrizione'],
  ['version', 'versione'],
  ['author', 'autore']
];

const mods = [];          // {id, name, description, version, author, code, enabled, def, status, error, errors}
let pendingRegistration = null;
let panelOpen = false;

const $ = id => document.getElementById(id);

// ---------------------------------------------------------------------
// STORAGE
// ---------------------------------------------------------------------
function loadStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch (error) {
    console.warn('[MOD] Impossibile leggere le mod salvate.', error);
    return [];
  }
}

function saveStored() {
  try {
    const data = mods.map(m => ({
      id: m.id, name: m.name, description: m.description, version: m.version,
      author: m.author, code: m.code, enabled: m.enabled
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch (error) {
    console.warn('[MOD] Impossibile salvare le mod.', error);
    setMessage('Memoria del browser piena: la mod funziona ma non resterà salvata dopo il riavvio.', 'warn');
    return false;
  }
}

// ---------------------------------------------------------------------
// VALIDAZIONE
// ---------------------------------------------------------------------
function slug(text) {
  return String(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function validateDefinition(def) {
  if (!def || typeof def !== 'object') {
    return {ok: false, errors: ['La mod non ha chiamato StarCity.registerMod({...}) con un oggetto valido.']};
  }
  const errors = [];
  REQUIRED_FIELDS.forEach(([field, label]) => {
    const value = def[field];
    if (typeof value !== 'string' && typeof value !== 'number') {
      errors.push(`Manca il campo obbligatorio "${field}" (${label}).`);
    } else if (String(value).trim() === '') {
      errors.push(`Il campo "${field}" (${label}) è vuoto.`);
    }
  });
  if (!errors.length) {
    if (String(def.name).length > 60) errors.push('"name" è troppo lungo (max 60 caratteri).');
    if (String(def.description).length > 400) errors.push('"description" è troppo lunga (max 400 caratteri).');
    if (String(def.version).length > 20) errors.push('"version" è troppo lunga (max 20 caratteri).');
    if (String(def.author).length > 60) errors.push('"author" è troppo lungo (max 60 caratteri).');
  }
  return {ok: errors.length === 0, errors};
}

// ---------------------------------------------------------------------
// API ESPOSTA ALLE MOD
// ---------------------------------------------------------------------
function currentActor() {
  return mode === 'car' ? car : player;
}

function buildGameApi() {
  const game = {
    // librerie e oggetti principali (getter: restano aggiornati anche se il gioco li sostituisce)
    get THREE() {return THREE;},
    get scene() {return scene;},
    get camera() {return camera;},
    get renderer() {return renderer;},
    get clock() {return clock;},
    get state() {return state;},
    get player() {return player;},
    get car() {return car;},
    get mode() {return mode;},
    get actor() {return currentActor();},
    get running() {return running;},
    get paused() {return paused;},
    get keys() {return keys;},
    get dayTime() {return dayTime;},
    set dayTime(value) {dayTime = ((Number(value) % 1) + 1) % 1;},
    get pedestrians() {return pedestrians;},
    get policeCars() {return policeCars;},
    get policeHelicopters() {return policeHelicopters;},
    get worldVehicles() {return worldVehicles;},
    get coins() {return coins;},
    get weapons() {return WEAPONS;},
    get ammo() {return ammo;},
    get currentWeapon() {return currentWeapon;},
    constants: {BLOCKS, BLOCK_SIZE, ROAD_WIDTH, CITY_HALF, MAX_STARS},

    // azioni
    toast(message) {showToast(String(message));},
    updateHUD() {updateHUD();},
    addMoney(amount) {
      state.money = Math.max(0, state.money + Number(amount || 0));
      updateHUD();
    },
    setMoney(amount) {
      state.money = Math.max(0, Number(amount) || 0);
      updateHUD();
    },
    setHealth(value) {
      state.health = Math.max(0, Math.min(100, Number(value)));
      updateHUD();
    },
    setArmor(value) {
      state.armor = Math.max(0, Math.min(100, Number(value)));
      updateHUD();
    },
    setWanted(stars) {
      if (state.permanentWanted) return false;
      state.wanted = Math.max(0, Math.min(MAX_COMMAND_STARS, Math.floor(Number(stars) || 0)));
      lastCrimeTime = clock.elapsedTime;
      updateHUD();
      return true;
    },
    spawnPoliceCars(count) {return spawnPoliceCarsInFront(Math.max(1, Math.min(20, count | 0)));},
    spawnCivilCars(count, vehicleType) {
      return spawnCivilCarsInFront(Math.max(1, Math.min(20, count | 0)), vehicleType || null);
    },
    switchWeapon(key) {switchWeapon(key);},
    // esplosione (stessa della dinamite) in una posizione THREE.Vector3
    explode(position) {explodeDynamite(position.clone ? position.clone() : new THREE.Vector3(position.x, position.y || 0, position.z));},
    // danneggia un veicolo (0-100 di salute): vehicle = game.car o un elemento di game.worldVehicles
    damageVehicle(vehicle, amount) {damageVehicle(vehicle, Number(amount) || 0);},
    pause(forceState) {togglePause(forceState);},
    vehicleTypes() {
      return {cars: Object.keys(VEHICLE_TYPES).concat('truck'), bikes: Object.keys(BIKE_TYPES).concat('quad')};
    },
    runCommand(text) {executeConsoleCommand(String(text));}
  };
  return game;
}

function buildModApi(mod) {
  const game = buildGameApi();
  const storageKey = 'starcity-mod-data:' + mod.id;
  const api = {
    game,
    mod: {id: mod.id, name: mod.name, version: mod.version, author: mod.author},
    log: (...args) => console.log(`[MOD ${mod.name}]`, ...args),
    warn: (...args) => console.warn(`[MOD ${mod.name}]`, ...args),
    toast: message => game.toast(message),
    // salvataggio dati privato della mod (solo valori serializzabili in JSON)
    storage: {
      get(key, fallback) {
        try {
          const all = JSON.parse(localStorage.getItem(storageKey) || '{}');
          return key in all ? all[key] : fallback;
        } catch (error) {return fallback;}
      },
      set(key, value) {
        try {
          const all = JSON.parse(localStorage.getItem(storageKey) || '{}');
          all[key] = value;
          localStorage.setItem(storageKey, JSON.stringify(all));
          return true;
        } catch (error) {return false;}
      },
      remove(key) {
        try {
          const all = JSON.parse(localStorage.getItem(storageKey) || '{}');
          delete all[key];
          localStorage.setItem(storageKey, JSON.stringify(all));
        } catch (error) {/* ignora */}
      }
    },
    // comando console della mod (si apre con TAB, es. "/miamod ciao")
    registerCommand(name, handler, help) {
      const clean = String(name || '').toLowerCase().replace(/^\/+/, '');
      if (!clean || typeof handler !== 'function') return false;
      mod.commands[clean] = {handler, help: help || ''};
      return true;
    },
    // elementi creati dalla mod (DOM / oggetti Three.js) rimossi automaticamente alla disattivazione
    track(item) {
      mod.tracked.push(item);
      return item;
    },
    addToScene(object3d) {
      scene.add(object3d);
      mod.tracked.push(object3d);
      return object3d;
    },
    addElement(element, parent) {
      (parent || document.body).appendChild(element);
      mod.tracked.push(element);
      return element;
    }
  };
  return api;
}

// ---------------------------------------------------------------------
// ESECUZIONE / CICLO DI VITA
// ---------------------------------------------------------------------
function describeError(error) {
  if (!error) return 'Errore sconosciuto';
  return (error.name ? error.name + ': ' : '') + (error.message || String(error));
}

function runCode(code, label) {
  pendingRegistration = null;
  const StarCity = {
    registerMod(def) {pendingRegistration = def; return true;},
    version: '1.0'
  };
  let fn;
  try {
    fn = new Function('StarCity', `${code}\n//# sourceURL=starcity-mod-${slug(label) || 'mod'}.js`);
  } catch (error) {
    return {ok: false, error: 'Errore di sintassi: ' + describeError(error)};
  }
  try {
    fn(StarCity);
  } catch (error) {
    pendingRegistration = null;
    return {ok: false, error: 'Errore durante il caricamento: ' + describeError(error)};
  }
  const def = pendingRegistration;
  pendingRegistration = null;
  return {ok: true, def};
}

function safeCall(mod, hook, ...args) {
  const fn = mod.def && mod.def[hook];
  if (mod.status !== 'active' || typeof fn !== 'function') return;
  try {
    fn.call(mod.def, ...args, mod.api);
  } catch (error) {
    mod.errors++;
    mod.error = `${hook}: ${describeError(error)}`;
    console.error(`[MOD ${mod.name}] errore in ${hook}`, error);
    if (mod.errors >= MAX_ERRORS) {
      mod.status = 'error';
      mod.error = `Sospesa dopo ${MAX_ERRORS} errori. Ultimo: ${mod.error}`;
      cleanupMod(mod);
      showToast(`Mod "${mod.name}" sospesa per errori`);
      renderList();
    }
  }
}

function cleanupMod(mod) {
  mod.tracked.forEach(item => {
    try {
      if (item && item.isObject3D) {
        if (item.parent) item.parent.remove(item);
        item.traverse(child => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) {
            (Array.isArray(child.material) ? child.material : [child.material]).forEach(m => m.dispose());
          }
        });
      } else if (item && item.parentNode) {
        item.parentNode.removeChild(item);
      } else if (typeof item === 'function') {
        item();
      }
    } catch (error) {/* ignora */}
  });
  mod.tracked = [];
}

// ---------------------------------------------------------------------
// MULTIPLAYER: mod sempre bloccate
// ---------------------------------------------------------------------
let locked = false, ran = false;
try {
  locked = sessionStorage.getItem('starcity-mp') === '1';
  sessionStorage.removeItem('starcity-mp');
} catch (error) {/* ignora */}

// true = in questa pagina del codice di una mod è già stato eseguito: va ricaricata
function lock() {
  locked = true;
  closePanel();
  mods.forEach(mod => { if (mod.status === 'active') deactivateMod(mod); });
  return ran;
}

function activateMod(mod) {
  if (locked) return false;
  ran = true;
  mod.errors = 0;
  mod.error = '';
  mod.tracked = [];
  mod.commands = {};
  const result = runCode(mod.code, mod.name);
  if (!result.ok) {
    mod.status = 'error';
    mod.error = result.error;
    return false;
  }
  const check = validateDefinition(result.def);
  if (!check.ok) {
    mod.status = 'error';
    mod.error = check.errors.join(' ');
    return false;
  }
  mod.def = result.def;
  mod.api = buildModApi(mod);
  mod.status = 'active';
  safeCall(mod, 'onLoad');
  if (mod.status === 'active' && running) safeCall(mod, 'onStart');
  return mod.status === 'active';
}

function deactivateMod(mod) {
  if (mod.status === 'active') safeCall(mod, 'onUnload');
  cleanupMod(mod);
  mod.commands = {};
  mod.def = null;
  mod.api = null;
  mod.status = 'disabled';
}

// ---------------------------------------------------------------------
// INSTALLAZIONE
// ---------------------------------------------------------------------
function installFromSource(code, fileName) {
  if (locked) return {ok: false, errors: ['Le mod non sono disponibili in multiplayer.']};
  const result = runCode(code, fileName);
  if (!result.ok) return {ok: false, errors: [result.error]};
  const check = validateDefinition(result.def);
  if (!check.ok) return {ok: false, errors: check.errors};

  const def = result.def;
  const meta = {
    name: String(def.name).trim(),
    description: String(def.description).trim(),
    version: String(def.version).trim(),
    author: String(def.author).trim()
  };
  const id = slug(def.id || (meta.author + '-' + meta.name)) || ('mod-' + Date.now());
  const existing = mods.find(m => m.id === id);
  if (existing) {
    deactivateMod(existing);
    Object.assign(existing, meta, {code, enabled: true});
    activateMod(existing);
    saveStored();
    return {ok: true, updated: true, mod: existing};
  }
  const mod = Object.assign({
    id, code, enabled: true, def: null, api: null, status: 'disabled',
    error: '', errors: 0, tracked: [], commands: {}
  }, meta);
  mods.push(mod);
  activateMod(mod);
  saveStored();
  return {ok: true, updated: false, mod};
}

function removeMod(id) {
  const index = mods.findIndex(m => m.id === id);
  if (index < 0) return;
  deactivateMod(mods[index]);
  try {localStorage.removeItem('starcity-mod-data:' + id);} catch (error) {/* ignora */}
  mods.splice(index, 1);
  saveStored();
}

function toggleMod(id) {
  const mod = mods.find(m => m.id === id);
  if (!mod) return;
  if (mod.enabled && mod.status !== 'disabled') {
    mod.enabled = false;
    deactivateMod(mod);
  } else {
    mod.enabled = true;
    activateMod(mod);
  }
  saveStored();
}

// ---------------------------------------------------------------------
// HOOK CHIAMATI DAL GIOCO
// ---------------------------------------------------------------------
const watch = {mode: null, wanted: null, money: null, health: null};

function forEachActive(hook, ...args) {
  mods.forEach(mod => safeCall(mod, hook, ...args));
}

function update(dt) {
  if (!mods.length) return;
  // eventi derivati dallo stato del gioco (nessuna modifica al codice del gioco necessaria)
  if (watch.mode !== null && watch.mode !== mode) forEachActive('onModeChange', mode, watch.mode);
  if (watch.wanted !== null && watch.wanted !== state.wanted) forEachActive('onWantedChange', state.wanted, watch.wanted);
  if (watch.health !== null && watch.health !== state.health) forEachActive('onHealthChange', state.health, watch.health);
  if (watch.money !== null && watch.money !== state.money) forEachActive('onMoneyChange', state.money, watch.money);
  watch.mode = mode;
  watch.wanted = state.wanted;
  watch.health = state.health;
  watch.money = state.money;
  forEachActive('onUpdate', dt);
}

function onStart() {
  watch.mode = mode;
  watch.wanted = state.wanted;
  watch.health = state.health;
  watch.money = state.money;
  forEachActive('onStart');
}

function onPause(isPaused) {
  forEachActive(isPaused ? 'onPause' : 'onResume');
}

// comandi console (TAB): "/nomecomando args" — chiamato da init.js prima di "comando non riconosciuto"
function runCommand(text) {
  const parts = text.trim().split(/\s+/);
  const name = parts[0].toLowerCase().replace(/^\/+/, '');
  const args = parts.slice(1);
  for (const mod of mods) {
    if (mod.status !== 'active' || !mod.commands[name]) continue;
    try {
      mod.commands[name].handler(args, mod.api);
    } catch (error) {
      mod.errors++;
      mod.error = `comando /${name}: ${describeError(error)}`;
      showToast(`Errore nel comando /${name}`);
      console.error(`[MOD ${mod.name}]`, error);
    }
    return true;
  }
  return false;
}

window.addEventListener('keydown', e => {
  if (panelOpen || !running) return;
  forEachActive('onKey', e);
}, false);

// ---------------------------------------------------------------------
// PANNELLO UI
// ---------------------------------------------------------------------
function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

let messageTimer = null;
function setMessage(text, kind) {
  const el = $('mods-message');
  if (!el) return;
  el.className = 'mods-message' + (kind ? ' ' + kind : '');
  el.innerHTML = text;
  clearTimeout(messageTimer);
  if (kind === 'ok') messageTimer = setTimeout(() => {el.className = 'mods-message'; el.textContent = '';}, 5000);
}

function statusLabel(mod) {
  if (mod.status === 'active') return 'ATTIVA';
  if (mod.status === 'error') return 'ERRORE';
  return 'DISATTIVATA';
}

function renderList() {
  const list = $('mods-list');
  const count = $('mods-count');
  if (!list) return;
  count.textContent = String(mods.length);
  if (!mods.length) {
    list.innerHTML = '<div class="mods-empty">Nessuna mod integrata.<br>Carica un file .js per aggiungerne una.</div>';
    return;
  }
  list.innerHTML = mods.map(mod => `
    <article class="mod-card ${mod.status}" data-id="${escapeHtml(mod.id)}">
      <header class="mod-card-head">
        <h3 class="mod-name">${escapeHtml(mod.name)}</h3>
        <span class="mod-version">v${escapeHtml(mod.version)}</span>
        <span class="mod-status ${mod.status}">${statusLabel(mod)}</span>
      </header>
      <div class="mod-author">di <strong>${escapeHtml(mod.author)}</strong></div>
      <p class="mod-desc">${escapeHtml(mod.description)}</p>
      ${mod.error ? `<div class="mod-error">${escapeHtml(mod.error)}</div>` : ''}
      <footer class="mod-actions">
        <button type="button" data-act="toggle">${mod.enabled && mod.status !== 'disabled' ? 'DISATTIVA' : 'ATTIVA'}</button>
        <button type="button" data-act="remove" class="danger">RIMUOVI</button>
      </footer>
    </article>`).join('');
}

function openPanel() {
  const panel = $('mods-overlay');
  if (!panel || locked) return;
  panelOpen = true;
  panel.classList.add('visible');
  renderList();
}

function closePanel() {
  const panel = $('mods-overlay');
  if (!panel) return;
  panelOpen = false;
  panel.classList.remove('visible');
}

function canOpenPanel(event) {
  const overlay = $('start-overlay');
  const multiplayerPanel = $('mp-panel');
  const activeElement = document.activeElement;
  const eventTarget = event && event.target;
  const isTextEntry = element => element instanceof HTMLElement
    && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName));
  const multiplayerVisible = multiplayerPanel && getComputedStyle(multiplayerPanel).display !== 'none';
  const startMenuVisible = overlay && getComputedStyle(overlay).display !== 'none';
  return !running && !startInProgress && !multiplayerVisible
    && !isTextEntry(activeElement) && !isTextEntry(eventTarget) && startMenuVisible;
}

async function handleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const lines = [];
  let anyError = false;
  for (const file of files) {
    if (!/\.js$/i.test(file.name)) {
      lines.push(`<b>${escapeHtml(file.name)}</b>: non è un file .js.`);
      anyError = true;
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      lines.push(`<b>${escapeHtml(file.name)}</b>: file troppo grande (max 1 MB).`);
      anyError = true;
      continue;
    }
    let text;
    try {
      text = await file.text();
    } catch (error) {
      lines.push(`<b>${escapeHtml(file.name)}</b>: impossibile leggere il file.`);
      anyError = true;
      continue;
    }
    const result = installFromSource(text, file.name);
    if (!result.ok) {
      anyError = true;
      lines.push(`<b>${escapeHtml(file.name)}</b> rifiutata:<br>• ${result.errors.map(escapeHtml).join('<br>• ')}`);
    } else if (result.mod.status === 'error') {
      anyError = true;
      lines.push(`<b>${escapeHtml(result.mod.name)}</b> installata ma non avviata: ${escapeHtml(result.mod.error)}`);
    } else {
      lines.push(`<b>${escapeHtml(result.mod.name)}</b> ${result.updated ? 'aggiornata' : 'integrata'} (v${escapeHtml(result.mod.version)}).`);
    }
  }
  setMessage(lines.join('<br>'), anyError ? 'error' : 'ok');
  renderList();
}

function setupPanel() {
  const panel = $('mods-overlay');
  if (!panel) return;
  const fileInput = $('mods-file');
  const drop = $('mods-drop');

  $('mods-load-btn').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    handleFiles(fileInput.files);
    fileInput.value = '';
  });
  $('mods-close-btn').addEventListener('click', closePanel);

  ['dragenter', 'dragover'].forEach(type => drop.addEventListener(type, e => {
    e.preventDefault();
    drop.classList.add('dragging');
  }));
  ['dragleave', 'drop'].forEach(type => drop.addEventListener(type, e => {
    e.preventDefault();
    drop.classList.remove('dragging');
  }));
  drop.addEventListener('drop', e => handleFiles(e.dataTransfer && e.dataTransfer.files));

  $('mods-list').addEventListener('click', e => {
    const button = e.target.closest('button[data-act]');
    if (!button) return;
    const card = button.closest('.mod-card');
    const id = card && card.dataset.id;
    const mod = mods.find(m => m.id === id);
    if (!mod) return;
    if (button.dataset.act === 'remove') {
      if (!button.classList.contains('confirm')) {
        button.classList.add('confirm');
        button.textContent = 'CONFERMI?';
        setTimeout(() => {
          if (button.isConnected) {button.classList.remove('confirm'); button.textContent = 'RIMUOVI';}
        }, 2500);
        return;
      }
      removeMod(id);
      setMessage(`<b>${escapeHtml(mod.name)}</b> rimossa.`, 'ok');
    } else {
      toggleMod(id);
    }
    renderList();
  });

  // tasto M apre/chiude il pannello (solo nel menu iniziale). Registrato in cattura:
  // quando il pannello è aperto nessun altro tasto raggiunge il gioco.
  window.addEventListener('keydown', e => {
    const key = (e.key || '').toLowerCase();
    if (panelOpen) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (key === 'escape' || key === 'm') closePanel();
      return;
    }
    if (key === 'm' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && canOpenPanel(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      openPanel();
    }
  }, true);
  window.addEventListener('keyup', e => {
    if (panelOpen) e.stopImmediatePropagation();
  }, true);

  // se il gioco parte (es. dopo il trailer) il pannello si chiude
  panel.addEventListener('click', e => {
    if (e.target === panel) closePanel();
  });
}

// ---------------------------------------------------------------------
// AVVIO
// ---------------------------------------------------------------------
function bootStoredMods() {
  loadStored().forEach(entry => {
    if (!entry || typeof entry.code !== 'string') return;
    const check = validateDefinition(entry);
    if (!check.ok) return;
    const mod = {
      id: entry.id || slug(entry.author + '-' + entry.name),
      name: String(entry.name), description: String(entry.description),
      version: String(entry.version), author: String(entry.author),
      code: entry.code, enabled: entry.enabled !== false,
      def: null, api: null, status: 'disabled', error: '', errors: 0, tracked: [], commands: {}
    };
    mods.push(mod);
    if (mod.enabled) activateMod(mod);
  });
}

window.StarCityMods = {
  lock, update, onStart, onPause, runCommand,
  list: () => mods.map(m => ({name: m.name, version: m.version, author: m.author, status: m.status}))
};

setupPanel();
bootStoredMods();
})();