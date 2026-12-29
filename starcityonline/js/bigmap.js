// ---------------------------------------------------------------------
// MAPPA A SCHERMO INTERO stile GTA: trascina, zoom, waypoint, GPS, legenda
// ---------------------------------------------------------------------
const BigMap = (() => {
  let overlay, canvas, ctx, legend, info, frame = null, waypoint = null, pausedByMap = false, drag = null;
  const view = {x: 0, z: 0, zoom: 1}, mouse = {x: 0, y: 0};
  const PURPLE = '#b45cff';
  const FONT = "Consolas, 'Courier New', monospace";
  // stesso aspetto dei pannelli HUD del gioco
  const PANEL = 'position:absolute;box-sizing:border-box;background:rgba(0,0,0,0.76);border:1px solid rgba(255,255,255,0.62);' +
    'box-shadow:3px 3px 0 rgba(0,0,0,0.6);color:#fff;text-shadow:1px 1px 0 #000;text-transform:uppercase;' +
    'letter-spacing:1px;padding:9px 12px;font:bold 13px ' + FONT + ';';
  const isOpen = () => !!overlay && overlay.style.display !== 'none';
  const me = () => mode === 'car' ? car.position : player.position;
  const fit = () => Math.min(canvas.width, canvas.height) / (BLOCKS * BLOCK_SIZE * 1.25);
  const scale = () => fit() * view.zoom;
  const toScreen = (x, z) => [canvas.width / 2 + (x - view.x) * scale(), canvas.height / 2 + (z - view.z) * scale()];
  const toWorld = (sx, sy) => ({x: view.x + (sx - canvas.width / 2) / scale(), z: view.z + (sy - canvas.height / 2) / scale()});

  // ---- percorso GPS lungo la griglia delle strade ----
  const road = v => -CITY_HALF + Math.max(0, Math.min(BLOCKS, Math.round((v + CITY_HALF) / BLOCK_SIZE))) * BLOCK_SIZE;
  const inside = v => Math.max(-CITY_HALF, Math.min(CITY_HALF, v));
  function snap(p) {
    const x = road(p.x), z = road(p.z);
    return Math.abs(p.x - x) < Math.abs(p.z - z)
      ? {x, z: inside(p.z), vertical: true} : {x: inside(p.x), z, vertical: false};
  }
  function route() {
    const a = snap(me()), b = snap(waypoint), pts = [me(), a];
    if (a.vertical && !b.vertical) pts.push({x: a.x, z: b.z});
    else if (!a.vertical && b.vertical) pts.push({x: b.x, z: a.z});
    else if (a.vertical && a.x !== b.x) { const z = road((a.z + b.z) / 2); pts.push({x: a.x, z}, {x: b.x, z}); }
    else if (!a.vertical && a.z !== b.z) { const x = road((a.x + b.x) / 2); pts.push({x, z: a.z}, {x, z: b.z}); }
    pts.push(b, waypoint);
    return pts;
  }
  const length = pts => pts.reduce((sum, p, i) => i ? sum + Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) : 0, 0);

  function path(c, pts, map, width) {
    c.save();
    c.strokeStyle = PURPLE; c.lineWidth = width; c.lineJoin = 'round'; c.lineCap = 'round';
    c.beginPath();
    pts.forEach((p, i) => c[i ? 'lineTo' : 'moveTo'](...map(p.x, p.z)));
    c.stroke();
    c.restore();
  }
  function dot(c, x, y, r, color) {
    c.fillStyle = color; c.strokeStyle = '#000'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); c.stroke();
  }

  // chiamata da drawMinimap: percorso e waypoint anche sulla minimappa
  function overlayMinimap(c, map) {
    if (!waypoint) return;
    if (Math.hypot(me().x - waypoint.x, me().z - waypoint.z) < 8) { waypoint = null; return; }
    path(c, route(), map, 2.5);
    dot(c, ...map(waypoint.x, waypoint.z), 4, PURPLE);
  }

  // ---- punti di interesse (mappa e legenda) ----
  function places() {
    const list = mapLocations.map(l => ({name: l.label, x: l.x, z: l.z, type: l.type}));
    if (missionMarker) list.push({name: 'Missione', x: missionMarker.position.x, z: missionMarker.position.z, type: 'mission'});
    return list;
  }

  function draw() {
    if (!isOpen()) return;
    const W = canvas.width = window.innerWidth, H = canvas.height = window.innerHeight;
    ctx.fillStyle = '#0a0a0a'; ctx.fillRect(0, 0, W, H);
    const s = scale(), half = BLOCK_SIZE / 2;
    // isolati e strade
    ctx.fillStyle = '#1d1d1d';
    for (let i = 0; i < BLOCKS; i++) for (let j = 0; j < BLOCKS; j++) {
      const [x, y] = toScreen(-CITY_HALF + i * BLOCK_SIZE + 6, -CITY_HALF + j * BLOCK_SIZE + 6);
      ctx.fillRect(x, y, (BLOCK_SIZE - 12) * s, (BLOCK_SIZE - 12) * s);
    }
    ctx.strokeStyle = '#6e6e6e'; ctx.lineWidth = Math.max(2, 8 * s);
    for (let i = 0; i <= BLOCKS; i++) {
      const p = -CITY_HALF + i * BLOCK_SIZE;
      for (const [a, b] of [[toScreen(p, -CITY_HALF), toScreen(p, CITY_HALF)], [toScreen(-CITY_HALF, p), toScreen(CITY_HALF, p)]]) {
        ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
      }
    }
    const gps = waypoint && route();
    if (gps) path(ctx, gps, toScreen, 6);

    let hovered = null;
    places().forEach(p => {
      const [x, y] = toScreen(p.x, p.z);
      if (p.type === 'mission') dot(ctx, x, y, 9, '#ffce33');
      else if (p.type === 'station') { dot(ctx, x, y, 11, '#2469c8'); ctx.fillStyle = '#fff'; ctx.font = 'bold 12px Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('P', x, y); }
      else { ctx.save(); ctx.translate(x, y); ctx.scale(1.6, 1.6); drawShopMarker(ctx, p.name, 0, 0); ctx.restore(); }
      if (Math.hypot(x - mouse.x, y - mouse.y) < 16) hovered = p;
    });
    policeCars.forEach(p => dot(ctx, ...toScreen(p.mesh.position.x, p.mesh.position.z), 5, '#3b7bff'));
    policeHelicopters.forEach(h => dot(ctx, ...toScreen(h.position.x, h.position.z), 6, '#ff3344'));
    const net = window.StarCityMultiplayer;
    if (net?.isActive()) net.getPlayers().forEach(p => dot(ctx, ...toScreen(p.x, p.z), 4, '#fff'));
    if (waypoint) dot(ctx, ...toScreen(waypoint.x, waypoint.z), 8, PURPLE);

    // freccia del giocatore
    ctx.save();
    ctx.translate(...toScreen(me().x, me().z));
    ctx.rotate(-(mode === 'car' ? car : player).rotation.y);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(9, -9); ctx.lineTo(0, -4); ctx.lineTo(-9, -9); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();

    // mirino, nome del luogo e informazioni
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(mouse.x, 0); ctx.lineTo(mouse.x, H); ctx.moveTo(0, mouse.y); ctx.lineTo(W, mouse.y); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 14px Consolas, monospace'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    if (hovered) ctx.fillText(hovered.name, mouse.x + 14, mouse.y - 10);
    info.style.display = gps ? 'block' : 'none';
    if (gps) info.textContent = 'Waypoint: ' + Math.round(length(gps)) + ' m';
  }

  function zoomBy(factor, sx = canvas.width / 2, sy = canvas.height / 2) {
    const before = toWorld(sx, sy);
    view.zoom = Math.max(0.7, Math.min(8, view.zoom * factor));
    const after = toWorld(sx, sy);
    view.x += before.x - after.x; view.z += before.z - after.z;
  }
  const centre = p => { view.x = p.x; view.z = p.z; view.zoom = Math.max(view.zoom, 2.5); };

  function buildLegend() {
    legend.textContent = 'Legenda';
    const names = new Map([['Tu', [me()]]]);
    places().forEach(p => names.set(p.name, [...(names.get(p.name) || []), p]));
    if (waypoint) names.set('Waypoint', [waypoint]);
    names.forEach((list, name) => {
      let next = 0; // click ripetuti scorrono i luoghi dello stesso tipo
      const item = document.createElement('div');
      item.textContent = list.length > 1 ? `${name} (${list.length})` : name;
      item.style.cssText = 'padding:5px 4px;cursor:pointer;';
      // riga evidenziata come nei menu: bianco pieno e testo nero
      item.onmouseenter = () => { item.style.background = '#fff'; item.style.color = '#000'; item.style.textShadow = 'none'; };
      item.onmouseleave = () => { item.style.background = item.style.color = item.style.textShadow = ''; };
      item.onclick = () => centre(list[next++ % list.length]);
      legend.appendChild(item);
    });
  }

  function create() {
    overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9000;display:none;touch-action:none;';
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'cursor:crosshair;filter:grayscale(1) contrast(1.15);'; // come la minimappa
    ctx = canvas.getContext('2d');
    legend = document.createElement('div');
    legend.style.cssText = PANEL + 'top:16px;right:16px;max-height:70vh;overflow:auto;min-width:180px;';
    const title = document.createElement('div');
    title.textContent = 'Mappa';
    title.style.cssText = PANEL + 'top:16px;left:16px;font-size:19px;';
    info = document.createElement('div');
    info.style.cssText = PANEL + 'left:16px;bottom:62px;display:none;';
    const hint = document.createElement('div');
    hint.textContent = 'Trascina/WASD sposta · Rotella zoom · Click waypoint · Destro rimuovi · C centra · M/ESC chiudi';
    hint.style.cssText = PANEL + 'left:16px;bottom:16px;max-width:calc(100% - 32px);font-size:11px;';
    overlay.append(canvas, title, legend, info, hint);
    document.body.appendChild(overlay);
    // i click sulla mappa non devono arrivare al gioco
    ['mousedown', 'mouseup', 'click', 'wheel', 'contextmenu', 'touchstart'].forEach(type =>
      overlay.addEventListener(type, e => e.stopPropagation()));
    overlay.addEventListener('contextmenu', e => { e.preventDefault(); waypoint = null; buildLegend(); });
    canvas.addEventListener('wheel', e => { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, {passive: false});
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = {x: e.clientX, y: e.clientY, moved: 0};
    });
    canvas.addEventListener('pointermove', e => {
      mouse.x = e.clientX; mouse.y = e.clientY;
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      view.x -= dx / scale(); view.z -= dy / scale();
      drag = {x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy)};
    });
    canvas.addEventListener('pointerup', e => {
      if (!drag) return;
      if (drag.moved < 5) {
        // click sul waypoint esistente lo rimuove
        const old = waypoint && toScreen(waypoint.x, waypoint.z);
        waypoint = old && Math.hypot(old[0] - e.clientX, old[1] - e.clientY) < 14 ? null : toWorld(e.clientX, e.clientY);
        buildLegend();
      }
      drag = null;
    });
  }

  function loop() { draw(); frame = requestAnimationFrame(loop); }

  function open() {
    if (!overlay) create();
    overlay.style.display = 'block';
    Object.keys(keys).forEach(key => {keys[key] = false;});
    aiming = false;
    mouseHeld = false;
    drag = null;
    view.x = me().x; view.z = me().z; view.zoom = 1.4;
    // in singolo il gioco si ferma, in multiplayer no
    pausedByMap = !window.StarCityMultiplayer?.isActive();
    if (pausedByMap) paused = true;
    if (document.pointerLockElement) document.exitPointerLock();
    buildLegend();
    loop();
  }

  function close(resume = true, relock = true) {
    if (!isOpen()) return;
    overlay.style.display = 'none';
    cancelAnimationFrame(frame);
    if (!resume) return; // chiusa da pausa o uscita: non far ripartire il gioco
    if (pausedByMap) { paused = false; clock.getDelta(); startAnimationLoop(); }
    // con ESC niente cattura del mouse: il browser la annullerebbe subito e partirebbe la pausa
    const request = relock && renderer?.domElement.requestPointerLock?.();
    if (request && request.catch) request.catch(() => {});
  }

  function key(e) {
    const k = e.key.toLowerCase(), step = 60 / view.zoom;
    if ((k === 'm' || k === 'escape') && !e.repeat) close(true, k === 'm');
    else if (k === 'a' || k === 'arrowleft') view.x -= step;
    else if (k === 'd' || k === 'arrowright') view.x += step;
    else if (k === 'w' || k === 'arrowup') view.z -= step;
    else if (k === 's' || k === 'arrowdown') view.z += step;
    else if (k === '+' || k === 'e') zoomBy(1.25);
    else if (k === '-' || k === 'q') zoomBy(0.8);
    else if (k === 'c') centre(me());
  }

  return {isOpen, open, close, draw, key, overlayMinimap};
})();