// Весь звук синтезируется на лету через Web Audio — никаких аудиофайлов.
// Гул ламп, шаги, дыхание и объёмный звук сущности.

export class Audio {
  constructor() {
    this.ctx = null;
    this.ready = false;
  }

  // Браузер разрешает звук только после действия пользователя — вызываем по клику.
  init() {
    if (this.ready) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    // Белый шум — основа для шагов, дыхания и сущности.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Реверберация: искусственный «импульс помещения» — затухающий шум.
    this.reverb = ctx.createConvolver();
    const len = ctx.sampleRate * 1.6;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    this.reverb.buffer = ir;
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.35;
    this.reverb.connect(this.reverbGain).connect(this.master);

    this.#startHum();
    this.voices = new Map(); // у каждой сущности свой голос
    this.ready = true;
  }

  #noiseSource(loop = false) {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = loop;
    s.loopStart = Math.random();
    return s;
  }

  // Гул люминесцентных ламп: 60 Гц + гармоники, чуть «грязный».
  #startHum() {
    const ctx = this.ctx;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    [60, 120, 180.6].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 0 ? 'sawtooth' : 'square';
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = [0.5, 0.12, 0.05][i];
      o.connect(g).connect(lp);
      o.start();
    });
    const n = this.#noiseSource(true);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.value = 0.05;
    n.connect(bp).connect(ng).connect(this.humGain);
    n.start();
    lp.connect(this.humGain);
    this.humGain.connect(this.master);
  }

  // Плавно задаёт громкость гула (0..1) — громче под лампой.
  setHum(level) {
    if (!this.ready) return;
    this.humGain.gain.setTargetAtTime(0.02 + level * 0.05, this.ctx.currentTime, 0.3);
  }

  // Голос сущности: низкое рычание + «щелчки», в объёмном панорамировании.
  #createVoice() {
    const ctx = this.ctx;
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 2;
    panner.rolloffFactor = 1.4;
    panner.maxDistance = 60;
    const entityGain = ctx.createGain();
    entityGain.gain.value = 0;

    const n = this.#noiseSource(true);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 260;
    bp.Q.value = 3;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.35;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain).connect(bp.frequency);
    lfo.start();

    const growl = ctx.createOscillator();
    growl.type = 'sawtooth';
    growl.frequency.value = 43;
    const growlGain = ctx.createGain();
    growlGain.gain.value = 0.25;
    const trem = ctx.createOscillator();
    trem.frequency.value = 5.5;
    const tremGain = ctx.createGain();
    tremGain.gain.value = 0.2;
    trem.connect(tremGain).connect(growlGain.gain);
    trem.start();
    growl.connect(growlGain);
    const growlLp = ctx.createBiquadFilter();
    growlLp.type = 'lowpass';
    growlLp.frequency.value = 180;
    growlGain.connect(growlLp);

    n.connect(bp).connect(entityGain);
    growlLp.connect(entityGain);
    entityGain.connect(panner).connect(this.master);
    entityGain.connect(this.reverb);
    n.start();
    growl.start();
    const stop = () => { n.stop(); growl.stop(); lfo.stop(); trem.stop(); entityGain.disconnect(); };
    return { panner, gain: entityGain, stop };
  }

  // Каждый кадр: где сущность и насколько она «шумит» (0..1).
  setEntity(entity, pos, loudness) {
    if (!this.ready) return;
    let v = this.voices.get(entity);
    if (!v) { v = this.#createVoice(); this.voices.set(entity, v); }
    setPos(v.panner, pos.x, 1.6, pos.z);
    v.gain.gain.setTargetAtTime(loudness, this.ctx.currentTime, 0.25);
  }

  // Убрать голоса сущностей (при перезапуске уровня).
  clearVoices() {
    if (!this.ready) return;
    for (const v of this.voices.values()) v.stop();
    this.voices.clear();
  }

  // Собственное сердцебиение игрока: двойной глухой удар.
  heartbeat(strength) {
    if (!this.ready) return;
    const ctx = this.ctx;
    [0, 0.16].forEach((delay, i) => {
      const t = ctx.currentTime + delay;
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(58, t);
      o.frequency.exponentialRampToValueAtTime(32, t + 0.15);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.55 * strength * (i ? 0.7 : 1), t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      o.connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.25);
    });
  }

  // Стук или царапанье с той стороны ложной двери.
  knock(count = 3) {
    if (!this.ready) return;
    for (let i = 0; i < count; i++) {
      const t = this.ctx.currentTime + 0.35 + i * (0.22 + Math.random() * 0.1);
      const s = this.#noiseSource();
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 180 + Math.random() * 60;
      bp.Q.value = 2;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.9, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      s.connect(bp).connect(g);
      g.connect(this.master);
      g.connect(this.reverb);
      s.start(t);
      s.stop(t + 0.2);
    }
  }

  // Поимка: короткий рёв и шум, всё остальное глохнет.
  deathBurst() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = this.#noiseSource();
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.9, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 1.1);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.5, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 1.2);
    s.connect(g).connect(ctx.destination);
    o.connect(og).connect(ctx.destination);
    s.start(t); s.stop(t + 1.3);
    o.start(t); o.stop(t + 1.3);
  }

  // Тяжёлый шаг сущности — тоже в объёмном звуке.
  entityStep(pos, loud) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.refDistance = 2;
    p.rolloffFactor = 1.3;
    setPos(p, pos.x, 0.2, pos.z);
    const s = this.#noiseSource();
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 220;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(loud, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    s.connect(lp).connect(g).connect(p);
    p.connect(this.master);
    p.connect(this.reverb);
    s.start(t);
    s.stop(t + 0.3);
  }

  // Слушатель = камера игрока.
  updateListener(camera) {
    if (!this.ready) return;
    const l = this.ctx.listener;
    const p = camera.position;
    const f = camera.getWorldDirection(this._dir || (this._dir = camera.position.clone()));
    if (l.positionX) {
      const t = this.ctx.currentTime;
      l.positionX.setValueAtTime(p.x, t); l.positionY.setValueAtTime(p.y, t); l.positionZ.setValueAtTime(p.z, t);
      l.forwardX.setValueAtTime(f.x, t); l.forwardY.setValueAtTime(f.y, t); l.forwardZ.setValueAtTime(f.z, t);
      l.upX.setValueAtTime(0, t); l.upY.setValueAtTime(1, t); l.upZ.setValueAtTime(0, t);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  // Шаг игрока. surface пока одна — ковёр; loud 0..1.
  footstep(loud) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = this.#noiseSource();
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 500 + Math.random() * 300;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.25 * loud, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    s.connect(lp).connect(g);
    g.connect(this.master);
    g.connect(this.reverb);
    s.start(t);
    s.stop(t + 0.2);
  }

  // Тяжёлое дыхание при одышке.
  breath(strength) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = this.#noiseSource();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 800 + Math.random() * 300;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.12 * strength, t + 0.25);
    g.gain.linearRampToValueAtTime(0.0, t + 0.7);
    s.connect(bp).connect(g).connect(this.master);
    s.start(t);
    s.stop(t + 0.75);
  }

  // Резкий диссонанс в момент, когда сущность заметила игрока.
  stinger() {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.18, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 2.5);
    g.connect(this.master);
    g.connect(this.reverb);
    [110, 116.5, 155.6, 233].forEach((f) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t);
      o.frequency.linearRampToValueAtTime(f * 0.97, t + 2.5);
      o.connect(g);
      o.start(t);
      o.stop(t + 2.6);
    });
  }

  // Короткие интерфейсные звуки.
  click() { this.#blip(1800, 0.04, 0.05, 'square'); }
  pickup() { this.#blip(660, 0.15, 0.08, 'sine'); this.#blip(990, 0.2, 0.06, 'sine', 0.08); }
  denied() { this.#blip(140, 0.25, 0.12, 'square'); }

  #blip(freq, dur, vol, type, delay = 0) {
    if (!this.ready) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // Приглушить всё (смерть, меню).
  setMasterMuffled(muffled) {
    if (!this.ready) return;
    this.master.gain.setTargetAtTime(muffled ? 0.25 : 0.9, this.ctx.currentTime, 0.4);
  }
}

function setPos(node, x, y, z) {
  if (node.positionX) {
    node.positionX.value = x; node.positionY.value = y; node.positionZ.value = z;
  } else node.setPosition(x, y, z);
}
