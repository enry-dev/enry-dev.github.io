// SHOPS.JS — interni esplorabili dei negozi (l'officina è in workshop.js)
const ShopInteriors = (() => {
  const WALL = 0.5, DOOR = 3.2, DOOR_H = 4, CEIL = 5.2;
  const rooms = [];
  let light = null; // una sola luce, spostata nel negozio dove si trova il player

  const THEMES = {
    BAR: {floor: 'planks', tiles: ['#6b4328', '#7d5233'], wall: '#d8b48c', panel: '#4a2c1e', trim: '#b98b3e', ceiling: 0x3a2b25, lamp: 0x8a2f22, counter: 0x5a321f, top: 0x22201f},
    MARKET: {floor: 'tiles', tiles: ['#d8d4c6', '#bcb8aa'], wall: '#ece3c4', panel: '#3b7a50', trim: '#e0a526', ceiling: 0xcfccc0, lamp: 0x2f7a48, counter: 0x2f6e46, top: 0x555b5e},
    FARMACIA: {floor: 'tiles', tiles: ['#e8eeec', '#cfdedb'], wall: '#eef5f1', panel: '#4ba892', trim: '#237d6c', ceiling: 0xe4ebe8, lamp: 0xdfe8e5, counter: 0xe8ece9, top: 0x2f8f7b},
    PIZZERIA: {floor: 'tiles', tiles: ['#a85c3f', '#d9c3a0'], wall: '#e6c49a', panel: '#5d2f1f', trim: '#2f6b3a', ceiling: 0x5a3a2a, lamp: 0x2f6b3a, counter: 0x8f2f22, top: 0xd8cfc0, brick: true},
    PANETTERIA: {floor: 'planks', tiles: ['#b08a5e', '#c09a6c'], wall: '#f1dfb8', panel: '#9a6a3a', trim: '#6e4522', ceiling: 0xd9c49c, lamp: 0xc08c3d, counter: 0x9a6a3a, top: 0xe8dcc4}
  };

  const texture = (w, h, draw) => {
    const map = WorldKit.texture(WorldKit.canvas(w, h, draw));
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    return map;
  };

  function build({cx, buildingZ, width, depth, height, wallMat, store, meshes}) {
    const {mat, Batch} = WorldKit;
    const batch = new Batch();
    const colliders = [];
    const L = cx - width / 2 + WALL, R = cx + width / 2 - WALL;
    const B = buildingZ - depth / 2 + WALL, F = buildingZ + depth / 2 - WALL;
    const solid = (x, z, w, d, maxY) => {
      const box = {minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, maxY};
      buildingsAABB.push(box);
      colliders.push(box);
    };
    const label = store.label, T = THEMES[label];
    const std = (color, roughness = 0.7, metalness = 0.05, glow = 0.12) =>
      new THREE.MeshStandardMaterial({color, roughness, metalness, emissive: color, emissiveIntensity: glow});
    const wood = std(0x7a5133, 0.55), dark = std(0x2b211c, 0.6), white = std(0xeeebe2),
      chrome = std(0xc3c9ce, 0.3, 0.7), black = std(0x15171a, 0.5), red = std(0xb8322c, 0.45),
      green = std(0x2f8a4c), yellow = std(0xe0a526), blue = std(0x2b5f94), bread = std(0xc9843a, 0.85),
      crust = std(0x9c5a24, 0.9), cream = std(0xf3dfb0), leaf = std(0x3d7a3a), pot = std(0x9a6344),
      lamp = new THREE.MeshBasicMaterial({color: 0xfff2d0}),
      glass = new THREE.MeshStandardMaterial({color: 0xbfe6f2, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.4, depthWrite: false});

    // ---- guscio: muri cavi con vano porta ----
    const wall = (x, z, w, d, y = 0, h = height, collide = true) => {
      const mesh = new THREE.Mesh(WorldKit.tiledBox(w, h, d, 3, 3), wallMat);
      mesh.position.set(x, y + h / 2, z);
      addStructureMesh(mesh, meshes);
      if (collide) solid(x, z, w, d, height);
      return mesh;
    };
    const main = wall(cx, B - WALL / 2, width, WALL);
    [-1, 1].forEach(s => wall(cx + s * (width / 2 - WALL / 2), buildingZ, WALL, depth - WALL * 2));
    const side = (width - DOOR) / 2;
    [-1, 1].forEach(s => wall(cx + s * (DOOR + side) / 2, F + WALL / 2, side, WALL));
    wall(cx, F + WALL / 2, DOOR, WALL, DOOR_H, height - DOOR_H, false);

    const iw = R - L, id = F - B, mz = (F + B) / 2;

    // ---- superfici con texture ----
    const surface = (map, w, h, x, y, z, rx, ry, glow = 0.2) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow, roughness: 0.75}));
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      scene.add(mesh);
      meshes.push(mesh);
    };
    const floorMap = texture(256, 256, ctx => {
      const planks = T.floor === 'planks';
      for (let i = 0; i < 8; i++) for (let j = 0; j < (planks ? 2 : 8); j++) {
        ctx.fillStyle = T.tiles[planks ? (i * 3 + j) % 2 : (i + j) % 2];
        const w = planks ? 128 : 32, x = j * w + (planks ? (i % 3) * 40 - 40 : 0);
        [x, x + 256].forEach(px => {
          ctx.fillRect(px, i * 32, w, 32);
          ctx.strokeStyle = 'rgba(0,0,0,0.3)';
          ctx.strokeRect(px, i * 32, w, 32);
        });
      }
    });
    floorMap.repeat.set(iw / 6, id / 6);
    surface(floorMap, iw, id + WALL, cx, 0.09, mz + WALL / 2, -Math.PI / 2, 0, 0.12);

    // parete: intonaco, boiserie in basso e cornice in alto
    const wallTex = repeat => {
      const map = texture(256, 256, ctx => {
        ctx.fillStyle = T.wall; ctx.fillRect(0, 0, 256, 256);
        if (T.brick) for (let y = 0; y < 180; y += 16) for (let x = -32; x < 256; x += 48) {
          ctx.fillStyle = (x + y) % 3 ? '#9e4a35' : '#b05a3f';
          ctx.fillRect(x + (y / 16 % 2) * 24, y, 45, 13);
        }
        ctx.fillStyle = T.panel; ctx.fillRect(0, 180, 256, 76);
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 188, 4, 60);
        ctx.fillStyle = T.trim;
        ctx.fillRect(0, 174, 256, 9); ctx.fillRect(0, 0, 256, 12); ctx.fillRect(0, 246, 256, 10);
      });
      map.repeat.set(repeat, 1);
      return map;
    };
    surface(wallTex(iw / 5), iw, CEIL, cx, CEIL / 2, B + 0.02, 0, 0);
    surface(wallTex(id / 5), id, CEIL, L + 0.02, CEIL / 2, mz, 0, Math.PI / 2);
    surface(wallTex(id / 5), id, CEIL, R - 0.02, CEIL / 2, mz, 0, -Math.PI / 2);
    const seg = side - WALL;
    [-1, 1].forEach(s => {
      surface(wallTex(seg / 5), seg, CEIL, cx + s * (DOOR / 2 + seg / 2), CEIL / 2, F - 0.02, 0, Math.PI);
      batch.box(0.16, DOOR_H, WALL + 0.2, dark, cx + s * (DOOR / 2 + 0.05), DOOR_H / 2, F + WALL / 2);
    });
    batch.box(DOOR, CEIL - DOOR_H, 0.1, dark, cx, (CEIL + DOOR_H) / 2, F - 0.05);

    // soffitto con travi e lampade a sospensione
    batch.box(iw, 0.12, id, std(T.ceiling, 0.9), cx, CEIL + 0.06, mz);
    [-0.3, 0, 0.3].forEach(o => batch.box(iw, 0.2, 0.28, dark, cx, CEIL - 0.1, mz + o * id));
    [-0.27, 0.27].forEach(ox => [-0.15, 0.2].forEach(oz => {
      const x = cx + ox * iw, z = mz + oz * id;
      batch.cylinder(0.02, 0.02, 1, black, x, CEIL - 0.5, z, 6);
      batch.cylinder(0.15, 0.65, 0.4, std(T.lamp, 0.4, 0.3), x, CEIL - 1.1, z, 16);
      batch.cylinder(0.45, 0.45, 0.05, lamp, x, CEIL - 1.3, z, 16);
    }));

    // ---- arredi ----
    const box = (w, h, d, material, x, y, z) => batch.box(w, h, d, material, x, y, z);
    const cyl = (r, h, material, x, y, z, seg = 10) => batch.cylinder(r, r, h, material, x, y, z, seg);
    const ball = (r, material, x, y, z, sx = 1, sy = 1, sz = 1) => {
      const g = new THREE.SphereGeometry(r, 9, 7);
      g.scale(sx, sy, sz);
      batch.add(g, material, x, y, z, 0, 0);
    };
    const poster = (title, lines, bg, w, h, x, y, z, ry = 0) => surface(texture(512, 384, ctx => {
      ctx.fillStyle = bg; ctx.fillRect(0, 0, 512, 384);
      ctx.strokeStyle = '#f2d47b'; ctx.lineWidth = 12; ctx.strokeRect(12, 12, 488, 360);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
      ctx.font = '900 66px Arial'; ctx.fillText(title, 256, 92, 450);
      ctx.font = '36px Arial';
      lines.forEach((t, i) => ctx.fillText(t, 256, 165 + i * 56, 440));
    }), w, h, x, y, z, 0, ry, 0.35);
    const plant = (x, z) => {
      batch.cylinder(0.4, 0.28, 0.7, pot, x, 0.35, z, 12);
      [[0, 1.3, 0], [0.22, 1.05, 0.12], [-0.2, 1.1, -0.1], [0, 1.65, 0]].forEach(([a, y, c]) => ball(0.33, leaf, x + a, y, z + c, 1, 1.3, 1));
      solid(x, z, 0.8, 0.8, 1.8);
    };
    const bottle = (x, y, z, material) => {
      cyl(0.11, 0.42, material, x, y + 0.21, z, 8);
      cyl(0.04, 0.2, material, x, y + 0.52, z, 6);
      cyl(0.05, 0.05, yellow, x, y + 0.64, z, 6);
    };
    const pack = (x, y, z, material, i) => {
      if (i % 3) { box(0.34, 0.5, 0.3, material, x, y + 0.25, z); box(0.35, 0.14, 0.31, white, x, y + 0.27, z); }
      else { cyl(0.16, 0.4, material, x, y + 0.2, z); cyl(0.17, 0.05, chrome, x, y + 0.42, z); }
    };
    const loaf = (x, y, z, i = 0) => {
      ball(0.22, i % 2 ? bread : crust, x, y + 0.13, z, 1.3, 0.75, 1);
      [-0.1, 0.1].forEach(o => box(0.04, 0.04, 0.26, cream, x + o, y + 0.29, z));
    };
    // scaffalatura: fianchi, ripiani, listelli prezzo e prodotti
    const shelves = (x, z, len, item) => {
      box(len, 2.9, 0.08, wood, x, 1.45, z - 0.35);
      [-1, 1].forEach(s => box(0.12, 3, 0.8, dark, x + s * len / 2, 1.5, z));
      [0.25, 1.15, 2.05, 2.95].forEach((y, row) => {
        box(len, 0.1, 0.8, wood, x, y, z);
        box(len, 0.12, 0.04, yellow, x, y, z + 0.42);
        if (row < 3) for (let i = 0, n = Math.floor(len / 0.5); i < n; i++)
          item(x - len / 2 + 0.3 + i * (len - 0.6) / (n - 1), y + 0.05, z + 0.05, i + row);
      });
      solid(x, z, len + 0.1, 0.85, 3);
    };
    const table = (x, z, cloth, dish) => {
      cyl(0.95, 0.08, cloth, x, 1.02, z, 20);
      cyl(0.1, 1, chrome, x, 0.5, z);
      cyl(0.5, 0.08, black, x, 0.13, z, 16);
      solid(x, z, 1.6, 1.6, 1.1);
      [-1, 1].forEach(s => {
        const cxs = x + s * 1.35;
        box(0.75, 0.12, 0.75, wood, cxs, 0.62, z);
        [-0.3, 0.3].forEach(a => [-0.3, 0.3].forEach(b => box(0.08, 0.6, 0.08, dark, cxs + a, 0.3, z + b)));
        [-0.3, 0.3].forEach(b => box(0.08, 0.9, 0.08, dark, cxs + s * 0.33, 1.1, z + b));
        box(0.08, 0.35, 0.75, wood, cxs + s * 0.33, 1.4, z);
        dish(x + s * 0.45, 1.07, z);
      });
    };

    // bancone a destra sul fondo (senza nessuno dietro)
    const bx = R - 4.6, bz = B + 2.9, front = std(T.counter, 0.55);
    box(7, 1.1, 0.9, front, bx, 0.6, bz);
    for (let i = -3; i <= 3; i++) box(0.12, 0.85, 0.06, dark, bx + i, 0.62, bz + 0.48);
    box(7.3, 0.14, 1.2, std(T.top, 0.25, 0.2), bx, 1.22, bz);
    box(7, 0.14, 0.95, black, bx, 0.12, bz);
    solid(bx, bz, 7.3, 1.2, 1.3);
    // cassa
    box(0.7, 0.3, 0.55, black, bx + 2.8, 1.44, bz);
    box(0.55, 0.4, 0.08, blue, bx + 2.8, 1.85, bz - 0.15);

    // insegna, piante e zerbino comuni
    surface(createSignTexture(label, store.sign, '#f2d47b'), 6.4, 1.6, bx, 4.3, B + 0.05, 0, 0, 0.4);
    [L + 0.8, R - 0.8].forEach(x => plant(x, F - 0.8));
    box(2.8, 0.03, 1.4, dark, cx, 0.11, F - 0.9);

    if (label === 'BAR') {
      box(7.2, 1.1, 0.7, dark, bx, 0.55, B + 0.45);
      solid(bx, B + 0.45, 7.2, 0.7, 1.1);
      box(6.8, 2, 0.06, chrome, bx, 2.25, B + 0.1);
      [1.15, 1.95, 2.75].forEach((y, r) => {
        box(6.8, 0.07, 0.45, glass, bx, y, B + 0.35);
        for (let i = 0; i < 16; i++) bottle(bx - 3.15 + i * 0.42, y + 0.03, B + 0.35, [green, red, yellow, blue, white][(i + r) % 5]);
      });
      // macchina del caffè, spine e bicchieri
      box(1.3, 0.7, 0.7, red, bx - 2.4, 1.65, bz);
      box(1.4, 0.1, 0.75, chrome, bx - 2.4, 2.05, bz);
      [-0.3, 0.3].forEach(o => cyl(0.09, 0.2, chrome, bx - 2.4 + o, 1.45, bz + 0.45));
      [-0.3, 0, 0.3].forEach(o => { cyl(0.06, 0.55, chrome, bx + o, 1.55, bz); cyl(0.09, 0.2, black, bx + o, 1.9, bz); });
      [1, 1.35, 1.7].forEach(o => cyl(0.09, 0.24, glass, bx + o, 1.42, bz + 0.2));
      box(7, 0.07, 0.07, yellow, bx, 0.25, bz + 0.75);
      [-2.7, -1.35, 0, 1.35, 2.7].forEach(o => {
        cyl(0.36, 0.14, red, bx + o, 0.95, bz + 1.35, 16);
        cyl(0.07, 0.85, chrome, bx + o, 0.46, bz + 1.35);
        cyl(0.3, 0.06, chrome, bx + o, 0.13, bz + 1.35, 16);
        solid(bx + o, bz + 1.35, 0.6, 0.6, 1);
      });
      // biliardo
      const px = L + 4.6, pz = B + 4;
      box(4.4, 0.4, 2.4, wood, px, 0.95, pz);
      box(3.9, 0.04, 1.9, green, px, 1.17, pz);
      [-1.9, 1.9].forEach(a => [-0.9, 0.9].forEach(b => box(0.3, 0.8, 0.3, dark, px + a, 0.4, pz + b)));
      for (let i = 0; i < 7; i++) ball(0.09, [red, yellow, blue, black, white][i % 5], px - 1.2 + (i % 4) * 0.6, 1.28, pz - 0.4 + (i % 3) * 0.35);
      solid(px, pz, 4.4, 2.4, 1.2);
      [[L + 3, F - 3.2], [R - 3.8, F - 3.2], [R - 3.8, mz + 0.6]].forEach(([x, z]) =>
        table(x, z, dark, (a, y, c) => cyl(0.1, 0.25, glass, a, y + 0.12, c)));
      poster('APERITIVO', ['Spritz  5 €', 'Caffè  1,20 €', 'Birra  4 €'], '#5a1f1a', 3, 2.25, L + 0.05, 3, mz, Math.PI / 2);
    } else if (label === 'MARKET') {
      const goods = (x, y, z, i) => pack(x, y, z, [red, yellow, blue, green][i % 4], i);
      [mz - 0.8, mz + 2.8].forEach(z => shelves(L + 6, z, 6, goods));
      shelves(bx, B + 0.55, 7, goods);
      // banco frigo lungo la parete sinistra
      for (let i = 0; i < 5; i++) {
        const z = B + 1.3 + i * 1.9;
        box(0.9, 3.4, 1.8, white, L + 0.5, 1.7, z);
        [0.5, 1.4, 2.3].forEach(y => {
          box(0.1, 0.05, 1.65, chrome, L + 1.03, y, z);
          for (let k = -2; k <= 2; k++) bottle(L + 1.03, y + 0.03, z + k * 0.32, [blue, green, white, red][(i + k + 4) % 4]);
        });
        box(0.05, 3, 1.65, glass, L + 1.2, 1.75, z);
        box(0.06, 0.8, 0.08, chrome, L + 1.26, 1.8, z + 0.65);
      }
      solid(L + 0.65, B + 5.1, 1.3, 9.5, 3.4);
      // cassette di frutta
      [red, yellow, green].forEach((fruit, i) => {
        const x = R - 1.2, z = mz - 0.5 + i * 2;
        box(1.6, 0.8, 1.6, dark, x, 0.4, z);
        box(1.7, 0.25, 1.7, wood, x, 0.92, z);
        for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) ball(0.16, fruit, x - 0.62 + a * 0.31, 1.13, z - 0.62 + b * 0.31);
        solid(x, z, 1.7, 1.7, 1.2);
      });
      poster('OFFERTE', ['Frutta fresca', '3x2 sulla pasta', 'Acqua  0,30 €'], '#1f5c38', 3, 2.25, R - 0.05, 3.2, mz + 1.5, -Math.PI / 2);
    } else if (label === 'FARMACIA') {
      const meds = (x, y, z, i) => {
        box(0.34, 0.38, 0.28, white, x, y + 0.19, z);
        box(0.35, 0.09, 0.29, [green, blue, red][i % 3], x, y + 0.26, z);
      };
      shelves(bx, B + 0.55, 7, meds);
      [mz - 0.5, mz + 3].forEach(z => shelves(L + 4.6, z, 4.6, meds));
      // cassettiera
      for (let a = 0; a < 7; a++) for (let b = 0; b < 4; b++) {
        box(0.95, 0.55, 0.6, white, L + 1.2 + a, 0.35 + b * 0.6, B + 0.35);
        box(0.3, 0.06, 0.05, chrome, L + 1.2 + a, 0.42 + b * 0.6, B + 0.68);
      }
      solid(L + 4.2, B + 0.35, 7, 0.65, 2.4);
      const neon = new THREE.MeshBasicMaterial({color: 0x39e08a});
      box(0.5, 1.5, 0.12, neon, L + 4.2, 3.7, B + 0.12);
      box(1.5, 0.5, 0.14, neon, L + 4.2, 3.7, B + 0.12);
      // sedie d'attesa e bilancia
      [0, 1, 2, 3].forEach(i => {
        const z = mz - 0.5 + i;
        box(0.8, 0.12, 0.85, blue, R - 0.75, 0.6, z);
        box(0.12, 0.8, 0.85, blue, R - 0.35, 1.1, z);
        box(0.08, 0.6, 0.08, chrome, R - 0.75, 0.3, z);
      });
      solid(R - 0.65, mz + 1, 1.1, 4, 1.4);
      box(0.9, 0.15, 0.9, chrome, R - 1, 0.17, B + 5.5);
      cyl(0.07, 1.7, chrome, R - 0.7, 1, B + 5.5);
      box(0.5, 0.35, 0.4, white, R - 0.75, 1.95, B + 5.5);
      poster('SALUTE', ['Misura la pressione', 'Prenotazioni', 'Turno notturno'], '#1d6b62', 3, 2.25, R - 0.05, 3.2, mz + 1, -Math.PI / 2);
    } else if (label === 'PIZZERIA') {
      // forno a legna a cupola
      const ox = L + 3.2, oz = B + 2, brick = std(0xa84f37, 0.95);
      box(4.2, 1.3, 3.2, std(0x8a8279, 0.95), ox, 0.65, oz);
      ball(1.9, brick, ox, 1.3, oz - 0.1, 1.05, 0.95, 0.8);
      box(1.7, 1, 0.3, black, ox, 1.8, oz + 1.4);
      batch.add(new THREE.TorusGeometry(0.85, 0.17, 8, 18, Math.PI), cream, ox, 1.9, oz + 1.55, 0, 0);
      const fire = new THREE.MeshBasicMaterial({color: 0xff8a1f});
      [-0.4, 0, 0.35].forEach((o, i) => ball(0.2, fire, ox + o, 1.6, oz + 1.45, 1, 1.3 + i * 0.3, 0.6));
      cyl(0.4, CEIL - 2.8, black, ox, (CEIL + 2.8) / 2, oz - 0.2, 14);
      solid(ox, oz, 4.2, 3.2, 3);
      for (let i = 0; i < 9; i++) batch.cylinder(0.17, 0.17, 1.2, wood, L + 5.9 + (i % 3) * 0.36, 0.2 + Math.floor(i / 3) * 0.32, B + 0.8, 8, Math.PI / 2);
      solid(L + 6.3, B + 0.8, 1.2, 1.2, 1);
      const pizza = (x, y, z) => {
        cyl(0.38, 0.03, white, x, y, z, 18);
        cyl(0.33, 0.04, bread, x, y + 0.03, z, 18);
        cyl(0.27, 0.03, red, x, y + 0.055, z, 18);
        [[-0.1, 0], [0.11, 0.1], [0.05, -0.13]].forEach(([a, b]) => cyl(0.06, 0.02, white, x + a, y + 0.075, z + b));
      };
      [-2, -0.9, 0.2].forEach(o => pizza(bx + o, 1.32, bz));
      for (let i = 0; i < 7; i++) box(0.85, 0.12, 0.85, i % 2 ? white : cream, bx + 1.5, 1.36 + i * 0.13, bz);
      shelves(bx, B + 0.55, 7, (x, y, z, i) => bottle(x, y, z, i % 3 ? green : red));
      [[L + 3.4, F - 3.2], [L + 3.4, mz + 0.8], [R - 3.8, F - 3.2], [R - 3.8, mz + 0.8]].forEach(([x, z]) => {
        table(x, z, red, pizza);
        cyl(0.06, 0.3, green, x, 1.22, z);
        ball(0.06, fire, x, 1.45, z, 1, 1.5, 1);
      });
      poster('MENÙ', ['Margherita  6 €', 'Diavola  8 €', 'Capricciosa  9 €'], '#234d2c', 3, 2.25, L + 0.05, 3.3, mz + 1, Math.PI / 2);
    } else {
      shelves(bx, B + 0.55, 7, (x, y, z, i) => loaf(x, y, z, i));
      // vetrina dolci sul bancone
      box(3.6, 0.8, 0.95, glass, bx - 1.2, 1.7, bz);
      for (let i = 0; i < 5; i++) {
        const x = bx - 2.6 + i * 0.7;
        cyl(0.28, 0.2, [cream, crust, red][i % 3], x, 1.4, bz, 16);
        cyl(0.29, 0.05, white, x, 1.52, bz, 16);
        ball(0.07, red, x, 1.6, bz);
      }
      // forno a ripiani
      box(3, 3.4, 1.4, chrome, L + 2.2, 1.7, B + 0.8);
      [0.8, 1.8, 2.8].forEach(y => {
        box(2.4, 0.75, 0.06, black, L + 2.2, y, B + 1.52);
        box(2, 0.05, 0.08, yellow, L + 2.2, y - 0.2, B + 1.55);
        [-0.6, 0, 0.6].forEach(o => loaf(L + 2.2 + o, y - 0.18, B + 1.6));
      });
      solid(L + 2.2, B + 0.8, 3, 1.4, 3.4);
      // espositori con cestini e baguette
      [mz - 0.3, mz + 3].forEach(z => {
        box(4.4, 0.85, 1.7, wood, L + 4.6, 0.43, z);
        [-1.4, 0, 1.4].forEach((o, k) => {
          box(1.25, 0.25, 1.45, pot, L + 4.6 + o, 0.98, z);
          for (let i = 0; i < 6; i++) {
            const x = L + 4.6 + o - 0.3 + (i % 2) * 0.6, za = z - 0.45 + Math.floor(i / 2) * 0.45;
            if (k === 1) batch.cylinder(0.11, 0.11, 0.6, bread, x, 1.2, za, 8, 0, Math.PI / 2);
            else loaf(x, 1.08, za, i + k);
          }
        });
        solid(L + 4.6, z, 4.4, 1.7, 1.4);
      });
      // sacchi di farina
      [[0, 0], [0, 1.1], [0, 2.2]].forEach(([a, b]) => {
        ball(0.55, cream, R - 0.8 - a, 0.6, mz + b, 1, 1.15, 0.95);
        cyl(0.2, 0.25, cream, R - 0.8 - a, 1.3, mz + b);
      });
      solid(R - 0.8, mz + 1.1, 1.2, 3.4, 1.4);
      poster('PANE FRESCO', ['Pane di Altamura', 'Focaccia barese', 'Sfornato ogni ora'], '#7a4a1e', 3, 2.25, L + 0.05, 3.2, mz + 1, Math.PI / 2);
    }

    meshes.push(...batch.flush({x: cx, z: buildingZ}));
    if (!light) {
      light = new THREE.PointLight(0xffe2b8, 0, 26, 1.6);
      scene.add(light);
    }
    const room = {L, R, B, F, colliders};
    rooms.push(room);
    return {main, colliders};
  }

  // la telecamera resta dentro la stanza in cui si trova il player
  function constrainCamera(position) {
    const t = (mode === 'car' ? car : player).position;
    const r = rooms.find(r => !r.destroyed && t.x > r.L && t.x < r.R && t.z > r.B && t.z < r.F);
    if (light) light.intensity = r ? 0.55 : 0;
    if (!r) return;
    light.position.set((r.L + r.R) / 2, CEIL - 1.6, (r.B + r.F) / 2);
    position.x = Math.max(r.L + 0.4, Math.min(r.R - 0.4, position.x));
    position.z = Math.max(r.B + 0.4, Math.min(r.F - 0.3, position.z));
    position.y = Math.max(0.5, Math.min(CEIL - 0.5, position.y));
  }

  const destroy = colliders => {
    rooms.forEach(r => { if (r.colliders === colliders) r.destroyed = true; });
    colliders.forEach(box => {
      const i = buildingsAABB.indexOf(box);
      if (i >= 0) buildingsAABB.splice(i, 1);
    });
  };

  return {build, constrainCamera, destroy};
})();