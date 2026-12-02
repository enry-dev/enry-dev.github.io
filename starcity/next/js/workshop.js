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
    {id: 'oro', name: 'Oro', color: 0xd4a017, price: 500}
  ];

  // "values" = moltiplicatore per livello (indice 0 = di serie)
  const UPGRADES = [
    {id: 'engine', name: 'Motore potenziato', info: 'Velocità massima e spinta',
      prices: [400, 900, 1800], values: [1, 1.15, 1.3, 1.5]},
    {id: 'turbo', name: 'Turbo', info: 'Accelerazione',
      prices: [350, 750], values: [1, 1.25, 1.5]},
    {id: 'brakes', name: 'Freni sportivi', info: 'Frenata più corta',
      prices: [250, 500], values: [1, 1.35, 1.7]},
    {id: 'tires', name: 'Gomme da gara', info: 'Sterzo e tenuta di strada',
      prices: [300, 650], values: [1, 1.12, 1.24]},
    {id: 'armor', name: 'Telaio rinforzato', info: 'Meno danni negli urti',
      prices: [500, 1100], values: [1, 0.6, 0.3]}
  ];

  const RIMS = [
    {id: 'serie', name: 'Di serie', color: 0xc3c7cf, price: 0},
    {id: 'neri', name: 'Neri', color: 0x15171b, price: 150},
    {id: 'rossi', name: 'Rossi', color: 0xd91f2f, price: 180},
    {id: 'azzurri', name: 'Azzurri', color: 0x1fd6ff, price: 180},
    {id: 'dorati', name: 'Dorati', color: 0xe0ac1c, price: 350}
  ];

  const NEONS = [
    {id: 'nessuno', name: 'Spento', color: null, price: 0},
    {id: 'ciano', name: 'Ciano', color: 0x2fe6ff, price: 300},
    {id: 'rosa', name: 'Rosa', color: 0xff2f92, price: 300},
    {id: 'verde', name: 'Verde', color: 0x4dff6a, price: 300},
    {id: 'viola', name: 'Viola', color: 0x9b4dff, price: 300}
  ];

  const SPOILER_PRICE = 250;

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
    panel(posterTexture('VERNICE', '12 COLORI', '#1d5b6e', '#7dffd4'), 3, 2, cx + 7.4, 4.4, innerBack + 0.06, 0);
    panel(posterTexture('GOMME', 'DA GARA', '#2c2f33', '#f2c230'), 2.7, 1.8, innerLeft + 0.06, 4.2, bayZ + 5.4, Math.PI / 2);
    panel(posterTexture('STAR CITY', 'MOTORS CLUB', '#3b2358', '#ff6fb0'), 3, 2, innerRight - 0.06, 5.7, bayZ - 4.5, -Math.PI / 2);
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
    worldVehicles.forEach(v => {
      if (v.userData.neonMesh) v.userData.neonMesh.visible = !v.userData.isWrecked;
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
        engine: 0, turbo: 0, brakes: 0, tires: 0, armor: 0,
        paint: 'originale', rims: 'serie', neon: 'nessuno', spoiler: false,
        owned: new Set(['paint:originale', 'rims:serie', 'neon:nessuno']),
        originalColors: (u.bodyMats || []).map(material => material.userData.baseColor.clone())
      };
    }
    return u.mods;
  }

  // moltiplicatori usati da updateCar
  function getPerformance(v) {
    const mods = v && v.userData && v.userData.mods;
    const value = id => UPGRADES.find(item => item.id === id).values[mods ? mods[id] : 0];
    const engine = value('engine'), tires = value('tires');
    return {
      speed: engine,
      accel: engine * value('turbo'),
      brake: value('brakes'),
      turn: tires,
      grip: tires * tires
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

  function applyRims(v, id) {
    const rim = RIMS.find(item => item.id === id);
    const standard = getVehicleAssets().rim;
    let material = standard;
    if (id !== 'serie') {
      if (!rimMaterials.has(id)) {
        rimMaterials.set(id, new THREE.MeshStandardMaterial({
          color: rim.color, metalness: 0.7, roughness: 0.3, emissive: rim.color, emissiveIntensity: 0.12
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

  // l'alettone si monta solo sulle auto che non ne hanno già uno
  function supportsSpoiler(v) {
    return ['sedan', 'hatch', 'suv'].includes(v.userData.vehicleType);
  }

  function setSpoiler(v, enabled) {
    const u = v.userData;
    getMods(v).spoiler = enabled;
    if (!u.spoiler) {
      if (!enabled) return;
      const type = u.vehicleType;
      const spec = VEHICLE_TYPES[type];
      const group = new THREE.Group();
      const onRoof = type !== 'sedan';
      const y = onRoof ? u.cabinRoofY + 0.2 : spec.lowY + spec.bh + 0.34;
      const z = onRoof ? spec.cabin[3][0] - 0.05 : -spec.bl / 2 + 0.32;
      const postHeight = onRoof ? 0.2 : 0.34;
      vb(group, u.bodyMats[0], spec.bw * 0.86, 0.07, 0.44, 0, y, z);
      [-0.55, 0.55].forEach(x => vb(group, getVehicleAssets().black, 0.07, postHeight, 0.12, x, y - postHeight / 2, z));
      [-1, 1].forEach(side => vb(group, getVehicleAssets().black, 0.05, 0.2, 0.48, side * spec.bw * 0.43, y + 0.02, z));
      u.chassis.add(group);
      u.spoiler = group;
    }
    u.spoiler.visible = enabled;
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

  function handleAction(action, id) {
    const mods = getMods(vehicle);
    message = '';
    if (action === 'paint') {
      equip('paint', PAINTS.find(p => p.id === id) || {id: 'originale', name: 'Colore originale', price: 0}, applyPaint);
    } else if (action === 'rims') {
      equip('rims', RIMS.find(r => r.id === id), applyRims);
    } else if (action === 'neon') {
      equip('neon', NEONS.find(n => n.id === id), applyNeon);
    } else if (action === 'upgrade') {
      const item = UPGRADES.find(entry => entry.id === id);
      const level = mods[id];
      if (level >= item.prices.length || !pay(item.prices[level])) return render();
      mods[id] = level + 1;
      if (id === 'armor') vehicle.userData.damageChanceMult = item.values[mods[id]];
      message = `${item.name}: livello ${mods[id]} installato`;
    } else if (action === 'spoiler' && supportsSpoiler(vehicle)) {
      const owned = mods.owned.has('spoiler');
      if (!owned && !pay(SPOILER_PRICE)) return render();
      mods.owned.add('spoiler');
      setSpoiler(vehicle, !mods.spoiler);
      message = mods.spoiler ? 'Alettone montato' : 'Alettone smontato';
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
    const dot = item.color === null || item.color === undefined ? 'ws-dot ws-dot-empty' : 'ws-dot';
    const style = item.color === null || item.color === undefined ? '' : `style="background:${hex(item.color)}"`;
    return `<button type="button" class="${classes}" data-action="${action}" data-id="${item.id}">
      <span class="${dot}" ${style}></span><span class="ws-name">${item.name}</span><span class="ws-price">${status}</span></button>`;
  }

  function row(name, info, label, action, id, disabled, locked) {
    return `<div class="ws-row"><div><div class="ws-row-name">${name}</div><div class="ws-row-info">${info}</div></div>
      <button type="button" class="ws-buy${locked ? ' is-locked' : ''}" data-action="${action}" data-id="${id}"${disabled ? ' disabled' : ''}>${label}</button></div>`;
  }

  function renderBody() {
    const mods = getMods(vehicle);
    if (tab === 'paint') {
      const original = {id: 'originale', name: 'Originale', price: 0, color: mods.originalColors[0] && mods.originalColors[0].getHex()};
      return `<div class="ws-grid">${[original, ...PAINTS].map(item => swatch('paint', item, mods.paint)).join('')}</div>`;
    }
    if (tab === 'performance') {
      return UPGRADES.map(item => {
        const level = mods[item.id];
        const max = item.prices.length;
        const dots = '■'.repeat(level) + '□'.repeat(max - level);
        const done = level >= max;
        return row(`${item.name} <span class="ws-level">${dots}</span>`, item.info,
          done ? 'MAX' : money(item.prices[level]), 'upgrade', item.id, done, !done && state.money < item.prices[level]);
      }).join('');
    }
    let html = `<h3>Cerchi</h3><div class="ws-grid">${RIMS.map(item => swatch('rims', item, mods.rims)).join('')}</div>`;
    html += `<h3>Neon sottoscocca</h3><div class="ws-grid">${NEONS.map(item => swatch('neon', item, mods.neon)).join('')}</div>`;
    if (supportsSpoiler(vehicle)) {
      const owned = mods.owned.has('spoiler');
      const label = mods.spoiler ? 'SMONTA' : owned ? 'MONTA' : money(SPOILER_PRICE);
      html += `<h3>Carrozzeria</h3>${row('Alettone', 'In tinta con il veicolo', label, 'spoiler', '', false, !owned && state.money < SPOILER_PRICE)}`;
    }
    return html;
  }

  function render() {
    if (!menuOpen) return;
    const scroll = ui.body.scrollTop;
    ui.money.textContent = money(state.money);
    ui.vehicle.textContent = vehicleName(vehicle);
    const base = getVehicleDisplayMaxKmh(vehicle);
    const perf = getPerformance(vehicle);
    ui.stats.innerHTML = `<span>VEL. MAX <strong>${Math.round(base * vehicleSpeedMult(vehicle))} KM/H</strong></span>
      <span>ACCEL. <strong>${Math.round(perf.accel * 100)}%</strong></span>
      <span>INTEGRITÀ <strong>${Math.round(vehicleSpeedMult(vehicle) * 100)}%</strong></span>`;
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
    document.getElementById('speed-val').textContent = '0';
    document.getElementById('speed-gauge-fill').style.width = '0%';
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
    showToast('Serranda in apertura: buon viaggio!');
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
      prompt: document.getElementById('workshop-prompt')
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
    ui.prompt.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (running && !paused) openMenu();
    });
  }

  setupUI();

  return {
    build, update, updateCamera, constrainCamera, handleKey, getPerformance,
    openMenu, closeMenu, isOpen: () => menuOpen
  };
})();