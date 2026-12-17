/* MINEBOY — Game Boy-flavoured WebAudio bleeps (2 pulse + noise, no assets) */
(function () {
  const MB = (globalThis.MB = globalThis.MB || {});

  class AudioSys {
    constructor() {
      this.ctx = null;
      this.master = null;
      this.noiseBuf = null;
      this.enabled = true;
      this.musicOn = true;
      this.musicTimer = null;
      this.musicStep = 0;
    }
    init() {
      if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.55;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noiseBuf = buf;
      } catch (e) { this.ctx = null; }
    }
    tone(freq, dur, opts) {
      if (!this.ctx || !this.enabled) return;
      const o = opts || {};
      const t0 = this.ctx.currentTime + (o.delay || 0);
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = o.type || 'square';
      osc.frequency.setValueAtTime(freq, t0);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + dur);
      const v = (o.vol === undefined ? 0.12 : o.vol);
      g.gain.setValueAtTime(v, t0);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
      osc.connect(g); g.connect(this.master);
      osc.start(t0); osc.stop(t0 + dur + 0.02);
    }
    noise(dur, opts) {
      if (!this.ctx || !this.enabled || !this.noiseBuf) return;
      const o = opts || {};
      const t0 = this.ctx.currentTime + (o.delay || 0);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.playbackRate.value = o.rate || 1;
      const g = this.ctx.createGain();
      const f = this.ctx.createBiquadFilter();
      f.type = o.ftype || 'lowpass';
      f.frequency.setValueAtTime(o.freq || 1200, t0);
      if (o.freqTo) f.frequency.exponentialRampToValueAtTime(o.freqTo, t0 + dur);
      const v = (o.vol === undefined ? 0.12 : o.vol);
      g.gain.setValueAtTime(v, t0);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0, Math.random() * 0.5); src.stop(t0 + dur + 0.02);
    }
    play(name) {
      if (!this.ctx || !this.enabled) return;
      switch (name) {
        case 'move': this.tone(660, 0.045, { vol: 0.07 }); break;
        case 'confirm': this.tone(520, 0.06, { vol: 0.09 }); this.tone(780, 0.09, { vol: 0.09, delay: 0.055 }); break;
        case 'back': this.tone(420, 0.07, { vol: 0.08, to: 260 }); break;
        case 'error': this.tone(150, 0.16, { vol: 0.12, type: 'square' }); this.tone(110, 0.16, { vol: 0.1, delay: 0.08 }); break;
        case 'hit': this.noise(0.05, { vol: 0.07, freq: 900, ftype: 'bandpass', rate: 1.4 }); break;
        case 'break': this.noise(0.12, { vol: 0.2, freq: 700, freqTo: 180 }); this.tone(180, 0.08, { vol: 0.07, to: 90 }); break;
        case 'place': this.tone(150, 0.08, { vol: 0.16, to: 90, type: 'triangle' }); this.noise(0.05, { vol: 0.08, freq: 500 }); break;
        case 'pickup': this.tone(700, 0.05, { vol: 0.08, to: 1100 }); break;
        case 'craft': this.tone(523, 0.06, { vol: 0.1 }); this.tone(659, 0.06, { vol: 0.1, delay: 0.06 }); this.tone(784, 0.1, { vol: 0.1, delay: 0.12 }); break;
        case 'smelt': this.noise(0.25, { vol: 0.07, freq: 300, ftype: 'bandpass' }); this.tone(392, 0.09, { vol: 0.08, delay: 0.08 }); this.tone(587, 0.12, { vol: 0.08, delay: 0.17 }); break;
        case 'eat': this.noise(0.07, { vol: 0.14, freq: 800, ftype: 'bandpass' }); this.noise(0.07, { vol: 0.12, freq: 650, ftype: 'bandpass', delay: 0.1 }); break;
        case 'hurt': this.tone(220, 0.14, { vol: 0.16, to: 90 }); this.noise(0.08, { vol: 0.1, freq: 400 }); break;
        case 'die': this.tone(392, 0.18, { vol: 0.14 }); this.tone(330, 0.18, { vol: 0.14, delay: 0.18 }); this.tone(262, 0.4, { vol: 0.14, delay: 0.36, to: 131 }); break;
        case 'jump': this.tone(300, 0.06, { vol: 0.05, to: 420, type: 'triangle' }); break;
        case 'splash': this.noise(0.22, { vol: 0.14, freq: 900, freqTo: 300 }); break;
        case 'burn': this.noise(0.12, { vol: 0.1, freq: 2400, ftype: 'highpass' }); break;
        case 'pigHurt': this.tone(420, 0.12, { vol: 0.13, to: 620 }); break;
        case 'zombieHurt': this.tone(160, 0.14, { vol: 0.13, to: 100 }); break;
        case 'slimeHurt': this.tone(260, 0.12, { vol: 0.12, to: 140 }); this.noise(0.06, { vol: 0.06, freq: 500 }); break;
        case 'zombieHit': this.tone(120, 0.18, { vol: 0.14, to: 70 }); break;
        case 'slimeHit': this.noise(0.1, { vol: 0.12, freq: 450, ftype: 'bandpass' }); break;
        case 'mobDie': this.tone(300, 0.1, { vol: 0.1, to: 120 }); this.noise(0.12, { vol: 0.08, freq: 500 }); break;
        case 'save': this.tone(660, 0.07, { vol: 0.08 }); this.tone(880, 0.1, { vol: 0.08, delay: 0.07 }); break;
        case 'boot': this.tone(523, 0.12, { vol: 0.11 }); this.tone(659, 0.12, { vol: 0.11, delay: 0.12 }); this.tone(784, 0.14, { vol: 0.11, delay: 0.24 }); this.tone(1047, 0.35, { vol: 0.12, delay: 0.38 }); break;
      }
    }
    // short original title jingle (pulse lead + bass) — starts on first user gesture
    playTitleJingle() {
      if (!this.ctx || !this.enabled || !this.musicOn) return;
      const lead = [659, 784, 880, 1047, 880, 784, 659, 587, 523, 587, 659, 784, 659, 0, 523, 0];
      const bass = [131, 0, 131, 0, 165, 0, 165, 0, 131, 0, 196, 0, 165, 0, 131, 0];
      const step = 0.155;
      for (let i = 0; i < lead.length; i++) {
        if (lead[i]) this.tone(lead[i], step * 0.85, { vol: 0.065, type: 'square', delay: i * step });
        if (bass[i]) this.tone(bass[i], step * 1.6, { vol: 0.075, type: 'triangle', delay: i * step });
      }
    }
  }
  MB.AudioSys = AudioSys;
})();
