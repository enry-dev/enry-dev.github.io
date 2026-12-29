// superfici basse calpestabili (prati, vialetti, pavimenti): quota delle suole
const GroundMap = {
  cells: new Map(),
  add(w, d, x, z, y) {
    if (!(y > 0.005 && y < 0.25)) return;
    const rect = [x - w / 2, x + w / 2, z - d / 2, z + d / 2, y];
    for (let i = Math.floor(rect[0] / 8); i <= Math.floor(rect[1] / 8); i++)
      for (let j = Math.floor(rect[2] / 8); j <= Math.floor(rect[3] / 8); j++) {
        const k = i + ':' + j;
        if (!this.cells.has(k)) this.cells.set(k, []);
        this.cells.get(k).push(rect);
      }
  },
  height(x, z) {
    let top = 0;
    for (const r of this.cells.get(Math.floor(x / 8) + ':' + Math.floor(z / 8)) || [])
      if (x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3] && r[4] > top) top = r[4];
    return top;
  }
};

// =====================================================================
// WORLD.JS — generazione della città
// ---------------------------------------------------------------------
//  1. WorldKit      utilità interne (random, texture, materiali, batching)
//  2. Texture       facciate, strade, natura, insegne
//  3. Arredo urbano alberi, lampioni, panchine, semafori
//  4. Edifici       caserma, negozi, case, palazzi
//  5. Città         strade, isolati, parchi
//  6. Cielo e acqua stelle, luna, ciclo giorno/notte
//
//  Globali richieste: THREE, scene, BLOCKS, BLOCK_SIZE, ROAD_WIDTH,
//  CITY_HALF, POLICE_STATION_BLOCK, buildingsAABB, destructibleStructures,
//  mapLocations, starField
//  Immagini facoltative: images/ads/cartellone-1.png … -5.png (16:9)
// =====================================================================

// Cambia il seed per ottenere una città diversa (uguale a ogni avvio).
const WORLD_SEED = 1987;

// ---------------------------------------------------------------------
// 1. WORLDKIT
// ---------------------------------------------------------------------
const WorldKit = (() => {
  let seed = WORLD_SEED >>> 0;
  function random() {                       // mulberry32
    seed = (seed + 0x6D2B79F5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const range = (min, max) => min + random() * (max - min);
  const pick = list => list[Math.floor(random() * list.length)];

  const cache = new Map();
  function cached(key, factory) {
    if (!cache.has(key)) cache.set(key, factory());
    return cache.get(key);
  }

  function canvas(width, height, draw) {
    const c = document.createElement('canvas');
    c.width = width; c.height = height;
    draw(c.getContext('2d'), width, height);
    return c;
  }

  function texture(source, repeatX = 1, repeatY = repeatX) {
    const t = new THREE.CanvasTexture(source);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.encoding = THREE.sRGBEncoding;
    t.anisotropy = 8;
    return t;
  }

  // rumore per-pixel sopra quanto già disegnato
  function grain(ctx, width, height, amount) {
    const img = ctx.getImageData(0, 0, width, height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (random() - 0.5) * amount;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }

  function speckle(ctx, width, height, count, styleFn, maxSize = 3) {
    for (let i = 0; i < count; i++) {
      ctx.fillStyle = styleFn();
      ctx.fillRect(random() * width, random() * height, 1 + random() * maxSize, 1 + random() * maxSize);
    }
  }

  // materiale standard condiviso (solo per elementi che non vengono modificati)
  function mat(color, roughness = 0.85, metalness = 0.04) {
    return cached(`m|${color}|${roughness}|${metalness}`, () => {
      const material = new THREE.MeshStandardMaterial({color, roughness, metalness});
      material.userData.plain = true;            // accorpabile dal Batch
      return material;
    });
  }

  // I colori "pieni" finiscono nei colori dei vertici: così tutti i pezzi
  // senza texture di un edificio diventano al massimo due mesh.
  function paintVertices(geometry, color) {
    const count = geometry.attributes.position.count;
    const array = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      array[i * 3] = color.r; array[i * 3 + 1] = color.g; array[i * 3 + 2] = color.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(array, 3));
    return geometry;
  }

  const vertexMaterial = metallic => cached(`vertex|${metallic}`, () => new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: metallic ? 0.45 : 0.85, metalness: metallic ? 0.55 : 0.05
  }));

  // ---- ciclo giorno/notte ------------------------------------------
  const nightList = [];
  // materiale che si "accende" col buio
  function nightGlow(material, maxIntensity, dayIntensity = 0) {
    material.emissiveIntensity = dayIntensity;
    nightList.push({material, maxIntensity, dayIntensity});
    return material;
  }
  const animators = [];
  const detailMeshes = [];

  // ---- geometrie ----------------------------------------------------
  function scaleUV(geometry, su, sv) {
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    return geometry;
  }

  // box con UV proporzionali alle dimensioni: la texture non si "stira"
  function tiledBox(w, h, d, tileU, tileV, wholeTiles = 0) {
    const geometry = new THREE.BoxGeometry(w, h, d);
    const uv = geometry.attributes.uv;
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    const fit = (size, tile) => wholeTiles
      ? Math.max(1, Math.round(size / (tile / wholeTiles))) / wholeTiles
      : size / tile;
    faces.forEach(([fw, fh], f) => {
      const isCap = f === 2 || f === 3;
      const su = isCap ? fw / 8 : fit(fw, tileU);
      const sv = isCap ? fh / 8 : fit(fh, tileV);
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    });
    return geometry;
  }

  function merge(geometries) {
    const parts = geometries.map(g => (g.index ? g.toNonIndexed() : g));
    const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
    const result = new THREE.BufferGeometry();
    const layout = [['position', 3], ['normal', 3], ['uv', 2]];
    if (parts.every(g => g.attributes.color)) layout.push(['color', 3]);
    layout.forEach(([name, size]) => {
      const array = new Float32Array(total * size);
      let offset = 0;
      parts.forEach(g => {
        array.set(g.attributes[name].array, offset);
        offset += g.attributes[name].array.length;
      });
      result.setAttribute(name, new THREE.BufferAttribute(array, size));
    });
    result.computeBoundingSphere();
    return result;
  }

  // Raccoglie molti pezzi statici e li fonde in UNA mesh per materiale.
  class Batch {
    constructor() { this.groups = new Map(); }

    add(geometry, material, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) {
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
        new THREE.Vector3(1, 1, 1)
      );
      geometry.applyMatrix4(matrix);
      if (!this.groups.has(material)) this.groups.set(material, []);
      this.groups.get(material).push(geometry);
      return this;
    }

    box(w, h, d, material, x, y, z, ry = 0, rx = 0, rz = 0) {
      const turned = Math.abs(Math.sin(arguments[7] || 0)) > 0.5;
      if (w >= 1 && d >= 1) GroundMap.add(turned ? d : w, turned ? w : d, x, z, y + h / 2);
      return this.add(new THREE.BoxGeometry(w, h, d), material, x, y, z, ry, rx, rz);
    }

    cylinder(top, bottom, h, material, x, y, z, segments = 8, rx = 0, rz = 0) {
      return this.add(new THREE.CylinderGeometry(top, bottom, h, segments), material, x, y, z, 0, rx, rz);
    }

    // piano orizzontale; tile = metri coperti da una ripetizione della texture
    flat(w, d, material, x, y, z, tile = 0) {
      GroundMap.add(w, d, x, z, y);
      const g = new THREE.PlaneGeometry(w, d);
      if (tile) scaleUV(g, w / tile, d / tile);
      g.rotateX(-Math.PI / 2);
      return this.add(g, material, x, y, z);
    }

    // origin: le mesh vengono centrate lì (utile per edifici distruttibili)
    flush({x = 0, z = 0, cast = true, receive = true, parent = scene} = {}) {
      const meshes = [];
      const groups = new Map();
      this.groups.forEach((geometries, material) => {
        let target = material, list = geometries;
        if (material.userData && material.userData.plain) {
          target = vertexMaterial(material.metalness >= 0.3);
          list = geometries.map(g => paintVertices(g.index ? g.toNonIndexed() : g, material.color));
        }
        if (!groups.has(target)) groups.set(target, []);
        groups.get(target).push(...list);
      });
      groups.forEach((geometries, material) => {
        const geometry = merge(geometries);
        geometry.translate(-x, 0, -z);
        geometry.computeBoundingSphere();
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.set(x, 0, z);
        mesh.castShadow = cast;
        mesh.receiveShadow = receive;
        if (material.userData.depth) mesh.customDepthMaterial = material.userData.depth;
        // foglie: niente ombre ricevute; i rametti di dettaglio non ne proiettano
        if (material.userData.foliage) {
          mesh.receiveShadow = false;
          if (material.userData.tier) mesh.castShadow = false;
        }
        if (material.userData.tier) {            // visibile solo da media (1) o alta (2)
          mesh.userData.tier = material.userData.tier;
          detailMeshes.push(mesh);
        }
        parent.add(mesh);
        meshes.push(mesh);
      });
      this.groups.clear();
      return meshes;
    }
  }

  return {random, range, pick, cached, canvas, texture, grain, speckle, mat,
          nightGlow, nightList, animators, detailMeshes, scaleUV, tiledBox, Batch};
})();

// ---------------------------------------------------------------------
// 2. TEXTURE PROCEDURALI
// ---------------------------------------------------------------------
// Una texture = 8 campate x 8 piani. In texture.userData.emissive c'è la
// mappa delle finestre accese per la notte.
function createBuildingTexture(colorHex, industrial = false, style = null) {
  const kind = industrial ? 'industrial' : (style || 'plaster');
  const {random, pick} = WorldKit;
  const SIZE = 512, CELL = SIZE / 8;
  const base = new THREE.Color(colorHex);
  const shade = k => '#' + base.clone().multiplyScalar(k).getHexString();
  const lit = ['#ffd48a', '#ffe7b8', '#fff1d6', '#bcd8ff'];

  const glow = WorldKit.canvas(SIZE, SIZE, ctx => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, SIZE, SIZE);
  });
  const glowCtx = glow.getContext('2d');

  const day = WorldKit.canvas(SIZE, SIZE, ctx => {
    ctx.fillStyle = shade(1);
    ctx.fillRect(0, 0, SIZE, SIZE);

    if (kind === 'brick') {
      for (let y = 0; y < SIZE; y += 8) {
        for (let x = (y / 8) % 2 ? -8 : 0; x < SIZE; x += 16) {
          ctx.fillStyle = shade(0.86 + random() * 0.28);
          ctx.fillRect(x + 1, y + 1, 14, 6);
        }
      }
    } else if (kind === 'industrial') {
      for (let x = 0; x < SIZE; x += 12) {
        ctx.fillStyle = shade(0.78); ctx.fillRect(x, 0, 4, SIZE);
        ctx.fillStyle = shade(1.15); ctx.fillRect(x + 4, 0, 2, SIZE);
      }
      for (let i = 0; i < 40; i++) {             // colature di ruggine
        const x = random() * SIZE, y = random() * SIZE, h = 20 + random() * 80;
        const rust = ctx.createLinearGradient(0, y, 0, y + h);
        rust.addColorStop(0, 'rgba(120,62,28,0.35)');
        rust.addColorStop(1, 'rgba(120,62,28,0)');
        ctx.fillStyle = rust;
        ctx.fillRect(x, y, 3 + random() * 6, h);
      }
    }
    WorldKit.grain(ctx, SIZE, SIZE, kind === 'glass' ? 6 : 16);

    for (let row = 0; row < 8; row++) {
      const top = row * CELL;
      if (kind !== 'glass') {                    // marcapiano
        ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(0, top, SIZE, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(0, top + 2, SIZE, 3);
      }
      const floorLit = random() < 0.12;          // qualche piano tutto acceso
      for (let col = 0; col < 8; col++) {
        const left = col * CELL;
        let x, y, w, h;
        if (kind === 'glass') { x = left + 2; y = top + 9; w = CELL - 4; h = CELL - 11; }
        else if (kind === 'industrial') {
          if (row % 3 !== 1) continue;
          x = left + 8; y = top + 18; w = CELL - 16; h = 26;
        } else { x = left + 17; y = top + 14; w = 30; h = 38; }

        if (kind !== 'glass') {
          ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x - 4, y - 4, w + 8, h + 8);
          ctx.fillStyle = kind === 'industrial' ? '#4a5256' : '#e6dfd0';
          ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
        }
        const sky = ctx.createLinearGradient(x, y, x + w, y + h);
        if (kind === 'glass') {
          sky.addColorStop(0, shade(1.5 + random() * 0.25));
          sky.addColorStop(0.55, shade(0.8));
          sky.addColorStop(1, shade(0.5));
        } else {
          sky.addColorStop(0, '#7f9db0');
          sky.addColorStop(0.45, '#35495a');
          sky.addColorStop(1, '#1d2831');
        }
        ctx.fillStyle = sky;
        ctx.fillRect(x, y, w, h);

        const isLit = floorLit || random() < (kind === 'industrial' ? 0.18 : 0.3);
        if (kind !== 'glass') {
          if (random() < 0.35) {                 // tende
            ctx.fillStyle = pick(['#c9b79a', '#a8554a', '#7d8f9c', '#ddd6c8']);
            ctx.fillRect(x, y, w, h * (0.2 + random() * 0.35));
          }
          ctx.fillStyle = 'rgba(20,22,24,0.75)';
          ctx.fillRect(x + w / 2 - 1, y, 2, h);
          ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x - 4, y + h + 4, w + 8, 3);
          ctx.fillStyle = '#d4ccbc'; ctx.fillRect(x - 4, y + h + 1, w + 8, 3);
        } else {
          ctx.fillStyle = 'rgba(235,248,255,0.35)';
          ctx.fillRect(left, top, 2, CELL);
          ctx.fillStyle = shade(0.4); ctx.fillRect(left, top, CELL, 7);
        }
        if (isLit) {
          glowCtx.globalAlpha = 0.55 + random() * 0.45;
          glowCtx.fillStyle = pick(lit);
          glowCtx.fillRect(x, y, w, h);
          if (kind !== 'glass') {
            glowCtx.fillStyle = '#000';
            glowCtx.fillRect(x + w / 2 - 1, y, 2, h);
          }
          glowCtx.globalAlpha = 1;
        }
      }
    }
  });

  const tex = WorldKit.texture(day);
  tex.userData = {emissive: WorldKit.texture(glow)};
  return tex;
}

function createAsphaltTexture(size, repeatCount) {
  const {random} = WorldKit;
  const c = WorldKit.canvas(size, size, ctx => {
    ctx.fillStyle = '#3b3e42';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 14; i++) {               // rattoppi e usura
      const x = random() * size, y = random() * size, r = size * (0.06 + random() * 0.14);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, random() < 0.5 ? 'rgba(15,16,18,0.22)' : 'rgba(120,122,125,0.12)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    WorldKit.grain(ctx, size, size, 22);
    WorldKit.speckle(ctx, size, size, size * 4, () => {
      const v = Math.floor(70 + random() * 100);
      return `rgba(${v},${v},${v},0.18)`;
    }, 1.5);
    ctx.strokeStyle = 'rgba(14,15,16,0.45)';     // crepe
    ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      let x = random() * size, y = random() * size;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 7; s++) {
        x += (random() - 0.5) * 22; y += (random() - 0.3) * 18;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  });
  return WorldKit.texture(c, repeatCount);
}

function createSidewalkTexture() {
  const {random} = WorldKit;
  const c = WorldKit.canvas(256, 256, ctx => {
    const tile = 64;
    for (let y = 0; y < 256; y += tile) {
      for (let x = 0; x < 256; x += tile) {
        const v = Math.floor(140 + random() * 28);
        ctx.fillStyle = `rgb(${v},${v - 2},${v - 8})`;
        ctx.fillRect(x, y, tile, tile);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x + 2, y + 2, tile - 4, 2);
        ctx.fillStyle = 'rgba(40,40,38,0.55)';
        ctx.fillRect(x, y, tile, 2);
        ctx.fillRect(x, y, 2, tile);
      }
    }
    WorldKit.grain(ctx, 256, 256, 18);
    WorldKit.speckle(ctx, 256, 256, 60, () => 'rgba(45,40,35,0.3)', 3);
  });
  return WorldKit.texture(c, 4);
}

function createGrassTexture() {
  const {random} = WorldKit;
  const c = WorldKit.canvas(256, 256, ctx => {
    ctx.fillStyle = '#44702f';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(110,140,50,0.2)' : 'rgba(25,60,25,0.2)';
      ctx.beginPath();
      ctx.arc(random() * 256, random() * 256, 10 + random() * 26, 0, Math.PI * 2);
      ctx.fill();
    }
    WorldKit.grain(ctx, 256, 256, 24);
    ctx.lineWidth = 1;
    for (let i = 0; i < 1600; i++) {
      ctx.strokeStyle = `rgba(${50 + random() * 80},${105 + random() * 90},${30 + random() * 30},0.55)`;
      const x = random() * 256, y = random() * 256;
      ctx.beginPath(); ctx.moveTo(x, y);
      ctx.lineTo(x + (random() - 0.5) * 4, y - 3 - random() * 5);
      ctx.stroke();
    }
  });
  return WorldKit.texture(c, 4);
}

function createRoofTexture() {
  const {random} = WorldKit;
  const c = WorldKit.canvas(256, 256, ctx => {
    ctx.fillStyle = '#55595b';
    ctx.fillRect(0, 0, 256, 256);
    WorldKit.grain(ctx, 256, 256, 30);
    ctx.fillStyle = 'rgba(20,23,24,0.45)';
    for (let i = 0; i <= 256; i += 64) { ctx.fillRect(i, 0, 3, 256); ctx.fillRect(0, i, 256, 2); }
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = random() < 0.5 ? 'rgba(25,28,30,0.35)' : 'rgba(150,150,140,0.18)';
      ctx.fillRect(random() * 220, random() * 220, 16 + random() * 30, 12 + random() * 20);
    }
  });
  return WorldKit.texture(c, 2);
}

function createWaterTexture() {
  const {random} = WorldKit;
  const c = WorldKit.canvas(256, 256, ctx => {
    ctx.fillStyle = '#2b6378';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 520; i++) {
      const x = random() * 256, y = random() * 256, len = 10 + random() * 26;
      ctx.strokeStyle = random() < 0.65
        ? `rgba(180,230,235,${0.06 + random() * 0.16})`
        : `rgba(8,35,55,${0.1 + random() * 0.18})`;
      ctx.lineWidth = 1 + random() * 2;
      [0, -256, 256].forEach(dx => {             // ripetizione senza cuciture
        ctx.beginPath(); ctx.moveTo(x + dx, y);
        ctx.quadraticCurveTo(x + dx + len / 2, y - 4, x + dx + len, y);
        ctx.stroke();
      });
    }
  });
  return WorldKit.texture(c, 12);
}

// doghe orizzontali chiare: il colore lo dà il materiale
function createSidingTexture() {
  const c = WorldKit.canvas(128, 128, ctx => {
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 16) {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, y, 128, 3);
      ctx.fillStyle = '#c4c4c4'; ctx.fillRect(0, y + 13, 128, 3);
    }
    WorldKit.grain(ctx, 128, 128, 12);
  });
  return WorldKit.texture(c);
}

function createShingleTexture() {
  const c = WorldKit.canvas(128, 128, ctx => {
    for (let y = 0; y < 128; y += 16) {
      for (let x = (y / 16) % 2 ? -12 : 0; x < 128; x += 24) {
        const v = Math.floor(185 + WorldKit.random() * 70);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 23, 15);
      }
      ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(0, y + 13, 128, 3);
    }
  });
  return WorldKit.texture(c, 5, 5);
}

function createPlankTexture() {
  const {random} = WorldKit;
  const c = WorldKit.canvas(256, 256, ctx => {
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = `hsl(28, 34%, ${34 + random() * 12}%)`;
      ctx.fillRect(0, y, 256, 32);
      ctx.fillStyle = 'rgba(35,18,8,0.55)';
      ctx.fillRect(0, y, 256, 2);
      ctx.fillRect(random() * 256, y, 2, 32);
      for (let i = 0; i < 12; i++) ctx.fillRect(random() * 256, y + random() * 30, 10 + random() * 40, 0.6);
    }
  });
  return WorldKit.texture(c, 4, 3);
}

// vetrine illuminate al piano terra
function createStorefrontTexture() {
  const {random, pick} = WorldKit;
  const glow = WorldKit.canvas(512, 128, ctx => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 512, 128); });
  const g = glow.getContext('2d');
  const day = WorldKit.canvas(512, 128, ctx => {
    ctx.fillStyle = '#34383d';
    ctx.fillRect(0, 0, 512, 128);
    for (let x = 0; x < 512; x += 128) {
      const color = pick(['#a63d32', '#2f6f5e', '#2d527c', '#b0802f', '#5d3f73']);
      ctx.fillStyle = color; ctx.fillRect(x + 8, 8, 112, 22);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      for (let k = 0; k < 6; k++) ctx.fillRect(x + 22 + k * 15, 15, 8 + random() * 4, 8);
      const glass = ctx.createLinearGradient(x, 36, x + 112, 120);
      glass.addColorStop(0, '#86a9b8'); glass.addColorStop(0.5, '#324957'); glass.addColorStop(1, '#1c2a33');
      ctx.fillStyle = glass; ctx.fillRect(x + 10, 38, 72, 74);
      ctx.fillStyle = '#17202a'; ctx.fillRect(x + 90, 38, 28, 90);
      ctx.fillStyle = '#d8c27a'; ctx.fillRect(x + 94, 82, 3, 10);
      g.fillStyle = pick(['#ffd595', '#fff0cd', '#c8e4ff']);
      g.fillRect(x + 10, 38, 72, 74);
      g.fillStyle = color; g.fillRect(x + 8, 8, 112, 22);
      g.fillStyle = 'rgba(0,0,0,0.6)';
      for (let k = 0; k < 4; k++) g.fillRect(x + 16 + k * 17, 112 - 16 - random() * 24, 11, 40);
    }
  });
  const tex = WorldKit.texture(day);
  tex.userData = {emissive: WorldKit.texture(glow)};
  return tex;
}

function createSignTexture(label, background, accent) {
  const c = WorldKit.canvas(512, 128, (ctx, w, h) => {
    ctx.fillStyle = background; ctx.fillRect(0, 0, w, h);
    const sheen = ctx.createLinearGradient(0, 0, 0, h);
    sheen.addColorStop(0, 'rgba(255,255,255,0.2)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = sheen; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent; ctx.lineWidth = 7; ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.font = '900 66px "Arial Black", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillText(label, w / 2 + 4, h / 2 + 8, w - 48);
    ctx.fillStyle = '#ffffff'; ctx.fillText(label, w / 2, h / 2 + 4, w - 48);
  });
  return WorldKit.texture(c);
}

function createStoreSignMaterial(label, background) {
  return new THREE.MeshBasicMaterial({
    map: createSignTexture(label, background, '#f2d47b'),
    side: THREE.DoubleSide
  });
}

// poster "STAR CITY" con skyline e 5 stelle
function createStarCityPosterTexture() {
  const c = WorldKit.canvas(256, 384, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#171744');
    sky.addColorStop(0.55, '#7a2a72');
    sky.addColorStop(0.8, '#f08a4b');
    sky.addColorStop(1, '#2b1030');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#120a22';
    for (let x = 8; x < w - 8; x += 24) {
      const bh = 40 + WorldKit.random() * 80;
      ctx.fillRect(x, h - 30 - bh, 20, bh + 22);
    }
    ctx.strokeStyle = '#f0d3a0'; ctx.lineWidth = 8; ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.textAlign = 'center';
    ctx.shadowColor = '#ff4fa0'; ctx.shadowBlur = 14;
    ctx.fillStyle = '#ffe066';
    ctx.font = '900 64px "Arial Black", Arial, sans-serif';
    ctx.fillText('STAR', w / 2, 100);
    ctx.fillText('CITY', w / 2, 168);
    ctx.font = '36px sans-serif';
    ctx.fillText('★ ★ ★ ★ ★', w / 2, 216);
  });
  return WorldKit.texture(c);
}

function createGlowTexture() {
  const c = WorldKit.canvas(128, 128, ctx => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,225,165,1)');
    g.addColorStop(0.45, 'rgba(255,190,100,0.38)');
    g.addColorStop(1, 'rgba(255,170,70,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  });
  return WorldKit.texture(c);
}

// ---- cartelloni pubblicitari ---------------------------------------
function createCityAdTexture(campaign) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 576;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);                 // disegno 512x288, resa a doppia risoluzione
  const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  background.addColorStop(0, campaign.colors[0]);
  background.addColorStop(1, campaign.colors[1]);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(7,14,24,0.26)';
  ctx.beginPath();
  ctx.moveTo(310, 0);
  ctx.lineTo(512, 0);
  ctx.lineTo(512, 288);
  ctx.lineTo(232, 288);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = campaign.accent;
  ctx.fillRect(24, 24, 7, 238);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 31px Arial';
  ctx.fillText(campaign.brand, 49, 74, 265);
  ctx.font = 'bold 39px Arial';
  ctx.fillText(campaign.headline, 49, 132, 265);
  ctx.font = '20px Arial';
  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.fillText(campaign.tagline, 50, 168, 260);
  ctx.fillStyle = campaign.accent;
  ctx.fillRect(50, 195, 115, 4);
  ctx.font = 'bold 15px Arial';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('SCOPRI DI PIU  /  STAR CITY', 50, 229, 250);

  if (campaign.artwork === 'city') {
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.arc(412, 83, 35, 0, Math.PI * 2);
    ctx.fill();
    [[340, 170, 45, 93], [385, 143, 50, 120], [438, 157, 48, 106], [485, 126, 35, 137]].forEach(([x, y, w, h], index) => {
      ctx.fillStyle = index % 2 ? campaign.accent : '#263c57';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let wx = x + 10; wx < x + w - 5; wx += 16) {
        for (let wy = y + 12; wy < y + h - 5; wy += 19) ctx.fillRect(wx, wy, 5, 7);
      }
    });
  } else if (campaign.artwork === 'car') {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath();
    ctx.ellipse(423, 226, 98, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = campaign.accent;
    ctx.beginPath();
    ctx.moveTo(330, 198); ctx.lineTo(350, 163); ctx.lineTo(389, 146);
    ctx.lineTo(453, 151); ctx.lineTo(486, 183); ctx.lineTo(500, 198);
    ctx.lineTo(492, 216); ctx.lineTo(337, 216); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#182431';
    ctx.beginPath();
    ctx.moveTo(365, 165); ctx.lineTo(393, 153); ctx.lineTo(425, 155);
    ctx.lineTo(439, 180); ctx.lineTo(356, 180); ctx.closePath();
    ctx.fill();
    [[365, 215], [469, 215]].forEach(([x, y]) => {
      ctx.fillStyle = '#17212b';
      ctx.beginPath(); ctx.arc(x, y, 17, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#d9e3e7';
      ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.fill();
    });
  } else if (campaign.artwork === 'burger') {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(419, 151, 92, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e8a94f';
    ctx.beginPath(); ctx.ellipse(420, 133, 76, 43, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = '#f5d477';
    [[385, 116], [413, 104], [441, 113], [462, 125]].forEach(([x, y]) => {
      ctx.beginPath(); ctx.ellipse(x, y, 4, 2, -0.4, 0, Math.PI * 2); ctx.fill();
    });
    ctx.fillStyle = '#4d9a51'; ctx.fillRect(345, 139, 150, 12);
    ctx.fillStyle = '#bd493c'; ctx.fillRect(353, 151, 135, 18);
    ctx.fillStyle = '#f2c65e';
    ctx.beginPath(); ctx.moveTo(354, 169); ctx.lineTo(488, 169); ctx.lineTo(477, 184); ctx.lineTo(365, 184); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#75422e';
    ctx.beginPath(); ctx.ellipse(420, 190, 73, 21, 0, 0, Math.PI); ctx.fill();
  } else if (campaign.artwork === 'cola') {
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.beginPath(); ctx.arc(419, 145, 94, 0, Math.PI * 2); ctx.fill();
    const can = ctx.createLinearGradient(365, 0, 463, 0);
    can.addColorStop(0, '#d7e3e8');
    can.addColorStop(0.18, '#ffffff');
    can.addColorStop(0.62, '#c5d0d5');
    can.addColorStop(1, '#7f929a');
    ctx.fillStyle = can;
    ctx.fillRect(374, 65, 92, 165);
    ctx.fillStyle = '#9b1f37';
    ctx.fillRect(374, 102, 92, 90);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.font = 'bold 23px Arial';
    ctx.fillText('STAR', 420, 142);
    ctx.font = 'bold 13px Arial';
    ctx.fillText('COLA', 420, 162);
    ctx.fillStyle = '#7e8d92';
    ctx.fillRect(383, 59, 74, 7);
    ctx.fillRect(383, 230, 74, 6);
  }

  // riflesso diagonale e bordi leggermente scuriti
  const sheen = ctx.createLinearGradient(0, 0, 512, 288);
  sheen.addColorStop(0.2, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.38, 'rgba(255,255,255,0.11)');
  sheen.addColorStop(0.52, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, 512, 288);
  const vignette = ctx.createRadialGradient(256, 144, 130, 256, 144, 310);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, 512, 288);

  const texture = WorldKit.texture(canvas);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

const CITY_AD_CAMPAIGNS = [
  {image: 'cartellone-1.png', brand: 'NOVA DISTRICT', headline: 'VIVI IL FUTURO', tagline: 'La citta, a un passo da te.', colors: ['#126b7c', '#10294d'], accent: '#f5d66b', artwork: 'city'},
  {image: 'cartellone-2.png', brand: 'TURBO MOTORS', headline: 'SENTI LA STRADA', tagline: 'Libera la tua energia.', colors: ['#a83931', '#341b35'], accent: '#ffc34d', artwork: 'car'},
  {image: 'cartellone-3.png', brand: 'BURGER CLUB', headline: 'FAME DI WOW?', tagline: 'Il gusto che fa centro.', colors: ['#d17a28', '#763024'], accent: '#f7d45c', artwork: 'burger'},
  {image: 'cartellone-4.png', brand: 'STAR COLA', headline: 'FRESCA. ICONICA.', tagline: 'Apri una nuova serata.', colors: ['#193d79', '#531d42'], accent: '#ef4560', artwork: 'cola'},
  {image: 'cartellone-5.png', brand: 'CENTRO SOLARE', headline: 'UN POSTO AL SOLE', tagline: 'Rallenta. Goditi la citta.', colors: ['#e07846', '#69345b'], accent: '#ffe17c', artwork: 'city'}
];

const CITY_AD_TEXTURE_LOADER = new THREE.TextureLoader();

function loadCityAdImage(campaign, material) {
  const fallbackTexture = material.map;
  const imagePath = `images/ads/${campaign.image}`;

  CITY_AD_TEXTURE_LOADER.load(imagePath, texture => {
    const image = texture.image;
    if (!image || Math.abs(image.width / image.height - 16 / 9) > 0.01) {
      console.error(`Immagine cartellone non valida (richiesto 16:9): ${imagePath}`);
      texture.dispose();
      return;
    }

    texture.encoding = THREE.sRGBEncoding;
    texture.anisotropy = 8;
    material.map = texture;
    material.needsUpdate = true;
    fallbackTexture.dispose();
  }, undefined, () => {
    console.warn(`Immagine cartellone non trovata; uso la grafica integrata: ${imagePath}`);
  });
}

// Cartellone 15 x 8.8 rivolto verso +z (prima della rotazione).
// freestanding: aggiunge pali, controventi e passerella.
function createCityBillboard(campaignIndex, position, rotationY = 0, freestanding = false, scale = 1) {
  const m = worldMaterials();
  const {mat, nightGlow, Batch} = WorldKit;
  const campaign = CITY_AD_CAMPAIGNS[campaignIndex];
  const group = new THREE.Group();
  const frameMat = mat(0x20272c, 0.48, 0.62);
  // cornice luminosa nel colore della campagna
  const trimMat = nightGlow(new THREE.MeshStandardMaterial({color: campaign.accent, emissive: campaign.accent}), 1.3, 0.08);

  const batch = new Batch();
  batch.box(15, 8.8, 0.55, frameMat, 0, 0, 0);
  [-1, 1].forEach(side => {
    batch.box(14.6, 0.12, 0.1, trimMat, 0, side * 4.2, 0.31);
    batch.box(0.12, 8.28, 0.1, trimMat, side * 7.3, 0, 0.31);
  });
  [-4.8, 0, 4.8].forEach(x => {                  // faretti superiori
    batch.box(0.1, 0.1, 1.3, m.metal, x, 4.55, 0.7);
    batch.box(0.8, 0.22, 0.42, m.metal, x, 4.55, 1.4);
    batch.box(0.65, 0.06, 0.3, m.lampBulb, x, 4.42, 1.37);
  });

  if (freestanding) {
    [-6.5, 6.5].forEach(x => {
      batch.box(0.42, 4.8, 0.45, m.metal, x, -3.8, -0.02);
      batch.box(1.2, 0.35, 1.2, m.concrete, x, -6.03, -0.02);
    });
    [-1, 1].forEach(side => batch.box(13.4, 0.12, 0.12, m.steel, 0, -5.2, -0.2, 0, 0, side * 0.1));
    batch.box(15, 0.14, 1.1, m.metal, 0, -4.55, 0.55);
    batch.box(15, 0.07, 0.07, m.steel, 0, -3.85, 1.08);
    for (let x = -7.4; x <= 7.41; x += 1.85) batch.box(0.07, 0.7, 0.07, m.steel, x, -4.2, 1.08);
  }
  batch.flush({parent: group});

  const artwork = new THREE.Mesh(
    new THREE.PlaneGeometry(14.2, 7.9875),
    new THREE.MeshBasicMaterial({map: createCityAdTexture(campaign)})
  );
  artwork.position.z = 0.29;
  group.add(artwork);
  loadCityAdImage(campaign, artwork.material);
  // un po' attenuato di giorno, pienamente illuminato di notte
  WorldKit.animators.push((time, night) => artwork.material.color.setScalar(0.82 + night * 0.18));

  group.position.set(position.x, position.y, position.z);
  group.rotation.y = rotationY;
  group.scale.set(scale, scale, scale);
  scene.add(group);
  return group;
}

// materiali condivisi dell'arredo urbano
function worldMaterials() {
  return WorldKit.cached('shared', () => {
    const {mat, nightGlow} = WorldKit;
    const std = options => new THREE.MeshStandardMaterial(options);
    const surface = (map, offset, roughness = 0.95) => {
      map.repeat.set(1, 1);
      return std({map, roughness, polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset});
    };
    const paint = color => std({color, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1});
    const pool = new THREE.MeshBasicMaterial({
      map: createGlowTexture(), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false
    });
    pool.visible = false;
    return {
      sidewalk: surface(paintPaving(createSidewalkTexture()), 2),
      grass: surface(createGrassTexture(), 3, 1),
      path: surface(paintPaving(createSidewalkTexture()), 4),
      apron: surface(paintAsphalt(createAsphaltTexture(256, 1), 512), 3),
      roof: std({map: createRoofTexture(), roughness: 0.96}),
      yellow: paint(0xf2c230),
      white: paint(0xdcdcd2),
      curb: mat(0xb8b6ad, 0.9),
      metal: mat(0x3a4146, 0.5, 0.6),
      steel: mat(0x9aa4a8, 0.4, 0.65),
      concrete: mat(0x8e918f, 0.95),
      trim: mat(0xd9d3c5, 0.85),
      dark: mat(0x25292d, 0.8),
      wood: mat(0x7a5233, 0.85),
      trunk: createBarkMaterial(),
      leaves: [['oak', 0xffffff], ['ash', 0xf0f4e0], ['oak', 0xcfe0c4]].map(([n, c]) => createLeafMaterial(n, c)),
      pine: createLeafMaterial('pine', 0xe4eee0),
      flowers: [0xe5484d, 0xf2c230, 0xe879c9].map(c => mat(c, 0.8)),
      lampBulb: nightGlow(std({color: 0xfff1cc, emissive: 0xffc56b}), 1.6, 0.05),
      beacon: std({color: 0x55100c, emissive: 0xff2616, emissiveIntensity: 0}),
      signalRed: std({color: 0x3a0d0b, emissive: 0xff2a1a, emissiveIntensity: 0}),
      signalYellow: std({color: 0x3a2c08, emissive: 0xffb300, emissiveIntensity: 0}),
      signalGreen: std({color: 0x0a2e17, emissive: 0x22ff77, emissiveIntensity: 0}),
      pool
    };
  });
}

// ---------------------------------------------------------------------
// 3. ARREDO URBANO
// ---------------------------------------------------------------------
// generatore separato: i dettagli non cambiano la disposizione della citta'
function detailRandom(seed) {
  let a = Math.floor(Math.abs(seed)) % 2147483646 + 1;
  return () => (a = a * 16807 % 2147483647) / 2147483647;
}

// texture da ez-tree (licenza MIT, vedi images/trees/LICENSE-ez-tree.txt)
function treeTexture(file) {
  const t = new THREE.TextureLoader().load('images/trees/' + file);
  t.anisotropy = 8;
  return t;
}

function createBarkMaterial() {
  const map = treeTexture('bark.jpg');
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return new THREE.MeshStandardMaterial({map, color: 0xd8cec0, roughness: 1});
}

// rametto con foglie vere, ritagliato con alphaTest (anche nelle ombre)
function createLeafMaterial(name, color) {
  const map = treeTexture(name + '.png');
  const m = new THREE.MeshLambertMaterial({color, map, alphaTest: 0.4});
  m.userData.foliage = true;
  m.userData.depth = WorldKit.cached('leafDepth_' + name, () =>
    new THREE.MeshDepthMaterial({depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.4}));
  return m;
}

// copia di un materiale riservata a un livello grafico
function detailMaterial(material, tier) {
  if (!tier) return material;
  return WorldKit.cached(`tier|${material.uuid}|${tier}`, () => {
    const keep = material.userData;
    material.userData = {};
    const copy = material.clone();
    material.userData = keep;
    copy.userData = {tier, depth: keep.depth, foliage: keep.foliage};
    return copy;
  });
}

// stesso batch, ma tutto cio' che vi si aggiunge appartiene a quel livello
function detailBatch(batch, tier) {
  const view = Object.create(batch);
  view.add = (geometry, material, ...place) => batch.add(geometry, detailMaterial(material, tier), ...place);
  return view;
}

const _up = new THREE.Vector3(0, 1, 0);

// ramo continuo e affusolato lungo una curva
function addTube(batch, material, points, r0, r1, sides, segments) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segments, false);
  const length = curve.getLength(), around = Math.max(1, Math.round(r0 * 6));
  const pos = [], nor = [], uv = [], index = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments, p = curve.getPointAt(t), radius = r0 + (r1 - r0) * t;
    for (let j = 0; j <= sides; j++) {
      const a = j / sides * Math.PI * 2;
      const n = frames.normals[i].clone().multiplyScalar(Math.cos(a))
        .addScaledVector(frames.binormals[i], Math.sin(a));
      pos.push(p.x + n.x * radius, p.y + n.y * radius, p.z + n.z * radius);
      nor.push(n.x, n.y, n.z);
      uv.push(j / sides * around, t * length / 1.6);
      if (i < segments && j < sides) {
        const k = i * (sides + 1) + j;
        index.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  batch.add(g, material);
  return curve;
}

// rametto fotografico: parte da "base" e cresce verso "dir" (due piani incrociati)
function addSprig(batch, material, r, base, dir, length, center) {
  const d = dir.clone().normalize();
  const side = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).cross(d).normalize();
  const other = side.clone().cross(d);
  const pos = [], nor = [], uv = [], index = [];
  [side, other].forEach((across, plane) => {
    [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([u, v]) => {
      const p = base.clone().addScaledVector(across, (u - 0.5) * length).addScaledVector(d, (v - 0.04) * length);
      const n = p.clone().sub(center).normalize().addScaledVector(_up, 0.7).normalize();
      pos.push(p.x, p.y, p.z);
      nor.push(n.x, n.y, n.z);
      uv.push(u, v);
    });
    const k = plane * 4;    // due facce, stesse normali: nessun lato nero
    index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k, k + 2, k + 1, k + 1, k + 2, k + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  batch.add(g, material);
}

// direzione che si apre di "spread" radianti rispetto a "axis", ruotata di "turn"
function branchDirection(axis, spread, turn) {
  const a = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : _up).normalize();
  const b = new THREE.Vector3().crossVectors(axis, a);
  return axis.clone().multiplyScalar(Math.cos(spread))
    .addScaledVector(a, Math.sin(spread) * Math.cos(turn))
    .addScaledVector(b, Math.sin(spread) * Math.sin(turn)).normalize();
}

// punti di un ramo che parte in "dir", serpeggia e si piega (lift > 0 verso l'alto)
function branchPoints(r, from, dir, length, lift) {
  return [0, 0.34, 0.68, 1].map(t => from.clone().addScaledVector(dir, length * t)
    .add(new THREE.Vector3((r() - 0.5) * 0.22 * length * t, lift * length * t * t, (r() - 0.5) * 0.22 * length * t)));
}

// Senza "batch" l'albero viene aggiunto subito alla scena.
function addTree(x, z, scale = 1, batch = null) {
  const m = worldMaterials();
  const own = batch || new WorldKit.Batch();
  const leaf = WorldKit.pick(m.leaves);
  const turn = WorldKit.random() * Math.PI * 2;
  const s = scale * WorldKit.range(0.85, 1.15);
  const conifer = WorldKit.random() < 0.22;
  const r = detailRandom((x * 928.3 + z * 517.7) * 100);
  const at = (ox, oy, oz) => new THREE.Vector3(x + ox * s, oy * s, z + oz * s);
  const mid = detailBatch(own, 1), high = detailBatch(own, 2);
  const center = at(0, 4.4, 0);

  addTube(own, m.trunk, [at(0, 0, 0), at(0, 0.25, 0), at(0, 0.6, 0)], 0.55 * s, 0.3 * s, 12, 4);
  for (let k = 0; k < 6; k++) {                       // radici affioranti (alta)
    const a = turn + k * Math.PI / 3 + r() * 0.5, c = Math.cos(a), n = Math.sin(a);
    addTube(high, m.trunk, [at(c * 0.15, 0.55, n * 0.15), at(c * 0.45, 0.14, n * 0.45), at(c * 0.95, 0, n * 0.95)],
      0.17 * s, 0.03 * s, 6, 5);
  }

  if (conifer) {
    addTube(own, m.trunk, [at(0, 0.4, 0), at(0.04, 3, 0), at(0, 5.6, 0.04), at(0, 7.6, 0)], 0.3 * s, 0.03 * s, 9, 9);
    for (let i = 0; i < 46; i++) {                    // palchi a spirale, penduli con punta in su
      const t = i / 46, a = turn + i * 2.4 + r() * 0.3, reach = (2.5 * (1 - t) + 0.45) * s;
      const from = at(0, 1.7 + t * 5.3, 0);
      const dir = new THREE.Vector3(Math.cos(a), -0.28 + t * 0.5, Math.sin(a)).normalize();
      const tier = i % 3 === 2 ? 1 : 0;
      const curve = addTube([own, mid][tier], m.trunk, branchPoints(r, from, dir, reach, 0.14),
        0.07 * s * (1 - t * 0.6), 0.01 * s, 5, 4);
      [[own, mid][tier], mid, high].forEach((target, level) => {
        const spot = [0.45, 0.2, 0.7][level];
        const p = curve.getPointAt(spot), tangent = curve.getTangentAt(spot);
        addSprig(target, m.pine, r, p, tangent, Math.max(0.7 * s, reach * [0.68, 0.6, 0.48][level]), from);
      });
    }
    addSprig(own, m.pine, r, at(0, 6.8, 0), _up, 1.3 * s, center);
  } else {
    const lean = () => (r() - 0.5) * 0.45;
    const trunk = addTube(own, m.trunk,
      [at(0, 0.4, 0), at(lean() * 0.4, 1.7, lean() * 0.4), at(lean(), 3.3, lean()), at(lean(), 5.1, lean())],
      0.3 * s, 0.05 * s, 11, 10);
    const sprigs = (target, curve, spots, size, spread) => spots.forEach(t => {
      const dir = branchDirection(curve.getTangentAt(t), spread * (0.6 + r() * 0.8), r() * Math.PI * 2);
      addSprig(target, leaf, r, curve.getPointAt(t), dir, size * (0.8 + r() * 0.4) * s, center);
    });
    for (let k = 0; k < 8; k++) {                     // branche principali
      const h = 0.34 + k * 0.075, a = turn + k * 2.4 + r() * 0.3;
      const dir = new THREE.Vector3(Math.cos(a), 0.25 + k * 0.14, Math.sin(a)).normalize();
      const limb = addTube(own, m.trunk, branchPoints(r, trunk.getPointAt(h), dir, (2.35 - k * 0.14) * s, 0.2),
        (0.15 - k * 0.011) * s, 0.018 * s, 7, 7);
      sprigs(own, limb, [0.55, 0.7, 0.85], 1.35, 0.9);
      sprigs(own, limb, [1, 1], 1.45, 0.45);
      [0.3, 0.48, 0.64, 0.8].forEach((t, j) => {      // rami secondari (media)
        const d2 = branchDirection(limb.getTangentAt(t), 0.8 + r() * 0.4, j * 2.4 + r());
        const sub = addTube(mid, m.trunk, branchPoints(r, limb.getPointAt(t), d2, (1.15 - j * 0.13) * s, 0.16),
          0.055 * s * (1 - t * 0.5), 0.01 * s, 5, 4);
        sprigs(mid, sub, [0.6, 1], 1.1, 0.7);
        [0.4, 0.75].forEach(u => {                    // rametti (alta)
          const d3 = branchDirection(sub.getTangentAt(u), 0.9, r() * Math.PI * 2);
          const twig = addTube(high, m.trunk, branchPoints(r, sub.getPointAt(u), d3, 0.55 * s, 0.1),
            0.018 * s, 0.004 * s, 3, 2);
          sprigs(high, twig, [1], 0.85, 0.4);
        });
      });
    }
    sprigs(own, trunk, [0.82, 0.92, 1, 1, 1], 1.5, 0.8);
  }
  if (!batch) own.flush();
}

function addBush(batch, x, z, scale = 1) {
  const leaf = WorldKit.pick(worldMaterials().leaves);
  const r = detailRandom((x * 311.1 + z * 773.9) * 100);
  const center = new THREE.Vector3(x, 0.2 * scale, z);
  [14, 10, 12].forEach((count, tier) => {
    for (let i = 0; i < count; i++) {
      const dir = branchDirection(_up, 0.2 + r() * 1.3, r() * Math.PI * 2);
      const base = new THREE.Vector3(x + dir.x * scale * 0.4, 0.05, z + dir.z * scale * 0.4);
      addSprig(detailBatch(batch, tier), leaf, r, base, dir, (0.75 + r() * 0.5) * scale, center);
    }
  });
}

// angle: direzione (rotazione Y) verso cui sporge il braccio
function addStreetLamp(batch, glowBatch, x, z, angle) {
  const m = worldMaterials();
  const dx = Math.sin(angle), dz = Math.cos(angle);
  batch.cylinder(0.2, 0.26, 0.5, m.metal, x, 0.25, z);
  batch.cylinder(0.13, 0.16, 0.9, m.metal, x, 0.9, z, 10);
  batch.cylinder(0.07, 0.11, 4.4, m.metal, x, 3.5, z, 10);
  const arm = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, 5.6, z),
    new THREE.Vector3(x, 6.3, z), new THREE.Vector3(x + dx * 1.25, 6.02, z + dz * 1.25));
  batch.add(new THREE.TubeGeometry(arm, 12, 0.055, 8), m.metal);
  const head = new THREE.SphereGeometry(1, 14, 8);
  head.scale(0.25, 0.12, 0.45);
  batch.add(head, m.metal, x + dx * 1.4, 5.93, z + dz * 1.4, angle);
  batch.box(0.34, 0.08, 0.6, m.lampBulb, x + dx * 1.4, 5.8, z + dz * 1.4, angle);
  glowBatch.flat(9, 9, m.pool, x + dx * 1.8, 0.09, z + dz * 1.8);
}

function addBench(batch, x, z, angle) {
  const m = worldMaterials();
  const c = Math.cos(angle), s = Math.sin(angle);
  const part = (w, h, d, material, lx, y, lz) =>
    batch.box(w, h, d, material, x + lx * c + lz * s, y, z - lx * s + lz * c, angle);
  [-0.2, 0, 0.2].forEach(lz => part(2.2, 0.06, 0.16, m.wood, 0, 0.52, lz));
  [0.72, 0.9, 1.08].forEach((y, i) => part(2.2, 0.13, 0.05, m.wood, 0, y, -0.3 - i * 0.04));
  [-0.95, 0, 0.95].forEach(lx => {
    part(0.07, 0.06, 0.6, m.dark, lx, 0.46, 0);
    [-0.23, 0.23].forEach(lz => part(0.07, 0.46, 0.07, m.dark, lx, 0.23, lz));
    part(0.07, 0.72, 0.06, m.dark, lx, 0.82, -0.36);
    if (lx) {
      part(0.09, 0.05, 0.55, m.dark, lx, 0.74, -0.03);
      part(0.06, 0.24, 0.06, m.dark, lx, 0.62, 0.2);
    }
  });
}

function addHydrant(batch, x, z) {
  const red = WorldKit.mat(0xc23a2b, 0.55, 0.2);
  batch.cylinder(0.2, 0.24, 0.65, red, x, 0.35, z);
  batch.add(new THREE.SphereGeometry(0.21, 8, 6), red, x, 0.68, z);
  batch.cylinder(0.09, 0.09, 0.62, red, x, 0.45, z, 8, 0, Math.PI / 2);
  batch.cylinder(0.31, 0.31, 0.07, red, x, 0.07, z, 12);
  batch.cylinder(0.25, 0.25, 0.06, red, x, 0.66, z, 12);
  batch.cylinder(0.05, 0.05, 0.12, red, x, 0.92, z, 6);
  [-0.33, 0.33].forEach(o => detailBatch(batch, 2).cylinder(0.115, 0.115, 0.06, worldMaterials().steel, x + o, 0.45, z, 6, 0, Math.PI / 2));
}

function addBin(batch, x, z) {
  const m = worldMaterials();
  batch.cylinder(0.34, 0.28, 0.9, WorldKit.mat(0x2f5d46, 0.7, 0.2), x, 0.45, z, 10);
  batch.cylinder(0.38, 0.38, 0.07, m.metal, x, 0.93, z, 14);
  batch.add(new THREE.SphereGeometry(0.36, 14, 6, 0, Math.PI * 2, 0, Math.PI * 0.28), m.metal, x, 0.7, z);
  for (let k = 0; k < 12; k++) {
    const a = k * Math.PI / 6;
    detailBatch(batch, 2).box(0.035, 0.82, 0.035, m.metal, x + Math.cos(a) * 0.32, 0.47, z + Math.sin(a) * 0.32, -a);
  }
}

function addTrafficLight(batch, x, z) {
  const m = worldMaterials();
  batch.cylinder(0.09, 0.12, 4.2, m.metal, x, 2.1, z);
  batch.box(0.45, 1.25, 0.45, m.dark, x, 4.55, z);
  batch.cylinder(0.2, 0.24, 0.35, m.metal, x, 0.18, z, 10);
  batch.cylinder(0.02, 0.3, 0.14, m.dark, x, 5.24, z, 4);
  [[m.signalRed, 4.95], [m.signalYellow, 4.55], [m.signalGreen, 4.15]].forEach(([lamp, y]) => {
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2, dx = Math.sin(a), dz = Math.cos(a);
      batch.cylinder(0.13, 0.13, 0.04, lamp, x + dx * 0.235, y, z + dz * 0.235, 14,
        dz ? Math.PI / 2 : 0, dx ? Math.PI / 2 : 0);
      detailBatch(batch, 1).box(0.32, 0.04, 0.2, m.dark, x + dx * 0.32, y + 0.16, z + dz * 0.32, a);
    }
  });
}

// ---------------------------------------------------------------------
// 4. EDIFICI
// ---------------------------------------------------------------------
function addStructureMesh(mesh, meshes) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  meshes.push(mesh);
  return mesh;
}

// vetrina con facciata rivolta verso +z
function addBuildingWindow(x, y, z, width, height, meshes, frameMat, glassMat) {
  const batch = new WorldKit.Batch();
  batch.box(width, height, 0.18, frameMat, x, y, z);
  batch.box(width - 0.35, height - 0.35, 0.06, glassMat, x, y, z + 0.1);
  batch.box(0.08, height - 0.2, 0.06, frameMat, x, y, z + 0.15);
  batch.box(width - 0.2, 0.08, 0.06, frameMat, x, y + height * 0.22, z + 0.15);
  batch.box(width + 0.3, 0.16, 0.4, worldMaterials().trim, x, y - height / 2 - 0.05, z + 0.05);
  meshes.push(...batch.flush({x, z}));
}

function buildPoliceStation(cx, cz, lotSize) {
  const m = worldMaterials();
  const {mat, nightGlow, Batch} = WorldKit;
  const width = lotSize * 0.8;
  const depth = lotSize * 0.31;
  const height = 9.5;
  const buildingZ = cz + 11.5;
  const frontZ = buildingZ - depth / 2;
  const wallMat = new THREE.MeshStandardMaterial({map: createSidingTexture(), color: 0xc3ccd2, roughness: 0.9});
  const blue = mat(0x183e63, 0.65);
  const door = mat(0x4b5963, 0.6, 0.3);
  const glass = nightGlow(new THREE.MeshStandardMaterial({color: 0x477b96, emissive: 0xbfe0ff, metalness: 0.4, roughness: 0.18}), 0.75);

  const batch = new Batch();
  batch.flat(lotSize * 0.98, lotSize * 0.68, m.apron, cx, 0.045, cz - 4, 12);

  const building = new THREE.Mesh(WorldKit.tiledBox(width, height, depth, 4, 4), wallMat);
  building.position.set(cx, height / 2, buildingZ);
  building.castShadow = building.receiveShadow = true;
  scene.add(building);
  buildingsAABB.push({
    minX: cx - width / 2, maxX: cx + width / 2,
    minZ: buildingZ - depth / 2, maxZ: buildingZ + depth / 2,
    maxY: height
  });

  // zoccolo, fascia blu, cornicione
  batch.box(width + 0.2, 0.6, depth + 0.2, m.concrete, cx, 0.3, buildingZ);
  batch.box(width + 0.25, 0.4, depth + 0.25, blue, cx, 4.35, buildingZ);
  batch.box(width + 0.7, 0.45, depth + 0.7, blue, cx, height + 0.15, buildingZ);
  batch.box(width - 0.4, 0.12, depth - 0.4, m.roof, cx, height + 0.42, buildingZ);

  [-9, -3, 3, 9].forEach(offset => {
    const x = cx + offset;
    batch.box(4.8, 1.85, 0.1, m.trim, x, 5.55, frontZ - 0.04);
    batch.box(4.5, 1.55, 0.12, glass, x, 5.55, frontZ - 0.08);
    batch.box(0.1, 1.55, 0.16, m.metal, x, 5.55, frontZ - 0.1);
    batch.box(4.8, 3.85, 0.1, blue, x, 2.0, frontZ - 0.04);
    batch.box(4.5, 3.6, 0.16, door, x, 1.9, frontZ - 0.08);
    for (let slat = 0; slat < 5; slat++) {
      batch.box(4.3, 0.07, 0.05, m.metal, x, 0.7 + slat * 0.6, frontZ - 0.18);
    }
    batch.box(0.35, 0.25, 0.25, m.lampBulb, x, 4.05, frontZ - 0.25);
  });
  [-1, 1].forEach(side => {                       // finestre laterali
    [-depth * 0.25, depth * 0.25].forEach(oz => {
      batch.box(0.14, 1.6, 2.4, glass, cx + side * (width / 2 + 0.04), 6.4, buildingZ + oz);
      batch.box(0.14, 1.6, 2.4, glass, cx + side * (width / 2 + 0.04), 2.3, buildingZ + oz);
    });
  });

  // parcheggi
  for (let line = 0; line <= 5; line++) {
    batch.flat(0.14, 22, m.white, cx + (line - 2.5) * 6, 0.065, cz - 4);
  }

  // tetto: impianti, antenna, lampeggianti
  batch.box(3.2, 0.9, 2.4, m.steel, cx - 8, height + 0.9, buildingZ);
  batch.box(2.2, 0.7, 1.8, m.steel, cx - 4, height + 0.8, buildingZ + 1);
  batch.cylinder(0.06, 0.1, 5, m.metal, cx + 9, height + 2.9, buildingZ);
  [3.2, 4.2].forEach(y => batch.box(1.6, 0.06, 0.06, m.metal, cx + 9, height + y, buildingZ));
  batch.add(new THREE.SphereGeometry(0.16, 8, 6), m.beacon, cx + 9, height + 5.5, buildingZ);
  const blueLight = new THREE.MeshStandardMaterial({color: 0x0b2a66, emissive: 0x2d7bff, emissiveIntensity: 0.3});
  [-1, 1].forEach(side => batch.box(0.7, 0.4, 0.5, blueLight, cx + side * 6.6, height + 0.6, frontZ + 0.2));
  WorldKit.animators.push((time, night) => {
    blueLight.emissiveIntensity = 0.25 + night * (0.7 + 0.7 * Math.max(0, Math.sin(time * 5)));
  });

  // aste portabandiera col tricolore
  const flagX = cx - width / 2 - 1.2;
  batch.cylinder(0.07, 0.09, 8, m.steel, flagX, 4, frontZ - 1);
  [0x1f8f4e, 0xf4f4f0, 0xcf3038].forEach((color, i) => {
    batch.box(0.55, 1.1, 0.05, mat(color, 0.8), flagX + 0.36 + i * 0.55, 7.3, frontZ - 1);
  });
  batch.flush({x: cx, z: cz});

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 2.6),
    new THREE.MeshBasicMaterial({map: createSignTexture('PAOLOZIA', '#173c61', '#e5c363')})
  );
  sign.position.set(cx, 7.9, frontZ - 0.14);
  sign.rotation.y = Math.PI;
  scene.add(sign);
}

function buildShop(cx, cz, lotSize, store) {
  const m = worldMaterials();
  const {mat, nightGlow, Batch} = WorldKit;
  const width = lotSize * 0.72;
  const depth = lotSize * 0.6;
  const height = 8.5;
  const buildingZ = cz - 1;
  const frontZ = buildingZ + depth / 2;
  const wallMat = new THREE.MeshStandardMaterial({map: createSidingTexture(), color: store.wall, roughness: 0.86});
  const frameMat = mat(0x303a40, 0.55, 0.35);
  const glassMat = nightGlow(new THREE.MeshStandardMaterial({color: 0x76a8b7, emissive: 0xffdca0, metalness: 0.35, roughness: 0.16}), 0.8, 0.04);
  const awningMat = mat(store.awning, 0.8);
  const meshes = [];

  addBuildingWindow(cx - 6.6, 2.5, frontZ + 0.08, 6.8, 3.8, meshes, frameMat, glassMat);
  addBuildingWindow(cx + 6.6, 2.5, frontZ + 0.08, 6.8, 3.8, meshes, frameMat, glassMat);

  const room = ShopInteriors.build({cx, buildingZ, width, depth, height, wallMat, store, meshes});

  const batch = new Batch();
  // zoccolo, parapetto e impianti sul tetto
  [-1, 1].forEach(s => batch.box(width / 2 - 1.6, 0.5, 0.15, m.concrete, cx + s * (width / 4 + 0.8), 0.25, frontZ + 0.06));
  batch.box(width + 0.8, 0.3, depth + 0.8, m.trim, cx, height + 0.1, buildingZ);
  batch.box(width - 0.2, 0.1, depth - 0.2, m.roof, cx, height + 0.3, buildingZ);
  [-1, 1].forEach(side => {
    batch.box(width + 0.4, 0.55, 0.3, m.concrete, cx, height + 0.5, buildingZ + side * (depth / 2 + 0.15));
    batch.box(0.3, 0.55, depth, m.concrete, cx + side * (width / 2 + 0.05), height + 0.5, buildingZ);
  });
  batch.box(2.6, 0.9, 2.0, m.steel, cx - width * 0.22, height + 0.8, buildingZ - 1.5);
  batch.cylinder(0.7, 0.7, 0.35, m.metal, cx + width * 0.2, height + 0.5, buildingZ + 1, 14);

  // finestre laterali
  [-1, 1].forEach(side => {
    [-depth * 0.25, depth * 0.2].forEach(oz => {
      const x = cx + side * (width / 2 + 0.05);
      batch.box(0.12, 2.4, 3.2, frameMat, x, 3.1, buildingZ + oz);
      batch.box(0.18, 2.1, 2.9, glassMat, x, 3.1, buildingZ + oz);
    });
  });

  // tenda a strisce inclinata con mantovana
  const awningWidth = width - 1.5;
  const awningZ = frontZ + 1.05;
  const stripes = 10, panelWidth = awningWidth / stripes;
  for (let i = 0; i < stripes; i++) {
    const material = i % 2 === 0 ? awningMat : m.trim;
    const x = cx - awningWidth / 2 + panelWidth * (i + 0.5);
    batch.box(panelWidth - 0.02, 0.12, 2.2, material, x, 5.0, awningZ, 0, 0.28);
    batch.box(panelWidth - 0.02, 0.42, 0.08, material, x, 4.5, awningZ + 1.07);
  }

  // fioriere e zerbino
  [-1, 1].forEach(side => {
    const x = cx + side * (width / 2 - 1.2);
    batch.cylinder(0.65, 0.5, 0.8, mat(0x9a6344, 0.86), x, 0.4, awningZ, 10);
    addBush(batch, x, awningZ, 0.9);
  });
  batch.box(2.6, 0.04, 1.2, m.dark, cx, 0.07, frontZ + 0.8);
  meshes.push(...batch.flush({x: cx, z: buildingZ}));

  const signMaterial = createStoreSignMaterial(store.label, store.sign);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(width - 5, 9), 2.1), signMaterial);
  sign.position.set(cx, 6.75, frontZ + 0.18);
  addStructureMesh(sign, meshes);
  sign.castShadow = false;

  const bounds = {
    minX: cx - width / 2 - 0.5,
    maxX: cx + width / 2 + 0.5,
    minZ: buildingZ - depth / 2 - 0.5,
    maxZ: awningZ + 1.1,
    maxY: height + 0.55
  };
  destructibleStructures.push({meshes, bounds, building: room.main, colliders: room.colliders, destroyed: false});
}

// palazzo generico (residenziale, centro o industriale)
function buildTower(cx, cz, lotSize, district, billboard = null) {
  const m = worldMaterials();
  const {range, pick, random, cached, mat, nightGlow, tiledBox, Batch} = WorldKit;
  const config = {
    downtown: {styles: ['glass', 'glass', 'plaster'], colors: [0x4f7f95, 0x66808c, 0x4d6e7a, 0x8a8f8c, 0xa39c8b], height: [20, 70], min: 0.55},
    residential: {styles: ['brick', 'plaster'], colors: [0xc4a98a, 0xa8604a, 0xb9b2a0, 0xd0ab72, 0x8f9a92, 0xb58476], height: [7, 20], min: 0.55},
    industrial: {styles: ['industrial'], colors: [0x8b877a, 0x6f7b7e, 0xa07b60, 0x5f6b6a], height: [7, 16], min: 0.78}
  }[district];

  const footprint = lotSize - 6;
  const height = range(...config.height);
  const bw = footprint * range(config.min, 0.95);
  const bd = footprint * range(config.min, 0.95);
  const style = pick(config.styles);
  const color = style === 'brick' ? pick([0xa8604a, 0x96533f, 0xb07a58]) : pick(config.colors);

  // texture condivise tra palazzi uguali, materiale proprio per ogni palazzo
  const map = cached(`facade|${style}|${color}`,
    () => createBuildingTexture(color, district === 'industrial', style));
  const facadeMat = nightGlow(new THREE.MeshStandardMaterial({
    map, emissive: 0xffffff, emissiveMap: map.userData.emissive,
    roughness: style === 'glass' ? 0.25 : 0.86,
    metalness: style === 'glass' ? 0.35 : 0.04
  }), 0.95);

  const building = new THREE.Mesh(
    tiledBox(bw, height, bd, 24, 27, 8),
    [facadeMat, facadeMat, m.roof, m.roof, facadeMat, facadeMat]
  );
  building.position.set(cx, height / 2, cz);
  building.castShadow = building.receiveShadow = true;
  scene.add(building);

  const batch = new Batch();
  const accent = style === 'glass' ? m.steel : style === 'brick' ? m.trim : m.concrete;

  // cornicione + parapetto
  const parapet = (w, d, y) => {
    [-1, 1].forEach(side => {
      batch.box(w + 0.5, 0.7, 0.35, accent, cx, y + 0.25, cz + side * d / 2);
      batch.box(0.35, 0.7, d - 0.2, accent, cx + side * w / 2, y + 0.25, cz);
    });
  };
  parapet(bw, bd, height);

  // piano terra
  if (district === 'industrial') {
    batch.box(bw + 0.2, 0.8, bd + 0.2, m.concrete, cx, 0.4, cz);
    [-0.25, 0.25].forEach(o => {
      const x = cx + o * bw;
      batch.box(4.4, 4.2, 0.2, m.metal, x, 2.1, cz + bd / 2 + 0.05);
      for (let k = 0; k < 6; k++) batch.box(4.1, 0.08, 0.08, m.steel, x, 0.6 + k * 0.62, cz + bd / 2 + 0.18);
      batch.box(4.8, 0.3, 0.3, mat(0xe0a526, 0.7), x, 4.35, cz + bd / 2 + 0.1);
    });
  } else {
    const shopMap = cached('storefront', createStorefrontTexture);
    const shopMat = cached('storefrontMat', () => nightGlow(new THREE.MeshStandardMaterial({
      map: shopMap, emissive: 0xffffff, emissiveMap: shopMap.userData.emissive, roughness: 0.6, metalness: 0.1
    }), 0.9));
    [[bw, 0, bd / 2, 0], [bw, 0, -bd / 2, Math.PI], [bd, bw / 2, 0, Math.PI / 2], [bd, -bw / 2, 0, -Math.PI / 2]]
      .forEach(([w, ox, oz, ry]) => {
        const plane = new THREE.PlaneGeometry(w, 3.4);
        WorldKit.scaleUV(plane, Math.max(1, Math.round(w / 14)), 1);
        batch.add(plane, shopMat, cx + ox + Math.sin(ry) * 0.08, 1.7, cz + oz + Math.cos(ry) * 0.08, ry);
      });
    batch.box(bw + 0.8, 0.28, bd + 0.8, accent, cx, 3.55, cz);
  }

  // lesene agli angoli
  if (style !== 'industrial') {
    [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
      batch.box(0.45, height, 0.45, accent, cx + sx * bw / 2, height / 2, cz + sz * bd / 2);
    }));
  }

  // balconi
  if (district === 'residential' && height > 9 && random() < 0.7 && !billboard) {
    const floor = height / Math.max(1, Math.round(height / 3.375));
    for (let y = floor * 2; y < height - 2; y += floor) {
      [-1, 1].forEach(side => {
        const z = cz + side * (bd / 2 + 0.55);
        batch.box(bw * 0.7, 0.18, 1.1, m.concrete, cx, y, z);
        batch.box(bw * 0.7, 0.08, 0.08, m.metal, cx, y + 0.95, z + side * 0.5);
        for (let k = 0; k <= 8; k++) {
          batch.box(0.06, 0.9, 0.06, m.metal, cx - bw * 0.35 + k * bw * 0.0875, y + 0.5, z + side * 0.5);
        }
      });
    }
  }

  // corona dei grattacieli oppure impianti sul tetto
  if (district === 'downtown' && height > 38) {
    const tw = bw * 0.62, td = bd * 0.62, th = range(5, 10);
    batch.add(tiledBox(tw, th, td, 24, 27, 8), facadeMat, cx, height + th / 2, cz);
    batch.box(tw + 0.4, 0.5, td + 0.4, accent, cx, height + th + 0.2, cz);
    const mast = range(6, 13);
    batch.cylinder(0.06, 0.2, mast, m.metal, cx, height + th + mast / 2, cz, 6);
    batch.add(new THREE.SphereGeometry(0.3, 8, 6), m.beacon, cx, height + th + mast + 0.2, cz);
    if (random() < 0.5) {                         // profilo al neon
      const neon = nightGlow(new THREE.MeshStandardMaterial({color: 0x223344, emissive: pick([0x25e6ff, 0xff3da6, 0xffb02e])}), 1.4, 0.05);
      [-1, 1].forEach(side => {
        batch.box(bw + 0.55, 0.14, 0.14, neon, cx, height + 0.65, cz + side * (bd / 2 + 0.14));
        batch.box(0.14, 0.14, bd + 0.2, neon, cx + side * (bw / 2 + 0.14), height + 0.65, cz);
      });
    }
  } else {
    for (let i = 0; i < 3; i++) {
      const x = cx + range(-0.3, 0.3) * bw, z = cz + range(-0.3, 0.3) * bd;
      batch.box(range(1.2, 3), range(0.5, 1.3), range(1.2, 2.4), m.steel, x, height + 0.5, z);
    }
    if (district === 'industrial') {
      [-0.28, 0.28].forEach(o => {
        const x = cx + o * bw, z = cz - bd * 0.22;
        batch.cylinder(0.7, 0.9, 6, m.concrete, x, height + 3, z, 12);
        batch.cylinder(0.76, 0.76, 0.5, mat(0xb8392c, 0.7), x, height + 5.5, z, 12);
      });
    } else if (random() < 0.45) {                 // serbatoio dell'acqua
      const x = cx - bw * 0.22, z = cz - bd * 0.22;
      [-0.8, 0.8].forEach(a => [-0.8, 0.8].forEach(b => batch.box(0.15, 1.8, 0.15, m.metal, x + a, height + 0.9, z + b)));
      batch.cylinder(1.4, 1.4, 2.2, m.wood, x, height + 2.9, z, 14);
      batch.add(new THREE.ConeGeometry(1.6, 0.9, 14), m.metal, x, height + 4.45, z);
    }
  }

  const bounds = {
    minX: cx - bw / 2, maxX: cx + bw / 2,
    minZ: cz - bd / 2, maxZ: cz + bd / 2,
    maxY: height
  };
  buildingsAABB.push(bounds);
  const meshes = [building, ...batch.flush({x: cx, z: cz})];

  // cartellone sulla facciata: crolla insieme al palazzo
  if (billboard) {
    const sides = {
      front: {x: cx, z: cz + bd / 2 + 0.25, rotation: 0, face: bw},
      back: {x: cx, z: cz - bd / 2 - 0.25, rotation: Math.PI, face: bw},
      right: {x: cx + bw / 2 + 0.25, z: cz, rotation: Math.PI / 2, face: bd},
      left: {x: cx - bw / 2 - 0.25, z: cz, rotation: -Math.PI / 2, face: bd}
    };
    const side = sides[billboard.side];
    const scale = Math.min(1, (side.face - 1.2) / 15);   // mai più largo della facciata
    const halfHeight = 4.8 * scale;
    const y = Math.min(height - halfHeight, Math.max(3.9 + halfHeight, height * 0.55));
    meshes.push(createCityBillboard(billboard.campaign, {x: side.x, y, z: side.z}, side.rotation, false, scale));
  }

  destructibleStructures.push({meshes, bounds, building, destroyed: false});
}

// ---------------------------------------------------------------------
// HELPER: crea rapidamente una mesh box con ombre attive
// (materiale nuovo a ogni chiamata, quindi modificabile liberamente)
// ---------------------------------------------------------------------
function makeBox(w, h, d, color, opts = {}) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness !== undefined ? opts.roughness : 0.8,
    metalness: opts.metalness !== undefined ? opts.metalness : 0.05,
    emissive: opts.emissive || 0x000000,
    emissiveIntensity: opts.emissiveIntensity || 0
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.castShadow = opts.castShadow !== false;
  mesh.receiveShadow = opts.receiveShadow !== false;
  return mesh;
}

// ---------------------------------------------------------------------
// CASE
// variant === null → casa del giocatore (visitabile, con interni)
// ---------------------------------------------------------------------
const HOUSE_STYLES = [
  {wall: 0xc25a47, roof: 0x3d424d, trim: 0xf0d3a0, door: 0x442b22},
  {wall: 0xe0d0b2, roof: 0x91503f, trim: 0xf6eee0, door: 0x583a2d},
  {wall: 0xc3d6c6, roof: 0x59656a, trim: 0xf6eee0, door: 0x385344},
  {wall: 0xe3d3c9, roof: 0x7a625a, trim: 0xf6eee0, door: 0x8a4a3a},
  {wall: 0xe8dcb6, roof: 0x717b4f, trim: 0xf6eee0, door: 0x595c40},
  {wall: 0xc6d9e4, roof: 0x567282, trim: 0xf6eee0, door: 0x3e5969},
  {wall: 0xe5c9ae, roof: 0x8f5b4c, trim: 0xf6eee0, door: 0x704b36}
];

function buildPlayerHouse(cx, cz, lotSize, variant = null) {
  const m = worldMaterials();
  const {mat, nightGlow, cached, tiledBox, scaleUV, Batch} = WorldKit;
  const isHome = variant === null;
  const style = HOUSE_STYLES[isHome ? 0 : 1 + variant % (HOUSE_STYLES.length - 1)];

  const houseX = cx + 1;
  const houseZ = cz - 6.5;
  const houseWidth = 15;
  const houseDepth = 12;
  const wallHeight = 3.2;
  const wallThickness = 0.45;
  const gableHeight = 2.1;
  const frontZ = houseZ + houseDepth / 2;
  const backZ = houseZ - houseDepth / 2;
  const leftX = houseX - houseWidth / 2;
  const rightX = houseX + houseWidth / 2;
  const doorWidth = 2.8;

  const siding = cached('siding', createSidingTexture);
  const houseMat = new THREE.MeshStandardMaterial({map: siding, color: style.wall, roughness: 0.82, side: THREE.DoubleSide});
  const roofMat = new THREE.MeshStandardMaterial({map: cached('shingles', createShingleTexture), color: style.roof, roughness: 0.9});
  const trimMat = mat(style.trim, 0.7);
  const doorMat = mat(style.door, 0.7);
  const brass = mat(0xd4af37, 0.3, 0.8);
  const glassMat = nightGlow(new THREE.MeshStandardMaterial({color: 0x78b8c9, emissive: 0xffc778, metalness: 0.35, roughness: 0.18}), 0.85, 0.03);

  // giardino e vialetto
  const garden = new Batch();
  garden.flat(lotSize, lotSize, m.grass, cx, 0.045, cz, 8);
  garden.flat(2.8, cz + lotSize / 2 - frontZ, m.path, houseX, 0.065, (frontZ + cz + lotSize / 2) / 2, 3);

  const shell = new Batch();               // tutto ciò che è "esterno casa"
  const addWall = (x, z, width, depth) => {
    const wall = new THREE.Mesh(tiledBox(width, wallHeight, depth, 2, 2), houseMat);
    wall.position.set(x, wallHeight / 2, z);
    wall.castShadow = wall.receiveShadow = true;
    scene.add(wall);
    if (isHome) {
      buildingsAABB.push({
        minX: x - width / 2, maxX: x + width / 2,
        minZ: z - depth / 2, maxZ: z + depth / 2
      });
    }
    return wall;
  };

  // Pareti con apertura centrale: il player può entrare dalla porta aperta.
  const segment = (houseWidth - doorWidth) / 2;
  const walls = [
    addWall(houseX, backZ, houseWidth, wallThickness),
    addWall(leftX, houseZ, wallThickness, houseDepth),
    addWall(rightX, houseZ, wallThickness, houseDepth),
    addWall(leftX + segment / 2, frontZ, segment, wallThickness),
    addWall(rightX - segment / 2, frontZ, segment, wallThickness)
  ];

  const lintelHeight = wallHeight - 2.35;
  shell.add(tiledBox(doorWidth, lintelHeight, wallThickness, 2, 2), houseMat, houseX, 2.35 + lintelHeight / 2, frontZ);

  // timpani
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-houseWidth / 2, 0);
  gableShape.lineTo(houseWidth / 2, 0);
  gableShape.lineTo(0, gableHeight);
  gableShape.closePath();
  [frontZ - wallThickness / 2, backZ - wallThickness / 2].forEach(z => {
    const g = new THREE.ExtrudeGeometry(gableShape, {depth: wallThickness, bevelEnabled: false});
    shell.add(scaleUV(g, 0.5, 0.5), houseMat, houseX, wallHeight, z);
  });

  shell.box(houseWidth - 0.8, 0.1, houseDepth - 0.8, mat(0xf0e7d4, 0.95), houseX, wallHeight - 0.05, houseZ);

  // tetto: le falde si incontrano in cima ai timpani
  const eave = 0.7;
  const halfRun = houseWidth / 2 + eave;
  const roofAngle = Math.atan2(gableHeight, houseWidth / 2);
  const slope = halfRun / Math.cos(roofAngle);
  const apexY = wallHeight + gableHeight + 0.14;
  const roofDepth = houseDepth + 1.2;
  [-1, 1].forEach(side => {
    shell.box(slope, 0.22, roofDepth, roofMat,
      houseX + side * halfRun / 2, apexY - Math.tan(roofAngle) * halfRun / 2, houseZ,
      0, 0, -side * roofAngle);
    [-1, 1].forEach(end => {                       // bordi frontali
      shell.box(slope, 0.2, 0.14, trimMat,
        houseX + side * halfRun / 2, apexY - Math.tan(roofAngle) * halfRun / 2 - 0.1,
        houseZ + end * (roofDepth / 2), 0, 0, -side * roofAngle);
    });
  });
  shell.box(0.45, 0.25, roofDepth + 0.1, trimMat, houseX, apexY + 0.1, houseZ);

  // comignolo e oblò
  shell.box(1.1, 2.4, 1.1, mat(0x9a4f3c, 0.95), houseX + 4, wallHeight + 1.8, houseZ - 2.5);
  shell.box(1.35, 0.2, 1.35, m.concrete, houseX + 4, wallHeight + 3.05, houseZ - 2.5);
  shell.cylinder(0.55, 0.55, 0.1, trimMat, houseX, wallHeight + 0.85, frontZ + 0.26, 16, Math.PI / 2);
  shell.cylinder(0.4, 0.4, 0.12, glassMat, houseX, wallHeight + 0.85, frontZ + 0.28, 16, Math.PI / 2);

  // spigoli, zoccolo, cornice porta, tettoia
  [leftX, rightX].forEach(x => [backZ, frontZ].forEach(z => {
    shell.box(0.55, wallHeight, 0.55, trimMat, x, wallHeight / 2, z);
  }));
  [-1, 1].forEach(side => {
    shell.box(0.18, 2.45, 0.58, trimMat, houseX + side * (doorWidth / 2 + 0.08), 1.22, frontZ);
    shell.box(0.16, 0.9, 0.16, m.dark, houseX + side * (doorWidth / 2 + 0.55), 1.9, frontZ + 0.3);
    shell.box(0.26, 0.35, 0.26, m.lampBulb, houseX + side * (doorWidth / 2 + 0.55), 2.2, frontZ + 0.36);
    shell.box(segment - 0.35, 0.35, 0.12, m.concrete, houseX + side * (doorWidth / 2 + segment / 2), 0.18, frontZ + 0.25);
  });
  shell.box(doorWidth + 1.2, 0.16, 1.3, roofMat, houseX, 2.75, frontZ + 0.75, 0, 0.18);
  shell.box(doorWidth + 0.6, 0.08, 0.9, m.concrete, houseX, 0.08, frontZ + 0.65);

  // Finestre applicate sulle due facce del muro (dentro e fuori).
  // [x, z, rotazione verso l'esterno]
  [
    [leftX + segment / 2, frontZ, 0],
    [rightX - segment / 2, frontZ, 0],
    [leftX, houseZ - 3.2, -Math.PI / 2],
    [rightX, houseZ - 1.5, Math.PI / 2]
  ].forEach(([x, z, rot]) => {
    [true, false].forEach(outside => {
      const ry = outside ? rot : rot + Math.PI;
      const nx = Math.sin(ry), nz = Math.cos(ry);
      const part = (w, h, d, material, lx, y, out) => shell.box(w, h, d, material,
        x + nx * (wallThickness / 2 + out) + nz * lx, y,
        z + nz * (wallThickness / 2 + out) - nx * lx, ry);
      part(2.3, 1.25, 0.06, trimMat, 0, 1.7, 0.03);
      part(2.1, 1.05, 0.04, glassMat, 0, 1.7, 0.07);
      part(0.07, 1.05, 0.04, trimMat, 0, 1.7, 0.1);
      part(2.1, 0.07, 0.04, trimMat, 0, 1.7, 0.1);
      part(2.45, 0.1, 0.24, trimMat, 0, 1.03, 0.1);
      if (outside) {
        [-1.45, 1.45].forEach(lx => part(0.45, 1.25, 0.08, doorMat, lx, 1.7, 0.05));
        part(2.2, 0.22, 0.35, m.wood, 0, 0.84, 0.18);
        for (let f = 0; f < 7; f++) part(0.18, 0.18, 0.18, m.flowers[f % 3], -0.9 + f * 0.3, 1.0, 0.24);
      }
    });
  });

  // porta: aperta verso l'esterno in casa del giocatore, chiusa nelle altre
  const doorAngle = isHome ? -Math.PI * 0.58 : 0;
  const hingeX = houseX - doorWidth / 2;
  const doorPart = (w, h, d, material, along, y, out) => shell.box(w, h, d, material,
    hingeX + Math.cos(doorAngle) * along + Math.sin(doorAngle) * out, y,
    frontZ + 0.2 - Math.sin(doorAngle) * along + Math.cos(doorAngle) * out, doorAngle);
  doorPart(doorWidth, 2.35, 0.12, doorMat, doorWidth / 2, 1.18, 0);
  [0.7, 1.7].forEach(y => doorPart(doorWidth - 0.7, 0.65, 0.03, trimMat, doorWidth / 2, y, 0.07));
  doorPart(0.12, 0.12, 0.28, brass, doorWidth - 0.3, 1.15, 0);

  // aiuole e cespugli lungo la facciata
  [leftX + 1.2, leftX + 3.4, rightX - 3.4, rightX - 1.2].forEach(x => addBush(garden, x, frontZ + 1.2, 0.75));
  [[-11, 10], [13, 10], [13, -10]].forEach(([ox, oz]) => addTree(cx + ox, cz + oz, 1, garden));
  // cassetta della posta
  garden.box(0.12, 1.1, 0.12, m.wood, houseX + 2.3, 0.55, cz + lotSize / 2 - 1);
  garden.box(0.45, 0.4, 0.7, mat(0x2d527c, 0.5, 0.3), houseX + 2.3, 1.25, cz + lotSize / 2 - 1);
  garden.flush({x: cx, z: cz});

  const floorMat = new THREE.MeshStandardMaterial({map: cached('planks', createPlankTexture), roughness: 0.75});
  shell.box(houseWidth - 0.8, 0.08, houseDepth - 0.8, floorMat, houseX, 0.06, houseZ);
  const shellMeshes = shell.flush({x: houseX, z: houseZ});

  if (!isHome) {
    const bounds = {
      minX: leftX, maxX: rightX,
      minZ: backZ, maxZ: frontZ,
      maxY: wallHeight + gableHeight + 0.2
    };
    buildingsAABB.push(bounds);
    destructibleStructures.push({
      meshes: [...walls, ...shellMeshes], bounds, building: walls[0], destroyed: false
    });
    return;
  }

  buildHomeInterior({houseX, houseZ, leftX, rightX, backZ, frontZ, wallHeight, wallThickness});
}

// ---------------------------------------------------------------------
// INTERNO — camera da letto sul retro, cucina/pranzo a sinistra e
// soggiorno a destra, divisi da una libreria bassa.
// ---------------------------------------------------------------------
function buildHomeInterior({houseX, houseZ, leftX, rightX, backZ, frontZ, wallHeight, wallThickness}) {
  const m = worldMaterials();
  const {mat, range, Batch} = WorldKit;
  const batch = new Batch();
  const inner = wallThickness / 2;

  // mobile: restituisce una funzione che piazza pezzi in coordinate locali
  const furniture = (x, z, angle = 0) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    return (w, h, d, material, lx, y, lz) =>
      batch.box(w, h, d, material, x + lx * c + lz * s, y, z - lx * s + lz * c, angle);
  };
  const solid = (x, z, halfW, halfD) =>
    buildingsAABB.push({minX: x - halfW, maxX: x + halfW, minZ: z - halfD, maxZ: z + halfD});

  const darkWood = mat(0x4a3324, 0.65);
  const midWood = mat(0x6b4930, 0.6);
  const fabric = mat(0x31607a, 0.9);
  const fabricDark = mat(0x26495e, 0.9);
  const cushion = mat(0x5791ad, 0.95);
  const white = mat(0xf2ece1, 0.9);

  // libreria divisoria
  const dividerZ = houseZ - 1.2;
  const shelf = furniture(houseX - 3.6, dividerZ);
  shelf(3.4, 0.1, 0.45, midWood, 0, 0.05, 0);
  shelf(3.4, 0.1, 0.45, midWood, 0, 1.5, 0);
  shelf(3.3, 0.06, 0.4, darkWood, 0, 0.75, 0);
  shelf(3.3, 1.45, 0.05, darkWood, 0, 0.78, -0.12);
  [-1.65, 0, 1.65].forEach(x => shelf(0.1, 1.5, 0.45, midWood, x, 0.77, 0));
  const books = [0xb5443c, 0x3c6fb5, 0x3fae5c, 0xd9a536, 0x8a4fd9].map(c => mat(c, 0.8));
  [0.1, 0.79].forEach(base => {
    for (let i = 0; i < 18; i++) {
      const x = -1.5 + i * 0.176;
      if (Math.abs(x) < 0.12) continue;
      const h = range(0.38, 0.6);
      shelf(0.12, h, 0.28, books[(i * 3) % books.length], x, base + h / 2, 0.06);
    }
  });
  solid(houseX - 3.6, dividerZ, 1.7, 0.22);

  // soggiorno: divano → tavolino → TV
  const sofaX = houseX + 3.5;
  const sofa = furniture(sofaX, houseZ + 2.2);
  sofa(2.6, 0.45, 1.0, fabric, 0, 0.3, 0);
  sofa(2.6, 0.75, 0.28, fabricDark, 0, 0.78, -0.42);
  [-1.25, 1.25].forEach(x => sofa(0.28, 0.65, 1.05, fabricDark, x, 0.48, 0));
  [-0.55, 0.55].forEach(x => sofa(1.05, 0.2, 0.75, cushion, x, 0.6, 0.08));
  sofa(0.5, 0.45, 0.16, mat(0xe0a53a, 0.9), -0.8, 0.92, -0.2);

  const table = furniture(sofaX, houseZ + 3.65);
  table(1.4, 0.08, 0.7, midWood, 0, 0.45, 0);
  [-0.6, 0.6].forEach(x => [-0.26, 0.26].forEach(z => table(0.08, 0.42, 0.08, darkWood, x, 0.22, z)));
  table(0.4, 0.06, 0.28, mat(0xb5443c, 0.8), -0.25, 0.52, 0.05);
  table(0.14, 0.16, 0.14, white, 0.35, 0.57, -0.1);

  const tvZ = houseZ + 5.3;
  const stand = furniture(sofaX, tvZ);
  stand(2.4, 0.5, 0.55, darkWood, 0, 0.3, 0);
  [-0.6, 0.6].forEach(x => stand(1.0, 0.3, 0.03, midWood, x, 0.3, -0.29));
  stand(0.15, 0.2, 0.12, m.dark, 0, 0.63, 0);
  stand(1.9, 1.05, 0.08, m.dark, 0, 1.22, 0);
  const screen = new THREE.MeshStandardMaterial({color: 0x101820, emissive: 0x2f7f9e, emissiveIntensity: 0.9});
  stand(1.78, 0.93, 0.03, screen, 0, 1.22, -0.055);
  WorldKit.animators.push(time => {
    screen.emissiveIntensity = 0.75 + Math.sin(time * 7.3) * 0.12 + Math.sin(time * 2.1) * 0.1;
  });

  batch.box(3.4, 0.025, 2.9, mat(0x9a5141, 1), sofaX, 0.112, houseZ + 3.3);
  batch.box(2.9, 0.027, 2.4, mat(0xd9b98a, 1), sofaX, 0.115, houseZ + 3.3);

  // cucina lungo la parete sinistra
  const kitchenWallX = leftX + 0.6;
  const kitchenZ = houseZ + 1.5;
  const kitchen = furniture(kitchenWallX, kitchenZ, Math.PI / 2);
  const cabinet = mat(0x3f5a66, 0.5, 0.15);
  kitchen(4.2, 0.92, 0.65, cabinet, 0, 0.55, 0);
  kitchen(4.3, 0.08, 0.75, mat(0xe8e6df, 0.25), 0, 1.05, 0);
  kitchen(4.2, 0.7, 0.05, mat(0xcfd6da, 0.35), 0, 1.45, -0.34);
  kitchen(4.2, 0.75, 0.35, cabinet, 0, 2.2, -0.2);
  for (let i = 0; i < 4; i++) {
    const x = -1.57 + i * 1.05;
    kitchen(0.98, 0.78, 0.03, mat(0x4c6d7b, 0.5, 0.15), x, 0.54, 0.34);
    kitchen(0.35, 0.05, 0.05, m.steel, x, 0.82, 0.37);
    kitchen(0.98, 0.66, 0.03, mat(0x4c6d7b, 0.5, 0.15), x, 2.2, -0.01);
  }
  kitchen(0.75, 0.03, 0.5, m.steel, -1.2, 1.105, 0);
  kitchen(0.07, 0.4, 0.07, m.steel, -1.2, 1.3, -0.26);
  kitchen(0.07, 0.06, 0.26, m.steel, -1.2, 1.49, -0.15);
  kitchen(1.05, 0.02, 0.6, m.dark, 1.2, 1.1, 0);
  [-0.22, 0.22].forEach(x => [-0.14, 0.14].forEach(z => {
    batch.cylinder(0.12, 0.12, 0.03, m.metal, kitchenWallX + z, 1.125, kitchenZ - 1.2 - x, 12);
  }));
  solid(kitchenWallX, kitchenZ, 0.4, 2.2);

  // pranzo
  const tableX = houseX - 2.0, tableZ = houseZ + 2.5;
  const dining = furniture(tableX, tableZ);
  dining(1.6, 0.08, 1.0, midWood, 0, 0.78, 0);
  [-0.7, 0.7].forEach(x => [-0.4, 0.4].forEach(z => dining(0.09, 0.75, 0.09, darkWood, x, 0.38, z)));
  batch.cylinder(0.2, 0.12, 0.14, white, tableX, 0.89, tableZ, 12);
  [0xe5484d, 0xf2a030, 0x8fc23a].forEach((c, i) => {
    batch.add(new THREE.SphereGeometry(0.09, 8, 6), mat(c, 0.6), tableX - 0.1 + i * 0.1, 0.99, tableZ + (i % 2) * 0.07);
  });
  [[-0.95, 0], [0.95, 0], [0, -0.75], [0, 0.75]].forEach(([ox, oz]) => {
    const chair = furniture(tableX + ox, tableZ + oz, Math.atan2(-ox, -oz));
    chair(0.44, 0.08, 0.44, midWood, 0, 0.48, 0);
    chair(0.44, 0.55, 0.06, midWood, 0, 0.8, -0.19);
    [-0.17, 0.17].forEach(x => [-0.17, 0.17].forEach(z => chair(0.05, 0.45, 0.05, darkWood, x, 0.23, z)));
  });

  // camera da letto
  const bedX = houseX - 2.0, bedZ = houseZ - 3.6;
  const bed = furniture(bedX, bedZ);
  bed(2.3, 0.35, 3.1, darkWood, 0, 0.24, 0);
  bed(2.15, 0.28, 2.95, white, 0, 0.53, 0);
  bed(2.22, 0.14, 1.9, mat(0x7a3f60, 0.95), 0, 0.7, 0.5);
  bed(2.23, 0.15, 0.3, mat(0xd9a9bd, 0.95), 0, 0.72, -0.5);
  [-0.55, 0.55].forEach(x => bed(0.75, 0.18, 0.45, white, x, 0.74, -1.15));
  bed(2.35, 1.1, 0.14, midWood, 0, 0.85, -1.55);
  solid(bedX, bedZ, 1.15, 1.55);

  const night = furniture(houseX - 0.4, houseZ - 4.9);
  night(0.6, 0.55, 0.5, midWood, 0, 0.35, 0);
  night(0.4, 0.05, 0.03, m.steel, 0, 0.45, 0.27);
  batch.cylinder(0.05, 0.09, 0.2, m.metal, houseX - 0.4, 0.73, houseZ - 4.9, 10);
  const shade = new THREE.MeshStandardMaterial({color: 0xf0d3a0, emissive: 0xf0d3a0, emissiveIntensity: 0.6, side: THREE.DoubleSide});
  batch.add(new THREE.ConeGeometry(0.22, 0.28, 14, 1, true), shade, houseX - 0.4, 0.95, houseZ - 4.9);

  const wardrobeX = rightX - 0.55, wardrobeZ = houseZ - 4.2;
  const wardrobe = furniture(wardrobeX, wardrobeZ, -Math.PI / 2);
  wardrobe(1.6, 2.3, 0.6, darkWood, 0, 1.15, 0);
  wardrobe(1.7, 0.1, 0.68, midWood, 0, 2.35, 0);
  [-0.4, 0.4].forEach(x => wardrobe(0.72, 2.05, 0.03, midWood, x, 1.15, 0.31));
  [-0.1, 0.1].forEach(x => wardrobe(0.05, 0.35, 0.06, mat(0xd4af37, 0.3, 0.8), x, 1.15, 0.35));
  solid(wardrobeX, wardrobeZ, 0.35, 0.85);

  batch.box(3.4, 0.025, 2.4, mat(0x5b4a7a, 1), bedX, 0.112, houseZ - 3.0);

  // pianta
  batch.cylinder(0.24, 0.18, 0.4, mat(0xa85c3a, 0.8), rightX - 0.8, 0.3, frontZ - 0.8, 12);
  [[0, 0.75, 0.3], [0.12, 1.05, 0.24], [-0.1, 1.25, 0.18]].forEach(([ox, y, r]) => {
    batch.add(new THREE.IcosahedronGeometry(r, 1), m.leaves[1], rightX - 0.8 + ox, y, frontZ - 0.8);
  });

  // quadri appena davanti alla superficie interna dei muri
  const picture = (x, z, angle, w, h, color) => {
    const p = furniture(x, z, angle);
    p(w + 0.12, h + 0.12, 0.05, darkWood, 0, 1.75, 0);
    p(w, h, 0.03, white, 0, 1.75, 0.02);
    p(w * 0.8, h * 0.35, 0.02, mat(color, 0.9), 0, 1.75 - h * 0.18, 0.035);
    p(h * 0.22, h * 0.22, 0.02, mat(0xf2a03a, 0.9), w * 0.18, 1.75 + h * 0.18, 0.035);
  };
  picture(houseX + 1.6, backZ + inner + 0.03, 0, 1.1, 1.2, 0x3f7f9e);
  picture(leftX + inner + 0.03, houseZ + 4.6, Math.PI / 2, 0.9, 0.7, 0x4f8c55);

  // plafoniera
  batch.box(0.04, 0.4, 0.04, m.dark, houseX, wallHeight - 0.3, houseZ);
  batch.add(new THREE.ConeGeometry(0.4, 0.3, 18, 1, true), shade, houseX, wallHeight - 0.6, houseZ);
  batch.flush({x: houseX, z: houseZ});

  const poster = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.6),
    new THREE.MeshStandardMaterial({map: createStarCityPosterTexture(), roughness: 0.75})
  );
  poster.position.set(rightX - inner - 0.04, 2.05, houseZ + 3.0);
  poster.rotation.y = -Math.PI / 2;
  scene.add(poster);

  // tre luci puntiformi in tutto: ogni PointLight in più costa prestazioni
  [[0xffd9a0, 1.3, 20, houseX, wallHeight - 0.7, houseZ],
   [0xfff2d8, 0.6, 8, kitchenWallX + 0.8, wallHeight - 0.5, kitchenZ],
   [0xffcf8a, 0.5, 5, houseX - 0.4, 1.1, houseZ - 4.7]].forEach(([color, intensity, distance, x, y, z]) => {
    const light = new THREE.PointLight(color, intensity, distance);
    light.position.set(x, y, z);
    scene.add(light);
  });
}

// ---------------------------------------------------------------------
// 5. CITTÀ
// ---------------------------------------------------------------------
const CITY_SHOPS = {
  '1,4': {label: 'BAR', floor: 0x6e4a32, wall: 0xd1ad88, sign: '#853f32', awning: 0xa94435},
  '3,2': {label: 'MARKET', floor: 0xb9b4a6, wall: 0xdcc99b, sign: '#2c7049', awning: 0x3b8a52},
  '4,7': {label: 'FARMACIA', floor: 0xc9d6d2, wall: 0xd3e0d0, sign: '#237d6c', awning: 0x3da48c},
  '6,1': {label: 'PIZZERIA', floor: 0x9a5a40, wall: 0xe0b794, sign: '#a34932', awning: 0xc2533b},
  '7,6': {label: 'PANETTERIA', floor: 0xa98560, wall: 0xe8d2a2, sign: '#93652f', awning: 0xc08c3d},
  '8,5': {label: 'OFFICINA', wall: 0xb4bbbd, sign: '#354f6d', awning: 0x466a90}
};
const CITY_BUILDING_BILLBOARDS = new Map([
  ['4,4', {campaign: 0, side: 'front'}],
  ['4,6', {campaign: 1, side: 'back'}],
  ['6,4', {campaign: 2, side: 'right'}],
  ['6,6', {campaign: 3, side: 'left'}]
]);
const CITY_HOUSE_BLOCKS = ['0,3', '2,5', '3,8', '5,1', '6,8', '8,3'];

// --- superfici stradali -------------------------------------------------
// Ridisegnano le texture con un generatore proprio: la disposizione della citta' non cambia.
function roadRandom(seed) {
  let v = seed;
  return () => (v = (v * 16807) % 2147483647) / 2147483647;
}

// disegna anche le copie oltre il bordo, cosi' la texture si ripete senza giunte
function seamless(n, x, y, reach, draw) {
  [-n, 0, n].forEach(dx => [-n, 0, n].forEach(dy => {
    if (x + dx + reach > 0 && x + dx - reach < n && y + dy + reach > 0 && y + dy - reach < n) draw(x + dx, y + dy);
  }));
}

function paintAsphalt(texture, n) {
  const c = texture.image, r = roadRandom(11);
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#393b3e';
  ctx.fillRect(0, 0, n, n);
  for (let i = 0; i < 40; i++) {                       // chiazze di usura
    const x = r() * n, y = r() * n, rad = n * (0.04 + r() * 0.12), tone = r() < 0.55 ? '18,19,21' : '112,112,110';
    seamless(n, x, y, rad, (px, py) => {
      const g = ctx.createRadialGradient(px, py, 0, px, py, rad);
      g.addColorStop(0, `rgba(${tone},0.16)`);
      g.addColorStop(1, `rgba(${tone},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    });
  }
  for (let i = 0; i < n * n / 11; i++) {               // graniglia
    const v = Math.floor(28 + r() * r() * 120);
    ctx.fillStyle = `rgba(${v},${v},${v + 2},0.75)`;
    const d = 1 + r() * 1.6;
    ctx.fillRect(r() * n, r() * n, d, d);
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (let i = 0; i < 9; i++) {                        // crepe, alcune sigillate col bitume
    let x = r() * n, y = r() * n;
    const path = [[0, 0]];
    for (let k = 0; k < 9; k++) path.push([path[k][0] + (r() - 0.5) * n * 0.04, path[k][1] + r() * n * 0.03]);
    ctx.strokeStyle = 'rgba(12,13,14,0.45)';
    ctx.lineWidth = i < 3 ? n / 420 : 1;
    seamless(n, x, y, n * 0.3, (px, py) => {
      ctx.beginPath();
      path.forEach(([a, b]) => ctx.lineTo(px + a, py + b));
      ctx.stroke();
    });
  }
  texture.needsUpdate = true;
  return texture;
}

// autobloccanti a correre (16 file, mattoni sfalsati)
function paintPaving(texture) {
  const c = texture.image, r = roadRandom(29), n = 512, h = 32, w = 64;
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#57544e';
  ctx.fillRect(0, 0, n, n);
  for (let row = 0; row < n / h; row++) {
    for (let col = 0; col < n / w; col++) {
      const x = col * w + (row % 2) * w / 2, y = row * h;
      const v = Math.floor(136 + r() * 30), warm = r() < 0.12 ? 14 : 4;
      [x, x - n].forEach(px => {
        ctx.fillStyle = `rgb(${v + warm},${v},${v - 6})`;
        ctx.fillRect(px + 1, y + 1, w - 2, h - 2);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(px + 1, y + 1, w - 2, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(px + 1, y + h - 3, w - 2, 2);
      });
    }
  }
  for (let i = 0; i < 14000; i++) {
    ctx.fillStyle = r() < 0.5 ? 'rgba(40,38,34,0.22)' : 'rgba(225,220,210,0.18)';
    ctx.fillRect(r() * n, r() * n, 2, 2);
  }
  for (let i = 0; i < 45; i++) {                       // macchie e gomme da masticare
    ctx.fillStyle = 'rgba(42,40,38,0.3)';
    ctx.beginPath();
    ctx.arc(8 + r() * (n - 16), 8 + r() * (n - 16), 1.5 + r() * r() * 7, 0, Math.PI * 2);
    ctx.fill();
  }
  texture.needsUpdate = true;
  return texture;
}

function roadMaterials() {
  return WorldKit.cached('road', () => {
    const make = (w, h, draw, opts = {}, offset = 2) => new THREE.MeshStandardMaterial({
      map: WorldKit.texture(WorldKit.canvas(w, h, draw), 1), roughness: 0.85,
      polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset, ...opts
    });
    const r = roadRandom(47);
    const paint = color => make(128, 128, ctx => {     // vernice consumata
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 900; i++) {
        ctx.fillStyle = `rgba(58,60,63,${0.15 + r() * 0.6})`;
        const d = 1 + r() * r() * 5;
        ctx.fillRect(r() * 128, r() * 128, d, d);
      }
    });
    return {
      white: paint('#d6d6cc'),
      yellow: paint('#e3b52f'),
      wear: make(256, 4, ctx => {                      // tracce di pneumatici e olio
        [[0.32, 0.3, 0.1], [0.68, 0.3, 0.1], [0.5, 0.2, 0.06]].forEach(([at, a, half]) => {
          const g = ctx.createLinearGradient((at - half) * 256, 0, (at + half) * 256, 0);
          g.addColorStop(0, 'rgba(8,8,10,0)');
          g.addColorStop(0.5, `rgba(8,8,10,${a})`);
          g.addColorStop(1, 'rgba(8,8,10,0)');
          ctx.fillStyle = g;
          ctx.fillRect((at - half) * 256, 0, half * 512, 4);
        });
      }, {transparent: true, depthWrite: false}, 1),
      manhole: make(128, 128, ctx => {
        ctx.fillStyle = '#4c4a47';
        ctx.fillRect(0, 0, 128, 128);
        ctx.strokeStyle = '#1f1e1d';
        ctx.lineWidth = 5;
        [60, 48, 20].forEach(rad => { ctx.beginPath(); ctx.arc(64, 64, rad, 0, Math.PI * 2); ctx.stroke(); });
        for (let a = 0; a < 16; a++) {
          ctx.beginPath();
          ctx.moveTo(64 + Math.cos(a * Math.PI / 8) * 22, 64 + Math.sin(a * Math.PI / 8) * 22);
          ctx.lineTo(64 + Math.cos(a * Math.PI / 8) * 45, 64 + Math.sin(a * Math.PI / 8) * 45);
          ctx.stroke();
        }
      }, {metalness: 0.4, roughness: 0.6}),
      curb: make(64, 64, ctx => {                      // cordoli in granito, uno al metro
        ctx.fillStyle = '#a9a8a2';
        ctx.fillRect(0, 0, 64, 64);
        for (let i = 0; i < 700; i++) {
          ctx.fillStyle = r() < 0.5 ? 'rgba(60,60,60,0.35)' : 'rgba(235,235,230,0.35)';
          ctx.fillRect(r() * 64, r() * 64, 1.5, 1.5);
        }
        ctx.fillStyle = '#4e4d4a';
        ctx.fillRect(0, 0, 2, 64);
      }, {}, 0),
      gutter: make(64, 64, ctx => {
        ctx.fillStyle = '#62625f';
        ctx.fillRect(0, 0, 64, 64);
        for (let i = 0; i < 500; i++) {
          ctx.fillStyle = 'rgba(25,25,22,0.35)';
          ctx.fillRect(r() * 64, r() * 64, 2, 2);
        }
      }, {}, 1),
      tactile: make(64, 64, ctx => {                   // pavimentazione tattile agli attraversamenti
        ctx.fillStyle = '#b39a4a';
        ctx.fillRect(0, 0, 64, 64);
        for (let x = 8; x < 64; x += 16) for (let y = 8; y < 64; y += 16) {
          ctx.fillStyle = '#6f5f2c';
          ctx.beginPath(); ctx.arc(x + 1, y + 1, 5, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#d4bb68';
          ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
        }
      }, {}, 5)
    };
  });
}

function buildRoadMarkings(batch) {
  const m = roadMaterials();
  const Y = 0.02;
  const half = ROAD_WIDTH / 2;
  for (let line = 0; line <= BLOCKS; line++) {
    const p = -CITY_HALF + line * BLOCK_SIZE;
    for (let seg = 0; seg < BLOCKS; seg++) {
      const start = -CITY_HALF + seg * BLOCK_SIZE + half;
      const end = start + BLOCK_SIZE - ROAD_WIDTH;
      const mid = (start + end) / 2;
      [true, false].forEach(vertical => {
        // across = distanza dal centro strada, along = posizione lungo la strada
        const mark = (material, across, along, wAcross, wAlong) => vertical
          ? batch.flat(wAcross, wAlong, material, p + across, Y, along, 1.5)
          : batch.flat(wAlong, wAcross, material, along, Y, p + across, 1.5);
        const length = end - start - 8;
        [-0.22, 0.22].forEach(o => mark(m.yellow, o, mid, 0.16, length));
        [-(half - 0.5), half - 0.5].forEach(o => mark(m.white, o, mid, 0.18, length));
        [start + 1.6, end - 1.6].forEach(along => {      // strisce pedonali
          for (let a = -half + 0.9; a <= half - 0.9; a += 1.3) mark(m.white, a, along, 0.65, 2.4);
        });
        mark(m.white, -half / 2, end - 3.5, half - 0.8, 0.4);  // linee di arresto
        mark(m.white, half / 2, start + 3.5, half - 0.8, 0.4);

        const span = end - start;
        const put = (geo, material, across, along, y, ry) => vertical
          ? batch.add(geo, material, p + across, y, along, ry)
          : batch.add(geo, material, along, y, p + across, ry);
        [-1, 1].forEach(side => {
          const wear = new THREE.PlaneGeometry(half - 0.6, span);
          wear.rotateX(-Math.PI / 2);
          put(wear, m.wear, side * 2.45, mid, 0.01, vertical ? 0 : Math.PI / 2);
          const shape = new THREE.Shape([[-0.12, 0], [0.12, 0], [0.12, 1.9], [0.45, 1.9], [0, 3.1],
            [-0.45, 1.9], [-0.12, 1.9]].map(q => new THREE.Vector2(q[0], q[1])));
          const arrow = new THREE.ShapeGeometry(shape);
          arrow.rotateX(-Math.PI / 2);
          const forward = side < 0;
          put(arrow, m.white, side * half / 2, forward ? end - 9 : start + 9, Y,
            vertical ? (forward ? Math.PI : 0) : (forward ? Math.PI / 2 : -Math.PI / 2));
        });
        const lid = new THREE.CircleGeometry(0.48, 24);
        lid.rotateX(-Math.PI / 2);
        const shift = (line * 13 + seg * 7 + (vertical ? 0 : 5)) % 17 - 8;
        put(lid, m.manhole, (line + seg) % 2 ? 2.45 : -2.45, mid + shift, 0.016, 0);
      });
    }
  }
}

// hole = lato di un eventuale piazzale centrale: li' sotto le lastre non vanno disegnate,
// perche' due superfici a pochi cm l'una dall'altra in lontananza si bucano a vicenda
function buildSidewalkBlock(batch, cx, cz, hole = 0) {
  const m = worldMaterials(), road = roadMaterials();
  const size = BLOCK_SIZE - ROAD_WIDTH;
  if (hole) {
    const square = side => [[-1, -1], [1, -1], [1, 1], [-1, 1]]
      .map(([x, y]) => new THREE.Vector2(x * side / 2, y * side / 2));
    const shape = new THREE.Shape(square(size));
    shape.holes.push(new THREE.Path(square(hole)));
    const frame = new THREE.ShapeGeometry(shape);
    WorldKit.scaleUV(frame, 1 / 6, 1 / 6);
    frame.rotateX(-Math.PI / 2);
    batch.add(frame, m.sidewalk, cx, 0.03, cz);
    GroundMap.add(size, size, cx, cz, 0.03);      // l'altezza dei piedi resta quella di prima
  } else batch.flat(size, size, m.sidewalk, cx, 0.03, cz, 6);
  [0, 1, 2, 3].forEach(k => {
    const ry = k * Math.PI / 2, sin = Math.round(Math.sin(ry)), cos = Math.round(Math.cos(ry));
    // coordinate locali: u lungo il lato, v verso l'esterno
    const put = (geo, material, u, v, y) =>
      batch.add(geo, material, cx + u * cos + v * sin, y, cz - u * sin + v * cos, ry);
    const flat = (w, d, tile) => {
      const g = new THREE.PlaneGeometry(w, d);
      WorldKit.scaleUV(g, w / tile, d / tile);
      g.rotateX(-Math.PI / 2);
      return g;
    };
    const curb = new THREE.BoxGeometry(size - 0.3, 0.14, 0.3);
    WorldKit.scaleUV(curb, size - 0.3, 1);
    put(curb, road.curb, -0.15, size / 2 - 0.15, 0.07);
    put(flat(size + 0.4, 0.4, 0.8), road.gutter, 0.2, size / 2 + 0.2, 0.012);
    [-1, 1].forEach(end => put(flat(2.2, 0.7, 0.5), road.tactile, end * (size / 2 - 1.6), size / 2 - 0.68, 0.036));
  });
}

// tombini, caditoie, dissuasori, armadietto elettrico e cartello
function addStreetDetails(batch, cx, cz, edge) {
  const m = worldMaterials();
  batch.cylinder(0.55, 0.55, 0.03, m.metal, cx + edge * 0.3, 0.04, cz - edge + 0.6, 20);
  batch.cylinder(0.44, 0.44, 0.035, m.dark, cx + edge * 0.3, 0.042, cz - edge + 0.6, 20);
  [-1, 1].forEach(side => {
    const gx = cx + side * (edge + 0.55), gz = cz - side * edge * 0.3;
    batch.box(0.45, 0.02, 0.9, m.dark, gx, 0.04, gz);
    for (let i = -3; i <= 3; i++) batch.box(0.4, 0.02, 0.04, m.steel, gx, 0.055, gz + i * 0.12);
  });
  for (let i = 0; i < 4; i++) {
    const bx = cx + edge - 1.3 - i * 1.3, bz = cz + edge + 0.5;
    batch.cylinder(0.08, 0.1, 0.8, m.dark, bx, 0.4, bz, 10);
    batch.add(new THREE.SphereGeometry(0.1, 10, 6), m.steel, bx, 0.82, bz);
  }
  batch.box(0.9, 1.1, 0.45, m.concrete, cx - edge, 0.58, cz - edge);
  batch.box(0.02, 0.95, 0.02, m.dark, cx - edge, 0.58, cz - edge + 0.235);
  batch.cylinder(0.04, 0.04, 2.6, m.steel, cx - edge, 1.3, cz + edge, 8);
  batch.cylinder(0.42, 0.42, 0.05, m.white, cx - edge, 2.7, cz + edge, 24, Math.PI / 2);
  batch.cylinder(0.34, 0.34, 0.06, WorldKit.mat(0x1f55b0, 0.5), cx - edge, 2.7, cz + edge, 24, Math.PI / 2);
}

function buildStreetFurniture(batch, glow, cx, cz) {
  const edge = (BLOCK_SIZE - ROAD_WIDTH) / 2 - 1;
  addStreetLamp(batch, glow, cx - edge, cz - edge * 0.5, -Math.PI / 2);
  addStreetLamp(batch, glow, cx + edge, cz + edge * 0.5, Math.PI / 2);
  addStreetLamp(batch, glow, cx + edge * 0.5, cz - edge, Math.PI);
  addStreetLamp(batch, glow, cx - edge * 0.5, cz + edge, 0);
  addTrafficLight(batch, cx + edge, cz + edge);
  addStreetDetails(detailBatch(batch, 1), cx, cz, edge);
  if (WorldKit.random() < 0.6) addHydrant(batch, cx - edge, cz + edge * 0.3);
  if (WorldKit.random() < 0.6) addBin(batch, cx + edge, cz - edge * 0.2);
}

function buildPark(batch, glow, cx, cz, lotSize, hasBillboard = false) {
  const m = worldMaterials();
  const {range, mat} = WorldKit;
  const half = lotSize / 2;
  // niente alberi davanti al cartellone (quelli esclusi finiscono in un batch scartato)
  const hidden = new WorldKit.Batch();
  const tree = (x, z, scale) => addTree(x, z, scale,
    hasBillboard && z < cz - 7 && Math.abs(x - cx) < 11 ? hidden : batch);
  batch.flat(lotSize, lotSize, m.grass, cx, 0.045, cz, 8);
  batch.flat(3.2, lotSize, m.path, cx, 0.06, cz, 4);
  batch.flat(lotSize, 3.2, m.path, cx, 0.065, cz, 4);

  // laghetto centrale (calpestabile, senza collisioni)
  const disc = (radius, material, y) => {
    const g = new THREE.CircleGeometry(radius, 32);
    g.rotateX(-Math.PI / 2);
    batch.add(g, material, cx, y, cz);
  };
  disc(6, m.path, 0.075);
  disc(3.8, m.concrete, 0.09);
  disc(3.4, WorldKit.cached('pond', () => new THREE.MeshStandardMaterial({color: 0x3d87a3, roughness: 0.08, metalness: 0.4})), 0.105);

  const r = detailRandom((cx * 131 + cz * 197) * 10);
  for (let i = 0; i < 48; i++) {
    const a = i / 48 * Math.PI * 2;
    const rock = new THREE.DodecahedronGeometry(0.2 + r() * 0.17, 0);
    rock.scale(1, 0.6, 1);
    detailBatch(batch, 1).add(rock, m.concrete, cx + Math.cos(a) * 3.6, 0.14, cz + Math.sin(a) * 3.6, r() * 6);
  }

  [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dz]) => {
    addBench(batch, cx + dx * 9 + dz * 2.5, cz + dz * 9 + dx * 2.5, Math.atan2(-dz, -dx));
    if (hasBillboard && dz === -1) return;
    addStreetLamp(batch, glow, cx + dx * 11 - dz * 2.4, cz + dz * 11 - dx * 2.4, Math.atan2(dz, dx));
  });

  [-1, 1].forEach(sx => [-1, 1].forEach(sz => {
    const quad = (a, b) => [cx + sx * range(a, b), cz + sz * range(a, b)];
    tree(...quad(half * 0.55, half * 0.82), range(0.9, 1.2));
    tree(cx + sx * range(half * 0.65, half * 0.85), cz + sz * range(5, half * 0.35), 0.85);
    tree(cx + sx * range(5, half * 0.35), cz + sz * range(half * 0.65, half * 0.85), 0.85);
    for (let i = 0; i < 3; i++) addBush(batch, ...quad(5.5, half * 0.8), range(0.6, 1));
    const [fx, fz] = quad(6, 9);
    const flower = WorldKit.pick(m.flowers);
    batch.cylinder(1.5, 1.6, 0.18, mat(0x4a3522, 1), fx, 0.1, fz, 14);
    for (let i = 0; i < 22; i++) {
      const a = range(0, Math.PI * 2), r = range(0, 1.3);
      batch.add(new THREE.IcosahedronGeometry(0.16, 0), flower, fx + Math.cos(a) * r, 0.32, fz + Math.sin(a) * r);
    }
  }));
}

function buildCity() {
  mapLocations.length = 0;
  const m = worldMaterials();
  const {Batch} = WorldKit;

  // terreno base (asfalto/strade)
  const groundSize = BLOCKS * BLOCK_SIZE + 40;
  const asphalt = paintAsphalt(createAsphaltTexture(512, groundSize / 24), 1024);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(groundSize, groundSize),
    new THREE.MeshStandardMaterial({map: asphalt, bumpMap: asphalt, bumpScale: 0.015, roughness: 0.9})
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const markings = new Batch();
  buildRoadMarkings(markings);
  markings.flush({cast: false});

  const centerBlock = Math.floor(BLOCKS / 2);
  const parkBlocks = new Set([
    `${centerBlock},${centerBlock}`,
    `${Math.floor(BLOCKS * 0.25)},${Math.floor(BLOCKS * 0.75)}`,
    `${Math.floor(BLOCKS * 0.75)},${Math.floor(BLOCKS * 0.25)}`
  ]);
  const lotSize = BLOCK_SIZE - ROAD_WIDTH - 6;

  for (let i = 0; i < BLOCKS; i++) {
    // un batch per colonna di isolati: poche draw call ma culling efficace
    let floor = new Batch(), props = new Batch(), glow = new Batch();
    const flushArea = () => {
      floor.flush({cast: false});
      props.flush();
      glow.flush({cast: false, receive: false});
    };

    for (let j = 0; j < BLOCKS; j++) {
      const cx = -CITY_HALF + i * BLOCK_SIZE + BLOCK_SIZE / 2;
      const cz = -CITY_HALF + j * BLOCK_SIZE + BLOCK_SIZE / 2;
      const key = `${i},${j}`;
      buildSidewalkBlock(floor, cx, cz, GasStation.has(key) ? GasStation.LOT : 0);
      buildStreetFurniture(props, glow, cx, cz);

      if (i === POLICE_STATION_BLOCK.i && j === POLICE_STATION_BLOCK.j) {
        mapLocations.push({type: 'station', label: 'Caserma', x: cx, z: cz});
        buildPoliceStation(cx, cz, lotSize);
      } else if (i === 0 && j === 0) {
        buildPlayerHouse(cx, cz, lotSize);
      } else if (parkBlocks.has(key)) {
        const hasBillboard = i === centerBlock && j === centerBlock;
        buildPark(props, glow, cx, cz, lotSize, hasBillboard);
        if (hasBillboard) {
          createCityBillboard(4, {x: cx, y: 6.2, z: cz - lotSize / 2 + 1.5}, 0, true);
        }
      } else if (CITY_HOUSE_BLOCKS.includes(key)) {
        buildPlayerHouse(cx, cz, lotSize, CITY_HOUSE_BLOCKS.indexOf(key));
      } else if (GasStation.has(key)) {
        GasStation.build(cx, cz);
      } else if (CITY_SHOPS[key]) {
        mapLocations.push({type: 'shop', label: CITY_SHOPS[key].label, x: cx, z: cz});
        if (CITY_SHOPS[key].label === 'OFFICINA') Workshop.build(cx, cz, lotSize, CITY_SHOPS[key]);
        else buildShop(cx, cz, lotSize, CITY_SHOPS[key]);
      } else {
        const isDowntown = Math.abs(i - BLOCKS / 2) < 2 && Math.abs(j - BLOCKS / 2) < 2;
        const isIndustrial = i >= BLOCKS - 2 && j > 1 && j < BLOCKS - 2;
        const district = isDowntown ? 'downtown' : isIndustrial ? 'industrial' : 'residential';
        buildTower(cx, cz, lotSize, district, CITY_BUILDING_BILLBOARDS.get(key));
        if (district === 'residential') {
          const edge = (BLOCK_SIZE - ROAD_WIDTH) / 2 - 1.6;
          addTree(cx - edge, cz + edge * 0.1, 0.55, props);
          addTree(cx + edge * 0.1, cz + edge, 0.55, props);
        }
      }
    }
    flushArea();
  }
}

// ---------------------------------------------------------------------
// 6. CIELO, ACQUA, GIORNO/NOTTE
// ---------------------------------------------------------------------
function buildStarField() {
  const {random, range, pick, canvas, texture} = WorldKit;
  const starCount = 900;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  const tints = [[1, 1, 1], [0.75, 0.84, 1], [1, 0.9, 0.72]];

  for (let i = 0; i < starCount; i++) {
    positions[i * 3] = range(-380, 380);
    positions[i * 3 + 1] = range(90, 300);
    positions[i * 3 + 2] = range(-380, 380);
    const tint = pick(tints);
    const power = 0.35 + random() * random() * 0.65;
    colors.set(tint.map(c => c * power), i * 3);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  starField = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 2, sizeAttenuation: false, vertexColors: true,
      transparent: true, opacity: 0, depthWrite: false, fog: false
    })
  );
  starField.renderOrder = 1;
  scene.add(starField);

  const moonMap = texture(canvas(128, 128, ctx => {
    const halo = ctx.createRadialGradient(64, 64, 20, 64, 64, 64);
    halo.addColorStop(0, 'rgba(200,215,255,0.5)');
    halo.addColorStop(1, 'rgba(200,215,255,0)');
    ctx.fillStyle = halo; ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#eef1fa';
    ctx.beginPath(); ctx.arc(64, 64, 26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(150,160,185,0.45)';
    [[54, 55, 7], [73, 68, 9], [60, 76, 4], [74, 50, 4]].forEach(([x, y, r]) => {
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    });
  }));
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({
    map: moonMap, transparent: true, opacity: 0, depthWrite: false, fog: false
  }));
  moon.position.set(-170, 190, -280);
  moon.scale.set(55, 55, 1);
  scene.add(moon);
  WorldKit.animators.push((time, night) => { moon.material.opacity = night; });
}

// Luci, finestre, semafori e animazioni. daylight: 0 = notte, 1 = giorno.
function updateWorldLights(daylight, time) {
  const night = Math.max(0, 1 - Math.min(1, daylight * 2.2));
  WorldKit.nightList.forEach(({material, maxIntensity, dayIntensity}) => {
    material.emissiveIntensity = dayIntensity + (maxIntensity - dayIntensity) * night;
  });

  const m = worldMaterials();
  m.pool.opacity = night * 0.55;
  m.pool.visible = night > 0.01;
  m.beacon.emissiveIntensity = Math.sin(time * 3) > 0.6 ? 1.6 : 0.1;

  const phase = time % 14;                        // verde 7s, giallo 2s, rosso 5s
  m.signalGreen.emissiveIntensity = phase < 7 ? 1.3 : 0;
  m.signalYellow.emissiveIntensity = phase >= 7 && phase < 9 ? 1.3 : 0;
  m.signalRed.emissiveIntensity = phase >= 9 ? 1.3 : 0;

  WorldKit.animators.forEach(animate => animate(time, night));
  return night;
}

// chiamata ogni frame dal gioco: aggiorna anche tutto il resto del mondo
function updateStarField(daylight, time) {
  const night = updateWorldLights(daylight, time);
  if (!starField) return;
  const twinkle = 0.86 + Math.sin(time * 1.4) * 0.14;
  starField.material.opacity = night * twinkle;
}

function buildWater() {
  const {Batch, mat} = WorldKit;
  const m = worldMaterials();
  const waterSize = BLOCKS * BLOCK_SIZE;
  const map = createWaterTexture();
  const waterMat = new THREE.MeshStandardMaterial({
    map, roughness: 0.12, metalness: 0.35, transparent: true, opacity: 0.93
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(waterSize, waterSize), waterMat);
  water.rotation.x = -Math.PI / 2;
  water.position.set(-CITY_HALF - waterSize / 2, -0.3, 0);
  water.receiveShadow = true;
  scene.add(water);
  WorldKit.animators.push(time => {
    map.offset.set((time * 0.006) % 1, Math.sin(time * 0.25) * 0.015);
  });

  // banchina lungo il bordo del terreno
  const shoreX = -CITY_HALF - 20;
  const batch = new Batch();
  batch.box(1.2, 0.8, waterSize + 40, m.concrete, shoreX, -0.25, 0);
  for (let z = -CITY_HALF; z <= CITY_HALF; z += 9) {
    batch.cylinder(0.22, 0.28, 0.7, m.metal, shoreX + 0.1, 0.45, z);
    batch.cylinder(0.3, 0.3, 0.12, mat(0xe0a526, 0.7), shoreX + 0.1, 0.84, z);
  }
  batch.flush();
}

// ---------------------------------------------------------------------
// CAR
// ---------------------------------------------------------------------
// ---------------------------------------------------------------------