import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface LoadedSoldierAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * Central async asset loader & cache for DEADSHIFT high-detail 3D PBR assets:
 * - /models/Soldier.glb (Rigged Mixamo Spec-Ops soldier with Idle/Walk/Run skeletal clips)
 * - /env/warehouse_1k.hdr (Poly Haven CC0 photoscanned abandoned factory HDRI for realistic metal reflections)
 * - /models/service_pistol/service_pistol_1k.gltf (Poly Haven CC0 PBR pistol)
 * - /models/bolt_rifle/bolt_action_rifle_7_62_1k.gltf (Poly Haven CC0 PBR bolt-action rifle)
 * - /models/wooden_crate/wooden_crate_01_1k.gltf & /models/ammo_box/ammo_box_1k.gltf (Staging bay props)
 */
export class DeadshiftAssetLoader {
  private readonly gltfLoader = new GLTFLoader();
  private readonly rgbeLoader = new RGBELoader();

  public soldier: LoadedSoldierAsset | null = null;
  public servicePistol: THREE.Group | null = null;
  public boltRifle: THREE.Group | null = null;
  public woodenCrate: THREE.Group | null = null;
  public ammoBox: THREE.Group | null = null;
  public envTexture: THREE.Texture | null = null;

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
          if (m) this.cachedMaterials.add(m);
        }
      }
    });
  }

  public isCachedGeometry(g: THREE.BufferGeometry): boolean {
    return this.cachedGeometries.has(g);
  }

  public isCachedMaterial(m: THREE.Material): boolean {
    return this.cachedMaterials.has(m);
  }

  public onAssetLoaded(cb: () => void): void {
    this.loadedCallbacks.push(cb);
  }

  private notify(): void {
    for (const cb of this.loadedCallbacks) {
      try {
        cb();
      } catch {
        // Ignore listener errors
      }
    }
  }

  public startPreload(renderer: THREE.WebGLRenderer): void {
    if (this.started) return;
    this.started = true;

    // 1. Photoscanned Poly Haven CC0 Abandoned Factory HDRI -> PMREM Environment Map
    this.rgbeLoader.load(
      '/env/warehouse_1k.hdr',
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
    this.loadGltf('/models/Soldier.glb').then((gltf) => {
      if (!gltf) return;
      this.registerCachedAsset(gltf.scene);
      gltf.scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.frustumCulled = false;
      });
      this.soldier = {
        scene: gltf.scene,
        animations: gltf.animations ?? [],
      };
      this.notify();
    });

    // 3. Poly Haven CC0 4K-sourced Service Pistol (1K WebGL glTF)
    this.loadGltf('/models/service_pistol/service_pistol_1k.gltf').then((gltf) => {
      if (!gltf) return;
      this.registerCachedAsset(gltf.scene);
      this.servicePistol = gltf.scene;
      this.notify();
    });

    // 4. Poly Haven CC0 Bolt-Action Rifle 7.62 (1K WebGL glTF)
    this.loadGltf('/models/bolt_rifle/bolt_action_rifle_7_62_1k.gltf').then((gltf) => {
      if (!gltf) return;
      this.registerCachedAsset(gltf.scene);
      this.boltRifle = gltf.scene;
      this.notify();
    });

    // 5. Poly Haven CC0 Wooden Military Crate & Ammo Box for AAA Menu Staging Bay
    this.loadGltf('/models/wooden_crate/wooden_crate_01_1k.gltf').then((gltf) => {
      if (!gltf) return;
      this.registerCachedAsset(gltf.scene);
      this.woodenCrate = gltf.scene;
      this.notify();
    });

    this.loadGltf('/models/ammo_box/ammo_box_1k.gltf').then((gltf) => {
      if (!gltf) return;
      this.registerCachedAsset(gltf.scene);
      this.ammoBox = gltf.scene;
      this.notify();
    });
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
