import * as THREE from 'three';
import type { PlayerLoadout, TeamId } from '@deadshift/shared';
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
  rightArmBone: THREE.Object3D | null;
  rightForeArmBone: THREE.Object3D | null;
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

  const clonedSoldier = assets?.cloneSoldierScene() ?? null;
  if (clonedSoldier && assets?.soldier) {
    // Scale from 1.83m to exact 1.76m hitbox height
    clonedSoldier.scale.setScalar(0.96);
    modelContainer.add(clonedSoldier);

    // Customize baked PBR materials cleanly per team (Coyote/Olive Attack vs Graphite/Navy Defense)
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
            // Reflective smoked tactical ballistic visor (Amber-Gold for Attack, Ice-Cyan for Defense)
            clonedMat.color.setHex(team === 'attack' ? 0xd97706 : 0x0ea5e9);
            clonedMat.emissive.setHex(team === 'attack' ? 0x451a03 : 0x082f49);
            clonedMat.emissiveIntensity = 0.55;
            clonedMat.roughness = 0.12;
            clonedMat.metalness = 0.92;
            clonedMat.envMapIntensity = 1.65;
          } else {
            // Realistic Spec-Ops Combat Armor & Ripstop Uniform Tint
            clonedMat.color.setHex(team === 'attack' ? 0xc8b294 : 0x8ea7c4);
            clonedMat.roughness = Math.min(0.85, Math.max(0.32, clonedMat.roughness));
            clonedMat.envMapIntensity = 1.15;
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
    const rightArmBone = findMixamoBone(clonedSoldier, 'RightArm');
    const rightForeArmBone = findMixamoBone(clonedSoldier, 'RightForeArm');

    // Attach glowing faction IR identification beacons directly onto skeletal helmet & shoulders!
    if (headBone) {
      const strobe = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.5, 2.6), patchMat);
      strobe.position.set(0, 19.5, 1.5);
      headBone.add(strobe);
    }
    if (spineBone) {
      const chestPatch = new THREE.Mesh(new THREE.BoxGeometry(10.5, 3.2, 1.2), patchMat);
      chestPatch.position.set(0, 10.5, 18.2);
      spineBone.add(chestPatch);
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
      rightArmBone,
      rightForeArmBone,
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
    rightArmBone: null,
    rightForeArmBone: null,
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
  };
}

/** Positions weapon cleanly for AAA Hero Low-Ready showcase in the Main Menu */
export function applyMenuHeroStance(rig: DetailedOperatorRig): void {
  if (rig.isSkinnedGlb) {
    // Showcase rifle cleanly in front of chest plate carrier (zero armor clipping!)
    rig.weaponMount.position.set(-1.5, 4.5, 32.5);
    rig.weaponMount.rotation.set(0.14, Math.PI + 0.58, -0.12);
    if (rig.mixer) {
      rig.mixer.update(0.016);
    }
    return;
  }
  rig.weaponMount.position.set(0.04, 0.23, -0.31);
  rig.weaponMount.rotation.set(-0.14, 0.56, -0.1);
}

/**
 * Advances live skeletal mocap animation (Idle/Walk/Run) + procedural tactical aim/lean/crouch
 * on the rigged Soldier.glb operator!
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
    pitch: number;
    menuShowcase?: boolean;
  }
): void {
  const { dt, speed, isSprinting, onGround, crouchAmount, leanAmount, pitch, menuShowcase } =
    params;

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

    // Procedural crouch compression, Q/E tactical lean & aiming pitch on top of mocap pose!
    rig.modelContainer.position.y = -crouchAmount * 0.44;
    rig.modelContainer.position.x = leanAmount * 0.22;

    if (rig.spineBone) {
      rig.spineBone.rotation.z += leanAmount * 0.32;
      if (!menuShowcase) {
        rig.spineBone.rotation.x += -pitch * 0.35;
      }
    }
    if (rig.headBone && !menuShowcase) {
      rig.headBone.rotation.x += -pitch * 0.4;
    }

    if (menuShowcase) {
      // Gently pose elbows forward in Main Menu Hero Idle so arms frame the tactical rifle naturally!
      if (rig.rightArmBone) {
        rig.rightArmBone.rotation.x += 0.42;
        rig.rightArmBone.rotation.z -= 0.28;
      }
      if (rig.rightForeArmBone) {
        rig.rightForeArmBone.rotation.x += 0.55;
      }
      if (rig.leftArmBone) {
        rig.leftArmBone.rotation.x += 0.48;
        rig.leftArmBone.rotation.z += 0.38;
      }
      if (rig.leftForeArmBone) {
        rig.leftForeArmBone.rotation.x += 0.62;
      }
    } else {
      // Combat aim weapon orientation (low-ready when sprinting, leveled forward when aiming/walking!)
      if (isSprinting) {
        rig.weaponMount.position.set(-10.0, 3.0, 26.0);
        rig.weaponMount.rotation.set(0.32, Math.PI + 0.48, -0.15);
      } else {
        rig.weaponMount.position.set(-15.5, 9.0, 28.0);
        rig.weaponMount.rotation.set(-pitch * 0.45, Math.PI, 0);
      }
    }
    return;
  }

  // Fallback procedural animation while GLB streams in
  rig.hips.position.y = 0.92 - crouchAmount * 0.32;
  rig.upperBody.position.x = leanAmount * 0.3;
  rig.upperBody.rotation.z = -leanAmount * 0.3;
  rig.headGroup.rotation.x = pitch * 0.55;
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
