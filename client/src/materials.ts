import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { SurfaceMaterial, SurfaceMaterialStyle } from '@deadshift/shared';

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/** Animated GLSL Photorealistic Water Surface with dual-layer caustics & subtle specular wave glint */
export const StylizedWaterShader = {
  uniforms: {
    uTime: { value: 0 },
    uShallowColor: { value: new THREE.Color('#2c4a52') },
    uDeepColor: { value: new THREE.Color('#0f2029') },
    uFoamColor: { value: new THREE.Color('#94a3b0') },
    uScale: { value: 1.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    varying vec3 vWorldPos;
    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform vec3 uShallowColor;
    uniform vec3 uDeepColor;
    uniform vec3 uFoamColor;
    uniform float uScale;
    varying vec2 vUv;
    varying vec3 vWorldPos;

    float hash21(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float causticLayer(vec2 uv, float t) {
      vec2 i = floor(uv);
      vec2 f = fract(uv);
      float minDist = 1.0;
      for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
          vec2 nb = vec2(float(x), float(y));
          float h = hash21(i + nb);
          vec2 pt = nb + 0.5 + 0.38 * sin(t * 1.15 + 6.2831 * vec2(h, fract(h * 17.3)));
          minDist = min(minDist, length(pt - f));
        }
      }
      return smoothstep(0.45, 0.85, minDist);
    }

    void main() {
      vec2 p = vWorldPos.xz * 0.42 * uScale;
      float c1 = causticLayer(p + vec2(uTime * 0.14, uTime * 0.08), uTime);
      float c2 = causticLayer(p * 1.6 - vec2(uTime * 0.11, -uTime * 0.12), uTime * 1.2);
      float caustics = pow(clamp(c1 * 0.6 + c2 * 0.55, 0.0, 1.0), 1.65);

      float edgeDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
      float rimFoam = smoothstep(0.085, 0.015, edgeDist);
      float depthMix = smoothstep(0.0, 0.35, edgeDist);

      vec3 col = mix(uShallowColor, uDeepColor, depthMix * 0.72);
      col += uFoamColor * caustics * 0.16;
      col = mix(col, uFoamColor, rimFoam * 0.28);

      // Subtle photorealistic sunlight wave glint
      float sparkle = smoothstep(0.94, 0.995, sin(p.x * 5.8 + uTime * 1.9) * cos(p.y * 5.1 - uTime * 1.5));
      col += vec3(0.92, 0.9, 0.84) * sparkle * 0.34;

      gl_FragColor = vec4(col, 0.94);
    }
  `,
};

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
  public readonly scopeGlass: THREE.MeshPhysicalMaterial;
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

  // Bullet-hole decals, blast scorch marks, blood splatters, Real-Steel engravings & Spec-Ops materials
  public readonly bulletHoleConcrete: THREE.MeshBasicMaterial;
  public readonly bulletHoleMetal: THREE.MeshBasicMaterial;
  public readonly bulletHoleWood: THREE.MeshBasicMaterial;
  public readonly bulletHoleGlass: THREE.MeshBasicMaterial;
  public readonly scorchDecal: THREE.MeshBasicMaterial;
  public readonly gunEngravingMat: THREE.MeshStandardMaterial;
  public readonly bloodDecals: THREE.MeshBasicMaterial[];
  public readonly sleeveMultiCamAttack: THREE.MeshStandardMaterial;
  public readonly sleeveMultiCamDefense: THREE.MeshStandardMaterial;
  public readonly watchFaceMat: THREE.MeshBasicMaterial;
  public readonly flagPatchAttack: THREE.MeshStandardMaterial;
  public readonly flagPatchDefense: THREE.MeshStandardMaterial;
  public readonly paracordMat: THREE.MeshStandardMaterial;
  public readonly peqFdeMat: THREE.MeshStandardMaterial;
  public readonly nvgGlowAmber: THREE.MeshBasicMaterial;
  public readonly nvgGlowCyan: THREE.MeshBasicMaterial;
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
      color: 0x2f3640,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: brushed.roughnessMap,
      roughness: 0.27,
      metalness: 0.92,
      envMapIntensity: 1.48,
    });

    this.parkerizedSteel = new THREE.MeshStandardMaterial({
      color: 0x161b21,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughnessMap: brushed.roughnessMap,
      roughness: 0.31,
      metalness: 0.9,
      envMapIntensity: 1.42,
    });

    this.anodizedDark = new THREE.MeshStandardMaterial({
      color: 0x191e25,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.13, 0.13),
      roughnessMap: brushed.roughnessMap,
      roughness: 0.29,
      metalness: 0.89,
      envMapIntensity: 1.38,
    });

    this.anodizedSlate = new THREE.MeshStandardMaterial({
      color: 0x28303a,
      normalMap: brushed.normalMap,
      normalScale: new THREE.Vector2(0.15, 0.15),
      roughness: 0.26,
      metalness: 0.91,
      envMapIntensity: 1.46,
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
      color: 0xa67c5e,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.14, 0.14),
      roughness: 0.78,
      metalness: 0.01,
      envMapIntensity: 0.4,
    });

    this.brass = new THREE.MeshStandardMaterial({
      color: 0xd9a84e,
      roughness: 0.24,
      metalness: 0.94,
    });

    // Realistic multi-coated reflective sapphire optical glass lens (subtle emerald/sky glint, 78% clear sight!)
    this.scopeGlass = new THREE.MeshPhysicalMaterial({
      color: 0x0b1f22,
      roughness: 0.04,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.85,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.scopeInnerMatte = new THREE.MeshStandardMaterial({
      color: 0x10141a,
      roughness: 0.95,
      metalness: 0.08,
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

    // Operator PBR Materials (Balanced readable Coyote/Ranger tactical tones — never crushed black!)
    this.corduraAttack = new THREE.MeshStandardMaterial({
      color: 0x5c5346,
      map: fabric.map,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughnessMap: fabric.roughnessMap,
      roughness: 0.86,
      metalness: 0.04,
      envMapIntensity: 0.72,
    });

    this.corduraDefense = new THREE.MeshStandardMaterial({
      color: 0x3f5368,
      map: fabric.map,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.68, 0.68),
      roughnessMap: fabric.roughnessMap,
      roughness: 0.84,
      metalness: 0.05,
      envMapIntensity: 0.75,
    });

    this.kevlarAttack = new THREE.MeshStandardMaterial({
      color: 0x615648,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.72,
      metalness: 0.14,
      envMapIntensity: 0.88,
    });

    this.kevlarDefense = new THREE.MeshStandardMaterial({
      color: 0x3a4f66,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      roughness: 0.7,
      metalness: 0.16,
      envMapIntensity: 0.9,
    });

    this.helmetAttack = new THREE.MeshStandardMaterial({
      color: 0x6e6253,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.54,
      metalness: 0.2,
      envMapIntensity: 1.0,
    });

    this.helmetDefense = new THREE.MeshStandardMaterial({
      color: 0x445b73,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.32, 0.32),
      roughness: 0.5,
      metalness: 0.24,
      envMapIntensity: 1.05,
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

    this.bulletHoleConcrete = this.makeBulletHoleMaterial('#0e1013', '#8c8982', 'concrete');
    this.bulletHoleMetal = this.makeBulletHoleMaterial('#07090b', '#cbd5e1', 'metal');
    this.bulletHoleWood = this.makeBulletHoleMaterial('#1a1109', '#946d44', 'wood');
    this.bulletHoleGlass = this.makeGlassShatterMaterial();
    this.scorchDecal = this.makeScorchDecalMaterial();
    this.gunEngravingMat = this.makeGunEngravingMaterial();
    this.bloodDecals = [
      this.makeBloodSplatterMaterial(11),
      this.makeBloodSplatterMaterial(37),
      this.makeBloodSplatterMaterial(73),
    ];

    const mcSet = this.sets.get('multicam_black')!;
    this.sleeveMultiCamAttack = new THREE.MeshStandardMaterial({
      color: 0xbcb6aa,
      map: mcSet.map,
      normalMap: mcSet.normalMap,
      normalScale: new THREE.Vector2(0.82, 0.82),
      roughnessMap: mcSet.roughnessMap,
      roughness: 0.9,
      metalness: 0.03,
      envMapIntensity: 0.55,
    });
    this.sleeveMultiCamDefense = new THREE.MeshStandardMaterial({
      color: 0x9aaec4,
      map: mcSet.map,
      normalMap: mcSet.normalMap,
      normalScale: new THREE.Vector2(0.82, 0.82),
      roughnessMap: mcSet.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.58,
    });
    this.watchFaceMat = this.makeTacticalWatchFaceMaterial();
    this.flagPatchAttack = this.makeSpecOpsPatchMaterial('#f59e0b', 'TF-04');
    this.flagPatchDefense = this.makeSpecOpsPatchMaterial('#38bdf8', 'KSK-9');
    this.paracordMat = new THREE.MeshStandardMaterial({
      color: 0x2d332c,
      normalMap: fabric.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughness: 0.92,
      metalness: 0.02,
    });
    this.peqFdeMat = new THREE.MeshStandardMaterial({
      color: 0x8a795d,
      normalMap: stipple.normalMap,
      normalScale: new THREE.Vector2(0.22, 0.22),
      roughness: 0.62,
      metalness: 0.18,
    });
    this.nvgGlowAmber = new THREE.MeshBasicMaterial({ color: 0xffb020 });
    this.nvgGlowCyan = new THREE.MeshBasicMaterial({ color: 0x38f2ff });
    this.hazardMat = this.makeHazardMaterial();

    for (const val of Object.values(this)) {
      if (val instanceof THREE.Material) {
        this.ownedMaterials.add(val);
      } else if (Array.isArray(val)) {
        for (const item of val) {
          if (item instanceof THREE.Material) this.ownedMaterials.add(item);
        }
      }
    }
  }

  public isSharedMaterial(mat: THREE.Material): boolean {
    return this.ownedMaterials.has(mat);
  }

  /** Creates a realistic neutral-daylight tactical IBL environment map for authentic PBR metal & wet reflections */
  public buildIndustrialEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const envScene = new RoomEnvironment();
    envScene.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial) {
        obj.material.color.multiply(new THREE.Color(0.88, 0.9, 0.94));
      }
    });
    const rt = pmrem.fromScene(envScene, 0.042);
    pmrem.dispose();
    return rt.texture;
  }

  /** Get or create a cached surface PBR material with optional Valorant Stylized-PBR override & baked Vertex-AO */
  public createSurfaceMaterial(
    material: SurfaceMaterial,
    colorHex: string,
    repeatX: number,
    repeatY: number,
    isFloor = false,
    style?: SurfaceMaterialStyle,
    vertexColors = false
  ): THREE.MeshStandardMaterial {
    const key = style
      ? style
      : material === 'steel_stairs'
        ? 'steel_stairs'
        : material === 'concrete' && isFloor
          ? 'concrete_floor'
          : material;
    const cacheKey = `${key}|${colorHex}|${repeatX}|${repeatY}|${isFloor ? 1 : 0}|${vertexColors ? 1 : 0}`;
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

    const isMetal =
      material === 'metal' ||
      material === 'steel_stairs' ||
      style === 'cyber_panel' ||
      style === 'arctic_cladding' ||
      style === 'container_corrugated';
    const isGlossyTile =
      style === 'veined_marble' || style === 'mosaic_tile' || style === 'wet_asphalt';

    const nScale =
      style === 'container_corrugated'
        ? 0.92
        : style === 'ashlar_stone' || style === 'desert_masonry' || style === 'industrial_formwork'
          ? 0.68
          : style === 'cyber_panel' || style === 'arctic_cladding'
            ? 0.64
            : style === 'cobble_plaza' || style === 'mosaic_tile' || style === 'wet_asphalt'
              ? 0.58
              : isMetal
                ? 0.52
                : 0.48;

    const baseRough =
      style === 'veined_marble'
        ? 0.28
        : style === 'wet_asphalt'
          ? 0.62
          : style === 'mosaic_tile'
            ? 0.42
            : style === 'cyber_panel'
              ? 0.36
              : style === 'arctic_cladding' || style === 'container_corrugated'
                ? 0.42
                : isMetal
                  ? 0.38
                  : isFloor
                    ? 0.74
                    : material === 'wood'
                      ? 0.74
                      : 0.82;

    const baseMetal =
      style === 'cyber_panel'
        ? 0.52
        : style === 'arctic_cladding' || style === 'container_corrugated'
          ? 0.58
          : isMetal
            ? 0.62
            : isGlossyTile
              ? 0.08
              : 0.03;

    const created = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      map,
      normalMap,
      normalScale: new THREE.Vector2(nScale, nScale),
      roughnessMap,
      roughness: baseRough,
      metalness: baseMetal,
      envMapIntensity: isMetal ? 1.05 : isGlossyTile ? 0.72 : 0.28,
      vertexColors,
    });
    this.surfaceMatCache.set(cacheKey, created);
    this.ownedMaterials.add(created);
    return created;
  }

  /** Creates a dedicated animated GLSL stylized water material for pools, canals & oceans */
  public createWaterMaterial(
    shallowHex: string,
    deepHex: string,
    scale = 1.0
  ): THREE.ShaderMaterial {
    const uniforms = THREE.UniformsUtils.clone(StylizedWaterShader.uniforms);
    uniforms.uShallowColor.value = new THREE.Color(shallowHex);
    uniforms.uDeepColor.value = new THREE.Color(deepHex);
    uniforms.uScale.value = scale;
    return new THREE.ShaderMaterial({
      uniforms,
      vertexShader: StylizedWaterShader.vertexShader,
      fragmentShader: StylizedWaterShader.fragmentShader,
      transparent: true,
    });
  }

  private buildSurfaceSets(): void {
    // 1. Photorealistic Weathered Poured Concrete (Pores, Hairline Cracks, Rain Streaks & Dust!) — 512x512
    this.sets.set(
      'concrete',
      this.generatePBRSet(512, 1.65, (x, y, s) => {
        const n1 = this.fbm(x * 0.015, y * 0.015);
        const n2 = this.fbm(x * 0.065, y * 0.065);
        const pores = this.fbm(x * 0.24, y * 0.24);
        const crackNoise = this.fbm(x * 0.022 + 9.4, y * 0.022 + 3.1);
        const isCrack = Math.abs(crackNoise - 0.5) < 0.011 && n1 > 0.42;
        const rainStreak = this.fbm(x * 0.11, y * 0.008) > 0.63 ? 0.09 : 0;
        const panelX = Math.floor(x / (s / 2));
        const panelY = Math.floor(y / (s / 2));
        const panelShift = ((panelX * 3 + panelY * 5) % 3 - 1) * 0.04;
        let h = 0.54 + (n1 - 0.5) * 0.2 + (n2 - 0.5) * 0.1 + (pores < 0.26 ? -0.18 : 0);
        let rough = 0.84 + (n2 - 0.5) * 0.14;

        const seamH = y < 4 || Math.abs(y - s / 2) < 3 || y > s - 4;
        const seamV = x < 3 || Math.abs(x - s / 2) < 3 || x > s - 3;
        if (seamH || seamV) {
          h -= 0.36;
          rough = 0.96;
        }
        if (isCrack) {
          h = 0.12;
          rough = 0.97;
        }
        const lum = Math.max(
          0.3,
          Math.min(0.92, (isCrack ? 0.36 : 0.78 + panelShift - rainStreak) + (h - 0.54) * 0.45)
        );
        return { r: lum * 0.99, g: lum * 0.98, b: lum * 0.95, h, rough };
      })
    );

    // 2. Photorealistic Cracked Concrete / Weathered Slabs with Damp Grime & Dust — 512x512
    this.sets.set(
      'concrete_floor',
      this.generatePBRSet(512, 1.55, (x, y, s) => {
        const n1 = this.fbm(x * 0.018, y * 0.018);
        const grit = this.fbm(x * 0.14, y * 0.14);
        const puddle = this.fbm(x * 0.012 + 4.3, y * 0.012 + 1.8);
        const isDamp = puddle > 0.62;
        const dampAmt = isDamp ? Math.min(1, (puddle - 0.62) * 4.5) : 0;
        const tileSize = s / 4;
        const gx = x % tileSize;
        const gy = y % tileSize;
        const joint = gx < 3.5 || gy < 3.5;
        const crack = Math.abs(this.fbm(x * 0.03 + 1.2, y * 0.03 + 7.5) - 0.5) < 0.01;
        let h = 0.54 + (n1 - 0.5) * 0.16 + (grit - 0.5) * 0.1 * (1 - dampAmt * 0.7);
        if (joint) h -= 0.38;
        if (crack) h -= 0.28;
        const tx = Math.floor(x / tileSize);
        const ty = Math.floor(y / tileSize);
        const tileTone = (((tx * 7 + ty * 13) % 5) - 2) * 0.035;
        const rough = joint ? 0.96 : (0.8 + (grit - 0.5) * 0.12) * (1 - dampAmt) + 0.14 * dampAmt;
        const lum = Math.max(
          0.32,
          Math.min(0.92, (joint ? 0.4 : crack ? 0.42 : 0.78 + tileTone) * (1 - dampAmt * 0.24) + (h - 0.54) * 0.34)
        );
        return { r: lum * 0.98, g: lum * 0.98, b: lum * 0.96, h, rough };
      })
    );

    // 3. Clean Anodized Ribbed Tactical Stairs — 256x256
    this.sets.set(
      'steel_stairs',
      this.generatePBRSet(256, 1.55, (x, y) => {
        const gx = (x % 24) / 24 - 0.5;
        const gy = (y % 24) / 24 - 0.5;
        const parity = (Math.floor(x / 24) + Math.floor(y / 24)) % 2 === 0;
        const rx = parity ? gx + gy : gx - gy;
        const ry = parity ? gx - gy : gx + gy;
        const tread = Math.abs(rx) < 0.24 && Math.abs(ry) < 0.1 ? 0.28 : 0;
        const h = 0.48 + tread;
        const rough = tread > 0 ? 0.26 : 0.54;
        const lum = 0.72 + tread * 0.42;
        return { r: lum, g: lum, b: lum, h, rough };
      })
    );

    // 4. Weathered Brushed Tactical Steel with Edge Rust & Rivets — 256x256
    this.sets.set(
      'metal',
      this.generatePBRSet(256, 1.45, (x, y, s) => {
        const brush = this.fbm(x * 0.015, y * 0.28);
        const rustN = this.fbm(x * 0.045 + 3.2, y * 0.045 + 8.1);
        const nearEdge = x < 24 || y < 24 || x > s - 25 || y > s - 25;
        const rustAmt = nearEdge && rustN > 0.54 ? Math.min(1, (rustN - 0.54) * 3.8) : 0;
        const groove = x < 4 || y < 4 || x > s - 5 || y > s - 5;
        const rivet =
          (x > 10 && x < 18 && (y > 10 && y < 18 || y > s - 19 && y < s - 11)) ||
          (x > s - 19 && x < s - 11 && (y > 10 && y < 18 || y > s - 19 && y < s - 11));
        let h = 0.52 + (brush - 0.5) * 0.14 - rustAmt * 0.12;
        if (groove) h -= 0.3;
        if (rivet) h += 0.22;
        const rough = groove ? 0.82 : Math.min(0.92, 0.32 + (brush - 0.5) * 0.12 + rustAmt * 0.52);
        const lum = Math.max(0.36, Math.min(0.92, 0.78 + (h - 0.52) * 0.52));
        return {
          r: Math.min(1, lum * (1 - rustAmt * 0.18) + rustAmt * 0.26),
          g: Math.max(0.18, lum * (1 - rustAmt * 0.52) + rustAmt * 0.09),
          b: Math.max(0.14, lum * (1 - rustAmt * 0.68)),
          h,
          rough,
        };
      })
    );

    // 5. High-Contrast Stylized Cedar / Olive Wood Planks & Crates — 256x256
    this.sets.set(
      'wood',
      this.generatePBRSet(256, 1.45, (x, y, s) => {
        const grain = this.fbm(x * 0.02, y * 0.22);
        const plankIdx = Math.floor(y / 42);
        const plankGap = y % 42 < 3.2;
        const frame = x < 18 || x > s - 19 || y < 18 || y > s - 19;
        const innerBevel = !frame && (x < 22 || x > s - 23 || y < 22 || y > s - 23);
        let h = 0.52 + (grain - 0.5) * 0.18;
        if (plankGap && !frame) h -= 0.35;
        if (frame) h += 0.2;
        if (innerBevel) h -= 0.18;
        const pShift = ((plankIdx % 3) - 1) * 0.045;
        const lum = Math.max(
          0.38,
          Math.min(0.98, (plankGap && !frame ? 0.48 : 0.86 + pShift) + (h - 0.52) * 0.42)
        );
        return {
          r: lum * 1.04,
          g: lum * 0.96,
          b: lum * 0.86,
          h,
          rough: frame ? 0.62 : 0.78,
        };
      })
    );

    // 6. Stylized Courtyard Ground (Turf / Snow / Sand / Fine Aggregate) — 256x256
    this.sets.set(
      'gravel',
      this.generatePBRSet(256, 1.25, (x, y) => {
        const soft = this.fbm(x * 0.04, y * 0.04);
        const micro = this.fbm(x * 0.16 + 3, y * 0.16 + 8);
        const h = 0.5 + (soft - 0.5) * 0.24 + (micro - 0.5) * 0.12;
        const lum = 0.82 + (h - 0.5) * 0.42;
        return { r: lum, g: lum, b: lum, h, rough: 0.86 };
      })
    );

    // 7. Architectural Partition Panel — 256x256
    this.sets.set(
      'drywall',
      this.generatePBRSet(256, 1.0, (x, y, s) => {
        const plaster = this.fbm(x * 0.035, y * 0.035);
        const seam = x < 4 || x > s - 5 || y < 4 || y > s - 5;
        const h = 0.54 + (plaster - 0.5) * 0.1 - (seam ? 0.28 : 0);
        const lum = Math.max(0.5, 0.88 + (h - 0.54) * 0.42);
        return { r: lum, g: lum, b: lum, h, rough: 0.82 };
      })
    );

    // =========================================================================
    // VALORANT STUDIO v7 PAINTERLY HIGH-CONTRAST BIOME LIBRARY (512x512 PBR!)
    // Hand-painted top-left bevel highlights, irregular masonry, plaster peels,
    // bolted panel seams, rain streaks & micro-grime variation!
    // =========================================================================

    // V1. Mediterranean Painterly Ashlar Limestone + Plaster-over-Brick Reveals (HAVEN COAST Walls)
    this.sets.set(
      'ashlar_stone',
      this.generatePBRSet(512, 1.85, (x, y, s) => {
        const rowH = s / 8;
        const row = Math.floor(y / rowH);
        // Irregular multi-width blocks per row (breaks repetitive grid!)
        const rowBlocks = row % 3 === 0 ? 3 : row % 3 === 1 ? 4 : 5;
        const blockW = s / rowBlocks;
        const sx = (x + (row * 73) % s) % s;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const ly = y % rowH;
        const jitter = (this.fbm(x * 0.08, y * 0.08) - 0.5) * 3.2;
        const mortar = lx < 3.8 + jitter * 0.35 || ly < 3.8 + jitter * 0.35;
        const topLeftHighlight = !mortar && (lx < 9.5 || ly < 8.5);
        const botRightShadow = !mortar && (lx > blockW - 6.5 || ly > rowH - 6.5);
        const n1 = this.fbm(x * 0.022, y * 0.022);
        const n2 = this.fbm(x * 0.095, y * 0.095);
        const plasterMask = this.fbm(x * 0.011 + 5.2, y * 0.011 + 2.7);
        const isSmoothStucco = plasterMask > 0.61;
        const rainStreak = this.fbm(x * 0.11, y * 0.009) > 0.66 ? 0.07 : 0;
        const blockHash = this.hash2(col * 17 + 3, row * 31 + 7);

        if (isSmoothStucco) {
          // Warm hand-troweled Mediterranean stucco patch with soft peel rim!
          const rim = plasterMask < 0.635;
          const h = rim ? 0.72 : 0.64 + (n1 - 0.5) * 0.12 + (n2 - 0.5) * 0.05;
          const lum = (rim ? 0.96 : 0.91 + (n1 - 0.5) * 0.1) - rainStreak;
          return {
            r: lum * 1.03,
            g: lum * 0.99,
            b: lum * 0.93,
            h,
            rough: 0.76 + (n2 - 0.5) * 0.1,
          };
        }

        let h = 0.54 + (n1 - 0.5) * 0.17 + (n2 - 0.5) * 0.08 + (blockHash - 0.5) * 0.1;
        if (mortar) h = 0.13;
        else if (topLeftHighlight) h += 0.1;
        else if (botRightShadow) h -= 0.14;

        const warmShift = (blockHash - 0.5) * 0.18;
        const isWarmBrick = blockHash > 0.78;
        let lum = mortar
          ? 0.39
          : Math.max(
              0.55,
              Math.min(
                0.99,
                0.84 +
                  warmShift +
                  (n1 - 0.5) * 0.14 +
                  (topLeftHighlight ? 0.07 : 0) -
                  (botRightShadow ? 0.09 : 0) -
                  rainStreak
              )
            );
        return {
          r: Math.min(1, lum * (isWarmBrick ? 1.1 : 1.03 + warmShift * 0.18)),
          g: Math.min(1, lum * (isWarmBrick ? 0.91 : 0.99)),
          b: Math.min(1, lum * (isWarmBrick ? 0.79 : 0.92 - warmShift * 0.18)),
          h,
          rough: mortar ? 0.96 : 0.78 + (n2 - 0.5) * 0.14,
        };
      })
    );

    // V2. Mediterranean Painterly Flagstone / Cobble Plaza with Sunlit Bevels & Moss Grout (HAVEN COAST Floors)
    this.sets.set(
      'cobble_plaza',
      this.generatePBRSet(512, 1.72, (x, y, s) => {
        const cell = s / 8;
        const row = Math.floor(y / cell);
        const cellW = row % 2 === 0 ? cell * 1.3333 : cell;
        const sx = (x + (row % 3) * (cell * 0.45)) % s;
        const col = Math.floor(sx / cellW);
        const lx = sx % cellW;
        const ly = y % cell;
        const n = this.fbm(x * 0.032, y * 0.032);
        const micro = this.fbm(x * 0.13, y * 0.13);
        const grout = lx < 3.6 || ly < 3.6;
        const tlBevel = !grout && (lx < 7.5 || ly < 7.5);
        const brBevel = !grout && (lx > cellW - 5.5 || ly > cell - 5.5);
        const dome = Math.sin((lx / cellW) * Math.PI) * Math.sin((ly / cell) * Math.PI);
        const bh = this.hash2(col * 19 + 5, row * 37 + 11);
        const moss = grout && n > 0.58;
        const h = grout ? 0.12 : 0.48 + dome * 0.22 + (n - 0.5) * 0.1 + (tlBevel ? 0.08 : 0) - (brBevel ? 0.1 : 0);
        const lum = grout
          ? moss
            ? 0.42
            : 0.34
          : Math.max(
              0.52,
              Math.min(
                0.98,
                0.79 +
                  (bh - 0.5) * 0.2 +
                  dome * 0.08 +
                  (tlBevel ? 0.07 : 0) -
                  (brBevel ? 0.08 : 0) +
                  (micro - 0.5) * 0.06
              )
            );
        return {
          r: lum * (moss ? 0.78 : 1.03),
          g: lum * (moss ? 1.05 : 0.99),
          b: lum * (moss ? 0.74 : 0.93),
          h,
          rough: grout ? 0.96 : 0.52 + (1 - dome) * 0.28,
        };
      })
    );

    // V3. Cyber-Tokyo Architectural Titanium Cladding with Rivets, Louvers & Tech Seams (NEO SHIBUYA Walls)
    this.sets.set(
      'cyber_panel',
      this.generatePBRSet(512, 1.72, (x, y, s) => {
        const pw = s / 2;
        const ph = s / 4;
        const px = x % pw;
        const py = y % ph;
        const idxX = Math.floor(x / pw);
        const idxY = Math.floor(y / ph);
        const brush = this.fbm(x * 0.014, y * 0.24);
        const streak = this.fbm(x * 0.09, y * 0.01);
        const deepSeam = px < 5 || py < 5;
        const innerLine = !deepSeam && (px < 9 || py < 9);
        const bevelHi = !deepSeam && (px === 6 || py === 6 || px === 7 || py === 7);
        const bolt =
          !deepSeam &&
          ((px > 14 && px < 22) || (px > pw - 22 && px < pw - 14)) &&
          ((py > 14 && py < 22) || (py > ph - 22 && py < ph - 14));
        const louver =
          idxY % 2 === 1 && px > 26 && px < pw - 26 && py > 22 && py < ph - 22 && py % 9 < 4;
        const accentStripe = idxY === 0 && py > ph - 14 && py < ph - 8 && px > 18 && px < pw - 18;
        const h = deepSeam
          ? 0.1
          : louver
            ? 0.24
            : bolt
              ? 0.78
              : bevelHi
                ? 0.68
                : innerLine
                  ? 0.44
                  : 0.58 + (brush - 0.5) * 0.09;
        const tone = ((idxX + idxY) % 2 === 0 ? 0.91 : 0.8) + (brush - 0.5) * 0.08 - (streak > 0.68 ? 0.06 : 0);
        const lum = deepSeam ? 0.24 : louver ? 0.42 : bolt ? 0.98 : bevelHi ? 0.98 : accentStripe ? 0.96 : tone;
        return {
          r: lum * (accentStripe ? 0.86 : 0.96),
          g: lum * (accentStripe ? 1.04 : 0.99),
          b: Math.min(1, lum * (accentStripe ? 1.12 : 1.06)),
          h,
          rough: deepSeam ? 0.88 : louver ? 0.64 : bolt ? 0.22 : 0.28 + (brush - 0.5) * 0.12,
        };
      })
    );

    // V4. Photorealistic Cracked Rain-Slick Asphalt with Mirror Puddles & Dry Tar Grit (512x512 PBR!)
    this.sets.set(
      'wet_asphalt',
      this.generatePBRSet(512, 1.72, (x, y, s) => {
        const puddleNoise = this.fbm(x * 0.01 + 2.1, y * 0.01 + 4.7);
        const grit = this.fbm(x * 0.2, y * 0.2);
        const crackN = this.fbm(x * 0.025 + 6.3, y * 0.025 + 1.9);
        const isCrack = Math.abs(crackN - 0.5) < 0.012;
        const slabLine = x % (s / 2) < 4.5 || y % (s / 2) < 4.5;
        const tarSeal = !slabLine && (x % (s / 2) < 8.5 || y % (s / 2) < 8.5);
        const isWet = puddleNoise > 0.51 && !slabLine;
        const wetStrength = isWet ? Math.min(1, (puddleNoise - 0.51) * 5.8) : 0;
        const h = slabLine || isCrack ? 0.12 : 0.5 + (grit - 0.5) * 0.3 * (1 - wetStrength * 0.92);
        const rough =
          slabLine || isCrack
            ? 0.94
            : tarSeal
              ? 0.28
              : 0.9 * (1 - wetStrength) + 0.05 * wetStrength;
        const lum = slabLine || isCrack
          ? 0.22
          : tarSeal
            ? 0.34
            : (0.7 + (grit - 0.5) * 0.2) * (1 - wetStrength * 0.3);
        return { r: lum * 0.95, g: lum * 0.97, b: Math.min(1, lum * 1.03), h, rough };
      })
    );

    // V5. Arctic Polar Station Bolted Ribbed Cladding with Frost Weathering (ALPINE SPIRE Walls)
    this.sets.set(
      'arctic_cladding',
      this.generatePBRSet(512, 1.88, (x, y, s) => {
        const rib = Math.sin((y / s) * Math.PI * 2 * 16);
        const seamV = x < 6 || Math.abs(x - s / 2) < 4.5 || x > s - 6;
        const flangeH = y < 9 || Math.abs(y - s / 2) < 7;
        const bolt = flangeH && (x % 32 > 12 && x % 32 < 20);
        const frost = this.fbm(x * 0.032, y * 0.032);
        const frostPatch = frost > 0.64 && !seamV ? (frost - 0.64) * 1.4 : 0;
        let h = 0.52 + rib * 0.24;
        if (flangeH) h = 0.78;
        if (bolt) h = 0.94;
        if (seamV) h = 0.12;
        const lum = seamV
          ? 0.26
          : bolt
            ? 1.0
            : flangeH
              ? 0.95
              : Math.min(1, 0.78 + rib * 0.17 + frostPatch * 0.22);
        return {
          r: lum * (0.97 + frostPatch * 0.04),
          g: lum * (1.0 + frostPatch * 0.03),
          b: Math.min(1, lum * (1.04 + frostPatch * 0.06)),
          h,
          rough: seamV ? 0.86 : frostPatch > 0.1 ? 0.72 : 0.34 + (1 - Math.abs(rib)) * 0.18,
        };
      })
    );

    // V6. Sculpted Wind-Rippled Glacier Snow (ALPINE SPIRE Floors)
    this.sets.set(
      'glacier_snow',
      this.generatePBRSet(512, 1.38, (x, y) => {
        const drift = this.fbm(x * 0.015 + y * 0.008, y * 0.038);
        const sparkle = this.fbm(x * 0.22, y * 0.22);
        const h = 0.5 + (drift - 0.5) * 0.4 + (sparkle - 0.5) * 0.08;
        const shadowDip = Math.max(0, 0.52 - drift);
        const lum = Math.max(0.66, Math.min(1.0, 0.95 - shadowDip * 0.44));
        return {
          r: lum * (0.96 - shadowDip * 0.16),
          g: lum * (0.99 - shadowDip * 0.06),
          b: Math.min(1.0, lum * 1.04),
          h,
          rough: sparkle > 0.64 ? 0.24 : 0.78,
        };
      })
    );

    // V7. Carved Golden Desert Sandstone Masonry + Carved Frieze & Eroded Plaster (SOLAR OASIS Walls)
    this.sets.set(
      'desert_masonry',
      this.generatePBRSet(512, 1.92, (x, y, s) => {
        const rowH = s / 6;
        const row = Math.floor(y / rowH);
        const cols = row % 2 === 0 ? 3 : 4;
        const blockW = s / cols;
        const sx = (x + (row * 67) % s) % s;
        const col = Math.floor(sx / blockW);
        const lx = sx % blockW;
        const ly = y % rowH;
        const joint = lx < 4.8 || ly < 4.8;
        const tlEdge = !joint && (lx < 10 || ly < 9);
        const brEdge = !joint && (lx > blockW - 7 || ly > rowH - 7);
        const frieze =
          row === 2 &&
          ly > rowH * 0.24 &&
          ly < rowH * 0.76 &&
          (Math.floor(x / 16) + Math.floor(y / 16)) % 2 === 0;
        const sand = this.fbm(x * 0.025, y * 0.07);
        const bh = this.hash2(col * 17 + 2, row * 23 + 9);
        let h = joint
          ? 0.12
          : 0.56 +
            (sand - 0.5) * 0.17 +
            (frieze ? 0.18 : 0) +
            (tlEdge ? 0.09 : 0) -
            (brEdge ? 0.12 : 0);
        const lum = joint
          ? 0.35
          : Math.max(
              0.52,
              Math.min(
                0.99,
                0.84 +
                  (bh - 0.5) * 0.18 +
                  (frieze ? 0.1 : 0) +
                  (tlEdge ? 0.06 : 0) -
                  (brEdge ? 0.08 : 0)
              )
            );
        return {
          r: Math.min(1, lum * 1.06),
          g: lum * 0.96,
          b: lum * 0.82,
          h,
          rough: joint ? 0.96 : 0.84 + (sand - 0.5) * 0.1,
        };
      })
    );

    // V8. Ornate Geometric Oasis Mosaic Courtyard Tile (SOLAR OASIS Floors)
    this.sets.set(
      'mosaic_tile',
      this.generatePBRSet(512, 1.45, (x, y, s) => {
        const cell = s / 4;
        const gx = (x % cell) / cell - 0.5;
        const gy = (y % cell) / cell - 0.5;
        const manh = Math.abs(gx) + Math.abs(gy);
        const border = Math.abs(gx) > 0.465 || Math.abs(gy) > 0.465;
        const diamondEdge = Math.abs(manh - 0.46) < 0.035;
        const innerStar = manh < 0.24;
        const grout = border || diamondEdge;
        const n = this.fbm(x * 0.04, y * 0.04);
        const h = grout ? 0.16 : innerStar ? 0.62 : 0.54 + (n - 0.5) * 0.08;
        const lum = grout ? 0.38 : innerStar ? 0.94 : 0.82 + (n - 0.5) * 0.1;
        return {
          r: lum * (innerStar ? 1.04 : 1.0),
          g: lum * (innerStar ? 0.98 : 0.97),
          b: lum * (innerStar ? 0.86 : 0.93),
          h,
          rough: grout ? 0.94 : innerStar ? 0.22 : 0.46,
        };
      })
    );

    // V9. Luxury Veined Penthouse Marble (SKYLINE ZENITH Walls & Floors)
    this.sets.set(
      'veined_marble',
      this.generatePBRSet(512, 1.15, (x, y, s) => {
        const sx = x % (s / 2);
        const sy = y % (s / 4);
        const joint = sx < 4 || sy < 4;
        const warp = this.fbm(x * 0.015, y * 0.015) * 6.5 + this.fbm(x * 0.045, y * 0.045) * 2.2;
        const vein = Math.pow(1 - Math.abs(Math.sin((x * 0.018 + y * 0.011) + warp)), 7.0);
        const h = joint ? 0.2 : 0.56 - vein * 0.06;
        const lum = joint ? 0.4 : 0.92 - vein * 0.34;
        return {
          r: lum * (1.0 + vein * 0.06),
          g: lum * (0.99 + vein * 0.02),
          b: lum * (0.97 - vein * 0.08),
          h,
          rough: joint ? 0.88 : 0.18 + vein * 0.18,
        };
      })
    );

    // V10. Manicured Striped Rooftop Zen Lawn (SKYLINE ZENITH Courtyard)
    this.sets.set(
      'zen_turf',
      this.generatePBRSet(512, 1.3, (x, y, s) => {
        const stripe = Math.floor(x / (s / 4)) % 2 === 0 ? 0.09 : -0.07;
        const blades = this.fbm(x * 0.18, y * 0.18);
        const soft = this.fbm(x * 0.04, y * 0.04);
        const h = 0.5 + (blades - 0.5) * 0.28 + (soft - 0.5) * 0.12;
        const lum = Math.max(0.5, Math.min(0.98, 0.82 + stripe + (blades - 0.5) * 0.16));
        return { r: lum * 0.9, g: lum * 1.06, b: lum * 0.88, h, rough: 0.86 };
      })
    );

    // V11. Industrial Board-Formed Concrete with Tie-Rod Holes & Weathering (WERK 04)
    this.sets.set(
      'industrial_formwork',
      this.generatePBRSet(512, 1.65, (x, y, s) => {
        const boardH = s / 8;
        const seamH = y % boardH < 3.2;
        const seamV = x % (s / 2) < 4;
        const n1 = this.fbm(x * 0.02, y * 0.02);
        const streak = this.fbm(x * 0.09, y * 0.012);
        const bx = (x % 128) - 64;
        const by = (y % 128) - 64;
        const tieHole = Math.hypot(bx, by) < 5.5;
        const rustDrip = Math.abs(bx) < 4.5 && by > 4 && by < 44 ? Math.max(0, 1 - by / 44) * 0.32 : 0;
        let h = 0.54 + (n1 - 0.5) * 0.18 + (streak - 0.5) * 0.08;
        if (seamH || seamV) h -= 0.3;
        if (tieHole) h = 0.1;
        const base = tieHole ? 0.24 : seamH || seamV ? 0.46 : 0.82 + (n1 - 0.5) * 0.18;
        return {
          r: Math.max(0.24, base + rustDrip * 0.12),
          g: Math.max(0.22, base - rustDrip * 0.22),
          b: Math.max(0.2, base - rustDrip * 0.34),
          h,
          rough: tieHole ? 0.95 : 0.8 + (n1 - 0.5) * 0.14,
        };
      })
    );

    // V12. Weathered Corrugated Shipping Container Steel with Rust Oxidation & Chipped Paint!
    this.sets.set(
      'container_corrugated',
      this.generatePBRSet(512, 2.3, (x, y, s) => {
        const wave = Math.sin((x / s) * Math.PI * 2 * 14);
        const frame = y < 18 || y > s - 19 || x < 14 || x > s - 15;
        const wear = this.fbm(x * 0.04, y * 0.04);
        const rustN = this.fbm(x * 0.032 + 5.1, y * 0.02 + 2.4);
        const rust = (y > s - 70 || frame) && rustN > 0.52 ? Math.min(1, (rustN - 0.52) * 3.6) : 0;
        const h = frame ? 0.74 : 0.5 + wave * 0.34 - rust * 0.1;
        const lum = frame ? 0.66 : 0.72 + wave * 0.2 + (wear - 0.5) * 0.14;
        return {
          r: Math.min(1, lum * (1 - rust * 0.2) + rust * 0.28),
          g: Math.max(0.15, lum * (1 - rust * 0.55) + rust * 0.09),
          b: Math.max(0.12, lum * (1 - rust * 0.72)),
          h,
          rough: frame ? 0.58 : Math.min(0.94, 0.44 + (1 - Math.abs(wave)) * 0.2 + rust * 0.42),
        };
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

    // 11. Spec-Ops MultiCam Black / Crye G3 Ripstop Combat Sleeve (512x512 PBR!)
    this.sets.set(
      'multicam_black',
      this.generatePBRSet(512, 1.35, (x, y) => {
        // Multi-scale organic MultiCam Black camo shapes (obsidian, dark olive-charcoal, slate grey, muted tan flecks)
        const c1 = this.fbm(x * 0.013 + 1.4, y * 0.016 + 3.1);
        const c2 = this.fbm(x * 0.032 + 7.2, y * 0.028 + 2.4);
        const twillX = (x % 8) < 2 ? 0.06 : 0;
        const twillY = (y % 8) < 2 ? 0.06 : 0;
        const seam = Math.abs(x - 256) < 3 || Math.abs(x - 262) < 1.5;
        let r = 0.24;
        let g = 0.26;
        let b = 0.28;
        if (c1 > 0.58) {
          // Deep obsidian patch
          r = 0.12;
          g = 0.13;
          b = 0.15;
        } else if (c1 < 0.42 && c2 > 0.52) {
          // Muted Ranger-Olive / Charcoal tactical blotch
          r = 0.27;
          g = 0.31;
          b = 0.26;
        } else if (c2 < 0.36) {
          // Cool urban slate fleck
          r = 0.34;
          g = 0.36;
          b = 0.39;
        }
        const micro = (twillX + twillY) * 0.4;
        const h = seam ? 0.25 : 0.5 + (c2 - 0.5) * 0.18 + micro;
        const lumMod = seam ? 0.62 : 1.0 + micro;
        return {
          r: Math.min(1, r * lumMod),
          g: Math.min(1, g * lumMod),
          b: Math.min(1, b * lumMod),
          h,
          rough: seam ? 0.96 : 0.84 + (c1 - 0.5) * 0.14,
        };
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

  private makeBulletHoleMaterial(
    core: string,
    rim: string,
    kind: 'concrete' | 'metal' | 'wood' = 'concrete'
  ): THREE.MeshBasicMaterial {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;

    if (kind === 'concrete') {
      // Pulverized outer concrete dust ring + recessed dark jagged impact crater
      const dust = ctx.createRadialGradient(64, 64, 10, 64, 64, 54);
      dust.addColorStop(0, core);
      dust.addColorStop(0.28, '#1a1c20');
      dust.addColorStop(0.55, rim);
      dust.addColorStop(0.82, 'rgba(140, 136, 128, 0.32)');
      dust.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = dust;
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#181a1e';
      ctx.lineWidth = 2.2;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + (i % 2) * 0.22;
        ctx.beginPath();
        ctx.moveTo(64, 64);
        ctx.lineTo(64 + Math.cos(a) * (28 + (i % 3) * 10), 64 + Math.sin(a) * (28 + (i % 3) * 10));
        ctx.stroke();
      }
    } else if (kind === 'metal') {
      // Scorched gunpowder ring + shiny curled steel entry burr
      const scorch = ctx.createRadialGradient(64, 64, 6, 64, 64, 46);
      scorch.addColorStop(0, '#040507');
      scorch.addColorStop(0.32, '#0a0c10');
      scorch.addColorStop(0.46, '#d8e0ea');
      scorch.addColorStop(0.62, 'rgba(18, 20, 24, 0.65)');
      scorch.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = scorch;
      ctx.fillRect(0, 0, 128, 128);
    } else {
      // Jagged wood entry hole with directional splinter grain streaks
      const wood = ctx.createRadialGradient(64, 64, 6, 64, 64, 42);
      wood.addColorStop(0, core);
      wood.addColorStop(0.35, '#2b1b0e');
      wood.addColorStop(0.62, rim);
      wood.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = wood;
      ctx.fillRect(0, 0, 128, 128);
      ctx.strokeStyle = '#b48a5a';
      ctx.lineWidth = 2;
      for (let i = -3; i <= 3; i++) {
        ctx.beginPath();
        ctx.moveTo(64 - 28, 64 + i * 5);
        ctx.lineTo(64 + 28, 64 + i * 5 + (i % 2) * 3);
        ctx.stroke();
      }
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

  /** Spiderweb shattered bullet hole decal on glass surfaces */
  private makeGlassShatterMaterial(): THREE.MeshBasicMaterial {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = 'rgba(15, 22, 28, 0.72)';
    ctx.beginPath();
    ctx.arc(64, 64, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(226, 238, 245, 0.82)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + (i % 3) * 0.12;
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(a) * 8, 64 + Math.sin(a) * 8);
      ctx.lineTo(64 + Math.cos(a) * (36 + (i % 3) * 10), 64 + Math.sin(a) * (36 + (i % 3) * 10));
      ctx.stroke();
    }
    for (const r of [16, 28, 40]) {
      ctx.beginPath();
      ctx.arc(64, 64, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
  }

  /** Persistent high-res radial explosion / grenade blast scorch mark decal */
  private makeScorchDecalMaterial(): THREE.MeshBasicMaterial {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 118);
    grad.addColorStop(0, 'rgba(8, 8, 9, 0.96)');
    grad.addColorStop(0.32, 'rgba(18, 16, 15, 0.86)');
    grad.addColorStop(0.65, 'rgba(34, 30, 26, 0.45)');
    grad.addColorStop(1, 'rgba(20, 18, 16, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Blast shrapnel soot streaks radiating outward
    ctx.strokeStyle = 'rgba(10, 10, 12, 0.65)';
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + (i % 3) * 0.08;
      const len = 70 + (i % 4) * 16;
      ctx.lineWidth = 2 + (i % 3) * 2.2;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(a) * 16, 128 + Math.sin(a) * 16);
      ctx.lineTo(128 + Math.cos(a) * len, 128 + Math.sin(a) * len);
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
      polygonOffsetUnits: -2,
    });
  }

  /** Crisp stamped Real-Steel receiver fire-selector & serial plate markings */
  private makeGunEngravingMaterial(): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#181c22';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = '#38414d';
    ctx.lineWidth = 2;
    ctx.strokeRect(4, 4, 248, 56);
    ctx.fillStyle = '#9aa5b4';
    ctx.font = '700 14px monospace';
    ctx.fillText('CAL. 5.56x45 NATO · S/N 04-8821', 14, 24);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '900 13px monospace';
    ctx.fillText('SAFE', 18, 48);
    ctx.fillText('SEMI', 88, 48);
    ctx.fillStyle = '#dc2626';
    ctx.fillText('AUTO', 158, 48);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.34,
      metalness: 0.88,
    });
  }

  /** Organic high-resolution directional ballistic blood splatter decal for floors & walls */
  private makeBloodSplatterMaterial(seedInit: number): THREE.MeshBasicMaterial {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);

    let seed = seedInit * 9187;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed & 0xffffff) / 0x1000000;
    };

    // Dark crimson coagulated core pool
    const coreGrad = ctx.createRadialGradient(128, 128, 6, 128, 128, 66);
    coreGrad.addColorStop(0, 'rgba(72, 4, 8, 0.95)');
    coreGrad.addColorStop(0.48, 'rgba(128, 10, 16, 0.88)');
    coreGrad.addColorStop(0.85, 'rgba(155, 16, 22, 0.45)');
    coreGrad.addColorStop(1, 'rgba(155, 16, 22, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.ellipse(128, 128, 56 + rand() * 14, 48 + rand() * 16, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();

    // Irregular arterial splatter lobes & radial velocity streaks
    for (let i = 0; i < 34; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = 24 + Math.pow(rand(), 0.72) * 92;
      const px = 128 + Math.cos(ang) * dist;
      const py = 128 + Math.sin(ang) * dist;
      const rLen = 6 + rand() * 18;
      const rWid = 2.5 + rand() * 7.5;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(ang);
      ctx.fillStyle =
        i % 3 === 0 ? 'rgba(84, 6, 10, 0.92)' : 'rgba(138, 12, 18, 0.84)';
      ctx.beginPath();
      ctx.ellipse(0, 0, rLen, rWid, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Fine satellite arterial micro-droplets around perimeter
    for (let i = 0; i < 42; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = 50 + rand() * 68;
      ctx.fillStyle = 'rgba(122, 10, 16, 0.82)';
      ctx.beginPath();
      ctx.arc(
        128 + Math.cos(ang) * dist,
        128 + Math.sin(ang) * dist,
        1.4 + rand() * 3.2,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
  }

  /** Glowing Garmin/Suunto-style Spec-Ops digital military GPS watch dial */
  private makeTacticalWatchFaceMaterial(): THREE.MeshBasicMaterial {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#070b10';
    ctx.fillRect(0, 0, 128, 128);

    // Outer compass tick ring
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(64 + Math.cos(a) * 48, 64 + Math.sin(a) * 48);
      ctx.lineTo(64 + Math.cos(a) * 56, 64 + Math.sin(a) * 56);
      ctx.stroke();
    }

    // Crisp illuminated Spec-Ops GPS heading & time
    ctx.fillStyle = '#38bdf8';
    ctx.font = '900 16px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('N 042°', 64, 38);

    ctx.fillStyle = '#4ade80';
    ctx.font = '900 30px monospace';
    ctx.fillText('23:47', 64, 74);

    // Heartbeat ECG line + status dot
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(26, 98);
    ctx.lineTo(48, 98);
    ctx.lineTo(54, 86);
    ctx.lineTo(61, 106);
    ctx.lineTo(68, 92);
    ctx.lineTo(74, 98);
    ctx.lineTo(102, 98);
    ctx.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: tex });
  }

  /** Velcro Black-Ops IR Callsign & Subdued Flag Sleeve Patch */
  private makeSpecOpsPatchMaterial(accentHex: string, code: string): THREE.MeshStandardMaterial {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, 128, 64);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 122, 58);
    // Subdued 3-bar Spec-Ops flag motif on left + IR callsign right
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(10, 12, 42, 12);
    ctx.fillStyle = '#7f1d1d';
    ctx.fillRect(10, 26, 42, 12);
    ctx.fillStyle = '#b45309';
    ctx.fillRect(10, 40, 42, 12);
    ctx.fillStyle = accentHex;
    ctx.font = '900 20px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(code, 88, 33);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.82,
      metalness: 0.12,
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
