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
      const mesh = new THREE.Mesh(officerBustGeometry(false, seat), ActorKit.vertexMaterial(0.6, 0.15));
      mesh.scale.setScalar(CREW_SCALE);
      mesh.position.set(x, 1.61 - 2.03 * CREW_SCALE, z);
      mesh.visible = seat === 0;
      mesh.userData.seat = seat;
      chassis.add(mesh);
      return mesh;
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
  function torsoShell(grow, bottom, top, profile) {
    const geometry = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(r * 0.3 * grow, bottom + y * (top - bottom))), 18);
    geometry.scale(1.1, 1, 0.74);
    return geometry;
  }

  function uniformPieces(tactical) {
    const C = COLORS;
    const pieces = [
      // cinturone con tasche, fondina, manette
      [torsoShell(0.98, 0.66, 0.76, [[1, 0], [1, 1]]), C.black],
      [box(0.1, 0.075, 0.03, 0, 0.71, 0.225), tactical ? C.steel : C.gold],
      [box(0.11, 0.13, 0.08, -0.24, 0.69, 0.17, 0, -0.6), C.black],
      [box(0.11, 0.13, 0.08, 0.24, 0.69, 0.17, 0, 0.6), C.black],
      [box(0.09, 0.28, 0.14, 0.37, 0.6, 0.0), C.dark],
      [box(0.06, 0.1, 0.08, 0.38, 0.77, -0.02), C.black],
      [cyl(0.032, 0.038, 0.46, -0.37, 0.52, -0.02, 0.08), C.black],
      [new THREE.TorusGeometry(0.06, 0.016, 6, 14).translate(-0.14, 0.68, -0.23), C.steel],
      // radio sulla spalla con antenna
      [box(0.09, 0.14, 0.06, -0.2, 1.3, 0.23), C.black],
      [cyl(0.008, 0.008, 0.17, -0.22, 1.44, 0.22), C.black]
    ];
    if (tactical) {
      pieces.push(
        // giubbotto antiproiettile con caricatori
        [torsoShell(1.1, 0.8, 1.36, [[0.82, 0], [0.97, 0.35], [1.08, 0.7], [0.98, 0.92], [0.72, 1]]), C.black],
        [box(0.12, 0.2, 0.09, -0.15, 0.92, 0.265), C.dark],
        [box(0.12, 0.2, 0.09, 0, 0.92, 0.275), C.dark],
        [box(0.12, 0.2, 0.09, 0.15, 0.92, 0.265), C.dark],
        [box(0.34, 0.1, 0.03, 0, 1.17, 0.262), C.white],
        [box(0.38, 0.13, 0.03, 0, 1.14, -0.262), C.white]
      );
    } else {
      pieces.push(
        // corpetto blu con bande riflettenti
        [torsoShell(1.045, 0.8, 1.24, [[0.83, 0], [0.97, 0.45], [1.09, 0.85], [1.07, 1]]), C.blue],
        [torsoShell(1.065, 0.92, 0.965, [[0.93, 0], [0.97, 1]]), C.white],
        // colletto, cravatta e bottoni
        [box(0.1, 0.045, 0.06, -0.075, 1.425, 0.17, 0.5, 0, -0.45), C.white],
        [box(0.1, 0.045, 0.06, 0.075, 1.425, 0.17, 0.5, 0, 0.45), C.white],
        [box(0.055, 0.16, 0.02, 0, 1.32, 0.225, -0.18), C.black],
        [ball(0.014, 0, 1.18, 0.262), C.gold],
        [ball(0.014, 0, 1.07, 0.258), C.gold],
        // distintivo e targhetta
        [cyl(0.047, 0.047, 0.02, 0.14, 1.18, 0.245, Math.PI / 2, 0, 0, 6), C.gold],
        [box(0.11, 0.032, 0.018, -0.13, 1.14, 0.248), C.white],
        // spalline
        [box(0.17, 0.028, 0.12, -0.25, 1.405, 0, 0, 0, 0.24), C.gold],
        [box(0.17, 0.028, 0.12, 0.25, 1.405, 0, 0, 0, -0.24), C.gold]
      );
    }
    return pieces;
  }

  function headwearPieces(tactical) {
    const C = COLORS;
    if (tactical) {
      return [
        // casco con visiera alzata e cuffie
        [new THREE.SphereGeometry(0.325, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.47).translate(0, 1.685, -0.01), C.black],
        [new THREE.CylinderGeometry(0.33, 0.33, 0.045, 20).translate(0, 1.72, -0.01), C.dark],
        [box(0.36, 0.1, 0.06, 0, 1.83, 0.29, -0.45), C.grey],
        [box(0.08, 0.16, 0.13, -0.3, 1.64, -0.02), C.dark],
        [box(0.08, 0.16, 0.13, 0.3, 1.64, -0.02), C.dark],
        // passamontagna sul mento
        [new THREE.SphereGeometry(0.292, 18, 8, 0, Math.PI * 2, Math.PI * 0.64, Math.PI * 0.36).translate(0, 1.65, 0), C.black]
      ];
    }
    return [
      // berretto con fascia, visiera e fregio
      [cyl(0.265, 0.262, 0.08, 0, 1.863, -0.005, 0, 0, 0, 20), C.black],
      [cyl(0.325, 0.265, 0.1, 0, 1.948, -0.015, -0.05, 0, 0, 20), C.navy],
      [cyl(0.305, 0.325, 0.028, 0, 2.011, -0.019, -0.05, 0, 0, 20), C.navy],
      [cyl(0.2, 0.2, 0.022, 0, 1.826, 0.17, 0.2, 0, 0, 20).scale(1.15, 1, 1), C.black],
      [box(0.46, 0.018, 0.02, 0, 1.843, 0.258), C.gold],
      [ball(0.036, 0, 1.933, 0.285), C.gold],
      // capelli corti dietro la nuca
      [new THREE.SphereGeometry(0.288, 16, 6, Math.PI * 1.05, Math.PI * 0.9, Math.PI * 0.3, Math.PI * 0.35)
        .translate(0, 1.65, -0.004), 0x2a1c12]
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

  // tactical: reparto speciale, schierato quando le stelle sono tante
  function createOfficer(tactical = false) {
    const group = new THREE.Group();
    const C = COLORS;
    const uniform = ActorKit.material(tactical ? C.dark : 0x9cc4ee);
    group.userData.look = {
      skin: ActorKit.pick(SKIN_TONES),
      hairStyle: 'bald',          // i capelli sono parte del copricapo
      pants: tactical ? C.black : C.navy,
      shoes: C.black,
      glasses: !tactical && Math.random() < 0.35
    };

    const body = new THREE.Mesh(shared('officer|torso', () => new THREE.CylinderGeometry(0.3, 0.3, 1.1, 8)), uniform);
    body.position.y = 0.9;
    body.castShadow = true;
    const head = new THREE.Mesh(shared('officer|head', () => new THREE.SphereGeometry(0.28, 8, 8)),
      ActorKit.material(group.userData.look.skin, 0.75));
    head.position.y = 1.65;
    group.add(body, head);
    addHumanoidLimbs(group, uniform, 1.1);
    addSimpleFace(group, 1.65, 1);

    const kind = tactical ? 'swat' : 'patrol';
    const detail = ActorKit.vertexMaterial(0.6, 0.15);
    paintedMesh(group, `officer|uniform|${kind}`, () => uniformPieces(tactical), detail);
    paintedMesh(group, `officer|headwear|${kind}`, () => headwearPieces(tactical), detail);

    const limbs = group.userData.limbs;
    ['left', 'right'].forEach(side => {
      const s = side === 'left' ? -1 : 1;
      // stemma sulla spalla, polsino e banda sui pantaloni
      paintedMesh(limbs[`${side}Arm`], `officer|patch|${kind}|${side}`, () => [
        [box(0.025, 0.13, 0.12, s * 0.108, -0.12, 0), tactical ? C.grey : C.blue],
        [box(0.02, 0.05, 0.06, s * 0.122, -0.12, 0), tactical ? C.white : C.gold]
      ], detail, false);
      paintedMesh(limbs[`${side}Elbow`], `officer|cuff|${kind}`, () => [
        [cyl(0.079, 0.079, 0.07, 0, -0.27, 0), tactical ? C.black : C.navy]
      ], detail, false);
      if (!tactical) {
        paintedMesh(limbs[`${side}Leg`], `officer|stripeUp|${side}`, () => [
          [box(0.018, 0.35, 0.05, s * 0.116, -0.18, 0), C.red]
        ], detail, false);
        paintedMesh(limbs[`${side}Knee`], `officer|stripeDown|${side}`, () => [
          [box(0.018, 0.26, 0.045, s * 0.093, -0.13, 0), C.red]
        ], detail, false);
      } else {
        paintedMesh(limbs[`${side}Knee`], 'officer|kneepad', () => [
          [box(0.15, 0.14, 0.06, 0, -0.02, 0.095), C.dark]
        ], detail, false);
        limbs[`${side}Hand`].material = ActorKit.material(C.black); // guanti
      }
    });

    // l'arma segue la mano tesa in avanti
    const weapon = paintedMesh(limbs.leftHand, `officer|weapon|${kind}`, () => weaponPieces(tactical), detail);
    weapon.rotation.x = 0.58;
    return group;
  }

  // =====================================================================
  // AGENTI A BORDO (mezzo busto fuso in un'unica geometria per posto)
  // =====================================================================
  const CREW_SCALE = 0.62;
  const CREW_SKINS = [0xf1c08f, 0xd9a06b, 0xffd9b3];

  function officerBustGeometry(tactical, seat) {
    return shared(`bust|${tactical}|${seat}`, () => {
      const C = COLORS;
      const skin = CREW_SKINS[seat % CREW_SKINS.length];
      const shirt = tactical ? C.dark : 0x9cc4ee;
      const pieces = [
        [torsoShell(1, 0.82, 1.45, [[0.82, 0], [0.97, 0.45], [1.08, 0.7], [1, 0.86], [0.55, 1]]), shirt],
        [cyl(0.1, 0.11, 0.2, 0, 1.45, 0), skin],
        [new THREE.SphereGeometry(0.28, 18, 14).translate(0, 1.65, 0), skin],
        [box(0.11, 0.025, 0.02, 0, 1.545, 0.262), 0x7a3a34],
        [ball(0.034, 0, 1.62, 0.28), skin]
      ];
      [-1, 1].forEach(s => {
        pieces.push(
          [ball(0.043, s * 0.095, 1.69, 0.255), 0xf7f5f0],
          [ball(0.022, s * 0.095, 1.69, 0.292), 0x1d1410],
          [box(0.09, 0.02, 0.02, s * 0.095, 1.75, 0.265), 0x33221a],
          // braccia piegate verso il volante
          [ball(0.12, s * 0.33, 1.34, 0), shirt],
          [cyl(0.085, 0.095, 0.4, s * 0.37, 1.18, 0.13, -0.75), shirt],
          [rodZ(0.07, 0.3, s * 0.34, 1.05, 0.38), shirt],
          [ball(0.08, s * 0.33, 1.05, 0.54), tactical ? C.black : skin]
        );
      });
      return ActorKit.painted(pieces.concat(uniformPieces(tactical)
        .filter(([geometry]) => { geometry.computeBoundingBox(); return geometry.boundingBox.min.y > 0.9; }),
      headwearPieces(tactical)));
    });
  }

  // mostra a bordo "count" agenti; tactical = reparto speciale
  function setCrew(car, count, tactical) {
    (car.userData.crew || []).forEach(mesh => {
      mesh.visible = mesh.userData.seat < count;
      if (mesh.visible) mesh.geometry = officerBustGeometry(tactical, mesh.userData.seat);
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