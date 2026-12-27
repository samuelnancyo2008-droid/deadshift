import { describe, expect, it } from 'vitest';
import {
  ALL_TACTICAL_MAP_IDS,
  computeEffectiveWeaponStats,
  createShootingRangeMap,
  createWerk04Map,
  expandStairsToBoxes,
  findWaypointPath,
  getMapById,
  getPlayerEyePosition,
  hasLineOfSight,
  MATCH_RULES,
  MatchSimulation,
  movePlayer,
  raycastAABB,
  TACTICAL_MAPS,
  vec3Len,
  vec3Norm,
  vec3Sub,
  type PlayerInput,
} from '@deadshift/shared';

function idleInput(overrides: Partial<PlayerInput> = {}): PlayerInput {
  return {
    moveForward: 0,
    moveRight: 0,
    yaw: 0,
    pitch: 0,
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
    seq: 1,
    ...overrides,
  };
}

describe('DEADSHIFT WERK 04 Map, Hardcore Bomb/Defuse Rules & Tactical Bot AI', () => {
  it('connects Attack Spawn to both Site A (1. OG) and Site B (EG) via multi-floor stair waypoints', () => {
    const map = createWerk04Map();
    expect(map.stairs.length).toBeGreaterThanOrEqual(4);
    expect(map.bombsites.find((s) => s.id === 'A')?.floor).toBe(1);
    expect(map.bombsites.find((s) => s.id === 'B')?.floor).toBe(0);

    const pathToA = findWaypointPath(map, 'atk_mid', 'site_a_c');
    const pathToB = findWaypointPath(map, 'atk_mid', 'site_b_c');
    const pathDefToA = findWaypointPath(map, 'def_mid', 'site_a_c');

    expect(pathToA.length).toBeGreaterThan(2);
    expect(pathToB.length).toBeGreaterThan(2);
    expect(pathDefToA.length).toBeGreaterThan(2);
  });

  it('enforces freeze-time loadout window, Q/E lean eye offset, and hardcore Friendly Fire', () => {
    const sim = new MatchSimulation({
      mode: 'bomb_defuse',
      botDifficulty: 'tactician',
      humans: [
        { id: 'h1', name: 'Alpha', team: 'attack' },
        { id: 'h2', name: 'Bravo', team: 'attack' },
      ],
      fillWithBots: true,
      seed: 101,
    });

    // 3v3 total players filled with bots
    expect(sim.players.length).toBe(6);
    expect(sim.phase).toBe('freeze');

    // Loadout change allowed in freeze-time
    expect(sim.updateLoadout('h1', { primary: 'marksman' })).toBe(true);

    // Advance past freeze-time into live phase
    for (let i = 0; i < 60 * 9; i++) {
      sim.step(1 / 60);
      if (sim.phase === 'live') break;
    }
    expect(sim.phase).toBe('live');
    expect(sim.updateLoadout('h1', { primary: 'vector9' })).toBe(false);

    // Test Q/E Tactical Lean shifts eye position laterally
    const h1 = sim.players.find((p) => p.id === 'h1')!;
    const h2 = sim.players.find((p) => p.id === 'h2')!;
    h1.pos = { x: 0, y: 0, z: 20 };
    h1.yaw = 0;
    const eyeCenter = getPlayerEyePosition(h1);
    sim.setPlayerInput('h1', idleInput({ lean: 1 }));
    for (let i = 0; i < 20; i++) sim.step(1 / 60);
    const eyeLeanRight = getPlayerEyePosition(h1);
    expect(eyeLeanRight.x).toBeGreaterThan(eyeCenter.x + 0.25);

    // Hardcore Friendly Fire: h1 shoots teammate h2 directly in front -> reduced damage (35%)
    h1.pos = { x: 0, y: 0, z: 20 };
    h1.leanAmount = 0;
    h1.yaw = 0;
    h1.pitch = 0;
    h1.adsAmount = 1;
    h1.fireCooldown = 0;
    h2.pos = { x: 0, y: 0, z: 16 };
    h2.hp = 100;
    sim.setPlayerInput(
      'h1',
      idleInput({ yaw: 0, pitch: -0.04, ads: true, fire: true, fireJustPressed: true })
    );
    sim.step(1 / 60);
    expect(h2.hp).toBeLessThan(100);
    expect(h2.hp).toBeGreaterThan(40); // Reduced FF, not full 160 HS instant kill!
  });

  it('requires unbroken 5.0s defuse (no checkpoint!) and supports Solo Bot Takeover', () => {
    const sim = new MatchSimulation({
      mode: 'bomb_defuse',
      botDifficulty: 'tactician',
      humans: [{ id: 'solo', name: 'Player', team: 'defense' }],
      fillWithBots: true,
      seed: 77,
    });

    // Skip freeze
    sim.phase = 'live';
    sim.phaseTimer = 90;

    // Manually plant bomb on Site B
    const siteB = sim.map.bombsites.find((s) => s.id === 'B')!;
    sim.bomb.status = 'planted';
    sim.bomb.site = 'B';
    sim.bomb.pos = { ...siteB.center };
    sim.bomb.fuseTimer = MATCH_RULES.BOMB_FUSE_TIME;
    sim.phase = 'bomb_planted';

    const defHuman = sim.players.find((p) => p.id === 'solo')!;
    defHuman.pos = { ...siteB.center };

    // Hold F for 2.5s (50%)
    for (let i = 0; i < 150; i++) {
      sim.setPlayerInput('solo', idleInput({ interact: true }));
      sim.step(1 / 60);
    }
    expect(sim.bomb.defuseProgress).toBeGreaterThan(0.45);
    expect(sim.bomb.status).toBe('planted');

    // Release F for 1 tick -> Hardcore rule resets defuse progress to 0 (NO checkpoint!)
    sim.setPlayerInput('solo', idleInput({ interact: false }));
    sim.step(1 / 60);
    expect(sim.bomb.defuseProgress).toBe(0);

    // Solo Bot Takeover: kill human, press takeover -> human becomes alive at bot's position!
    defHuman.alive = false;
    defHuman.hp = 0;
    const aliveBotsBefore = sim.players.filter(
      (p) => p.isBot && p.alive && p.team === 'defense'
    ).length;
    expect(aliveBotsBefore).toBeGreaterThan(0);

    const ok = sim.takeoverBot('solo');
    expect(ok).toBe(true);
    expect(defHuman.alive).toBe(true);
    expect(defHuman.hp).toBeGreaterThan(0);
    const aliveBotsAfter = sim.players.filter(
      (p) => p.isBot && p.alive && p.team === 'defense'
    ).length;
    expect(aliveBotsAfter).toBe(aliveBotsBefore - 1);
  });

  it('blocks bot & player line-of-sight cleanly through active Smoke Clouds', () => {
    const map = createWerk04Map();
    const allBoxes = [...map.boxes, ...expandStairsToBoxes(map.stairs)];
    const a = { x: 0, y: 1.5, z: 21 };
    const b = { x: 0, y: 1.5, z: 14 };
    expect(hasLineOfSight(allBoxes, a, b, [])).toBe(true);

    const smoke = {
      id: 'sm1',
      pos: { x: 0, y: 1.2, z: 17.5 },
      radius: 4.1,
      remaining: 10,
      maxDuration: 14,
    };
    expect(hasLineOfSight(allBoxes, a, b, [smoke])).toBe(false);
  });

  it('keeps every single WERK 04 bot waypoint edge clear of solid map boxes', () => {
    const map = createWerk04Map();
    const byId = new Map(map.waypoints.map((w) => [w.id, w]));
    const blockedEdges: string[] = [];

    for (const a of map.waypoints) {
      for (const nId of a.neighbors) {
        if (a.id >= nId) continue;
        const b = byId.get(nId)!;
        const p1 = { x: a.pos.x, y: a.pos.y + 0.9, z: a.pos.z };
        const p2 = { x: b.pos.x, y: b.pos.y + 0.9, z: b.pos.z };
        const diff = vec3Sub(p2, p1);
        const dist = vec3Len(diff);
        const dir = vec3Norm(diff);
        for (const bx of map.boxes) {
          if (bx.visualOnly || bx.tag === 'floor') continue;
          const hit = raycastAABB(p1, dir, dist - 0.05, bx);
          if (hit) {
            blockedEdges.push(`${a.id} -> ${b.id} blocked by ${bx.id}`);
          }
        }
      }
    }
    expect(blockedEdges).toEqual([]);
  });

  it('blocks sideways movement through staircases while keeping downhill stair sprinting grounded', () => {
    const sim = new MatchSimulation({
      mode: 'bomb_defuse',
      botDifficulty: 'tactician',
      humans: [{ id: 'runner', name: 'Runner', team: 'attack' }],
      fillWithBots: false,
      seed: 12,
    });
    const p = sim.players[0];
    const wStats = computeEffectiveWeaponStats('vector9');

    // 1. Walking sideways from ground (X=-3.2, Y=0, Z=0) into Central Atrium Stair (minX=-2.4, height ~2.55m) must collide!
    p.pos = { x: -3.2, y: 0, z: 0 };
    p.onGround = true;
    for (let i = 0; i < 40; i++) {
      movePlayer(
        sim.map,
        p,
        idleInput({ yaw: -Math.PI / 2, moveForward: 1 }),
        wStats,
        1 / 60,
        false
      );
    }
    expect(p.pos.x).toBeLessThan(-2.4);

    // 2. Sprinting downhill from top of Central Atrium Stair (Y=4.4, Z=-4.2) toward +Z (yaw = PI) stays grounded & sprinting!
    p.pos = { x: 0, y: 4.4, z: -4.2 };
    p.vel = { x: 0, y: 0, z: 0 };
    p.onGround = true;
    p.sprintToFireTimer = 0;
    for (let i = 0; i < 90; i++) {
      movePlayer(
        sim.map,
        p,
        idleInput({ yaw: Math.PI, moveForward: 1, sprint: true }),
        wStats,
        1 / 60,
        false
      );
      expect(p.onGround).toBe(true);
      expect(p.isSprinting).toBe(true);
    }
    expect(p.pos.y).toBeLessThan(2.5);
    expect(p.sprintToFireTimer).toBe(0);
  });

  it('restores human loadout on next round after Bot Takeover, avoids double deaths, and drops mid-air bomb to floor', () => {
    const sim = new MatchSimulation({
      mode: 'bomb_defuse',
      botDifficulty: 'tactician',
      humans: [
        {
          id: 'human_atk',
          name: 'Hero',
          team: 'attack',
          loadout: {
            primary: 'longshot',
            primaryAttachments: {
              muzzle: 'suppressor',
              optic: 'tactical_2x',
              underbarrel: 'none',
              magazine: 'extended',
            },
            secondary: 'magnum',
            secondaryAttachments: {
              muzzle: 'none',
              optic: 'red_dot',
              underbarrel: 'none',
              magazine: 'standard',
            },
            grenades: ['molotov', 'he'],
          },
        },
      ],
      fillWithBots: true,
      seed: 99,
    });
    sim.phase = 'live';
    const human = sim.players.find((p) => p.id === 'human_atk')!;
    expect(human.hasBomb).toBe(true);

    // Carrier dies mid-air at Y=2.4 -> bomb must settle down to Y=0 floor!
    human.pos = { x: 0, y: 2.4, z: 18 };
    const enemy = sim.players.find((p) => p.team === 'defense')!;
    enemy.pos = { x: 0, y: 2.4, z: 15 };
    enemy.yaw = Math.PI;
    sim.setPlayerInput(
      enemy.id,
      idleInput({ yaw: Math.PI, fire: true, fireJustPressed: true })
    );
    // Force lethal hit on human by shooting until dead
    human.hp = 10;
    for (let i = 0; i < 15 && human.alive; i++) {
      enemy.isBot = false;
      sim.setPlayerInput(
        enemy.id,
        idleInput({ yaw: Math.PI, pitch: 0, ads: true, fire: true, fireJustPressed: true })
      );
      sim.step(1 / 60);
    }
    enemy.isBot = true;
    expect(human.alive).toBe(false);
    expect(human.deaths).toBe(1);
    expect(sim.bomb.status).toBe('dropped');
    expect(sim.bomb.pos.y).toBeCloseTo(0, 2);

    // Take over teammate bot (which has non-longshot gear)
    expect(sim.takeoverBot('human_atk')).toBe(true);
    expect(human.alive).toBe(true);

    // If human dies again while controlling the bot, human.deaths stays 1 (bot gets the death)
    human.pos = { x: 0, y: 0, z: -13 };
    sim.bomb.status = 'planted';
    sim.bomb.pos = { x: 0, y: 0, z: -13 };
    sim.bomb.fuseTimer = 0.01;
    sim.phase = 'bomb_planted';
    sim.step(0.05);
    expect(human.deaths).toBe(1);

    // Start next round -> human's custom AX-50 Longshot + Magnum loadout is restored!
    sim.startRound(2);
    expect(human.loadout.primary).toBe('longshot');
    expect(human.loadout.secondary).toBe('magnum');
    expect(human.loadout.grenades).toEqual(['molotov', 'he']);
  });

  it('spawns with 150 HP + 50 Armor, survives 3-shot AR body burst, and emits player_damage breakdown', () => {
    const sim = new MatchSimulation({
      mode: 'bomb_defuse',
      botDifficulty: 'tactician',
      humans: [
        { id: 'atk1', name: 'Striker', team: 'attack' },
        { id: 'def1', name: 'Defender', team: 'defense' },
      ],
      fillWithBots: false,
      seed: 202,
    });
    sim.phase = 'live';
    const atk = sim.players.find((p) => p.id === 'atk1')!;
    const def = sim.players.find((p) => p.id === 'def1')!;
    expect(atk.hp).toBe(150);
    expect(atk.armor).toBe(50);
    expect(def.hp).toBe(150);
    expect(def.armor).toBe(50);

    // Position 3.5m apart in open South Courtyard (south of barr_s_mid), aim cleanly at torso
    atk.pos = { x: 0, y: 0, z: 21 };
    atk.yaw = 0;
    atk.pitch = -0.1;
    atk.adsAmount = 1;
    def.pos = { x: 0, y: 0, z: 17.5 };
    def.yaw = Math.PI;

    let damageEvents = 0;
    let totalArmorDmg = 0;
    let totalHpDmg = 0;

    // Fire 3 K-47 shots cleanly spaced past fireCooldown
    for (let shot = 0; shot < 3; shot++) {
      atk.fireCooldown = 0;
      atk.recoilPitch = 0;
      atk.recoilYaw = 0;
      sim.setPlayerInput(
        'atk1',
        idleInput({ yaw: 0, pitch: -0.1, ads: true, fire: true, fireJustPressed: true })
      );
      const snap = sim.step(1 / 60);
      for (const ev of snap.events) {
        if (ev.type === 'player_damage' && ev.victimId === 'def1') {
          damageEvents++;
          totalArmorDmg += ev.armorDamage;
          totalHpDmg += ev.damage;
          expect(ev.attackerPos).toBeTruthy();
          expect(ev.totalDamage).toBe(ev.damage + ev.armorDamage);
        }
      }
    }

    expect(damageEvents).toBe(3);
    expect(totalArmorDmg).toBeGreaterThan(0);
    expect(totalHpDmg).toBeGreaterThan(0);
    // Defender survives a 3-shot AR body burst cleanly (no instant melt!)
    expect(def.alive).toBe(true);
    expect(def.hp).toBeGreaterThan(80);
    expect(def.armor).toBeLessThan(50);
  });

  it('climbs all 6 staircases (center & side lanes) cleanly to full landing height with ZERO jumps and never gets stuck on edges', () => {
    const werk = createWerk04Map();
    const range = createShootingRangeMap();
    const wStats = computeEffectiveWeaponStats('vanguard');

    const sim = new MatchSimulation({
      mode: 'bomb_defuse',
      botDifficulty: 'tactician',
      humans: [{ id: 'tester', name: 'Tester', team: 'attack' }],
      fillWithBots: false,
      seed: 303,
    });
    const p = sim.players[0];

    const walkStraight = (
      map: typeof werk,
      start: { x: number; y: number; z: number },
      yaw: number,
      ticks: number
    ) => {
      p.pos = { ...start };
      p.vel = { x: 0, y: 0, z: 0 };
      p.onGround = true;
      p.crouchAmount = 0;
      for (let i = 0; i < ticks; i++) {
        movePlayer(
          map,
          p,
          idleInput({ yaw, moveForward: 1, sprint: true, jump: false }),
          wStats,
          1 / 60,
          false
        );
      }
    };

    // 1. Central Atrium Staircase (center X=0 AND right edge X=1.9): climbs Y=0 -> 4.4 onto f1_mid_bridge (Z < -4.2)
    for (const laneX of [0, -1.9, 1.9]) {
      walkStraight(werk, { x: laneX, y: 0, z: 6.4 }, 0, 140);
      expect(p.pos.y).toBeCloseTo(4.4, 2);
      expect(p.pos.z).toBeLessThan(-4.3);
      expect(p.onGround).toBe(true);
    }

    // 2. West Stairwell Lower Flight 1A (X=-20.1 and edge X=-19.0) -> Mezzanine (Y=2.2) -> Upper Flight 1B (X=-16.0 and right edge X=-14.7) -> f1_south (Y=4.4)
    for (const off of [0, 0.9]) {
      walkStraight(werk, { x: -20.1 + off, y: 0, z: 8.6 }, 0, 120);
      expect(p.pos.y).toBeCloseTo(2.2, 2);
      expect(p.pos.z).toBeLessThan(0.5);

      walkStraight(werk, { x: -15.9 + off * 1.2, y: 2.2, z: 0.2 }, Math.PI, 125);
      expect(p.pos.y).toBeCloseTo(4.4, 2);
      expect(p.pos.z).toBeGreaterThan(8.3);
      expect(p.onGround).toBe(true);
    }

    // 3. Exterior East Steel Staircase (X=16.8): climbs Y=0 -> 4.4 onto f1_ext_steel (Z < -4.3)
    walkStraight(werk, { x: 16.8, y: 0, z: 6.2 }, 0, 140);
    expect(p.pos.y).toBeCloseTo(4.4, 2);
    expect(p.pos.z).toBeLessThan(-4.3);

    // 4. North Defender Staircase (center X=-10.2 & right lane X=-8.8): climbs Y=0 -> 4.4 onto Site A (Z > -8.2)
    for (const laneX of [-10.2, -8.8]) {
      walkStraight(werk, { x: laneX, y: 0, z: -17.3 }, Math.PI, 140);
      expect(p.pos.y).toBeCloseTo(4.4, 2);
      expect(p.pos.z).toBeGreaterThan(-8.2);
      expect(p.onGround).toBe(true);
    }

    // 5. Shooting Range Steel Staircase: climbs Y=0 -> 2.5 onto sr_plat (Z < -8.3)
    walkStraight(range, { x: 12.8, y: 0, z: -1.4 }, 0, 115);
    expect(p.pos.y).toBeCloseTo(2.5, 2);
    expect(p.pos.z).toBeLessThan(-8.3);

    // 6. Anti-Stuck Edge-Drop Test: walk sideways off Central Stair & off a crate, then verify immediate free movement!
    p.pos = { x: 2.25, y: 3.1, z: -1.0 };
    p.vel = { x: 0, y: 0, z: 0 };
    p.onGround = true;
    // Step right off the staircase side edge and let gravity land on ground Y=0
    for (let i = 0; i < 65; i++) {
      movePlayer(
        werk,
        p,
        idleInput({ yaw: -Math.PI / 2, moveForward: i < 20 ? 1 : 0 }),
        wStats,
        1 / 60,
        false
      );
    }
    expect(p.pos.y).toBeCloseTo(0, 2);
    // Must move freely along Z and +X immediately without being trapped in stair flank!
    const resAfterStairDrop = movePlayer(
      werk,
      p,
      idleInput({ yaw: 0, moveForward: 1 }),
      wStats,
      1 / 60,
      false
    );
    expect(resAfterStairDrop.movedDist).toBeGreaterThan(0.01);

    // Step off top of Site B Wood Crate (5.0..6.6, Y=1.55, -13.5..-11.9) and verify zero stuck ticks!
    p.pos = { x: 6.45, y: 1.55, z: -12.7 };
    p.vel = { x: 0, y: 0, z: 0 };
    p.onGround = true;
    for (let i = 0; i < 55; i++) {
      movePlayer(
        werk,
        p,
        idleInput({ yaw: -Math.PI / 2, moveForward: i < 15 ? 1 : 0 }),
        wStats,
        1 / 60,
        false
      );
    }
    expect(p.pos.y).toBeCloseTo(0, 2);
    const resAfterCrateDrop = movePlayer(
      werk,
      p,
      idleInput({ yaw: 0, moveForward: 1 }),
      wStats,
      1 / 60,
      false
    );
    expect(resAfterCrateDrop.movedDist).toBeGreaterThan(0.01);
  });

  it('validates all 6 competitive 3v3 maps (0 blocked waypoint edges, full A* paths, and zero-jump climbing on every X & Z staircase)', () => {
    expect(ALL_TACTICAL_MAP_IDS).toHaveLength(6);
    expect(TACTICAL_MAPS).toHaveLength(6);
    const wStats = computeEffectiveWeaponStats('vanguard');
    const allBlockedEdges: string[] = [];
    const allStairFailures: string[] = [];

    for (const mapId of ALL_TACTICAL_MAP_IDS) {
      const map = getMapById(mapId);
      expect(map.id).toBe(mapId);
      expect(map.theme).toBeTruthy();
      expect(map.props?.length ?? 0).toBeGreaterThan(0);
      expect(map.bombsites).toHaveLength(2);
      expect(map.stairs.length).toBeGreaterThanOrEqual(4);
      expect(map.attackSpawns).toHaveLength(3);
      expect(map.defenseSpawns).toHaveLength(3);

      // 1. Every undirected bot waypoint edge must be 100% clear of solid non-floor map boxes
      const byId = new Map(map.waypoints.map((w) => [w.id, w]));
      for (const a of map.waypoints) {
        for (const nId of a.neighbors) {
          if (a.id >= nId) continue;
          const b = byId.get(nId);
          expect(b, `${mapId}: missing neighbor ${nId} from ${a.id}`).toBeTruthy();
          const p1 = { x: a.pos.x, y: a.pos.y + 0.9, z: a.pos.z };
          const p2 = { x: b!.pos.x, y: b!.pos.y + 0.9, z: b!.pos.z };
          const diff = vec3Sub(p2, p1);
          const dist = vec3Len(diff);
          const dir = vec3Norm(diff);
          for (const bx of map.boxes) {
            if (bx.visualOnly || bx.tag === 'floor') continue;
            const hit = raycastAABB(p1, dir, dist - 0.05, bx);
            if (hit) {
              allBlockedEdges.push(`${mapId}: ${a.id} -> ${b!.id} blocked by ${bx.id}`);
            }
          }
        }
      }

      // 2. Full A* bot path connectivity from Attack & Defense spawns to Site A & Site B
      const atkNode = map.waypoints.find((w) => w.tags?.includes('attack_spawn'))!;
      const defNode = map.waypoints.find((w) => w.tags?.includes('defense_spawn'))!;
      const siteANode = map.waypoints.find((w) => w.tags?.includes('site_a'))!;
      const siteBNode = map.waypoints.find((w) => w.tags?.includes('site_b'))!;
      expect(atkNode, `${mapId}: missing attack_spawn node`).toBeTruthy();
      expect(defNode, `${mapId}: missing defense_spawn node`).toBeTruthy();
      expect(siteANode, `${mapId}: missing site_a node`).toBeTruthy();
      expect(siteBNode, `${mapId}: missing site_b node`).toBeTruthy();

      expect(findWaypointPath(map, atkNode.id, siteANode.id).length, `${mapId}: atk->A`).toBeGreaterThan(2);
      expect(findWaypointPath(map, atkNode.id, siteBNode.id).length, `${mapId}: atk->B`).toBeGreaterThan(2);
      expect(findWaypointPath(map, defNode.id, siteANode.id).length, `${mapId}: def->A`).toBeGreaterThan(2);
      expect(findWaypointPath(map, defNode.id, siteBNode.id).length, `${mapId}: def->B`).toBeGreaterThan(2);

      // 3. Full 3v3 MatchSimulation boot & zero-jump climb on EVERY staircase (axis 'x' and 'z')
      const sim = new MatchSimulation({
        mode: 'bomb_defuse',
        mapId,
        botDifficulty: 'tactician',
        humans: [{ id: 'tester', name: 'Tester', team: 'attack' }],
        fillWithBots: true,
        seed: 505,
      });
      expect(sim.map.id).toBe(mapId);
      expect(sim.players).toHaveLength(6);

      const p = sim.players[0];
      for (const s of map.stairs) {
        let startX = (s.minX + s.maxX) * 0.5;
        let startZ = (s.minZ + s.maxZ) * 0.5;
        let yaw = 0;

        if (s.axis === 'z') {
          if (s.ascendDir === -1) {
            startZ = s.maxZ + 0.55;
            yaw = 0; // -Z
          } else {
            startZ = s.minZ - 0.55;
            yaw = Math.PI; // +Z
          }
        } else {
          if (s.ascendDir === 1) {
            startX = s.minX - 0.55;
            yaw = -Math.PI / 2; // +X
          } else {
            startX = s.maxX + 0.55;
            yaw = Math.PI / 2; // -X
          }
        }

        p.pos = { x: startX, y: s.yStart, z: startZ };
        p.vel = { x: 0, y: 0, z: 0 };
        p.onGround = true;
        p.crouchAmount = 0;

        const stairSpan = s.axis === 'z' ? s.maxZ - s.minZ : s.maxX - s.minX;
        const targetTravel = stairSpan + 1.2;

        for (let tick = 0; tick < 180; tick++) {
          const traveled =
            s.axis === 'z'
              ? Math.abs(p.pos.z - startZ)
              : Math.abs(p.pos.x - startX);
          const reachedLanding = traveled >= targetTravel;
          movePlayer(
            map,
            p,
            idleInput({
              yaw,
              moveForward: reachedLanding ? 0 : 1,
              sprint: !reachedLanding,
              jump: false,
            }),
            wStats,
            1 / 60,
            false
          );
          if (reachedLanding && p.onGround) break;
        }

        if (p.pos.y < s.yEnd - 0.08 || !p.onGround) {
          allStairFailures.push(
            `${mapId} stair "${s.id}" -> got y=${p.pos.y.toFixed(2)} (expected ${s.yEnd}), onGround=${p.onGround}, pos=(${p.pos.x.toFixed(2)},${p.pos.z.toFixed(2)})`
          );
        }
      }
    }

    expect(allBlockedEdges).toEqual([]);
    expect(allStairFailures).toEqual([]);
  });

  it('runs 5-minute Team Deathmatch with 2s fast start, 3s spawn protection immunity, directional blood & 2.5s auto-respawn', () => {
    const sim = new MatchSimulation({
      mode: 'team_deathmatch',
      mapId: 'haven_coast',
      botDifficulty: 'tactician',
      humans: [
        { id: 'atk1', name: 'Shadow1', team: 'attack' },
        { id: 'def1', name: 'Ghost1', team: 'defense' },
      ],
      fillWithBots: false,
      seed: 808,
    });

    // 1. Shortened 2.0s freeze start!
    expect(sim.phase).toBe('freeze');
    expect(sim.phaseTimer).toBe(2.0);

    // Step 2.1s -> transitions cleanly into live 5:00 (300s) TDM round!
    for (let i = 0; i < 130; i++) {
      sim.step(1 / 60);
    }
    expect(sim.phase).toBe('live');
    expect(sim.phaseTimer).toBeGreaterThan(295);
    expect(sim.phaseTimer).toBeLessThanOrEqual(300);

    const atk = sim.players.find((p) => p.id === 'atk1')!;
    const def = sim.players.find((p) => p.id === 'def1')!;
    // Both players still have active 3.0s spawn protection!
    expect(def.spawnProtectionTimer).toBeGreaterThan(2.5);

    // 2. Shooting a spawn-protected enemy deals 0 damage!
    atk.pos = { x: 0, y: 0, z: 20 };
    atk.yaw = 0;
    atk.pitch = 0;
    atk.adsAmount = 1;
    def.pos = { x: 0, y: 0, z: 16 };
    const hpBeforeProtectedShot = def.hp;
    sim.setPlayerInput(
      'atk1',
      idleInput({ yaw: 0, pitch: -0.02, ads: true, fire: true, fireJustPressed: true })
    );
    sim.step(1 / 60);
    expect(def.hp).toBe(hpBeforeProtectedShot);

    // 3. Advance 3.1s until spawn protection expires, then shoot -> causes damage + directional blood event!
    sim.setPlayerInput('atk1', idleInput());
    for (let i = 0; i < 190; i++) {
      sim.step(1 / 60);
    }
    expect(def.spawnProtectionTimer).toBe(0);

    atk.pos = { x: 0, y: 0, z: 20 };
    atk.yaw = 0;
    atk.pitch = 0;
    atk.adsAmount = 1;
    atk.fireCooldown = 0;
    def.pos = { x: 0, y: 0, z: 16 };
    def.hp = 20;
    def.armor = 0;
    sim.setPlayerInput(
      'atk1',
      idleInput({ yaw: 0, pitch: -0.04, ads: true, fire: true, fireJustPressed: true })
    );
    const killSnap = sim.step(1 / 60);

    // Verify blood event emitted with directional vector + kill increments team score + starts 2.5s respawn!
    const bloodEv = killSnap.events.find((e) => e.type === 'blood');
    expect(bloodEv).toBeDefined();
    if (bloodEv && bloodEv.type === 'blood') {
      expect(bloodEv.dir.z).toBeLessThan(-0.5);
      expect(bloodEv.damage).toBeGreaterThan(0);
    }
    expect(def.alive).toBe(false);
    expect(sim.scoreAttack).toBe(1);
    expect(def.respawnTimer).toBeGreaterThan(2.0);
    // Loadout change allowed while waiting to respawn in TDM!
    expect(sim.updateLoadout('def1', { primary: 'vector9' })).toBe(true);

    // 4. Advance 2.6s -> player automatically respawns with full HP/AP and fresh 3.0s spawn protection!
    sim.setPlayerInput('atk1', idleInput());
    for (let i = 0; i < 160; i++) {
      sim.step(1 / 60);
    }
    expect(def.alive).toBe(true);
    expect(def.hp).toBe(MATCH_RULES.PLAYER_MAX_HP);
    expect(def.armor).toBe(MATCH_RULES.PLAYER_MAX_ARMOR);
    expect(def.spawnProtectionTimer).toBeGreaterThan(2.5);
  });

  it('v9: supports obstacle vaulting/mantling, tactical vs empty reload, 4-zone hitboxes & bot grenade evasion', () => {
    const sim = new MatchSimulation({
      mode: 'bomb_defuse',
      mapId: 'werk_04',
      botDifficulty: 'elite',
      fillWithBots: false,
      humans: [
        { id: 'atk1', name: 'Alpha', team: 'attack' },
        { id: 'def1', name: 'Bravo', team: 'defense' },
      ],
      seed: 9001,
    });

    // Advance past 2.0s freeze time
    for (let i = 0; i < 130; i++) sim.step(1 / 60);
    expect(sim.phase).toBe('live');

    const atk = sim.players.find((p) => p.id === 'atk1')!;
    const def = sim.players.find((p) => p.id === 'def1')!;

    // 1. Tactical Reload (ammo > 0) vs Full Empty Dry Reload (ammo === 0)
    atk.primaryAmmo = 12;
    sim.setPlayerInput('atk1', idleInput({ reload: true }));
    const tacSnap = sim.step(1 / 60);
    const tacReloadEv = tacSnap.events.find((e) => e.type === 'reload');
    expect(tacReloadEv?.type === 'reload' && tacReloadEv.isEmpty).toBe(false);
    const tacDur = atk.reloadDuration;
    expect(atk.isEmptyReload).toBe(false);

    // Finish tactical reload, then trigger Empty Reload (ammo === 0)
    sim.setPlayerInput('atk1', idleInput());
    for (let i = 0; i < 160; i++) sim.step(1 / 60);
    atk.primaryAmmo = 0;
    sim.setPlayerInput('atk1', idleInput({ reload: true }));
    const emptySnap = sim.step(1 / 60);
    const emptyReloadEv = emptySnap.events.find((e) => e.type === 'reload');
    expect(emptyReloadEv?.type === 'reload' && emptyReloadEv.isEmpty).toBe(true);
    expect(atk.isEmptyReload).toBe(true);
    expect(atk.reloadDuration).toBeGreaterThan(tacDur * 1.25);

    // Finish empty reload
    sim.setPlayerInput('atk1', idleInput());
    for (let i = 0; i < 200; i++) sim.step(1 / 60);

    // 2. 4-Zone Hitboxes: open lane (z=22 -> z=19.5), shoot right arm (x + 0.31) -> registers 'arms' with armored=false!
    atk.pos = { x: 0.31, y: 0, z: 22 };
    atk.yaw = 0;
    atk.pitch = 0;
    atk.adsAmount = 1;
    atk.fireCooldown = 0;
    def.pos = { x: 0, y: 0, z: 19.5 };
    def.yaw = 0;
    def.hp = 150;
    def.armor = 50;
    sim.setPlayerInput(
      'atk1',
      idleInput({ yaw: 0, pitch: -0.14, ads: true, fire: true, fireJustPressed: true })
    );
    const armSnap = sim.step(1 / 60);
    const armBlood = armSnap.events.find((e) => e.type === 'blood');
    expect(armBlood).toBeDefined();
    if (armBlood && armBlood.type === 'blood') {
      expect(armBlood.zone).toBe('arms');
      expect(armBlood.armored).toBe(false);
    }
    expect(def.armor).toBe(50); // Arms bypass torso plate carrier!

    // Shoot center chest -> registers 'body' with armored=true and absorbs into plate carrier!
    atk.pos = { x: 0, y: 0, z: 22 };
    atk.fireCooldown = 0;
    sim.setPlayerInput(
      'atk1',
      idleInput({ yaw: 0, pitch: -0.14, ads: true, fire: true, fireJustPressed: true })
    );
    const bodySnap = sim.step(1 / 60);
    const bodyBlood = bodySnap.events.find((e) => e.type === 'blood');
    expect(bodyBlood).toBeDefined();
    if (bodyBlood && bodyBlood.type === 'blood') {
      expect(bodyBlood.zone).toBe('body');
      expect(bodyBlood.armored).toBe(true);
    }
    expect(def.armor).toBeLessThan(50);

    // 3. Obstacle Vaulting / Mantling over waist-high walkable crate (crate_s_west on werk_04: X -12.5..-10.5, Z 18.0..19.5, Y 0..1.25)
    const crateBox = sim.map.boxes.find(
      (b) => b.tag === 'crate' && b.max.y >= 0.7 && b.max.y <= 1.35 && b.min.y === 0
    );
    if (crateBox) {
      atk.pos = {
        x: (crateBox.min.x + crateBox.max.x) * 0.5,
        y: 0,
        z: crateBox.max.z + 0.52,
      };
      atk.vel = { x: 0, y: 0, z: 0 };
      atk.onGround = true;
      atk.yaw = 0; // looking toward -Z into the crate
      sim.setPlayerInput('atk1', idleInput({ yaw: 0, moveForward: 1, jump: true }));
      const vSnap = sim.step(1 / 60);
      expect(vSnap.events.some((e) => e.type === 'vault')).toBe(true);
      expect(atk.vaultTimer).toBeGreaterThan(0);

      // Step 30 ticks (~0.5s) -> smoothly perched on top of crate!
      sim.setPlayerInput('atk1', idleInput({ yaw: 0 }));
      for (let i = 0; i < 32; i++) sim.step(1 / 60);
      expect(atk.pos.y).toBeCloseTo(crateBox.max.y, 1);
      expect(atk.onGround).toBe(true);
    }

    // 4. Tactical Bot Grenade Evasion: Elite bot sprints away from active HE grenade landing nearby!
    const botSim = new MatchSimulation({
      mode: 'team_deathmatch',
      mapId: 'haven_coast',
      botDifficulty: 'elite',
      fillWithBots: true,
      humans: [{ id: 'h1', name: 'Tester', team: 'attack' }],
      seed: 9002,
    });
    for (let i = 0; i < 130; i++) botSim.step(1 / 60);
    const bot = botSim.players.find((p) => p.isBot && p.alive)!;
    const startPos = { ...bot.pos };
    botSim.grenades.push({
      id: 'test_he',
      type: 'he',
      ownerId: 'h1',
      ownerTeam: bot.team === 'attack' ? 'defense' : 'attack',
      pos: { x: startPos.x, y: startPos.y + 0.2, z: startPos.z + 1.5 },
      vel: { x: 0, y: 0, z: 0 },
      fuseTimer: 2.0,
      bounces: 1,
    });
    for (let i = 0; i < 30; i++) botSim.step(1 / 60);
    const distFromGrenade = Math.hypot(
      bot.pos.x - startPos.x,
      bot.pos.z - (startPos.z + 1.5)
    );
    expect(distFromGrenade).toBeGreaterThan(2.0);
  });
});
