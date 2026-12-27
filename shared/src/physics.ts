import {
  MATCH_RULES,
  type HitZone,
  type MapBox,
  type MapDefinition,
  type PlayerInput,
  type PlayerState,
  type ShootingTarget,
  type SmokeCloud,
  type StairSegment,
  type SurfaceMaterial,
  type Vec3,
} from './types.js';
import type { EffectiveWeaponStats } from './weapons.js';

export function vec3Add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function vec3Sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function vec3Scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function vec3Dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function vec3Len(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

export function vec3Dist(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function vec3Norm(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z);
  if (l < 1e-6) return { x: 0, y: 0, z: -1 };
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

/** Forward direction from yaw (0 = -Z, PI/2 = -X) and pitch (+ = up) */
export function aimDirection(yaw: number, pitch: number): Vec3 {
  const cosP = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosP,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosP,
  };
}

/** Right vector horizontal from yaw */
export function rightVector(yaw: number): Vec3 {
  return {
    x: Math.cos(yaw),
    y: 0,
    z: -Math.sin(yaw),
  };
}

export function getPlayerHeight(crouchAmount: number): number {
  return lerp(
    MATCH_RULES.PLAYER_HEIGHT_STAND,
    MATCH_RULES.PLAYER_HEIGHT_CROUCH,
    crouchAmount
  );
}

export function getPlayerEyePosition(player: Pick<PlayerState, 'pos' | 'yaw' | 'crouchAmount' | 'leanAmount'>): Vec3 {
  const eyeH = lerp(
    MATCH_RULES.EYE_HEIGHT_STAND,
    MATCH_RULES.EYE_HEIGHT_CROUCH,
    player.crouchAmount
  );
  const r = rightVector(player.yaw);
  const leanOff = player.leanAmount * MATCH_RULES.LEAN_OFFSET_X;
  const leanDip = Math.abs(player.leanAmount) * 0.06;
  return {
    x: player.pos.x + r.x * leanOff,
    y: player.pos.y + eyeH - leanDip,
    z: player.pos.z + r.z * leanOff,
  };
}

const MAX_STEP_UP = 0.58;
const MAX_STEP_DOWN = 0.52;

/** Evaluate highest supported height of a stair segment beneath a player cylinder of `pad` radius */
export function getStairHeightAt(stair: StairSegment, x: number, z: number, pad = 0): number | null {
  if (
    x + pad < stair.minX ||
    x - pad > stair.maxX ||
    z + pad < stair.minZ ||
    z - pad > stair.maxZ
  ) {
    return null;
  }
  let t: number;
  if (stair.axis === 'z') {
    const span = Math.max(0.01, stair.maxZ - stair.minZ);
    // Support cylinder on its uphill-most contact point within [z - pad, z + pad] so bottom & top transitions are 100% seamless!
    const sampleZ = clamp(z + stair.ascendDir * pad, stair.minZ, stair.maxZ);
    t = stair.ascendDir === 1 ? (sampleZ - stair.minZ) / span : (stair.maxZ - sampleZ) / span;
  } else {
    const span = Math.max(0.01, stair.maxX - stair.minX);
    const sampleX = clamp(x + stair.ascendDir * pad, stair.minX, stair.maxX);
    t = stair.ascendDir === 1 ? (sampleX - stair.minX) / span : (stair.maxX - sampleX) / span;
  }
  t = clamp(t, 0, 1);
  return stair.yStart + t * (stair.yEnd - stair.yStart);
}

/** Generate collision boxes for stair steps (used for raycasts & grenades) */
export function expandStairsToBoxes(stairs: StairSegment[]): MapBox[] {
  const result: MapBox[] = [];
  for (const s of stairs) {
    const n = Math.max(2, s.steps);
    const dy = (s.yEnd - s.yStart) / n;
    for (let i = 0; i < n; i++) {
      const f0 = i / n;
      const f1 = (i + 1) / n;
      const topY = s.yStart + (i + 1) * dy;
      const botY = Math.max(s.yStart - 0.15, topY - Math.max(0.32, dy * 1.6));
      if (s.axis === 'z') {
        const z0 =
          s.ascendDir === 1
            ? s.minZ + f0 * (s.maxZ - s.minZ)
            : s.maxZ - f1 * (s.maxZ - s.minZ);
        const z1 =
          s.ascendDir === 1
            ? s.minZ + f1 * (s.maxZ - s.minZ)
            : s.maxZ - f0 * (s.maxZ - s.minZ);
        result.push({
          id: `${s.id}_step_${i}`,
          min: { x: s.minX, y: botY, z: Math.min(z0, z1) },
          max: { x: s.maxX, y: topY, z: Math.max(z0, z1) },
          material: s.material,
          color: s.color,
          tag: 'stair_step',
        });
      } else {
        const x0 =
          s.ascendDir === 1
            ? s.minX + f0 * (s.maxX - s.minX)
            : s.maxX - f1 * (s.maxX - s.minX);
        const x1 =
          s.ascendDir === 1
            ? s.minX + f1 * (s.maxX - s.minX)
            : s.maxX - f0 * (s.maxX - s.minX);
        result.push({
          id: `${s.id}_step_${i}`,
          min: { x: Math.min(x0, x1), y: botY, z: s.minZ },
          max: { x: Math.max(x0, x1), y: topY, z: s.maxZ },
          material: s.material,
          color: s.color,
          tag: 'stair_step',
        });
      }
    }
  }
  return result;
}

export interface RayBoxHit {
  dist: number;
  point: Vec3;
  normal: Vec3;
  box: MapBox;
}

export function raycastAABB(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  b: MapBox
): RayBoxHit | null {
  let tmin = 0;
  let tmax = maxDist;
  let hitAxis: 'x' | 'y' | 'z' = 'x';
  let hitSign = 1;

  const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];
  for (const ax of axes) {
    const o = origin[ax];
    const d = dir[ax];
    const bmin = b.min[ax];
    const bmax = b.max[ax];
    if (Math.abs(d) < 1e-8) {
      if (o < bmin || o > bmax) return null;
    } else {
      const inv = 1 / d;
      let t1 = (bmin - o) * inv;
      let t2 = (bmax - o) * inv;
      let sign = -1;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
        sign = 1;
      }
      if (t1 > tmin) {
        tmin = t1;
        hitAxis = ax;
        hitSign = sign;
      }
      if (t2 < tmax) {
        tmax = t2;
      }
      if (tmin > tmax) return null;
    }
  }

  if (tmin <= 0.001 || tmin > maxDist) return null;
  const normal: Vec3 = { x: 0, y: 0, z: 0 };
  normal[hitAxis] = hitSign;
  return {
    dist: tmin,
    point: {
      x: origin.x + dir.x * tmin,
      y: origin.y + dir.y * tmin,
      z: origin.z + dir.z * tmin,
    },
    normal,
    box: b,
  };
}

export interface WallbangSegment {
  dist: number;
  point: Vec3;
  normal: Vec3;
  material: SurfaceMaterial;
  penetrated: boolean;
  damageMultiplierAfter: number;
}

export interface WorldRayResult {
  stopDist: number;
  stopPoint: Vec3;
  impacts: WallbangSegment[];
}

export function isPenetrableBox(b: MapBox): boolean {
  if (b.penetrationMultiplier !== undefined && b.penetrationMultiplier > 0) {
    return true;
  }
  return b.material === 'wood' || b.material === 'drywall' || b.material === 'metal';
}

export function getBoxPenetrationMultiplier(b: MapBox): number {
  if (b.penetrationMultiplier !== undefined) return b.penetrationMultiplier;
  if (b.material === 'drywall') return 0.72;
  if (b.material === 'wood') return 0.62;
  if (b.material === 'metal') return 0.5;
  return 0;
}

/**
 * Traces a bullet ray through map boxes + stair boxes.
 * - Solid concrete / gravel / steel_stairs stop bullets immediately (0% wallbang).
 * - Thin wood crates, sheet metal, drywall allow wallbangs with reduced damage!
 */
export function raycastWorldWithWallbangs(
  allBoxes: MapBox[],
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  weaponWallbangPower: number
): WorldRayResult {
  const hits: RayBoxHit[] = [];
  for (const b of allBoxes) {
    if (b.visualOnly) continue;
    const h = raycastAABB(origin, dir, maxDist, b);
    if (h) hits.push(h);
  }
  hits.sort((a, b) => a.dist - b.dist);

  const impacts: WallbangSegment[] = [];
  let damageMult = 1.0;
  let penetrations = 0;

  for (const h of hits) {
    const canPenetrate =
      isPenetrableBox(h.box) && weaponWallbangPower > 0.25 && penetrations < 2;
    if (!canPenetrate) {
      impacts.push({
        dist: h.dist,
        point: h.point,
        normal: h.normal,
        material: h.box.material,
        penetrated: false,
        damageMultiplierAfter: 0,
      });
      return {
        stopDist: h.dist,
        stopPoint: h.point,
        impacts,
      };
    }
    const basePen = getBoxPenetrationMultiplier(h.box);
    // Blend box penetration with weapon wallbang power
    const stepMult = clamp(basePen * (0.72 + weaponWallbangPower * 0.4), 0.28, 0.85);
    damageMult *= stepMult;
    penetrations++;
    impacts.push({
      dist: h.dist,
      point: h.point,
      normal: h.normal,
      material: h.box.material,
      penetrated: true,
      damageMultiplierAfter: damageMult,
    });
  }

  return {
    stopDist: maxDist,
    stopPoint: {
      x: origin.x + dir.x * maxDist,
      y: origin.y + dir.y * maxDist,
      z: origin.z + dir.z * maxDist,
    },
    impacts,
  };
}

/** Check whether a ray segment (a -> b) passes through a smoke cloud sphere */
export function rayIntersectsSphere(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  center: Vec3,
  radius: number
): boolean {
  const oc = vec3Sub(origin, center);
  const b = vec3Dot(oc, dir);
  const c = vec3Dot(oc, oc) - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return false;
  const sqrtD = Math.sqrt(disc);
  const t1 = -b - sqrtD;
  const t2 = -b + sqrtD;
  return (t1 >= 0 && t1 <= maxDist) || (t2 >= 0 && t2 <= maxDist) || (t1 < 0 && t2 > maxDist);
}

/** True if point B is visually visible from point A (not blocked by solid boxes OR active smokes) */
export function hasLineOfSight(
  allBoxes: MapBox[],
  a: Vec3,
  b: Vec3,
  smokes: SmokeCloud[] = []
): boolean {
  const diff = vec3Sub(b, a);
  const dist = vec3Len(diff);
  if (dist < 0.05) return true;
  const dir = vec3Scale(diff, 1 / dist);

  for (const s of smokes) {
    if (s.remaining <= 0) continue;
    if (rayIntersectsSphere(a, dir, dist, s.pos, s.radius * 0.92)) {
      return false;
    }
  }

  for (const bx of allBoxes) {
    if (bx.visualOnly) continue;
    const h = raycastAABB(a, dir, dist - 0.08, bx);
    if (h) return false;
  }
  return true;
}

export interface PlayerRayHit {
  playerId: string;
  zone: HitZone;
  dist: number;
  point: Vec3;
}

export interface HitboxPose {
  id: string;
  alive: boolean;
  pos: Vec3;
  yaw: number;
  crouchAmount: number;
  leanAmount: number;
}

/** Raycast against humanoid 3-zone hitboxes (Head / Body / Legs) with real crouch + Q/E lean offset */
export function raycastPlayers(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  poses: HitboxPose[],
  excludeId: string
): PlayerRayHit | null {
  let best: PlayerRayHit | null = null;

  for (const p of poses) {
    if (!p.alive || p.id === excludeId) continue;
    const h = getPlayerHeight(p.crouchAmount);
    const r = rightVector(p.yaw);
    const leanOff = p.leanAmount * MATCH_RULES.LEAN_OFFSET_X;

    // 1. Head box (shifted by full lean offset)
    const headCenterX = p.pos.x + r.x * leanOff;
    const headCenterZ = p.pos.z + r.z * leanOff;
    const headTop = p.pos.y + h;
    const headBot = headTop - 0.34;
    const headBox: MapBox = {
      id: 'head',
      min: { x: headCenterX - 0.19, y: headBot, z: headCenterZ - 0.19 },
      max: { x: headCenterX + 0.19, y: headTop + 0.04, z: headCenterZ + 0.19 },
      material: 'concrete',
      color: '',
    };

    // 2. Torso box (narrower core chest plate carrier — shifted by 55% lean offset)
    const torsoX = p.pos.x + r.x * leanOff * 0.55;
    const torsoZ = p.pos.z + r.z * leanOff * 0.55;
    const legTop = p.pos.y + h * 0.44;
    const torsoBox: MapBox = {
      id: 'body',
      min: { x: torsoX - 0.22, y: legTop, z: torsoZ - 0.22 },
      max: { x: torsoX + 0.22, y: headBot, z: torsoZ + 0.22 },
      material: 'concrete',
      color: '',
    };

    // 2b. Left & Right Arm/Shoulder hitboxes (real 4-zone ballistics!)
    const armBot = legTop + 0.08;
    const armTop = headBot - 0.04;
    const leftArmX = torsoX - r.x * 0.3;
    const leftArmZ = torsoZ - r.z * 0.3;
    const rightArmX = torsoX + r.x * 0.3;
    const rightArmZ = torsoZ + r.z * 0.3;
    const leftArmBox: MapBox = {
      id: 'arm_l',
      min: { x: leftArmX - 0.13, y: armBot, z: leftArmZ - 0.13 },
      max: { x: leftArmX + 0.13, y: armTop, z: leftArmZ + 0.13 },
      material: 'concrete',
      color: '',
    };
    const rightArmBox: MapBox = {
      id: 'arm_r',
      min: { x: rightArmX - 0.13, y: armBot, z: rightArmZ - 0.13 },
      max: { x: rightArmX + 0.13, y: armTop, z: rightArmZ + 0.13 },
      material: 'concrete',
      color: '',
    };

    // 3. Legs box (rooted at feet)
    const legsBox: MapBox = {
      id: 'legs',
      min: { x: p.pos.x - 0.25, y: p.pos.y, z: p.pos.z - 0.25 },
      max: { x: p.pos.x + 0.25, y: legTop, z: p.pos.z + 0.25 },
      material: 'concrete',
      color: '',
    };

    const checks: Array<{ zone: HitZone; b: MapBox }> = [
      { zone: 'head', b: headBox },
      { zone: 'body', b: torsoBox },
      { zone: 'arms', b: leftArmBox },
      { zone: 'arms', b: rightArmBox },
      { zone: 'legs', b: legsBox },
    ];

    for (const c of checks) {
      const hit = raycastAABB(origin, dir, best ? best.dist : maxDist, c.b);
      if (hit && (!best || hit.dist < best.dist)) {
        best = {
          playerId: p.id,
          zone: c.zone,
          dist: hit.dist,
          point: hit.point,
        };
      }
    }
  }

  return best;
}

export interface TargetRayHit {
  target: ShootingTarget;
  zone: HitZone;
  dist: number;
  point: Vec3;
}

export function raycastShootingTargets(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  targets: ShootingTarget[]
): TargetRayHit | null {
  let best: TargetRayHit | null = null;
  for (const t of targets) {
    if (t.respawnTimer > 0) continue;
    const checks: Array<{ zone: HitZone; b: MapBox }> = [
      {
        zone: 'head',
        b: {
          id: 'th',
          min: { x: t.pos.x - 0.2, y: t.pos.y + 1.42, z: t.pos.z - 0.16 },
          max: { x: t.pos.x + 0.2, y: t.pos.y + 1.82, z: t.pos.z + 0.16 },
          material: 'metal',
          color: '',
        },
      },
      {
        zone: 'body',
        b: {
          id: 'tb',
          min: { x: t.pos.x - 0.32, y: t.pos.y + 0.72, z: t.pos.z - 0.16 },
          max: { x: t.pos.x + 0.32, y: t.pos.y + 1.42, z: t.pos.z + 0.16 },
          material: 'metal',
          color: '',
        },
      },
      {
        zone: 'legs',
        b: {
          id: 'tl',
          min: { x: t.pos.x - 0.25, y: t.pos.y + 0.05, z: t.pos.z - 0.16 },
          max: { x: t.pos.x + 0.25, y: t.pos.y + 0.72, z: t.pos.z + 0.16 },
          material: 'metal',
          color: '',
        },
      },
    ];
    for (const c of checks) {
      const hit = raycastAABB(origin, dir, best ? best.dist : maxDist, c.b);
      if (hit && (!best || hit.dist < best.dist)) {
        best = { target: t, zone: c.zone, dist: hit.dist, point: hit.point };
      }
    }
  }
  return best;
}

/** Test if cylinder/AABB player collides horizontally with any solid map box or stair body */
function collidesHorizontally(
  boxes: MapBox[],
  x: number,
  y: number,
  z: number,
  radius: number,
  height: number,
  stairs: StairSegment[] = []
): boolean {
  const minX = x - radius;
  const maxX = x + radius;
  const minZ = z - radius;
  const maxZ = z + radius;
  const minY = y + 0.04;
  const maxY = y + height - 0.03;

  for (const b of boxes) {
    if (b.visualOnly) continue;
    if (
      maxX > b.min.x &&
      minX < b.max.x &&
      maxZ > b.min.z &&
      minZ < b.max.z &&
      maxY > b.min.y &&
      minY < b.max.y
    ) {
      return true;
    }
  }

  // Solid side/back collision against staircases ONLY when stair tread is higher than step-up reach!
  for (const s of stairs) {
    if (maxX > s.minX && minX < s.maxX && maxZ > s.minZ && minZ < s.maxZ) {
      const cx = clamp(x, s.minX, s.maxX);
      const cz = clamp(z, s.minZ, s.maxZ);
      const sh = getStairHeightAt(s, cx, cz, 0);
      if (sh !== null && maxY > s.yStart + 0.05 && y + MAX_STEP_UP < sh) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Gently pushes (pos.x, pos.z) out of any horizontal AABB or high stair-side overlap
 * along the minimum translation vector so a player can NEVER become stuck!
 */
function resolveHorizontalPenetration(
  boxes: MapBox[],
  stairs: StairSegment[],
  pos: Vec3,
  radius: number,
  height: number
): void {
  const eps = 0.0015;
  const maxPush = radius * 1.35;

  for (let iter = 0; iter < 4; iter++) {
    let pushed = false;
    const minY = pos.y + 0.04;
    const maxY = pos.y + height - 0.03;

    for (const b of boxes) {
      if (b.visualOnly) continue;
      if (maxY <= b.min.y || minY >= b.max.y) continue;
      const minX = pos.x - radius;
      const maxX = pos.x + radius;
      const minZ = pos.z - radius;
      const maxZ = pos.z + radius;
      if (maxX <= b.min.x || minX >= b.max.x || maxZ <= b.min.z || minZ >= b.max.z) {
        continue;
      }

      const dLeft = maxX - b.min.x;
      const dRight = b.max.x - minX;
      const dBack = maxZ - b.min.z;
      const dFwd = b.max.z - minZ;
      const minPen = Math.min(dLeft, dRight, dBack, dFwd);
      if (minPen > maxPush) continue;

      if (minPen === dLeft) pos.x -= dLeft + eps;
      else if (minPen === dRight) pos.x += dRight + eps;
      else if (minPen === dBack) pos.z -= dBack + eps;
      else pos.z += dFwd + eps;
      pushed = true;
    }

    for (const s of stairs) {
      if (maxY <= s.yStart + 0.05) continue;
      const minX = pos.x - radius;
      const maxX = pos.x + radius;
      const minZ = pos.z - radius;
      const maxZ = pos.z + radius;
      if (maxX <= s.minX || minX >= s.maxX || maxZ <= s.minZ || minZ >= s.maxZ) {
        continue;
      }
      const cx = clamp(pos.x, s.minX, s.maxX);
      const cz = clamp(pos.z, s.minZ, s.maxZ);
      const sh = getStairHeightAt(s, cx, cz, 0);
      if (sh === null || pos.y + MAX_STEP_UP >= sh) continue;

      const dLeft = maxX - s.minX;
      const dRight = s.maxX - minX;
      const dBack = maxZ - s.minZ;
      const dFwd = s.maxZ - minZ;
      const minPen = Math.min(dLeft, dRight, dBack, dFwd);
      if (minPen > maxPush) continue;

      if (minPen === dLeft) pos.x -= dLeft + eps;
      else if (minPen === dRight) pos.x += dRight + eps;
      else if (minPen === dBack) pos.z -= dBack + eps;
      else pos.z += dFwd + eps;
      pushed = true;
    }

    if (!pushed) break;
  }
}

const NON_WALKABLE_TAGS = new Set<MapBox['tag']>([
  'wall',
  'railing',
  'pillar',
  'trim',
  'drywall',
  'metal_plate',
]);

/** Find highest walkable floor/stair surface beneath player footprint */
export function findGroundSupport(
  map: MapDefinition,
  x: number,
  y: number,
  z: number,
  radius: number,
  maxStepUp: number
): { groundY: number; surface: SurfaceMaterial } | null {
  let bestY = -Infinity;
  let bestSurface: SurfaceMaterial = 'concrete';
  const maxReachY = y + maxStepUp;
  const footR = Math.max(0.05, radius - 0.002);

  // Check static walkable boxes using unified full player radius (zero dead-zone at stair landings or crate ledges!)
  for (const b of map.boxes) {
    if (b.visualOnly || (b.tag && NON_WALKABLE_TAGS.has(b.tag))) continue;
    if (
      x + footR > b.min.x &&
      x - footR < b.max.x &&
      z + footR > b.min.z &&
      z - footR < b.max.z
    ) {
      if (b.max.y <= maxReachY && b.max.y > bestY) {
        bestY = b.max.y;
        bestSurface = b.material;
      }
    }
  }

  // Check smooth walkable stair ramps using unified full player radius on uphill contact edge!
  for (const s of map.stairs) {
    const sh = getStairHeightAt(s, x, z, footR);
    if (sh !== null && sh <= maxReachY + 0.06 && sh > bestY) {
      bestY = sh;
      bestSurface = s.material;
    }
  }

  if (bestY === -Infinity) return null;
  return { groundY: bestY, surface: bestSurface };
}

/** Find lowest ceiling above player head across full player radius */
function findCeilingY(
  boxes: MapBox[],
  x: number,
  y: number,
  z: number,
  radius: number
): number {
  let lowest = Infinity;
  const headR = Math.max(0.05, radius - 0.002);
  for (const b of boxes) {
    if (b.visualOnly) continue;
    if (
      x + headR > b.min.x &&
      x - headR < b.max.x &&
      z + headR > b.min.z &&
      z - headR < b.max.z
    ) {
      if (b.min.y >= y + 0.5 && b.min.y < lowest) {
        lowest = b.min.y;
      }
    }
  }
  return lowest;
}

export interface MoveResult {
  movedDist: number;
  landedHard: boolean;
  startedVault: boolean;
}

/**
 * Checks if a waist-to-chest-high climbable obstacle ledge (0.52m..1.38m) stands directly ahead
 * with clear headroom on top, returning the clean landing position for smooth tactical mantling.
 */
function findVaultTarget(
  map: MapDefinition,
  player: PlayerState,
  radius: number
): Vec3 | null {
  const fwdX = -Math.sin(player.yaw);
  const fwdZ = -Math.cos(player.yaw);
  const standH = MATCH_RULES.PLAYER_HEIGHT_STAND;

  for (const probeDist of [0.68, 0.92]) {
    const tx = clamp(
      player.pos.x + fwdX * probeDist,
      map.bounds.minX + radius,
      map.bounds.maxX - radius
    );
    const tz = clamp(
      player.pos.z + fwdZ * probeDist,
      map.bounds.minZ + radius,
      map.bounds.maxZ - radius
    );

    let bestTopY = -Infinity;
    for (const b of map.boxes) {
      if (b.visualOnly || (b.tag && NON_WALKABLE_TAGS.has(b.tag))) continue;
      if (tx + radius * 0.65 > b.min.x && tx - radius * 0.65 < b.max.x && tz + radius * 0.65 > b.min.z && tz - radius * 0.65 < b.max.z) {
        const rise = b.max.y - player.pos.y;
        if (rise >= MATCH_RULES.VAULT_MIN_HEIGHT && rise <= MATCH_RULES.VAULT_MAX_HEIGHT && b.max.y > bestTopY) {
          bestTopY = b.max.y;
        }
      }
    }

    if (bestTopY === -Infinity) continue;
    const ceilY = findCeilingY(map.boxes, tx, bestTopY, tz, radius);
    if (ceilY - bestTopY < standH + 0.06) continue;
    if (collidesHorizontally(map.boxes, tx, bestTopY, tz, radius, standH, map.stairs)) continue;
    return { x: tx, y: bestTopY, z: tz };
  }
  return null;
}

/**
 * Advances Modern-Tactical player movement:
 * - Shift = Tactical Sprint (high-ready weapon carry, sprint-to-fire delay)
 * - Alt/C = Silent Walk (quiet footsteps, crisp aim)
 * - Ctrl = Crouch (lower height & tighter aim)
 * - Q/E = Tactical Lean (smooth camera + hitbox offset)
 * - Space near waist/chest cover = Smooth Obstacle Vaulting / Mantling!
 * - Zero-Jump seamless step-up across all staircases & curbs
 */
export function movePlayer(
  map: MapDefinition,
  player: PlayerState,
  input: PlayerInput,
  weaponStats: EffectiveWeaponStats,
  dt: number,
  frozen: boolean
): MoveResult {
  // Always allow looking & lean/ADS updates smoothly even during freeze
  player.yaw = input.yaw;
  player.pitch = clamp(input.pitch, -1.48, 1.48);

  // Active obstacle vault / mantle arc interpolation!
  if (player.vaultTimer > 0 && player.vaultStartPos && player.vaultEndPos) {
    player.vaultTimer = Math.max(0, player.vaultTimer - dt);
    const dur = Math.max(0.05, player.vaultDuration || MATCH_RULES.VAULT_DURATION);
    const t = clamp(1 - player.vaultTimer / dur, 0, 1);
    const easeVert = t < 0.55 ? (t / 0.55) * (t / 0.55) * (3 - 2 * (t / 0.55)) : 1;
    const easeHoriz = t * t * (3 - 2 * t);
    const prevX = player.pos.x;
    const prevZ = player.pos.z;
    player.pos.x = lerp(player.vaultStartPos.x, player.vaultEndPos.x, easeHoriz);
    player.pos.z = lerp(player.vaultStartPos.z, player.vaultEndPos.z, easeHoriz);
    player.pos.y = lerp(player.vaultStartPos.y, player.vaultEndPos.y, easeVert) + Math.sin(t * Math.PI) * 0.14;
    player.vel.x = 0;
    player.vel.y = 0;
    player.vel.z = 0;
    player.isSprinting = false;
    player.adsAmount = Math.max(0, player.adsAmount - dt * 8);
    if (player.vaultTimer <= 0) {
      player.pos.x = player.vaultEndPos.x;
      player.pos.y = player.vaultEndPos.y;
      player.pos.z = player.vaultEndPos.z;
      player.onGround = true;
      player.vaultStartPos = undefined;
      player.vaultEndPos = undefined;
    }
    return {
      movedDist: Math.hypot(player.pos.x - prevX, player.pos.z - prevZ),
      landedHard: false,
      startedVault: false,
    };
  }

  // Smooth crouch transition (prevent uncrouching into low ceiling or overhanging slab edge!)
  let targetCrouch = input.crouch ? 1 : 0;
  if (targetCrouch === 0 && player.crouchAmount > 0.05) {
    const ceilY = findCeilingY(
      map.boxes,
      player.pos.x,
      player.pos.y,
      player.pos.z,
      MATCH_RULES.PLAYER_RADIUS
    );
    const blockedByOverhang = collidesHorizontally(
      map.boxes,
      player.pos.x,
      player.pos.y,
      player.pos.z,
      MATCH_RULES.PLAYER_RADIUS,
      MATCH_RULES.PLAYER_HEIGHT_STAND + 0.04,
      map.stairs
    );
    if (ceilY - player.pos.y < MATCH_RULES.PLAYER_HEIGHT_STAND + 0.05 || blockedByOverhang) {
      targetCrouch = 1;
    }
  }
  player.crouchAmount = lerp(player.crouchAmount, targetCrouch, Math.min(1, dt * 13));

  // Smooth Q/E lean transition (blocked if wall immediately blocks head offset)
  let targetLean: number = input.lean;
  if (targetLean !== 0 && !player.isSprinting) {
    const r = rightVector(player.yaw);
    const eyeH = lerp(
      MATCH_RULES.EYE_HEIGHT_STAND,
      MATCH_RULES.EYE_HEIGHT_CROUCH,
      player.crouchAmount
    );
    const probeX = player.pos.x + r.x * targetLean * (MATCH_RULES.LEAN_OFFSET_X + 0.2);
    const probeZ = player.pos.z + r.z * targetLean * (MATCH_RULES.LEAN_OFFSET_X + 0.2);
    if (
      collidesHorizontally(
        map.boxes,
        probeX,
        player.pos.y + eyeH - 0.45,
        probeZ,
        0.18,
        0.5,
        map.stairs
      )
    ) {
      targetLean = targetLean * 0.25;
    }
  } else if (player.isSprinting) {
    targetLean = 0;
  }
  player.leanAmount = lerp(player.leanAmount, targetLean, Math.min(1, dt * 14));

  // ADS transition
  const canAds =
    !player.isSprinting &&
    player.reloadTimer <= 0 &&
    player.equipTimer <= 0 &&
    (player.activeSlot === 1 || player.activeSlot === 2);
  const targetAds = canAds && input.ads ? 1 : 0;
  const adsRate = 1 / Math.max(0.06, weaponStats.adsTime);
  if (player.adsAmount < targetAds) {
    player.adsAmount = Math.min(targetAds, player.adsAmount + adsRate * dt);
  } else if (player.adsAmount > targetAds) {
    player.adsAmount = Math.max(targetAds, player.adsAmount - adsRate * 1.3 * dt);
  }

  if (frozen || player.isPlanting || player.isDefusing) {
    player.vel.x = 0;
    player.vel.z = 0;
    player.isSprinting = false;
    player.isWalking = false;
    return { movedDist: 0, landedHard: false, startedVault: false };
  }

  // Movement vector
  let f = clamp(input.moveForward, -1, 1);
  let rMove = clamp(input.moveRight, -1, 1);
  const mag = Math.hypot(f, rMove);
  if (mag > 1) {
    f /= mag;
    rMove /= mag;
  }

  const wantsSprint =
    input.sprint &&
    f > 0.35 &&
    !input.crouch &&
    !input.walk &&
    !input.ads &&
    !input.fire &&
    player.onGround;

  if (player.isSprinting && !wantsSprint) {
    player.sprintToFireTimer = Math.max(
      player.sprintToFireTimer,
      weaponStats.sprintToFireTime
    );
  }
  player.isSprinting = wantsSprint;
  player.isWalking = !wantsSprint && (input.walk || player.crouchAmount > 0.45);

  // Target horizontal speed
  let speed = weaponStats.moveSpeed;
  if (wantsSprint) {
    speed = weaponStats.sprintSpeed;
  } else if (player.crouchAmount > 0.5) {
    speed *= 0.48;
  } else if (input.walk) {
    speed *= 0.54;
  } else if (player.adsAmount > 0.35) {
    speed *= 0.62;
  }

  const fwdX = -Math.sin(player.yaw);
  const fwdZ = -Math.cos(player.yaw);
  const rVec = rightVector(player.yaw);

  const wishVx = (fwdX * f + rVec.x * rMove) * speed;
  const wishVz = (fwdZ * f + rVec.z * rMove) * speed;

  // Weighty realistic tactical ground acceleration & crisp counter-strafe braking
  const isStopping = mag < 0.05;
  const accel = player.onGround ? (isStopping ? 16.5 : 13.5) : 3.8;
  player.vel.x = lerp(player.vel.x, wishVx, Math.min(1, dt * accel));
  player.vel.z = lerp(player.vel.z, wishVz, Math.min(1, dt * accel));
  if (isStopping && player.onGround && Math.hypot(player.vel.x, player.vel.z) < 0.08) {
    player.vel.x = 0;
    player.vel.z = 0;
  }

  // Vaulting / Mantling over waist-to-chest cover (Space + forward) OR normal Jump!
  let startedVault = false;
  if (input.jump && player.onGround) {
    const vaultTarget =
      f > 0.3 && !input.crouch
        ? findVaultTarget(map, player, MATCH_RULES.PLAYER_RADIUS)
        : null;
    if (vaultTarget) {
      player.vaultDuration = MATCH_RULES.VAULT_DURATION;
      player.vaultTimer = MATCH_RULES.VAULT_DURATION;
      player.vaultStartPos = { ...player.pos };
      player.vaultEndPos = vaultTarget;
      player.onGround = false;
      player.isSprinting = false;
      player.adsAmount = 0;
      startedVault = true;
      return { movedDist: 0, landedHard: false, startedVault: true };
    }
    player.vel.y = MATCH_RULES.JUMP_SPEED;
    player.onGround = false;
  }

  // Gravity
  player.vel.y -= MATCH_RULES.GRAVITY * dt;

  const height = getPlayerHeight(player.crouchAmount);
  const radius = MATCH_RULES.PLAYER_RADIUS;
  const startX = player.pos.x;
  const startZ = player.pos.z;

  // Ensure player never starts a tick trapped inside any edge overlap!
  resolveHorizontalPenetration(map.boxes, map.stairs, player.pos, radius, height);

  // Horizontal step-slide movement with seamless stair climbing, ceiling check & downhill stickiness
  const wasGroundedBeforeMove = player.onGround && !input.jump;
  const tryMoveTo = (nx: number, nz: number): boolean => {
    const sup = findGroundSupport(map, nx, player.pos.y, nz, radius, MAX_STEP_UP);
    let candidateY = player.pos.y;
    if (sup && wasGroundedBeforeMove) {
      if (sup.groundY > player.pos.y) {
        // Verify ceiling headroom at stepped-up height before stepping up
        const ceilY = findCeilingY(map.boxes, nx, sup.groundY, nz, radius);
        if (ceilY - sup.groundY >= height + 0.02) {
          candidateY = sup.groundY;
        }
      } else if (sup.groundY >= player.pos.y - MAX_STEP_DOWN) {
        // Follow descending stairs smoothly without breaking onGround or sprinting!
        candidateY = sup.groundY;
      }
    }

    if (!collidesHorizontally(map.boxes, nx, candidateY, nz, radius, height, map.stairs)) {
      player.pos.x = nx;
      player.pos.z = nz;
      if (wasGroundedBeforeMove && Math.abs(candidateY - player.pos.y) > 1e-4) {
        player.pos.y = candidateY;
        if (sup) player.surface = sup.surface;
      }
      return true;
    }

    // Fallback: try stepping up onto MAX_STEP_UP clearance if grounded or mid-jump near a stair/ledge lip
    const stepProbeY = sup && sup.groundY > player.pos.y ? sup.groundY : player.pos.y + MAX_STEP_UP;
    if (stepProbeY <= player.pos.y + MAX_STEP_UP + 0.02) {
      const ceilY = findCeilingY(map.boxes, nx, stepProbeY, nz, radius);
      if (
        ceilY - stepProbeY >= height + 0.02 &&
        !collidesHorizontally(map.boxes, nx, stepProbeY, nz, radius, height, map.stairs)
      ) {
        const settle = findGroundSupport(map, nx, stepProbeY, nz, radius, 0.08);
        const finalY = settle ? settle.groundY : stepProbeY;
        if (!collidesHorizontally(map.boxes, nx, finalY, nz, radius, height, map.stairs)) {
          player.pos.x = nx;
          player.pos.z = nz;
          player.pos.y = finalY;
          if (settle) {
            player.surface = settle.surface;
            if (player.vel.y <= 0) {
              player.vel.y = 0;
              player.onGround = true;
            }
          }
          return true;
        }
      }
    }
    return false;
  };

  // Try full 2D move first so angled/stair movement doesn't snag on axis order, then slide per axis!
  const targetX = player.pos.x + player.vel.x * dt;
  const targetZ = player.pos.z + player.vel.z * dt;
  if (!tryMoveTo(targetX, targetZ)) {
    if (!tryMoveTo(targetX, player.pos.z)) {
      player.vel.x = 0;
    }
    if (!tryMoveTo(player.pos.x, targetZ)) {
      player.vel.z = 0;
    }
  }

  // Vertical integration + ground snap
  let landedHard = false;
  const prevVy = player.vel.y;
  const nextY = player.pos.y + player.vel.y * dt;

  // Ceiling check when jumping up
  if (player.vel.y > 0) {
    const ceilY = findCeilingY(map.boxes, player.pos.x, player.pos.y, player.pos.z, radius);
    if (nextY + height > ceilY) {
      player.pos.y = Math.max(player.pos.y, ceilY - height - 0.01);
      player.vel.y = 0;
    } else {
      player.pos.y = nextY;
    }
    player.onGround = false;
  } else {
    const sup = findGroundSupport(
      map,
      player.pos.x,
      player.pos.y,
      player.pos.z,
      radius,
      player.onGround ? MAX_STEP_UP : 0.16
    );
    if (sup && nextY <= sup.groundY + (player.onGround ? MAX_STEP_DOWN : 0.06)) {
      if (!player.onGround && prevVy < -8.5) {
        landedHard = true;
      }
      player.pos.y = sup.groundY;
      player.vel.y = 0;
      player.onGround = true;
      player.surface = sup.surface;
    } else {
      player.pos.y = Math.max(-5, nextY);
      player.onGround = false;
    }
  }

  // Post-vertical depenetration: if falling off a ledge/stair edge slightly grazed a box/stair flank, push cleanly outside!
  resolveHorizontalPenetration(map.boxes, map.stairs, player.pos, radius, height);

  // Clamp to map bounds safely
  player.pos.x = clamp(player.pos.x, map.bounds.minX + radius, map.bounds.maxX - radius);
  player.pos.z = clamp(player.pos.z, map.bounds.minZ + radius, map.bounds.maxZ - radius);

  const movedDist = Math.hypot(player.pos.x - startX, player.pos.z - startZ);
  return { movedDist, landedHard, startedVault };
}
