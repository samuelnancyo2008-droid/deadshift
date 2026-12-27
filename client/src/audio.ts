import type {
  GrenadeType,
  HitZone,
  MapArchStyle,
  SimEvent,
  SurfaceMaterial,
  Vec3,
  WeaponId,
} from '@deadshift/shared';

/**
 * DEADSHIFT v9 — Studio-Grade 3D Tactical Spatial Audio Engine (Web Audio API)
 * - Master film bus: SPL WaveShaper -> DynamicsCompressor -> Dynamic Wound/Concussion Lowpass -> Output
 * - Dual Indoor (tight 0.42s concrete slapback) vs Outdoor Biome Convolution Reverb with live crossfade!
 * - 5-layer realistic firearm synthesis + physical ground-bounce brass shell clinks
 * - Tactical vs Empty Reload foley, Kevlar Plate Thud vs Helmet Crack vs Wet Flesh impacts
 * - Surface-aware footsteps (concrete/gravel/metal/wood/water/glass) + sprint gear rustle + vault clamber
 * - Low-HP pounding heartbeat + muffled hearing, explosion/flash tinnitus & military radio PTT squelch!
 */
export class SpatialAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private shaper: WaveShaperNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private indoorReverbNode: ConvolverNode | null = null;
  private indoorReverbSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private listenerPos: Vec3 = { x: 0, y: 1.6, z: 0 };
  private volume = 0.85;
  private currentBiome: MapArchStyle = 'industrial_ruhr';
  private isIndoors = false;
  private concussionLevel = 0;
  private heartbeatTimer = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();

      // Cinema Master Bus: Soft SPL Saturation -> Bus Compressor -> Dynamic Wound/Concussion Lowpass -> Master Gain
      this.shaper = this.ctx.createWaveShaper();
      this.shaper.curve = this.makeSoftClipCurve(1.65);
      this.shaper.oversample = '2x';

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-12, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(14, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(4.2, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.002, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.14, this.ctx.currentTime);

      this.masterFilter = this.ctx.createBiquadFilter();
      this.masterFilter.type = 'lowpass';
      this.masterFilter.frequency.setValueAtTime(22000, this.ctx.currentTime);
      this.masterFilter.Q.value = 0.7;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.shaper.connect(this.compressor);
      this.compressor.connect(this.masterFilter);
      this.masterFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.2);

      // Outdoor Biome Stereo Convolution Reverb
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.createBiomeReverbImpulse(this.ctx, this.currentBiome);
      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.36;
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(this.compressor);

      // Tight Indoor Concrete Slapback Reverb (crossfaded live when entering underpasses/interiors!)
      this.indoorReverbNode = this.ctx.createConvolver();
      this.indoorReverbNode.buffer = this.createIndoorImpulse(this.ctx);
      this.indoorReverbSend = this.ctx.createGain();
      this.indoorReverbSend.gain.value = 0.04;
      this.indoorReverbSend.connect(this.indoorReverbNode);
      this.indoorReverbNode.connect(this.compressor);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setListenerEnvironment(isIndoors: boolean): void {
    if (this.isIndoors === isIndoors) return;
    this.isIndoors = isIndoors;
    if (!this.ctx || !this.reverbSend || !this.indoorReverbSend) return;
    const now = this.ctx.currentTime;
    this.reverbSend.gain.setTargetAtTime(isIndoors ? 0.14 : 0.36, now, 0.09);
    this.indoorReverbSend.gain.setTargetAtTime(isIndoors ? 0.44 : 0.04, now, 0.09);
  }

  /** Drives dynamic low-HP muffled hearing, pounding heartbeat & fading explosion concussion! */
  public updateVitalAudio(hp: number, alive: boolean, dt: number): void {
    this.concussionLevel = Math.max(0, this.concussionLevel - dt * 0.38);
    if (!this.ctx || !this.masterFilter || this.ctx.state !== 'running') return;

    const lowHpFactor = alive && hp < 45 ? Math.max(0, Math.min(1, (45 - hp) / 38)) : 0;
    const muffle = Math.max(lowHpFactor * 0.72, this.concussionLevel * 0.92);
    const targetFreq = muffle > 0.04 ? 22000 * Math.pow(0.045, muffle) : 22000;
    this.masterFilter.frequency.setTargetAtTime(
      Math.max(580, targetFreq),
      this.ctx.currentTime,
      0.08
    );

    if (lowHpFactor > 0.08) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        this.playHeartbeatThump(lowHpFactor);
        // Accelerates from 0.95s down to 0.56s as HP drops critical!
        this.heartbeatTimer = 0.96 - lowHpFactor * 0.4;
      }
    } else {
      this.heartbeatTimer = 0.15;
    }
  }

  /** Authentic military radio PTT squelch chirp when tactical comms arrive */
  public playRadioSquelch(): void {
    const busIn = this.getBusInput();
    if (!this.ctx || !this.noiseBuffer || !busIn || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.075, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    src.connect(bp);
    bp.connect(g);
    g.connect(busIn);
    src.start(now, Math.random() * 0.5);
    src.stop(now + 0.075);

    const beep = this.ctx.createOscillator();
    beep.type = 'sine';
    beep.frequency.setValueAtTime(1280, now);
    const bg = this.ctx.createGain();
    bg.gain.setValueAtTime(0.042, now);
    bg.gain.exponentialRampToValueAtTime(0.0005, now + 0.045);
    beep.connect(bg);
    bg.connect(busIn);
    beep.start(now);
    beep.stop(now + 0.05);
  }

  /** Triggered when a real physical 3D brass shell casing bounces off floor/stairs! */
  public playShellBounce(pos: Vec3): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const dest = this.createSpatialBus(pos, 1.0, 9.0, 0.12);
    if (!dest) return;
    this.playBrassClink(this.ctx.currentTime, 0.058, dest);
  }

  private playHeartbeatThump(intensity: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const beat = (offset: number, peakF: number, gain: number) => {
      const osc = this.ctx!.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(peakF, now + offset);
      osc.frequency.exponentialRampToValueAtTime(28, now + offset + 0.14);
      const g = this.ctx!.createGain();
      g.gain.setValueAtTime(gain, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.16);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now + offset);
      osc.stop(now + offset + 0.17);
    };
    const v = 0.24 * intensity;
    beat(0, 62, v);
    beat(0.18, 52, v * 0.72);
  }

  private triggerConcussionTinnitus(strength: number): void {
    if (!this.ctx || !this.masterGain || strength < 0.15) return;
    this.concussionLevel = Math.max(this.concussionLevel, Math.min(1, strength));
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(3820, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.085, strength * 0.085), now);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 1.6 + strength * 1.4);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.7 + strength * 1.4);
  }

  private createIndoorImpulse(ctx: AudioContext): AudioBuffer {
    const dur = 0.42;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    const er1 = Math.floor(ctx.sampleRate * 0.011);
    const er2 = Math.floor(ctx.sampleRate * 0.024);
    const er3 = Math.floor(ctx.sampleRate * 0.041);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const decay = Math.pow(1 - t, 3.1);
        let boost = 1.0;
        if (Math.abs(i - er1) < 12 || Math.abs(i - er2) < 14 || Math.abs(i - er3) < 16) {
          boost = 2.1;
        }
        data[i] = (Math.random() * 2 - 1) * decay * 0.48 * boost;
      }
    }
    return buf;
  }

  public setBiomeReverb(archStyle: MapArchStyle): void {
    this.currentBiome = archStyle;
    if (this.ctx && this.reverbNode) {
      this.reverbNode.buffer = this.createBiomeReverbImpulse(this.ctx, archStyle);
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

  private getBusInput(): AudioNode | null {
    return this.shaper ?? this.masterGain;
  }

  private makeSoftClipCurve(amount: number): Float32Array<ArrayBuffer> {
    const samples = 512;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
    }
    return curve;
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

  /** Biome-tailored Stereo Convolution Reverb (Skyscraper Canyon / Alpine Valley / Stone Plaza / Concrete Hall) */
  private createBiomeReverbImpulse(ctx: AudioContext, arch: MapArchStyle): AudioBuffer {
    const dur =
      arch === 'arctic_tech'
        ? 2.15
        : arch === 'cyber_tokyo'
          ? 1.65
          : arch === 'industrial_ruhr'
            ? 1.5
            : 1.25;
    const decayExp = arch === 'arctic_tech' ? 2.1 : arch === 'cyber_tokyo' ? 2.4 : 2.9;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);

    const slap1 = Math.floor(ctx.sampleRate * (arch === 'cyber_tokyo' ? 0.048 : 0.026));
    const slap2 = Math.floor(ctx.sampleRate * (arch === 'arctic_tech' ? 0.14 : 0.068));
    const slap3 = Math.floor(ctx.sampleRate * (arch === 'arctic_tech' ? 0.28 : 0.115));

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let lpState = 0;
      const lpAlpha = arch === 'arctic_tech' ? 0.18 : arch === 'cyber_tokyo' ? 0.42 : 0.32;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const decay = Math.pow(1 - t, decayExp);
        const white = Math.random() * 2 - 1;
        lpState += (white - lpState) * lpAlpha;
        let boost = 1.0;
        if (Math.abs(i - slap1) < 18) boost = 1.85;
        else if (Math.abs(i - slap2) < 22) boost = 1.6;
        else if (Math.abs(i - slap3) < 28) boost = 1.45;
        data[i] = lpState * decay * 0.54 * boost;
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
    const busIn = this.getBusInput();
    if (!this.ctx || !busIn || !this.reverbSend) return null;
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDistance;
    panner.maxDistance = maxDistance;
    panner.rolloffFactor = 1.28;
    panner.positionX.setValueAtTime(pos.x, this.ctx.currentTime);
    panner.positionY.setValueAtTime(pos.y, this.ctx.currentTime);
    panner.positionZ.setValueAtTime(pos.z, this.ctx.currentTime);

    const floorDiff = Math.abs(pos.y - this.listenerPos.y);
    let outputNode: AudioNode = panner;
    if (floorDiff > 2.4) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(620, this.ctx.currentTime);
      lp.Q.value = 0.8;
      panner.connect(lp);
      outputNode = lp;
    }

    outputNode.connect(busIn);

    if (reverbAmount > 0.01) {
      const revGain = this.ctx.createGain();
      revGain.gain.value = reverbAmount;
      outputNode.connect(revGain);
      revGain.connect(this.reverbSend);
      if (this.indoorReverbSend) {
        revGain.connect(this.indoorReverbSend);
      }
    }

    return panner;
  }

  public processEvents(
    events: SimEvent[],
    localPlayerId: string,
    localFlashIntensity: number,
    onNearMissWhiz?: (intensity: number) => void
  ): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    for (const ev of events) {
      switch (ev.type) {
        case 'shot': {
          const isLocal = ev.playerId === localPlayerId;
          this.playShot(
            ev.weaponId,
            ev.origin,
            ev.suppressed,
            ev.soundRadius,
            isLocal
          );
          if (!isLocal && ev.weaponId !== 'knife') {
            const whizStrength = this.checkBulletWhiz(ev.origin, ev.endPoint);
            if (whizStrength > 0 && onNearMissWhiz) {
              onNearMissWhiz(whizStrength);
            }
          }
          break;
        }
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
          this.playReload(ev.pos, ev.weaponId, ev.playerId === localPlayerId, ev.isEmpty);
          break;
        case 'vault':
          this.playVaultClamber(ev.pos, ev.playerId === localPlayerId);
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
          this.playRangeTargetDing(ev.pos, ev.zone === 'head');
          break;
        case 'player_damage':
          if (ev.attackerId === localPlayerId && ev.victimId !== localPlayerId) {
            this.playHitConfirm(ev.headshot, ev.killed);
          }
          break;
        case 'blood':
          this.playBloodFleshImpact(
            ev.pos,
            ev.headshot,
            ev.victimId === localPlayerId,
            ev.zone,
            ev.armored
          );
          break;
      }
    }
  }

  /** Supersonic Bullet Near-Miss WHIZ / SNAP when an enemy round cracks within 3.4m of your head! */
  private checkBulletWhiz(origin: Vec3, endPoint: Vec3): number {
    if (!this.ctx || !this.noiseBuffer) return 0;
    const vx = endPoint.x - origin.x;
    const vy = endPoint.y - origin.y;
    const vz = endPoint.z - origin.z;
    const segLenSq = vx * vx + vy * vy + vz * vz;
    if (segLenSq < 1.0) return 0;

    const wx = this.listenerPos.x - origin.x;
    const wy = this.listenerPos.y - origin.y;
    const wz = this.listenerPos.z - origin.z;
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy + wz * vz) / segLenSq));
    if (t < 0.08) return 0; // shooter right next to listener

    const cx = origin.x + vx * t;
    const cy = origin.y + vy * t;
    const cz = origin.z + vz * t;
    const dist = Math.hypot(cx - this.listenerPos.x, cy - this.listenerPos.y, cz - this.listenerPos.z);
    if (dist > 3.4 || dist < 0.25) return 0;

    const strength = Math.max(0.2, 1 - dist / 3.4);
    const dest = this.createSpatialBus({ x: cx, y: cy, z: cz }, 1.2, 10, 0.22);
    if (!dest) return strength;

    const now = this.ctx.currentTime;
    // Supersonic N-wave crack + Doppler air tear!
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.4;
    bp.frequency.setValueAtTime(4200, now);
    bp.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.42 * strength, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.17);
    return strength;
  }

  /** Visceral ballistic impact: Helmet metallic crack vs Armored Kevlar plate thud vs Wet Flesh hit! */
  private playBloodFleshImpact(
    pos: Vec3,
    headshot: boolean,
    isLocalVictim: boolean,
    zone: HitZone = 'body',
    armored = false
  ): void {
    const busIn = this.getBusInput();
    if (!this.ctx || !this.noiseBuffer || !busIn) return;
    const dest = isLocalVictim ? busIn : this.createSpatialBus(pos, 2.2, 26, 0.14);
    if (!dest) return;
    const now = this.ctx.currentTime;

    // 1. Low meaty thud or heavy ceramic plate punch
    const osc = this.ctx.createOscillator();
    osc.type = armored && !headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 240 : armored ? 175 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(armored ? 58 : 40, now + 0.075);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(isLocalVictim ? 0.38 : 0.25, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.088);
    osc.connect(og);
    og.connect(dest);
    osc.start(now);
    osc.stop(now + 0.095);

    // 2. Helmet metallic ricochet ping on headshot!
    if (headshot) {
      const hOsc = this.ctx.createOscillator();
      hOsc.type = 'sine';
      hOsc.frequency.setValueAtTime(2850, now);
      hOsc.frequency.exponentialRampToValueAtTime(1120, now + 0.09);
      const hg = this.ctx.createGain();
      hg.gain.setValueAtTime(0.24, now);
      hg.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      hOsc.connect(hg);
      hg.connect(dest);
      hOsc.start(now);
      hOsc.stop(now + 0.1);
    }

    // 3. Wet ballistic crunch / muffled Kevlar weave slap
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(
      headshot ? 3100 : armored && zone === 'body' ? 780 : 1320,
      now
    );
    bp.Q.value = headshot ? 1.8 : armored ? 0.9 : 1.15;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(headshot ? 0.38 : armored ? 0.28 : 0.22, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.09 : 0.065));
    nSrc.connect(bp);
    bp.connect(ng);
    ng.connect(dest);
    nSrc.start(now, Math.random() * 0.5);
    nSrc.stop(now + 0.1);
  }

  private playHitConfirm(headshot: boolean, killed: boolean): void {
    const busIn = this.getBusInput();
    if (!this.ctx || !busIn) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = headshot ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(headshot ? 1620 : 640, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 880 : 280, now + (killed ? 0.09 : 0.05));
    g.gain.setValueAtTime(headshot ? 0.24 : 0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (killed ? 0.1 : 0.055));
    osc.connect(g);
    g.connect(busIn);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  private playShot(
    weaponId: WeaponId,
    pos: Vec3,
    suppressed: boolean,
    soundRadius: number,
    isLocal: boolean
  ): void {
    const busIn = this.getBusInput();
    if (!this.ctx || !this.noiseBuffer || !busIn) return;
    const now = this.ctx.currentTime;
    const dest = isLocal
      ? busIn
      : this.createSpatialBus(pos, 2.8, Math.max(16, soundRadius), suppressed ? 0.14 : 0.68);
    if (!dest) return;

    if (weaponId === 'knife') {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1900, now);
      bp.frequency.exponentialRampToValueAtTime(480, now + 0.12);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.32, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(now);
      src.stop(now + 0.14);
      return;
    }

    let localReverb: GainNode | null = null;
    if (isLocal && this.reverbSend) {
      localReverb = this.ctx.createGain();
      localReverb.gain.value = suppressed
        ? 0.12
        : weaponId === 'longshot'
          ? 0.72
          : weaponId === 'breacher' || weaponId === 'magnum'
            ? 0.56
            : 0.44;
      localReverb.connect(this.reverbSend);
      if (this.indoorReverbSend) {
        localReverb.connect(this.indoorReverbSend);
      }
    }

    this.synthGunshotLayers(weaponId, suppressed, now, dest, localReverb, isLocal);
  }

  /**
   * 5-Layer Studio Ballistic Firearm Synthesis:
   * 1) Sub-ms Supersonic Shockwave Crack
   * 2) Calibrated Muzzle-Blast Chest Sub-Bass Punch
   * 3) Powder Combustion Mid-Body Bark
   * 4) Weapon-Specific Steel Mechanical Bolt / Pump CHK-CHK / Sniper Bolt Cycle
   * 5) Delayed Metallic Brass Shell Casing Clinks on Local Fire!
   */
  private synthGunshotLayers(
    weaponId: WeaponId,
    suppressed: boolean,
    now: number,
    dest: AudioNode,
    extraReverb: AudioNode | null,
    isLocal: boolean
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;

    const pitchVar = 0.96 + Math.random() * 0.08;
    const isSniper = weaponId === 'longshot';
    const isShotgun = weaponId === 'breacher';
    const isRevolver = weaponId === 'magnum';
    const isDmr = weaponId === 'marksman';
    const isSmg = weaponId === 'vector9' || weaponId === 'p900';
    const isHeavy = isSniper || isShotgun || isRevolver || isDmr;

    // --- LAYER 1: SUB-MILLISECOND SUPERSONIC TRANSIENT CRACK ---
    const crack = this.ctx.createBufferSource();
    crack.buffer = this.noiseBuffer;
    const crackHp = this.ctx.createBiquadFilter();
    crackHp.type = suppressed ? 'bandpass' : 'highpass';
    crackHp.frequency.setValueAtTime((suppressed ? 2400 : isSmg ? 3400 : 2600) * pitchVar, now);
    const crackG = this.ctx.createGain();
    const crackPeak = suppressed ? 0.28 : isSniper ? 0.92 : isHeavy ? 0.8 : 0.68;
    const crackDur = suppressed ? 0.022 : isSniper ? 0.055 : 0.032;
    crackG.gain.setValueAtTime(crackPeak, now);
    crackG.gain.exponentialRampToValueAtTime(0.001, now + crackDur);
    crack.connect(crackHp);
    crackHp.connect(crackG);
    crackG.connect(dest);
    if (extraReverb) crackG.connect(extraReverb);
    crack.start(now, Math.random() * 0.6);
    crack.stop(now + crackDur + 0.015);

    // --- LAYER 2: MUZZLE BLAST PRESSURE SUB-BASS THUMP ---
    const subOsc = this.ctx.createOscillator();
    subOsc.type = suppressed ? 'sine' : 'triangle';
    const subStart = (suppressed ? 210 : isSniper ? 132 : isShotgun ? 118 : isSmg ? 210 : 162) * pitchVar;
    const subEnd = suppressed ? 52 : isSniper || isShotgun ? 26 : 36;
    const subDur = suppressed ? 0.052 : isSniper ? 0.24 : isShotgun ? 0.2 : 0.135;
    subOsc.frequency.setValueAtTime(subStart, now);
    subOsc.frequency.exponentialRampToValueAtTime(subEnd, now + subDur);
    const subG = this.ctx.createGain();
    subG.gain.setValueAtTime(suppressed ? 0.22 : isSniper ? 0.88 : isShotgun ? 0.82 : isHeavy ? 0.64 : 0.52, now);
    subG.gain.exponentialRampToValueAtTime(0.001, now + subDur);
    subOsc.connect(subG);
    subG.connect(dest);
    subOsc.start(now);
    subOsc.stop(now + subDur + 0.02);

    // --- LAYER 3: POWDER COMBUSTION BODY & URBAN CANYON BARK ---
    const body = this.ctx.createBufferSource();
    body.buffer = this.noiseBuffer;
    const bodyFlt = this.ctx.createBiquadFilter();
    bodyFlt.type = suppressed ? 'bandpass' : 'lowpass';
    const fStart = (suppressed ? 1750 : isSniper ? 2200 : isShotgun ? 1850 : isSmg ? 3400 : 2750) * pitchVar;
    const fEnd = suppressed ? 440 : isSniper ? 180 : isShotgun ? 210 : 340;
    const bodyDur = suppressed ? 0.08 : isSniper ? 0.46 : isShotgun ? 0.34 : isHeavy ? 0.27 : 0.21;
    bodyFlt.frequency.setValueAtTime(fStart, now);
    bodyFlt.frequency.exponentialRampToValueAtTime(fEnd, now + bodyDur);
    if (suppressed) bodyFlt.Q.value = 1.4;
    const bodyG = this.ctx.createGain();
    bodyG.gain.setValueAtTime(suppressed ? 0.26 : isSniper ? 0.85 : isHeavy ? 0.68 : 0.56, now);
    bodyG.gain.exponentialRampToValueAtTime(0.001, now + bodyDur);
    body.connect(bodyFlt);
    bodyFlt.connect(bodyG);
    bodyG.connect(dest);
    if (extraReverb) bodyG.connect(extraReverb);
    body.start(now, Math.random() * 0.8);
    body.stop(now + bodyDur + 0.03);

    // --- LAYER 4: METALLIC STEEL ACTION / BOLT CARRIER CLACK ---
    const mechDelay = 0.014;
    const mechOsc = this.ctx.createOscillator();
    mechOsc.type = 'square';
    mechOsc.frequency.setValueAtTime((isSmg ? 2850 : isRevolver ? 3200 : 2150) * pitchVar, now + mechDelay);
    mechOsc.frequency.exponentialRampToValueAtTime(720, now + mechDelay + 0.032);
    const mechBp = this.ctx.createBiquadFilter();
    mechBp.type = 'bandpass';
    mechBp.frequency.value = 1950;
    mechBp.Q.value = 2.6;
    const mechG = this.ctx.createGain();
    mechG.gain.setValueAtTime(suppressed ? 0.22 : isLocal ? 0.16 : 0.06, now + mechDelay);
    mechG.gain.exponentialRampToValueAtTime(0.001, now + mechDelay + 0.038);
    mechOsc.connect(mechBp);
    mechBp.connect(mechG);
    mechG.connect(dest);
    mechOsc.start(now + mechDelay);
    mechOsc.stop(now + mechDelay + 0.045);

    // Signature M870 Pump-Action CHK-CHK & AX-50 Sniper Bolt Cycle!
    if (isLocal && isShotgun) {
      this.playMechClick(now + 0.25, 1150, 0.18, dest);
      this.playMechClick(now + 0.38, 1520, 0.21, dest);
    } else if (isLocal && isSniper) {
      this.playMechClick(now + 0.44, 1420, 0.16, dest);
      this.playMechClick(now + 0.64, 1860, 0.19, dest);
    }

    // --- LAYER 5: DELAYED BRASS SHELL CASING CLINKS ON FLOOR ---
    if (isLocal && !isRevolver) {
      const t1 = now + 0.42 + Math.random() * 0.14;
      this.playBrassClink(t1, 0.065, dest);
      this.playBrassClink(t1 + 0.11 + Math.random() * 0.06, 0.035, dest);
    }
  }

  private playMechClick(when: number, freq: number, vol: number, dest: AudioNode): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, when);
    bp.Q.value = 3.2;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.055);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(when, Math.random() * 0.4);
    src.stop(when + 0.065);
  }

  private playBrassClink(when: number, vol: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const base = 4600 + Math.random() * 1400;
    for (const mult of [1.0, 1.43]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(base * mult, when);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol * (mult === 1 ? 1 : 0.55), when);
      g.gain.exponentialRampToValueAtTime(0.0005, when + 0.055);
      osc.connect(g);
      g.connect(dest);
      osc.start(when);
      osc.stop(when + 0.065);
    }
  }

  private playFootstep(
    pos: Vec3,
    surface: SurfaceMaterial,
    volume: number,
    soundRadius: number,
    isLocal: boolean
  ): void {
    const busIn = this.getBusInput();
    if (!this.ctx || !this.noiseBuffer || !busIn) return;
    const now = this.ctx.currentTime;
    const dest = isLocal
      ? busIn
      : this.createSpatialBus(pos, 1.6, Math.max(4, soundRadius), 0.24);
    if (!dest) return;

    const gainScale = (isLocal ? 0.24 : 0.48) * volume;

    if (surface === 'steel_stairs') {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340 + Math.random() * 60, now);
      osc.frequency.exponentialRampToValueAtTime(155, now + 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainScale * 0.72, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.13);
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const flt = this.ctx.createBiquadFilter();
    if (surface === 'water') {
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(1150 + Math.random() * 350, now);
      flt.Q.value = 0.85;
    } else if (surface === 'glass') {
      flt.type = 'highpass';
      flt.frequency.setValueAtTime(2800, now);
    } else if (surface === 'gravel') {
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(1850 + Math.random() * 400, now);
      flt.Q.value = 1.1;
    } else if (surface === 'wood') {
      flt.type = 'bandpass';
      flt.frequency.setValueAtTime(420 + Math.random() * 90, now);
      flt.Q.value = 1.8;
    } else if (surface === 'steel_stairs' || surface === 'metal') {
      flt.type = 'highpass';
      flt.frequency.setValueAtTime(950, now);
    } else {
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(520 + Math.random() * 140, now);
    }

    const dur = surface === 'water' ? 0.13 : surface === 'gravel' ? 0.095 : 0.068;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainScale, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(flt);
    flt.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.5);
    src.stop(now + dur + 0.02);

    // Subtle tactical Cordura / plate-carrier gear rustle when sprinting!
    if (volume > 0.8) {
      const rustle = this.ctx.createBufferSource();
      rustle.buffer = this.noiseBuffer;
      const rBp = this.ctx.createBiquadFilter();
      rBp.type = 'bandpass';
      rBp.frequency.setValueAtTime(2400 + Math.random() * 400, now);
      rBp.Q.value = 1.4;
      const rG = this.ctx.createGain();
      rG.gain.setValueAtTime(gainScale * 0.24, now + 0.015);
      rG.gain.exponentialRampToValueAtTime(0.0008, now + 0.12);
      rustle.connect(rBp);
      rBp.connect(rG);
      rG.connect(dest);
      rustle.start(now + 0.015, Math.random() * 0.6);
      rustle.stop(now + 0.13);
    }
  }

  /** Tactile gear-hoist & palm-slap clamber sound when vaulting over waist/chest cover */
  private playVaultClamber(pos: Vec3, isLocal: boolean): void {
    const busIn = this.getBusInput();
    if (!this.ctx || !this.noiseBuffer || !busIn) return;
    const dest = isLocal ? busIn : this.createSpatialBus(pos, 1.5, 14, 0.15);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680, now);
    bp.frequency.exponentialRampToValueAtTime(1450, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isLocal ? 0.24 : 0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(now, Math.random() * 0.4);
    src.stop(now + 0.27);
  }

  private playImpact(pos: Vec3, material: SurfaceMaterial, wallbang: boolean): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const dest = this.createSpatialBus(pos, 1.8, 30, 0.28);
    if (!dest) return;
    const now = this.ctx.currentTime;

    if (material === 'metal' || material === 'steel_stairs') {
      // Metallic ricochet ping!
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1650 + Math.random() * 520, now);
      osc.frequency.exponentialRampToValueAtTime(580, now + 0.11);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(g);
      g.connect(dest);
      osc.start(now);
      osc.stop(now + 0.13);
    } else {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(wallbang ? 860 : 1480, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(wallbang ? 0.25 : 0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.068);
      src.connect(f);
      f.connect(g);
      g.connect(dest);
      src.start(now, Math.random() * 0.5);
      src.stop(now + 0.08);
    }
  }

  /** Realistic Tactical Reload (3-stage mag swap) vs Empty Dry Reload (+ heavy KLA-CHACK bolt rack!) */
  private playReload(pos: Vec3, weaponId: WeaponId, isLocal: boolean, isEmpty = true): void {
    const busIn = this.getBusInput();
    if (!this.ctx || !busIn) return;
    const dest = isLocal ? busIn : this.createSpatialBus(pos, 1.5, 18, 0.18);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const vol = isLocal ? 0.19 : 0.22;

    if (weaponId === 'breacher') {
      this.playMechClick(now + 0.22, 1650, vol * 0.9, dest);
      this.playMechClick(now + 0.72, 1720, vol * 0.95, dest);
      if (isEmpty) {
        this.playMechClick(now + 1.25, 1180, vol * 1.15, dest);
        this.playMechClick(now + 1.42, 1580, vol * 1.25, dest);
      }
      return;
    }

    // Stage 1: Mag catch click
    this.playMechClick(now + 0.05, 1950, vol * 0.8, dest);
    // Stage 2: Mag slide out
    this.playMechClick(now + 0.34, 920, vol * 0.85, dest);
    // Stage 3: Fresh magazine positive lock-slap!
    this.playMechClick(now + (isEmpty ? 1.05 : 0.92), 1280, vol * 1.15, dest);
    // Stage 4 (Empty dry reload ONLY!): Heavy metallic charging-handle rack KLA-CHACK!
    if (isEmpty) {
      this.playMechClick(now + 1.42, 2200, vol * 1.05, dest);
      this.playMechClick(now + 1.56, 1650, vol * 1.2, dest);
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
    const busIn = this.getBusInput();
    if (!this.ctx || !this.noiseBuffer || !busIn) return;
    const dest = this.createSpatialBus(pos, 3, 40, 0.6);
    const now = this.ctx.currentTime;
    if (dest) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.72, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(g);
      g.connect(dest);
      src.start(now);
      src.stop(now + 0.3);
    }

    if (localFlashIntensity > 0.22) {
      this.triggerConcussionTinnitus(localFlashIntensity);
    }
  }

  private playExplosion(pos: Vec3, scale: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const dist = Math.hypot(
      pos.x - this.listenerPos.x,
      pos.y - this.listenerPos.y,
      pos.z - this.listenerPos.z
    );
    const shock = Math.max(0, 1 - dist / (11.5 * scale));
    if (shock > 0.18) {
      this.triggerConcussionTinnitus(shock);
    }
    const dest = this.createSpatialBus(pos, 4.5, 75, 0.85);
    if (!dest) return;
    const now = this.ctx.currentTime;
    // Sub-bass shockwave boom
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(92, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.65 * scale);
    const sg = this.ctx.createGain();
    sg.gain.setValueAtTime(Math.min(0.95, 0.82 * scale), now);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 0.72 * scale);
    sub.connect(sg);
    sg.connect(dest);
    sub.start(now);
    sub.stop(now + 0.75 * scale);

    // Debris blast roar
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(980, now);
    lp.frequency.exponentialRampToValueAtTime(85, now + 0.95 * scale);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.95, 0.78 * scale), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.0 * scale);
    src.connect(lp);
    lp.connect(g);
    g.connect(dest);
    src.start(now);
    src.stop(now + 1.05 * scale);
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
    const busIn = this.getBusInput();
    if (!this.ctx || !busIn) return;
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
      g.connect(busIn);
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
