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
  getPlayerEyePosition,
  MATCH_RULES,
  raycastWorldWithWallbangs,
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

        // Sun-lit bright cloud tops & soft azure cloud underbellies!
        float rimLit = clamp(0.65 + 0.45 * sunCos + (n2 - 0.45) * 0.5, 0.45, 1.25);
        vec3 cloudShaded = mix(uHorizon * 0.88, uCloudColor * 1.08, rimLit);
        sky = mix(sky, cloudShaded, cloud * 0.88);
      }

      gl_FragColor = vec4(sky, 1.0);
    }
  `,
};

/**
 * DEADSHIFT v8 — Black Ops Hollywood Cinematic Film Post-Processing Shader
 * - 3x3 Contrast-Adaptive Micro-Sharpening (CAS) in the focal zone
 * - Physical ADS Peripheral Depth-of-Field (Optical Bokeh Focus Blur around optic!)
 * - Real-Time Volumetric Sun God-Rays & Horizontal Anamorphic Cinema Lens Flare
 * - Ballistic Suppression Edge Pulse, Low-HP Thriller Desaturation & 1.2% 35mm Film Texture
 * - ACES Filmic Contrast & Cool-Steel / Warm-Amber Split-Toning!
 */
const CinematicFilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChromatic: { value: 0 },
    uSuppression: { value: 0 },
    uAdsAmount: { value: 0 },
    uLowHp: { value: 0 },
    uVignette: { value: 0.22 },
    uSunScreenPos: { value: new THREE.Vector2(0.7, 0.8) },
    uSunStrength: { value: 0.0 },
    uSunColor: { value: new THREE.Color('#ffe8c4') },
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
    uniform float uChromatic;
    uniform float uSuppression;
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

      // Subtle optical corner aberration + hit/suppression chromatic kick
      float caAmt = 0.0014 * dist + (uChromatic * 0.015 + uSuppression * 0.009);
      vec2 shift = center * caAmt;
      vec3 col = vec3(
        texture2D(tDiffuse, vUv + shift).r,
        texture2D(tDiffuse, vUv).g,
        texture2D(tDiffuse, vUv - shift).b
      );

      // Physical ADS Bokeh Peripheral Depth-of-Field + Ballistic Suppression Edge Blur!
      float edgeMask = smoothstep(0.22, 0.64, dist);
      float blurAmount = (uAdsAmount * 2.4 + uSuppression * 3.8) * edgeMask;
      if (blurAmount > 0.08) {
        vec2 o = uTexelSize * blurAmount * 1.45;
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
        col = mix(col, bokeh, clamp(edgeMask * (uAdsAmount * 0.62 + uSuppression * 0.72), 0.0, 0.85));
      } else {
        // 3x3 Contrast-Adaptive Micro-Sharpening (CAS) in focal center
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexelSize.y)).rgb;
        vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexelSize.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(uTexelSize.x, 0.0)).rgb;
        vec3 w = texture2D(tDiffuse, vUv - vec2(uTexelSize.x, 0.0)).rgb;
        vec3 blur = (n + s + e + w) * 0.25;
        col = clamp(col + (col - blur) * 0.34, 0.0, 10.0);
      }

      // Real-Time Volumetric Sun God-Rays & Horizontal Anamorphic Cinema Lens Flare!
      if (uSunStrength > 0.01) {
        vec2 toSun = vUv - uSunScreenPos;
        float sunDist = length(toSun * vec2(1.77, 1.0));
        // Soft radial crepuscular light-shaft bloom
        float rays = 0.0;
        vec2 rayStep = (uSunScreenPos - vUv) * 0.075;
        vec2 sampleUv = vUv;
        for (int i = 0; i < 6; i++) {
          sampleUv += rayStep;
          vec3 sc = texture2D(tDiffuse, clamp(sampleUv, 0.002, 0.998)).rgb;
          float bright = smoothstep(0.75, 1.45, dot(sc, vec3(0.3, 0.59, 0.11)));
          rays += bright * (1.0 - float(i) * 0.13);
        }
        rays /= 6.0;
        float halo = exp(-sunDist * 2.6) * 0.26;
        // Sleek horizontal Anamorphic Blue-Gold Cinema Lens Flare Streak!
        float streakY = exp(-abs(vUv.y - uSunScreenPos.y) * 58.0);
        float streakX = exp(-abs(vUv.x - uSunScreenPos.x) * 2.2);
        vec3 anamorphic = mix(vec3(0.42, 0.76, 1.0), uSunColor, 0.48) * streakY * streakX * 0.32;
        col += (uSunColor * (halo + rays * 0.22 * exp(-sunDist * 1.15)) + anamorphic) * uSunStrength;
      }

      // Hollywood Black-Ops Filmic Contrast + Steel-Shadow / Warm-Amber Highlight Split-Toning
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      float sat = mix(1.16, 0.62, uLowHp * 0.85);
      col = mix(vec3(luma), col, sat);
      col = mix(col, acesFilm(col * 1.08), 0.38);
      col = clamp((col - 0.45) * 1.14 + 0.47, 0.0, 10.0);

      vec3 shadowTint = vec3(0.93, 0.98, 1.07);
      vec3 highTint = vec3(1.06, 1.01, 0.94);
      col *= mix(shadowTint, highTint, smoothstep(0.14, 0.78, luma));

      // Ultra-fine organic 35mm cinema micro-grain (subtle 1.2% weighted in mid-shadows!)
      float grain = (filmHash(vUv * 950.0 + fract(uTime * 17.3)) - 0.5) * 0.022;
      col += grain * (1.0 - smoothstep(0.55, 0.95, luma));

      // Dynamic cinema optical vignette + crimson low-HP adrenaline rim
      float totalVig = uVignette + uAdsAmount * 0.14 + uSuppression * 0.28 + uLowHp * 0.24;
      float vig = smoothstep(0.95, 0.28, dist * (1.0 + totalVig));
      col *= mix(1.0 - totalVig, 1.0, vig);
      if (uLowHp > 0.05) {
        float bloodEdge = smoothstep(0.32, 0.78, dist) * uLowHp;
        col = mix(col, vec3(0.52, 0.03, 0.04), bloodEdge * 0.42);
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
  private cameraShake = 0;
  private currentAdsForShader = 0;
  private currentLowHpForShader = 0;
  private currentSunDir = new THREE.Vector3(0.5, 0.72, 0.45).normalize();
  private currentSunColor = new THREE.Color('#ffecc7');

  // Scene roots (Match World vs AAA Menu Staging Bay)
  private mapGroup = new THREE.Group();
  private dynamicGroup = new THREE.Group();
  private decalsGroup = new THREE.Group();
  private menuStageGroup = new THREE.Group();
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
  private decalGeo = new THREE.PlaneGeometry(0.11, 0.11);
  private bloodDecalGeo = new THREE.PlaneGeometry(1.0, 1.0);
  private bloodMistGeo = new THREE.SphereGeometry(0.16, 7, 6);
  private muzzleSmokeGeo = new THREE.SphereGeometry(0.055, 6, 6);
  private sparkMetalGeo = new THREE.BoxGeometry(0.028, 0.028, 0.07);
  private sparkDebrisGeo = new THREE.BoxGeometry(0.042, 0.042, 0.042);
  private bloodGeoSmall = new THREE.SphereGeometry(0.038, 5, 5);
  private bloodGeoLarge = new THREE.SphereGeometry(0.062, 6, 5);
  private bloodMatDark = new THREE.MeshBasicMaterial({ color: 0x991b1b });
  private bloodMatBright = new THREE.MeshBasicMaterial({ color: 0xdc2626 });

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

    // Dedicated short-range Viewmodel PBR Rim & Key-Fill Rig (illuminates ONLY the 0.36x first-person weapon, zero wall wash!)
    this.vmKeyFillLight = new THREE.PointLight(0xfff1dc, 1.45, 1.05, 1.6);
    this.vmKeyFillLight.position.set(0.28, 0.22, -0.06);
    this.camera.add(this.vmKeyFillLight);

    this.vmRimLight = new THREE.PointLight(0x7dd3fc, 1.15, 0.95, 1.6);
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
  // FORTNITE-STYLE SUNLIT 3D SKY-ISLAND SQUAD LOBBY + 3D LOCKER WORKBENCH
  // ===========================================================================
  private buildMenuStagingBay(): void {
    const g = this.menuStageGroup;
    this.menuHoloRings = [];

    // 1. Vibrant Fortnite Sunlit Sky Dome + Turquoise Ocean Horizon
    const lobbyTheme: MapTheme = {
      skyZenith: '#0284c7',
      skyHorizon: '#7dd3fc',
      skyGround: '#bae6fd',
      sunColor: '#fffbeb',
      sunDir: { x: 0.48, y: 0.72, z: 0.48 },
      sunIntensity: 3.1,
      hemiSky: '#bae6fd',
      hemiGround: '#fde68a',
      hemiIntensity: 1.55,
      bounceColor: '#fef08a',
      bounceIntensity: 0.75,
      fogColor: '#9ddafb',
      fogDensity: 0.0018,
      cloudColor: '#ffffff',
      cloudCoverage: 0.48,
      vista: 'coast',
      accentPrimary: '#f59e0b',
      accentSecondary: '#38bdf8',
    };
    g.add(this.createSkyDomeMesh(lobbyTheme));

    // Sparkling animated GLSL turquoise ocean & stylized distant island cliffs!
    const seaMat = this.mats.createWaterMaterial('#0ea5e9', '#0369a1', 0.16);
    this.menuWaterMaterials.push(seaMat);
    const sea = new THREE.Mesh(new THREE.CircleGeometry(170, 40), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -1.35;
    g.add(sea);

    for (const [ix, iz, r, h, col] of [
      [-26, -38, 12, 16, 0x38a169],
      [28, -42, 15, 21, 0x2f855a],
      [0, -56, 22, 26, 0x64748b],
      [-42, -22, 10, 12, 0xd69e2e],
    ] as Array<[number, number, number, number, number]>) {
      const peak = new THREE.Mesh(
        new THREE.ConeGeometry(r, h, 7),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.85, flatShading: true })
      );
      peak.position.set(ix, h * 0.42 - 1.5, iz);
      g.add(peak);
    }

    // 2. Stylized Sunlit Sky-Island Plaza Terrace & Classical Arches
    const deckMat = this.mats.createSurfaceMaterial('concrete', '#efe7d6', 5, 5, true);
    const islandTop = new THREE.Mesh(new THREE.CylinderGeometry(8.8, 7.6, 0.55, 36), deckMat);
    islandTop.position.set(-1.2, -0.28, -0.6);
    islandTop.receiveShadow = true;
    g.add(islandTop);

    const islandRim = new THREE.Mesh(
      new THREE.TorusGeometry(8.75, 0.14, 10, 48),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35, metalness: 0.65 })
    );
    islandRim.rotation.x = Math.PI / 2;
    islandRim.position.set(-1.2, 0.01, -0.6);
    g.add(islandRim);

    // Scenic Twin Background Archways + Lush Multi-Frond Palm Trees (pure Fortnite Lobby Island vibe!)
    const menuPropCtx = { mats: this.mats, waterMats: this.menuWaterMaterials, animated: [] };
    g.add(
      buildDetailedMapProp(
        { kind: 'archway', pos: { x: 0, y: 0, z: -3.8 }, scale: 1.25, color: '#f59e0b' },
        lobbyTheme,
        menuPropCtx
      )
    );
    g.add(
      buildDetailedMapProp(
        { kind: 'palm_tree', pos: { x: -3.9, y: 0, z: -3.4 }, scale: 1.1 },
        lobbyTheme,
        menuPropCtx
      )
    );
    g.add(
      buildDetailedMapProp(
        { kind: 'palm_tree', pos: { x: 3.6, y: 0, z: -3.2 }, scale: 1.15 },
        lobbyTheme,
        menuPropCtx
      )
    );

    // 3. THREE FORTNITE HOLOGRAPHIC SQUAD PODIUMS (Center Hero + Left Squadmate + Right Squadmate!)
    const podiumConfigs = [
      { pos: this.podiumCoords[0], rad: 0.86, h: 0.1, glow: 0xfbbf24 },
      { pos: this.podiumCoords[1], rad: 0.72, h: 0.07, glow: 0x38bdf8 },
      { pos: this.podiumCoords[2], rad: 0.72, h: 0.07, glow: 0x38bdf8 },
    ];
    for (const pc of podiumConfigs) {
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(pc.rad, pc.rad * 1.08, pc.h, 32),
        new THREE.MeshStandardMaterial({
          color: 0x1e293b,
          roughness: 0.32,
          metalness: 0.78,
        })
      );
      base.position.set(pc.pos.x, pc.h * 0.5, pc.pos.z);
      base.receiveShadow = true;
      g.add(base);

      const holoRing = new THREE.Mesh(
        new THREE.RingGeometry(pc.rad * 0.88, pc.rad * 0.98, 36),
        new THREE.MeshBasicMaterial({ color: pc.glow, side: THREE.DoubleSide })
      );
      holoRing.rotation.x = -Math.PI / 2;
      holoRing.position.set(pc.pos.x, pc.h + 0.005, pc.pos.z);
      g.add(holoRing);

      const outerOrbit = new THREE.Mesh(
        new THREE.RingGeometry(pc.rad * 1.12, pc.rad * 1.16, 24, 1, 0, Math.PI * 1.45),
        new THREE.MeshBasicMaterial({
          color: pc.glow,
          transparent: true,
          opacity: 0.78,
          side: THREE.DoubleSide,
        })
      );
      outerOrbit.rotation.x = -Math.PI / 2;
      outerOrbit.position.set(pc.pos.x, pc.h + 0.015, pc.pos.z);
      this.menuHoloRings.push(outerOrbit);
      g.add(outerOrbit);
    }

    // Background tactical supply props
    this.menuPropsGroup = new THREE.Group();
    g.add(this.menuPropsGroup);

    // 4. Crisp Sunlit + Sky-Bounce Studio Lighting on all 3 Squad Podiums!
    const hemi = new THREE.HemisphereLight(0xbbe6ff, 0xfde68a, 1.45);
    g.add(hemi);

    const sunLight = new THREE.DirectionalLight(0xfff7ed, 2.85);
    sunLight.position.set(5.5, 9.5, 6.2);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.left = -8;
    sunLight.shadow.camera.right = 6;
    sunLight.shadow.camera.top = 6;
    sunLight.shadow.camera.bottom = -4;
    sunLight.shadow.bias = -0.0002;
    sunLight.shadow.normalBias = 0.04;
    g.add(sunLight);

    const cyanRim = new THREE.DirectionalLight(0x38bdf8, 1.15);
    cyanRim.position.set(-5.0, 4.5, -5.5);
    g.add(cyanRim);

    // 5. Dedicated 3D LOCKER / GUNSMITH HOLO-PEDESTAL (at X = -5.2)
    const benchBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.32, 0.86, 28),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.72 })
    );
    benchBase.position.set(-5.2, 0.43, -0.4);
    benchBase.receiveShadow = true;
    benchBase.castShadow = true;
    const benchRing = new THREE.Mesh(
      new THREE.RingGeometry(1.02, 1.12, 36),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    benchRing.rotation.x = -Math.PI / 2;
    benchRing.position.set(-5.2, 0.865, -0.4);
    g.add(benchBase, benchRing);

    this.menuGunsmithPivot.position.set(-5.2, 1.24, -0.4);
    g.add(this.menuGunsmithPivot);

    const gsSpot = new THREE.PointLight(0xffffff, 14, 7);
    gsSpot.position.set(-4.3, 2.3, 1.2);
    g.add(gsSpot);

    this.menuDustPoints = this.createDustParticles(160, {
      minX: -7,
      maxX: 4,
      minY: 0.2,
      maxY: 4.2,
      minZ: -3.5,
      maxZ: 3.0,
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
      this.scene.background = new THREE.Color('#38bdf8');
      this.scene.fog = new THREE.FogExp2('#9ddafb', 0.0018);
      this.camera.fov = 48; // Crisp Fortnite 3-podium Squad Lobby framing!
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
        a1.position.set(1.68, 0, -0.82);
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
      // Center & scale weapon cleanly so suppressor-to-buttstock fits comfortably between side panels even at 1280px!
      const isLongSniper = gunsmithSlot === 1 && loadout.primary === 'longshot';
      const isCompactSmg = gunsmithSlot === 1 && loadout.primary === 'vector9';
      const scale =
        gunsmithSlot === 2
          ? 2.15
          : gunsmithSlot >= 4
            ? 2.8
            : isLongSniper
              ? 0.94
              : isCompactSmg
                ? 1.24
                : 1.08;
      this.menuGunsmithModel.root.scale.setScalar(scale);
      const centerShiftX =
        gunsmithSlot === 1
          ? isLongSniper
            ? 0.14
            : isCompactSmg
              ? 0.14
              : 0.24
          : gunsmithSlot === 2
            ? 0.06
            : 0;
      this.menuGunsmithModel.root.position.set(centerShiftX, 0, 0);
      // Rotate broadside toward camera (X-axis = barrel length)
      this.menuGunsmithModel.root.rotation.y = Math.PI / 2;
      this.menuGunsmithPivot.add(this.menuGunsmithModel.root);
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

  /** Returns 2D projected screen coordinates right above each of the 3 Fortnite Squad Podiums! */
  public getSquadPodiumScreenPositions(): Array<{ x: number; y: number; visible: boolean }> {
    return this.podiumCoords.map((p, idx) =>
      this.projectToScreen({
        x: p.x,
        y: p.y + (idx === 0 ? 1.92 : 1.88),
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

    // Smooth interactive rotation + attachment swap spring on Gunsmith Workbench
    this.menuGunsmithSwapPunch = Math.max(0, this.menuGunsmithSwapPunch - dt * 4.5);
    const punchScale = 1 + Math.sin(this.menuGunsmithSwapPunch * Math.PI) * 0.06;
    this.menuGunsmithPivot.scale.setScalar(punchScale);
    this.menuGunsmithPivot.rotation.y = this.menuGunsmithYaw + Math.sin(t * 0.4) * 0.04;
    this.menuGunsmithPivot.rotation.x = this.menuGunsmithPitch;
    this.menuGunsmithPivot.position.y = 1.25 + Math.sin(t * 1.3) * 0.012;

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

  // ===========================================================================
  // MATCH MAP LOADING (VALORANT STUDIO ARCHITECTURE, HIGH CONTRAST & 360° VISTAS)
  // ===========================================================================
  public loadMap(map: MapDefinition): void {
    // Clean up previous map sky/water shader refs & animations (keep index 0 sky for menuStageGroup!)
    if (this.activeSkyMaterials.length > 1) {
      this.activeSkyMaterials.length = 1;
    }
    this.activeWaterMaterials = [];
    this.activeMapAnimations = [];

    while (this.mapGroup.children.length > 0) {
      const ch = this.mapGroup.children[0];
      this.mapGroup.remove(ch);
      this.disposeObject3D(ch);
    }
    this.dustPoints = null;
    this.clearDynamicEntities();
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

    // 4. Map Accent Lights
    for (const l of map.lights) {
      const pt = new THREE.PointLight(
        new THREE.Color(l.color),
        l.intensity * 0.72,
        l.distance,
        1.55
      );
      pt.position.set(l.pos.x, l.pos.y, l.pos.z);
      this.mapGroup.add(pt);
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
        this.spawnBloodParticles(ev.pos, ev.dir, ev.headshot, ev.damage);
      } else if (ev.type === 'he_explode' || ev.type === 'bomb_exploded') {
        this.spawnExplosionParticles(ev.pos, ev.type === 'bomb_exploded' ? 2.4 : 1.0);
        this.chromaticPulse = Math.max(this.chromaticPulse, 0.95);
        this.cameraShake = Math.max(this.cameraShake, ev.type === 'bomb_exploded' ? 0.95 : 0.65);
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
    const maxDecals = this.quality === 'ultra' ? 80 : this.quality === 'high' ? 40 : 20;
    const mat =
      material === 'metal' || material === 'steel_stairs'
        ? this.mats.bulletHoleMetal
        : material === 'wood'
          ? this.mats.bulletHoleWood
          : this.mats.bulletHoleConcrete;
    const decal = new THREE.Mesh(this.decalGeo, mat);
    decal.position.set(
      pos.x + normal.x * 0.008,
      pos.y + normal.y * 0.008,
      pos.z + normal.z * 0.008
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

  private spawnImpactParticles(
    pos: Vec3,
    normal: Vec3,
    material: SurfaceMaterial,
    wallbang: boolean
  ): void {
    const isMetal = material === 'metal' || material === 'steel_stairs';
    const color =
      material === 'wood'
        ? 0xa47949
        : isMetal
          ? 0xffd269
          : material === 'drywall'
            ? 0xd6d8d2
            : 0x9aa4b0;
    const count = wallbang ? 9 : isMetal ? 8 : 6;
    const sharedGeo = isMetal ? this.sparkMetalGeo : this.sparkDebrisGeo;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(
        sharedGeo,
        new THREE.MeshBasicMaterial({ color })
      );
      mesh.position.set(pos.x, pos.y, pos.z);
      const vel = new THREE.Vector3(
        normal.x * 2.8 + (Math.random() - 0.5) * 4.0,
        normal.y * 2.8 + Math.random() * 3.0,
        normal.z * 2.8 + (Math.random() - 0.5) * 4.0
      );
      this.dynamicGroup.add(mesh);
      this.particles.push({ mesh, vel, life: 0.38, maxLife: 0.38, gravity: 11.5 });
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
   * 3-Layer Visceral Ballistic Blood FX:
   * 1) Directional High-Velocity Arterial Blood Spray along bullet exit vector
   * 2) Translucent Expanding Dark-Crimson Aerosol Mist Plume (dramatic on Headshots!)
   * 3) Persistent World Floor & Wall Exit Blood Splatter Decals (reverse-raycast behind victim!)
   */
  private spawnBloodParticles(
    pos: Vec3,
    dir: Vec3 = { x: 0, y: 0.1, z: -1 },
    headshot = false,
    damage = 35
  ): void {
    const heavy = headshot || damage >= 65;
    const dropCount = headshot ? 28 : heavy ? 22 : 16;
    const geo = headshot ? this.bloodGeoLarge : this.bloodGeoSmall;
    const mat = headshot ? this.bloodMatBright : this.bloodMatDark;

    // 1. Directional arterial blood droplets spraying out exit vector + entry back-spray!
    for (let i = 0; i < dropCount; i++) {
      const mesh = new THREE.Mesh(geo, i % 3 === 0 ? this.bloodMatBright : mat);
      mesh.position.set(pos.x, pos.y, pos.z);
      const isExitJet = i < dropCount * 0.72;
      const speed = isExitJet ? (headshot ? 6.8 : 4.8) : 2.2;
      const spread = headshot ? 2.6 : 1.9;
      const vel = new THREE.Vector3(
        (isExitJet ? dir.x * speed : -dir.x * speed * 0.5) + (Math.random() - 0.5) * spread,
        (isExitJet ? dir.y * speed : 0.6) + Math.random() * (headshot ? 3.8 : 2.2),
        (isExitJet ? dir.z * speed : -dir.z * speed * 0.5) + (Math.random() - 0.5) * spread
      );
      this.dynamicGroup.add(mesh);
      this.particles.push({ mesh, vel, life: 0.55, maxLife: 0.55, gravity: 13.5 });
    }

    // 2. Expanding Crimson Arterial Mist Puffs (makes hits feel immediately visceral!)
    const mistCount = headshot ? 7 : 4;
    for (let m = 0; m < mistCount; m++) {
      const mistMat = new THREE.MeshBasicMaterial({
        color: m % 2 === 0 ? 0x991b1b : 0x7f1d1d,
        transparent: true,
        opacity: headshot ? 0.56 : 0.42,
        depthWrite: false,
      });
      const mist = new THREE.Mesh(this.bloodMistGeo, mistMat);
      mist.scale.setScalar(headshot ? 1.35 : 0.95);
      mist.position.set(
        pos.x + (Math.random() - 0.5) * 0.18,
        pos.y + (Math.random() - 0.5) * 0.18,
        pos.z + (Math.random() - 0.5) * 0.18
      );
      const vel = new THREE.Vector3(
        dir.x * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.9,
        0.35 + Math.random() * 0.75,
        dir.z * (1.2 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.9
      );
      this.dynamicGroup.add(mist);
      this.particles.push({ mesh: mist, vel, life: 0.48, maxLife: 0.48, gravity: 0.9 });
    }

    // 3. Persistent World Floor & Wall Blood Splatter Decals!
    this.spawnBloodSplatterDecals(pos, dir, headshot);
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
      const hideForScopeOverlay = Boolean(usesScopeOverlay && viewer.adsAmount > 0.72);
      this.viewmodelRoot.visible = viewer.alive && !hideForScopeOverlay;

      const aimDir = aimDirection(
        activeYaw + viewer.recoilYaw,
        activePitch + viewer.recoilPitch
      );
      const frontRay = raycastWorldWithWallbangs(this.currentMapBoxes, eye, aimDir, 48, 0);

      if (this.viewmodelRoot.visible) {
        this.rebuildViewmodel(viewer.activeSlot, viewer.loadout, viewer.team);
        const vm = this.currentViewmodel!;

        // Decay rotational mouse-look wrist lag & landing spring smoothly
        this.swayRotX += (0 - this.swayRotX) * Math.min(1, dt * 13);
        this.swayRotY += (0 - this.swayRotY) * Math.min(1, dt * 13);
        if (!this.prevOnGround && viewer.onGround) {
          this.jumpSpringY = -0.026;
        } else if (this.prevOnGround && !viewer.onGround && viewer.vel.y > 1) {
          this.jumpSpringY = 0.018;
        }
        this.prevOnGround = viewer.onGround;
        this.jumpSpringY += (0 - this.jumpSpringY) * Math.min(1, dt * 11);

        // Cancel Weapon Inspect immediately if firing, ADS, sprinting, or reloading
        if (
          viewer.adsAmount > 0.05 ||
          viewer.reloadTimer > 0 ||
          viewer.isSprinting ||
          this.viewmodelRecoilKick > 0.01
        ) {
          this.inspectTimer = 0;
        } else if (this.inspectTimer > 0) {
          this.inspectTimer = Math.max(0, this.inspectTimer - dt);
        }

        // Per-class ergonomic Valorant/CS2 shouldered weapon stance + subtle inward bore convergence!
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
        const adsZ = wStats.opticType === 'tactical_2x' ? -0.27 : -0.29;
        const hipBlend = Math.max(0, 1 - viewer.adsAmount);
        // Zero sway/bob/breathing offset at full ADS (adsAmount = 1) so 3D reticle matches exact shot center!
        const adsStabilize = hipBlend * hipBlend;

        const speed = Math.hypot(viewer.vel.x, viewer.vel.z);
        const t = performance.now() * 0.001;
        const bobFreq = viewer.isSprinting ? 11.2 : 8.4;
        const bobScale =
          viewer.onGround && speed > 0.5 ? adsStabilize * (viewer.isSprinting ? 0.013 : 0.0082) : 0;
        const breathY = Math.sin(t * 2.0) * 0.002 * adsStabilize;

        let posX = hipX * hipBlend + this.swayX * adsStabilize;
        let posY =
          hipY * hipBlend +
          adsY * viewer.adsAmount +
          (this.swayY + this.jumpSpringY) * adsStabilize +
          breathY;
        const wallPullback =
          frontRay.stopDist < 0.55 ? (0.55 - frontRay.stopDist) * 0.22 * hipBlend : 0;
        let posZ = hipZ * hipBlend + adsZ * viewer.adsAmount + wallPullback;

        // Subtle natural inward bore convergence & tactical cant at hipfire (0.0 at full ADS!)
        let rotX = (isKnifeHold ? 0.06 : 0.014) * hipBlend + this.swayRotX * adsStabilize;
        let rotY = (isKnifeHold ? 0.14 : 0.028) * hipBlend + this.swayRotY * adsStabilize;
        let rotZ = (isKnifeHold ? -0.08 : -0.026) * hipBlend;

        // Crisp Equip Draw-from-Holster & Readiness Settle
        if (viewer.equipTimer > 0) {
          const eqFrac = Math.min(1, viewer.equipTimer / 0.45);
          const ease = eqFrac * eqFrac;
          posY -= ease * 0.15;
          posZ += ease * 0.06;
          rotX -= ease * 0.48;
          rotZ += ease * 0.25;
        }

        // Tactical Low-Ready / High-Ready Sprint Carry
        if (viewer.isSprinting) {
          if (isPistolHold || isKnifeHold) {
            posY -= 0.03;
            posX -= 0.025;
            rotX = 0.22;
            rotY = 0.18;
          } else {
            posY -= 0.072;
            posX -= 0.048;
            rotX = -0.28;
            rotY = 0.52;
            rotZ = 0.16;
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
            // Stage 1 (0..0.18): Cant weapon 24° left exposing magwell & left hand grabs mag
            // Stage 2 (0.18..0.46): Left hand pulls real 3D magazine straight down out of magwell!
            // Stage 3 (0.46..0.74): Fresh 3D magazine slides up & slaps home into magwell with upward impulse!
            // Stage 4 (0.74..1.00): Left hand reaches charging handle / slide, racks bolt back & snaps forward!
            const cantIn = smooth(0.0, 0.16, p);
            const cantOut = 1 - smooth(0.84, 1.0, p);
            const cant = cantIn * cantOut;

            // Physical seat-slap impulse at p = 0.73 and bolt-rack kick at p = 0.86!
            const slapPulse = Math.exp(-Math.pow((p - 0.73) / 0.038, 2));
            const rackPulse = Math.exp(-Math.pow((p - 0.87) / 0.042, 2));

            posX -= cant * 0.042;
            posY += cant * 0.044 + slapPulse * 0.026 - rackPulse * 0.012;
            posZ += rackPulse * 0.022;
            rotZ += cant * (vm.reloadStyle === 'mag_pistol' ? 0.48 : 0.44);
            rotY += cant * 0.24;
            rotX += cant * 0.11 + slapPulse * 0.09 - rackPulse * 0.08;

            // Animate detachable 3D magazine clearly inside viewport!
            if (vm.magazinePart) {
              let magDrop = 0;
              let magFwd = 0;
              if (p >= 0.16 && p < 0.46) {
                const outT = smooth(0.16, 0.43, p);
                magDrop = -0.145 * outT;
                magFwd = (vm.reloadStyle === 'mag_pistol' ? 0.035 : -0.042) * outT;
              } else if (p >= 0.46 && p < 0.74) {
                const inT = 1 - smooth(0.47, 0.72, p);
                magDrop = -0.145 * inT;
                magFwd = (vm.reloadStyle === 'mag_pistol' ? 0.035 : -0.042) * inT;
              }
              vm.magazinePart.position.set(
                vm.magazineBasePos.x - Math.abs(magDrop) * 0.12,
                vm.magazineBasePos.y + magDrop,
                vm.magazineBasePos.z + magFwd
              );
              vm.magazinePart.visible = !(p > 0.43 && p < 0.48);
            }

            // Animate Left Support Hand gripping the detached 3D magazine -> charging handle -> forend!
            if (vm.leftHandGroup) {
              const base = vm.leftHandBasePos;
              const target = base.clone();
              if (p < 0.75) {
                const toMag = smooth(0.0, 0.15, p);
                const dropY =
                  p < 0.46
                    ? -0.145 * smooth(0.16, 0.43, p)
                    : -0.145 * (1 - smooth(0.47, 0.72, p));
                const magPos = new THREE.Vector3(
                  vm.magGrabPos.x - 0.018,
                  vm.magGrabPos.y + dropY,
                  vm.magGrabPos.z - 0.02
                );
                target.lerp(magPos, toMag);
              } else {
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

            // Rack reciprocating bolt / pistol slide at Stage 4 (p = 0.80..0.94)!
            if (vm.animatedPart && p >= 0.8 && p <= 0.95) {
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
        rig.root.rotation.x = Math.PI / 2;
        rig.root.position.y = p.pos.y + 0.17;
        continue;
      }
      rig.root.rotation.x = 0;

      // Sync real held 3D weapon & attachments
      syncOperatorWeapon(rig, p.activeSlot, p.loadout, this.mats, p.isSprinting, this.assets);

      // Update live skeletal mocap Idle/Walk/Run + crouch/lean/pitch + 3s Spawn-Protection Aura!
      const horiz = Math.hypot(p.vel.x, p.vel.z);
      updateOperatorPose(rig, {
        dt,
        speed: horiz,
        isSprinting: p.isSprinting,
        onGround: p.onGround,
        crouchAmount: p.crouchAmount,
        leanAmount: p.leanAmount,
        pitch: p.pitch,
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

    // 8. Step Particles, Shell Casings, Tracers & Dust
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
        if (p.isShell && p.mesh.position.y < 0.04) {
          p.mesh.position.y = 0.04;
          p.vel.y *= -0.35;
          p.vel.x *= 0.6;
          p.vel.z *= 0.6;
        }
        if (p.angVel) {
          p.mesh.rotation.x += p.angVel.x * dt;
          p.mesh.rotation.y += p.angVel.y * dt;
          p.mesh.rotation.z += p.angVel.z * dt;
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
      u.uChromatic.value = this.chromaticPulse;
      u.uSuppression.value = this.inMenuStage ? 0 : this.suppressionPulse;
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
