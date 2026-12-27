import * as THREE from 'three';
import type { MapArchStyle, MapDefinition, MapTheme } from '@deadshift/shared';
import { StaticBatchBuilder } from './meshBatcher.js';

function makeDecalMat(canvas: HTMLCanvasElement, opacity = 0.92): THREE.MeshBasicMaterial {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** Crisp painted Valorant floor wayfinding arrow (e.g. "A ►", "◄ B", "MID ▲") */
function makeFloorArrowMat(label: string, accentHex: string): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  // Subtle dark stencil pad
  ctx.fillStyle = 'rgba(10, 15, 24, 0.42)';
  ctx.beginPath();
  ctx.roundRect(22, 22, 212, 212, 18);
  ctx.fill();

  // Bold Valorant painted directional chevron pointing UP (-Z when placed with rotation)
  ctx.fillStyle = accentHex;
  ctx.beginPath();
  ctx.moveTo(128, 36);
  ctx.lineTo(206, 114);
  ctx.lineTo(172, 114);
  ctx.lineTo(128, 70);
  ctx.lineTo(84, 114);
  ctx.lineTo(50, 114);
  ctx.closePath();
  ctx.fill();

  // Secondary parallel stripe chevron
  ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
  ctx.beginPath();
  ctx.moveTo(128, 86);
  ctx.lineTo(178, 134);
  ctx.lineTo(154, 134);
  ctx.lineTo(128, 108);
  ctx.lineTo(102, 134);
  ctx.lineTo(78, 134);
  ctx.closePath();
  ctx.fill();

  // Giant bold site callout text
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 72px "Inter", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 186, 185);

  return makeDecalMat(c, 0.86);
}

/** Cast-iron storm drain / Tokyo manhole cover */
function makeManholeMat(isTokyo: boolean): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.fillStyle = '#1e2631';
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 10;
  ctx.stroke();

  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.stroke();

  // Concentric radial grip ribs
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(a) * 38, 128 + Math.sin(a) * 38);
    ctx.lineTo(128 + Math.cos(a) * 98, 128 + Math.sin(a) * 98);
    ctx.stroke();
  }

  // Center emblem (Tokyo stylized crest or classic drain slots)
  ctx.fillStyle = isTokyo ? '#0ea5e9' : '#0f172a';
  ctx.beginPath();
  ctx.arc(128, 128, 34, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 4;
  ctx.stroke();

  if (isTokyo) {
    ctx.fillStyle = '#e0f2fe';
    ctx.font = '900 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('渋谷', 128, 129);
  } else {
    ctx.fillStyle = '#090d14';
    for (let s = -18; s <= 18; s += 12) {
      ctx.fillRect(108, 124 + s, 40, 6);
    }
  }

  return makeDecalMat(c, 0.94);
}

/** Industrial / Courtyard square slotted steel floor grate */
function makeDrainGrateMat(): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#090d14';
  ctx.fillRect(8, 8, 240, 240);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 14;
  ctx.strokeRect(12, 12, 232, 232);
  ctx.fillStyle = '#334155';
  for (let x = 28; x <= 216; x += 24) {
    ctx.fillRect(x, 18, 10, 220);
  }
  ctx.fillStyle = '#475569';
  ctx.fillRect(18, 118, 220, 20);
  return makeDecalMat(c, 0.9);
}

/** High-contrast industrial yellow/black hazard chevron strip (placed at stair entries & doors) */
function makeHazardChevronMat(c1: string, c2 = '#111827'): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = c2;
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = c1;
  for (let i = -128; i < 640; i += 64) {
    ctx.beginPath();
    ctx.moveTo(i, 12);
    ctx.lineTo(i + 32, 12);
    ctx.lineTo(i - 22, 116);
    ctx.lineTo(i - 54, 116);
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = c1;
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 504, 120);
  return makeDecalMat(c, 0.85);
}

/** Crisp white Japanese zebra crosswalk bars + yellow tactile braille paving strip */
function makeCrosswalkMat(): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 256);

  ctx.fillStyle = 'rgba(241, 245, 249, 0.84)';
  for (let x = 18; x < 490; x += 72) {
    ctx.fillRect(x, 26, 44, 182);
  }
  // Yellow Tokyo tactile subway guide edge
  ctx.fillStyle = 'rgba(250, 204, 21, 0.9)';
  ctx.fillRect(12, 224, 488, 22);
  ctx.fillStyle = 'rgba(161, 98, 7, 0.55)';
  for (let x = 20; x < 492; x += 18) {
    ctx.fillRect(x, 229, 8, 12);
  }
  return makeDecalMat(c, 0.88);
}

/** Ornate Mediterranean / Arabian circular compass-rose mosaic plaza inlay */
function makeMosaicCompassMat(c1: string, c2: string, ringCol: string): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Outer terracotta/gold ring
  ctx.fillStyle = 'rgba(15, 23, 42, 0.25)';
  ctx.beginPath();
  ctx.arc(256, 256, 240, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = ringCol;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(256, 256, 226, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = c2;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(256, 256, 194, 0, Math.PI * 2);
  ctx.stroke();

  // 8-point Mediterranean / Arabian tile compass star
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const len = i % 2 === 0 ? 186 : 136;
    ctx.fillStyle = i % 2 === 0 ? c1 : c2;
    ctx.beginPath();
    ctx.moveTo(256, 256);
    ctx.lineTo(256 + Math.cos(a - 0.22) * 58, 256 + Math.sin(a - 0.22) * 58);
    ctx.lineTo(256 + Math.cos(a) * len, 256 + Math.sin(a) * len);
    ctx.lineTo(256 + Math.cos(a + 0.22) * 58, 256 + Math.sin(a + 0.22) * 58);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(256, 256, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = c1;
  ctx.lineWidth = 10;
  ctx.stroke();

  return makeDecalMat(c, 0.82);
}

/** Scattered organic petals / leaves / drifting sand / snow floor detail patch */
function makeGroundScatterMat(
  kind: 'sakura' | 'leaves' | 'sand' | 'snow' | 'oil'
): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  let seed = kind.charCodeAt(0) * 997 + kind.charCodeAt(1) * 31;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed & 0xffffff) / 0x1000000;
  };

  if (kind === 'sakura' || kind === 'leaves') {
    const palette =
      kind === 'sakura'
        ? ['#fbcfe8', '#f472b6', '#f9a8d4', '#fdf2f8']
        : ['#65a30d', '#a16207', '#4d7c0f', '#c2522d'];
    for (let i = 0; i < 48; i++) {
      const a = rand() * Math.PI * 2;
      const dist = Math.sqrt(rand()) * 112;
      const px = 128 + Math.cos(a) * dist;
      const py = 128 + Math.sin(a) * dist;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(rand() * Math.PI * 2);
      ctx.fillStyle = palette[i % palette.length];
      ctx.beginPath();
      ctx.ellipse(0, 0, 5 + rand() * 5, 2.5 + rand() * 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  } else {
    const col =
      kind === 'sand'
        ? 'rgba(224, 179, 108, 0.55)'
        : kind === 'snow'
          ? 'rgba(232, 244, 252, 0.72)'
          : 'rgba(15, 23, 42, 0.42)';
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 118);
    grad.addColorStop(0, col);
    grad.addColorStop(0.58, col);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(128, 128, 116, 86, 0.3, 0, Math.PI * 2);
    ctx.fill();
  }

  return makeDecalMat(c, 0.9);
}

/** Weathered Valorant wall stencil / exposed-brick plaster peel decal */
function makeWallDetailDecalMat(
  kind: 'plaster_peel' | 'sector_stencil',
  accentHex: string,
  text?: string
): THREE.MeshBasicMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  if (kind === 'plaster_peel') {
    // Organic torn plaster patch revealing warm terracotta bricks underneath!
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(42, 84);
    ctx.lineTo(106, 44);
    ctx.lineTo(192, 58);
    ctx.lineTo(222, 126);
    ctx.lineTo(186, 198);
    ctx.lineTo(94, 212);
    ctx.lineTo(36, 156);
    ctx.closePath();
    ctx.fillStyle = 'rgba(42, 26, 18, 0.35)';
    ctx.fill();
    ctx.clip();

    // Inner recessed terracotta brick rows
    ctx.fillStyle = '#5c3c2e';
    ctx.fillRect(0, 0, 256, 256);
    const brickCols = ['#a64b2a', '#b55632', '#944023', '#c26038'];
    for (let r = 0; r < 10; r++) {
      const off = (r % 2) * 28;
      for (let col = -1; col < 6; col++) {
        ctx.fillStyle = brickCols[(r * 3 + col + 8) % brickCols.length];
        ctx.fillRect(col * 56 + off + 3, r * 26 + 3, 50, 20);
      }
    }
    ctx.restore();

    // Crisp sunlit stucco tear rim
    ctx.strokeStyle = 'rgba(248, 240, 224, 0.72)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(42, 84);
    ctx.lineTo(106, 44);
    ctx.lineTo(192, 58);
    ctx.lineTo(222, 126);
    ctx.lineTo(186, 198);
    ctx.lineTo(94, 212);
    ctx.lineTo(36, 156);
    ctx.closePath();
    ctx.stroke();
  } else {
    // Crisp Valorant architectural sector number stencil (e.g. "01", "A-04", "MID")
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 8;
    ctx.strokeRect(24, 48, 208, 160);
    ctx.fillStyle = accentHex;
    ctx.fillRect(24, 48, 208, 30);
    ctx.fillStyle = '#090f19';
    ctx.font = '900 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('SECTOR // ZONE', 128, 69);
    ctx.fillStyle = 'rgba(248, 250, 252, 0.88)';
    ctx.font = '900 84px "Inter", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(text ?? '04', 128, 146, 180);
  }

  return makeDecalMat(c, 0.86);
}

/**
 * Generates zero-hitbox, Z-fight-free Valorant Floor & Wall Storytelling Decals for every map:
 * - Painted directional floor arrows ("A", "B", "MID") near spawns & crossroads
 * - Biome ground features (compass mosaics, Tokyo crosswalks, manholes, drain grates,
 *   hazard chevrons at stairs, scattered sakura petals, leaves, snow edges, sand tongues)
 * - Wall plaster-peel brick reveals & tactical sector stencils (auto-checked against signs!)
 */
export function buildMapDecals(map: MapDefinition, theme: MapTheme): THREE.Group {
  const batch = new StaticBatchBuilder();
  const arch: MapArchStyle = theme.archStyle ?? 'industrial_ruhr';
  const yFloor = 0.022;

  const isInsideAnyWallOrCover = (x: number, z: number, pad = 0.7): boolean => {
    for (const b of map.boxes) {
      if (b.tag === 'floor') continue;
      if (b.min.y > 0.6) continue;
      if (
        x >= b.min.x - pad &&
        x <= b.max.x + pad &&
        z >= b.min.z - pad &&
        z <= b.max.z + pad
      ) {
        return true;
      }
    }
    return false;
  };

  const addFloorDecal = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY: number,
    mat: THREE.Material
  ) => {
    batch.addPlane(w, h, x, y, z, mat, {
      rx: -Math.PI / 2,
      rz: rotY,
      castShadow: false,
      receiveShadow: false,
    });
  };

  // ===========================================================================
  // 1. PAINTED VALORANT FLOOR WAYFINDING ARROWS NEAR SPAWNS & MID
  // ===========================================================================
  const siteA = map.bombsites.find((s) => s.id === 'A');
  const siteB = map.bombsites.find((s) => s.id === 'B');
  if (siteA && siteB) {
    const arrowA = makeFloorArrowMat('A', theme.accentPrimary);
    const arrowB = makeFloorArrowMat('B', theme.accentSecondary);
    const arrowMid = makeFloorArrowMat('MID', '#f8fafc');

    // Place directional arrows in front of Attack & Defense spawns pointing toward A / B / MID
    const anchors: Array<{ x: number; z: number; targetX: number; targetZ: number; mat: THREE.Material }> = [
      { x: -7.5, z: 16.5, targetX: siteA.center.x, targetZ: siteA.center.z, mat: arrowA },
      { x: 7.5, z: 16.5, targetX: siteB.center.x, targetZ: siteB.center.z, mat: arrowB },
      { x: 0, z: 13.5, targetX: 0, targetZ: 0, mat: arrowMid },
      { x: -7.5, z: -16.5, targetX: siteA.center.x, targetZ: siteA.center.z, mat: arrowA },
      { x: 7.5, z: -16.5, targetX: siteB.center.x, targetZ: siteB.center.z, mat: arrowB },
    ];
    for (const a of anchors) {
      if (isInsideAnyWallOrCover(a.x, a.z, 1.1)) continue;
      const yaw = Math.atan2(a.targetX - a.x, -(a.targetZ - a.z));
      addFloorDecal(a.x, yFloor, a.z, 2.15, 2.15, -yaw, a.mat);
    }
  }

  // ===========================================================================
  // 2. STAIRCASE ENTRY HAZARD CHEVRONS / THRESHOLD STRIPS
  // ===========================================================================
  if (arch === 'arctic_tech' || arch === 'industrial_ruhr' || arch === 'cyber_tokyo') {
    const chevMat = makeHazardChevronMat(
      arch === 'cyber_tokyo' ? theme.accentSecondary : '#f59e0b',
      '#0f172a'
    );
    for (const s of map.stairs) {
      if (s.yStart > 0.2) continue;
      if (s.axis === 'z') {
        const entryZ = s.ascendDir === 1 ? s.minZ - 0.52 : s.maxZ + 0.52;
        const sw = Math.max(1.6, s.maxX - s.minX - 0.2);
        addFloorDecal((s.minX + s.maxX) * 0.5, yFloor, entryZ, sw, 0.72, 0, chevMat);
      } else {
        const entryX = s.ascendDir === 1 ? s.minX - 0.52 : s.maxX + 0.52;
        const sw = Math.max(1.6, s.maxZ - s.minZ - 0.2);
        addFloorDecal(entryX, yFloor, (s.minZ + s.maxZ) * 0.5, sw, 0.72, Math.PI / 2, chevMat);
      }
    }
  }

  // ===========================================================================
  // 3. BIOME-SPECIFIC FLOOR STORYTELLING (MOSAICS, CROSSWALKS, MANHOLES, PETALS!)
  // ===========================================================================
  const drainMat = makeDrainGrateMat();
  const manholeMat = makeManholeMat(arch === 'cyber_tokyo');

  if (arch === 'mediterranean' || arch === 'desert_citadel' || arch === 'luxury_penthouse') {
    const compassMat = makeMosaicCompassMat(
      theme.accentPrimary,
      theme.accentSecondary,
      arch === 'luxury_penthouse' ? '#ca8a04' : '#334155'
    );
    for (const [mx, mz, sz] of [
      [0, 0, 5.2],
      [0, 10.5, 3.4],
      [0, -10.5, 3.4],
    ]) {
      if (!isInsideAnyWallOrCover(mx, mz, sz * 0.35)) {
        addFloorDecal(mx, yFloor - 0.002, mz, sz, sz, 0, compassMat);
      }
    }
  }

  if (arch === 'cyber_tokyo') {
    const crossMat = makeCrosswalkMat();
    for (const [cx, cz, rot] of [
      [0, 10.8, 0],
      [0, -10.8, 0],
      [-10.5, 0, Math.PI / 2],
      [10.5, 0, Math.PI / 2],
    ]) {
      if (!isInsideAnyWallOrCover(cx, cz, 1.3)) {
        addFloorDecal(cx, yFloor, cz, 5.2, 2.35, rot, crossMat);
      }
    }
  }

  // Cast-iron manholes & drain grates distributed cleanly along playable lanes
  const utilitySpots: Array<[number, number, boolean]> = [
    [-4.2, 6.2, true],
    [4.6, -5.8, true],
    [-12.5, 12.2, false],
    [12.2, -12.4, false],
    [9.4, 7.6, true],
    [-9.8, -7.2, false],
  ];
  for (const [ux, uz, isRound] of utilitySpots) {
    if (isInsideAnyWallOrCover(ux, uz, 0.85)) continue;
    addFloorDecal(
      ux,
      yFloor + 0.002,
      uz,
      isRound ? 1.15 : 0.96,
      isRound ? 1.15 : 0.96,
      ux * 0.4,
      isRound ? manholeMat : drainMat
    );
  }

  // Organic Biome Floor Scatter (Sakura Petals, Olive Leaves, Wind-Blown Sand, Snow Patches, Oil)
  const scatterKind =
    arch === 'cyber_tokyo'
      ? 'sakura'
      : arch === 'mediterranean' || arch === 'luxury_penthouse'
        ? 'leaves'
        : arch === 'desert_citadel'
          ? 'sand'
          : arch === 'arctic_tech'
            ? 'snow'
            : 'oil';
  const scatterMat = makeGroundScatterMat(scatterKind);
  const scatterPts: Array<[number, number, number]> = [
    [-14.5, 16.2, 3.6],
    [15.0, 14.5, 3.4],
    [-15.2, -14.8, 3.8],
    [14.2, -15.6, 3.5],
    [-5.8, -2.5, 3.1],
    [6.4, 3.2, 3.2],
    [11.2, 11.4, 2.9],
    [-11.6, -3.5, 3.2],
    [3.8, 17.5, 3.0],
    [-3.6, -17.2, 3.1],
  ];
  for (let i = 0; i < scatterPts.length; i++) {
    const [sx, sz, size] = scatterPts[i];
    if (isInsideAnyWallOrCover(sx, sz, 0.6)) continue;
    addFloorDecal(sx, yFloor + 0.004, sz, size, size, i * 1.17, scatterMat);
  }

  // ===========================================================================
  // 4. WALL STORYTELLING DECALS (PLASTER-OVER-BRICK PEELS & SECTOR STENCILS)
  // ===========================================================================
  const signPositions = (map.props ?? [])
    .filter((p) => p.kind === 'wall_sign' || p.kind === 'wall_mural')
    .map((p) => p.pos);

  const isNearSign = (x: number, z: number): boolean =>
    signPositions.some((sp) => Math.hypot(sp.x - x, sp.z - z) < 3.4);

  const plasterMat = makeWallDetailDecalMat('plaster_peel', theme.accentPrimary);
  const stencilA = makeWallDetailDecalMat('sector_stencil', theme.accentPrimary, '01');
  const stencilB = makeWallDetailDecalMat('sector_stencil', theme.accentSecondary, '02');

  let wallDecalCount = 0;
  for (const b of map.boxes) {
    if (b.tag !== 'wall' || wallDecalCount >= 14) continue;
    const sx = b.max.x - b.min.x;
    const sy = b.max.y - b.min.y;
    const sz = b.max.z - b.min.z;
    if (sy < 2.6 || b.min.y > 0.6) continue;
    const alongX = sx >= sz;
    const longLen = alongX ? sx : sz;
    if (longLen < 5.2 || longLen > 34) continue;

    const cx = (b.min.x + b.max.x) * 0.5;
    const cz = (b.min.z + b.max.z) * 0.5;
    // Offset slightly from wall midpoint so it avoids centered doors/signs
    const off = (wallDecalCount % 2 === 0 ? 1 : -1) * Math.min(2.2, longLen * 0.24);
    const dx = alongX ? cx + off : cx;
    const dz = alongX ? cz : cz + off;
    if (isNearSign(dx, dz)) continue;

    const usePlaster =
      arch === 'mediterranean' || arch === 'desert_citadel' || (arch === 'industrial_ruhr' && wallDecalCount % 2 === 0);
    const mat = usePlaster ? plasterMat : wallDecalCount % 2 === 0 ? stencilA : stencilB;
    const decalY = usePlaster ? b.min.y + 1.15 : b.min.y + 1.35;
    const decalW = usePlaster ? 1.45 : 1.08;
    const decalH = usePlaster ? 1.25 : 1.08;

    const side = wallDecalCount % 2 === 0 ? 1 : -1;
    if (alongX) {
      batch.addPlane(decalW, decalH, dx, decalY, cz + side * (sz * 0.5 + 0.032), mat, {
        ry: side > 0 ? 0 : Math.PI,
      });
    } else {
      batch.addPlane(decalW, decalH, cx + side * (sx * 0.5 + 0.032), decalY, dz, mat, {
        ry: side > 0 ? Math.PI / 2 : -Math.PI / 2,
      });
    }
    wallDecalCount++;
  }

  return batch.build('MapDecalsBatched');
}
