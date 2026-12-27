import { getCalloutAt } from './maps.js';
import {
  aimDirection,
  clamp,
  getPlayerEyePosition,
  hasLineOfSight,
  raycastPlayers,
  vec3Dist,
  vec3Norm,
  vec3Sub,
} from './physics.js';
import type {
  ActiveGrenade,
  BombState,
  BotCommandType,
  BotDifficulty,
  GameMode,
  GrenadeType,
  MapBox,
  MapDefinition,
  MatchPhase,
  PlayerInput,
  PlayerLoadout,
  PlayerState,
  SmokeCloud,
  TeamId,
  Vec3,
  WaypointNode,
} from './types.js';
import { WEAPONS } from './weapons.js';

export interface BotDifficultyProfile {
  reactionTime: number;
  aimErrorRad: number;
  headshotBias: number;
  turnSpeedRad: number;
  burstLength: number;
  burstPause: number;
  utilityChance: number;
  hearingMultiplier: number;
  maxEngageDist: number;
}

export const BOT_PROFILES: Record<BotDifficulty, BotDifficultyProfile> = {
  recruit: {
    reactionTime: 0.72,
    aimErrorRad: 0.11,
    headshotBias: 0.06,
    turnSpeedRad: 4.4,
    burstLength: 3,
    burstPause: 0.68,
    utilityChance: 0.16,
    hearingMultiplier: 0.68,
    maxEngageDist: 32,
  },
  tactician: {
    reactionTime: 0.46,
    aimErrorRad: 0.062,
    headshotBias: 0.16,
    turnSpeedRad: 6.4,
    burstLength: 3,
    burstPause: 0.45,
    utilityChance: 0.48,
    hearingMultiplier: 0.95,
    maxEngageDist: 44,
  },
  elite: {
    reactionTime: 0.28,
    aimErrorRad: 0.032,
    headshotBias: 0.3,
    turnSpeedRad: 9.2,
    burstLength: 3,
    burstPause: 0.3,
    utilityChance: 0.76,
    hearingMultiplier: 1.12,
    maxEngageDist: 56,
  },
};

export interface SoundStimulus {
  pos: Vec3;
  radius: number;
  team: TeamId;
  time: number;
  kind: 'shot' | 'footstep';
}

export interface BotMemory {
  path: string[];
  pathIndex: number;
  goalNodeId: string | null;
  repathTimer: number;
  seenEnemyId: string | null;
  seenEnemyTime: number;
  lastKnownEnemyPos: Vec3 | null;
  lastHeardPos: Vec3 | null;
  lastHeardTime: number;
  burstShotsLeft: number;
  burstCooldown: number;
  strafeDir: -1 | 0 | 1;
  strafeTimer: number;
  utilityCooldown: number;
  calloutCooldown: number;
  role: 'site_a' | 'site_b' | 'mid_flex';
  assignedSite: 'A' | 'B';
  stuckTimer: number;
  lastPos: Vec3;
  desiredThrowSlot: 4 | 5 | null;
  coverRetreatTimer: number;
  coverNodeId: string | null;
  peekLeanDir: -1 | 0 | 1;
  peekTimer: number;
  lastHp: number;
  seq: number;
}

export function createBotLoadout(index: number, team: TeamId): PlayerLoadout {
  const configs: PlayerLoadout[] = [
    {
      primary: 'vanguard',
      primaryAttachments: {
        muzzle: 'compensator',
        optic: 'red_dot',
        underbarrel: 'vertical_grip',
        magazine: 'standard',
      },
      secondary: 'p900',
      secondaryAttachments: {
        muzzle: 'suppressor',
        optic: 'iron',
        underbarrel: 'none',
        magazine: 'standard',
      },
      grenades: ['smoke', 'flash'],
    },
    {
      primary: 'vector9',
      primaryAttachments: {
        muzzle: 'suppressor',
        optic: 'red_dot',
        underbarrel: 'angled_grip',
        magazine: 'extended',
      },
      secondary: 'p900',
      secondaryAttachments: {
        muzzle: 'none',
        optic: 'iron',
        underbarrel: 'none',
        magazine: 'fast_mag',
      },
      grenades: ['flash', 'he'],
    },
    {
      primary: team === 'defense' ? 'marksman' : 'breacher',
      primaryAttachments: {
        muzzle: team === 'defense' ? 'suppressor' : 'none',
        optic: team === 'defense' ? 'tactical_2x' : 'red_dot',
        underbarrel: team === 'defense' ? 'vertical_grip' : 'laser',
        magazine: 'fast_mag',
      },
      secondary: 'magnum',
      secondaryAttachments: {
        muzzle: 'none',
        optic: 'iron',
        underbarrel: 'none',
        magazine: 'standard',
      },
      grenades: ['smoke', 'molotov'],
    },
  ];
  return configs[index % configs.length];
}

export function createBotMemory(roleIndex: number, assignedSite: 'A' | 'B'): BotMemory {
  const roles: Array<BotMemory['role']> = ['site_a', 'site_b', 'mid_flex'];
  return {
    path: [],
    pathIndex: 0,
    goalNodeId: null,
    repathTimer: 0,
    seenEnemyId: null,
    seenEnemyTime: 0,
    lastKnownEnemyPos: null,
    lastHeardPos: null,
    lastHeardTime: -99,
    burstShotsLeft: 0,
    burstCooldown: 0,
    strafeDir: 0,
    strafeTimer: 0,
    utilityCooldown: 3.5 + roleIndex * 1.5,
    calloutCooldown: 0,
    role: roles[roleIndex % roles.length],
    assignedSite,
    stuckTimer: 0,
    lastPos: { x: 0, y: 0, z: 0 },
    desiredThrowSlot: null,
    coverRetreatTimer: 0,
    coverNodeId: null,
    peekLeanDir: 0,
    peekTimer: 0,
    lastHp: 150,
    seq: 0,
  };
}

export function findNearestWaypoint(map: MapDefinition, pos: Vec3): WaypointNode | null {
  let best: WaypointNode | null = null;
  let bestScore = Infinity;
  for (const wp of map.waypoints) {
    // Heavily penalize floor mismatches so bots don't pick a node through the ceiling!
    const dy = Math.abs(wp.pos.y - pos.y);
    const dHoriz = Math.hypot(wp.pos.x - pos.x, wp.pos.z - pos.z);
    const score = dHoriz + dy * 3.2;
    if (score < bestScore) {
      bestScore = score;
      best = wp;
    }
  }
  return best;
}

/** A* shortest 3D path on the map waypoint graph */
export function findWaypointPath(
  map: MapDefinition,
  startId: string,
  goalId: string
): string[] {
  if (startId === goalId) return [startId];
  const nodeById = new Map<string, WaypointNode>();
  for (const w of map.waypoints) nodeById.set(w.id, w);

  const start = nodeById.get(startId);
  const goal = nodeById.get(goalId);
  if (!start || !goal) return [];

  const open = new Set<string>([startId]);
  const cameFrom = new Map<string, string>();
  const gScore = new Map<string, number>([[startId, 0]]);
  const fScore = new Map<string, number>([[startId, vec3Dist(start.pos, goal.pos)]]);

  while (open.size > 0) {
    let current = '';
    let lowestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < lowestF) {
        lowestF = f;
        current = id;
      }
    }
    if (current === goalId) {
      const path: string[] = [current];
      let cur = current;
      while (cameFrom.has(cur)) {
        cur = cameFrom.get(cur)!;
        path.push(cur);
      }
      path.reverse();
      return path;
    }
    open.delete(current);
    const curNode = nodeById.get(current)!;
    const curG = gScore.get(current) ?? Infinity;
    for (const nbId of curNode.neighbors) {
      const nb = nodeById.get(nbId);
      if (!nb) continue;
      const tentativeG = curG + vec3Dist(curNode.pos, nb.pos);
      if (tentativeG < (gScore.get(nbId) ?? Infinity)) {
        cameFrom.set(nbId, current);
        gScore.set(nbId, tentativeG);
        fScore.set(nbId, tentativeG + vec3Dist(nb.pos, goal.pos));
        open.add(nbId);
      }
    }
  }
  return [];
}

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

function turnToward(current: number, target: number, maxDelta: number): number {
  const diff = normalizeAngle(target - current);
  if (Math.abs(diff) <= maxDelta) return target;
  return normalizeAngle(current + Math.sign(diff) * maxDelta);
}

export interface BotDecisionOutput {
  input: PlayerInput;
  calloutText?: string;
}

export function computeBotInput(params: {
  bot: PlayerState;
  mem: BotMemory;
  map: MapDefinition;
  allBoxes: MapBox[];
  players: PlayerState[];
  bomb: BombState;
  smokes: SmokeCloud[];
  grenades?: ActiveGrenade[];
  phase: MatchPhase;
  mode?: GameMode;
  simTime: number;
  dt: number;
  recentSounds: SoundStimulus[];
  teamCommand: { command: BotCommandType; issuerPos: Vec3; time: number } | null;
  rng: () => number;
}): BotDecisionOutput {
  const {
    bot,
    mem,
    map,
    allBoxes,
    players,
    bomb,
    smokes,
    phase,
    simTime,
    dt,
    recentSounds,
    teamCommand,
    rng,
  } = params;

  const diff = bot.botDifficulty ?? 'tactician';
  const prof = BOT_PROFILES[diff];
  mem.seq++;
  mem.repathTimer = Math.max(0, mem.repathTimer - dt);
  mem.burstCooldown = Math.max(0, mem.burstCooldown - dt);
  mem.strafeTimer = Math.max(0, mem.strafeTimer - dt);
  mem.utilityCooldown = Math.max(0, mem.utilityCooldown - dt);
  mem.calloutCooldown = Math.max(0, mem.calloutCooldown - dt);
  mem.coverRetreatTimer = Math.max(0, mem.coverRetreatTimer - dt);
  mem.peekTimer = Math.max(0, mem.peekTimer - dt);

  const hpDropped = Math.max(0, mem.lastHp - bot.hp);
  mem.lastHp = bot.hp;

  const baseInput: PlayerInput = {
    moveForward: 0,
    moveRight: 0,
    yaw: bot.yaw,
    pitch: bot.pitch,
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
    slot: 1,
    seq: mem.seq,
  };

  if (!bot.alive || phase === 'freeze' || phase === 'round_end' || phase === 'match_end') {
    return { input: baseInput };
  }

  let calloutText: string | undefined;
  const eye = getPlayerEyePosition(bot);
  const myFwd = aimDirection(bot.yaw, bot.pitch);

  // 1. HEARING — Process recent opposing sound stimuli (suppressors & silent walk matter!)
  for (const s of recentSounds) {
    if (s.team === bot.team) continue;
    const d = vec3Dist(bot.pos, s.pos);
    const effectiveRadius = s.radius * prof.hearingMultiplier;
    if (d <= effectiveRadius && s.time > mem.lastHeardTime) {
      mem.lastHeardPos = { ...s.pos };
      mem.lastHeardTime = s.time;
      if (mem.calloutCooldown <= 0 && s.kind === 'footstep' && d < 18) {
        calloutText = `Höre Schritte: ${getCalloutAt(map, s.pos)}!`;
        mem.calloutCooldown = 7.5;
      }
    }
  }

  // 2. VISION — Find closest visible alive enemy (blocked by walls AND SmokeClouds; disabled when flashed!)
  let visibleEnemy: PlayerState | null = null;
  let visibleEnemyDist = Infinity;
  const isBlinded = bot.flashIntensity > 0.28;

  if (!isBlinded) {
    for (const other of players) {
      if (!other.alive || other.team === bot.team) continue;
      const otherEye = getPlayerEyePosition(other);
      const d = vec3Dist(eye, otherEye);
      if (d > prof.maxEngageDist) continue;
      const dirTo = vec3Norm(vec3Sub(otherEye, eye));
      const dot = dirTo.x * myFwd.x + dirTo.y * myFwd.y + dirTo.z * myFwd.z;
      // 130-degree forward FOV (or 360 awareness if very close < 4m)
      if (dot < 0.25 && d > 4.2) continue;
      if (hasLineOfSight(allBoxes, eye, otherEye, smokes)) {
        if (d < visibleEnemyDist) {
          visibleEnemyDist = d;
          visibleEnemy = other;
        }
      }
    }
  }

  if (visibleEnemy) {
    if (mem.seenEnemyId !== visibleEnemy.id) {
      mem.seenEnemyId = visibleEnemy.id;
      mem.seenEnemyTime = simTime;
      if (mem.calloutCooldown <= 0) {
        calloutText = `Kontakt: ${getCalloutAt(map, visibleEnemy.pos)}!`;
        mem.calloutCooldown = 6.0;
      }
    }
    mem.lastKnownEnemyPos = { ...visibleEnemy.pos };
  } else {
    mem.seenEnemyId = null;
  }

  // Reload if empty or low and not currently fighting
  if (bot.activeSlot === 1 && bot.primaryAmmo === 0 && bot.primaryReserve > 0) {
    baseInput.reload = true;
  } else if (
    bot.activeSlot === 1 &&
    !visibleEnemy &&
    bot.primaryAmmo < 6 &&
    bot.primaryReserve > 0
  ) {
    baseInput.reload = true;
  } else if (bot.primaryAmmo === 0 && bot.primaryReserve === 0 && bot.secondaryAmmo > 0) {
    baseInput.slot = 2;
  }

  // 3. BLINDED BEHAVIOR — Retreat / inaccurate defensive burst
  if (isBlinded) {
    baseInput.moveForward = -0.8;
    baseInput.moveRight = mem.strafeDir || 1;
    baseInput.yaw = normalizeAngle(bot.yaw + dt * 1.4);
    return { input: baseInput };
  }

  // 3b. GRENADE EVASION — Actively dive/sprint away from incoming HE, Molotov & Flash grenades!
  if (params.grenades && params.grenades.length > 0 && diff !== 'recruit') {
    for (const gr of params.grenades) {
      if (gr.type === 'smoke') continue;
      const dg = vec3Dist(bot.pos, gr.pos);
      if (dg < 6.8 && Math.abs(gr.pos.y - bot.pos.y) < 2.6) {
        const away = vec3Norm(vec3Sub(bot.pos, gr.pos));
        const awayYaw = Math.atan2(-away.x, -away.z);
        baseInput.yaw = turnToward(bot.yaw, awayYaw, prof.turnSpeedRad * 1.35 * dt);
        baseInput.moveForward = 1.0;
        baseInput.sprint = true;
        if (mem.calloutCooldown <= 0 && gr.type === 'he') {
          calloutText = 'GRANATE! Deckung!';
          mem.calloutCooldown = 5.5;
        }
        return { input: baseInput, calloutText };
      }
    }
  }

  // 3c. TACTICAL COVER RETREAT & COVER-RELOAD — Duck behind LOS-blocking cover when reloading or suppressed!
  const needsCoverReload =
    bot.reloadTimer > 0.1 ||
    (bot.activeSlot === 1 && bot.primaryAmmo <= 4 && bot.primaryReserve > 0);
  const underHeavyFire =
    (hpDropped >= 18 || bot.flinchTimer > 0.01) && bot.hp < 85 && visibleEnemy !== null;
  if ((needsCoverReload || underHeavyFire) && diff !== 'recruit' && mem.coverRetreatTimer <= 0) {
    const threatPos = visibleEnemy ? getPlayerEyePosition(visibleEnemy) : mem.lastKnownEnemyPos;
    if (threatPos) {
      const coverWp = findNearestCoverWaypoint(map, allBoxes, smokes, bot.pos, threatPos);
      if (coverWp) {
        mem.coverNodeId = coverWp.id;
        mem.coverRetreatTimer = needsCoverReload ? 2.4 : 1.7;
      }
    }
  }
  if (mem.coverRetreatTimer > 0 && mem.coverNodeId) {
    const coverWp = map.waypoints.find((w) => w.id === mem.coverNodeId);
    if (coverWp) {
      const dCov = Math.hypot(coverWp.pos.x - bot.pos.x, coverWp.pos.z - bot.pos.z);
      if (dCov > 0.95) {
        const mv = vec3Sub(coverWp.pos, bot.pos);
        const mvYaw = Math.atan2(-mv.x, -mv.z);
        baseInput.yaw = turnToward(bot.yaw, mvYaw, prof.turnSpeedRad * 1.2 * dt);
        baseInput.moveForward = 1;
        baseInput.sprint = bot.reloadTimer <= 0;
        if (bot.activeSlot === 1 && bot.primaryAmmo < 8 && bot.primaryReserve > 0) {
          baseInput.reload = true;
        }
        return { input: baseInput, calloutText };
      } else {
        // Safely tucked behind cover — crouch & finish reload before re-peeking!
        baseInput.crouch = true;
        if (bot.activeSlot === 1 && bot.primaryAmmo < 10 && bot.primaryReserve > 0) {
          baseInput.reload = true;
        }
        if (bot.reloadTimer <= 0 && !needsCoverReload) {
          mem.coverRetreatTimer = 0;
        } else {
          return { input: baseInput, calloutText };
        }
      }
    }
  }

  // 4. OBJECTIVE INTERACTION (Plant / Defuse)
  if (bot.team === 'attack' && bot.hasBomb && bomb.status === 'carried' && !visibleEnemy) {
    for (const site of map.bombsites) {
      if (
        bot.pos.x >= site.min.x &&
        bot.pos.x <= site.max.x &&
        bot.pos.y >= site.min.y - 0.3 &&
        bot.pos.y <= site.max.y &&
        bot.pos.z >= site.min.z &&
        bot.pos.z <= site.max.z
      ) {
        baseInput.interact = true;
        baseInput.crouch = true;
        if (!bot.isPlanting && mem.calloutCooldown <= 0) {
          calloutText = `Lege Bombe auf Site ${site.id} – gebt Deckung!`;
          mem.calloutCooldown = 6.0;
        }
        return { input: baseInput, calloutText };
      }
    }
  }

  if (
    bot.team === 'defense' &&
    bomb.status === 'planted' &&
    !visibleEnemy &&
    vec3Dist(bot.pos, bomb.pos) < 2.25
  ) {
    // Check if another teammate is already defusing
    const otherDefusing = players.some(
      (p) => p.alive && p.team === 'defense' && p.id !== bot.id && p.isDefusing
    );
    if (!otherDefusing) {
      baseInput.interact = true;
      baseInput.crouch = true;
      if (!bot.isDefusing && mem.calloutCooldown <= 0) {
        calloutText = `Entschärfe auf Site ${bomb.site ?? '?'} – sichert die Treppen!`;
        mem.calloutCooldown = 6.0;
      }
      return { input: baseInput, calloutText };
    }
  }

  // 5. UTILITY USAGE (Smoke / Flash / HE / Molotov when enemy heard/known recently)
  if (
    !visibleEnemy &&
    mem.utilityCooldown <= 0 &&
    (mem.lastKnownEnemyPos || (mem.lastHeardPos && simTime - mem.lastHeardTime < 4.5))
  ) {
    const targetArea = mem.lastKnownEnemyPos ?? mem.lastHeardPos!;
    const dTarget = vec3Dist(bot.pos, targetArea);
    if (dTarget > 7 && dTarget < 24 && rng() < prof.utilityChance * dt * 2.5) {
      // Find available grenade slot (slot 4 = index 0, slot 5 = index 1)
      let useSlot: 4 | 5 | null = null;
      for (let gi = 0; gi < 2; gi++) {
        if (bot.grenadeCounts[gi] > 0) {
          const gType: GrenadeType = bot.loadout.grenades[gi];
          if (gType === 'flash' || gType === 'smoke' || gType === 'he' || gType === 'molotov') {
            useSlot = gi === 0 ? 4 : 5;
            break;
          }
        }
      }
      if (useSlot) {
        const toTgt = vec3Sub(
          { x: targetArea.x, y: targetArea.y + 1.8, z: targetArea.z },
          eye
        );
        const wantYaw = Math.atan2(-toTgt.x, -toTgt.z);
        const horiz = Math.hypot(toTgt.x, toTgt.z);
        const wantPitch = clamp(Math.atan2(toTgt.y + dTarget * 0.12, horiz), -0.4, 0.7);
        baseInput.slot = useSlot;
        baseInput.yaw = wantYaw;
        baseInput.pitch = wantPitch;
        if (bot.activeSlot === useSlot && bot.equipTimer <= 0.05) {
          baseInput.fire = true;
          baseInput.fireJustPressed = true;
          mem.utilityCooldown = 8.5;
          mem.desiredThrowSlot = null;
        } else {
          mem.desiredThrowSlot = useSlot;
        }
        return { input: baseInput };
      }
    }
  }
  if (mem.desiredThrowSlot) {
    const gi = mem.desiredThrowSlot === 4 ? 0 : 1;
    // Immediately abort grenade prep if an enemy enters LOS or slot is empty (prevents softlock!)
    if (visibleEnemy || bot.grenadeCounts[gi] <= 0) {
      mem.desiredThrowSlot = null;
      baseInput.slot = 1;
    } else {
      const targetArea = mem.lastKnownEnemyPos ?? mem.lastHeardPos;
      if (targetArea) {
        const dTarget = vec3Dist(bot.pos, targetArea);
        const toTgt = vec3Sub(
          { x: targetArea.x, y: targetArea.y + 1.8, z: targetArea.z },
          eye
        );
        const horiz = Math.max(0.1, Math.hypot(toTgt.x, toTgt.z));
        baseInput.yaw = Math.atan2(-toTgt.x, -toTgt.z);
        baseInput.pitch = clamp(Math.atan2(toTgt.y + dTarget * 0.12, horiz), -0.4, 0.7);
      }
      baseInput.slot = mem.desiredThrowSlot;
      if (bot.activeSlot === mem.desiredThrowSlot && bot.equipTimer <= 0.05) {
        baseInput.fire = true;
        baseInput.fireJustPressed = true;
        mem.desiredThrowSlot = null;
        mem.utilityCooldown = 8.5;
      }
      return { input: baseInput };
    }
  }

  // 6. COMBAT ENGAGEMENT (With Friendly-Fire Line-of-Fire Discipline!)
  if (visibleEnemy) {
    const enemyEye = getPlayerEyePosition(visibleEnemy);
    const aimHead = rng() < prof.headshotBias;
    const targetPoint: Vec3 = aimHead
      ? enemyEye
      : { x: enemyEye.x, y: enemyEye.y - 0.38, z: enemyEye.z };

    const toEnemy = vec3Sub(targetPoint, eye);
    const horiz = Math.max(0.001, Math.hypot(toEnemy.x, toEnemy.z));
    const idealYaw = Math.atan2(-toEnemy.x, -toEnemy.z);
    const idealPitch = clamp(Math.atan2(toEnemy.y, horiz), -1.3, 1.3);

    baseInput.yaw = turnToward(bot.yaw, idealYaw, prof.turnSpeedRad * dt);
    baseInput.pitch = clamp(
      bot.pitch + clamp(idealPitch - bot.pitch, -prof.turnSpeedRad * dt, prof.turnSpeedRad * dt),
      -1.3,
      1.3
    );

    const yawErr = Math.abs(normalizeAngle(idealYaw - baseInput.yaw));
    const pitchErr = Math.abs(idealPitch - baseInput.pitch);
    const reacted = simTime - mem.seenEnemyTime >= prof.reactionTime;

    // ADS at medium/long distance (valorant-hybrid feel)
    const wDef = WEAPONS[bot.activeSlot === 2 ? bot.loadout.secondary : bot.loadout.primary];
    if (visibleEnemyDist > 12 || wDef.isSniper) {
      baseInput.ads = true;
    }

    // Friendly fire check along aim ray!
    const aimDir = aimDirection(baseInput.yaw, baseInput.pitch);
    const teammates = players.filter((p) => p.alive && p.team === bot.team && p.id !== bot.id);
    const ffHit = raycastPlayers(
      eye,
      aimDir,
      visibleEnemyDist,
      teammates.map((t) => ({
        id: t.id,
        alive: t.alive,
        pos: t.pos,
        yaw: t.yaw,
        crouchAmount: t.crouchAmount,
        leanAmount: t.leanAmount,
      })),
      bot.id
    );

    if (ffHit) {
      // Teammate is blocking line of fire — strafe sideways and hold fire!
      baseInput.moveRight = mem.strafeDir || 1;
      baseInput.fire = false;
      return { input: baseInput, calloutText };
    }

    // Strafe between bursts or stop cleanly to shoot accurately + lean around nearby corner!
    if (mem.burstShotsLeft > 0) {
      // Stand still / crouch slightly during burst for precision
      baseInput.moveForward = 0;
      baseInput.moveRight = 0;
      if (visibleEnemyDist > 10 && diff !== 'recruit') baseInput.crouch = true;
      if (diff !== 'recruit' && mem.peekLeanDir !== 0) {
        baseInput.lean = mem.peekLeanDir;
      }
    } else {
      if (mem.strafeTimer <= 0) {
        mem.strafeDir = rng() < 0.5 ? -1 : 1;
        mem.strafeTimer = 0.45 + rng() * 0.45;
      }
      baseInput.moveRight = mem.strafeDir * 0.65;
      if (diff !== 'recruit' && visibleEnemyDist > 7) {
        baseInput.lean = mem.strafeDir;
      }
      if (wDef.id === 'breacher' && visibleEnemyDist > 8) {
        baseInput.moveForward = 0.8;
      }
    }

    const aimAligned = yawErr < prof.aimErrorRad + 0.055 && pitchErr < prof.aimErrorRad + 0.055;
    if (reacted && aimAligned) {
      if (mem.burstShotsLeft <= 0 && mem.burstCooldown <= 0) {
        mem.burstShotsLeft = prof.burstLength;
      }
      if (mem.burstShotsLeft > 0 && bot.fireCooldown <= 0.02) {
        // Human aim acquisition ramp: first 0.4s after spotting target starts slightly wider before tightening!
        const engageAge = Math.max(0, simTime - mem.seenEnemyTime - prof.reactionTime);
        const acquireSpread = engageAge < 0.4 ? (1 - engageAge / 0.4) * 0.055 : 0;
        const totalErr = prof.aimErrorRad + acquireSpread;
        const jitterY = (rng() - 0.5) * totalErr;
        const jitterP = (rng() - 0.5) * totalErr * 0.7;
        baseInput.yaw = normalizeAngle(idealYaw + jitterY);
        baseInput.pitch = clamp(idealPitch + jitterP, -1.3, 1.3);
        baseInput.fire = true;
        baseInput.fireJustPressed = true;
        mem.burstShotsLeft--;
        if (mem.burstShotsLeft <= 0) {
          mem.burstCooldown = prof.burstPause;
        }
      }
    }

    return { input: baseInput, calloutText };
  }

  // 7. TACTICAL NAVIGATION (A* over 2 Floors + 4 Staircases)
  const desiredGoalPos = pickTacticalGoal({
    bot,
    mem,
    map,
    bomb,
    mode: params.mode ?? 'bomb_defuse',
    simTime,
    teamCommand,
  });

  const goalNode = findNearestWaypoint(map, desiredGoalPos);
  const myNode = findNearestWaypoint(map, bot.pos);

  // Stuck detection
  const movedSinceLast = vec3Dist(bot.pos, mem.lastPos);
  if (movedSinceLast < 0.015) {
    mem.stuckTimer += dt;
  } else {
    mem.stuckTimer = 0;
  }
  mem.lastPos = { ...bot.pos };

  if (
    goalNode &&
    myNode &&
    (mem.goalNodeId !== goalNode.id || mem.repathTimer <= 0 || mem.stuckTimer > 1.3)
  ) {
    mem.path = findWaypointPath(map, myNode.id, goalNode.id);
    mem.pathIndex = mem.path.length > 1 ? 1 : 0;
    mem.goalNodeId = goalNode.id;
    mem.repathTimer = 1.6 + rng() * 0.6;
    if (mem.stuckTimer > 1.3) {
      baseInput.jump = true;
      mem.stuckTimer = 0;
    }
  }

  // Follow waypoint path
  const nodeById = new Map<string, WaypointNode>();
  for (const w of map.waypoints) nodeById.set(w.id, w);

  let navTarget: Vec3 = desiredGoalPos;
  if (mem.path.length > 0 && mem.pathIndex < mem.path.length) {
    const wp = nodeById.get(mem.path[mem.pathIndex]);
    if (wp) {
      navTarget = wp.pos;
      const dWp = Math.hypot(wp.pos.x - bot.pos.x, wp.pos.z - bot.pos.z);
      const dyWp = Math.abs(wp.pos.y - bot.pos.y);
      if (dWp < 1.35 && dyWp < 1.2) {
        if (mem.pathIndex < mem.path.length - 1) {
          mem.pathIndex++;
          const nextWp = nodeById.get(mem.path[mem.pathIndex]);
          if (nextWp) navTarget = nextWp.pos;
        }
      }
    }
  }

  const dToFinal = vec3Dist(bot.pos, desiredGoalPos);
  const holdingPosition =
    dToFinal < 2.2 &&
    !(bot.team === 'defense' && bomb.status === 'planted') &&
    !(bot.team === 'attack' && bot.hasBomb);

  if (holdingPosition) {
    // Hold tactical angle (toward last heard sound, or toward enemy spawn/stairs)
    let lookTarget: Vec3;
    if (mem.lastHeardPos && simTime - mem.lastHeardTime < 7.0) {
      lookTarget = { x: mem.lastHeardPos.x, y: mem.lastHeardPos.y + 1.4, z: mem.lastHeardPos.z };
    } else if (bomb.status === 'planted') {
      lookTarget = { x: bomb.pos.x, y: bomb.pos.y + 1.2, z: bomb.pos.z };
    } else {
      lookTarget =
        bot.team === 'defense'
          ? { x: 0, y: bot.pos.y + 1.4, z: 12 }
          : { x: 0, y: bot.pos.y + 1.4, z: -12 };
    }
    const toLook = vec3Sub(lookTarget, eye);
    const wantYaw = Math.atan2(-toLook.x, -toLook.z);
    baseInput.yaw = turnToward(bot.yaw, wantYaw, prof.turnSpeedRad * 0.7 * dt);
    baseInput.pitch = turnToward(bot.pitch, 0, 3.0 * dt);
    if (diff !== 'recruit') baseInput.crouch = true;
    return { input: baseInput, calloutText };
  }

  // Move toward navTarget
  const moveVec = vec3Sub(navTarget, bot.pos);
  const moveHoriz = Math.hypot(moveVec.x, moveVec.z);
  if (moveHoriz > 0.25) {
    const moveYaw = Math.atan2(-moveVec.x, -moveVec.z);
    // Look toward heard threat if close, else look along path
    let lookYaw = moveYaw;
    if (mem.lastHeardPos && simTime - mem.lastHeardTime < 4.5 && vec3Dist(bot.pos, mem.lastHeardPos) < 16) {
      const toH = vec3Sub(mem.lastHeardPos, eye);
      lookYaw = Math.atan2(-toH.x, -toH.z);
    }
    baseInput.yaw = turnToward(bot.yaw, lookYaw, prof.turnSpeedRad * dt);
    baseInput.pitch = turnToward(bot.pitch, clamp(moveVec.y * 0.1, -0.25, 0.25), 3.0 * dt);

    // Project world desired direction into local moveForward/moveRight relative to bot's facing yaw
    const fwdX = -Math.sin(baseInput.yaw);
    const fwdZ = -Math.cos(baseInput.yaw);
    const rX = Math.cos(baseInput.yaw);
    const rZ = -Math.sin(baseInput.yaw);
    const nx = moveVec.x / moveHoriz;
    const nz = moveVec.z / moveHoriz;
    baseInput.moveForward = clamp(nx * fwdX + nz * fwdZ, -1, 1);
    baseInput.moveRight = clamp(nx * rX + nz * rZ, -1, 1);

    // Decide Sprint vs Silent Walk:
    // Sprint when rotating urgently (bomb planted far away or early round far from enemies)
    // Walk silently when near a recently heard enemy!
    const heardClose =
      mem.lastHeardPos !== null &&
      simTime - mem.lastHeardTime < 5.0 &&
      vec3Dist(bot.pos, mem.lastHeardPos) < 15;
    if (heardClose && diff !== 'recruit') {
      baseInput.walk = true;
      // Tactical Corner-Peek Leaning when approaching a known/heard threat!
      if (mem.peekTimer <= 0) {
        mem.peekLeanDir = computeCornerPeekLean(allBoxes, eye, baseInput.yaw);
        mem.peekTimer = 0.45;
      }
      baseInput.lean = mem.peekLeanDir;
    } else if (
      baseInput.moveForward > 0.7 &&
      ((bomb.status === 'planted' && bot.team === 'defense' && vec3Dist(bot.pos, bomb.pos) > 10) ||
        dToFinal > 16)
    ) {
      baseInput.sprint = true;
    }
  }

  return { input: baseInput, calloutText };
}

/** Finds the closest same-floor waypoint that breaks Line-of-Sight from `threatEye` */
function findNearestCoverWaypoint(
  map: MapDefinition,
  allBoxes: MapBox[],
  smokes: SmokeCloud[],
  botPos: Vec3,
  threatEye: Vec3
): WaypointNode | null {
  let best: WaypointNode | null = null;
  let bestScore = Infinity;
  for (const wp of map.waypoints) {
    if (Math.abs(wp.pos.y - botPos.y) > 1.8) continue;
    const d = vec3Dist(botPos, wp.pos);
    if (d < 1.2 || d > 15.0) continue;
    const wpEye: Vec3 = { x: wp.pos.x, y: wp.pos.y + 1.15, z: wp.pos.z };
    if (!hasLineOfSight(allBoxes, wpEye, threatEye, smokes)) {
      const bonus = wp.tags?.includes('cover') ? -2.0 : 0;
      const score = d + bonus;
      if (score < bestScore) {
        bestScore = score;
        best = wp;
      }
    }
  }
  return best;
}

/** Probes left/right wall proximity ahead to lean realistically around corners */
function computeCornerPeekLean(allBoxes: MapBox[], eye: Vec3, yaw: number): -1 | 0 | 1 {
  const fwd = aimDirection(yaw, 0);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const leftTarget: Vec3 = {
    x: eye.x + fwd.x * 2.2 - rx * 1.1,
    y: eye.y,
    z: eye.z + fwd.z * 2.2 - rz * 1.1,
  };
  const rightTarget: Vec3 = {
    x: eye.x + fwd.x * 2.2 + rx * 1.1,
    y: eye.y,
    z: eye.z + fwd.z * 2.2 + rz * 1.1,
  };
  const leftClear = hasLineOfSight(allBoxes, eye, leftTarget);
  const rightClear = hasLineOfSight(allBoxes, eye, rightTarget);
  if (leftClear && !rightClear) return -1;
  if (rightClear && !leftClear) return 1;
  return 0;
}

function pickTacticalGoal(params: {
  bot: PlayerState;
  mem: BotMemory;
  map: MapDefinition;
  bomb: BombState;
  mode: GameMode;
  simTime: number;
  teamCommand: { command: BotCommandType; issuerPos: Vec3; time: number } | null;
}): Vec3 {
  const { bot, mem, map, bomb, mode, simTime, teamCommand } = params;
  const siteA = map.bombsites.find((s) => s.id === 'A')?.center ?? { x: -9.6, y: 4.4, z: -2.2 };
  const siteB = map.bombsites.find((s) => s.id === 'B')?.center ?? { x: 8.2, y: 0, z: -11.2 };

  // 1. Honor recent human team radio commands (valid for 22 seconds)
  if (teamCommand && simTime - teamCommand.time < 22) {
    if (teamCommand.command === 'follow') {
      return teamCommand.issuerPos;
    }
    if (teamCommand.command === 'attack_a') {
      return siteA;
    }
    if (teamCommand.command === 'attack_b') {
      return siteB;
    }
    if (teamCommand.command === 'hold') {
      return bot.pos;
    }
  }

  // 1b. In 5-minute Team Deathmatch, bots roam aggressively across Mid, Site A, Site B & recent sound contacts!
  if (mode === 'team_deathmatch') {
    if (mem.lastHeardPos && simTime - mem.lastHeardTime < 6.0) {
      return mem.lastHeardPos;
    }
    const patrolPoints: Vec3[] = [
      siteA,
      siteB,
      { x: 0, y: 0, z: 2.0 },
      { x: 0, y: 0, z: -6.0 },
    ];
    const seedOffset = bot.id.charCodeAt(bot.id.length - 1) || 1;
    const cycleIdx = Math.floor((simTime + seedOffset * 4.5) / 11) % patrolPoints.length;
    return patrolPoints[cycleIdx];
  }

  // 2. Bomb planted! Everyone converges on the planted bomb site
  if (bomb.status === 'planted') {
    if (bot.team === 'defense') {
      return bomb.pos;
    }
    // Attackers guard slightly offset from bomb
    return {
      x: bomb.pos.x + (mem.role === 'mid_flex' ? 3.0 : -2.5),
      y: bomb.pos.y,
      z: bomb.pos.z + (mem.role === 'site_a' ? 2.5 : -2.5),
    };
  }

  // 3. Dropped bomb — nearest attacker recovers it!
  if (bomb.status === 'dropped' && bot.team === 'attack') {
    return bomb.pos;
  }

  // 4. Attackers push assigned site (A = 1st Floor or B = Ground Floor)
  if (bot.team === 'attack') {
    if (mem.lastHeardPos && simTime - mem.lastHeardTime < 4.5 && !bot.hasBomb) {
      return mem.lastHeardPos;
    }
    return mem.assignedSite === 'A' ? siteA : siteB;
  }

  // 5. Defenders split across Site A (1st Floor), Site B (Ground Floor), and Upper Bridge/Mid
  if (mem.lastHeardPos && simTime - mem.lastHeardTime < 6.0 && mem.role === 'mid_flex') {
    return mem.lastHeardPos;
  }
  if (mem.role === 'site_a') {
    return { x: -10.5, y: 4.4, z: -4.5 }; // Hold Site A 1st Floor
  }
  if (mem.role === 'site_b') {
    return { x: 8.0, y: 0, z: -12.5 }; // Hold Site B Ground Floor
  }
  // Mid flex rotates between Upper Bridge / Catwalk overlooking both Atrium & B
  return { x: 0.5, y: 4.4, z: -6.8 };
}
