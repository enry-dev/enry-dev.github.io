// =====================================================================
// HUMANS.JS — persone realistiche (giocatore, pedoni, autisti, agenti)
// ---------------------------------------------------------------------
//  1. Aspetto       sesso, età, corporatura, pelle, capelli, vestiti
//  2. Geometrie     superfici modellate a sezioni (busto, arti, testa)
//  3. Volto         scultura della testa e texture dipinta (occhi, labbra...)
//  4. Capelli       acconciature, barbe, cappelli, occhiali
//  5. Corpo         busto, gambe, braccia, mani, scarpe
//  6. Animazione    camminata, corsa, respiro, sguardo, battito di ciglia
// ---------------------------------------------------------------------
// Tutto è generato in codice: nessun modello o immagine esterna.
// Le misure sono in metri, con proporzioni da adulto (testa ≈ 1/7).
// =====================================================================

const SKIN_TONES = [0xf3d0ba, 0xeabd9b, 0xdda884, 0xc98f68, 0xab7552, 0x845537, 0x5d3b27];

const Humans = (() => {
  const {cached, pick, place, box, ball, cyl, mesh, material: flat} = ActorKit;

  // quote del corpo (personaggio di riferimento, scala 1)
  const HIP = 0.95, KNEE = 0.515, SHOULDER = 1.462, HEAD = 1.718;
  const THIGH = HIP - KNEE, SHOE_DROP = KNEE - 0.068;
  const UPPER_ARM = 0.31, FORE_ARM = 0.29;

  const HAIR = {
    black: 0x15100d, dark: 0x2e1d13, brown: 0x583721, chestnut: 0x7a4326,
    blond: 0xc29a5c, lightblond: 0xd9bd85, red: 0x933c1e, grey: 0x8f8b86, white: 0xd4d1cb
  };
  const EYES = [0x3b2314, 0x3b2314, 0x5a3a1c, 0x6d6a35, 0x4d7a52, 0x3f6d99, 0x6f8597];
  const TOPS = [0x2f3e58, 0x8a3236, 0x41604c, 0xd9d4c8, 0x26282d, 0x73777e, 0x9c7c5a,
    0x4d7398, 0xb5663f, 0x5a4870, 0xc59d47, 0x759a94, 0xeceae5, 0xa4485f, 0x1f4e57];
  const JACKETS = [0x22242a, 0x3b3228, 0x2b3a4d, 0x4a4f45, 0x6a5440, 0x50545b, 0x7b2d2d];
  const JEANS = [0x2d3f60, 0x49618a, 0x222c3d, 0x6a7f9e];
  const CHINOS = [0x8d7c60, 0x4d5145, 0x2f2f33, 0x5f544a, 0x9a958c];
  const SKIRTS = [0x26272c, 0x6d2b36, 0x3d4a66, 0x8a7458, 0x4b5d4a, 0x2d4f6b];
  const SHOES = [0x1b1a19, 0x4b3122, 0xd8d6cf, 0x6f2c27, 0x34414b, 0x8a8580];

  const chance = p => Math.random() < p;
  const range = (a, b) => a + Math.random() * (b - a);
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = v => { const t = clamp01(v); return t * t * (3 - 2 * t); };
  const gauss = v => Math.exp(-v * v);
  const shade = (hex, k) => {
    const r = Math.min(255, Math.round(((hex >> 16) & 255) * k));
    const g = Math.min(255, Math.round(((hex >> 8) & 255) * k));
    const b = Math.min(255, Math.round((hex & 255) * k));
    return (r << 16) | (g << 8) | b;
  };
  const mix = (a, b, t) => {
    const f = s => Math.round(lerp((a >> s) & 255, (b >> s) & 255, t));
    return (f(16) << 16) | (f(8) << 8) | f(0);
  };
  const css = (hex, alpha = 1) => `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${alpha})`;
  // rumore ripetibile: non consuma Math.random (serve al multiplayer)
  const hash = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
  const seededFrom = text => {
    let a = 2166136261;
    for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
    return () => {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), a | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // ===================================================================
  // 1. ASPETTO
  // ===================================================================
  // Tutte le scelte casuali si fanno QUI, prima di creare oggetti 3D:
  // così lo stesso seme dà la stessa persona su ogni computer.
  function randomLook(overrides = {}) {
    const sex = overrides.sex || (chance(0.5) ? 'f' : 'm');
    const f = sex === 'f';
    const ageRoll = Math.random();
    const age = overrides.age || (ageRoll < 0.34 ? 'young' : ageRoll < 0.84 ? 'adult' : 'senior');
    const buildRoll = Math.random();
    const build = buildRoll < 0.26 ? 'slim' : buildRoll < 0.82 ? 'average' : 'heavy';
    const tone = Math.floor(Math.random() * SKIN_TONES.length);

    // Il viso è una "identità" tra un numero fisso (7 carnagioni x 2 sessi x 3 età x 3):
    // le texture dipinte restano poche anche dopo ore di gioco. La varietà
    // delle persone viene poi da capelli, corporatura, vestiti e accessori.
    const identity = Math.floor(Math.random() * 3);
    const own = seededFrom(`id|${tone}|${sex}|${age}|${identity}`);
    const ownPick = list => list[Math.floor(own() * list.length)];

    // capelli coerenti con carnagione ed età
    const darkOnly = tone >= 4;
    let hair = darkOnly ? ownPick([HAIR.black, HAIR.black, HAIR.dark])
      : ownPick([HAIR.black, HAIR.dark, HAIR.dark, HAIR.brown, HAIR.brown, HAIR.chestnut,
        HAIR.blond, HAIR.lightblond, HAIR.red]);
    if (age === 'senior') hair = ownPick([HAIR.grey, HAIR.grey, HAIR.white]);
    else if (age === 'adult' && own() < 0.08) hair = HAIR.grey;

    let hairStyle;
    if (f) {
      hairStyle = age === 'senior' ? pick(['bob', 'bun', 'pixie', 'bob'])
        : pick(['long', 'long', 'bob', 'ponytail', 'bun', 'wavy', 'pixie']);
      if (tone >= 5 && chance(0.4)) hairStyle = 'afro';
    } else {
      hairStyle = age === 'senior' ? pick(['balding', 'balding', 'short', 'side', 'bald'])
        : pick(['short', 'short', 'side', 'side', 'slick', 'buzz', 'curly', 'bald']);
      if (tone >= 5) hairStyle = pick(['buzz', 'buzz', 'short', 'afro', 'bald']);
    }

    const beardRoll = own();
    const beard = f ? 'none' : beardRoll < 0.34 ? 'none' : beardRoll < 0.7 ? 'stubble'
      : beardRoll < 0.8 ? 'moustache' : beardRoll < 0.86 ? 'goatee' : 'full';

    // abbigliamento
    const topRoll = Math.random();
    let top;
    if (f) top = topRoll < 0.3 ? 'tshirt' : topRoll < 0.46 ? 'blouse' : topRoll < 0.66 ? 'sweater'
      : topRoll < 0.86 ? 'jacket' : 'dress';
    else top = topRoll < 0.3 ? 'tshirt' : topRoll < 0.48 ? 'shirt' : topRoll < 0.66 ? 'sweater'
      : topRoll < 0.78 ? 'hoodie' : topRoll < 0.9 ? 'jacket' : 'suit';

    let bottom = 'jeans';
    const bottomRoll = Math.random();
    if (top === 'dress') bottom = 'skirt';
    else if (top === 'suit') bottom = 'trousers';
    else if (f && bottomRoll < 0.2) bottom = 'skirt';
    else if (bottomRoll < 0.55) bottom = 'jeans';
    else if (bottomRoll < 0.88) bottom = 'trousers';
    else bottom = age === 'senior' ? 'trousers' : 'shorts';

    const topColor = pick(TOPS);
    const suitColor = pick([0x22262f, 0x3a3d44, 0x1d2a44, 0x4a3f36]);
    const bottomColor = top === 'suit' ? suitColor : top === 'dress' ? topColor
      : bottom === 'jeans' ? pick(JEANS) : bottom === 'skirt' ? pick(SKIRTS) : pick(CHINOS);

    const accessoryRoll = Math.random();
    const look = {
      sex, age, build, tone,
      skin: SKIN_TONES[tone],
      hair, hairStyle, beard,
      eyes: darkOnly ? ownPick([0x2b180d, 0x3b2314]) : ownPick(EYES),
      face: identity,
      freckles: tone < 2 && own() < 0.15,
      top, topColor: top === 'suit' ? suitColor : topColor,
      jacketColor: pick(JACKETS),
      innerColor: pick([0xeceae5, 0xd9d4c8, 0x9fb6d1, 0x26282d, 0xb8bcc2, 0xc98f8f]),
      tieColor: pick([0x7e1f2b, 0x1f3b6b, 0x2f5540, 0x4a4a50]),
      stripes: (top === 'tshirt' || top === 'sweater') && chance(0.18),
      bottom, pants: bottomColor,
      shoes: top === 'suit' ? pick([0x1b1a19, 0x4b3122]) : pick(SHOES),
      shoeStyle: top === 'suit' ? 'dress' : bottom === 'skirt' ? 'flat' : pick(['sneaker', 'sneaker', 'dress', 'boot']),
      glasses: chance(age === 'senior' ? 0.45 : 0.14),
      sunglasses: chance(0.06),
      hat: chance(0.1) ? (chance(0.55) ? 'cap' : 'beanie') : null,
      hatColor: pick(TOPS),
      bag: accessoryRoll < 0.14 ? 'backpack' : accessoryRoll < (f ? 0.34 : 0.19) ? 'shoulder' : null,
      bagColor: pick([0x2a2d33, 0x5b3b27, 0x8c2f33, 0x33513f, 0xb09a78, 0x243a5e]),
      watch: chance(0.35),
      height: (f ? 0.95 : 1) * (range(0.95, 1.05) + range(0.95, 1.05)) / 2 * (age === 'senior' ? 0.975 : 1),
      gait: {
        stride: range(0.88, 1.12) * (age === 'senior' ? 0.72 : 1) * (bottom === 'skirt' ? 0.82 : 1),
        arm: range(0.7, 1.2) * (age === 'senior' ? 0.65 : 1),
        sway: range(0.6, 1.4) * (f ? 1.25 : 0.9),
        lean: age === 'senior' ? range(0.07, 0.14) : range(-0.01, 0.03)
      }
    };
    return Object.assign(look, overrides);
  }

  // ===================================================================
  // 2. GEOMETRIE
  // ===================================================================
  function finishGeometry(positions, uvs, colors, indices) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    if (colors) g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }

  // griglia di punti (righe dal basso verso l'alto, colonne in senso antiorario)
  // point(i, j) -> [x, y, z, colore, u, v]; closed = le colonne fanno il giro
  function grid(rows, columns, point, closed) {
    const positions = [], uvs = [], colors = [], indices = [];
    const color = new THREE.Color();
    let hasColor = false;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < columns; j++) {
        const p = point(i, j);
        positions.push(p[0], p[1], p[2]);
        if (p[3] !== undefined && p[3] !== null) { hasColor = true; color.set(p[3]); colors.push(color.r, color.g, color.b); }
        uvs.push(p[4] !== undefined ? p[4] : 0.02, p[5] !== undefined ? p[5] : 0.02);
      }
    }
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < columns - 1; j++) {
        const a = i * columns + j, b = a + 1, c = a + columns, d = c + 1;
        indices.push(a, b, c, c, b, d);
      }
    }
    const g = finishGeometry(positions, uvs, hasColor ? colors : null, indices);
    if (closed) {
      // normali uguali sulle due colonne di cucitura, per non vedere la linea
      const n = g.attributes.normal;
      for (let i = 0; i < rows; i++) {
        const a = i * columns, b = a + columns - 1;
        const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
        const len = Math.hypot(x, y, z) || 1;
        n.setXYZ(a, x / len, y / len, z / len);
        n.setXYZ(b, x / len, y / len, z / len);
      }
    }
    return g;
  }

  // solido a sezioni ellittiche: ring = [y, rx, rz, colore, cz, cx], y crescente.
  // Due anelli alla stessa quota con colori diversi danno uno stacco netto.
  function loft(rings, segments = 14) {
    return grid(rings.length, segments + 1, (i, j) => {
      const [y, rx, rz, color, cz = 0, cx = 0] = rings[i];
      const a = j / segments * Math.PI * 2;
      const skin = color && color.skin;
      return [cx + Math.sin(a) * rx, y, cz + Math.cos(a) * rz, skin ? color.skin : color,
        skin ? 0.02 : j / segments * 4 + 0.1, skin ? 0.02 : y * 5 + 0.1];
    }, true);
  }

  // alle giunture le normali restano orizzontali: l'ombra continua da un pezzo
  // all'altro e ginocchia, gomiti e fianchi non sembrano snodi di un manichino
  function seamless(geometry, affected) {
    const p = geometry.attributes.position, n = geometry.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      const k = affected(p.getY(i));
      if (!k) continue;
      const x = n.getX(i), y = n.getY(i) * (1 - k), z = n.getZ(i);
      const len = Math.hypot(x, y, z) || 1;
      n.setXYZ(i, x / len, y / len, z / len);
    }
    return geometry;
  }

  // fonde più geometrie colorate; "color" (facoltativo) tinge tutto il pezzo.
  // Il risultato resta indicizzato: occupa molta meno memoria.
  function fuse(pieces) {
    const color = new THREE.Color();
    let vertices = 0, corners = 0;
    const parts = pieces.map(([geometry, tint]) => {
      const part = geometry.clone();
      const count = part.attributes.position.count;
      if (tint !== undefined) {
        color.set(tint);
        const array = new Float32Array(count * 3);
        for (let v = 0; v < array.length; v += 3) { array[v] = color.r; array[v + 1] = color.g; array[v + 2] = color.b; }
        part.setAttribute('color', new THREE.BufferAttribute(array, 3));
        // tinta unita: punto bianco della trama
        part.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2).fill(0.02), 2));
      }
      vertices += count;
      corners += part.index ? part.index.count : count;
      return part;
    });
    const result = new THREE.BufferGeometry();
    [['position', 3], ['normal', 3], ['uv', 2], ['color', 3]].forEach(([name, size]) => {
      const array = new Float32Array(vertices * size);
      let offset = 0;
      parts.forEach(p => { array.set(p.attributes[name].array, offset); offset += p.attributes[name].array.length; });
      result.setAttribute(name, new THREE.BufferAttribute(array, size));
    });
    const index = new (vertices > 65535 ? Uint32Array : Uint16Array)(corners);
    let at = 0, base = 0;
    parts.forEach(p => {
      const count = p.attributes.position.count;
      if (p.index) for (let i = 0; i < p.index.count; i++) index[at++] = p.index.array[i] + base;
      else for (let i = 0; i < count; i++) index[at++] = i + base;
      base += count;
    });
    result.setIndex(new THREE.BufferAttribute(index, 1));
    result.computeBoundingSphere();
    return result;
  }

  // trama leggera del tessuto (l'angolo in basso a sinistra resta bianco puro)
  function fabricTexture() {
    return cached('human|fabric', () => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      const rnd = seededFrom('fabric');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 64, 64);
      for (let y = 0; y < 64; y++) {
        for (let x = 0; x < 64; x++) {
          const v = 255 - Math.floor(rnd() * 13 + ((x + y) % 4 === 0 ? 4 : 0));
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(x, y, 1, 1);
        }
      }
      g.fillStyle = '#fff';
      g.fillRect(0, 56, 8, 8);
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    });
  }

  const cloth = (roughness = 0.88, metalness = 0) => cached(`human|cloth|${roughness}|${metalness}`,
    () => new THREE.MeshStandardMaterial({vertexColors: true, map: fabricTexture(), roughness, metalness}));
  const smoothMat = (roughness = 0.62, metalness = 0, side = THREE.FrontSide) =>
    cached(`human|smooth|${roughness}|${metalness}|${side}`,
      () => new THREE.MeshStandardMaterial({vertexColors: true, roughness, metalness, side}));

  // ===================================================================
  // 3. VOLTO
  // ===================================================================
  // profilo della testa: [y, mezza larghezza, fronte z, nuca z] (origine al centro)
  const HEAD_PROFILE = [
    [-0.128, 0.014, 0.078, 0.044], [-0.120, 0.033, 0.090, 0.022], [-0.104, 0.048, 0.092, -0.004],
    [-0.082, 0.059, 0.089, -0.030], [-0.055, 0.069, 0.089, -0.058], [-0.022, 0.075, 0.089, -0.083],
    [0.008, 0.077, 0.087, -0.096], [0.033, 0.079, 0.092, -0.102], [0.062, 0.080, 0.090, -0.103],
    [0.092, 0.075, 0.078, -0.095], [0.116, 0.061, 0.057, -0.079], [0.130, 0.042, 0.033, -0.056],
    [0.1375, 0.0015, 0.000, -0.015]
  ];
  const HEAD_LOW = -0.128, HEAD_HIGH = 0.1375;
  const WARP = 0.45;   // infittisce i vertici sul davanti, dove c'è il viso

  function profileAt(y, female) {
    const P = HEAD_PROFILE;
    let i = 0;
    while (i < P.length - 2 && y > P[i + 1][0]) i++;
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
    const t = clamp01((y - b[0]) / (c[0] - b[0]));
    const spline = k => {
      const m0 = (c[k] - a[k]) / (c[0] - a[0]) * (c[0] - b[0]);
      const m1 = (d[k] - b[k]) / (d[0] - b[0]) * (c[0] - b[0]);
      const t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * c[k] + (t3 - t2) * m1;
    };
    let w = Math.max(0.001, spline(1)), front = spline(2), back = spline(3);
    if (female) {
      const jaw = smooth((-y - 0.02) / 0.08);
      w *= 0.97 - 0.09 * jaw;
      front -= 0.004 * jaw;
    }
    return {w, front, back};
  }

  // rilievi del viso: orbite, arcata, naso, labbra, zigomi, mento
  function faceRelief(x, y, female) {
    const ax = Math.abs(x);
    let d = 0;
    d -= 0.010 * gauss((ax - 0.031) / 0.016) * gauss((y - 0.008) / 0.012);
    d += (female ? 0.002 : 0.0045) * gauss((y - 0.031) / 0.009) * smooth((0.062 - ax) / 0.02);
    if (y < 0.03 && y > -0.062) {
      const t = clamp01((0.022 - y) / 0.062);              // dalla radice alla punta
      const height = (female ? 0.017 : 0.021) * Math.pow(t, 1.15) + 0.003;
      const width = 0.0078 + 0.0058 * smooth((t - 0.55) / 0.45);
      const under = y < -0.039 ? gauss((y + 0.039) / 0.0075) : 1;
      const top = smooth((0.03 - y) / 0.015);
      d += height * gauss(Math.pow(ax / width, 1.4)) * under * top;
      d += 0.006 * gauss((ax - 0.012) / 0.006) * gauss((y + 0.040) / 0.007);   // narici
    }
    const lip = female ? 1.2 : 1;
    d += 0.0058 * lip * gauss((y + 0.0615) / 0.0058) * gauss(x / 0.022);
    d += 0.0056 * lip * gauss((y + 0.0775) / 0.0062) * gauss(x / 0.019);
    d -= 0.0035 * gauss((y + 0.0695) / 0.0028) * gauss(x / 0.026);
    d += 0.0035 * gauss((ax - 0.052) / 0.018) * gauss((y + 0.018) / 0.022);
    d += (female ? 0.001 : 0.0035) * gauss(x / 0.024) * gauss((y + 0.108) / 0.012);
    return d;
  }

  // punto della superficie della testa; t = 0 davanti, ±PI dietro
  function headPoint(y, t, female, grow = 0) {
    const {w, front, back} = profileAt(y, female);
    const a = t - WARP * Math.sin(t);
    const s = Math.sin(a), c = Math.cos(a);
    const cz = (front + back) / 2, rz = Math.max(0.001, (front - back) / 2);
    const x = Math.sign(s) * Math.pow(Math.abs(s), 0.9) * w;
    let z = cz + Math.sign(c) * Math.pow(Math.abs(c), 0.9) * rz;
    if (c > 0) z += faceRelief(x, y, female) * smooth(c / 0.5);
    if (!grow) return [x, y, z];
    // spinta verso l'esterno (capelli, barba, cappelli)
    const up = smooth((y - 0.07) / 0.065);
    const nx = s * (1 - up * 0.7), nz = c * (1 - up * 0.7), ny = up;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [x + nx / len * grow, y + ny / len * grow, z + nz / len * grow];
  }

  // parametro t del punto frontale (x, y)
  function frontParam(x, y, female) {
    const {w} = profileAt(y, female);
    const a = Math.asin(Math.max(-1, Math.min(1, Math.sign(x) * Math.pow(Math.min(1, Math.abs(x) / w), 1 / 0.9))));
    let low = -Math.PI / 2 - 1, high = Math.PI / 2 + 1;
    for (let i = 0; i < 24; i++) {
      const mid = (low + high) / 2;
      if (mid - WARP * Math.sin(mid) < a) low = mid; else high = mid;
    }
    return (low + high) / 2;
  }
  const headUV = (y, t) => [t / (Math.PI * 2) + 0.5, (y - HEAD_LOW) / (HEAD_HIGH - HEAD_LOW)];
  const frontZ = (x, y, female) => headPoint(y, frontParam(x, y, female), female)[2];

  // quota dell'attaccatura dei capelli in funzione dell'angolo (0 = fronte)
  function hairline(t, style, female) {
    const a = Math.abs(t - WARP * Math.sin(t));
    const keys = female
      ? [[0, 0.092], [0.6, 0.085], [1.0, 0.058], [1.3, 0.012], [1.6, 0.022], [2.1, -0.045], [Math.PI, -0.078]]
      : [[0, 0.093], [0.55, 0.092], [0.9, 0.066], [1.22, -0.004], [1.5, 0.030], [2.1, -0.035], [Math.PI, -0.066]];
    let i = 0;
    while (i < keys.length - 2 && a > keys[i + 1][0]) i++;
    const [a0, y0] = keys[i], [a1, y1] = keys[i + 1];
    let y = lerp(y0, y1, clamp01((a - a0) / (a1 - a0)));
    if (style === 'balding') y = Math.min(y, 0.05);
    return y;
  }

  // i passanti si vedono da qualche metro: 256 px bastano; il giocatore ne ha 512
  const textureSize = look => look.detailed &&
    !(typeof isMobileDevice !== 'undefined' && isMobileDevice) ? 512 : 256;

  // il viso dipinto: occhi, sopracciglia, labbra, ombre, barba corta, rughe
  function faceTexture(look) {
    const female = look.sex === 'f';
    const scalp = look.hairStyle !== 'bald';
    const key = `human|face|${look.skin}|${look.sex}|${look.age}|${look.eyes}|${look.hair}|${look.beard}|` +
      `${look.face}|${look.freckles ? 1 : 0}|${scalp ? look.hairStyle === 'balding' ? 'b' : 's' : 'n'}|` +
      `${textureSize(look)}`;
    return cached(key, () => {
      const S = textureSize(look);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = S;
      const g = canvas.getContext('2d');
      const rnd = seededFrom(key);
      const skin = look.skin;
      const dark = look.tone >= 4;

      const px = (y, t) => { const [u, v] = headUV(y, t); return [u * S, (1 - v) * S]; };
      // coordinate del viso in metri -> pixel
      const P = (x, y) => px(y, frontParam(x, y, female));
      const path = (points, close) => {
        g.beginPath();
        points.forEach(([x, y], i) => { const q = P(x, y); g[i ? 'lineTo' : 'moveTo'](q[0], q[1]); });
        if (close) g.closePath();
      };
      const blob = (x, y, rx, ry, color, alpha) => {
        const [cx, cy] = P(x, y);
        const w = Math.max(1, Math.abs(P(x + rx, y)[0] - cx)), h = Math.max(1, Math.abs(P(x, y + ry)[1] - cy));
        g.save();
        g.translate(cx, cy);
        g.scale(w, h);
        const gradient = g.createRadialGradient(0, 0, 0, 0, 0, 1);
        gradient.addColorStop(0, css(color, alpha));
        gradient.addColorStop(1, css(color, 0));
        g.fillStyle = gradient;
        g.fillRect(-1, -1, 2, 2);
        g.restore();
      };
      const line = (points, color, alpha, width) => {
        path(points);
        g.strokeStyle = css(color, alpha);
        g.lineWidth = Math.max(0.6, width * S / 512);
        g.lineCap = 'round';
        g.stroke();
      };

      // pelle con piccole variazioni
      g.fillStyle = css(skin);
      g.fillRect(0, 0, S, S);
      for (let i = 0; i < S * 5; i++) {
        const tint = rnd() < 0.5 ? shade(skin, 0.86) : mix(skin, rnd() < 0.5 ? 0xc0584a : 0xffe6cc, 0.45);
        g.fillStyle = css(tint, 0.10 + rnd() * 0.12);
        const s = (1 + rnd() * 3) * S / 512;
        g.fillRect(rnd() * S, rnd() * S, s, s);
      }

      const blush = dark ? 0x8a3326 : 0xd2604f;
      [-1, 1].forEach(s => {
        blob(s * 0.047, -0.030, 0.028, 0.024, blush, female ? 0.34 : 0.2);
        blob(s * 0.031, 0.010, 0.022, 0.017, shade(skin, 0.62), 0.55);        // orbita
        blob(s * 0.012, -0.012, 0.006, 0.030, shade(skin, 0.68), 0.42);       // lato del naso
        blob(s * 0.060, -0.062, 0.030, 0.050, shade(skin, 0.72), 0.22);
      });
      blob(0, -0.033, 0.014, 0.012, blush, 0.3);
      blob(0, -0.049, 0.018, 0.006, shade(skin, 0.6), 0.5);                   // ombra sotto il naso
      blob(0, -0.087, 0.022, 0.006, shade(skin, 0.66), 0.42);                 // sotto il labbro
      blob(0, 0.064, 0.045, 0.028, mix(skin, 0xffffff, 0.35), 0.22);          // luce sulla fronte

      // occhi
      const iris = look.eyes;
      [-1, 1].forEach(s => {
        const cx = s * 0.0312, cy = 0.0075;
        const h = female ? 0.0078 : 0.0068, w = female ? 0.0150 : 0.0142;
        const inner = cx - s * w, outer = cx + s * w;
        const upper = [], lower = [];
        for (let i = 0; i <= 12; i++) {
          const k = i / 12, x = lerp(inner, outer, k), arc = Math.pow(Math.sin(Math.PI * k), 0.8);
          const tilt = (k - 0.5) * (female ? 0.0030 : 0.0012);
          upper.push([x, cy + h * arc + tilt]);
          lower.push([x, cy - h * 0.78 * arc + tilt]);
        }
        g.save();
        path(upper.concat(lower.slice().reverse()), true);
        g.fillStyle = css(mix(0xf1ece6, skin, 0.1));
        g.fill();
        g.clip();
        const [ix, iy] = P(cx - s * 0.0006, cy + 0.0002);
        const rx = Math.abs(P(cx + 0.0068, cy)[0] - P(cx, cy)[0]);
        const ry = Math.abs(P(cx, cy + 0.0068)[1] - P(cx, cy)[1]);
        g.translate(ix, iy);
        g.scale(rx, ry);
        const gradient = g.createRadialGradient(0, 0, 0.2, 0, 0, 1);
        gradient.addColorStop(0, css(shade(iris, 1.35)));
        gradient.addColorStop(0.72, css(iris));
        gradient.addColorStop(1, css(shade(iris, 0.45)));
        g.fillStyle = gradient;
        g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#0b0705';
        g.beginPath(); g.arc(0, 0, 0.44, 0, Math.PI * 2); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.92)';
        g.beginPath(); g.arc(0.3, -0.34, 0.2, 0, Math.PI * 2); g.fill();
        g.restore();
        // palpebre e ciglia
        line(upper, female ? 0x140b08 : 0x2a1a12, 0.92, female ? 4.2 : 3);
        line(lower, shade(skin, 0.5), 0.75, 1.6);
        line(upper.map(([x, y]) => [x, y + 0.0048]), shade(skin, 0.6), 0.6, 2);
        if (female) line([upper[11], [outer + s * 0.0036, cy + 0.0045]], 0x140b08, 0.85, 2.4);
      });

      // sopracciglia pelo per pelo
      const brow = look.age === 'senior' ? mix(look.hair, skin, 0.3) : shade(look.hair, look.hair > 0x900000 ? 0.66 : 0.9);
      const lift = (look.face - 1) * 0.0022;
      [-1, 1].forEach(s => {
        const hairs = female ? 80 : 120;
        for (let i = 0; i < hairs; i++) {
          const k = rnd();
          const x = s * (0.013 + k * 0.040);
          const arch = 0.0285 + Math.sin(k * Math.PI * 0.78) * (female ? 0.0085 : 0.0052) + lift * (k - 0.4);
          const thick = (female ? 0.0034 : 0.0058) * (1 - k * 0.65);
          const y = arch + (rnd() - 0.5) * thick;
          line([[x, y], [x + s * 0.0055, y + (k < 0.25 ? 0.0028 : -0.0004)]], brow, 0.75, female ? 1.3 : 1.7);
        }
      });

      // naso
      [-1, 1].forEach(s => {
        blob(s * 0.0072, -0.0455, 0.0045, 0.0026, 0x2a0f0a, 0.92);
        line([[s * 0.0125, -0.031], [s * 0.0168, -0.039], [s * 0.012, -0.0455]], shade(skin, 0.55), 0.5, 1.8);
      });

      // bocca
      const half = (female ? 0.0225 : 0.0242) + (look.face - 1) * 0.0014;
      const full = (female ? 1.14 : 0.92) + (look.face === 2 ? 0.12 : 0);
      const lipBase = female ? (dark ? 0x86382f : pick2([0xb4524f, 0xa84445, 0xbd6a60], look.face))
        : mix(skin, dark ? 0x5a241e : 0x9c4a44, 0.55);
      const smile = [0.0012, -0.0004, 0.0024][look.face];
      const seam = x => -0.0695 + smile * Math.pow(Math.abs(x) / half, 3);
      const xs = [-1, -0.72, -0.44, -0.2, 0, 0.2, 0.44, 0.72, 1].map(k => k * half);
      const top = [0, 0.0034, 0.0068, 0.0082, 0.0062, 0.0082, 0.0068, 0.0034, 0];
      const bot = [0, 0.0048, 0.0082, 0.0098, 0.0102, 0.0098, 0.0082, 0.0048, 0];
      path(xs.map((x, i) => [x, seam(x) + top[i] * full]).concat(xs.slice().reverse().map(x => [x, seam(x)])), true);
      g.fillStyle = css(shade(lipBase, 0.86), 0.96);
      g.fill();
      path(xs.map(x => [x, seam(x)]).concat(xs.map((x, i) => [x, seam(x) - bot[i] * full]).reverse()), true);
      g.fillStyle = css(mix(lipBase, skin, 0.14), 0.96);
      g.fill();
      blob(0, -0.0755, 0.011, 0.0028, 0xffd8cc, female ? 0.42 : 0.2);
      line(xs.map(x => [x, seam(x)]), 0x3a1612, 0.9, 2.2);
      [-1, 1].forEach(s => blob(s * (half + 0.001), seam(half), 0.004, 0.003, shade(skin, 0.45), 0.6));

      // barba di qualche giorno o ombra sotto la barba
      if (!female && look.beard !== 'none') {
        const stubble = shade(look.hair, 0.8);
        const dots = look.beard === 'stubble' ? 2600 : 900;
        for (let i = 0; i < dots * S / 512; i++) {
          const x = (rnd() - 0.5) * 0.15, y = -0.128 + rnd() * 0.09;
          const limit = Math.abs(x) < 0.028 ? -0.052 : -0.052 + (Math.abs(x) - 0.028) * 0.9;
          if (y > limit || (Math.abs(x) < half && Math.abs(y + 0.0695) < 0.012)) continue;
          if (Math.abs(x) > profileAt(y, female).w * 0.97) continue;
          const [qx, qy] = P(x, y);
          g.fillStyle = css(stubble, 0.28 + rnd() * 0.3);
          g.fillRect(qx, qy, 1.4 * S / 512, 1.6 * S / 512);
        }
        blob(0, -0.105, 0.05, 0.03, stubble, 0.14);
      }

      if (look.freckles) {
        for (let i = 0; i < 90; i++) {
          const x = (rnd() - 0.5) * 0.11, y = -0.014 - rnd() * 0.03;
          const [qx, qy] = P(x, y);
          g.fillStyle = css(shade(skin, 0.68), 0.6);
          g.fillRect(qx, qy, 2 * S / 512, 2 * S / 512);
        }
      }

      // rughe
      if (look.age !== 'young') {
        const a = look.age === 'senior' ? 0.55 : 0.18;
        const wrinkle = shade(skin, 0.55);
        [0.056, 0.067, 0.078].forEach((y, i) =>
          line([[-0.036 + i * 0.003, y - 0.002], [-0.012, y + 0.001], [0.012, y], [0.036 - i * 0.003, y - 0.002]], wrinkle, a * 0.8, 1.6));
        [-1, 1].forEach(s => {
          line([[s * 0.017, -0.040], [s * 0.027, -0.055], [s * 0.030, -0.073]], wrinkle, a, 2.2);
          line([[s * 0.047, 0.010], [s * 0.058, 0.014]], wrinkle, a, 1.4);
          line([[s * 0.047, 0.005], [s * 0.059, 0.002]], wrinkle, a, 1.4);
          line([[s * 0.019, -0.006], [s * 0.031, -0.010], [s * 0.043, -0.005]], wrinkle, a * 0.8, 1.6);
        });
      }

      // cuoio capelluto, così non si vede pelle chiara tra i capelli
      if (scalp) {
        g.fillStyle = css(look.hair, look.hairStyle === 'balding' ? 0.55 : 0.82);
        const n = 96;
        g.beginPath();
        g.moveTo(0, 0);
        for (let i = 0; i <= n; i++) {
          const t = -Math.PI + i / n * Math.PI * 2;
          const [qx, qy] = px(hairline(t, look.hairStyle, female) + 0.004, t);
          g.lineTo(qx, qy);
        }
        g.lineTo(S, 0);
        g.closePath();
        g.fill();
        if (look.hairStyle === 'balding') {
          g.fillStyle = css(skin);
          g.fillRect(0, 0, S, (1 - (0.052 - HEAD_LOW) / (HEAD_HIGH - HEAD_LOW)) * S);
        }
      }

      // campione di pelle liscia per orecchie e palpebre
      g.fillStyle = css(skin);
      g.fillRect(0, 0, S * 0.04, S * 0.03);

      const texture = new THREE.CanvasTexture(canvas);
      texture.anisotropy = 4;
      return texture;
    });
  }
  const pick2 = (list, i) => list[i % list.length];
  const SKIN_UV = [0.012, 0.99];

  const faceMaterial = look => {
    const texture = faceTexture(look);
    return cached(`human|facemat|${texture.uuid}`,
      () => new THREE.MeshStandardMaterial({map: texture, roughness: 0.62, metalness: 0}));
  };

  // testa scolpita con orecchie (unica mesh)
  function headGeometry(female) {
    return cached(`human|head|${female}`, () => {
      const columns = 57, rows = 52;
      const ys = [];
      // righe più fitte nella zona di occhi, naso e bocca
      const density = y => 1 + 1.9 * gauss((y + 0.035) / 0.052);
      const cumulative = [0];
      for (let i = 1; i <= 200; i++) {
        const y = HEAD_LOW + (HEAD_HIGH - HEAD_LOW) * (i - 0.5) / 200;
        cumulative.push(cumulative[i - 1] + density(y));
      }
      for (let r = 0; r < rows; r++) {
        const goal = r / (rows - 1) * cumulative[200];
        let i = 0;
        while (i < 199 && cumulative[i + 1] < goal) i++;
        const k = (goal - cumulative[i]) / (cumulative[i + 1] - cumulative[i]);
        ys.push(HEAD_LOW + (HEAD_HIGH - HEAD_LOW) * (i + clamp01(k)) / 200);
      }
      const skull = grid(rows, columns, (i, j) => {
        const t = -Math.PI + j / (columns - 1) * Math.PI * 2;
        const [x, y, z] = headPoint(ys[i], t, female);
        const [u, v] = headUV(ys[i], t);
        return [x, y, z, null, u, v];
      }, true);
      // sotto il mento
      const chin = grid(2, columns, (i, j) => {
        const t = -Math.PI + j / (columns - 1) * Math.PI * 2;
        if (i) { const [x, y, z] = headPoint(HEAD_LOW, t, female); return [x, y, z, null, SKIN_UV[0], SKIN_UV[1]]; }
        return [0, HEAD_LOW + 0.004, 0.05, null, SKIN_UV[0], SKIN_UV[1]];
      }, true);

      const ears = [];
      [-1, 1].forEach(s => {
        const rim = new THREE.TorusGeometry(0.0158, 0.0058, 8, 18);
        rim.scale(1, 1.55, 1);
        rim.rotateY(Math.PI / 2 - s * 0.35);
        rim.translate(s * 0.0805, -0.006, -0.012);
        const bowl = new THREE.SphereGeometry(0.017, 10, 8);
        bowl.scale(0.28, 1.45, 0.9);
        bowl.translate(s * 0.078, -0.006, -0.012);
        [rim, bowl].forEach(e => {
          const uv = e.attributes.uv;
          for (let i = 0; i < uv.count; i++) uv.setXY(i, SKIN_UV[0], SKIN_UV[1]);
          ears.push(e);
        });
      });
      const merged = ActorKit.merge([skull, chin, ...ears]);
      if (female) merged.scale(0.97, 0.985, 0.975);
      return merged;
    });
  }

  // palpebre: invisibili, compaiono per un attimo quando batte le ciglia
  function lidGeometry(female, skin) {
    return cached(`human|lids|${female}|${skin}`, () => fuse([-1, 1].map(s => {
      const columns = 9, rows = 6;
      return [grid(rows, columns, (i, j) => {
        const k = j / (columns - 1), v = i / (rows - 1);
        const x = s < 0 ? lerp(-0.048, -0.0145, k) : lerp(0.0145, 0.048, k);
        const arc = Math.pow(Math.sin(Math.PI * k), 0.6);
        const y = lerp(0.0075 - 0.0078 * arc, 0.0075 + 0.0102 * arc, v);
        const z = frontZ(x, y, female) + 0.0016;
        const color = i === 0 ? 0x2a1a12 : shade(skin, i === 1 ? 0.84 : 0.93);
        return [x, y, z, color];
      }, false)];
    })));
  }

  // ===================================================================
  // 4. CAPELLI, BARBA, CAPPELLI, OCCHIALI
  // ===================================================================
  const HAIR_SPEC = {
    buzz: {side: 0.0025, top: 0.004, rough: 0.0008},
    short: {side: 0.007, top: 0.016, rough: 0.0028},
    side: {side: 0.008, top: 0.022, rough: 0.0022, part: true},
    slick: {side: 0.007, top: 0.018, rough: 0.0014},
    curly: {side: 0.016, top: 0.030, rough: 0.009},
    afro: {side: 0.040, top: 0.048, rough: 0.008},
    balding: {side: 0.006, top: 0.001, rough: 0.0016},
    long: {side: 0.015, top: 0.018, rough: 0.0022, length: -0.245},
    wavy: {side: 0.018, top: 0.022, rough: 0.004, length: -0.225, wave: 0.009},
    bob: {side: 0.019, top: 0.020, rough: 0.002, length: -0.122},
    ponytail: {side: 0.009, top: 0.013, rough: 0.002, tail: true},
    bun: {side: 0.008, top: 0.012, rough: 0.002, bun: true},
    pixie: {side: 0.009, top: 0.020, rough: 0.004}
  };

  function hairGeometry(style, female, color) {
    return cached(`human|hair|${style}|${female}|${color}`, () => {
      const spec = HAIR_SPEC[style] || HAIR_SPEC.short;
      const columns = 49, rows = 15;
      const strand = (j, i) => shade(color, 0.84 + 0.34 * hash(j * 7.13 + Math.floor(i / 4) * 3.7) + (i % 5) * 0.012);
      const pieces = [];

      const cap = grid(rows, columns, (i, j) => {
        const t = -Math.PI + j / (columns - 1) * Math.PI * 2;
        const low = hairline(t, style, female);
        const high = style === 'balding' ? 0.074 : HEAD_HIGH;
        const v = i / (rows - 1);
        const y = lerp(low, high, v);
        const edge = smooth(v / (spec.side > 0.02 ? 0.22 : 0.3));
        let thick = lerp(spec.side, spec.top, smooth((y - 0.02) / 0.09));
        if (style === 'balding') thick = spec.side * smooth((0.074 - y) / 0.03);
        if (spec.part) thick *= t > 0.45 || t < -2 ? 0.75 : 1 + 0.25 * gauss((t + 0.2) / 0.8);
        const wrapped = j === columns - 1 ? 0 : j;
        const noise = (hash(wrapped * 12.9 + i * 4.1) - 0.5) * 2 * spec.rough;
        const [x, py, z] = headPoint(y, t, female, 0.0012 + thick * edge + noise * edge);
        return [x, py, z, strand(wrapped, i)];
      }, true);
      pieces.push([cap]);

      if (spec.length) {
        // ciocche che scendono su nuca e spalle
        const n = 15, start = 0.085;
        pieces.push([grid(n, columns, (i, j) => {
          const k = j / (columns - 1);
          const a = lerp(1.12, Math.PI * 2 - 1.12, k);          // lati e dietro
          const v = 1 - i / (n - 1);                            // 0 = radice, 1 = punte
          const y = lerp(start, spec.length, v) + (hash(j * 3.3) - 0.5) * 0.02 * v;
          const side = Math.abs(Math.sin(a));
          const {w, back, front} = profileAt(Math.max(-0.02, Math.min(start, y)), female);
          const spread = spec.side * 0.8 + 0.006 + v * (spec.length < -0.15 ? 0.014 : 0.008);
          const wave = spec.wave ? Math.sin(y * 75 + a * 3) * spec.wave * v : 0;
          const curtain = smooth(v * 2);
          const x = Math.sin(a) * (w + spread + wave);
          const cz = (front + back) / 2;
          let z = cz + Math.cos(a) * ((front - back) / 2 + spread + wave);
          if (y < -0.09) z -= (-0.09 - y) * 0.28 * curtain * (1 - side * 0.7);   // poggia sulla schiena
          return [x, y, z, strand(j, n - i)];
        }, false)]);
      }
      if (spec.bun) {
        const bun = new THREE.SphereGeometry(0.043, 16, 12);
        bun.scale(1, 0.92, 0.9);
        bun.translate(0, 0.055, -0.125);
        pieces.push([bun, shade(color, 0.93)]);
      }
      if (spec.tail) {
        pieces.push([loft([
          [-0.21, 0.004, 0.004, shade(color, 1.1), -0.135], [-0.15, 0.022, 0.018, shade(color, 0.96), -0.148],
          [-0.07, 0.032, 0.027, color, -0.152], [0.0, 0.030, 0.026, shade(color, 0.9), -0.138],
          [0.052, 0.018, 0.018, shade(color, 0.8), -0.112]
        ], 12)]);
        const band = new THREE.TorusGeometry(0.019, 0.005, 6, 14);
        band.rotateX(Math.PI / 2 - 0.85);
        band.translate(0, 0.045, -0.117);
        pieces.push([band, 0x1c1c22]);
      }
      return fuse(pieces);
    });
  }

  // lembo di superficie sopra la testa, fra due quote che variano con l'angolo
  function headPatch(t0, t1, low, high, thick, color, female, columns = 29, rows = 9) {
    return grid(rows, columns, (i, j) => {
      const t = lerp(t0, t1, j / (columns - 1));
      const v = i / (rows - 1);
      const y = lerp(low(t), high(t), v);
      const edge = Math.min(1, Math.sin(Math.PI * clamp01(v * 0.86 + 0.07)) * 2,
        Math.sin(Math.PI * clamp01(j / (columns - 1) * 0.9 + 0.05)) * 2.5);
      const grain = 0.82 + 0.36 * hash(i * 17.3 + j * 5.9);
      const [x, py, z] = headPoint(y, t, female, 0.0006 + thick * edge * (0.75 + 0.5 * hash(j * 9.1 + i * 2.3)));
      return [x, py, z, shade(color, grain)];
    }, false);
  }

  function beardGeometry(style, color) {
    return cached(`human|beard|${style}|${color}`, () => {
      const pieces = [];
      const moustache = () => {
        [-1, 1].forEach(s => {
          const points = [];
          pieces.push([grid(4, 10, (i, j) => {
            const k = j / 9, x = s * k * 0.029;
            const xx = s < 0 ? s * (1 - k) * 0.029 : x;
            const out = Math.abs(xx) / 0.029;
            const y = lerp(-0.0625 - out * out * 0.006, -0.0515 - out * out * 0.011, i / 3);
            const bulge = Math.sin(Math.PI * clamp01(i / 3 * 0.8 + 0.1)) * 0.005 * (1 - out * 0.6);
            points.push(1);
            return [xx, y, frontZ(xx, y, false) + 0.001 + bulge, shade(color, 0.8 + 0.35 * hash(i * 3.1 + j * 7.7))];
          }, false)]);
        });
      };
      if (style === 'moustache') moustache();
      else if (style === 'goatee') {
        moustache();
        const edge = frontParam(0.028, -0.09, false);
        pieces.push([headPatch(-edge, edge, () => HEAD_LOW, () => -0.083, 0.008, color, false, 15, 7)]);
      } else {
        moustache();
        const limit = t => {
          const a = Math.abs(t);
          return a < 0.55 ? -0.082 : a < 0.95 ? lerp(-0.082, -0.05, (a - 0.55) / 0.4) : lerp(-0.05, 0.002, (a - 0.95) / 0.95);
        };
        const low = t => Math.abs(t) < 1.2 ? HEAD_LOW : lerp(HEAD_LOW, -0.07, smooth((Math.abs(t) - 1.2) / 0.7));
        pieces.push([headPatch(-1.9, 1.9, low, limit, 0.010, color, false, 43, 9)]);
      }
      return fuse(pieces);
    });
  }

  // berretti: cupola appoggiata sulla testa (con visiera per il cappellino)
  function hatGeometry(style, female, color) {
    return cached(`human|hat|${style}|${female}|${color}`, () => {
      const columns = 41, rows = 11;
      const beanie = style === 'beanie';
      const low = t => beanie ? lerp(0.066, 0.02, smooth(Math.abs(t) / 2.4)) : lerp(0.072, 0.035, smooth(Math.abs(t) / 2.4));
      const pieces = [[grid(rows, columns, (i, j) => {
        const t = -Math.PI + j / (columns - 1) * Math.PI * 2;
        const v = i / (rows - 1);
        const y = lerp(low(t), HEAD_HIGH, v);
        const fold = beanie && v < 0.24 ? 0.005 : 0;
        const rib = beanie ? (j % 2) * 0.0012 : 0;
        const [x, py, z] = headPoint(y, t, female, (beanie ? 0.017 : 0.019) + fold + rib);
        return [x, py, z, fold ? shade(color, 0.82) : color];
      }, true)]];
      if (!beanie) {
        const brim = grid(4, 17, (i, j) => {
          const a = lerp(-1.05, 1.05, j / 16), k = i / 3;
          const t = frontParam(Math.sin(a) * 0.06, 0.07, female);
          const [bx, , bz] = headPoint(low(t) + 0.004, t, female, 0.017);
          const reach = k * 0.068 * Math.cos(a * 1.15);
          return [bx * (1 + k * 0.12), low(t) + 0.004 - k * k * 0.012 - Math.abs(a) * 0.004 * k, bz + reach,
            shade(color, 0.88)];
        }, false);
        pieces.push([brim]);
        pieces.push([ball(0.008, 0, HEAD_HIGH + 0.018, -0.015), shade(color, 1.25)]);
      }
      return fuse(pieces);
    });
  }

  function glassesGeometry(female, dark) {
    return cached(`human|glasses|${female}|${dark}`, () => {
      const frame = dark ? 0x121316 : 0x2a2420;
      const z = frontZ(0.031, 0.008, female) + 0.022;
      const pieces = [];
      [-1, 1].forEach(s => {
        const rim = new THREE.TorusGeometry(0.0195, 0.0019, 6, 24);
        rim.scale(1.15, 0.82, 1);
        rim.translate(s * 0.0325, 0.006, z);
        pieces.push([rim, frame]);
        if (dark) {
          const lens = new THREE.CircleGeometry(0.0195, 20);
          lens.scale(1.15, 0.82, 1);
          lens.translate(s * 0.0325, 0.006, z - 0.0005);
          pieces.push([lens, 0x14181f]);
        }
        const temple = 0.112 + z - 0.1;
        pieces.push([box(0.0028, 0.0028, temple, s * 0.0815, 0.011, z - temple / 2), frame]);
        pieces.push([box(0.03, 0.0028, 0.0028, s * 0.069, 0.011, z - 0.001), frame]);
        pieces.push([box(0.0028, 0.022, 0.0028, s * 0.082, 0.001, -0.02), frame]);
      });
      pieces.push([box(0.022, 0.0028, 0.0028, 0, 0.012, z), frame]);
      return fuse(pieces);
    });
  }

  // testa completa (gruppo con origine al centro del cranio)
  function buildHead(look) {
    const female = look.sex === 'f';
    const head = new THREE.Group();
    head.position.set(0, HEAD, 0.006);
    mesh(head, headGeometry(female), faceMaterial(look));
    const lids = mesh(head, lidGeometry(female, look.skin), smoothMat(0.62), false);
    lids.visible = false;

    let style = look.hairStyle;
    if (style !== 'bald') {
      // sotto un cappello restano solo nuca e basette
      if (look.hat && !['long', 'wavy', 'bob', 'ponytail'].includes(style)) style = 'buzz';
      mesh(head, hairGeometry(style, female, look.hair), smoothMat(0.56, 0.04, THREE.DoubleSide));
    }
    if (look.hat) mesh(head, hatGeometry(look.hat, female, look.hatColor), cloth(0.92));
    if (!female && ['moustache', 'goatee', 'full'].includes(look.beard)) {
      mesh(head, beardGeometry(look.beard, look.hair), smoothMat(0.85, 0, THREE.DoubleSide), false);
    }
    if (look.glasses || look.sunglasses) {
      mesh(head, glassesGeometry(female, look.sunglasses), smoothMat(0.25, 0.4, THREE.DoubleSide), false);
    }
    return {head, lids};
  }

  // ===================================================================
  // 5. CORPO
  // ===================================================================
  // sezioni del busto: [y, mezza larghezza, mezza profondità, centro z]
  const TORSO_M = [
    [0.862, 0.016, 0.040, 0], [0.894, 0.096, 0.076, 0], [0.940, 0.156, 0.098, 0], [0.990, 0.162, 0.110, 0], [1.065, 0.147, 0.101, 0.002],
    [1.140, 0.141, 0.098, 0.004], [1.235, 0.157, 0.108, 0.006], [1.335, 0.177, 0.122, 0.008],
    [1.420, 0.197, 0.118, 0.003], [1.478, 0.205, 0.102, -0.004], [1.522, 0.184, 0.086, -0.008],
    [1.560, 0.128, 0.073, -0.008], [1.592, 0.064, 0.060, 0]
  ];
  const TORSO_F = [
    [0.862, 0.016, 0.040, 0], [0.894, 0.098, 0.080, -0.002], [0.940, 0.162, 0.102, -0.004], [0.990, 0.168, 0.110, -0.004],
    [1.070, 0.138, 0.093, 0], [1.140, 0.116, 0.084, 0.004], [1.235, 0.129, 0.092, 0.006],
    [1.335, 0.150, 0.104, 0.008], [1.415, 0.166, 0.100, 0.004], [1.476, 0.175, 0.088, -0.004],
    [1.518, 0.154, 0.074, -0.008], [1.556, 0.102, 0.062, -0.008], [1.590, 0.052, 0.052, 0]
  ];

  function torsoShape(look) {
    const female = look.sex === 'f';
    const profile = female ? TORSO_F : TORSO_M;
    const k = look.build === 'slim' ? 0.92 : look.build === 'heavy' ? 1.13 : 1;
    const heavy = look.build === 'heavy';
    const at = y => {
      let i = 0;
      while (i < profile.length - 2 && y > profile[i + 1][0]) i++;
      const a = profile[i], b = profile[i + 1];
      const t = clamp01((y - a[0]) / (b[0] - a[0]));
      const neckFree = smooth((1.59 - y) / 0.06);       // il collo non si allarga
      const wide = lerp(1, k, neckFree);
      return {w: lerp(a[1], b[1], t) * wide, d: lerp(a[2], b[2], t) * wide, cz: lerp(a[3], b[3], t)};
    };
    // angolo 0 = davanti; grow = distanza dalla pelle
    const surf = (y, angle, grow = 0) => {
      const {w, d, cz} = at(y);
      const s = Math.sin(angle), c = Math.cos(angle);
      const x = Math.sign(s) * Math.pow(Math.abs(s), 0.86) * (w + grow);
      let z = cz + Math.sign(c) * Math.pow(Math.abs(c), 0.86) * (d + grow);
      if (c > 0) {
        if (female) z += 0.022 * gauss((y - 1.318) / 0.052) * gauss((Math.abs(x) - 0.062) / 0.048) * smooth(c * 2);
        if (heavy) z += 0.042 * gauss((y - 1.10) / 0.085) * c;
      }
      return [x, y, z];
    };
    const angleFor = (x, y) => Math.asin(Math.max(-1, Math.min(1, x / at(y).w)));
    const front = (x, y, grow = 0) => surf(y, angleFor(x, y), grow)[2];
    return {at, surf, front, female, k};
  }

  // fascia chiusa attorno al busto fra le quote indicate; color(y) per riga
  function torsoShell(shape, ys, color, grow = 0, segments = 30) {
    return grid(ys.length, segments + 1, (i, j) => {
      const y = ys[i], a = -Math.PI + j / segments * Math.PI * 2;
      const p = shape.surf(y, a, grow);
      return [p[0], p[1], p[2], color(y, i), j / segments * 8 + 0.1, y * 6 + 0.1];
    }, true);
  }

  // pannello sul davanti (o dietro) fra due angoli che variano con la quota
  function torsoPanel(shape, ys, from, to, color, grow, segments = 8) {
    return grid(ys.length, segments + 1, (i, j) => {
      const y = ys[i];
      const a = lerp(from(y), to(y), j / segments);
      const p = shape.surf(y, a, grow);
      return [p[0], p[1], p[2], color, a * 1.3 + 3, y * 6 + 0.1];
    }, false);
  }

  const span = (a, b, n) => Array.from({length: n + 1}, (_, i) => lerp(a, b, i / n));

  // i busti sono moltissimi (ogni vestito è diverso): si tengono solo gli ultimi.
  // dispose() libera la scheda video; se uno è ancora in scena viene ricaricato.
  const TORSO_LIMIT = 160;
  const torsos = new Map();
  function recentTorso(key, factory) {
    let geometry = torsos.get(key);
    if (geometry) torsos.delete(key);
    else geometry = factory();
    torsos.set(key, geometry);
    if (torsos.size > TORSO_LIMIT) {
      const [oldest, old] = torsos.entries().next().value;
      torsos.delete(oldest);
      old.dispose();
    }
    return geometry;
  }

  function torsoGeometry(look) {
    const extra = look.top === 'jacket' ? `${look.jacketColor}|${look.innerColor}`
      : look.top === 'suit' ? look.tieColor : look.stripes ? 'righe' : '';
    const key = `human|torso|${look.sex}|${look.build}|${look.top}|${look.topColor}|${look.bottom}|${look.pants}|` +
      `${extra}|${look.skin}`;
    return recentTorso(key, () => {
      const shape = torsoShape(look);
      const female = shape.female;
      const skin = look.skin;
      const top = look.top;
      const dress = top === 'dress';
      const main = top === 'jacket' ? look.jacketColor : look.topColor;
      const lower = dress ? main : look.pants;
      const tucked = top === 'shirt' || top === 'suit' || (top === 'blouse' && look.bottom !== 'jeans');
      const hem = dress ? 1.07 : tucked ? 1.055 : top === 'jacket' ? 0.985 : 1.01;
      const pieces = [];

      // bacino e pantaloni
      const lowYs = [0.862, 0.878, 0.894, 0.915, ...span(0.940, hem, 3)];
      pieces.push([seamless(torsoShell(shape, lowYs, () => lower), y => y < 0.97 ? 0.85 : 0)]);
      // parte alta
      const upperYs = [...span(hem, 1.42, 12), 1.455, 1.482, 1.505, 1.528, 1.546, 1.562, 1.577, 1.59];
      pieces.push([torsoShell(shape, upperYs, (y, i) => {
        if (look.stripes && y > 1.1 && y < 1.44 && Math.floor(i / 2) % 2) return mix(main, 0xf4f1ea, 0.62);
        return i === 0 ? shade(main, 0.82) : main;
      }, 0.0035)]);

      // cintura
      if (tucked && !dress && look.bottom !== 'skirt') {
        pieces.push([torsoShell(shape, [1.035, 1.072], () => 0x2a1d15, 0.006)]);
        pieces.push([box(0.036, 0.03, 0.008, 0, 1.053, shape.front(0, 1.053, 0.01)), 0xb9a35e]);
      }

      // collo
      const neck = female ? 0.046 : 0.056;
      const nk = look.build === 'heavy' ? 1.18 : 1;
      pieces.push([loft([
        [1.52, neck * 1.22 * nk, neck * 1.12 * nk, {skin}, 0], [1.565, neck * 1.04 * nk, neck * 1.02 * nk, {skin}, 0.002],
        [1.61, neck * nk, neck * nk, {skin}, 0.008], [1.665, neck * 1.02 * nk, neck * 1.04 * nk, {skin}, 0.014]
      ], 14)]);

      const dot = (x, y, grow, r, color) => pieces.push([ball(r, x, y, shape.front(x, y, grow)), color]);
      const neckline = (color, radius, tube, y = 1.578) => {
        const ring = new THREE.TorusGeometry(radius * nk, tube, 6, 28);
        ring.rotateX(Math.PI / 2 + 0.2);
        ring.translate(0, y, 0.004);
        pieces.push([ring, color]);
      };
      // punte del colletto
      const collar = color => {
        [-1, 1].forEach(s => {
          const g = new THREE.BufferGeometry();
          const z = shape.front(0.03, 1.55, 0.016);
          const a = [s * 0.008, 1.588, 0.056 * nk], b = [s * 0.056 * nk, 1.585, 0.038];
          const c = [s * 0.058, 1.522, shape.front(s * 0.058, 1.522, 0.012)], d = [s * 0.012, 1.552, Math.max(z, 0.064)];
          const quad = s > 0 ? [a, d, b, b, d, c] : [a, b, d, b, c, d];
          g.setAttribute('position', new THREE.Float32BufferAttribute(quad.flat(), 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0.02), 2));
          g.computeVertexNormals();
          pieces.push([g, color]);
        });
      };

      if (top === 'tshirt' || dress) {
        if (!female) neckline(shade(main, 0.75), neck * 1.12, 0.0042, 1.579);
        if (female) {
          pieces.push([torsoPanel(shape, span(1.505, 1.578, 5),
            y => -0.05 - (y - 1.505) * 8, y => 0.05 + (y - 1.505) * 8, skin, 0.0055)]);
        }
      } else if (top === 'sweater') {
        neckline(shade(main, 0.85), neck * 1.12, 0.0085, 1.578);
        pieces.push([torsoShell(shape, [hem, hem + 0.045], () => shade(main, 0.82), 0.008)]);
      } else if (top === 'hoodie') {
        neckline(shade(main, 0.9), 0.064, 0.016, 1.565);
        const hood = new THREE.SphereGeometry(0.095, 18, 10, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.72);
        hood.scale(1.1, 0.95, 0.55);
        hood.translate(0, 1.50, -0.112);
        pieces.push([hood, shade(main, 0.92)]);
        pieces.push([torsoPanel(shape, span(1.06, 1.18, 4), () => -0.82, () => 0.82, shade(main, 0.86), 0.01)]);
        [-1, 1].forEach(s => {
          pieces.push([cyl(0.0045, 0.0045, 0.15, s * 0.028, 1.47, shape.front(s * 0.028, 1.47, 0.012), -0.12), 0xe8e6e0]);
        });
        pieces.push([torsoShell(shape, [hem, hem + 0.045], () => shade(main, 0.82), 0.008)]);
      } else if (top === 'shirt' || top === 'blouse') {
        pieces.push([torsoPanel(shape, span(1.50, 1.585, 5),
          y => -0.02 - (y - 1.50) * 5.5, y => 0.02 + (y - 1.50) * 5.5, skin, 0.0055)]);
        collar(mix(main, 0xffffff, 0.18));
        pieces.push([torsoPanel(shape, span(hem, 1.50, 14), () => -0.085, () => 0.085, shade(main, 0.9), 0.0052, 2)]);
        span(hem + 0.04, 1.46, 5).forEach(y => dot(0, y, 0.0075, 0.0065, 0xf0ede4));
        if (top === 'shirt') dot(-0.075, 1.36, 0.004, 0.004, shade(main, 0.6));
      } else if (top === 'jacket') {
        const open = y => 0.09 + smooth((y - 1.08) / 0.45) * 0.36;
        pieces.push([torsoPanel(shape, span(hem, 1.56, 16), y => -open(y), open, look.innerColor, 0.0055)]);
        pieces.push([torsoPanel(shape, span(1.535, 1.586, 4),
          y => -0.02 - (y - 1.535) * 8, y => 0.02 + (y - 1.535) * 8, skin, 0.0075)]);
        [-1, 1].forEach(s => {
          const edge = y => s * open(y);
          const wide = y => s * (open(y) + 0.06 + smooth((y - 1.2) / 0.25) * 0.2 * smooth((1.57 - y) / 0.05));
          pieces.push([torsoPanel(shape, span(hem, 1.565, 16), s < 0 ? wide : edge, s < 0 ? edge : wide,
            shade(main, 1.18), 0.0095, 3)]);
          pieces.push([box(0.062, 0.008, 0.012, s * 0.095, 1.13, shape.front(s * 0.095, 1.13, 0.006), 0, s * 0.5, 0),
            shade(main, 0.62)]);
        });
        collar(shade(main, 1.12));
      } else if (top === 'suit') {
        const open = y => 0.02 + smooth((y - 1.22) / 0.34) * 0.4;
        pieces.push([torsoPanel(shape, span(1.22, 1.575, 12), y => -open(y), open, 0xf1f0ec, 0.0055)]);
        collar(0xf6f5f1);
        const tie = y => y > 1.54 ? 0.075 : lerp(0.115, 0.055, clamp01((y - 1.22) / 0.3));
        pieces.push([torsoPanel(shape, span(1.225, 1.562, 12), y => -tie(y), tie, look.tieColor, 0.0095, 2)]);
        pieces.push([ball(0.012, 0, 1.556, shape.front(0, 1.556, 0.012)), look.tieColor]);
        [-1, 1].forEach(s => {
          const edge = y => s * (open(y) + 0.0);
          const wide = y => s * (open(y) + 0.02 + smooth((y - 1.22) / 0.2) * 0.3 * smooth((1.58 - y) / 0.07));
          pieces.push([torsoPanel(shape, span(1.2, 1.57, 12), s < 0 ? wide : edge, s < 0 ? edge : wide,
            shade(main, 1.2), 0.0105, 3)]);
          pieces.push([box(0.07, 0.006, 0.012, s * 0.095, 1.12, shape.front(s * 0.095, 1.12, 0.006), 0, s * 0.5, 0),
            shade(main, 0.6)]);
        });
        dot(0, 1.19, 0.007, 0.009, 0x15161a);
        dot(0, 1.11, 0.007, 0.009, 0x15161a);
        pieces.push([box(0.042, 0.008, 0.01, -0.095, 1.385, shape.front(-0.095, 1.385, 0.008), 0, -0.45, 0), 0xf1f0ec]);
      }

      return fuse(pieces);
    });
  }

  function skirtGeometry(look) {
    return cached(`human|skirt|${look.build}|${look.pants}`, () => {
      const k = look.build === 'slim' ? 0.93 : look.build === 'heavy' ? 1.12 : 1;
      const c = look.pants;
      return loft([
        [0.565, 0.190 * k, 0.168 * k, shade(c, 0.84), 0.002], [0.585, 0.188 * k, 0.166 * k, c, 0.002],
        [0.72, 0.182 * k, 0.142 * k, c, 0], [0.87, 0.180 * k, 0.122 * k, c, -0.003],
        [0.96, 0.175 * k, 0.118 * k, c, -0.004], [1.075, 0.141 * k, 0.099 * k, c, 0],
        [1.09, 0.134 * k, 0.092 * k, shade(c, 0.8), 0.001]
      ], 28);
    });
  }

  function bagGeometry(look) {
    return cached(`human|bag|${look.bag}|${look.bagColor}|${look.sex}|${look.build}`, () => {
      const shape = torsoShape(look);
      const c = look.bagColor;
      const pieces = [];
      const strap = (from, to, grow) => {
        // tracolla che segue il busto, davanti e dietro
        [1, -1].forEach(face => {
          pieces.push([grid(13, 2, (i, j) => {
            const k = i / 12;
            const y = lerp(from.y, to.y, k), x = lerp(from.x, to.x, k) + (j - 0.5) * 0.032 * face;
            const angle = Math.asin(Math.max(-1, Math.min(1, x / shape.at(y).w)));
            const p = shape.surf(y, face > 0 ? angle : Math.PI - angle, grow);
            return [p[0], p[1], p[2], shade(c, 0.75)];
          }, false)]);
        });
      };
      const rounded = (w, h, d, x, y, z, color) => {
        const g = new THREE.SphereGeometry(0.5, 16, 12);
        const p = g.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const squash = v => Math.sign(v) * Math.pow(Math.abs(v * 2), 0.45) / 2;
          p.setXYZ(i, squash(p.getX(i)) * w + x, squash(p.getY(i)) * h + y, squash(p.getZ(i)) * d + z);
        }
        g.computeVertexNormals();
        pieces.push([g, color]);
      };
      if (look.bag === 'backpack') {
        const z = -(shape.at(1.3).d + 0.062);
        rounded(0.26, 0.34, 0.135, 0, 1.28, z, c);
        rounded(0.19, 0.15, 0.06, 0, 1.20, z - 0.072, shade(c, 0.8));
        [-1, 1].forEach(s => strap({x: s * 0.085, y: 1.548}, {x: s * 0.125, y: 1.20}, 0.016));
      } else {
        const x = shape.at(1.02).w + 0.028;
        rounded(0.075, 0.20, 0.25, x + 0.012, 1.01, -0.015, c);
        rounded(0.02, 0.09, 0.19, x + 0.05, 1.05, -0.015, shade(c, 0.82));
        strap({x: -0.115, y: 1.545}, {x: shape.at(1.08).w * 0.98, y: 1.08}, 0.019);
      }
      return fuse(pieces);
    });
  }

  // mano con quattro dita leggermente piegate e pollice (origine al centro del palmo)
  function handGeometry(side, female) {
    return cached(`human|hand|${side}|${female}`, () => {
      const inward = -side;            // verso la gamba
      const list = [];
      list.push(loft([
        [-0.038, 0.0135, 0.038, undefined, 0.002], [-0.012, 0.0165, 0.041, undefined, 0.002],
        [0.018, 0.018, 0.036, undefined, 0], [0.040, 0.019, 0.026, undefined, 0], [0.052, 0.012, 0.016, undefined, 0]
      ], 12));
      const finger = (z, length, radius) => {
        const bend = 0.22;
        const x1 = Math.sin(bend) * length * 0.55 * inward, y1 = -0.034 - Math.cos(bend) * length * 0.55;
        const x2 = x1 + Math.sin(bend * 2.6) * length * 0.45 * inward, y2 = y1 - Math.cos(bend * 2.6) * length * 0.45;
        const segment = (ax, ay, bx, by, r0, r1) => {
          const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
          const g = new THREE.CylinderGeometry(r1, r0, len, 7, 1, true);
          g.rotateZ(Math.atan2(dy, dx) - Math.PI / 2);
          g.translate((ax + bx) / 2, (ay + by) / 2, z);
          list.push(g);
        };
        segment(0, -0.032, x1, y1, radius, radius * 0.92);
        segment(x1, y1, x2, y2, radius * 0.92, radius * 0.75);
        list.push(ball(radius * 0.93, x1, y1, z));
        list.push(ball(radius * 0.76, x2, y2, z));
      };
      finger(0.027, 0.062, 0.0098);
      finger(0.0075, 0.069, 0.0102);
      finger(-0.012, 0.064, 0.0098);
      finger(-0.0295, 0.050, 0.0086);
      const thumb = (ax, ay, az, bx, by, bz, r0, r1) => {
        const a = new THREE.Vector3(ax * inward, ay, az), b = new THREE.Vector3(bx * inward, by, bz);
        const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 8, 1, true);
        g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion()
          .setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize())));
        g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        list.push(g, ball(r1, b.x, b.y, b.z));
      };
      thumb(0.004, 0.022, 0.026, 0.012, -0.012, 0.050, 0.015, 0.011);
      thumb(0.012, -0.012, 0.050, 0.020, -0.044, 0.053, 0.011, 0.0085);
      const g = ActorKit.merge(list);
      if (female) g.scale(0.86, 0.92, 0.86);
      return g;
    });
  }

  const limbScale = look => ({slim: 0.9, average: 1, heavy: 1.18}[look.build]) * (look.sex === 'f' ? 0.87 : 1);

  function upperArmGeometry(look, sleeveColor, short) {
    const k = limbScale(look);
    return cached(`human|upperarm|${k}|${sleeveColor}|${short}|${look.skin}`, () => {
      const skin = {skin: look.skin};
      const ring = (y, r, color, extra = 0) => [y, r * k + extra, r * k * 1.04 + extra, color, 0];
      const c = sleeveColor;
      const end = short ? skin : c, e = short ? 0 : 0.004;
      // il fondo è arrotondato e resta dentro l'avambraccio
      const rings = [[-UPPER_ARM - 0.03, 0.001, 0.001, end, 0], ring(-UPPER_ARM - 0.022, 0.027, end, e),
        ring(-UPPER_ARM - 0.006, 0.0372, end, e), ring(-UPPER_ARM + 0.012, 0.0378, end, e)];
      if (short) {
        rings.push(ring(-0.25, 0.040, skin), ring(-0.165, 0.045, skin), ring(-0.165, 0.045, shade(c, 0.8), 0.007),
          ring(-0.15, 0.047, c, 0.006), ring(-0.08, 0.051, c, 0.005));
      } else {
        rings.push(ring(-0.25, 0.042, c, 0.004), ring(-0.16, 0.048, c, 0.004), ring(-0.08, 0.051, c, 0.004));
      }
      rings.push(ring(-0.025, 0.052, c, 0.003), ring(0.008, 0.043, c, 0.002), ring(0.028, 0.028, c),
        [0.038, 0.001, 0.001, c, 0]);
      return seamless(loft(rings, 14), y => y < -UPPER_ARM + 0.07 ? 0.92 : 0);
    });
  }

  function foreArmGeometry(look, sleeveColor, short) {
    const k = limbScale(look);
    return cached(`human|forearm|${k}|${sleeveColor}|${short}|${look.skin}`, () => {
      const skin = {skin: look.skin};
      const c = sleeveColor;
      const ring = (y, rx, rz, color, extra = 0) => [y, rx * k + extra, rz * k + extra, color, 0];
      const joint = short ? skin : c, e = short ? 0 : 0.0032;
      const elbow = [ring(-0.04, 0.039, 0.041, joint, e), ring(-0.012, 0.0366, 0.0374, joint, e),
        ring(0.012, 0.030, 0.031, joint, e), [0.028, 0.001, 0.001, joint, 0]];
      let rings;
      if (short) {
        rings = [ring(-FORE_ARM + 0.035, 0.022, 0.030, skin), ring(-0.19, 0.027, 0.033, skin),
          ring(-0.10, 0.038, 0.042, skin), ...elbow];
      } else {
        rings = [ring(-FORE_ARM + 0.035, 0.022, 0.030, skin), ring(-FORE_ARM + 0.06, 0.024, 0.031, skin),
          ring(-FORE_ARM + 0.052, 0.031, 0.037, shade(c, 0.74), 0.004), ring(-FORE_ARM + 0.078, 0.032, 0.038, shade(c, 0.74), 0.004),
          ring(-FORE_ARM + 0.078, 0.032, 0.038, c, 0.002), ring(-0.11, 0.040, 0.044, c, 0.003), ...elbow];
      }
      return seamless(loft(rings, 14), y => y > -0.07 ? 0.92 : 0);
    });
  }

  function thighGeometry(look, legStyle) {
    const k = limbScale(look) * (look.sex === 'f' ? 1.08 : 1);
    const bare = legStyle === 'long' ? '' : look.skin;
    return cached(`human|thigh|${k}|${look.pants}|${legStyle}|${bare}`, () => {
      const c = look.pants, skin = {skin: look.skin};
      const ring = (y, r, color, extra = 0, depth = 1.06) => [y, r * k + extra, r * k * depth + extra, color, 0];
      // in alto la coscia si allarga davanti e dietro fino a fondersi col bacino
      const top = (color, e) => [ring(-0.20, 0.068, color, e, 1.08), ring(-0.09, 0.075, color, e * 0.7, 1.18),
        ring(-0.01, 0.070, color, e * 0.4, 1.34), ring(0.03, 0.046, color, 0, 1.4), [0.042, 0.001, 0.001, color, 0]];
      const knee = (color, e) => [[-THIGH - 0.032, 0.001, 0.001, color, 0], ring(-THIGH - 0.022, 0.034, color, e),
        ring(-THIGH - 0.006, 0.0488, color, e), ring(-THIGH + 0.015, 0.0498, color, e)];
      let rings;
      if (legStyle === 'long') {
        rings = [...knee(c, 0.008), ring(-0.34, 0.055, c, 0.007), ...top(c, 0.006)];
      } else if (legStyle === 'shorts') {
        rings = [...knee(skin, 0), ring(-0.33, 0.058, skin), ring(-0.33, 0.058, shade(c, 0.78), 0.012),
          ring(-0.31, 0.060, c, 0.012), ...top(c, 0.006)];
      } else {
        rings = [...knee(skin, 0), ring(-0.34, 0.054, skin), ...top(skin, 0)];
      }
      return seamless(loft(rings, 16), y => y < -THIGH + 0.07 || y > -0.1 ? 0.9 : 0);
    });
  }

  function shinGeometry(look, legStyle) {
    const k = limbScale(look) * (look.sex === 'f' ? 1.03 : 1);
    const upper = limbScale(look) * (look.sex === 'f' ? 1.08 : 1);
    const tint = legStyle === 'long' ? `p${look.pants}` : `s${look.skin}`;
    return cached(`human|shin|${k}|${upper}|${legStyle === 'long'}|${tint}`, () => {
      const long = legStyle === 'long';
      const c = long ? look.pants : {skin: look.skin};
      const e = long ? 0.008 : 0;
      const ring = (y, r, cz = 0, extra = e) => [y, r * k + extra, r * k * 1.05 + extra, c, cz];
      const joint = (y, r) => [y, r * upper + e, r * upper * 1.05 + e, c, 0];
      return seamless(loft([
        ring(-SHOE_DROP + 0.005, long ? 0.044 : 0.031), ring(-0.37, long ? 0.043 : 0.034, -0.002),
        ring(-0.27, 0.043, -0.006), ring(-0.16, 0.054, -0.011), ring(-0.08, 0.050, -0.006),
        joint(-0.035, 0.050), joint(-0.012, 0.0486), joint(0.014, 0.040), [0.034, 0.001, 0.001, c, 0]
      ], 16), y => y > -0.09 ? 0.92 : 0);
    });
  }

  // scarpa (origine poco sopra la suola, punta verso +z)
  function shoeGeometry(style, color) {
    return cached(`human|shoe|${style}|${color}`, () => {
      // [z, mezza larghezza, fondo, cima]
      const sections = [[-0.082, 0.002, -0.03, -0.01], [-0.074, 0.036, -0.056, 0.018], [-0.045, 0.049, -0.058, 0.030],
        [0.0, 0.052, -0.058, 0.026], [0.045, 0.056, -0.058, 0.000], [0.095, 0.057, -0.058, -0.012],
        [0.140, 0.047, -0.056, -0.018], [0.166, 0.028, -0.052, -0.028], [0.176, 0.002, -0.042, -0.038]];
      const flatShoe = style === 'flat';
      const upper = grid(sections.length, 17, (i, j) => {
        let [z, w, low, high] = sections[i];
        if (flatShoe) { w *= 0.86; high = low + (high - low) * 0.66; }
        const a = j / 16 * Math.PI * 2;
        const cy = (low + high) / 2, ry = (high - low) / 2;
        const s = Math.sin(a), c = Math.cos(a);
        return [Math.sign(s) * Math.pow(Math.abs(s), 0.75) * w, cy - Math.sign(c) * Math.pow(Math.abs(c), 0.75) * ry, z, color];
      }, true);
      const pieces = [[upper]];
      const soleColor = style === 'sneaker' ? 0xe6e3da : 0x14110f;
      const sole = grid(2, 25, (i, j) => {
        const a = j / 24 * Math.PI * 2;
        const s = Math.sin(a), c = Math.cos(a);
        return [s * (flatShoe ? 0.049 : 0.058), i ? -0.048 : -0.068,
          0.047 + Math.sign(c) * Math.pow(Math.abs(c), 0.8) * 0.132, soleColor];
      }, true);
      pieces.push([sole]);
      pieces.push([box(flatShoe ? 0.07 : 0.09, 0.004, 0.22, 0, -0.048, 0.047), shade(soleColor, 0.9)]);
      pieces.push([box(flatShoe ? 0.07 : 0.09, 0.004, 0.22, 0, -0.067, 0.047), 0x17130f]);
      if (style === 'boot') {
        pieces.push([loft([[-0.02, 0.052, 0.066, color, -0.012], [0.05, 0.047, 0.054, color, -0.018],
          [0.085, 0.05, 0.057, shade(color, 0.75), -0.018]], 16)]);
      } else if (style === 'sneaker') {
        for (let i = 0; i < 4; i++) {
          pieces.push([box(0.044, 0.005, 0.008, 0, 0.024 - i * 0.008, 0.008 + i * 0.022, 0.3), 0xf2f0ea]);
        }
      } else if (style === 'dress') {
        pieces.push([box(0.04, 0.004, 0.006, 0, 0.012, 0.035, 0.45), shade(color, 1.5)]);
      }
      return fuse(pieces);
    });
  }

  function watchGeometry() {
    return cached('human|watch', () => fuse([
      [cyl(0.031, 0.031, 0.022, 0, -FORE_ARM + 0.048, 0).scale(0.9, 1, 1.14), 0x222326],
      [box(0.008, 0.03, 0.03, 0.03, -FORE_ARM + 0.048, 0), 0xc8ccd2]
    ]));
  }

  // costruisce la persona dentro "group"
  // stesse misure di buildSidewalkBlock: lastre a 3 cm, cordolo largo 30 cm e alto 14 cm
  function pavementHeight(x, z) {
    let y = typeof GroundMap === 'undefined' ? 0 : GroundMap.height(x, z);
    if (Math.abs(x) <= CITY_HALF && Math.abs(z) <= CITY_HALF) {
      const fromCenter = v => Math.abs((v + CITY_HALF) % BLOCK_SIZE - BLOCK_SIZE / 2);
      const d = Math.max(fromCenter(x), fromCenter(z)), half = (BLOCK_SIZE - ROAD_WIDTH) / 2;
      if (d <= half && d >= half - 0.3) y = Math.max(y, 0.14);
    }
    return y;
  }

  function build(group, look) {
    const female = look.sex === 'f';
    const u = group.userData;
    u.look = look;
    // personaggi 10% più grandi a piedi; seduti nei veicoli la misura resta invariata
    const size = new THREE.Vector3(), place = new THREE.Vector3();
    group.updateMatrix = function () {
      size.copy(this.scale).multiplyScalar(this.userData.driving ? 1 : 1.1);
      place.copy(this.position);
      // a piedi nel mondo: appoggia le suole su marciapiede e cordolo (solo visivo)
      if (!this.userData.driving && this.parent && this.parent.isScene) place.y += pavementHeight(place.x, place.z);
      this.matrix.compose(place, this.quaternion, size);
      this.matrixWorldNeedsUpdate = true;
    };

    // busto: il perno è al bacino, così può ruotare e inclinarsi
    const torso = new THREE.Group();
    torso.position.y = HIP;
    const chest = new THREE.Group();
    chest.position.y = -HIP;
    torso.add(chest);
    mesh(chest, torsoGeometry(look), cloth());
    if (look.bottom === 'skirt') mesh(chest, skirtGeometry(look), smoothMat(0.85, 0, THREE.DoubleSide));
    if (look.bag) mesh(chest, bagGeometry(look), cloth(0.7));
    group.add(torso);

    const {head, lids} = buildHead(look);
    head.scale.set(female ? 1.035 : 1.09, female ? 0.975 : 0.995, female ? 1.0 : 1.02);
    group.add(head);

    const limbs = u.limbs = {};
    const shape = torsoShape(look);
    const shoulderX = shape.at(1.45).w - 0.008;
    const shortSleeve = look.top === 'tshirt' || look.top === 'dress' && look.face !== 2;
    const sleeveColor = look.top === 'jacket' ? look.jacketColor : look.topColor;
    const legStyle = look.bottom === 'shorts' ? 'shorts' : look.bottom === 'skirt' ? 'bare' : 'long';
    const skinMat = flat(look.skin, 0.66);
    u.shoes = [];

    [-1, 1].forEach(side => {
      const prefix = side < 0 ? 'left' : 'right';

      const leg = new THREE.Group();
      leg.position.set(side * (female ? 0.082 : 0.083), HIP, 0);
      mesh(leg, thighGeometry(look, legStyle), cloth());
      const knee = new THREE.Group();
      knee.position.y = -THIGH;
      leg.add(knee);
      mesh(knee, shinGeometry(look, legStyle), cloth());
      const shoe = mesh(knee, shoeGeometry(look.shoeStyle, look.shoes), smoothMat(0.55, 0.05));
      shoe.position.set(0, -SHOE_DROP, 0.006);
      knee.userData.shoe = shoe;
      u.shoes.push(shoe);
      group.add(leg);

      const arm = new THREE.Group();
      arm.position.set(side * shoulderX, SHOULDER, -0.004);
      arm.rotation.z = side * (female ? 0.13 : 0.10);
      mesh(arm, upperArmGeometry(look, sleeveColor, shortSleeve), cloth());
      const elbow = new THREE.Group();
      elbow.position.y = -UPPER_ARM;
      arm.add(elbow);
      mesh(elbow, foreArmGeometry(look, sleeveColor, shortSleeve), cloth());
      const hand = mesh(elbow, handGeometry(side, female), skinMat);
      hand.position.set(0, -FORE_ARM, 0);
      if (side < 0 && look.watch) mesh(elbow, watchGeometry(), smoothMat(0.3, 0.7), false);
      group.add(arm);

      limbs[`${prefix}Leg`] = leg;
      limbs[`${prefix}Arm`] = arm;
      limbs[`${prefix}Hand`] = hand;
      limbs[`${prefix}Knee`] = knee;
      limbs[`${prefix}Elbow`] = elbow;
    });

    u.body = torso;
    u.chest = chest;
    u.head = head;
    u.lids = lids;
    u.hasPelvis = true;
    u.headTopY = HEAD + 0.15;
    u.bodyBottomY = u.headTopY - 1.62;      // quota usata per sedersi in auto
    // posizioni a riposo, per l'ondeggiamento della camminata
    u.rest = [torso, head, limbs.leftLeg, limbs.rightLeg, limbs.leftArm, limbs.rightArm]
      .map(part => ({part, x: part.position.x, y: part.position.y, z: part.position.z}));
    return group;
  }

  // ===================================================================
  // 6. ANIMAZIONE
  // ===================================================================
  const stateOf = u => u.anim || (u.anim = {
    time: Math.random() * 20, lookAt: 0, lookPitch: 0, nextLook: Math.random() * 3,
    nextBlink: Math.random() * 4, blink: 0
  });

  // riporta la figura dritta e ferma (prima di sedersi o salire in moto)
  function settle(group) {
    const u = group && group.userData;
    if (!u || !u.rest) return;
    u.rest.forEach(r => r.part.position.set(r.x, r.y, r.z));
    u.body.rotation.set(0, 0, 0);
    u.body.scale.set(1, 1, 1);
    u.head.rotation.set(0, 0, 0);
    u.lids.visible = false;
    u.shoes.forEach(shoe => shoe.rotation.set(0, 0, 0));
  }

  function animate(group, movement, dt) {
    const u = group.userData, limbs = u.limbs;
    if (!limbs) return;
    const state = stateOf(u);
    const gait = (u.look && u.look.gait) || {stride: 1, arm: 1, sway: 1, lean: 0};
    state.time += dt;

    const speed = Math.abs(movement);
    const walking = speed > 0.05;
    const run = smooth((speed - 3) / 3);
    const stride = walking ? lerp(Math.min(0.52, 0.27 + speed * 0.11) * gait.stride, 0.8, run) : 0;
    // un passo completo copre la distanza percorsa: niente piedi che scivolano
    const step = Math.max(0.35, 2 * 0.9 * Math.sin(stride) * (1 + run * 0.6));
    const rate = walking ? Math.min(13, Math.PI * speed / step) : 0;
    u.walkPhase = (u.walkPhase || 0) + Math.sign(movement) * rate * dt;
    const phase = u.walkPhase;
    const sin = Math.sin(phase), cos = Math.cos(phase);
    const swing = sin * stride;
    const blend = Math.min(1, dt * 16);
    const ease = (part, target, axis = 'x', k = blend) => {
      if (part) part.rotation[axis] += (target - part.rotation[axis]) * k;
    };

    const isPlayer = group === player;
    if (isPlayer && u.punchTimer > 0) u.punchTimer = Math.max(0, u.punchTimer - dt);
    const punchProgress = isPlayer ? 1 - (u.punchTimer || 0) / 0.34 : 0;
    const punchPower = isPlayer ? Math.max(0, 1 - Math.abs(punchProgress * 2 - 1)) : 0;
    const unarmed = isPlayer && currentWeapon === 'unarmed';
    const punching = unarmed && punchPower > 0;
    const aimingPlayer = isPlayer && !unarmed && typeof aiming !== 'undefined' && aiming;
    // braccia libere: civili, o il giocatore a mani vuote
    const free = (u.isCivilian || unarmed) && !aimingPlayer;

    // gambe: il ginocchio si piega mentre il piede torna avanti
    const lift = Math.min(1, stride * 2.4) * lerp(1.05, 1.75, run);
    const kneeFor = (s, c) => walking
      ? Math.pow(Math.max(0, -c), 1.4) * lift + Math.max(0, c) * Math.max(0, s) * 0.12 + run * 0.18 + 0.03
      : 0;
    const leftKnee = kneeFor(sin, cos), rightKnee = kneeFor(-sin, -cos);
    ease(limbs.leftLeg, swing);
    ease(limbs.rightLeg, -swing);
    ease(limbs.leftKnee, leftKnee);
    ease(limbs.rightKnee, rightKnee);
    if (u.shoes) {
      // il piede resta quasi piatto a terra e si piega solo nella spinta
      [[u.shoes[0], limbs.leftLeg, limbs.leftKnee, cos], [u.shoes[1], limbs.rightLeg, limbs.rightKnee, -cos]]
        .forEach(([shoe, leg, knee, c]) => {
          const total = leg.rotation.x + knee.rotation.x;
          shoe.rotation.x = walking ? -total * (c > 0 ? 0.92 : 0.4) : -total;
        });
    }

    // braccia
    const armAmp = lerp(0.72, 1.05, run) * gait.arm;
    const forwardLeft = Math.max(0, swing), forwardRight = Math.max(0, -swing);
    const freeElbow = f => lerp(-0.14 - f * 0.5, -1.35 - f * 0.3, run);
    const idleArm = walking ? 0 : Math.sin(state.time * 1.6) * 0.012;

    let leftArm, rightArm, leftElbow, rightElbow;
    if (free) {
      leftArm = -swing * armAmp + idleArm;
      rightArm = swing * armAmp + idleArm;
      leftElbow = freeElbow(forwardLeft);
      rightElbow = freeElbow(forwardRight);
    } else {
      // il braccio con l'arma sta avanti, l'altro si muove
      leftArm = aimingPlayer ? -0.95 : -0.28;
      leftElbow = aimingPlayer ? -0.3 : -0.95;
      rightArm = aimingPlayer ? -0.9 : swing * armAmp * 0.6;
      rightElbow = aimingPlayer ? -0.45 : freeElbow(forwardRight);
    }
    if (punching) {
      leftArm = -0.5 - punchPower * 1.1;
      leftElbow = -1.6 + punchPower * 1.45;
      rightArm = -0.35;
      rightElbow = -1.7;
    }
    ease(limbs.leftArm, leftArm);
    ease(limbs.rightArm, rightArm);
    ease(limbs.leftElbow, leftElbow);
    ease(limbs.rightElbow, rightElbow);
    const splay = u.look && u.look.sex === 'f' ? 0.13 : 0.10;
    ease(limbs.leftArm, aimingPlayer ? 0.12 : -splay, 'z');
    ease(limbs.rightArm, aimingPlayer ? -0.45 : splay, 'z');

    if (u.rest) {
      // sguardo: ogni tanto la testa si gira verso qualcosa
      state.nextLook -= dt;
      if (state.nextLook <= 0) {
        state.nextLook = 1.5 + Math.random() * 4;
        const amount = walking ? 0.45 : 0.9;
        state.lookAt = Math.random() < 0.45 || isPlayer ? 0 : (Math.random() * 2 - 1) * amount;
        state.lookPitch = isPlayer ? 0 : (Math.random() - 0.5) * 0.2;
      }
      // battito di ciglia
      state.nextBlink -= dt;
      if (state.nextBlink <= 0) { state.blink = 0.13; state.nextBlink = 2 + Math.random() * 4; }
      state.blink -= dt;
      u.lids.visible = state.blink > 0;

      const twist = walking ? sin * 0.09 * gait.sway * (1 - run * 0.3) : Math.sin(state.time * 0.31) * 0.03;
      const lean = gait.lean + run * 0.2 + (walking ? 0.025 : 0) + (punching ? punchPower * 0.1 : 0);
      const roll = walking ? cos * 0.022 * gait.sway : Math.sin(state.time * 0.47) * 0.012 * gait.sway;
      ease(u.body, twist + (punching ? punchPower * 0.35 : 0), 'y', Math.min(1, dt * 10));
      ease(u.body, lean, 'x', Math.min(1, dt * 6));
      ease(u.body, roll, 'z', Math.min(1, dt * 8));
      const breath = Math.sin(state.time * (walking ? 3.2 : 1.55));
      u.body.scale.set(1 + breath * 0.005, 1, 1 + breath * 0.014);

      ease(u.head, state.lookAt - u.body.rotation.y * 0.7, 'y', Math.min(1, dt * 3.5));
      ease(u.head, state.lookPitch + gait.lean * 0.2, 'x', Math.min(1, dt * 3));
      ease(u.head, -u.body.rotation.z * 0.5, 'z', Math.min(1, dt * 6));

      // il bacino scende quando le gambe sono aperte: i piedi restano a terra
      const bend = walking ? Math.abs(limbs.leftLeg.rotation.x - limbs.rightLeg.rotation.x) / 2 : 0;
      const drop = walking ? 0.9 * (1 - Math.cos(bend)) * (1 - run) + run * Math.abs(cos) * 0.06 : 0;
      const shift = walking ? 0 : Math.sin(state.time * 0.47) * 0.008 * gait.sway;
      const psi = u.body.rotation.y, tilt = Math.sin(u.body.rotation.x);
      u.rest.forEach(r => {
        const above = r.y - HIP;
        const isLeg = r.part === limbs.leftLeg || r.part === limbs.rightLeg;
        const isArm = r.part === limbs.leftArm || r.part === limbs.rightArm;
        r.part.position.set(
          r.x + (isLeg ? 0 : shift),
          r.y - drop,
          r.z + tilt * above - (isArm ? Math.sin(psi) * r.x : 0));
      });
    }

    if (u.weaponMesh) holdWeapon(u.weaponMesh, limbs);
  }

  // punto di impugnatura di ogni arma e scala adatta a una mano vera
  const GRIPS = {
    pistol: {at: [0, -0.11, -0.05], scale: 0.4},
    smg: {at: [0, -0.15, -0.08], scale: 0.5},
    rifle: {at: [0, -0.12, -0.1], scale: 0.55},
    shotgun: {at: [0, -0.1, -0.13], scale: 0.57},
    dynamite: {at: [0, 0.07, 0.085], scale: 0.55},
    officerPistol: {at: [0, 0.02, 0.02], scale: 0.62},
    officerRifle: {at: [0, -0.04, 0.22], scale: 0.85}
  };
  const _q = new THREE.Quaternion(), _v = new THREE.Vector3();
  // l'arma resta impugnata nel palmo e puntata in avanti
  function holdWeapon(weapon, limbs) {
    const grip = GRIPS[weapon.userData.weaponKey] || {at: [0, 0, 0], scale: 0.7};
    weapon.scale.setScalar(grip.scale);
    weapon.quaternion.identity();
    if (limbs && limbs.leftArm) {
      _q.copy(limbs.leftArm.quaternion);
      if (limbs.leftElbow) _q.multiply(limbs.leftElbow.quaternion);
      weapon.quaternion.copy(_q.conjugate());
    }
    _v.set(...grip.at).multiplyScalar(-grip.scale).applyQuaternion(weapon.quaternion);
    weapon.position.copy(_v);
  }

  return {randomLook, build, animate, settle, holdWeapon, torsoShape, torsoShell, torsoPanel, headPoint,
    grid, loft, fuse, cloth, smoothMat, shade, span, GRIPS,
    SHOE_DROP, HIP, HEAD, HEAD_HIGH};
})();