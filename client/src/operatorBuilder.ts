import * as THREE from 'three';
import type { HitZone, PlayerLoadout, TeamId, Vec3 } from '@deadshift/shared';
import type { DeadshiftAssetLoader } from './assetLoader.js';
import type { MaterialLibrary } from './materials.js';
import { buildDetailedWeapon, type BuiltWeaponModel } from './weaponBuilder.js';

export interface DetailedOperatorRig {
  root: THREE.Group;
  isSkinnedGlb: boolean;
  /** AnimationMixer & blended skeletal clips (present when Soldier.glb is loaded) */
  mixer: THREE.AnimationMixer | null;
  actions: {
    idle: THREE.AnimationAction | null;
    walk: THREE.AnimationAction | null;
    run: THREE.AnimationAction | null;
  };
  /** Key skeletal bones for live pitch, Q/E lean, crouch & menu pose */
  hipsBone: THREE.Object3D | null;
  spineBone: THREE.Object3D | null;
  headBone: THREE.Object3D | null;
  leftArmBone: THREE.Object3D | null;
  leftForeArmBone: THREE.Object3D | null;
  leftHandBone: THREE.Object3D | null;
  rightArmBone: THREE.Object3D | null;
  rightForeArmBone: THREE.Object3D | null;
  rightHandBone: THREE.Object3D | null;
  gripFingerBones: THREE.Object3D[];
  /** Legacy/fallback procedural group references */
  hips: THREE.Group;
  upperBody: THREE.Group;
  headGroup: THREE.Group;
  leftThigh: THREE.Group;
  leftShin: THREE.Group;
  rightThigh: THREE.Group;
  rightShin: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  weaponMount: THREE.Group;
  weaponModel: BuiltWeaponModel | null;
  weaponKey: string;
  team: TeamId;
  stridePhase: number;
  currentAnimState: 'idle' | 'walk' | 'run';
  modelContainer: THREE.Group;
  shieldAura: THREE.Mesh;
  deathProgress: number;
  deathFallDirX: number;
  deathFallDirZ: number;
}

function findMixamoBone(root: THREE.Object3D, suffix: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((obj) => {
    if (found) return;
    const clean = obj.name.replace(/:/g, '');
    if (clean === `mixamorig${suffix}` || obj.name === `mixamorig:${suffix}`) {
      found = obj;
    }
  });
  return found;
}

/**
 * Builds a photorealistic, fully rigged Spec-Ops 3D Operator using the cached high-poly
 * Mixamo Vanguard Soldier.glb (with real baked PBR textures, skeletal Idle/Walk/Run
 * motion capture, team-specific Spec-Ops camo & metallic visor tints, glowing IR strobe,
 * and chest-mounted equipped 3D weapon). Falls back gracefully while GLB streams in.
 */
export function createDetailedOperator(
  team: TeamId,
  mats: MaterialLibrary,
  assets?: DeadshiftAssetLoader
): DetailedOperatorRig {
  const root = new THREE.Group();
  const modelContainer = new THREE.Group();
  root.add(modelContainer);

  // Dummy fallback hierarchy (keeps legacy properties valid even in GLB mode)
  const hips = new THREE.Group();
  const upperBody = new THREE.Group();
  const headGroup = new THREE.Group();
  const leftThigh = new THREE.Group();
  const leftShin = new THREE.Group();
  const rightThigh = new THREE.Group();
  const rightShin = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();

  const patchMat = team === 'attack' ? mats.patchAttack : mats.patchDefense;
  const nvgGlowMat = team === 'attack' ? mats.nvgGlowAmber : mats.nvgGlowCyan;
  const flagPatchMat = team === 'attack' ? mats.flagPatchAttack : mats.flagPatchDefense;

  // Translucent tactical 3.0s Spawn-Protection Shield Aura (only visible while spawnProtectionTimer > 0!)
  const shieldAura = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.46, 1.02, 8, 18),
    new THREE.MeshBasicMaterial({
      color: team === 'attack' ? 0xf59e0b : 0x38bdf8,
      transparent: true,
      opacity: 0.16,
      wireframe: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  shieldAura.position.y = 0.94;
  shieldAura.visible = false;
  root.add(shieldAura);

  const clonedSoldier = assets?.cloneSoldierScene() ?? null;
  if (clonedSoldier && assets?.soldier) {
    // Scale from 1.83m to exact 1.76m hitbox height
    clonedSoldier.scale.setScalar(0.96);
    modelContainer.add(clonedSoldier);

    // Transform into authentic Call of Duty: Black Ops Tier-1 Spec-Ops Stealth Camo!
    clonedSoldier.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.frustumCulled = false;

        const origMats = Array.isArray(obj.material) ? obj.material : [obj.material];
        const nextMats = origMats.map((m) => {
          if (!(m instanceof THREE.MeshStandardMaterial)) return m;
          const clonedMat = m.clone();
          const lowerName = (clonedMat.name || obj.name || '').toLowerCase();
          if (lowerName.includes('visor')) {
            // Smoked ballistic ESS/Ops-Core tactical visor (Amber-Gold Shadow vs Ice-Cyan Ghost)
            clonedMat.color.setHex(team === 'attack' ? 0xea8a0a : 0x0ea5e9);
            clonedMat.emissive.setHex(team === 'attack' ? 0x6b2f04 : 0x083858);
            clonedMat.emissiveIntensity = 0.72;
            clonedMat.roughness = 0.08;
            clonedMat.metalness = 0.95;
            clonedMat.envMapIntensity = 1.8;
          } else {
            // Gritty Tier-1 Black Ops Tactical Uniform (crisp readable armor & cloth without bright white sci-fi look!)
            clonedMat.color.setHex(team === 'attack' ? 0x7d7162 : 0x5c738a);
            clonedMat.roughness = Math.min(0.86, Math.max(0.5, clonedMat.roughness));
            clonedMat.metalness = Math.min(0.24, clonedMat.metalness + 0.06);
            clonedMat.envMapIntensity = 1.05;
          }
          return clonedMat;
        });
        obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
      }
    });

    // Setup skeletal AnimationMixer with Idle / Walk / Run clips
    const mixer = new THREE.AnimationMixer(clonedSoldier);
    const findClip = (n: string) =>
      assets.soldier!.animations.find((c) => c.name.toLowerCase() === n.toLowerCase()) ?? null;

    const idleClip = findClip('Idle');
    const walkClip = findClip('Walk');
    const runClip = findClip('Run');

    const idleAct = idleClip ? mixer.clipAction(idleClip) : null;
    const walkAct = walkClip ? mixer.clipAction(walkClip) : null;
    const runAct = runClip ? mixer.clipAction(runClip) : null;

    if (idleAct) {
      idleAct.enabled = true;
      idleAct.setEffectiveWeight(1);
      idleAct.play();
    }
    if (walkAct) {
      walkAct.enabled = true;
      walkAct.setEffectiveWeight(0);
      walkAct.play();
    }
    if (runAct) {
      runAct.enabled = true;
      runAct.setEffectiveWeight(0);
      runAct.play();
    }

    const hipsBone = findMixamoBone(clonedSoldier, 'Hips');
    const spineBone = findMixamoBone(clonedSoldier, 'Spine2');
    const headBone = findMixamoBone(clonedSoldier, 'Head');
    const leftArmBone = findMixamoBone(clonedSoldier, 'LeftArm');
    const leftForeArmBone = findMixamoBone(clonedSoldier, 'LeftForeArm');
    const leftHandBone = findMixamoBone(clonedSoldier, 'LeftHand');
    const rightArmBone = findMixamoBone(clonedSoldier, 'RightArm');
    const rightForeArmBone = findMixamoBone(clonedSoldier, 'RightForeArm');
    const rightHandBone = findMixamoBone(clonedSoldier, 'RightHand');

    // Collect proximal & middle finger bones so hands physically curl & grip the rifle instead of flat open palms
    const gripFingerBones: THREE.Object3D[] = [];
    for (const side of ['Left', 'Right']) {
      for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
        for (const seg of ['1', '2']) {
          const fb = findMixamoBone(clonedSoldier, `${side}Hand${finger}${seg}`);
          if (fb) gripFingerBones.push(fb);
        }
      }
    }

    // =========================================================================
    // BLACK OPS TIER-1 MODULAR SPEC-OPS HEAD & RIG GEAR (Mixamo cm bone scale!)
    // =========================================================================
    if (headBone) {
      const helmetMat = team === 'attack' ? mats.helmetAttack : mats.helmetDefense;
      // FAST Ops-Core High-Cut Ballistic Helmet Shell + Side ARC Rails + Rear Battery Pack
      const fastShell = new THREE.Mesh(
        new THREE.SphereGeometry(11.4, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56),
        helmetMat
      );
      fastShell.position.set(0, 10.6, -0.5);
      headBone.add(fastShell);

      // Rear counterweight pouch & top IR VIP Strobe beacon
      const rearPack = new THREE.Mesh(new THREE.BoxGeometry(8.5, 5.2, 3.6), mats.anodizedDark);
      rearPack.position.set(0, 12.2, -11.2);
      const strobe = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.7, 2.8), patchMat);
      strobe.position.set(0, 22.0, 0.5);
      headBone.add(rearPack, strobe);

      // Peltor ComTac Tactical Headset Earcups + Curved Boom Microphone
      for (const side of [-1, 1]) {
        const arcRail = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.6, 11.5), mats.anodizedDark);
        arcRail.position.set(side * 10.8, 13.0, 0.2);
        const earCup = new THREE.Mesh(
          new THREE.CylinderGeometry(3.8, 4.1, 3.0, 12),
          mats.polymerStippled
        );
        earCup.rotation.z = Math.PI / 2;
        earCup.position.set(side * 11.2, 8.2, 0.4);
        headBone.add(arcRail, earCup);
      }
      const boomMic = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 11.0, 6), mats.rubberMatte);
      boomMic.rotation.z = 0.35;
      boomMic.rotation.x = Math.PI / 2 - 0.15;
      boomMic.position.set(8.2, 4.8, 6.2);
      headBone.add(boomMic);

      // ICONIC GPNVG-18 QUAD-TUBE PANORAMIC NIGHT-VISION GOGGLES (Snug tailored mount!)
      const nvgMount = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.4, 2.8), mats.parkerizedSteel);
      nvgMount.position.set(0, 16.0, 10.6);
      const nvgBridge = new THREE.Mesh(new THREE.BoxGeometry(14.4, 1.9, 2.0), mats.anodizedDark);
      nvgBridge.position.set(0, 14.0, 12.4);
      headBone.add(nvgMount, nvgBridge);

      // 4 machined panoramic optical barrels with glowing multi-coated phosphor lenses!
      const tubeConfigs: Array<[number, number, number]> = [
        [-5.7, 13.5, -0.22],
        [-2.05, 13.7, -0.05],
        [2.05, 13.7, 0.05],
        [5.7, 13.5, 0.22],
      ];
      for (const [tx, ty, yawTilt] of tubeConfigs) {
        const tubeGrp = new THREE.Group();
        tubeGrp.position.set(tx, ty, 14.2);
        tubeGrp.rotation.y = yawTilt;
        const barrel = new THREE.Mesh(
          new THREE.CylinderGeometry(1.48, 1.38, 6.2, 12),
          mats.anodizedDark
        );
        barrel.rotation.x = Math.PI / 2;
        const lens = new THREE.Mesh(new THREE.CircleGeometry(1.16, 12), nvgGlowMat);
        lens.position.z = 3.16;
        tubeGrp.add(barrel, lens);
        headBone.add(tubeGrp);
      }
    }

    if (spineBone) {
      const vestMat = team === 'attack' ? mats.kevlarAttack : mats.kevlarDefense;
      // Tailored Flush-Fit JPC 2.0 Front & Rear Ballistic MOLLE Plate Carrier Shells
      const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(20.5, 22.0, 2.8), vestMat);
      frontPlate.position.set(0, 6.8, 12.2);
      const rearPlate = new THREE.Mesh(new THREE.BoxGeometry(20.5, 22.5, 3.0), vestMat);
      rearPlate.position.set(0, 7.0, -12.6);
      const chestPatch = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.8, 0.8), flagPatchMat);
      chestPatch.position.set(0, 13.6, 13.8);
      const chestIr = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.4, 0.8), patchMat);
      chestIr.position.set(0, 16.8, 13.8);
      spineBone.add(frontPlate, rearPlate, chestPatch, chestIr);

      // 3 Front Rifle Mag Pouches with angled polymer magazine tops (flush-fitted!)
      for (const mx of [-6.2, 0, 6.2]) {
        const pouch = new THREE.Mesh(new THREE.BoxGeometry(4.9, 9.8, 2.9), mats.polymerStippled);
        pouch.position.set(mx, 0.8, 14.4);
        const magTop = new THREE.Mesh(new THREE.BoxGeometry(3.8, 3.2, 1.8), mats.anodizedDark);
        magTop.position.set(mx, 6.2, 14.2);
        spineBone.add(pouch, magTop);
      }

      // PRC-152 Tactical Comms Radio Pack + Tall Whip Antenna rising cleanly behind Left Shoulder!
      const radioPack = new THREE.Mesh(new THREE.BoxGeometry(6.2, 15.0, 4.4), mats.anodizedDark);
      radioPack.position.set(10.2, 9.2, -14.2);
      const whipAntenna = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.52, 40.0, 6),
        mats.rubberMatte
      );
      whipAntenna.position.set(11.8, 33.5, -14.8);
      whipAntenna.rotation.z = -0.14;
      whipAntenna.rotation.x = -0.1;
      // Glowing Tactical Chem-Light stick clipped to upper vest strap!
      const chemLight = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 8.6, 8), nvgGlowMat);
      chemLight.position.set(-8.4, 12.2, 13.9);
      chemLight.rotation.z = 0.28;
      spineBone.add(radioPack, whipAntenna, chemLight);
    }

    // Mount 3D Weapon cleanly to chest/shoulder bone (Spine2 local +Z = forward, scale 100 compensates cm root!)
    const weaponMount = new THREE.Group();
    if (spineBone) {
      weaponMount.scale.setScalar(100);
      // Spine2 local: -X is soldier's right shoulder, +Y is up, +Z is forward (-Z world)
      weaponMount.position.set(-14.5, 8.0, 27.0);
      weaponMount.rotation.set(0, Math.PI, 0);
      spineBone.add(weaponMount);
    } else {
      weaponMount.position.set(0.14, 1.28, -0.28);
      modelContainer.add(weaponMount);
    }

    return {
      root,
      isSkinnedGlb: true,
      mixer,
      actions: { idle: idleAct, walk: walkAct, run: runAct },
      hipsBone,
      spineBone,
      headBone,
      leftArmBone,
      leftForeArmBone,
      leftHandBone,
      rightArmBone,
      rightForeArmBone,
      rightHandBone,
      gripFingerBones,
      hips,
      upperBody,
      headGroup,
      leftThigh,
      leftShin,
      rightThigh,
      rightShin,
      leftArm,
      rightArm,
      weaponMount,
      weaponModel: null,
      weaponKey: '',
      team,
      stridePhase: 0,
      currentAnimState: 'idle',
      modelContainer,
      shieldAura,
      deathProgress: 0,
      deathFallDirX: 0,
      deathFallDirZ: 1,
    };
  }

  // Fallback lightweight tactical silhouette while Soldier.glb finishes streaming (<200ms)
  const uniformMat = team === 'attack' ? mats.corduraAttack : mats.corduraDefense;
  const vestMat = team === 'attack' ? mats.kevlarAttack : mats.kevlarDefense;
  hips.position.y = 0.94;
  modelContainer.add(hips);
  upperBody.position.y = 0.09;
  hips.add(upperBody);
  headGroup.position.set(0, 0.54, 0);
  upperBody.add(headGroup);

  const body = shadowMesh(new THREE.CapsuleGeometry(0.19, 0.36, 10, 16), uniformMat);
  body.position.y = 0.28;
  const plate = shadowMesh(new THREE.BoxGeometry(0.3, 0.34, 0.22), vestMat);
  plate.position.y = 0.3;
  const helmet = shadowMesh(new THREE.SphereGeometry(0.135, 16, 14), vestMat);
  helmet.position.y = 0.16;
  const patch = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.034, 0.015), patchMat);
  patch.position.set(0, 0.38, -0.12);
  upperBody.add(body, plate, patch);
  headGroup.add(helmet);

  for (const [side, thigh, shin] of [
    [-1, leftThigh, leftShin],
    [1, rightThigh, rightShin],
  ] as const) {
    thigh.position.set(side * 0.12, -0.02, 0);
    const tM = shadowMesh(new THREE.CapsuleGeometry(0.09, 0.32, 8, 12), uniformMat);
    tM.position.y = -0.2;
    thigh.add(tM);
    shin.position.y = -0.42;
    const sM = shadowMesh(new THREE.CapsuleGeometry(0.075, 0.34, 8, 12), mats.bootDark);
    sM.position.y = -0.22;
    shin.add(sM);
    thigh.add(shin);
    hips.add(thigh);
  }

  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.12, 0.25, -0.3);
  upperBody.add(weaponMount);

  return {
    root,
    isSkinnedGlb: false,
    mixer: null,
    actions: { idle: null, walk: null, run: null },
    hipsBone: null,
    spineBone: null,
    headBone: null,
    leftArmBone: null,
    leftForeArmBone: null,
    leftHandBone: null,
    rightArmBone: null,
    rightForeArmBone: null,
    rightHandBone: null,
    gripFingerBones: [],
    hips,
    upperBody,
    headGroup,
    leftThigh,
    leftShin,
    rightThigh,
    rightShin,
    leftArm,
    rightArm,
    weaponMount,
    weaponModel: null,
    weaponKey: '',
    team,
    stridePhase: 0,
    currentAnimState: 'idle',
    modelContainer,
    shieldAura,
    deathProgress: 0,
    deathFallDirX: 0,
    deathFallDirZ: 1,
  };
}

/** Positions weapon cleanly for AAA Hero Low-Ready showcase in the Main Menu (clear of JPC plate carrier!) */
export function applyMenuHeroStance(rig: DetailedOperatorRig): void {
  if (rig.isSkinnedGlb) {
    // Clean Low-Ready angle across front of JPC plate carrier (zero chest/pouch clipping, exact 2-bone IK reach!)
    rig.weaponMount.position.set(-11.5, 3.5, 22.5);
    rig.weaponMount.rotation.set(0.26, Math.PI + 1.04, -0.06);
    if (rig.mixer) {
      rig.mixer.update(0.016);
    }
    return;
  }
  rig.weaponMount.position.set(0.04, 0.23, -0.31);
  rig.weaponMount.rotation.set(-0.14, 0.56, -0.1);
}

// Reusable scratch vectors & quaternions for zero-GC exact 2-bone Mixamo Arm IK!
const _ikS = new THREE.Vector3();
const _ikE = new THREE.Vector3();
const _ikH = new THREE.Vector3();
const _ikDir = new THREE.Vector3();
const _ikPole = new THREE.Vector3();
const _ikETarget = new THREE.Vector3();
const _ikCurDir = new THREE.Vector3();
const _ikWantDir = new THREE.Vector3();
const _ikDeltaQ = new THREE.Quaternion();
const _ikParentQ = new THREE.Quaternion();
const _ikBoneQ = new THREE.Quaternion();
const _ikGripW = new THREE.Vector3();
const _ikSuppW = new THREE.Vector3();
const _ikRightPoleW = new THREE.Vector3();
const _ikLeftPoleW = new THREE.Vector3();

/**
 * Exact analytical Law-of-Cosines 2-Bone Arm IK solver in world space:
 * Rotates Mixamo UpperArm -> ForeArm so the operator's gloved Hand physically locks onto the weapon's
 * pistol grip / handguard with natural outward-bent elbows and ZERO chest clipping!
 */
function solveTwoBoneArmIK(
  armBone: THREE.Object3D,
  foreArmBone: THREE.Object3D,
  handBone: THREE.Object3D,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3
): void {
  if (!armBone.parent) return;
  armBone.getWorldPosition(_ikS);
  foreArmBone.getWorldPosition(_ikE);
  handBone.getWorldPosition(_ikH);

  const l1 = _ikS.distanceTo(_ikE);
  const l2 = _ikE.distanceTo(_ikH);
  if (l1 < 1e-4 || l2 < 1e-4) return;

  _ikDir.subVectors(targetWorld, _ikS);
  const rawDist = _ikDir.length();
  if (rawDist < 1e-4) return;
  _ikDir.divideScalar(rawDist);

  const minD = Math.abs(l1 - l2) + 0.008;
  const maxD = l1 + l2 - 0.008;
  const d = Math.max(minD, Math.min(maxD, rawDist));

  const a = (l1 * l1 + d * d - l2 * l2) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));

  _ikPole.subVectors(poleWorld, _ikS);
  _ikPole.addScaledVector(_ikDir, -_ikPole.dot(_ikDir));
  if (_ikPole.lengthSq() < 1e-6) {
    _ikPole.set(0, -1, 0);
  } else {
    _ikPole.normalize();
  }

  _ikETarget
    .copy(_ikS)
    .addScaledVector(_ikDir, a)
    .addScaledVector(_ikPole, h);

  // Step 1: Rotate Upper Arm so its segment aligns with S -> E_target
  _ikCurDir.subVectors(_ikE, _ikS).normalize();
  _ikWantDir.subVectors(_ikETarget, _ikS).normalize();
  _ikDeltaQ.setFromUnitVectors(_ikCurDir, _ikWantDir);
  armBone.parent.getWorldQuaternion(_ikParentQ);
  armBone.getWorldQuaternion(_ikBoneQ);
  _ikBoneQ.premultiply(_ikDeltaQ);
  armBone.quaternion.copy(_ikParentQ.invert().multiply(_ikBoneQ));
  armBone.updateMatrixWorld(true);

  // Step 2: Rotate Forearm so its segment aligns with E_new -> targetWorld
  foreArmBone.getWorldPosition(_ikE);
  handBone.getWorldPosition(_ikH);
  _ikCurDir.subVectors(_ikH, _ikE).normalize();
  _ikWantDir.subVectors(targetWorld, _ikE).normalize();
  _ikDeltaQ.setFromUnitVectors(_ikCurDir, _ikWantDir);
  armBone.getWorldQuaternion(_ikParentQ);
  foreArmBone.getWorldQuaternion(_ikBoneQ);
  _ikBoneQ.premultiply(_ikDeltaQ);
  foreArmBone.quaternion.copy(_ikParentQ.invert().multiply(_ikBoneQ));
  foreArmBone.updateMatrixWorld(true);
}

/**
 * Advances live skeletal mocap animation (Idle/Walk/Run) + procedural tactical aim/ADS/lean/crouch/flinch
 * on the rigged Black Ops Soldier.glb operator!
 */
export function updateOperatorPose(
  rig: DetailedOperatorRig,
  params: {
    dt: number;
    speed: number;
    isSprinting: boolean;
    onGround: boolean;
    crouchAmount: number;
    leanAmount: number;
    adsAmount?: number;
    pitch: number;
    flinchTimer?: number;
    lastHitZone?: HitZone;
    menuShowcase?: boolean;
    spawnProtected?: boolean;
  }
): void {
  const {
    dt,
    speed,
    isSprinting,
    onGround,
    crouchAmount,
    leanAmount,
    adsAmount = 0,
    pitch,
    flinchTimer = 0,
    lastHitZone = 'body',
    menuShowcase,
    spawnProtected,
  } = params;

  rig.deathProgress = 0;
  rig.modelContainer.rotation.set(0, 0, 0);
  rig.shieldAura.visible = Boolean(spawnProtected && !menuShowcase);
  if (rig.shieldAura.visible) {
    const pulse = 0.14 + Math.sin(performance.now() * 0.012) * 0.06;
    (rig.shieldAura.material as THREE.MeshBasicMaterial).opacity = pulse;
  }

  // Sharp ballistic hit-flinch impulse (head recoil vs torso/arm jolt!)
  const flinchAmt = Math.min(1, flinchTimer / 0.14);
  const flinchKick = Math.sin(flinchAmt * Math.PI);

  if (rig.isSkinnedGlb && rig.mixer) {
    // Smooth crossfade between Idle / Walk / Run skeletal motion capture clips
    const wantRun = !menuShowcase && onGround && speed > 4.2 && isSprinting;
    const wantWalk = !menuShowcase && onGround && speed > 0.35 && !wantRun;

    const targetIdle = wantRun || wantWalk ? 0 : 1;
    const targetWalk = wantWalk ? 1 : 0;
    const targetRun = wantRun ? 1 : 0;

    const blendRate = Math.min(1, dt * 8);
    const lerpWeight = (act: THREE.AnimationAction | null, target: number, timeScale = 1) => {
      if (!act) return;
      const cur = act.getEffectiveWeight();
      act.setEffectiveWeight(cur + (target - cur) * blendRate);
      act.setEffectiveTimeScale(timeScale);
    };

    lerpWeight(rig.actions.idle, targetIdle, 1.0);
    lerpWeight(rig.actions.walk, targetWalk, Math.max(0.7, speed / 3.4));
    lerpWeight(rig.actions.run, targetRun, Math.max(0.85, speed / 6.2));

    rig.mixer.update(dt);

    // Procedural crouch compression, Q/E tactical lean, ADS shoulder-tuck & ballistic hit-flinch!
    rig.modelContainer.position.y = -crouchAmount * 0.44 - adsAmount * 0.04;
    rig.modelContainer.position.x = leanAmount * 0.24;

    if (rig.spineBone) {
      rig.spineBone.rotation.z +=
        leanAmount * 0.36 + (lastHitZone === 'arms' ? flinchKick * 0.22 : 0);
      if (!menuShowcase) {
        rig.spineBone.rotation.x +=
          -pitch * 0.35 + adsAmount * 0.1 - flinchKick * (lastHitZone === 'head' ? 0.16 : 0.28);
        rig.spineBone.rotation.y += adsAmount * 0.14;
      }
    }
    if (rig.headBone && !menuShowcase) {
      rig.headBone.rotation.x +=
        -pitch * 0.4 - flinchKick * (lastHitZone === 'head' ? 0.55 : 0.18);
      rig.headBone.rotation.z += adsAmount * -0.14 + leanAmount * 0.12;
    }

    if (menuShowcase) {
      // Clean Low-Ready showcase weapon position clearly in front of JPC plate carrier
      rig.weaponMount.position.set(-11.5, 3.5, 22.5);
      rig.weaponMount.rotation.set(0.26, Math.PI + 1.04, -0.06);
    } else {
      // Combat aim weapon orientation (MW high-ready when sprinting, tight bladed shoulder-weld when firing/ADS!)
      if (isSprinting) {
        rig.weaponMount.position.set(-10.0, 8.5, 21.5);
        rig.weaponMount.rotation.set(-0.36, Math.PI + 0.88, -0.22);
      } else {
        const adsLift = adsAmount * 3.4;
        const adsInX = adsAmount * 2.2;
        rig.weaponMount.position.set(-10.5 + adsInX, 8.2 + adsLift, 16.5);
        rig.weaponMount.rotation.set(-pitch * 0.45, Math.PI + 0.14, 0);
      }
    }

    // Solve exact 2-Bone Analytical Arm IK so BOTH hands visibly grip the rifle/pistol in Lobby & Live Combat!
    if (
      rig.spineBone &&
      rig.weaponModel &&
      rig.rightArmBone &&
      rig.rightForeArmBone &&
      rig.rightHandBone
    ) {
      rig.root.updateMatrixWorld(true);
      _ikGripW.copy(rig.weaponModel.gripPos);
      rig.weaponModel.root.localToWorld(_ikGripW);

      // Right elbow pole: outward to operator's right (-X in Spine2), downward (-Y), slightly behind (-Z)
      _ikRightPoleW.set(-42, -16, -6);
      rig.spineBone.localToWorld(_ikRightPoleW);

      solveTwoBoneArmIK(
        rig.rightArmBone,
        rig.rightForeArmBone,
        rig.rightHandBone,
        _ikGripW,
        _ikRightPoleW
      );

      if (
        rig.weaponModel.isTwoHanded &&
        rig.leftArmBone &&
        rig.leftForeArmBone &&
        rig.leftHandBone
      ) {
        _ikSuppW.copy(rig.weaponModel.supportPos);
        rig.weaponModel.root.localToWorld(_ikSuppW);

        // Left elbow pole: outward to operator's left (+X in Spine2), downward (-Y), slightly forward (+Z)
        _ikLeftPoleW.set(38, -22, 6);
        rig.spineBone.localToWorld(_ikLeftPoleW);

        solveTwoBoneArmIK(
          rig.leftArmBone,
          rig.leftForeArmBone,
          rig.leftHandBone,
          _ikSuppW,
          _ikLeftPoleW
        );
      }

      // Gently curl fingers around rifle grip & handguard so hands read as closed combat grips
      for (const fb of rig.gripFingerBones) {
        fb.rotation.x += 0.62;
      }
    }
    return;
  }

  // Fallback procedural animation while GLB streams in
  rig.hips.position.y = 0.92 - crouchAmount * 0.32;
  rig.upperBody.position.x = leanAmount * 0.3;
  rig.upperBody.rotation.z = -leanAmount * 0.32;
  rig.upperBody.rotation.x = -flinchKick * 0.25;
  rig.headGroup.rotation.x = pitch * 0.55 - flinchKick * 0.38;
  rig.weaponMount.rotation.x = pitch * 0.72;
  if (speed > 0.3 && onGround) {
    rig.stridePhase += dt * (isSprinting ? 14 : 9.5);
    const s = Math.sin(rig.stridePhase);
    rig.leftThigh.rotation.x = s * 0.6 + crouchAmount * 0.55;
    rig.rightThigh.rotation.x = -s * 0.6 + crouchAmount * 0.55;
  } else {
    rig.leftThigh.rotation.x = crouchAmount * 0.65;
    rig.rightThigh.rotation.x = crouchAmount * 0.65;
  }
}

/**
 * Multi-phase physical directional Death-Fall collapse animation (replaces stiff instant 90° tipping!):
 * Knee-buckle -> momentum collapse along lethal bullet impact vector -> ground settle with limb twist!
 */
export function updateOperatorDeathFall(
  rig: DetailedOperatorRig,
  dt: number,
  yaw: number,
  deathDir?: Vec3
): void {
  rig.shieldAura.visible = false;
  if (rig.deathProgress === 0 && deathDir) {
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const lx = deathDir.x * cosY - deathDir.z * sinY;
    const lz = deathDir.x * sinY + deathDir.z * cosY;
    const len = Math.hypot(lx, lz) || 1;
    rig.deathFallDirX = lx / len;
    rig.deathFallDirZ = lz / len;
  }
  rig.deathProgress = Math.min(1, rig.deathProgress + dt / 0.56);
  const p = rig.deathProgress;

  const buckle = Math.min(1, p / 0.32);
  const fallEase =
    p < 0.86 ? Math.pow(p / 0.86, 1.85) : 1 - Math.sin(((p - 0.86) / 0.14) * Math.PI) * 0.04;

  const fallBack = rig.deathFallDirZ >= 0 ? -1 : 1;
  const sideBias = Math.max(-0.55, Math.min(0.55, rig.deathFallDirX));
  rig.modelContainer.position.y = 0.15 * fallEase - buckle * 0.22 * (1 - fallEase);
  rig.modelContainer.position.x = sideBias * 0.28 * fallEase;
  rig.modelContainer.rotation.x = fallBack * (Math.PI * 0.49) * fallEase;
  rig.modelContainer.rotation.z = sideBias * 0.42 * fallEase;
  rig.modelContainer.rotation.y = sideBias * 0.35 * fallEase;

  if (rig.spineBone) {
    rig.spineBone.rotation.x = fallBack * 0.22 * fallEase;
    rig.spineBone.rotation.z = sideBias * 0.25 * fallEase;
  }
  if (rig.headBone) {
    rig.headBone.rotation.x = -fallBack * 0.28 * fallEase;
    rig.headBone.rotation.y = sideBias * 0.45 * fallEase;
  }
}

/** Syncs the operator's 3rd-person held weapon with their live loadout & attachments! */
export function syncOperatorWeapon(
  rig: DetailedOperatorRig,
  slot: number,
  loadout: PlayerLoadout,
  mats: MaterialLibrary,
  isSprinting: boolean,
  assets?: DeadshiftAssetLoader,
  hideLaserBeam = false
): void {
  const ver = assets?.version ?? 0;
  const key =
    slot === 1
      ? `1:${loadout.primary}:${JSON.stringify(loadout.primaryAttachments)}:${ver}`
      : slot === 2
        ? `2:${loadout.secondary}:${JSON.stringify(loadout.secondaryAttachments)}:${ver}`
        : slot === 3
          ? `3:knife:${ver}`
          : `${slot}:${loadout.grenades[slot === 4 ? 0 : 1]}:${ver}`;

  if (key !== rig.weaponKey) {
    rig.weaponKey = key;
    while (rig.weaponMount.children.length > 0) {
      const prev = rig.weaponMount.children[0];
      rig.weaponMount.remove(prev);
      prev.traverse((ch) => {
        if (ch instanceof THREE.Mesh) {
          if (ch.geometry && !assets?.isCachedGeometry(ch.geometry)) {
            ch.geometry.dispose();
          }
          const list = Array.isArray(ch.material) ? ch.material : [ch.material];
          for (const m of list) {
            if (m && !mats.isSharedMaterial(m) && !assets?.isCachedMaterial(m)) {
              m.dispose();
            }
          }
        }
      });
    }
    rig.weaponModel = buildDetailedWeapon({
      slot,
      loadout,
      mats,
      includeHands: false,
      includeLaserBeam: true,
      team: rig.team,
      assets,
    });
    rig.weaponModel.root.scale.setScalar(1.06);
    rig.weaponMount.add(rig.weaponModel.root);
  }

  if (rig.weaponModel?.laserBeam) {
    rig.weaponModel.laserBeam.visible = !isSprinting && !hideLaserBeam;
  }
}

function shadowMesh(geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
