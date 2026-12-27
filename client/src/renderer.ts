import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  aimDirection,
  computeEffectiveWeaponStats,
  expandStairsToBoxes,
  findGroundSupport,
  getPlayerEyePosition,
  MATCH_RULES,
  raycastWorldWithWallbangs,
  type HitZone,
  type MapBox,
  type MapDefinition,
  type MapProp,
  type MapTheme,
  type PlayerLoadout,
  type PlayerState,
  type PrimaryWeaponId,
  type SimEvent,
  type SurfaceMaterial,
  type TeamId,
  type Vec3,
  type WorldSnapshot,
  DEFAULT_LOADOUT,
} from '@deadshift/shared';
import { DeadshiftAssetLoader } from './assetLoader.js';
import { buildArchitecturalMap } from './mapArchitect.js';
import { buildMapDecals } from './mapDecals.js';
import {
  buildAllMapPropsBatched,
  buildDetailedMapProp,
  buildEpicHorizonVista,
  type AnimatedMapElement,
} from './mapProps.js';
import { MaterialLibrary } from './materials.js';
import {
  applyMenuHeroStance,
  createDetailedOperator,
  syncOperatorWeapon,
  updateOperatorDeathFall,
  updateOperatorPose,
  type DetailedOperatorRig,
} from './operatorBuilder.js';
import { buildDetailedWeapon, type BuiltWeaponModel } from './weaponBuilder.js';

export type GraphicsQuality = 'ultra' | 'high' | 'medium';
export type MenuCameraMode = 'operator' | 'gunsmith' | 'career';

interface ParticleEffect {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  angVel?: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  isShell?: boolean;
  shellBounced?: boolean;
  growRate?: number;
}

interface TracerEffect {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface TargetRig {
  root: THREE.Group;
  silhouette: THREE.Mesh;
  headMesh: THREE.Mesh;
  baseMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
}

/** Procedural Fortnite / UE5 Sky Dome Shader with Rayleigh/Mie Sun Corona & Drifting Volumetric Cumulus Clouds */
const SkyDomeShader = {
  uniforms: {
    uZenith: { value: new THREE.Color('#0b6bcb') },
    uHorizon: { value: new THREE.Color('#7dd3fc') },
    uGround: { value: new THREE.Color('#bae6fd') },
    uSunColor: { value: new THREE.Color('#fff7ed') },
    uSunDir: { value: new THREE.Vector3(0.5, 0.78, 0.38).normalize() },
    uCloudColor: { value: new THREE.Color('#ffffff') },
    uCloudCoverage: { value: 0.46 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec3 vWorldDir;
    void main() {
      vWorldDir = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uZenith;
    uniform vec3 uHorizon;
    uniform vec3 uGround;
    uniform vec3 uSunColor;
    uniform vec3 uSunDir;
    uniform vec3 uCloudColor;
    uniform float uCloudCoverage;
    uniform float uTime;
    varying vec3 vWorldDir;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.52;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.07 + vec2(13.1, 7.7);
        a *= 0.5;
      }
      return v;
    }

    void main() {
      vec3 dir = normalize(vWorldDir);
      float h = dir.y;

      // Smooth stylized zenith-horizon-ground atmospheric gradient
      vec3 sky = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.58));
      sky = mix(uGround, sky, smoothstep(-0.18, 0.04, h));

      // Sun disc + golden Mie atmospheric scattering halo
      vec3 sDir = normalize(uSunDir);
      float sunCos = max(0.0, dot(dir, sDir));
      sky += uSunColor * pow(sunCos, 9.0) * 0.28;
      sky += uSunColor * pow(sunCos, 64.0) * 0.55;
      sky += uSunColor * smoothstep(0.9982, 0.9995, sunCos) * 2.4;

      // Stylized volumetric drifting cumulus clouds above horizon
      if (h > 0.03) {
        vec2 uv = dir.xz / (h + 0.22);
        vec2 drift = vec2(uTime * 0.018, uTime * 0.009);
        float n1 = fbm(uv * 1.35 + drift);
        float n2 = fbm(uv * 3.1 - drift * 0.6);
        float density = n1 * 0.74 + n2 * 0.26;
        float thresh = 1.0 - uCloudCoverage;
        float cloud = smoothstep(thresh - 0.08, thresh + 0.24, density);
        float horizonFade = smoothstep(0.03, 0.22, h);
        cloud *= horizonFade;

        // Natural overcast / sunlit cloud shading (no cartoon bright neon white!)
        float rimLit = clamp(0.58 + 0.36 * sunCos + (n2 - 0.45) * 0.35, 0.42, 1.06);
        vec3 cloudShaded = mix(uHorizon * 0.84, uCloudColor * 0.96, rimLit);
        sky = mix(sky, cloudShaded, cloud * 0.78);
      }

      gl_FragColor = vec4(sky, 1.0);
    }
  `,
};

/**
 * DEADSHIFT v9 — Photorealistic Tactical Cinema Post-Processing Shader
 * - Dynamic Eye-Adaptation Auto-Exposure (bright sunlit exterior <-> dark shaded interior!)
 * - Clean neutral ACES Filmic Tone Mapping (realistic MW2019/Ready or Not contrast, zero arcade neon!)
 * - Subtle Chromatic Aberration & Peripheral Bokeh ONLY during ADS, Ballistic Suppression or Concussion
 * - Soft optical sunlight bloom & realistic subtle lens reflection (zero cartoonish flare streaks)
 * - Low-HP adrenaline desaturation + subtle 1.0% organic 35mm shadow texture
 */
const CinematicFilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1.0 },
    uChromatic: { value: 0 },
    uSuppression: { value: 0 },
    uConcussion: { value: 0 },
    uAdsAmount: { value: 0 },
    uLowHp: { value: 0 },
    uVignette: { value: 0.2 },
    uSunScreenPos: { value: new THREE.Vector2(0.7, 0.8) },
    uSunStrength: { value: 0.0 },
    uSunColor: { value: new THREE.Color('#f2dfc4') },
    uTexelSize: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uExposure;
    uniform float uChromatic;
    uniform float uSuppression;
    uniform float uConcussion;
    uniform float uAdsAmount;
    uniform float uLowHp;
    uniform float uVignette;
    uniform vec2 uSunScreenPos;
    uniform float uSunStrength;
    uniform vec3 uSunColor;
    uniform vec2 uTexelSize;
    varying vec2 vUv;

    float filmHash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    vec3 acesFilm(vec3 x) {
      float a = 2.51;
      float b = 0.03;
      float c = 2.43;
      float d = 0.59;
      float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    void main() {
      vec2 center = vUv - 0.5;
      float dist = length(center);

      // Subtle Chromatic Aberration ONLY during ADS, Suppression or Concussion/Hit!
      float caAmt = (uAdsAmount * 0.0022 * dist) + (uChromatic * 0.012 + uSuppression * 0.0085 + uConcussion * 0.014);
      vec3 col;
      if (caAmt > 0.0002) {
        vec2 shift = center * caAmt;
        col = vec3(
          texture2D(tDiffuse, vUv + shift).r,
          texture2D(tDiffuse, vUv).g,
          texture2D(tDiffuse, vUv - shift).b
        );
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Physical Peripheral Bokeh Depth-of-Field (ADS) + Suppression/Concussion Edge Blur!
      float edgeMask = smoothstep(0.24, 0.66, dist);
      float blurAmount = (uAdsAmount * 2.1 + uSuppression * 3.6 + uConcussion * 4.5) * edgeMask + uConcussion * 1.4;
      if (blurAmount > 0.08) {
        vec2 o = uTexelSize * blurAmount * 1.4;
        vec3 bokeh = (
          texture2D(tDiffuse, vUv + vec2( o.x,  o.y)).rgb +
          texture2D(tDiffuse, vUv + vec2(-o.x,  o.y)).rgb +
          texture2D(tDiffuse, vUv + vec2( o.x, -o.y)).rgb +
          texture2D(tDiffuse, vUv + vec2(-o.x, -o.y)).rgb +
          texture2D(tDiffuse, vUv + vec2( o.x * 1.4, 0.0)).rgb +
          texture2D(tDiffuse, vUv + vec2(-o.x * 1.4, 0.0)).rgb +
          texture2D(tDiffuse, vUv + vec2(0.0,  o.y * 1.4)).rgb +
          texture2D(tDiffuse, vUv + vec2(0.0, -o.y * 1.4)).rgb
        ) * 0.125;
        col = mix(col, bokeh, clamp(edgeMask * (uAdsAmount * 0.56 + uSuppression * 0.68) + uConcussion * 0.48, 0.0, 0.82));
      } else {
        // Subtle 3x3 Contrast-Adaptive Micro-Sharpening (CAS) for razor-sharp textures & distant silhouettes
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexelSize.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexelSize.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexelSize.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(uTexelSize.x, 0.0)).rgb;
        vec3 blur = (n + s + e + w) * 0.25;
        col = clamp(col + (col - blur) * 0.28, 0.0, 10.0);
      }

      // Soft Natural Atmospheric Sun Glow & Subtle Optical Lens Reflection (zero arcade flare streaks!)
      if (uSunStrength > 0.01) {
        vec2 toSun = vUv - uSunScreenPos;
        float sunDist = length(toSun * vec2(1.77, 1.0));
        float rays = 0.0;
        vec2 rayStep = (uSunScreenPos - vUv) * 0.065;
        vec2 sampleUv = vUv;
        for (int i = 0; i < 5; i++) {
          sampleUv += rayStep;
          vec3 sc = texture2D(tDiffuse, clamp(sampleUv, 0.002, 0.998)).rgb;
          float bright = smoothstep(0.82, 1.55, dot(sc, vec3(0.3, 0.59, 0.11)));
          rays += bright * (1.0 - float(i) * 0.15);
        }
        rays /= 5.0;
        float halo = exp(-sunDist * 3.1) * 0.16;
        // Soft natural glass reflection ghost opposite sun axis
        vec2 ghostPos = vec2(1.0) - uSunScreenPos;
        float ghostDist = length((vUv - ghostPos) * vec2(1.77, 1.0));
        float ghost = exp(-ghostDist * 9.5) * 0.08;
        col += uSunColor * (halo + rays * 0.14 * exp(-sunDist * 1.25) + ghost) * uSunStrength;
      }

      // Dynamic Eye-Adaptation Auto-Exposure (bright outdoors <-> dark indoors)
      col *= uExposure;

      // Grounded Modern Warfare / Ready or Not Neutral Filmic Desaturation & Clean ACES Tone Mapping
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float sat = mix(0.89, 0.44, clamp(uLowHp * 0.9 + uConcussion * 0.5, 0.0, 1.0));
      col = mix(vec3(luma), col, sat);
      col = mix(col, acesFilm(col * 1.04), 0.54);
      col = clamp((col - 0.46) * 1.09 + 0.47, 0.0, 10.0);

      // Subtle cool-slate shadows vs neutral-warm highlights
      vec3 shadowTint = vec3(0.95, 0.98, 1.03);
      vec3 highTint = vec3(1.03, 1.01, 0.97);
      col *= mix(shadowTint, highTint, smoothstep(0.14, 0.78, luma));

      // Ultra-subtle 1.0% organic 35mm sensor grain weighted in deep shadows
      float grain = (filmHash(vUv * 950.0 + fract(uTime * 17.3)) - 0.5) * 0.018;
      col += grain * (1.0 - smoothstep(0.5, 0.9, luma));

      // Dynamic cinema optical vignette + organic low-HP peripheral blood mist
      float totalVig = uVignette + uAdsAmount * 0.16 + uSuppression * 0.26 + uLowHp * 0.26 + uConcussion * 0.22;
      float vig = smoothstep(0.96, 0.28, dist * (1.0 + totalVig));
      col *= mix(1.0 - totalVig, 1.0, vig);
      if (uLowHp > 0.05) {
        float bloodEdge = smoothstep(0.32, 0.8, dist) * uLowHp;
        col = mix(col, vec3(0.45, 0.025, 0.03), bloodEdge * 0.48);
      }

      gl_FragColor = vec4(max(col, 0.0), 1.0);
    }
  `,
};

/**
 * DEADSHIFT Maximum-Quality Three.js WebGL2 Renderer
 * - 512px Procedural PBR Normal + Roughness + IBL Environment Reflections
 * - Real-time PCFSoftShadowMap (2048px ULTRA / 1024px HIGH)
 * - Full Post-Processing Stack: GTAOPass + UnrealBloomPass + Tactical Grade Shader + SMAAPass + OutputPass
 * - Live AAA Menu 3D Concrete Staging Bay (Operator Hero + Interactive 360° Gunsmith Workbench)
 * - Realistic 1st-person Weapon + Tactical Hands, Blowback/Bolt Animation, 3D Brass Shell Ejection & Bullet Decals
 */
export class DeadshiftRenderer {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly mats: MaterialLibrary;
  public readonly assets = new DeadshiftAssetLoader();

  private container: HTMLElement;
  private quality: GraphicsQuality = 'ultra';
  private baseFov = 78;

  // Post-processing composer
  private composer: EffectComposer | null = null;
  private gtaoPass: GTAOPass | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private gradePass: ShaderPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private chromaticPulse = 0;
  private suppressionPulse = 0;
  private concussionPulse = 0;
  private cameraShake = 0;
  private currentExposure = 1.0;
  private viewerIndoors = false;
  private strafeRoll = 0;
  private currentAdsForShader = 0;
  private currentLowHpForShader = 0;
  private currentSunDir = new THREE.Vector3(0.5, 0.72, 0.45).normalize();
  private currentSunColor = new THREE.Color('#ffecc7');
  private onShellBounceCb: ((pos: Vec3) => void) | null = null;

  // Scene roots (Match World vs Underground Tactical Bunker Armory Lobby)
  private mapGroup = new THREE.Group();
  private dynamicGroup = new THREE.Group();
  private decalsGroup = new THREE.Group();
  private menuStageGroup = new THREE.Group();
  private currentMapDef: MapDefinition | null = null;
  private currentMapBoxes: MapBox[] = [];
  private dustPoints: THREE.Points | null = null;
  private menuDustPoints: THREE.Points | null = null;

  // First-person viewmodel (uniformly scaled around camera origin to prevent wall clipping while preserving exact screen projection!)
  private viewmodelScaleGroup = new THREE.Group();
  private viewmodelRoot = new THREE.Group();
  private currentViewmodel: BuiltWeaponModel | null = null;
  private currentViewmodelKey = '';
  private muzzleFlashMesh: THREE.Mesh;
  private muzzleFlashLight: THREE.PointLight;
  private vmKeyFillLight: THREE.PointLight;
  private vmRimLight: THREE.PointLight;
  private muzzleFlashTimer = 0;
  private viewmodelRecoilKick = 0;
  private mechanicalCycleTimer = 0;
  private inspectTimer = 0;
  private inspectDuration = 2.4;
  private swayX = 0;
  private swayY = 0;
  private swayRotX = 0;
  private swayRotY = 0;
  private jumpSpringY = 0;
  private prevOnGround = true;
  private laserDotMesh: THREE.Mesh;
  private activeSkyMaterials: THREE.ShaderMaterial[] = [];
  private activeWaterMaterials: THREE.ShaderMaterial[] = [];
  private activeMapAnimations: AnimatedMapElement[] = [];
  private menuWaterMaterials: THREE.ShaderMaterial[] = [];
  private menuHoloRings: THREE.Object3D[] = [];
  private menuSquadCompanions: Array<{
    rig: DetailedOperatorRig | null;
    team: TeamId;
    weapon: PrimaryWeaponId;
    active: boolean;
  }> = [
    { rig: null, team: 'defense', weapon: 'vector9', active: true },
    { rig: null, team: 'defense', weapon: 'marksman', active: true },
  ];
  private readonly podiumCoords: [THREE.Vector3, THREE.Vector3, THREE.Vector3] = [
    new THREE.Vector3(0.0, 0.09, 0.15),
    new THREE.Vector3(-1.46, 0.06, -0.46),
    new THREE.Vector3(1.46, 0.06, -0.46),
  ];

  // Dynamic match entities
  private characterRigs = new Map<string, DetailedOperatorRig>();
  private targetRigs = new Map<string, TargetRig>();
  private grenadeMeshes = new Map<string, THREE.Mesh>();
  private smokeMeshes = new Map<string, THREE.Group>();
  private molotovMeshes = new Map<string, THREE.Group>();
  private bombMesh: THREE.Group;
  private bombLedMat: THREE.MeshBasicMaterial;
  private bombBlinkTimer = 0;

  private particles: ParticleEffect[] = [];
  private tracers: TracerEffect[] = [];
  private bulletDecals: THREE.Mesh[] = [];
  private bloodSplatterDecals: THREE.Mesh[] = [];
  private scorchDecals: THREE.Mesh[] = [];

  // AAA Menu Staging Bay actors (Hero Operator + 3D Gunsmith Workbench)
  private menuHeroOperator: DetailedOperatorRig | null = null;
  private menuHeroTeam: TeamId = 'defense';
  private menuHeroLoadout: PlayerLoadout | null = null;
  private menuGunsmithSlot: 1 | 2 | 4 | 5 = 1;
  private menuPropsGroup = new THREE.Group();
  private menuPropsUpgraded = false;
  // Operator faces -Z natively, so PI - 0.30 turns him toward the +Z hero camera in a 3/4 stance!
  private menuHeroYaw = Math.PI - 0.28;
  private menuGunsmithPivot = new THREE.Group();
  private menuGunsmithModel: BuiltWeaponModel | null = null;
  private menuGunsmithKey = '';
  private menuGunsmithYaw = 0.55;
  private menuGunsmithPitch = 0.08;
  private menuGunsmithZoom = 1.0;
  private menuGunsmithSwapPunch = 0;
  private menuCameraMode: MenuCameraMode = 'operator';
  private menuCamPos = new THREE.Vector3(0.15, 1.52, 3.05);
  private menuCamLook = new THREE.Vector3(0.32, 1.18, 0);
  private inMenuStage = true;

  private shellGeo = new THREE.CylinderGeometry(0.0055, 0.0055, 0.022, 6);
  private decalGeo = new THREE.PlaneGeometry(0.12, 0.12);
  private scorchDecalGeo = new THREE.PlaneGeometry(2.8, 2.8);
  private bloodDecalGeo = new THREE.PlaneGeometry(1.0, 1.0);
  private bloodMistGeo = new THREE.SphereGeometry(0.16, 7, 6);
  private muzzleSmokeGeo = new THREE.SphereGeometry(0.055, 6, 6);
  private dustPlumeGeo = new THREE.SphereGeometry(0.14, 6, 5);
  private sparkMetalGeo = new THREE.BoxGeometry(0.02, 0.02, 0.085);
  private sparkDebrisGeo = new THREE.BoxGeometry(0.038, 0.038, 0.038);
  private woodSplinterGeo = new THREE.BoxGeometry(0.018, 0.018, 0.11);
  private glassShardGeo = new THREE.BoxGeometry(0.042, 0.008, 0.052);
  private bloodGeoSmall = new THREE.SphereGeometry(0.036, 5, 5);
  private bloodGeoLarge = new THREE.SphereGeometry(0.058, 6, 5);
  private bloodMatDark = new THREE.MeshBasicMaterial({ color: 0x7a1216 });
  private bloodMatBright = new THREE.MeshBasicMaterial({ color: 0xb81d22 });

  constructor(container: HTMLElement, initialQuality: GraphicsQuality = 'ultra') {
    this.container = container;
    this.quality = initialQuality;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#38bdf8');
    this.scene.fog = new THREE.FogExp2('#9ddafb', 0.0022);

    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.018,
      260
    );
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    // Uniform camera-origin scale 0.36x keeps 100% identical screen size & PBR/Bloom/GTAO lighting while preventing barrel wall-clipping!
    this.viewmodelScaleGroup.scale.setScalar(0.36);
    this.viewmodelScaleGroup.add(this.viewmodelRoot);
    this.camera.add(this.viewmodelScaleGroup);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // PBR Materials + Industrial IBL Environment Map (upgraded asynchronously to Poly Haven CC0 HDRI!)
    this.mats = new MaterialLibrary(this.renderer);
    this.scene.environment = this.mats.buildIndustrialEnvironment(this.renderer);

    this.assets.onAssetLoaded(() => this.handleAssetsUpdated());
    this.assets.startPreload(this.renderer);

    (window as unknown as Record<string, unknown>).__deadshiftPerf = () => ({
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
    });

    // Muzzle flash star + intense momentary orange point light
    this.muzzleFlashLight = new THREE.PointLight(0xffb454, 0, 11);
    this.muzzleFlashLight.position.set(0.14, -0.06, -0.82);
    this.camera.add(this.muzzleFlashLight);

    // Subtle short-range Viewmodel PBR Rim & Key-Fill Rig (adds interior separation without overexposing outdoor daylight steel!)
    this.vmKeyFillLight = new THREE.PointLight(0xfff1dc, 0.55, 1.0, 1.8);
    this.vmKeyFillLight.position.set(0.28, 0.22, -0.06);
    this.camera.add(this.vmKeyFillLight);

    this.vmRimLight = new THREE.PointLight(0x7dd3fc, 0.42, 0.9, 1.8);
    this.vmRimLight.position.set(-0.26, 0.26, -0.18);
    this.camera.add(this.vmRimLight);

    this.muzzleFlashMesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.065, 0),
      new THREE.MeshBasicMaterial({
        color: 0xffe299,
        transparent: true,
        opacity: 0.95,
      })
    );
    this.muzzleFlashMesh.visible = false;
    this.viewmodelRoot.add(this.muzzleFlashMesh);

    // Live world-space red Tactical Laser Dot
    this.laserDotMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.022, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff2233 })
    );
    this.laserDotMesh.visible = false;
    this.dynamicGroup.add(this.laserDotMesh);

    this.scene.add(this.mapGroup);
    this.scene.add(this.decalsGroup);
    this.scene.add(this.dynamicGroup);
    this.scene.add(this.menuStageGroup);

    // Detailed Planted/Dropped C4 Bomb
    this.bombMesh = this.createC4Mesh();
    this.bombLedMat = this.bombMesh.userData.ledMat as THREE.MeshBasicMaterial;
    this.bombMesh.visible = false;
    this.dynamicGroup.add(this.bombMesh);

    this.buildMenuStagingBay();
    this.rebuildPostProcessing();
    this.setMenuStageVisible(true);

    window.addEventListener('resize', () => this.handleResize());
  }

  private createC4Mesh(): THREE.Group {
    const g = new THREE.Group();
    const caseMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, 0.13, 0.24),
      this.mats.anodizedDark
    );
    caseMesh.position.y = 0.065;
    caseMesh.castShadow = true;
    const brick = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.055, 0.16),
      this.mats.shellRed
    );
    brick.position.y = 0.15;
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.012, 0.075),
      new THREE.MeshBasicMaterial({ color: 0x1e293b })
    );
    screen.position.set(-0.04, 0.18, 0);
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), ledMat);
    led.position.set(0.075, 0.19, 0);
    g.add(caseMesh, brick, screen, led);
    g.userData.ledMat = ledMat;
    return g;
  }

  // ===========================================================================
  // GRAPHICS QUALITY & POST-PROCESSING PIPELINE
  // ===========================================================================
  public setQuality(quality: GraphicsQuality): void {
    if (this.quality === quality) return;
    this.quality = quality;
    this.renderer.setPixelRatio(
      quality === 'ultra'
        ? Math.min(window.devicePixelRatio || 1, 2)
        : quality === 'high'
          ? Math.min(window.devicePixelRatio || 1, 1.5)
          : 1
    );
    this.rebuildPostProcessing();
  }

  public setBaseFov(fov: number): void {
    this.baseFov = Math.max(68, Math.min(102, fov));
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
  }

  public addWeaponSway(dx: number, dy: number): void {
    this.swayX = Math.max(-0.028, Math.min(0.028, this.swayX - dx * 0.00016));
    this.swayY = Math.max(-0.024, Math.min(0.024, this.swayY + dy * 0.00014));
    this.swayRotY = Math.max(-0.075, Math.min(0.075, this.swayRotY - dx * 0.00055));
    this.swayRotX = Math.max(-0.055, Math.min(0.055, this.swayRotX - dy * 0.00045));
  }

  public triggerWeaponInspect(): void {
    if (this.inspectTimer <= 0.15) {
      this.inspectTimer = this.inspectDuration;
    }
  }

  public triggerDamageChromatic(): void {
    this.chromaticPulse = Math.max(this.chromaticPulse, 0.92);
    this.cameraShake = Math.max(this.cameraShake, 0.42);
  }

  public triggerSuppression(strength: number): void {
    this.suppressionPulse = Math.max(this.suppressionPulse, Math.min(1.0, strength));
    this.cameraShake = Math.max(this.cameraShake, strength * 0.22);
  }

  public triggerCameraShake(amount: number): void {
    this.cameraShake = Math.max(this.cameraShake, Math.min(1.0, amount));
  }

  private rebuildPostProcessing(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
    }
    this.gtaoPass = null;
    this.bloomPass = null;
    this.gradePass = null;
    this.smaaPass = null;

    if (this.quality === 'medium') {
      return;
    }

    const composer = new EffectComposer(this.renderer);
    composer.setSize(w, h);
    composer.setPixelRatio(this.renderer.getPixelRatio());

    const renderPass = new RenderPass(this.scene, this.camera);
    composer.addPass(renderPass);

    if (this.quality === 'ultra') {
      try {
        const gtao = new GTAOPass(this.scene, this.camera, w, h);
        gtao.output = GTAOPass.OUTPUT.Default;
        gtao.blendIntensity = 0.68;
        gtao.updateGtaoMaterial({
          radius: 0.42,
          distanceExponent: 1.7,
          thickness: 0.78,
          scale: 1.0,
          samples: 16,
        });
        gtao.updatePdMaterial({
          lumaPhi: 10,
          depthPhi: 2,
          normalPhi: 3,
          radius: 4,
          radiusExponent: 1,
          rings: 2,
          samples: 16,
        });
        composer.addPass(gtao);
        this.gtaoPass = gtao;
      } catch {
        // Fallback gracefully if driver lacks GTAO extensions
      }
    }

    const bloom = new UnrealBloomPass(
      new THREE.Vector2(w, h),
      this.quality === 'ultra' ? 0.22 : 0.16,
      0.38,
      1.04
    );
    composer.addPass(bloom);
    this.bloomPass = bloom;

    const grade = new ShaderPass(CinematicFilmShader);
    grade.uniforms.uTexelSize.value.set(1 / Math.max(1, w), 1 / Math.max(1, h));
    composer.addPass(grade);
    this.gradePass = grade;

    if (this.quality === 'ultra') {
      const pr = this.renderer.getPixelRatio();
      const smaa = new SMAAPass(Math.round(w * pr), Math.round(h * pr));
      composer.addPass(smaa);
      this.smaaPass = smaa;
    }

    const output = new OutputPass();
    composer.addPass(output);

    this.composer = composer;
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
      this.bloomPass?.setSize(w, h);
      this.gtaoPass?.setSize(w, h);
      this.gradePass?.uniforms.uTexelSize.value.set(1 / w, 1 / h);
      const pr = this.renderer.getPixelRatio();
      this.smaaPass?.setSize(Math.round(w * pr), Math.round(h * pr));
    }
  }

  private createSkyDomeMesh(theme: MapTheme): THREE.Mesh {
    const uniforms = THREE.UniformsUtils.clone(SkyDomeShader.uniforms);
    uniforms.uZenith.value = new THREE.Color(theme.skyZenith);
    uniforms.uHorizon.value = new THREE.Color(theme.skyHorizon);
    uniforms.uGround.value = new THREE.Color(theme.skyGround);
    uniforms.uSunColor.value = new THREE.Color(theme.sunColor);
    uniforms.uSunDir.value = new THREE.Vector3(
      theme.sunDir.x,
      theme.sunDir.y,
      theme.sunDir.z
    ).normalize();
    uniforms.uCloudColor.value = new THREE.Color(theme.cloudColor);
    uniforms.uCloudCoverage.value = theme.cloudCoverage;

    const mat = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: SkyDomeShader.vertexShader,
      fragmentShader: SkyDomeShader.fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.activeSkyMaterials.push(mat);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(185, 32, 20), mat);
    dome.renderOrder = -10;
    return dome;
  }

  // ===========================================================================
  // DEADSHIFT v9 — UNDERGROUND TACTICAL OPERATIONS BUNKER & WEAPONS ARMORY LOBBY
  // (Modern Warfare / Ready or Not / Escape from Tarkov Aesthetic — ZERO Fortnite Sky-Island!)
  // ===========================================================================
  private buildMenuStagingBay(): void {
    const g = this.menuStageGroup;
    this.menuHoloRings = [];

    const darkSteel = new THREE.MeshStandardMaterial({
      color: 0x1a1f26,
      roughness: 0.42,
      metalness: 0.82,
    });
    const gunmetalTrim = new THREE.MeshStandardMaterial({
      color: 0x2b323b,
      roughness: 0.48,
      metalness: 0.72,
    });
    const bunkerFloorMat = this.mats.createSurfaceMaterial(
      'concrete',
      '#2c3138',
      6,
      6,
      true,
      'wet_asphalt'
    );
    const bunkerWallMat = this.mats.createSurfaceMaterial(
      'concrete',
      '#323840',
      5,
      2,
      false,
      'industrial_formwork'
    );

    // 1. Weathered Slightly-Damp Concrete Operations Bunker Floor & Armored Shell Walls
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 18), bunkerFloorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(-1.5, 0, -0.5);
    floor.receiveShadow = true;
    g.add(floor);

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(24, 7.5, 0.5), bunkerWallMat);
    backWall.position.set(-1.5, 3.75, -4.6);
    backWall.receiveShadow = true;
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.5, 16), bunkerWallMat);
    leftWall.position.set(-9.5, 3.75, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.5, 16), bunkerWallMat);
    rightWall.position.set(6.8, 3.75, 0);
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(24, 0.4, 16), darkSteel);
    ceiling.position.set(-1.5, 6.2, -0.5);
    g.add(backWall, leftWall, rightWall, ceiling);

    // Heavy Riveted Steel I-Beam Bunker Arches & Overhead Cable Trays
    for (const bx of [-7.5, -3.5, 0.0, 3.6]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, 6.2, 0.52), darkSteel);
      col.position.set(bx, 3.1, -4.25);
      col.castShadow = true;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 11.5), darkSteel);
      beam.position.set(bx, 5.85, 0.2);
      g.add(col, beam);
    }

    // Subtle Glowing Tactical Operations Situation Display Screen on Rear Bunker Wall
    const opsCanvas = document.createElement('canvas');
    opsCanvas.width = 512;
    opsCanvas.height = 256;
    const octx = opsCanvas.getContext('2d')!;
    octx.fillStyle = '#0a1017';
    octx.fillRect(0, 0, 512, 256);
    octx.strokeStyle = 'rgba(100, 140, 170, 0.22)';
    octx.lineWidth = 1;
    for (let gx = 0; gx <= 512; gx += 32) {
      octx.beginPath();
      octx.moveTo(gx, 0);
      octx.lineTo(gx, 256);
      octx.stroke();
    }
    for (let gy = 0; gy <= 256; gy += 32) {
      octx.beginPath();
      octx.moveTo(0, gy);
      octx.lineTo(512, gy);
      octx.stroke();
    }
    octx.strokeStyle = 'rgba(217, 150, 56, 0.55)';
    octx.lineWidth = 2;
    octx.strokeRect(18, 18, 476, 220);
    octx.beginPath();
    octx.arc(256, 134, 68, 0, Math.PI * 2);
    octx.stroke();
    octx.beginPath();
    octx.arc(256, 134, 34, 0, Math.PI * 2);
    octx.stroke();
    octx.fillStyle = '#d99638';
    octx.font = '700 18px monospace';
    octx.fillText('JSOC // TACTICAL OPERATIONS CENTER — LIVE SATELLITE', 32, 46);
    octx.fillStyle = '#64748b';
    octx.font = '600 14px monospace';
    octx.fillText('TASK FORCE SHADOW // GHOST DIVISION — READINESS: DEFCON 2', 32, 220);
    const opsTex = new THREE.CanvasTexture(opsCanvas);
    opsTex.colorSpace = THREE.SRGBColorSpace;
    const opsFrame = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.35, 0.14), darkSteel);
    opsFrame.position.set(0, 2.55, -4.3);
    const opsScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 2.15),
      new THREE.MeshBasicMaterial({ map: opsTex })
    );
    opsScreen.position.set(0, 2.55, -4.22);
    g.add(opsFrame, opsScreen);

    // Military Sandbags & Steel Storage Racks flanking the Staging Area
    const menuPropCtx = { mats: this.mats, waterMats: this.menuWaterMaterials, animated: [] };
    g.add(
      buildDetailedMapProp(
        { kind: 'sandbag_wall', pos: { x: -3.2, y: 0, z: -3.1 }, rotY: 0.35 },
        {
          skyZenith: '#0c1015',
          skyHorizon: '#141a21',
          skyGround: '#0c1015',
          sunColor: '#e6dcc8',
          sunDir: { x: 0.4, y: 0.8, z: 0.4 },
          sunIntensity: 1.8,
          hemiSky: '#637487',
          hemiGround: '#1a1e24',
          hemiIntensity: 0.65,
          bounceColor: '#a67b4b',
          bounceIntensity: 0.3,
          fogColor: '#0e1318',
          fogDensity: 0.04,
          cloudColor: '#333b45',
          cloudCoverage: 0,
          vista: 'golden_industrial',
          accentPrimary: '#c28538',
          accentSecondary: '#4d6f8a',
        },
        menuPropCtx
      )
    );
    g.add(
      buildDetailedMapProp(
        { kind: 'server_rack', pos: { x: 3.1, y: 0, z: -3.6 }, rotY: -0.35 },
        {
          skyZenith: '#0c1015',
          skyHorizon: '#141a21',
          skyGround: '#0c1015',
          sunColor: '#e6dcc8',
          sunDir: { x: 0.4, y: 0.8, z: 0.4 },
          sunIntensity: 1.8,
          hemiSky: '#637487',
          hemiGround: '#1a1e24',
          hemiIntensity: 0.65,
          bounceColor: '#a67b4b',
          bounceIntensity: 0.3,
          fogColor: '#0e1318',
          fogDensity: 0.04,
          cloudColor: '#333b45',
          cloudCoverage: 0,
          vista: 'golden_industrial',
          accentPrimary: '#c28538',
          accentSecondary: '#4d6f8a',
        },
        menuPropCtx
      )
    );

    // 2. THREE LOW-PROFILE STEEL GRATED TACTICAL STAGING PADS (subtle industrial strip, ZERO neon hoops!)
    const podiumConfigs = [
      { pos: this.podiumCoords[0], rad: 0.84, h: 0.08, strip: 0xc28538 },
      { pos: this.podiumCoords[1], rad: 0.72, h: 0.06, strip: 0x4d7fa3 },
      { pos: this.podiumCoords[2], rad: 0.72, h: 0.06, strip: 0x4d7fa3 },
    ];
    for (const pc of podiumConfigs) {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(pc.rad, pc.rad * 1.06, pc.h, 8),
        gunmetalTrim
      );
      base.position.set(pc.pos.x, pc.h * 0.5, pc.pos.z);
      base.receiveShadow = true;
      const subtleTrim = new THREE.Mesh(
        new THREE.RingGeometry(pc.rad * 0.9, pc.rad * 0.94, 8),
        new THREE.MeshBasicMaterial({
          color: pc.strip,
          transparent: true,
          opacity: 0.65,
          side: THREE.DoubleSide,
        })
      );
      subtleTrim.rotation.x = -Math.PI / 2;
      subtleTrim.position.set(pc.pos.x, pc.h + 0.004, pc.pos.z);
      g.add(base, subtleTrim);
    }

    // Background tactical supply props (upgraded to photogrammetry crates & ammo boxes when GLTF loads)
    this.menuPropsGroup = new THREE.Group();
    g.add(this.menuPropsGroup);

    // 3. REALISTIC OVERHEAD INDUSTRIAL BUNKER STUDIO LIGHTING + FRONTAL OPERATOR FILL!
    const hemi = new THREE.HemisphereLight(0x88a4be, 0x262c34, 1.15);
    g.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf6ede0, 2.45);
    keyLight.position.set(3.2, 7.2, 5.4);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -7.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -3.5;
    keyLight.shadow.bias = -0.0002;
    keyLight.shadow.normalBias = 0.035;
    g.add(keyLight);

    // Warm Amber Bunker Rim Light (separates tactical operator silhouettes crisply from bunker walls!)
    const amberRim = new THREE.DirectionalLight(0xe09648, 1.55);
    amberRim.position.set(-4.2, 4.2, -5.2);
    g.add(amberRim);

    // Dedicated Soft Frontal Hero Fill on the 3 Staging Pads so uniforms, vests & faces read crisply!
    const heroFrontFill = new THREE.PointLight(0xe4effa, 9.5, 12);
    heroFrontFill.position.set(0.0, 2.3, 3.2);
    g.add(heroFrontFill);

    const coolSideFill = new THREE.PointLight(0x8ab5d9, 8.5, 12);
    coolSideFill.position.set(3.6, 3.0, 2.2);
    g.add(coolSideFill);

    // Overhead Industrial Lamp Fixtures + Subtle Volumetric Dust Cones
    for (const lx of [-5.2, 0.0, 2.4]) {
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.32), darkSteel);
      fixture.position.set(lx, 5.55, 0.0);
      const tube = new THREE.Mesh(
        new THREE.BoxGeometry(0.98, 0.04, 0.16),
        new THREE.MeshBasicMaterial({ color: lx < -2 ? 0xf5ebd8 : 0xdde8f5 })
      );
      tube.position.set(lx, 5.48, 0.0);
      const cone = this.createVolumetricCone(2.1, 5.4, lx < -2 ? 0xe8d5b5 : 0x9ab8d4, 0.015);
      cone.position.set(lx, 2.75, 0.0);
      g.add(fixture, tube, cone);
    }

    // 4. DEDICATED STEEL ARMORY GUNSMITH WORKBENCH (at X = -5.2) + Machined Tactical Weapon Cradle Stand!
    const tableTop = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.12, 1.35), gunmetalTrim);
    tableTop.position.set(-5.2, 0.86, -0.4);
    tableTop.receiveShadow = true;
    tableTop.castShadow = true;
    const matPad = new THREE.Mesh(
      new THREE.BoxGeometry(1.9, 0.02, 0.92),
      new THREE.MeshStandardMaterial({ color: 0x161a1f, roughness: 0.92, metalness: 0.05 })
    );
    matPad.position.set(-5.2, 0.93, -0.4);
    for (const [lx, lz] of [
      [-6.3, -0.95],
      [-4.1, -0.95],
      [-6.3, 0.15],
      [-4.1, 0.15],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.86, 0.09), darkSteel);
      leg.position.set(lx, 0.43, lz);
      g.add(leg);
    }
    const mattePegMat = new THREE.MeshStandardMaterial({
      color: 0x161a20,
      roughness: 0.95,
      metalness: 0.06,
    });
    const pegWall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 0.1), mattePegMat);
    pegWall.position.set(-5.2, 2.05, -1.45);
    g.add(tableTop, matPad, pegWall);

    // Physical Machined-Steel Twin-Post V-Cradle Gun Stand resting firmly on the workbench mat (cradles weapon directly!)
    const standBase = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.026, 0.22),
      gunmetalTrim
    );
    standBase.position.set(-5.2, 0.953, -0.4);
    standBase.receiveShadow = true;
    standBase.castShadow = true;
    g.add(standBase);
    for (const sx of [-5.42, -4.98]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.014, 0.018, 0.22, 12),
        darkSteel
      );
      post.position.set(sx, 1.075, -0.4);
      post.castShadow = true;
      const yokeBase = new THREE.Mesh(
        new THREE.BoxGeometry(0.042, 0.018, 0.068),
        this.mats.rubberMatte
      );
      yokeBase.position.set(sx, 1.185, -0.4);
      const yokeL = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, 0.042, 0.014),
        this.mats.rubberMatte
      );
      yokeL.position.set(sx, 1.208, -0.428);
      yokeL.rotation.x = 0.22;
      const yokeR = new THREE.Mesh(
        new THREE.BoxGeometry(0.036, 0.042, 0.014),
        this.mats.rubberMatte
      );
      yokeR.position.set(sx, 1.208, -0.372);
      yokeR.rotation.x = -0.22;
      g.add(post, yokeBase, yokeL, yokeR);
    }

    this.menuGunsmithPivot.position.set(-5.2, 1.24, -0.4);
    g.add(this.menuGunsmithPivot);

    // Balanced dual studio key/rim lights for dark gunmetal clarity (zero white blowout or pegwall hotspot!)
    const gsSpot = new THREE.PointLight(0xfff1dc, 8.2, 8);
    gsSpot.position.set(-4.4, 2.4, 1.35);
    const gsRim = new THREE.PointLight(0x94bddf, 4.2, 5.2);
    gsRim.position.set(-5.85, 1.95, 0.25);
    g.add(gsSpot, gsRim);

    this.menuDustPoints = this.createDustParticles(180, {
      minX: -7.5,
      maxX: 4.5,
      minY: 0.2,
      maxY: 4.8,
      minZ: -3.8,
      maxZ: 3.2,
    });
    g.add(this.menuDustPoints);
  }

  public setMenuStageVisible(visible: boolean): void {
    this.inMenuStage = visible;
    this.menuStageGroup.visible = visible;
    this.mapGroup.visible = !visible;
    this.decalsGroup.visible = !visible;
    this.dynamicGroup.visible = !visible;
    this.vmKeyFillLight.visible = !visible;
    this.vmRimLight.visible = !visible;
    if (visible) {
      this.viewmodelRoot.visible = false;
      this.scene.background = new THREE.Color('#0c1015');
      this.scene.fog = new THREE.FogExp2('#0e1318', 0.044);
      this.camera.fov = 46;
      this.camera.updateProjectionMatrix();
    } else {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
  }

  public setMenuCameraMode(mode: MenuCameraMode): void {
    this.menuCameraMode = mode;
  }

  public setMenuHeroTeam(team: TeamId): void {
    if (this.menuHeroTeam === team && this.menuHeroOperator) return;
    this.menuHeroTeam = team;
    if (this.menuHeroOperator) {
      this.menuStageGroup.remove(this.menuHeroOperator.root);
      this.disposeObject3D(this.menuHeroOperator.root);
      this.menuHeroOperator = null;
    }
  }

  private handleAssetsUpdated(): void {
    // 1. Upgrade scene IBL to real photoscanned Poly Haven Abandoned Factory HDRI
    if (this.assets.envTexture && this.scene.environment !== this.assets.envTexture) {
      this.scene.environment = this.assets.envTexture;
    }

    // 2. Upgrade Menu Staging Bay wooden crates to real Poly Haven CC0 photogrammetry crates & ammo boxes
    if (!this.menuPropsUpgraded && (this.assets.woodenCrate || this.assets.ammoBox)) {
      this.menuPropsUpgraded = true;
      while (this.menuPropsGroup.children.length > 0) {
        const ch = this.menuPropsGroup.children[0];
        this.menuPropsGroup.remove(ch);
        this.disposeObject3D(ch);
      }
      if (this.assets.woodenCrate) {
        const c1 = this.assets.woodenCrate.clone();
        c1.scale.setScalar(1.42);
        c1.position.set(1.98, 0, -1.72);
        c1.rotation.y = -0.38;
        this.menuPropsGroup.add(c1);
      }
      if (this.assets.ammoBox) {
        const a1 = this.assets.ammoBox.clone();
        a1.scale.setScalar(1.85);
        // Placed cleanly beside rear crates, completely clear of right companion operator's boots/pedestal!
        a1.position.set(2.62, 0, -1.65);
        a1.rotation.y = 0.42;
        const a2 = this.assets.ammoBox.clone();
        a2.scale.setScalar(1.75);
        a2.position.set(-4.05, 0.93, -0.58);
        a2.rotation.y = -0.22;
        this.menuPropsGroup.add(a1, a2);
      }
    }

    // 3. Hot-swap Menu Hero + Squad Companions & match rigs once Soldier.glb finishes streaming
    if (this.assets.soldier) {
      if (this.menuHeroOperator && !this.menuHeroOperator.isSkinnedGlb) {
        this.menuStageGroup.remove(this.menuHeroOperator.root);
        this.disposeObject3D(this.menuHeroOperator.root);
        this.menuHeroOperator = null;
      }
      for (const comp of this.menuSquadCompanions) {
        if (comp.rig && !comp.rig.isSkinnedGlb) {
          this.menuStageGroup.remove(comp.rig.root);
          this.disposeObject3D(comp.rig.root);
          comp.rig = null;
        }
      }
      for (const [id, rig] of Array.from(this.characterRigs.entries())) {
        if (!rig.isSkinnedGlb) {
          this.dynamicGroup.remove(rig.root);
          this.disposeObject3D(rig.root);
          this.characterRigs.delete(id);
        }
      }
    }

    // 4. Refresh Menu Showcase & Viewmodel when GLB weapon meshes arrive
    this.currentViewmodelKey = '';
    this.menuGunsmithKey = '';
    if (this.menuHeroOperator) {
      this.menuHeroOperator.weaponKey = '';
    }
    for (const comp of this.menuSquadCompanions) {
      if (comp.rig) comp.rig.weaponKey = '';
    }
    for (const rig of this.characterRigs.values()) {
      rig.weaponKey = '';
    }
    if (this.menuHeroLoadout) {
      this.syncMenuShowcase(this.menuHeroLoadout, this.menuGunsmithSlot);
    }
  }

  public syncMenuShowcase(
    loadout: PlayerLoadout,
    gunsmithSlot: 1 | 2 | 4 | 5
  ): void {
    this.menuHeroLoadout = loadout;
    this.menuGunsmithSlot = gunsmithSlot;

    // 1. Center Podium Hero Operator standing on Fortnite Sky-Island Podium 0!
    if (!this.menuHeroOperator) {
      this.menuHeroOperator = createDetailedOperator(
        this.menuHeroTeam,
        this.mats,
        this.assets
      );
      this.menuHeroOperator.root.position.copy(this.podiumCoords[0]);
      applyMenuHeroStance(this.menuHeroOperator);
      this.menuStageGroup.add(this.menuHeroOperator.root);
    }
    syncOperatorWeapon(this.menuHeroOperator, 1, loadout, this.mats, false, this.assets, true);
    this.refreshSquadCompanionMeshes();

    // 2. 3D Gunsmith Workbench Weapon Model
    const ver = this.assets.version;
    const key =
      gunsmithSlot === 1
        ? `1:${loadout.primary}:${JSON.stringify(loadout.primaryAttachments)}:${ver}`
        : gunsmithSlot === 2
          ? `2:${loadout.secondary}:${JSON.stringify(loadout.secondaryAttachments)}:${ver}`
          : `${gunsmithSlot}:${loadout.grenades[gunsmithSlot === 4 ? 0 : 1]}:${ver}`;

    if (key !== this.menuGunsmithKey) {
      this.menuGunsmithKey = key;
      this.menuGunsmithSwapPunch = 1.0;
      while (this.menuGunsmithPivot.children.length > 0) {
        const ch = this.menuGunsmithPivot.children[0];
        this.menuGunsmithPivot.remove(ch);
        this.disposeObject3D(ch);
      }
      this.menuGunsmithModel = buildDetailedWeapon({
        slot: gunsmithSlot,
        loadout,
        mats: this.mats,
        includeHands: false,
        includeLaserBeam: true,
        team: this.menuHeroTeam,
        assets: this.assets,
      });
      // Rotate broadside toward camera (X-axis = weapon length), then auto-center & auto-fit via exact Box3 bounds!
      const wmRoot = this.menuGunsmithModel.root;
      wmRoot.rotation.y = Math.PI / 2;
      // Exclude long laser beam ray from bounding-box calculation so weapon stays perfectly centered!
      const prevLaserVis = this.menuGunsmithModel.laserBeam?.visible ?? false;
      if (this.menuGunsmithModel.laserBeam) {
        this.menuGunsmithModel.laserBeam.visible = false;
      }
      wmRoot.updateMatrixWorld(true);
      const rawBox = new THREE.Box3().setFromObject(wmRoot);
      if (this.menuGunsmithModel.laserBeam) {
        this.menuGunsmithModel.laserBeam.visible = prevLaserVis;
      }
      const rawSize = rawBox.getSize(new THREE.Vector3());
      const rawCenter = rawBox.getCenter(new THREE.Vector3());

      // Guaranteed safe-frame fit between left & right Armory UI panels even on 1280px displays!
      let scale = 1.0;
      if (gunsmithSlot === 1) {
        const fitW = 0.88 / Math.max(rawSize.x, 0.25);
        const fitH = 0.4 / Math.max(rawSize.y, 0.14);
        scale = Math.max(0.68, Math.min(1.22, Math.min(fitW, fitH)));
      } else if (gunsmithSlot === 2) {
        const fitW = 0.48 / Math.max(rawSize.x, 0.18);
        const fitH = 0.3 / Math.max(rawSize.y, 0.12);
        scale = Math.max(1.12, Math.min(1.52, Math.min(fitW, fitH)));
      } else {
        const fitH = 0.34 / Math.max(rawSize.y, 0.1);
        scale = Math.max(1.4, Math.min(2.4, fitH));
      }

      wmRoot.scale.setScalar(scale);
      // Center horizontally & seat weapon snugly right into the padded rubber V-yokes (pivot Y=1.24, yokes seat Y=1.195)!
      const seatedY =
        gunsmithSlot === 1
          ? -rawCenter.y * scale - 0.015
          : -rawBox.min.y * scale - 0.05;
      wmRoot.position.set(
        -rawCenter.x * scale,
        seatedY,
        -rawCenter.z * scale
      );
      this.menuGunsmithPivot.add(wmRoot);
    }
  }

  public orbitMenuShowcase(dx: number, dy: number): void {
    if (this.menuCameraMode === 'gunsmith') {
      this.menuGunsmithYaw += dx * 0.008;
      this.menuGunsmithPitch = Math.max(
        -0.75,
        Math.min(0.75, this.menuGunsmithPitch + dy * 0.006)
      );
    } else {
      this.menuHeroYaw += dx * 0.008;
    }
  }

  public zoomMenuGunsmith(deltaY: number): void {
    if (this.menuCameraMode !== 'gunsmith') return;
    this.menuGunsmithZoom = Math.max(
      0.65,
      Math.min(1.55, this.menuGunsmithZoom + deltaY * 0.001)
    );
  }

  /** Syncs the Left & Right Fortnite 3D Squad Podium slots (online teammates or squad bots!) */
  public setMenuSquadCompanions(
    slots: [
      { active: boolean; team: TeamId; weapon: PrimaryWeaponId },
      { active: boolean; team: TeamId; weapon: PrimaryWeaponId },
    ]
  ): void {
    for (let i = 0; i < 2; i++) {
      const target = slots[i];
      const cur = this.menuSquadCompanions[i];
      if (cur.rig && cur.team !== target.team) {
        this.menuStageGroup.remove(cur.rig.root);
        this.disposeObject3D(cur.rig.root);
        cur.rig = null;
      }
      cur.active = target.active;
      cur.team = target.team;
      cur.weapon = target.weapon;
    }
    this.refreshSquadCompanionMeshes();
  }

  private refreshSquadCompanionMeshes(): void {
    for (let i = 0; i < 2; i++) {
      const comp = this.menuSquadCompanions[i];
      if (!comp.active) {
        if (comp.rig) comp.rig.root.visible = false;
        continue;
      }
      if (!comp.rig) {
        comp.rig = createDetailedOperator(comp.team, this.mats, this.assets);
        comp.rig.root.position.copy(this.podiumCoords[i + 1]);
        applyMenuHeroStance(comp.rig);
        this.menuStageGroup.add(comp.rig.root);
      }
      comp.rig.root.visible = true;
      comp.rig.root.rotation.y = i === 0 ? Math.PI + 0.34 : Math.PI - 0.36;
      const companionLoadout: PlayerLoadout = {
        ...DEFAULT_LOADOUT,
        primary: comp.weapon,
      };
      syncOperatorWeapon(comp.rig, 1, companionLoadout, this.mats, false, this.assets, true);
    }
  }

  /** Returns 2D projected screen coordinates cleanly above each operator's FAST helmet & NVGs! */
  public getSquadPodiumScreenPositions(): Array<{ x: number; y: number; visible: boolean }> {
    return this.podiumCoords.map((p, idx) =>
      this.projectToScreen({
        x: p.x,
        y: p.y + (idx === 0 ? 2.24 : 2.18),
        z: p.z,
      })
    );
  }

  public renderMenuFrame(dt: number): void {
    const t = performance.now() * 0.001;

    for (let i = 0; i < this.menuHoloRings.length; i++) {
      this.menuHoloRings[i].rotation.z = t * (i === 0 ? 0.75 : -0.55);
    }

    // Live skeletal Idle breathing animation on Center Hero + Both Squad Companions!
    if (this.menuHeroOperator) {
      this.menuHeroOperator.root.rotation.y =
        this.menuHeroYaw + Math.sin(t * 0.45) * 0.03;
      updateOperatorPose(this.menuHeroOperator, {
        dt,
        speed: 0,
        isSprinting: false,
        onGround: true,
        crouchAmount: 0,
        leanAmount: 0,
        pitch: 0,
        menuShowcase: true,
      });
    }
    for (let i = 0; i < this.menuSquadCompanions.length; i++) {
      const comp = this.menuSquadCompanions[i];
      if (comp.active && comp.rig) {
        updateOperatorPose(comp.rig, {
          dt,
          speed: 0,
          isSprinting: false,
          onGround: true,
          crouchAmount: 0,
          leanAmount: 0,
          pitch: 0,
          menuShowcase: true,
        });
      }
    }

    // Smooth interactive rotation + attachment swap spring grounded firmly on the Armory stand
    this.menuGunsmithSwapPunch = Math.max(0, this.menuGunsmithSwapPunch - dt * 4.5);
    const punchScale = 1 + Math.sin(this.menuGunsmithSwapPunch * Math.PI) * 0.05;
    this.menuGunsmithPivot.scale.setScalar(punchScale);
    this.menuGunsmithPivot.rotation.y = this.menuGunsmithYaw + Math.sin(t * 0.32) * 0.024;
    this.menuGunsmithPivot.rotation.x = this.menuGunsmithPitch;
    this.menuGunsmithPivot.position.y = 1.24;

    // Smooth camera transitions between Fortnite 3-Podium Squad Stage / 3D Locker / Career
    let targetPos: THREE.Vector3;
    let targetLook: THREE.Vector3;
    if (this.menuCameraMode === 'gunsmith') {
      const zDist = 2.42 * this.menuGunsmithZoom;
      targetPos = new THREE.Vector3(-5.15, 1.46, -0.4 + zDist);
      targetLook = new THREE.Vector3(-5.15, 1.24, -0.4);
    } else if (this.menuCameraMode === 'career') {
      targetPos = new THREE.Vector3(1.55, 1.62, 2.55);
      targetLook = new THREE.Vector3(0.1, 1.25, 0.0);
    } else {
      // Centered Fortnite 3-Podium Squad Lobby Framing!
      targetPos = new THREE.Vector3(
        Math.sin(t * 0.28) * 0.07,
        1.44 + Math.cos(t * 0.36) * 0.025,
        3.95
      );
      targetLook = new THREE.Vector3(0.0, 1.08, -0.1);
    }

    const alpha = Math.min(1, dt * 6.5);
    this.menuCamPos.lerp(targetPos, alpha);
    this.menuCamLook.lerp(targetLook, alpha);
    this.camera.position.copy(this.menuCamPos);
    this.camera.lookAt(this.menuCamLook);

    this.animateDust(this.menuDustPoints, dt);
    this.executeRender(dt);
  }

  public setOnShellBounce(cb: (pos: Vec3) => void): void {
    this.onShellBounceCb = cb;
  }

  public triggerConcussion(strength: number): void {
    this.concussionPulse = Math.max(this.concussionPulse, Math.min(1, strength));
    this.cameraShake = Math.max(this.cameraShake, strength * 0.72);
  }

  public isViewerIndoors(): boolean {
    return this.viewerIndoors;
  }

  // ===========================================================================
  // MATCH MAP LOADING (PHOTOREALISTIC ARCHITECTURE, LOCAL LIGHTS & 360° VISTAS)
  // ===========================================================================
  public loadMap(map: MapDefinition): void {
    this.activeSkyMaterials = [];
    this.activeWaterMaterials = [];
    this.activeMapAnimations = [];

    while (this.mapGroup.children.length > 0) {
      const ch = this.mapGroup.children[0];
      this.mapGroup.remove(ch);
      this.disposeObject3D(ch);
    }
    this.dustPoints = null;
    this.clearDynamicEntities();
    this.currentMapDef = map;
    this.currentMapBoxes = [...map.boxes, ...expandStairsToBoxes(map.stairs)];

    const theme: MapTheme = map.theme ?? {
      skyZenith: '#0b6bcb',
      skyHorizon: '#7dd3fc',
      skyGround: '#bae6fd',
      sunColor: '#fff5dc',
      sunDir: { x: 0.5, y: 0.78, z: 0.38 },
      sunIntensity: 3.0,
      hemiSky: '#93c5fd',
      hemiGround: '#526072',
      hemiIntensity: 1.48,
      bounceColor: '#fde68a',
      bounceIntensity: 0.75,
      fogColor: '#9ddafb',
      fogDensity: 0.0022,
      cloudColor: '#ffffff',
      cloudCoverage: 0.45,
      vista: 'coast',
      accentPrimary: '#f59e0b',
      accentSecondary: '#38bdf8',
    };

    this.scene.background = new THREE.Color(theme.skyHorizon);
    this.scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);

    const propCtx = {
      mats: this.mats,
      waterMats: this.activeWaterMaterials,
      animated: this.activeMapAnimations,
    };

    // 1. Procedural Sky Dome with Animated Volumetric Clouds + Multi-Layer 360° Horizon Diorama!
    this.mapGroup.add(this.createSkyDomeMesh(theme));
    this.mapGroup.add(buildEpicHorizonVista(theme.vista, theme, propCtx));

    // 2. High-Contrast Valorant Lighting Rig: Strong Warm Key Sun vs. Deep Rich Shadow Fill!
    const hemi = new THREE.HemisphereLight(
      new THREE.Color(theme.hemiSky),
      new THREE.Color(theme.shadowColor ?? theme.hemiGround),
      theme.hemiIntensity * 0.56
    );
    this.mapGroup.add(hemi);

    const shadowRes = this.quality === 'ultra' ? 4096 : 2048;
    const sunNorm = new THREE.Vector3(
      theme.sunDir.x,
      theme.sunDir.y,
      theme.sunDir.z
    ).normalize();
    this.currentSunDir.copy(sunNorm);
    this.currentSunColor.set(theme.sunColor);
    const sunDirLight = new THREE.DirectionalLight(
      new THREE.Color(theme.sunColor),
      theme.sunIntensity * 0.92
    );
    sunDirLight.position.copy(sunNorm).multiplyScalar(58);
    sunDirLight.castShadow = true;
    sunDirLight.shadow.mapSize.set(shadowRes, shadowRes);
    sunDirLight.shadow.camera.near = 6;
    sunDirLight.shadow.camera.far = 135;
    const d = 36;
    sunDirLight.shadow.camera.left = -d;
    sunDirLight.shadow.camera.right = d;
    sunDirLight.shadow.camera.top = d;
    sunDirLight.shadow.camera.bottom = -d;
    sunDirLight.shadow.bias = -0.00022;
    sunDirLight.shadow.normalBias = 0.032;
    this.mapGroup.add(sunDirLight);

    // Subtle complementary indirect GI bounce light so shadow sides stay deep, colorful & readable!
    const bounceLight = new THREE.DirectionalLight(
      new THREE.Color(theme.bounceColor),
      theme.bounceIntensity * 0.34
    );
    bounceLight.position.set(-sunNorm.x * 40, 22, -sunNorm.z * 40);
    this.mapGroup.add(bounceLight);

    // 3. Full Valorant Deep Architecture Engine (GPU-Batched Walls, Roofs, Windows, Doors, Stairs, Site Art!)
    this.mapGroup.add(
      buildArchitecturalMap(map, theme, this.mats, this.assets, this.quality)
    );

    // 3b. Procedural Valorant Floor & Wall Storytelling Decals (Wayfinding Arrows, Crosswalks, Manholes, Mosaics, Plaster Peels!)
    this.mapGroup.add(buildMapDecals(map, theme));

    // 4. Local Practical Map Lights (Streetlamps, Flickering Fluorescent Tubes, Emergency Beacons + Subtle Dust Cones!)
    for (let li = 0; li < map.lights.length; li++) {
      const l = map.lights[li];
      const baseInt = l.intensity * 0.85;
      const pt = new THREE.PointLight(
        new THREE.Color(l.color),
        baseInt,
        l.distance,
        1.5
      );
      pt.position.set(l.pos.x, l.pos.y, l.pos.z);
      this.mapGroup.add(pt);

      if (l.flicker || l.kind === 'emergency') {
        const phase = li * 2.17;
        propCtx.animated.push({
          update: (t) => {
            if (l.kind === 'emergency') {
              pt.intensity = baseInt * (0.45 + 0.55 * Math.pow(Math.max(0, Math.sin(t * 4.4 + phase)), 2));
            } else {
              // Authentic failing fluorescent tube micro-flicker!
              const n = Math.sin(t * 27.0 + phase) * Math.sin(t * 63.0 + phase * 1.7);
              pt.intensity = n > 0.78 ? baseInt * 0.28 : baseInt * (0.94 + Math.sin(t * 9.0) * 0.06);
            }
          },
        });
      }

      if (this.quality !== 'medium' && (l.kind === 'floodlight' || l.kind === 'fluorescent')) {
        const coneH = Math.min(5.2, Math.max(2.2, l.pos.y - 0.1));
        const cone = this.createVolumetricCone(1.65, coneH, new THREE.Color(l.color).getHex(), 0.026);
        cone.position.set(l.pos.x, l.pos.y - coneH * 0.5, l.pos.z);
        this.mapGroup.add(cone);
      }
    }

    // 5. All 44 Detailed Biome Props Batched via StaticBatchBuilder (~25 GPU Draw Calls!)
    if (map.props && map.props.length > 0) {
      this.mapGroup.add(buildAllMapPropsBatched(map.props, theme, propCtx));
    }

    // 5b. Living Biome Atmospheric Particles (Falling Sakura Petals, Swirling Snowflakes, Sunlit Pollen & Sand Glitter!)
    const atmoPts = this.createBiomeAtmosphereParticles(theme, map.bounds, propCtx.animated);
    if (atmoPts) {
      this.mapGroup.add(atmoPts);
    }

    // 6. Shooting Range Wallbang Station Signage
    if (map.id === 'shooting_range') {
      const labels: Array<{ x: number; text: string; color: string }> = [
        { x: -11.7, text: 'BETON 0%', color: '#94a3b8' },
        { x: -8.9, text: 'HOLZ 62%', color: '#fbbf24' },
        { x: -6.1, text: 'BLECH 50%', color: '#38bdf8' },
        { x: -3.3, text: 'TROCKENBAU 72%', color: '#4ade80' },
      ];
      for (const lb of labels) {
        const tex = this.makeSignTexture(lb.text, lb.color);
        const sign = new THREE.Mesh(
          new THREE.PlaneGeometry(2.1, 0.45),
          new THREE.MeshBasicMaterial({ map: tex, transparent: true })
        );
        sign.position.set(lb.x, 2.65, -13.65);
        this.mapGroup.add(sign);
      }
    }
  }

  private createVolumetricCone(
    radius: number,
    height: number,
    colorHex: number,
    opacity: number
  ): THREE.Mesh {
    const geo = new THREE.ConeGeometry(radius, height, 18, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    return new THREE.Mesh(geo, mat);
  }

  /** Creates biome-specific animated atmospheric particle systems (Sakura Petals, Snowflakes, Desert Glitter, Sunlit Motes) */
  private createBiomeAtmosphereParticles(
    theme: MapTheme,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    animated: AnimatedMapElement[]
  ): THREE.Points | null {
    const arch = theme.archStyle ?? 'industrial_ruhr';
    const isSnow = arch === 'arctic_tech';
    const isSakura = arch === 'cyber_tokyo';
    const isDesert = arch === 'desert_citadel';
    const isIndustrial = arch === 'industrial_ruhr';

    const count =
      this.quality === 'medium'
        ? 90
        : isSnow
          ? 340
          : isSakura
            ? 240
            : isDesert
              ? 200
              : 170;

    const minX = bounds.minX;
    const maxX = bounds.maxX;
    const minZ = bounds.minZ;
    const maxZ = bounds.maxZ;
    const maxY = 12.5;

    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = minX + Math.random() * (maxX - minX);
      positions[i * 3 + 1] = 0.4 + Math.random() * maxY;
      positions[i * 3 + 2] = minZ + Math.random() * (maxZ - minZ);
      phases[i] = Math.random() * Math.PI * 2;
    }

    // Soft circular/petal sprite texture so particles look lush instead of harsh square pixels!
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const ctx = c.getContext('2d')!;
    if (isSakura) {
      ctx.fillStyle = '#fbcfe8';
      ctx.beginPath();
      ctx.ellipse(16, 16, 13, 7, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f472b6';
      ctx.beginPath();
      ctx.ellipse(16, 16, 8, 4, 0.45, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const grad = ctx.createRadialGradient(16, 16, 1, 16, 16, 15);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.55, 'rgba(255,255,255,0.75)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 32, 32);
    }
    const spriteTex = new THREE.CanvasTexture(c);
    spriteTex.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: spriteTex,
      color: isSakura
        ? 0xffffff
        : isSnow
          ? 0xf0f9ff
          : isDesert
            ? 0xfcd34d
            : isIndustrial
              ? 0xfed7aa
              : 0xfef08a,
      size: isSakura ? 0.24 : isSnow ? 0.16 : 0.12,
      transparent: true,
      opacity: isSakura ? 0.88 : isSnow ? 0.78 : 0.48,
      depthWrite: false,
    });

    const pts = new THREE.Points(geo, mat);
    const fallSpeed = isSnow ? 1.45 : isSakura ? 0.68 : isIndustrial ? -0.18 : 0.14;
    const windX = isSnow ? 1.35 : isSakura ? 0.75 : isDesert ? 1.65 : 0.28;
    const windZ = isSnow ? 0.55 : isSakura ? 0.42 : isDesert ? 0.45 : 0.16;

    animated.push({
      update: (t, dt) => {
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < count; i++) {
          let x = pos.getX(i) + (windX + Math.sin(t * 1.1 + phases[i]) * 0.45) * dt;
          let y = pos.getY(i) - fallSpeed * dt + Math.cos(t * 0.9 + phases[i]) * 0.08 * dt;
          let z = pos.getZ(i) + (windZ + Math.cos(t * 0.85 + phases[i]) * 0.35) * dt;

          if (y < 0.2) y = maxY;
          else if (y > maxY + 0.5) y = 0.4;
          if (x > maxX) x = minX;
          else if (x < minX) x = maxX;
          if (z > maxZ) z = minZ;
          else if (z < minZ) z = maxZ;

          pos.setXYZ(i, x, y, z);
        }
        pos.needsUpdate = true;
      },
    });

    return pts;
  }

  private createDustParticles(
    count: number,
    box: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }
  ): THREE.Points {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = box.minX + Math.random() * (box.maxX - box.minX);
      positions[i * 3 + 1] = box.minY + Math.random() * (box.maxY - box.minY);
      positions[i * 3 + 2] = box.minZ + Math.random() * (box.maxZ - box.minZ);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xcbe0f5,
      size: 0.042,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    return new THREE.Points(geo, mat);
  }

  private animateDust(pts: THREE.Points | null, dt: number): void {
    if (!pts) return;
    pts.rotation.y += dt * 0.008;
    const posAttr = pts.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      let y = posAttr.getY(i) - dt * 0.035;
      if (y < 0.2) y = 4.6;
      posAttr.setY(i, y);
    }
    posAttr.needsUpdate = true;
  }

  private makeFloorDecalTexture(text: string, borderColor: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 10;
    ctx.setLineDash([22, 12]);
    ctx.strokeRect(12, 12, 232, 232);
    ctx.setLineDash([]);
    ctx.fillStyle = borderColor;
    ctx.font = 'bold 92px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeSignTexture(text: string, color: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = 'rgba(10,14,19,0.9)';
    ctx.fillRect(0, 0, 256, 64);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.strokeRect(3, 3, 250, 58);
    ctx.fillStyle = color;
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 33);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private disposeObject3D(obj: THREE.Object3D): void {
    const protectedGeos = new Set<THREE.BufferGeometry>([
      this.shellGeo,
      this.decalGeo,
      this.sparkMetalGeo,
      this.sparkDebrisGeo,
      this.bloodGeoSmall,
      this.bloodGeoLarge,
      this.muzzleFlashMesh.geometry,
      this.laserDotMesh.geometry,
    ]);
    const protectedMats = new Set<THREE.Material>([
      this.bloodMatDark,
      this.bloodMatBright,
      this.muzzleFlashMesh.material as THREE.Material,
      this.laserDotMesh.material as THREE.Material,
      this.bombLedMat,
    ]);

    obj.traverse((child) => {
      if (
        child instanceof THREE.Mesh ||
        child instanceof THREE.Line ||
        child instanceof THREE.Points
      ) {
        if (
          child.geometry &&
          !protectedGeos.has(child.geometry) &&
          !this.assets.isCachedGeometry(child.geometry)
        ) {
          child.geometry.dispose();
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) {
          if (
            !m ||
            protectedMats.has(m) ||
            this.mats.isSharedMaterial(m) ||
            this.assets.isCachedMaterial(m)
          ) {
            continue;
          }
          if ('map' in m && m.map instanceof THREE.CanvasTexture) {
            m.map.dispose();
          }
          m.dispose();
        }
      }
    });
  }

  private clearDynamicEntities(): void {
    for (const r of this.characterRigs.values()) {
      this.dynamicGroup.remove(r.root);
      this.disposeObject3D(r.root);
    }
    this.characterRigs.clear();
    for (const t of this.targetRigs.values()) {
      this.dynamicGroup.remove(t.root);
      this.disposeObject3D(t.root);
    }
    this.targetRigs.clear();
    for (const g of this.grenadeMeshes.values()) {
      this.dynamicGroup.remove(g);
      this.disposeObject3D(g);
    }
    this.grenadeMeshes.clear();
    for (const s of this.smokeMeshes.values()) {
      this.dynamicGroup.remove(s);
      this.disposeObject3D(s);
    }
    this.smokeMeshes.clear();
    for (const m of this.molotovMeshes.values()) {
      this.dynamicGroup.remove(m);
      this.disposeObject3D(m);
    }
    this.molotovMeshes.clear();
    for (const p of this.particles) {
      this.dynamicGroup.remove(p.mesh);
      this.disposeObject3D(p.mesh);
    }
    this.particles = [];
    for (const tr of this.tracers) {
      this.dynamicGroup.remove(tr.line);
      this.disposeObject3D(tr.line);
    }
    this.tracers = [];
    for (const d of this.bulletDecals) {
      this.decalsGroup.remove(d);
    }
    this.bulletDecals = [];
    for (const bd of this.bloodSplatterDecals) {
      this.decalsGroup.remove(bd);
    }
    this.bloodSplatterDecals = [];
    for (const sc of this.scorchDecals) {
      this.decalsGroup.remove(sc);
    }
    this.scorchDecals = [];
  }

  // ===========================================================================
  // FIRST-PERSON VIEWMODEL & COMBAT VFX
  // ===========================================================================
  private rebuildViewmodel(
    slot: number,
    loadout: PlayerLoadout,
    team: TeamId
  ): void {
    const ver = this.assets.version;
    const key =
      slot === 1
        ? `1:${team}:${loadout.primary}:${JSON.stringify(loadout.primaryAttachments)}:${ver}`
        : slot === 2
          ? `2:${team}:${loadout.secondary}:${JSON.stringify(loadout.secondaryAttachments)}:${ver}`
          : slot === 3
            ? `3:${team}:knife:${ver}`
            : `${slot}:${team}:${loadout.grenades[slot === 4 ? 0 : 1]}:${ver}`;

    if (key === this.currentViewmodelKey) return;
    this.currentViewmodelKey = key;

    while (this.viewmodelRoot.children.length > 0) {
      const ch = this.viewmodelRoot.children[0];
      this.viewmodelRoot.remove(ch);
      if (ch !== this.muzzleFlashMesh) {
        this.disposeObject3D(ch);
      }
    }
    this.viewmodelRoot.add(this.muzzleFlashMesh);

    this.currentViewmodel = buildDetailedWeapon({
      slot,
      loadout,
      mats: this.mats,
      includeHands: true,
      includeLaserBeam: true,
      team,
      assets: this.assets,
    });
    this.viewmodelRoot.add(this.currentViewmodel.root);
    this.muzzleFlashMesh.position.copy(this.currentViewmodel.muzzleTip).add(new THREE.Vector3(0, 0, -0.04));
  }

  public processEvents(events: SimEvent[], localPlayerId: string): void {
    for (const ev of events) {
      if (ev.type === 'shot') {
        if (ev.playerId === localPlayerId) {
          this.viewmodelRecoilKick = Math.min(0.11, this.viewmodelRecoilKick + 0.052);
          this.mechanicalCycleTimer = 0.16;
          this.cameraShake = Math.max(
            this.cameraShake,
            ev.weaponId === 'longshot' || ev.weaponId === 'breacher' ? 0.28 : 0.08
          );
          if (!ev.suppressed && ev.weaponId !== 'knife') {
            this.muzzleFlashTimer = 0.048;
            this.muzzleFlashLight.intensity = ev.weaponId === 'longshot' ? 24 : 14;
            this.muzzleFlashMesh.visible = true;
            this.muzzleFlashMesh.rotation.set(
              Math.random() * 6,
              Math.random() * 6,
              Math.random() * 6
            );
          }
          // Eject spinning 3D brass shell casing & subtle curling muzzle powder-smoke wisp!
          if (ev.weaponId !== 'knife' && this.currentViewmodel) {
            if (ev.weaponId !== 'magnum') {
              this.spawnBrassShellCasing();
            }
            this.spawnMuzzleSmokeWisp();
          }
        }
        if (ev.tracer) {
          this.spawnTracer(ev.origin, ev.endPoint);
        }
      } else if (ev.type === 'impact') {
        this.spawnImpactParticles(ev.pos, ev.normal, ev.material, ev.wallbang);
        this.spawnBulletDecal(ev.pos, ev.normal, ev.material);
      } else if (ev.type === 'blood') {
        this.spawnBloodParticles(ev.pos, ev.dir, ev.headshot, ev.damage, ev.zone, ev.armored);
      } else if (ev.type === 'he_explode' || ev.type === 'bomb_exploded') {
        const isBomb = ev.type === 'bomb_exploded';
        this.spawnExplosionParticles(ev.pos, isBomb ? 2.4 : 1.0);
        this.spawnScorchDecal(ev.pos, isBomb ? 2.1 : 1.0);
        const distToCam = Math.hypot(
          ev.pos.x - this.camera.position.x,
          ev.pos.y - this.camera.position.y,
          ev.pos.z - this.camera.position.z
        );
        const proximity = Math.max(0, 1 - distToCam / (isBomb ? 26 : 15));
        if (proximity > 0.08) {
          this.chromaticPulse = Math.max(this.chromaticPulse, 0.95 * proximity);
          this.triggerConcussion(proximity);
        }
      } else if (ev.type === 'molotov_ignite') {
        this.spawnScorchDecal(ev.pos, 1.25);
      } else if (ev.type === 'bomb_beep') {
        this.bombBlinkTimer = 0.14;
      }
    }
  }

  private spawnBrassShellCasing(): void {
    if (!this.currentViewmodel) return;
    const worldPort = this.currentViewmodel.ejectPort.clone();
    this.currentViewmodel.root.localToWorld(worldPort);

    const mesh = new THREE.Mesh(this.shellGeo, this.mats.brass);
    mesh.position.copy(worldPort);
    // Eject right + slightly up & back relative to camera!
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const vel = right
      .multiplyScalar(1.8 + Math.random() * 0.9)
      .addScaledVector(up, 1.2 + Math.random() * 0.6);
    const angVel = new THREE.Vector3(
      14 + Math.random() * 10,
      10 + Math.random() * 8,
      12 + Math.random() * 10
    );
    this.dynamicGroup.add(mesh);
    this.particles.push({
      mesh,
      vel,
      angVel,
      life: 1.6,
      maxLife: 1.6,
      gravity: 13.5,
      isShell: true,
    });
  }

  private spawnBulletDecal(pos: Vec3, normal: Vec3, material: SurfaceMaterial): void {
    const maxDecals = this.quality === 'ultra' ? 90 : this.quality === 'high' ? 48 : 24;
    const mat =
      material === 'glass'
        ? this.mats.bulletHoleGlass
        : material === 'metal' || material === 'steel_stairs'
          ? this.mats.bulletHoleMetal
          : material === 'wood'
            ? this.mats.bulletHoleWood
            : this.mats.bulletHoleConcrete;
    const decal = new THREE.Mesh(this.decalGeo, mat);
    const scale = material === 'glass' ? 2.1 : material === 'concrete' ? 1.25 : 1.0;
    decal.scale.set(scale, scale, 1);
    decal.position.set(
      pos.x + normal.x * 0.009,
      pos.y + normal.y * 0.009,
      pos.z + normal.z * 0.009
    );
    const lookTarget = new THREE.Vector3(
      pos.x + normal.x * 2,
      pos.y + normal.y * 2,
      pos.z + normal.z * 2
    );
    decal.lookAt(lookTarget);
    decal.rotateZ(Math.random() * Math.PI * 2);
    this.decalsGroup.add(decal);
    this.bulletDecals.push(decal);

    while (this.bulletDecals.length > maxDecals) {
      const oldest = this.bulletDecals.shift();
      if (oldest) this.decalsGroup.remove(oldest);
    }
  }

  /** Persistent radial soot & blast crater decal on floor after HE / Molotov / Bomb blasts */
  private spawnScorchDecal(pos: Vec3, scale = 1.0): void {
    const maxScorch = this.quality === 'ultra' ? 24 : 12;
    const downRay = raycastWorldWithWallbangs(
      this.currentMapBoxes,
      { x: pos.x, y: pos.y + 0.45, z: pos.z },
      { x: 0, y: -1, z: 0 },
      4.5,
      0
    );
    const hitPt = downRay.impacts.length > 0 ? downRay.impacts[0].point : { x: pos.x, y: Math.max(0, pos.y), z: pos.z };
    const normal = downRay.impacts.length > 0 ? downRay.impacts[0].normal : { x: 0, y: 1, z: 0 };
    const decal = new THREE.Mesh(this.scorchDecalGeo, this.mats.scorchDecal);
    decal.scale.set(scale, scale, 1);
    decal.position.set(
      hitPt.x + normal.x * 0.015,
      hitPt.y + normal.y * 0.015,
      hitPt.z + normal.z * 0.015
    );
    decal.lookAt(hitPt.x + normal.x * 2, hitPt.y + normal.y * 2, hitPt.z + normal.z * 2);
    decal.rotateZ(Math.random() * Math.PI * 2);
    this.decalsGroup.add(decal);
    this.scorchDecals.push(decal);
    while (this.scorchDecals.length > maxScorch) {
      const old = this.scorchDecals.shift();
      if (old) this.decalsGroup.remove(old);
    }
  }

  private spawnTracer(from: Vec3, to: Vec3): void {
    const geom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, from.y - 0.05, from.z),
      new THREE.Vector3(to.x, to.y, to.z),
    ]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xffdf99,
      transparent: true,
      opacity: 0.62,
    });
    const line = new THREE.Line(geom, mat);
    this.dynamicGroup.add(line);
    this.tracers.push({ line, life: 0.065, maxLife: 0.065 });
  }

  /** Material-Specific Combat Impact VFX: Concrete dust plume, Metal hot ricochet sparks, Wood splinters, Glass shards! */
  private spawnImpactParticles(
    pos: Vec3,
    normal: Vec3,
    material: SurfaceMaterial,
    wallbang: boolean
  ): void {
    const isMetal = material === 'metal' || material === 'steel_stairs';
    const isWood = material === 'wood';
    const isGlass = material === 'glass';
    const color = isGlass
      ? 0xdbeafe
      : isWood
        ? 0x8f673f
        : isMetal
          ? 0xffcf6e
          : material === 'drywall'
            ? 0xc8c7c0
            : 0x8a8780;
    const count = wallbang ? 11 : isMetal ? 12 : isGlass ? 14 : 7;
    const sharedGeo = isMetal
      ? this.sparkMetalGeo
      : isWood
        ? this.woodSplinterGeo
        : isGlass
          ? this.glassShardGeo
          : this.sparkDebrisGeo;
    for (let i = 0; i < count; i++) {
      const mat = isGlass
        ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72 })
        : new THREE.MeshBasicMaterial({ color: isMetal && i % 3 === 0 ? 0xfff3d1 : color });
      const mesh = new THREE.Mesh(sharedGeo, mat);
      mesh.position.set(pos.x, pos.y, pos.z);
      const spread = isMetal ? 6.2 : isGlass ? 4.8 : 3.8;
      const vel = new THREE.Vector3(
        normal.x * (isMetal ? 4.4 : 2.6) + (Math.random() - 0.5) * spread,
        normal.y * 2.8 + Math.random() * (isMetal ? 4.2 : 2.8),
        normal.z * (isMetal ? 4.4 : 2.6) + (Math.random() - 0.5) * spread
      );
      const angVel = new THREE.Vector3(Math.random() * 14, Math.random() * 14, Math.random() * 14);
      this.dynamicGroup.add(mesh);
      this.particles.push({
        mesh,
        vel,
        angVel,
        life: isMetal ? 0.28 : 0.44,
        maxLife: isMetal ? 0.28 : 0.44,
        gravity: isMetal ? 14.5 : 11.5,
      });
    }

    // Concrete / Drywall / Wood expanding pulverized dust cloud!
    if (!isMetal && !isGlass) {
      for (let d = 0; d < 3; d++) {
        const puffMat = new THREE.MeshBasicMaterial({
          color: isWood ? 0x9e7d58 : 0x9ea2a6,
          transparent: true,
          opacity: 0.34,
          depthWrite: false,
        });
        const puff = new THREE.Mesh(this.dustPlumeGeo, puffMat);
        puff.position.set(
          pos.x + normal.x * 0.08 + (Math.random() - 0.5) * 0.14,
          pos.y + normal.y * 0.08 + (Math.random() - 0.5) * 0.14,
          pos.z + normal.z * 0.08 + (Math.random() - 0.5) * 0.14
        );
        const vel = new THREE.Vector3(
          normal.x * (0.7 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.5,
          0.35 + Math.random() * 0.45,
          normal.z * (0.7 + Math.random() * 0.6) + (Math.random() - 0.5) * 0.5
        );
        this.dynamicGroup.add(puff);
        this.particles.push({ mesh: puff, vel, life: 0.62, maxLife: 0.62, gravity: 0.4, growRate: 1.8 });
      }
    }
  }

  /** Subtle realistic curling cordite/barrel smoke wisp after firing */
  private spawnMuzzleSmokeWisp(): void {
    if (!this.currentViewmodel) return;
    const tip = this.currentViewmodel.muzzleTip.clone();
    this.currentViewmodel.root.localToWorld(tip);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xdbe4ee,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const puff = new THREE.Mesh(this.muzzleSmokeGeo, mat);
    puff.position.copy(tip);
    this.dynamicGroup.add(puff);
    this.particles.push({
      mesh: puff,
      vel: new THREE.Vector3(
        (Math.random() - 0.5) * 0.28,
        0.55 + Math.random() * 0.35,
        (Math.random() - 0.5) * 0.28
      ),
      life: 0.55,
      maxLife: 0.55,
      gravity: -0.35,
    });
  }

  /**
   * Zone-Aware Visceral Ballistic Hit VFX:
   * - Headshot: Helmet metallic/ceramic spark ricochet burst + heavy directional arterial spray & mist!
   * - Armored Plate Carrier Body Hit: Muted Kevlar/fabric puff + subtle ceramic plate spark (reduced blood)!
   * - Unarmored Body/Limb Hit: Fine crimson aerosol mist + arterial droplets + persistent wall/floor splatters!
   */
  private spawnBloodParticles(
    pos: Vec3,
    dir: Vec3 = { x: 0, y: 0.1, z: -1 },
    headshot = false,
    damage = 35,
    zone: HitZone = 'body',
    armored = false
  ): void {
    // 0. Helmet / Ballistic Plate Ceramic Sparks on Headshot or Armored Torso Hit!
    if (headshot || (armored && zone === 'body')) {
      const sparkCount = headshot ? 10 : 5;
      for (let s = 0; s < sparkCount; s++) {
        const spark = new THREE.Mesh(
          this.sparkMetalGeo,
          new THREE.MeshBasicMaterial({
            color: headshot ? (s % 2 === 0 ? 0xffdf85 : 0xfff7db) : 0xb8a88a,
          })
        );
        spark.position.set(pos.x, pos.y, pos.z);
        const vel = new THREE.Vector3(
          -dir.x * 3.2 + (Math.random() - 0.5) * 4.8,
          1.4 + Math.random() * 3.8,
          -dir.z * 3.2 + (Math.random() - 0.5) * 4.8
        );
        this.dynamicGroup.add(spark);
        this.particles.push({ mesh: spark, vel, life: 0.24, maxLife: 0.24, gravity: 13.0 });
      }
      if (armored && !headshot) {
        // Muted Kevlar fabric impact puff
        for (let k = 0; k < 3; k++) {
          const kev = new THREE.Mesh(
            this.dustPlumeGeo,
            new THREE.MeshBasicMaterial({
              color: 0x6b6f75,
              transparent: true,
              opacity: 0.36,
              depthWrite: false,
            })
          );
          kev.position.set(pos.x, pos.y, pos.z);
          this.dynamicGroup.add(kev);
          this.particles.push({
            mesh: kev,
            vel: new THREE.Vector3(-dir.x * 0.9 + (Math.random() - 0.5) * 0.7, 0.4, -dir.z * 0.9 + (Math.random() - 0.5) * 0.7),
            life: 0.38,
            maxLife: 0.38,
            gravity: 0.5,
            growRate: 1.5,
          });
        }
      }
    }

    const heavy = headshot || damage >= 65;
    const armorBloodScale = armored && !headshot ? 0.45 : 1.0;
    const dropCount = Math.max(6, Math.round((headshot ? 26 : heavy ? 20 : 15) * armorBloodScale));
    const geo = headshot ? this.bloodGeoLarge : this.bloodGeoSmall;
    const mat = headshot ? this.bloodMatBright : this.bloodMatDark;

    // 1. Directional arterial blood droplets spraying out exit vector + entry back-spray!
    for (let i = 0; i < dropCount; i++) {
      const mesh = new THREE.Mesh(geo, i % 3 === 0 ? this.bloodMatBright : mat);
      mesh.position.set(pos.x, pos.y, pos.z);
      const isExitJet = i < dropCount * 0.72;
      const speed = isExitJet ? (headshot ? 6.8 : 4.6) : 2.1;
      const spread = headshot ? 2.5 : 1.8;
      const vel = new THREE.Vector3(
        (isExitJet ? dir.x * speed : -dir.x * speed * 0.5) + (Math.random() - 0.5) * spread,
        (isExitJet ? dir.y * speed : 0.55) + Math.random() * (headshot ? 3.5 : 2.1),
        (isExitJet ? dir.z * speed : -dir.z * speed * 0.5) + (Math.random() - 0.5) * spread
      );
      this.dynamicGroup.add(mesh);
      this.particles.push({ mesh, vel, life: 0.54, maxLife: 0.54, gravity: 13.5 });
    }

    // 2. Expanding Crimson Arterial Mist Puffs
    const mistCount = Math.max(2, Math.round((headshot ? 7 : 4) * armorBloodScale));
    for (let m = 0; m < mistCount; m++) {
      const mistMat = new THREE.MeshBasicMaterial({
        color: m % 2 === 0 ? 0x7a1216 : 0x5c0d11,
        transparent: true,
        opacity: headshot ? 0.52 : 0.36,
        depthWrite: false,
      });
      const mist = new THREE.Mesh(this.bloodMistGeo, mistMat);
      mist.scale.setScalar(headshot ? 1.3 : 0.9);
      mist.position.set(
        pos.x + (Math.random() - 0.5) * 0.16,
        pos.y + (Math.random() - 0.5) * 0.16,
        pos.z + (Math.random() - 0.5) * 0.16
      );
      const vel = new THREE.Vector3(
        dir.x * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.85,
        0.3 + Math.random() * 0.7,
        dir.z * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.85
      );
      this.dynamicGroup.add(mist);
      this.particles.push({ mesh: mist, vel, life: 0.48, maxLife: 0.48, gravity: 0.85, growRate: 1.4 });
    }

    // 3. Persistent World Floor & Wall Blood Splatter Decals!
    if (!armored || headshot || damage >= 40) {
      this.spawnBloodSplatterDecals(pos, dir, headshot);
    }
  }

  private spawnBloodSplatterDecals(pos: Vec3, dir: Vec3, headshot: boolean): void {
    const maxBlood = this.quality === 'ultra' ? 64 : this.quality === 'high' ? 36 : 16;
    const placeDecal = (hitPt: Vec3, normal: Vec3, size: number) => {
      const mat =
        this.mats.bloodDecals[Math.floor(Math.random() * this.mats.bloodDecals.length)];
      const decal = new THREE.Mesh(this.bloodDecalGeo, mat);
      decal.scale.set(size, size, 1);
      decal.position.set(
        hitPt.x + normal.x * 0.016,
        hitPt.y + normal.y * 0.016,
        hitPt.z + normal.z * 0.016
      );
      decal.lookAt(
        hitPt.x + normal.x * 2,
        hitPt.y + normal.y * 2,
        hitPt.z + normal.z * 2
      );
      decal.rotateZ(Math.random() * Math.PI * 2);
      this.decalsGroup.add(decal);
      this.bloodSplatterDecals.push(decal);
      while (this.bloodSplatterDecals.length > maxBlood) {
        const old = this.bloodSplatterDecals.shift();
        if (old) this.decalsGroup.remove(old);
      }
    };

    // A) Wall Exit Blood Splatter behind hit target (up to 3.8m along bullet travel direction!)
    const exitRay = raycastWorldWithWallbangs(this.currentMapBoxes, pos, dir, 3.8, 0);
    if (exitRay.impacts.length > 0) {
      const imp = exitRay.impacts[0];
      const sz = (headshot ? 1.15 : 0.78) + Math.random() * 0.32;
      placeDecal(imp.point, imp.normal, sz);
    }

    // B) Floor Blood Pool / Splatter beneath hit target!
    const downRay = raycastWorldWithWallbangs(
      this.currentMapBoxes,
      { x: pos.x + dir.x * 0.35, y: pos.y + 0.1, z: pos.z + dir.z * 0.35 },
      { x: 0, y: -1, z: 0 },
      4.2,
      0
    );
    if (downRay.impacts.length > 0) {
      const imp = downRay.impacts[0];
      const sz = (headshot ? 1.25 : 0.85) + Math.random() * 0.35;
      placeDecal(imp.point, imp.normal, sz);
    }
  }

  private spawnExplosionParticles(pos: Vec3, scale: number): void {
    for (let i = 0; i < 28; i++) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.18 * scale, 6, 6),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? 0xff922b : 0x475569,
          transparent: true,
          opacity: 0.88,
        })
      );
      mesh.position.set(pos.x, pos.y + 0.3, pos.z);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 11 * scale,
        2.5 + Math.random() * 8.5 * scale,
        (Math.random() - 0.5) * 11 * scale
      );
      this.dynamicGroup.add(mesh);
      this.particles.push({ mesh, vel, life: 0.75, maxLife: 0.75, gravity: 9.5 });
    }
  }

  // ===========================================================================
  // LIVE MATCH FRAME RENDERING
  // ===========================================================================
  public renderFrame(
    snap: WorldSnapshot,
    viewer: PlayerState | null,
    dt: number,
    localViewAngles?: { yaw: number; pitch: number }
  ): void {
    if (this.inMenuStage) {
      this.renderMenuFrame(dt);
      return;
    }

    // Update transient VFX timers
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer -= dt;
      if (this.muzzleFlashTimer <= 0) {
        this.muzzleFlashLight.intensity = 0;
        this.muzzleFlashMesh.visible = false;
      }
    }
    this.viewmodelRecoilKick = Math.max(0, this.viewmodelRecoilKick - dt * 0.44);
    this.mechanicalCycleTimer = Math.max(0, this.mechanicalCycleTimer - dt);
    this.bombBlinkTimer = Math.max(0, this.bombBlinkTimer - dt);
    this.swayX += (0 - this.swayX) * Math.min(1, dt * 10);
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 10);

    // 1. Camera & First-Person Detailed Weapon + Hands
    this.laserDotMesh.visible = false;
    if (viewer) {
      const activeYaw = localViewAngles ? localViewAngles.yaw : viewer.yaw;
      const activePitch = localViewAngles ? localViewAngles.pitch : viewer.pitch;
      const eye = getPlayerEyePosition({
        pos: viewer.pos,
        yaw: activeYaw,
        crouchAmount: viewer.crouchAmount,
        leanAmount: viewer.leanAmount,
      });
      this.camera.position.set(eye.x, eye.y, eye.z);
      const shakeAmt = this.cameraShake * 0.022;
      const shakeTime = performance.now() * 0.055;
      this.camera.rotation.y =
        activeYaw + viewer.recoilYaw + Math.sin(shakeTime * 1.3) * shakeAmt;
      this.camera.rotation.x = Math.max(
        -1.48,
        Math.min(1.48, activePitch + viewer.recoilPitch + Math.cos(shakeTime * 1.7) * shakeAmt)
      );
      this.camera.rotation.z =
        -viewer.leanAmount * MATCH_RULES.LEAN_TILT_RAD +
        Math.sin(shakeTime * 2.1) * shakeAmt * 1.4;
      this.currentAdsForShader = viewer.adsAmount;
      this.currentLowHpForShader =
        viewer.alive && viewer.hp < 50 ? Math.max(0, Math.min(1, (50 - viewer.hp) / 45)) : 0;

      const wStats =
        viewer.activeSlot === 1
          ? computeEffectiveWeaponStats(viewer.loadout.primary, viewer.loadout.primaryAttachments)
          : viewer.activeSlot === 2
            ? computeEffectiveWeaponStats(
                viewer.loadout.secondary,
                viewer.loadout.secondaryAttachments
              )
            : computeEffectiveWeaponStats('knife');

      const targetFov =
        this.baseFov / (1 + (wStats.adsZoom - 1) * viewer.adsAmount);
      if (Math.abs(this.camera.fov - targetFov) > 0.05) {
        this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
        this.camera.updateProjectionMatrix();
      }

      const usesScopeOverlay =
        viewer.activeSlot <= 2 && wStats.opticType === 'tactical_2x';
      const hideForScopeOverlay = Boolean(usesScopeOverlay && viewer.adsAmount > 0.58);
      this.viewmodelRoot.visible = viewer.alive && !hideForScopeOverlay;

      const aimDir = aimDirection(
        activeYaw + viewer.recoilYaw,
        activePitch + viewer.recoilPitch
      );
      const frontRay = raycastWorldWithWallbangs(this.currentMapBoxes, eye, aimDir, 48, 0);

      // Dynamic Eye-Adaptation Auto-Exposure + Indoor/Outdoor Acoustic Check (upward sky clearance ray!)
      const skyCheck = raycastWorldWithWallbangs(
        this.currentMapBoxes,
        eye,
        { x: 0, y: 1, z: 0 },
        9.5,
        0
      );
      this.viewerIndoors = skyCheck.stopDist < 9.0;
      const targetExposure = this.viewerIndoors ? 1.15 : 0.96;
      this.currentExposure += (targetExposure - this.currentExposure) * Math.min(1, dt * 2.4);

      if (this.viewmodelRoot.visible) {
        this.rebuildViewmodel(viewer.activeSlot, viewer.loadout, viewer.team);
        const vm = this.currentViewmodel!;

        // Decay rotational mouse-look wrist lag, strafe roll & landing spring smoothly
        this.swayRotX += (0 - this.swayRotX) * Math.min(1, dt * 11);
        this.swayRotY += (0 - this.swayRotY) * Math.min(1, dt * 11);
        const rVecX = Math.cos(activeYaw);
        const rVecZ = -Math.sin(activeYaw);
        const strafeVel = viewer.vel.x * rVecX + viewer.vel.z * rVecZ;
        const targetRoll = Math.max(-0.045, Math.min(0.045, -strafeVel * 0.0085));
        this.strafeRoll += (targetRoll - this.strafeRoll) * Math.min(1, dt * 10);
        if (!this.prevOnGround && viewer.onGround) {
          this.jumpSpringY = -0.028;
        } else if (this.prevOnGround && !viewer.onGround && viewer.vel.y > 1) {
          this.jumpSpringY = 0.02;
        }
        this.prevOnGround = viewer.onGround;
        this.jumpSpringY += (0 - this.jumpSpringY) * Math.min(1, dt * 10);

        // Cancel Weapon Inspect immediately if firing, ADS, sprinting, vaulting, or reloading
        if (
          viewer.adsAmount > 0.05 ||
          viewer.reloadTimer > 0 ||
          viewer.isSprinting ||
          viewer.vaultTimer > 0 ||
          this.viewmodelRecoilKick > 0.01
        ) {
          this.inspectTimer = 0;
        } else if (this.inspectTimer > 0) {
          this.inspectTimer = Math.max(0, this.inspectTimer - dt);
        }

        // Per-class ergonomic Modern Warfare / Tarkov shouldered weapon stance!
        const isPistolHold = viewer.activeSlot === 2;
        const isKnifeHold = viewer.activeSlot === 3;
        const isGrenadeHold = viewer.activeSlot >= 4;
        const isSmgHold = viewer.activeSlot === 1 && wStats.id === 'vector9';
        const isSniperHold = viewer.activeSlot === 1 && wStats.id === 'longshot';

        const hipX = isPistolHold
          ? 0.125
          : isKnifeHold || isGrenadeHold
            ? 0.145
            : isSmgHold
              ? 0.142
              : isSniperHold
                ? 0.162
                : 0.148;
        const hipY = isPistolHold
          ? -0.148
          : isKnifeHold || isGrenadeHold
            ? -0.155
            : isSmgHold
              ? -0.154
              : -0.158;
        const hipZ = isPistolHold
          ? -0.305
          : isKnifeHold || isGrenadeHold
            ? -0.295
            : isSmgHold
              ? -0.32
              : isSniperHold
                ? -0.365
                : -0.334;

        const opticY = vm.opticCenterY ?? 0.068;
        const adsY = -opticY;
        const adsZ = wStats.opticType === 'tactical_2x' ? -0.3 : -0.29;
        const hipBlend = Math.max(0, 1 - viewer.adsAmount);
        // Zero sway/bob/breathing offset at full ADS (adsAmount = 1) so 3D reticle matches exact shot center!
        const adsStabilize = hipBlend * hipBlend;

        const speed = Math.hypot(viewer.vel.x, viewer.vel.z);
        const t = performance.now() * 0.001;
        const weightFactor = isSniperHold ? 1.25 : isPistolHold || isSmgHold ? 0.85 : 1.0;
        const bobFreq = viewer.isSprinting ? 10.6 : 7.8;
        const bobScale =
          viewer.onGround && speed > 0.5
            ? adsStabilize * (viewer.isSprinting ? 0.015 : 0.0086) * weightFactor
            : 0;
        const breathAmp = viewer.crouchAmount > 0.5 ? 0.0013 : 0.0024;
        const breathY = Math.sin(t * 1.85) * breathAmp * adsStabilize;

        let posX = hipX * hipBlend + this.swayX * adsStabilize * weightFactor;
        let posY =
          hipY * hipBlend +
          adsY * viewer.adsAmount +
          (this.swayY * weightFactor + this.jumpSpringY) * adsStabilize +
          breathY;

        // Realistic Wall-Collision Weapon Pullback & Barrel Upward/Inward Cant (never clips into walls!)
        const wallReach = isPistolHold ? 0.52 : 0.78;
        const wallBlock =
          frontRay.stopDist < wallReach && viewer.reloadTimer <= 0
            ? Math.min(1, (wallReach - frontRay.stopDist) / (wallReach - 0.24)) * hipBlend
            : 0;
        let posZ = hipZ * hipBlend + adsZ * viewer.adsAmount + wallBlock * 0.14;
        posY -= wallBlock * 0.032;

        // Subtle natural inward bore convergence & tactical cant at hipfire (0.0 at full ADS!)
        let rotX =
          (isKnifeHold ? 0.06 : 0.014) * hipBlend +
          this.swayRotX * adsStabilize * weightFactor +
          wallBlock * 0.58;
        let rotY =
          (isKnifeHold ? 0.14 : 0.028) * hipBlend +
          this.swayRotY * adsStabilize * weightFactor +
          wallBlock * 0.42;
        let rotZ =
          (isKnifeHold ? -0.08 : -0.026) * hipBlend +
          this.strafeRoll * adsStabilize -
          wallBlock * 0.28;

        // Obstacle Vaulting / Mantling physical weapon brace dip!
        if (viewer.vaultTimer > 0 && viewer.vaultDuration > 0) {
          const vp = 1 - viewer.vaultTimer / viewer.vaultDuration;
          const vEnv = Math.sin(vp * Math.PI);
          posY -= vEnv * 0.12;
          posZ += vEnv * 0.06;
          rotX -= vEnv * 0.42;
          rotZ += vEnv * 0.34;
        }

        // Crisp Equip Draw-from-Holster & Readiness Settle
        if (viewer.equipTimer > 0 && viewer.vaultTimer <= 0) {
          const eqFrac = Math.min(1, viewer.equipTimer / 0.45);
          const ease = eqFrac * eqFrac;
          posY -= ease * 0.15;
          posZ += ease * 0.06;
          rotX -= ease * 0.48;
          rotZ += ease * 0.25;
        }

        // Modern Warfare High-Ready Tactical Sprint Carry (rifle angled high across chest!)
        if (viewer.isSprinting) {
          if (isPistolHold || isKnifeHold) {
            posY += 0.018;
            posX -= 0.028;
            rotX = 0.28;
            rotY = 0.22;
            rotZ = -0.14;
          } else {
            posY += 0.028;
            posX -= 0.056;
            posZ += 0.02;
            rotX = 0.42;
            rotY = 0.58;
            rotZ = -0.26;
          }
        }

        // Reset sub-joint transforms before applying multi-stage reload or weapon inspect!
        if (vm.magazinePart) {
          vm.magazinePart.position.copy(vm.magazineBasePos);
          vm.magazinePart.rotation.set(0, 0, 0);
          vm.magazinePart.visible = true;
        }
        if (vm.reloadShellMesh) {
          vm.reloadShellMesh.visible = false;
        }
        if (vm.leftHandGroup) {
          vm.leftHandGroup.position.copy(vm.leftHandBasePos);
          vm.leftHandGroup.rotation.copy(vm.leftHandBaseRot);
        }
        let reloadAnimatedBoltApplied = false;

        // =====================================================================
        // TRUE 4-STAGE MULTI-PART DUAL-HAND TACTICAL RELOAD CHOREOGRAPHY!
        // =====================================================================
        if (viewer.reloadTimer > 0 && viewer.reloadDuration > 0) {
          const p = Math.max(0, Math.min(1, 1 - viewer.reloadTimer / viewer.reloadDuration));
          const smooth = (a: number, b: number, x: number) => {
            const k = Math.max(0, Math.min(1, (x - a) / Math.max(1e-4, b - a)));
            return k * k * (3 - 2 * k);
          };

          if (vm.reloadStyle === 'mag_rifle' || vm.reloadStyle === 'mag_pistol') {
            // Tactical Reload (round in chamber = skip Stage 4 bolt-rack!) vs Empty Dry Reload (full 4-stage bolt-rack!)
            const doBoltRack = Boolean(viewer.isEmptyReload);
            const cantIn = smooth(0.0, 0.16, p);
            const cantOut = 1 - smooth(doBoltRack ? 0.84 : 0.78, 1.0, p);
            const cant = cantIn * cantOut;

            const slapTime = doBoltRack ? 0.72 : 0.8;
            const slapPulse = Math.exp(-Math.pow((p - slapTime) / 0.04, 2));
            const rackPulse = doBoltRack ? Math.exp(-Math.pow((p - 0.87) / 0.042, 2)) : 0;

            posX -= cant * 0.042;
            posY += cant * 0.044 + slapPulse * 0.026 - rackPulse * 0.012;
            posZ += rackPulse * 0.022;
            rotZ += cant * (vm.reloadStyle === 'mag_pistol' ? 0.48 : 0.44);
            rotY += cant * 0.24;
            rotX += cant * 0.11 + slapPulse * 0.09 - rackPulse * 0.08;

            const magOutEnd = doBoltRack ? 0.46 : 0.5;
            const magInEnd = doBoltRack ? 0.74 : 0.84;
            if (vm.magazinePart) {
              let magDrop = 0;
              let magFwd = 0;
              if (p >= 0.16 && p < magOutEnd) {
                const outT = smooth(0.16, magOutEnd - 0.03, p);
                magDrop = -0.145 * outT;
                magFwd = (vm.reloadStyle === 'mag_pistol' ? 0.035 : -0.042) * outT;
              } else if (p >= magOutEnd && p < magInEnd) {
                const inT = 1 - smooth(magOutEnd + 0.02, magInEnd - 0.02, p);
                magDrop = -0.145 * inT;
                magFwd = (vm.reloadStyle === 'mag_pistol' ? 0.035 : -0.042) * inT;
              }
              vm.magazinePart.position.set(
                vm.magazineBasePos.x - Math.abs(magDrop) * 0.12,
                vm.magazineBasePos.y + magDrop,
                vm.magazineBasePos.z + magFwd
              );
              vm.magazinePart.visible = !(p > magOutEnd - 0.03 && p < magOutEnd + 0.02);
            }

            if (vm.leftHandGroup) {
              const base = vm.leftHandBasePos;
              const target = base.clone();
              if (p < magInEnd + 0.02) {
                const toMag = smooth(0.0, 0.15, p) * (doBoltRack ? 1 : 1 - smooth(0.84, 1.0, p));
                const dropY =
                  p < magOutEnd
                    ? -0.145 * smooth(0.16, magOutEnd - 0.03, p)
                    : -0.145 * (1 - smooth(magOutEnd + 0.02, magInEnd - 0.02, p));
                const magPos = new THREE.Vector3(
                  vm.magGrabPos.x - 0.018,
                  vm.magGrabPos.y + dropY,
                  vm.magGrabPos.z - 0.02
                );
                target.lerp(magPos, toMag);
              } else if (doBoltRack) {
                const toCharge = smooth(0.75, 0.83, p) * (1 - smooth(0.91, 1.0, p));
                const pullZ = smooth(0.82, 0.88, p) * (1 - smooth(0.88, 0.94, p)) * 0.058;
                const chargePos = new THREE.Vector3(
                  vm.chargeGrabPos.x - 0.02,
                  vm.chargeGrabPos.y - 0.01,
                  vm.chargeGrabPos.z + pullZ
                );
                target.lerp(chargePos, toCharge);
              }
              vm.leftHandGroup.position.copy(target);
            }

            if (doBoltRack && vm.animatedPart && p >= 0.8 && p <= 0.95) {
              const pull = smooth(0.8, 0.87, p) * (1 - smooth(0.88, 0.94, p));
              vm.animatedPart.position.z = vm.animatedPartBaseZ + pull * 0.058;
              reloadAnimatedBoltApplied = true;
            }
          } else if (vm.reloadStyle === 'shell_shotgun') {
            // Pump-Shotgun: Cant receiver revealing bottom loading port -> feed 2 crimson 12ga shells -> rack pump!
            const cant = smooth(0.0, 0.14, p) * (1 - smooth(0.82, 1.0, p));
            posX -= cant * 0.04;
            posY += cant * 0.032;
            rotZ += cant * 0.56;
            rotY += cant * 0.24;
            rotX += cant * 0.12;

            if (p >= 0.15 && p < 0.74) {
              // Two crisp shell-insertion cycles
              const cycleP = ((p - 0.15) / 0.59) * 2;
              const sub = cycleP - Math.floor(cycleP);
              const pushUp = smooth(0.15, 0.72, sub);
              const insertPop = Math.exp(-Math.pow((sub - 0.72) / 0.08, 2));
              posY += insertPop * 0.012;
              if (vm.reloadShellMesh) {
                vm.reloadShellMesh.visible = sub < 0.78;
                vm.reloadShellMesh.position.set(
                  vm.magGrabPos.x,
                  vm.magGrabPos.y - 0.09 * (1 - pushUp),
                  vm.magGrabPos.z + 0.03 * (1 - pushUp)
                );
              }
              if (vm.leftHandGroup) {
                vm.leftHandGroup.position.set(
                  vm.magGrabPos.x - 0.018,
                  vm.magGrabPos.y - 0.095 * (1 - pushUp) - 0.015,
                  vm.magGrabPos.z + 0.03
                );
              }
            } else if (p >= 0.74) {
              // Final energetic shotgun pump rack!
              const pumpPull = smooth(0.76, 0.85, p) * (1 - smooth(0.86, 0.96, p));
              if (vm.animatedPart) {
                vm.animatedPart.position.z = vm.animatedPartBaseZ + pumpPull * 0.088;
                reloadAnimatedBoltApplied = true;
              }
              if (vm.leftHandGroup) {
                vm.leftHandGroup.position.copy(vm.leftHandBasePos);
                vm.leftHandGroup.position.z += pumpPull * 0.088;
              }
              posZ += pumpPull * 0.022;
            }
          } else if (vm.reloadStyle === 'swing_revolver') {
            // Revolver: Swing 6-chamber cylinder 60° out to left, insert rounds, wrist-flick snap shut!
            const swingOpen = smooth(0.08, 0.22, p) * (1 - smooth(0.76, 0.88, p));
            const snapFlick = Math.exp(-Math.pow((p - 0.86) / 0.04, 2));
            posY += swingOpen * 0.025;
            rotZ += swingOpen * 0.22 - snapFlick * 0.36;
            rotX += swingOpen * 0.24;
            if (vm.animatedPart) {
              vm.animatedPart.rotation.z = -swingOpen * 1.05;
              reloadAnimatedBoltApplied = true;
            }
            if (vm.leftHandGroup && p >= 0.2 && p <= 0.78) {
              const loadMotion = Math.sin(((p - 0.2) / 0.58) * Math.PI * 2) * 0.025;
              vm.leftHandGroup.position.set(-0.045, 0.005 + loadMotion, -0.02 + loadMotion);
            }
          }
        } else if (this.inspectTimer > 0) {
          // ===================================================================
          // [I] VALORANT / CS2 WEAPON INSPECT FLOURISH!
          // ===================================================================
          const ip = 1 - this.inspectTimer / this.inspectDuration;
          const env = Math.sin(Math.min(1, ip * 4) * (Math.PI * 0.5)) *
            Math.sin(Math.min(1, (1 - ip) * 4.5) * (Math.PI * 0.5));
          const phase = Math.sin(ip * Math.PI * 2);
          posX -= env * 0.055;
          posY += env * 0.042;
          posZ -= env * 0.02;
          if (isKnifeHold) {
            rotX += env * 0.35;
            rotZ += ip * Math.PI * 2 * env;
          } else {
            rotZ += phase * 0.54 * env;
            rotY += phase * 0.42 * env;
            rotX += env * 0.14;
            if (vm.leftHandGroup && ip < 0.55) {
              const drop = Math.sin((ip / 0.55) * Math.PI);
              vm.leftHandGroup.position.y -= drop * 0.085;
            }
          }
        }

        const kickZ = this.viewmodelRecoilKick * (1 - viewer.adsAmount * 0.65);
        this.viewmodelRoot.position.set(
          posX + Math.cos(t * bobFreq) * bobScale,
          posY + Math.abs(Math.sin(t * bobFreq)) * bobScale - kickZ * 0.14,
          posZ + kickZ
        );
        this.viewmodelRoot.rotation.set(
          rotX + this.viewmodelRecoilKick * (1.35 - viewer.adsAmount * 0.75),
          rotY,
          rotZ
        );
        this.camera.updateMatrixWorld(true);

        // Animate live trigger finger squeeze on shot!
        if (vm.triggerFingerGroup) {
          const pull = Math.min(1, this.viewmodelRecoilKick / 0.055);
          vm.triggerFingerGroup.rotation.y = 0.28 + pull * 0.36;
        }

        // Animate firing reciprocating bolt / pistol slide / shotgun pump / revolver cylinder when not overridden by reload!
        if (vm.animatedPart && !reloadAnimatedBoltApplied) {
          const cycle = Math.sin((this.mechanicalCycleTimer / 0.16) * Math.PI);
          if (wStats.id === 'magnum') {
            vm.animatedPart.rotation.z = cycle * (Math.PI / 3);
          } else {
            const travel = wStats.id === 'breacher' ? 0.078 : 0.046;
            vm.animatedPart.position.z = vm.animatedPartBaseZ + cycle * travel;
          }
        }
      }

      // Live Red 3D Laser Dot & Wall-Clamped Laser Beam (never pierces concrete walls, zero parallax!)
      if (wStats.laserVisible && !viewer.isSprinting && viewer.activeSlot <= 2 && viewer.alive) {
        const hitPos = new THREE.Vector3(
          frontRay.stopPoint.x - aimDir.x * 0.025,
          frontRay.stopPoint.y - aimDir.y * 0.025,
          frontRay.stopPoint.z - aimDir.z * 0.025
        );
        this.laserDotMesh.visible = true;
        this.laserDotMesh.position.copy(hitPos);

        if (
          this.viewmodelRoot.visible &&
          this.currentViewmodel?.laserBeam &&
          this.currentViewmodel.laserOrigin
        ) {
          const beam = this.currentViewmodel.laserBeam;
          beam.visible = true;
          const localHit = this.currentViewmodel.root.worldToLocal(hitPos.clone());
          const localDist = Math.max(
            0.05,
            localHit.distanceTo(this.currentViewmodel.laserOrigin)
          );
          beam.lookAt(hitPos);
          beam.scale.set(1, 1, localDist);
        }
      } else if (this.currentViewmodel?.laserBeam) {
        this.currentViewmodel.laserBeam.visible = false;
      }
    }

    // 2. Sync Realistic Articulated 3rd-Person Spec-Ops Operators
    const seenIds = new Set<string>();
    for (const p of snap.players) {
      seenIds.add(p.id);
      if (viewer && p.id === viewer.id && viewer.alive) {
        const existing = this.characterRigs.get(p.id);
        if (existing) existing.root.visible = false;
        continue;
      }

      let rig = this.characterRigs.get(p.id);
      if (!rig || rig.team !== p.team) {
        if (rig) {
          this.dynamicGroup.remove(rig.root);
          this.disposeObject3D(rig.root);
        }
        rig = createDetailedOperator(p.team, this.mats, this.assets);
        this.dynamicGroup.add(rig.root);
        this.characterRigs.set(p.id, rig);
      }

      rig.root.visible = true;
      rig.root.position.set(p.pos.x, p.pos.y, p.pos.z);
      rig.root.rotation.y = p.yaw;

      if (!p.alive) {
        updateOperatorDeathFall(rig, dt, p.yaw, p.deathDir);
        continue;
      }
      rig.root.rotation.x = 0;

      // Sync real held 3D weapon & attachments
      syncOperatorWeapon(rig, p.activeSlot, p.loadout, this.mats, p.isSprinting, this.assets);

      // Update live skeletal mocap Idle/Walk/Run + ADS/crouch/lean/flinch + 3s Spawn-Protection Aura!
      const horiz = Math.hypot(p.vel.x, p.vel.z);
      updateOperatorPose(rig, {
        dt,
        speed: horiz,
        isSprinting: p.isSprinting,
        onGround: p.onGround,
        crouchAmount: p.crouchAmount,
        leanAmount: p.leanAmount,
        adsAmount: p.adsAmount,
        pitch: p.pitch,
        flinchTimer: p.flinchTimer,
        lastHitZone: p.lastHitZone,
        spawnProtected: p.spawnProtectionTimer > 0,
      });
    }
    for (const [id, rig] of Array.from(this.characterRigs.entries())) {
      if (!seenIds.has(id)) {
        this.dynamicGroup.remove(rig.root);
        this.disposeObject3D(rig.root);
        this.characterRigs.delete(id);
      }
    }

    // 3. Shooting Range Targets
    for (const t of snap.targets) {
      let rig = this.targetRigs.get(t.id);
      if (!rig) {
        const root = new THREE.Group();
        const post = new THREE.Mesh(
          new THREE.BoxGeometry(0.08, 0.75, 0.08),
          this.mats.anodizedDark
        );
        post.position.y = 0.37;
        const baseMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.55, metalness: 0.4 });
        const headMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45, metalness: 0.35 });
        const silhouette = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.72, 0.07), baseMat);
        silhouette.position.y = 1.08;
        silhouette.castShadow = true;
        const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.07), headMat);
        headMesh.position.y = 1.62;
        headMesh.castShadow = true;
        root.add(post, silhouette, headMesh);
        this.dynamicGroup.add(root);
        rig = { root, silhouette, headMesh, baseMat, headMat };
        this.targetRigs.set(t.id, rig);
      }
      rig.root.position.set(t.pos.x, t.pos.y, t.pos.z);
      rig.root.rotation.x = t.respawnTimer > 0 ? -Math.PI * 0.48 : 0;
      rig.baseMat.emissive.setHex(t.hitFlashTimer > 0 ? 0xdc2626 : 0x000000);
      rig.headMat.emissive.setHex(t.hitFlashTimer > 0 ? 0xfef08a : 0x000000);
    }

    // 4. Planted / Dropped Bomb
    if (
      snap.mode === 'bomb_defuse' &&
      (snap.bomb.status === 'planted' || snap.bomb.status === 'dropped')
    ) {
      this.bombMesh.visible = true;
      this.bombMesh.position.set(snap.bomb.pos.x, snap.bomb.pos.y, snap.bomb.pos.z);
      this.bombLedMat.color.setHex(
        this.bombBlinkTimer > 0
          ? 0xff5555
          : snap.bomb.status === 'planted'
            ? 0x660000
            : 0xf59e0b
      );
    } else {
      this.bombMesh.visible = false;
    }

    // 5. Flying Grenades
    const activeGIds = new Set<string>();
    for (const g of snap.grenades) {
      activeGIds.add(g.id);
      let m = this.grenadeMeshes.get(g.id);
      if (!m) {
        const col =
          g.type === 'smoke'
            ? 0x94a3b8
            : g.type === 'flash'
              ? 0xfef08a
              : g.type === 'molotov'
                ? 0xf97316
                : 0xef4444;
        m = new THREE.Mesh(
          new THREE.CylinderGeometry(0.052, 0.052, 0.14, 10),
          new THREE.MeshStandardMaterial({
            color: col,
            emissive: col,
            emissiveIntensity: 0.45,
            roughness: 0.4,
            metalness: 0.45,
          })
        );
        m.castShadow = true;
        this.dynamicGroup.add(m);
        this.grenadeMeshes.set(g.id, m);
      }
      m.position.set(g.pos.x, g.pos.y, g.pos.z);
      m.rotation.x += dt * 7;
      m.rotation.z += dt * 5;
    }
    for (const [id, m] of Array.from(this.grenadeMeshes.entries())) {
      if (!activeGIds.has(id)) {
        this.dynamicGroup.remove(m);
        this.disposeObject3D(m);
        this.grenadeMeshes.delete(id);
      }
    }

    // 6. Volumetric Smoke Clouds
    const activeSmIds = new Set<string>();
    for (const s of snap.smokes) {
      activeSmIds.add(s.id);
      let grp = this.smokeMeshes.get(s.id);
      if (!grp) {
        grp = new THREE.Group();
        const smokeMat = new THREE.MeshStandardMaterial({
          color: 0x8795a4,
          roughness: 1.0,
          transparent: true,
          opacity: 0.95,
        });
        const offsets = [
          [0, 0, 0, 0.86],
          [1.4, -0.2, 0.6, 0.66],
          [-1.3, 0.1, -0.7, 0.68],
          [0.4, 0.95, -1.0, 0.64],
          [-0.7, 0.75, 1.2, 0.64],
        ];
        for (const [ox, oy, oz, radScale] of offsets) {
          const puff = new THREE.Mesh(
            new THREE.DodecahedronGeometry(s.radius * radScale, 1),
            smokeMat
          );
          puff.position.set(ox, oy, oz);
          grp.add(puff);
        }
        this.dynamicGroup.add(grp);
        this.smokeMeshes.set(s.id, grp);
      }
      grp.position.set(s.pos.x, s.pos.y, s.pos.z);
      const fade = Math.min(1, s.remaining / 2.5);
      grp.scale.setScalar(0.35 + 0.65 * fade);
      grp.rotation.y += dt * 0.15;
    }
    for (const [id, grp] of Array.from(this.smokeMeshes.entries())) {
      if (!activeSmIds.has(id)) {
        this.dynamicGroup.remove(grp);
        this.disposeObject3D(grp);
        this.smokeMeshes.delete(id);
      }
    }

    // 7. Molotov Fire Pools (emissive glow triggers crisp Bloom!)
    const activeMolIds = new Set<string>();
    for (const mol of snap.molotovs) {
      activeMolIds.add(mol.id);
      let grp = this.molotovMeshes.get(mol.id);
      if (!grp) {
        grp = new THREE.Group();
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(mol.radius, mol.radius, 0.08, 18),
          new THREE.MeshBasicMaterial({
            color: 0xff7b1a,
            transparent: true,
            opacity: 0.78,
          })
        );
        disc.position.y = 0.05;
        grp.add(disc);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          const flame = new THREE.Mesh(
            new THREE.ConeGeometry(0.32, 1.05, 6),
            new THREE.MeshBasicMaterial({
              color: i % 2 === 0 ? 0xff922b : 0xfef08a,
              transparent: true,
              opacity: 0.85,
            })
          );
          flame.position.set(
            Math.cos(a) * mol.radius * 0.55,
            0.52,
            Math.sin(a) * mol.radius * 0.55
          );
          grp.add(flame);
        }
        const fireLight = new THREE.PointLight(0xff7b24, 24, 14);
        fireLight.position.y = 0.85;
        grp.add(fireLight);
        this.dynamicGroup.add(grp);
        this.molotovMeshes.set(mol.id, grp);
      }
      grp.position.set(mol.pos.x, mol.pos.y, mol.pos.z);
      grp.rotation.y += dt * 2.8;
    }
    for (const [id, grp] of Array.from(this.molotovMeshes.entries())) {
      if (!activeMolIds.has(id)) {
        this.dynamicGroup.remove(grp);
        this.disposeObject3D(grp);
        this.molotovMeshes.delete(id);
      }
    }

    // 8. Step Particles, Floor-Bouncing Brass Shell Casings, Expanding Dust/Mist Plumes, Tracers & Dust
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.dynamicGroup.remove(p.mesh);
        this.disposeObject3D(p.mesh);
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.isShell) {
          const sup = this.currentMapDef
            ? findGroundSupport(
                this.currentMapDef,
                p.mesh.position.x,
                p.mesh.position.y + 0.2,
                p.mesh.position.z,
                0.08,
                0.2
              )
            : null;
          const floorY = (sup ? sup.groundY : 0) + 0.025;
          if (p.mesh.position.y < floorY) {
            p.mesh.position.y = floorY;
            if (!p.shellBounced && Math.abs(p.vel.y) > 0.7) {
              p.shellBounced = true;
              this.onShellBounceCb?.({
                x: p.mesh.position.x,
                y: floorY,
                z: p.mesh.position.z,
              });
            }
            p.vel.y *= -0.42;
            p.vel.x *= 0.62;
            p.vel.z *= 0.62;
            if (p.angVel) p.angVel.multiplyScalar(0.55);
          }
        }
        if (p.angVel) {
          p.mesh.rotation.x += p.angVel.x * dt;
          p.mesh.rotation.y += p.angVel.y * dt;
          p.mesh.rotation.z += p.angVel.z * dt;
        } else if (p.growRate) {
          const age = 1 - p.life / p.maxLife;
          p.mesh.scale.setScalar(0.8 + age * p.growRate);
          if (p.mesh instanceof THREE.Mesh && p.mesh.material instanceof THREE.MeshBasicMaterial) {
            p.mesh.material.opacity = Math.max(0, (1 - age) * 0.42);
          }
        } else {
          p.mesh.scale.setScalar(Math.max(0.1, p.life / p.maxLife));
        }
      }
    }
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.dynamicGroup.remove(tr.line);
        this.disposeObject3D(tr.line);
        this.tracers.splice(i, 1);
      }
    }
    this.animateDust(this.dustPoints, dt);

    this.executeRender(dt);
  }

  private executeRender(dt: number): void {
    const nowSec = performance.now() * 0.001;
    this.chromaticPulse = Math.max(0, this.chromaticPulse - dt * 2.4);
    this.suppressionPulse = Math.max(0, this.suppressionPulse - dt * 2.2);
    this.concussionPulse = Math.max(0, this.concussionPulse - dt * 0.55);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 3.8);
    for (const skyMat of this.activeSkyMaterials) {
      skyMat.uniforms.uTime.value = nowSec;
    }
    for (const wMat of this.menuWaterMaterials) {
      wMat.uniforms.uTime.value = nowSec;
    }
    if (!this.inMenuStage) {
      for (const wMat of this.activeWaterMaterials) {
        wMat.uniforms.uTime.value = nowSec;
      }
      for (const anim of this.activeMapAnimations) {
        anim.update(nowSec, dt);
      }
    }
    if (this.gradePass) {
      const u = this.gradePass.uniforms;
      u.uTime.value = nowSec;
      u.uExposure.value = this.inMenuStage ? 1.05 : this.currentExposure;
      u.uChromatic.value = this.chromaticPulse;
      u.uSuppression.value = this.inMenuStage ? 0 : this.suppressionPulse;
      u.uConcussion.value = this.inMenuStage ? 0 : this.concussionPulse;
      u.uAdsAmount.value = this.inMenuStage ? 0 : this.currentAdsForShader;
      u.uLowHp.value = this.inMenuStage ? 0 : this.currentLowHpForShader;
      u.uSunColor.value.copy(this.currentSunColor);

      // Project 3D Sun Direction onto 2D screen for Volumetric God-Rays & Anamorphic Lens Flare!
      const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const sunDot = camFwd.dot(this.currentSunDir);
      if (!this.inMenuStage && sunDot > 0.12) {
        const sunWorld = this.camera.position
          .clone()
          .addScaledVector(this.currentSunDir, 120);
        sunWorld.project(this.camera);
        u.uSunScreenPos.value.set(sunWorld.x * 0.5 + 0.5, sunWorld.y * 0.5 + 0.5);
        u.uSunStrength.value = Math.min(1.0, (sunDot - 0.12) * 1.45);
      } else {
        u.uSunStrength.value = 0.0;
      }
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public projectToScreen(pos: Vec3): { x: number; y: number; visible: boolean } {
    const v = new THREE.Vector3(pos.x, pos.y, pos.z);
    v.project(this.camera);
    const visible = v.z >= -1 && v.z <= 1;
    const x = (v.x * 0.5 + 0.5) * this.renderer.domElement.clientWidth;
    const y = (-v.y * 0.5 + 0.5) * this.renderer.domElement.clientHeight;
    return { x, y, visible };
  }
}
