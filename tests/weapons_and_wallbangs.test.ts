import { describe, expect, it } from 'vitest';
import {
  computeEffectiveWeaponStats,
  createShootingRangeMap,
  expandStairsToBoxes,
  MatchSimulation,
  raycastWorldWithWallbangs,
  sanitizeLoadout,
} from '@deadshift/shared';

describe('DEADSHIFT Weapons, 4-Slot Gunsmith & Material Wallbangs', () => {
  it('applies clear trade-offs across all 4 attachment slots', () => {
    const base = computeEffectiveWeaponStats('vanguard', {
      muzzle: 'none',
      optic: 'iron',
      underbarrel: 'none',
      magazine: 'standard',
    });

    const stealthBuild = computeEffectiveWeaponStats('vanguard', {
      muzzle: 'suppressor',
      optic: 'tactical_2x',
      underbarrel: 'laser',
      magazine: 'extended',
    });

    const snappyBuild = computeEffectiveWeaponStats('vanguard', {
      muzzle: 'compensator',
      optic: 'red_dot',
      underbarrel: 'angled_grip',
      magazine: 'fast_mag',
    });

    // Suppressor cuts noise & disables tracers, with slight range/ADS cost
    expect(stealthBuild.suppressed).toBe(true);
    expect(stealthBuild.hasTracers).toBe(false);
    expect(stealthBuild.soundRadius).toBeLessThan(base.soundRadius * 0.4);
    expect(stealthBuild.minDamageMult).toBeLessThan(base.minDamageMult);

    // Laser improves hipfire & exposes beam
    expect(stealthBuild.laserVisible).toBe(true);
    expect(stealthBuild.hipfireSpread).toBeLessThan(base.hipfireSpread);

    // Extended mag adds rounds at reload/speed cost
    expect(stealthBuild.magSize).toBeGreaterThan(base.magSize);
    expect(stealthBuild.reloadTime).toBeGreaterThan(base.reloadTime);
    expect(stealthBuild.moveSpeed).toBeLessThan(base.moveSpeed);

    // Compensator + Angled Grip + Fast Mag
    expect(snappyBuild.recoilVertical).toBeLessThan(base.recoilVertical);
    expect(snappyBuild.soundRadius).toBeGreaterThan(base.soundRadius);
    expect(snappyBuild.adsTime).toBeLessThan(base.adsTime);
    expect(snappyBuild.sprintToFireTime).toBeLessThan(base.sprintToFireTime);
    expect(snappyBuild.reloadTime).toBeLessThan(base.reloadTime);
    expect(snappyBuild.magSize).toBeLessThan(base.magSize);
  });

  it('allows duplicate grenades in the 2 free grenade slots', () => {
    const lo = sanitizeLoadout({
      primary: 'longshot',
      grenades: ['flash', 'flash'],
    });
    expect(lo.primary).toBe('longshot');
    expect(lo.grenades).toEqual(['flash', 'flash']);
  });

  it('blocks concrete 100% while allowing wallbangs through wood, metal & drywall on Testbahn 04', () => {
    const rangeMap = createShootingRangeMap();
    const allBoxes = [...rangeMap.boxes, ...expandStairsToBoxes(rangeMap.stairs)];

    // Ray through solid concrete panel at X=-11.7
    const resConcrete = raycastWorldWithWallbangs(
      allBoxes,
      { x: -11.7, y: 1.2, z: -10 },
      { x: 0, y: 0, z: -1 },
      20,
      0.85
    );
    expect(resConcrete.stopDist).toBeLessThan(4.5);
    expect(resConcrete.impacts[0]?.penetrated).toBe(false);

    // Ray through wood crate at X=-8.9 penetrates beyond Z=-14.2!
    const resWood = raycastWorldWithWallbangs(
      allBoxes,
      { x: -8.9, y: 1.2, z: -10 },
      { x: 0, y: 0, z: -1 },
      20,
      0.85
    );
    expect(resWood.stopDist).toBeGreaterThan(10);
    expect(resWood.impacts[0]?.penetrated).toBe(true);
    expect(resWood.impacts[0]?.damageMultiplierAfter).toBeGreaterThan(0.3);
    expect(resWood.impacts[0]?.damageMultiplierAfter).toBeLessThan(0.9);

    // End-to-end shot in Shooting Range simulation: hit target behind drywall, fail behind concrete
    const sim = new MatchSimulation({
      mode: 'shooting_range',
      botDifficulty: 'tactician',
      humans: [{ id: 'p1', name: 'Tester', team: 'attack' }],
      seed: 42,
    });
    const p1 = sim.players[0];

    // Shoot straight at target behind CONCRETE (X=-11.7, Z=-16.2)
    p1.pos = { x: -11.7, y: 0, z: -11 };
    sim.setPlayerInput('p1', {
      moveForward: 0,
      moveRight: 0,
      yaw: 0,
      pitch: -0.05,
      sprint: false,
      walk: false,
      crouch: false,
      jump: false,
      lean: 0,
      fire: true,
      fireJustPressed: true,
      ads: true,
      reload: false,
      interact: false,
      slot: 1,
      seq: 1,
    });
    sim.step(1 / 60);
    const concreteTarget = sim.targets.find((t) => t.id === 'tgt_wb_concrete')!;
    expect(concreteTarget.hp).toBe(100);

    // Move in front of DRYWALL (X=-3.3, Z=-11), let cooldown expire & fire through drywall!
    p1.pos = { x: -3.3, y: 0, z: -11 };
    p1.adsAmount = 1;
    p1.fireCooldown = 0;
    sim.setPlayerInput('p1', {
      moveForward: 0,
      moveRight: 0,
      yaw: 0,
      pitch: -0.04,
      sprint: false,
      walk: false,
      crouch: false,
      jump: false,
      lean: 0,
      fire: true,
      fireJustPressed: true,
      ads: true,
      reload: false,
      interact: false,
      slot: 1,
      seq: 2,
    });
    sim.step(1 / 60);
    const drywallTarget = sim.targets.find((t) => t.id === 'tgt_wb_drywall')!;
    expect(drywallTarget.hp).toBeLessThan(100);
    expect(drywallTarget.lastWallbang).toBe(true);
  });
});
