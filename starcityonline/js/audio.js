(function () {
  // =====================================================================
  // AUDIO — tutto sintetizzato via Web Audio API (nessun file esterno)
  //
  //  1. Motore base: bus, compressore, riverbero, rumori condivisi
  //  2. Mattoncini: noiseHit / toneHit / ringHit
  //  3. Motori: cicli di scoppio pre-renderizzati, marce, turbo, scoppiettii
  //  4. Traffico (3D + doppler) e ambiente (città, vento, passi)
  //  5. Derapate
  //  6. Armi, urti, effetti di gioco
  //  7. Sirene ed elicottero
  //
  //  Spazializzazione: HRTF (binaurale) per tutte le sorgenti 3D.
  // =====================================================================

  let audioCtx = null;
  let buses = null;          // {master, sfx, weapons, engines, alarms, ambience, reverb}
  const noiseBuffers = {};   // white, pink, brown, crackle
  const engineBuffers = {};  // cache per famiglia di motore
  const curves = {};         // curve di distorsione

  const ENGINE_VOLUME = 0.48;
  const listenerState = {x: 0, y: 0, z: 0, fx: 0, fz: -1};

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);

  // ---------------------------------------------------------------------
  // 1. MOTORE BASE
  // ---------------------------------------------------------------------
  function gainNode(value, dest) {
    const g = audioCtx.createGain();
    g.gain.value = value;
    if (dest) g.connect(dest);
    return g;
  }

  function filterNode(type, frequency, q, dest) {
    const f = audioCtx.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    if (q !== undefined) f.Q.value = q;
    if (dest) f.connect(dest);
    return f;
  }

  function oscNode(type, frequency, dest) {
    const o = audioCtx.createOscillator();
    o.type = type;
    o.frequency.value = frequency;
    if (dest) o.connect(dest);
    o.start();
    return o;
  }

  function loopNode(buffer, dest, rate) {
    const s = audioCtx.createBufferSource();
    s.buffer = buffer;
    s.loop = true;
    if (rate) s.playbackRate.value = rate;
    if (dest) s.connect(dest);
    s.start(0, Math.random() * buffer.duration);
    return s;
  }

  function distortionCurve(amount) {
    const key = String(amount);
    if (curves[key]) return curves[key];
    const n = 1024;
    const curve = new Float32Array(n);
    const norm = Math.tanh(amount);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = Math.tanh(x * amount) / norm;
    }
    curves[key] = curve;
    return curve;
  }

  function shaperNode(amount, dest) {
    const s = audioCtx.createWaveShaper();
    s.curve = distortionCurve(amount);
    if (dest) s.connect(dest);
    return s;
  }

  function createNoiseBuffer(kind, seconds) {
    const length = Math.floor(audioCtx.sampleRate * seconds);
    const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
    const d = buffer.getChannelData(0);
    if (kind === 'white') {
      for (let i = 0; i < length; i++) d[i] = Math.random() * 2 - 1;
    } else if (kind === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < length; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      }
    } else if (kind === 'brown') {
      let last = 0;
      for (let i = 0; i < length; i++) {
        last = (last + (Math.random() * 2 - 1) * 0.02) / 1.02;
        d[i] = last * 3.5;
      }
    } else { // crackle: impulsi radi (ghiaia, vetri, detriti)
      let env = 0;
      for (let i = 0; i < length; i++) {
        if (Math.random() < 0.0025) env = rand(0.3, 1);
        d[i] = (Math.random() * 2 - 1) * env;
        env *= 0.985;
      }
    }
    return buffer;
  }

  // risposta all'impulso "di città": prime riflessioni sui palazzi + coda breve
  function createCityImpulse() {
    const sr = audioCtx.sampleRate;
    const length = Math.floor(sr * 1.5);
    const buffer = audioCtx.createBuffer(2, length, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / sr;
        lp += ((Math.random() * 2 - 1) - lp) * (0.55 - 0.4 * (i / length));
        d[i] = t < 0.012 ? 0 : lp * Math.exp(-t * 4.2) * 0.55;
      }
      [0.047, 0.083, 0.131, 0.197, 0.29].forEach((time, index) => {
        const at = Math.floor((time + ch * 0.007 * (index + 1)) * sr);
        for (let k = 0; k < 160; k++) {
          d[at + k] += (Math.random() * 2 - 1) * (0.7 - index * 0.11) * (1 - k / 160);
        }
      });
    }
    return buffer;
  }

  function createBuses() {
    const compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 12;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.22;
    // limitatore finale morbido: niente gracchiamenti anche nel caos totale
    const limiter = audioCtx.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) {
      const x = (i / (curve.length - 1)) * 2 - 1;
      const a = Math.abs(x);
      curve[i] = a < 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
    }
    limiter.curve = curve;
    compressor.connect(limiter).connect(audioCtx.destination);

    const master = gainNode(0.8, compressor);
    const reverbReturn = gainNode(0.5, master);
    const convolver = audioCtx.createConvolver();
    convolver.buffer = createCityImpulse();
    convolver.connect(reverbReturn);

    return {
      master,
      sfx: gainNode(0.9, master),
      weapons: gainNode(0.95, master),
      engines: gainNode(ENGINE_VOLUME, master),
      alarms: gainNode(0.55, master),
      ambience: gainNode(1.15, master),
      reverb: gainNode(1, convolver)
    };
  }

  // ---------------------------------------------------------------------
  // 2. MATTONCINI per i suoni "one shot"
  // ---------------------------------------------------------------------
  function disconnectOnEnd(source, nodes) {
    source.onended = () => {
      source.disconnect();
      nodes.forEach(n => n.disconnect());
    };
  }

  // chiama la callback quando il tempo audio raggiunge `time`
  function releaseAt(time, callback) {
    const timer = audioCtx.createOscillator();
    timer.onended = callback;
    timer.start();
    timer.stop(time);
  }

  function envelope(param, t, attack, peak, decay) {
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    param.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  function sendReverb(node, amount) {
    if (!amount) return null;
    const send = gainNode(amount, buses.reverb);
    node.connect(send);
    return send;
  }

  function noiseHit(o) {
    const t = o.t;
    const attack = o.attack || 0.002;
    const source = audioCtx.createBufferSource();
    source.buffer = noiseBuffers[o.buffer || 'white'];
    source.loop = true;
    if (o.rate) source.playbackRate.value = o.rate;
    const filter = filterNode(o.type || 'lowpass', o.freq || 2000, o.q);
    if (o.freqEnd) {
      filter.frequency.setValueAtTime(o.freq, t);
      filter.frequency.exponentialRampToValueAtTime(o.freqEnd, t + attack + o.dur);
    }
    const gain = gainNode(0, o.dest || buses.sfx);
    envelope(gain.gain, t, attack, o.vol, o.dur);
    source.connect(filter).connect(gain);
    const send = sendReverb(gain, o.reverb);
    disconnectOnEnd(source, send ? [filter, gain, send] : [filter, gain]);
    source.start(t, Math.random() * source.buffer.duration * 0.8);
    source.stop(t + attack + o.dur + 0.03);
  }

  function toneHit(o) {
    const t = o.t;
    const attack = o.attack || 0.003;
    const osc = audioCtx.createOscillator();
    osc.type = o.wave || 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(o.freqEnd, t + (o.sweep || attack + o.dur));
    const gain = gainNode(0, o.dest || buses.sfx);
    envelope(gain.gain, t, attack, o.vol, o.dur);
    osc.connect(gain);
    const send = sendReverb(gain, o.reverb);
    disconnectOnEnd(osc, send ? [gain, send] : [gain]);
    osc.start(t);
    osc.stop(t + attack + o.dur + 0.03);
  }

  // parziali inarmoniche: metallo, campanelle, vetro
  function ringHit(t, frequencies, vol, dur, dest, reverb) {
    frequencies.forEach((freq, i) => {
      toneHit({t, freq: freq * rand(0.985, 1.015), vol: vol / (1 + i * 0.45), dur: dur / (1 + i * 0.35), dest, reverb});
    });
  }

  // click meccanico (caricatore, serrature, otturatore)
  function mechClick(t, vol, pitch, dest) {
    noiseHit({t, dur: 0.018, vol, type: 'bandpass', freq: pitch, q: 2.2, attack: 0.001, dest});
    ringHit(t, [pitch * 0.62, pitch * 1.37], vol * 0.18, 0.035, dest);
  }

  // ---------------------------------------------------------------------
  // POSIZIONAMENTO 3D (HRTF)
  // ---------------------------------------------------------------------
  function setAudioPosition(node, position) {
    if (node.positionX) {
      node.positionX.value = position.x;
      node.positionY.value = position.y || 0;
      node.positionZ.value = position.z;
    } else {
      node.setPosition(position.x, position.y || 0, position.z);
    }
  }

  function createPanner(refDistance, maxDistance, model, dest) {
    const panner = audioCtx.createPanner();
    panner.panningModel = 'HRTF'; // binaurale: davanti/dietro e alto/basso in cuffia
    panner.distanceModel = model || 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = 1;
    if (dest) panner.connect(dest);
    return panner;
  }

  function updateListener(context) {
    const position = context.listenerPosition || (context.player && context.player.position);
    if (!position) return;
    const forward = context.listenerForward || {x: 0, y: 0, z: -1};
    const listener = audioCtx.listener;
    listenerState.x = position.x;
    listenerState.y = position.y || 0;
    listenerState.z = position.z;
    const len = Math.hypot(forward.x, forward.z) || 1;
    listenerState.fx = forward.x / len;
    listenerState.fz = forward.z / len;
    setAudioPosition(listener, position);
    if (listener.forwardX) {
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
      listener.upX.value = 0;
      listener.upY.value = 1;
      listener.upZ.value = 0;
    } else {
      listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  // ---------------------------------------------------------------------
  // 3. MOTORI
  //    Ogni famiglia ha il suo ordine di scoppio: il loop viene generato
  //    impulso per impulso e poi accelerato/rallentato in base ai giri.
  // ---------------------------------------------------------------------
  const engineFamilies = {
    // fire: posizione degli scoppi nel ciclo (0..1), amp: forza dei cilindri
    i4:       {fire: [0, .25, .5, .75], amp: [1, .82, .94, .78], low: 1500, high: 4600,
               modes: [[95, 1, .016], [210, .55, .009], [640, .2, .004]], noise: .22},
    v6:       {fire: [0, .165, .333, .5, .668, .833], amp: [1, .75, .92, .7, .96, .8], low: 1400, high: 4200,
               modes: [[72, 1, .019], [160, .65, .011], [480, .18, .005]], noise: .24},
    v8:       {fire: [0, .115, .25, .39, .5, .61, .75, .885], amp: [1, .55, .85, .62, .97, .5, .8, .68], low: 1300, high: 4800,
               modes: [[68, 1, .022], [135, .8, .013], [520, .24, .004]], noise: .3},
    diesel:   {fire: [0, .167, .333, .5, .667, .833], amp: [1, .8, .93, .76, .97, .84], low: 900, high: 2300,
               modes: [[52, 1, .028], [118, .7, .018], [1350, .24, .0022]], noise: .42},
    vtwin:    {fire: [0, .4375], amp: [1, .86], low: 1500, high: 4200,
               modes: [[62, 1, .032], [128, .75, .02], [390, .25, .007]], noise: .28},
    twin:     {fire: [0, .375], amp: [1, .9], low: 3000, high: 8000,
               modes: [[125, 1, .012], [330, .6, .007], [980, .26, .003]], noise: .26},
    single:   {fire: [0], amp: [1], low: 2800, high: 7200,
               modes: [[112, 1, .016], [290, .7, .009], [1100, .3, .003]], noise: .34},
    thumper:  {fire: [0], amp: [1], low: 2200, high: 5600,
               modes: [[78, 1, .024], [190, .62, .014], [720, .22, .004]], noise: .3},
    twostroke:{fire: [0, .5], amp: [1, .93], low: 3600, high: 8200,
               modes: [[190, .8, .007], [520, .75, .005], [1650, .35, .0022]], noise: .3}
  };

  // gears: marce, top: velocità di fine ultima marcia, whine: sibilo trasmissione/turbo
  const engineProfiles = {
    sedan:       {family: 'i4', idle: 850, redline: 5800, gears: 5, top: 47, gain: .78, cutoff: 1500, whine: .006},
    standard:    {family: 'i4', idle: 850, redline: 5800, gears: 5, top: 47, gain: .78, cutoff: 1500, whine: .006},
    hatch:       {family: 'i4', idle: 950, redline: 6500, gears: 5, top: 46, gain: .74, cutoff: 2100, whine: .008, pitch: 1.14},
    suv:         {family: 'v6', idle: 750, redline: 5200, gears: 5, top: 46, gain: .86, cutoff: 1200, whine: .004},
    supercar:    {family: 'v8', idle: 1000, redline: 7800, gears: 6, top: 80, gain: .95, cutoff: 3200, whine: .012, pops: true, turbo: .016},
    police:      {family: 'v8', idle: 850, redline: 6200, gears: 5, top: 55, gain: .86, cutoff: 1900, whine: .006, pops: true},
    truck:       {family: 'diesel', idle: 600, redline: 2500, gears: 6, top: 25, gain: .98, cutoff: 900, whine: .004, turbo: .02, heavy: true},
    closedTruck: {family: 'diesel', idle: 600, redline: 2500, gears: 6, top: 25, gain: .98, cutoff: 900, whine: .004, turbo: .02, heavy: true},
    scooter:     {family: 'twostroke', idle: 1700, redline: 7800, gears: 1, top: 28, gain: .5, cutoff: 2600, whine: .01, bike: true},
    naked:       {family: 'twin', idle: 1300, redline: 9200, gears: 6, top: 53, gain: .72, cutoff: 2900, whine: .008, pops: true, bike: true},
    sport:       {family: 'i4', idle: 1300, redline: 11000, gears: 6, top: 65, gain: .72, cutoff: 3800, whine: .012, pops: true, bike: true, pitch: 1.08},
    cruiser:     {family: 'vtwin', idle: 850, redline: 5200, gears: 5, top: 44, gain: .9, cutoff: 1300, whine: .003, bike: true},
    supermoto:   {family: 'single', idle: 1700, redline: 9500, gears: 5, top: 61, gain: .68, cutoff: 3100, whine: .007, pops: true, bike: true},
    quad:        {family: 'thumper', idle: 1200, redline: 7000, gears: 4, top: 26, gain: .76, cutoff: 1900, whine: .008, bike: true}
  };

  const profileFor = type => engineProfiles[type] || engineProfiles.sedan;

  function renderEngineLoop(family, rpm, isHigh) {
    const sr = audioCtx.sampleRate;
    const cycleHz = rpm / 120; // 4 tempi: un ciclo ogni due giri
    const cycles = Math.max(8, Math.round(cycleHz * 1.6));
    const length = Math.round(sr * cycles / cycleHz);
    const buffer = audioCtx.createBuffer(1, length, sr);
    const d = buffer.getChannelData(0);
    const period = length / cycles;
    const decayScale = isHigh ? 0.62 : 1;

    for (let c = 0; c < cycles; c++) {
      family.fire.forEach((offset, cylinder) => {
        const start = Math.floor((c + offset) * period + rand(-0.004, 0.004) * period);
        const strength = family.amp[cylinder] * rand(0.84, 1.08);
        const detune = rand(0.97, 1.03);
        family.modes.forEach(([freq, g, decay]) => {
          const tau = decay * decayScale * sr;
          const w = 2 * Math.PI * freq * detune * (isHigh ? 1.28 : 1) / sr;
          const n = Math.floor(tau * 5);
          for (let k = 0; k < n; k++) {
            const attack = Math.min(1, k / (sr * 0.0006));
            d[(start + k + length) % length] += Math.sin(w * k) * Math.exp(-k / tau) * g * strength * attack;
          }
        });
        const tau = 0.0045 * decayScale * sr;
        let lp = 0;
        for (let k = 0; k < tau * 5; k++) {
          lp += ((Math.random() * 2 - 1) - lp) * (isHigh ? 0.6 : 0.35);
          d[(start + k + length) % length] += lp * Math.exp(-k / tau) * family.noise * strength * 1.6;
        }
      });
    }

    let mean = 0;
    for (let i = 0; i < length; i++) mean += d[i];
    mean /= length;
    let peak = 0;
    for (let i = 0; i < length; i++) {
      d[i] -= mean;
      peak = Math.max(peak, Math.abs(d[i]));
    }
    const norm = 1.5 / (peak || 1);
    for (let i = 0; i < length; i++) d[i] = Math.tanh(d[i] * norm) * 0.85;
    return buffer;
  }

  function getEngineBuffers(name) {
    if (!engineBuffers[name]) {
      const family = engineFamilies[name];
      engineBuffers[name] = {
        low: renderEngineLoop(family, family.low, false),
        high: renderEngineLoop(family, family.high, true),
        lowRpm: family.low,
        highRpm: family.high
      };
    }
    return engineBuffers[name];
  }

  // --- motore del giocatore ---
  let engine = null;
  const drive = {
    vehicle: null, type: 'sedan', gear: 0, rpm: 800, load: 0, lastTime: 0,
    shiftUntil: 0, ignitionUntil: 0, wasThrottle: false, boost: 0,
    nextPop: 0, popsUntil: 0, topSpeedSeen: 0, nextBeep: 0, airReady: false, wrecked: false
  };

  function createPlayerEngine() {
    const output = gainNode(0, buses.engines);
    const filter = filterNode('lowpass', 900, 0.8, output);
    const body = filterNode('peaking', 130, 0.9, filter);
    body.gain.value = 3;
    const drivePre = shaperNode(1.6, body);
    const lowGain = gainNode(0, drivePre);
    const highGain = gainNode(0, drivePre);

    // sub: dà il "peso" al motore
    const subGain = gainNode(0, output);
    const sub = oscNode('sine', 40, subGain);
    // aspirazione
    const intakeGain = gainNode(0, output);
    const intakeFilter = filterNode('bandpass', 700, 1.4, intakeGain);
    loopNode(noiseBuffers.pink, intakeFilter);
    // sibilo trasmissione e turbo
    const whineGain = gainNode(0, output);
    const whine = oscNode('triangle', 400, whineGain);
    const turboGain = gainNode(0, output);
    const turbo = oscNode('sine', 2000, turboGain);

    return {output, filter, lowGain, highGain, drivePre, sub, subGain, intakeGain, intakeFilter,
      whine, whineGain, turbo, turboGain, family: null, sources: []};
  }

  function setEngineFamily(name) {
    if (engine.family === name) return;
    engine.sources.forEach(s => { s.stop(); s.disconnect(); });
    const set = getEngineBuffers(name);
    engine.family = name;
    engine.set = set;
    engine.low = loopNode(set.low, engine.lowGain);
    engine.high = loopNode(set.high, engine.highGain);
    engine.sources = [engine.low, engine.high];
  }

  function playStarter(t, profile) {
    const bike = profile.bike;
    const turns = bike ? 3 : 5;
    for (let i = 0; i < turns; i++) {
      const at = t + i * 0.095;
      toneHit({t: at, wave: 'sawtooth', freq: bike ? 190 : 135, freqEnd: bike ? 260 : 190, vol: 0.07, dur: 0.065, attack: 0.012, dest: buses.engines});
      noiseHit({t: at, type: 'bandpass', freq: bike ? 1300 : 850, q: 1.2, vol: 0.09, dur: 0.06, attack: 0.01, dest: buses.engines});
    }
    return turns * 0.095;
  }

  function playBackfire(t, strength) {
    noiseHit({t, type: 'lowpass', freq: rand(1100, 2400), freqEnd: 220, vol: 0.32 * strength, dur: 0.055, attack: 0.001, dest: buses.engines, reverb: 0.35});
    toneHit({t, freq: rand(105, 150), freqEnd: 48, vol: 0.22 * strength, dur: 0.07, dest: buses.engines});
  }

  function playAirRelease(t, vol) {
    noiseHit({t, type: 'highpass', freq: 2600, freqEnd: 4200, vol, dur: 0.5, attack: 0.012, dest: buses.engines, reverb: 0.15});
  }

  function playTurboBlowOff(t, vol) {
    noiseHit({t, type: 'bandpass', freq: 4200, freqEnd: 1300, q: 1.8, vol, dur: 0.26, attack: 0.008, dest: buses.engines});
  }

  function computeRpm(profile, speed, throttle, now) {
    const gears = profile.gears;
    // se il gioco va più forte del previsto, le marce si adattano
    const top = Math.max(profile.top, drive.topSpeedSeen);
    const gearTop = g => top * Math.pow((g + 1) / gears, 0.9);

    if (gears === 1) {
      // variatore (scooter): i giri salgono subito e restano alti
      const k = clamp(speed / top, 0, 1);
      const target = throttle ? 0.42 + 0.5 * Math.pow(k, 0.5) : 0.75 * k;
      return lerp(profile.idle, profile.redline, speed < 0.4 && !throttle ? 0 : target);
    }
    if (drive.gear < gears - 1 && speed > gearTop(drive.gear) * 0.96) {
      drive.gear++;
      drive.shiftUntil = now + (profile.heavy ? 0.28 : 0.13);
      if (profile.pops && throttle) playBackfire(now + 0.02, 0.55);
      if (profile.turbo) playTurboBlowOff(now + 0.01, profile.heavy ? 0.1 : 0.13);
    }
    while (drive.gear > 0 && speed < gearTop(drive.gear - 1) * 0.78) drive.gear--;

    const fraction = clamp(speed / gearTop(drive.gear), 0, 1.04);
    const floor = drive.gear === 0 ? 0 : 0.18;
    let k = floor + (0.94 - floor) * fraction;
    if (throttle && speed < 3) k = Math.max(k, 0.34 * (1 - speed / 4)); // spunto
    return lerp(profile.idle, profile.redline, clamp(k, 0, 1));
  }

  function updatePlayerEngine(context, now) {
    const vehicle = context.mode === 'car' ? context.car : null;
    const u = vehicle ? vehicle.userData : null;

    if (!vehicle || u.isWrecked || u.fuel <= 0) {   // a secco il motore si spegne
      if (drive.vehicle) {
        const profile = profileFor(drive.type);
        // spegnimento: i giri crollano
        const rate = profile.idle * 0.45 / engine.set.lowRpm;
        engine.low.playbackRate.setTargetAtTime(rate, now, 0.12);
        engine.high.playbackRate.setTargetAtTime(rate * 0.5, now, 0.12);
        engine.output.gain.cancelScheduledValues(now);
        engine.output.gain.setTargetAtTime(0, now, vehicle ? 0.22 : 0.11);
        if (vehicle && u.isWrecked) {
          [0.12, 0.29, 0.52].forEach(d => playBackfire(now + d, 0.45));
          playAirRelease(now + 0.2, 0.08);
        } else if (profile.heavy) {
          playAirRelease(now + 0.1, 0.12);
        }
        drive.vehicle = null;
      }
      return;
    }

    const type = u.vehicleType || 'standard';
    const profile = profileFor(type);

    if (drive.vehicle !== vehicle) {
      drive.vehicle = vehicle;
      drive.type = type;
      drive.gear = 0;
      drive.load = 0;
      drive.boost = 0;
      drive.topSpeedSeen = 0;
      drive.airReady = false;
      drive.popsUntil = 0;
      drive.lastTime = now;
      setEngineFamily(profile.family);
      const crank = playStarter(now + 0.12, profile);
      drive.ignitionUntil = now + 0.12 + crank;
      drive.rpm = lerp(profile.idle, profile.redline, 0.36); // sgasata d'avvio
      engine.output.gain.cancelScheduledValues(now);
      engine.output.gain.setValueAtTime(0, now);
    }

    const dt = clamp(now - drive.lastTime, 0, 0.1);
    if (dt < 0.016) return;
    drive.lastTime = now;

    const signedSpeed = context.carSpeed || 0;
    const speed = Math.abs(signedSpeed);
    drive.topSpeedSeen = Math.max(drive.topSpeedSeen, speed);
    const throttle = !!context.accelerating;
    const braking = !!context.braking;
    const cranking = now < drive.ignitionUntil;
    const shifting = now < drive.shiftUntil;

    let target;
    if (context.manualGear && profile.gears > 1) {
      // cambio manuale: i giri seguono la marcia scelta dal giocatore
      const gear = Math.min(context.manualGear, profile.gears) - 1;
      if (gear !== drive.gear) {
        drive.shiftUntil = now + (profile.heavy ? 0.28 : 0.13);
        if (gear > drive.gear && profile.pops && throttle) playBackfire(now + 0.02, 0.55);
        drive.gear = gear;
      }
      const fraction = clamp(speed / (context.gearTopSpeed || profile.top), 0, 1.15);
      target = lerp(profile.idle, profile.redline, clamp(0.12 + 0.82 * fraction, 0, 1));
    } else {
      target = computeRpm(profile, speed, throttle, now);
    }
    target *= rand(0.994, 1.006);
    if (now < drive.ignitionUntil + 0.25) target = Math.max(target, lerp(profile.idle, profile.redline, 0.3));
    const inertia = target > drive.rpm ? (profile.heavy ? 5 : 11) : (shifting ? 18 : 6);
    drive.rpm += (target - drive.rpm) * (1 - Math.exp(-inertia * dt));
    const wantedLoad = shifting ? 0.15 : throttle ? 1 : braking ? 0.2 : 0.06;
    drive.load += (wantedLoad - drive.load) * (1 - Math.exp(-14 * dt));

    const rpmK = clamp((drive.rpm - profile.idle) / (profile.redline - profile.idle), 0, 1);
    const set = engine.set;
    const rpm = drive.rpm * (profile.pitch || 1);
    // crossfade tra loop "bassi giri" e "alti giri"
    const blend = clamp((rpm - set.lowRpm * 1.15) / (set.highRpm - set.lowRpm * 1.15), 0, 1);

    engine.low.playbackRate.setTargetAtTime(clamp(rpm / set.lowRpm, 0.35, 4), now, 0.025);
    engine.high.playbackRate.setTargetAtTime(clamp(rpm / set.highRpm, 0.2, 2.5), now, 0.025);
    engine.lowGain.gain.setTargetAtTime(Math.cos(blend * Math.PI / 2) * 0.8, now, 0.04);
    engine.highGain.gain.setTargetAtTime(Math.sin(blend * Math.PI / 2) * 0.8, now, 0.04);
    engine.filter.frequency.setTargetAtTime(
      380 + profile.cutoff * (0.25 + 0.75 * rpmK) * (0.45 + 0.55 * drive.load), now, 0.05);

    const firingHz = rpm / 120 * engineFamilies[profile.family].fire.length;
    engine.sub.frequency.setTargetAtTime(clamp(firingHz, 22, 140), now, 0.03);
    engine.subGain.gain.setTargetAtTime(profile.bike ? 0.018 : 0.038 * (1 - rpmK * 0.6), now, 0.08);
    engine.intakeFilter.frequency.setTargetAtTime(500 + rpmK * 2200, now, 0.06);
    engine.intakeGain.gain.setTargetAtTime(0.02 + 0.11 * drive.load * rpmK, now, 0.06);
    engine.whine.frequency.setTargetAtTime(180 + speed * 38, now, 0.05);
    engine.whineGain.gain.setTargetAtTime((profile.whine || 0) * clamp(speed / 20, 0, 1), now, 0.1);

    // turbo: si carica col gas, sfiata al rilascio
    const boostTarget = profile.turbo && throttle ? rpmK : 0;
    drive.boost += (boostTarget - drive.boost) * (1 - Math.exp(-(boostTarget > drive.boost ? 2.2 : 7) * dt));
    engine.turbo.frequency.setTargetAtTime(1400 + drive.boost * 4300, now, 0.08);
    engine.turboGain.gain.setTargetAtTime((profile.turbo || 0) * drive.boost, now, 0.08);

    if (drive.wasThrottle && !throttle && rpmK > 0.45) {
      if (profile.turbo && drive.boost > 0.3) playTurboBlowOff(now, 0.16 * drive.boost);
      if (profile.pops) { drive.popsUntil = now + 0.7; drive.nextPop = now + 0.07; }
    }
    if (throttle) drive.popsUntil = 0;
    if (now < drive.popsUntil && now >= drive.nextPop) {
      playBackfire(now, rand(0.25, 0.8));
      drive.nextPop = now + rand(0.06, 0.2);
    }
    drive.wasThrottle = throttle;

    // camion: aria compressa quando si ferma e bip in retromarcia
    if (profile.heavy) {
      if (speed > 4) drive.airReady = true;
      else if (drive.airReady && speed < 0.6) { playAirRelease(now, 0.17); drive.airReady = false; }
      if (signedSpeed < -0.6 && now >= drive.nextBeep) {
        toneHit({t: now, wave: 'square', freq: 1180, vol: 0.05, dur: 0.28, attack: 0.012, dest: buses.engines, reverb: 0.2});
        drive.nextBeep = now + 0.65;
      }
    }

    // al limitatore il motore "balbetta"
    const limiter = rpmK > 0.975 && throttle && Math.sin(now * 90) > 0 ? 0.6 : 1;
    const volume = cranking ? 0 : profile.gain * 0.26 * (0.55 + 0.25 * rpmK + 0.35 * drive.load) * limiter;
    engine.output.gain.setTargetAtTime(volume, now, cranking ? 0.01 : 0.04);
  }

  // ---------------------------------------------------------------------
  // 4. TRAFFICO, AMBIENTE E PASSI
  // ---------------------------------------------------------------------
  const TRAFFIC_ENGINE_VOICE_COUNT = 4;
  const TRAFFIC_ENGINE_MAX_DISTANCE = 70;
  let trafficEngineVoices = [];
  let lastTrafficEngineUpdate = 0;

  function createTrafficEngineVoice() {
    const panner = createPanner(5, TRAFFIC_ENGINE_MAX_DISTANCE, 'inverse', buses.engines);
    const gain = gainNode(0, panner);
    const filter = filterNode('lowpass', 600, 0.7, gain);
    const roadGain = gainNode(0, panner);
    const roadFilter = filterNode('bandpass', 700, 0.6, roadGain);
    loopNode(noiseBuffers.pink, roadFilter);
    return {panner, gain, filter, roadGain, roadFilter, source: null, vehicle: null, distance: 0, time: 0, doppler: 1};
  }

  function updateTrafficEngines(context) {
    if (!trafficEngineVoices.length) return;
    const now = audioCtx.currentTime;
    const updateTone = now - lastTrafficEngineUpdate >= 0.06;

    const candidates = [];
    for (const vehicle of context.trafficVehicles || []) {
      const u = vehicle.userData;
      if (!u.hasDriver || u.isWrecked || (context.mode === 'car' && vehicle === context.car)) continue;
      const distance = Math.hypot(vehicle.position.x - listenerState.x, vehicle.position.z - listenerState.z);
      if (distance <= TRAFFIC_ENGINE_MAX_DISTANCE) candidates.push({vehicle, distance});
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const audible = candidates.slice(0, TRAFFIC_ENGINE_VOICE_COUNT);

    const assignments = new Map();
    const assigned = new Set();
    for (const voice of trafficEngineVoices) {
      const match = audible.find(c => c.vehicle === voice.vehicle);
      if (match) { assignments.set(voice, match); assigned.add(match.vehicle); }
    }
    for (const candidate of audible) {
      if (assigned.has(candidate.vehicle)) continue;
      const voice = trafficEngineVoices.find(v => !assignments.has(v));
      if (!voice) break;
      assignments.set(voice, candidate);
      assigned.add(candidate.vehicle);
    }

    if (updateTone) lastTrafficEngineUpdate = now;
    for (const voice of trafficEngineVoices) {
      const candidate = assignments.get(voice);
      if (!candidate) {
        if (voice.vehicle) {
          voice.gain.gain.setTargetAtTime(0, now, 0.12);
          voice.roadGain.gain.setTargetAtTime(0, now, 0.12);
          voice.vehicle = null;
        }
        continue;
      }

      const {vehicle, distance} = candidate;
      const u = vehicle.userData;
      const profile = profileFor(u.vehicleType);
      const isNew = voice.vehicle !== vehicle;
      setAudioPosition(voice.panner, {x: vehicle.position.x, y: vehicle.position.y + 0.8, z: vehicle.position.z});
      if (!updateTone && !isNew) continue;

      const set = getEngineBuffers(profile.family);
      if (isNew) {
        voice.vehicle = vehicle;
        voice.distance = distance;
        voice.time = now;
        voice.doppler = 1;
        if (u.engineAudioVariation === undefined) u.engineAudioVariation = 0.92 + Math.random() * 0.16;
        if (voice.source) { voice.source.stop(); voice.source.disconnect(); }
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(0, now);
        voice.source = loopNode(set.low, voice.filter);
      }

      // effetto doppler: più acuto se si avvicina, più grave se si allontana
      const elapsed = now - voice.time;
      if (elapsed > 0.04) {
        const closing = clamp((voice.distance - distance) / elapsed, -40, 40);
        voice.doppler = lerp(voice.doppler, 1 + closing * 0.0045, 0.35);
        voice.distance = distance;
        voice.time = now;
      }

      const speed = Math.abs(u.currentSpeed || 0);
      const acceleration = clamp(u.engineAcceleration || 0, 0, 12);
      const gearSpan = Math.max(6, profile.top / Math.min(4, profile.gears));
      const inGear = profile.gears === 1 ? clamp(speed / profile.top, 0, 1)
        : (speed % gearSpan) / gearSpan * 0.55 + (speed >= gearSpan ? 0.22 : 0);
      const rpm = lerp(profile.idle, profile.redline, clamp(inGear * 0.65 + acceleration * 0.018, 0, 0.8));
      const rate = rpm * (profile.pitch || 1) / set.lowRpm * u.engineAudioVariation * voice.doppler;

      voice.source.playbackRate.setTargetAtTime(clamp(rate, 0.4, 3.5), now, 0.08);
      voice.filter.frequency.setTargetAtTime(260 + profile.cutoff * 0.3 + speed * 18 + acceleration * 40, now, 0.12);
      voice.gain.gain.setTargetAtTime(profile.gain * 0.2 * (0.65 + clamp(speed / 24, 0, 1) * 0.35 + acceleration * 0.02), now, 0.12);
      voice.roadFilter.frequency.setTargetAtTime((400 + speed * 28) * voice.doppler, now, 0.12);
      voice.roadGain.gain.setTargetAtTime(clamp(speed / 28, 0, 1) * 0.13, now, 0.15);
    }
  }

  let ambience = null;
  const steps = {x: 0, z: 0, travelled: 0, last: 0, foot: 0, ready: false};

  function createAmbience() {
    const cityGain = gainNode(0.03, buses.ambience);
    const cityFilter = filterNode('lowpass', 360, 0.5, cityGain);
    loopNode(noiseBuffers.brown, cityFilter);
    // ondeggiamento lento del traffico lontano
    const swell = gainNode(0.011, cityGain.gain);
    oscNode('sine', 0.07, swell);

    const windGain = gainNode(0, buses.ambience);
    const windFilter = filterNode('bandpass', 500, 0.55, windGain);
    loopNode(noiseBuffers.pink, windFilter);
    return {cityGain, windGain, windFilter};
  }

  function updateWind(context, now) {
    const profile = context.mode === 'car' && context.car ? profileFor(context.car.userData.vehicleType) : null;
    const speed = profile ? Math.abs(context.carSpeed || 0) : 0;
    const k = clamp(speed / 36, 0, 1);
    ambience.windGain.gain.setTargetAtTime(k * k * (profile && profile.bike ? 0.32 : 0.16), now, 0.2);
    ambience.windFilter.frequency.setTargetAtTime(350 + k * 1100, now, 0.2);
  }

  function updateFootsteps(context, now) {
    const player = context.player;
    if (!player || context.mode === 'car') { steps.ready = false; return; }
    const {x, z} = player.position;
    if (!steps.ready) { steps.x = x; steps.z = z; steps.travelled = 0; steps.ready = true; return; }
    const moved = Math.hypot(x - steps.x, z - steps.z);
    steps.x = x;
    steps.z = z;
    if (moved > 2) return; // teletrasporto (respawn, ingresso in casa)
    steps.travelled += moved;
    if (steps.travelled < 1.35 || now - steps.last < 0.22) return;
    steps.travelled = 0;
    steps.last = now;
    steps.foot ^= 1;
    noiseHit({t: now, type: 'lowpass', freq: steps.foot ? 720 : 590, freqEnd: 180, vol: rand(0.075, 0.105), dur: 0.07, attack: 0.003});
    noiseHit({t: now + 0.012, buffer: 'crackle', type: 'highpass', freq: 2100, vol: 0.035, dur: 0.05});
  }

  // ---------------------------------------------------------------------
  // 5. DERAPATE
  // ---------------------------------------------------------------------
  const driftSoundProfiles = {
    sedan:       {pitch: 640, cutoff: 1900, noise: 0.13, tone: 0.05},
    hatch:       {pitch: 760, cutoff: 2200, noise: 0.12, tone: 0.052},
    suv:         {pitch: 480, cutoff: 1400, noise: 0.15, tone: 0.04},
    supercar:    {pitch: 900, cutoff: 3000, noise: 0.12, tone: 0.062},
    truck:       {pitch: 330, cutoff: 950, noise: 0.17, tone: 0.028},
    closedTruck: {pitch: 330, cutoff: 950, noise: 0.17, tone: 0.028},
    police:      {pitch: 780, cutoff: 2400, noise: 0.12, tone: 0.054},
    scooter:     {pitch: 1150, cutoff: 3200, noise: 0.09, tone: 0.04},
    naked:       {pitch: 1020, cutoff: 2900, noise: 0.095, tone: 0.045},
    sport:       {pitch: 1100, cutoff: 3200, noise: 0.095, tone: 0.048},
    cruiser:     {pitch: 580, cutoff: 1650, noise: 0.11, tone: 0.036},
    supermoto:   {pitch: 1220, cutoff: 3400, noise: 0.095, tone: 0.048},
    quad:        {pitch: 520, cutoff: 1450, noise: 0.15, tone: 0.03}
  };
  const DRIFT_VOLUME = 2.4;
  let drift = null;
  let lastDriftAudioUpdate = 0;

  function createDriftSound() {
    // volume generale della derapata: alza o abbassa questo numero a piacere
    const level = gainNode(DRIFT_VOLUME, buses.sfx);
    // distanza di riferimento ampia: la camera sta lontana dall'auto
    const panner = createPanner(14, 60, 'inverse', level);
    const noise = loopNode(noiseBuffers.white);

    // fumo/gomma che raschia
    const hissGain = gainNode(0, panner);
    const hissFilter = filterNode('lowpass', 1500, 0.6, hissGain);
    const hissHigh = filterNode('highpass', 350, 0.5, hissFilter);
    noise.connect(hissHigh);

    // stridio: bande strette di rumore + due toni che tremolano
    const squealGain = gainNode(0, panner);
    const bands = [1, 1.52, 2.31].map((ratio, i) => {
      const level = gainNode(1.8 / (i + 1), squealGain);
      const band = filterNode('bandpass', 700 * ratio, 22, level);
      noise.connect(band);
      return {band, ratio};
    });
    const toneGain = gainNode(0, panner);
    const toneFilter = filterNode('bandpass', 900, 3, toneGain);
    const toneA = oscNode('sawtooth', 640, toneFilter);
    const toneB = oscNode('triangle', 652, toneFilter);
    const wobble = gainNode(18);
    loopNode(noiseBuffers.brown, wobble, 0.35);
    wobble.connect(toneA.frequency);
    wobble.connect(toneB.frequency);
    bands.forEach(b => wobble.connect(b.band.frequency));

    // ghiaia e granelli sull'asfalto
    const gritGain = gainNode(0, panner);
    const gritFilter = filterNode('highpass', 900, 0.5, gritGain);
    loopNode(noiseBuffers.crackle, gritFilter);

    return {panner, hissGain, hissFilter, squealGain, bands, toneGain, toneFilter, toneA, toneB, gritGain};
  }

  function updateDriftSound(context) {
    if (!audioCtx || !drift) return;
    const now = audioCtx.currentTime;
    const vehicle = context.mode === 'car' ? context.car : null;
    const intensity = vehicle && !vehicle.userData.isWrecked ? clamp(context.intensity || 0, 0, 1) : 0;
    if (vehicle && intensity > 0) {
      setAudioPosition(drift.panner, {x: vehicle.position.x, y: vehicle.position.y + 0.2, z: vehicle.position.z});
    }
    if (now - lastDriftAudioUpdate < 0.045) return;
    lastDriftAudioUpdate = now;
    if (intensity <= 0.02) {
      [drift.hissGain, drift.squealGain, drift.toneGain, drift.gritGain]
        .forEach(g => g.gain.setTargetAtTime(0, now, 0.09));
      buses.engines.gain.setTargetAtTime(ENGINE_VOLUME, now, 0.2);
      return;
    }

    const profile = driftSoundProfiles[vehicle.userData.vehicleType] || driftSoundProfiles.sedan;
    const speed = Math.min(35, Math.abs(context.carSpeed || 0));
    const speedK = 0.45 + 0.55 * clamp(speed / 18, 0, 1);
    const pitch = profile.pitch * (0.86 + intensity * 0.22 + speed * 0.004) * rand(0.975, 1.025);
    // anche una derapata leggera deve sentirsi bene
    const grip = 0.4 + 0.6 * intensity;
    const squeal = grip * speedK;
    // il motore si abbassa un po' per lasciare spazio alle gomme
    buses.engines.gain.setTargetAtTime(ENGINE_VOLUME * (1 - 0.35 * grip), now, 0.08);

    drift.hissFilter.frequency.setTargetAtTime(profile.cutoff + intensity * 700, now, 0.07);
    drift.hissGain.gain.setTargetAtTime(profile.noise * grip * speedK, now, 0.06);
    drift.bands.forEach(b => b.band.frequency.setTargetAtTime(pitch * b.ratio, now, 0.05));
    drift.squealGain.gain.setTargetAtTime(profile.tone * 11 * squeal, now, 0.05);
    drift.toneA.frequency.setTargetAtTime(pitch, now, 0.05);
    drift.toneB.frequency.setTargetAtTime(pitch * 1.018, now, 0.05);
    drift.toneFilter.frequency.setTargetAtTime(pitch * 1.4, now, 0.06);
    drift.toneGain.gain.setTargetAtTime(profile.tone * 2.4 * squeal * rand(0.75, 1), now, 0.05);
    drift.gritGain.gain.setTargetAtTime(0.1 * grip * speedK, now, 0.08);
  }

  // ---------------------------------------------------------------------
  // INIZIALIZZAZIONE
  // ---------------------------------------------------------------------
  function initAudio() {
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    buses = createBuses();
    noiseBuffers.white = createNoiseBuffer('white', 2);
    noiseBuffers.pink = createNoiseBuffer('pink', 3);
    noiseBuffers.brown = createNoiseBuffer('brown', 4);
    noiseBuffers.crackle = createNoiseBuffer('crackle', 2);
    // genera subito tutti i motori: niente scatti durante il gioco
    Object.keys(engineFamilies).forEach(getEngineBuffers);

    engine = createPlayerEngine();
    setEngineFamily('i4');
    trafficEngineVoices = Array.from({length: TRAFFIC_ENGINE_VOICE_COUNT}, createTrafficEngineVoice);
    drift = createDriftSound();
    ambience = createAmbience();
    sirens = [createSirenVoice(0), createSirenVoice(1)];
    rotor = createRotor();
  }

  // ---------------------------------------------------------------------
  // 6. ARMI, URTI, EFFETTI DI GIOCO
  // ---------------------------------------------------------------------
  function playVehicleEnterSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    // maniglia, serratura e portiera che si chiude (l'avviamento parte col motore)
    mechClick(t, 0.13, 2300);
    mechClick(t + 0.05, 0.1, 1500);
    noiseHit({t: t + 0.13, type: 'lowpass', freq: 650, freqEnd: 130, vol: 0.34, dur: 0.09});
    toneHit({t: t + 0.13, freq: 105, freqEnd: 52, vol: 0.25, dur: 0.13});
    mechClick(t + 0.14, 0.08, 900);
  }

  // il motore tossisce, si spegne e suona l'avviso sul cruscotto
  function playFuelEmptySound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    [0, 0.17, 0.42, 0.8].forEach((d, i) => {
      const vol = 0.4 - i * 0.07;
      noiseHit({t: t + d, type: 'lowpass', freq: 900 - i * 130, freqEnd: 140, vol, dur: 0.1, attack: 0.004, dest: buses.engines});
      toneHit({t: t + d, freq: 95 - i * 12, freqEnd: 38, vol, dur: 0.13, dest: buses.engines});
    });
    [1.2, 1.5, 1.8].forEach(d => toneHit({t: t + d, wave: 'square', freq: 880, vol: 0.1, dur: 0.16, attack: 0.005}));
  }

  function playVehicleExitSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    mechClick(t, 0.15, 1900);
    noiseHit({t: t + 0.04, type: 'bandpass', freq: 380, freqEnd: 620, q: 2.5, vol: 0.07, dur: 0.13, attack: 0.04});
    noiseHit({t: t + 0.24, type: 'lowpass', freq: 560, freqEnd: 110, vol: 0.38, dur: 0.1, reverb: 0.2});
    toneHit({t: t + 0.24, freq: 92, freqEnd: 46, vol: 0.28, dur: 0.15});
    mechClick(t + 0.25, 0.07, 1100);
  }

  // =====================================================================
  // CLACSON
  //
  // Uso: GameAudio.playVehicleHorn(position, vehicleType)
  //   - position: {x, y, z} del veicolo
  //   - vehicleType: facoltativo, es. car.userData.vehicleType.
  //     Senza, suona il clacson standard da auto.
  // =====================================================================

  // notes: frequenze dei trombini (le auto ne hanno due accordati insieme)
  // dur: durata a pulsante premuto, vol: volume, grit: grinta, rev: riverbero
  const hornProfiles = {
    standard:    {notes: [420, 525],      dur: 0.5,  vol: 1,    grit: 2.2, rev: 0.22},
    sedan:       {notes: [420, 525],      dur: 0.5,  vol: 1,    grit: 2.2, rev: 0.22},
    hatch:       {notes: [470, 590],      dur: 0.42, vol: 0.9,  grit: 2.0, rev: 0.2},
    suv:         {notes: [370, 465],      dur: 0.55, vol: 1.05, grit: 2.2, rev: 0.25},
    supercar:    {notes: [480, 600],      dur: 0.4,  vol: 1,    grit: 2.6, rev: 0.22},
    police:      {notes: [392, 494],      dur: 0.45, vol: 1,    grit: 2.3, rev: 0.22},
    truck:       {notes: [165, 208, 247], dur: 0.95, vol: 1.15, grit: 3.0, rev: 0.4, air: true},
    closedTruck: {notes: [165, 208, 247], dur: 0.95, vol: 1.15, grit: 3.0, rev: 0.4, air: true},
    scooter:     {notes: [690],           dur: 0.28, vol: 0.6,  grit: 1.6, rev: 0.12},
    naked:       {notes: [560, 700],      dur: 0.32, vol: 0.7,  grit: 1.8, rev: 0.14},
    sport:       {notes: [600, 750],      dur: 0.3,  vol: 0.7,  grit: 1.8, rev: 0.14},
    supermoto:   {notes: [580, 725],      dur: 0.3,  vol: 0.7,  grit: 1.8, rev: 0.14},
    cruiser:     {notes: [450, 565],      dur: 0.4,  vol: 0.85, grit: 2.0, rev: 0.18},
    quad:        {notes: [520],           dur: 0.32, vol: 0.65, grit: 1.7, rev: 0.12}
  };

  function playVehicleHorn(position = {}, vehicleType, length = 1) {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const p = Object.prototype.hasOwnProperty.call(hornProfiles, vehicleType)
      ? hornProfiles[vehicleType]
      : hornProfiles.standard;
    const held = length === null;
    const release = p.air ? 0.14 : 0.07;
    const end = held ? null : t + Math.max(0.12, p.dur * length);

    const panner = createPanner(2, 60, 'inverse', buses.sfx);
    setAudioPosition(panner, {
      x: Number.isFinite(position.x) ? position.x : listenerState.x,
      y: (Number.isFinite(position.y) ? position.y : 0) + 0.75,
      z: Number.isFinite(position.z) ? position.z : listenerState.z
    });

    // inviluppo: attacco rapido con piccolo "colpo", poi tenuta, poi rilascio secco
    const out = gainNode(0, panner);
    const peak = 0.3 * p.vol;
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(peak, t + 0.012);
    out.gain.exponentialRampToValueAtTime(peak * 0.78, t + 0.07);
    if (!held) {
      out.gain.setValueAtTime(peak * 0.78, end);
      out.gain.exponentialRampToValueAtTime(0.0001, end + release);
    }
    sendReverb(out, p.rev);

    // il suono del trombino: filtri che imitano la tromba e la membrana
    const lowpass = filterNode('lowpass', p.air ? 3200 : 4600, 0.7, out);
    const bell = filterNode('peaking', 2000, 0.9, lowpass);
    bell.gain.value = 4;
    const body = filterNode('peaking', p.air ? 520 : 950, 1.1, bell);
    body.gain.value = 7;
    const highpass = filterNode('highpass', p.air ? 90 : 200, 0.7, body);
    const grit = shaperNode(p.grit, highpass);
    const mix = gainNode(1, grit);

    // tremolio rapido della membrana che vibra
    const buzz = audioCtx.createOscillator();
    buzz.type = 'sine';
    buzz.frequency.value = rand(26, 32);
    const buzzDepth = gainNode(0.06, mix.gain);
    buzz.connect(buzzDepth);
    buzz.start(t);

    const voices = [buzz];
    const noteGain = 0.2 / Math.sqrt(p.notes.length);
    p.notes.forEach((freq, i) => {
      const f = freq * rand(0.995, 1.005); // ogni trombino è accordato un filo diverso
      // dente di sega (suono ruvido) + onda quadra leggermente scordata (battimento)
      [['sawtooth', 1, 1], ['square', 1.004, 0.4]].forEach(([wave, detune, level]) => {
        const osc = audioCtx.createOscillator();
        osc.type = wave;
        // la membrana parte un po' alta e si assesta subito
        osc.frequency.setValueAtTime(f * detune * 1.035, t);
        osc.frequency.exponentialRampToValueAtTime(f * detune, t + 0.06);
        // piccola instabilità di intonazione nella tenuta
        if (!held) {
          osc.frequency.linearRampToValueAtTime(f * detune * (1 + (i ? -0.004 : 0.003)), end);
        }
        const g = gainNode(noteGain * level, mix);
        osc.connect(g);
        osc.start(t);
        voices.push(osc);
      });
    });

    // relè che scatta e soffio d'aria nel trombino
    mechClick(t, 0.06, 1900, panner);
    noiseHit({t, type: 'bandpass', freq: 2400, q: 1.1, vol: 0.05, dur: 0.025, attack: 0.001, dest: panner});
    noiseHit({t: t + 0.01, buffer: 'pink', type: 'bandpass', freq: p.air ? 700 : 1500, q: 0.9,
      vol: p.air ? 0.06 : 0.025, dur: p.dur, attack: 0.03, dest: panner});
    if (!held && p.air) {
      // sfiato dell'aria compressa quando si molla il pulsante
      noiseHit({t: end, type: 'highpass', freq: 2600, vol: 0.05, dur: 0.2, attack: 0.01, dest: panner});
    }

    const cleanup = () => {
      voices.forEach(v => v.disconnect());
      panner.disconnect();
    };

    if (held) {
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        const releaseStart = audioCtx.currentTime;
        const stopAt = releaseStart + release + 0.05;
        out.gain.cancelAndHoldAtTime(releaseStart);
        out.gain.exponentialRampToValueAtTime(0.0001, releaseStart + release);
        voices.forEach(v => v.stop(stopAt));
        if (p.air) {
          noiseHit({t: releaseStart, type: 'highpass', freq: 2600, vol: 0.05, dur: 0.2, attack: 0.01, dest: panner});
        }
        releaseAt(stopAt + 0.4, cleanup);
      };
    }

    const stopAt = end + release + 0.05;
    voices.forEach(v => v.stop(stopAt));
    releaseAt(stopAt + 0.4, cleanup);
  }

  let playerHornRelease = null;
  function startVehicleHorn(position, vehicleType) {
    if (playerHornRelease) return;
    playerHornRelease = playVehicleHorn(position, vehicleType, null) || null;
  }

  function stopVehicleHorn() {
    if (!playerHornRelease) return;
    const release = playerHornRelease;
    playerHornRelease = null;
    release();
  }

  const gunPresets = {
    //          botto            corpo                 grave
    pistol:  {vol: 0.55, tail: 0.15, body: 3400, end: 380, thump: 170, thumpEnd: 52, crack: 2600, reverb: 0.55},
    smg:     {vol: 0.4,  tail: 0.09, body: 4200, end: 600, thump: 210, thumpEnd: 70, crack: 3300, reverb: 0.3},
    rifle:   {vol: 0.62, tail: 0.2,  body: 3000, end: 260, thump: 150, thumpEnd: 42, crack: 2100, reverb: 0.7},
    shotgun: {vol: 0.8,  tail: 0.36, body: 2100, end: 150, thump: 110, thumpEnd: 28, crack: 1300, reverb: 0.8}
  };

  // `position` è facoltativa: passala per far sentire in 3D gli spari degli NPC
  function playGunshot(weaponKey, position) {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const key = gunPresets[weaponKey] ? weaponKey : 'pistol';
    const p = gunPresets[key];
    const v = p.vol * rand(0.9, 1.05);
    const tune = rand(0.94, 1.07);

    let dest = buses.weapons;
    if (position) {
      dest = createPanner(6, 80, 'inverse', buses.weapons);
      setAudioPosition(dest, position);
      releaseAt(t + 1.2, () => dest.disconnect());
    }

    // schiocco iniziale
    noiseHit({t, type: 'highpass', freq: p.crack * tune, vol: v * 0.9, dur: 0.022, attack: 0.001, dest});
    // esplosione: rumore che si "chiude"
    noiseHit({t, type: 'lowpass', freq: p.body * tune, freqEnd: p.end, vol: v, dur: p.tail, attack: 0.001, dest, reverb: p.reverb});
    // colpo di petto
    toneHit({t, freq: p.thump * tune, freqEnd: p.thumpEnd, vol: v * 0.85, dur: p.tail * 0.8, attack: 0.001, dest});
    toneHit({t, wave: 'square', freq: p.thump * 2.1 * tune, freqEnd: p.thumpEnd, vol: v * 0.2, dur: 0.035, attack: 0.001, dest});
    // eco lontana
    noiseHit({t: t + 0.06, buffer: 'pink', type: 'lowpass', freq: 900, freqEnd: 180, vol: v * 0.2, dur: p.tail * 2, attack: 0.02, dest, reverb: 0.4});

    if (position) return;
    mechClick(t + 0.028, 0.07, 3100 * tune, dest);
    if (key === 'shotgun') {
      // ricarica a pompa
      mechClick(t + 0.34, 0.2, 1250, dest);
      noiseHit({t: t + 0.36, type: 'bandpass', freq: 800, freqEnd: 1500, q: 1.5, vol: 0.09, dur: 0.07, dest});
      mechClick(t + 0.47, 0.22, 1750, dest);
    }
    // bossolo che tintinna a terra
    const shell = t + (key === 'shotgun' ? 0.75 : rand(0.32, 0.46));
    const base = key === 'shotgun' ? 1500 : key === 'rifle' ? 3300 : 4300;
    [0, 0.085, 0.14].slice(0, key === 'smg' ? 1 : 3).forEach((delay, i) => {
      ringHit(shell + delay, [base * tune, base * 1.47], 0.025 / (i + 1), 0.07, dest);
    });
  }

  // colpo a segno + "conferma" dell'uccisione
  function playKillSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    noiseHit({t, type: 'lowpass', freq: 900, freqEnd: 140, vol: 0.3, dur: 0.1});
    toneHit({t, freq: 130, freqEnd: 45, vol: 0.3, dur: 0.16});
    toneHit({t: t + 0.07, wave: 'triangle', freq: 784, vol: 0.13, dur: 0.1});
    ringHit(t + 0.14, [1175, 2350], 0.12, 0.28, buses.sfx, 0.25);
  }

  function playReloadStartSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    mechClick(t, 0.22, 2500, buses.weapons);                 // sgancio caricatore
    noiseHit({t: t + 0.06, type: 'bandpass', freq: 1700, freqEnd: 800, q: 1.6, vol: 0.1, dur: 0.11, attack: 0.02, dest: buses.weapons});
    mechClick(t + 0.19, 0.14, 1200, buses.weapons);          // caricatore fuori
    noiseHit({t: t + 0.3, buffer: 'pink', type: 'bandpass', freq: 900, q: 0.8, vol: 0.08, dur: 0.12, attack: 0.05, dest: buses.weapons});
  }

  function playReloadCompleteSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    toneHit({t, freq: 190, freqEnd: 80, vol: 0.2, dur: 0.07, dest: buses.weapons}); // caricatore dentro
    mechClick(t, 0.24, 1400, buses.weapons);
    mechClick(t + 0.13, 0.22, 2100, buses.weapons);          // carrello indietro
    noiseHit({t: t + 0.145, type: 'bandpass', freq: 1500, freqEnd: 2800, q: 1.8, vol: 0.09, dur: 0.06, dest: buses.weapons});
    mechClick(t + 0.23, 0.3, 2900, buses.weapons);           // carrello avanti
    ringHit(t + 0.232, [2150, 3720], 0.03, 0.12, buses.weapons, 0.1);
  }

  function playEmptyAmmoSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    mechClick(t, 0.2, 3400, buses.weapons);
    mechClick(t + 0.035, 0.09, 1800, buses.weapons);
  }

  function playWeaponSwitchSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    noiseHit({t, buffer: 'pink', type: 'bandpass', freq: 600, freqEnd: 1900, q: 0.9, vol: 0.17, dur: 0.11, attack: 0.035, dest: buses.weapons});
    mechClick(t + 0.09, 0.14, 1600, buses.weapons);
    mechClick(t + 0.15, 0.17, 2700, buses.weapons);
  }

  let coinStreak = 0, lastCoin = -10;
  function playCoinPickupSound() {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    // monete raccolte di fila salgono di tono
    coinStreak = t - lastCoin < 2 ? Math.min(coinStreak + 1, 7) : 0;
    lastCoin = t;
    const k = Math.pow(2, coinStreak / 12);
    ringHit(t, [988 * k, 1976 * k, 2993 * k], 0.12, 0.12, buses.sfx);
    ringHit(t + 0.075, [1319 * k, 2637 * k, 3990 * k], 0.14, 0.42, buses.sfx, 0.25);
    noiseHit({t, type: 'highpass', freq: 6500, vol: 0.04, dur: 0.05});
  }

  let lastCrash = -10, lastCrashStrength = 0;
  function playCrashSound(strength, position) {
    if (!audioCtx) return;
    const t = audioCtx.currentTime;
    const s = strength || 1;
    // evita la "mitragliata" di urti quando due mezzi strisciano
    if (t - lastCrash < 0.09 && s <= lastCrashStrength) return;
    lastCrash = t;
    lastCrashStrength = s;

    const k = clamp(s / 9, 0.1, 1);
    const vol = Math.min(0.8, 0.34 + s * 0.05);
    const panner = createPanner(1, 42, 'linear', buses.sfx);
    setAudioPosition(panner, position || listenerState);
    releaseAt(t + 2, () => panner.disconnect());

    // botto grave
    toneHit({t, freq: 130 - k * 35, freqEnd: 30, vol: vol * 0.9, dur: 0.18 + k * 0.2, attack: 0.001, dest: panner});
    // lamiera che si accartoccia
    noiseHit({t, type: 'lowpass', freq: 1500 + k * 2000, freqEnd: 250, vol, dur: 0.16 + k * 0.2, attack: 0.001, dest: panner, reverb: 0.25 * k});
    const grains = 2 + Math.round(k * 4);
    for (let i = 0; i < grains; i++) {
      noiseHit({t: t + rand(0.015, 0.08 + k * 0.24), type: 'bandpass', freq: rand(500, 3200), q: 3, vol: vol * rand(0.3, 0.65), dur: rand(0.025, 0.07), dest: panner});
    }
    const metal = rand(210, 330);
    ringHit(t, [metal, metal * 1.59, metal * 2.37, metal * 3.61], vol * 0.18, 0.2 + k * 0.35, panner, 0.15 * k);

    if (s >= 4.5) { // vetri in frantumi
      noiseHit({t: t + 0.02, type: 'highpass', freq: 4200, vol: vol * 0.35, dur: 0.17, dest: panner, reverb: 0.2});
      for (let i = 0; i < 4 + k * 8; i++) {
        toneHit({t: t + rand(0.04, 0.5), freq: rand(2600, 7600), vol: vol * rand(0.03, 0.09), dur: rand(0.03, 0.14), dest: panner});
      }
    }
    if (s >= 3) { // detriti che ricadono
      noiseHit({t: t + 0.1, buffer: 'crackle', type: 'bandpass', freq: 1700, q: 0.7, vol: vol * 0.5, dur: 0.35 + k * 0.5, attack: 0.04, dest: panner});
    }
  }

  // ---------------------------------------------------------------------
  // 7. SIRENE ED ELICOTTERO (HRTF: il volume resta calcolato a mano,
  //    il panner serve solo per direzione e altezza → rolloffFactor = 0)
  // ---------------------------------------------------------------------
  let sirens = [];
  let rotor = null;
  let lastSirenUpdate = 0;

  function createSirenVoice(index) {
    const panner = createPanner(10, 300, 'inverse', buses.alarms);
    panner.rolloffFactor = 0; // nessuna attenuazione: la gestisce updateSiren
    const gain = gainNode(0, panner);
    const send = gainNode(0.3, buses.reverb);
    gain.connect(send);
    // altoparlante a tromba
    const air = filterNode('lowpass', 2600, 0.7, gain);
    const horn = filterNode('peaking', 1250, 1.2, air);
    horn.gain.value = 8;
    const high = filterNode('highpass', 450, 0.7, horn);
    const shaper = shaperNode(2.2, high);
    const mix = gainNode(0.42, shaper);
    const base = index ? 905 : 980;
    const oscA = oscNode('sawtooth', base, mix);
    const oscB = oscNode('square', base * 1.006, gainNode(0.45, mix));
    // lamento: lento da lontano (wail), rapido da vicino (yelp)
    const depth = gainNode(340);
    const lfo = oscNode('triangle', index ? 0.33 : 0.26, depth);
    depth.connect(oscA.frequency);
    depth.connect(oscB.frequency);
    return {gain, air, panner, lfo, depth, baseRate: index ? 0.33 : 0.26, fastRate: index ? 3.6 : 3.05, yelp: false};
  }

  function createRotorLoop() {
    // un secondo di pale: 13 colpi precisi, così il loop è perfetto
    const sr = audioCtx.sampleRate;
    const buffer = audioCtx.createBuffer(1, sr, sr);
    const d = buffer.getChannelData(0);
    const chops = 13;
    let lp = 0;
    for (let i = 0; i < sr; i++) {
      const phase = (i * chops / sr) % 1;
      const hit = Math.exp(-phase * 7.5) * Math.min(1, phase * 60);
      lp += ((Math.random() * 2 - 1) - lp) * (0.04 + hit * 0.14);
      const thud = Math.sin(2 * Math.PI * 52 * phase / chops) * Math.exp(-phase * 5);
      d[i] = Math.tanh(lp * (0.35 + hit * 4.2) + thud * 0.75) * 0.85;
    }
    return buffer;
  }

  function createRotor() {
    const panner = createPanner(10, 300, 'inverse', buses.alarms);
    panner.rolloffFactor = 0; // volume gestito in updateSiren
    const gain = gainNode(0, panner);
    const filter = filterNode('lowpass', 900, 0.7, gain);
    const blades = loopNode(createRotorLoop(), filter);
    const whineGain = gainNode(0.035, gain);
    const whine = oscNode('sawtooth', 1550, filterNode('bandpass', 1650, 6, whineGain));
    const tailGain = gainNode(0.07, gain);
    oscNode('triangle', 88, tailGain);
    return {gain, filter, blades, whine, panner};
  }

  function updateSiren(dt, context) {
    if (!audioCtx || !rotor) return;
    const now = audioCtx.currentTime;
    if (now - lastSirenUpdate < 0.08) return;
    lastSirenUpdate = now;

    const target = context.mode === 'car' && context.car ? context.car.position : context.player.position;

    // le unità in perlustrazione hanno la sirena spenta: contano solo quelle attive
    const units = (context.policeCars || []).filter(p => p.state !== 'patrol').map(p => {
      let distance = context.dist2D(target, p.mesh.position);
      (p.officers || []).forEach(o => distance = Math.min(distance, context.dist2D(target, o.mesh.position)));
      return {unit: p, distance};
    }).sort((a, b) => a.distance - b.distance);

    sirens.forEach((voice, i) => {
      const entry = units[i];
      const closeDist = 10, maxHearDist = 80;
      let k = 0;
      if (entry) k = clamp(1 - (entry.distance - closeDist) / (maxHearDist - closeDist), 0, 1);
      voice.gain.gain.setTargetAtTime(k * k * (i ? 0.075 : 0.12), now, 0.15);
      if (!entry) return;
      voice.air.frequency.setTargetAtTime(700 + 2600 * k, now, 0.2); // ovattata da lontano
      const p = entry.unit.mesh.position;
      setAudioPosition(voice.panner, {x: p.x, y: (p.y || 0) + 1.2, z: p.z});
      // soglie diverse per entrare e uscire, così non "sfarfalla"
      const yelp = voice.yelp ? entry.distance < 24 : entry.distance < 17;
      if (yelp !== voice.yelp) {
        voice.yelp = yelp;
        voice.lfo.frequency.setTargetAtTime(yelp ? voice.fastRate : voice.baseRate, now, 0.05);
        voice.depth.gain.setTargetAtTime(yelp ? 280 : 340, now, 0.05);
      }
    });

    let nearest = null, nearestDist = Infinity;
    (context.policeHelicopters || []).forEach(helicopter => {
      const d = context.dist2D(target, helicopter.position);
      if (d < nearestDist) { nearestDist = d; nearest = helicopter; }
    });
    if (!nearest) {
      rotor.gain.gain.setTargetAtTime(0, now, 0.4);
      return;
    }
    const k = clamp(1 - (nearestDist - 10) / 130, 0, 1);
    rotor.gain.gain.setTargetAtTime(0.07 + 0.36 * k * k, now, 0.3);
    rotor.filter.frequency.setTargetAtTime(280 + 1600 * k, now, 0.3);
    rotor.blades.playbackRate.setTargetAtTime(1 + 0.035 * Math.sin(now * 0.8), now, 0.3);
    // l'elicottero è in alto: l'HRTF renderà anche l'altezza
    setAudioPosition(rotor.panner, nearest.position);
  }

  // chiamata ogni frame dal gioco: motore, traffico, vento e passi
  function updateVehicleEngine(context) {
    if (!audioCtx || !engine) return;
    const now = audioCtx.currentTime;
    updateListener(context);
    updatePlayerEngine(context, now);
    updateTrafficEngines(context);
    updateWind(context, now);
    updateFootsteps(context, now);
  }

  function resume() {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }

  // facoltativa: volume generale da 0 a 1
  function setMasterVolume(value) {
    if (buses) buses.master.gain.setTargetAtTime(clamp(value, 0, 1), audioCtx.currentTime, 0.05);
  }

  // boato: arriva in ritardo (343 m/s) e più cupo da lontano; da vicino fischiano le orecchie
  function playExplosion(position, distance, scale) {
    if (!audioCtx) return;
    const t = audioCtx.currentTime + distance / 343;
    const vol = scale * clamp(1.2 - distance / 160, 0.1, 1.2);
    const muffle = clamp(1 - distance / 110, 0.08, 1);
    const dest = createPanner(14, 300, 'inverse', buses.sfx);
    setAudioPosition(dest, position);
    releaseAt(t + 6, () => dest.disconnect());
    noiseHit({t, type: 'highpass', freq: 1800, vol: vol * muffle, dur: 0.05, attack: 0.001, dest});
    noiseHit({t, type: 'lowpass', freq: 5000 * muffle + 200, freqEnd: 90, vol, dur: 1.1, attack: 0.002, dest, reverb: 0.9});
    toneHit({t, freq: 90, freqEnd: 22, vol, dur: 1.2, attack: 0.002, dest});
    noiseHit({t: t + 0.05, buffer: 'brown', type: 'lowpass', freq: 500, freqEnd: 60, vol: vol * 0.9, dur: 2.8, attack: 0.05, dest, reverb: 0.6});
    noiseHit({t: t + 0.45, buffer: 'crackle', type: 'bandpass', freq: 1500, q: 0.7, vol: vol * 0.6 * muffle, dur: 1.8, attack: 0.2, dest});
    if (distance < 12) toneHit({t: t + 0.1, freq: 5200, vol: 0.09 * (1 - distance / 12), dur: 3.5, attack: 0.05});
  }

  window.GameAudio = { playExplosion, initAudio, playGunshot, playKillSound, playCrashSound, playReloadStartSound, playReloadCompleteSound, playEmptyAmmoSound, playWeaponSwitchSound, playCoinPickupSound, playVehicleEnterSound, playVehicleExitSound, playFuelEmptySound, playVehicleHorn, startVehicleHorn, stopVehicleHorn, updateVehicleEngine, updateDriftSound, updateSiren, resume, setMasterVolume };
})();