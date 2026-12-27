import * as THREE from 'three';
import type {
  MapArchStyle,
  MapBox,
  MapDefinition,
  MapTheme,
  StairSegment,
  SurfaceMaterialStyle,
} from '@deadshift/shared';
import type { DeadshiftAssetLoader } from './assetLoader.js';
import type { MaterialLibrary } from './materials.js';

export type ArchitectQuality = 'ultra' | 'high' | 'medium';

/**
 * Creates a BoxGeometry with true metric per-face UVs (zero stretched textures on narrow edges!)
 * AND bakes smooth Valorant-style Contact Ambient Occlusion into vertex colors (0 ms GPU cost!).
 */
function createArchitecturalBoxGeo(
  sx: number,
  sy: number,
  sz: number,
  tileSize: number,
  aoMode: 'wall' | 'elevated_floor' | 'ground_floor' | 'cover'
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  const invTile = 1 / Math.max(0.5, tileSize);

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = norm.getX(i);
    const ny = norm.getY(i);
    const nz = norm.getZ(i);

    // Per-face metric UVs so narrow edges & wide facades share identical texture density
    if (Math.abs(nx) > 0.5) {
      uv.setXY(i, (pz + sz * 0.5) * invTile, (py + sy * 0.5) * invTile);
    } else if (Math.abs(ny) > 0.5) {
      uv.setXY(i, (px + sx * 0.5) * invTile, (pz + sz * 0.5) * invTile);
    } else {
      uv.setXY(i, (px + sx * 0.5) * invTile, (py + sy * 0.5) * invTile);
    }

    // Baked Contact AO vertex darkening for deep Valorant architectural grounding!
    let ao = 1.0;
    const isBottom = py < 0;
    if (aoMode === 'wall') {
      if (Math.abs(ny) > 0.5) {
        ao = ny < 0 ? 0.55 : 0.94;
      } else {
        ao = isBottom ? 0.64 : 0.92;
      }
    } else if (aoMode === 'elevated_floor') {
      if (ny < -0.5) {
        ao = 0.54; // Deep shadowed ceiling soffit underside!
      } else if (Math.abs(ny) < 0.5) {
        ao = isBottom ? 0.68 : 0.88;
      } else {
        ao = 1.0;
      }
    } else if (aoMode === 'cover') {
      if (ny < -0.5) ao = 0.5;
      else if (ny > 0.5) ao = 1.0;
      else ao = isBottom ? 0.66 : 0.96;
    }

    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }

  uv.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** High-contrast 512x512 Valorant painted Bombsite ground stencil */
function makeValorantBombsiteTexture(
  siteId: 'A' | 'B',
  floorLabel: string,
  accentHex: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Subtle dark tactical backdrop pad so site markings pop sharply even on bright floors!
  ctx.fillStyle = 'rgba(10, 15, 24, 0.28)';
  ctx.fillRect(24, 24, 464, 464);

  // Crisp corner L-brackets
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 14;
  const arm = 86;
  const p0 = 26;
  const p1 = 486;
  const corners: Array<[number, number, number, number]> = [
    [p0, p0, 1, 1],
    [p1, p0, -1, 1],
    [p0, p1, 1, -1],
    [p1, p1, -1, -1],
  ];
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * arm, cy);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx, cy + dy * arm);
    ctx.stroke();
  }

  // Inner dashed tactical plant boundary
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 12]);
  ctx.strokeRect(52, 52, 408, 408);
  ctx.setLineDash([]);

  // Center circular tactical crest
  ctx.fillStyle = 'rgba(10, 16, 26, 0.62)';
  ctx.beginPath();
  ctx.arc(256, 244, 108, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.stroke();

  // Giant bold Valorant site letter
  ctx.fillStyle = accentHex;
  ctx.font = '900 156px "Inter", "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(siteId, 256, 248);

  // Crisp bottom label bar
  ctx.fillStyle = accentHex;
  ctx.fillRect(118, 384, 276, 42);
  ctx.fillStyle = '#09101a';
  ctx.font = '900 24px monospace';
  ctx.fillText(`PLANT ZONE ${siteId} · ${floorLabel}`, 256, 406);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Stenciled cargo ID texture for high-contrast tactical containers */
function makeCargoStencilTexture(code: string, stripeColor: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(10, 14, 20, 0.72)';
  ctx.fillRect(10, 24, 236, 80);
  ctx.fillStyle = stripeColor;
  ctx.fillRect(10, 24, 18, 80);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 44px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code, 138, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Riot / Valorant Environment Art 3-Tier Architectural Kitbashing Engine:
 * Transforms clean gameplay MapBoxes & StairSegments into layered, high-contrast AAA architecture
 * (plinths, 1.58m head-height trim lines, cornices, pilasters, framed facade recesses,
 * 1st-floor I-beam undersides, Radianite cover crates & stringer staircases)
 * with ZERO hitbox or navigation changes!
 */
export function buildArchitecturalMap(
  map: MapDefinition,
  theme: MapTheme,
  mats: MaterialLibrary,
  assets: DeadshiftAssetLoader,
  quality: ArchitectQuality
): THREE.Group {
  const group = new THREE.Group();
  const arch: MapArchStyle = theme.archStyle ?? 'industrial_ruhr';
  const highDetail = quality !== 'medium';

  const plinthCol = theme.plinthColor ?? '#2a3441';
  const trimCol = theme.trimColor ?? '#475569';
  const soffitCol = theme.soffitColor ?? '#1e293b';

  const plinthMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(plinthCol),
    roughness: 0.72,
    metalness: arch === 'cyber_tokyo' || arch === 'arctic_tech' || arch === 'industrial_ruhr' ? 0.55 : 0.14,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(trimCol),
    roughness: arch === 'luxury_penthouse' ? 0.26 : 0.46,
    metalness: arch === 'luxury_penthouse' || arch === 'cyber_tokyo' ? 0.78 : 0.28,
  });
  const soffitMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(soffitCol),
    roughness: 0.76,
    metalness: 0.42,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(theme.accentPrimary),
    roughness: 0.36,
    metalness: 0.38,
  });
  const accent2Mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(theme.accentSecondary),
    roughness: 0.36,
    metalness: 0.38,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x161d27,
    roughness: 0.38,
    metalness: 0.78,
  });
  const darkRecessMat = new THREE.MeshStandardMaterial({
    color: arch === 'mediterranean' ? 0x1e3a5f : arch === 'desert_citadel' ? 0x3b2314 : 0x131b26,
    roughness: 0.82,
    metalness: 0.15,
  });
  const glassFacadeMat = new THREE.MeshStandardMaterial({
    color: arch === 'luxury_penthouse' ? 0x1a354d : 0x102033,
    roughness: 0.1,
    metalness: 0.88,
    envMapIntensity: 1.4,
  });
  const shutterMat = new THREE.MeshStandardMaterial({
    color:
      arch === 'mediterranean'
        ? 0x1d4ed8
        : arch === 'desert_citadel'
          ? 0x0f766e
          : arch === 'arctic_tech'
            ? 0xea580c
            : 0x334155,
    roughness: 0.58,
    metalness: 0.18,
  });
  const neonPrimaryMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(theme.accentPrimary),
  });
  const neonSecondaryMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(theme.accentSecondary),
  });
  const warmGlowMat = new THREE.MeshBasicMaterial({ color: 0xffd27d });
  const radianiteBodyMat = new THREE.MeshStandardMaterial({
    color: 0x1b2b34,
    roughness: 0.35,
    metalness: 0.72,
  });
  const radianiteGlowMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    emissive: 0x0d9488,
    emissiveIntensity: 1.35,
    roughness: 0.22,
    metalness: 0.2,
  });

  const addDetailBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    castShadow = false
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.castShadow = castShadow;
    group.add(m);
    return m;
  };

  let containerIdx = 0;

  // ===========================================================================
  // 1. ALL MAP BOXES — METRIC UVS, BAKED AO & 3-TIER ARCHITECTURAL KITBASHING
  // ===========================================================================
  for (const b of map.boxes) {
    const sx = b.max.x - b.min.x;
    const sy = b.max.y - b.min.y;
    const sz = b.max.z - b.min.z;
    const cx = (b.min.x + b.max.x) * 0.5;
    const cy = (b.min.y + b.max.y) * 0.5;
    const cz = (b.min.z + b.max.z) * 0.5;
    const isFloor = b.tag === 'floor';
    const isElevatedDeck = isFloor && b.min.y >= 1.6 && sy < 1.2;

    // Resolve Valorant Biome PBR surface override
    let resolvedStyle: SurfaceMaterialStyle | undefined = b.style;
    if (!resolvedStyle) {
      if (b.tag === 'container') {
        resolvedStyle = 'container_corrugated';
      } else if (b.tag === 'wall' || b.tag === 'pillar') {
        if (b.material === 'concrete') resolvedStyle = theme.wallSurface;
      } else if (isFloor) {
        if (b.material === 'concrete') resolvedStyle = theme.floorSurface;
        else if (b.material === 'gravel' && arch === 'arctic_tech') resolvedStyle = 'glacier_snow';
        else if (b.material === 'gravel' && arch === 'luxury_penthouse') resolvedStyle = 'zen_turf';
      }
    }

    const tileScale =
      b.tag === 'container'
        ? 2.2
        : b.tag === 'crate'
          ? 1.6
          : isFloor
            ? 3.4
            : 3.0;

    const aoMode = isElevatedDeck
      ? 'elevated_floor'
      : isFloor
        ? 'ground_floor'
        : b.tag === 'wall' || b.tag === 'pillar'
          ? 'wall'
          : 'cover';

    const geo = createArchitecturalBoxGeo(sx, sy, sz, tileScale, aoMode);
    const mat = mats.createSurfaceMaterial(
      b.material,
      b.color,
      1,
      1,
      isFloor,
      resolvedStyle,
      true
    );

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(cx, cy, cz);
    mesh.receiveShadow = true;
    mesh.castShadow = !isFloor || isElevatedDeck;
    group.add(mesh);

    // -------------------------------------------------------------------------
    // A. STRUCTURAL WALLS -> 3-TIER VALORANT ARCHITECTURE (SOCKEL + 1.58m TRIM + CORNICE + PILASTERS + FACADE BAYS!)
    // -------------------------------------------------------------------------
    if (b.tag === 'wall' && sy >= 1.8) {
      const alongX = sx >= sz;
      const longLen = alongX ? sx : sz;
      const thick = alongX ? sz : sx;

      // Tier 1: Grounded Dark Base Plinth / Sockel (0.48m tall)
      const plinthH = Math.min(0.48, sy * 0.22);
      addDetailBox(
        sx + 0.06,
        plinthH,
        sz + 0.06,
        cx,
        b.min.y + plinthH * 0.5,
        cz,
        plinthMat,
        false
      );
      // Chamfered plinth bevel cap
      addDetailBox(
        sx + 0.085,
        0.055,
        sz + 0.085,
        cx,
        b.min.y + plinthH + 0.025,
        cz,
        trimMat,
        false
      );

      // Tier 2: Iconic VALORANT HEAD-HEIGHT TRIM BAND (y = 1.58m from base!)
      if (sy >= 2.2 && b.min.y < 1.0) {
        const hhY = b.min.y + 1.58;
        addDetailBox(sx + 0.05, 0.11, sz + 0.05, cx, hhY, cz, trimMat, false);
        if (arch === 'cyber_tokyo') {
          addDetailBox(
            sx + 0.064,
            0.032,
            sz + 0.064,
            cx,
            hhY,
            cz,
            longLen > 12 ? neonSecondaryMat : neonPrimaryMat,
            false
          );
        } else if (arch === 'luxury_penthouse') {
          addDetailBox(sx + 0.06, 0.038, sz + 0.06, cx, hhY, cz, accentMat, false);
        } else if (arch === 'industrial_ruhr') {
          addDetailBox(sx + 0.055, 0.045, sz + 0.055, cx, hhY - 0.04, cz, accentMat, false);
        }
      }

      // Tier 3: Projecting Crown Cornice / Coping Ledge (casts crisp shadow down wall face!)
      const corniceH = sy > 3.2 ? 0.22 : 0.15;
      addDetailBox(
        sx + 0.16,
        corniceH,
        sz + 0.16,
        cx,
        b.max.y - corniceH * 0.4,
        cz,
        trimMat,
        true
      );
      if (sy >= 2.8) {
        addDetailBox(
          sx + 0.22,
          0.075,
          sz + 0.22,
          cx,
          b.max.y + 0.03,
          cz,
          plinthMat,
          true
        );
      }

      // Tier 4: Rhythmic Architectural Pilasters & Framed Wall Recesses on walls > 4.2m
      if (highDetail && longLen >= 4.2 && thick <= 2.2) {
        const bayCount = Math.max(2, Math.min(8, Math.round(longLen / 4.2)));
        const step = longLen / bayCount;

        for (let i = 0; i <= bayCount; i++) {
          const offset = -longLen * 0.5 + i * step;
          const pW = alongX ? 0.34 : thick + 0.14;
          const pD = alongX ? thick + 0.14 : 0.34;
          const px = alongX ? cx + offset : cx;
          const pz = alongX ? cz : cz + offset;

          // Full-height pilaster shaft + top capital
          addDetailBox(pW, sy - 0.1, pD, px, cy, pz, trimMat, i % 2 === 0);
          addDetailBox(
            pW + 0.08,
            0.22,
            pD + 0.08,
            px,
            b.max.y - 0.26,
            pz,
            plinthMat,
            false
          );

          // Biome-specific recessed facade architecture in the bays between pilasters!
          if (i < bayCount && sy >= 3.0) {
            const bayOff = offset + step * 0.5;
            const bx = alongX ? cx + bayOff : cx;
            const bz = alongX ? cz : cz + bayOff;
            const winY = b.min.y + Math.min(sy * 0.64, 2.55);
            const winW = Math.min(1.35, step * 0.44);
            const winH = Math.min(1.25, sy * 0.34);

            if (arch === 'mediterranean' || arch === 'desert_citadel') {
              // Recessed dark arched window + sill + Mediterranean/Arabian shutters!
              addDetailBox(
                alongX ? winW : thick + 0.05,
                winH,
                alongX ? thick + 0.05 : winW,
                bx,
                winY,
                bz,
                darkRecessMat
              );
              addDetailBox(
                alongX ? winW + 0.24 : thick + 0.14,
                0.1,
                alongX ? thick + 0.14 : winW + 0.24,
                bx,
                winY - winH * 0.52,
                bz,
                trimMat
              );
              addDetailBox(
                alongX ? winW + 0.18 : thick + 0.12,
                0.12,
                alongX ? thick + 0.12 : winW + 0.18,
                bx,
                winY + winH * 0.52,
                bz,
                accentMat
              );
              // Side shutters
              for (const sSide of [-1, 1]) {
                const shOff = sSide * (winW * 0.5 + 0.18);
                addDetailBox(
                  alongX ? 0.28 : thick + 0.08,
                  winH * 0.96,
                  alongX ? thick + 0.08 : 0.28,
                  alongX ? bx + shOff : bx,
                  winY,
                  alongX ? bz : bz + shOff,
                  shutterMat
                );
              }
            } else if (arch === 'cyber_tokyo') {
              // Dark recessed tech bay + glowing cyan/pink vertical accent strips!
              addDetailBox(
                alongX ? winW * 1.15 : thick + 0.05,
                winH,
                alongX ? thick + 0.05 : winW * 1.15,
                bx,
                winY,
                bz,
                glassFacadeMat
              );
              const nMat = i % 2 === 0 ? neonSecondaryMat : neonPrimaryMat;
              addDetailBox(
                alongX ? winW * 1.18 : thick + 0.075,
                0.055,
                alongX ? thick + 0.075 : winW * 1.18,
                bx,
                winY + winH * 0.52,
                bz,
                nMat
              );
            } else if (arch === 'arctic_tech') {
              // Armored research viewport slit + glowing warm amber station interior!
              addDetailBox(
                alongX ? winW * 1.2 : thick + 0.08,
                0.56,
                alongX ? thick + 0.08 : winW * 1.2,
                bx,
                winY,
                bz,
                darkMetalMat
              );
              addDetailBox(
                alongX ? winW * 0.96 : thick + 0.095,
                0.32,
                alongX ? thick + 0.095 : winW * 0.96,
                bx,
                winY,
                bz,
                i % 2 === 0 ? warmGlowMat : glassFacadeMat
              );
            } else if (arch === 'luxury_penthouse') {
              // Floor-to-ceiling bronze-framed luxury glass curtain panel!
              addDetailBox(
                alongX ? winW * 1.3 : thick + 0.06,
                winH * 1.25,
                alongX ? thick + 0.06 : winW * 1.3,
                bx,
                winY,
                bz,
                glassFacadeMat
              );
              addDetailBox(
                alongX ? winW * 1.36 : thick + 0.09,
                0.07,
                alongX ? thick + 0.09 : winW * 1.36,
                bx,
                winY + winH * 0.64,
                bz,
                accentMat
              );
            } else {
              // Industrial horizontal steel conduit & warning panel
              addDetailBox(
                alongX ? step * 0.8 : thick + 0.07,
                0.12,
                alongX ? thick + 0.07 : step * 0.8,
                bx,
                winY + 0.3,
                bz,
                darkMetalMat
              );
            }
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // B. ELEVATED 1ST-FLOOR DECKS -> ZERO FLOATING PANCAKES! FASCIA + I-BEAMS + CORBELS!
    // -------------------------------------------------------------------------
    else if (isElevatedDeck) {
      // Deep perimeter structural edge fascia + bright/metallic accent lip
      addDetailBox(sx + 0.14, sy + 0.18, 0.18, cx, cy - 0.05, b.min.z - 0.02, soffitMat, true);
      addDetailBox(sx + 0.14, sy + 0.18, 0.18, cx, cy - 0.05, b.max.z + 0.02, soffitMat, true);
      addDetailBox(0.18, sy + 0.18, sz + 0.14, b.min.x - 0.02, cy - 0.05, cz, soffitMat, true);
      addDetailBox(0.18, sy + 0.18, sz + 0.14, b.max.x + 0.02, cy - 0.05, cz, soffitMat, true);

      // Glowing or metallic horizontal architectural fascia highlight strip!
      const stripMat =
        arch === 'cyber_tokyo'
          ? neonSecondaryMat
          : arch === 'luxury_penthouse'
            ? accentMat
            : trimMat;
      addDetailBox(sx + 0.2, 0.07, 0.06, cx, b.max.y - 0.04, b.min.z - 0.09, stripMat);
      addDetailBox(sx + 0.2, 0.07, 0.06, cx, b.max.y - 0.04, b.max.z + 0.09, stripMat);
      addDetailBox(0.06, 0.07, sz + 0.2, b.min.x - 0.09, b.max.y - 0.04, cz, stripMat);
      addDetailBox(0.06, 0.07, sz + 0.2, b.max.x + 0.09, b.max.y - 0.04, cz, stripMat);

      // Repeating Underside Structural Steel I-Beams / Stone Ribs (massive shadow depth!)
      if (highDetail) {
        const runAlongX = sx >= sz;
        const span = runAlongX ? sz : sx;
        const beamCount = Math.max(2, Math.min(7, Math.floor(span / 3.1)));
        const step = span / beamCount;
        for (let i = 1; i < beamCount; i++) {
          const off = -span * 0.5 + i * step;
          if (runAlongX) {
            addDetailBox(sx - 0.2, 0.26, 0.24, cx, b.min.y - 0.13, cz + off, soffitMat, true);
            addDetailBox(sx - 0.2, 0.06, 0.38, cx, b.min.y - 0.26, cz + off, darkMetalMat);
          } else {
            addDetailBox(0.24, 0.26, sz - 0.2, cx + off, b.min.y - 0.13, cz, soffitMat, true);
            addDetailBox(0.38, 0.06, sz - 0.2, cx + off, b.min.y - 0.26, cz, darkMetalMat);
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // C. STRUCTURAL PILLARS -> SCULPTED PEDESTAL + HEAD-HEIGHT COLLAR + CAPITAL!
    // -------------------------------------------------------------------------
    else if (b.tag === 'pillar') {
      addDetailBox(sx + 0.16, 0.5, sz + 0.16, cx, b.min.y + 0.25, cz, plinthMat, true);
      addDetailBox(sx + 0.1, 0.07, sz + 0.1, cx, b.min.y + 0.52, cz, trimMat);
      addDetailBox(sx + 0.08, 0.16, sz + 0.08, cx, b.min.y + 1.56, cz, accentMat);
      addDetailBox(sx + 0.2, 0.22, sz + 0.2, cx, b.max.y - 0.12, cz, trimMat, true);
      if (arch === 'cyber_tokyo') {
        addDetailBox(sx + 0.1, 0.04, sz + 0.1, cx, b.min.y + 1.56, cz, neonSecondaryMat);
      }
    }

    // -------------------------------------------------------------------------
    // D. RAILINGS / BALUSTRADES -> LAYERED COPING CAP + VERTICAL STANCHIONS!
    // -------------------------------------------------------------------------
    else if (b.tag === 'railing') {
      addDetailBox(sx + 0.1, 0.09, sz + 0.1, cx, b.max.y + 0.03, cz, trimMat, true);
      addDetailBox(sx + 0.06, 0.14, sz + 0.06, cx, b.min.y + 0.07, cz, plinthMat);
      const alongX = sx >= sz;
      const len = alongX ? sx : sz;
      if (len >= 2.2) {
        const posts = Math.max(2, Math.min(8, Math.round(len / 2.2)));
        for (let i = 0; i <= posts; i++) {
          const off = -len * 0.5 + (i / posts) * len;
          addDetailBox(
            alongX ? 0.14 : sx + 0.08,
            sy + 0.06,
            alongX ? sz + 0.08 : 0.14,
            alongX ? cx + off : cx,
            cy,
            alongX ? cz : cz + off,
            plinthMat
          );
        }
      }
      if (arch === 'cyber_tokyo' || arch === 'luxury_penthouse') {
        addDetailBox(
          sx + 0.12,
          0.03,
          sz + 0.12,
          cx,
          b.max.y + 0.075,
          cz,
          arch === 'cyber_tokyo' ? neonPrimaryMat : accentMat
        );
      }
    }

    // -------------------------------------------------------------------------
    // E. SHIPPING CONTAINERS -> ISO CORNER CASTINGS, DOOR LOCK RODS & STENCIL!
    // -------------------------------------------------------------------------
    else if (b.tag === 'container') {
      containerIdx++;
      // Heavy steel corner posts + top/bottom edge rails
      const hx = sx * 0.5;
      const hz = sz * 0.5;
      for (const px of [-hx + 0.08, hx - 0.08]) {
        for (const pz of [-hz + 0.08, hz - 0.08]) {
          addDetailBox(0.18, sy + 0.05, 0.18, cx + px, cy, cz + pz, darkMetalMat, true);
        }
      }
      addDetailBox(sx + 0.06, 0.14, sz + 0.06, cx, b.max.y - 0.05, cz, darkMetalMat);
      addDetailBox(sx + 0.06, 0.14, sz + 0.06, cx, b.min.y + 0.07, cz, darkMetalMat);

      // Bold stenciled Valorant cargo ID plaque on long sides
      const stencilTex = makeCargoStencilTexture(
        `DS-0${containerIdx}`,
        containerIdx % 2 === 0 ? theme.accentSecondary : theme.accentPrimary
      );
      const stencilMat = new THREE.MeshBasicMaterial({
        map: stencilTex,
        transparent: true,
        depthWrite: false,
      });
      const alongX = sx >= sz;
      for (const side of [-1, 1]) {
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.72), stencilMat);
        if (alongX) {
          sign.position.set(cx, cy + 0.25, cz + side * (hz + 0.02));
          if (side < 0) sign.rotation.y = Math.PI;
        } else {
          sign.position.set(cx + side * (hx + 0.02), cy + 0.25, cz);
          sign.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        group.add(sign);
      }
    }

    // -------------------------------------------------------------------------
    // F. TACTICAL COVER CRATES -> RADIANITE ENERGY CRATES OR IRON-BOUND CRATES!
    // -------------------------------------------------------------------------
    else if (b.tag === 'crate') {
      const hx = sx * 0.5;
      const hy = sy * 0.5;
      const hz = sz * 0.5;

      if (b.isRadianite) {
        // Iconic VALORANT RADIANITE ENERGY COVER CRATE!
        mesh.material = radianiteBodyMat;
        // Heavy corner frame posts + top/bottom dark armored rails
        for (const px of [-hx + 0.07, hx - 0.07]) {
          for (const pz of [-hz + 0.07, hz - 0.07]) {
            addDetailBox(0.16, sy + 0.04, 0.16, cx + px, cy, cz + pz, darkMetalMat, true);
          }
        }
        addDetailBox(sx + 0.05, 0.12, sz + 0.05, cx, b.max.y - 0.04, cz, darkMetalMat);
        addDetailBox(sx + 0.05, 0.12, sz + 0.05, cx, b.min.y + 0.06, cz, darkMetalMat);
        // Glowing Radianite energy vents on all 4 sides!
        addDetailBox(sx + 0.03, sy * 0.42, sz * 0.36, cx, cy, cz, radianiteGlowMat);
        addDetailBox(sx * 0.36, sy * 0.42, sz + 0.03, cx, cy, cz, radianiteGlowMat);
        // Top glowing cap seal
        addDetailBox(sx * 0.45, 0.04, sz * 0.45, cx, b.max.y + 0.025, cz, radianiteGlowMat);
      } else {
        // Dark wrought-iron corner brackets + recessed steel straps
        for (const px of [-hx + 0.04, hx - 0.04]) {
          for (const pz of [-hz + 0.04, hz - 0.04]) {
            addDetailBox(0.11, sy + 0.02, 0.11, cx + px, cy, cz + pz, darkMetalMat);
          }
        }
        addDetailBox(sx + 0.03, 0.08, sz + 0.03, cx, cy + hy - 0.05, cz, darkMetalMat);
        addDetailBox(sx + 0.03, 0.08, sz + 0.03, cx, cy - hy + 0.05, cz, darkMetalMat);

        if (assets.ammoBox && sy > 1.2) {
          const ab = assets.ammoBox.clone();
          ab.scale.setScalar(1.32);
          ab.position.set(cx, b.max.y, cz);
          ab.rotation.y = (cx + cz) * 0.7;
          group.add(ab);
        }
      }
    }
  }

  // ===========================================================================
  // 2. STAIRCASES — SOLID SIDE STRINGERS, CONTRAST NOSINGS & ARCHITECTURAL RAILS
  // ===========================================================================
  for (const s of map.stairs) {
    buildArchitecturalStaircase(group, s, mats, trimMat, plinthMat, accentMat, darkMetalMat);
  }

  // ===========================================================================
  // 3. VALORANT HIGH-CONTRAST PAINTED BOMBSITE FLOOR ART (SITE A & SITE B)
  // ===========================================================================
  for (const site of map.bombsites) {
    const sw = site.max.x - site.min.x;
    const sd = site.max.z - site.min.z;
    const accentHex = site.id === 'A' ? theme.accentPrimary : theme.accentSecondary;
    const decalTex = makeValorantBombsiteTexture(
      site.id,
      site.floor === 1 ? '1. OG' : 'EG',
      accentHex
    );
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(sw, sd),
      new THREE.MeshBasicMaterial({
        map: decalTex,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(site.center.x, site.center.y + 0.032, site.center.z);
    group.add(plane);
  }

  return group;
}

function buildArchitecturalStaircase(
  group: THREE.Group,
  s: StairSegment,
  mats: MaterialLibrary,
  trimMat: THREE.Material,
  plinthMat: THREE.Material,
  accentMat: THREE.Material,
  darkMetalMat: THREE.Material
): void {
  const n = Math.max(4, s.steps);
  const dy = (s.yEnd - s.yStart) / n;
  const stepMat = mats.createSurfaceMaterial(s.material, s.color, 2, 1, true);
  const noseMat = s.material === 'steel_stairs' ? accentMat : darkMetalMat;

  for (let i = 0; i < n; i++) {
    const f0 = i / n;
    const f1 = (i + 1) / n;
    const topY = s.yStart + (i + 1) * dy;
    const stepH = Math.max(0.22, dy * 1.45);

    if (s.axis === 'z') {
      const z0 =
        s.ascendDir === 1
          ? s.minZ + f0 * (s.maxZ - s.minZ)
          : s.maxZ - f1 * (s.maxZ - s.minZ);
      const z1 =
        s.ascendDir === 1
          ? s.minZ + f1 * (s.maxZ - s.minZ)
          : s.maxZ - f0 * (s.maxZ - s.minZ);
      const sw = s.maxX - s.minX;
      const sd = Math.abs(z1 - z0);

      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(sw, stepH, sd + 0.05), stepMat);
      stepMesh.position.set((s.minX + s.maxX) / 2, topY - stepH / 2, (z0 + z1) / 2);
      stepMesh.castShadow = true;
      stepMesh.receiveShadow = true;
      group.add(stepMesh);

      // Contrasting anti-slip nosing strip
      const nose = new THREE.Mesh(new THREE.BoxGeometry(sw * 0.94, 0.034, 0.065), noseMat);
      nose.position.set(
        (s.minX + s.maxX) / 2,
        topY + 0.008,
        s.ascendDir === 1 ? Math.min(z0, z1) + 0.035 : Math.max(z0, z1) - 0.035
      );
      group.add(nose);
    } else {
      const x0 =
        s.ascendDir === 1
          ? s.minX + f0 * (s.maxX - s.minX)
          : s.maxX - f1 * (s.maxX - s.minX);
      const x1 =
        s.ascendDir === 1
          ? s.minX + f1 * (s.maxX - s.minX)
          : s.maxX - f0 * (s.maxX - s.minX);
      const sd = Math.abs(x1 - x0);
      const sw = s.maxZ - s.minZ;

      const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(sd + 0.05, stepH, sw), stepMat);
      stepMesh.position.set((x0 + x1) / 2, topY - stepH / 2, (s.minZ + s.maxZ) / 2);
      stepMesh.castShadow = true;
      stepMesh.receiveShadow = true;
      group.add(stepMesh);

      const nose = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.034, sw * 0.94), noseMat);
      nose.position.set(
        s.ascendDir === 1 ? Math.min(x0, x1) + 0.035 : Math.max(x0, x1) - 0.035,
        topY + 0.008,
        (s.minZ + s.maxZ) / 2
      );
      group.add(nose);
    }
  }

  // Solid Sloped Side Stringers + Twin Architectural Handrails + Heavy Newel Posts
  if (s.axis === 'z') {
    const lenZ = s.maxZ - s.minZ;
    const riseY = s.yEnd - s.yStart;
    const diagLen = Math.hypot(lenZ, riseY);
    const slopeAngle = Math.atan2(riseY, lenZ) * (s.ascendDir === 1 ? -1 : 1);

    for (const rx of [s.minX + 0.06, s.maxX - 0.06]) {
      // Solid architectural stringer beam supporting every step!
      const stringer = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.36, diagLen + 0.15),
        plinthMat
      );
      stringer.position.set(rx, (s.yStart + s.yEnd) / 2 - 0.04, (s.minZ + s.maxZ) / 2);
      stringer.rotation.x = slopeAngle;
      stringer.castShadow = true;
      stringer.receiveShadow = true;
      group.add(stringer);

      // Top & mid parallel handrails
      for (const hOff of [0.98, 0.56]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(0.065, hOff > 0.8 ? 0.075 : 0.04, diagLen),
          hOff > 0.8 ? trimMat : darkMetalMat
        );
        rail.position.set(rx, (s.yStart + s.yEnd) / 2 + hOff, (s.minZ + s.maxZ) / 2);
        rail.rotation.x = slopeAngle;
        rail.castShadow = true;
        group.add(rail);
      }

      // Stanchion & heavy end newel posts
      for (let p = 0; p <= 4; p++) {
        const frac = p / 4;
        const pz = s.minZ + frac * lenZ;
        const py = s.ascendDir === 1 ? s.yStart + frac * riseY : s.yEnd - frac * riseY;
        const isEnd = p === 0 || p === 4;
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(isEnd ? 0.12 : 0.055, 1.04, isEnd ? 0.12 : 0.055),
          isEnd ? plinthMat : darkMetalMat
        );
        post.position.set(rx, py + 0.5, pz);
        post.castShadow = true;
        group.add(post);
      }
    }
  } else {
    const lenX = s.maxX - s.minX;
    const riseY = s.yEnd - s.yStart;
    const diagLen = Math.hypot(lenX, riseY);
    const slopeAngle = Math.atan2(riseY, lenX) * (s.ascendDir === 1 ? 1 : -1);

    for (const rz of [s.minZ + 0.06, s.maxZ - 0.06]) {
      const stringer = new THREE.Mesh(
        new THREE.BoxGeometry(diagLen + 0.15, 0.36, 0.14),
        plinthMat
      );
      stringer.position.set((s.minX + s.maxX) / 2, (s.yStart + s.yEnd) / 2 - 0.04, rz);
      stringer.rotation.z = slopeAngle;
      stringer.castShadow = true;
      stringer.receiveShadow = true;
      group.add(stringer);

      for (const hOff of [0.98, 0.56]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(diagLen, hOff > 0.8 ? 0.075 : 0.04, 0.065),
          hOff > 0.8 ? trimMat : darkMetalMat
        );
        rail.position.set((s.minX + s.maxX) / 2, (s.yStart + s.yEnd) / 2 + hOff, rz);
        rail.rotation.z = slopeAngle;
        rail.castShadow = true;
        group.add(rail);
      }

      for (let p = 0; p <= 4; p++) {
        const frac = p / 4;
        const px = s.minX + frac * lenX;
        const py = s.ascendDir === 1 ? s.yStart + frac * riseY : s.yEnd - frac * riseY;
        const isEnd = p === 0 || p === 4;
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(isEnd ? 0.12 : 0.055, 1.04, isEnd ? 0.12 : 0.055),
          isEnd ? plinthMat : darkMetalMat
        );
        post.position.set(px, py + 0.5, rz);
        post.castShadow = true;
        group.add(post);
      }
    }
  }
}
