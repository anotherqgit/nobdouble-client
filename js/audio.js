/**
 * 100% Procedural Web Audio API Sound Engine for Nobdouble
 * Generates spatialized weather ambience, flowing water rushes, footsteps,
 * block foley, thunder, fauna/explorer chimes, and Forge synthesis fanfare.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.initialized = false;

    this.masterGain = null;
    this.worldFilter = null;
    this.noiseBuffer = null;

    this.windGain = null;
    this.windFilter = null;
    this.rainGain = null;
    this.waterGain = null;
    this.underwaterGain = null;

    this.ambientTimer = 0;
    this.stepAccum = 0;
  }

  unlock() {
    if (this.initialized) {
      if (this.ctx?.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    try {
      this.ctx = new AudioCtx();
      this.worldFilter = this.ctx.createBiquadFilter();
      this.worldFilter.type = 'lowpass';
      this.worldFilter.frequency.value = 18000;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.65;

      this.worldFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      // Build 2-second white/pink noise buffer
      const sr = this.ctx.sampleRate;
      const len = sr * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, len, sr);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
      }

      this.setupAmbientLoops();
      this.initialized = true;
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    } catch {
      // AudioContext unavailable in headless/restricted environment
    }
  }

  setupAmbientLoops() {
    const makeLoop = (filterType, freq, q) => {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = this.ctx.createGain();
      gain.gain.value = 0.0001;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.worldFilter);
      src.start();
      return { filter, gain };
    };

    const wind = makeLoop('bandpass', 420, 1.4);
    this.windFilter = wind.filter;
    this.windGain = wind.gain;

    const rain = makeLoop('highpass', 1750, 0.7);
    this.rainGain = rain.gain;

    const water = makeLoop('bandpass', 680, 0.85);
    this.waterGain = water.gain;

    const uw = makeLoop('lowpass', 220, 1.2);
    this.underwaterGain = uw.gain;
  }

  setVolume(volume) {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume * 0.65, this.ctx.currentTime, 0.05);
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : (this.volume ?? 0.7) * 0.65, this.ctx.currentTime, 0.06);
    }
    return this.muted;
  }

  updateAmbience(dt, { weatherKey, headInWater, inWater, nearWaterStrength, altitude, sunHeight, fertility }) {
    if (!this.initialized || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;

    // Muffle world audio underwater
    this.worldFilter.frequency.setTargetAtTime(headInWater ? 460 : 18000, now, 0.12);
    this.underwaterGain.gain.setTargetAtTime(headInWater ? 0.22 : 0.0001, now, 0.15);

    // Wind level from weather + altitude
    const altBoost = Math.max(0, (altitude - 14) * 0.008);
    let targetWind = 0.03 + altBoost;
    let windFreq = 400;
    let targetRain = 0.0001;

    if (weatherKey === 'overcast') {
      targetWind = 0.06 + altBoost;
      windFreq = 460;
    } else if (weatherKey === 'rain') {
      targetWind = 0.08 + altBoost;
      windFreq = 520;
      targetRain = 0.14;
    } else if (weatherKey === 'storm') {
      targetWind = 0.18 + altBoost;
      windFreq = 680;
      targetRain = 0.26;
    } else if (weatherKey === 'blizzard') {
      targetWind = 0.24 + altBoost;
      windFreq = 820;
    } else if (weatherKey === 'sandstorm') {
      targetWind = 0.22 + altBoost;
      windFreq = 960;
    } else if (weatherKey === 'snow') {
      targetWind = 0.045 + altBoost;
      windFreq = 350;
    }

    if (headInWater) {
      targetWind *= 0.2;
      targetRain *= 0.25;
    }

    this.windGain.gain.setTargetAtTime(targetWind, now, 0.35);
    this.windFilter.frequency.setTargetAtTime(windFreq, now, 0.35);
    this.rainGain.gain.setTargetAtTime(targetRain, now, 0.35);

    const waterVol = headInWater ? 0.08 : Math.min(0.22, (inWater ? 0.14 : 0) + nearWaterStrength * 0.18);
    this.waterGain.gain.setTargetAtTime(Math.max(0.0001, waterVol), now, 0.25);

    // Occasional biome wildlife calls (birds by day in fruitful lands, nocturnal shimmer at night)
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0 && !headInWater) {
      this.ambientTimer = 4.5 + Math.random() * 7.5;
      if (sunHeight > 0.1 && fertility > -0.15 && weatherKey !== 'storm' && weatherKey !== 'blizzard') {
        this.playBirdChirp();
      } else if (sunHeight < -0.2) {
        this.playNightCricket();
      }
    }
  }

  playTone(freq, duration, type = 'sine', volume = 0.12, endFreq = null, delay = 0) {
    if (!this.initialized || this.muted || !this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    }
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.worldFilter);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playNoiseBurst(duration, filterFreq, filterType = 'bandpass', volume = 0.12, delay = 0) {
    if (!this.initialized || this.muted || !this.ctx || !this.noiseBuffer) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.worldFilter);
    src.start(t, Math.random() * 0.8);
    src.stop(t + duration + 0.02);
  }

  playFootstep(surfaceKey = 'grass') {
    if (!this.initialized || this.muted) return;
    const pitchJitter = 0.9 + Math.random() * 0.22;
    if (surfaceKey === 'water') {
      this.playNoiseBurst(0.14, 900 * pitchJitter, 'bandpass', 0.09);
    } else if (surfaceKey === 'sand' || surfaceKey === 'barren_dirt') {
      this.playNoiseBurst(0.08, 2200 * pitchJitter, 'highpass', 0.055);
    } else if (surfaceKey === 'cobblestone' || surfaceKey === 'arid_stone' || surfaceKey.includes('ore')) {
      this.playTone(170 * pitchJitter, 0.06, 'triangle', 0.06, 95);
      this.playNoiseBurst(0.05, 1300 * pitchJitter, 'bandpass', 0.05);
    } else {
      this.playNoiseBurst(0.075, 1150 * pitchJitter, 'bandpass', 0.05);
    }
  }

  playJump(inWater = false) {
    if (inWater) {
      this.playNoiseBurst(0.18, 700, 'bandpass', 0.12);
    } else {
      this.playTone(190, 0.11, 'sine', 0.08, 340);
    }
  }

  playSplash() {
    this.playNoiseBurst(0.32, 850, 'bandpass', 0.18);
    this.playTone(260, 0.16, 'sine', 0.06, 110);
  }

  playBlockBreak(blockDef) {
    const tag = blockDef?.synthesis_tag || 'mineral';
    const jit = 0.92 + Math.random() * 0.16;
    if (blockDef?.fluid) {
      this.playSplash();
    } else if (tag === 'crystal') {
      this.playTone(980 * jit, 0.14, 'sine', 0.11, 520);
      this.playNoiseBurst(0.08, 2600, 'highpass', 0.06);
    } else if (tag === 'metal') {
      this.playTone(540 * jit, 0.18, 'triangle', 0.11, 310);
      this.playNoiseBurst(0.09, 1400, 'bandpass', 0.08);
    } else if (tag === 'botanical') {
      this.playNoiseBurst(0.11, 1800 * jit, 'bandpass', 0.09);
    } else {
      this.playTone(165 * jit, 0.1, 'square', 0.07, 75);
      this.playNoiseBurst(0.12, 950 * jit, 'bandpass', 0.11);
    }
  }

  playBlockPlace(blockDef) {
    const tag = blockDef?.synthesis_tag || 'mineral';
    const jit = 0.95 + Math.random() * 0.12;
    if (blockDef?.fluid) {
      this.playSplash();
    } else if (tag === 'crystal' || tag === 'cosmic') {
      this.playTone(660 * jit, 0.13, 'sine', 0.1, 880);
    } else if (tag === 'metal') {
      this.playTone(390 * jit, 0.12, 'triangle', 0.1, 280);
    } else {
      this.playTone(220 * jit, 0.08, 'triangle', 0.09, 140);
      this.playNoiseBurst(0.06, 800, 'lowpass', 0.07);
    }
  }

  playThunder(distance = 50) {
    const delay = Math.min(1.6, distance / 120);
    const vol = Math.max(0.12, 0.42 - distance * 0.002);
    this.playNoiseBurst(0.28, 1200, 'lowpass', vol * 0.85, delay);
    this.playNoiseBurst(2.2, 160, 'lowpass', vol, delay + 0.12);
    this.playTone(62, 1.8, 'sawtooth', vol * 0.45, 28, delay + 0.08);
  }

  playCausalPulse() {
    this.playTone(280, 0.25, 'sine', 0.1, 560);
    this.playTone(420, 0.28, 'triangle', 0.07, 840, 0.04);
  }

  playReaction() {
    this.playTone(523.25, 0.16, 'sine', 0.11, 783.99);
    this.playNoiseBurst(0.18, 2200, 'bandpass', 0.06, 0.03);
  }

  playForgeHammer() {
    // Anvil strike + metallic ring
    this.playTone(880, 0.35, 'triangle', 0.14, 660);
    this.playTone(1320, 0.28, 'sine', 0.09, 990, 0.01);
    this.playNoiseBurst(0.08, 3200, 'highpass', 0.11);
  }

  playUncreatedFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, 0.32, 'triangle', 0.12, n * 1.01, idx * 0.08);
    });
  }

  playExplorerChime() {
    this.playTone(440, 0.11, 'sine', 0.08, 554.37);
    this.playTone(587.33, 0.14, 'sine', 0.08, 659.25, 0.09);
  }

  playBirdChirp() {
    const f = 1800 + Math.random() * 900;
    this.playTone(f, 0.07, 'sine', 0.03, f * 1.35);
    this.playTone(f * 1.15, 0.08, 'sine', 0.028, f * 0.9, 0.1);
  }

  playNightCricket() {
    const f = 3200 + Math.random() * 400;
    this.playTone(f, 0.04, 'sine', 0.015);
    this.playTone(f, 0.04, 'sine', 0.015, null, 0.07);
    this.playTone(f, 0.04, 'sine', 0.015, null, 0.14);
  }
}
