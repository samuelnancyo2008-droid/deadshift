import {
  computeBotInput,
  createBotLoadout,
  createBotMemory,
  type BotMemory,
  type SoundStimulus,
} from './botAi.js';
import { getCalloutAt, getMapById } from './maps.js';
import { isValidTacticalMapId } from './mapCatalog.js';
import {
  aimDirection,
  clamp,
  expandStairsToBoxes,
  findGroundSupport,
  getPlayerEyePosition,
  hasLineOfSight,
  movePlayer,
  raycastAABB,
  raycastPlayers,
  raycastShootingTargets,
  raycastWorldWithWallbangs,
  vec3Dist,
  vec3Len,
  vec3Norm,
  vec3Sub,
  type HitboxPose,
} from './physics.js';
import {
  MATCH_RULES,
  type ActiveGrenade,
  type BombState,
  type BotCommandType,
  type BotDifficulty,
  type GameMode,
  type GrenadeType,
  type HitZone,
  type KillFeedEntry,
  type MapBox,
  type MapDefinition,
  type MatchPhase,
  type MolotovZone,
  type PlayerInput,
  type PlayerLoadout,
  type PlayerState,
  type RadioCallout,
  type ShootingTarget,
  type SimEvent,
  type SmokeCloud,
  type TacticalMapId,
  type TeamId,
  type Vec3,
  type WeaponId,
  type WorldSnapshot,
} from './types.js';
import {
  computeEffectiveWeaponStats,
  DEFAULT_LOADOUT,
  sanitizeLoadout,
  type EffectiveWeaponStats,
} from './weapons.js';

export interface SimInitOptions {
  mode: GameMode;
  mapId?: TacticalMapId | string;
  botDifficulty: BotDifficulty;
  humans: Array<{
    id: string;
    name: string;
    team: TeamId;
    loadout?: PlayerLoadout;
  }>;
  fillWithBots?: boolean;
  seed?: number;
}

interface PoseHistoryFrame {
  time: number;
  poses: HitboxPose[];
}

function makePrng(seed: number): () => number {
  let s = seed >>> 0 || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1000000) / 1000000;
  };
}

export class MatchSimulation {
  public readonly mode: GameMode;
  public readonly map: MapDefinition;
  public readonly allBoxes: MapBox[];
  public readonly botDifficulty: BotDifficulty;

  public tick = 0;
  public simTime = 0;
  public phase: MatchPhase = 'freeze';
  public phaseTimer: number = MATCH_RULES.FREEZE_TIME;
  public roundNumber = 1;
  public scoreAttack = 0;
  public scoreDefense = 0;
  public swappedSides = false;
  public roundWinner: TeamId | null = null;
  public roundEndReason = '';

  public players: PlayerState[] = [];
  public bomb: BombState;
  public grenades: ActiveGrenade[] = [];
  public smokes: SmokeCloud[] = [];
  public molotovs: MolotovZone[] = [];
  public targets: ShootingTarget[] = [];
  public killFeed: KillFeedEntry[] = [];
  public radioLog: RadioCallout[] = [];

  private pendingEvents: SimEvent[] = [];
  private latestInputs = new Map<string, PlayerInput>();
  private lagRewindMs = new Map<string, number>();
  private footstepDist = new Map<string, number>();
  private botMemories = new Map<string, BotMemory>();
  private recentSounds: SoundStimulus[] = [];
  private teamCommands = new Map<
    TeamId,
    { command: BotCommandType; issuerPos: Vec3; time: number }
  >();
  private poseHistory: PoseHistoryFrame[] = [];
  private bombBeepTimer = 0;
  private molotovTickTimer = 0;
  private rng: () => number;
  private entityCounter = 1;
  private rangeGrenadeRefillTimers = new Map<string, number>();
  private preTakeoverLoadouts = new Map<string, PlayerLoadout>();
  private takenOverBotIds = new Map<string, string>();

  constructor(opts: SimInitOptions) {
    this.mode = opts.mode;
    this.botDifficulty = opts.botDifficulty;
    const chosenMap =
      opts.mode === 'shooting_range'
        ? 'shooting_range'
        : isValidTacticalMapId(opts.mapId)
          ? opts.mapId
          : 'werk_04';
    this.map = getMapById(chosenMap);
    this.allBoxes = [...this.map.boxes, ...expandStairsToBoxes(this.map.stairs)];
    this.rng = makePrng(opts.seed ?? Date.now());

    this.bomb = {
      status: 'carried',
      carrierId: null,
      pos: { x: 0, y: 0, z: 0 },
      site: null,
      plantProgress: 0,
      defuseProgress: 0,
      defuserId: null,
      fuseTimer: MATCH_RULES.BOMB_FUSE_TIME,
    };

    if (this.map.targets) {
      this.targets = this.map.targets.map((t) => ({ ...t, pos: { ...t.pos } }));
    }

    // Add human players
    for (const h of opts.humans) {
      this.players.push(
        this.createPlayerState({
          id: h.id,
          name: h.name,
          team: h.team,
          isBot: false,
          loadout: sanitizeLoadout(h.loadout ?? DEFAULT_LOADOUT),
        })
      );
    }

    // Fill empty 3v3 slots with tactical bots (in team_deathmatch & bomb_defuse modes)
    const isCombatMode = opts.mode === 'bomb_defuse' || opts.mode === 'team_deathmatch';
    const fillBots = opts.fillWithBots ?? isCombatMode;
    if (isCombatMode && fillBots) {
      const botNamesAtk = ['KRONOS', 'VEGA', 'DRAKE'];
      const botNamesDef = ['WARDEN', 'SPECTRE', 'BASTION'];
      for (const team of ['attack', 'defense'] as TeamId[]) {
        let count = this.players.filter((p) => p.team === team).length;
        let idx = 0;
        while (count < MATCH_RULES.TEAM_SIZE) {
          const id = `bot_${team}_${count + 1}`;
          const pool = team === 'attack' ? botNamesAtk : botNamesDef;
          const name = `[BOT] ${pool[idx % pool.length]}`;
          this.players.push(
            this.createPlayerState({
              id,
              name,
              team,
              isBot: true,
              botDifficulty: opts.botDifficulty,
              loadout: createBotLoadout(idx, team),
            })
          );
          count++;
          idx++;
        }
      }
    }

    this.startRound(1);
  }

  private createPlayerState(p: {
    id: string;
    name: string;
    team: TeamId;
    isBot: boolean;
    botDifficulty?: BotDifficulty;
    loadout: PlayerLoadout;
  }): PlayerState {
    const prim = computeEffectiveWeaponStats(p.loadout.primary, p.loadout.primaryAttachments);
    const sec = computeEffectiveWeaponStats(p.loadout.secondary, p.loadout.secondaryAttachments);
    return {
      id: p.id,
      name: p.name,
      team: p.team,
      isBot: p.isBot,
      botDifficulty: p.botDifficulty,
      connected: true,
      alive: true,
      hp: MATCH_RULES.PLAYER_MAX_HP,
      armor: MATCH_RULES.PLAYER_MAX_ARMOR,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      onGround: true,
      surface: 'concrete',
      crouchAmount: 0,
      leanAmount: 0,
      adsAmount: 0,
      isSprinting: false,
      isWalking: false,
      activeSlot: 1,
      loadout: p.loadout,
      primaryAmmo: prim.magSize,
      primaryReserve: prim.magSize * prim.reserveMags,
      secondaryAmmo: sec.magSize,
      secondaryReserve: sec.magSize * sec.reserveMags,
      grenadeCounts: [1, 1],
      reloadTimer: 0,
      reloadDuration: 0,
      isEmptyReload: false,
      vaultTimer: 0,
      vaultDuration: 0,
      fireCooldown: 0,
      sprintToFireTimer: 0,
      equipTimer: 0,
      recoilPitch: 0,
      recoilYaw: 0,
      burstCount: 0,
      flashIntensity: 0,
      flinchTimer: 0,
      respawnTimer: 0,
      spawnProtectionTimer: 0,
      hasBomb: false,
      isPlanting: false,
      isDefusing: false,
      interactProgress: 0,
      kills: 0,
      deaths: 0,
      headshots: 0,
      damageDealt: 0,
      callout: '',
    };
  }

  public startRound(roundNum: number): void {
    this.roundNumber = roundNum;
    this.grenades = [];
    this.smokes = [];
    this.molotovs = [];
    this.recentSounds = [];
    this.teamCommands.clear();
    this.roundWinner = null;
    this.roundEndReason = '';
    this.bombBeepTimer = 0;

    // Restore original human loadouts if they took over a bot in the previous round!
    for (const [hid, savedLo] of this.preTakeoverLoadouts.entries()) {
      const hp = this.players.find((x) => x.id === hid);
      if (hp) hp.loadout = sanitizeLoadout(savedLo);
    }
    this.preTakeoverLoadouts.clear();
    this.takenOverBotIds.clear();

    if (this.mode === 'shooting_range') {
      this.phase = 'live';
      this.phaseTimer = 9999;
    } else {
      this.phase = 'freeze';
      this.phaseTimer = MATCH_RULES.FREEZE_TIME;
      if (this.mode === 'team_deathmatch') {
        this.scoreAttack = 0;
        this.scoreDefense = 0;
      }
    }

    // Choose shared attack plan site for this round so attacker bots coordinate!
    const atkSite: 'A' | 'B' = this.rng() < 0.5 ? 'A' : 'B';

    let atkIdx = 0;
    let defIdx = 0;
    let botRoleAtk = 0;
    let botRoleDef = 0;

    for (const p of this.players) {
      const spawns =
        p.team === 'attack' ? this.map.attackSpawns : this.map.defenseSpawns;
      const idx = p.team === 'attack' ? atkIdx++ : defIdx++;
      const sp = spawns[idx % spawns.length];
      p.alive = true;
      p.hp = MATCH_RULES.PLAYER_MAX_HP;
      p.armor = MATCH_RULES.PLAYER_MAX_ARMOR;
      p.pos = { ...sp.pos };
      p.vel = { x: 0, y: 0, z: 0 };
      p.yaw = sp.yaw;
      p.pitch = 0;
      p.onGround = true;
      p.crouchAmount = 0;
      p.leanAmount = 0;
      p.adsAmount = 0;
      p.isSprinting = false;
      p.isWalking = false;
      p.activeSlot = 1;
      p.reloadTimer = 0;
      p.reloadDuration = 0;
      p.isEmptyReload = false;
      p.vaultTimer = 0;
      p.vaultDuration = 0;
      p.vaultStartPos = undefined;
      p.vaultEndPos = undefined;
      p.deathDir = undefined;
      p.deathTime = undefined;
      p.lastHitZone = undefined;
      p.fireCooldown = 0;
      p.sprintToFireTimer = 0;
      p.equipTimer = 0;
      p.recoilPitch = 0;
      p.recoilYaw = 0;
      p.burstCount = 0;
      p.flashIntensity = 0;
      p.flinchTimer = 0;
      p.respawnTimer = 0;
      p.spawnProtectionTimer =
        this.mode === 'team_deathmatch' ? MATCH_RULES.SPAWN_PROTECTION_TIME : 0;
      p.hasBomb = false;
      p.isPlanting = false;
      p.isDefusing = false;
      p.interactProgress = 0;
      p.callout = getCalloutAt(this.map, p.pos);
      this.refillPlayerAmmo(p);
      this.footstepDist.set(p.id, 0);

      if (p.isBot) {
        const rIdx = p.team === 'attack' ? botRoleAtk++ : botRoleDef++;
        this.botMemories.set(p.id, createBotMemory(rIdx, atkSite));
      }
    }

    // Assign bomb to an attacker (prefer human attacker if present, else first attacker)
    if (this.mode === 'bomb_defuse') {
      const attackers = this.players.filter((p) => p.team === 'attack');
      const carrier =
        attackers.find((p) => !p.isBot) ?? attackers[0] ?? null;
      if (carrier) {
        carrier.hasBomb = true;
        this.bomb = {
          status: 'carried',
          carrierId: carrier.id,
          pos: { ...carrier.pos },
          site: null,
          plantProgress: 0,
          defuseProgress: 0,
          defuserId: null,
          fuseTimer: MATCH_RULES.BOMB_FUSE_TIME,
        };
      }
    } else {
      this.bomb = {
        status: 'defused',
        carrierId: null,
        pos: { x: 0, y: -99, z: 0 },
        site: null,
        plantProgress: 0,
        defuseProgress: 0,
        defuserId: null,
        fuseTimer: 0,
      };
    }
  }

  private refillPlayerAmmo(p: PlayerState): void {
    const prim = computeEffectiveWeaponStats(p.loadout.primary, p.loadout.primaryAttachments);
    const sec = computeEffectiveWeaponStats(p.loadout.secondary, p.loadout.secondaryAttachments);
    p.primaryAmmo = prim.magSize;
    p.primaryReserve = prim.magSize * prim.reserveMags;
    p.secondaryAmmo = sec.magSize;
    p.secondaryReserve = sec.magSize * sec.reserveMags;
    p.grenadeCounts = [1, 1];
  }

  public setPlayerInput(playerId: string, input: PlayerInput, rewindMs = 0): void {
    const prev = this.latestInputs.get(playerId);
    // Preserve fireJustPressed & throwUnderhand latches until consumed by tick!
    const merged: PlayerInput = {
      ...input,
      fireJustPressed: Boolean(input.fireJustPressed || prev?.fireJustPressed),
      throwUnderhand: Boolean(
        input.throwUnderhand || (prev?.fireJustPressed && prev?.throwUnderhand)
      ),
    };
    this.latestInputs.set(playerId, merged);
    this.lagRewindMs.set(playerId, clamp(rewindMs, 0, 180));
  }

  /** Free loadout change during freeze-time, TDM respawn/spawn-protection, or anytime on Shooting Range! */
  public updateLoadout(playerId: string, raw: Partial<PlayerLoadout>): boolean {
    const p = this.players.find((x) => x.id === playerId);
    if (!p) return false;
    const tdmFreeWindow =
      this.mode === 'team_deathmatch' && (!p.alive || p.spawnProtectionTimer > 0);
    if (this.mode !== 'shooting_range' && this.phase !== 'freeze' && !tdmFreeWindow) {
      return false;
    }
    this.preTakeoverLoadouts.delete(playerId);
    p.loadout = sanitizeLoadout(raw);
    p.reloadTimer = 0;
    p.adsAmount = 0;
    this.refillPlayerAmmo(p);
    return true;
  }

  public setPlayerConnected(playerId: string, connected: boolean): void {
    const p = this.players.find((x) => x.id === playerId);
    if (p) p.connected = connected;
  }

  public issueBotCommand(playerId: string, command: BotCommandType): void {
    const p = this.players.find((x) => x.id === playerId);
    if (!p || !p.alive) return;
    this.teamCommands.set(p.team, {
      command,
      issuerPos: { ...p.pos },
      time: this.simTime,
    });
    const labels: Record<BotCommandType, string> = {
      follow: 'Mir folgen!',
      attack_a: 'Alle auf Site A (1. OG)!',
      attack_b: 'Alle auf Site B (EG)!',
      hold: 'Position halten!',
    };
    this.pushRadio(p.name, p.team, labels[command]);
  }

  /**
   * Solo Bot Takeover: when a human dies early, press F to take control
   * of a living teammate Bot seamlessly!
   */
  public takeoverBot(humanId: string): boolean {
    if (this.mode !== 'bomb_defuse') return false;
    if (this.phase !== 'live' && this.phase !== 'bomb_planted') return false;
    const human = this.players.find((p) => p.id === humanId && !p.isBot);
    if (!human || human.alive) return false;

    const bot = this.players.find(
      (p) => p.isBot && p.alive && p.team === human.team
    );
    if (!bot) return false;

    // Preserve human's real loadout for subsequent rounds before adopting bot's gear
    if (!this.preTakeoverLoadouts.has(human.id)) {
      this.preTakeoverLoadouts.set(human.id, sanitizeLoadout(human.loadout));
    }
    this.takenOverBotIds.set(human.id, bot.id);

    // Transfer bot physical state directly into human player
    human.alive = true;
    human.hp = bot.hp;
    human.armor = bot.armor;
    human.pos = { ...bot.pos };
    human.vel = { ...bot.vel };
    human.yaw = bot.yaw;
    human.pitch = bot.pitch;
    human.onGround = bot.onGround;
    human.surface = bot.surface;
    human.crouchAmount = bot.crouchAmount;
    human.leanAmount = bot.leanAmount;
    human.adsAmount = 0;
    human.activeSlot = bot.activeSlot;
    human.loadout = sanitizeLoadout(bot.loadout);
    human.primaryAmmo = bot.primaryAmmo;
    human.primaryReserve = bot.primaryReserve;
    human.secondaryAmmo = bot.secondaryAmmo;
    human.secondaryReserve = bot.secondaryReserve;
    human.grenadeCounts = [...bot.grenadeCounts] as [number, number];
    human.reloadTimer = 0;
    human.flashIntensity = bot.flashIntensity;
    human.hasBomb = bot.hasBomb;
    human.isPlanting = false;
    human.isDefusing = false;
    human.interactProgress = 0;
    human.callout = bot.callout;

    if (bot.hasBomb && this.bomb.carrierId === bot.id) {
      this.bomb.carrierId = human.id;
    }
    if (this.bomb.defuserId === bot.id) {
      this.bomb.defuserId = null;
      this.bomb.defuseProgress = 0;
    }

    // Retire the taken-over bot quietly for the remainder of the round
    bot.alive = false;
    bot.hp = 0;
    bot.hasBomb = false;
    bot.isPlanting = false;
    bot.isDefusing = false;

    this.pushRadio(human.name, human.team, `Übernehme ${bot.name}!`);
    return true;
  }

  public getEffectiveWeapon(p: PlayerState): EffectiveWeaponStats {
    if (p.activeSlot === 1) {
      return computeEffectiveWeaponStats(p.loadout.primary, p.loadout.primaryAttachments);
    }
    if (p.activeSlot === 2) {
      return computeEffectiveWeaponStats(p.loadout.secondary, p.loadout.secondaryAttachments);
    }
    return computeEffectiveWeaponStats('knife');
  }

  public step(dt: number): WorldSnapshot {
    this.tick++;
    this.simTime += dt;

    // Trim old sounds (> 5s)
    this.recentSounds = this.recentSounds.filter((s) => this.simTime - s.time < 5.0);

    // 1. Update Match Phase timers
    this.updatePhase(dt);

    // 2. Step all alive players (humans + bots)
    const frozen = this.phase === 'freeze' || this.phase === 'round_end' || this.phase === 'match_end';

    for (const p of this.players) {
      if (!p.alive) {
        if (this.mode === 'team_deathmatch' && this.phase === 'live') {
          if (p.respawnTimer > 0) {
            p.respawnTimer = Math.max(0, p.respawnTimer - dt);
          }
          if (p.respawnTimer <= 0) {
            this.respawnPlayerTDM(p);
          }
        }
        continue;
      }

      let input: PlayerInput;
      if (p.isBot) {
        const mem = this.botMemories.get(p.id) ?? createBotMemory(0, 'A');
        this.botMemories.set(p.id, mem);
        const decision = computeBotInput({
          bot: p,
          mem,
          map: this.map,
          allBoxes: this.allBoxes,
          players: this.players,
          bomb: this.bomb,
          smokes: this.smokes,
          grenades: this.grenades,
          phase: this.phase,
          mode: this.mode,
          simTime: this.simTime,
          dt,
          recentSounds: this.recentSounds,
          teamCommand: this.teamCommands.get(p.team) ?? null,
          rng: this.rng,
        });
        input = decision.input;
        if (decision.calloutText) {
          this.pushRadio(p.name, p.team, decision.calloutText);
        }
      } else {
        const stored = this.latestInputs.get(p.id);
        input = stored
          ? { ...stored }
          : {
              moveForward: 0,
              moveRight: 0,
              yaw: p.yaw,
              pitch: p.pitch,
              sprint: false,
              walk: false,
              crouch: false,
              jump: false,
              lean: 0,
              fire: false,
              fireJustPressed: false,
              ads: false,
              reload: false,
              interact: false,
              slot: p.activeSlot,
              seq: 0,
            };
        // Consume one-shot trigger on stored state without mutating current tick's copy
        if (stored) {
          stored.fireJustPressed = false;
          stored.throwUnderhand = false;
        }
      }

      this.stepPlayer(p, input, dt, frozen);
    }

    // Record lag-compensation pose history
    this.poseHistory.push({
      time: this.simTime,
      poses: this.players.map((p) => ({
        id: p.id,
        alive: p.alive,
        pos: { ...p.pos },
        yaw: p.yaw,
        crouchAmount: p.crouchAmount,
        leanAmount: p.leanAmount,
      })),
    });
    if (this.poseHistory.length > 24) {
      this.poseHistory.shift();
    }

    // 3. Step Bomb pickup / countdown
    this.stepBomb(dt);

    // 4. Step Grenades, Smokes, Molotovs
    this.stepGrenades(dt);
    this.stepSmokesAndMolotovs(dt);

    // 5. Step Shooting Range targets & auto-refill
    if (this.mode === 'shooting_range') {
      this.stepShootingRange(dt);
    }

    // 6. Evaluate round win conditions
    if (this.mode === 'bomb_defuse' && (this.phase === 'live' || this.phase === 'bomb_planted')) {
      this.checkWinConditions();
    }

    const snap = this.getSnapshot();
    this.pendingEvents = [];
    return snap;
  }

  private updatePhase(dt: number): void {
    if (this.mode === 'shooting_range') return;

    if (this.phase === 'freeze') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'live';
        this.phaseTimer =
          this.mode === 'team_deathmatch'
            ? MATCH_RULES.TDM_ROUND_TIME
            : MATCH_RULES.ROUND_TIME;
      }
    } else if (this.phase === 'live') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.mode === 'team_deathmatch') {
          const winner: TeamId =
            this.scoreAttack >= this.scoreDefense ? 'attack' : 'defense';
          const reason =
            this.scoreAttack === this.scoreDefense
              ? `5:00 abgelaufen — Unentschieden (${this.scoreAttack}:${this.scoreDefense})!`
              : winner === 'attack'
                ? `5:00 abgelaufen — Shadow Task Force siegt (${this.scoreAttack}:${this.scoreDefense})!`
                : `5:00 abgelaufen — Ghost Division siegt (${this.scoreDefense}:${this.scoreAttack})!`;
          this.endRound(winner, reason);
        } else {
          this.endRound('defense', 'Zeit abgelaufen – Verteidiger sichern das Gebiet.');
        }
      }
    } else if (this.phase === 'bomb_planted') {
      this.bomb.fuseTimer -= dt;
      this.phaseTimer = Math.max(0, this.bomb.fuseTimer);

      // Escalating spatial bomb beep!
      const urgency = clamp(1 - this.bomb.fuseTimer / MATCH_RULES.BOMB_FUSE_TIME, 0, 1);
      const interval = 0.95 - urgency * 0.8;
      this.bombBeepTimer -= dt;
      if (this.bombBeepTimer <= 0 && this.bomb.fuseTimer > 0) {
        this.bombBeepTimer = Math.max(0.14, interval);
        this.pendingEvents.push({
          type: 'bomb_beep',
          pos: { ...this.bomb.pos },
          urgency,
        });
      }

      if (this.bomb.fuseTimer <= 0) {
        this.bomb.status = 'exploded';
        this.pendingEvents.push({
          type: 'bomb_exploded',
          pos: { ...this.bomb.pos },
        });
        // Blast damage to anyone close to the bomb
        for (const p of this.players) {
          if (!p.alive) continue;
          const d = vec3Dist(p.pos, this.bomb.pos);
          if (d < 14) {
            p.hp = 0;
            p.alive = false;
            const proxyBotId = this.takenOverBotIds.get(p.id);
            const proxyBot = proxyBotId
              ? this.players.find((x) => x.id === proxyBotId)
              : null;
            if (proxyBot) proxyBot.deaths++;
            else p.deaths++;
          }
        }
        this.endRound('attack', 'Bombe detoniert!');
      }
    } else if (this.phase === 'round_end') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        if (this.mode === 'team_deathmatch') {
          // Seamless next 5-minute TDM round!
          this.startRound(this.roundNumber + 1);
        } else if (
          this.scoreAttack >= MATCH_RULES.MAX_WINS ||
          this.scoreDefense >= MATCH_RULES.MAX_WINS
        ) {
          this.phase = 'match_end';
          this.phaseTimer = 0;
        } else {
          const nextRound = this.roundNumber + 1;
          // Halftime side swap after round 6!
          if (!this.swappedSides && this.roundNumber === MATCH_RULES.HALFTIME_ROUND) {
            this.swapSides();
          }
          this.startRound(nextRound);
        }
      }
    }
  }

  /** Smart anti-spawn-trap respawn for 5-minute TDM with full 3.0s spawn protection! */
  private respawnPlayerTDM(p: PlayerState): void {
    const spawns = p.team === 'attack' ? this.map.attackSpawns : this.map.defenseSpawns;
    const aliveEnemies = this.players.filter((o) => o.alive && o.team !== p.team);
    let chosen = spawns[Math.floor(this.rng() * spawns.length)];
    let bestMinDist = -1;

    for (const sp of spawns) {
      let minEnemyDist = Infinity;
      for (const e of aliveEnemies) {
        const d = vec3Dist(sp.pos, e.pos);
        if (d < minEnemyDist) minEnemyDist = d;
      }
      if (minEnemyDist > bestMinDist) {
        bestMinDist = minEnemyDist;
        chosen = sp;
      }
    }

    p.alive = true;
    p.hp = MATCH_RULES.PLAYER_MAX_HP;
    p.armor = MATCH_RULES.PLAYER_MAX_ARMOR;
    p.pos = { ...chosen.pos };
    p.vel = { x: 0, y: 0, z: 0 };
    p.yaw = chosen.yaw;
    p.pitch = 0;
    p.onGround = true;
    p.crouchAmount = 0;
    p.leanAmount = 0;
    p.adsAmount = 0;
    p.isSprinting = false;
    p.isWalking = false;
    p.activeSlot = 1;
    p.reloadTimer = 0;
    p.reloadDuration = 0;
    p.fireCooldown = 0;
    p.sprintToFireTimer = 0;
    p.equipTimer = 0.25;
    p.recoilPitch = 0;
    p.recoilYaw = 0;
    p.burstCount = 0;
    p.flashIntensity = 0;
    p.flinchTimer = 0;
    p.isEmptyReload = false;
    p.vaultTimer = 0;
    p.vaultDuration = 0;
    p.vaultStartPos = undefined;
    p.vaultEndPos = undefined;
    p.deathDir = undefined;
    p.deathTime = undefined;
    p.lastHitZone = undefined;
    p.respawnTimer = 0;
    p.spawnProtectionTimer = MATCH_RULES.SPAWN_PROTECTION_TIME;
    p.callout = getCalloutAt(this.map, p.pos);
    this.refillPlayerAmmo(p);
    this.footstepDist.set(p.id, 0);

    if (p.isBot) {
      const nextSite: 'A' | 'B' = this.rng() < 0.5 ? 'A' : 'B';
      const roleIdx = Math.floor(this.rng() * 3);
      this.botMemories.set(p.id, createBotMemory(roleIdx, nextSite));
    }
  }

  private swapSides(): void {
    this.swappedSides = true;
    const oldAtk = this.scoreAttack;
    this.scoreAttack = this.scoreDefense;
    this.scoreDefense = oldAtk;
    for (const p of this.players) {
      p.team = p.team === 'attack' ? 'defense' : 'attack';
    }
    this.pushRadio('SYSTEM', 'attack', 'HALBZEIT — Seitenwechsel!');
    this.pushRadio('SYSTEM', 'defense', 'HALBZEIT — Seitenwechsel!');
  }

  private endRound(winner: TeamId, reason: string): void {
    if (this.phase === 'round_end' || this.phase === 'match_end') return;
    if (this.mode !== 'team_deathmatch') {
      if (winner === 'attack') this.scoreAttack++;
      else this.scoreDefense++;
    }
    this.roundWinner = winner;
    this.roundEndReason = reason;
    this.phase = 'round_end';
    this.phaseTimer = MATCH_RULES.ROUND_END_TIME;
  }

  private checkWinConditions(): void {
    const atkAlive = this.players.some((p) => p.team === 'attack' && p.alive);
    const defAlive = this.players.some((p) => p.team === 'defense' && p.alive);

    if (this.phase === 'live') {
      if (!defAlive) {
        this.endRound('attack', 'Alle Verteidiger eliminiert.');
      } else if (!atkAlive) {
        this.endRound('defense', 'Alle Angreifer eliminiert.');
      }
    } else if (this.phase === 'bomb_planted') {
      if (!defAlive) {
        this.endRound('attack', 'Alle Verteidiger eliminiert.');
      }
      // Note: if all attackers die while bomb is planted, defenders MUST still defuse!
    }
  }

  private stepPlayer(
    p: PlayerState,
    input: PlayerInput,
    dt: number,
    frozen: boolean
  ): void {
    // Timers & decay
    p.fireCooldown = Math.max(0, p.fireCooldown - dt);
    p.sprintToFireTimer = Math.max(0, p.sprintToFireTimer - dt);
    p.equipTimer = Math.max(0, p.equipTimer - dt);
    p.flinchTimer = Math.max(0, p.flinchTimer - dt);
    p.flashIntensity = Math.max(0, p.flashIntensity - dt * 0.42);
    if (!frozen && p.spawnProtectionTimer > 0) {
      p.spawnProtectionTimer = Math.max(0, p.spawnProtectionTimer - dt);
    }

    // Slot switching
    if (input.slot !== p.activeSlot) {
      const canSwitch =
        input.slot === 1 ||
        input.slot === 2 ||
        input.slot === 3 ||
        (input.slot === 4 && p.grenadeCounts[0] > 0) ||
        (input.slot === 5 && p.grenadeCounts[1] > 0);
      if (canSwitch) {
        p.activeSlot = input.slot;
        p.reloadTimer = 0;
        p.adsAmount = 0;
        p.burstCount = 0;
        const w = this.getEffectiveWeapon(p);
        p.equipTimer = input.slot >= 4 ? 0.25 : w.equipTime;
      }
    }

    const wStats = this.getEffectiveWeapon(p);

    // Recoil recovery
    const rec = wStats.recoilRecovery * dt;
    if (p.recoilPitch > 0) p.recoilPitch = Math.max(0, p.recoilPitch - rec);
    if (p.recoilYaw > 0) p.recoilYaw = Math.max(0, p.recoilYaw - rec);
    else if (p.recoilYaw < 0) p.recoilYaw = Math.min(0, p.recoilYaw + rec);
    if (!input.fire) p.burstCount = Math.max(0, p.burstCount - dt * 10);

    // Reload handling
    if (p.reloadTimer > 0) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.reloadTimer = 0;
        if (p.activeSlot === 1) {
          const need = wStats.magSize - p.primaryAmmo;
          const take =
            this.mode === 'shooting_range'
              ? need
              : Math.min(need, p.primaryReserve);
          p.primaryAmmo += take;
          if (this.mode !== 'shooting_range') p.primaryReserve -= take;
        } else if (p.activeSlot === 2) {
          const need = wStats.magSize - p.secondaryAmmo;
          const take =
            this.mode === 'shooting_range'
              ? need
              : Math.min(need, p.secondaryReserve);
          p.secondaryAmmo += take;
          if (this.mode !== 'shooting_range') p.secondaryReserve -= take;
        }
      }
    } else if (input.reload && !frozen && (p.activeSlot === 1 || p.activeSlot === 2)) {
      const curAmmo = p.activeSlot === 1 ? p.primaryAmmo : p.secondaryAmmo;
      const curRes = p.activeSlot === 1 ? p.primaryReserve : p.secondaryReserve;
      if (curAmmo < wStats.magSize && (curRes > 0 || this.mode === 'shooting_range')) {
        // Realistic Tactical Reload (round chambered = faster, no bolt rack) vs Full Empty Dry Reload!
        const isEmpty = curAmmo <= 0;
        const dur = Number((wStats.reloadTime * (isEmpty ? 1.08 : 0.78)).toFixed(3));
        p.reloadTimer = dur;
        p.reloadDuration = dur;
        p.isEmptyReload = isEmpty;
        p.adsAmount = 0;
        this.pendingEvents.push({
          type: 'reload',
          playerId: p.id,
          pos: { ...p.pos },
          weaponId: wStats.id,
          isEmpty,
        });
      }
    }

    // Handle Bomb Plant / Defuse interaction (F key)
    this.handleBombInteract(p, input, dt);

    // Movement & collision (with obstacle vaulting / mantling!)
    const moveRes = movePlayer(this.map, p, input, wStats, dt, frozen);
    if (moveRes.startedVault) {
      p.equipTimer = Math.max(p.equipTimer, MATCH_RULES.VAULT_DURATION);
      this.pendingEvents.push({
        type: 'vault',
        playerId: p.id,
        pos: { ...p.pos },
      });
    }
    p.callout = getCalloutAt(this.map, p.pos);

    // Footstep sound generation (Silent-Walk is nearly inaudible!)
    if (moveRes.movedDist > 0 && p.onGround) {
      const acc = (this.footstepDist.get(p.id) ?? 0) + moveRes.movedDist;
      const stride = p.isSprinting ? 2.15 : 1.75;
      if (acc >= stride) {
        this.footstepDist.set(p.id, acc - stride);
        const volume = p.isSprinting ? 1.0 : p.isWalking ? 0.12 : 0.62;
        const soundRadius = p.isSprinting ? 26.0 : p.isWalking ? 3.0 : 14.5;
        this.pendingEvents.push({
          type: 'footstep',
          playerId: p.id,
          pos: { ...p.pos },
          surface: p.surface,
          volume,
          soundRadius,
          team: p.team,
        });
        if (!p.isWalking) {
          this.recentSounds.push({
            pos: { ...p.pos },
            radius: soundRadius,
            team: p.team,
            time: this.simTime,
            kind: 'footstep',
          });
        }
      } else {
        this.footstepDist.set(p.id, acc);
      }
    }
    if (moveRes.landedHard) {
      this.pendingEvents.push({
        type: 'footstep',
        playerId: p.id,
        pos: { ...p.pos },
        surface: p.surface,
        volume: 1.0,
        soundRadius: 22,
        team: p.team,
      });
      this.recentSounds.push({
        pos: { ...p.pos },
        radius: 22,
        team: p.team,
        time: this.simTime,
        kind: 'footstep',
      });
    }

    // Firing / Throwing Grenades
    if (
      !frozen &&
      !p.isPlanting &&
      !p.isDefusing &&
      p.equipTimer <= 0 &&
      p.reloadTimer <= 0 &&
      p.sprintToFireTimer <= 0 &&
      !p.isSprinting
    ) {
      if (p.activeSlot === 4 || p.activeSlot === 5) {
        if (input.fireJustPressed) {
          this.throwGrenade(p, p.activeSlot === 4 ? 0 : 1, Boolean(input.throwUnderhand));
        }
      } else {
        const wantsShoot =
          wStats.fireMode === 'auto' ? input.fire : input.fireJustPressed;
        if (wantsShoot && p.fireCooldown <= 0) {
          this.fireWeapon(p, wStats);
        }
      }
    }
  }

  private handleBombInteract(p: PlayerState, input: PlayerInput, dt: number): void {
    if (this.mode !== 'bomb_defuse') return;

    // 1. Planting (Attacker with bomb inside Site A or B)
    if (
      p.team === 'attack' &&
      p.hasBomb &&
      this.phase === 'live' &&
      this.bomb.status === 'carried' &&
      input.interact &&
      p.onGround
    ) {
      const site = this.map.bombsites.find(
        (s) =>
          p.pos.x >= s.min.x &&
          p.pos.x <= s.max.x &&
          p.pos.y >= s.min.y - 0.3 &&
          p.pos.y <= s.max.y &&
          p.pos.z >= s.min.z &&
          p.pos.z <= s.max.z
      );
      if (site) {
        p.isPlanting = true;
        this.bomb.plantProgress += dt / MATCH_RULES.BOMB_PLANT_TIME;
        p.interactProgress = clamp(this.bomb.plantProgress, 0, 1);
        if (this.bomb.plantProgress >= 1) {
          p.isPlanting = false;
          p.hasBomb = false;
          p.interactProgress = 0;
          this.bomb.status = 'planted';
          this.bomb.carrierId = null;
          this.bomb.site = site.id;
          this.bomb.pos = { x: p.pos.x, y: p.pos.y, z: p.pos.z };
          this.bomb.plantProgress = 0;
          this.bomb.fuseTimer = MATCH_RULES.BOMB_FUSE_TIME;
          this.phase = 'bomb_planted';
          this.phaseTimer = MATCH_RULES.BOMB_FUSE_TIME;
          this.pendingEvents.push({
            type: 'bomb_planted',
            site: site.id,
            pos: { ...this.bomb.pos },
          });
          this.pushRadio('SYSTEM', 'attack', `Bombe auf Site ${site.id} platziert!`);
          this.pushRadio('SYSTEM', 'defense', `ALARM: Bombe auf Site ${site.id} (${site.floor === 1 ? '1. OG' : 'EG'})!`);
        }
        return;
      }
    }
    if (p.isPlanting) {
      p.isPlanting = false;
      p.interactProgress = 0;
      this.bomb.plantProgress = 0;
    }

    // 2. Defusing (Defender near planted bomb — 5.0s UNBROKEN without checkpoint!)
    if (
      p.team === 'defense' &&
      this.phase === 'bomb_planted' &&
      this.bomb.status === 'planted' &&
      input.interact &&
      vec3Dist(p.pos, this.bomb.pos) <= 2.4 &&
      (!this.bomb.defuserId || this.bomb.defuserId === p.id)
    ) {
      p.isDefusing = true;
      this.bomb.defuserId = p.id;
      this.bomb.defuseProgress += dt / MATCH_RULES.BOMB_DEFUSE_TIME;
      p.interactProgress = clamp(this.bomb.defuseProgress, 0, 1);
      if (this.bomb.defuseProgress >= 1) {
        p.isDefusing = false;
        p.interactProgress = 0;
        this.bomb.status = 'defused';
        this.bomb.defuserId = null;
        this.pendingEvents.push({
          type: 'bomb_defused',
          pos: { ...this.bomb.pos },
        });
        this.endRound('defense', `Bombe auf Site ${this.bomb.site ?? ''} entschärft!`);
      }
      return;
    }
    if (p.isDefusing) {
      p.isDefusing = false;
      p.interactProgress = 0;
      if (this.bomb.defuserId === p.id) {
        this.bomb.defuserId = null;
        // Hardcore CS rule: NO 50% checkpoint — releasing F resets defuse progress to 0!
        this.bomb.defuseProgress = 0;
      }
    }
  }

  private getRewoundPoses(shooterId: string): HitboxPose[] {
    const rewindMs = this.lagRewindMs.get(shooterId) ?? 0;
    if (rewindMs > 8 && this.poseHistory.length > 0) {
      const targetTime = this.simTime - rewindMs / 1000;
      let closest = this.poseHistory[this.poseHistory.length - 1];
      let bestDiff = Infinity;
      for (const frame of this.poseHistory) {
        const d = Math.abs(frame.time - targetTime);
        if (d < bestDiff) {
          bestDiff = d;
          closest = frame;
        }
      }
      // Keep current alive status so dead players can't be double-killed
      const aliveMap = new Map(this.players.map((p) => [p.id, p.alive]));
      return closest.poses.map((pose) => ({
        ...pose,
        alive: aliveMap.get(pose.id) ?? false,
      }));
    }
    return this.players.map((p) => ({
      id: p.id,
      alive: p.alive,
      pos: p.pos,
      yaw: p.yaw,
      crouchAmount: p.crouchAmount,
      leanAmount: p.leanAmount,
    }));
  }

  private fireWeapon(p: PlayerState, w: EffectiveWeaponStats): void {
    // Ammo check (empty click triggers full dry reload with bolt-rack!)
    if (p.activeSlot === 1) {
      if (p.primaryAmmo <= 0) {
        if (p.primaryReserve > 0 || this.mode === 'shooting_range') {
          const dur = Number((w.reloadTime * 1.08).toFixed(3));
          p.reloadTimer = dur;
          p.reloadDuration = dur;
          p.isEmptyReload = true;
          this.pendingEvents.push({
            type: 'reload',
            playerId: p.id,
            pos: { ...p.pos },
            weaponId: w.id,
            isEmpty: true,
          });
        }
        return;
      }
      p.primaryAmmo--;
    } else if (p.activeSlot === 2) {
      if (p.secondaryAmmo <= 0) {
        if (p.secondaryReserve > 0 || this.mode === 'shooting_range') {
          const dur = Number((w.reloadTime * 1.08).toFixed(3));
          p.reloadTimer = dur;
          p.reloadDuration = dur;
          p.isEmptyReload = true;
          this.pendingEvents.push({
            type: 'reload',
            playerId: p.id,
            pos: { ...p.pos },
            weaponId: w.id,
            isEmpty: true,
          });
        }
        return;
      }
      p.secondaryAmmo--;
    }

    p.fireCooldown = 60 / w.rpm;
    const eye = getPlayerEyePosition(p);
    const maxDist = w.fireMode === 'melee' ? 2.3 : 110;
    const horizSpeed = Math.hypot(p.vel.x, p.vel.z);
    const speedRatio = clamp(horizSpeed / Math.max(1, w.moveSpeed), 0, 1.3);

    // Valorant-hybrid spread calculation (crisp standing hipfire + razor-sharp ADS + harsh move/air penalty)
    const baseSpread =
      w.hipfireSpread * (1 - p.adsAmount) + w.adsSpread * p.adsAmount;
    const crouchBonus = p.crouchAmount > 0.5 ? 0.72 : 1.0;
    const movePen = w.moveSpreadPenalty * speedRatio * (p.isWalking ? 0.35 : 1.0);
    const airPen = p.onGround ? 0 : w.airSpreadPenalty;
    const burstPen = Math.max(0, p.burstCount - 2) * 0.0065;
    const totalSpread = (baseSpread + movePen + airPen + burstPen) * crouchBonus;

    const poses = this.getRewoundPoses(p.id);
    const pellets = w.pellets;
    let representativeEnd: Vec3 = {
      x: eye.x,
      y: eye.y,
      z: eye.z - 10,
    };

    for (let i = 0; i < pellets; i++) {
      // Spread angle around aim + active recoil offset
      const sy = (this.rng() - 0.5) * 2 * totalSpread;
      const sp = (this.rng() - 0.5) * 2 * totalSpread;
      const shotYaw = p.yaw + p.recoilYaw + sy;
      const shotPitch = clamp(p.pitch + p.recoilPitch + sp, -1.48, 1.48);
      const dir = aimDirection(shotYaw, shotPitch);

      // 1. Trace world geometry with Material Wallbangs!
      const worldRes = raycastWorldWithWallbangs(
        this.allBoxes,
        eye,
        dir,
        maxDist,
        w.wallbangPower
      );
      representativeEnd = worldRes.stopPoint;

      // 2. Trace players up to worldRes.stopDist
      const playerHit = raycastPlayers(eye, dir, worldRes.stopDist, poses, p.id);

      // 3. Trace shooting range targets up to worldRes.stopDist
      const targetHit =
        this.mode === 'shooting_range'
          ? raycastShootingTargets(eye, dir, worldRes.stopDist, this.targets)
          : null;

      // Determine wallbang damage multiplier at a given distance
      const wallbangAt = (dist: number): { mult: number; isWallbang: boolean } => {
        let mult = 1.0;
        let wb = false;
        for (const imp of worldRes.impacts) {
          if (imp.dist < dist && imp.penetrated) {
            mult = imp.damageMultiplierAfter;
            wb = true;
          }
        }
        return { mult, isWallbang: wb };
      };

      // Emit world surface impacts that happen BEFORE the final hit
      const finalHitDist = Math.min(
        playerHit ? playerHit.dist : Infinity,
        targetHit ? targetHit.dist : Infinity,
        worldRes.stopDist
      );
      for (const imp of worldRes.impacts) {
        if (imp.dist <= finalHitDist + 0.02) {
          this.pendingEvents.push({
            type: 'impact',
            pos: imp.point,
            normal: imp.normal,
            material: imp.material,
            wallbang: imp.penetrated,
          });
        }
      }

      if (playerHit && (!targetHit || playerHit.dist <= targetHit.dist)) {
        representativeEnd = playerHit.point;
        const wb = wallbangAt(playerHit.dist);
        this.applyBulletDamageToPlayer(
          p,
          playerHit.playerId,
          w,
          playerHit.zone,
          playerHit.dist,
          playerHit.point,
          wb.mult,
          wb.isWallbang
        );
      } else if (targetHit) {
        representativeEnd = targetHit.point;
        const wb = wallbangAt(targetHit.dist);
        this.applyBulletDamageToTarget(
          targetHit.target,
          w,
          targetHit.zone,
          targetHit.dist,
          targetHit.point,
          wb.mult,
          wb.isWallbang
        );
      }
    }

    // Apply recoil kick
    const crouchRec = p.crouchAmount > 0.5 ? 0.78 : 1.0;
    const adsRec = p.adsAmount > 0.5 ? 0.85 : 1.0;
    p.recoilPitch = Math.min(0.24, p.recoilPitch + w.recoilVertical * crouchRec * adsRec);
    p.recoilYaw = clamp(
      p.recoilYaw + (this.rng() - 0.5) * 2 * w.recoilHorizontal * crouchRec,
      -0.14,
      0.14
    );
    p.burstCount = Math.min(12, p.burstCount + 1);

    // Emit shot sound & tracer event (suppressors cut soundRadius & remove tracers!)
    this.pendingEvents.push({
      type: 'shot',
      playerId: p.id,
      weaponId: w.id,
      origin: eye,
      endPoint: representativeEnd,
      suppressed: w.suppressed,
      soundRadius: w.soundRadius,
      tracer: w.hasTracers && w.fireMode !== 'melee',
      team: p.team,
    });

    if (w.fireMode !== 'melee') {
      this.recentSounds.push({
        pos: { ...p.pos },
        radius: w.soundRadius,
        team: p.team,
        time: this.simTime,
        kind: 'shot',
      });
    }
  }

  private computeDamageForZone(
    w: EffectiveWeaponStats,
    zone: HitZone,
    dist: number,
    wallbangMult: number
  ): number {
    let base =
      zone === 'head'
        ? w.damageHead
        : zone === 'body'
          ? w.damageBody
          : zone === 'arms'
            ? Math.round(w.damageBody * 0.84)
            : w.damageLegs;
    if (dist > w.falloffStart) {
      const t = clamp(
        (dist - w.falloffStart) / Math.max(1, w.falloffEnd - w.falloffStart),
        0,
        1
      );
      base *= 1 - t * (1 - w.minDamageMult);
    }
    return Math.max(1, Math.round(base * wallbangMult));
  }

  private applyBulletDamageToPlayer(
    shooter: PlayerState,
    victimId: string,
    w: EffectiveWeaponStats,
    zone: HitZone,
    dist: number,
    hitPoint: Vec3,
    wallbangMult: number,
    isWallbang: boolean
  ): void {
    const victim = this.players.find((x) => x.id === victimId);
    if (!victim || !victim.alive) return;

    let dmg = this.computeDamageForZone(w, zone, dist, wallbangMult);

    // Knife backstab bonus
    if (w.id === 'knife') {
      const sFwd = aimDirection(shooter.yaw, 0);
      const vFwd = aimDirection(victim.yaw, 0);
      if (sFwd.x * vFwd.x + sFwd.z * vFwd.z > 0.4) {
        dmg = 180;
      }
    }

    // Hardcore Friendly Fire (35% damage on teammates!)
    const isTeamkill = shooter.team === victim.team;
    if (isTeamkill) {
      dmg = Math.max(1, Math.round(dmg * MATCH_RULES.FRIENDLY_FIRE_MULT));
    }

    const shotDir = vec3Norm(vec3Sub(hitPoint, getPlayerEyePosition(shooter)));
    this.applyDamage(
      shooter,
      victim,
      dmg,
      w.id,
      zone === 'head',
      isWallbang,
      hitPoint,
      zone,
      shotDir
    );
  }

  private applyBulletDamageToTarget(
    target: ShootingTarget,
    w: EffectiveWeaponStats,
    zone: HitZone,
    dist: number,
    hitPoint: Vec3,
    wallbangMult: number,
    isWallbang: boolean
  ): void {
    const dmg = this.computeDamageForZone(w, zone, dist, wallbangMult);
    target.hp = Math.max(0, target.hp - dmg);
    target.lastHitDamage = dmg;
    target.lastHitZone = zone;
    target.lastWallbang = isWallbang;
    target.hitFlashTimer = 0.35;
    if (target.hp <= 0) {
      target.respawnTimer = 2.0;
    }
    this.pendingEvents.push({
      type: 'target_hit',
      targetId: target.id,
      damage: dmg,
      zone,
      wallbang: isWallbang,
      pos: hitPoint,
    });
  }

  private applyDamage(
    attacker: PlayerState | null,
    victim: PlayerState,
    damage: number,
    weaponId: WeaponId | GrenadeType | 'bomb',
    headshot: boolean,
    wallbang: boolean,
    hitPoint: Vec3,
    zone: HitZone = 'body',
    shotDir: Vec3 = { x: 0, y: 0.15, z: -1 }
  ): void {
    if (!victim.alive || damage <= 0) return;
    // 3.0s Spawn Protection: complete damage immunity against enemy fire, explosives & fire!
    if (victim.spawnProtectionTimer > 0) return;

    // Tactical Ballistic Armor absorbs 50% on Helmet (head) & Plate Carrier (body); arms & legs bypass plates!
    let armorDamage = 0;
    let hpDamage = damage;
    if (victim.armor > 0 && zone !== 'legs' && zone !== 'arms') {
      armorDamage = Math.min(
        victim.armor,
        Math.round(damage * MATCH_RULES.ARMOR_ABSORB_RATIO)
      );
      hpDamage = Math.max(1, damage - armorDamage);
      victim.armor = Math.max(0, victim.armor - armorDamage);
    }

    victim.hp = Math.max(0, victim.hp - hpDamage);
    victim.flinchTimer = zone === 'head' ? 0.18 : 0.13;
    victim.lastHitZone = zone;

    const totalDamage = hpDamage + armorDamage;
    if (attacker && attacker.team !== victim.team) {
      attacker.damageDealt += totalDamage;
    }

    const killed = victim.hp <= 0;

    // Emit detailed damage feedback event (floating damage numbers, hitmarker, directional hit arc, combat recap)
    this.pendingEvents.push({
      type: 'player_damage',
      attackerId: attacker?.id ?? null,
      attackerName: attacker?.name ?? 'UMGEBUNG',
      attackerPos: attacker ? { ...attacker.pos } : null,
      victimId: victim.id,
      victimName: victim.name,
      weaponId,
      damage: hpDamage,
      armorDamage,
      totalDamage,
      remainingHp: victim.hp,
      remainingArmor: victim.armor,
      zone,
      headshot,
      wallbang,
      killed,
      pos: { ...hitPoint },
    });

    this.pendingEvents.push({
      type: 'blood',
      pos: hitPoint,
      dir: shotDir,
      damage: totalDamage,
      headshot,
      zone,
      armored: armorDamage > 0,
      victimId: victim.id,
    });

    if (killed) {
      victim.alive = false;
      victim.deathDir = { ...shotDir };
      victim.deathTime = this.simTime;
      if (this.mode === 'team_deathmatch') {
        victim.respawnTimer = MATCH_RULES.TDM_RESPAWN_TIME;
      }
      const proxyBotId = this.takenOverBotIds.get(victim.id);
      const proxyBot = proxyBotId
        ? this.players.find((x) => x.id === proxyBotId)
        : null;
      if (proxyBot) {
        proxyBot.deaths++;
      } else {
        victim.deaths++;
      }
      victim.isPlanting = false;
      victim.isDefusing = false;
      victim.interactProgress = 0;

      // Drop bomb if carrier dies (settle cleanly toward walkable floor beneath carrier)
      if (victim.hasBomb && this.bomb.status === 'carried') {
        victim.hasBomb = false;
        this.bomb.status = 'dropped';
        this.bomb.carrierId = null;
        const sup = findGroundSupport(
          this.map,
          victim.pos.x,
          victim.pos.y,
          victim.pos.z,
          0.25,
          0.35
        );
        this.bomb.pos = {
          x: victim.pos.x,
          y: sup ? sup.groundY : victim.pos.y,
          z: victim.pos.z,
        };
        this.pushRadio('SYSTEM', 'attack', `Bombe gefallen: ${victim.callout}!`);
      }
      if (this.bomb.defuserId === victim.id) {
        this.bomb.defuserId = null;
        this.bomb.defuseProgress = 0;
      }

      const teamkill = Boolean(attacker && attacker.team === victim.team && attacker.id !== victim.id);
      if (attacker) {
        if (teamkill) {
          attacker.kills = Math.max(0, attacker.kills - 1);
        } else if (attacker.id !== victim.id) {
          attacker.kills++;
          if (headshot) attacker.headshots++;
          if (this.mode === 'team_deathmatch') {
            if (attacker.team === 'attack') this.scoreAttack++;
            else this.scoreDefense++;
          }
        }
      }

      this.killFeed.unshift({
        id: `kf_${this.entityCounter++}`,
        killerId: attacker?.id ?? 'world',
        killerName: attacker?.name ?? 'UMGEBUNG',
        killerTeam: attacker?.team ?? victim.team,
        victimId: victim.id,
        victimName: victim.name,
        victimTeam: victim.team,
        weaponId,
        headshot,
        wallbang,
        teamkill,
        timestamp: this.simTime,
      });
      if (this.killFeed.length > 6) this.killFeed.pop();
    }
  }

  private throwGrenade(p: PlayerState, slotIdx: 0 | 1, underhand: boolean): void {
    if (p.grenadeCounts[slotIdx] <= 0) return;
    const gType = p.loadout.grenades[slotIdx];
    p.grenadeCounts[slotIdx]--;

    if (this.mode === 'shooting_range') {
      this.rangeGrenadeRefillTimers.set(`${p.id}_${slotIdx}`, 3.0);
    }

    const eye = getPlayerEyePosition(p);
    const dir = aimDirection(p.yaw, p.pitch);
    const speed = underhand ? 9.5 : 17.5;
    const g: ActiveGrenade = {
      id: `gr_${this.entityCounter++}`,
      type: gType,
      ownerId: p.id,
      ownerTeam: p.team,
      pos: {
        x: eye.x + dir.x * 0.45,
        y: eye.y + dir.y * 0.45,
        z: eye.z + dir.z * 0.45,
      },
      vel: {
        x: dir.x * speed + p.vel.x * 0.3,
        y: dir.y * speed + (underhand ? 2.2 : 3.4),
        z: dir.z * speed + p.vel.z * 0.3,
      },
      fuseTimer: gType === 'flash' ? 1.45 : gType === 'he' ? 1.85 : gType === 'smoke' ? 2.1 : 3.2,
      bounces: 0,
    };
    this.grenades.push(g);

    // Switch back to primary cleanly
    p.activeSlot = 1;
    p.equipTimer = 0.25;
  }

  private stepBomb(dt: number): void {
    if (this.mode !== 'bomb_defuse') return;
    if (this.bomb.status === 'carried' && this.bomb.carrierId) {
      const carrier = this.players.find((p) => p.id === this.bomb.carrierId);
      if (carrier && carrier.alive) {
        this.bomb.pos = { ...carrier.pos };
      }
    } else if (this.bomb.status === 'dropped') {
      // Settle dropped bomb smoothly onto the floor/stair beneath it if dropped mid-air
      const sup = findGroundSupport(
        this.map,
        this.bomb.pos.x,
        this.bomb.pos.y,
        this.bomb.pos.z,
        0.25,
        0.35
      );
      if (sup && this.bomb.pos.y > sup.groundY) {
        this.bomb.pos.y = Math.max(sup.groundY, this.bomb.pos.y - 12 * dt);
      }

      // Allow any alive attacker walking over the dropped bomb to pick it up!
      for (const p of this.players) {
        if (
          p.alive &&
          p.team === 'attack' &&
          Math.hypot(p.pos.x - this.bomb.pos.x, p.pos.z - this.bomb.pos.z) < 1.3 &&
          Math.abs(p.pos.y - this.bomb.pos.y) < 1.65
        ) {
          p.hasBomb = true;
          this.bomb.status = 'carried';
          this.bomb.carrierId = p.id;
          this.pushRadio(p.name, 'attack', 'Habe die Bombe aufgenommen.');
          break;
        }
      }
    }
  }

  private stepGrenades(dt: number): void {
    const remaining: ActiveGrenade[] = [];
    for (const g of this.grenades) {
      g.fuseTimer -= dt;
      g.vel.y -= MATCH_RULES.GRAVITY * 0.85 * dt;

      const stepVec = { x: g.vel.x * dt, y: g.vel.y * dt, z: g.vel.z * dt };
      const dist = vec3Len(stepVec);
      let hitFloor = false;

      if (dist > 0.001) {
        const dir = vec3Norm(stepVec);
        let closestDist = dist + 0.12;
        let hitNormal: Vec3 | null = null;
        let hitPoint: Vec3 | null = null;
        for (const b of this.allBoxes) {
          if (b.visualOnly) continue;
          const h = raycastAABB(g.pos, dir, closestDist, b);
          if (h && h.dist < closestDist) {
            closestDist = h.dist;
            hitNormal = h.normal;
            hitPoint = h.point;
          }
        }
        if (hitNormal && hitPoint) {
          const safeTravel = Math.max(0, closestDist - 0.06);
          g.pos = {
            x: g.pos.x + dir.x * safeTravel + hitNormal.x * 0.03,
            y: g.pos.y + dir.y * safeTravel + hitNormal.y * 0.03,
            z: g.pos.z + dir.z * safeTravel + hitNormal.z * 0.03,
          };
          // Prevent corner bounce tunneling into an adjacent perpendicular wall
          const rPad = 0.05;
          for (const b of this.allBoxes) {
            if (b.visualOnly) continue;
            if (
              g.pos.x > b.min.x - rPad &&
              g.pos.x < b.max.x + rPad &&
              g.pos.y > b.min.y - rPad &&
              g.pos.y < b.max.y + rPad &&
              g.pos.z > b.min.z - rPad &&
              g.pos.z < b.max.z + rPad
            ) {
              const penLeft = g.pos.x - (b.min.x - rPad);
              const penRight = b.max.x + rPad - g.pos.x;
              const penDown = g.pos.y - (b.min.y - rPad);
              const penUp = b.max.y + rPad - g.pos.y;
              const penBack = g.pos.z - (b.min.z - rPad);
              const penFront = b.max.z + rPad - g.pos.z;
              const minPen = Math.min(penLeft, penRight, penDown, penUp, penBack, penFront);
              if (minPen === penLeft) g.pos.x = b.min.x - rPad - 0.005;
              else if (minPen === penRight) g.pos.x = b.max.x + rPad + 0.005;
              else if (minPen === penUp) {
                g.pos.y = b.max.y + rPad + 0.005;
                hitFloor = true;
              } else if (minPen === penDown) g.pos.y = b.min.y - rPad - 0.005;
              else if (minPen === penBack) g.pos.z = b.min.z - rPad - 0.005;
              else g.pos.z = b.max.z + rPad + 0.005;
            }
          }
          const dot = g.vel.x * hitNormal.x + g.vel.y * hitNormal.y + g.vel.z * hitNormal.z;
          g.vel.x = (g.vel.x - 2 * dot * hitNormal.x) * 0.56;
          g.vel.y = (g.vel.y - 2 * dot * hitNormal.y) * 0.45;
          g.vel.z = (g.vel.z - 2 * dot * hitNormal.z) * 0.56;
          g.bounces++;
          if (hitNormal.y > 0.6) hitFloor = true;
          this.pendingEvents.push({
            type: 'grenade_bounce',
            pos: { ...g.pos },
            grenadeType: g.type,
          });
        } else {
          g.pos.x += stepVec.x;
          g.pos.y += stepVec.y;
          g.pos.z += stepVec.z;
        }
      }

      const detonateMolotov = g.type === 'molotov' && hitFloor;
      const detonateSmoke = g.type === 'smoke' && g.bounces >= 2 && vec3Len(g.vel) < 2.2;
      if (g.fuseTimer <= 0 || detonateMolotov || detonateSmoke) {
        this.detonateGrenade(g);
      } else {
        remaining.push(g);
      }
    }
    this.grenades = remaining;
  }

  private detonateGrenade(g: ActiveGrenade): void {
    const owner = this.players.find((p) => p.id === g.ownerId) ?? null;

    if (g.type === 'smoke') {
      this.smokes.push({
        id: `sm_${this.entityCounter++}`,
        pos: { x: g.pos.x, y: g.pos.y + 1.2, z: g.pos.z },
        radius: MATCH_RULES.SMOKE_RADIUS,
        remaining: MATCH_RULES.SMOKE_DURATION,
        maxDuration: MATCH_RULES.SMOKE_DURATION,
      });
      this.pendingEvents.push({ type: 'smoke_pop', pos: { ...g.pos } });
    } else if (g.type === 'flash') {
      this.pendingEvents.push({ type: 'flash_pop', pos: { ...g.pos } });
      // Blinds EVERY alive player (including teammates, self, and Bots!) with LOS
      for (const p of this.players) {
        if (!p.alive) continue;
        const eye = getPlayerEyePosition(p);
        const d = vec3Dist(eye, g.pos);
        if (d > MATCH_RULES.FLASH_MAX_RADIUS) continue;
        // Walls block flash (smokes do not completely block flash pop)
        if (!hasLineOfSight(this.allBoxes, eye, g.pos, [])) continue;
        const fwd = aimDirection(p.yaw, p.pitch);
        const toFlash = vec3Norm(vec3Sub(g.pos, eye));
        const facing = clamp(fwd.x * toFlash.x + fwd.y * toFlash.y + fwd.z * toFlash.z, -1, 1);
        const distFactor = clamp(1 - d / MATCH_RULES.FLASH_MAX_RADIUS, 0.25, 1);
        const angleFactor = facing > 0.25 ? 1.0 : facing > -0.2 ? 0.55 : 0.2;
        const intensity = clamp(distFactor * angleFactor * 1.35, 0, 1);
        p.flashIntensity = Math.max(p.flashIntensity, intensity);
      }
    } else if (g.type === 'he') {
      this.pendingEvents.push({ type: 'he_explode', pos: { ...g.pos } });
      this.recentSounds.push({
        pos: { ...g.pos },
        radius: 50,
        team: g.ownerTeam,
        time: this.simTime,
        kind: 'shot',
      });
      for (const p of this.players) {
        if (!p.alive) continue;
        const center = { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z };
        const d = vec3Dist(center, g.pos);
        if (d > MATCH_RULES.HE_RADIUS) continue;
        if (!hasLineOfSight(this.allBoxes, g.pos, center, [])) continue;
        let dmg = Math.round(MATCH_RULES.HE_MAX_DAMAGE * (1 - d / MATCH_RULES.HE_RADIUS));
        if (owner && p.team === owner.team) {
          dmg = Math.round(dmg * MATCH_RULES.FRIENDLY_FIRE_MULT);
        }
        this.applyDamage(owner, p, dmg, 'he', false, false, center);
      }
    } else if (g.type === 'molotov') {
      this.molotovs.push({
        id: `mol_${this.entityCounter++}`,
        ownerId: g.ownerId,
        ownerTeam: g.ownerTeam,
        pos: { ...g.pos },
        radius: MATCH_RULES.MOLOTOV_RADIUS,
        remaining: MATCH_RULES.MOLOTOV_DURATION,
      });
      this.pendingEvents.push({ type: 'molotov_ignite', pos: { ...g.pos } });
    }
  }

  private stepSmokesAndMolotovs(dt: number): void {
    this.smokes = this.smokes
      .map((s) => ({ ...s, remaining: s.remaining - dt }))
      .filter((s) => s.remaining > 0);

    this.molotovs = this.molotovs
      .map((m) => ({ ...m, remaining: m.remaining - dt }))
      .filter((m) => m.remaining > 0);

    this.molotovTickTimer -= dt;
    if (this.molotovTickTimer <= 0 && this.molotovs.length > 0) {
      this.molotovTickTimer = 0.25;
      for (const m of this.molotovs) {
        const owner = this.players.find((p) => p.id === m.ownerId) ?? null;
        for (const p of this.players) {
          if (!p.alive) continue;
          const horiz = Math.hypot(p.pos.x - m.pos.x, p.pos.z - m.pos.z);
          const dy = Math.abs(p.pos.y - m.pos.y);
          if (horiz <= m.radius && dy < 1.5) {
            let dmg = 9;
            if (owner && p.team === owner.team) {
              dmg = Math.max(2, Math.round(dmg * MATCH_RULES.FRIENDLY_FIRE_MULT));
            }
            this.applyDamage(owner, p, dmg, 'molotov', false, false, p.pos);
          }
        }
      }
    }
  }

  private stepShootingRange(dt: number): void {
    for (const t of this.targets) {
      t.hitFlashTimer = Math.max(0, t.hitFlashTimer - dt);
      if (t.respawnTimer > 0) {
        t.respawnTimer -= dt;
        if (t.respawnTimer <= 0) {
          t.respawnTimer = 0;
          t.hp = t.maxHp;
        }
      }
    }
    // Auto refill grenades on shooting range after 3 seconds
    for (const [key, timeLeft] of Array.from(this.rangeGrenadeRefillTimers.entries())) {
      const next = timeLeft - dt;
      if (next <= 0) {
        this.rangeGrenadeRefillTimers.delete(key);
        const idx = key.endsWith('_0') ? 0 : 1;
        const pid = key.slice(0, -2);
        const p = this.players.find((x) => x.id === pid);
        if (p) p.grenadeCounts[idx] = 1;
      } else {
        this.rangeGrenadeRefillTimers.set(key, next);
      }
    }
  }

  private pushRadio(senderName: string, team: TeamId, text: string): void {
    this.radioLog.unshift({
      id: `rad_${this.entityCounter++}`,
      senderName,
      team,
      text,
      timestamp: this.simTime,
    });
    if (this.radioLog.length > 8) this.radioLog.pop();
  }

  public getSnapshot(): WorldSnapshot {
    return {
      tick: this.tick,
      mode: this.mode,
      mapId: this.map.id,
      phase: this.phase,
      phaseTimer: this.phaseTimer,
      roundNumber: this.roundNumber,
      maxWins: MATCH_RULES.MAX_WINS,
      halftimeRound: MATCH_RULES.HALFTIME_ROUND,
      scoreAttack: this.scoreAttack,
      scoreDefense: this.scoreDefense,
      swappedSides: this.swappedSides,
      roundWinner: this.roundWinner,
      roundEndReason: this.roundEndReason,
      players: this.players.map((p) => ({
        ...p,
        pos: { ...p.pos },
        vel: { ...p.vel },
        loadout: {
          ...p.loadout,
          primaryAttachments: { ...p.loadout.primaryAttachments },
          secondaryAttachments: { ...p.loadout.secondaryAttachments },
          grenades: [...p.loadout.grenades] as [GrenadeType, GrenadeType],
        },
        grenadeCounts: [...p.grenadeCounts] as [number, number],
      })),
      bomb: { ...this.bomb, pos: { ...this.bomb.pos } },
      grenades: this.grenades.map((g) => ({
        ...g,
        pos: { ...g.pos },
        vel: { ...g.vel },
      })),
      smokes: this.smokes.map((s) => ({ ...s, pos: { ...s.pos } })),
      molotovs: this.molotovs.map((m) => ({ ...m, pos: { ...m.pos } })),
      targets: this.targets.map((t) => ({ ...t, pos: { ...t.pos } })),
      killFeed: this.killFeed.slice(0, 6),
      radioLog: this.radioLog.slice(0, 6),
      events: [...this.pendingEvents],
    };
  }
}
