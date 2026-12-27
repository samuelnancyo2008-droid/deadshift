import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface LoadedSoldierAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/** Resolve public asset relative to Vite BASE_URL so both '/' and '/deadshift/' (GitHub Pages) work identically */
export function resolveAssetUrl(relativePath: string): string {
  const base =
    (import.meta as unknown as { env?: Record<string, string | undefined> }).env
      ?.BASE_URL ?? './';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const cleanRel = relativePath.replace(/^\/+/, '');
  return `${normalizedBase}${cleanRel}`;
}

/**
 * Central async asset loader & cache for DEADSHIFT high-detail 3D PBR assets:
 * - Soldier.glb (Rigged Mixamo Spec-Ops soldier with Idle/Walk/Run skeletal clips)
 * - warehouse_1k.hdr (Poly Haven CC0 photoscanned abandoned factory HDRI)
 * - Complete 2K/1.5K PBR Firearm, Melee, Grenade & Tactical Attachment .glb/.gltf suite
 */
export class DeadshiftAssetLoader {
  private readonly gltfLoader = new GLTFLoader();
  private readonly rgbeLoader = new RGBELoader();

  public soldier: LoadedSoldierAsset | null = null;
  // Real 3D PBR Firearms & Melee
  public rifle: THREE.Group | null = null;
  public smg: THREE.Group | null = null;
  public pumpShotgun: THREE.Group | null = null;
  public battleRifle: THREE.Group | null = null;
  public revolver: THREE.Group | null = null;
  public combatKnife: THREE.Group | null = null;
  public servicePistol: THREE.Group | null = null;
  public boltRifle: THREE.Group | null = null;

  // Real 3D PBR Grenades
  public smokeGrenade: THREE.Group | null = null;
  public flashGrenade: THREE.Group | null = null;
  public fragGrenade: THREE.Group | null = null;
  public incendiaryGrenade: THREE.Group | null = null;

  // Real 3D PBR Attachments
  public suppressor: THREE.Group | null = null;
  public compensator: THREE.Group | null = null;
  public verticalGrip: THREE.Group | null = null;
  public angledGrip: THREE.Group | null = null;
  public laser: THREE.Group | null = null;

  // Menu Staging Bay Props & HDRI
  public woodenCrate: THREE.Group | null = null;
  public ammoBox: THREE.Group | null = null;
  public envTexture: THREE.Texture | null = null;
  public version = 0;

  private loadedCallbacks: Array<() => void> = [];
  private started = false;
  private cachedGeometries = new Set<THREE.BufferGeometry>();
  private cachedMaterials = new Set<THREE.Material>();

  private registerCachedAsset(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.geometry) this.cachedGeometries.add(obj.geometry);
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of list) {
          if (m) {
            if (m instanceof THREE.MeshStandardMaterial) {
              // Keep realistic PBR reflection levels so bright metallic GLBs never blow out to white/chrome
              m.envMapIntensity = Math.min(m.envMapIntensity ?? 1.0, 0.95);
              m.roughness = Math.max(0.28, Math.min(0.92, m.roughness));
            }
            this.cachedMaterials.add(m);
          }
        }
      }
    });
  }

  public isCachedGeometry(g: BufferGeometryLike): boolean {
    return this.cachedGeometries.has(g as THREE.BufferGeometry);
  }

  public isCachedMaterial(m: THREE.Material): boolean {
    return this.cachedMaterials.has(m);
  }

  public onAssetLoaded(cb: () => void): void {
    this.loadedCallbacks.push(cb);
  }

  private notify(): void {
    this.version += 1;
    for (const cb of this.loadedCallbacks) {
      try {
        cb();
      } catch {
        // Ignore listener errors
      }
    }
  }

  private loadAndStore(
    relPath: string,
    assign: (scene: THREE.Group, gltf: GLTF) => void
  ): void {
    this.loadGltf(resolveAssetUrl(relPath)).then((gltf) => {
      if (!gltf) return;
      this.registerCachedAsset(gltf.scene);
      assign(gltf.scene, gltf);
      this.notify();
    });
  }

  public startPreload(renderer: THREE.WebGLRenderer): void {
    if (this.started) return;
    this.started = true;

    // 1. Photoscanned Poly Haven CC0 Abandoned Factory HDRI -> PMREM Environment Map
    this.rgbeLoader.load(
      resolveAssetUrl('env/warehouse_1k.hdr'),
      (hdrTex) => {
        try {
          hdrTex.mapping = THREE.EquirectangularReflectionMapping;
          const pmrem = new THREE.PMREMGenerator(renderer);
          pmrem.compileEquirectangularShader();
          const rt = pmrem.fromEquirectangular(hdrTex);
          hdrTex.dispose();
          pmrem.dispose();
          this.envTexture = rt.texture;
          this.notify();
        } catch {
          // Keep fallback IBL gracefully
        }
      },
      undefined,
      () => {
        // Offline / missing HDRI fallback handled by MaterialLibrary
      }
    );

    // 2. Rigged High-Poly Mixamo Tactical Soldier (Soldier.glb)
    this.loadAndStore('models/Soldier.glb', (scene, gltf) => {
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.frustumCulled = false;
      });
      this.soldier = {
        scene,
        animations: gltf.animations ?? [],
      };
    });

    // 3. Complete High-Poly 2K PBR Firearm, Melee & Grenade Suite
    this.loadAndStore('models/weapons/rifle.glb', (s) => (this.rifle = s));
    this.loadAndStore('models/weapons/smg.glb', (s) => (this.smg = s));
    this.loadAndStore('models/weapons/pump_shotgun.glb', (s) => (this.pumpShotgun = s));
    this.loadAndStore('models/weapons/battle_rifle.glb', (s) => (this.battleRifle = s));
    this.loadAndStore('models/weapons/revolver.glb', (s) => (this.revolver = s));
    this.loadAndStore('models/weapons/combat_knife.glb', (s) => (this.combatKnife = s));
    this.loadAndStore(
      'models/service_pistol/service_pistol_1k.gltf',
      (s) => (this.servicePistol = s)
    );
    this.loadAndStore(
      'models/bolt_rifle/bolt_action_rifle_7_62_1k.gltf',
      (s) => (this.boltRifle = s)
    );

    // 4. Sculpted PBR Grenades
    this.loadAndStore('models/weapons/smoke_grenade.glb', (s) => (this.smokeGrenade = s));
    this.loadAndStore('models/weapons/flash_grenade.glb', (s) => (this.flashGrenade = s));
    this.loadAndStore('models/weapons/frag_grenade.glb', (s) => (this.fragGrenade = s));
    this.loadAndStore(
      'models/weapons/incendiary_grenade.glb',
      (s) => (this.incendiaryGrenade = s)
    );

    // 5. Sculpted PBR Attachments
    this.loadAndStore('models/attachments/suppressor.glb', (s) => (this.suppressor = s));
    this.loadAndStore('models/attachments/compensator.glb', (s) => (this.compensator = s));
    this.loadAndStore(
      'models/attachments/vertical_grip.glb',
      (s) => (this.verticalGrip = s)
    );
    this.loadAndStore('models/attachments/angled_grip.glb', (s) => (this.angledGrip = s));
    this.loadAndStore('models/attachments/laser.glb', (s) => (this.laser = s));

    // 6. Poly Haven CC0 Wooden Military Crate & Ammo Box for AAA Menu Staging Bay
    this.loadAndStore(
      'models/wooden_crate/wooden_crate_01_1k.gltf',
      (s) => (this.woodenCrate = s)
    );
    this.loadAndStore('models/ammo_box/ammo_box_1k.gltf', (s) => (this.ammoBox = s));
  }

  private loadGltf(url: string): Promise<GLTF | null> {
    return new Promise((resolve) => {
      this.gltfLoader.load(
        url,
        (gltf) => resolve(gltf),
        undefined,
        () => resolve(null)
      );
    });
  }

  public cloneSoldierScene(): THREE.Object3D | null {
    if (!this.soldier) return null;
    return SkeletonUtils.clone(this.soldier.scene);
  }
}

type BufferGeometryLike = THREE.BufferGeometry;
