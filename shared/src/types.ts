export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type TeamId = 'attack' | 'defense';

export type GameMode = 'team_deathmatch' | 'bomb_defuse' | 'shooting_range';

export type TacticalMapId =
  | 'haven_coast'
  | 'neo_shibuya'
  | 'alpine_spire'
  | 'solar_oasis'
  | 'skyline_zenith'
  | 'werk_04';

export type MapIdOrRandom = TacticalMapId | 'random';

export type VistaStyle =
  | 'coast'
  | 'cyber_city'
  | 'alpine'
  | 'desert_oasis'
  | 'skyline'
  | 'golden_industrial';

export type MapArchStyle =
  | 'mediterranean'
  | 'cyber_tokyo'
  | 'arctic_tech'
  | 'desert_citadel'
  | 'luxury_penthouse'
  | 'industrial_ruhr'
  | 'tactical_range';

export type SurfaceMaterialStyle =
  | 'concrete_floor'
  | 'ashlar_stone'
  | 'cobble_plaza'
  | 'cyber_panel'
  | 'wet_asphalt'
  | 'arctic_cladding'
  | 'glacier_snow'
  | 'desert_masonry'
  | 'mosaic_tile'
  | 'veined_marble'
  | 'zen_turf'
  | 'industrial_formwork'
  | 'container_corrugated';

export interface MapTheme {
  skyZenith: string;
  skyHorizon: string;
  skyGround: string;
  sunColor: string;
  sunDir: Vec3;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  bounceColor: string;
  bounceIntensity: number;
  fogColor: string;
  fogDensity: number;
  cloudColor: string;
  cloudCoverage: number;
  vista: VistaStyle;
  accentPrimary: string;
  accentSecondary: string;
  archStyle?: MapArchStyle;
  plinthColor?: string;
  trimColor?: string;
  soffitColor?: string;
  shadowColor?: string;
  wallSurface?: SurfaceMaterialStyle;
  floorSurface?: SurfaceMaterialStyle;
}

export type MapPropKind =
  | 'palm_tree'
  | 'pine_tree'
  | 'sakura_tree'
  | 'cypress_tree'
  | 'neon_billboard'
  | 'neon_vertical'
  | 'holo_beacon'
  | 'archway'
  | 'water_pool'
  | 'helipad'
  | 'cargo_crate'
  | 'ammo_stack'
  | 'awning'
  | 'radar_dish'
  | 'string_lights'
  | 'banner_flag'
  | 'lantern_string'
  | 'ac_unit'
  | 'vending_machine'
  | 'cryo_tank'
  | 'gantry_crane'
  | 'vent_duct'
  | 'pipe_cluster'
  | 'marble_planter'
  | 'glass_pergola'
  | 'market_stall'
  | 'wall_sign'
  | 'barrel_stack'
  // DEADSHIFT v7 — 18 Signature Valorant Set-Dressing & Storytelling Props
  | 'cafe_table'
  | 'street_lamp'
  | 'ramen_stall'
  | 'metro_shelter'
  | 'cargo_pallet'
  | 'parked_vehicle'
  | 'fountain_basin'
  | 'power_cables'
  | 'hanging_vines'
  | 'solar_array'
  | 'server_rack'
  | 'sandbag_wall'
  | 'ceramic_amphorae'
  | 'lounge_cabana'
  | 'snow_bank'
  | 'bollard_row'
  | 'traffic_cone_set'
  | 'wall_mural'
  // DEADSHIFT v9 — Grounded Military Realism Props
  | 'jersey_barrier'
  | 'hesco_barrier'
  | 'debris_pile'
  | 'floodlight_tower';

export interface MapProp {
  kind: MapPropKind;
  pos: Vec3;
  endPos?: Vec3;
  rotY?: number;
  scale?: number;
  color?: string;
  secondaryColor?: string;
  label?: string;
  size?: Vec3;
}

export type BotDifficulty = 'recruit' | 'tactician' | 'elite';

export type MatchPhase =
  | 'freeze'
  | 'live'
  | 'bomb_planted'
  | 'round_end'
  | 'match_end';

export type SurfaceMaterial =
  | 'concrete'
  | 'wood'
  | 'metal'
  | 'drywall'
  | 'gravel'
  | 'steel_stairs'
  | 'glass'
  | 'water';

export type PrimaryWeaponId =
  | 'vanguard'
  | 'vector9'
  | 'breacher'
  | 'marksman'
  | 'longshot';

export type SecondaryWeaponId = 'p900' | 'magnum';

export type WeaponId = PrimaryWeaponId | SecondaryWeaponId | 'knife';

export type MuzzleAttachment = 'none' | 'suppressor' | 'compensator';
export type OpticAttachment = 'iron' | 'red_dot' | 'tactical_2x';
export type UnderbarrelAttachment =
  | 'none'
  | 'vertical_grip'
  | 'angled_grip'
  | 'laser';
export type MagazineAttachment = 'standard' | 'extended' | 'fast_mag';

export type GrenadeType = 'smoke' | 'flash' | 'he' | 'molotov';

export interface WeaponAttachmentConfig {
  muzzle: MuzzleAttachment;
  optic: OpticAttachment;
  underbarrel: UnderbarrelAttachment;
  magazine: MagazineAttachment;
}

export interface PlayerLoadout {
  primary: PrimaryWeaponId;
  primaryAttachments: WeaponAttachmentConfig;
  secondary: SecondaryWeaponId;
  secondaryAttachments: WeaponAttachmentConfig;
  grenades: [GrenadeType, GrenadeType];
}

export type WeaponSlot = 1 | 2 | 3 | 4 | 5;

export type HitZone = 'head' | 'body' | 'arms' | 'legs';

export type BotCommandType = 'follow' | 'attack_a' | 'attack_b' | 'hold';

export interface PlayerInput {
  moveForward: number; // -1..1
  moveRight: number; // -1..1
  yaw: number;
  pitch: number;
  sprint: boolean;
  walk: boolean;
  crouch: boolean;
  jump: boolean;
  lean: -1 | 0 | 1;
  fire: boolean;
  fireJustPressed: boolean;
  ads: boolean;
  reload: boolean;
  interact: boolean;
  slot: WeaponSlot;
  throwUnderhand?: boolean;
  seq: number;
}

export interface WeaponRuntimeState {
  weaponId: WeaponId;
  ammoInMag: number;
  ammoReserve: number;
}

export interface PlayerState {
  id: string;
  name: string;
  team: TeamId;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  connected: boolean;
  alive: boolean;
  hp: number;
  armor: number;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  onGround: boolean;
  surface: SurfaceMaterial;
  crouchAmount: number; // 0 = standing, 1 = crouched
  leanAmount: number; // -1..1
  adsAmount: number; // 0..1
  isSprinting: boolean;
  isWalking: boolean;
  activeSlot: WeaponSlot;
  loadout: PlayerLoadout;
  primaryAmmo: number;
  primaryReserve: number;
  secondaryAmmo: number;
  secondaryReserve: number;
  grenadeCounts: [number, number];
  reloadTimer: number;
  reloadDuration: number;
  isEmptyReload: boolean;
  vaultTimer: number;
  vaultDuration: number;
  vaultStartPos?: Vec3;
  vaultEndPos?: Vec3;
  fireCooldown: number;
  sprintToFireTimer: number;
  equipTimer: number;
  recoilPitch: number;
  recoilYaw: number;
  burstCount: number;
  flashIntensity: number; // 0..1
  flinchTimer: number;
  lastHitZone?: HitZone;
  deathDir?: Vec3;
  deathTime?: number;
  respawnTimer: number; // >0 while waiting to respawn in 5-min TDM
  spawnProtectionTimer: number; // >0 = 3.0s damage immunity after spawn/respawn
  hasBomb: boolean;
  isPlanting: boolean;
  isDefusing: boolean;
  interactProgress: number; // 0..1
  kills: number;
  deaths: number;
  headshots: number;
  damageDealt: number;
  callout: string;
  // Server/Bot control fields
  controlledByPlayerId?: string;
}

export interface BombState {
  status: 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded';
  carrierId: string | null;
  pos: Vec3;
  site: 'A' | 'B' | null;
  plantProgress: number;
  defuseProgress: number;
  defuserId: string | null;
  fuseTimer: number; // counts down from 40s
}

export interface ActiveGrenade {
  id: string;
  type: GrenadeType;
  ownerId: string;
  ownerTeam: TeamId;
  pos: Vec3;
  vel: Vec3;
  fuseTimer: number;
  bounces: number;
}

export interface SmokeCloud {
  id: string;
  pos: Vec3;
  radius: number;
  remaining: number;
  maxDuration: number;
}

export interface MolotovZone {
  id: string;
  ownerId: string;
  ownerTeam: TeamId;
  pos: Vec3;
  radius: number;
  remaining: number;
}

export interface ShootingTarget {
  id: string;
  label: string;
  distanceLabel: string;
  pos: Vec3; // base ground pos
  hp: number;
  maxHp: number;
  lastHitDamage: number;
  lastHitZone: HitZone | null;
  lastWallbang: boolean;
  hitFlashTimer: number;
  respawnTimer: number;
  behindCover?: string;
}

export interface KillFeedEntry {
  id: string;
  killerId: string;
  killerName: string;
  killerTeam: TeamId;
  victimId: string;
  victimName: string;
  victimTeam: TeamId;
  weaponId: WeaponId | GrenadeType | 'bomb';
  headshot: boolean;
  wallbang: boolean;
  teamkill: boolean;
  timestamp: number;
}

export interface RadioCallout {
  id: string;
  senderName: string;
  team: TeamId;
  text: string;
  timestamp: number;
}

export type SimEvent =
  | {
      type: 'shot';
      playerId: string;
      weaponId: WeaponId;
      origin: Vec3;
      endPoint: Vec3;
      suppressed: boolean;
      soundRadius: number;
      tracer: boolean;
      team: TeamId;
    }
  | {
      type: 'impact';
      pos: Vec3;
      normal: Vec3;
      material: SurfaceMaterial;
      wallbang: boolean;
    }
  | {
      type: 'blood';
      pos: Vec3;
      dir: Vec3;
      damage: number;
      headshot: boolean;
      zone: HitZone;
      armored: boolean;
      victimId: string;
    }
  | {
      type: 'player_damage';
      attackerId: string | null;
      attackerName: string;
      attackerPos: Vec3 | null;
      victimId: string;
      victimName: string;
      weaponId: WeaponId | GrenadeType | 'bomb';
      damage: number;
      armorDamage: number;
      totalDamage: number;
      remainingHp: number;
      remainingArmor: number;
      zone: HitZone;
      headshot: boolean;
      wallbang: boolean;
      killed: boolean;
      pos: Vec3;
    }
  | {
      type: 'footstep';
      playerId: string;
      pos: Vec3;
      surface: SurfaceMaterial;
      volume: number; // 0..1
      soundRadius: number;
      team: TeamId;
    }
  | {
      type: 'reload';
      playerId: string;
      pos: Vec3;
      weaponId: WeaponId;
      isEmpty: boolean;
    }
  | {
      type: 'vault';
      playerId: string;
      pos: Vec3;
    }
  | {
      type: 'grenade_bounce';
      pos: Vec3;
      grenadeType: GrenadeType;
    }
  | {
      type: 'smoke_pop';
      pos: Vec3;
    }
  | {
      type: 'flash_pop';
      pos: Vec3;
    }
  | {
      type: 'he_explode';
      pos: Vec3;
    }
  | {
      type: 'molotov_ignite';
      pos: Vec3;
    }
  | {
      type: 'bomb_beep';
      pos: Vec3;
      urgency: number; // 0..1
    }
  | {
      type: 'bomb_planted';
      site: 'A' | 'B';
      pos: Vec3;
    }
  | {
      type: 'bomb_defused';
      pos: Vec3;
    }
  | {
      type: 'bomb_exploded';
      pos: Vec3;
    }
  | {
      type: 'target_hit';
      targetId: string;
      damage: number;
      zone: HitZone;
      wallbang: boolean;
      pos: Vec3;
    };

export interface WorldSnapshot {
  tick: number;
  mode: GameMode;
  mapId: string;
  phase: MatchPhase;
  phaseTimer: number;
  roundNumber: number;
  maxWins: number;
  halftimeRound: number;
  scoreAttack: number;
  scoreDefense: number;
  swappedSides: boolean;
  roundWinner: TeamId | null;
  roundEndReason: string;
  players: PlayerState[];
  bomb: BombState;
  grenades: ActiveGrenade[];
  smokes: SmokeCloud[];
  molotovs: MolotovZone[];
  targets: ShootingTarget[];
  killFeed: KillFeedEntry[];
  radioLog: RadioCallout[];
  events: SimEvent[];
}

export interface MapBox {
  id: string;
  min: Vec3;
  max: Vec3;
  material: SurfaceMaterial;
  color: string;
  visualOnly?: boolean;
  /** Optional rich Stylized-PBR texture override (Valorant Environment Art System) */
  style?: SurfaceMaterialStyle;
  /** Marks cover crates as iconic glowing Valorant Radianite/Energy tactical cover */
  isRadianite?: boolean;
  /** Optional thin-cover penetration override */
  penetrationMultiplier?: number;
  /** Tag for client visual decoration */
  tag?: 'wall' | 'floor' | 'pillar' | 'crate' | 'metal_plate' | 'drywall' | 'railing' | 'container' | 'stair_step' | 'trim';
}

export interface StairSegment {
  id: string;
  /** Axis along which the stairs climb */
  axis: 'x' | 'z';
  /** Direction of ascent: +1 means climbing toward positive axis */
  ascendDir: 1 | -1;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yStart: number;
  yEnd: number;
  steps: number;
  material: 'concrete' | 'steel_stairs';
  color: string;
}

export interface BombsiteZone {
  id: 'A' | 'B';
  label: string;
  floor: 0 | 1;
  min: Vec3;
  max: Vec3;
  center: Vec3;
}

export interface CalloutZone {
  name: string;
  floor: 0 | 1;
  min: Vec3;
  max: Vec3;
}

export interface MapLight {
  pos: Vec3;
  color: string;
  intensity: number;
  distance: number;
  kind: 'floodlight' | 'fluorescent' | 'emergency' | 'moon';
  flicker?: boolean;
}

export interface WaypointNode {
  id: string;
  pos: Vec3;
  floor: 0 | 1;
  neighbors: string[];
  tags?: Array<'attack_spawn' | 'defense_spawn' | 'site_a' | 'site_b' | 'stairs' | 'mid' | 'flank' | 'cover'>;
}

export interface MapDefinition {
  id: string;
  name: string;
  subtitle: string;
  biomeLabel?: string;
  theme?: MapTheme;
  props?: MapProp[];
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  boxes: MapBox[];
  stairs: StairSegment[];
  bombsites: BombsiteZone[];
  callouts: CalloutZone[];
  lights: MapLight[];
  attackSpawns: Array<{ pos: Vec3; yaw: number }>;
  defenseSpawns: Array<{ pos: Vec3; yaw: number }>;
  waypoints: WaypointNode[];
  targets?: ShootingTarget[];
}

export interface LobbyPlayerInfo {
  id: string;
  name: string;
  team: TeamId;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  primaryWeapon?: PrimaryWeaponId;
}

export interface LobbyState {
  code: string;
  mode: GameMode;
  mapId: TacticalMapId;
  botDifficulty: BotDifficulty;
  inMatch: boolean;
  players: LobbyPlayerInfo[];
}

export const MATCH_RULES = {
  TEAM_SIZE: 3,
  MAX_WINS: 7,
  HALFTIME_ROUND: 6,
  FREEZE_TIME: 2.0,
  ROUND_TIME: 95.0,
  TDM_ROUND_TIME: 300.0,
  TDM_RESPAWN_TIME: 2.5,
  SPAWN_PROTECTION_TIME: 3.0,
  BOMB_FUSE_TIME: 40.0,
  BOMB_PLANT_TIME: 3.5,
  BOMB_DEFUSE_TIME: 5.0,
  ROUND_END_TIME: 3.0,
  PLAYER_MAX_HP: 150,
  PLAYER_MAX_ARMOR: 50,
  ARMOR_ABSORB_RATIO: 0.5,
  PLAYER_RADIUS: 0.36,
  PLAYER_HEIGHT_STAND: 1.75,
  PLAYER_HEIGHT_CROUCH: 1.18,
  EYE_HEIGHT_STAND: 1.58,
  EYE_HEIGHT_CROUCH: 1.02,
  LEAN_OFFSET_X: 0.36,
  LEAN_TILT_RAD: 0.14,
  FRIENDLY_FIRE_MULT: 0.35,
  SMOKE_DURATION: 14.0,
  SMOKE_RADIUS: 4.1,
  MOLOTOV_DURATION: 6.5,
  MOLOTOV_RADIUS: 3.1,
  HE_MAX_DAMAGE: 65,
  HE_RADIUS: 6.2,
  FLASH_MAX_RADIUS: 22.0,
  GRAVITY: 21.0,
  JUMP_SPEED: 6.8,
  VAULT_DURATION: 0.38,
  VAULT_MIN_HEIGHT: 0.52,
  VAULT_MAX_HEIGHT: 1.38,
  TICK_RATE: 60,
} as const;
