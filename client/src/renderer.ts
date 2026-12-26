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
  type PlayerLoadout,
  type PlayerState,
  type SimEvent,
  type SurfaceMaterial,
  type TeamId,
  type Vec3,
  type WorldSnapshot,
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

/** Custom Tactical Cinematic Color Grading + Vignette + Subtle Film Grain + Hit Chromatic Pulse */
const TacticalGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uChromatic: { value: 0 },
    uVignette: { value: 0.34 },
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
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 center = vUv - 0.5;
      float dist = length(center);

      // Subtle chromatic aberration on explosions / damage
      vec2 shift = center * uChromatic * 0.018;
      float r = texture2D(tDiffuse, vUv + shift).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - shift).b;
      vec3 col = vec3(r, g, b);

      // Subtle AAA tactical split-tone (cool steel shadows, warm tungsten highlights)
      float luma = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = vec3(0.94, 0.98, 1.05);
      vec3 highTint = vec3(1.04, 1.01, 0.96);
      col *= mix(shadowTint, highTint, smoothstep(0.15, 0.8, luma));

      // Crisp micro-contrast S-curve
      col = clamp((col - 0.5) * 1.06 + 0.5, 0.0, 10.0);

      // Subtle optical edge vignette
      float vig = smoothstep(0.88, 0.25, dist * (1.0 + uVignette));
      col *= mix(1.0 - uVignette, 1.0, vig);

      // Ultra-fine cinema sensor grain
      float grain = (rand(vUv * 512.0 + fract(uTime * 17.3)) - 0.5) * 0.022;
      col += grain;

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
  private swayX = 0;
  private swayY = 0;
  private laserDotMesh: THREE.Mesh;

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
    this.scene.background = new THREE.Color('#090e15');
    this.scene.fog = new THREE.FogExp2('#0b1119', 0.011);

    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.018,
      155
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
    this.renderer.toneMappingExposure = 1.24;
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
    this.swayX = Math.max(-0.032, Math.min(0.032, this.swayX - dx * 0.00018));
    this.swayY = Math.max(-0.028, Math.min(0.028, this.swayY + dy * 0.00016));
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
      this.quality === 'ultra' ? 0.36 : 0.28,
      0.4,
      0.86
    );
    composer.addPass(bloom);
    this.bloomPass = bloom;

    const grade = new ShaderPass(TacticalGradeShader);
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
      const pr = this.renderer.getPixelRatio();
      this.smaaPass?.setSize(Math.round(w * pr), Math.round(h * pr));
    }
  }

  // ===========================================================================
  // AAA LIVE 3D MENU STAGING BAY (HERO OPERATOR + 3D GUNSMITH WORKBENCH)
  // ===========================================================================
  private buildMenuStagingBay(): void {
    const g = this.menuStageGroup;

    // 1. Concrete Industrial Hangar Shell (moody dark formwork concrete + damp reflective floor)
    const floorMat = this.mats.createSurfaceMaterial('concrete', '#49515c', 6, 6, true);
    const wallMat = this.mats.createSurfaceMaterial('concrete', '#2e343c', 5, 2, false);
    const pillarMat = this.mats.createSurfaceMaterial('concrete', '#3d454f', 1, 3, false);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(22, 0.4, 16), floorMat);
    floor.position.set(-2, -0.2, 0);
    floor.receiveShadow = true;
    g.add(floor);

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(22, 7.5, 0.5), wallMat);
    backWall.position.set(-2, 3.6, -4.4);
    backWall.receiveShadow = true;
    g.add(backWall);

    const sideWallL = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.5, 16), wallMat);
    sideWallL.position.set(-10.5, 3.6, 0);
    sideWallL.receiveShadow = true;
    g.add(sideWallL);

    const sideWallR = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.5, 16), wallMat);
    sideWallR.position.set(6.5, 3.6, 0);
    sideWallR.receiveShadow = true;
    g.add(sideWallR);

    // Structural concrete columns & overhead steel I-beams + hazard floor markings
    for (const px of [-7.5, -2.6, 2.8]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.75, 7.5, 0.75), pillarMat);
      col.position.set(px, 3.6, -3.7);
      col.castShadow = true;
      col.receiveShadow = true;
      g.add(col);
    }
    const girder = new THREE.Mesh(new THREE.BoxGeometry(20, 0.34, 0.42), this.mats.anodizedDark);
    girder.position.set(-2, 5.2, -1.8);
    g.add(girder);

    // Operator staging concrete plinth with hazard edge
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.26, 0.09, 24),
      this.mats.anodizedDark
    );
    plinth.position.set(0.62, 0.045, 0.0);
    plinth.receiveShadow = true;
    const plinthRing = new THREE.Mesh(
      new THREE.RingGeometry(1.1, 1.18, 32),
      this.mats.hazardMat
    );
    plinthRing.rotation.x = -Math.PI / 2;
    plinthRing.position.set(0.62, 0.093, 0.0);
    g.add(plinth, plinthRing);

    // Background tactical weapon crates & concrete stairs silhouette for authentic WERK 04 atmosphere!
    this.menuPropsGroup = new THREE.Group();
    const crateMat = this.mats.createSurfaceMaterial('wood', '#8d6a43', 1, 1, false);
    const c1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 1.0), crateMat);
    c1.position.set(2.55, 0.48, -1.6);
    c1.rotation.y = -0.35;
    c1.castShadow = true;
    c1.receiveShadow = true;
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.85), crateMat);
    c2.position.set(2.8, 1.3, -1.7);
    c2.rotation.y = 0.2;
    c2.castShadow = true;
    this.menuPropsGroup.add(c1, c2);
    g.add(this.menuPropsGroup);

    // Background industrial concrete staircase ascending along the back wall!
    for (let i = 0; i < 12; i++) {
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.22, 0.42),
        pillarMat
      );
      step.position.set(-1.3 + i * 0.28, 0.11 + i * 0.24, -3.1);
      step.castShadow = true;
      step.receiveShadow = true;
      g.add(step);
    }

    // 2. Dramatic Three-Point Industrial Lighting on Hero Operator
    const hemi = new THREE.HemisphereLight(0x7ca2cc, 0x1a2028, 0.72);
    g.add(hemi);

    // Warm overhead hero key spotlight (casts crisp acne-free shadow of Operator onto concrete!)
    const heroKey = new THREE.SpotLight(0xffe4bc, 78, 16, 0.52, 0.58, 1.4);
    heroKey.position.set(1.65, 4.7, 2.75);
    heroKey.target.position.set(0.62, 1.15, 0);
    heroKey.castShadow = true;
    heroKey.shadow.mapSize.set(2048, 2048);
    heroKey.shadow.bias = -0.0002;
    heroKey.shadow.normalBias = 0.05;
    g.add(heroKey, heroKey.target);

    // Subtle front fill to highlight MOLLE vest, rifle receiver & goggles cleanly
    const heroFill = new THREE.PointLight(0xbcd9f5, 8.5, 8);
    heroFill.position.set(-0.35, 1.75, 2.3);
    g.add(heroFill);

    // Cool tactical ice-cyan rim light carving out helmet & shoulder silhouette!
    const heroRim = new THREE.SpotLight(0x38bdf8, 56, 14, 0.62, 0.6, 1.4);
    heroRim.position.set(-1.5, 3.2, -2.5);
    heroRim.target.position.set(0.62, 1.25, 0);
    g.add(heroRim, heroRim.target);

    // Overhead glowing industrial lamp fixture + soft Volumetric Light Cone!
    const lampFixture = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.08, 0.24),
      new THREE.MeshBasicMaterial({ color: 0xffe4bc })
    );
    lampFixture.position.set(0.62, 4.95, 0);
    const volCone = this.createVolumetricCone(2.6, 5.0, 0xffe0b0, 0.055);
    volCone.position.set(0.62, 2.5, 0);
    g.add(lampFixture, volCone);

    // 3. Dedicated 3D STEEL GUNSMITH WORKBENCH (at X = -5.2)
    const benchMat = this.mats.createSurfaceMaterial('metal', '#434d58', 2, 1, false);
    const benchTop = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 1.25), benchMat);
    benchTop.position.set(-5.2, 0.88, -0.4);
    benchTop.receiveShadow = true;
    benchTop.castShadow = true;
    g.add(benchTop);

    for (const lx of [-6.35, -4.05]) {
      for (const lz of [-0.95, 0.15]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.88, 0.09), this.mats.anodizedDark);
        leg.position.set(lx, 0.44, lz);
        leg.castShadow = true;
        g.add(leg);
      }
    }
    // Tactical rubber gunsmith mat on workbench
    const matPad = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.015, 0.8), this.mats.rubberMatte);
    matPad.position.set(-5.2, 0.935, -0.4);
    matPad.receiveShadow = true;
    g.add(matPad);

    // Gunsmith weapon inspection pivot (rotatable 360°!)
    this.menuGunsmithPivot.position.set(-5.2, 1.24, -0.4);
    g.add(this.menuGunsmithPivot);

    // Studio key + warm tungsten bevel edge + cool cyan rim light over workbench
    const gsKey = new THREE.SpotLight(0xfff0d6, 54, 10, 0.6, 0.5, 1.4);
    gsKey.position.set(-4.1, 3.1, 1.6);
    gsKey.target.position.set(-5.2, 1.2, -0.4);
    gsKey.castShadow = true;
    gsKey.shadow.mapSize.set(1024, 1024);
    gsKey.shadow.bias = -0.0002;
    gsKey.shadow.normalBias = 0.048;
    const gsRim = new THREE.PointLight(0x38bdf8, 18, 7);
    gsRim.position.set(-6.5, 2.0, -1.6);
    const gsWarmFill = new THREE.PointLight(0xffcf8c, 12, 6);
    gsWarmFill.position.set(-3.8, 1.45, 1.1);
    const gsBar = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.06, 0.14),
      new THREE.MeshBasicMaterial({ color: 0xdbeafe })
    );
    gsBar.position.set(-5.2, 2.9, -0.4);
    const gsCone = this.createVolumetricCone(1.8, 2.4, 0xc8e4ff, 0.045);
    gsCone.position.set(-5.2, 1.75, -0.4);
    g.add(gsKey, gsKey.target, gsRim, gsWarmFill, gsBar, gsCone);

    // 4. Floating atmospheric dust particles in the Staging Bay
    this.menuDustPoints = this.createDustParticles(260, { minX: -8, maxX: 4, minY: 0.2, maxY: 4.8, minZ: -3.5, maxZ: 3.5 });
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
      this.camera.fov = 46; // Cinematic medium telephoto lens for AAA shooter menu!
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

    // 3. Hot-swap Menu Hero Operator & match rigs once Soldier.glb finishes streaming
    if (this.assets.soldier) {
      if (this.menuHeroOperator && !this.menuHeroOperator.isSkinnedGlb) {
        this.menuStageGroup.remove(this.menuHeroOperator.root);
        this.disposeObject3D(this.menuHeroOperator.root);
        this.menuHeroOperator = null;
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

    // 1. Real Rigged Hero Operator standing on staging plinth in athletic 3/4 stance!
    if (!this.menuHeroOperator) {
      this.menuHeroOperator = createDetailedOperator(
        this.menuHeroTeam,
        this.mats,
        this.assets
      );
      this.menuHeroOperator.root.position.set(0.62, 0.09, 0);
      applyMenuHeroStance(this.menuHeroOperator);
      this.menuStageGroup.add(this.menuHeroOperator.root);
    }
    syncOperatorWeapon(this.menuHeroOperator, 1, loadout, this.mats, false, this.assets, true);

    // 2. 3D Gunsmith Workbench Weapon Model
    const key =
      gunsmithSlot === 1
        ? `1:${loadout.primary}:${JSON.stringify(loadout.primaryAttachments)}:${this.assets.boltRifle ? 1 : 0}`
        : gunsmithSlot === 2
          ? `2:${loadout.secondary}:${JSON.stringify(loadout.secondaryAttachments)}:${this.assets.servicePistol ? 1 : 0}`
          : `${gunsmithSlot}:${loadout.grenades[gunsmithSlot === 4 ? 0 : 1]}`;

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

  public renderMenuFrame(dt: number): void {
    const t = performance.now() * 0.001;

    // Live skeletal Idle breathing animation on Hero Operator!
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

    // Smooth interactive rotation + attachment swap spring on Gunsmith Workbench
    this.menuGunsmithSwapPunch = Math.max(0, this.menuGunsmithSwapPunch - dt * 4.5);
    const punchScale = 1 + Math.sin(this.menuGunsmithSwapPunch * Math.PI) * 0.06;
    this.menuGunsmithPivot.scale.setScalar(punchScale);
    this.menuGunsmithPivot.rotation.y = this.menuGunsmithYaw + Math.sin(t * 0.4) * 0.04;
    this.menuGunsmithPivot.rotation.x = this.menuGunsmithPitch;
    this.menuGunsmithPivot.position.y = 1.25 + Math.sin(t * 1.3) * 0.012;

    // Smooth camera transitions between Operator Hero / 3D Gunsmith Workbench / Career
    let targetPos: THREE.Vector3;
    let targetLook: THREE.Vector3;
    if (this.menuCameraMode === 'gunsmith') {
      const zDist = 2.42 * this.menuGunsmithZoom;
      targetPos = new THREE.Vector3(-5.15, 1.46, -0.4 + zDist);
      targetLook = new THREE.Vector3(-5.15, 1.24, -0.4);
    } else if (this.menuCameraMode === 'career') {
      targetPos = new THREE.Vector3(1.85, 1.62, 2.35);
      targetLook = new THREE.Vector3(0.42, 1.36, -0.1);
    } else {
      // Hero Play tab: Operator right-of-center, space left for Mode Selector!
      targetPos = new THREE.Vector3(
        0.02 + Math.sin(t * 0.35) * 0.08,
        1.48 + Math.cos(t * 0.42) * 0.03,
        3.12
      );
      targetLook = new THREE.Vector3(0.24, 1.16, 0.0);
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
  // MATCH MAP LOADING (WERK 04 & TESTBAHN 04 WITH MAXIMUM PBR & ATMOSPHERE)
  // ===========================================================================
  public loadMap(map: MapDefinition): void {
    while (this.mapGroup.children.length > 0) {
      const ch = this.mapGroup.children[0];
      this.mapGroup.remove(ch);
      this.disposeObject3D(ch);
    }
    this.dustPoints = null;
    this.clearDynamicEntities();
    this.currentMapBoxes = [...map.boxes, ...expandStairsToBoxes(map.stairs)];

    // High-contrast atmospheric night-shift lighting + real-time soft moonlight shadows!
    const hemi = new THREE.HemisphereLight(0x98b8dc, 0x343c47, 1.18);
    this.mapGroup.add(hemi);

    const shadowRes = this.quality === 'ultra' ? 2048 : 1024;
    const moonDir = new THREE.DirectionalLight(0xb2d2f8, 1.25);
    moonDir.position.set(22, 42, 26);
    moonDir.castShadow = true;
    moonDir.shadow.mapSize.set(shadowRes, shadowRes);
    moonDir.shadow.camera.near = 5;
    moonDir.shadow.camera.far = 110;
    const d = 34;
    moonDir.shadow.camera.left = -d;
    moonDir.shadow.camera.right = d;
    moonDir.shadow.camera.top = d;
    moonDir.shadow.camera.bottom = -d;
    moonDir.shadow.bias = -0.00025;
    moonDir.shadow.normalBias = 0.035;
    this.mapGroup.add(moonDir);

    // Moon disc high in twilight sky
    const moonMesh = new THREE.Mesh(
      new THREE.SphereGeometry(2.8, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xdbeafe })
    );
    moonMesh.position.set(42, 64, 48);
    this.mapGroup.add(moonMesh);

    // 1. All Map Boxes with full 512px PBR Albedo + Normal + Roughness Maps & Shadows!
    for (const b of map.boxes) {
      const sx = b.max.x - b.min.x;
      const sy = b.max.y - b.min.y;
      const sz = b.max.z - b.min.z;
      const repX = Math.max(1, Math.round(Math.max(sx, sz) / 3.4));
      const repY = Math.max(1, Math.round(Math.max(sy, Math.min(sx, sz)) / 3.4));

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

      // Subtle beveled coping cap on parapets + hazard warning bands on structural pillars!
      if (b.tag === 'railing') {
        const trim = new THREE.Mesh(
          new THREE.BoxGeometry(sx + 0.05, 0.07, sz + 0.05),
          this.mats.anodizedSlate
        );
        trim.position.set(mesh.position.x, b.max.y + 0.015, mesh.position.z);
        trim.receiveShadow = true;
        this.mapGroup.add(trim);
      } else if (b.tag === 'pillar') {
        const band = new THREE.Mesh(
          new THREE.BoxGeometry(sx + 0.03, 0.24, sz + 0.03),
          this.mats.hazardMat
        );
        band.position.set(mesh.position.x, b.min.y + 1.15, mesh.position.z);
        this.mapGroup.add(band);
      }
    }

    // 2. All 4 Staircases with PBR steps, nosing strips, stringers & industrial steel railings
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
        s.material === 'steel_stairs'
          ? this.mats.hazardMat
          : this.mats.anodizedSlate;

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
        }
      }

      // Steel handrails + vertical stanchion posts
      const lenZ = s.maxZ - s.minZ;
      const riseY = s.yEnd - s.yStart;
      const diagLen = Math.hypot(lenZ, riseY);
      const slopeAngle = Math.atan2(riseY, lenZ) * (s.ascendDir === 1 ? -1 : 1);
      for (const rx of [s.minX + 0.08, s.maxX - 0.08]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(0.065, 0.065, diagLen),
          this.mats.gunmetal
        );
        rail.position.set(rx, (s.yStart + s.yEnd) / 2 + 0.98, (s.minZ + s.maxZ) / 2);
        rail.rotation.x = slopeAngle;
        rail.castShadow = true;
        this.mapGroup.add(rail);

        for (let p = 0; p <= 3; p++) {
          const frac = p / 3;
          const pz = s.minZ + frac * lenZ;
          const py =
            s.ascendDir === 1
              ? s.yStart + frac * riseY
              : s.yEnd - frac * riseY;
          const post = new THREE.Mesh(
            new THREE.CylinderGeometry(0.026, 0.026, 0.98, 6),
            this.mats.anodizedDark
          );
          post.position.set(rx, py + 0.49, pz);
          this.mapGroup.add(post);
        }
      }
    }

    // 3. Bombsite Floor Stencils + Industrial Floodlight Tripods
    for (const site of map.bombsites) {
      const sw = site.max.x - site.min.x;
      const sd = site.max.z - site.min.z;
      const decalTex = this.makeFloorDecalTexture(`SITE ${site.id}`, '#f59e0b');
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(sw, sd),
        new THREE.MeshBasicMaterial({
          map: decalTex,
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
        })
      );
      plane.rotation.x = -Math.PI / 2;
      plane.position.set(site.center.x, site.center.y + 0.03, site.center.z);
      this.mapGroup.add(plane);
    }

    // 4. Industrial Lights + Glowing Fixtures + Volumetric Light Cones!
    for (const l of map.lights) {
      const pt = new THREE.PointLight(
        new THREE.Color(l.color),
        l.intensity * 1.05,
        l.distance,
        1.5
      );
      pt.position.set(l.pos.x, l.pos.y, l.pos.z);
      this.mapGroup.add(pt);

      // Emissive fixture bulb (picks up crisp UnrealBloom!)
      const col = new THREE.Color(l.color);
      const fixMat = new THREE.MeshBasicMaterial({
        color: col.clone().multiplyScalar(1.35),
      });
      const housingGeo =
        l.kind === 'fluorescent'
          ? new THREE.BoxGeometry(1.9, 0.14, 0.3)
          : new THREE.BoxGeometry(0.72, 0.24, 0.36);
      const housing = new THREE.Mesh(housingGeo, this.mats.anodizedDark);
      housing.position.set(l.pos.x, l.pos.y + 0.24, l.pos.z);
      const bulbGeo =
        l.kind === 'fluorescent'
          ? new THREE.BoxGeometry(1.75, 0.07, 0.18)
          : new THREE.BoxGeometry(0.58, 0.14, 0.26);
      const bulb = new THREE.Mesh(bulbGeo, fixMat);
      bulb.position.set(l.pos.x, l.pos.y + 0.15, l.pos.z);
      this.mapGroup.add(housing, bulb);

      // Subtle volumetric light cone hanging beneath floodlights & emergency lamps
      if (l.kind === 'floodlight' || l.kind === 'emergency') {
        const coneH = Math.min(4.2, Math.max(2.6, l.pos.y - (l.pos.y > 4.5 ? 4.4 : 0)));
        const cone = this.createVolumetricCone(2.1, coneH, col.getHex(), 0.042);
        cone.position.set(l.pos.x, l.pos.y - coneH * 0.5, l.pos.z);
        this.mapGroup.add(cone);
      }
    }

    // 5. Visual-Only Industrial Atmospheric Dressing (Pipes, Oil Drums — zero collision impact!)
    if (map.id === 'werk_04') {
      // Overhead steel conduit pipes along Ground Floor & 1st Floor ceilings
      for (const zPipe of [-14.2, -5.2, 10.6]) {
        const pipe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.08, 0.08, 34, 8),
          this.mats.gunmetal
        );
        pipe.rotation.z = Math.PI / 2;
        pipe.position.set(-4, 3.82, zPipe);
        this.mapGroup.add(pipe);
      }
      // Atmospheric floating concrete dust motes throughout WERK 04
      this.dustPoints = this.createDustParticles(420, {
        minX: -21,
        maxX: 22,
        minY: 0.4,
        maxY: 8.0,
        minZ: -21,
        maxZ: 21,
      });
      this.mapGroup.add(this.dustPoints);
    } else if (map.id === 'shooting_range') {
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
      this.dustPoints = this.createDustParticles(180, {
        minX: -14,
        maxX: 14,
        minY: 0.4,
        maxY: 5.5,
        minZ: -45,
        maxZ: 6,
      });
      this.mapGroup.add(this.dustPoints);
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

        const opticY = this.currentViewmodel?.opticCenterY ?? 0.068;
        const hipX = 0.215;
        const hipY = -0.21;
        const hipZ = -0.4;
        const adsY = -opticY;
        const adsZ = wStats.opticType === 'tactical_2x' ? -0.27 : -0.29;
        const hipBlend = Math.max(0, 1 - viewer.adsAmount);
        // Zero sway/bob/breathing offset at full ADS (adsAmount = 1) so 3D reticle matches exact shot center!
        const adsStabilize = hipBlend * hipBlend;

        const speed = Math.hypot(viewer.vel.x, viewer.vel.z);
        const t = performance.now() * 0.001;
        const bobScale =
          viewer.onGround && speed > 0.5 ? adsStabilize * 0.0095 : 0;
        const breathY = Math.sin(t * 2.1) * 0.0022 * adsStabilize;

        let posX = hipX * hipBlend + this.swayX * adsStabilize;
        let posY =
          hipY * hipBlend +
          adsY * viewer.adsAmount +
          this.swayY * adsStabilize +
          breathY;
        // Subtle barrel pullback if standing right against a concrete wall
        const wallPullback =
          frontRay.stopDist < 0.55 ? (0.55 - frontRay.stopDist) * 0.22 * hipBlend : 0;
        let posZ = hipZ * hipBlend + adsZ * viewer.adsAmount + wallPullback;

        let rotX = 0;
        let rotY = 0;
        let rotZ = 0;

        // Tactical low-ready Sprint carry
        if (viewer.isSprinting) {
          posY -= 0.085;
          posX -= 0.055;
          rotX = -0.34;
          rotY = 0.52;
          rotZ = 0.14;
        }
        // Multi-stage Reload tilt & mag dip animation
        if (viewer.reloadTimer > 0 && viewer.reloadDuration > 0) {
          const p = 1 - viewer.reloadTimer / viewer.reloadDuration;
          const dip = Math.sin(p * Math.PI);
          posY -= dip * 0.14;
          rotX = -dip * 0.42;
          rotZ = dip * 0.36;
        }

        const kickZ = this.viewmodelRecoilKick * (1 - viewer.adsAmount * 0.65);
        this.viewmodelRoot.position.set(
          posX + Math.cos(t * 8.5) * bobScale,
          posY + Math.abs(Math.sin(t * 8.5)) * bobScale - kickZ * 0.14,
          posZ + kickZ
        );
        this.viewmodelRoot.rotation.set(
          rotX + this.viewmodelRecoilKick * (1.35 - viewer.adsAmount * 0.75),
          rotY,
          rotZ
        );
        this.camera.updateMatrixWorld(true);

        // Animate mechanical reciprocating bolt / pistol slide / shotgun pump!
        if (this.currentViewmodel?.animatedPart) {
          const cycle = Math.sin((this.mechanicalCycleTimer / 0.16) * Math.PI);
          if (wStats.id === 'magnum') {
            this.currentViewmodel.animatedPart.rotation.z = cycle * (Math.PI / 3);
          } else {
            const travel = wStats.id === 'breacher' ? 0.075 : 0.042;
            this.currentViewmodel.animatedPart.position.z =
              this.currentViewmodel.animatedPartBaseZ + cycle * travel;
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
    this.chromaticPulse = Math.max(0, this.chromaticPulse - dt * 2.4);
    if (this.gradePass) {
      this.gradePass.uniforms.uTime.value = performance.now() * 0.001;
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
