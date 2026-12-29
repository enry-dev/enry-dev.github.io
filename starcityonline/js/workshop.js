// =====================================================================
// WORKSHOP.JS — officina con serranda, interni e modifiche al veicolo
// ---------------------------------------------------------------------
//  - la serranda si alza quando ti avvicini
//  - entra con il veicolo: la serranda si chiude e appare il menu
//  - le modifiche si pagano con i soldi raccolti (state.money) e restano
//    sul veicolo modificato fino alla chiusura del gioco
//  - ESC o "ESCI" chiude il menu, M lo riapre se sei ancora dentro
//
//  Caricare dopo world.js e prima di init.js / main.js.
// =====================================================================
const Workshop = (() => {
  const DOOR_WIDTH = 8;
  const DOOR_HEIGHT = 4.8;
  const WALL = 0.5;
  const SHUTTER_SPEED = 1.5;      // aperture complete al secondo
  const SLAT_HEIGHT = 0.3;

  // ---- catalogo (modifica qui prezzi ed effetti) ----------------------
  const PAINTS = [
    {id: 'rosso', name: 'Rosso corsa', color: 0xd91f2f, price: 100},
    {id: 'arancio', name: 'Arancio', color: 0xff6a00, price: 100},
    {id: 'giallo', name: 'Giallo', color: 0xf2c200, price: 100},
    {id: 'verde', name: 'Verde acido', color: 0x5ad11f, price: 120},
    {id: 'azzurro', name: 'Azzurro', color: 0x1fb6e8, price: 100},
    {id: 'blu', name: 'Blu notte', color: 0x1f3d9a, price: 100},
    {id: 'viola', name: 'Viola', color: 0x7a2fd0, price: 120},
    {id: 'rosa', name: 'Rosa neon', color: 0xff2f92, price: 150},
    {id: 'bianco', name: 'Bianco', color: 0xf2f2ee, price: 100},
    {id: 'nero', name: 'Nero', color: 0x121214, price: 100},
    {id: 'argento', name: 'Argento', color: 0xaab0b8, price: 150},
    {id: 'oro', name: 'Oro', color: 0xd4a017, price: 500},
    {id: 'bordeaux', name: 'Bordeaux', color: 0x6e0f1f, price: 120},
    {id: 'corallo', name: 'Corallo', color: 0xff6f61, price: 120},
    {id: 'lime', name: 'Lime', color: 0xb6ff00, price: 140},
    {id: 'menta', name: 'Menta', color: 0x7dffc4, price: 120},
    {id: 'turchese', name: 'Turchese', color: 0x00a99d, price: 120},
    {id: 'bosco', name: 'Verde bosco', color: 0x1f5a34, price: 120},
    {id: 'elettrico', name: 'Blu elettrico', color: 0x0057ff, price: 130},
    {id: 'magenta', name: 'Magenta', color: 0xd0107a, price: 130},
    {id: 'lavanda', name: 'Lavanda', color: 0xb79cff, price: 130},
    {id: 'antracite', name: 'Antracite', color: 0x3a3f45, price: 120},
    {id: 'sabbia', name: 'Sabbia', color: 0xc8b27a, price: 100},
    {id: 'ruggine', name: 'Ruggine', color: 0x8f3b1b, price: 100},
    {id: 'bronzo', name: 'Bronzo', color: 0xa5682a, price: 200},
    {id: 'champagne', name: 'Champagne', color: 0xe8d3a2, price: 200}
  ];

  // finitura della vernice: colore invariato, cambia la risposta della superficie
  const FINISHES = [
    {id: 'standard', name: 'Di serie', price: 0},
    {id: 'opaco', name: 'Opaco', price: 200, metalness: 0.08, roughness: 0.88, bumpScale: 0.014, envMapIntensity: 0.25},
    {id: 'satinato', name: 'Satinato', price: 150, metalness: 0.35, roughness: 0.55, bumpScale: 0.008, envMapIntensity: 0.45},
    {id: 'lucido', name: 'Lucido', price: 250, metalness: 0.6, roughness: 0.15, bumpScale: 0.002, envMapIntensity: 0.8},
    {id: 'metallizzato', name: 'Metallizzato', price: 400, metalness: 0.85, roughness: 0.25, bumpScale: 0.006, envMapIntensity: 1.25},
    {id: 'cromato', name: 'Cromato', price: 900, metalness: 0.95, roughness: 0.08, bumpScale: 0.001, envMapIntensity: 1.6}
  ];
  const FINISH_TEXTURE_PROFILES = {
    opaco: {roughness: [238, 18], bump: [128, 34]},
    satinato: {roughness: [198, 24], bump: [128, 24]},
    lucido: {roughness: [220, 12], bump: [128, 8]},
    metallizzato: {roughness: [190, 22], bump: [128, 20], metalness: [205, 24], flakes: true},
    cromato: {roughness: [220, 10], metalness: [255, 0]}
  };
  const finishTextureCache = new Map();
  let finishEnvironmentMap = null;

  // strisce da corsa su cofano, tetto e baule
  const STRIPES = [
    {id: 'nessuna', name: 'Nessuna', color: null, price: 0},
    {id: 'bianche', name: 'Bianche', color: 0xf4f4f0, price: 200},
    {id: 'nere', name: 'Nere', color: 0x0c0c0e, price: 200},
    {id: 'rosse', name: 'Rosse', color: 0xd91f2f, price: 200},
    {id: 'gialle', name: 'Gialle', color: 0xf2c200, price: 200},
    {id: 'azzurre', name: 'Azzurre', color: 0x1fb6e8, price: 200},
    {id: 'oro', name: 'Oro', color: 0xd4a017, price: 350}
  ];

  // "values" = moltiplicatore per livello (indice 0 = di serie)
  const UPGRADES = [
    {id: 'engine', name: 'Motore potenziato', info: 'Velocità massima e spinta',
      prices: [400, 900, 1800], values: [1, 1.15, 1.3, 1.5]},
    {id: 'turbo', name: 'Turbo', info: 'Accelerazione',
      prices: [350, 750], values: [1, 1.25, 1.5]},
    {id: 'exhaust', name: 'Scarico sportivo', info: 'Velocità massima',
      prices: [300, 650], values: [1, 1.06, 1.12]},
    {id: 'gearbox', name: 'Cambio corto', info: 'Accelerazione',
      prices: [350, 800], values: [1, 1.15, 1.3]},
    {id: 'weight', name: 'Alleggerimento', info: 'Accelerazione e frenata',
      prices: [400, 900], values: [1, 1.08, 1.16]},
    {id: 'brakes', name: 'Freni sportivi', info: 'Frenata più corta',
      prices: [250, 500], values: [1, 1.35, 1.7]},
    {id: 'tires', name: 'Gomme da gara', info: 'Sterzo e tenuta di strada',
      prices: [300, 650], values: [1, 1.12, 1.24]},
    {id: 'diff', name: 'Differenziale', info: 'Più tenuta in uscita di curva',
      prices: [300, 600], values: [1, 1.15, 1.3]},
    {id: 'armor', name: 'Telaio rinforzato', info: 'Meno danni negli urti',
      prices: [500, 1100], values: [1, 0.6, 0.3]},
    // ---- nitro: si attiva con doppio tocco su W ----
    {id: 'nitro', group: 'nitro', name: 'Impianto nitro', info: 'Si attiva con W W (doppio tocco). Serbatoio in secondi',
      prices: [500, 1000, 1800], values: [0, 4, 7, 11]},
    {id: 'nitro_refill', group: 'nitro', name: 'Ricarica nitro', info: 'Il serbatoio si ricarica più in fretta',
      prices: [300, 700], values: [1, 1.7, 2.6], needs: 'nitro'},
    // ---- impennata (moto e quad): durata in secondi, di serie è breve ----
    {id: 'wheelie', group: 'wheelie', name: 'Impennata prolungata', info: 'Più a lungo in impennata',
      prices: [300, 700, 1400], values: [3, 5, 8, 12]}
  ];

  // effetto del nitro per livello dell'impianto (indice 0 = nessun nitro)
  const NITRO = {
    speed: [1, 1.25, 1.32, 1.4],        // velocità massima mentre è attivo
    accel: [1, 2.2, 2.6, 3.0],          // spinta mentre è attivo
    fullRechargeSeconds: 24,            // tempo per ricaricare un serbatoio vuoto (livello base)
    cooldown: 1.5,                      // pausa prima che inizi a ricaricarsi
    minToStart: 0.4                     // serbatoio minimo per poterlo accendere
  };

  const FUEL_CAPACITY = {
    sedan: 55, hatch: 45, suv: 75, supercar: 78,
    truck: 180, closedTruck: 180,
    scooter: 8, naked: 17, cruiser: 18, supermoto: 12, quad: 14
  };
  // il tempo di gioco è compresso: stessi rapporti tra veicoli, serbatoi che calano 10 volte più in fretta
  const FUEL_TIME_SCALE = 10;
  const FUEL_USE = {
    sedan: {idle: 0.8, fullThrottle: 28},
    hatch: {idle: 0.65, fullThrottle: 22},
    suv: {idle: 1, fullThrottle: 38},
    supercar: {idle: 1.3, fullThrottle: 80},
    truck: {idle: 2.2, fullThrottle: 75},
    closedTruck: {idle: 2.2, fullThrottle: 75},
    scooter: {idle: 0.25, fullThrottle: 3},
    naked: {idle: 0.4, fullThrottle: 11},
    cruiser: {idle: 0.45, fullThrottle: 9},
    supermoto: {idle: 0.4, fullThrottle: 14},
    quad: {idle: 0.35, fullThrottle: 8}
  };

  const NITRO_FLAMES = [
    {id: 'arancio', name: 'Arancio', color: 0xff8a1f, core: 0xfff0b0, price: 0},
    {id: 'blu', name: 'Blu', color: 0x2f8bff, core: 0xcfeaff, price: 150},
    {id: 'viola', name: 'Viola', color: 0xa24dff, core: 0xf0d9ff, price: 150},
    {id: 'verde', name: 'Verde', color: 0x3dff6a, core: 0xe0ffe6, price: 150},
    {id: 'rosa', name: 'Rosa', color: 0xff3fa0, core: 0xffd9ee, price: 150},
    {id: 'bianca', name: 'Bianca', color: 0xdfe9ff, core: 0xffffff, price: 250}
  ];

  const RIMS = [
    {id: 'serie', name: 'Di serie', color: 0xc3c7cf, price: 0},
    {id: 'neri', name: 'Neri', color: 0x15171b, price: 150},
    {id: 'rossi', name: 'Rossi', color: 0xd91f2f, price: 180},
    {id: 'azzurri', name: 'Azzurri', color: 0x1fd6ff, price: 180},
    {id: 'dorati', name: 'Dorati', color: 0xe0ac1c, price: 350},
    {id: 'bianchi', name: 'Bianchi', color: 0xf2f2f2, price: 180},
    {id: 'verdi', name: 'Verdi', color: 0x4dff6a, price: 180},
    {id: 'viola', name: 'Viola', color: 0x9b4dff, price: 200},
    {id: 'rosa', name: 'Rosa', color: 0xff2f92, price: 200},
    {id: 'bronzo', name: 'Bronzo', color: 0xa5682a, price: 250},
    {id: 'cromo', name: 'Cromati', color: 0xe8f4ff, price: 400, metalness: 0.95, roughness: 0.08}
  ];

  const NEONS = [
    {id: 'nessuno', name: 'Spento', color: null, price: 0},
    {id: 'ciano', name: 'Ciano', color: 0x2fe6ff, price: 300},
    {id: 'rosa', name: 'Rosa', color: 0xff2f92, price: 300},
    {id: 'verde', name: 'Verde', color: 0x4dff6a, price: 300},
    {id: 'viola', name: 'Viola', color: 0x9b4dff, price: 300},
    {id: 'bianco', name: 'Bianco', color: 0xffffff, price: 300},
    {id: 'rosso', name: 'Rosso', color: 0xff2a2a, price: 300},
    {id: 'arancio', name: 'Arancio', color: 0xff8a1f, price: 300},
    {id: 'blu', name: 'Blu', color: 0x2f6bff, price: 300},
    {id: 'giallo', name: 'Giallo', color: 0xffe92f, price: 300},
    {id: 'arcobaleno', name: 'Arcobaleno', color: 0xff00ff, price: 800, rainbow: true}
  ];

  // vetri
  const TINTS = [
    {id: 'serie', name: 'Di serie', color: 0x1b2a38, price: 0},
    {id: 'fume', name: 'Fumé', color: 0x0d141b, price: 150, opacity: 0.82},
    {id: 'neri', name: 'Oscurati', color: 0x050607, price: 220, opacity: 0.96},
    {id: 'azzurri', name: 'Azzurrati', color: 0x2a7fb0, price: 180, opacity: 0.6},
    {id: 'verdi', name: 'Verdi', color: 0x2f8f5a, price: 180, opacity: 0.6},
    {id: 'dorati', name: 'Dorati', color: 0xb58a2a, price: 220, opacity: 0.62},
    {id: 'rosa', name: 'Rosati', color: 0xc9507f, price: 220, opacity: 0.6}
  ];

  const SPOILERS = [
    {id: 'nessuno', name: 'Nessuno', color: null, price: 0},
    {id: 'ducktail', name: 'Ducktail', color: 0x9aa0a8, price: 200},
    {id: 'sport', name: 'Sport', color: 0x9aa0a8, price: 250},
    {id: 'gt', name: 'Ala GT', color: 0x9aa0a8, price: 450}
  ];

  const KITS = [
    {id: 'nessuno', name: 'Di serie', color: null, price: 0},
    {id: 'sport', name: 'Kit sport (nero)', color: 0x15171a, price: 300},
    {id: 'racing', name: 'Kit racing (in tinta)', color: 0xd91f2f, price: 450}
  ];

  const LIGHTBARS = [
    {id: 'nessuna', name: 'Nessuna', color: null, price: 0},
    {id: 'bianca', name: 'Bianca', color: 0xf4fbff, price: 350},
    {id: 'ambra', name: 'Ambra', color: 0xffa31a, price: 350},
    {id: 'ghiaccio', name: 'Ghiaccio', color: 0x2fe6ff, price: 400},
    {id: 'rosa', name: 'Rosa', color: 0xff2f92, price: 400}
  ];

  // assetto: offset verticale della scocca rispetto alle ruote
  const RIDES = [
    {id: 'serie', name: 'Di serie', color: 0x777b82, price: 0, offset: 0},
    {id: 'ribassato', name: 'Ribassato', color: 0x9aa0a8, price: 300, offset: -0.07},
    {id: 'slammed', name: 'Radente', color: 0xb5bac2, price: 500, offset: -0.12},
    {id: 'rialzato', name: 'Rialzato', color: 0x7d8189, price: 300, offset: 0.1}
  ];

  // ---- veicoli civili modificati ----------------------------------------
  const CIVILIAN_MODS = {
    chance: 0.12,                   // circa 1 civile su 8 gira con un veicolo modificato
    countWeights: [35, 30, 20, 10, 5]   // probabilità di avere 1, 2, 3, 4 o 5 modifiche
  };

  // ---- stato -------------------------------------------------------------
  let site = null;                // dimensioni dell'officina nel mondo
  let shutter = null;
  let turntable = null;
  let openness = 0;
  let menuOpen = false;
  let armed = true;               // false dopo l'uscita dal menu, finché non lasci l'officina
  let vehicle = null;
  let tab = 'paint';
  let message = '';
  const rimMaterials = new Map();
  let neonTexture = null;
  let ui = null;
  let rainbowTime = 0;
  // nitro
  let nitroSource = null;          // 'key' | 'touch' | null
  let nitroVehicle = null;
  let lastWTap = 0;
  let nitroFovBoost = 0;
  let nitroAudio = null;
  let lastNitroPct = -1;

  // =====================================================================
  // 1. COSTRUZIONE DELL'EDIFICIO
  // =====================================================================
  function canvasTexture(width, height, draw) {
    return WorldKit.texture(WorldKit.canvas(width, height, draw));
  }

  // generatore locale: non altera il seed che genera il resto della città
  function localRandom(seed) {
    return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  }

  function finishTexture(base, spread, seed, flakes = false) {
    const random = localRandom(seed);
    const texture = canvasTexture(128, 128, ctx => {
      ctx.fillStyle = `rgb(${base},${base},${base})`;
      ctx.fillRect(0, 0, 128, 128);
      const count = flakes ? 1800 : 1400;
      for (let i = 0; i < count; i++) {
        const value = Math.max(0, Math.min(255, base + Math.round((random() - 0.5) * spread * 2)));
        const size = flakes ? 1 + Math.floor(random() * 2) : 1 + Math.floor(random() * 3);
        ctx.fillStyle = `rgb(${value},${value},${value})`;
        ctx.fillRect(Math.floor(random() * 128), Math.floor(random() * 128), size, size);
      }
      if (flakes) {
        for (let i = 0; i < 180; i++) {
          ctx.fillStyle = 'rgb(255,255,255)';
          ctx.fillRect(Math.floor(random() * 128), Math.floor(random() * 128), 1, 1);
        }
      }
    });
    texture.encoding = THREE.LinearEncoding;
    return texture;
  }

  function finishTextures(id) {
    if (finishTextureCache.has(id)) return finishTextureCache.get(id);
    const profile = FINISH_TEXTURE_PROFILES[id];
    if (!profile) return null;

    const seed = FINISHES.findIndex(item => item.id === id) * 1000 + 101;
    const textures = {
      roughnessMap: finishTexture(profile.roughness[0], profile.roughness[1], seed),
      bumpMap: profile.bump ? finishTexture(profile.bump[0], profile.bump[1], seed + 1) : null,
      metalnessMap: profile.metalness
        ? finishTexture(profile.metalness[0], profile.metalness[1], seed + 2, profile.flakes)
        : null
    };
    finishTextureCache.set(id, textures);
    return textures;
  }

  function finishEnvironment() {
    if (finishEnvironmentMap) return finishEnvironmentMap;
    const faces = Array.from({length: 6}, (_, face) => WorldKit.canvas(128, 128, ctx => {
      const gradient = ctx.createLinearGradient(0, 0, 0, 128);
      gradient.addColorStop(0, '#aeb8c2');
      gradient.addColorStop(0.28, '#343c45');
      gradient.addColorStop(0.62, '#101419');
      gradient.addColorStop(1, '#68737d');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);

      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fillRect(14 + face * 11 % 54, 18, 12, 72);
      ctx.fillRect(86 - face * 7 % 45, 28, 8, 52);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(0, 96, 128, 5);
    }));
    finishEnvironmentMap = new THREE.CubeTexture(faces);
    finishEnvironmentMap.mapping = THREE.CubeReflectionMapping;
    finishEnvironmentMap.encoding = THREE.sRGBEncoding;
    finishEnvironmentMap.needsUpdate = true;
    return finishEnvironmentMap;
  }

  function floorTexture() {
    const random = localRandom(911);
    return canvasTexture(512, 512, ctx => {
      ctx.fillStyle = '#6d7073';
      ctx.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2600; i++) {
        const v = 70 + Math.floor(random() * 90);
        ctx.fillStyle = `rgba(${v},${v},${v},0.3)`;
        ctx.fillRect(random() * 512, random() * 512, 2 + random() * 3, 2 + random() * 3);
      }
      for (let i = 0; i < 16; i++) {                 // macchie d'olio
        const x = random() * 512, y = random() * 512, r = 8 + random() * 30;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(15,12,8,0.55)');
        g.addColorStop(1, 'rgba(15,12,8,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.strokeStyle = 'rgba(30,32,34,0.6)';        // giunti del cemento
      ctx.lineWidth = 3;
      for (let p = 0; p <= 512; p += 128) {
        ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 512); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(512, p); ctx.stroke();
      }
    });
  }

  // pareti interne: fascia rossa in basso, lamiera chiara in alto
  function innerWallTexture() {
    return canvasTexture(256, 256, ctx => {
      ctx.fillStyle = '#c9ced1';
      ctx.fillRect(0, 0, 256, 256);
      for (let x = 0; x < 256; x += 32) {
        ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(x, 0, 3, 256);
        ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(x + 3, 0, 2, 256);
      }
      ctx.fillStyle = '#9d2b27'; ctx.fillRect(0, 180, 256, 76);
      ctx.fillStyle = '#f2c230'; ctx.fillRect(0, 172, 256, 8);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0, 244, 256, 12);
    });
  }

  function hazardTexture() {
    return canvasTexture(128, 32, ctx => {
      ctx.fillStyle = '#f2c230';
      ctx.fillRect(0, 0, 128, 32);
      ctx.fillStyle = '#17181a';
      for (let x = -32; x < 160; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, 32); ctx.lineTo(x + 16, 32); ctx.lineTo(x + 48, 0); ctx.lineTo(x + 32, 0);
        ctx.closePath(); ctx.fill();
      }
    });
  }

  // pannello forato con gli attrezzi appesi
  function pegboardTexture() {
    return canvasTexture(512, 256, ctx => {
      ctx.fillStyle = '#b0844f';
      ctx.fillRect(0, 0, 512, 256);
      ctx.fillStyle = '#5a3f22';
      for (let x = 12; x < 512; x += 20) {
        for (let y = 12; y < 256; y += 20) ctx.fillRect(x, y, 3, 3);
      }
      ctx.lineCap = 'round';
      const line = (x1, y1, x2, y2, w, color) => {
        ctx.strokeStyle = color; ctx.lineWidth = w;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      };
      for (let i = 0; i < 5; i++) {                  // chiavi inglesi
        const x = 34 + i * 34, len = 150 - i * 18;
        line(x, 40, x, 40 + len, 10, '#d5dade');
        ctx.strokeStyle = '#d5dade'; ctx.lineWidth = 8;
        ctx.beginPath(); ctx.arc(x, 34, 11, -0.9, Math.PI + 0.9); ctx.stroke();
        ctx.beginPath(); ctx.arc(x, 46 + len, 9, 0, Math.PI * 2); ctx.stroke();
      }
      [[230, '#c8342b'], [272, '#2d62b0']].forEach(([x, color]) => {   // martelli
        line(x, 62, x, 200, 12, color);
        ctx.fillStyle = '#2c3034'; ctx.fillRect(x - 28, 36, 56, 28);
      });
      for (let i = 0; i < 4; i++) {                  // cacciaviti
        const x = 322 + i * 28;
        line(x, 40, x, 92, 18, ['#f2c230', '#c8342b', '#2f8a4f', '#2d62b0'][i]);
        line(x, 96, x, 176, 5, '#d5dade');
      }
      ctx.strokeStyle = '#17181a'; ctx.lineWidth = 9;  // cinghia
      ctx.beginPath(); ctx.ellipse(462, 92, 30, 55, 0.2, 0, Math.PI * 2); ctx.stroke();
      line(442, 180, 486, 232, 8, '#d5dade');
      line(486, 180, 442, 232, 8, '#d5dade');
    });
  }

  function posterTexture(title, subtitle, background, accent) {
    return canvasTexture(384, 256, ctx => {
      ctx.fillStyle = background; ctx.fillRect(0, 0, 384, 256);
      ctx.strokeStyle = accent; ctx.lineWidth = 10; ctx.strokeRect(5, 5, 374, 246);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 54px "Arial Black", Arial, sans-serif';
      ctx.fillText(title, 192, 88, 340);
      ctx.fillStyle = accent;
      ctx.fillRect(60, 132, 264, 6);
      ctx.font = 'bold 28px Arial, sans-serif';
      ctx.fillText(subtitle, 192, 180, 340);
    });
  }

  function clockTexture() {
    return canvasTexture(128, 128, ctx => {
      ctx.fillStyle = '#9d2b27'; ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#f4f1e8';
      ctx.beginPath(); ctx.arc(64, 64, 56, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#17181a'; ctx.lineWidth = 4;
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6;
        ctx.beginPath();
        ctx.moveTo(64 + Math.cos(a) * 44, 64 + Math.sin(a) * 44);
        ctx.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52);
        ctx.stroke();
      }
      ctx.lineWidth = 6;
      ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(40, 48); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(64, 64); ctx.lineTo(86, 28); ctx.stroke();
    });
  }

  function build(cx, cz, lotSize, store) {
    const m = worldMaterials();
    const {mat, nightGlow, Batch, tiledBox, scaleUV} = WorldKit;
    const width = lotSize * 0.72;
    const depth = lotSize * 0.6;
    const height = 8.5;
    const buildingZ = cz - 1;
    const frontZ = buildingZ + depth / 2;
    const backZ = buildingZ - depth / 2;
    const leftX = cx - width / 2;
    const rightX = cx + width / 2;
    const innerLeft = leftX + WALL, innerRight = rightX - WALL, innerBack = backZ + WALL;
    const ceilingY = 7.2;
    const bayZ = buildingZ;

    site = {cx, width, depth, frontZ, backZ, innerLeft, innerRight, innerBack, ceilingY, bayZ, doorAABB: null};

    const wallMat = new THREE.MeshStandardMaterial({map: createSidingTexture(), color: store.wall, roughness: 0.86});
    const frameMat = mat(0x303a40, 0.55, 0.35);
    const glassMat = nightGlow(new THREE.MeshStandardMaterial({color: 0x76a8b7, emissive: 0xffdca0, metalness: 0.35, roughness: 0.16}), 0.8, 0.04);
    const meshes = [];
    const solid = (minX, maxX, minZ, maxZ, maxY = height) => buildingsAABB.push({minX, maxX, minZ, maxZ, maxY});

    // ---- muri, con l'apertura per la serranda ---------------------------
    const addWall = (x, y, z, w, h, d, collide = true) => {
      const wall = new THREE.Mesh(tiledBox(w, h, d, 3, 3), wallMat);
      wall.position.set(x, y, z);
      addStructureMesh(wall, meshes);
      if (collide) solid(x - w / 2, x + w / 2, z - d / 2, z + d / 2);
    };
    const segment = (width - DOOR_WIDTH) / 2;
    addWall(cx, height / 2, backZ + WALL / 2, width, height, WALL);
    addWall(leftX + WALL / 2, height / 2, buildingZ, WALL, height, depth - WALL * 2);
    addWall(rightX - WALL / 2, height / 2, buildingZ, WALL, height, depth - WALL * 2);
    addWall(leftX + segment / 2, height / 2, frontZ - WALL / 2, segment, height, WALL);
    addWall(rightX - segment / 2, height / 2, frontZ - WALL / 2, segment, height, WALL);
    addWall(cx, (height + DOOR_HEIGHT) / 2, frontZ - WALL / 2, DOOR_WIDTH, height - DOOR_HEIGHT, WALL, false);

    // ---- esterno ---------------------------------------------------------
    addBuildingWindow(cx - 8.2, 2.5, frontZ + 0.08, 6.2, 3.4, meshes, frameMat, glassMat);
    addBuildingWindow(cx + 8.2, 2.5, frontZ + 0.08, 6.2, 3.4, meshes, frameMat, glassMat);

    const outside = new Batch();
    outside.box(width + 0.8, 0.3, depth + 0.8, m.trim, cx, height + 0.1, buildingZ);
    outside.box(width - 0.2, 0.1, depth - 0.2, m.roof, cx, height + 0.3, buildingZ);
    [-1, 1].forEach(side => {
      outside.box(width + 0.4, 0.55, 0.3, m.concrete, cx, height + 0.5, buildingZ + side * (depth / 2 + 0.15));
      outside.box(0.3, 0.55, depth, m.concrete, cx + side * (width / 2 + 0.05), height + 0.5, buildingZ);
    });
    outside.box(2.6, 0.9, 2.0, m.steel, cx - width * 0.22, height + 0.8, buildingZ - 1.5);
    outside.cylinder(0.7, 0.7, 0.35, m.metal, cx + width * 0.2, height + 0.5, buildingZ + 1, 14);
    // guide laterali e cassonetto della serranda
    [-1, 1].forEach(side => {
      outside.box(0.3, DOOR_HEIGHT, 0.3, m.metal, cx + side * (DOOR_WIDTH / 2 + 0.15), DOOR_HEIGHT / 2, frontZ + 0.05);
    });
    outside.box(DOOR_WIDTH + 0.9, 0.55, 0.45, m.metal, cx, DOOR_HEIGHT + 0.62, frontZ + 0.15);
    // finestre laterali alte
    [-1, 1].forEach(side => {
      [-depth * 0.25, depth * 0.2].forEach(oz => {
        const x = cx + side * (width / 2 + 0.05);
        outside.box(0.12, 1.5, 3.2, frameMat, x, 5.6, buildingZ + oz);
        outside.box(0.18, 1.2, 2.9, glassMat, x, 5.6, buildingZ + oz);
      });
    });
    // rampa d'ingresso, fioriere
    outside.flat(DOOR_WIDTH + 1.2, 10.5, m.apron, cx, 0.07, frontZ + 5.25, 10);
    [-1, 1].forEach(side => {
      outside.flat(0.22, 10.5, m.yellow, cx + side * (DOOR_WIDTH / 2 + 0.4), 0.085, frontZ + 5.25);
      const x = cx + side * (width / 2 - 1.2);
      outside.cylinder(0.65, 0.5, 0.8, mat(0x9a6344, 0.86), x, 0.4, frontZ + 1.05, 10);
      addBush(outside, x, frontZ + 1.05, 0.9);
    });
    meshes.push(...outside.flush({x: cx, z: buildingZ}));

    const hazardMat = new THREE.MeshBasicMaterial({map: hazardTexture()});
    const stripe = (w, h, x, y, z, flat = false) => {
      const geometry = scaleUV(new THREE.PlaneGeometry(w, h), Math.max(1, Math.round(w / 1.4)), 1);
      const mesh = new THREE.Mesh(geometry, hazardMat);
      if (flat) mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      scene.add(mesh);
      return mesh;
    };
    stripe(DOOR_WIDTH, 0.35, cx, DOOR_HEIGHT + 0.18, frontZ + 0.03);

    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.7), createStoreSignMaterial(store.label, store.sign));
    sign.position.set(cx, 6.9, frontZ + 0.18);
    scene.add(sign);

    buildShutter(cx, frontZ);

    // ---- interno ----------------------------------------------------------
    const floorMap = floorTexture();
    floorMap.repeat.set(2, 2);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(width - WALL, depth - 0.05),
      new THREE.MeshStandardMaterial({map: floorMap, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5})
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, 0.075, buildingZ);
    floor.receiveShadow = true;
    scene.add(floor);

    // il rivestimento interno è leggermente emissivo: resta leggibile anche in ombra
    const wallMap = innerWallTexture();
    const liningMat = new THREE.MeshStandardMaterial({map: wallMap, emissive: 0xffffff, emissiveMap: wallMap, emissiveIntensity: 0.22, roughness: 0.8});
    const lining = (w, h, x, y, z, ry) => {
      const geometry = scaleUV(new THREE.PlaneGeometry(w, h), w / 7, 1);
      const mesh = new THREE.Mesh(geometry, liningMat);
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      scene.add(mesh);
    };
    const innerDepth = depth - WALL * 2;
    lining(width - WALL * 2, ceilingY, cx, ceilingY / 2, innerBack + 0.02, 0);
    lining(innerDepth, ceilingY, innerLeft + 0.02, ceilingY / 2, buildingZ, Math.PI / 2);
    lining(innerDepth, ceilingY, innerRight - 0.02, ceilingY / 2, buildingZ, -Math.PI / 2);
    const frontSegment = segment - WALL;
    [-1, 1].forEach(side => {
      lining(frontSegment, ceilingY, cx + side * (DOOR_WIDTH / 2 + frontSegment / 2), ceilingY / 2, frontZ - WALL - 0.02, Math.PI);
    });
    const topMat = new THREE.MeshBasicMaterial({color: 0x5b6064});
    const top = new THREE.Mesh(new THREE.PlaneGeometry(DOOR_WIDTH, ceilingY - DOOR_HEIGHT), topMat);
    top.position.set(cx, (ceilingY + DOOR_HEIGHT) / 2, frontZ - WALL - 0.02);
    top.rotation.y = Math.PI;
    scene.add(top);
    const ceiling = new THREE.Mesh(
      new THREE.PlaneGeometry(width - WALL * 2, innerDepth),
      new THREE.MeshBasicMaterial({color: 0x33383d})
    );
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(cx, ceilingY, buildingZ);
    scene.add(ceiling);

    // pedana girevole al centro, con bordo giallo-nero
    turntable = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.2, 0.08, 40), mat(0x3a4046, 0.4, 0.6));
    disc.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.25, 0.09, 6, 48), mat(0xf2c230, 0.6));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.05;
    turntable.add(disc, ring);
    for (let i = 0; i < 8; i++) {
      const mark = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 1.1), mat(0xdcdcd2, 0.7));
      const a = i * Math.PI / 4;
      mark.position.set(Math.sin(a) * 3.4, 0.05, Math.cos(a) * 3.4);
      mark.rotation.y = a;
      turntable.add(mark);
    }
    turntable.position.set(cx, 0.07, bayZ);
    scene.add(turntable);
    [-1, 1].forEach(side => stripe(0.4, 11, cx + side * 5.1, 0.09, bayZ, true));

    const inside = new Batch();
    const red = mat(0xb8322c, 0.45, 0.35);
    const darkRed = mat(0x7d211d, 0.55, 0.3);
    const blue = mat(0x24528a, 0.55, 0.3);
    const yellow = mat(0xe0a526, 0.6);
    const black = mat(0x15171a, 0.85);
    const chrome = mat(0xc3c9ce, 0.35, 0.7);

    // colonne del ponte sollevatore
    [-1, 1].forEach(side => {
      const x = cx + side * 6.1;
      inside.box(0.55, 4.6, 0.7, blue, x, 2.3, bayZ);
      inside.box(1.2, 0.16, 1.4, m.metal, x, 0.16, bayZ);
      inside.box(0.7, 0.3, 0.8, yellow, x, 4.7, bayZ);
      [-1, 1].forEach(arm => inside.box(1.5, 0.14, 0.22, yellow, x - side * 0.85, 0.55, bayZ + arm * 0.9, arm * side * 0.45));
      solid(x - 0.35, x + 0.35, bayZ - 0.4, bayZ + 0.4);
    });

    // banco da lavoro lungo la parete sinistra
    const benchX = innerLeft + 0.75;
    const benchZ = bayZ - 2;
    inside.box(1.4, 0.16, 7, m.wood, benchX, 1.15, benchZ);
    [-3.3, -1.1, 1.1, 3.3].forEach(oz => inside.box(1.2, 1.1, 0.14, m.metal, benchX, 0.55, benchZ + oz));
    inside.box(1.2, 0.08, 6.8, m.metal, benchX, 0.4, benchZ);
    inside.box(0.5, 0.35, 0.9, red, benchX, 1.4, benchZ - 2.4);          // cassetta attrezzi
    inside.box(0.08, 0.12, 0.6, chrome, benchX, 1.64, benchZ - 2.4);
    inside.box(0.35, 0.3, 0.35, blue, benchX + 0.25, 1.38, benchZ + 2.6); // morsa
    inside.cylinder(0.04, 0.04, 0.8, chrome, benchX + 0.45, 1.45, benchZ + 2.6, 8, Math.PI / 2);
    [-0.8, -0.2, 0.5, 1.1].forEach((oz, i) => {
      inside.cylinder(0.13, 0.13, 0.4 + (i % 2) * 0.15, [yellow, blue, red, chrome][i], benchX - 0.3, 1.45, benchZ + oz, 10);
    });
    solid(innerLeft, benchX + 0.75, benchZ - 3.5, benchZ + 3.5);

    // carrello portautensili rosso
    const cartZ = bayZ + 4.4;
    inside.box(1.1, 1.7, 2.2, red, innerLeft + 0.65, 1.0, cartZ);
    for (let i = 0; i < 5; i++) {
      inside.box(0.05, 0.26, 2.0, darkRed, innerLeft + 1.22, 0.38 + i * 0.32, cartZ);
      inside.box(0.07, 0.05, 1.5, chrome, innerLeft + 1.26, 0.46 + i * 0.32, cartZ);
    }
    [-0.85, 0.85].forEach(oz => inside.cylinder(0.14, 0.14, 1.1, black, innerLeft + 0.65, 0.15, cartZ + oz, 10, 0, Math.PI / 2));
    solid(innerLeft, innerLeft + 1.25, cartZ - 1.15, cartZ + 1.15);

    // pile di gomme negli angoli
    const tire = (x, y, z, rx = Math.PI / 2, ry = 0) => {
      inside.add(new THREE.TorusGeometry(0.55, 0.23, 8, 18), black, x, y, z, ry, rx);
    };
    [[innerRight - 1, innerBack + 1.1, 5], [innerRight - 2.7, innerBack + 1.1, 3], [innerRight - 1, innerBack + 2.8, 2]]
      .forEach(([x, z, count]) => {
        for (let i = 0; i < count; i++) tire(x, 0.32 + i * 0.45, z);
      });
    solid(innerRight - 3.5, innerRight, innerBack, innerBack + 1.9);

    // rastrelliera con gomme di ricambio sulla parete destra
    [1.9, 3.7].forEach(y => {
      inside.box(0.9, 0.1, 5.6, m.metal, innerRight - 0.5, y - 0.8, bayZ + 1.5);
      for (let i = 0; i < 4; i++) tire(innerRight - 0.55, y, bayZ - 0.6 + i * 1.4, 0, 0);
    });
    [-1.3, 4.3].forEach(oz => inside.box(0.12, 4.2, 0.12, m.metal, innerRight - 0.12, 2.1, bayZ + oz));
    solid(innerRight - 1, innerRight, bayZ - 1.4, bayZ + 4.4);

    // fusti d'olio
    [[innerLeft + 1, innerBack + 1, blue], [innerLeft + 2.3, innerBack + 1, red], [innerLeft + 1, innerBack + 2.3, yellow]]
      .forEach(([x, z, material]) => {
        inside.cylinder(0.55, 0.55, 1.4, material, x, 0.75, z, 16);
        [0.35, 1.15].forEach(y => inside.cylinder(0.58, 0.58, 0.08, m.metal, x, y, z, 16));
      });
    solid(innerLeft, innerLeft + 2.9, innerBack, innerBack + 1.65);

    // compressore
    const compX = innerRight - 1, compZ = bayZ + 6.4;
    inside.cylinder(0.5, 0.5, 1.8, red, compX, 0.7, compZ, 14, Math.PI / 2);
    inside.box(0.7, 0.5, 0.8, m.metal, compX, 1.4, compZ);
    inside.cylinder(0.3, 0.3, 0.2, chrome, compX - 0.4, 1.45, compZ, 12, 0, Math.PI / 2);
    inside.add(new THREE.TorusGeometry(0.5, 0.07, 6, 20), yellow, innerRight - 0.14, 2.8, compZ, Math.PI / 2);
    solid(compX - 0.55, innerRight, compZ - 1, compZ + 1);

    // scaffale ricambi sul fondo
    const shelfZ = innerBack + 0.55;
    [0.5, 1.5, 2.5].forEach((y, row) => {
      inside.box(5.4, 0.1, 0.9, m.metal, cx, y, shelfZ);
      for (let i = 0; i < 6; i++) {
        const h = 0.35 + ((i + row) % 3) * 0.15;
        inside.box(0.65, h, 0.65, [m.wood, blue, red, m.steel][(i + row * 2) % 4], cx - 2.2 + i * 0.88, y + 0.05 + h / 2, shelfZ);
      }
    });
    [-2.7, 2.7].forEach(ox => inside.box(0.12, 3.1, 0.9, m.metal, cx + ox, 1.55, shelfZ));
    solid(cx - 2.75, cx + 2.75, innerBack, shelfZ + 0.45);

    // motore appeso al cavalletto
    const engineX = cx - 5.2, engineZ = innerBack + 2.2;
    inside.box(1.7, 0.1, 0.2, yellow, engineX, 0.2, engineZ - 0.45);
    inside.box(1.7, 0.1, 0.2, yellow, engineX, 0.2, engineZ + 0.45);
    inside.box(0.2, 1.1, 0.2, yellow, engineX - 0.6, 0.7, engineZ);
    inside.box(1.1, 0.75, 0.85, m.steel, engineX + 0.15, 1.35, engineZ);
    inside.box(0.9, 0.22, 0.45, red, engineX + 0.15, 1.84, engineZ);
    [-0.25, 0.15, 0.55].forEach(ox => inside.cylinder(0.1, 0.1, 0.35, chrome, engineX + ox, 1.35, engineZ + 0.55, 8, Math.PI / 2));
    inside.cylinder(0.3, 0.3, 0.12, black, engineX + 0.76, 1.35, engineZ, 14, 0, Math.PI / 2);
    solid(engineX - 0.9, engineX + 0.9, engineZ - 0.65, engineZ + 0.65);

    // travi e canaline a soffitto
    [-5, 0, 5].forEach(oz => inside.box(width - 1, 0.22, 0.25, m.metal, cx, ceilingY - 0.15, buildingZ + oz));
    inside.box(0.18, 0.18, innerDepth - 0.2, yellow, cx - 7.5, ceilingY - 0.4, buildingZ);

    // plafoniere al neon
    const lampMat = new THREE.MeshBasicMaterial({color: 0xf4fbff});
    [-5.5, 5.5].forEach(ox => [-4.5, 3.5].forEach(oz => {
      inside.box(3.4, 0.12, 0.5, lampMat, cx + ox, ceilingY - 0.42, buildingZ + oz);
      inside.box(3.6, 0.08, 0.65, m.metal, cx + ox, ceilingY - 0.33, buildingZ + oz);
    }));
    inside.flush({x: cx, z: buildingZ, cast: false});

    // pannelli grafici
    const panel = (texture, w, h, x, y, z, ry) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({map: texture, color: 0xdddddd}));
      mesh.position.set(x, y, z);
      mesh.rotation.y = ry;
      scene.add(mesh);
    };
    panel(createSignTexture('STAR GARAGE', '#17324f', '#f2c230'), 8, 2, cx, 5.2, innerBack + 0.06, 0);
    panel(pegboardTexture(), 6.4, 3.2, innerLeft + 0.06, 3.2, benchZ, Math.PI / 2);
    panel(posterTexture('TURBO', 'PIÙ POTENZA', '#8f2420', '#ffc34d'), 3, 2, cx - 7.4, 4.4, innerBack + 0.06, 0);
    panel(posterTexture('VERNICE', '26 COLORI', '#1d5b6e', '#7dffd4'), 3, 2, cx + 7.4, 4.4, innerBack + 0.06, 0);
    panel(posterTexture('GOMME', 'DA GARA', '#2c2f33', '#f2c230'), 2.7, 1.8, innerLeft + 0.06, 4.2, bayZ + 5.4, Math.PI / 2);
    panel(posterTexture('STAR CITY', 'MOTORS CLUB', '#3b2358', '#ff6fb0'), 3, 2, innerRight - 0.06, 5.7, bayZ - 4.5, -Math.PI / 2);
    panel(posterTexture('NITRO', 'DOPPIO W', '#0f2a5e', '#4dd2ff'), 3, 2, innerRight - 0.06, 5.7, bayZ + 5.6, -Math.PI / 2);
    panel(clockTexture(), 1.2, 1.2, innerRight - 0.06, 5.9, bayZ + 2, -Math.PI / 2);

    [-4, 4].forEach(oz => {
      const light = new THREE.PointLight(0xf2f6ff, 0.7, 17, 1.5);
      light.position.set(cx, ceilingY - 1.2, buildingZ + oz);
      scene.add(light);
    });
  }

  // =====================================================================
  // 2. SERRANDA
  // =====================================================================
  function buildShutter(cx, frontZ) {
    const slatMap = canvasTexture(256, 32, ctx => {
      const g = ctx.createLinearGradient(0, 0, 0, 32);
      g.addColorStop(0, '#e7ecee');
      g.addColorStop(0.5, '#9aa5ab');
      g.addColorStop(1, '#4b545a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 32);
    });
    const slatMat = new THREE.MeshStandardMaterial({map: slatMap, metalness: 0.45, roughness: 0.45});
    const slatGeo = new THREE.BoxGeometry(DOOR_WIDTH, SLAT_HEIGHT - 0.015, 0.14);
    const slats = [];
    const count = Math.round(DOOR_HEIGHT / SLAT_HEIGHT);
    for (let i = 0; i < count; i++) {
      const slat = new THREE.Mesh(slatGeo, slatMat);
      slat.position.set(cx, 0, frontZ - 0.18);
      slat.castShadow = true;
      scene.add(slat);
      slats.push(slat);
    }
    // barra inferiore con maniglia
    const bar = new THREE.Mesh(new THREE.BoxGeometry(DOOR_WIDTH, 0.18, 0.22), WorldKit.mat(0xe0a526, 0.6));
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.07, 0.1), WorldKit.mat(0x15171a, 0.8));
    handle.position.set(0, 0.05, 0.15);
    bar.add(handle);
    bar.position.set(cx, 0, frontZ - 0.18);
    scene.add(bar);
    shutter = {slats, bar};
    openness = 0;
    placeShutter();
    setDoorCollision(true);
  }

  function placeShutter() {
    const lift = openness * (DOOR_HEIGHT - 0.25);
    shutter.slats.forEach((slat, i) => {
      const y = SLAT_HEIGHT * (i + 0.5) + lift;
      slat.position.y = y;
      slat.visible = y < DOOR_HEIGHT;      // le doghe in cima si "arrotolano" nel cassonetto
    });
    shutter.bar.position.y = 0.1 + lift;
  }

  function setDoorCollision(closed) {
    if (closed === !!site.doorAABB) return;
    if (closed) {
      site.doorAABB = {
        minX: site.cx - DOOR_WIDTH / 2, maxX: site.cx + DOOR_WIDTH / 2,
        minZ: site.frontZ - WALL, maxZ: site.frontZ, maxY: DOOR_HEIGHT
      };
      buildingsAABB.push(site.doorAABB);
    } else {
      const index = buildingsAABB.indexOf(site.doorAABB);
      if (index >= 0) buildingsAABB.splice(index, 1);
      site.doorAABB = null;
    }
  }

  // true se un veicolo o il giocatore è sotto la serranda
  function doorwayBlocked() {
    const z = site.frontZ - WALL / 2;
    const near = p => Math.abs(p.x - site.cx) < DOOR_WIDTH / 2 + 0.5 && Math.abs(p.z - z) < 0.9;
    if (mode === 'foot' && near(player.position)) return true;
    return worldVehicles.some(v => {
      if (Math.abs(v.position.x - site.cx) > 12 || Math.abs(v.position.z - z) > 14) return false;
      const box = footprint(v);
      return Math.abs(box.x - site.cx) < DOOR_WIDTH / 2 + box.halfX && Math.abs(box.z - z) < box.halfZ + 0.3;
    });
  }

  // ingombro di un veicolo allineato agli assi del mondo
  function footprint(v) {
    const {halfWidth, halfLength} = getVehicleCollisionSize(v);
    const center = getVehicleCollisionCenter(v);
    const sin = Math.abs(Math.sin(v.rotation.y)), cos = Math.abs(Math.cos(v.rotation.y));
    return {
      x: center.x, z: center.z,
      halfX: halfWidth * cos + halfLength * sin,
      halfZ: halfWidth * sin + halfLength * cos
    };
  }

  function containsPoint(p) {
    return !!site && p.x > site.innerLeft && p.x < site.innerRight &&
      p.z > site.innerBack && p.z < site.frontZ - WALL;
  }

  // il veicolo è entrato per intero?
  function vehicleInside(v) {
    if (!v || v.position.y > 1.5) return false;
    const box = footprint(v);
    return containsPoint(box) && box.z + box.halfZ < site.frontZ - WALL - 0.1;
  }

  // =====================================================================
  // 3. AGGIORNAMENTO PER FRAME
  // =====================================================================
  function update(dt) {
    updateFuel(dt);
    updateNitro(dt);
    updateWheelie(dt);
    if (!site) return;
    const target = mode === 'car' ? car.position : player.position;
    const nearDoor = Math.abs(target.x - site.cx) < 9.5 &&
      target.z > site.frontZ - 5 && target.z < site.frontZ + 14;
    let wantOpen = !menuOpen && (nearDoor || containsPoint(target));
    if (!wantOpen && !menuOpen && openness > 0 && doorwayBlocked()) wantOpen = true;

    const goal = wantOpen ? 1 : 0;
    if (openness !== goal) {
      const step = SHUTTER_SPEED * dt;
      openness = goal > openness ? Math.min(goal, openness + step) : Math.max(goal, openness - step);
      placeShutter();
    }
    setDoorCollision(openness < 0.8);

    const inside = mode === 'car' && !car.userData.isWrecked && vehicleInside(car);
    if (!inside) armed = true;
    else if (!menuOpen && armed) openMenu();

    ui.prompt.classList.toggle('visible', inside && !menuOpen && !armed);

    if (menuOpen) {
      turntable.rotation.y += dt * 0.35;
      placeVehicle(vehicle, vehicle.rotation.y + dt * 0.35);
    }

    // il neon si spegne sui relitti
    rainbowTime += dt;
    worldVehicles.forEach(v => {
      const u = v.userData;
      if (!u.neonMesh) return;
      u.neonMesh.visible = !u.isWrecked;
      if (u.neonRainbow) u.neonMesh.material.color.setHSL((rainbowTime * 0.25) % 1, 1, 0.55);
    });
  }

  // centra il veicolo sulla pedana con l'angolo indicato
  function placeVehicle(v, angle) {
    const {centerOffset} = getVehicleCollisionSize(v);
    v.rotation.y = angle;
    v.position.x = site.cx - (centerOffset.x * Math.cos(angle) + centerOffset.z * Math.sin(angle));
    v.position.z = site.bayZ - (-centerOffset.x * Math.sin(angle) + centerOffset.z * Math.cos(angle));
  }

  // inquadratura da "showroom" mentre il menu è aperto
  function updateCamera(dt) {
    if (!menuOpen) return false;
    const big = vehicle.userData.vehicleType === 'closedTruck';
    camera.position.set(site.cx - 2.2, big ? 5.4 : 3.5, site.frontZ - WALL - (big ? 0.25 : 1.6));
    camera.lookAt(site.cx, big ? 1.4 : 0.9, site.bayZ);
    camera.fov = big ? 70 : 56;
    // sposta l'immagine a sinistra, così il pannello non copre il veicolo
    const w = window.innerWidth, h = window.innerHeight;
    camera.setViewOffset(w, h, ui.panel.offsetWidth / 2, 0, w, h);
    camera.updateProjectionMatrix();
    return true;
  }

  // dentro l'officina la telecamera non attraversa muri e soffitto
  function constrainCamera(position) {
    const target = mode === 'car' ? car.position : player.position;
    if (!containsPoint(target)) return;
    position.x = Math.max(site.innerLeft + 0.5, Math.min(site.innerRight - 0.5, position.x));
    position.z = Math.max(site.innerBack + 0.5, Math.min(site.frontZ - WALL - 0.3, position.z));
    position.y = Math.max(0.5, Math.min(site.ceilingY - 0.9, position.y));
  }

  // =====================================================================
  // 4. MODIFICHE AL VEICOLO
  // =====================================================================
  function getMods(v) {
    const u = v.userData;
    if (!u.mods) {
      u.mods = {
        paint: 'originale', finish: 'standard', stripes: 'nessuna', rims: 'serie', neon: 'nessuno',
        tint: 'serie', spoiler: 'nessuno', kit: 'nessuno', lightbar: 'nessuna', ride: 'serie', flame: 'arancio',
        owned: new Set(['paint:originale', 'finish:standard', 'stripes:nessuna', 'rims:serie', 'neon:nessuno',
          'tint:serie', 'spoiler:nessuno', 'kit:nessuno', 'lightbar:nessuna', 'ride:serie', 'flame:arancio']),
        originalColors: (u.bodyMats || []).map(material => material.userData.baseColor.clone()),
        originalFinish: (u.bodyMats || []).map(material => ({
          metalness: material.metalness,
          roughness: material.roughness,
          metalnessMap: material.metalnessMap,
          roughnessMap: material.roughnessMap,
          bumpMap: material.bumpMap,
          bumpScale: material.bumpScale,
          envMap: material.envMap,
          envMapIntensity: material.envMapIntensity
        }))
      };
      UPGRADES.forEach(item => {u.mods[item.id] = 0;});
    }
    return u.mods;
  }

  const upgradeById = id => UPGRADES.find(item => item.id === id);

  function fuelCapacity(v) {
    const type = v && v.userData && v.userData.vehicleType;
    return FUEL_CAPACITY[type] || 55;
  }

  function initializeFuel(v, civilian = false) {
    if (!v || !v.userData) return 0;
    if (!Number.isFinite(v.userData.fuel)) {
      const capacity = fuelCapacity(v);
      v.userData.fuel = civilian ? capacity * (0.61 + Math.random() * 0.39) : capacity;
    }
    return v.userData.fuel;
  }

  function getFuelPercent(v) {
    if (!v) return 0;
    return Math.max(0, Math.min(100, initializeFuel(v) / fuelCapacity(v) * 100));
  }

  function updateFuel(dt) {
    if (mode !== 'car' || !car || menuOpen || car.userData.isWrecked) return;
    const u = car.userData;
    initializeFuel(car);
    if (u.fuel <= 0) {
      notifyEmpty(u);
      return;
    }

    const maxSpeed = Math.max(1, u.maxSpeedNow || 50);
    const speedLoad = Math.min(1, Math.abs(carSpeed) / maxSpeed);
    const accelerating = !!keys.w || (!!keys.s && carSpeed <= 0);
    // a gas aperto conta la resistenza dell'aria (quadratica); in rilascio quasi solo il minimo
    const engineLoad = accelerating ? 0.35 + 0.65 * speedLoad * speedLoad : 0.06 * speedLoad;
    const turboLevel = Math.max(0, Math.min(2, Number(u.mods && u.mods.turbo) || 0));
    const fuelRate = FUEL_USE[u.vehicleType] || FUEL_USE.sedan;
    const litersPerHour = (fuelRate.idle +
      (fuelRate.fullThrottle - fuelRate.idle) * engineLoad) * (1 + turboLevel * 0.25) *
      (u.nitroActive ? 1.8 : 1) * FUEL_TIME_SCALE;
    const previousFuel = u.fuel;
    u.fuel = Math.max(0, u.fuel - litersPerHour * dt / 3600);

    const reserve = fuelCapacity(car) * 0.15;
    if (previousFuel > reserve && u.fuel <= reserve) showToast('Riserva! Cerca un benzinaio');

    if (u.fuel === 0) notifyEmpty(u);
  }

  function notifyEmpty(u) {
    if (u.fuelEmptyNotified) return;
    u.fuelEmptyNotified = true;
    GameAudio.playFuelEmptySound();
    showToast('Carburante esaurito: compra una tanica dal benzinaio');
  }

  function nitroInfo(v) {
    const mods = v && v.userData && v.userData.mods;
    const level = mods ? mods.nitro : 0;
    return {
      level,
      capacity: upgradeById('nitro').values[level],
      refill: upgradeById('nitro_refill').values[mods ? mods.nitro_refill : 0]
    };
  }

  // moltiplicatori usati da updateCar (withNitro = false per i valori "a riposo")
  function getPerformance(v, withNitro = true) {
    const u = v && v.userData;
    const mods = u && u.mods;
    const value = id => upgradeById(id).values[mods ? mods[id] : 0];
    const engine = value('engine'), tires = value('tires'), weight = value('weight');
    const level = mods ? mods.nitro : 0;
    const boosting = withNitro && !!u && u.nitroActive === true && level > 0;
    return {
      speed: engine * value('exhaust') * (boosting ? NITRO.speed[level] : 1),
      accel: engine * value('turbo') * value('gearbox') * weight * (boosting ? NITRO.accel[level] : 1),
      brake: value('brakes') * (1 + (weight - 1) * 0.5),
      // in impennata lo sterzo è meno reattivo
      turn: tires * (1 - 0.4 * ((u && u.wheelieAngle) || 0) / 0.62),
      grip: tires * tires * value('diff'),
      boosting,
      // finito il nitro la velocità scende gradualmente invece di tagliarsi di colpo
      coast: !!u && (u.nitroActive === true || (u.nitroTail || 0) > 0)
    };
  }

  // tonalità secondarie di ogni veicolo rispetto al colore principale
  function paintShades(v) {
    const u = v.userData;
    if (u.isQuad) return [1, 0.38, null];          // la terza sono le molle
    if (u.isBike) return [1, 0.3];
    if (u.isClosedTruck) return [1, 0.72, 0.72, 0.72];
    return [1, 0.92, 0.92];
  }

  function applyPaint(v, id) {
    const mods = getMods(v);
    const paint = PAINTS.find(item => item.id === id);
    const shades = paintShades(v);
    (v.userData.bodyMats || []).forEach((material, i) => {
      if (!paint) material.userData.baseColor.copy(mods.originalColors[i]);
      else if (shades[i] === null) return;
      else material.userData.baseColor.setHex(paint.color).multiplyScalar(shades[i] || 1);
      material.color.copy(material.userData.baseColor);
    });
    mods.paint = id;
  }

  function applyFinish(v, id) {
    const mods = getMods(v);
    const finish = FINISHES.find(item => item.id === id);
    const textures = finishTextures(id);
    const shades = paintShades(v);
    (v.userData.bodyMats || []).forEach((material, i) => {
      if (shades[i] === null) return;
      const base = mods.originalFinish[i];
      material.metalness = finish.metalness !== undefined ? finish.metalness : base.metalness;
      material.roughness = finish.roughness !== undefined ? finish.roughness : base.roughness;
      material.metalnessMap = textures ? textures.metalnessMap : base.metalnessMap;
      material.roughnessMap = textures ? textures.roughnessMap : base.roughnessMap;
      material.bumpMap = textures ? textures.bumpMap : base.bumpMap;
      material.bumpScale = textures ? finish.bumpScale : base.bumpScale;
      material.envMap = textures ? finishEnvironment() : base.envMap;
      material.envMapIntensity = textures ? finish.envMapIntensity : base.envMapIntensity;
      material.needsUpdate = true;
    });
    mods.finish = id;
  }

  function applyRims(v, id) {
    const rim = RIMS.find(item => item.id === id);
    const standard = getVehicleAssets().rim;
    let material = standard;
    if (id !== 'serie') {
      if (!rimMaterials.has(id)) {
        rimMaterials.set(id, new THREE.MeshStandardMaterial({
          color: rim.color, emissive: rim.color, emissiveIntensity: 0.12,
          metalness: rim.metalness !== undefined ? rim.metalness : 0.7,
          roughness: rim.roughness !== undefined ? rim.roughness : 0.3
        }));
      }
      material = rimMaterials.get(id);
    }
    (v.userData.wheels || []).forEach(wheel => wheel.traverse(part => {
      if (!part.isMesh) return;
      if (part.material === standard) part.userData.isRim = true;
      if (part.userData.isRim) part.material = material;
    }));
    getMods(v).rims = id;
  }

  function applyNeon(v, id) {
    const neon = NEONS.find(item => item.id === id);
    const u = v.userData;
    getMods(v).neon = id;
    u.neonRainbow = !!neon.rainbow;
    if (!neon.color) {
      if (u.neonMesh) v.remove(u.neonMesh);
      u.neonMesh = null;
      return;
    }
    if (!u.neonMesh) {
      if (!neonTexture) {
        neonTexture = canvasTexture(128, 128, ctx => {
          const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
          g.addColorStop(0, 'rgba(255,255,255,1)');
          g.addColorStop(0.6, 'rgba(255,255,255,0.6)');
          g.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, 128, 128);
        });
      }
      const {halfWidth, halfLength, centerOffset} = getVehicleCollisionSize(v);
      const scale = v.scale.x;
      const material = new THREE.MeshBasicMaterial({
        map: neonTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
      (u.ownedMaterials || (u.ownedMaterials = [])).push(material);
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry((halfWidth * 2 + 1.5) / scale, (halfLength * 2 + 1.4) / scale), material
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(centerOffset.x / scale, 0.14 / scale, centerOffset.z / scale);
      v.add(mesh);
      u.neonMesh = mesh;
    }
    u.neonMesh.material.color.setHex(neon.color);
  }

  const CAR_TYPES = ['sedan', 'hatch', 'suv', 'supercar'];

  // strisce, kit, barra led e assetto si montano solo sulle auto
  function supportsBodywork(v) {
    return CAR_TYPES.includes(v.userData.vehicleType);
  }

  // l'alettone si monta solo sulle auto che non ne hanno già uno
  function supportsSpoiler(v) {
    return ['sedan', 'hatch', 'suv'].includes(v.userData.vehicleType);
  }

  function ownMaterial(v, material) {
    (v.userData.ownedMaterials || (v.userData.ownedMaterials = [])).push(material);
    return material;
  }

  // ---- strisce da corsa ----------------------------------------------------
  function buildStripes(v) {
    const u = v.userData;
    const spec = VEHICLE_TYPES[u.vehicleType];
    const material = ownMaterial(v, new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 0.2, roughness: 0.4,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    }));
    u.stripeMat = material;
    const group = new THREE.Group();
    const pr = spec.cabin;
    const topY = spec.lowY + spec.bh + 0.012;
    const front = spec.bl / 2 - 0.1, rear = -spec.bl / 2 + 0.1;
    const hoodStart = pr[1][0], trunkEnd = pr[0][0];
    const roofFront = pr[2][0], roofBack = pr[3][0];
    [-0.17, 0.17].forEach(x => {
      vb(group, material, 0.2, 0.012, front - hoodStart, x, topY, (front + hoodStart) / 2, false);
      if (trunkEnd - rear > 0.05) vb(group, material, 0.2, 0.012, trunkEnd - rear, x, topY, (trunkEnd + rear) / 2, false);
      vb(group, material, 0.2, 0.012, roofFront - roofBack + 0.04, x, u.cabinRoofY + 0.042, (roofFront + roofBack) / 2, false);
    });
    u.chassis.add(group);
    return group;
  }

  function applyStripes(v, id) {
    const u = v.userData;
    const item = STRIPES.find(entry => entry.id === id);
    getMods(v).stripes = id;
    if (!item.color) {
      if (u.stripes) u.stripes.visible = false;
      return;
    }
    if (!u.stripes) u.stripes = buildStripes(v);
    u.stripeMat.color.setHex(item.color);
    u.stripes.visible = true;
  }

  // ---- vetri ---------------------------------------------------------------
  function glassMeshes(v) {
    const u = v.userData;
    if (!u.glassList) {
      const glass = getVehicleAssets().glass;
      u.glassList = [];
      v.traverse(object => {
        if (object.isMesh && object.material === glass) u.glassList.push(object);
      });
    }
    return u.glassList;
  }

  const supportsTint = v => glassMeshes(v).length > 0;

  function applyTint(v, id) {
    const u = v.userData;
    const item = TINTS.find(entry => entry.id === id);
    const list = glassMeshes(v);
    const standard = getVehicleAssets().glass;
    getMods(v).tint = id;
    if (id === 'serie') {
      list.forEach(mesh => {mesh.material = standard;});
      return;
    }
    if (!u.glassMat) u.glassMat = ownMaterial(v, standard.clone());
    u.glassMat.color.setHex(item.color);
    u.glassMat.opacity = item.opacity !== undefined ? item.opacity : 0.62;
    list.forEach(mesh => {mesh.material = u.glassMat;});
  }

  // ---- alettoni ------------------------------------------------------------
  function buildSpoiler(v, style) {
    const u = v.userData;
    const type = u.vehicleType;
    const spec = VEHICLE_TYPES[type];
    const A = getVehicleAssets();
    const body = u.bodyMats[0];
    const group = new THREE.Group();
    const onRoof = type !== 'sedan';
    const y = onRoof ? u.cabinRoofY + 0.2 : spec.lowY + spec.bh + 0.34;
    const z = onRoof ? spec.cabin[3][0] - 0.05 : -spec.bl / 2 + 0.32;
    const postHeight = onRoof ? 0.2 : 0.34;

    if (style === 'sport') {
      vb(group, body, spec.bw * 0.86, 0.07, 0.44, 0, y, z);
      [-0.55, 0.55].forEach(x => vb(group, A.black, 0.07, postHeight, 0.12, x, y - postHeight / 2, z));
      [-1, 1].forEach(side => vb(group, A.black, 0.05, 0.2, 0.48, side * spec.bw * 0.43, y + 0.02, z));
    } else if (style === 'gt') {
      const top = y + 0.16;
      const wing = vb(group, body, spec.bw * 0.94, 0.06, 0.56, 0, top, z);
      wing.rotation.x = 0.08;
      vb(group, A.black, spec.bw * 0.94, 0.03, 0.12, 0, top + 0.05, z - 0.2);
      [-0.6, 0.6].forEach(x => vb(group, A.black, 0.08, postHeight + 0.16, 0.14, x, top - (postHeight + 0.16) / 2, z + 0.05));
      [-1, 1].forEach(side => vb(group, A.black, 0.05, 0.3, 0.6, side * spec.bw * 0.47, top + 0.04, z));
    } else {                                   // ducktail: labbro basso rialzato
      const lipY = onRoof ? u.cabinRoofY + 0.02 : spec.lowY + spec.bh + 0.05;
      const lipZ = onRoof ? spec.cabin[3][0] - 0.12 : -spec.bl / 2 + 0.3;
      const lip = vb(group, body, spec.bw * 0.9, 0.06, 0.34, 0, lipY, lipZ);
      lip.rotation.x = 0.28;
    }
    u.chassis.add(group);
    return group;
  }

  function setSpoiler(v, id) {
    const u = v.userData;
    getMods(v).spoiler = id;
    if (!u.spoilers) u.spoilers = {};
    Object.keys(u.spoilers).forEach(key => {u.spoilers[key].visible = false;});
    if (id === 'nessuno') return;
    if (!u.spoilers[id]) u.spoilers[id] = buildSpoiler(v, id);
    u.spoilers[id].visible = true;
  }

  // ---- kit carrozzeria -----------------------------------------------------
  function buildKit(v, style) {
    const u = v.userData;
    const spec = VEHICLE_TYPES[u.vehicleType];
    const A = getVehicleAssets();
    const material = style === 'racing' ? u.bodyMats[0] : A.black;
    const group = new THREE.Group();
    const {bw, bl, lowY, wheelBase, wheelR} = spec;
    vb(group, material, bw + 0.06, 0.05, 0.38, 0, lowY + 0.04, bl / 2 + 0.1);            // splitter
    const skirt = Math.max(0.8, wheelBase * 2 - wheelR * 2 - 0.25);
    [-1, 1].forEach(side => {
      vb(group, material, 0.08, 0.14, skirt, side * (bw / 2 + 0.025), lowY + 0.1, 0);     // minigonne
      vb(group, A.black, 0.06, 0.04, skirt, side * (bw / 2 + 0.05), lowY + 0.02, 0, false);
    });
    vb(group, material, bw * 0.78, 0.08, 0.32, 0, lowY + 0.06, -bl / 2 - 0.08);          // estrattore
    [-0.4, 0, 0.4].forEach(x => vb(group, A.black, 0.04, 0.12, 0.3, x * bw * 0.5, lowY + 0.08, -bl / 2 - 0.1, false));
    if (style === 'racing') {                                                              // alette anteriori
      [-1, 1].forEach(side => vb(group, A.black, 0.22, 0.03, 0.22, side * (bw / 2 - 0.12), lowY + 0.22, bl / 2 + 0.02, false));
    }
    u.chassis.add(group);
    return group;
  }

  function applyKit(v, id) {
    const u = v.userData;
    getMods(v).kit = id;
    if (!u.kits) u.kits = {};
    Object.keys(u.kits).forEach(key => {u.kits[key].visible = false;});
    if (id === 'nessuno') return;
    if (!u.kits[id]) u.kits[id] = buildKit(v, id);
    u.kits[id].visible = true;
  }

  // ---- barra led sul tetto -------------------------------------------------
  function applyLightbar(v, id) {
    const u = v.userData;
    const item = LIGHTBARS.find(entry => entry.id === id);
    getMods(v).lightbar = id;
    if (!item.color) {
      if (u.lightbar) u.lightbar.visible = false;
      return;
    }
    if (!u.lightbar) {
      const spec = VEHICLE_TYPES[u.vehicleType];
      const A = getVehicleAssets();
      const cw = spec.bw * 0.84;
      const z = (spec.cabin[2][0] + spec.cabin[3][0]) / 2;
      const y = u.cabinRoofY + 0.1;
      u.lightbarMat = ownMaterial(v, new THREE.MeshBasicMaterial({color: 0xffffff}));
      const group = new THREE.Group();
      vb(group, A.black, cw * 0.8, 0.06, 0.2, 0, y, z);
      [-1, 1].forEach(side => vb(group, A.black, 0.06, 0.06, 0.12, side * cw * 0.3, y - 0.05, z, false));
      for (let i = 0; i < 6; i++) {
        vb(group, u.lightbarMat, cw * 0.11, 0.05, 0.14, -cw * 0.34 + i * (cw * 0.68 / 5), y + 0.045, z, false);
      }
      u.chassis.add(group);
      u.lightbar = group;
    }
    u.lightbarMat.color.setHex(item.color);
    u.lightbar.visible = true;
  }

  // ---- assetto -------------------------------------------------------------
  function applyRide(v, id) {
    const item = RIDES.find(entry => entry.id === id);
    getMods(v).ride = id;
    if (v.userData.chassis) v.userData.chassis.position.y = item.offset;
  }

  // ---- scarichi e fiamme del nitro ----------------------------------------
  // posizione degli scarichi nel sistema locale del veicolo
  function exhaustLayout(v) {
    const u = v.userData;
    const spec = VEHICLE_TYPES[u.vehicleType];
    if (spec) return {xs: [-0.5, 0.5], y: spec.lowY + 0.16, z: -spec.bl / 2 - 0.06};
    const {halfWidth, halfLength, centerOffset} = getVehicleCollisionSize(v);
    const scale = v.scale.x;
    const single = !!u.isBike;
    return {
      xs: single ? [centerOffset.x / scale] : [-halfWidth * 0.4 / scale, halfWidth * 0.4 / scale],
      y: (single ? 0.4 : 0.55) / scale,
      z: (centerOffset.z - halfLength) / scale
    };
  }

  // punte cromate dello scarico sportivo (la supercar le ha già)
  function applyExhaustVisual(v) {
    const u = v.userData;
    const level = getMods(v).exhaust;
    if (!VEHICLE_TYPES[u.vehicleType] || u.vehicleType === 'supercar' || !u.chassis) return;
    if (!u.exhaustTips) {
      const A = getVehicleAssets();
      const layout = exhaustLayout(v);
      const group = new THREE.Group();
      layout.xs.forEach(x => {
        const tip = new THREE.Mesh(A.cyl, A.chrome);
        tip.rotation.x = Math.PI / 2;
        tip.position.set(x, layout.y, layout.z + 0.04);
        group.add(tip);
        const inner = new THREE.Mesh(A.cyl, A.black);
        inner.rotation.x = Math.PI / 2;
        inner.position.set(x, layout.y, layout.z - 0.08);
        group.add(inner);
      });
      u.chassis.add(group);
      u.exhaustTips = group;
    }
    const radius = level >= 2 ? 0.1 : 0.07;
    u.exhaustTips.children.forEach((mesh, i) => {
      mesh.scale.set(radius * (i % 2 ? 0.7 : 1), i % 2 ? 0.05 : 0.22, radius * (i % 2 ? 0.7 : 1));
    });
    u.exhaustTips.visible = level > 0;
  }

  function ensureFlames(v) {
    const u = v.userData;
    if (u.nitroFlames) return u.nitroFlames;
    const parent = u.chassis || v;
    const layout = exhaustLayout(v);
    const flameGeo = new THREE.ConeGeometry(0.16, 1, 8, 1, true);
    flameGeo.translate(0, 0.5, 0);
    u.flameMat = ownMaterial(v, new THREE.MeshBasicMaterial({
      color: 0xff8a1f, transparent: true, opacity: 0.85, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    }));
    u.flameCoreMat = ownMaterial(v, new THREE.MeshBasicMaterial({
      color: 0xfff0b0, transparent: true, opacity: 0.95, depthWrite: false,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    }));
    const group = new THREE.Group();
    group.visible = false;
    layout.xs.forEach(x => {
      const outer = new THREE.Mesh(flameGeo, u.flameMat);
      const core = new THREE.Mesh(flameGeo, u.flameCoreMat);
      [outer, core].forEach(mesh => {
        mesh.rotation.x = -Math.PI / 2;           // la punta guarda dietro il veicolo
        mesh.position.set(x, layout.y, layout.z);
        group.add(mesh);
      });
      core.scale.set(0.5, 1, 0.5);
    });
    parent.add(group);
    u.nitroFlames = group;
    applyFlame(v, getMods(v).flame);
    return group;
  }

  function applyFlame(v, id) {
    const u = v.userData;
    const flame = NITRO_FLAMES.find(item => item.id === id);
    getMods(v).flame = id;
    if (!u.flameMat) return;
    u.flameMat.color.setHex(flame.color);
    u.flameCoreMat.color.setHex(flame.core);
  }

  function animateFlames(v) {
    const u = v.userData;
    if (!u.nitroFlames) return;
    const active = u.nitroActive === true && !u.isWrecked;
    u.nitroFlames.visible = active;
    if (!active) return;
    const level = getMods(v).nitro;
    const length = (1.1 + level * 0.45) / v.scale.x;
    u.nitroFlames.children.forEach((mesh, i) => {
      const flicker = 0.8 + Math.random() * 0.4;
      const core = i % 2 === 1;
      mesh.scale.set(core ? 0.5 : 1, length * flicker * (core ? 0.6 : 1), core ? 0.5 : 1);
    });
  }

  function repairCost(v) {
    const damage = 1 - vehicleSpeedMult(v);
    return damage <= 0.001 ? 0 : Math.max(50, Math.round(damage * 60) * 10);
  }

  function repair(v) {
    const u = v.userData;
    u.speedMult = 1;
    u.health = 100;
    u.collisionCooldown = 0;
    Damage.restore(v);
    (u.bodyMats || []).forEach(material => material.color.copy(material.userData.baseColor));
    if (u.breakEffects) {
      if (u.breakEffects.parent) u.breakEffects.parent.remove(u.breakEffects);
      u.breakEffects = null;
    }
  }

  function pay(price) {
    if (state.money < price) {
      message = `Ti mancano $ ${Math.ceil(price - state.money).toLocaleString('it-IT')}`;
      playEmptyAmmoSound();
      return false;
    }
    state.money -= price;
    if (price > 0) playCoinPickupSound();
    return true;
  }

  // compra (solo la prima volta) e monta un elemento estetico
  function equip(kind, item, apply) {
    const mods = getMods(vehicle);
    const key = `${kind}:${item.id}`;
    const alreadyOwned = mods.owned.has(key);
    if (!alreadyOwned && !pay(item.price)) return;
    mods.owned.add(key);
    apply(vehicle, item.id);
    message = alreadyOwned ? `Montato: ${item.name}` : `Acquistato: ${item.name}`;
  }

  const COSMETICS = {
    paint: {list: PAINTS, apply: applyPaint},
    finish: {list: FINISHES, apply: applyFinish},
    stripes: {list: STRIPES, apply: applyStripes, supported: supportsBodywork},
    rims: {list: RIMS, apply: applyRims},
    neon: {list: NEONS, apply: applyNeon},
    tint: {list: TINTS, apply: applyTint, supported: supportsTint},
    lightbar: {list: LIGHTBARS, apply: applyLightbar, supported: supportsBodywork},
    flame: {list: NITRO_FLAMES, apply: (v, id) => {ensureFlames(v); applyFlame(v, id);}},
    spoiler: {list: SPOILERS, apply: setSpoiler, supported: supportsSpoiler},
    kit: {list: KITS, apply: applyKit, supported: supportsBodywork},
    ride: {list: RIDES, apply: applyRide, supported: supportsBodywork}
  };

  function handleAction(action, id) {
    const mods = getMods(vehicle);
    message = '';
    const cosmetic = COSMETICS[action];
    if (cosmetic) {
      const item = cosmetic.list.find(entry => entry.id === id) ||
        (action === 'paint' ? {id: 'originale', name: 'Colore originale', price: 0} : null);
      if (item && (!cosmetic.supported || cosmetic.supported(vehicle))) equip(action, item, cosmetic.apply);
    } else if (action === 'upgrade') {
      const item = upgradeById(id);
      const level = mods[id];
      if (item.group === 'wheelie' && !supportsWheelie(vehicle)) return render();
      if (item.needs && !mods[item.needs]) {
        message = 'Prima installa l\'impianto nitro';
        return render();
      }
      if (level >= item.prices.length || !pay(item.prices[level])) return render();
      mods[id] = level + 1;
      if (id === 'armor') vehicle.userData.damageChanceMult = item.values[mods[id]];
      if (id === 'exhaust') applyExhaustVisual(vehicle);
      if (id === 'nitro') {
        ensureFlames(vehicle);
        vehicle.userData.nitroFuel = item.values[mods[id]];     // serbatoio pieno appena installato
        message = `${item.name}: livello ${mods[id]} installato. Doppio W per attivarlo!`;
      } else {
        message = `${item.name}: livello ${mods[id]} installato`;
      }
    } else if (action === 'repair') {
      const cost = repairCost(vehicle);
      if (!cost || !pay(cost)) return render();
      repair(vehicle);
      message = 'Veicolo riparato';
    }
    render();
  }

  // =====================================================================
  // 5. HUD
  // =====================================================================
  const hex = color => '#' + color.toString(16).padStart(6, '0');
  const money = value => '$ ' + Math.floor(value).toLocaleString('it-IT');

  function vehicleName(v) {
    const names = {
      sedan: 'Berlina', hatch: 'Utilitaria', suv: 'SUV', supercar: 'Supercar', closedTruck: 'Camion',
      quad: 'Quad', scooter: 'Scooter', naked: 'Moto naked', cruiser: 'Cruiser', supermoto: 'Supermoto'
    };
    return names[v.userData.vehicleType] || 'Veicolo';
  }

  // scheda di un colore / cerchio / neon
  function swatch(action, item, current) {
    const mods = getMods(vehicle);
    const owned = mods.owned.has(`${action}:${item.id}`);
    const active = current === item.id;
    const status = active ? 'MONTATO' : owned ? 'TUO' : money(item.price);
    const classes = ['ws-swatch', active ? 'is-active' : '', !owned && state.money < item.price ? 'is-locked' : ''].join(' ');
    const isFinish = action === 'finish';
    const dot = isFinish ? `ws-dot ws-finish-dot ws-finish-${item.id}` :
      item.color === null || item.color === undefined ? 'ws-dot ws-dot-empty' : 'ws-dot';
    const style = isFinish || item.color === null || item.color === undefined ? '' : `style="background:${hex(item.color)}"`;
    return `<button type="button" class="${classes}" data-action="${action}" data-id="${item.id}">
      <span class="${dot}" ${style}></span><span class="ws-name">${item.name}</span><span class="ws-price">${status}</span></button>`;
  }

  function row(name, info, label, action, id, disabled, locked) {
    return `<div class="ws-row"><div><div class="ws-row-name">${name}</div><div class="ws-row-info">${info}</div></div>
      <button type="button" class="ws-buy${locked ? ' is-locked' : ''}" data-action="${action}" data-id="${id}"${disabled ? ' disabled' : ''}>${label}</button></div>`;
  }

  function section(title, action, list) {
    const mods = getMods(vehicle);
    return `<h3>${title}</h3><div class="ws-grid">${list.map(item => swatch(action, item, mods[action])).join('')}</div>`;
  }

  function upgradeRow(item) {
    const mods = getMods(vehicle);
    const level = mods[item.id];
    const max = item.prices.length;
    const dots = '■'.repeat(level) + '□'.repeat(max - level);
    const done = level >= max;
    const blocked = !!item.needs && !mods[item.needs];
    const label = done ? 'MAX' : blocked ? 'SERVE NITRO' : money(item.prices[level]);
    const extra = (item.id === 'nitro' && level) || item.id === 'wheelie' ? ` · ora ${item.values[level]}s` : '';
    return row(`${item.name} <span class="ws-level">${dots}</span>`, item.info + extra, label, 'upgrade', item.id,
      done || blocked, !done && !blocked && state.money < item.prices[level]);
  }

  function renderBody() {
    const mods = getMods(vehicle);
    const note = text => `<div class="ws-note">${text}</div>`;
    if (tab === 'paint') {
      const original = {id: 'originale', name: 'Originale', price: 0, color: mods.originalColors[0] && mods.originalColors[0].getHex()};
      let html = section('Colore', 'paint', [original, ...PAINTS]);
      html += section('Finitura', 'finish', FINISHES);
      if (supportsBodywork(vehicle)) html += section('Strisce da corsa', 'stripes', STRIPES);
      return html;
    }
    if (tab === 'performance') {
      const mechanics = UPGRADES.filter(item => !item.group).map(upgradeRow).join('');
      const nitro = UPGRADES.filter(item => item.group === 'nitro').map(upgradeRow).join('');
      const wheelie = supportsWheelie(vehicle)
        ? `<h3>Impennata · tasto Q</h3>${UPGRADES.filter(item => item.group === 'wheelie').map(upgradeRow).join('')}` +
          note('Si può impennare solo alla velocità massima del veicolo.')
        : '';
      return `${mechanics}<h3>Nitro · doppio tocco su W</h3>${nitro}` +
        note('Premi W due volte di fila e tieni premuto per attivare il nitro. Si ricarica da solo quando non lo usi.') + wheelie;
    }
    if (tab === 'body') {
      if (!supportsBodywork(vehicle)) return note('Alettoni, kit, barra led e assetto sono disponibili solo per le auto.');
      let html = supportsSpoiler(vehicle)
        ? section('Alettone', 'spoiler', SPOILERS)
        : note('Questo modello ha già un alettone di serie.');
      html += section('Kit carrozzeria', 'kit', KITS);
      html += section('Assetto', 'ride', RIDES);
      return html;
    }
    let html = section('Cerchi', 'rims', RIMS);
    html += section('Neon sottoscocca', 'neon', NEONS);
    if (supportsTint(vehicle)) html += section('Vetri', 'tint', TINTS);
    if (supportsBodywork(vehicle)) html += section('Barra led sul tetto', 'lightbar', LIGHTBARS);
    html += mods.nitro > 0
      ? section('Fiamme del nitro', 'flame', NITRO_FLAMES)
      : `<h3>Fiamme del nitro</h3>${note('Installa l\'impianto nitro in MECCANICA per scegliere il colore delle fiamme.')}`;
    return html;
  }

  function render() {
    if (!menuOpen) return;
    const scroll = ui.body.scrollTop;
    ui.money.textContent = money(state.money);
    ui.vehicle.textContent = vehicleName(vehicle);
    const base = getVehicleDisplayMaxKmh(vehicle);
    const perf = getPerformance(vehicle, false);
    const nitroLevel = getMods(vehicle).nitro;
    ui.stats.innerHTML = `<span>VEL. MAX <strong>${Math.round(base * vehicleSpeedMult(vehicle))} KM/H</strong></span>
      <span>ACCEL. <strong>${Math.round(perf.accel * 100)}%</strong></span>
      <span>INTEGRITÀ <strong>${Math.round(vehicleSpeedMult(vehicle) * 100)}%</strong></span>` +
      (nitroLevel ? `<span>NITRO <strong>LV ${nitroLevel}</strong></span>` : '');
    ui.tabs.forEach(button => button.classList.toggle('is-active', button.dataset.tab === tab));
    ui.body.innerHTML = renderBody();
    ui.body.scrollTop = scroll;
    const cost = repairCost(vehicle);
    ui.repair.disabled = !cost;
    ui.repair.classList.toggle('is-locked', cost > state.money);
    ui.repair.textContent = cost ? `RIPARA  ${money(cost)}` : 'NESSUN DANNO';
    ui.message.textContent = message;
    updateHUD();
  }

  function openMenu() {
    if (menuOpen || mode !== 'car' || !vehicleInside(car) || car.userData.isWrecked) return;
    stopNitro();
    menuOpen = true;
    vehicle = car;
    getMods(vehicle);
    message = 'Benvenuto in officina!';

    // ferma il veicolo e annulla gli input di guida
    Object.keys(keys).forEach(key => {keys[key] = false;});
    carSpeed = 0;
    carDriftVelocity.set(0, 0, 0);
    vehicle.userData.vx = 0;
    vehicle.userData.vz = 0;
    vehicle.position.y = 0;
    mouseHeld = false;
    aiming = false;
    document.getElementById('crosshair').classList.remove('aiming');
    document.getElementById('scope-vignette').classList.remove('active');
    updateSpeedometer(0);
    setVehicleBrakeLights(vehicle, false);
    openness = 0;
    placeShutter();
    setDoorCollision(true);
    if (!bayHasOtherVehicle(vehicle)) placeVehicle(vehicle, Math.PI * 0.8);

    document.body.classList.add('workshop-open');
    ui.root.classList.add('visible');
    ui.prompt.classList.remove('visible');
    if (document.pointerLockElement) document.exitPointerLock();
    render();
  }

  function bayHasOtherVehicle(v) {
    return worldVehicles.some(other => other !== v && vehicleInside(other));
  }

  function closeMenu() {
    if (!menuOpen) return;
    menuOpen = false;
    armed = false;
    // il veicolo esce dalla pedana già rivolto verso la serranda
    if (!bayHasOtherVehicle(vehicle)) placeVehicle(vehicle, 0);
    yaw = vehicle.rotation.y;
    pitch = -0.12;
    camera.clearViewOffset();
    document.body.classList.remove('workshop-open');
    ui.root.classList.remove('visible');
    showToast('Serranda in apertura');
    const canvas = renderer.domElement;
    if (!isMobileDevice && canvas.requestPointerLock) {
      const request = canvas.requestPointerLock();
      if (request && request.catch) request.catch(() => {});
    }
  }

  // ritorna true se il tasto è stato gestito dall'officina
  function handleKey(e) {
    const key = e.key.toLowerCase();
    if (menuOpen) {
      e.preventDefault();
      if (key === 'escape' || key === 'm') closeMenu();
      return true;
    }
    if (key === 'm' && running && !paused && mode === 'car' && vehicleInside(car)) {
      openMenu();
      return true;
    }
    return false;
  }

  // =====================================================================
  // 6. NITRO (doppio W)
  // =====================================================================
  function playNitroSound() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!nitroAudio) nitroAudio = new AudioCtx();
      const ctx = nitroAudio;
      if (ctx.state === 'suspended') ctx.resume();
      const now = ctx.currentTime;
      const length = Math.floor(ctx.sampleRate * 0.9);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 1.5);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.2;
      filter.frequency.setValueAtTime(500, now);
      filter.frequency.exponentialRampToValueAtTime(3200, now + 0.7);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.35, now + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      source.start();
    } catch (error) { /* l'audio è opzionale */ }
  }

  function startNitro(source) {
    if (menuOpen || mode !== 'car' || !car || car.userData.isWrecked) return false;
    initializeFuel(car);
    if (car.userData.fuel <= 0) {
      showToast('Serbatoio vuoto');
      return false;
    }
    const info = nitroInfo(car);
    if (!info.level) return false;
    const u = car.userData;
    ensureFlames(car);
    if (u.nitroFuel === undefined) u.nitroFuel = info.capacity;
    if (u.nitroActive) return true;
    if (u.nitroFuel < NITRO.minToStart) {
      showToast('Nitro in ricarica...');
      return false;
    }
    u.nitroActive = true;
    u.nitroTail = 0;
    nitroSource = source;
    nitroVehicle = car;
    playNitroSound();
    return true;
  }

  function stopNitro() {
    if (nitroVehicle) {
      const u = nitroVehicle.userData;
      if (u.nitroActive) {
        u.nitroActive = false;
        u.nitroTail = 2;                 // la velocità in eccesso cala piano piano
        u.nitroCooldown = NITRO.cooldown;
      }
    }
    nitroSource = null;
    nitroVehicle = null;
  }

  // doppio tocco su W: il secondo tocco (tenuto premuto) accende il nitro
  function onKeyDown(e) {
    if (e.repeat || e.key.toLowerCase() !== 'w') return;
    const now = performance.now();
    if (now - lastWTap < 320) {
      lastWTap = 0;
      startNitro('key');
    } else {
      lastWTap = now;
    }
  }

  function tickNitroVehicle(v, dt) {
    const u = v.userData;
    if (!u.mods || !u.mods.nitro) return;
    if (u.nitroTail > 0) u.nitroTail = Math.max(0, u.nitroTail - dt);
    if (u.nitroActive) return;
    const info = nitroInfo(v);
    if (u.nitroFuel === undefined) u.nitroFuel = info.capacity;
    if (u.nitroCooldown > 0) {
      u.nitroCooldown -= dt;
      return;
    }
    if (u.nitroFuel < info.capacity) {
      const rate = info.capacity / NITRO.fullRechargeSeconds * info.refill;
      u.nitroFuel = Math.min(info.capacity, u.nitroFuel + rate * dt);
    }
  }

  function updateNitro(dt) {
    if (nitroVehicle) {
      const u = nitroVehicle.userData;
      const driving = mode === 'car' && nitroVehicle === car && !u.isWrecked && !menuOpen && u.fuel > 0;
      if (!driving || (nitroSource === 'key' && !keys['w'])) {
        stopNitro();
      } else {
        u.nitroFuel = Math.max(0, u.nitroFuel - dt);
        if (u.nitroFuel <= 0) {
          stopNitro();
          showToast('Nitro esaurito');
        }
      }
    }

    worldVehicles.forEach(v => tickNitroVehicle(v, dt));
    if (car && worldVehicles.indexOf(car) < 0) tickNitroVehicle(car, dt);
    worldVehicles.forEach(animateFlames);
    if (car && worldVehicles.indexOf(car) < 0) animateFlames(car);

    // effetto "velocità": il campo visivo si allarga mentre il nitro è acceso
    const boosting = mode === 'car' && car && car.userData.nitroActive === true && !menuOpen;
    nitroFovBoost += ((boosting ? 14 : 0) - nitroFovBoost) * Math.min(1, dt * 4);

    updateNitroHud();
  }

  function updateNitroHud() {
    if (!ui || !ui.nitroWrap) return;
    const info = mode === 'car' && car && !menuOpen ? nitroInfo(car) : null;
    const show = !!info && info.level > 0;
    ui.nitroWrap.style.display = show ? 'block' : 'none';
    if (ui.nitroTouch) ui.nitroTouch.style.display = show ? '' : 'none';
    if (!show) {
      lastNitroPct = -1;
      return;
    }
    const u = car.userData;
    const fuel = u.nitroFuel === undefined ? info.capacity : u.nitroFuel;
    const pct = Math.round(fuel / info.capacity * 100);
    if (pct !== lastNitroPct) {
      ui.nitroFill.style.width = pct + '%';
      lastNitroPct = pct;
    }
    ui.nitroWrap.classList.toggle('is-active', u.nitroActive === true);
    ui.nitroWrap.classList.toggle('is-empty', fuel < NITRO.minToStart);
  }

  // =====================================================================
  // 7. IMPENNATA (tieni premuto Q in moto o quad)
  // =====================================================================
  const WHEELIE = {
    maxAngle: 0.62,        // inclinazione massima (rad)
    riseRate: 2.2,         // quanto in fretta si alza
    fallRate: 3.2,         // quanto in fretta scende
    recharge: 1 / 6,       // la barra si ricarica in ~6 secondi (la durata dipende dall'upgrade)
    cooldown: 0.6,         // pausa prima della ricarica
    resume: 0.25,          // dopo averla svuotata serve almeno il 25% per riprovare
    startSpeed: 0.95,      // per partire serve il 95% della velocità massima della moto
    keepSpeed: 0.9         // per restare in impennata non si può scendere sotto il 90%
  };
  let wheelieCar = null;   // ultimo veicolo toccato, per farlo riabbassare
  let lastWheeliePct = -1;
  let wheelieSpeedReady = false;
  let prevQ = false;

  const supportsWheelie = v => !!v && !!v.userData && v.userData.isBike === true && !!v.userData.chassis;

  // secondi di impennata disponibili (cresce con l'upgrade)
  function wheelieDuration(v) {
    const mods = v.userData.mods;
    return upgradeById('wheelie').values[mods ? mods.wheelie : 0];
  }

  // velocità massima "a riposo" del veicolo, senza il boost temporaneo del nitro
  function wheelieTopSpeed(v) {
    const u = v.userData;
    if (!u.maxSpeedNow) return Infinity;
    const full = getPerformance(v).speed, rest = getPerformance(v, false).speed;
    return u.maxSpeedNow * rest / full;
  }

  function tickWheelie(v, dt, wanted) {
    const u = v.userData;
    if (u.wheelieFuel === undefined) u.wheelieFuel = 1;
    if (u.wheelieAngle === undefined) u.wheelieAngle = 0;
    if (u.isWrecked) {
      u.wheelieAngle = 0;
      u.wheelieActive = false;
      return;
    }
    if (u.wheelieLocked && u.wheelieFuel >= WHEELIE.resume) u.wheelieLocked = false;
    let hold = wanted && !u.wheelieLocked;
    if (hold && u.wheelieFuel <= 0) {
      u.wheelieLocked = true;
      hold = false;
    }
    u.wheelieActive = hold;

    const previous = u.wheelieAngle;
    if (hold) {
      u.wheelieFuel = Math.max(0, u.wheelieFuel - dt / wheelieDuration(v));
      u.wheelieCooldown = WHEELIE.cooldown;
      u.wheelieAngle = Math.min(WHEELIE.maxAngle, u.wheelieAngle + WHEELIE.riseRate * dt);
    } else {
      u.wheelieAngle = Math.max(0, u.wheelieAngle - WHEELIE.fallRate * dt);
      if (u.wheelieCooldown > 0) u.wheelieCooldown -= dt;
      else u.wheelieFuel = Math.min(1, u.wheelieFuel + WHEELIE.recharge * dt);
    }

    if (u.wheelieAngle > 0 || previous > 0) {
      // la moto ruota attorno al punto di contatto della ruota posteriore
      const a = u.wheelieAngle;
      const wb = u.bikeSpec ? u.bikeSpec.wb : 0.8;
      u.chassis.rotation.x = -a;
      u.chassis.position.y = wb * Math.sin(a);
      u.chassis.position.z = -wb * (1 - Math.cos(a));
    }
  }

  function updateWheelie(dt) {
    if (wheelieCar && wheelieCar !== car) {
      tickWheelie(wheelieCar, dt, false);
      if (!wheelieCar.userData.wheelieAngle) wheelieCar = null;
    }
    if (supportsWheelie(car)) {
      const u = car.userData;
      const factor = u.wheelieActive ? WHEELIE.keepSpeed : WHEELIE.startSpeed;
      wheelieSpeedReady = carSpeed >= wheelieTopSpeed(car) * factor;
      const q = !!keys['q'];
      const riding = mode === 'car' && !menuOpen;
      if (q && !prevQ && riding && !wheelieSpeedReady) showToast('Puoi impennare solo alla velocità massima');
      prevQ = q;
      tickWheelie(car, dt, riding && q && wheelieSpeedReady);
      wheelieCar = car;
    }
    updateWheelieHud();
  }

  function updateWheelieHud() {
    if (!ui || !ui.wheelieWrap) return;
    const show = mode === 'car' && !menuOpen && supportsWheelie(car);
    ui.wheelieWrap.style.display = show ? 'block' : 'none';
    if (ui.wheelieTouch) ui.wheelieTouch.style.display = show ? '' : 'none';
    if (!show) {
      lastWheeliePct = -1;
      return;
    }
    const u = car.userData;
    const fuel = u.wheelieFuel === undefined ? 1 : u.wheelieFuel;
    const pct = Math.round(fuel * 100);
    if (pct !== lastWheeliePct) {
      ui.wheelieFill.style.width = pct + '%';
      lastWheeliePct = pct;
    }
    ui.wheelieWrap.classList.toggle('is-active', u.wheelieActive === true);
    ui.wheelieWrap.classList.toggle('is-empty', u.wheelieLocked === true);
    ui.wheelieWrap.classList.toggle('is-wait', !wheelieSpeedReady && u.wheelieActive !== true);
  }

  function setupUI() {
    const root = document.getElementById('workshop-hud');
    ui = {
      root,
      panel: root.querySelector('.ws-panel'),
      money: root.querySelector('#ws-money'),
      vehicle: root.querySelector('#ws-vehicle'),
      stats: root.querySelector('#ws-stats'),
      body: root.querySelector('#ws-body'),
      message: root.querySelector('#ws-message'),
      repair: root.querySelector('#ws-repair'),
      tabs: [...root.querySelectorAll('[data-tab]')],
      prompt: document.getElementById('workshop-prompt'),
      nitroWrap: document.getElementById('nitro-wrap'),
      nitroFill: document.getElementById('nitro-fill'),
      nitroTouch: document.getElementById('nitro-touch'),
      wheelieWrap: document.getElementById('wheelie-wrap'),
      wheelieFill: document.getElementById('wheelie-fill'),
      wheelieTouch: document.getElementById('wheelie-touch')
    };
    root.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button || !menuOpen || paused) return;
      button.blur();
      if (button.dataset.tab) {
        tab = button.dataset.tab;
        ui.body.scrollTop = 0;
        render();
      } else if (button.id === 'ws-exit') closeMenu();
      else if (button.dataset.action) handleAction(button.dataset.action, button.dataset.id);
    });
    if (ui.nitroTouch) {
      ui.nitroTouch.addEventListener('touchstart', e => {
        e.preventDefault();
        e.stopPropagation();
        startNitro('touch');
      }, {passive: false});
      const release = e => {
        e.preventDefault();
        if (nitroSource === 'touch') stopNitro();
      };
      ui.nitroTouch.addEventListener('touchend', release, {passive: false});
      ui.nitroTouch.addEventListener('touchcancel', release, {passive: false});
    }
    if (ui.wheelieTouch) {
      // su touch: tieni premuto il pulsante per impennare
      ui.wheelieTouch.addEventListener('touchstart', e => {
        e.preventDefault();
        e.stopPropagation();
        keys['q'] = true;
      }, {passive: false});
      const releaseWheelie = e => {
        e.preventDefault();
        keys['q'] = false;
      };
      ui.wheelieTouch.addEventListener('touchend', releaseWheelie, {passive: false});
      ui.wheelieTouch.addEventListener('touchcancel', releaseWheelie, {passive: false});
    }
    ui.prompt.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (running && !paused) openMenu();
    });
  }

  setupUI();

  // ---------- multiplayer: leggere e applicare le modifiche di un veicolo ----------
  const NET_KEYS = [...Object.keys(COSMETICS), ...UPGRADES.map(item => item.id)];

  function netRead(v) {
    const mods = v.userData.mods;
    return mods ? Object.fromEntries(NET_KEYS.map(key => [key, mods[key]])) : null;
  }

  function netWrite(v, data) {
    if (!data || typeof data !== 'object') return;
    const mods = getMods(v);
    for (const key of NET_KEYS) {
      const value = data[key];
      if (value === undefined || value === mods[key]) continue;
      const cosmetic = COSMETICS[key];
      if (cosmetic) {
        if (cosmetic.supported && !cosmetic.supported(v)) continue;
        cosmetic.apply(v, value);
        mods.owned.add(`${key}:${value}`);
        mods[key] = value;
      } else {
        mods[key] = value;
        if (key === 'armor') v.userData.damageChanceMult = upgradeById(key).values[value];
        if (key === 'exhaust') applyExhaustVisual(v);
        if (key === 'nitro' && value) ensureFlames(v);
      }
    }
  }

  function netNitro(v, on) {
    v.userData.nitroActive = on;
    animateFlames(v);
  }

  // ---------- civili: ogni tanto uno ha il veicolo modificato ----------
  const pickRandom = list => list[Math.floor(Math.random() * list.length)];

  // i cerchi si possono cambiare solo sui modelli che usano il materiale di serie
  function hasStockRims(v) {
    const standard = getVehicleAssets().rim;
    let found = false;
    (v.userData.wheels || []).forEach(wheel => wheel.traverse(part => {
      if (part.isMesh && part.material === standard) found = true;
    }));
    return found;
  }

  function randomCivilianMods(v, force = false) {
    if (!force && Math.random() >= CIVILIAN_MODS.chance) return false;

    let roll = Math.random() * CIVILIAN_MODS.countWeights.reduce((a, b) => a + b, 0);
    let count = 1;
    for (const weight of CIVILIAN_MODS.countWeights) {
      roll -= weight;
      if (roll < 0) break;
      count++;
    }

    // estetica: solo quello che si può montare su questo veicolo (la fiamma va col nitro)
    const cosmetics = Object.keys(COSMETICS).filter(kind => {
      const cosmetic = COSMETICS[kind];
      if (kind === 'flame') return false;
      if (kind === 'rims') return hasStockRims(v);
      return !cosmetic.supported || cosmetic.supported(v);
    });
    const upgrades = UPGRADES.filter(item =>
      !item.needs && (item.group !== 'wheelie' || supportsWheelie(v))).map(item => item.id);

    const data = {};
    const take = list => list.splice(Math.floor(Math.random() * list.length), 1)[0];
    const pool = cosmetics.concat(upgrades);
    for (let i = 0; i < count && pool.length; i++) {
      // la prima modifica è sempre estetica, così il veicolo si riconosce a colpo d'occhio
      const key = i === 0 ? take(cosmetics) : take(pool);
      if (i === 0) pool.splice(pool.indexOf(key), 1);
      const cosmetic = COSMETICS[key];
      if (cosmetic) {
        // esclude la versione di serie
        data[key] = pickRandom(cosmetic.list.filter(item => item.price > 0)).id;
      } else {
        data[key] = 1 + Math.floor(Math.random() * upgradeById(key).prices.length);
      }
    }
    // chi ha il nitro può avere anche la ricarica e le fiamme colorate
    if (data.nitro) {
      if (Math.random() < 0.4) data.nitro_refill = 1 + Math.floor(Math.random() * 2);
      if (Math.random() < 0.5) data.flame = pickRandom(NITRO_FLAMES).id;
    }

    netWrite(v, data);
    if (data.nitro) v.userData.nitroFuel = nitroInfo(v).capacity;
    return true;
  }

  function maxOutVehicle(v) {
    const data = {};
    for (const [kind, cosmetic] of Object.entries(COSMETICS)) {
      if (kind === 'rims' && !hasStockRims(v)) continue;
      if (cosmetic.supported && !cosmetic.supported(v)) continue;
      const options = cosmetic.list.filter(item => item.price > 0);
      if (options.length) data[kind] = pickRandom(options).id;
    }
    UPGRADES.forEach(item => {
      if (item.group === 'wheelie' && !supportsWheelie(v)) return;
      data[item.id] = item.prices.length;
    });

    netWrite(v, data);
    if (data.nitro) v.userData.nitroFuel = nitroInfo(v).capacity;
    return true;
  }

  return {
    randomCivilianMods, maxOutVehicle, initializeFuel, getFuelPercent, fuelCapacity,
    net: {read: netRead, write: netWrite, repair, nitro: netNitro},
    build, update, updateCamera, constrainCamera, handleKey, onKeyDown, getPerformance,
    getFovBoost: () => nitroFovBoost,
    openMenu, closeMenu, isOpen: () => menuOpen
  };
})();