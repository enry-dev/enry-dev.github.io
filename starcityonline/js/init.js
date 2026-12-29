// INIT
// ---------------------------------------------------------------------
function spawnPoliceCarsInFront(count) {
  const target = mode === 'car' ? car : player;
  const heading = mode === 'car' ? car.rotation.y : yaw;
  const forwardX = Math.sin(heading);
  const forwardZ = Math.cos(heading);
  const sideX = Math.cos(heading);
  const sideZ = -Math.sin(heading);
  let spawned = 0;

  for (let index = 0; index < count; index++) {
    const row = Math.floor(index / 3);
    const column = index % 3 - 1;
    const frontDistance = 12 + row * 6;
    const sideOffset = column * 5.5;
    const beforeCount = policeCars.length;

    spawnPoliceCar(attempt => {
      const retry = Math.max(0, attempt - 1);
      const retryRow = attempt === 0 ? 0 : Math.floor(retry / 3) + 1;
      const retryColumn = attempt === 0 ? 0 : retry % 3 - 1;
      const distance = frontDistance + retryRow * 5;
      const lateralOffset = sideOffset + retryColumn * 2.8;
      return {
        x: target.position.x + forwardX * distance + sideX * lateralOffset,
        z: target.position.z + forwardZ * distance + sideZ * lateralOffset,
        rot: heading + Math.PI
      };
    });

    if (policeCars.length > beforeCount) spawned++;
  }

  return spawned;
}

function spawnCivilVehiclesInFront(vehicleTypes, withDrivers = true) {
  const target = mode === 'car' ? car : player;
  const heading = mode === 'car' ? car.rotation.y : yaw;
  const forwardX = Math.sin(heading);
  const forwardZ = Math.cos(heading);
  const sideX = Math.cos(heading);
  const sideZ = -Math.sin(heading);
  const beforeCount = worldVehicles.length;

  spawnCivilianCars(vehicleTypes.length, (attempt, index) => {
    const row = Math.floor(index / 3);
    const column = index % 3 - 1;
    const retry = Math.max(0, attempt - 1);
    const retryRow = attempt === 0 ? 0 : Math.floor(retry / 3) + 1;
    const retryColumn = attempt === 0 ? 0 : retry % 3 - 1;
    const distance = 12 + row * 6 + retryRow * 5;
    const sideOffset = column * 5.5 + retryColumn * 2.8;
    return {
      x: target.position.x + forwardX * distance + sideX * sideOffset,
      z: target.position.z + forwardZ * distance + sideZ * sideOffset,
      rot: heading
    };
  }, vehicleTypes, withDrivers);

  return worldVehicles.length - beforeCount;
}

function spawnCivilCarsInFront(count, vehicleType = null) {
  return spawnCivilVehiclesInFront(Array(count).fill(vehicleType));
}

function executeConsoleCommand(command) {
  const parts = command.trim().split(/\s+/);
  const commandName = parts[0].toLowerCase();
  const objectName = parts[1] && parts[1].toLowerCase();

  if (commandName === '/test' && parts.length === 2 && objectName === 'spawnultrabike') {
    const bikeTypes = Object.keys(BIKE_TYPES);
    const vehicleType = bikeTypes[Math.floor(Math.random() * bikeTypes.length)];
    const beforeCount = worldVehicles.length;
    const spawned = spawnCivilVehiclesInFront([vehicleType], false);
    if (!spawned) {
      showToast('Impossibile spawnare la moto: spazio insufficiente');
      return;
    }

    Workshop.maxOutVehicle(worldVehicles[beforeCount]);
    showToast(`Moto ${vehicleType} spawnata e maxata in officina`);
    return;
  }

  if (commandName === '/test' && parts.length === 2 &&
      (objectName === 'spawnallbikes' || objectName === 'spawnallcars')) {
    const vehicleTypes = objectName === 'spawnallbikes'
      ? Object.keys(BIKE_TYPES)
      : Object.keys(VEHICLE_TYPES).concat('truck', 'quad');
    const spawned = spawnCivilVehiclesInFront(vehicleTypes, false);
    if (spawned === vehicleTypes.length) {
      showToast(objectName === 'spawnallbikes'
        ? `Spawnate tutte le moto vuote: ${spawned}`
        : `Spawnate tutte le auto e i veicoli vuoti: ${spawned}`);
    } else if (spawned > 0) {
      showToast(`Spawnati ${spawned} su ${vehicleTypes.length}: spazio insufficiente`);
    } else {
      showToast('Impossibile spawnare i veicoli: spazio insufficiente');
    }
    return;
  }

  if (commandName === '/spawn' && objectName === 'supercar') {
    const count = parts.length === 2 ? 1 : Number(parts[2]);
    if (parts.length > 3 || (parts.length === 3 && !/^\d+$/.test(parts[2])) ||
        !Number.isInteger(count) || count < 1 || count > 20) {
      showToast('Uso: /spawn supercar [numero] (1-20)');
      return;
    }

    const spawned = spawnCivilCarsInFront(count, 'supercar');
    if (spawned === count) {
      showToast(`Spawnate ${spawned} supercar davanti a te`);
    } else if (spawned > 0) {
      showToast(`Spawnate ${spawned} su ${count}: spazio insufficiente`);
    } else {
      showToast('Impossibile spawnare supercar: spazio insufficiente');
    }
    return;
  }

  if (commandName === '/spawn' && (objectName === 'policecar' || objectName === 'civilcar')) {
    const count = Number(parts[2]);
    if (parts.length !== 3 || !/^\d+$/.test(parts[2]) || !Number.isInteger(count) || count < 1 || count > 20) {
      showToast(`Uso: /spawn ${objectName} <numero> (1-20)`);
      return;
    }

    const spawned = objectName === 'policecar' ? spawnPoliceCarsInFront(count) : spawnCivilCarsInFront(count);
    if (spawned === count) {
      showToast(`Spawnati ${spawned} ${objectName === 'policecar' ? 'volanti' : 'veicoli civili'} davanti a te`);
    } else if (spawned > 0) {
      showToast(`Spawnati ${spawned} su ${count}: spazio insufficiente`);
    } else {
      showToast('Impossibile spawnare veicoli: spazio insufficiente');
    }
    return;
  }

  if (commandName === '/option' && objectName === 'stars') {
    const stars = Number(parts[2]);
    if (parts.length !== 3 || !/^\d+$/.test(parts[2]) || !Number.isInteger(stars) || stars > MAX_COMMAND_STARS) {
      showToast(`Uso: /option stars <numero> (0-${MAX_COMMAND_STARS})`);
      return;
    }

    if (state.permanentWanted) {
      showToast('Le 6 stelle sono permanenti fino all\'arresto.');
      return;
    }

    state.wanted = stars;
    lastCrimeTime = clock.elapsedTime;
    showToast(`Livello ricercato impostato a ${stars} stelle`);
    return;
  }

  if (commandName === '/option' && objectName === 'money') {
    const amount = Number(parts[2]);
    if (parts.length !== 3 || !/^\d+$/.test(parts[2]) ||
        !Number.isSafeInteger(amount) || amount < 0) {
      showToast('Uso: /option money <importo>');
      return;
    }

    state.money += amount;
    updateHUD();
    showToast(`Soldi aggiunti: $ ${amount.toLocaleString('it-IT')}`);
    return;
  }

  if (commandName === '/option' && objectName === 'time') {
    const timeOfDay = parts[2] && parts[2].toLowerCase();
    if (parts.length !== 3 || (timeOfDay !== 'night' && timeOfDay !== 'day')) {
      showToast('Uso: /option time <night o day>');
      return;
    }

    dayTime = timeOfDay === 'night' ? 0.75 : 0.25;
    showToast(`Ora impostata: ${timeOfDay === 'night' ? 'notte' : 'giorno'}`);
    return;
  }

  // test: /vehicle fuel [percentuale], senza numero porta il serbatoio all'1%
  if (commandName === '/vehicle' && objectName === 'fuel') {
    const percent = parts.length === 2 ? 1 : Number(parts[2]);
    if (parts.length > 3 || !(percent >= 0 && percent <= 100)) {
      showToast('Uso: /vehicle fuel <0-100>');
      return;
    }
    if (!car) {
      showToast('Nessun veicolo');
      return;
    }

    car.userData.fuel = Workshop.fuelCapacity(car) * percent / 100;
    car.userData.fuelEmptyNotified = false;
    updateHUD();
    showToast(`Carburante impostato al ${percent}%`);
    return;
  }

  if (commandName === '/vehicle' && objectName === 'velocity') {
    const maxVelocity = Number(parts[2]);
    if (parts.length !== 3 || !/^\d+$/.test(parts[2]) || !Number.isInteger(maxVelocity) || maxVelocity < 1 || maxVelocity > 1000) {
      showToast('Uso: /vehicle velocity <velocita max 1000>');
      return;
    }

    car.userData.commandMaxKmh = maxVelocity;
    showToast(`Velocita massima impostata a ${maxVelocity} KM/H`);
    return;
  }

  if (commandName === '/player' && objectName === 'fly') {
    const setting = parts[2] && parts[2].toLowerCase();
    if (parts.length !== 3 || (setting !== 'enable' && setting !== 'disable')) {
      showToast('Uso: /player fly <enable o disable>');
      return;
    }

    player.userData.flyEnabled = setting === 'enable';
    if (player.userData.flyEnabled) {
      player.visible = false;
    } else {
      player.position.y = 0;
      updatePlayerVisibility();
    }
    showToast(setting === 'enable' ? 'Volo del giocatore attivo: SPAZIO sale, SHIFT scende' : 'Volo del giocatore disattivato');
    return;
  }

  if (commandName === '/vehicle' && objectName === 'fly') {
    const setting = parts[2] && parts[2].toLowerCase();
    if (parts.length !== 3 || (setting !== 'enable' && setting !== 'disable')) {
      showToast('Uso: /vehicle fly <enable o disable>');
      return;
    }

    car.userData.flyEnabled = setting === 'enable';
    if (!car.userData.flyEnabled) car.position.y = 0;
    showToast(setting === 'enable' ? 'Volo attivo: SPAZIO sale, SHIFT scende' : 'Volo disattivato');
    return;
  }

  if (window.StarCityMods && StarCityMods.runCommand(command)) return;
  showToast('Comando non riconosciuto');
}

const GRAPHICS_QUALITY_STORAGE_KEY = 'starcity-graphics-quality';
// pixelRatio: risoluzione di rendering (null = fino a quella dello schermo)
// shadowRange: metà lato dell'area con ombre, centrata sul giocatore
// viewDistance: fine della nebbia; oltre, veicoli e persone non vengono disegnati
// headlights: fari dinamici, limitati sui dispositivi touch
const GRAPHICS_QUALITY_SETTINGS = {
  low: {pixelRatio: 0.75, mobilePixelRatio: 0.75, shadows: false, shadowMapSize: 512, shadowRange: 60,
    viewDistance: 180, headlights: 1, interiorLights: false, effectLights: false, smoke: 24},
  medium: {pixelRatio: 1.25, mobilePixelRatio: 1, shadows: true, shadowMapSize: 1024, shadowRange: 75,
    viewDistance: 250, headlights: 3, interiorLights: true, effectLights: false, smoke: 48},
  high: {pixelRatio: null, mobilePixelRatio: 1.5, shadows: true, shadowMapSize: 2048, shadowRange: 130,
    viewDistance: 320, headlights: 5, interiorLights: true, effectLights: true, smoke: 84}
};

function getGraphicsSettings() {
  return GRAPHICS_QUALITY_SETTINGS[graphicsQuality] || GRAPHICS_QUALITY_SETTINGS.high;
}

function applyGraphicsQuality() {
  if (!renderer) return;
  const settings = getGraphicsSettings();

  const requested = isMobileDevice ? settings.mobilePixelRatio : settings.pixelRatio;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, requested === null ? 2 : requested));
  renderer.setSize(window.innerWidth, window.innerHeight);
  Perf.reset(renderer.getPixelRatio());
  document.body.classList.toggle('quality-low', graphicsQuality === 'low');

  // dettagli di alberi e arredo: bassa = base, media = +1, alta = +2
  const detailLevel = {low: 0, medium: 1, high: 2}[graphicsQuality];
  WorldKit.detailMeshes.forEach(mesh => {
    mesh.visible = (detailLevel === undefined ? 2 : detailLevel) >= mesh.userData.tier;
  });

  // luci puntiformi fisse (casa, officina): pesano su ogni pixel, spente in bassa
  scene.children.forEach(object => {
    if (object.isPointLight) object.visible = settings.interiorLights;
  });

  if (sun) {
    renderer.shadowMap.enabled = settings.shadows && !isMobileDevice;
    renderer.shadowMap.autoUpdate = true;
    sun.castShadow = renderer.shadowMap.enabled;
    const shadowCamera = sun.shadow.camera;
    shadowCamera.left = shadowCamera.bottom = -settings.shadowRange;
    shadowCamera.right = shadowCamera.top = settings.shadowRange;
    shadowCamera.updateProjectionMatrix();
    if (sun.shadow.mapSize.x !== settings.shadowMapSize) {
      sun.shadow.mapSize.set(settings.shadowMapSize, settings.shadowMapSize);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
    }
  }
}

function initializeGraphicsQuality() {
  const qualitySelect = document.getElementById('graphics-quality-select');
  try {
    const savedQuality = localStorage.getItem(GRAPHICS_QUALITY_STORAGE_KEY);
    if (Object.prototype.hasOwnProperty.call(GRAPHICS_QUALITY_SETTINGS, savedQuality)) {
      graphicsQuality = savedQuality;
    }
  } catch (error) {
    console.warn('Impossibile leggere la qualità grafica salvata.', error);
  }

  qualitySelect.value = graphicsQuality;
  qualitySelect.addEventListener('change', () => {
    if (!Object.prototype.hasOwnProperty.call(GRAPHICS_QUALITY_SETTINGS, qualitySelect.value)) return;
    graphicsQuality = qualitySelect.value;
    applyGraphicsQuality();
    // in pausa ridisegna subito un fotogramma (altrimenti lo schermo resta nero)
    if (running && paused) {
      updateDayNight(0);
      updateDistanceCulling();
      renderer.render(scene, camera);
    }
    try {
      localStorage.setItem(GRAPHICS_QUALITY_STORAGE_KEY, graphicsQuality);
    } catch (error) {
      console.warn('Impossibile salvare la qualità grafica.', error);
    }
  });
  applyGraphicsQuality();
}

function init() {
  scene = new THREE.Scene();
  clock = new THREE.Clock();

  // solo il tocco: una finestra stretta su computer non è un telefono
  isMobileDevice = window.matchMedia('(pointer: coarse)').matches;

  camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 2000);

  renderer = new THREE.WebGLRenderer({antialias: true});
  renderer.setSize(window.innerWidth, window.innerHeight);
  document.getElementById('game-container').appendChild(renderer.domElement);

  hemi = new THREE.HemisphereLight(0x99bbff, 0x223311, 0.65);
  scene.add(hemi);

  sun = new THREE.DirectionalLight(0xffffff, 1.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.far = 600;
  sun.shadow.bias = -0.0004;
  scene.add(sun);
  scene.add(sun.target);
  initializeGraphicsQuality();

  sunMesh = new THREE.Mesh(
    new THREE.SphereGeometry(8, 16, 16),
    new THREE.MeshBasicMaterial({color: 0xfff2c0})
  );
  scene.add(sunMesh);

  buildCity();
  applyGraphicsQuality(); // ora che le luci della città esistono
  buildStarField();
  buildWater();
  spawnPedestrians(28);
  spawnCoins(22);
  spawnMissionMarker();

  buildCar();
  buildPlayer();
  spawnCivilianCars(22);
  updateWeaponInventory();

  window.addEventListener('resize', onResize);
  const commandInput = document.getElementById('command-input');
  const commandConsole = document.getElementById('command-console');
  const inventoryBar = document.getElementById('inventory-bar');
  const hud = document.getElementById('hud');
  const debugPanel = document.getElementById('debug-panel');
  let hudVisible = true;
  let debugPanelVisible = false;

  const setConsoleVisible = visible => {
    if (!commandConsole || !inventoryBar) return;
    commandConsole.classList.toggle('console-visible', visible);
    inventoryBar.style.display = visible ? 'none' : '';
    if (!visible && commandInput) {
      commandInput.blur();
    }
  };

  if (commandInput) {
    commandInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        const value = commandInput.value.trim();
        if (value) {
          executeConsoleCommand(value);
          commandInput.value = '';
        }
        setConsoleVisible(false);
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        setConsoleVisible(false);
      }
      if (e.key === 'Escape') {
        setConsoleVisible(false);
      }
    });
  }

  window.addEventListener('keydown', e => {
    const key = e.key.toLowerCase();
    // con il menu officina aperto la tastiera comanda solo l'officina
    if (running && !paused && document.activeElement !== commandInput && Workshop.handleKey(e)) return;
    if (Workshop.isOpen() && key !== 'escape') {
      e.preventDefault();
      return;
    }
    if (key === 'tab') {
      e.preventDefault();
      const consoleVisible = commandConsole && commandConsole.classList.contains('console-visible');
      setConsoleVisible(!consoleVisible);
      if (!consoleVisible && commandInput) {
        commandInput.focus();
        commandInput.select();
      }
      return;
    }
    if (document.activeElement === commandInput) {
      if (key === 'escape') {
        setConsoleVisible(false);
      }
      return;
    }
    if (running && key === 't') {
      e.preventDefault();
      debugPanelVisible = !debugPanelVisible;
      debugPanel.style.display = debugPanelVisible ? 'block' : 'none';
      return;
    }
    if (running && key === 'h') {
      e.preventDefault();
      hudVisible = !hudVisible;
      hud.style.display = hudVisible ? 'block' : 'none';
      return;
    }
    if (BigMap.isOpen()) {
      e.preventDefault();
      BigMap.key(e);
      return;
    }
    if (key === 'm' && running && !paused && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
      BigMap.open();
      return;
    }
    if (key === 'escape' && running) {
      if (e.repeat) return;
      togglePause();
      return;
    }
    // cambio marce
    if (running && !paused && mode === 'car' && (key === 'arrowup' || key === 'arrowdown' || key === 'n')) {
      e.preventDefault();
      if (!e.repeat) {
        if (key === 'n') setAutomaticGearbox();
        else shiftGear(key === 'arrowup' ? 1 : -1);
      }
      return;
    }
    if (key === ' ' && running && mode === 'foot') e.preventDefault();
    keys[key] = true;
    Workshop.onKeyDown(e); // doppio tocco su W = nitro
    if (e.repeat && key === 'e') return; // tenere premuto E non fa entrare/uscire a raffica
    handleKeyDown(e);
  });
  window.addEventListener('keyup', e => {
    const key = e.key.toLowerCase();
    handleKeyUp(e);
    if (document.activeElement === commandInput) return;
    keys[key] = false;
  });
  setupMouseLook();
  setupTouchControls();

  window.editorScene = scene;
  window.editorCamera = camera;
  window.editorRenderer = renderer;
}

// ---------------------------------------------------------------------