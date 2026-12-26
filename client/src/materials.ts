import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { SurfaceMaterial } from '@deadshift/shared';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/**
 * Generates high-resolution (256-512px) procedural PBR texture sets
 * (Albedo + Sobel Tangent-Space Normal Map + Roughness Map) plus an IBL RoomEnvironment.
 */
export class MaterialLibrary {
  public readonly sets = new Map<string, PBRTextureSet>();
  public readonly maxAnisotropy: number;

  // Shared PBR Materials for Weapons (CNC Machined Metals, Cerakote, Polymer, Walnut)
  public readonly gunmetal: THREE.MeshStandardMaterial;
  public readonly parkerizedSteel: THREE.MeshStandardMaterial;
  public readonly anodizedDark: THREE.MeshStandardMaterial;
  public readonly anodizedSlate: THREE.MeshStandardMaterial;
  public readonly cerakoteFDE: THREE.MeshStandardMaterial;
  public readonly walnutWood: THREE.MeshStandardMaterial;
  public readonly polymerStippled: THREE.MeshStandardMaterial;
  public readonly rubberMatte: THREE.MeshStandardMaterial;
  public readonly brushedSteel: THREE.MeshStandardMaterial;
  public readonly brass: THREE.MeshStandardMaterial;
  public readonly scopeGlass: THREE.MeshBasicMaterial;
  public readonly scopeInnerMatte: THREE.MeshStandardMaterial;
  public readonly accentAmber: THREE.MeshStandardMaterial;
  public readonly shellRed: THREE.MeshStandardMaterial;
  public readonly opticGlowRed: THREE.MeshBasicMaterial;
  public readonly opticGlowAmber: THREE.MeshBasicMaterial;
  public readonly opticGlowGreen: THREE.MeshBasicMaterial;
  public readonly skinTactical: THREE.MeshStandardMaterial;

  // Shared PBR Materials for Operators & First-Person Arms
  public readonly corduraAttack: THREE.MeshStandardMaterial;
  public readonly corduraDefense: THREE.MeshStandardMaterial;
  public readonly kevlarAttack: THREE.MeshStandardMaterial;
  public readonly kevlarDefense: THREE.MeshStandardMaterial;
  public readonly helmetAttack: THREE.MeshStandardMaterial;
  public readonly helmetDefense: THREE.MeshStandardMaterial;
  public readonly balaclava: THREE.MeshStandardMaterial;
  public readonly gloveLeather: THREE.MeshStandardMaterial;
  public readonly gloveCarbon: THREE.MeshStandardMaterial;
  public readonly bootDark: THREE.MeshStandardMaterial;
  public readonly visorGlass: THREE.MeshPhysicalMaterial;
  public readonly patchAttack: THREE.MeshStandardMaterial;
  public readonly patchDefense: THREE.MeshStandardMaterial;

  // Bullet-hole decals & hazard trim
  public readonly bulletHoleConcrete: THREE.MeshBasicMaterial;
  public readonly bulletHoleMetal: THREE.MeshBasicMaterial;
  public readonly bulletHoleWood: THREE.MeshBasicMaterial;
  public readonly hazardMat: THREE.MeshStandardMaterial;
  private readonly surfaceMatCache = new Map<string, THREE.MeshStandardMaterial>();
  private readonly ownedMaterials = new Set<THREE.Material>();

  constructor(renderer: THREE.WebGLRenderer) {
    this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    this.buildSurfaceSets();

    const brushed = this.sets.get('brushed_metal')!;
    const stipple = this.sets.get('polymer_stipple')!;
    const fabric = this.sets.get('cordura')!;

    this.gunmetal = new THREE.MeshStandardMaterial({
      color: 0x363e48,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughnessMap: brushed.roughnessMap,
      roughness: 0.34,
      metalness: 0.9,
      envMapIntensity: 1.35,
    });

    this.parkerizedSteel = new THREE.MeshStandardMaterial({
      color: 0x1a1f26,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.1, 0.1),
      roughnessMap: brushed.roughnessMap,
      roughness: 0.38,
      metalness: 0.88,
      envMapIntensity: 1.3,
    });

    this.anodizedDark = new THREE.MeshStandardMaterial({
      color: 0x1e232b,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.1, 0.1),
      roughnessMap: brushed.roughnessMap,
      roughness: 0.36,
      metalness: 0.86,
      envMapIntensity: 1.25,
    });

    this.anodizedSlate = new THREE.MeshStandardMaterial({
      color: 0x2e3641,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.12, 0.12),
      roughness: 0.32,
      metalness: 0.88,
      envMapIntensity: 1.35,
    });

    this.cerakoteFDE = new THREE.MeshStandardMaterial({
      color: 0x6b5c49,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughness: 0.62,
      metalness: 0.24,
      envMapIntensity: 1.0,
    });

    const woodSet = this.sets.get('wood')!;
    this.walnutWood = new THREE.MeshStandardMaterial({
      color: 0x5c3a22,
      map: woodSet.map,
      normalMap: woodSet.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.56,
      metalness: 0.05,
    });

    this.polymerStippled = new THREE.MeshStandardMaterial({
      color: 0x15191f,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.24, 0.24),
      roughnessMap: stipple.roughnessMap,
      roughness: 0.74,
      metalness: 0.12,
      envMapIntensity: 0.9,
    });

    this.rubberMatte = new THREE.MeshStandardMaterial({
      color: 0x0f1216,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.2, 0.2),
      roughness: 0.9,
      metalness: 0.04,
    });

    this.brushedSteel = new THREE.MeshStandardMaterial({
      color: 0x9aa5b4,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.15, 0.15),
      roughness: 0.22,
      metalness: 0.96,
      envMapIntensity: 1.5,
    });

    this.skinTactical = new THREE.MeshStandardMaterial({
      color: 0xc29578,
      roughness: 0.68,
      metalness: 0.02,
    });

    this.brass = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      roughness: 0.24,
      metalness: 0.94,
    });

    // Use MeshBasicMaterial (ZERO opaque IBL RoomEnvironment mirror reflection & zero GTAO normal-buffer occlusion!)
    this.scopeGlass = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.scopeInnerMatte = new THREE.MeshStandardMaterial({
      color: 0x090b0f,
      roughness: 0.98,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });

    this.accentAmber = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.48,
      metalness: 0.18,
    });

    this.shellRed = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      roughness: 0.42,
      metalness: 0.12,
    });

    this.opticGlowRed = new THREE.MeshBasicMaterial({ color: 0xff2b3a, side: THREE.DoubleSide });
    this.opticGlowAmber = new THREE.MeshBasicMaterial({ color: 0xffb020, side: THREE.DoubleSide });
    this.opticGlowGreen = new THREE.MeshBasicMaterial({ color: 0x4ade80, side: THREE.DoubleSide });

    // Operator PBR Materials (Ripstop Cordura Normal Map + Kevlar + Reflective Visor)
    this.corduraAttack = new THREE.MeshStandardMaterial({
      color: 0x26231e,
      map: fabric.map,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughnessMap: fabric.roughnessMap,
      roughness: 0.92,
      metalness: 0.02,
      envMapIntensity: 0.45,
    });

    this.corduraDefense = new THREE.MeshStandardMaterial({
      color: 0x1b2633,
      map: fabric.map,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughnessMap: fabric.roughnessMap,
      roughness: 0.9,
      metalness: 0.03,
      envMapIntensity: 0.45,
    });

    this.kevlarAttack = new THREE.MeshStandardMaterial({
      color: 0x2c2721,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.78,
      metalness: 0.12,
    });

    this.kevlarDefense = new THREE.MeshStandardMaterial({
      color: 0x1a2634,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.74,
      metalness: 0.14,
    });

    this.helmetAttack = new THREE.MeshStandardMaterial({
      color: 0x3b352c,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.56,
      metalness: 0.18,
    });

    this.helmetDefense = new THREE.MeshStandardMaterial({
      color: 0x1d2b3a,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.3, 0.3),
      roughness: 0.5,
      metalness: 0.22,
    });

    this.balaclava = new THREE.MeshStandardMaterial({
      color: 0x15181d,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.94,
      metalness: 0.02,
    });

    this.gloveLeather = new THREE.MeshStandardMaterial({
      color: 0x1c2026,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.68,
      metalness: 0.08,
    });

    this.gloveCarbon = new THREE.MeshStandardMaterial({
      color: 0x2c333d,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.36,
      metalness: 0.55,
    });

    this.bootDark = new THREE.MeshStandardMaterial({
      color: 0x16181c,
      roughness: 0.72,
      metalness: 0.12,
    });

    this.visorGlass = new THREE.MeshPhysicalMaterial({
      color: 0x0f1a26,
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });

    // Subtle emissive IR faction patches (crisp anti-TK contrast without excessive neon wash)
    this.patchAttack = new THREE.MeshStandardMaterial({
      color: 0xff922b,
      emissive: 0xff7b1a,
      emissiveIntensity: 0.95,
      roughness: 0.35,
    });

    this.patchDefense = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.95,
      roughness: 0.35,
    });

    this.bulletHoleConcrete = this.makeBulletHoleMaterial('#111418', '#7d858e');
    this.bulletHoleMetal = this.makeBulletHoleMaterial('#090b0d', '#cbd5e1');
    this.bulletHoleWood = this.makeBulletHoleMaterial('#1e140b', '#a47949');
    this.hazardMat = this.makeHazardMaterial();

    for (const val of Object.values(this)) {
      if (val instanceof THREE.Material) {
        this.ownedMaterials.add(val);
      }
    }
  }

  public isSharedMaterial(mat: THREE.Material): boolean {
    return this.ownedMaterials.has(mat);
  }

  /** Creates a dark industrial IBL environment map so metallic surfaces gleam realistically */
  public buildIndustrialEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new RoomEnvironment();
    // Tint RoomEnvironment lights cooler/moodier for dark concrete facility reflections
    envScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
        obj.material.color.multiplyScalar(0.55);
      }
    });
    const rt = pmrem.fromScene(envScene, 0.04);
    pmrem.dispose();
    return rt.texture;
  }

  /** Get or create a cached surface PBR material with world-space UV tiling (zero VRAM leak!) */
  public createSurfaceMaterial(
    material: SurfaceMaterial,
    colorHex: string,
    repeatX: number,
    repeatY: number,
    isFloor = false
  ): THREE.MeshStandardMaterial {
    const key =
      material === 'steel_stairs'
        ? 'steel_stairs'
        : material === 'concrete' && isFloor
          ? 'concrete_floor'
          : material;
    const cacheKey = `${key}|${colorHex}|${repeatX}|${repeatY}|${isFloor ? 1 : 0}`;
    const existing = this.surfaceMatCache.get(cacheKey);
    if (existing) return existing;

    const set = this.sets.get(key) ?? this.sets.get('concrete')!;

    const map = set.map.clone();
    map.needsUpdate = true;
    map.repeat.set(repeatX, repeatY);

    const normalMap = set.normalMap.clone();
    normalMap.needsUpdate = true;
    normalMap.repeat.set(repeatX, repeatY);

    const roughnessMap = set.roughnessMap.clone();
    roughnessMap.needsUpdate = true;
    roughnessMap.repeat.set(repeatX, repeatY);

    const isMetal = material === 'metal' || material === 'steel_stairs';
    const created = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      map,
      normalMap,
      normalScale: new THREE.Vector2(
        material === 'concrete' ? 0.85 : isMetal ? 0.75 : 0.9,
        material === 'concrete' ? 0.85 : isMetal ? 0.75 : 0.9
      ),
      roughnessMap,
      roughness: isMetal ? 0.48 : isFloor ? 0.92 : material === 'wood' ? 0.9 : 0.92,
      metalness: isMetal ? 0.65 : 0.02,
      envMapIntensity: isMetal ? 0.85 : 0.12,
    });
    this.surfaceMatCache.set(cacheKey, created);
    this.ownedMaterials.add(created);
    return created;
  }

  private buildSurfaceSets(): void {
    // 1. Raw Industrial Formwork Concrete (Walls & Pillars) — 512x512
    this.sets.set(
      'concrete',
      this.generatePBRSet(512, 2.6, (x, y, s, rand) => {
        // Multi-scale concrete aggregate + subtle formwork seam lines + tie-rod holes
        const n1 = this.fbm(x * 0.03, y * 0.03);
        const n2 = this.fbm(x * 0.14, y * 0.14);
        const grain = (rand() - 0.5) * 0.09;
        let h = 0.52 + (n1 - 0.5) * 0.25 + (n2 - 0.5) * 0.16 + grain;
        let rough = 0.84 + (n1 - 0.5) * 0.14;

        // Formwork panel seams (horizontal every s/2, vertical at edge)
        const seamH = y < 4 || Math.abs(y - s / 2) < 3 || y > s - 4;
        const seamV = x < 3 || x > s - 4;
        if (seamH || seamV) {
          h -= 0.34;
          rough = 0.95;
        }
        // Tie-rod dimples
        for (const tx of [s * 0.18, s * 0.82]) {
          for (const ty of [s * 0.25, s * 0.75]) {
            const d = Math.hypot(x - tx, y - ty);
            if (d < 8) {
              h -= (1 - d / 8) * 0.38;
              rough = 0.96;
            }
          }
        }
        // Subtle vertical water-streak grime
        const grime = Math.max(0, this.fbm(x * 0.06, y * 0.012) - 0.58) * 0.45;
        const lum = Math.max(0.28, Math.min(0.86, 0.56 + (h - 0.52) * 0.5 - grime));
        return { r: lum * 0.96, g: lum * 0.99, b: lum * 1.03, h, rough };
      })
    );

    // 2. Damp Concrete Floor (subtle specular puddles via roughness variation!) — 512x512
    this.sets.set(
      'concrete_floor',
      this.generatePBRSet(512, 2.2, (x, y, s, rand) => {
        const n1 = this.fbm(x * 0.025, y * 0.025);
        const n2 = this.fbm(x * 0.12, y * 0.12);
        const damp = this.fbm(x * 0.015 + 11.3, y * 0.015 + 4.7);
        let h = 0.5 + (n2 - 0.5) * 0.18 + (rand() - 0.5) * 0.07;
        // Expansion concrete grid joints
        const joint = x < 3 || y < 3 || Math.abs(x - s / 2) < 2 || Math.abs(y - s / 2) < 2;
        if (joint) h -= 0.35;
        // Realistic matte raw concrete with subtle tonal weathering (zero mirror-glare puddles!)
        const isDamp = damp > 0.62;
        const rough = joint ? 0.96 : isDamp ? 0.68 : 0.86 + (n1 - 0.5) * 0.1;
        const lum = (isDamp ? 0.46 : 0.54) + (h - 0.5) * 0.35;
        return { r: lum * 0.95, g: lum * 0.99, b: lum * 1.05, h, rough };
      })
    );

    // 3. Industrial Diamond-Plate Steel Stairs — 256x256
    this.sets.set(
      'steel_stairs',
      this.generatePBRSet(256, 3.2, (x, y, _s, rand) => {
        const gx = (x % 24) / 24 - 0.5;
        const gy = (y % 24) / 24 - 0.5;
        const parity = (Math.floor(x / 24) + Math.floor(y / 24)) % 2 === 0;
        const rx = parity ? gx + gy : gx - gy;
        const ry = parity ? gx - gy : gx + gy;
        const tread = Math.abs(rx) < 0.22 && Math.abs(ry) < 0.09 ? 0.32 : 0;
        const scratch = (rand() - 0.5) * 0.06;
        const h = 0.45 + tread + scratch;
        const rough = tread > 0 ? 0.32 : 0.54 + scratch;
        const lum = 0.48 + tread * 0.35 + scratch;
        return { r: lum * 0.92, g: lum * 0.99, b: lum * 1.08, h, rough };
      })
    );

    // 4. Brushed Sheet Metal — 256x256
    this.sets.set(
      'metal',
      this.generatePBRSet(256, 2.0, (x, y, s, rand) => {
        const brush = this.fbm(x * 0.02, y * 0.45);
        const rust = Math.max(0, this.fbm(x * 0.04 + 7, y * 0.04 + 2) - 0.64) * 1.5;
        const border = x < 4 || y < 4 || x > s - 5 || y > s - 5;
        const h = 0.5 + (brush - 0.5) * 0.14 + (border ? 0.16 : 0) + (rand() - 0.5) * 0.04;
        const rough = Math.min(0.95, 0.38 + rust * 0.55);
        const base = 0.54 + (brush - 0.5) * 0.12;
        return {
          r: base * (1 - rust * 0.2) + rust * 0.42,
          g: base * (1 - rust * 0.45) + rust * 0.18,
          b: base * (1 - rust * 0.65) + rust * 0.08,
          h,
          rough,
        };
      })
    );

    // 5. Weathered Industrial Wood Crate — 256x256
    this.sets.set(
      'wood',
      this.generatePBRSet(256, 1.45, (x, y, s, rand) => {
        const grain = this.fbm(x * 0.025, y * 0.26);
        const plankGap = y % 42 < 3;
        const frame = x < 18 || x > s - 19 || y < 18 || y > s - 19;
        const diag = Math.abs(x - y) < 12;
        let h = 0.5 + (grain - 0.5) * 0.22 + (rand() - 0.5) * 0.05;
        if (plankGap && !frame) h -= 0.35;
        if (frame || diag) h += 0.22;
        const lum = 0.56 + (h - 0.5) * 0.42;
        return {
          r: lum * 1.15,
          g: lum * 0.92,
          b: lum * 0.65,
          h,
          rough: frame ? 0.78 : 0.88,
        };
      })
    );

    // 6. Wet Industrial Gravel Yard — 256x256
    this.sets.set(
      'gravel',
      this.generatePBRSet(256, 3.4, (x, y, _s, rand) => {
        const pebbles = this.fbm(x * 0.22, y * 0.22);
        const damp = this.fbm(x * 0.03 + 3, y * 0.03 + 8);
        const h = pebbles * 0.7 + rand() * 0.3;
        const lum = 0.32 + h * 0.32;
        const rough = damp > 0.6 ? 0.48 : 0.9;
        return { r: lum * 0.95, g: lum * 0.98, b: lum * 1.03, h, rough };
      })
    );

    // 7. Drywall Office Partition — 256x256
    this.sets.set(
      'drywall',
      this.generatePBRSet(256, 1.4, (x, y, s, rand) => {
        const plaster = this.fbm(x * 0.06, y * 0.06);
        const seam = x < 3 || x > s - 4;
        const h = 0.52 + (plaster - 0.5) * 0.1 + (rand() - 0.5) * 0.04 - (seam ? 0.24 : 0);
        const lum = 0.68 + (h - 0.52) * 0.3;
        return { r: lum * 1.0, g: lum * 1.01, b: lum * 0.97, h, rough: 0.9 };
      })
    );

    // 8. Weapon Brushed Metal — 128x128
    this.sets.set(
      'brushed_metal',
      this.generatePBRSet(128, 1.5, (x, y, _s, rand) => {
        const line = this.fbm(x * 0.03, y * 0.65);
        const h = 0.5 + (line - 0.5) * 0.18 + (rand() - 0.5) * 0.06;
        return { r: 0.6, g: 0.62, b: 0.65, h, rough: 0.34 + (line - 0.5) * 0.2 };
      })
    );

    // 9. Polymer Micro-Stipple (Smooth organic tactical stippling, zero moiré grid) — 256x256
    this.sets.set(
      'polymer_stipple',
      this.generatePBRSet(256, 1.15, (x, y, _s, rand) => {
        const n1 = this.fbm(x * 0.12, y * 0.12);
        const n2 = this.fbm(x * 0.35 + 4.2, y * 0.35 + 1.9);
        const h = 0.5 + (n1 - 0.5) * 0.24 + (n2 - 0.5) * 0.14 + (rand() - 0.5) * 0.05;
        return { r: 0.24, g: 0.26, b: 0.29, h, rough: 0.78 + (n1 - 0.5) * 0.14 };
      })
    );

    // 10. Ripstop Cordura Tactical Fabric (Smooth organic cloth micro-grain, zero coarse stripes!) — 256x256
    this.sets.set(
      'cordura',
      this.generatePBRSet(256, 0.9, (x, y, _s, rand) => {
        const fold = this.fbm(x * 0.04, y * 0.04);
        const grain = this.fbm(x * 0.24 + 9.1, y * 0.24 + 3.4);
        const h = 0.5 + (fold - 0.5) * 0.28 + (grain - 0.5) * 0.14 + (rand() - 0.5) * 0.04;
        return { r: 0.5, g: 0.5, b: 0.5, h, rough: 0.86 + (fold - 0.5) * 0.12 };
      })
    );
  }

  private generatePBRSet(
    size: number,
    normalStrength: number,
    sampler: (
      x: number,
      y: number,
      s: number,
      rand: () => number
    ) => { r: number; g: number; b: number; h: number; rough: number }
  ): PBRTextureSet {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    const heights = new Float32Array(size * size);
    const roughData = new Uint8Array(size * size * 4);

    // Deterministic fast PRNG
    let seed = size * 1337 + Math.round(normalStrength * 97);
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed & 0xffffff) / 0x1000000;
    };

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const p = sampler(x, y, size, rand);
        heights[idx] = p.h;
        const o = idx * 4;
        img.data[o] = Math.max(0, Math.min(255, Math.round(p.r * 255)));
        img.data[o + 1] = Math.max(0, Math.min(255, Math.round(p.g * 255)));
        img.data[o + 2] = Math.max(0, Math.min(255, Math.round(p.b * 255)));
        img.data[o + 3] = 255;

        const rv = Math.max(0, Math.min(255, Math.round(p.rough * 255)));
        roughData[o] = rv;
        roughData[o + 1] = rv;
        roughData[o + 2] = rv;
        roughData[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Sobel filter -> Tangent-Space Normal Map
    const normData = new Uint8Array(size * size * 4);
    const sampleH = (x: number, y: number) =>
      heights[((y + size) % size) * size + ((x + size) % size)];

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const tl = sampleH(x - 1, y - 1);
        const t = sampleH(x, y - 1);
        const tr = sampleH(x + 1, y - 1);
        const l = sampleH(x - 1, y);
        const r = sampleH(x + 1, y);
        const bl = sampleH(x - 1, y + 1);
        const b = sampleH(x, y + 1);
        const br = sampleH(x + 1, y + 1);

        const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * normalStrength;
        const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * normalStrength;
        const dz = 1.0;
        const invLen = 1 / Math.hypot(dx, dy, dz);

        const o = (y * size + x) * 4;
        normData[o] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
        normData[o + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
        normData[o + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
        normData[o + 3] = 255;
      }
    }

    const map = new THREE.CanvasTexture(canvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = this.maxAnisotropy;

    const normalMap = new THREE.DataTexture(normData, size, size, THREE.RGBAFormat);
    normalMap.wrapS = THREE.RepeatWrapping;
    normalMap.wrapT = THREE.RepeatWrapping;
    normalMap.magFilter = THREE.LinearFilter;
    normalMap.minFilter = THREE.LinearMipmapLinearFilter;
    normalMap.generateMipmaps = true;
    normalMap.anisotropy = this.maxAnisotropy;
    normalMap.needsUpdate = true;

    const roughnessMap = new THREE.DataTexture(roughData, size, size, THREE.RGBAFormat);
    roughnessMap.wrapS = THREE.RepeatWrapping;
    roughnessMap.wrapT = THREE.RepeatWrapping;
    roughnessMap.magFilter = THREE.LinearFilter;
    roughnessMap.minFilter = THREE.LinearMipmapLinearFilter;
    roughnessMap.generateMipmaps = true;
    roughnessMap.anisotropy = this.maxAnisotropy;
    roughnessMap.needsUpdate = true;

    return { map, normalMap, roughnessMap };
  }

  private hash2(ix: number, iy: number): number {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  private valueNoise(x: number, y: number): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = this.hash2(ix, iy);
    const b = this.hash2(ix + 1, iy);
    const c = this.hash2(ix, iy + 1);
    const d = this.hash2(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  private fbm(x: number, y: number): number {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for (let i = 0; i < 3; i++) {
      val += this.valueNoise(x * freq, y * freq) * amp;
      freq *= 2.05;
      amp *= 0.5;
    }
    return val;
  }

  private makeBulletHoleMaterial(core: string, rim: string): THREE.MeshBasicMaterial {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 3, 32, 32, 26);
    grad.addColorStop(0, core);
    grad.addColorStop(0.35, core);
    grad.addColorStop(0.55, rim);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    // Subtle fracture rays
    ctx.strokeStyle = core;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.25;
      ctx.beginPath();
      ctx.moveTo(32, 32);
      ctx.lineTo(32 + Math.cos(a) * 20, 32 + Math.sin(a) * 20);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }

  private makeHazardMaterial(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#c27812';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#181c20';
    for (let i = -128; i < 256; i += 32) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 16, 0);
      ctx.lineTo(i - 112, 128);
      ctx.lineTo(i - 128, 128);
      ctx.closePath();
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.72,
      metalness: 0.15,
    });
  }
}
