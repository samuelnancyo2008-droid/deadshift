import type {
  GrenadeType,
  MagazineAttachment,
  MuzzleAttachment,
  OpticAttachment,
  PlayerLoadout,
  PrimaryWeaponId,
  SecondaryWeaponId,
  UnderbarrelAttachment,
  WeaponAttachmentConfig,
  WeaponId,
} from './types.js';

export interface BaseWeaponDef {
  id: WeaponId;
  name: string;
  category: 'primary' | 'secondary' | 'melee';
  roleLabel: string;
  description: string;
  fireMode: 'auto' | 'semi' | 'melee';
  damageHead: number;
  damageBody: number;
  damageLegs: number;
  pellets: number;
  rpm: number;
  magSize: number;
  reserveMags: number;
  reloadTime: number;
  moveSpeed: number; // m/s walking normally (not sprinting)
  sprintSpeed: number; // m/s sprinting
  adsTime: number; // seconds to enter full ADS
  sprintToFireTime: number; // seconds after stopping sprint
  equipTime: number;
  hipfireSpread: number; // radians
  adsSpread: number; // radians
  moveSpreadPenalty: number; // radians added at full run speed
  airSpreadPenalty: number; // radians in midair
  recoilVertical: number; // radians per shot
  recoilHorizontal: number; // max radians horizontal kick per shot
  recoilRecovery: number; // radians per second
  falloffStart: number; // meters
  falloffEnd: number; // meters
  minDamageMult: number; // at falloffEnd
  wallbangPower: number; // base penetration scalar
  soundRadius: number; // meters audible to bots/spatial audio
  isSniper?: boolean;
  defaultScopeZoom?: number;
  supportsAttachments: boolean;
}

export interface EffectiveWeaponStats extends BaseWeaponDef {
  suppressed: boolean;
  muzzleFlashScale: number;
  hasTracers: boolean;
  laserVisible: boolean;
  adsZoom: number;
  opticType: OpticAttachment;
  muzzleType: MuzzleAttachment;
  underbarrelType: UnderbarrelAttachment;
  magazineType: MagazineAttachment;
}

export const WEAPONS: Record<WeaponId, BaseWeaponDef> = {
  vanguard: {
    id: 'vanguard',
    name: 'K-47 VANGUARD',
    category: 'primary',
    roleLabel: 'Heavy Assault Rifle',
    description: 'Durchschlagskräftiges Sturmgewehr mit hohem Kopfschaden. Ideal für kontrollierte 2–4-Schuss-Salven.',
    fireMode: 'auto',
    damageHead: 72,
    damageBody: 30,
    damageLegs: 22,
    pellets: 1,
    rpm: 560,
    magSize: 28,
    reserveMags: 4,
    reloadTime: 2.25,
    moveSpeed: 4.55,
    sprintSpeed: 6.45,
    adsTime: 0.21,
    sprintToFireTime: 0.22,
    equipTime: 0.52,
    hipfireSpread: 0.011,
    adsSpread: 0.0018,
    moveSpreadPenalty: 0.058,
    airSpreadPenalty: 0.11,
    recoilVertical: 0.025,
    recoilHorizontal: 0.013,
    recoilRecovery: 0.14,
    falloffStart: 28,
    falloffEnd: 65,
    minDamageMult: 0.85,
    wallbangPower: 0.72,
    soundRadius: 46,
    supportsAttachments: true,
  },
  vector9: {
    id: 'vector9',
    name: 'MP-9 VECTOR',
    category: 'primary',
    roleLabel: 'High-Mobility SMG',
    description: 'Hohes Lauftempo, schnelles Schussbereitmachen nach Sprint und tödlich in engen Beton-Treppenhäusern.',
    fireMode: 'auto',
    damageHead: 48,
    damageBody: 22,
    damageLegs: 16,
    pellets: 1,
    rpm: 820,
    magSize: 32,
    reserveMags: 5,
    reloadTime: 1.85,
    moveSpeed: 5.05,
    sprintSpeed: 7.05,
    adsTime: 0.15,
    sprintToFireTime: 0.13,
    equipTime: 0.38,
    hipfireSpread: 0.014,
    adsSpread: 0.0042,
    moveSpreadPenalty: 0.026,
    airSpreadPenalty: 0.075,
    recoilVertical: 0.016,
    recoilHorizontal: 0.012,
    recoilRecovery: 0.17,
    falloffStart: 14,
    falloffEnd: 38,
    minDamageMult: 0.62,
    wallbangPower: 0.45,
    soundRadius: 38,
    supportsAttachments: true,
  },
  breacher: {
    id: 'breacher',
    name: 'M870 BREACHER',
    category: 'primary',
    roleLabel: 'Pump-Shotgun',
    description: '8 Schrotkugeln pro Schuss. Stark an Treppenköpfen und Durchbrüchen, steiler Schadensabfall auf Distanz.',
    fireMode: 'semi',
    damageHead: 24, // per pellet
    damageBody: 15, // per pellet (8 * 15 = 120 point-blank body)
    damageLegs: 11,
    pellets: 8,
    rpm: 78,
    magSize: 6,
    reserveMags: 5,
    reloadTime: 2.35,
    moveSpeed: 4.8,
    sprintSpeed: 6.75,
    adsTime: 0.19,
    sprintToFireTime: 0.17,
    equipTime: 0.46,
    hipfireSpread: 0.056,
    adsSpread: 0.042,
    moveSpreadPenalty: 0.02,
    airSpreadPenalty: 0.05,
    recoilVertical: 0.058,
    recoilHorizontal: 0.018,
    recoilRecovery: 0.15,
    falloffStart: 8,
    falloffEnd: 22,
    minDamageMult: 0.3,
    wallbangPower: 0.35,
    soundRadius: 50,
    supportsAttachments: true,
  },
  marksman: {
    id: 'marksman',
    name: 'MK-14 MARKSMAN',
    category: 'primary',
    roleLabel: 'Semi-Auto DMR',
    description: 'Präzise Halbautomatik: starker Kopfschaden und hoher Distanzdruck über den Werkhof und die Galerie.',
    fireMode: 'semi',
    damageHead: 96,
    damageBody: 44,
    damageLegs: 30,
    pellets: 1,
    rpm: 260,
    magSize: 14,
    reserveMags: 4,
    reloadTime: 2.35,
    moveSpeed: 4.4,
    sprintSpeed: 6.25,
    adsTime: 0.24,
    sprintToFireTime: 0.26,
    equipTime: 0.56,
    hipfireSpread: 0.018,
    adsSpread: 0.001,
    moveSpreadPenalty: 0.068,
    airSpreadPenalty: 0.125,
    recoilVertical: 0.036,
    recoilHorizontal: 0.009,
    recoilRecovery: 0.16,
    falloffStart: 35,
    falloffEnd: 75,
    minDamageMult: 0.88,
    wallbangPower: 0.84,
    soundRadius: 52,
    supportsAttachments: true,
  },
  longshot: {
    id: 'longshot',
    name: 'AX-50 LONGSHOT',
    category: 'primary',
    roleLabel: 'Heavy Bolt-Sniper',
    description: '1-Schuss-Headshot-Eliminierung & extremer Durchschlag. Schweres Chassis, langsames ADS & hallender Knall.',
    fireMode: 'semi',
    damageHead: 210,
    damageBody: 95,
    damageLegs: 60,
    pellets: 1,
    rpm: 46,
    magSize: 5,
    reserveMags: 4,
    reloadTime: 2.95,
    moveSpeed: 3.75,
    sprintSpeed: 5.35,
    adsTime: 0.42,
    sprintToFireTime: 0.36,
    equipTime: 0.72,
    hipfireSpread: 0.078,
    adsSpread: 0.0004,
    moveSpreadPenalty: 0.095,
    airSpreadPenalty: 0.16,
    recoilVertical: 0.075,
    recoilHorizontal: 0.012,
    recoilRecovery: 0.13,
    falloffStart: 50,
    falloffEnd: 100,
    minDamageMult: 0.94,
    wallbangPower: 0.95,
    soundRadius: 68,
    isSniper: true,
    defaultScopeZoom: 2.6,
    supportsAttachments: true,
  },
  p900: {
    id: 'p900',
    name: 'P-900 TACTICAL',
    category: 'secondary',
    roleLabel: 'Standard-Pistole',
    description: 'Zuverlässige Backup-Pistole mit schnellem Waffenwechsel und sauberer Präzision.',
    fireMode: 'semi',
    damageHead: 54,
    damageBody: 24,
    damageLegs: 18,
    pellets: 1,
    rpm: 400,
    magSize: 15,
    reserveMags: 4,
    reloadTime: 1.55,
    moveSpeed: 5.15,
    sprintSpeed: 7.1,
    adsTime: 0.13,
    sprintToFireTime: 0.12,
    equipTime: 0.28,
    hipfireSpread: 0.012,
    adsSpread: 0.0028,
    moveSpreadPenalty: 0.032,
    airSpreadPenalty: 0.08,
    recoilVertical: 0.019,
    recoilHorizontal: 0.008,
    recoilRecovery: 0.19,
    falloffStart: 16,
    falloffEnd: 42,
    minDamageMult: 0.68,
    wallbangPower: 0.48,
    soundRadius: 36,
    supportsAttachments: true,
  },
  magnum: {
    id: 'magnum',
    name: 'R-357 MAGNUM',
    category: 'secondary',
    roleLabel: 'Heavy Revolver',
    description: 'Starke Schwerkaliber-Sidearm mit hohem Durchschlag, aber kräftigem Rückstoß und langsamem Nachladen.',
    fireMode: 'semi',
    damageHead: 105,
    damageBody: 48,
    damageLegs: 32,
    pellets: 1,
    rpm: 155,
    magSize: 6,
    reserveMags: 5,
    reloadTime: 2.45,
    moveSpeed: 4.95,
    sprintSpeed: 6.85,
    adsTime: 0.18,
    sprintToFireTime: 0.17,
    equipTime: 0.36,
    hipfireSpread: 0.017,
    adsSpread: 0.0018,
    moveSpreadPenalty: 0.056,
    airSpreadPenalty: 0.11,
    recoilVertical: 0.052,
    recoilHorizontal: 0.014,
    recoilRecovery: 0.14,
    falloffStart: 20,
    falloffEnd: 50,
    minDamageMult: 0.78,
    wallbangPower: 0.76,
    soundRadius: 52,
    supportsAttachments: true,
  },
  knife: {
    id: 'knife',
    name: 'TACTICAL BLADE',
    category: 'melee',
    roleLabel: 'Nahkampf & Rotation',
    description: 'Maximales Lauftempo beim Rotieren über Treppen und Hof. 65 Schaden vorn, 120 von hinten.',
    fireMode: 'melee',
    damageHead: 100,
    damageBody: 65,
    damageLegs: 50,
    pellets: 1,
    rpm: 110,
    magSize: 0,
    reserveMags: 0,
    reloadTime: 0,
    moveSpeed: 5.55,
    sprintSpeed: 7.65,
    adsTime: 0.1,
    sprintToFireTime: 0.08,
    equipTime: 0.22,
    hipfireSpread: 0,
    adsSpread: 0,
    moveSpreadPenalty: 0,
    airSpreadPenalty: 0,
    recoilVertical: 0,
    recoilHorizontal: 0,
    recoilRecovery: 1,
    falloffStart: 2.3,
    falloffEnd: 2.3,
    minDamageMult: 1,
    wallbangPower: 0,
    soundRadius: 6,
    supportsAttachments: false,
  },
};

export const PRIMARY_WEAPONS: PrimaryWeaponId[] = [
  'vanguard',
  'vector9',
  'breacher',
  'marksman',
  'longshot',
];

export const SECONDARY_WEAPONS: SecondaryWeaponId[] = ['p900', 'magnum'];

export const GRENADE_INFO: Record<
  GrenadeType,
  { name: string; shortName: string; description: string; color: string }
> = {
  smoke: {
    name: 'Rauchgranate',
    shortName: 'SMOKE',
    description: '14 s dichte Sichtblockade für Spieler & Bot-KI.',
    color: '#9fb2c7',
  },
  flash: {
    name: 'Blendgranate',
    shortName: 'FLASH',
    description: 'Blendet jeden im Sichtfeld (auch Team & Bots) + milder Tinnitus.',
    color: '#f7e58b',
  },
  he: {
    name: 'Splittergranate',
    shortName: 'HE',
    description: 'Bis 72 Schaden im Radius (Friendly Fire reduziert).',
    color: '#ef7655',
  },
  molotov: {
    name: 'Brandgranate',
    shortName: 'MOLOTOV',
    description: '6,5 s Flächensperre für Treppenköpfe & Bombsites.',
    color: '#ff9636',
  },
};

export const ATTACHMENT_LABELS: {
  muzzle: Record<MuzzleAttachment, { name: string; tradeOff: string }>;
  optic: Record<OpticAttachment, { name: string; tradeOff: string }>;
  underbarrel: Record<UnderbarrelAttachment, { name: string; tradeOff: string }>;
  magazine: Record<MagazineAttachment, { name: string; tradeOff: string }>;
} = {
  muzzle: {
    none: { name: 'Standard-Mündung', tradeOff: 'Ausgewogen' },
    suppressor: {
      name: 'Schalldämpfer',
      tradeOff: 'Leise, kein Mündungsfeuer · −10 % Distanzschaden, +5 % ADS',
    },
    compensator: {
      name: 'Kompensator',
      tradeOff: '−22 % vertikaler Rückstoß · lauterer Knall & Blitz',
    },
  },
  optic: {
    iron: { name: 'Kimme & Korn', tradeOff: 'Schnellstes ADS (−8 %)' },
    red_dot: { name: 'Rotpunkt (1.28×)', tradeOff: 'Klares Leuchtpunkt-Visier · +5 % ADS' },
    tactical_2x: {
      name: 'Taktik-Visier (2.05×)',
      tradeOff: 'Starker Distanz-Zoom · +18 % ADS',
    },
  },
  underbarrel: {
    none: { name: 'Ohne Unterlauf', tradeOff: 'Ausgewogen' },
    vertical_grip: {
      name: 'Vertikalgriff',
      tradeOff: '−20 % Rückstoß · −4 % Lauftempo',
    },
    angled_grip: {
      name: 'Winkelgriff',
      tradeOff: '−25 % ADS & Sprint-to-Fire · +8 % Horiz.-Kick',
    },
    laser: {
      name: 'Taktik-Laser',
      tradeOff: '−30 % Hipfire-Streuung · roter Strahl sichtbar!',
    },
  },
  magazine: {
    standard: { name: 'Standard-Magazin', tradeOff: 'Ausgewogen' },
    extended: {
      name: 'Erweitertes Magazin',
      tradeOff: '+35 % Schuss · +22 % Reload, −4 % Tempo',
    },
    fast_mag: {
      name: 'Schnell-Magazin',
      tradeOff: '−28 % Reload-Zeit · −20 % Magazin',
    },
  },
};

export const DEFAULT_ATTACHMENTS: WeaponAttachmentConfig = {
  muzzle: 'none',
  optic: 'red_dot',
  underbarrel: 'angled_grip',
  magazine: 'standard',
};

export const DEFAULT_SECONDARY_ATTACHMENTS: WeaponAttachmentConfig = {
  muzzle: 'suppressor',
  optic: 'iron',
  underbarrel: 'none',
  magazine: 'standard',
};

export const DEFAULT_LOADOUT: PlayerLoadout = {
  primary: 'vanguard',
  primaryAttachments: { ...DEFAULT_ATTACHMENTS },
  secondary: 'p900',
  secondaryAttachments: { ...DEFAULT_SECONDARY_ATTACHMENTS },
  grenades: ['smoke', 'flash'],
};

export function sanitizeAttachments(
  att?: Partial<WeaponAttachmentConfig>
): WeaponAttachmentConfig {
  const muzzle: MuzzleAttachment =
    att?.muzzle === 'suppressor' || att?.muzzle === 'compensator'
      ? att.muzzle
      : 'none';
  const optic: OpticAttachment =
    att?.optic === 'red_dot' || att?.optic === 'tactical_2x'
      ? att.optic
      : 'iron';
  const underbarrel: UnderbarrelAttachment =
    att?.underbarrel === 'vertical_grip' ||
    att?.underbarrel === 'angled_grip' ||
    att?.underbarrel === 'laser'
      ? att.underbarrel
      : 'none';
  const magazine: MagazineAttachment =
    att?.magazine === 'extended' || att?.magazine === 'fast_mag'
      ? att.magazine
      : 'standard';
  return { muzzle, optic, underbarrel, magazine };
}

export function sanitizeLoadout(raw?: Partial<PlayerLoadout>): PlayerLoadout {
  const primary: PrimaryWeaponId =
    raw?.primary && PRIMARY_WEAPONS.includes(raw.primary)
      ? raw.primary
      : DEFAULT_LOADOUT.primary;
  const secondary: SecondaryWeaponId =
    raw?.secondary && SECONDARY_WEAPONS.includes(raw.secondary)
      ? raw.secondary
      : DEFAULT_LOADOUT.secondary;
  const validGrenade = (g: unknown, fallback: GrenadeType): GrenadeType =>
    g === 'smoke' || g === 'flash' || g === 'he' || g === 'molotov'
      ? g
      : fallback;
  const g0 = validGrenade(raw?.grenades?.[0], 'smoke');
  const g1 = validGrenade(raw?.grenades?.[1], 'flash');
  return {
    primary,
    primaryAttachments: sanitizeAttachments(
      raw?.primaryAttachments ?? DEFAULT_ATTACHMENTS
    ),
    secondary,
    secondaryAttachments: sanitizeAttachments(
      raw?.secondaryAttachments ?? DEFAULT_SECONDARY_ATTACHMENTS
    ),
    grenades: [g0, g1],
  };
}

export function computeEffectiveWeaponStats(
  weaponId: WeaponId,
  attachments?: WeaponAttachmentConfig
): EffectiveWeaponStats {
  const base = WEAPONS[weaponId];
  const att = base.supportsAttachments
    ? sanitizeAttachments(attachments)
    : {
        muzzle: 'none' as const,
        optic: 'iron' as const,
        underbarrel: 'none' as const,
        magazine: 'standard' as const,
      };

  let damageHead = base.damageHead;
  let damageBody = base.damageBody;
  let damageLegs = base.damageLegs;
  let magSize = base.magSize;
  let reloadTime = base.reloadTime;
  let moveSpeed = base.moveSpeed;
  let sprintSpeed = base.sprintSpeed;
  let adsTime = base.adsTime;
  let sprintToFireTime = base.sprintToFireTime;
  let hipfireSpread = base.hipfireSpread;
  let adsSpread = base.adsSpread;
  let recoilVertical = base.recoilVertical;
  let recoilHorizontal = base.recoilHorizontal;
  let soundRadius = base.soundRadius;
  let minDamageMult = base.minDamageMult;
  let suppressed = false;
  let muzzleFlashScale = 1.0;
  let hasTracers = true;
  let laserVisible = false;
  let adsZoom = base.isSniper ? base.defaultScopeZoom ?? 2.6 : 1.12;

  // 1. Muzzle
  if (att.muzzle === 'suppressor') {
    suppressed = true;
    soundRadius *= 0.34;
    muzzleFlashScale = 0.08;
    hasTracers = false;
    minDamageMult *= 0.9;
    adsTime *= 1.05;
  } else if (att.muzzle === 'compensator') {
    recoilVertical *= 0.78;
    soundRadius *= 1.18;
    muzzleFlashScale = 1.35;
  }

  // 2. Optic
  if (base.isSniper) {
    if (att.optic === 'iron') {
      adsZoom = 1.35;
      adsTime *= 0.86;
    } else if (att.optic === 'red_dot') {
      adsZoom = 1.55;
      adsTime *= 0.88;
    } else if (att.optic === 'tactical_2x') {
      adsZoom = 3.8;
      adsTime *= 1.08;
    }
  } else {
    if (att.optic === 'iron') {
      adsZoom = 1.12;
      adsTime *= 0.92;
    } else if (att.optic === 'red_dot') {
      adsZoom = 1.28;
      adsTime *= 1.05;
      adsSpread *= 0.9;
    } else if (att.optic === 'tactical_2x') {
      adsZoom = 2.05;
      adsTime *= 1.18;
      adsSpread *= 0.76;
      hipfireSpread *= 1.05;
    }
  }

  // 3. Underbarrel
  if (att.underbarrel === 'vertical_grip') {
    recoilVertical *= 0.8;
    recoilHorizontal *= 0.86;
    moveSpeed *= 0.96;
    sprintSpeed *= 0.96;
  } else if (att.underbarrel === 'angled_grip') {
    adsTime *= 0.75;
    sprintToFireTime *= 0.75;
    recoilHorizontal *= 1.08;
  } else if (att.underbarrel === 'laser') {
    hipfireSpread *= 0.7;
    laserVisible = true;
  }

  // 4. Magazine
  if (att.magazine === 'extended' && magSize > 0) {
    magSize = Math.max(magSize + 1, Math.round(magSize * 1.35));
    reloadTime *= 1.22;
    moveSpeed *= 0.96;
    sprintSpeed *= 0.96;
  } else if (att.magazine === 'fast_mag' && magSize > 0) {
    magSize = Math.max(4, Math.round(magSize * 0.8));
    reloadTime *= 0.72;
  }

  return {
    ...base,
    damageHead,
    damageBody,
    damageLegs,
    magSize,
    reloadTime,
    moveSpeed,
    sprintSpeed,
    adsTime,
    sprintToFireTime,
    hipfireSpread,
    adsSpread,
    recoilVertical,
    recoilHorizontal,
    soundRadius,
    minDamageMult,
    suppressed,
    muzzleFlashScale,
    hasTracers,
    laserVisible,
    adsZoom,
    opticType: att.optic,
    muzzleType: att.muzzle,
    underbarrelType: att.underbarrel,
    magazineType: att.magazine,
  };
}
