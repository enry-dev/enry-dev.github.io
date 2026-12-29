// =====================================================================
// MODELLI DELLA POLIZIA — volante, agenti (anche reparto speciale), elicottero
// ---------------------------------------------------------------------
// I pezzi fissi vengono fusi in poche geometrie colorate per vertice e
// creati una volta sola: più dettaglio senza pesare sulle prestazioni.
// =====================================================================
const PoliceModels = (() => {
  const COLORS = {
    blue: 0x1250a8, navy: 0x14233f, white: 0xf1f4f8, black: 0x0c0e12, dark: 0x1d222b,
    grey: 0x59616d, steel: 0xaab2bd, gold: 0xe3b53c, red: 0xc92a2a, yellow: 0xf2c230
  };

  const cache = new Map();
  const shared = (key, factory) => {
    if (!cache.has(key)) cache.set(key, factory());
    return cache.get(key);
  };

  // --- piccoli aiuti per le geometrie ----------------------------------
  const box = (w, h, d, x, y, z, rx, ry, rz) => ActorKit.box(w, h, d, x, y, z, rx, ry, rz);
  const cyl = (top, bottom, h, x, y, z, rx, ry, rz, segments = 12) =>
    ActorKit.place(new THREE.CylinderGeometry(top, bottom, h, segments), x, y, z, rx, ry, rz);
  const ball = (r, x, y, z) => ActorKit.place(new THREE.SphereGeometry(r, 12, 9), x, y, z);

  // tubo cilindrico tra due punti dello stesso piano (usato per barre e pattini)
  const rodZ = (radius, length, x, y, z) => cyl(radius, radius, length, x, y, z, Math.PI / 2);
  const rodX = (radius, length, x, y, z) => cyl(radius, radius, length, x, y, z, 0, 0, Math.PI / 2);

  const paintedMesh = (parent, key, pieces, material, castShadow = true) => {
    const mesh = new THREE.Mesh(shared(key, () => ActorKit.painted(pieces())), material);
    mesh.castShadow = castShadow;
    parent.add(mesh);
    return mesh;
  };

  // scritta su pannello trasparente
  function lettering(text, color, width, height) {
    const material = shared(`text|${text}|${color}`, () => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = color;
      ctx.font = 'bold 100px Arial, Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 68, 490);
      return new THREE.MeshStandardMaterial({
        map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false,
        roughness: 0.5, metalness: 0.1
      });
    });
    return new THREE.Mesh(shared(`plane|${width}|${height}`,
      () => new THREE.PlaneGeometry(width, height)), material);
  }

  function addLettering(parent, text, color, width, height, x, y, z, rx = 0, ry = 0) {
    const mesh = lettering(text, color, width, height);
    mesh.position.set(x, y, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.x = rx;
    mesh.rotation.y = ry;
    parent.add(mesh);
    return mesh;
  }

  // =====================================================================
  // VOLANTE
  // =====================================================================
  function sideProfile() {
    const points = [[-2.24, 0.5], [-2.12, 0.34]];
    const arch = centre => {
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI - (i / 10) * Math.PI;
        points.push([centre + Math.cos(a) * 0.52, 0.42 + Math.sin(a) * 0.52]);
      }
    };
    arch(-1.4);
    points.push([-0.88, 0.3], [0.88, 0.3]);
    arch(1.4);
    points.push([2.1, 0.34], [2.27, 0.48], [2.27, 0.76], [2.12, 0.9], [1.1, 1.06],
      [-1.5, 1.08], [-2.15, 1.03], [-2.26, 0.86]);
    return points;
  }

  function carBodyPieces() {
    const C = COLORS;
    const pieces = [
      [makeCabinGeometry(sideProfile(), 2.12), C.blue],
      // passaruota interni (evitano di vedere attraverso l'auto)
      [box(1.62, 0.5, 3.7, 0, 0.6, 0), C.black],
      // cofano e baule bianchi
      [box(1.2, 0.03, 0.98, 0, 0.995, 1.6, 0.156), C.white],
      [box(1.5, 0.03, 0.55, 0, 1.075, -1.82, -0.075), C.white],
      // paraurti
      [box(2.18, 0.22, 0.2, 0, 0.45, 2.22), C.dark],
      [box(2.18, 0.24, 0.2, 0, 0.5, -2.21), C.dark],
      // griglia con listelli
      [box(0.95, 0.2, 0.05, 0, 0.69, 2.27), C.black],
      [box(0.9, 0.022, 0.03, 0, 0.73, 2.3), C.steel],
      [box(0.9, 0.022, 0.03, 0, 0.66, 2.3), C.steel],
      // paraurti rinforzato anteriore
      [rodX(0.045, 1.5, 0, 0.72, 2.42), C.black],
      [rodX(0.045, 1.5, 0, 0.45, 2.42), C.black],
      [box(0.1, 0.5, 0.1, -0.55, 0.57, 2.4), C.black],
      [box(0.1, 0.5, 0.1, 0.55, 0.57, 2.4), C.black],
      // targhe e scarichi
      [box(0.55, 0.13, 0.02, 0, 0.45, 2.325), C.white],
      [box(0.55, 0.13, 0.02, 0, 0.6, -2.32), C.white],
      [rodZ(0.07, 0.16, -0.65, 0.36, -2.28), C.steel],
      [rodZ(0.07, 0.16, 0.65, 0.36, -2.28), C.steel],
      // tetto
      [box(1.84, 0.08, 1.46, 0, 1.66, -0.27), C.white],
      // barra lampeggianti: base, centro e supporti
      [box(1.56, 0.06, 0.4, 0, 1.73, -0.15), C.black],
      [box(0.34, 0.14, 0.32, 0, 1.83, -0.15), C.white],
      [box(0.08, 0.16, 0.36, -0.77, 1.83, -0.15), C.black],
      [box(0.08, 0.16, 0.36, 0.77, 1.83, -0.15), C.black],
      // antenne
      [cyl(0.012, 0.012, 0.65, -0.55, 1.4, -1.85, -0.25), C.black],
      [box(0.12, 0.09, 0.3, 0, 1.74, -0.82), C.black],
      // faretto orientabile sul montante
      [cyl(0.09, 0.07, 0.16, -1.06, 1.22, 0.95, Math.PI / 2), C.steel]
    ];
    [-1, 1].forEach(s => {
      pieces.push(
        // montanti
        [box(0.07, 0.8, 0.09, s * 0.93, 1.36, 0.78, -0.82), C.blue],
        [box(0.08, 0.6, 0.13, s * 0.93, 1.35, -0.33), C.black],
        [box(0.07, 0.72, 0.11, s * 0.93, 1.36, -1.18, 0.66), C.blue],
        // linea chiara di cintura e minigonne
        [box(0.025, 0.045, 3.7, s * 1.068, 1.02, -0.05), C.white],
        [box(0.12, 0.14, 1.66, s * 1.04, 0.33, 0), C.dark],
        // specchietti
        [box(0.2, 0.05, 0.06, s * 1.1, 1.1, 0.9), C.black],
        [box(0.18, 0.15, 0.1, s * 1.25, 1.17, 0.9), C.blue],
        // parafanghi
        [box(0.05, 0.07, 0.8, s * 1.075, 0.975, 1.4), C.dark],
        [box(0.05, 0.07, 0.8, s * 1.075, 0.975, -1.4), C.dark]
      );
    });
    return pieces;
  }

  // restituisce il gruppo completo della volante (non ancora in scena)
  function createCar() {
    const A = getVehicleAssets();
    const group = new THREE.Group();
    const chassis = new THREE.Group();
    group.add(chassis);
    const u = group.userData;
    u.chassis = chassis;
    u.ownedMaterials = [];
    u.bodyMats = [];

    // materiale proprio di ogni volante: così si annerisce solo quella colpita
    const paint = new THREE.MeshStandardMaterial({vertexColors: true, metalness: 0.28, roughness: 0.34});
    registerBodyMat(group, paint);
    paintedMesh(chassis, 'car|body', carBodyPieces, paint);
    [-1, 1].forEach(x => [-1.4, 1.4].forEach(z =>
      vArc(chassis, A.black, 0.53, 0.03, Math.PI, 0.08, x * 1.06, 0.42, z)));

    // vetri più chiari di quelli civili, così si vede chi c'è a bordo
    const glassMaterial = shared('car|glassMat', () => new THREE.MeshStandardMaterial({
      color: 0x8fb8d8, metalness: 0.3, roughness: 0.1, transparent: true, opacity: 0.22, depthWrite: false
    }));
    const glass = new THREE.Mesh(shared('car|glass', () => makeCabinGeometry(
      [[-1.5, 0], [1.15, 0], [0.45, 0.56], [-0.98, 0.58]], 1.82)), glassMaterial);
    glass.position.y = 1.06;
    chassis.add(glass);

    // sedili e divisorio visibili attraverso i vetri
    paintedMesh(chassis, 'car|interior', () => [
      [box(0.5, 0.36, 0.14, -0.4, 1.24, -0.12), COLORS.black],
      [box(0.5, 0.36, 0.14, 0.4, 1.24, -0.12), COLORS.black],
      [box(1.6, 0.34, 0.05, 0, 1.23, -0.5), COLORS.dark],
      [box(1.62, 0.1, 0.3, 0, 1.11, 0.78), COLORS.black]
    ], ActorKit.vertexMaterial(0.85), false);

    // lampeggianti (il colore viene cambiato da updatePolice)
    const makeBeacon = (color, x) => {
      const material = new THREE.MeshBasicMaterial({color});
      u.ownedMaterials.push(material);
      const mesh = new THREE.Mesh(shared('car|beacon', () => ActorKit.merge([
        box(0.54, 0.15, 0.34, 0, 0, 0), box(0.46, 0.05, 0.26, 0, 0.09, 0)
      ])), material);
      mesh.position.set(x, 1.835, -0.15);
      chassis.add(mesh);
      return mesh;
    };
    u.lightL = makeBeacon(0xff0000, -0.46);
    u.lightR = makeBeacon(0x0033ff, 0.46);
    u.blink = 0;

    // fari e fanali
    const headMaterial = new THREE.MeshBasicMaterial({color: 0xaab0b6});
    const tailMaterial = new THREE.MeshBasicMaterial({color: 0x8e1414});
    u.ownedMaterials.push(headMaterial, tailMaterial);
    u.headlightBulbs = [];
    [-1, 1].forEach(s => {
      u.headlightBulbs.push(vb(chassis, headMaterial, 0.44, 0.14, 0.06, s * 0.75, 0.72, 2.27, false));
      vb(chassis, tailMaterial, 0.46, 0.16, 0.06, s * 0.73, 0.83, -2.27, false);
    });
    addVehicleBeam(group, [0, 0.75, 2.3]);

    // agenti seduti: autista, passeggero e terzo uomo dietro
    u.crew = [[-0.44, 0.15], [0.44, 0.15], [0.38, -0.82]].map(([x, z], seat) => {
      const member = createCrewMember(seat);
      member.scale.setScalar(CREW_SCALE);
      member.position.set(x, 1.38 - Humans.HEAD * CREW_SCALE, z);
      member.visible = seat === 0;
      chassis.add(member);
      return member;
    });

    // portiere bianche con scritta
    const doors = createDoors(2.12, 0.9, 4.4, COLORS.white, {x: 1.045, y: 0.7, h: 0.62, l: 1.44, z: 0.72});
    [[doors.left, -1], [doors.right, 1]].forEach(([door, s]) => {
      door.material.metalness = 0.15;
      registerBodyMat(group, door.material);
      addLettering(door.pivot, 'PAOLOZIA', '#10459a', 1.22, 0.3, s * 0.07, -0.05, -0.72, 0, s * Math.PI / 2);
      chassis.add(door.pivot);
    });
    u.doors = doors;

    // scritte su cofano e baule
    addLettering(chassis, 'PAOLOZIA', '#10459a', 1.1, 0.34, 0, 1.017, 1.55, -Math.PI / 2 + 0.156, 0);
    addLettering(chassis, '113', '#10459a', 0.9, 0.34, 0, 1.097, -1.82, -Math.PI / 2 - 0.075, Math.PI);

    addVehicleWheels(group, [[-1.02, 1.4], [1.02, 1.4], [-1.02, -1.4], [1.02, -1.4]], 0.44, 0.36);

    u.engineAnchor = [0, 1.1, 1.55];
    u.rollScale = 0.8;
    return group;
  }

  // =====================================================================
  // AGENTI
  // =====================================================================
  // gli agenti sono persone vere (vedi humans.js) con la divisa sopra
  function officerLook(tactical, overrides = {}) {
    const sex = overrides.sex || (Math.random() < 0.3 ? 'f' : 'm');
    const pick = ActorKit.pick;
    return Humans.randomLook(Object.assign({
      sex,
      age: pick(['young', 'adult', 'adult']),
      build: pick(['slim', 'average', 'average', 'average', 'heavy']),
      hairStyle: sex === 'f' ? pick(['bun', 'ponytail', 'bun']) : pick(['short', 'short', 'buzz', 'side']),
      beard: sex === 'f' ? 'none' : pick(['none', 'none', 'stubble', 'stubble', 'moustache']),
      top: 'shirt', topColor: tactical ? COLORS.dark : 0x9cc4ee, stripes: false,
      bottom: 'trousers', pants: tactical ? COLORS.black : COLORS.navy,
      shoes: COLORS.black, shoeStyle: 'boot',
      glasses: !tactical && Math.random() < 0.2, sunglasses: !tactical && Math.random() < 0.18,
      hat: null, bag: null, watch: true,
      height: (sex === 'f' ? 0.95 : 1) * (0.95 + (Math.random() + Math.random()) * 0.065),
      gait: {stride: 1, arm: 0.95, sway: 0.8, lean: 0}
    }, overrides));
  }

  // divisa appoggiata sul busto
  function uniformPieces(tactical, look) {
    const C = COLORS;
    const shape = Humans.torsoShape(look);
    const z = (x, y, grow) => shape.front(x, y, grow);
    const zBack = (y, grow) => shape.surf(y, Math.PI, grow)[2];
    const band = (from, to, color, grow) => [Humans.torsoShell(shape, Humans.span(from, to, 2), () => color, grow), undefined];
    const vest = (from, to, color, grow) => [Humans.torsoShell(shape, Humans.span(from, to, 8), () => color, grow), undefined];
    const item = (w, h, d, x, y, grow, color) => [box(w, h, d, x, y, z(x, y, grow), 0, x * 3.2), color];
    const side = shape.at(1.0).w;
    const pieces = [
      // cinturone con tasche, fondina e manette
      band(1.02, 1.075, C.black, 0.017),
      item(0.042, 0.032, 0.012, 0, 1.048, 0.022, tactical ? C.steel : C.gold),
      item(0.052, 0.062, 0.035, -0.08, 1.04, 0.025, C.black),
      item(0.052, 0.062, 0.035, 0.08, 1.04, 0.025, C.black),
      [box(0.045, 0.16, 0.085, side + 0.033, 0.96, 0.0), C.dark],
      [box(0.03, 0.055, 0.045, side + 0.036, 1.065, -0.012), C.black],
      [cyl(0.015, 0.018, 0.26, -side - 0.03, 0.93, -0.01, 0.08), C.black],
      [new THREE.TorusGeometry(0.03, 0.008, 6, 14).translate(-0.07, 1.035, zBack(1.035, 0.03)), C.steel],
      // radio sulla spalla con antenna
      item(0.038, 0.068, 0.03, -0.09, 1.43, 0.045, C.black),
      [cyl(0.0035, 0.0035, 0.075, -0.1, 1.497, z(-0.09, 1.43, 0.045)), C.black]
    ];
    if (tactical) {
      pieces.push(
        // giubbotto antiproiettile con caricatori
        vest(1.09, 1.43, C.black, 0.026),
        item(0.062, 0.105, 0.04, -0.072, 1.165, 0.042, C.dark),
        item(0.062, 0.105, 0.04, 0, 1.165, 0.042, C.dark),
        item(0.062, 0.105, 0.04, 0.072, 1.165, 0.042, C.dark),
        item(0.17, 0.048, 0.008, 0, 1.33, 0.031, C.white),
        [box(0.19, 0.062, 0.008, 0, 1.31, zBack(1.31, 0.031)), C.white]
      );
      [-1, 1].forEach(s => pieces.push([box(0.05, 0.02, 0.19, s * 0.105, 1.54, -0.006, 0, 0, -s * 0.42), C.black]));
    } else {
      pieces.push(
        // corpetto blu con banda riflettente
        vest(1.09, 1.385, C.blue, 0.014),
        band(1.165, 1.198, C.white, 0.0165),
        // cravatta, distintivo e targhetta
        [Humans.torsoPanel(shape, Humans.span(1.385, 1.565, 6), () => -0.085, () => 0.085, C.black, 0.012, 2), undefined],
        [cyl(0.022, 0.022, 0.008, 0.082, 1.315, z(0.082, 1.315, 0.02), Math.PI / 2, 0, 0, 6), C.gold],
        item(0.058, 0.016, 0.006, -0.082, 1.33, 0.02, C.white)
      );
      // spalline
      [-1, 1].forEach(s => pieces.push([box(0.085, 0.012, 0.055, s * 0.14, 1.543, -0.008, 0, 0, -s * 0.36), C.gold]));
    }
    return pieces;
  }

  // copricapo appoggiato sulla testa (coordinate della testa)
  function headwearPieces(tactical, female) {
    const C = COLORS;
    const columns = 41;
    const point = (y, t, grow) => Humans.headPoint(y, t, female, grow);
    const shell = (rows, low, high, grow, color) => [Humans.grid(rows, columns, (i, j) => {
      const t = -Math.PI + j / (columns - 1) * Math.PI * 2;
      const lo = low(t);
      const [x, y, z] = point(lo + (high - lo) * i / (rows - 1), t, grow);
      return [x, y, z, color];
    }, true), undefined];
    const smooth = v => v < 0 ? 0 : v > 1 ? 1 : v * v * (3 - 2 * v);

    if (tactical) {
      const rim = t => 0.05 - 0.08 * smooth((Math.abs(t) - 0.7) / 1.2);
      return [
        // casco con bordo, cuffie, occhiali alzati e passamontagna
        shell(9, rim, Humans.HEAD_HIGH, 0.032, C.black),
        shell(2, t => rim(t) - 0.004, 0.06, 0.035, C.dark),
        [box(0.035, 0.072, 0.06, -0.103, -0.008, -0.012), C.dark],
        [box(0.035, 0.072, 0.06, 0.103, -0.008, -0.012), C.dark],
        [box(0.115, 0.03, 0.02, 0, 0.093, point(0.09, 0, 0.036)[2], -0.45), C.grey],
        shell(9, () => -0.128, -0.043, 0.0045, C.black)
      ];
    }
    // berretto con fascia, cupola allargata, visiera e fregio
    const rings = [[0.052, 0.101, 0.119, C.black, -0.006], [0.084, 0.100, 0.118, C.black, -0.006],
      [0.084, 0.100, 0.118, C.navy, -0.006], [0.128, 0.122, 0.140, C.navy, -0.008],
      [0.150, 0.114, 0.132, C.navy, -0.009], [0.156, 0.001, 0.001, C.navy, -0.009]];
    const visor = Humans.grid(3, 17, (i, j) => {
      const a = -1.0 + j / 8, k = i / 2;
      const reach = 1 + k * 0.42 * Math.cos(a * 1.3);
      return [Math.sin(a) * 0.104 * (1 + k * 0.12), 0.058 - k * 0.016, -0.008 + Math.cos(a) * 0.119 * reach, C.black];
    }, false);
    return [
      [Humans.loft(rings, 32), undefined],
      [visor, undefined],
      [ball(0.014, 0, 0.102, 0.114), C.gold],
      [box(0.13, 0.008, 0.008, 0, 0.07, 0.11), C.gold]
    ];
  }

  function weaponPieces(tactical) {
    const C = COLORS;
    if (tactical) {
      return [
        [box(0.09, 0.12, 0.5, 0, 0.07, 0.16), C.black],
        [rodZ(0.028, 0.34, 0, 0.09, 0.55), C.dark],
        [box(0.07, 0.2, 0.09, 0, -0.06, 0.24, 0.25), C.dark],
        [box(0.07, 0.14, 0.2, 0, 0.04, -0.17), C.black],
        [box(0.04, 0.06, 0.16, 0, 0.17, 0.14), C.dark]
      ];
    }
    return [
      [box(0.07, 0.08, 0.32, 0, 0.08, 0.13), C.dark],
      [box(0.06, 0.15, 0.09, 0, 0, 0.02, 0.22), C.black],
      [rodZ(0.02, 0.05, 0, 0.09, 0.31), C.grey]
    ];
  }

  // vernice a tinta unita per i pezzi della divisa
  const uniformMaterial = () => Humans.smoothMat(0.72, 0.08, THREE.DoubleSide);

  function dressOfficer(group, tactical) {
    const C = COLORS;
    const look = group.userData.look;
    const female = look.sex === 'f';
    const kind = tactical ? 'swat' : 'patrol';
    const material = uniformMaterial();
    const add = (parent, key, factory, castShadow = false) => {
      const mesh = new THREE.Mesh(shared(key, () => Humans.fuse(factory())), material);
      mesh.castShadow = castShadow;
      parent.add(mesh);
      return mesh;
    };
    add(group.userData.chest, `officer|uniform|${kind}|${look.sex}|${look.build}`,
      () => uniformPieces(tactical, look), true);
    add(group.userData.head, `officer|headwear|${kind}|${female}`, () => headwearPieces(tactical, female), true);

    const limbs = group.userData.limbs;
    ['left', 'right'].forEach(side => {
      const s = side === 'left' ? -1 : 1;
      // stemma sulla spalla e banda sui pantaloni
      add(limbs[`${side}Arm`], `officer|patch|${kind}|${side}`, () => [
        [box(0.012, 0.075, 0.065, s * 0.058, -0.095, 0), tactical ? C.grey : C.blue],
        [box(0.012, 0.028, 0.032, s * 0.064, -0.095, 0), tactical ? C.white : C.gold]
      ]);
      if (!tactical) {
        add(limbs[`${side}Leg`], `officer|stripeUp|${side}`, () => [
          [box(0.008, 0.4, 0.022, s * 0.078, -0.21, 0, 0, 0, s * 0.052), C.red]
        ]);
        add(limbs[`${side}Knee`], `officer|stripeDown|${side}`, () => [
          [box(0.008, 0.35, 0.022, s * 0.057, -0.2, -0.004, 0, 0, s * 0.018), C.red]
        ]);
      } else {
        add(limbs[`${side}Knee`], 'officer|kneepad', () => [[box(0.085, 0.085, 0.035, 0, -0.005, 0.058), C.dark]]);
        limbs[`${side}Hand`].material = ActorKit.material(C.black); // guanti
      }
    });
  }

  // tactical: reparto speciale, schierato quando le stelle sono tante
  function createOfficer(tactical = false) {
    const group = new THREE.Group();
    const look = officerLook(tactical);
    Humans.build(group, look);
    group.scale.setScalar(look.height);
    dressOfficer(group, tactical);

    // l'arma segue la mano tesa in avanti
    const limbs = group.userData.limbs;
    const kind = tactical ? 'swat' : 'patrol';
    const weapon = paintedMesh(limbs.leftHand, `officer|weapon|${kind}`, () => weaponPieces(tactical),
      ActorKit.vertexMaterial(0.45, 0.35));
    weapon.userData.weaponKey = tactical ? 'officerRifle' : 'officerPistol';
    group.userData.weaponMesh = weapon;
    limbs.leftArm.rotation.x = -0.28;
    limbs.leftElbow.rotation.x = -0.95;
    Humans.holdWeapon(weapon, limbs);
    return group;
  }

  // =====================================================================
  // AGENTI A BORDO (busto fuso in poche geometrie per posto)
  // =====================================================================
  const CREW_SCALE = 0.9;
  const CREW = [
    {sex: 'm', tone: 1, skin: SKIN_TONES[1], hair: 0x2e1d13, hairStyle: 'short', beard: 'stubble'},
    {sex: 'f', tone: 3, skin: SKIN_TONES[3], hair: 0x15100d, hairStyle: 'bun', beard: 'none'},
    {sex: 'm', tone: 5, skin: SKIN_TONES[5], hair: 0x15100d, hairStyle: 'buzz', beard: 'none'}
  ];

  // il mezzo busto: tronco e braccia in un pezzo, testa e copricapo a parte
  function officerBust(tactical, seat) {
    return shared(`bust|${tactical}|${seat}`, () => {
      const look = officerLook(tactical, Object.assign({age: 'adult', build: 'average', eyes: 0x3b2314, face: seat,
        freckles: false, glasses: false, sunglasses: false, watch: false}, CREW[seat % CREW.length]));
      const group = new THREE.Group();
      Humans.build(group, look);
      dressOfficer(group, tactical);
      const u = group.userData;
      ['leftLeg', 'rightLeg'].forEach(k => group.remove(u.limbs[k]));
      // braccia piegate verso il volante
      [['leftArm', 'leftElbow'], ['rightArm', 'rightElbow']].forEach(([arm, elbow]) => {
        u.limbs[arm].rotation.x = -0.5;
        u.limbs[elbow].rotation.x = -1.0;
      });
      group.updateMatrixWorld(true);

      const face = u.head.children[0];
      const bake = (root, skip) => {
        const pieces = [];
        root.traverse(part => {
          if (!part.isMesh || part === skip || !part.visible) return;
          const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
          if (!geometry.attributes.color) {
            const c = part.material.color, n = geometry.attributes.position.count;
            const colors = new Float32Array(n * 3);
            for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
            geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          }
          geometry.applyMatrix4(part.matrixWorld);
          pieces.push([geometry]);
        });
        return Humans.fuse(pieces);
      };
      const faceGeometry = face.geometry.clone();
      faceGeometry.applyMatrix4(face.matrixWorld);
      const headGear = bake(u.head, face);
      u.head.parent.remove(u.head);
      return {body: bake(group), face: faceGeometry, faceMaterial: face.material, headGear};
    });
  }

  function createCrewMember(seat) {
    const bust = officerBust(false, seat);
    const member = new THREE.Group();
    [[bust.body, uniformMaterial()], [bust.face, bust.faceMaterial], [bust.headGear, uniformMaterial()]]
      .forEach(([geometry, material]) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        member.add(mesh);
      });
    member.userData.seat = seat;
    return member;
  }

  // mostra a bordo "count" agenti; tactical = reparto speciale
  function setCrew(car, count, tactical) {
    (car.userData.crew || []).forEach(member => {
      const seat = member.userData.seat;
      member.visible = seat < count;
      if (!member.visible) return;
      const bust = officerBust(tactical, seat);
      const [body, face, headGear] = member.children;
      body.geometry = bust.body;
      face.geometry = bust.face;
      face.material = bust.faceMaterial;
      headGear.geometry = bust.headGear;
    });
  }

  // =====================================================================
  // ELICOTTERO
  // =====================================================================
  // profilo della fusoliera: [z, raggio]
  const HULL = [[-2.5, 0.22], [-2.1, 0.55], [-1.5, 0.9], [-0.8, 1.13], [-0.2, 1.22], [0.5, 1.24],
    [1.2, 1.2], [1.8, 1.07], [2.35, 0.86], [2.85, 0.56], [3.15, 0.3], [3.28, 0.01]];

  // spicchio di fusoliera tra due sezioni; angolo 0 = sotto, PI = sopra
  function hull(zFrom, zTo, from, to, grow = 1) {
    const points = HULL.filter(([z]) => z >= zFrom - 0.001 && z <= zTo + 0.001)
      .map(([z, r]) => new THREE.Vector2(r * grow, z));
    const segments = Math.max(2, Math.ceil((to - from) * 5));
    const geometry = new THREE.LatheGeometry(points, segments, from, to - from);
    geometry.rotateX(Math.PI / 2);
    return geometry;
  }

  function helicopterBodyPieces() {
    const C = COLORS;
    const both = (zFrom, zTo, from, to, color) => [
      [hull(zFrom, zTo, from, to), color],
      [hull(zFrom, zTo, Math.PI * 2 - to, Math.PI * 2 - from), color]
    ];
    const pieces = [
      // ventre bianco su tutta la lunghezza
      [hull(-2.5, 3.28, -1.05, 1.05), C.white],
      // fascia inferiore blu, filetto giallo
      ...both(-2.5, 3.28, 1.05, 1.5, C.blue),
      ...both(-2.5, 3.28, 1.5, 1.62, C.yellow),
      // fianchi e tetto della parte posteriore
      [hull(-2.5, -0.2, 1.62, Math.PI * 2 - 1.62), C.blue],
      [hull(-0.2, 1.2, 2.4, Math.PI * 2 - 2.4), C.blue],
      // montanti tra cabina e finestrini
      [hull(1.2, 1.8, Math.PI - 0.06, Math.PI + 0.06, 1.012), C.navy],
      [hull(1.8, 3.28, Math.PI - 0.05, Math.PI + 0.05, 1.015), C.navy],
      [new THREE.LatheGeometry([new THREE.Vector2(1.214, 1.16), new THREE.Vector2(1.209, 1.24)], 20,
        1.62, Math.PI * 2 - 3.24).rotateX(Math.PI / 2), C.navy],
      // carenatura motore, prese d'aria e scarichi
      [new THREE.SphereGeometry(1, 20, 12).scale(0.78, 0.55, 1.75).translate(0, 1.12, -0.55), C.blue],
      [box(0.2, 0.26, 0.5, -0.66, 1.25, -0.1, 0, -0.15), C.black],
      [box(0.2, 0.26, 0.5, 0.66, 1.25, -0.1, 0, 0.15), C.black],
      [cyl(0.17, 0.2, 0.55, -0.4, 1.27, -2.0, -1.35), C.grey],
      [cyl(0.17, 0.2, 0.55, 0.4, 1.27, -2.0, -1.35), C.grey],
      [cyl(0.12, 0.12, 0.57, -0.4, 1.272, -2.01, -1.35), C.black],
      [cyl(0.12, 0.12, 0.57, 0.4, 1.272, -2.01, -1.35), C.black],
      // trave di coda con anelli
      [cyl(0.46, 0.17, 4.9, 0, 0.32, -4.5, Math.PI / 2, 0, 0, 16), C.blue],
      [cyl(0.31, 0.28, 0.4, 0, 0.32, -4.0, Math.PI / 2, 0, 0, 16), C.white],
      [cyl(0.27, 0.25, 0.12, 0, 0.32, -4.5, Math.PI / 2, 0, 0, 16), C.yellow],
      // deriva a freccia e pinna inferiore
      [makeCabinGeometry([[-6.5, 0.25], [-7.45, 2.05], [-7.95, 2.05], [-7.35, 0.25]], 0.14), C.blue],
      [makeCabinGeometry([[-6.7, 0.25], [-7.3, 0.25], [-7.55, -0.5], [-7.2, -0.5]], 0.1), C.white],
      [box(0.16, 0.22, 0.46, 0, 1.93, -7.62, 0.0), C.white],
      // stabilizzatore con alette
      [box(2.5, 0.08, 0.5, 0, 0.32, -5.6), C.blue],
      [box(0.08, 0.62, 0.5, -1.27, 0.4, -5.65, -0.25), C.white],
      [box(0.08, 0.62, 0.5, 1.27, 0.4, -5.65, -0.25), C.white],
      // perno e anello di protezione del rotore di coda
      [rodX(0.08, 0.34, 0.2, 0.75, -7.12), C.grey],
      [new THREE.TorusGeometry(0.86, 0.065, 8, 28).rotateY(Math.PI / 2).translate(0.3, 0.75, -7.12), C.white],
      // albero del rotore principale
      [cyl(0.14, 0.2, 0.62, 0, 1.78, -0.1), C.grey],
      [cyl(0.28, 0.28, 0.09, 0, 1.72, -0.1), C.dark],
      // telecamera termica sotto il muso
      [cyl(0.1, 0.1, 0.18, 0, -0.92, 2.35), C.grey],
      [ball(0.26, 0, -1.1, 2.35), C.dark],
      [rodZ(0.1, 0.12, 0, -1.1, 2.56), C.black],
      // supporto del faro di ricerca
      [cyl(0.24, 0.17, 0.3, 0, -1.22, 1.35), C.steel],
      // antenne e luce di coda
      [cyl(0.015, 0.015, 0.7, 0, -0.2, -4.6), C.black],
      [box(0.05, 0.25, 0.18, 0, 0.78, -3.3, -0.4), C.white]
    ];
    [-1, 1].forEach(s => {
      pieces.push(
        // pattini con punte rialzate e montanti
        [rodZ(0.085, 3.9, s * 1.15, -1.78, 0.25), C.dark],
        [cyl(0.085, 0.085, 0.6, s * 1.15, -1.66, 2.43, Math.PI / 2 - 0.45), C.dark],
        [ball(0.085, s * 1.15, -1.78, -1.7), C.dark],
        [cyl(0.065, 0.065, 1.0, s * 0.92, -1.38, 1.25, 0, 0, s * 0.57), C.grey],
        [cyl(0.065, 0.065, 1.0, s * 0.92, -1.38, -0.75, 0, 0, s * 0.57), C.grey],
        // gradino
        [box(0.2, 0.05, 1.5, s * 1.27, -1.62, 0.25), C.grey],
        // maniglia del portellone
        [box(0.04, 0.07, 0.3, s * 1.235, 0.14, -0.05), C.steel]
      );
    });
    return pieces;
  }

  function createHelicopter() {
    const C = COLORS;
    const helicopter = new THREE.Group();
    const paint = shared('heli|paint', () => new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.38, metalness: 0.3, side: THREE.DoubleSide
    }));
    paint.envMap = vehicleEnv();
    paint.envMapIntensity = 0.45;
    paintedMesh(helicopter, 'heli|body', helicopterBodyPieces, paint);

    const glass = shared('heli|glass', () => new THREE.MeshStandardMaterial({
      color: 0x2b5f7a, emissive: 0x0b1c27, roughness: 0.06, metalness: 0.75, side: THREE.DoubleSide
    }));
    const windows = new THREE.Mesh(shared('heli|windows', () => ActorKit.merge([
      hull(1.2, 3.28, 1.62, Math.PI * 2 - 1.62),      // parabrezza avvolgente
      hull(-0.2, 1.2, 1.62, 2.4),                     // finestrini laterali
      hull(-0.2, 1.2, Math.PI * 2 - 2.4, Math.PI * 2 - 1.62)
    ])), glass);
    helicopter.add(windows);

    [-1, 1].forEach(s => {
      addLettering(helicopter, 'PAOLOZIA', '#ffffff', 1.7, 0.45, s * 1.27, -0.28, -0.35, 0, s * Math.PI / 2);
    });

    // rotore principale: quattro pale con punte gialle
    const rotor = new THREE.Group();
    rotor.position.set(0, 2.14, -0.1);
    paintedMesh(rotor, 'heli|rotor', () => {
      const pieces = [[cyl(0.24, 0.24, 0.16, 0, 0, 0), C.grey], [ball(0.15, 0, 0.12, 0), C.steel]];
      for (let i = 0; i < 4; i++) {
        const angle = i * Math.PI / 2;
        pieces.push(
          [box(0.1, 0.07, 0.7, 0, 0, 0.5).rotateY(angle), C.grey],
          [box(0.3, 0.04, 4.0, 0, 0, 2.8).rotateY(angle), C.black],
          [box(0.3, 0.042, 0.45, 0, 0, 5.02).rotateY(angle), C.yellow]
        );
      }
      return pieces;
    }, paint);
    const blur = new THREE.Mesh(shared('heli|disc', () => new THREE.CircleGeometry(5.25, 40)),
      shared('heli|discMat', () => new THREE.MeshBasicMaterial({
        color: 0x9aa4b1, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide
      })));
    blur.rotation.x = -Math.PI / 2;
    rotor.add(blur);
    helicopter.add(rotor);

    // rotore di coda: gira attorno all'asse laterale (x)
    const tailRotor = new THREE.Group();
    tailRotor.position.set(0.3, 0.75, -7.12);
    paintedMesh(tailRotor, 'heli|tailRotor', () => {
      const pieces = [[rodX(0.13, 0.16, 0, 0, 0), C.steel]];
      for (let i = 0; i < 4; i++) {
        const angle = i * Math.PI / 2;
        pieces.push(
          [box(0.035, 0.62, 0.14, 0, 0.42, 0).rotateX(angle), C.black],
          [box(0.037, 0.14, 0.142, 0, 0.7, 0).rotateX(angle), C.yellow]
        );
      }
      return pieces;
    }, paint);
    helicopter.add(tailRotor);

    // lampeggianti rosso/blu
    const makeBeacon = (key, color, x) => {
      const mesh = new THREE.Mesh(shared('heli|beacon', () => ActorKit.merge([
        ball(0.17, 0, 0, 0), ball(0.1, 0, -2.45, 2.2)   // uno sopra e uno sotto
      ])), shared(key, () => new THREE.MeshBasicMaterial({color})));
      mesh.position.set(x, 1.55, -1.25);
      helicopter.add(mesh);
      return mesh;
    };
    const beaconRed = makeBeacon('heli|red', 0xff1a1a, -0.45);
    const beaconBlue = makeBeacon('heli|blue', 0x2a6bff, 0.45);

    // faro di ricerca con lente e fascio visibile di notte
    const searchLight = new THREE.SpotLight(0xffffff, 5, 50, Math.PI / 8, 0.5, 1);
    searchLight.position.set(0, -1.35, 1.35);
    searchLight.target.position.set(0, -20, 1.35);
    helicopter.add(searchLight, searchLight.target);

    const lens = new THREE.Mesh(shared('heli|lens', () => new THREE.SphereGeometry(0.14, 12, 8)),
      shared('heli|lensMat', () => new THREE.MeshBasicMaterial({color: 0xffffff})));
    lens.position.set(0, -1.38, 1.35);
    helicopter.add(lens);

    // cono di luce: alto 1, viene allungato fino a terra
    const beam = new THREE.Mesh(shared('heli|beam', () => {
      const geometry = new THREE.CylinderGeometry(0.15, 5.5, 1, 24, 1, true);
      geometry.translate(0, -0.5, 0);
      return geometry;
    }), shared('heli|beamMat', () => new THREE.MeshBasicMaterial({
      color: 0xcfe4ff, transparent: true, opacity: 0.09, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false
    })));
    beam.position.set(0, -1.4, 1.35);
    beam.visible = false;
    helicopter.add(beam);

    Object.assign(helicopter.userData, {rotor, tailRotor, beaconRed, beaconBlue, searchLight, beam, blink: 0});
    return helicopter;
  }

  return {createCar, createOfficer, createHelicopter, setCrew};
})();