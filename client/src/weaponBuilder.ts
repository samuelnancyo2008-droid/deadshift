import * as THREE from 'three';
import {
  computeEffectiveWeaponStats,
  type GrenadeType,
  type PlayerLoadout,
  type WeaponAttachmentConfig,
  type WeaponId,
} from '@deadshift/shared';
import type { DeadshiftAssetLoader } from './assetLoader.js';
import type { MaterialLibrary } from './materials.js';

export type ReloadStyle =
  | 'mag_rifle'
  | 'mag_pistol'
  | 'shell_shotgun'
  | 'swing_revolver'
  | 'none';

export interface BuiltWeaponModel {
  root: THREE.Group;
  /** Position of muzzle tip in local weapon coordinates */
  muzzleTip: THREE.Vector3;
  /** Position of shell ejection port in local weapon coordinates */
  ejectPort: THREE.Vector3;
  /** Vertical offset of optic center so ADS aligns dead-center to camera! */
  opticCenterY: number;
  /** Reciprocating bolt / pistol slide / shotgun pump / revolver cylinder pivot */
  animatedPart: THREE.Object3D | null;
  animatedPartBaseZ: number;
  /** Detachable 3D magazine mesh/group for live 4-stage dual-hand reload! */
  magazinePart: THREE.Object3D | null;
  magazineBasePos: THREE.Vector3;
  /** 12-gauge shotgun shell animated into loading port during shotgun reload */
  reloadShellMesh: THREE.Object3D | null;
  reloadStyle: ReloadStyle;
  magGrabPos: THREE.Vector3;
  chargeGrabPos: THREE.Vector3;
  /** Live red laser beam mesh (null if laser not mounted) */
  laserBeam: THREE.Mesh | null;
  laserOrigin: THREE.Vector3 | null;
  /** Exact weapon-local right-hand pistol grip & left-hand forend support anchors for 3rd-person IK */
  gripPos: THREE.Vector3;
  supportPos: THREE.Vector3;
  isTwoHanded: boolean;
  /** First-person arms & 5-finger gloved hands group (only built when includeHands=true) */
  handsGroup: THREE.Group | null;
  leftHandGroup: THREE.Group | null;
  leftHandBasePos: THREE.Vector3;
  leftHandBaseRot: THREE.Euler;
  rightHandGroup: THREE.Group | null;
  triggerFingerGroup?: THREE.Group | null;
}

/**
 * DEADSHIFT Hard-Surface CAD Weapon Builder v3
 * - Uses chamfered 2D CAD ExtrudeGeometry (3-segment metallic bevels + cutout holes)
 * - Uses smooth 24-segment LatheGeometry for stepped barrels, suppressors, muzzle brakes & hollow scopes
 * - Integrates real Poly Haven CC0 photogrammetry glTF meshes (service_pistol, bolt_action_rifle_7_62)
 * - Anatomically sculpted 5-finger tactical gloved first-person hands + illuminated dive watch
 */
export function buildDetailedWeapon(params: {
  slot: number;
  loadout: PlayerLoadout;
  mats: MaterialLibrary;
  includeHands: boolean;
  includeLaserBeam: boolean;
  team?: 'attack' | 'defense';
  assets?: DeadshiftAssetLoader;
}): BuiltWeaponModel {
  const {
    slot,
    loadout,
    mats,
    includeHands,
    includeLaserBeam,
    team = 'defense',
    assets,
  } = params;
  const root = new THREE.Group();

  if (slot === 3) {
    return buildTacticalKnife(root, mats, includeHands, team, assets);
  }
  if (slot === 4 || slot === 5) {
    const gType = loadout.grenades[slot === 4 ? 0 : 1];
    return buildGrenadeModel(root, gType, mats, includeHands, team, assets);
  }

  const weaponId: WeaponId = slot === 1 ? loadout.primary : loadout.secondary;
  const att: WeaponAttachmentConfig =
    slot === 1 ? loadout.primaryAttachments : loadout.secondaryAttachments;
  const stats = computeEffectiveWeaponStats(weaponId, att);

  const isPistol = slot === 2 && weaponId === 'p900';
  const isRevolver = weaponId === 'magnum';
  const isSniper = weaponId === 'longshot';
  const isShotgun = weaponId === 'breacher';
  const isDmr = weaponId === 'marksman';
  const isSmg = weaponId === 'vector9';

  let animatedPart: THREE.Object3D | null = null;
  let animatedPartBaseZ = 0;
  let magazinePart: THREE.Object3D | null = null;
  let magazineBasePos = new THREE.Vector3(0, 0, 0);
  let reloadShellMesh: THREE.Object3D | null = null;
  let reloadStyle: ReloadStyle = isRevolver
    ? 'swing_revolver'
    : isShotgun
      ? 'shell_shotgun'
      : isPistol
        ? 'mag_pistol'
        : 'mag_rifle';
  let magGrabPos = new THREE.Vector3(0, -0.1, -0.16);
  let chargeGrabPos = new THREE.Vector3(0.025, 0.045, -0.08);
  let pistolSlideGroup: THREE.Group | null = null;
  let usingRealGlbWeapon = false;
  let glbIronSightY: number | null = null;
  let opticMountZ: number | null = null;
  let sideMountPos: THREE.Vector3 | null = null;
  let supportHandYOverride: number | null = null;
  let barrelEndZ = -0.5;
  let barrelY = 0.024;
  let topRailY = 0.056;
  let underRailY = -0.026;
  let underRailZ = -0.22;
  let magZ = -0.04;
  let gripZ = 0.14;
  let ejectPort = new THREE.Vector3(0.036, 0.028, -0.02);

  /** Calibrates PBR material clones on GLB weapons & attachments so matte steel/polymer never blows out to white chrome */
  const calibrateGlbMaterials = (
    targetRoot: THREE.Object3D,
    profile: 'dark_gunmetal' | 'dark_pistol' | 'standard_weapon' | 'suppressor_dark' | 'grip_polymer'
  ) => {
    targetRoot.traverse((ch) => {
      if (!(ch instanceof THREE.Mesh) || !ch.material) return;
      const origList = Array.isArray(ch.material) ? ch.material : [ch.material];
      const nextList = origList.map((rawMat) => {
        if (!(rawMat instanceof THREE.MeshStandardMaterial)) return rawMat;
        const m = rawMat.clone();
        const lower = (m.name || ch.name || '').toLowerCase();
        if (lower.includes('sight_bead') || lower.includes('laser_glass') || lower.includes('bore')) {
          m.envMapIntensity = 0.7;
          return m;
        }
        if (profile === 'dark_gunmetal') {
          // smg.glb & battle_rifle.glb ship with omitted/1.0 metallic+roughness -> clamp to rich dark parkerized steel!
          m.color.multiplyScalar(0.44);
          m.metalness = Math.min(m.metalness, 0.5);
          m.roughness = Math.max(0.5, Math.min(0.76, m.roughness * 0.66));
          m.envMapIntensity = 0.65;
        } else if (profile === 'dark_pistol') {
          // Service Pistol photogrammetry: retain crisp tactical matte blued slide in bright daylight!
          m.color.multiplyScalar(0.68);
          m.metalness = Math.min(m.metalness, 0.58);
          m.roughness = Math.max(0.44, Math.min(0.82, m.roughness));
          m.envMapIntensity = 0.68;
        } else if (profile === 'suppressor_dark') {
          if (lower.includes('metal') || lower.includes('nickel')) {
            m.color.setHex(lower.includes('nickel') ? 0x484f58 : 0x2f353d);
            m.metalness = 0.52;
            m.roughness = 0.58;
            m.envMapIntensity = 0.62;
          } else {
            m.color.setHex(0x20242a);
            m.metalness = 0.14;
            m.roughness = 0.78;
            m.envMapIntensity = 0.45;
          }
        } else if (profile === 'grip_polymer') {
          if (lower.includes('polymer') || lower.includes('dark')) {
            m.color.setHex(0x23272d);
            m.metalness = 0.08;
            m.roughness = 0.8;
            m.envMapIntensity = 0.46;
          } else {
            m.color.setHex(lower.includes('nickel') ? 0x48505a : 0x313740);
            m.metalness = 0.48;
            m.roughness = 0.58;
            m.envMapIntensity = 0.58;
          }
        } else {
          // Standard photogrammetry & 2K PBR weapons (AK, R870, Revolver, Bolt Rifle)
          m.envMapIntensity = 0.74;
          m.roughness = Math.max(0.38, Math.min(0.86, m.roughness));
        }
        return m;
      });
      ch.material = Array.isArray(ch.material) ? nextList : nextList[0];
    });
  };

  /** Mounts a grip-origin (-Z muzzle) 2K PBR weapon GLB cleanly with iron-sight replacement, detachable mag & bolt/pump/cylinder animation */
  const mountNormalizedWeaponGlb = (
    sourceScene: THREE.Group,
    opts: {
      replacesOnOptic?: string[];
      animatedNodeName?: string;
      isRotatingCylinder?: boolean;
      magazineNodeName?: string;
      frontTritium?: [number, number, number];
      rearTritium?: [number, number, number];
      materialProfile?: 'dark_gunmetal' | 'standard_weapon';
    }
  ) => {
    usingRealGlbWeapon = true;
    const glbClone = sourceScene.clone(true);
    let animNode: THREE.Object3D | null = null;
    let magNode: THREE.Object3D | null = null;

    glbClone.traverse((ch) => {
      const n = ch.name || '';
      if (att.optic !== 'iron' && opts.replacesOnOptic?.includes(n)) {
        ch.visible = false;
      }
      if (opts.animatedNodeName && n === opts.animatedNodeName) {
        animNode = ch;
      }
      if (opts.magazineNodeName && n === opts.magazineNodeName) {
        magNode = ch;
      }
    });

    if (magNode) {
      const mObj = magNode as THREE.Object3D;
      if (att.magazine === 'extended') {
        mObj.scale.y = 1.22;
        mObj.position.y -= 0.012;
      }
      magazinePart = mObj;
      magazineBasePos = mObj.position.clone();
    }

    calibrateGlbMaterials(glbClone, opts.materialProfile ?? 'standard_weapon');

    root.add(glbClone);

    if (animNode) {
      const target = animNode as THREE.Object3D;
      if (opts.isRotatingCylinder) {
        // Wrap revolver cylinder in a centered pivot so rotation.z spins around true cylinder axis!
        const bbox = new THREE.Box3().setFromObject(target);
        const center = bbox.getCenter(new THREE.Vector3());
        const parent = target.parent ?? glbClone;
        const pivot = new THREE.Group();
        pivot.position.copy(center);
        parent.add(pivot);
        target.position.sub(center);
        pivot.add(target);
        animatedPart = pivot;
        animatedPartBaseZ = pivot.position.z;
      } else {
        animatedPart = target;
        animatedPartBaseZ = target.position.z;
      }
    }

    // Subtle low-light green tritium micro-dots on authentic sculpted iron sights when using iron optic
    if (att.optic === 'iron' && opts.frontTritium && opts.rearTritium) {
      addBox(
        root,
        0.0026,
        0.0026,
        0.0028,
        opts.frontTritium[0],
        opts.frontTritium[1],
        opts.frontTritium[2],
        mats.opticGlowGreen
      );
      for (const sx of [-0.0065, 0.0065]) {
        addBox(
          root,
          0.0022,
          0.0022,
          0.0026,
          opts.rearTritium[0] + sx,
          opts.rearTritium[1],
          opts.rearTritium[2],
          mats.opticGlowGreen
        );
      }
    }
  };

  // ===========================================================================
  // 1. REAL PHOTOGRAMMETRY GLTF + CAD BEVELED FIREARM ARCHITECTURES
  // ===========================================================================
  if (isRevolver) {
    if (assets?.revolver) {
      // REAL 2K PBR HIGH-POLY REVOLVER GLB (revolver.glb — split rotating cylinder & worn steel!)
      barrelEndZ = -0.254;
      barrelY = 0.031;
      topRailY = 0.041;
      opticMountZ = -0.09;
      glbIronSightY = 0.0476;
      underRailY = 0.008;
      underRailZ = -0.135;
      sideMountPos = new THREE.Vector3(0.0105, 0.031, -0.135);
      gripZ = 0.006;
      supportHandYOverride = -0.042;
      ejectPort = new THREE.Vector3(0.022, 0.026, -0.04);

      mountNormalizedWeaponGlb(assets.revolver, {
        animatedNodeName: 'cylinder',
        isRotatingCylinder: true,
        frontTritium: [0.0014, 0.047, -0.242],
        rearTritium: [0.0014, 0.0465, 0.003],
      });
    } else {
      // R-357 MAGNUM — Procedural fallback while GLB streams in
      barrelEndZ = -0.27;
      barrelY = 0.034;
      topRailY = 0.059;
      underRailY = -0.004;
      underRailZ = -0.16;
      gripZ = 0.072;
      ejectPort = new THREE.Vector3(0.03, 0.024, -0.02);

      addBeveledExtrude(
        root,
        [
          [-0.085, 0.052],
          [0.048, 0.052],
          [0.072, 0.03],
          [0.064, -0.012],
          [0.022, -0.018],
          [-0.085, -0.014],
        ],
        0.024,
        0.0045,
        mats.anodizedSlate
      );
      addErgonomicGrip(root, 0.068, -0.008, 0.03, 0.115, 0.28, mats.rubberMatte);
      addCurvedTriggerGuard(root, 0.006, -0.022, mats.parkerizedSteel);

      const cylGroup = new THREE.Group();
      cylGroup.position.set(0, 0.021, -0.022);
      addLatheZ(
        cylGroup,
        [
          [0.023, -0.033],
          [0.027, -0.029],
          [0.027, 0.029],
          [0.023, 0.033],
        ],
        0,
        0,
        mats.gunmetal,
        24
      );
      root.add(cylGroup);
      animatedPart = cylGroup;
      animatedPartBaseZ = -0.022;
      addLatheZ(
        root,
        [
          [0.011, -0.272],
          [0.0135, -0.264],
          [0.0135, -0.082],
          [0.0155, -0.075],
        ],
        0,
        barrelY,
        mats.anodizedSlate,
        20
      );
    }
  } else if (isPistol) {
    // P-900 TACTICAL — Real Poly Haven CC0 4K-sourced Photogrammetry Service Pistol glTF (+ CAD fallback)!
    barrelEndZ = -0.172;
    barrelY = 0.044;
    topRailY = 0.064;
    underRailY = 0.022;
    underRailZ = -0.112;
    gripZ = 0.042;
    magZ = 0.042;
    ejectPort = new THREE.Vector3(0.02, 0.046, -0.02);

    if (assets?.servicePistol) {
      const gltfClone = assets.servicePistol.clone();
      const pistolHolder = new THREE.Group();
      // Rotate +90 deg around Y so +X barrel points forward along -Z; exact bounds align muzzle at Z=-0.175
      pistolHolder.rotation.y = Math.PI / 2;
      pistolHolder.scale.setScalar(1.12);
      pistolHolder.position.set(0, -0.025, 0.02);

      let foundSlide: THREE.Object3D | null = null;
      gltfClone.traverse((ch) => {
        const n = ch.name || '';
        if (
          n.endsWith('_b') ||
          n.includes('magazine') ||
          n.includes('bullet')
        ) {
          ch.visible = false;
        }
        if (n === 'service_pistol_slide_a') {
          foundSlide = ch;
        }
      });
      pistolHolder.add(gltfClone);
      calibrateGlbMaterials(pistolHolder, 'dark_pistol');
      root.add(pistolHolder);

      // Flush top slide anchor for optics (sits cleanly on slide top Y=0.063, Z=-0.095..+0.055)
      const slideAnchor = new THREE.Group();
      slideAnchor.position.set(0, 0.044, -0.02);
      root.add(slideAnchor);
      pistolSlideGroup = slideAnchor;
      animatedPart = slideAnchor;
      animatedPartBaseZ = -0.02;
      void foundSlide;

      // Detachable 9mm steel box magazine + top brass cartridge tucked cleanly inside grip for reload!
      const pMag = new THREE.Group();
      pMag.position.set(0, -0.046, 0.042);
      addBox(pMag, 0.017, 0.088, 0.028, 0, -0.012, 0, mats.anodizedDark, 0.22);
      addBox(pMag, 0.021, 0.008, 0.033, 0, -0.056, 0.01, mats.rubberMatte, 0.22);
      const topRound = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0046, 0.0046, 0.024, 10),
        mats.brass
      );
      topRound.rotation.x = Math.PI / 2;
      topRound.position.set(0, 0.032, -0.008);
      pMag.add(topRound);
      root.add(pMag);
      magazinePart = pMag;
      magazineBasePos = pMag.position.clone();
      magGrabPos.set(0, -0.085, 0.048);
      chargeGrabPos.set(-0.016, 0.056, -0.045);

      // Flush tactical under-rail mount only when Laser attachment is active
      if (att.underbarrel === 'laser') {
        addPicatinnyRail(root, 0, underRailY, underRailZ, 0.055, 0.016, mats.parkerizedSteel, false);
      }
    } else {
      // High-detail beveled CNC CAD Pistol fallback
      addBeveledExtrude(
        root,
        [
          [-0.175, 0.018],
          [0.068, 0.018],
          [0.088, 0.012],
          [0.066, -0.008],
          [-0.17, -0.008],
        ],
        0.026,
        0.0035,
        mats.polymerStippled
      );
      addErgonomicGrip(root, 0.052, -0.004, 0.027, 0.112, 0.24, mats.polymerStippled);
      addCurvedTriggerGuard(root, -0.02, -0.024, mats.polymerStippled);
      addPicatinnyRail(root, 0, underRailY, underRailZ, 0.072, 0.018, mats.parkerizedSteel, false);

      const slide = new THREE.Group();
      slide.position.set(0, 0.036, -0.05);
      addBeveledExtrude(
        slide,
        [
          [-0.135, 0.024],
          [0.118, 0.024],
          [0.118, -0.012],
          [-0.138, -0.012],
        ],
        0.027,
        0.004,
        mats.parkerizedSteel
      );
      for (let i = 0; i < 6; i++) {
        addBox(slide, 0.032, 0.022, 0.0035, 0, 0.004, 0.062 + i * 0.0085, mats.anodizedSlate);
      }
      addBox(slide, 0.02, 0.013, 0.044, 0.006, 0.014, 0.0, mats.brushedSteel);
      root.add(slide);
      pistolSlideGroup = slide;
      animatedPart = slide;
      animatedPartBaseZ = -0.05;
      addLatheZ(
        root,
        [
          [0.0082, -0.206],
          [0.0082, -0.12],
        ],
        0,
        barrelY,
        mats.brushedSteel,
        16
      );
    }
  } else if (isShotgun) {
    if (assets?.pumpShotgun) {
      // REAL 2K PBR HIGH-POLY REMINGTON 870 PUMP-SHOTGUN GLB (pump_shotgun.glb — walnut stock & animated pump!)
      barrelEndZ = -0.648;
      barrelY = 0.057;
      topRailY = 0.07;
      opticMountZ = -0.08;
      glbIronSightY = 0.088;
      underRailY = 0.012;
      underRailZ = -0.34;
      sideMountPos = new THREE.Vector3(0.023, 0.025, -0.37);
      gripZ = 0.024;
      supportHandYOverride = 0.012;
      ejectPort = new THREE.Vector3(0.024, 0.055, -0.08);

      mountNormalizedWeaponGlb(assets.pumpShotgun, {
        replacesOnOptic: ['rear_base', 'rear_ring', 'front_post', 'front_bead'],
        animatedNodeName: 'shotgunpomp',
        frontTritium: [0, 0.0875, -0.624],
        rearTritium: [0, 0.0875, -0.012],
      });
      // Animated 12-gauge crimson/brass shell fed into bottom receiver port during reload!
      const shellGrp = new THREE.Group();
      addCylZ(shellGrp, 0.0095, 0.0095, 0.052, 0, 0, 0, mats.shellRed, 12);
      addCylZ(shellGrp, 0.0102, 0.0102, 0.014, 0, 0, 0.024, mats.brass, 12);
      shellGrp.position.set(-0.01, -0.035, -0.075);
      shellGrp.visible = false;
      root.add(shellGrp);
      reloadShellMesh = shellGrp;
      magGrabPos.set(-0.012, -0.035, -0.075);
      chargeGrabPos.set(0, 0.012, -0.34);
      if (att.optic !== 'iron') {
        addPicatinnyRail(root, 0, topRailY - 0.002, opticMountZ, 0.16, 0.021, mats.parkerizedSteel, true);
      }
    } else {
      // M870 BREACHER — Procedural fallback while GLB streams in
      barrelEndZ = -0.7;
      barrelY = 0.03;
      topRailY = 0.057;
      underRailY = -0.034;
      underRailZ = -0.3;
      gripZ = 0.16;
      ejectPort = new THREE.Vector3(0.032, 0.024, -0.02);

      addBeveledExtrude(
        root,
        [
          [-0.145, 0.052],
          [0.088, 0.052],
          [0.128, 0.028],
          [0.115, -0.022],
          [-0.145, -0.022],
        ],
        0.042,
        0.0065,
        mats.parkerizedSteel
      );
      addLatheZ(
        root,
        [
          [0.012, -0.702],
          [0.014, -0.695],
          [0.014, -0.32],
          [0.0165, -0.26],
          [0.0175, -0.14],
        ],
        0,
        barrelY,
        mats.gunmetal,
        22
      );
      const pump = new THREE.Group();
      pump.position.set(0, -0.006, -0.32);
      addLatheZ(
        pump,
        [
          [0.019, -0.105],
          [0.0285, -0.04],
          [0.0285, 0.04],
          [0.019, 0.105],
        ],
        0,
        0,
        mats.polymerStippled,
        20
      );
      root.add(pump);
      animatedPart = pump;
      animatedPartBaseZ = -0.32;
      addPicatinnyRail(root, 0, topRailY - 0.003, -0.025, 0.21, 0.022, mats.anodizedSlate, true);
      addErgonomicGrip(root, gripZ, -0.012, 0.03, 0.115, 0.34, mats.polymerStippled);
      addCurvedTriggerGuard(root, 0.072, -0.036, mats.parkerizedSteel);
      addSkeletonStock(root, 0.26, 0.005, 0.24, mats, false);
    }
  } else if (isSniper) {
    // AX-50 LONGSHOT — Photoscanned Poly Haven 7.62 Bolt-Action glTF OR Precision Monolithic CAD Chassis!
    barrelEndZ = -0.84;
    barrelY = 0.034;
    topRailY = 0.064;
    underRailY = -0.034;
    underRailZ = -0.36;
    gripZ = 0.15;
    magZ = -0.05;
    ejectPort = new THREE.Vector3(0.038, 0.036, 0.01);

    if (assets?.boltRifle) {
      const gltfClone = assets.boltRifle.clone();
      const rifleHolder = new THREE.Group();
      // Rotate +90 deg around Y so +X barrel points along -Z; exact bounds put muzzle at Z=-0.728
      rifleHolder.rotation.y = Math.PI / 2;
      rifleHolder.scale.setScalar(0.92);
      rifleHolder.position.set(0, -0.012, -0.18);

      let gltfBolt: THREE.Object3D | null = null;
      gltfClone.traverse((ch) => {
        const n = ch.name || '';
        if (n.includes('scope') || n.includes('bullet') || n.includes('bolt_b')) {
          ch.visible = false;
        }
        if (n === 'bolt_action_rifle_7_62_bolt_a') {
          gltfBolt = ch;
        }
      });
      rifleHolder.add(gltfClone);
      calibrateGlbMaterials(rifleHolder, 'standard_weapon');
      root.add(rifleHolder);

      barrelEndZ = -0.722;
      barrelY = 0.036;
      topRailY = 0.054;
      // Measured exact wooden forend bottom at Z=-0.26 is Y=+0.0005 -> flush zero-gap under-rail mount!
      underRailY = 0.003;
      underRailZ = -0.26;
      sideMountPos = new THREE.Vector3(0.015, 0.025, -0.26);
      supportHandYOverride = -0.006;
      // Flush top CNC Picatinny optics bridge on receiver
      addPicatinnyRail(root, 0, topRailY - 0.002, -0.04, 0.28, 0.022, mats.parkerizedSteel, true);
      if (gltfBolt) {
        animatedPart = gltfBolt;
        animatedPartBaseZ = (gltfBolt as THREE.Object3D).position.z;
      }
      // Detachable 7.62 precision box magazine for sniper reload animation
      const sMag = new THREE.Group();
      sMag.position.set(0, -0.036, -0.105);
      addBox(sMag, 0.025, 0.078, 0.084, 0, -0.022, 0, mats.parkerizedSteel);
      const sRound = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0055, 0.0055, 0.056, 10),
        mats.brass
      );
      sRound.rotation.x = Math.PI / 2;
      sRound.position.set(0, 0.018, -0.005);
      sMag.add(sRound);
      root.add(sMag);
      magazinePart = sMag;
      magazineBasePos = sMag.position.clone();
      magGrabPos.set(0, -0.07, -0.105);
      chargeGrabPos.set(0.038, 0.044, -0.01);
    } else {
      // Monolithic Precision CAD Beveled Sniper Chassis (Two-Tone Graphite + Cerakote FDE!)
      addBeveledExtrude(
        root,
        [
          [-0.2, 0.058],
          [0.16, 0.058],
          [0.175, 0.03],
          [0.16, -0.026],
          [-0.19, -0.026],
        ],
        0.048,
        0.006,
        mats.cerakoteFDE
      );
      // Free-floating chamfered octagonal M-LOK handguard
      addBeveledExtrude(
        root,
        [
          [-0.56, 0.052],
          [-0.19, 0.052],
          [-0.19, -0.018],
          [-0.54, -0.018],
        ],
        0.042,
        0.007,
        mats.parkerizedSteel,
        0,
        [
          [[-0.51, 0.026], [-0.45, 0.026], [-0.45, 0.012], [-0.51, 0.012]],
          [[-0.43, 0.026], [-0.37, 0.026], [-0.37, 0.012], [-0.43, 0.012]],
          [[-0.35, 0.026], [-0.29, 0.026], [-0.29, 0.012], [-0.35, 0.012]],
          [[-0.27, 0.026], [-0.21, 0.026], [-0.21, 0.012], [-0.27, 0.012]],
        ]
      );
      addPicatinnyRail(root, 0, topRailY, -0.18, 0.64, 0.024, mats.anodizedSlate, true);
      // Fluted Heavy Match Bull Barrel (LatheGeometry)
      addLatheZ(
        root,
        [
          [0.014, -0.84],
          [0.0165, -0.82],
          [0.0175, -0.56],
          [0.021, -0.52],
        ],
        0,
        barrelY,
        mats.gunmetal,
        24
      );
      // Folded Atlas Tactical Bipod
      for (const sx of [-0.028, 0.028]) {
        addLatheZ(
          root,
          [
            [0.008, -0.52],
            [0.008, -0.3],
            [0.013, -0.29],
            [0.013, -0.265],
          ],
          sx,
          -0.028,
          mats.anodizedDark,
          12
        );
      }
      // Stainless Bolt Action Carrier & Swept Bolt Handle
      const bolt = new THREE.Group();
      bolt.position.set(0.025, 0.036, 0.03);
      addLatheZ(bolt, [[0.011, -0.06], [0.011, 0.06]], -0.008, 0, mats.brushedSteel, 14);
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0055, 0.0055, 0.056, 10),
        mats.brushedSteel
      );
      stem.rotation.z = -1.12;
      stem.position.set(0.026, -0.008, 0.03);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 14, 12), mats.rubberMatte);
      knob.position.set(0.05, -0.02, 0.03);
      bolt.add(stem, knob);
      root.add(bolt);
      animatedPart = bolt;
      animatedPartBaseZ = 0.03;

      addErgonomicGrip(root, gripZ, -0.014, 0.032, 0.116, 0.2, mats.polymerStippled);
      addCurvedTriggerGuard(root, 0.068, -0.038, mats.parkerizedSteel);
      addSkeletonStock(root, 0.3, 0.01, 0.28, mats, true);
    }

    // Default Heavy 3-Chamber Anti-Materiel Muzzle Brake (if no suppressor)
    if (att.muzzle === 'none') {
      addBeveledExtrude(
        root,
        [
          [barrelEndZ - 0.088, barrelY + 0.017],
          [barrelEndZ, barrelY + 0.017],
          [barrelEndZ, barrelY - 0.017],
          [barrelEndZ - 0.088, barrelY - 0.017],
        ],
        0.038,
        0.004,
        mats.parkerizedSteel,
        0,
        [
          [[barrelEndZ - 0.072, barrelY + 0.009], [barrelEndZ - 0.056, barrelY + 0.009], [barrelEndZ - 0.056, barrelY - 0.009], [barrelEndZ - 0.072, barrelY - 0.009]],
          [[barrelEndZ - 0.048, barrelY + 0.009], [barrelEndZ - 0.032, barrelY + 0.009], [barrelEndZ - 0.032, barrelY - 0.009], [barrelEndZ - 0.048, barrelY - 0.009]],
          [[barrelEndZ - 0.024, barrelY + 0.009], [barrelEndZ - 0.01, barrelY + 0.009], [barrelEndZ - 0.01, barrelY - 0.009], [barrelEndZ - 0.024, barrelY - 0.009]],
        ]
      );
      barrelEndZ -= 0.088;
    }
  } else if (isSmg && assets?.smg) {
    // REAL 2K PBR HIGH-POLY MP5 SUBMACHINE GUN GLB (smg.glb — calibrated dark parkerized gunmetal!)
    barrelEndZ = -0.387;
    barrelY = 0.0345;
    topRailY = 0.114;
    opticMountZ = -0.078;
    glbIronSightY = 0.138;
    underRailY = 0.024;
    underRailZ = -0.255;
    sideMountPos = new THREE.Vector3(0.023, 0.049, -0.183);
    gripZ = 0.005;
    supportHandYOverride = 0.016;
    ejectPort = new THREE.Vector3(0.026, 0.078, -0.085);

    mountNormalizedWeaponGlb(assets.smg, {
      replacesOnOptic: ['rear_base', 'rear_ring', 'front_tower', 'front_hood', 'front_post', 'front_bead'],
      animatedNodeName: 'bolt',
      magazineNodeName: 'magazine',
      frontTritium: [0, 0.1375, -0.34],
      rearTritium: [0, 0.1375, 0.011],
      materialProfile: 'dark_gunmetal',
    });
    magGrabPos.set(0, -0.105, -0.18);
    chargeGrabPos.set(-0.024, 0.085, -0.22);
    if (att.optic !== 'iron') {
      addPicatinnyRail(root, 0, topRailY - 0.002, opticMountZ, 0.14, 0.021, mats.parkerizedSteel, true);
    }
    if (att.magazine === 'fast_mag') {
      addBox(root, 0.031, 0.018, 0.042, 0, -0.095, -0.175, mats.accentAmber);
    }
  } else if (isDmr && assets?.battleRifle) {
    // REAL 1.5K PBR HIGH-POLY HK G3 BATTLE RIFLE / DMR GLB (battle_rifle.glb — calibrated dark parkerized finish!)
    barrelEndZ = -0.672;
    barrelY = 0.062;
    topRailY = 0.095;
    opticMountZ = -0.105;
    glbIronSightY = 0.112;
    underRailY = 0.034;
    underRailZ = -0.406;
    sideMountPos = new THREE.Vector3(0.024, 0.062, -0.365);
    gripZ = 0.006;
    supportHandYOverride = 0.026;
    ejectPort = new THREE.Vector3(0.026, 0.072, -0.09);

    mountNormalizedWeaponGlb(assets.battleRifle, {
      replacesOnOptic: ['front_bead'],
      magazineNodeName: 'magazine',
      frontTritium: [0, 0.1115, -0.532],
      rearTritium: [0, 0.1115, 0.011],
      materialProfile: 'dark_gunmetal',
    });
    magGrabPos.set(0, -0.105, -0.165);
    chargeGrabPos.set(-0.024, 0.075, -0.28);
    if (att.optic !== 'iron') {
      addPicatinnyRail(root, 0, topRailY - 0.002, opticMountZ, 0.18, 0.022, mats.parkerizedSteel, true);
    }
    if (att.magazine === 'fast_mag') {
      addBox(root, 0.032, 0.018, 0.078, 0, -0.095, -0.165, mats.accentAmber);
    }
  } else if (!isSmg && !isDmr && assets?.rifle) {
    // REAL 2K PBR 20K-TRI HIGH-POLY AK-47 ASSAULT RIFLE GLB (rifle.glb — walnut furniture, worn steel & animated bolt!)
    barrelEndZ = -0.573;
    barrelY = 0.029;
    topRailY = 0.058;
    opticMountZ = -0.077;
    glbIronSightY = 0.0825;
    underRailY = 0.003;
    underRailZ = -0.33;
    sideMountPos = new THREE.Vector3(0.017, 0.029, -0.316);
    gripZ = 0.006;
    supportHandYOverride = -0.01;
    ejectPort = new THREE.Vector3(0.028, 0.044, -0.085);

    mountNormalizedWeaponGlb(assets.rifle, {
      replacesOnOptic: ['rear_notch-1', 'rear_notch1'],
      animatedNodeName: 'bolt',
      magazineNodeName: 'magazine',
      frontTritium: [0, 0.082, -0.548],
      rearTritium: [0, 0.082, -0.172],
    });
    magGrabPos.set(0, -0.115, -0.195);
    chargeGrabPos.set(0.032, 0.044, -0.09);
    if (att.optic !== 'iron') {
      // Tactical AK dovetail top optics rail mount
      addPicatinnyRail(root, 0, topRailY - 0.002, opticMountZ, 0.17, 0.022, mats.parkerizedSteel, true);
    }
    if (att.magazine === 'fast_mag') {
      addBox(root, 0.033, 0.02, 0.068, 0, -0.115, -0.19, mats.accentAmber);
    }
  } else {
    // =========================================================================
    // K-47 VANGUARD (Modernized AK-12/AKM), MP-9 VECTOR (KRISS Vector SMG),
    // MK-14 MARKSMAN (Two-Tone FDE EBR DMR) — ALL TRUE BEVELED CAD PROFILES!
    // =========================================================================
    const recLen = isSmg ? 0.26 : isDmr ? 0.34 : 0.31;
    const hgLen = isSmg ? 0.16 : isDmr ? 0.34 : 0.27;
    const brlLen = isSmg ? 0.12 : isDmr ? 0.28 : 0.22;
    const recFrontZ = -recLen * 0.5;
    const hgFrontZ = recFrontZ - hgLen;
    const hgCenterZ = recFrontZ - hgLen * 0.5;
    barrelEndZ = hgFrontZ - brlLen;
    barrelY = 0.024;
    topRailY = 0.056;
    underRailY = isSmg ? -0.055 : -0.024;
    underRailZ = hgCenterZ;
    gripZ = recLen * 0.44;
    magZ = isSmg ? -0.065 : -0.035;
    ejectPort = new THREE.Vector3(0.032, 0.028, -0.018);

    if (isSmg) {
      // MP-9 VECTOR — Iconic deep angled Super-V recoil housing!
      addBeveledExtrude(
        root,
        [
          [hgFrontZ + 0.02, 0.052],
          [recLen * 0.52, 0.052],
          [recLen * 0.52, 0.0],
          [0.035, -0.018],
          [-0.025, -0.088],
          [-0.125, -0.088],
          [hgFrontZ, -0.032],
          [hgFrontZ, 0.042],
        ],
        0.042,
        0.006,
        mats.polymerStippled
      );
      // Upper anodized CNC rail receiver cap
      addBeveledExtrude(
        root,
        [
          [hgFrontZ + 0.01, 0.054],
          [recLen * 0.5, 0.054],
          [recLen * 0.5, 0.016],
          [hgFrontZ + 0.01, 0.016],
        ],
        0.038,
        0.0045,
        mats.parkerizedSteel
      );
    } else if (isDmr) {
      // MK-14 MARKSMAN — Two-Tone Cerakote FDE Upper + Dark CNC Lower + Scalloped M-LOK Handguard!
      addBeveledExtrude(
        root,
        [
          [recFrontZ, 0.052],
          [recLen * 0.5, 0.052],
          [recLen * 0.5, 0.006],
          [recFrontZ, 0.006],
        ],
        0.044,
        0.0055,
        mats.cerakoteFDE
      );
      // Contoured lower receiver with flared magwell
      addBeveledExtrude(
        root,
        [
          [recFrontZ + 0.01, 0.008],
          [recLen * 0.48, 0.008],
          [recLen * 0.48, -0.028],
          [0.035, -0.03],
          [0.018, -0.054],
          [-0.095, -0.054],
          [-0.11, -0.018],
          [recFrontZ + 0.01, -0.018],
        ],
        0.04,
        0.005,
        mats.parkerizedSteel
      );
      // Free-float vented M-LOK handguard with real cutout slots!
      addBeveledExtrude(
        root,
        [
          [hgFrontZ, 0.046],
          [recFrontZ, 0.046],
          [recFrontZ, -0.016],
          [hgFrontZ + 0.014, -0.016],
        ],
        0.038,
        0.0065,
        mats.cerakoteFDE,
        0,
        [
          [[hgFrontZ + 0.03, 0.022], [hgFrontZ + 0.075, 0.022], [hgFrontZ + 0.075, 0.01], [hgFrontZ + 0.03, 0.01]],
          [[hgFrontZ + 0.095, 0.022], [hgFrontZ + 0.14, 0.022], [hgFrontZ + 0.14, 0.01], [hgFrontZ + 0.095, 0.01]],
          [[hgFrontZ + 0.16, 0.022], [hgFrontZ + 0.205, 0.022], [hgFrontZ + 0.205, 0.01], [hgFrontZ + 0.16, 0.01]],
          [[hgFrontZ + 0.225, 0.022], [hgFrontZ + 0.27, 0.022], [hgFrontZ + 0.27, 0.01], [hgFrontZ + 0.225, 0.01]],
        ]
      );
    } else {
      // K-47 VANGUARD — Modernized Tactical AK-12/AKM: Ribbed Beveled Dust Cover, Stamped Steel Receiver, Angled Gas Block!
      // Stamped steel lower receiver body
      addBeveledExtrude(
        root,
        [
          [recFrontZ, 0.024],
          [recLen * 0.5, 0.024],
          [recLen * 0.5, -0.028],
          [0.025, -0.03],
          [0.01, -0.046],
          [-0.088, -0.046],
          [-0.1, -0.024],
          [recFrontZ, -0.024],
        ],
        0.04,
        0.0045,
        mats.parkerizedSteel
      );
      // Iconic sloped AK ribbed dust cover upper!
      addBeveledExtrude(
        root,
        [
          [recFrontZ + 0.005, 0.05],
          [recLen * 0.42, 0.05],
          [recLen * 0.5, 0.032],
          [recLen * 0.5, 0.02],
          [recFrontZ + 0.005, 0.02],
        ],
        0.036,
        0.006,
        mats.gunmetal
      );
      // Tactical M-LOK / Quad-Rail Handguard with angled front cutout & walnut/polymer grip heatshield
      addBeveledExtrude(
        root,
        [
          [hgFrontZ + 0.012, 0.044],
          [recFrontZ, 0.044],
          [recFrontZ, -0.018],
          [hgFrontZ + 0.024, -0.018],
          [hgFrontZ, 0.006],
        ],
        0.038,
        0.006,
        mats.anodizedDark,
        0,
        [
          [[hgFrontZ + 0.035, 0.02], [hgFrontZ + 0.075, 0.02], [hgFrontZ + 0.075, 0.008], [hgFrontZ + 0.035, 0.008]],
          [[hgFrontZ + 0.095, 0.02], [hgFrontZ + 0.135, 0.02], [hgFrontZ + 0.135, 0.008], [hgFrontZ + 0.095, 0.008]],
          [[hgFrontZ + 0.155, 0.02], [hgFrontZ + 0.195, 0.02], [hgFrontZ + 0.195, 0.008], [hgFrontZ + 0.155, 0.008]],
        ]
      );
      // Classic Angled AK-47 Gas Tube & 45° Gas Block Journal!
      addLatheZ(
        root,
        [
          [0.0075, hgFrontZ - 0.045],
          [0.0085, recFrontZ],
        ],
        0,
        0.044,
        mats.anodizedSlate,
        14
      );
      addBeveledExtrude(
        root,
        [
          [hgFrontZ - 0.068, 0.052],
          [hgFrontZ - 0.035, 0.052],
          [hgFrontZ - 0.018, 0.014],
          [hgFrontZ - 0.052, 0.014],
        ],
        0.018,
        0.003,
        mats.parkerizedSteel
      );
    }

    // CNC Mechanical Micro-Details (Receiver Pins, Safety Selector Lever, Brass Cartridge in Chamber)
    for (const pz of [-0.07, 0.035, 0.085]) {
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0032, 0.0032, 0.048, 8),
        mats.brushedSteel
      );
      pin.rotation.z = Math.PI / 2;
      pin.position.set(0, -0.004, pz);
      root.add(pin);
    }
    // Right-side safety selector plate
    addBeveledExtrude(
      root,
      [
        [-0.035, 0.012],
        [0.088, 0.004],
        [0.088, -0.006],
        [-0.035, 0.002],
      ],
      0.004,
      0.001,
      mats.anodizedSlate,
      0.024
    );

    // Top & Bottom Chamfered Picatinny 1913 Rails
    addPicatinnyRail(
      root,
      0,
      topRailY - 0.002,
      -hgLen * 0.42,
      recLen * 0.86 + hgLen * 0.92,
      0.022,
      mats.anodizedSlate,
      true
    );
    addPicatinnyRail(
      root,
      0,
      underRailY + 0.008,
      hgCenterZ,
      hgLen * 0.82,
      0.018,
      mats.parkerizedSteel,
      false
    );

    // Turned Lathe Precision Steel Barrel (stepped contour + muzzle thread crown!)
    addLatheZ(
      root,
      [
        [isDmr ? 0.0105 : 0.0095, barrelEndZ],
        [isDmr ? 0.0125 : 0.0112, barrelEndZ + 0.018],
        [isDmr ? 0.0135 : 0.0118, hgFrontZ - 0.04],
        [isDmr ? 0.016 : 0.014, hgFrontZ + 0.02],
      ],
      0,
      barrelY,
      mats.gunmetal,
      20
    );

    // Reciprocating CNC Steel Bolt Carrier & Knurled Charging Handle!
    const bolt = new THREE.Group();
    bolt.position.set(0.024, 0.026, -0.015);
    addBeveledExtrude(
      bolt,
      [
        [-0.038, 0.01],
        [0.034, 0.01],
        [0.034, -0.01],
        [-0.038, -0.01],
      ],
      0.006,
      0.0015,
      mats.brushedSteel
    );
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0048, 0.0058, 0.03, 10),
      mats.parkerizedSteel
    );
    handle.rotation.z = Math.PI / 2;
    handle.position.set(0.016, 0.001, -0.018);
    bolt.add(handle);
    root.add(bolt);
    animatedPart = bolt;
    animatedPartBaseZ = -0.015;

    // Ergonomic Finger-Grooved Pistol Grip, Curved Trigger Guard & Skeleton Buttstock
    addErgonomicGrip(root, gripZ, -0.018, 0.03, 0.114, 0.26, mats.polymerStippled);
    addCurvedTriggerGuard(root, gripZ - 0.072, -0.036, mats.parkerizedSteel);
    addSkeletonStock(root, recLen * 0.5 + 0.13, 0.01, isSmg ? 0.19 : 0.25, mats, isDmr);
  }

  // ===========================================================================
  // 2. ATTACHMENT SLOT 1: MUZZLE (Real 2K PBR Suppressor / Compensator GLBs + CNC Fallbacks!)
  // ===========================================================================
  let muzzleTipZ = barrelEndZ;
  if (att.muzzle === 'suppressor') {
    if (assets?.suppressor) {
      const sScale = isRevolver ? 0.58 : isPistol ? 0.68 : isSniper ? 1.12 : 0.94;
      const supMesh = assets.suppressor.clone(true);
      calibrateGlbMaterials(supMesh, 'suppressor_dark');
      supMesh.scale.setScalar(sScale);
      supMesh.position.set(0, barrelY, barrelEndZ);
      root.add(supMesh);
      muzzleTipZ = barrelEndZ - 0.161 * sScale;
    } else {
      const sLen = isRevolver ? 0.11 : isPistol ? 0.13 : isSniper ? 0.25 : 0.2;
      const sRad = isRevolver ? 0.0135 : isPistol ? 0.0155 : isSniper ? 0.023 : 0.019;
      addLatheZ(
        root,
        [
          [sRad * 0.45, barrelEndZ - sLen - 0.001],
          [sRad * 0.85, barrelEndZ - sLen],
          [sRad, barrelEndZ - sLen + 0.008],
          [sRad, barrelEndZ - 0.032],
          [sRad * 1.12, barrelEndZ - 0.028],
          [sRad * 1.12, barrelEndZ - 0.01],
          [sRad * 0.72, barrelEndZ],
        ],
        0,
        barrelY,
        mats.parkerizedSteel,
        24
      );
      muzzleTipZ = barrelEndZ - sLen;
    }
  } else if (att.muzzle === 'compensator') {
    if (assets?.compensator) {
      const cScale = isRevolver ? 0.64 : isPistol ? 0.72 : isSniper ? 1.1 : 0.96;
      const compMesh = assets.compensator.clone(true);
      calibrateGlbMaterials(compMesh, 'suppressor_dark');
      compMesh.scale.setScalar(cScale);
      compMesh.position.set(0, barrelY, barrelEndZ);
      root.add(compMesh);
      muzzleTipZ = barrelEndZ - 0.062 * cScale;
    } else {
      const cLen = isPistol ? 0.052 : 0.082;
      addBeveledExtrude(
        root,
        [
          [barrelEndZ - cLen, barrelY + 0.015],
          [barrelEndZ, barrelY + 0.015],
          [barrelEndZ, barrelY - 0.015],
          [barrelEndZ - cLen, barrelY - 0.015],
        ],
        0.028,
        0.0035,
        mats.anodizedSlate
      );
      muzzleTipZ = barrelEndZ - cLen;
    }
  } else if (!usingRealGlbWeapon && !isPistol && !isRevolver && !isSniper && !isShotgun) {
    // Stepped 3-prong tactical flash hider (only on procedural fallback; GLB rifles already have sculpted flash hiders!)
    addLatheZ(
      root,
      [
        [0.013, barrelEndZ - 0.052],
        [0.0145, barrelEndZ - 0.045],
        [0.012, barrelEndZ - 0.015],
        [0.015, barrelEndZ - 0.008],
        [0.012, barrelEndZ],
      ],
      0,
      barrelY,
      mats.parkerizedSteel,
      18
    );
    muzzleTipZ = barrelEndZ - 0.05;
  }

  // ===========================================================================
  // 3. ATTACHMENT SLOT 2: OPTIC (Authentic GLB Iron Sights / Open-Window EOTech Red Dot / Hollow Lathe Scope!)
  // ===========================================================================
  const opticHost: THREE.Object3D = pistolSlideGroup ?? root;
  const hostOffY = pistolSlideGroup ? pistolSlideGroup.position.y : 0;
  const hostOffZ = pistolSlideGroup ? pistolSlideGroup.position.z : 0;

  let opticCenterY = topRailY + 0.024;
  if (att.optic === 'iron') {
    if (usingRealGlbWeapon && glbIronSightY !== null) {
      // Uses the GLB firearm's authentic sculpted steel rear notch & front post!
      opticCenterY = glbIronSightY;
    } else if (isPistol && assets?.servicePistol) {
      // Enhance the real Poly Haven service pistol's sculpted steel iron sights with flush glowing tritium dots!
      const baseSightY = topRailY - hostOffY;
      addBox(opticHost, 0.003, 0.003, 0.003, 0, baseSightY + 0.004, -0.16 - hostOffZ, mats.opticGlowGreen);
      addBox(opticHost, 0.0028, 0.0028, 0.003, -0.008, baseSightY + 0.003, 0.048 - hostOffZ, mats.opticGlowGreen);
      addBox(opticHost, 0.0028, 0.0028, 0.003, 0.008, baseSightY + 0.003, 0.048 - hostOffZ, mats.opticGlowGreen);
      opticCenterY = topRailY + 0.005;
    } else {
      const fz =
        (isPistol ? -0.15 : isRevolver ? barrelEndZ + 0.025 : barrelEndZ + 0.06) - hostOffZ;
      const rz = (isPistol ? 0.045 : isRevolver ? 0.045 : 0.1) - hostOffZ;
      const baseSightY = topRailY - hostOffY;
      // Protective winged front sight post + tritium green dot
      addBeveledExtrude(
        opticHost,
        [
          [fz - 0.009, baseSightY + 0.021],
          [fz + 0.006, baseSightY + 0.021],
          [fz + 0.01, baseSightY],
          [fz - 0.01, baseSightY],
        ],
        0.004,
        0.001,
        mats.parkerizedSteel
      );
      addBox(opticHost, 0.0038, 0.0038, 0.0045, 0, baseSightY + 0.02, fz + 0.004, mats.opticGlowGreen);
      // Wide beveled rear combat notch + 2 glowing tritium dots
      for (const sx of [-0.0135, 0.0135]) {
        addBeveledExtrude(
          opticHost,
          [
            [rz - 0.008, baseSightY + 0.019],
            [rz + 0.006, baseSightY + 0.019],
            [rz + 0.009, baseSightY],
            [rz - 0.009, baseSightY],
          ],
          0.006,
          0.0012,
          mats.parkerizedSteel,
          sx
        );
        addBox(opticHost, 0.0036, 0.0036, 0.004, sx, baseSightY + 0.016, rz + 0.007, mats.opticGlowGreen);
      }
      opticCenterY = topRailY + 0.02;
    }
  } else if (att.optic === 'red_dot') {
    // Ultra-Thin CNC Machined EOTech EXPS3 / Aimpoint Holographic Sight (razor-thin bezel + clear optical glass!)
    const oz = (opticMountZ ?? (isPistol ? -0.015 : isRevolver ? -0.01 : 0.01)) - hostOffZ;
    const baseY = topRailY - hostOffY;
    // Slim QD Picatinny riser & forward CR123 battery compartment
    addBeveledExtrude(
      opticHost,
      [
        [oz - 0.042, baseY + 0.014],
        [oz + 0.032, baseY + 0.014],
        [oz + 0.036, baseY],
        [oz - 0.038, baseY],
      ],
      0.031,
      0.0022,
      mats.parkerizedSteel
    );
    addLatheZ(
      opticHost,
      [
        [0.009, oz - 0.041],
        [0.01, oz - 0.037],
        [0.01, oz - 0.012],
      ],
      0,
      baseY + 0.012,
      mats.anodizedSlate,
      16
    );
    // Razor-thin anodized side stanchions & curved top guard (unobstructed wide peripheral window!)
    const hY = baseY + 0.037;
    for (const sx of [-0.0225, 0.0225]) {
      addBeveledExtrude(
        opticHost,
        [
          [oz - 0.014, hY + 0.02],
          [oz + 0.018, hY + 0.02],
          [oz + 0.022, hY - 0.021],
          [oz - 0.018, hY - 0.021],
        ],
        0.0024,
        0.0006,
        mats.parkerizedSteel,
        sx
      );
    }
    addBeveledExtrude(
      opticHost,
      [
        [oz - 0.014, hY + 0.0225],
        [oz + 0.018, hY + 0.0225],
        [oz + 0.018, hY + 0.0195],
        [oz - 0.014, hY + 0.0195],
      ],
      0.047,
      0.0007,
      mats.parkerizedSteel
    );
    // Realistic thin anti-reflective multi-coated optic lens + crisp 2-MOA crimson holographic reticle!
    const lensPane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.041, 0.038),
      mats.scopeGlass
    );
    lensPane.position.set(0, hY, oz + 0.002);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0011, 8, 8), mats.opticGlowRed);
    dot.position.set(0, hY, oz + 0.004);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.0076, 0.0085, 28), mats.opticGlowRed);
    ring.position.set(0, hY, oz + 0.004);
    for (const [tx, ty, tw, th] of [
      [0, 0.0102, 0.0009, 0.0032],
      [0, -0.0102, 0.0009, 0.0032],
      [-0.0102, 0, 0.0032, 0.0009],
      [0.0102, 0, 0.0032, 0.0009],
    ]) {
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), mats.opticGlowRed);
      tick.position.set(tx, hY + ty, oz + 0.004);
      opticHost.add(tick);
    }
    opticHost.add(lensPane, dot, ring);
    opticCenterY = hY + hostOffY;
  } else {
    // True Thin-Walled Crystal-Clear Hollow LPVO / Precision Sniper Scope (24-segment Lathe outer + unobstructed clear glass!)
    const sLen = isSniper ? 0.32 : isPistol ? 0.13 : 0.205;
    const oz = (opticMountZ ?? (isSniper ? -0.045 : isPistol ? -0.02 : -0.025)) - hostOffZ;
    const cy = topRailY - hostOffY + 0.044;
    const innerBoreR = isPistol ? 0.016 : 0.0205;

    // Cantilever twin CNC mounting rings (clear of inner optical bore!)
    for (const rz of [oz - sLen * 0.22, oz + sLen * 0.22]) {
      addBeveledExtrude(
        opticHost,
        [
          [rz - 0.01, cy - innerBoreR - 0.002],
          [rz + 0.01, cy - innerBoreR - 0.002],
          [rz + 0.013, topRailY - hostOffY],
          [rz - 0.013, topRailY - hostOffY],
        ],
        0.025,
        0.0022,
        mats.parkerizedSteel
      );
      addHollowTubeZ(
        opticHost,
        innerBoreR + 0.0055,
        innerBoreR + 0.0055,
        innerBoreR + 0.0018,
        0.018,
        0,
        cy,
        rz,
        mats.parkerizedSteel,
        mats.scopeInnerMatte,
        22
      );
    }

    // Seamless Parabolic Turned Scope Body (thin optical wall + wide clear viewing aperture!)
    const half = sLen * 0.5;
    addLatheZ(
      opticHost,
      [
        [innerBoreR + 0.001, oz - half - 0.014],
        [innerBoreR + 0.0075, oz - half - 0.014],
        [innerBoreR + 0.0075, oz - half + 0.036],
        [innerBoreR + 0.0032, oz - half * 0.4],
        [innerBoreR + 0.0028, oz + half * 0.36],
        [innerBoreR + 0.0058, oz + half * 0.68],
        [innerBoreR + 0.0064, oz + half + 0.008],
        [innerBoreR + 0.0012, oz + half + 0.008],
      ],
      0,
      cy,
      mats.gunmetal,
      24,
      true
    );
    // Thin matte light-absorbing inner wall (strictly outside innerBoreR — 100% open & hollow!)
    const innerBore = new THREE.Mesh(
      new THREE.CylinderGeometry(innerBoreR + 0.0008, innerBoreR + 0.0008, sLen + 0.018, 22, 1, true),
      mats.scopeInnerMatte
    );
    innerBore.rotation.x = Math.PI / 2;
    innerBore.position.set(0, cy, oz - 0.003);
    opticHost.add(innerBore);

    // Knurled Elevation & Windage Precision Turrets (mounted strictly OUTSIDE tube wall — zero bore intrusion!)
    addCylY(opticHost, 0.009, 0.0095, 0.014, 0, cy + innerBoreR + 0.0105, oz, mats.anodizedSlate, 16);
    addCylY(opticHost, 0.01, 0.01, 0.0045, 0, cy + innerBoreR + 0.018, oz, mats.rubberMatte, 16);
    const sideTurret = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0085, 0.009, 0.014, 16),
      mats.anodizedSlate
    );
    sideTurret.rotation.z = Math.PI / 2;
    sideTurret.position.set(innerBoreR + 0.0105, cy, oz);
    opticHost.add(sideTurret);

    // Gently domed sapphire-coated front & rear optical lenses (curved HDRI reflection in hipfire + crystal-clear ADS sight!)
    const domeCapR = innerBoreR * 1.48;
    const rearLensGeo = new THREE.SphereGeometry(domeCapR, 22, 10, 0, Math.PI * 2, 0, 0.74);
    rearLensGeo.rotateX(Math.PI / 2);
    const rearLens = new THREE.Mesh(rearLensGeo, mats.scopeGlass);
    rearLens.position.set(0, cy, oz + half + 0.006 - domeCapR * Math.cos(0.74));
    const frontLensGeo = new THREE.SphereGeometry(domeCapR, 22, 10, 0, Math.PI * 2, 0, 0.74);
    frontLensGeo.rotateX(-Math.PI / 2);
    const frontLens = new THREE.Mesh(frontLensGeo, mats.scopeGlass);
    frontLens.position.set(0, cy, oz - half - 0.012 + domeCapR * Math.cos(0.74));
    const hairH = new THREE.Mesh(
      new THREE.PlaneGeometry(innerBoreR * 1.78, 0.00045),
      mats.rubberMatte
    );
    hairH.position.set(0, cy, oz + half * 0.42);
    const hairV = new THREE.Mesh(
      new THREE.PlaneGeometry(0.00045, innerBoreR * 1.78),
      mats.rubberMatte
    );
    hairV.position.set(0, cy, oz + half * 0.42);
    const retRing = new THREE.Mesh(
      new THREE.RingGeometry(0.0058, 0.0064, 24),
      mats.opticGlowAmber
    );
    retRing.position.set(0, cy, oz + half * 0.42 + 0.001);
    const retDot = new THREE.Mesh(new THREE.SphereGeometry(0.0011, 8, 8), mats.opticGlowAmber);
    retDot.position.set(0, cy, oz + half * 0.42 + 0.0015);
    opticHost.add(rearLens, frontLens, hairH, hairV, retRing, retDot);
    opticCenterY = cy + hostOffY;
  }

  // ===========================================================================
  // 4. ATTACHMENT SLOT 3: UNDERBARREL (Calibrated Matte Polymer Vertical/Angled Grips & Flush Rail Adapter!)
  // ===========================================================================
  let laserBeam: THREE.Mesh | null = null;
  let laserOrigin: THREE.Vector3 | null = null;

  if (att.underbarrel === 'vertical_grip' && !isPistol && !isRevolver) {
    // Flush under-rail adapter strip so every GLB grip seats 100% solid against the handguard
    if (usingRealGlbWeapon || (isSniper && assets?.boltRifle)) {
      addPicatinnyRail(root, 0, underRailY + 0.0015, underRailZ, 0.095, 0.018, mats.parkerizedSteel, false);
    }
    if (assets?.verticalGrip) {
      const vg = assets.verticalGrip.clone(true);
      calibrateGlbMaterials(vg, 'grip_polymer');
      vg.position.set(0, underRailY + 0.002, underRailZ);
      root.add(vg);
    } else {
      addBeveledExtrude(
        root,
        [
          [underRailZ - 0.022, underRailY + 0.008],
          [underRailZ + 0.022, underRailY + 0.008],
          [underRailZ + 0.018, underRailY - 0.012],
          [underRailZ - 0.018, underRailY - 0.012],
        ],
        0.026,
        0.0025,
        mats.parkerizedSteel
      );
      const vgrip = new THREE.Mesh(
        new THREE.LatheGeometry(
          [
            new THREE.Vector2(0.013, 0),
            new THREE.Vector2(0.017, 0.01),
            new THREE.Vector2(0.0145, 0.045),
            new THREE.Vector2(0.016, 0.09),
            new THREE.Vector2(0.014, 0.112),
          ],
          18
        ),
        mats.polymerStippled
      );
      vgrip.position.set(0, underRailY - 0.118, underRailZ);
      vgrip.castShadow = true;
      root.add(vgrip);
    }
  } else if (att.underbarrel === 'angled_grip' && !isPistol && !isRevolver) {
    if (usingRealGlbWeapon || (isSniper && assets?.boltRifle)) {
      addPicatinnyRail(root, 0, underRailY + 0.0015, underRailZ, 0.115, 0.018, mats.parkerizedSteel, false);
    }
    if (assets?.angledGrip) {
      const ag = assets.angledGrip.clone(true);
      calibrateGlbMaterials(ag, 'grip_polymer');
      ag.position.set(0, underRailY + 0.003, underRailZ);
      root.add(ag);
    } else {
      addBeveledExtrude(
        root,
        [
          [underRailZ - 0.068, underRailY + 0.006],
          [underRailZ + 0.065, underRailY + 0.006],
          [underRailZ + 0.056, underRailY - 0.024],
          [underRailZ - 0.015, underRailY - 0.046],
          [underRailZ - 0.058, underRailY - 0.046],
          [underRailZ - 0.068, underRailY - 0.016],
        ],
        0.028,
        0.004,
        mats.polymerStippled
      );
    }
  } else if (att.underbarrel === 'laser' && stats.laserVisible) {
    const mountVec =
      sideMountPos ??
      new THREE.Vector3(
        isPistol || isRevolver ? 0 : 0.028,
        isPistol || isRevolver ? underRailY - 0.012 : 0.018,
        isPistol || isRevolver ? underRailZ : underRailZ - 0.04
      );
    const lx = mountVec.x;
    const ly = mountVec.y;
    const lz = mountVec.z;

    if (assets?.laser) {
      const las = assets.laser.clone(true);
      calibrateGlbMaterials(las, 'grip_polymer');
      las.position.set(lx, ly, lz);
      if (isPistol || isRevolver) {
        const sScale = 0.72;
        las.scale.setScalar(sScale);
        if (isPistol) {
          las.rotation.z = -Math.PI / 2;
        }
        laserOrigin = new THREE.Vector3(
          isPistol ? lx : lx + 0.018 * sScale,
          isPistol ? ly - 0.018 * sScale : ly,
          lz - 0.048 * sScale
        );
      } else {
        laserOrigin = new THREE.Vector3(lx + 0.018, ly, lz - 0.048);
      }
      root.add(las);
      const lens = new THREE.Mesh(
        new THREE.SphereGeometry(0.0036, 10, 10),
        mats.opticGlowRed
      );
      lens.position.copy(laserOrigin);
      root.add(lens);
    } else {
      addBeveledExtrude(
        root,
        [
          [lz - 0.044, ly + 0.012],
          [lz + 0.044, ly + 0.012],
          [lz + 0.044, ly - 0.011],
          [lz - 0.044, ly - 0.011],
        ],
        0.024,
        0.003,
        mats.cerakoteFDE,
        lx
      );
      const lens = new THREE.Mesh(
        new THREE.SphereGeometry(0.0042, 10, 10),
        mats.opticGlowRed
      );
      lens.position.set(lx, ly + 0.002, lz - 0.054);
      root.add(lens);
      laserOrigin = new THREE.Vector3(lx, ly + 0.002, lz - 0.056);
    }

    if (includeLaserBeam && laserOrigin) {
      // Unit 1.0m beam along +Z (0 -> +1) so Three.js Mesh.lookAt(hitPos) aims +Z straight onto the wall dot!
      const beamGeo = new THREE.CylinderGeometry(0.0018, 0.0018, 1.0, 6);
      beamGeo.rotateX(Math.PI / 2);
      beamGeo.translate(0, 0, 0.5);
      laserBeam = new THREE.Mesh(
        beamGeo,
        new THREE.MeshBasicMaterial({
          color: 0xff1e2e,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        })
      );
      laserBeam.position.copy(laserOrigin);
      laserBeam.rotation.y = Math.PI;
      laserBeam.scale.set(1, 1, 3.2);
      root.add(laserBeam);
    }
  }

  // ===========================================================================
  // 5. ATTACHMENT SLOT 4: PROCEDURAL MAGAZINE (ONLY WHEN NOT ALREADY BUILT INTO REAL GLB!)
  // ===========================================================================
  if (
    !usingRealGlbWeapon &&
    !isShotgun &&
    !isRevolver &&
    !(isSniper && assets?.boltRifle) &&
    !(isPistol && assets?.servicePistol && att.magazine === 'standard')
  ) {
    const isAkCurve = weaponId === 'vanguard';
    const baseMagH = isPistol ? 0.09 : isSmg ? 0.17 : isSniper ? 0.115 : 0.165;
    const magH =
      att.magazine === 'extended'
        ? baseMagH * 1.38
        : att.magazine === 'fast_mag'
          ? baseMagH * 0.82
          : baseMagH;
    const magW = isPistol ? 0.021 : isSmg ? 0.024 : 0.03;
    const magD = isPistol ? 0.034 : isSmg ? 0.036 : isSniper ? 0.082 : 0.06;
    const topY = isPistol ? -0.055 : -0.038;
    const baseZ = isPistol ? gripZ + 0.015 : magZ;

    // Authentic curved banana magazine silhouette for K-47 / subtle canted PMAG for rifles & SMGs!
    const curveShiftMid = isAkCurve ? -0.016 : isSmg ? 0.018 : isPistol ? 0.015 : -0.006;
    const curveShiftBot = isAkCurve ? -0.052 : isSmg ? 0.038 : isPistol ? 0.035 : -0.018;
    const zBack = baseZ + magD * 0.5;
    const zFront = baseZ - magD * 0.5;
    const yMid = topY - magH * 0.5;
    const yBot = topY - magH;

    const procMagGroup = new THREE.Group();
    addBeveledExtrude(
      procMagGroup,
      [
        [zFront, topY],
        [zBack, topY],
        [zBack + curveShiftMid, yMid],
        [zBack + curveShiftBot, yBot],
        [zFront + curveShiftBot, yBot + 0.008],
        [zFront + curveShiftMid, yMid],
      ],
      magW,
      0.003,
      isAkCurve ? mats.anodizedDark : mats.polymerStippled
    );
    // Floorplate bumper
    addBeveledExtrude(
      procMagGroup,
      [
        [zFront + curveShiftBot - 0.005, yBot + 0.012],
        [zBack + curveShiftBot + 0.005, yBot + 0.004],
        [zBack + curveShiftBot + 0.006, yBot - 0.008],
        [zFront + curveShiftBot - 0.006, yBot],
      ],
      magW + 0.005,
      0.002,
      mats.rubberMatte
    );
    // Fast-Mag rubber ranger pull-loop & tactical amber identification band
    if (att.magazine === 'fast_mag') {
      const bandZ = baseZ + curveShiftBot * 0.72;
      const bandY = topY - magH * 0.72;
      addBox(procMagGroup, magW + 0.009, 0.022, magD + 0.006, 0, bandY, bandZ, mats.accentAmber);
      const loop = new THREE.Mesh(
        new THREE.TorusGeometry(0.017, 0.0042, 8, 16, Math.PI),
        mats.rubberMatte
      );
      loop.rotation.x = Math.PI;
      loop.rotation.y = Math.PI / 2;
      loop.position.set(0, yBot - 0.006, baseZ + curveShiftBot);
      procMagGroup.add(loop);
    }
    root.add(procMagGroup);
    if (!magazinePart) {
      magazinePart = procMagGroup;
      magazineBasePos = procMagGroup.position.clone();
      magGrabPos.set(0, yMid, baseZ);
    }
  }

  // ===========================================================================
  // 6. ANATOMICALLY SCULPTED BLACK-OPS SPEC-OPS ARMS, GPS WATCH & HARD-KNUCKLE GLOVES
  // ===========================================================================
  const resolvedSupportZ = isPistol || isRevolver ? gripZ - 0.02 : underRailZ;
  const resolvedSupportY =
    att.underbarrel === 'vertical_grip' && !isPistol && !isRevolver
      ? underRailY - 0.062
      : att.underbarrel === 'angled_grip' && !isPistol && !isRevolver
        ? underRailY - 0.024
        : supportHandYOverride !== null
          ? supportHandYOverride
          : isPistol || isRevolver
            ? -0.058
            : underRailY - 0.008;

  const gripPos = new THREE.Vector3(0, -0.052, gripZ);
  const supportPos = new THREE.Vector3(
    0,
    resolvedSupportY,
    // Clamp 3rd-person IK support grab slightly closer on long rifles so elbows bend naturally
    isPistol || isRevolver ? gripZ - 0.015 : Math.max(-0.29, resolvedSupportZ)
  );

  let handsGroup: THREE.Group | null = null;
  let leftHandGroup: THREE.Group | null = null;
  let rightHandGroup: THREE.Group | null = null;
  let triggerFingerGroup: THREE.Group | null = null;
  let leftHandBasePos = new THREE.Vector3();
  let leftHandBaseRot = new THREE.Euler();
  if (includeHands) {
    const builtHands = buildRealisticFirstPersonHands({
      mats,
      team,
      isPistol: isPistol || isRevolver,
      isRevolver,
      gripZ,
      supportZ: resolvedSupportZ,
      supportY: resolvedSupportY,
      includeLeftHand: true,
    });
    handsGroup = builtHands.group;
    leftHandGroup = builtHands.leftHand;
    rightHandGroup = builtHands.rightHand;
    triggerFingerGroup = builtHands.triggerFinger;
    if (leftHandGroup) {
      leftHandBasePos = leftHandGroup.position.clone();
      leftHandBaseRot = leftHandGroup.rotation.clone();
    }
    root.add(handsGroup);
  }

  return {
    root,
    muzzleTip: new THREE.Vector3(0, barrelY, muzzleTipZ),
    ejectPort,
    opticCenterY,
    animatedPart,
    animatedPartBaseZ,
    magazinePart,
    magazineBasePos,
    reloadShellMesh,
    reloadStyle,
    magGrabPos,
    chargeGrabPos,
    laserBeam,
    laserOrigin,
    gripPos,
    supportPos,
    isTwoHanded: true,
    handsGroup,
    leftHandGroup,
    leftHandBasePos,
    leftHandBaseRot,
    rightHandGroup,
    triggerFingerGroup,
  };
}

/**
 * DEADSHIFT v8 Black Ops Tier-1 Special-Forces First-Person Arms & Tactical Hands:
 * - MultiCam-Black / Crye G3 Ripstop sculpted muscular forearm sleeves with rolled cuff fold,
 *   Velcro wrist strap & stitched Spec-Ops IR flag callsign patch!
 * - Illuminated Garmin/Suunto Military GPS Wristwatch (readable digital dial) + Paracord Bracelet!
 * - Oakley/Mechanix Hard-Knuckle Spec-Ops Gloves with 4 raised carbon-fiber knuckle domes,
 *   padded dorsal finger-joint armor ridges & individually articulated 5-finger wrap!
 */
function buildRealisticFirstPersonHands(params: {
  mats: MaterialLibrary;
  team: 'attack' | 'defense';
  isPistol: boolean;
  isRevolver?: boolean;
  gripZ: number;
  supportZ: number;
  supportY: number;
  includeLeftHand?: boolean;
}): {
  group: THREE.Group;
  leftHand: THREE.Group | null;
  rightHand: THREE.Group;
  triggerFinger: THREE.Group;
} {
  const {
    mats,
    team,
    isPistol,
    isRevolver = false,
    gripZ,
    supportZ,
    supportY,
    includeLeftHand = true,
  } = params;
  const g = new THREE.Group();
  const sleeveMat = team === 'attack' ? mats.sleeveMultiCamAttack : mats.sleeveMultiCamDefense;
  const flagPatchMat = team === 'attack' ? mats.flagPatchAttack : mats.flagPatchDefense;

  const addFinger = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    len1: number,
    len2: number,
    rad: number,
    rot1: [number, number, number],
    curl2: number
  ): THREE.Group => {
    const base = new THREE.Group();
    base.position.set(x, y, z);
    base.rotation.set(rot1[0], rot1[1], rot1[2]);
    const ph1 = new THREE.Mesh(new THREE.CapsuleGeometry(rad, len1, 6, 8), mats.gloveLeather);
    ph1.position.z = -len1 * 0.5;
    ph1.rotation.x = Math.PI / 2;
    // Molded protective dorsal finger-joint rubber/carbon pad
    const pad1 = new THREE.Mesh(
      new THREE.BoxGeometry(rad * 1.45, rad * 0.7, len1 * 0.65),
      mats.gloveCarbon
    );
    pad1.position.set(0, rad * 0.72, -len1 * 0.5);
    base.add(ph1, pad1);

    const mid = new THREE.Group();
    mid.position.z = -len1;
    mid.rotation.y = curl2;
    const ph2 = new THREE.Mesh(new THREE.CapsuleGeometry(rad * 0.88, len2, 6, 8), mats.gloveLeather);
    ph2.position.z = -len2 * 0.5;
    ph2.rotation.x = Math.PI / 2;
    mid.add(ph2);
    base.add(mid);
    parent.add(base);
    return base;
  };

  // Helper: orient any cylinder/lathe mesh cleanly along exact 3D wrist -> elbow vector
  const orientAlong = (obj: THREE.Object3D, start: THREE.Vector3, end: THREE.Vector3, tPos: number) => {
    const dir = end.clone().sub(start).normalize();
    obj.position.copy(start).lerp(end, tPos);
    obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  };

  // Anatomically muscular Crye G3 rolled combat sleeve with natural folded fabric pleats!
  const makeSpecOpsSleeveGeo = (len: number) =>
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.036, -len * 0.5),
        new THREE.Vector2(0.044, -len * 0.45), // Thick rolled sleeve cuff fold!
        new THREE.Vector2(0.041, -len * 0.36),
        new THREE.Vector2(0.046, -len * 0.24), // Forearm muscle swell + fabric crease
        new THREE.Vector2(0.044, -len * 0.12),
        new THREE.Vector2(0.052, len * 0.08),
        new THREE.Vector2(0.056, len * 0.32),
        new THREE.Vector2(0.053, len * 0.5),
      ],
      18
    );

  // --- RIGHT TRIGGER HAND (Snugly wrapped around pistol grip + Sleek Flush Carbon-Shell Glove!) ---
  const rHand = new THREE.Group();
  rHand.position.set(0.015, -0.056, gripZ + 0.026);
  const rPalm = new THREE.Mesh(new THREE.CapsuleGeometry(0.027, 0.042, 8, 12), mats.gloveLeather);
  rPalm.scale.set(0.78, 1.0, 1.1);
  rPalm.rotation.x = 0.28;
  // Sleek integrated matte carbon-fiber knuckle shell (flush on metacarpals — zero protruding spheres!)
  const rKnuckle = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, 0.046, 6, 12), mats.gloveCarbon);
  rKnuckle.scale.set(0.72, 1.0, 1.12);
  rKnuckle.position.set(0.0135, 0.011, -0.016);
  rKnuckle.rotation.x = 0.24;
  rHand.add(rPalm, rKnuckle);

  // Trigger Index Finger (curled naturally onto trigger guard for handguns/revolvers & rifles!) + 3 Grip Fingers + Thumb
  const triggerFinger = addFinger(
    rHand,
    0.009,
    0.025,
    -0.016,
    0.029,
    0.019,
    0.0068,
    isRevolver ? [0.07, 0.72, 0] : isPistol ? [0.08, 0.78, 0] : [0.04, 0.36, 0],
    isRevolver ? 1.0 : isPistol ? 1.02 : 0.76
  );
  addFinger(rHand, 0.01, 0.003, -0.01, 0.024, 0.019, 0.0072, [0.12, 1.38, 0], 1.12);
  addFinger(rHand, 0.009, -0.013, -0.007, 0.023, 0.018, 0.007, [0.14, 1.42, 0], 1.12);
  addFinger(rHand, 0.008, -0.028, -0.004, 0.02, 0.016, 0.0065, [0.16, 1.45, 0], 1.12);
  addFinger(rHand, -0.02, 0.026, -0.002, 0.025, 0.019, 0.008, [-0.12, -0.35, 0], -0.5);

  const rWristStart = new THREE.Vector3(0.01, -0.012, 0.014);
  const rElbowEnd = new THREE.Vector3(0.115, -0.22, 0.34);
  // Glove Velcro Wrist Cuff + Brief Tanned Wrist Skin + Rolled MultiCam Black Crye Sleeve!
  const rGloveCuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.029, 0.032, 0.068, 14),
    mats.gloveCarbon
  );
  orientAlong(rGloveCuff, rWristStart, rElbowEnd, 0.07);
  const rSkinWrist = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.033, 0.05, 14),
    mats.skinTactical
  );
  orientAlong(rSkinWrist, rWristStart, rElbowEnd, 0.17);
  const rForearm = new THREE.Mesh(makeSpecOpsSleeveGeo(0.36), sleeveMat);
  orientAlong(rForearm, rWristStart, rElbowEnd, 0.56);
  rHand.add(rGloveCuff, rSkinWrist, rForearm);
  g.add(rHand);

  if (!includeLeftHand) {
    return { group: g, leftHand: null, rightHand: rHand, triggerFinger };
  }

  // --- LEFT SUPPORT HAND (C-Clamp Spec-Ops Glove + Illuminated Garmin GPS Watch + Rolled MultiCam Sleeve!) ---
  const lHand = new THREE.Group();
  const lX = isPistol ? -0.022 : -0.014;
  lHand.position.set(lX, supportY - 0.005, supportZ);

  const lPalm = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.045, 8, 12), mats.gloveLeather);
  lPalm.scale.set(1.04, 0.72, 1.14);
  lPalm.rotation.z = Math.PI / 2;
  const lKnuckle = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.044, 6, 12), mats.gloveCarbon);
  lKnuckle.scale.set(1.0, 0.72, 1.05);
  lKnuckle.position.set(-0.013, -0.006, -0.015);
  lKnuckle.rotation.z = Math.PI / 2;
  lHand.add(lPalm, lKnuckle);

  // 4 Support Fingers cupping tightly under & up right side of handguard + C-clamp thumb
  for (let i = 0; i < 4; i++) {
    const fz = -0.024 + i * 0.015;
    addFinger(lHand, 0.015, -0.008, fz, 0.025, 0.02, 0.0072, [-0.58, -1.28, 0], -0.78);
  }
  addFinger(lHand, -0.021, 0.017, -0.008, 0.03, 0.022, 0.0082, [-0.24, 0.14, 0], 0.22);

  const lWristStart = new THREE.Vector3(-0.012, -0.004, 0.01);
  const lElbowEnd = new THREE.Vector3(-0.145, -0.34, 0.36);

  // 1. Glove Velcro Cuff + Closure Strap
  const lWristCuff = new THREE.Mesh(
    new THREE.CylinderGeometry(0.029, 0.032, 0.068, 14),
    mats.gloveCarbon
  );
  orientAlong(lWristCuff, lWristStart, lElbowEnd, 0.065);

  // 2. Exposed Tanned Spec-Ops Wrist Skin Band (between glove cuff & rolled MultiCam sleeve!)
  const lSkinWrist = new THREE.Mesh(
    new THREE.CylinderGeometry(0.031, 0.034, 0.075, 14),
    mats.skinTactical
  );
  orientAlong(lSkinWrist, lWristStart, lElbowEnd, 0.18);

  // 3. GARMIN / SUUNTO TACTICAL MILITARY GPS WRISTWATCH + PARACORD BRACELET (EXACT Dorsal Wrist Alignment Facing Eye!)
  const watchAnchor = new THREE.Group();
  orientAlong(watchAnchor, lWristStart, lElbowEnd, 0.165);
  // Matte nylon NATO strap wrapping seamlessly around the tanned wrist
  const watchStrap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0355, 0.0355, 0.024, 16),
    mats.rubberMatte
  );
  watchAnchor.add(watchStrap);

  // Place watch directly in lHand space on the exact dorsal upper wrist normal pointing toward player's eyes!
  const wristCenter = lWristStart.clone().lerp(lElbowEnd, 0.165);
  const toEyeDir = new THREE.Vector3(-0.08, 0.76, 0.64).normalize();
  const watchCaseGrp = new THREE.Group();
  watchCaseGrp.position.copy(wristCenter).addScaledVector(toEyeDir, 0.0335);
  watchCaseGrp.lookAt(watchCaseGrp.position.clone().add(toEyeDir));
  const bezel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0225, 0.024, 0.01, 20),
    mats.anodizedDark
  );
  bezel.rotation.x = Math.PI / 2;
  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.0198, 0.002, 6, 20),
    mats.parkerizedSteel
  );
  innerRing.position.z = 0.0048;
  const dialFace = new THREE.Mesh(new THREE.CircleGeometry(0.0188, 20), mats.watchFaceMat);
  dialFace.position.z = 0.0054;
  const crownBtn = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.0065, 0.005), mats.brushedSteel);
  crownBtn.position.set(0.023, 0.004, 0);
  const crownBtn2 = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.0055, 0.005), mats.anodizedDark);
  crownBtn2.position.set(0.023, -0.0065, 0);
  watchCaseGrp.add(bezel, innerRing, dialFace, crownBtn, crownBtn2);
  lHand.add(watchCaseGrp);

  // Braided Paracord Survival Bracelet + Seamless Rolled MultiCam Cuff Fold right behind the watch!
  const paracord = new THREE.Mesh(
    new THREE.TorusGeometry(0.0345, 0.0066, 8, 18),
    mats.paracordMat
  );
  paracord.rotation.x = Math.PI / 2;
  paracord.position.y = 0.026;
  const rolledCuff = new THREE.Mesh(
    new THREE.TorusGeometry(0.037, 0.0092, 10, 20),
    sleeveMat
  );
  rolledCuff.rotation.x = Math.PI / 2;
  rolledCuff.position.y = 0.046;
  watchAnchor.add(paracord, rolledCuff);

  // 4. Anatomically Muscular Rolled MultiCam Black Crye G3 Forearm Sleeve + Velcro Flag Patch!
  const lForearm = new THREE.Mesh(makeSpecOpsSleeveGeo(0.37), sleeveMat);
  orientAlong(lForearm, lWristStart, lElbowEnd, 0.56);

  const patchHolder = new THREE.Group();
  orientAlong(patchHolder, lWristStart, lElbowEnd, 0.42);
  const sleevePatch = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.056, 0.005), flagPatchMat);
  sleevePatch.position.set(-0.044, 0, -0.012);
  sleevePatch.rotation.y = -1.2;
  patchHolder.add(sleevePatch);

  lHand.add(lWristCuff, lSkinWrist, watchAnchor, lForearm, patchHolder);
  g.add(lHand);

  return { group: g, leftHand: lHand, rightHand: rHand, triggerFinger };
}

function buildTacticalKnife(
  root: THREE.Group,
  mats: MaterialLibrary,
  includeHands: boolean,
  team: 'attack' | 'defense',
  assets?: DeadshiftAssetLoader
): BuiltWeaponModel {
  if (assets?.combatKnife) {
    // Real Sculpted High-Poly PBR Combat Knife GLB (calibrated black-oxide blade & matte ribbed grip!)
    const knifeHolder = new THREE.Group();
    const kClone = assets.combatKnife.clone(true);
    kClone.traverse((ch) => {
      if (!(ch instanceof THREE.Mesh) || !ch.material) return;
      const list = Array.isArray(ch.material) ? ch.material : [ch.material];
      const next = list.map((raw) => {
        if (!(raw instanceof THREE.MeshStandardMaterial)) return raw;
        const m = raw.clone();
        const nm = (m.name || ch.name || '').toLowerCase();
        if (nm.includes('blade') || nm.includes('steel')) {
          m.color.multiplyScalar(0.32);
          m.metalness = 0.62;
          m.roughness = 0.44;
          m.envMapIntensity = 0.65;
        } else {
          m.roughness = 0.78;
          m.envMapIntensity = 0.52;
        }
        return m;
      });
      ch.material = Array.isArray(ch.material) ? next : next[0];
    });
    knifeHolder.add(kClone);
    knifeHolder.position.set(0.018, -0.032, -0.02);
    knifeHolder.rotation.set(-0.68, 0.08, -0.14);
    knifeHolder.scale.setScalar(1.06);
    root.add(knifeHolder);
  } else {
    // Sculpted Tanto Combat Knife fallback
    addBeveledExtrude(
      root,
      [
        [-0.255, 0.012],
        [-0.21, 0.024],
        [-0.03, 0.024],
        [-0.03, -0.006],
        [-0.2, -0.006],
      ],
      0.0045,
      0.0018,
      mats.brushedSteel
    );
    addBox(root, 0.007, 0.006, 0.12, 0, 0.014, -0.11, mats.parkerizedSteel);
    addBeveledExtrude(
      root,
      [
        [-0.038, 0.034],
        [-0.024, 0.034],
        [-0.024, -0.024],
        [-0.038, -0.024],
      ],
      0.02,
      0.003,
      mats.parkerizedSteel
    );
    addBeveledExtrude(
      root,
      [
        [-0.024, 0.018],
        [0.105, 0.022],
        [0.115, 0.005],
        [0.105, -0.014],
        [-0.024, -0.016],
      ],
      0.022,
      0.005,
      mats.polymerStippled
    );
  }

  let handsGroup: THREE.Group | null = null;
  let leftHandGroup: THREE.Group | null = null;
  let rightHandGroup: THREE.Group | null = null;
  let leftHandBasePos = new THREE.Vector3();
  let leftHandBaseRot = new THREE.Euler();
  if (includeHands) {
    const built = buildRealisticFirstPersonHands({
      mats,
      team,
      isPistol: true,
      gripZ: 0.015,
      supportZ: -0.14,
      supportY: -0.24,
      includeLeftHand: false,
    });
    handsGroup = built.group;
    leftHandGroup = built.leftHand;
    rightHandGroup = built.rightHand;
    if (leftHandGroup) {
      leftHandBasePos = leftHandGroup.position.clone();
      leftHandBaseRot = leftHandGroup.rotation.clone();
    }
    root.add(handsGroup);
  }

  return {
    root,
    muzzleTip: new THREE.Vector3(0, 0.04, -0.24),
    ejectPort: new THREE.Vector3(0, 0, 0),
    opticCenterY: 0.02,
    animatedPart: null,
    animatedPartBaseZ: 0,
    magazinePart: null,
    magazineBasePos: new THREE.Vector3(),
    reloadShellMesh: null,
    reloadStyle: 'none',
    magGrabPos: new THREE.Vector3(),
    chargeGrabPos: new THREE.Vector3(),
    laserBeam: null,
    laserOrigin: null,
    gripPos: new THREE.Vector3(0.01, -0.04, 0.01),
    supportPos: new THREE.Vector3(0.01, -0.04, 0.01),
    isTwoHanded: false,
    handsGroup,
    leftHandGroup,
    leftHandBasePos,
    leftHandBaseRot,
    rightHandGroup,
  };
}

function buildGrenadeModel(
  root: THREE.Group,
  gType: GrenadeType,
  mats: MaterialLibrary,
  includeHands: boolean,
  team: 'attack' | 'defense',
  assets?: DeadshiftAssetLoader
): BuiltWeaponModel {
  const glbSource =
    gType === 'smoke'
      ? assets?.smokeGrenade
      : gType === 'flash'
        ? assets?.flashGrenade
        : gType === 'he'
          ? assets?.fragGrenade
          : assets?.incendiaryGrenade;

  if (glbSource) {
    // Real Sculpted PBR Grenade GLB (modelled fuze, striker lever spoon, split pin & pull ring!)
    const gClone = glbSource.clone(true);
    gClone.scale.setScalar(1.22);
    gClone.position.set(0.01, -0.012, -0.01);
    gClone.rotation.y = -0.35;
    root.add(gClone);
  } else if (gType === 'he') {
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.046, 20, 16),
      new THREE.MeshStandardMaterial({ color: 0x3b4a36, roughness: 0.62, metalness: 0.35 })
    );
    body.scale.set(0.95, 1.12, 0.95);
    addCylY(root, 0.015, 0.018, 0.032, 0, 0.056, 0, mats.gunmetal, 14);
    addBeveledExtrude(
      root,
      [
        [-0.006, 0.068],
        [0.006, 0.068],
        [0.012, 0.0],
        [0.0, 0.0],
      ],
      0.01,
      0.002,
      mats.anodizedSlate,
      -0.034
    );
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0032, 8, 18), mats.brushedSteel);
    ring.position.set(0.024, 0.06, 0);
    root.add(body, ring);
  } else if (gType === 'molotov') {
    const bottle = new THREE.Mesh(
      new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.036, -0.065),
          new THREE.Vector2(0.037, 0.025),
          new THREE.Vector2(0.016, 0.075),
          new THREE.Vector2(0.015, 0.115),
          new THREE.Vector2(0.018, 0.12),
        ],
        20
      ),
      new THREE.MeshPhysicalMaterial({
        color: 0xb45309,
        roughness: 0.12,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.76,
      })
    );
    const wick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.011, 0.013, 0.05, 10),
      mats.corduraAttack
    );
    wick.position.set(0.008, 0.135, 0);
    wick.rotation.z = -0.35;
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.022, 0.052, 10),
      mats.opticGlowAmber
    );
    flame.position.set(0.018, 0.17, 0);
    root.add(bottle, wick, flame);
  } else {
    const col = gType === 'smoke' ? 0x64748b : 0x262c34;
    const bandMat = gType === 'smoke' ? mats.patchDefense : mats.opticGlowAmber;
    addCylY(
      root,
      0.036,
      0.036,
      0.136,
      0,
      0,
      0,
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.44, metalness: 0.62 }),
      20
    );
    addCylY(root, 0.0375, 0.0375, 0.022, 0, 0.02, 0, bandMat, 20);
    addCylY(root, 0.017, 0.02, 0.026, 0, 0.076, 0, mats.gunmetal, 14);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.016, 0.0032, 8, 18), mats.brushedSteel);
    ring.position.set(0.024, 0.078, 0);
    root.add(ring);
  }

  let handsGroup: THREE.Group | null = null;
  let leftHandGroup: THREE.Group | null = null;
  let rightHandGroup: THREE.Group | null = null;
  let leftHandBasePos = new THREE.Vector3();
  let leftHandBaseRot = new THREE.Euler();
  if (includeHands) {
    const built = buildRealisticFirstPersonHands({
      mats,
      team,
      isPistol: true,
      gripZ: 0.01,
      supportZ: -0.04,
      supportY: -0.22,
      includeLeftHand: false,
    });
    handsGroup = built.group;
    leftHandGroup = built.leftHand;
    rightHandGroup = built.rightHand;
    if (leftHandGroup) {
      leftHandBasePos = leftHandGroup.position.clone();
      leftHandBaseRot = leftHandGroup.rotation.clone();
    }
    root.add(handsGroup);
  }

  return {
    root,
    muzzleTip: new THREE.Vector3(0, 0, -0.1),
    ejectPort: new THREE.Vector3(0, 0, 0),
    opticCenterY: 0,
    animatedPart: null,
    animatedPartBaseZ: 0,
    magazinePart: null,
    magazineBasePos: new THREE.Vector3(),
    reloadShellMesh: null,
    reloadStyle: 'none',
    magGrabPos: new THREE.Vector3(),
    chargeGrabPos: new THREE.Vector3(),
    laserBeam: null,
    laserOrigin: null,
    gripPos: new THREE.Vector3(0.01, -0.02, 0.0),
    supportPos: new THREE.Vector3(0.01, -0.02, 0.0),
    isTwoHanded: false,
    handsGroup,
    leftHandGroup,
    leftHandBasePos,
    leftHandBaseRot,
    rightHandGroup,
  };
}

// =============================================================================
// HARD-SURFACE CAD GEOMETRY HELPERS (BEVELED EXTRUDE, LATHE, HOLLOW BORE, RAILS)
// =============================================================================

/**
 * Extrudes a 2D CAD side-profile `ptsZY = [[z, y], ...]` along X with 3-segment chamfered bevels
 * and optional recessed/cutout `holes` (skeleton stocks, M-LOK vents, muzzle brake ports!).
 */
function addBeveledExtrude(
  parent: THREE.Object3D,
  ptsZY: Array<[number, number]>,
  widthX: number,
  bevel: number,
  mat: THREE.Material,
  xCenter = 0,
  holes?: Array<Array<[number, number]>>
): THREE.Mesh {
  const shape = new THREE.Shape();
  shape.moveTo(ptsZY[0][0], ptsZY[0][1]);
  for (let i = 1; i < ptsZY.length; i++) {
    shape.lineTo(ptsZY[i][0], ptsZY[i][1]);
  }
  shape.closePath();

  if (holes) {
    for (const h of holes) {
      const p = new THREE.Path();
      p.moveTo(h[0][0], h[0][1]);
      for (let i = 1; i < h.length; i++) p.lineTo(h[i][0], h[i][1]);
      p.closePath();
      shape.holes.push(p);
    }
  }

  const depth = Math.max(0.001, widthX - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 12,
  });
  geo.translate(0, 0, -depth * 0.5);
  // Rotate so shapeX -> +Z, shapeY -> +Y, shapeZ -> -X
  geo.rotateY(-Math.PI / 2);

  const m = new THREE.Mesh(geo, mat);
  m.position.x = xCenter;
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** Smooth CNC Lathe profile along Z axis (`pairs = [[radius, z], ...]`) */
function addLatheZ(
  parent: THREE.Object3D,
  pairs: Array<[number, number]>,
  x: number,
  y: number,
  mat: THREE.Material,
  segs = 20,
  doubleSided = false
): THREE.Mesh {
  const pts = pairs.map(([r, z]) => new THREE.Vector2(r, z));
  const geo = new THREE.LatheGeometry(pts, segs);
  geo.rotateX(Math.PI / 2);
  let useMat = mat;
  if (doubleSided && mat instanceof THREE.MeshStandardMaterial && mat.side !== THREE.DoubleSide) {
    const cloned = mat.clone();
    cloned.side = THREE.DoubleSide;
    useMat = cloned;
  }
  const m = new THREE.Mesh(geo, useMat);
  m.position.set(x, y, 0);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

/** Ergonomic contoured tactical pistol grip with subtle finger-groove swells & beavertail */
function addErgonomicGrip(
  parent: THREE.Object3D,
  topZ: number,
  topY: number,
  width: number,
  height: number,
  angleRad: number,
  mat: THREE.Material
): void {
  const dz = Math.sin(angleRad) * height;
  const dy = Math.cos(angleRad) * height;
  addBeveledExtrude(
    parent,
    [
      [topZ - 0.022, topY],
      [topZ + 0.028, topY],
      [topZ + 0.022 + dz * 0.35, topY - dy * 0.32],
      [topZ + 0.028 + dz * 0.72, topY - dy * 0.72],
      [topZ + 0.024 + dz, topY - dy],
      [topZ - 0.022 + dz, topY - dy + 0.008],
      [topZ - 0.02 + dz * 0.62, topY - dy * 0.62],
      [topZ - 0.024 + dz * 0.32, topY - dy * 0.32],
    ],
    width,
    0.0055,
    mat
  );
}

/** Curved beveled trigger guard + contoured trigger blade */
function addCurvedTriggerGuard(
  parent: THREE.Object3D,
  z: number,
  y: number,
  mat: THREE.Material
): void {
  addBeveledExtrude(
    parent,
    [
      [z - 0.032, y + 0.018],
      [z + 0.032, y + 0.018],
      [z + 0.028, y - 0.018],
      [z - 0.026, y - 0.018],
    ],
    0.011,
    0.0018,
    mat,
    0,
    [
      [
        [z - 0.022, y + 0.014],
        [z + 0.022, y + 0.014],
        [z + 0.02, y - 0.012],
        [z - 0.018, y - 0.012],
      ],
    ]
  );
  // Curved trigger shoe
  addBeveledExtrude(
    parent,
    [
      [z + 0.002, y + 0.014],
      [z + 0.009, y + 0.014],
      [z + 0.014, y - 0.008],
      [z + 0.007, y - 0.009],
    ],
    0.0045,
    0.001,
    matsFallbackSteel(mat)
  );
}

function matsFallbackSteel(mat: THREE.Material): THREE.Material {
  return mat;
}

/** Skeletonized Magpul CTR / Precision PRS Collapsible Buttstock with cutout hole & rubber buttpad! */
function addSkeletonStock(
  parent: THREE.Object3D,
  zCenter: number,
  yCenter: number,
  len: number,
  mats: MaterialLibrary,
  precisionCheekRiser: boolean
): void {
  const zFront = zCenter - len * 0.5;
  const zBack = zCenter + len * 0.5;
  // Anodized Mil-Spec Buffer Tube
  addLatheZ(
    parent,
    [
      [0.016, zFront - 0.01],
      [0.016, zBack - 0.02],
    ],
    0,
    yCenter + 0.014,
    mats.parkerizedSteel,
    16
  );
  // Sculpted Skeletonized Stock Body with genuine triangular lightening cutout!
  addBeveledExtrude(
    parent,
    [
      [zFront + len * 0.16, yCenter + 0.034],
      [zBack - 0.014, yCenter + 0.032],
      [zBack - 0.014, yCenter - 0.088],
      [zBack - 0.042, yCenter - 0.088],
      [zFront + len * 0.22, yCenter - 0.018],
    ],
    0.032,
    0.005,
    mats.polymerStippled,
    0,
    [
      [
        [zFront + len * 0.42, yCenter - 0.004],
        [zBack - 0.044, yCenter - 0.006],
        [zBack - 0.044, yCenter - 0.056],
      ],
    ]
  );
  // Curved shock-absorbing rubber buttpad
  addBeveledExtrude(
    parent,
    [
      [zBack - 0.014, yCenter + 0.032],
      [zBack + 0.006, yCenter + 0.028],
      [zBack + 0.006, yCenter - 0.084],
      [zBack - 0.014, yCenter - 0.088],
    ],
    0.034,
    0.004,
    mats.rubberMatte
  );
  if (precisionCheekRiser) {
    addBeveledExtrude(
      parent,
      [
        [zFront + len * 0.28, yCenter + 0.054],
        [zBack - 0.042, yCenter + 0.054],
        [zBack - 0.036, yCenter + 0.032],
        [zFront + len * 0.24, yCenter + 0.032],
      ],
      0.038,
      0.005,
      mats.rubberMatte
    );
  }
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  rotX = 0
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.rotation.x = rotX;
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addCylZ(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  len: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  segs = 14,
  openEnded = false
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, segs, 1, openEnded), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addHollowTubeZ(
  parent: THREE.Object3D,
  outerFrontR: number,
  outerRearR: number,
  innerR: number,
  len: number,
  x: number,
  y: number,
  z: number,
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  segs = 20
): void {
  const outer = new THREE.Mesh(
    new THREE.CylinderGeometry(outerFrontR, outerRearR, len, segs, 1, true),
    outerMat
  );
  outer.rotation.x = Math.PI / 2;
  outer.position.set(x, y, z);
  outer.castShadow = true;
  outer.receiveShadow = true;

  const inner = new THREE.Mesh(
    new THREE.CylinderGeometry(innerR, innerR, len * 0.995, segs, 1, true),
    innerMat
  );
  inner.rotation.x = Math.PI / 2;
  inner.position.set(x, y, z);

  const frontRim = new THREE.Mesh(
    new THREE.RingGeometry(innerR, Math.max(innerR + 0.0005, outerFrontR), segs),
    innerMat
  );
  frontRim.position.set(x, y, z - len * 0.5);

  const rearRim = new THREE.Mesh(
    new THREE.RingGeometry(innerR, Math.max(innerR + 0.0005, outerRearR), segs),
    innerMat
  );
  rearRim.position.set(x, y, z + len * 0.5);

  parent.add(outer, inner, frontRim, rearRim);
}

function addCylY(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  len: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  segs = 14
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, segs), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addPicatinnyRail(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  len: number,
  width: number,
  mat: THREE.Material,
  onTop: boolean
): void {
  addBox(parent, width, 0.0055, len, x, y, z, mat);
  const notches = Math.max(3, Math.floor(len / 0.022));
  const step = len / notches;
  const startZ = z - len * 0.5 + step * 0.5;
  for (let i = 0; i < notches; i++) {
    addBox(
      parent,
      width + 0.003,
      0.0035,
      step * 0.52,
      x,
      y + (onTop ? 0.0035 : -0.0035),
      startZ + i * step,
      mat
    );
  }
}
