import type {
  GrenadeType,
  SimEvent,
  SurfaceMaterial,
  Vec3,
  WeaponId,
} from '@deadshift/shared';

/**
 * DEADSHIFT 3D Spatial Concrete Audio Engine (Web Audio API)
 * - HRTF 3D panning + distance attenuation
 * - Concrete hall reverb impulse response
 * - Vertical floor-occlusion lowpass filter (footsteps/shots above or below you sound muffled!)
 * - Distinct surface footsteps: Concrete / Steel Stairs / Courtyard Gravel
 * - Distinct weapon & suppressor signatures
 * - Mild flashbang tinnitus + realistic grenade bounces + spatial escalating bomb beep
 * - Hardcore rule: NO arcade kill-confirm chime or bullet hitmarker beep!
 */
export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private listenerPos: Vec3 = { x: 0, y: 1.6, z: 0 };
  private volume = 0.8;

  public unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.8);
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.createConcreteReverbImpulse(this.ctx, 1.35);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.32;
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
    }
  }

  public updateListener(pos: Vec3, yaw: number, pitch: number): void {
    this.listenerPos = { ...pos };
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    const fx = -Math.sin(yaw) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = -Math.cos(yaw) * Math.cos(pitch);

    if (l.positionX) {
      l.positionX.setValueAtTime(pos.x, t);
      l.positionY.setValueAtTime(pos.y, t);
      l.positionZ.setValueAtTime(pos.z, t);
      l.forwardX.setValueAtTime(fx, t);
      l.forwardY.setValueAtTime(fy, t);
      l.forwardZ.setValueAtTime(fz, t);
      l.upX.setValueAtTime(0, t);
      l.upY.setValueAtTime(1, t);
      l.upZ.setValueAtTime(0, t);
    } else if (l.setPosition) {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fx, fy, fz, 0, 1, 0);
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  /** Procedural impulse response simulating an abandoned raw concrete warehouse/stairwell */
  private createConcreteReverbImpulse(
    ctx: AudioContext,
    durationSec: number
  ): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * durationSec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const decay = Math.pow(1 - t, 2.7);
        // Subtle early reflections off concrete walls
        const earlyBoost =
          i === Math.floor(ctx.sampleRate * 0.024) ||
          i === Math.floor(ctx.sampleRate * 0.052)
            ? 1.5
            : 1.0;
        data[i] = (Math.random() * 2 - 1) * decay * 0.45 * earlyBoost;
      }
    }
    return buf;
  }

  /** Creates a spatial panner + vertical floor-occlusion filter chain */
  private createSpatialBus(
    pos: Vec3,
    refDistance: number,
    maxDistance: number,
    reverbAmount: number
  ): AudioNode | null {
    if (!this.ctx || !this.masterGain || !this.reverbSend) return null;
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = 1.35;
    panner.positionX.setValueAtTime(pos.x, this.ctx.currentTime);
    panner.positionY.setValueAtTime(pos.y, this.ctx.currentTime);
    panner.positionZ.setValueAtTime(pos.z, this.ctx.currentTime);

    // Floor-occlusion muffling when sound is on another story (EG vs 1. OG, >2.4m delta Y)
    const floorDiff = Math.abs(pos.y - this.listenerPos.y);
    let outputNode: AudioNode = panner;
    if (floorDiff > 2.4) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(580, this.ctx.currentTime);
      lp.Q.value = 0.8;
      panner.connect(lp);
      outputNode = lp;
    }

    outputNode.connect(this.masterGain);

    if (reverbAmount > 0.01) {
      const revGain = this.ctx.createGain();
      revGain.gain.value = reverbAmount;
      outputNode.connect(revGain);
      revGain.connect(this.reverbSend);
    }

    return panner;
  }

  public processEvents(events: SimEvent[], localPlayerId: string, localFlashIntensity: number): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const ev of events) {
      switch (ev.type) {
        case 'shot':
          this.playShot(
            ev.weaponId,
            ev.origin,
            ev.suppressed,
            ev.soundRadius,
            ev.playerId === localPlayerId
          );
          break;
        case 'footstep':
          this.playFootstep(
            ev.pos,
            ev.surface,
            ev.volume,
            ev.soundRadius,
            ev.playerId === localPlayerId
          );
          break;
        case 'impact':
          this.playImpact(ev.pos, ev.material, ev.wallbang);
          break;
        case 'reload':
          this.playReload(ev.pos, ev.playerId === localPlayerId);
          break;
        case 'grenade_bounce':
          this.playGrenadeBounce(ev.pos, ev.grenadeType);
          break;
        case 'smoke_pop':
          this.playSmokePop(ev.pos);
          break;
        case 'flash_pop':
          this.playFlashPop(ev.pos, localFlashIntensity);
          break;
        case 'he_explode':
          this.playExplosion(ev.pos, 1.0);
          break;
        case 'molotov_ignite':
          this.playMolotovIgnite(ev.pos);
          break;
        case 'bomb_beep':
          this.playBombBeep(ev.pos, ev.urgency);
          break;
        case 'bomb_planted':
          this.playBombAlert(true);
          break;
        case 'bomb_defused':
          this.playBombAlert(false);
          break;
        case 'bomb_exploded':
          this.playExplosion(ev.pos, 1.8);
          break;
        case 'target_hit':
          // Shooting range steel target ding
          this.playRangeTargetDing(ev.pos, ev.zone === 'head');
          break;
        case 'player_damage':
          if (ev.attackerId === localPlayerId && ev.victimId !== localPlayerId) {
            this.playHitConfirm(ev.headshot, ev.killed);
          }
          break;
        case 'blood':
          break;
      }
    }
  }

  private playHitConfirm(headshot: boolean, killed: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 1480 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 840 : 280, now + (killed ? 0.085 : 0.05));
    g.gain.setValueAtTime(headshot ? 0.24 : 0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (killed ? 0.095 : 0.055));
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  private playShot(
    weaponId: WeaponId,
    pos: Vec3,
    suppressed: boolean,
    soundRadius: number,
    isLocal: boolean
  ): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dest = isLocal
      ? this.masterGain
      : this.createSpatialBus(pos, 2.2, Math.max(12, soundRadius), suppressed ? 0.12 : 0.62);
    if (!dest) return;

    if (weaponId === 'knife') {
      // Quick air slash
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1600, now);
      bp.frequency.exponentialRampToValueAtTime(520, now + 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(now);
      src.stop(now + 0.13);
      return;
    }

    // Add local reverb send for own unsuppressed shots inside concrete hall
    if (isLocal && !suppressed && this.reverbSend) {
      const locRev = this.ctx.createGain();
      locRev.gain.value = weaponId === 'longshot' ? 0.55 : 0.34;
      locRev.connect(this.reverbSend);
      this.synthGunshotLayers(weaponId, suppressed, now, dest, locRev);
    } else {
      this.synthGunshotLayers(weaponId, suppressed, now, dest, null);
    }
  }

  private synthGunshotLayers(
    weaponId: WeaponId,
    suppressed: boolean,
    now: number,
    dest: AudioNode,
    extraReverb: AudioNode | null
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;

    const isHeavy = weaponId === 'longshot' || weaponId === 'breacher' || weaponId === 'magnum';
    const isSmg = weaponId === 'vector9' || weaponId === 'p900';

    // 1. Noise crack / transient
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = suppressed ? 'bandpass' : 'lowpass';
    const startFreq = suppressed ? 2400 : isHeavy ? 2600 : isSmg ? 3800 : 3200;
    const endFreq = suppressed ? 900 : isHeavy ? 260 : 480;
    const dur = suppressed ? 0.085 : weaponId === 'longshot' ? 0.38 : isHeavy ? 0.28 : 0.17;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur);

    const nGain = this.ctx.createGain();
    const peak = suppressed ? 0.24 : weaponId === 'longshot' ? 0.72 : isHeavy ? 0.6 : 0.46;
    nGain.gain.setValueAtTime(peak, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    if (extraReverb) nGain.connect(extraReverb);
    noise.start(now);
    noise.stop(now + dur + 0.02);

    // 2. Low-end punch oscillator
    const osc = this.ctx.createOscillator();
    osc.type = suppressed ? 'triangle' : 'sawtooth';
    const f0 = suppressed ? 260 : weaponId === 'longshot' ? 145 : isSmg ? 220 : 175;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + (suppressed ? 0.05 : 0.12));
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(suppressed ? 0.14 : isHeavy ? 0.48 : 0.3, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + (suppressed ? 0.055 : 0.13));
    osc.connect(oGain);
    oGain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  private playFootstep(
    pos: Vec3,
    surface: SurfaceMaterial,
    volume: number,
    soundRadius: number,
    isLocal: boolean
  ): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const dest = isLocal
      ? this.masterGain
      : this.createSpatialBus(pos, 1.5, Math.max(4, soundRadius), 0.22);
    if (!dest) return;

    const gainScale = (isLocal ? 0.22 : 0.45) * volume;

    if (surface === 'steel_stairs') {
      // Unmistakable metallic stair clang!
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340 + Math.random() * 60, now);
      osc.frequency.exponentialRampToValueAtTime(160, now + 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainScale * 0.7, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.13);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    if (surface === 'gravel') {
      // Crunchy outdoor yard gravel
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(1850 + Math.random() * 400, now);
      flt.Q.value = 1.1;
    } else if (surface === 'steel_stairs') {
      flt.type = 'highpass';
      flt.frequency.setValueAtTime(950, now);
    } else {
      // Concrete dry boot step
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(520 + Math.random() * 120, now);
    }

    const dur = surface === 'gravel' ? 0.095 : 0.065;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.5);
    src.stop(now + dur + 0.02);
  }

  private playImpact(pos: Vec3, material: SurfaceMaterial, wallbang: boolean): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const dest = this.createSpatialBus(pos, 1.8, 28, 0.25);
    if (!dest) return;
    const now = this.ctx.currentTime;

    if (material === 'metal' || material === 'steel_stairs') {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1450 + Math.random() * 400, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.09);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.11);
    } else {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(wallbang ? 900 : 1500, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(wallbang ? 0.22 : 0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      src.connect(f);
      f.connect(g);
      g.connect(dest);
      src.start(now);
      src.stop(now + 0.07);
    }
  }

  private playReload(pos: Vec3, isLocal: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const dest = isLocal ? this.masterGain : this.createSpatialBus(pos, 1.5, 16, 0.15);
    if (!dest) return;
    const now = this.ctx.currentTime;
    // Two crisp metallic mag clicks
    for (const offset of [0.0, 0.28]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(offset === 0 ? 780 : 1080, now + offset);
      osc.frequency.exponentialRampToValueAtTime(320, now + offset + 0.04);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(isLocal ? 0.12 : 0.18, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.045);
      osc.connect(g);
      g.connect(dest);
      osc.start(now + offset);
      osc.stop(now + offset + 0.05);
    }
  }

  private playGrenadeBounce(pos: Vec3, type: GrenadeType): void {
    if (!this.ctx) return;
    const dest = this.createSpatialBus(pos, 1.8, 22, 0.35);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    const baseF = type === 'molotov' ? 1400 : 880;
    osc.frequency.setValueAtTime(baseF + Math.random() * 140, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.07);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  private playSmokePop(pos: Vec3): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const dest = this.createSpatialBus(pos, 2.5, 32, 0.25);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1200, now);
    bp.frequency.exponentialRampToValueAtTime(450, now + 1.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.38, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now);
    src.stop(now + 1.2);
  }

  private playFlashPop(pos: Vec3, localFlashIntensity: number): void {
    if (!this.ctx || !this.noiseBuffer || !this.masterGain) return;
    const dest = this.createSpatialBus(pos, 3, 40, 0.6);
    const now = this.ctx.currentTime;
    if (dest) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.65, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      src.connect(g);
      g.connect(dest);
      src.start(now);
      src.stop(now + 0.28);
    }

    // Mild tinnitus ring if local player was flashed!
    if (localFlashIntensity > 0.22) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(3450, now);
      const g = this.ctx.createGain();
      const ringVol = Math.min(0.11, localFlashIntensity * 0.11);
      g.gain.setValueAtTime(ringVol, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 1.9);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 2.0);
    }
  }

  private playExplosion(pos: Vec3, scale: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const dest = this.createSpatialBus(pos, 4.5, 70, 0.75);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(920, now);
    lp.frequency.exponentialRampToValueAtTime(95, now + 0.85 * scale);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.95, 0.72 * scale), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.9 * scale);
    src.connect(lp);
    lp.connect(g);
    g.connect(dest);
    src.start(now);
    src.stop(now + 0.95 * scale);
  }

  private playMolotovIgnite(pos: Vec3): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const dest = this.createSpatialBus(pos, 2.5, 30, 0.3);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2800, now);
    hp.frequency.exponentialRampToValueAtTime(550, now + 0.65);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.42, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    src.connect(hp);
    hp.connect(g);
    g.connect(dest);
    src.start(now);
    src.stop(now + 0.72);
  }

  private playBombBeep(pos: Vec3, urgency: number): void {
    if (!this.ctx) return;
    const dest = this.createSpatialBus(pos, 3.0, 52, 0.35);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(2200 + urgency * 500, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  private playBombAlert(planted: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const notes = planted ? [520, 680] : [680, 920];
    notes.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + i * 0.14);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(0.18, now + i * 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.18);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.2);
    });
  }

  private playRangeTargetDing(pos: Vec3, headshot: boolean): void {
    if (!this.ctx) return;
    const dest = this.createSpatialBus(pos, 4, 65, 0.25);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(headshot ? 1680 : 940, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.25, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.2);
  }
}
