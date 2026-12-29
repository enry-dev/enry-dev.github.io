// GASSTATION.JS — distributori di carburante: struttura, pompe e rifornimento
const GasStation = (() => {
  const BLOCKS_KEYS = ['1,1', '7,7'];
  const LOT = 34;   // lato del piazzale in asfalto
  const PRICE = {Benzina: 1.8, Diesel: 1.7};
  const pumps = [];
  const shops = [];
  const stations = [];  // centri dei piazzali
  let laneCar = null;   // veicolo per cui il menu si è già aperto: si riarma quando esce
  const CANS = {Benzina: {liters: 10, price: 38}, Diesel: {liters: 20, price: 54}};
  const cans = {Benzina: 0, Diesel: 0};
  const MAX_CANS = 2;
  let ui = null, open = false, job = null, tab = 'fuel', message = '';

  const has = key => BLOCKS_KEYS.includes(key);

  function build(cx, cz) {
    const {Batch, canvas, texture} = WorldKit;
    const batch = new Batch();
    const std = (color, roughness = 0.6, metalness = 0.15) => new THREE.MeshStandardMaterial({color, roughness, metalness});
    const asphalt = std(0x34373c, 0.95, 0), concrete = std(0xa9a9a4, 0.9, 0), white = std(0xeceee9, 0.45),
      red = std(0xc22b25, 0.4), black = std(0x141518), steel = std(0xaab0b6, 0.3, 0.7), yellow = std(0xe8b21d),
      glass = std(0x27485c, 0.1, 0.6), lamp = new THREE.MeshBasicMaterial({color: 0xfff6dc}),
      lcd = new THREE.MeshBasicMaterial({color: 0x7ef0a0});
    const box = (w, h, d, m, x, y, z) => batch.add(new THREE.BoxGeometry(w, h, d), m, cx + x, y, cz + z);
    const cyl = (r, h, m, x, y, z, rx = 0) => batch.add(new THREE.CylinderGeometry(r, r, h, 12), m, cx + x, y, cz + z, 0, rx);
    const solid = (x, z, w, d, maxY) =>
      buildingsAABB.push({minX: cx + x - w / 2, maxX: cx + x + w / 2, minZ: cz + z - d / 2, maxZ: cz + z + d / 2, maxY});
    const sign = (w, h, x, y, z, draw, ry = 0) => {
      const map = texture(canvas(512, Math.round(512 * h / w), draw));
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({map}));
      mesh.position.set(cx + x, y, cz + z);
      mesh.rotation.y = ry;
      scene.add(mesh);
    };
    const title = (text, bg) => ctx => {
      const {width, height} = ctx.canvas;
      ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `bold ${Math.round(height * 0.66)}px Arial`;
      ctx.fillText(text, width / 2, height / 2);
    };

    // piazzale con corsie segnate
    box(LOT, 0.025, LOT, asphalt, 0, 0.0425, 0);
    [-7, 1, 9].forEach(z => [-12, -7, -2, 3, 8].forEach(x => box(2.4, 0.01, 0.14, yellow, x + 2, 0.061, z)));

    // pensilina
    box(22, 0.5, 15, white, 0, 6.25, 1);
    [-6.5, 8.5].forEach(z => {
      box(22.2, 0.75, 0.2, red, 0, 6.3, z);
      sign(9, 0.65, 0, 6.3, z + (z > 0 ? 0.11 : -0.11), title('STAR FUEL', '#c22b25'), z > 0 ? 0 : Math.PI);
    });
    [-11, 11].forEach(x => box(0.2, 0.75, 15, red, x, 6.3, 1));
    [-7, 0, 7].forEach(x => [-2.5, 4.5].forEach(z => box(2.6, 0.05, 1.1, lamp, x, 5.98, z)));

    // isole con colonne, pompe a due facce e pistole
    [-3.5, 5.5].forEach(z => {
      box(11, 0.16, 1.3, concrete, 0, 0.13, z);
      [-5, 5].forEach(x => {
        cyl(0.22, 6, steel, x, 3, z);
        solid(x, z, 0.5, 0.5, 6);
        cyl(0.09, 0.9, yellow, x * 1.15, 0.55, z);
      });
      [-2.4, 2.4].forEach(x => {
        box(1, 1.75, 0.6, white, x, 1.05, z);
        box(1.08, 0.3, 0.68, red, x, 2.05, z);
        box(1.04, 0.2, 0.64, black, x, 0.3, z);
        solid(x, z, 1, 0.6, 2.2);
        [-1, 1].forEach(s => {
          box(0.62, 0.34, 0.02, black, x, 1.55, z + s * 0.31);
          box(0.5, 0.09, 0.01, lcd, x, 1.62, z + s * 0.325);
          box(0.5, 0.09, 0.01, lcd, x, 1.48, z + s * 0.325);
          [['#1f8a46', -0.22], ['#222222', 0.22]].forEach(([color, o]) => {
            const m = color === '#222222' ? black : std(0x1f8a46);
            box(0.16, 0.26, 0.14, m, x + o, 1.05, z + s * 0.37);
            const hose = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
              new THREE.Vector3(o, 1, s * 0.42), new THREE.Vector3(o * 1.6, 0.45, s * 0.55),
              new THREE.Vector3(o * 2.2, 0.7, s * 0.4), new THREE.Vector3(o * 2.1, 1.75, s * 0.28)]), 16, 0.028, 6);
            batch.add(hose, black, cx + x, 0, cz + z);
          });
        });
        pumps.push({x: cx + x, z: cz + z});
      });
    });

    // chiosco-cassa con vetrata
    box(14, 3.6, 5, white, 0, 1.85, -13.5);
    box(14.4, 0.4, 5.4, red, 0, 3.85, -13.5);
    box(8.6, 2.3, 0.1, glass, -1.8, 1.5, -10.96);
    [-6.1, -3.2, -0.4, 2.5].forEach(x => box(0.1, 2.3, 0.14, steel, x, 1.5, -10.94));
    box(1.6, 2.6, 0.12, glass, 4.6, 1.35, -10.95);
    box(0.07, 0.5, 0.08, steel, 4.05, 1.3, -10.86);
    sign(6, 0.7, 0, 3.15, -10.97, title('SHOP · CASSA', '#20242c'));
    solid(0, -13.5, 14, 5, 4);

    // aria compressa e cestino
    box(0.6, 1.3, 0.5, yellow, -9, 0.7, -11);
    cyl(0.32, 0.9, black, 8.6, 0.5, -11);

    // totem dei prezzi
    box(0.4, 6.5, 2.8, black, 14.5, 3.25, 13);
    const prices = ctx => {
      const {width, height} = ctx.canvas;
      ctx.fillStyle = '#10131a'; ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = '#c22b25'; ctx.fillRect(0, 0, width, height * 0.22);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 84px Arial';
      ctx.fillText('STAR FUEL', width / 2, height * 0.155);
      Object.entries(PRICE).forEach(([name, price], i) => {
        const y = height * (0.42 + i * 0.3);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 62px Arial'; ctx.fillText(name.toUpperCase(), width / 2, y);
        ctx.fillStyle = '#7ef0a0'; ctx.font = 'bold 90px monospace'; ctx.fillText('$' + price.toFixed(2), width / 2, y + 90);
      });
    };
    [-1, 1].forEach(s => sign(2.6, 4.4, 14.5 + s * 0.21, 4.1, 13, prices, s * Math.PI / 2));
    solid(14.5, 13, 0.5, 2.8, 6.5);

    batch.flush();
    stations.push({x: cx, z: cz});
    shops.push({x: cx + 4.6, z: cz - 10});        // porta della cassa
    mapLocations.push({type: 'shop', label: 'BENZINAIO', x: cx, z: cz});
  }

  // ---------- rifornimento e taniche ----------
  const fuelType = v => v.userData.isTruck || v.userData.vehicleType === 'suv' ? 'Diesel' : 'Benzina';
  const nearPump = () => pumps.some(p => vehicleOverlapsCircle(car, p.x, p.z, 3.4));
  const atStation = () => pumps.some(p => dist2D(player.position, p) < 3) || shops.some(p => dist2D(player.position, p) < 4);
  const ready = () => running && !paused && state.health > 0 && !Workshop.isOpen() && !BigMap.isOpen() &&
    (mode === 'car' ? car && !car.userData.isWrecked && Math.abs(carSpeed) < 1
      : player.position.y < 1 && !Crash.isThrown());
  const level = v => Workshop.initializeFuel(v, true) / Workshop.fuelCapacity(v);
  // corsie di rifornimento: accanto alle pompe, fino alle linee gialle esterne
  const inArea = (c, margin = 0) => stations.some(s =>
    Math.abs(c.x - s.x) <= 4.5 + margin && c.z >= s.z - 7 - margin && c.z <= s.z + 9 + margin);

  // il veicolo a secco o in riserva a cui si può applicare una tanica
  const thirsty = () => (mode === 'car' ? [car]
    : worldVehicles.filter(v => !v.userData.isWrecked && vehicleOverlapsCircle(v, player.position.x, player.position.z, 1.5)))
    .find(v => level(v) < 0.25);

  // cosa fa il tasto G in questo momento
  function action() {
    if (!ready()) return null;
    if (mode === 'car' && (nearPump() || inArea(getVehicleCollisionCenter(car)))) return {label: '⛽ BENZINAIO (G)', run: openMenu};
    const v = thirsty();
    if (v && cans[fuelType(v)] > 0) return {label: `USA TANICA ${fuelType(v).toUpperCase()} (G)`, run: () => pour(v)};
    if (mode === 'foot' && atStation()) return {label: '⛽ BENZINAIO (G)', run: openMenu};
    if (v && v.userData.fuel <= 0) {
      const text = `SERBATOIO VUOTO · serve una tanica ${fuelType(v)} dal benzinaio`;
      return {label: text, run: () => showToast(text)};
    }
    return null;
  }

  function pour(v) {
    const type = fuelType(v), can = CANS[type];
    cans[type]--;
    v.userData.fuel = Math.min(Workshop.fuelCapacity(v), v.userData.fuel + can.liters);
    v.userData.fuelEmptyNotified = false;
    updateHUD();
    showToast(`Tanica versata: +${can.liters} L ${type}`);
  }

  function createUI() {
    const root = document.createElement('div');
    root.id = 'gas-hud';
    root.setAttribute('aria-label', 'Benzinaio');
    root.innerHTML = `<aside class="ws-panel">
<div class="ws-header"><div><div class="ws-kicker">STAR FUEL // BENZINAIO</div><h2 id="gas-vehicle"></h2></div><div id="gas-money"></div></div>
<div id="gas-stats"></div>
<nav class="ws-tabs gas-tabs"><button type="button" data-tab="fuel">CARBURANTE</button><button type="button" data-tab="cans">TANICHE</button></nav>
<div id="gas-body"></div>
<div id="gas-message" aria-live="polite"></div>
<div class="ws-footer"><button id="gas-stop" type="button" data-action="stop">FERMA POMPA</button><button id="gas-exit" type="button" data-action="exit">ESCI (ESC)</button></div>
</aside>`;
    const prompt = document.createElement('button');
    prompt.id = 'gas-prompt';
    prompt.type = 'button';
    document.body.append(prompt, root);
    // i clic su pannello e pulsante non devono arrivare al gioco (spari, blocco del mouse)
    [prompt, root].forEach(el => ['pointerdown', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'wheel']
      .forEach(type => el.addEventListener(type, e => e.stopPropagation())));
    prompt.addEventListener('click', interact);
    root.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button || button.disabled) return;
      const {tab: next, action: what, add, can} = button.dataset;
      if (next) {tab = next; message = '';}
      if (add) start(add);
      if (can) buyCan(can);
      if (what === 'stop' && job) {job = null; message = 'Pompa fermata';}
      if (what === 'exit') return close();
      render();
    });
    const find = id => root.querySelector('#gas-' + id);
    ui = {root, prompt, panel: root.querySelector('.ws-panel'), tabs: root.querySelectorAll('[data-tab]'),
      vehicle: find('vehicle'), money: find('money'), stats: find('stats'), body: find('body'),
      message: find('message'), stop: find('stop')};
  }

  const step = () => Workshop.fuelCapacity(car) < 20 ? 3 : 10;
  const row = (name, info, attr, price, disabled) => `<div class="ws-row"><div><div class="ws-row-name">${name}</div>
<div class="ws-row-info">${info}</div></div><button type="button" class="ws-buy" ${attr}${disabled ? ' disabled' : ''}>$ ${price}</button></div>`;

  function fuelBody() {
    if (mode !== 'car') return '<div class="ws-note">Per fare il pieno accosta il veicolo a una pompa e premi G restando al volante.</div>';
    const capacity = Workshop.fuelCapacity(car), fuel = car.userData.fuel, price = PRICE[fuelType(car)];
    const option = (kind, name, liters) => row(name, `${Math.max(0, liters).toFixed(1)} L`, `data-add="${kind}"`,
      Math.max(0, Math.ceil(liters * price)), !!job || liters < 0.1 || state.money < 1);
    return `<h3>Serbatoio ${fuel.toFixed(1)} / ${capacity} L</h3>
<div style="height:14px;background:#2b3240;margin-bottom:10px"><div style="height:100%;width:${fuel / capacity * 100}%;background:#f2c230"></div></div>` +
      option('step', `+ ${step()} litri`, Math.min(step(), capacity - fuel)) +
      option('half', 'Fino a metà', capacity / 2 - fuel) +
      option('full', 'Pieno', capacity - fuel);
  }

  const cansBody = () => '<h3>Taniche da portare con te</h3>' + Object.entries(CANS).map(([type, can]) =>
    row(`Tanica ${type} ${can.liters} L`,
      `${type === 'Diesel' ? 'Camion e SUV' : 'Auto, moto e quad'} · ne hai ${cans[type]}/${MAX_CANS}`,
      `data-can="${type}"`, can.price, cans[type] >= MAX_CANS || state.money < can.price)).join('') +
    '<div class="ws-note">Si usa con G, al volante o accanto al veicolo, quando è in riserva (sotto il 25%).</div>';

  function render() {
    if (!open) return;
    const driving = mode === 'car';
    ui.vehicle.textContent = driving ? fuelType(car) : 'Cassa';
    ui.money.textContent = '$ ' + Math.floor(state.money);
    ui.stats.innerHTML = Object.entries(PRICE).map(([type, price]) =>
      `<span>${type.toUpperCase()} <strong>$${price.toFixed(2)}/L</strong></span>`).join('');
    ui.tabs.forEach(button => button.classList.toggle('is-active', button.dataset.tab === tab));
    ui.body.innerHTML = tab === 'fuel' ? fuelBody() : cansBody();
    ui.message.textContent = job ? `Erogati ${job.done.toFixed(1)} L · $${job.paid}` : message;
    ui.stop.disabled = !job;
  }

  function buyCan(type) {
    const can = CANS[type];
    if (cans[type] >= MAX_CANS || state.money < can.price) return;
    state.money -= can.price;
    cans[type]++;
    playCoinPickupSound();
    message = `Tanica ${type} acquistata`;
    updateHUD();
  }

  function start(kind) {
    const capacity = Workshop.fuelCapacity(car), fuel = car.userData.fuel;
    const wanted = kind === 'full' ? capacity - fuel : kind === 'half' ? capacity / 2 - fuel : step();
    const liters = Math.min(wanted, capacity - fuel, Math.floor(state.money) / PRICE[fuelType(car)]);
    if (liters <= 0) return;
    playCoinPickupSound();
    // erogazione in pochi secondi; i camion hanno la pompa ad alta portata
    job = {left: liters, done: 0, paid: 0, rate: car.userData.isTruck ? 28 : capacity < 20 ? 3 : 12};
  }

  function pump(dt) {
    const liters = Math.min(job.left, job.rate * dt);
    job.left -= liters;
    job.done += liters;
    car.userData.fuel = Math.min(Workshop.fuelCapacity(car), car.userData.fuel + liters);
    car.userData.fuelEmptyNotified = false;
    const due = Math.min(job.paid + Math.floor(state.money), Math.ceil(job.done * PRICE[fuelType(car)] - 0.001));
    state.money -= due - job.paid;
    job.paid = due;
    updateHUD();
    if (job.left <= 0.001) {
      message = `Rifornimento completato: ${job.done.toFixed(1)} L · $${job.paid}`;
      job = null;
    }
    render();
  }

  function openMenu() {
    open = true;
    job = null;
    message = '';
    tab = mode === 'car' ? 'fuel' : 'cans';
    if (mode === 'car') {
      Workshop.initializeFuel(car);
      carSpeed = 0;
    }
    Object.keys(keys).forEach(k => { keys[k] = false; });
    document.body.classList.add('gas-open');
    ui.root.classList.add('visible');
    ui.prompt.classList.remove('visible');
    if (document.pointerLockElement) document.exitPointerLock();
    render();
  }

  function close() {
    open = false;
    job = null;
    camera.clearViewOffset();
    document.body.classList.remove('gas-open');
    ui.root.classList.remove('visible');
    const request = !isMobileDevice && renderer.domElement.requestPointerLock && renderer.domElement.requestPointerLock();
    if (request && request.catch) request.catch(() => {});
  }

  // entrando in corsia con un veicolo il menu si apre da solo, una volta per passaggio
  function autoOpen() {
    if (mode !== 'car' || !car) return;
    const c = getVehicleCollisionCenter(car);
    if (laneCar && !inArea(getVehicleCollisionCenter(laneCar), 1.5)) laneCar = null;
    if (laneCar === car || !inArea(c)) return;
    const {forward} = getVehicleAxes(car);
    if (Math.abs(forward.x) < Math.abs(forward.z)) return;   // sta solo attraversando il piazzale
    if (!running || paused || state.health <= 0 || car.userData.isWrecked || Workshop.isOpen() || BigMap.isOpen()) return;
    laneCar = car;
    openMenu();
  }

  function interact() {
    const current = !open && action();
    if (current) current.run();
  }

  function update(dt) {
    if (!ui) createUI();
    if (open) {
      if (job) pump(dt);
      return;
    }
    autoOpen();
    if (open) return;
    const current = action();
    ui.prompt.classList.toggle('visible', !!current);
    if (current) ui.prompt.textContent = current.label;
  }

  // inquadratura fissa sul veicolo, come in officina
  function updateCamera() {
    if (!open || mode !== 'car') return false;
    const big = car.userData.isTruck;
    const c = getVehicleCollisionCenter(car), {side, forward} = getVehicleAxes(car);
    // la telecamera sta dal lato opposto alla pompa più vicina
    const p = pumps.reduce((a, b) => dist2D(c, a) < dist2D(c, b) ? a : b);
    const s = (p.x - c.x) * side.x + (p.z - c.z) * side.z > 0 ? -1 : 1;
    const d = big ? 9 : 4.8, f = big ? 5 : 2.8;
    camera.position.set(c.x + side.x * s * d + forward.x * f, big ? 4.6 : 2.8, c.z + side.z * s * d + forward.z * f);
    camera.lookAt(c.x, big ? 1.8 : 0.9, c.z);
    camera.fov = 60;
    const w = window.innerWidth, h = window.innerHeight;
    camera.setViewOffset(w, h, ui.panel.offsetWidth / 2, 0, w, h);
    camera.updateProjectionMatrix();
    return true;
  }

  // fase di cattura: con il pannello aperto i tasti non arrivano al gioco
  window.addEventListener('keydown', e => {
    const key = e.key.toLowerCase();
    if (open) {
      e.stopImmediatePropagation();
      e.preventDefault();
      if (key === 'escape' || key === 'g') close();
    } else if (key === 'g' && !e.repeat && !/INPUT|TEXTAREA/.test(e.target.tagName)) interact();
  }, true);

  return {LOT, has, build, update, updateCamera, isOpen: () => open};
})();