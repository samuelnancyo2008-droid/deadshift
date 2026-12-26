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
  type VistaStyle,
  type WorldSnapshot,
  DEFAULT_LOADOUT,
} from '@deadshift/shared';
import { DeadshiftAssetLoader } from './assetLoader.js';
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

/** Fortnite / Valorant Crisp Color Grading + 3x3 Contrast-Adaptive Sharpening (CAS) — ZERO Film Grain! */
const TacticalGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChromatic: { value: 0 },
    uVignette: { value: 0.14 },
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
    uniform float uVignette;
    uniform vec2 uTexelSize;
    varying vec2 vUv;

    void main() {
      vec2 center = vUv - 0.5;
      float dist = length(center);

      // Hit / explosion chromatic pulse
      vec2 shift = center * uChromatic * 0.014;
      float r = texture2D(tDiffuse, vUv + shift).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - shift).b;
      vec3 col = vec3(r, g, b);

      // 3x3 Contrast-Adaptive Micro-Sharpening (CAS) for razor-sharp Valorant/Fortnite clarity
      vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, uTexelSize.y)).rgb;
      vec3 s = texture2D(tDiffuse, vUv - vec2(0.0, uTexelSize.y)).rgb;
      vec3 e = texture2D(tDiffuse, vUv + vec2(uTexelSize.x, 0.0)).rgb;
      vec3 w = texture2D(tDiffuse, vUv - vec2(uTexelSize.x, 0.0)).rgb;
      vec3 blur = (n + s + e + w) * 0.25;
      col = clamp(col + (col - blur) * 0.24, 0.0, 10.0);

      // Vibrant Fortnite / Valorant saturation & clean lifted midtones
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(luma), col, 1.14);
      col = clamp((col - 0.48) * 1.04 + 0.49, 0.0, 10.0);

      // Ultra-clean gentle optical edge framing (zero grain!)
      float vig = smoothstep(0.95, 0.3, dist * (1.0 + uVignette));
      col *= mix(1.0 - uVignette, 1.0, vig);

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
  private sparkMetalGeo = new THREE.BoxGeometry(0.028, 0.028, 0.07);
  private sparkDebrisGeo = new THREE.BoxGeometry(0.042, 0.042, 0.042);
  private bloodGeoSmall = new THREE.SphereGeometry(0.048, 5, 5);
  private bloodGeoLarge = new THREE.SphereGeometry(0.07, 5, 5);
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
    this.chromaticPulse = Math.max(this.chromaticPulse, 0.85);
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
        gtao.blendIntensity = 0.55;
        gtao.updateGtaoMaterial({
          radius: 0.36,
          distanceExponent: 1.8,
          thickness: 0.7,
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
      this.quality === 'ultra' ? 0.16 : 0.12,
      0.34,
      1.12
    );
    composer.addPass(bloom);
    this.bloomPass = bloom;

    const grade = new ShaderPass(TacticalGradeShader);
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

    // Sparkling surrounding turquoise ocean & stylized distant island cliffs!
    const sea = new THREE.Mesh(
      new THREE.CircleGeometry(170, 40),
      new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        roughness: 0.22,
        metalness: 0.18,
      })
    );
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

    // Scenic Twin Background Archways + Lush Palm Trees (pure Fortnite Lobby Island vibe!)
    g.add(this.buildMapProp({ kind: 'archway', pos: { x: 0, y: 0, z: -3.8 }, scale: 1.25, color: '#f59e0b' }));
    g.add(this.buildMapProp({ kind: 'palm_tree', pos: { x: -3.9, y: 0, z: -3.4 }, scale: 1.1 }));
    g.add(this.buildMapProp({ kind: 'palm_tree', pos: { x: 3.6, y: 0, z: -3.2 }, scale: 1.15 }));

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
  // MATCH MAP LOADING (ALL 6 FORTNITE/VALORANT MAPS + TESTBAHN 04)
  // ===========================================================================
  public loadMap(map: MapDefinition): void {
    // Clean up previous map sky shader refs (keep index 0 which belongs to menuStageGroup!)
    if (this.activeSkyMaterials.length > 1) {
      this.activeSkyMaterials.length = 1;
    }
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
      hemiGround: '#d6c2a5',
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

    // 1. Procedural Sky Dome with Animated Volumetric Clouds + 3D Horizon Vista!
    this.mapGroup.add(this.createSkyDomeMesh(theme));
    this.mapGroup.add(this.buildHorizonVista(theme.vista, theme));

    // 2. UE5 Lumen-inspired Dual-Hemisphere + Sun + Bounce Global Illumination (balanced for crisp tile & wall detail!)
    const hemi = new THREE.HemisphereLight(
      new THREE.Color(theme.hemiSky),
      new THREE.Color(theme.hemiGround),
      theme.hemiIntensity * 0.72
    );
    this.mapGroup.add(hemi);

    const shadowRes = this.quality === 'ultra' ? 4096 : 2048;
    const sunNorm = new THREE.Vector3(
      theme.sunDir.x,
      theme.sunDir.y,
      theme.sunDir.z
    ).normalize();
    const sunDirLight = new THREE.DirectionalLight(
      new THREE.Color(theme.sunColor),
      theme.sunIntensity * 0.68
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

    // Opposite-hemisphere indirect GI bounce light so indoor hallways & shaded walls stay bright & readable!
    const bounceLight = new THREE.DirectionalLight(
      new THREE.Color(theme.bounceColor),
      theme.bounceIntensity * 0.62
    );
    bounceLight.position.set(-sunNorm.x * 40, 24, -sunNorm.z * 40);
    this.mapGroup.add(bounceLight);

    // 3. All Map Boxes with Clean Stylized-PBR Materials, Accent Trims & Real 3D Crate Props!
    const accentTrimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme.accentPrimary),
      roughness: 0.42,
      metalness: 0.35,
    });

    for (const b of map.boxes) {
      const sx = b.max.x - b.min.x;
      const sy = b.max.y - b.min.y;
      const sz = b.max.z - b.min.z;
      const repX = Math.max(1, Math.round(Math.max(sx, sz) / 3.2));
      const repY = Math.max(1, Math.round(Math.max(sy, Math.min(sx, sz)) / 3.2));

      const mat = this.mats.createSurfaceMaterial(
        b.material,
        b.color,
        repX,
        repY,
        b.tag === 'floor'
      );
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
      mesh.position.set(
        (b.min.x + b.max.x) / 2,
        (b.min.y + b.max.y) / 2,
        (b.min.z + b.max.z) / 2
      );
      mesh.receiveShadow = true;
      mesh.castShadow = b.tag !== 'floor';
      this.mapGroup.add(mesh);

      if (b.tag === 'railing') {
        const trim = new THREE.Mesh(
          new THREE.BoxGeometry(sx + 0.05, 0.07, sz + 0.05),
          accentTrimMat
        );
        trim.position.set(mesh.position.x, b.max.y + 0.015, mesh.position.z);
        trim.receiveShadow = true;
        this.mapGroup.add(trim);
      } else if (b.tag === 'pillar') {
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(sx + 0.03, 0.22, sz + 0.03),
          accentTrimMat
        );
        band.position.set(mesh.position.x, b.min.y + 1.15, mesh.position.z);
        this.mapGroup.add(band);
      } else if (b.tag === 'crate' && this.assets.ammoBox && sy > 1.2) {
        // Place a real 3D Poly Haven military ammo box detail prop atop tactical crates!
        const ab = this.assets.ammoBox.clone();
        ab.scale.setScalar(1.35);
        ab.position.set(mesh.position.x, b.max.y, mesh.position.z);
        ab.rotation.y = (mesh.position.x + mesh.position.z) * 0.7;
        this.mapGroup.add(ab);
      }
    }

    // 4. All Staircases — FULL 3D STEPS, NOSINGS & DUAL HANDRAILS FOR BOTH Z-AXIS AND X-AXIS STAIRS!
    for (const s of map.stairs) {
      const n = Math.max(4, s.steps);
      const dy = (s.yEnd - s.yStart) / n;
      const stepMat = this.mats.createSurfaceMaterial(
        s.material,
        s.color,
        2,
        1,
        true
      );
      const noseMat =
        s.material === 'steel_stairs' ? accentTrimMat : this.mats.anodizedSlate;

      for (let i = 0; i < n; i++) {
        const f0 = i / n;
        const f1 = (i + 1) / n;
        const topY = s.yStart + (i + 1) * dy;
        const stepH = Math.max(0.18, dy * 1.35);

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

          const stepMesh = new THREE.Mesh(
            new THREE.BoxGeometry(sw, stepH, sd + 0.04),
            stepMat
          );
          stepMesh.position.set((s.minX + s.maxX) / 2, topY - stepH / 2, (z0 + z1) / 2);
          stepMesh.castShadow = true;
          stepMesh.receiveShadow = true;
          this.mapGroup.add(stepMesh);

          const nose = new THREE.Mesh(
            new THREE.BoxGeometry(sw * 0.96, 0.028, 0.055),
            noseMat
          );
          nose.position.set(
            (s.minX + s.maxX) / 2,
            topY + 0.006,
            s.ascendDir === 1 ? Math.min(z0, z1) + 0.03 : Math.max(z0, z1) - 0.03
          );
          this.mapGroup.add(nose);
        } else {
          // X-Axis Grand Staircases!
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

          const stepMesh = new THREE.Mesh(
            new THREE.BoxGeometry(sd + 0.04, stepH, sw),
            stepMat
          );
          stepMesh.position.set((x0 + x1) / 2, topY - stepH / 2, (s.minZ + s.maxZ) / 2);
          stepMesh.castShadow = true;
          stepMesh.receiveShadow = true;
          this.mapGroup.add(stepMesh);

          const nose = new THREE.Mesh(
            new THREE.BoxGeometry(0.055, 0.028, sw * 0.96),
            noseMat
          );
          nose.position.set(
            s.ascendDir === 1 ? Math.min(x0, x1) + 0.03 : Math.max(x0, x1) - 0.03,
            topY + 0.006,
            (s.minZ + s.maxZ) / 2
          );
          this.mapGroup.add(nose);
        }
      }

      // Sleek Handrails + Stanchion Posts for both Z and X stairs
      if (s.axis === 'z') {
        const lenZ = s.maxZ - s.minZ;
        const riseY = s.yEnd - s.yStart;
        const diagLen = Math.hypot(lenZ, riseY);
        const slopeAngle = Math.atan2(riseY, lenZ) * (s.ascendDir === 1 ? -1 : 1);
        for (const rx of [s.minX + 0.08, s.maxX - 0.08]) {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(0.065, 0.065, diagLen),
            this.mats.gunmetal
          );
          rail.position.set(rx, (s.yStart + s.yEnd) / 2 + 0.96, (s.minZ + s.maxZ) / 2);
          rail.rotation.x = slopeAngle;
          rail.castShadow = true;
          this.mapGroup.add(rail);
          for (let p = 0; p <= 3; p++) {
            const frac = p / 3;
            const pz = s.minZ + frac * lenZ;
            const py = s.ascendDir === 1 ? s.yStart + frac * riseY : s.yEnd - frac * riseY;
            const post = new THREE.Mesh(
              new THREE.CylinderGeometry(0.026, 0.026, 0.96, 6),
              this.mats.anodizedDark
            );
            post.position.set(rx, py + 0.48, pz);
            this.mapGroup.add(post);
          }
        }
      } else {
        const lenX = s.maxX - s.minX;
        const riseY = s.yEnd - s.yStart;
        const diagLen = Math.hypot(lenX, riseY);
        const slopeAngle = Math.atan2(riseY, lenX) * (s.ascendDir === 1 ? 1 : -1);
        for (const rz of [s.minZ + 0.08, s.maxZ - 0.08]) {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(diagLen, 0.065, 0.065),
            this.mats.gunmetal
          );
          rail.position.set((s.minX + s.maxX) / 2, (s.yStart + s.yEnd) / 2 + 0.96, rz);
          rail.rotation.z = slopeAngle;
          rail.castShadow = true;
          this.mapGroup.add(rail);
          for (let p = 0; p <= 3; p++) {
            const frac = p / 3;
            const px = s.minX + frac * lenX;
            const py = s.ascendDir === 1 ? s.yStart + frac * riseY : s.yEnd - frac * riseY;
            const post = new THREE.Mesh(
              new THREE.CylinderGeometry(0.026, 0.026, 0.96, 6),
              this.mats.anodizedDark
            );
            post.position.set(px, py + 0.48, rz);
            this.mapGroup.add(post);
          }
        }
      }
    }

    // 5. Bombsite Floor Stencils
    for (const site of map.bombsites) {
      const sw = site.max.x - site.min.x;
      const sd = site.max.z - site.min.z;
      const decalTex = this.makeFloorDecalTexture(
        `SITE ${site.id}`,
        site.id === 'A' ? theme.accentPrimary : theme.accentSecondary
      );
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(sw, sd),
        new THREE.MeshBasicMaterial({
          map: decalTex,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        })
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(site.center.x, site.center.y + 0.03, site.center.z);
      this.mapGroup.add(plane);
    }

    // 6. Map Accent Lights
    for (const l of map.lights) {
      const pt = new THREE.PointLight(
        new THREE.Color(l.color),
        l.intensity * 0.8,
        l.distance,
        1.5
      );
      pt.position.set(l.pos.x, l.pos.y, l.pos.z);
      this.mapGroup.add(pt);
    }

    // 7. Biome 3D Props (Trees, Sakura, Neon Billboards, Holo Beacons, Pools, Helipad, Archways!)
    if (map.props) {
      for (const prop of map.props) {
        this.mapGroup.add(this.buildMapProp(prop));
      }
    }

    // 8. Shooting Range Wallbang Station Signage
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

  /** Builds a surrounding 360° Stylized Fortnite/Valorant 3D Horizon World outside the map perimeter! */
  private buildHorizonVista(vista: VistaStyle, theme: MapTheme): THREE.Group {
    const g = new THREE.Group();
    if (vista === 'coast') {
      const ocean = new THREE.Mesh(
        new THREE.RingGeometry(25, 180, 48),
        new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.2, metalness: 0.16 })
      );
      ocean.rotation.x = -Math.PI / 2;
      ocean.position.y = -1.6;
      g.add(ocean);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const dist = 54 + (i % 3) * 18;
        const h = 14 + (i % 4) * 7;
        const cliff = new THREE.Mesh(
          new THREE.ConeGeometry(11 + (i % 3) * 4, h, 7),
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? 0x38a169 : 0xd6c7b2,
            roughness: 0.85,
            flatShading: true,
          })
        );
        cliff.position.set(Math.cos(a) * dist, h * 0.36 - 2, Math.sin(a) * dist);
        g.add(cliff);
      }
    } else if (vista === 'cyber_city') {
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2;
        const dist = 42 + (i % 3) * 16;
        const h = 24 + (i % 5) * 11;
        const w = 7 + (i % 3) * 3;
        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, w),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.65 })
        );
        tower.position.set(Math.cos(a) * dist, h * 0.4 - 4, Math.sin(a) * dist);
        g.add(tower);
        const neonCol = i % 2 === 0 ? 0x06b6d4 : 0xec4899;
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(w + 0.25, 0.9, w + 0.25),
          new THREE.MeshBasicMaterial({ color: neonCol })
        );
        strip.position.set(tower.position.x, tower.position.y + h * 0.36, tower.position.z);
        g.add(strip);
      }
    } else if (vista === 'alpine') {
      const snowField = new THREE.Mesh(
        new THREE.RingGeometry(25, 180, 40),
        new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 })
      );
      snowField.rotation.x = -Math.PI / 2;
      snowField.position.y = -1.2;
      g.add(snowField);
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const dist = 52 + (i % 3) * 18;
        const h = 26 + (i % 4) * 12;
        const mtn = new THREE.Mesh(
          new THREE.ConeGeometry(16 + (i % 3) * 5, h, 6),
          new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.82, flatShading: true })
        );
        mtn.position.set(Math.cos(a) * dist, h * 0.42 - 2, Math.sin(a) * dist);
        g.add(mtn);
      }
    } else if (vista === 'desert_oasis') {
      const dunes = new THREE.Mesh(
        new THREE.RingGeometry(25, 180, 40),
        new THREE.MeshStandardMaterial({ color: 0xe4be86, roughness: 0.88 })
      );
      dunes.rotation.x = -Math.PI / 2;
      dunes.position.y = -1.0;
      g.add(dunes);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.4;
        const dist = 58 + (i % 2) * 22;
        const h = 18 + (i % 3) * 8;
        const pyr = new THREE.Mesh(
          new THREE.ConeGeometry(15, h, 4),
          new THREE.MeshStandardMaterial({ color: 0xd9a05b, roughness: 0.8, flatShading: true })
        );
        pyr.position.set(Math.cos(a) * dist, h * 0.45 - 1.5, Math.sin(a) * dist);
        pyr.rotation.y = Math.PI / 4;
        g.add(pyr);
      }
    } else if (vista === 'skyline') {
      // Fluffy sea of clouds below the 420m penthouse + distant skyscraper spires!
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        const dist = 34 + (i % 4) * 16;
        const puff = new THREE.Mesh(
          new THREE.DodecahedronGeometry(9 + (i % 3) * 4, 1),
          new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 })
        );
        puff.scale.set(1.5, 0.48, 1.5);
        puff.position.set(Math.cos(a) * dist, -4.5 - (i % 3) * 1.5, Math.sin(a) * dist);
        g.add(puff);
      }
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.2;
        const dist = 62 + (i % 2) * 18;
        const h = 38 + (i % 3) * 14;
        const spire = new THREE.Mesh(
          new THREE.BoxGeometry(8, h, 8),
          new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.75 })
        );
        spire.position.set(Math.cos(a) * dist, h * 0.22 - 10, Math.sin(a) * dist);
        g.add(spire);
      }
    } else {
      const ground = new THREE.Mesh(
        new THREE.RingGeometry(25, 180, 36),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(theme.hemiGround),
          roughness: 0.9,
        })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.8;
      g.add(ground);
    }
    return g;
  }

  /** Builds vibrant Fortnite/Valorant 3D architectural & botanical props (visual-only, zero hitbox snag!) */
  private buildMapProp(prop: MapProp): THREE.Object3D {
    const g = new THREE.Group();
    const sc = prop.scale ?? 1;
    g.position.set(prop.pos.x, prop.pos.y, prop.pos.z);
    if (prop.rotY) g.rotation.y = prop.rotY;
    g.scale.setScalar(sc);

    if (prop.kind === 'palm_tree') {
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.85 });
      const leafMat = new THREE.MeshStandardMaterial({
        color: 0x16a34a,
        roughness: 0.65,
        side: THREE.DoubleSide,
      });
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Mesh(
          new THREE.CylinderGeometry(0.18 - i * 0.015, 0.21 - i * 0.015, 0.78, 8),
          trunkMat
        );
        seg.position.set(Math.sin(i * 0.22) * 0.22, 0.38 + i * 0.72, 0);
        seg.rotation.z = -0.06 * i;
        seg.castShadow = true;
        g.add(seg);
      }
      for (let f = 0; f < 7; f++) {
        const a = (f / 7) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.2, 5), leafMat);
        frond.scale.set(1, 1, 0.22);
        frond.position.set(0.3 + Math.cos(a) * 0.85, 4.55, Math.sin(a) * 0.85);
        frond.rotation.y = -a;
        frond.rotation.z = -1.12;
        frond.castShadow = true;
        g.add(frond);
      }
    } else if (prop.kind === 'sakura_tree') {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.28, 2.4, 8),
        new THREE.MeshStandardMaterial({ color: 0x4a3525, roughness: 0.88 })
      );
      trunk.position.y = 1.2;
      trunk.castShadow = true;
      g.add(trunk);
      const blossomMat = new THREE.MeshStandardMaterial({ color: 0xf9a8d4, roughness: 0.75 });
      for (const [bx, by, bz, br] of [
        [0, 3.1, 0, 1.35],
        [-0.85, 2.8, 0.4, 0.95],
        [0.85, 2.85, -0.35, 1.0],
        [0.2, 3.55, 0.65, 0.9],
      ]) {
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 1), blossomMat);
        crown.position.set(bx, by, bz);
        crown.castShadow = true;
        g.add(crown);
      }
    } else if (prop.kind === 'pine_tree') {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.26, 1.6, 8),
        new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 })
      );
      trunk.position.y = 0.8;
      g.add(trunk);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(1.45 - i * 0.32, 1.9, 8),
          new THREE.MeshStandardMaterial({ color: i === 2 ? 0xe2e8f0 : 0x0f766e, roughness: 0.8 })
        );
        cone.position.y = 2.0 + i * 1.15;
        cone.castShadow = true;
        g.add(cone);
      }
    } else if (prop.kind === 'neon_billboard') {
      const c1 = new THREE.Color(prop.color ?? '#06b6d4');
      const tex = this.makeSignTexture(prop.label ?? 'NEO // 04', prop.color ?? '#06b6d4');
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(5.2, 1.6, 0.16),
        this.mats.anodizedDark
      );
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(4.9, 1.35),
        new THREE.MeshBasicMaterial({ map: tex })
      );
      face.position.z = 0.1;
      const glowBar = new THREE.Mesh(
        new THREE.BoxGeometry(5.3, 0.08, 0.22),
        new THREE.MeshBasicMaterial({ color: c1 })
      );
      glowBar.position.y = 0.84;
      g.add(frame, face, glowBar);
    } else if (prop.kind === 'holo_beacon') {
      const col = new THREE.Color(prop.color ?? '#f59e0b');
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.35, 1.5, 32),
        new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0.8,
          side: THREE.DoubleSide,
        })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      const beam = this.createVolumetricCone(1.1, 4.8, col.getHex(), 0.06);
      beam.position.y = 2.4;
      const badgeTex = this.makeSignTexture(`SITE ${prop.label ?? 'A'}`, prop.color ?? '#f59e0b');
      const badge = new THREE.Mesh(
        new THREE.PlaneGeometry(1.5, 0.42),
        new THREE.MeshBasicMaterial({
          map: badgeTex,
          transparent: true,
          side: THREE.DoubleSide,
        })
      );
      badge.position.y = 3.5;
      g.add(ring, beam, badge);
    } else if (prop.kind === 'archway') {
      const archMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(prop.color ?? '#d97706'),
        roughness: 0.52,
        metalness: 0.25,
      });
      for (const px of [-2.2, 2.2]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.1, 0.65), archMat);
        col.position.set(px, 2.05, 0);
        col.castShadow = true;
        g.add(col);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.68, 0.85), archMat);
      lintel.position.y = 4.25;
      lintel.castShadow = true;
      g.add(lintel);
    } else if (prop.kind === 'water_pool') {
      const sz = prop.size ?? { x: 3, y: 0.08, z: 3 };
      const water = new THREE.Mesh(
        new THREE.BoxGeometry(sz.x, sz.y, sz.z),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(prop.color ?? '#06b6d4'),
          emissive: new THREE.Color(prop.color ?? '#06b6d4'),
          emissiveIntensity: 0.25,
          roughness: 0.1,
          metalness: 0.2,
        })
      );
      g.add(water);
    } else if (prop.kind === 'helipad') {
      const tex = this.makeFloorDecalTexture('H', prop.color ?? '#eab308');
      const pad = new THREE.Mesh(
        new THREE.CircleGeometry(4.4, 36),
        new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false })
      );
      pad.rotation.x = -Math.PI / 2;
      g.add(pad);
    } else if (prop.kind === 'awning') {
      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(3.4, 0.12, 1.45),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(prop.color ?? '#2563eb'),
          roughness: 0.75,
        })
      );
      canopy.rotation.x = 0.24;
      canopy.castShadow = true;
      g.add(canopy);
    } else if (prop.kind === 'radar_dish') {
      const dish = new THREE.Mesh(
        new THREE.SphereGeometry(2.1, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(prop.color ?? '#f8fafc'),
          roughness: 0.4,
          metalness: 0.35,
          side: THREE.DoubleSide,
        })
      );
      dish.rotation.x = -0.65;
      g.add(dish);
    }
    return g;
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
          if (!ev.suppressed && ev.weaponId !== 'knife') {
            this.muzzleFlashTimer = 0.045;
            this.muzzleFlashLight.intensity = ev.weaponId === 'longshot' ? 18 : 10;
            this.muzzleFlashMesh.visible = true;
            this.muzzleFlashMesh.rotation.set(
              Math.random() * 6,
              Math.random() * 6,
              Math.random() * 6
            );
          }
          // Eject spinning 3D brass shell casing from local firearm!
          if (ev.weaponId !== 'knife' && ev.weaponId !== 'magnum' && this.currentViewmodel) {
            this.spawnBrassShellCasing();
          }
        }
        if (ev.tracer) {
          this.spawnTracer(ev.origin, ev.endPoint);
        }
      } else if (ev.type === 'impact') {
        this.spawnImpactParticles(ev.pos, ev.normal, ev.material, ev.wallbang);
        this.spawnBulletDecal(ev.pos, ev.normal, ev.material);
      } else if (ev.type === 'blood') {
        this.spawnBloodParticles(ev.pos, ev.headshot);
      } else if (ev.type === 'he_explode' || ev.type === 'bomb_exploded') {
        this.spawnExplosionParticles(ev.pos, ev.type === 'bomb_exploded' ? 2.4 : 1.0);
        this.chromaticPulse = Math.max(this.chromaticPulse, 0.9);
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

  private spawnBloodParticles(pos: Vec3, headshot: boolean): void {
    const count = headshot ? 16 : 8;
    const geo = headshot ? this.bloodGeoLarge : this.bloodGeoSmall;
    const mat = headshot ? this.bloodMatBright : this.bloodMatDark;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos.x, pos.y, pos.z);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * (headshot ? 6.2 : 3.8),
        Math.random() * (headshot ? 4.6 : 2.6),
        (Math.random() - 0.5) * (headshot ? 6.2 : 3.8)
      );
      this.dynamicGroup.add(mesh);
      this.particles.push({ mesh, vel, life: 0.45, maxLife: 0.45, gravity: 12 });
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
      this.camera.rotation.y = activeYaw + viewer.recoilYaw;
      this.camera.rotation.x = Math.max(
        -1.48,
        Math.min(1.48, activePitch + viewer.recoilPitch)
      );
      this.camera.rotation.z = -viewer.leanAmount * MATCH_RULES.LEAN_TILT_RAD;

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

      // Update live skeletal mocap Idle/Walk/Run + crouch/lean/pitch!
      const horiz = Math.hypot(p.vel.x, p.vel.z);
      updateOperatorPose(rig, {
        dt,
        speed: horiz,
        isSprinting: p.isSprinting,
        onGround: p.onGround,
        crouchAmount: p.crouchAmount,
        leanAmount: p.leanAmount,
        pitch: p.pitch,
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
    for (const skyMat of this.activeSkyMaterials) {
      skyMat.uniforms.uTime.value = nowSec;
    }
    if (this.gradePass) {
      this.gradePass.uniforms.uTime.value = nowSec;
      this.gradePass.uniforms.uChromatic.value = this.chromaticPulse;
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
