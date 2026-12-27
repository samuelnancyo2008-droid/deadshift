import type {
  BombsiteZone,
  CalloutZone,
  MapBox,
  MapDefinition,
  MapIdOrRandom,
  MapLight,
  MapProp,
  MapTheme,
  StairSegment,
  SurfaceMaterial,
  TacticalMapId,
  WaypointNode,
} from './types.js';

export interface TacticalMapMeta {
  id: TacticalMapId;
  name: string;
  code: string;
  biome: string;
  location: string;
  summary: string;
  bannerGradient: [string, string, string];
  accent: string;
  highlights: [string, string, string];
}

export const TACTICAL_MAPS: TacticalMapMeta[] = [
  {
    id: 'haven_coast',
    name: 'HAVEN COAST',
    code: 'MAP 01',
    biome: 'MITTELMEER-KÜSTE',
    location: 'Amalfi-Festung · Italien',
    summary: 'Verwitterte Kalkstein-Arkaden, küstennaher Nebeldunst, Brunnen-Mid & erhöhte Bastion.',
    bannerGradient: ['#233240', '#405363', '#8c6239'],
    accent: '#9ca9b5',
    highlights: ['Verwittertes Küsten-Biom', 'X- & Z-Steintreppen', 'Meerblick-Bastion A'],
  },
  {
    id: 'neo_shibuya',
    name: 'NEO SHIBUYA',
    code: 'MAP 02',
    biome: 'TOKIO NACHTREGEN',
    location: 'Shibuya-Bezirk · Tokio',
    summary: 'Regennasser Pfützen-Asphalt, gedimmte Straßenlichter, Stahl-Skybridge & Hinterhöfe.',
    bannerGradient: ['#1a202c', '#333b4a', '#7a3b47'],
    accent: '#9c5a67',
    highlights: ['Mid-Skybridge (1. OG)', 'Pfützen-Asphalt', 'Dämmerungs-Einsatz'],
  },
  {
    id: 'alpine_spire',
    name: 'ALPINE SPIRE',
    code: 'MAP 03',
    biome: 'ARKTIS-AUSSENPOSTEN',
    location: 'Svalbard Polar-Station · Norwegen',
    summary: 'Bedeckter Polarhimmel, verwehter Schnee, matte Stahl-Hangars & Radar-Deck.',
    bannerGradient: ['#24313d', '#465869', '#8a4a2d'],
    accent: '#a86544',
    highlights: ['Radar-Hangar A (1. OG)', 'Containerdock B', 'Arktis-Nebeldunst'],
  },
  {
    id: 'solar_oasis',
    name: 'SOLAR OASIS',
    code: 'MAP 04',
    biome: 'WÜSTEN-ZITADELLE',
    location: 'Al-Ula Einsatzsektor · Arabien',
    summary: 'Staubiger Sandstein, Sandsack-Stellungen, Schatten-Basar und oberes Heiligtum.',
    bannerGradient: ['#4a3a28', '#7d6445', '#3b5754'],
    accent: '#b59365',
    highlights: ['Heiligtum A (Ost)', 'Oasen-Hof B (West)', 'Wüstendunst'],
  },
  {
    id: 'skyline_zenith',
    name: 'SKYLINE ZENITH',
    code: 'MAP 05',
    biome: 'HOCHHAUS-DACH',
    location: 'Zenith Tower · Singapur (420 m)',
    summary: 'Stürmische Wolkenfront, nasser Schiefer & Marmor, Helipad-Plattform & Flutlicht.',
    bannerGradient: ['#1f2730', '#3d4a57', '#73623d'],
    accent: '#8f9aa6',
    highlights: ['Helipad-Deck A (1. OG)', 'Dach-Atrium B', 'Sturm-Atmosphäre'],
  },
  {
    id: 'werk_04',
    name: 'WERK 04',
    code: 'MAP 06',
    biome: 'INDUSTRIE-KOMPLEX',
    location: 'Sektor 04 · Ruhrgebiet',
    summary: 'Zweistöckiger Rohbeton-Komplex mit flackernden Leuchtstoffröhren, 4 Treppen & Atrium.',
    bannerGradient: ['#282c30', '#4f463e', '#855130'],
    accent: '#b07043',
    highlights: ['4 Treppenhäuser', 'Beton-Galerie A (1. OG)', 'Flackernde Werkslampen'],
  },
];

export const ALL_TACTICAL_MAP_IDS: TacticalMapId[] = TACTICAL_MAPS.map((m) => m.id);

export function isValidTacticalMapId(val: unknown): val is TacticalMapId {
  return typeof val === 'string' && (ALL_TACTICAL_MAP_IDS as string[]).includes(val);
}

export function resolveTacticalMapId(choice?: MapIdOrRandom | string): TacticalMapId {
  if (choice === 'random') {
    return ALL_TACTICAL_MAP_IDS[Math.floor(Math.random() * ALL_TACTICAL_MAP_IDS.length)];
  }
  if (isValidTacticalMapId(choice)) {
    return choice;
  }
  return 'haven_coast';
}

function box(
  id: string,
  minX: number,
  minY: number,
  minZ: number,
  maxX: number,
  maxY: number,
  maxZ: number,
  material: SurfaceMaterial,
  color: string,
  tag?: MapBox['tag'],
  penetrationMultiplier?: number,
  isRadianite?: boolean
): MapBox {
  return {
    id,
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
    material,
    color,
    tag,
    penetrationMultiplier,
    isRadianite,
  };
}

function buildWaypoints(
  rawNodes: Array<Omit<WaypointNode, 'neighbors'>>,
  edges: Array<[string, string]>
): WaypointNode[] {
  const neighborMap = new Map<string, Set<string>>();
  for (const n of rawNodes) neighborMap.set(n.id, new Set());
  for (const [a, b] of edges) {
    neighborMap.get(a)?.add(b);
    neighborMap.get(b)?.add(a);
  }
  return rawNodes.map((n) => ({
    ...n,
    neighbors: Array.from(neighborMap.get(n.id) ?? []),
  }));
}

/** Adds scenic perimeter balustrades (2.25m high — un-jumpable out of bounds, wide-open sky & horizon vista above!) */
function addScenicPerimeter(
  boxes: MapBox[],
  prefix: string,
  halfSize: number,
  wallColor: string,
  trimColor: string
): void {
  const h = halfSize;
  boxes.push(box(`${prefix}_pw`, -h - 0.6, 0, -h - 0.6, -h, 2.35, h + 0.6, 'concrete', wallColor, 'wall'));
  boxes.push(box(`${prefix}_pe`, h, 0, -h - 0.6, h + 0.6, 2.35, h + 0.6, 'concrete', wallColor, 'wall'));
  boxes.push(box(`${prefix}_ps`, -h - 0.6, 0, h, h + 0.6, 2.35, h + 0.6, 'concrete', wallColor, 'wall'));
  boxes.push(box(`${prefix}_pn`, -h - 0.6, 0, -h - 0.6, h + 0.6, 2.35, -h, 'concrete', wallColor, 'wall'));
  // Accent coping trim along perimeter top
  boxes.push(box(`${prefix}_tw`, -h - 0.65, 2.35, -h - 0.65, -h + 0.05, 2.52, h + 0.65, 'metal', trimColor, 'trim'));
  boxes.push(box(`${prefix}_te`, h - 0.05, 2.35, -h - 0.65, h + 0.65, 2.52, h + 0.65, 'metal', trimColor, 'trim'));
}

// =============================================================================
// MAP 1: HAVEN COAST — Sunlit Mediterranean Coastal Fortress (Valorant Breeze × Fortnite Coast)
// =============================================================================
export function createHavenCoastMap(): MapDefinition {
  const boxes: MapBox[] = [];
  const stairs: StairSegment[] = [];

  const LIMESTONE = '#b7a68f';
  const LIMESTONE_WARM = '#a2917b';
  const TRAVERTINE = '#968977';
  const TERRACOTTA = '#8c4e38';
  const COBALT = '#32485c';
  const OLIVE_WOOD = '#6e563e';
  const BOARDWALK = '#755e47';

  const theme: MapTheme = {
    skyZenith: '#3b6485',
    skyHorizon: '#b5c7d4',
    skyGround: '#9aaab5',
    sunColor: '#f7e1bd',
    sunDir: { x: 0.56, y: 0.58, z: 0.48 },
    sunIntensity: 2.75,
    hemiSky: '#98b4c9',
    hemiGround: '#3e3a33',
    hemiIntensity: 1.05,
    bounceColor: '#c9ad85',
    bounceIntensity: 0.45,
    fogColor: '#a6b8c4',
    fogDensity: 0.0042,
    cloudColor: '#e2e6ea',
    cloudCoverage: 0.44,
    vista: 'coast',
    accentPrimary: TERRACOTTA,
    accentSecondary: COBALT,
    archStyle: 'mediterranean',
    plinthColor: '#363b40',
    trimColor: '#7a523e',
    soffitColor: '#2d3238',
    shadowColor: '#232d38',
    wallSurface: 'ashlar_stone',
    floorSurface: 'cobble_plaza',
  };

  // Ground floors: South Harbor Boardwalk, Central Travertine Plaza, East Vault Stone
  boxes.push(box('hc_floor_main', -24, -0.5, -24, 24, 0, 15, 'concrete', TRAVERTINE, 'floor'));
  boxes.push(box('hc_floor_dock', -24, -0.5, 15, 24, 0, 24, 'wood', BOARDWALK, 'floor'));
  addScenicPerimeter(boxes, 'hc', 24, LIMESTONE_WARM, TERRACOTTA);

  // Upper West Sea-View Bastion (Site A, 1. OG, Y = 3.8..4.2)
  boxes.push(box('hc_f1_a', -21.5, 3.8, -8.5, -6.5, 4.2, 7.0, 'concrete', LIMESTONE, 'floor'));
  // East Coastal Sun-Deck Overlook above Site B (1. OG, Y = 3.8..4.2)
  boxes.push(box('hc_f1_b_deck', 15.2, 3.8, -12.0, 21.8, 4.2, 3.0, 'concrete', LIMESTONE, 'floor'));

  // 4 Seamless Staircases (including X-axis Mid Fountain Grand Stair!)
  // 1. Attack SW Stone Stair -> Site A (Z: 15.4 -> 7.0, Y: 0 -> 4.2)
  stairs.push({
    id: 'hc_stair_sw',
    axis: 'z',
    ascendDir: -1,
    minX: -20.4,
    maxX: -16.6,
    minZ: 7.0,
    maxZ: 15.4,
    yStart: 0,
    yEnd: 4.2,
    steps: 20,
    material: 'concrete',
    color: LIMESTONE_WARM,
  });
  // 2. Defense NW Stone Stair -> Site A (Z: -16.9 -> -8.5, Y: 0 -> 4.2)
  stairs.push({
    id: 'hc_stair_nw',
    axis: 'z',
    ascendDir: 1,
    minX: -20.4,
    maxX: -16.6,
    minZ: -16.9,
    maxZ: -8.5,
    yStart: 0,
    yEnd: 4.2,
    steps: 20,
    material: 'concrete',
    color: LIMESTONE_WARM,
  });
  // 3. Mid Plaza X-Axis Grand Stair -> Site A (X: +1.5 -> -6.5, Y: 0 -> 4.2)
  stairs.push({
    id: 'hc_stair_mid_a',
    axis: 'x',
    ascendDir: -1,
    minX: -6.5,
    maxX: 1.5,
    minZ: -3.2,
    maxZ: 0.6,
    yStart: 0,
    yEnd: 4.2,
    steps: 20,
    material: 'concrete',
    color: TERRACOTTA,
  });
  // 4. East Coastal Promenade Stair -> Site B Sun-Deck (Z: 11.4 -> 3.0, Y: 0 -> 4.2)
  stairs.push({
    id: 'hc_stair_se',
    axis: 'z',
    ascendDir: -1,
    minX: 16.4,
    maxX: 20.2,
    minZ: 3.0,
    maxZ: 11.4,
    yStart: 0,
    yEnd: 4.2,
    steps: 20,
    material: 'concrete',
    color: LIMESTONE_WARM,
  });

  // Balustrades on Upper Terraces (open exits at every stair landing!)
  boxes.push(box('hc_rail_a_e1', -6.8, 4.2, -8.5, -6.5, 5.25, -3.5, 'concrete', TERRACOTTA, 'railing'));
  boxes.push(box('hc_rail_a_e2', -6.8, 4.2, 0.9, -6.5, 5.25, 7.0, 'concrete', TERRACOTTA, 'railing'));
  boxes.push(box('hc_rail_a_s', -16.2, 4.2, 6.7, -6.5, 5.25, 7.0, 'concrete', TERRACOTTA, 'railing'));
  boxes.push(box('hc_rail_a_n', -16.2, 4.2, -8.5, -6.5, 5.25, -8.2, 'concrete', TERRACOTTA, 'railing'));
  boxes.push(box('hc_rail_a_w', -21.5, 4.2, -8.5, -21.2, 5.25, 7.0, 'concrete', COBALT, 'railing'));
  // East Sun-Deck railings (open drop gap at Z: -7.5..-4.5 into Site B!)
  boxes.push(box('hc_rail_b_w1', 15.2, 4.2, -4.5, 15.5, 5.25, 3.0, 'concrete', COBALT, 'railing'));
  boxes.push(box('hc_rail_b_w2', 15.2, 4.2, -12.0, 15.5, 5.25, -7.5, 'concrete', COBALT, 'railing'));
  boxes.push(box('hc_rail_b_n', 15.2, 4.2, -12.0, 21.8, 5.25, -11.7, 'concrete', TERRACOTTA, 'railing'));

  // Mediterranean Villa Walls & Mid Fountain Cover (prevent spawn-to-spawn sightlines)
  boxes.push(box('hc_wall_s1', -12.5, 0, 12.8, -4.5, 3.6, 13.5, 'concrete', LIMESTONE, 'wall'));
  boxes.push(box('hc_wall_s2', 4.5, 0, 12.8, 12.5, 3.6, 13.5, 'concrete', LIMESTONE, 'wall'));
  boxes.push(box('hc_trim_s1', -12.6, 3.6, 12.7, -4.4, 3.95, 13.6, 'concrete', TERRACOTTA, 'trim'));
  boxes.push(box('hc_trim_s2', 4.4, 3.6, 12.7, 12.6, 3.95, 13.6, 'concrete', TERRACOTTA, 'trim'));

  // Central Turquoise Fountain Rim & Obelisk in Mid Plaza (X: -2.0..2.0, Z: 5.2..8.8)
  boxes.push(box('hc_fount_base', -2.0, 0, 5.2, 2.0, 0.95, 8.8, 'concrete', COBALT, 'railing'));
  boxes.push(box('hc_fount_obelisk', -0.55, 0.95, 6.45, 0.55, 3.6, 7.55, 'concrete', LIMESTONE, 'pillar'));

  // Mid-to-B Limestone Partition Wall (wide arches South Z: 0..4 & North Z: -16..-12.5)
  boxes.push(box('hc_wall_b_west', 4.8, 0, -12.2, 5.5, 3.8, -0.5, 'concrete', LIMESTONE, 'wall'));
  boxes.push(box('hc_wall_n_mid', -5.0, 0, -15.6, 2.5, 3.6, -14.9, 'concrete', LIMESTONE, 'wall'));

  // Site A Cover (1. OG, Y = 4.2..): Limestone Columns, Olive-Wood Crates & Cobalt Shutters
  boxes.push(box('hc_a_pil1', -13.5, 4.2, -2.5, -12.2, 7.4, -1.2, 'concrete', LIMESTONE_WARM, 'pillar'));
  boxes.push(box('hc_a_roof', -16.0, 7.4, -4.5, -10.0, 7.8, 1.5, 'concrete', TERRACOTTA, 'trim'));
  boxes.push(box('hc_a_crate1', -16.2, 4.2, 1.4, -14.4, 5.75, 3.1, 'wood', OLIVE_WOOD, 'crate', 0.62, true));
  boxes.push(box('hc_a_crate2', -10.8, 4.2, -5.8, -9.1, 5.7, -4.1, 'wood', OLIVE_WOOD, 'crate', 0.62));
  boxes.push(box('hc_a_shutter', -14.8, 4.2, -5.6, -12.2, 6.4, -5.35, 'wood', COBALT, 'drywall', 0.68));

  // Site B Cover (EG, Y = 0..): Sunken Harbor Vault Pillars & Radianite + Olive Crates
  boxes.push(box('hc_b_pil1', 9.2, 0, -10.8, 10.5, 3.8, -9.5, 'concrete', LIMESTONE_WARM, 'pillar'));
  boxes.push(box('hc_b_crate1', 7.4, 0, -6.8, 9.2, 1.6, -5.0, 'wood', OLIVE_WOOD, 'crate', 0.62, true));
  boxes.push(box('hc_b_crate2', 12.0, 0, -13.6, 13.8, 1.65, -11.8, 'wood', OLIVE_WOOD, 'crate', 0.62));
  boxes.push(box('hc_b_panel', 11.2, 0, -6.6, 13.8, 2.2, -6.35, 'metal', COBALT, 'metal_plate', 0.5));

  // Courtyard Spawn Cover
  boxes.push(box('hc_atk_crate_w', -9.2, 0, 17.5, -7.4, 1.55, 19.3, 'wood', OLIVE_WOOD, 'crate', 0.62));
  boxes.push(box('hc_atk_crate_e', 7.4, 0, 17.5, 9.2, 1.55, 19.3, 'wood', OLIVE_WOOD, 'crate', 0.62));
  boxes.push(box('hc_def_wall', -2.5, 0, -19.8, 2.5, 1.4, -19.1, 'concrete', TERRACOTTA, 'railing'));

  const bombsites: BombsiteZone[] = [
    {
      id: 'A',
      label: 'SITE A — Meerblick-Bastion (1. OG)',
      floor: 1,
      min: { x: -17.5, y: 4.1, z: -6.5 },
      max: { x: -8.5, y: 7.4, z: 4.2 },
      center: { x: -12.8, y: 4.2, z: -1.2 },
    },
    {
      id: 'B',
      label: 'SITE B — Säulenhof-Hafen (EG)',
      floor: 0,
      min: { x: 6.2, y: -0.1, z: -14.5 },
      max: { x: 14.8, y: 3.6, z: -4.5 },
      center: { x: 10.6, y: 0, z: -9.5 },
    },
  ];

  const callouts: CalloutZone[] = [
    { name: 'Site A — Meerblick-Bastion', floor: 1, min: { x: -22, y: 3.5, z: -9 }, max: { x: -6, y: 9, z: 7.5 } },
    { name: 'Ost-Sonnendeck (1. OG)', floor: 1, min: { x: 15, y: 3.5, z: -12.5 }, max: { x: 22.5, y: 9, z: 3.5 } },
    { name: 'Brunnen-Plaza (Mid)', floor: 0, min: { x: -6, y: 0, z: -5 }, max: { x: 5, y: 3.8, z: 12.8 } },
    { name: 'Site B — Säulenhof', floor: 0, min: { x: 5.2, y: 0, z: -15.5 }, max: { x: 15.2, y: 3.8, z: -3.5 } },
    { name: 'Hafen-Promenade (Attack)', floor: 0, min: { x: -24, y: 0, z: 13 }, max: { x: 24, y: 8, z: 24 } },
    { name: 'Villa-Nordhof (Defense)', floor: 0, min: { x: -24, y: 0, z: -24 }, max: { x: 24, y: 8, z: -15.5 } },
  ];

  const lights: MapLight[] = [
    { pos: { x: -12.8, y: 7.1, z: -1.2 }, color: '#ffe4b5', intensity: 22, distance: 22, kind: 'floodlight' },
    { pos: { x: 10.6, y: 5.5, z: -9.5 }, color: '#fff1d0', intensity: 22, distance: 22, kind: 'floodlight' },
    { pos: { x: 0, y: 5.5, z: 7.0 }, color: '#7dd3fc', intensity: 18, distance: 20, kind: 'fluorescent' },
  ];

  const props: MapProp[] = [
    // Lush Mediterranean Palms & Column Cypresses framing the fortress corners
    { kind: 'palm_tree', pos: { x: -22.2, y: 0, z: 19.5 }, scale: 1.18 },
    { kind: 'palm_tree', pos: { x: 22.0, y: 0, z: 18.8 }, scale: 1.24 },
    { kind: 'palm_tree', pos: { x: 21.8, y: 0, z: -19.5 }, scale: 1.12 },
    { kind: 'palm_tree', pos: { x: -22.0, y: 0, z: -20.5 }, scale: 1.08 },
    { kind: 'cypress_tree', pos: { x: -13.2, y: 0, z: 14.5 }, scale: 1.1 },
    { kind: 'cypress_tree', pos: { x: 13.2, y: 0, z: 14.5 }, scale: 1.15 },
    { kind: 'cypress_tree', pos: { x: -12.5, y: 0, z: -22.2 }, scale: 1.2 },
    { kind: 'cypress_tree', pos: { x: 12.5, y: 0, z: -22.2 }, scale: 1.18 },
    { kind: 'cypress_tree', pos: { x: 22.6, y: 0, z: -8.2 }, scale: 1.05 },
    // Shimmering Animated GLSL Turquoise Fountain Pool + Sculpted Tiered Basin Centerpiece!
    { kind: 'water_pool', pos: { x: 0, y: 0.96, z: 7.0 }, size: { x: 3.6, y: 0.08, z: 3.2 }, color: '#22d3ee', secondaryColor: '#0284c7' },
    { kind: 'fountain_basin', pos: { x: 0, y: 0.56, z: 7.0 }, scale: 0.68, color: '#e6d5bc', secondaryColor: '#22d3ee' },
    // Rotating Hologram Site Beacons
    { kind: 'holo_beacon', pos: { x: -12.8, y: 4.2, z: -1.2 }, color: '#f97316', label: 'A' },
    { kind: 'holo_beacon', pos: { x: 10.6, y: 0, z: -9.5 }, color: '#38bdf8', label: 'B' },
    // Monumental Entrance Archway & Striped Mediterranean Awnings + Bazaar Spice Stalls
    { kind: 'archway', pos: { x: 0, y: 0, z: 13.1 }, scale: 1.15, color: TERRACOTTA },
    { kind: 'awning', pos: { x: 5.6, y: 3.15, z: -8.0 }, rotY: Math.PI / 2, color: COBALT, secondaryColor: '#f8fafc' },
    { kind: 'awning', pos: { x: -8.5, y: 3.1, z: 12.6 }, rotY: Math.PI, color: TERRACOTTA, secondaryColor: '#fef3c7' },
    { kind: 'awning', pos: { x: 8.5, y: 3.1, z: 12.6 }, rotY: Math.PI, color: COBALT, secondaryColor: '#fef3c7' },
    { kind: 'market_stall', pos: { x: -11.5, y: 0, z: 22.4 }, rotY: Math.PI, color: TERRACOTTA, secondaryColor: '#fef3c7' },
    { kind: 'market_stall', pos: { x: 12.0, y: 0, z: 22.4 }, rotY: Math.PI, color: COBALT, secondaryColor: '#f8fafc' },
    // v7 Valorant Mediterranean Street Life: Bistro Café Tables, Vespa Scooter, Ceramic Amphorae & Vines!
    { kind: 'cafe_table', pos: { x: -10.5, y: 0, z: 16.5 }, color: TERRACOTTA, secondaryColor: '#fef3c7' },
    { kind: 'cafe_table', pos: { x: 10.5, y: 0, z: 16.5 }, color: COBALT, secondaryColor: '#f8fafc' },
    { kind: 'cafe_table', pos: { x: 19.6, y: 4.2, z: -10.4 }, color: TERRACOTTA, secondaryColor: '#fef3c7', scale: 0.9 },
    { kind: 'cafe_table', pos: { x: -15.5, y: 0, z: -21.8 }, color: COBALT, secondaryColor: '#fef3c7' },
    { kind: 'parked_vehicle', pos: { x: 21.8, y: 0, z: 15.2 }, rotY: -2.1, color: '#1d4ed8' },
    { kind: 'ceramic_amphorae', pos: { x: -5.4, y: 0, z: 14.3 }, color: '#0f766e' },
    { kind: 'ceramic_amphorae', pos: { x: 5.4, y: 0, z: 14.3 }, color: '#1d4ed8' },
    { kind: 'ceramic_amphorae', pos: { x: 14.2, y: 0, z: -14.2 }, color: '#0f766e' },
    { kind: 'ceramic_amphorae', pos: { x: -14.2, y: 4.2, z: 5.6 }, color: '#1d4ed8' },
    { kind: 'cargo_pallet', pos: { x: -21.8, y: 0, z: 15.2 }, rotY: 0.3, color: '#92400e', secondaryColor: '#1d4ed8' },
    { kind: 'cargo_pallet', pos: { x: 22.0, y: 0, z: -15.6 }, rotY: -0.4, color: '#78350f', secondaryColor: '#c2522d' },
    // Ornate Double-Arm Mediterranean Street Lamps & Protective Courtyard Bollards
    { kind: 'street_lamp', pos: { x: -4.2, y: 0, z: 14.2 } },
    { kind: 'street_lamp', pos: { x: 4.2, y: 0, z: 14.2 } },
    { kind: 'street_lamp', pos: { x: -5.5, y: 0, z: -17.2 } },
    { kind: 'street_lamp', pos: { x: 5.5, y: 0, z: -17.2 } },
    { kind: 'street_lamp', pos: { x: 14.6, y: 0, z: -2.5 }, rotY: Math.PI / 2 },
    { kind: 'bollard_row', pos: { x: -2.6, y: 0, z: 15.0 }, rotY: 0 },
    { kind: 'bollard_row', pos: { x: 2.6, y: 0, z: 15.0 }, rotY: 0 },
    // Cascading Bougainvillea & Ivy Vines draping off stone eaves & archway!
    { kind: 'hanging_vines', pos: { x: 0, y: 4.8, z: 13.5 }, size: { x: 4.2, y: 1.5, z: 0.4 }, color: '#ec4899' },
    { kind: 'hanging_vines', pos: { x: -6.4, y: 4.2, z: 2.5 }, rotY: Math.PI / 2, size: { x: 3.4, y: 2.2, z: 0.4 }, color: '#f43f5e' },
    { kind: 'hanging_vines', pos: { x: 15.1, y: 4.2, z: -4.8 }, rotY: -Math.PI / 2, size: { x: 3.6, y: 2.3, z: 0.4 }, color: '#ec4899' },
    { kind: 'hanging_vines', pos: { x: -12.0, y: 4.2, z: -8.6 }, rotY: Math.PI, size: { x: 3.2, y: 2.0, z: 0.4 }, color: '#f97316' },
    // Overhead Warm Festival String Lights, Utility Cables & Pennant Banners!
    { kind: 'string_lights', pos: { x: -6.5, y: 5.2, z: 6.5 }, endPos: { x: 5.1, y: 4.3, z: -1.5 }, color: '#fde047', secondaryColor: '#fb923c' },
    { kind: 'string_lights', pos: { x: -6.5, y: 5.2, z: -1.5 }, endPos: { x: 5.1, y: 4.3, z: -9.5 }, color: '#fde047', secondaryColor: '#ffedd5' },
    { kind: 'power_cables', pos: { x: -16.5, y: 6.2, z: 14.0 }, endPos: { x: 16.5, y: 6.2, z: 14.0 } },
    { kind: 'power_cables', pos: { x: -15.5, y: 6.0, z: -15.5 }, endPos: { x: 15.5, y: 6.0, z: -15.5 } },
    { kind: 'banner_flag', pos: { x: -12.0, y: 4.5, z: 13.2 }, endPos: { x: 12.0, y: 4.5, z: 13.2 }, color: COBALT, secondaryColor: TERRACOTTA },
    { kind: 'banner_flag', pos: { x: -6.8, y: 6.8, z: 1.0 }, color: TERRACOTTA, secondaryColor: '#fef3c7' },
    { kind: 'banner_flag', pos: { x: 15.1, y: 6.4, z: -1.2 }, rotY: Math.PI / 2, color: COBALT, secondaryColor: '#fef3c7' },
    // Crisp Valorant Painted Wall Wayfinding Signage + Amalfi Fresco Wall Mural
    { kind: 'wall_sign', pos: { x: -8.5, y: 1.08, z: 13.6 }, size: { x: 2.5, y: 0.76, z: 0.1 }, label: '◄ A BASTION', color: '#f97316' },
    { kind: 'wall_sign', pos: { x: 8.5, y: 1.08, z: 13.6 }, size: { x: 2.5, y: 0.76, z: 0.1 }, label: 'B HAFEN ►', color: '#38bdf8' },
    { kind: 'wall_sign', pos: { x: -1.2, y: 1.08, z: -15.7 }, size: { x: 2.6, y: 0.76, z: 0.1 }, rotY: Math.PI, label: '◄ B | A ►', color: '#fbbf24' },
    { kind: 'wall_mural', pos: { x: 23.85, y: 1.35, z: -5.5 }, rotY: -Math.PI / 2, size: { x: 3.4, y: 1.45, z: 0.1 }, label: 'SECTOR 01 // HARBOR', color: TERRACOTTA, secondaryColor: COBALT },
    { kind: 'barrel_stack', pos: { x: 22.2, y: 0, z: 14.5 }, color: TERRACOTTA, secondaryColor: COBALT },
    // v9 Grounded Military Fortifications (Concrete Jersey Barriers, HESCO Bastions & Rubble)
    { kind: 'jersey_barrier', pos: { x: -5.6, y: 0, z: 16.2 }, rotY: 0.18 },
    { kind: 'jersey_barrier', pos: { x: 5.6, y: 0, z: 16.2 }, rotY: -0.18 },
    { kind: 'hesco_barrier', pos: { x: -13.5, y: 0, z: -21.8 }, rotY: 0.05 },
    { kind: 'debris_pile', pos: { x: 13.8, y: 0, z: -18.5 }, rotY: 0.8 },
  ];

  const attackSpawns = [
    { pos: { x: -4.0, y: 0, z: 21.5 }, yaw: 0 },
    { pos: { x: 0.0, y: 0, z: 21.8 }, yaw: 0 },
    { pos: { x: 4.0, y: 0, z: 21.5 }, yaw: 0 },
  ];
  const defenseSpawns = [
    { pos: { x: -5.5, y: 0, z: -21.5 }, yaw: Math.PI },
    { pos: { x: 0.0, y: 0, z: -21.8 }, yaw: Math.PI },
    { pos: { x: 5.5, y: 0, z: -21.5 }, yaw: Math.PI },
  ];

  const waypoints = buildWaypoints(
    [
      { id: 'atk_c', pos: { x: 0, y: 0, z: 20.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_w', pos: { x: -15.0, y: 0, z: 20.0 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_e', pos: { x: 15.0, y: 0, z: 20.0 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'gate_c', pos: { x: 0, y: 0, z: 11.4 }, floor: 0, tags: ['mid'] },
      { id: 'gate_w', pos: { x: -15.5, y: 0, z: 13.5 }, floor: 0 },
      { id: 'gate_e', pos: { x: 14.5, y: 0, z: 13.5 }, floor: 0 },
      // Mid around Fountain (-2..2, 5.2..8.8)
      { id: 'mid_w', pos: { x: -4.4, y: 0, z: 6.8 }, floor: 0, tags: ['mid'] },
      { id: 'mid_e', pos: { x: 4.4, y: 0, z: 6.8 }, floor: 0, tags: ['mid'] },
      { id: 'mid_n', pos: { x: 2.6, y: 0, z: -1.3 }, floor: 0, tags: ['mid'] },
      // SW Stair -> Site A
      { id: 'st_sw_bot', pos: { x: -18.5, y: 0, z: 16.4 }, floor: 0, tags: ['stairs'] },
      { id: 'st_sw_mid', pos: { x: -18.5, y: 2.1, z: 11.2 }, floor: 0, tags: ['stairs'] },
      { id: 'st_sw_top', pos: { x: -18.5, y: 4.2, z: 5.6 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Mid X-Stair -> Site A
      { id: 'st_ma_mid', pos: { x: -2.5, y: 2.1, z: -1.3 }, floor: 0, tags: ['stairs', 'mid'] },
      { id: 'st_ma_top', pos: { x: -7.8, y: 4.2, z: -1.3 }, floor: 1, tags: ['stairs', 'site_a'] },
      // NW Stair -> Site A
      { id: 'st_nw_bot', pos: { x: -18.5, y: 0, z: -18.2 }, floor: 0, tags: ['stairs'] },
      { id: 'st_nw_mid', pos: { x: -18.5, y: 2.1, z: -12.7 }, floor: 0, tags: ['stairs'] },
      { id: 'st_nw_top', pos: { x: -18.5, y: 4.2, z: -7.2 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Site A nodes (clear of pil1 -13.5..-12.2,-2.5..-1.2 & crates)
      { id: 'site_a_s', pos: { x: -11.2, y: 4.2, z: 3.2 }, floor: 1, tags: ['site_a'] },
      { id: 'site_a_c', pos: { x: -10.5, y: 4.2, z: -1.3 }, floor: 1, tags: ['site_a'] },
      { id: 'site_a_n', pos: { x: -15.5, y: 4.2, z: -2.0 }, floor: 1, tags: ['site_a', 'cover'] },
      // East Lane & SE Stair -> B Deck
      { id: 'east_s', pos: { x: 13.5, y: 0, z: 3.0 }, floor: 0, tags: ['flank'] },
      { id: 'st_se_bot', pos: { x: 18.3, y: 0, z: 12.6 }, floor: 0, tags: ['stairs'] },
      { id: 'st_se_mid', pos: { x: 18.3, y: 2.1, z: 7.2 }, floor: 0, tags: ['stairs'] },
      { id: 'st_se_top', pos: { x: 18.3, y: 4.2, z: 1.6 }, floor: 1, tags: ['stairs'] },
      { id: 'b_deck_n', pos: { x: 18.3, y: 4.2, z: -6.0 }, floor: 1, tags: ['cover'] },
      // Site B nodes (clear of b_pil1 9.2..10.5,-10.8..-9.5, b_crate1 7.4..9.2,-6.8..-5.0, b_panel 11.2..13.8,-6.6)
      { id: 'b_entry_s', pos: { x: 6.4, y: 0, z: 1.8 }, floor: 0 },
      { id: 'site_b_sw', pos: { x: 6.4, y: 0, z: -9.5 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_c', pos: { x: 11.4, y: 0, z: -9.5 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_n', pos: { x: 9.0, y: 0, z: -14.2 }, floor: 0, tags: ['site_b'] },
      // Defense North Spawn (around hc_def_wall -2.5..2.5,-19.8..-19.1)
      { id: 'def_w', pos: { x: -8.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_c', pos: { x: 0, y: 0, z: -21.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_e', pos: { x: 8.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_mid_conn', pos: { x: 3.6, y: 0, z: -13.5 }, floor: 0 },
    ],
    [
      ['atk_c', 'atk_w'],
      ['atk_c', 'atk_e'],
      ['atk_c', 'gate_c'],
      ['atk_w', 'gate_w'],
      ['atk_w', 'st_sw_bot'],
      ['atk_e', 'gate_e'],
      ['atk_e', 'st_se_bot'],
      ['gate_w', 'st_sw_bot'],
      ['gate_w', 'mid_w'],
      ['gate_c', 'mid_w'],
      ['gate_c', 'mid_e'],
      ['gate_e', 'mid_e'],
      ['gate_e', 'east_s'],
      ['mid_w', 'mid_n'],
      ['mid_e', 'mid_n'],
      ['mid_e', 'b_entry_s'],
      ['east_s', 'b_entry_s'],
      // Site A stairs
      ['st_sw_bot', 'st_sw_mid'],
      ['st_sw_mid', 'st_sw_top'],
      ['st_sw_top', 'site_a_s'],
      ['st_sw_top', 'site_a_n'],
      ['mid_n', 'st_ma_mid'],
      ['st_ma_mid', 'st_ma_top'],
      ['st_ma_top', 'site_a_c'],
      ['site_a_c', 'site_a_s'],
      ['site_a_n', 'st_nw_top'],
      ['st_nw_top', 'st_nw_mid'],
      ['st_nw_mid', 'st_nw_bot'],
      ['st_nw_bot', 'def_w'],
      // East & Site B
      ['st_se_bot', 'st_se_mid'],
      ['st_se_mid', 'st_se_top'],
      ['st_se_top', 'b_deck_n'],
      ['b_entry_s', 'site_b_sw'],
      ['site_b_sw', 'site_b_n'],
      ['site_b_n', 'site_b_c'],
      ['site_b_n', 'def_e'],
      ['site_b_n', 'def_mid_conn'],
      ['mid_n', 'def_mid_conn'],
      ['def_mid_conn', 'def_e'],
      ['def_w', 'def_c'],
      ['def_c', 'def_e'],
    ]
  );

  return {
    id: 'haven_coast',
    name: 'HAVEN COAST',
    subtitle: 'Mediterrane Küstenfestung · Kalkstein-Arkaden · Brunnen-Mid & Meerblick-Bastion',
    biomeLabel: 'MITTELMEER-KÜSTE',
    theme,
    props,
    bounds: { minX: -24, maxX: 24, minZ: -24, maxZ: 24 },
    boxes,
    stairs,
    bombsites,
    callouts,
    lights,
    attackSpawns,
    defenseSpawns,
    waypoints,
  };
}

// =============================================================================
// MAP 2: NEO SHIBUYA — Cyber-Tokyo Rooftop District (Valorant Split × Fortnite Mega City)
// =============================================================================
export function createNeoShibuyaMap(): MapDefinition {
  const boxes: MapBox[] = [];
  const stairs: StairSegment[] = [];

  const TITANIUM = '#525b66';
  const SLATE_FLOOR = '#2a3038';
  const PLAZA_LIGHT = '#373e47';
  const TORII_RED = '#8c2d38';
  const CYBER_CYAN = '#4b6c7a';
  const NEON_PINK = '#9c4e5b';
  const BAMBOO_WOOD = '#6b533b';

  const theme: MapTheme = {
    skyZenith: '#141a24',
    skyHorizon: '#3c3944',
    skyGround: '#1b222b',
    sunColor: '#e8c4b0',
    sunDir: { x: -0.58, y: 0.42, z: -0.62 },
    sunIntensity: 2.35,
    hemiSky: '#637085',
    hemiGround: '#1d2229',
    hemiIntensity: 1.0,
    bounceColor: '#5c7385',
    bounceIntensity: 0.44,
    fogColor: '#252c36',
    fogDensity: 0.0056,
    cloudColor: '#6d6b75',
    cloudCoverage: 0.62,
    vista: 'cyber_city',
    accentPrimary: '#b86b4b',
    accentSecondary: CYBER_CYAN,
    archStyle: 'cyber_tokyo',
    plinthColor: '#1a1e24',
    trimColor: '#37404a',
    soffitColor: '#14171c',
    shadowColor: '#151b24',
    wallSurface: 'cyber_panel',
    floorSurface: 'wet_asphalt',
  };

  boxes.push(box('ns_floor', -24, -0.5, -24, 24, 0, 24, 'concrete', SLATE_FLOOR, 'floor'));
  boxes.push(box('ns_plaza_center', -10, -0.48, -16, 10, 0.01, 14, 'concrete', PLAZA_LIGHT, 'floor'));
  addScenicPerimeter(boxes, 'ns', 24, TITANIUM, TORII_RED);

  // Site A West Shinkansen Penthouse Deck (1. OG, Y = 3.6..4.0)
  boxes.push(box('ns_f1_a', -21.5, 3.6, -10.5, -7.5, 4.0, 4.0, 'concrete', TITANIUM, 'floor'));
  // Elevated Mid Skybridge Overpass linking Site A (-7.5) across Mid to East Heaven (+8.5)! (3.6m headroom below!)
  boxes.push(box('ns_skybridge', -7.5, 3.6, -4.2, 8.5, 4.0, -0.4, 'metal', '#cbd5e1', 'floor'));
  // East Heaven Overlook Deck above Site B (1. OG, Y = 3.6..4.0)
  boxes.push(box('ns_f1_b_heaven', 8.5, 3.6, -5.5, 21.0, 4.0, 4.0, 'concrete', TITANIUM, 'floor'));

  // 4 Staircases
  // 1. Attack West Stair -> Site A (Z: 12.0 -> 4.0, Y: 0 -> 4.0)
  stairs.push({
    id: 'ns_stair_aw',
    axis: 'z',
    ascendDir: -1,
    minX: -19.8,
    maxX: -16.0,
    minZ: 4.0,
    maxZ: 12.0,
    yStart: 0,
    yEnd: 4.0,
    steps: 20,
    material: 'steel_stairs',
    color: TORII_RED,
  });
  // 2. Defense NW Stair -> Site A (Z: -18.5 -> -10.5, Y: 0 -> 4.0)
  stairs.push({
    id: 'ns_stair_an',
    axis: 'z',
    ascendDir: 1,
    minX: -19.8,
    maxX: -16.0,
    minZ: -18.5,
    maxZ: -10.5,
    yStart: 0,
    yEnd: 4.0,
    steps: 20,
    material: 'steel_stairs',
    color: CYBER_CYAN,
  });
  // 3. Attack East Stair -> East Heaven / Skybridge (Z: 12.0 -> 4.0, Y: 0 -> 4.0)
  stairs.push({
    id: 'ns_stair_be',
    axis: 'z',
    ascendDir: -1,
    minX: 15.8,
    maxX: 19.6,
    minZ: 4.0,
    maxZ: 12.0,
    yStart: 0,
    yEnd: 4.0,
    steps: 20,
    material: 'steel_stairs',
    color: TORII_RED,
  });
  // 4. Mid Plaza X-Axis Stair -> East Heaven (X: 0.5 -> 8.5, Z: 0.2..3.6, Y: 0 -> 4.0)
  stairs.push({
    id: 'ns_stair_mid',
    axis: 'x',
    ascendDir: 1,
    minX: 0.5,
    maxX: 8.5,
    minZ: 0.2,
    maxZ: 3.6,
    yStart: 0,
    yEnd: 4.0,
    steps: 20,
    material: 'steel_stairs',
    color: NEON_PINK,
  });

  // Skybridge Glass/Cyan Guardrails & Deck Railings
  boxes.push(box('ns_sb_rail_n', -7.5, 4.0, -4.2, 8.5, 5.05, -3.9, 'metal', CYBER_CYAN, 'railing'));
  boxes.push(box('ns_sb_rail_s', -7.5, 4.0, -0.7, 8.5, 5.05, -0.4, 'metal', NEON_PINK, 'railing'));
  // Site A railings (open to Skybridge Z:-4.2..-0.4 and stairs)
  boxes.push(box('ns_ra_e1', -7.8, 4.0, -10.5, -7.5, 5.05, -4.4, 'concrete', TORII_RED, 'railing'));
  boxes.push(box('ns_ra_e2', -7.8, 4.0, -0.2, -7.5, 5.05, 4.0, 'concrete', TORII_RED, 'railing'));
  boxes.push(box('ns_ra_s', -15.6, 4.0, 3.7, -7.5, 5.05, 4.0, 'concrete', TITANIUM, 'railing'));
  // East Heaven overlook railing overlooking Site B below (gap at X: 11.5..14.5 to drop into Site B!)
  boxes.push(box('ns_rb_n1', 8.5, 4.0, -5.5, 11.5, 5.05, -5.2, 'metal', CYBER_CYAN, 'railing'));
  boxes.push(box('ns_rb_n2', 14.5, 4.0, -5.5, 21.0, 5.05, -5.2, 'metal', CYBER_CYAN, 'railing'));

  // Ground Structural Walls & Cyber Kiosks
  boxes.push(box('ns_wall_atk_w', -13.0, 0, 13.5, -4.2, 3.5, 14.2, 'concrete', TITANIUM, 'wall'));
  boxes.push(box('ns_wall_atk_e', 4.2, 0, 13.5, 13.0, 3.5, 14.2, 'concrete', TITANIUM, 'wall'));
  boxes.push(box('ns_kiosk_mid', -4.8, 0, 5.0, -1.8, 2.8, 8.0, 'concrete', TORII_RED, 'wall'));
  boxes.push(box('ns_wall_b_div', 5.2, 0, -13.5, 5.9, 3.5, -6.0, 'concrete', TITANIUM, 'wall'));
  boxes.push(box('ns_wall_def_c', -4.5, 0, -16.8, 3.5, 3.4, -16.1, 'concrete', TITANIUM, 'wall'));

  // Site A Cover (1. OG)
  boxes.push(box('ns_a_server', -14.2, 4.0, -4.2, -12.4, 6.2, -2.0, 'metal', '#293548', 'pillar'));
  boxes.push(box('ns_a_crate1', -17.0, 4.0, -6.8, -15.2, 5.55, -5.0, 'wood', BAMBOO_WOOD, 'crate', 0.62, true));
  boxes.push(box('ns_a_screen', -11.5, 4.0, 0.2, -9.2, 5.8, 0.45, 'drywall', NEON_PINK, 'drywall', 0.72));

  // Site B Cover (EG — Hologram Sakura Garden X: 6.5..20.5, Z: -16.5..-6.0)
  boxes.push(box('ns_b_holo_ped', 12.2, 0, -11.8, 14.2, 1.4, -9.8, 'metal', CYBER_CYAN, 'railing'));
  boxes.push(box('ns_b_crate1', 8.0, 0, -9.5, 9.8, 1.6, -7.7, 'wood', BAMBOO_WOOD, 'crate', 0.62, true));
  boxes.push(box('ns_b_crate2', 16.4, 0, -14.2, 18.2, 1.65, -12.4, 'wood', BAMBOO_WOOD, 'crate', 0.62));
  boxes.push(box('ns_b_sign_cov', 10.5, 0, -15.2, 13.5, 2.2, -14.95, 'metal', TORII_RED, 'metal_plate', 0.5));

  const bombsites: BombsiteZone[] = [
    {
      id: 'A',
      label: 'SITE A — Shinkansen-Deck (1. OG)',
      floor: 1,
      min: { x: -18.5, y: 3.9, z: -8.5 },
      max: { x: -8.5, y: 7.2, z: 2.5 },
      center: { x: -13.2, y: 4.0, z: -3.0 },
    },
    {
      id: 'B',
      label: 'SITE B — Holo-Sakura-Garten (EG)',
      floor: 0,
      min: { x: 7.0, y: -0.1, z: -15.8 },
      max: { x: 19.5, y: 3.5, z: -6.5 },
      center: { x: 13.2, y: 0, z: -10.8 },
    },
  ];

  const callouts: CalloutZone[] = [
    { name: 'Site A — Shinkansen-Deck', floor: 1, min: { x: -22, y: 3.4, z: -11 }, max: { x: -7.5, y: 9, z: 4.5 } },
    { name: 'Mid-Skybridge (1. OG)', floor: 1, min: { x: -7.5, y: 3.4, z: -4.8 }, max: { x: 8.5, y: 9, z: 0 } },
    { name: 'B-Heaven Overlook (1. OG)', floor: 1, min: { x: 8.5, y: 3.4, z: -6 }, max: { x: 21.5, y: 9, z: 4.5 } },
    { name: 'Site B — Holo-Garten', floor: 0, min: { x: 6, y: 0, z: -16.5 }, max: { x: 21, y: 3.4, z: -5.5 } },
    { name: 'Ramen-Unterführung (Mid)', floor: 0, min: { x: -10, y: 0, z: -10 }, max: { x: 6, y: 3.4, z: 13 } },
    { name: 'Shibuya Süd-Plaza (Attack)', floor: 0, min: { x: -24, y: 0, z: 13.5 }, max: { x: 24, y: 8, z: 24 } },
    { name: 'Metro Nord-Ausgang (Defense)', floor: 0, min: { x: -24, y: 0, z: -24 }, max: { x: 24, y: 8, z: -16 } },
  ];

  const lights: MapLight[] = [
    { pos: { x: -13.2, y: 6.8, z: -3.0 }, color: '#38bdf8', intensity: 24, distance: 22, kind: 'fluorescent' },
    { pos: { x: 13.2, y: 5.8, z: -10.8 }, color: '#f472b6', intensity: 26, distance: 24, kind: 'floodlight' },
    { pos: { x: 0, y: 3.2, z: -2.3 }, color: '#22d3ee', intensity: 20, distance: 18, kind: 'fluorescent' },
  ];

  const props: MapProp[] = [
    // Layered Multi-Tone Sakura Blossom Trees with glowing hanging paper lanterns!
    { kind: 'sakura_tree', pos: { x: 19.5, y: 0, z: -8.5 }, scale: 1.24 },
    { kind: 'sakura_tree', pos: { x: -8.8, y: 0, z: 18.5 }, scale: 1.18 },
    { kind: 'sakura_tree', pos: { x: 9.2, y: 0, z: 18.5 }, scale: 1.14 },
    { kind: 'sakura_tree', pos: { x: 20.5, y: 0, z: -19.2 }, scale: 1.15 },
    { kind: 'sakura_tree', pos: { x: -20.8, y: 0, z: 19.6 }, scale: 1.08 },
    // Monumental Cyber-Tokyo Neon Billboards & Vertical Kanji Signs!
    { kind: 'neon_billboard', pos: { x: -22.5, y: 6.2, z: -2.5 }, rotY: Math.PI / 2, color: '#06b6d4', secondaryColor: '#ec4899', label: 'NEO // SHIBUYA' },
    { kind: 'neon_billboard', pos: { x: 13.2, y: 5.8, z: -22.5 }, rotY: 0, color: '#ec4899', secondaryColor: '#38bdf8', label: '電脳都市 04' },
    { kind: 'neon_billboard', pos: { x: -12.0, y: 5.8, z: -22.5 }, rotY: 0, color: '#22d3ee', secondaryColor: '#f43f5e', label: 'CYBER // RAMEN' },
    { kind: 'neon_vertical', pos: { x: -7.5, y: 6.6, z: 3.8 }, color: '#ec4899', label: '渋谷電脳' },
    { kind: 'neon_vertical', pos: { x: 8.5, y: 6.6, z: 3.8 }, color: '#06b6d4', label: '電光作戦' },
    { kind: 'neon_vertical', pos: { x: 22.4, y: 5.6, z: -9.5 }, rotY: -Math.PI / 2, color: '#f43f5e', label: '桜庭園' },
    { kind: 'neon_vertical', pos: { x: -22.4, y: 5.8, z: 9.0 }, rotY: Math.PI / 2, color: '#22d3ee', label: '新幹線駅' },
    // v7 Valorant Split Tokyo Street Life: Ramen Stalls with Noren Curtains, Metro Shelter, Cyber Kei-Van & Server Racks!
    { kind: 'ramen_stall', pos: { x: -12.2, y: 0, z: 22.4 }, rotY: Math.PI, color: '#be123c', secondaryColor: '#22d3ee', label: '極上ラーメン' },
    { kind: 'ramen_stall', pos: { x: 12.2, y: 0, z: 22.4 }, rotY: Math.PI, color: '#1d4ed8', secondaryColor: '#f472b6', label: '渋谷うどん' },
    { kind: 'metro_shelter', pos: { x: 14.5, y: 0, z: -22.4 }, rotY: 0, color: '#22d3ee' },
    { kind: 'metro_shelter', pos: { x: -14.2, y: 0, z: -22.4 }, rotY: 0, color: '#ec4899' },
    { kind: 'parked_vehicle', pos: { x: 21.4, y: 0, z: 16.5 }, rotY: -2.4, color: '#334155' },
    { kind: 'server_rack', pos: { x: -19.8, y: 4.0, z: -7.2 }, rotY: Math.PI / 2 },
    { kind: 'server_rack', pos: { x: -19.8, y: 4.0, z: -5.8 }, rotY: Math.PI / 2 },
    { kind: 'server_rack', pos: { x: 20.4, y: 4.0, z: -3.2 }, rotY: -Math.PI / 2 },
    // Glowing Overhead Japanese Paper Lantern Garlands & Authentic Tokyo Power-Cable Bundles!
    { kind: 'lantern_string', pos: { x: -7.5, y: 6.4, z: -4.2 }, endPos: { x: 8.5, y: 6.4, z: -0.4 }, color: '#f43f5e', secondaryColor: '#fbbf24' },
    { kind: 'lantern_string', pos: { x: -4.5, y: 4.5, z: 13.5 }, endPos: { x: 4.5, y: 4.5, z: 13.5 }, color: '#ec4899', secondaryColor: '#22d3ee' },
    { kind: 'lantern_string', pos: { x: 6.0, y: 4.4, z: -13.0 }, endPos: { x: 20.0, y: 4.4, z: -6.5 }, color: '#f43f5e', secondaryColor: '#fde047' },
    { kind: 'power_cables', pos: { x: -16.0, y: 6.8, z: 12.5 }, endPos: { x: 16.0, y: 6.8, z: 12.5 } },
    { kind: 'power_cables', pos: { x: -14.0, y: 7.2, z: -14.5 }, endPos: { x: 16.0, y: 7.2, z: -14.5 } },
    { kind: 'power_cables', pos: { x: -8.0, y: 7.0, z: 4.0 }, endPos: { x: 8.5, y: 7.0, z: -10.0 } },
    // Cyber-Tokyo Street Storytelling: Neon Lamps, Vending Machines, AC Units, Bollards & Traffic Cones!
    { kind: 'street_lamp', pos: { x: -4.6, y: 0, z: 15.2 }, rotY: 0 },
    { kind: 'street_lamp', pos: { x: 4.6, y: 0, z: 15.2 }, rotY: Math.PI },
    { kind: 'street_lamp', pos: { x: -5.8, y: 0, z: -17.8 }, rotY: 0 },
    { kind: 'street_lamp', pos: { x: 6.2, y: 0, z: -17.8 }, rotY: Math.PI },
    { kind: 'bollard_row', pos: { x: -3.2, y: 0, z: 12.4 } },
    { kind: 'bollard_row', pos: { x: 3.2, y: 0, z: 12.4 } },
    { kind: 'traffic_cone_set', pos: { x: -21.2, y: 0, z: 13.5 }, rotY: 0.4 },
    { kind: 'traffic_cone_set', pos: { x: 21.2, y: 0, z: -15.5 }, rotY: -0.6 },
    { kind: 'vending_machine', pos: { x: -11.5, y: 0, z: 14.6 }, rotY: 0, color: '#1e293b', secondaryColor: '#06b6d4' },
    { kind: 'vending_machine', pos: { x: 11.2, y: 0, z: 14.6 }, rotY: 0, color: '#3b0764', secondaryColor: '#ec4899' },
    { kind: 'vending_machine', pos: { x: -3.2, y: 0, z: -17.3 }, rotY: Math.PI, color: '#1e293b', secondaryColor: '#22d3ee' },
    { kind: 'vending_machine', pos: { x: 19.6, y: 0, z: -11.5 }, rotY: -Math.PI / 2, color: '#0f172a', secondaryColor: '#f43f5e' },
    { kind: 'ac_unit', pos: { x: -4.8, y: 2.8, z: 6.5 }, rotY: Math.PI / 2 },
    { kind: 'ac_unit', pos: { x: 5.5, y: 3.5, z: -9.8 }, rotY: -Math.PI / 2 },
    { kind: 'ac_unit', pos: { x: -12.0, y: 0, z: -22.8 }, rotY: 0 },
    { kind: 'vent_duct', pos: { x: 0.5, y: 3.25, z: -2.3 }, size: { x: 14.5, y: 0.42, z: 0.68 } },
    // Iconic Torii Entrance Archway, Cyber Street-Art Mural & Wayfinding Signs
    { kind: 'archway', pos: { x: 0, y: 0, z: 13.8 }, scale: 1.15, color: TORII_RED },
    { kind: 'wall_sign', pos: { x: -8.6, y: 1.08, z: 14.3 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: '◄ A DECK', color: '#ec4899' },
    { kind: 'wall_sign', pos: { x: 8.6, y: 1.08, z: 14.3 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: 'B SAKURA ►', color: '#06b6d4' },
    { kind: 'wall_sign', pos: { x: -0.5, y: 1.08, z: -16.9 }, size: { x: 2.6, y: 0.76, z: 0.1 }, rotY: Math.PI, label: '◄ B | A ►', color: '#22d3ee' },
    { kind: 'wall_mural', pos: { x: 23.85, y: 1.35, z: -3.2 }, rotY: -Math.PI / 2, size: { x: 3.6, y: 1.5, z: 0.1 }, label: 'SHIBUYA SECTOR 04', color: '#ec4899', secondaryColor: '#06b6d4' },
    { kind: 'holo_beacon', pos: { x: -13.2, y: 4.0, z: -3.0 }, color: '#b45309', label: 'A' },
    { kind: 'holo_beacon', pos: { x: 13.2, y: 0, z: -10.8 }, color: '#64748b', label: 'B' },
    { kind: 'jersey_barrier', pos: { x: -5.8, y: 0, z: 16.5 }, rotY: 0.14 },
    { kind: 'jersey_barrier', pos: { x: 5.8, y: 0, z: 16.5 }, rotY: -0.14 },
    { kind: 'floodlight_tower', pos: { x: -19.8, y: 0, z: -19.2 }, rotY: 0.7 },
    { kind: 'debris_pile', pos: { x: 12.2, y: 0, z: -21.2 }, rotY: 0.5 },
  ];

  const attackSpawns = [
    { pos: { x: -4.0, y: 0, z: 21.5 }, yaw: 0 },
    { pos: { x: 0.0, y: 0, z: 21.8 }, yaw: 0 },
    { pos: { x: 4.0, y: 0, z: 21.5 }, yaw: 0 },
  ];
  const defenseSpawns = [
    { pos: { x: -5.5, y: 0, z: -21.5 }, yaw: Math.PI },
    { pos: { x: 0.0, y: 0, z: -21.8 }, yaw: Math.PI },
    { pos: { x: 5.5, y: 0, z: -21.5 }, yaw: Math.PI },
  ];

  const waypoints = buildWaypoints(
    [
      { id: 'atk_c', pos: { x: 0, y: 0, z: 20.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_w', pos: { x: -16.5, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_e', pos: { x: 16.5, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'south_c', pos: { x: 0, y: 0, z: 11.5 }, floor: 0, tags: ['mid'] },
      { id: 'mid_e', pos: { x: 1.5, y: 0, z: 6.5 }, floor: 0, tags: ['mid'] },
      { id: 'mid_under', pos: { x: -1.2, y: 0, z: -2.3 }, floor: 0, tags: ['mid'] },
      { id: 'mid_n', pos: { x: 1.5, y: 0, z: -14.6 }, floor: 0, tags: ['mid'] },
      // West Stair -> Site A
      { id: 'st_aw_bot', pos: { x: -17.9, y: 0, z: 13.2 }, floor: 0, tags: ['stairs'] },
      { id: 'st_aw_mid', pos: { x: -17.9, y: 2.0, z: 8.0 }, floor: 0, tags: ['stairs'] },
      { id: 'st_aw_top', pos: { x: -17.9, y: 4.0, z: 2.4 }, floor: 1, tags: ['stairs', 'site_a'] },
      // NW Stair -> Site A
      { id: 'st_an_bot', pos: { x: -17.9, y: 0, z: -19.8 }, floor: 0, tags: ['stairs'] },
      { id: 'st_an_mid', pos: { x: -17.9, y: 2.0, z: -14.5 }, floor: 0, tags: ['stairs'] },
      { id: 'st_an_top', pos: { x: -17.9, y: 4.0, z: -9.0 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Site A & Skybridge (clear of ns_a_server -14.2..-12.4,-4.2..-2.0 & screen)
      { id: 'site_a_w', pos: { x: -18.0, y: 4.0, z: -1.2 }, floor: 1, tags: ['site_a'] },
      { id: 'site_a_c', pos: { x: -9.8, y: 4.0, z: -1.4 }, floor: 1, tags: ['site_a'] },
      { id: 'sky_mid', pos: { x: 0.5, y: 4.0, z: -2.3 }, floor: 1, tags: ['mid'] },
      { id: 'heaven_b', pos: { x: 12.8, y: 4.0, z: -2.3 }, floor: 1, tags: ['cover'] },
      // Mid X-Stair & East Stair -> Heaven B
      { id: 'st_mid_bot', pos: { x: -0.8, y: 0, z: 1.9 }, floor: 0, tags: ['stairs'] },
      { id: 'st_mid_mid', pos: { x: 4.5, y: 2.0, z: 1.9 }, floor: 0, tags: ['stairs'] },
      { id: 'st_mid_top', pos: { x: 10.0, y: 4.0, z: 1.9 }, floor: 1, tags: ['stairs'] },
      { id: 'st_be_bot', pos: { x: 17.7, y: 0, z: 13.2 }, floor: 0, tags: ['stairs'] },
      { id: 'st_be_mid', pos: { x: 17.7, y: 2.0, z: 8.0 }, floor: 0, tags: ['stairs'] },
      { id: 'st_be_top', pos: { x: 17.7, y: 4.0, z: 2.4 }, floor: 1, tags: ['stairs'] },
      // Site B Ground
      { id: 'b_lane_s', pos: { x: 12.5, y: 0, z: 6.5 }, floor: 0 },
      { id: 'b_entry', pos: { x: 15.2, y: 0, z: -6.8 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_c', pos: { x: 15.2, y: 0, z: -12.8 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_nw', pos: { x: 8.2, y: 0, z: -13.9 }, floor: 0, tags: ['site_b'] },
      // Defense North
      { id: 'def_w', pos: { x: -9.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_c', pos: { x: 0, y: 0, z: -21.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_e', pos: { x: 8.2, y: 0, z: -20.0 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_gap_w', pos: { x: -6.5, y: 0, z: -15.0 }, floor: 0 },
    ],
    [
      ['atk_c', 'atk_w'],
      ['atk_c', 'atk_e'],
      ['atk_c', 'south_c'],
      ['atk_w', 'st_aw_bot'],
      ['atk_e', 'st_be_bot'],
      ['south_c', 'mid_e'],
      ['mid_e', 'st_mid_bot'],
      ['mid_e', 'b_lane_s'],
      ['st_mid_bot', 'mid_under'],
      ['mid_under', 'mid_n'],
      ['mid_n', 'def_gap_w'],
      ['def_gap_w', 'def_w'],
      // Site A & Skybridge
      ['st_aw_bot', 'st_aw_mid'],
      ['st_aw_mid', 'st_aw_top'],
      ['st_aw_top', 'site_a_w'],
      ['site_a_w', 'st_an_top'],
      ['site_a_w', 'site_a_c'],
      ['st_an_top', 'st_an_mid'],
      ['st_an_mid', 'st_an_bot'],
      ['st_an_bot', 'def_w'],
      ['site_a_c', 'sky_mid'],
      ['sky_mid', 'heaven_b'],
      ['st_mid_bot', 'st_mid_mid'],
      ['st_mid_mid', 'st_mid_top'],
      ['st_mid_top', 'heaven_b'],
      ['st_be_bot', 'st_be_mid'],
      ['st_be_mid', 'st_be_top'],
      ['st_be_top', 'heaven_b'],
      // Site B
      ['b_lane_s', 'b_entry'],
      ['b_entry', 'site_b_c'],
      ['site_b_c', 'site_b_nw'],
      ['site_b_nw', 'def_e'],
      ['mid_n', 'site_b_nw'],
      ['def_w', 'def_c'],
      ['def_c', 'def_e'],
    ]
  );

  return {
    id: 'neo_shibuya',
    name: 'NEO SHIBUYA',
    subtitle: 'Cyber-Tokyo Dachbezirk · Mid-Skybridge · Hologramm-Sakura-Garten',
    biomeLabel: 'CYBER-TOKYO DUSK',
    theme,
    props,
    bounds: { minX: -24, maxX: 24, minZ: -24, maxZ: 24 },
    boxes,
    stairs,
    bombsites,
    callouts,
    lights,
    attackSpawns,
    defenseSpawns,
    waypoints,
  };
}

// =============================================================================
// MAP 3: ALPINE SPIRE — Arctic Mountain Research Station (Valorant Icebox × Fortnite Polar Peak)
// =============================================================================
export function createAlpineSpireMap(): MapDefinition {
  const boxes: MapBox[] = [];
  const stairs: StairSegment[] = [];

  const SNOW_WHITE = '#b6c2cc';
  const ICE_SLATE = '#57626e';
  const ARCTIC_ORANGE = '#8e452b';
  const COBALT_TECH = '#334659';
  const TITANIUM_DARK = '#2e353d';
  const PINE_CRATE = '#6e573e';

  const theme: MapTheme = {
    skyZenith: '#465869',
    skyHorizon: '#98a9b8',
    skyGround: '#8293a1',
    sunColor: '#ede6d8',
    sunDir: { x: 0.48, y: 0.52, z: -0.58 },
    sunIntensity: 2.55,
    hemiSky: '#8fa4b5',
    hemiGround: '#323a42',
    hemiIntensity: 1.08,
    bounceColor: '#7e93a6',
    bounceIntensity: 0.42,
    fogColor: '#8d9eab',
    fogDensity: 0.0052,
    cloudColor: '#d0d8e0',
    cloudCoverage: 0.68,
    vista: 'alpine',
    accentPrimary: ARCTIC_ORANGE,
    accentSecondary: '#587894',
    archStyle: 'arctic_tech',
    plinthColor: '#222830',
    trimColor: '#454f59',
    soffitColor: '#1d2229',
    shadowColor: '#212c38',
    wallSurface: 'arctic_cladding',
    floorSurface: 'concrete_floor',
  };

  boxes.push(box('as_snow_floor', -24, -0.5, -24, 24, 0, 24, 'gravel', SNOW_WHITE, 'floor'));
  boxes.push(box('as_tech_pad', -19, -0.48, -15, 19, 0.01, 10, 'concrete', ICE_SLATE, 'floor'));
  addScenicPerimeter(boxes, 'as', 24, ICE_SLATE, ARCTIC_ORANGE);

  // Site A Upper Radar Hangar Deck (NW 1. OG, Y = 3.8..4.2)
  boxes.push(box('as_f1_a', -21.0, 3.8, -13.5, -6.0, 4.2, 2.0, 'steel_stairs', '#94a3b8', 'floor'));
  // Central Mid Reactor Observation Deck (Y = 2.0..2.4, X: -3.2..3.8, Z: -1.5..5.5)
  boxes.push(box('as_mid_deck', -3.2, 2.0, -1.5, 3.8, 2.4, 5.5, 'steel_stairs', ARCTIC_ORANGE, 'floor'));

  // 4 Staircases
  // 1. Attack West Steel Stair -> Site A (Z: 10.4 -> 2.0, Y: 0 -> 4.2)
  stairs.push({
    id: 'as_stair_a_atk',
    axis: 'z',
    ascendDir: -1,
    minX: -19.2,
    maxX: -15.4,
    minZ: 2.0,
    maxZ: 10.4,
    yStart: 0,
    yEnd: 4.2,
    steps: 20,
    material: 'steel_stairs',
    color: ARCTIC_ORANGE,
  });
  // 2. Defense North X-Axis Steel Stair -> Site A (X: 2.4 -> -6.0, Z: -12.2..-8.4, Y: 0 -> 4.2)
  stairs.push({
    id: 'as_stair_a_def',
    axis: 'x',
    ascendDir: -1,
    minX: -6.0,
    maxX: 2.4,
    minZ: -12.2,
    maxZ: -8.4,
    yStart: 0,
    yEnd: 4.2,
    steps: 20,
    material: 'steel_stairs',
    color: COBALT_TECH,
  });
  // 3. Mid Reactor South Stair -> Mid Deck (Z: 10.3 -> 5.5, Y: 0 -> 2.4)
  stairs.push({
    id: 'as_stair_mid_s',
    axis: 'z',
    ascendDir: -1,
    minX: -1.6,
    maxX: 2.2,
    minZ: 5.5,
    maxZ: 10.3,
    yStart: 0,
    yEnd: 2.4,
    steps: 12,
    material: 'steel_stairs',
    color: TITANIUM_DARK,
  });
  // 4. Mid Reactor North Stair -> Mid Deck (Z: -6.3 -> -1.5, Y: 0 -> 2.4)
  stairs.push({
    id: 'as_stair_mid_n',
    axis: 'z',
    ascendDir: 1,
    minX: -1.6,
    maxX: 2.2,
    minZ: -6.3,
    maxZ: -1.5,
    yStart: 0,
    yEnd: 2.4,
    steps: 12,
    material: 'steel_stairs',
    color: TITANIUM_DARK,
  });

  // Railings
  boxes.push(box('as_ra_e', -6.3, 4.2, -8.0, -6.0, 5.25, 2.0, 'metal', ARCTIC_ORANGE, 'railing'));
  boxes.push(box('as_ra_s', -15.0, 4.2, 1.7, -6.0, 5.25, 2.0, 'metal', ARCTIC_ORANGE, 'railing'));
  boxes.push(box('as_ra_n', -21.0, 4.2, -13.5, -6.0, 5.25, -13.2, 'metal', COBALT_TECH, 'railing'));
  boxes.push(box('as_rm_w', -3.2, 2.4, -1.5, -2.9, 3.45, 5.5, 'metal', ICE_SLATE, 'railing'));
  boxes.push(box('as_rm_e', 3.5, 2.4, -1.5, 3.8, 3.45, 5.5, 'metal', ICE_SLATE, 'railing'));

  // Arctic Research Modules & High-Contrast Shipping Containers
  boxes.push(box('as_wall_s_w', -13.5, 0, 13.0, -5.0, 3.5, 13.7, 'concrete', ARCTIC_ORANGE, 'wall'));
  boxes.push(box('as_wall_s_e', 5.0, 0, 13.0, 13.5, 3.5, 13.7, 'concrete', COBALT_TECH, 'wall'));
  // Site B Cryo Containers (East Ground X: 7.0..20.5, Z: -14.5..-1.5)
  boxes.push(box('as_cont_b1', 7.2, 0, -4.5, 9.8, 2.8, 2.5, 'metal', ARCTIC_ORANGE, 'container'));
  boxes.push(box('as_cont_b2', 16.5, 0, -14.2, 19.2, 2.8, -7.2, 'metal', COBALT_TECH, 'container'));
  boxes.push(box('as_b_crate1', 11.2, 0, -8.5, 13.0, 1.65, -6.7, 'wood', PINE_CRATE, 'crate', 0.62, true));
  boxes.push(box('as_b_crate2', 8.5, 0, -13.8, 10.3, 1.6, -12.0, 'wood', PINE_CRATE, 'crate', 0.62));
  boxes.push(box('as_b_shield', 12.8, 0, -3.5, 15.6, 2.1, -3.25, 'metal', ICE_SLATE, 'metal_plate', 0.5));

  // Site A Hangar Cover (1. OG)
  boxes.push(box('as_a_pil', -13.2, 4.2, -7.5, -11.8, 7.6, -6.1, 'metal', TITANIUM_DARK, 'pillar'));
  boxes.push(box('as_a_canopy', -17.5, 7.6, -10.5, -8.5, 8.0, -2.5, 'metal', ARCTIC_ORANGE, 'trim'));
  boxes.push(box('as_a_crate1', -16.8, 4.2, -4.2, -15.0, 5.75, -2.4, 'wood', PINE_CRATE, 'crate', 0.62, true));
  boxes.push(box('as_a_crate2', -10.4, 4.2, -10.8, -8.6, 5.7, -9.0, 'wood', PINE_CRATE, 'crate', 0.62));

  // Defense Spawn Snow Barrier
  boxes.push(box('as_def_barr', -3.0, 0, -18.5, 3.0, 1.4, -17.8, 'concrete', ICE_SLATE, 'railing'));

  const bombsites: BombsiteZone[] = [
    {
      id: 'A',
      label: 'SITE A — Radar-Hangar (1. OG)',
      floor: 1,
      min: { x: -18.5, y: 4.1, z: -11.5 },
      max: { x: -7.5, y: 7.5, z: 0.5 },
      center: { x: -13.0, y: 4.2, z: -5.5 },
    },
    {
      id: 'B',
      label: 'SITE B — Cryo-Containerdock (EG)',
      floor: 0,
      min: { x: 7.5, y: -0.1, z: -14.5 },
      max: { x: 16.2, y: 3.5, z: -4.2 },
      center: { x: 12.2, y: 0, z: -9.8 },
    },
  ];

  const callouts: CalloutZone[] = [
    { name: 'Site A — Radar-Hangar', floor: 1, min: { x: -21.5, y: 3.5, z: -14 }, max: { x: -6, y: 9, z: 2.5 } },
    { name: 'Reaktor-Brücke (Mid)', floor: 0, min: { x: -4.5, y: 0, z: -7 }, max: { x: 5, y: 5, z: 11 } },
    { name: 'Site B — Cryo-Dock', floor: 0, min: { x: 6.8, y: 0, z: -15 }, max: { x: 21, y: 4, z: 3 } },
    { name: 'Heli-Schneefeld (Attack)', floor: 0, min: { x: -24, y: 0, z: 13.5 }, max: { x: 24, y: 8, z: 24 } },
    { name: 'Nord-Gletscher (Defense)', floor: 0, min: { x: -24, y: 0, z: -24 }, max: { x: 24, y: 8, z: -15 } },
  ];

  const lights: MapLight[] = [
    { pos: { x: -13.0, y: 7.2, z: -5.5 }, color: '#ffedd5', intensity: 24, distance: 22, kind: 'floodlight' },
    { pos: { x: 12.2, y: 6.0, z: -9.8 }, color: '#bae6fd', intensity: 24, distance: 22, kind: 'fluorescent' },
  ];

  const props: MapProp[] = [
    // Snow-Dusted Alpine Spruces framing the Polar Station
    { kind: 'pine_tree', pos: { x: -21.8, y: 0, z: 19.5 }, scale: 1.24 },
    { kind: 'pine_tree', pos: { x: 21.8, y: 0, z: 19.2 }, scale: 1.28 },
    { kind: 'pine_tree', pos: { x: 21.5, y: 0, z: -20.5 }, scale: 1.2 },
    { kind: 'pine_tree', pos: { x: -21.5, y: 0, z: -20.5 }, scale: 1.15 },
    { kind: 'pine_tree', pos: { x: -21.8, y: 0, z: -15.2 }, scale: 0.95 },
    { kind: 'pine_tree', pos: { x: 21.8, y: 0, z: 8.5 }, scale: 1.05 },
    // Rotating Arctic Radar Array + Glowing Liquid-Nitrogen Cryo Tanks!
    { kind: 'radar_dish', pos: { x: -13.0, y: 8.0, z: -6.5 }, scale: 1.25, color: '#e2e8f0' },
    { kind: 'cryo_tank', pos: { x: 21.2, y: 0, z: -4.2 }, color: '#38bdf8' },
    { kind: 'cryo_tank', pos: { x: 21.2, y: 0, z: -12.5 }, color: '#22d3ee' },
    { kind: 'cryo_tank', pos: { x: -19.8, y: 4.2, z: -12.0 }, color: '#38bdf8', scale: 0.88 },
    { kind: 'cryo_tank', pos: { x: 21.2, y: 0, z: -8.3 }, color: '#0ea5e9', scale: 0.92 },
    // v7 Valorant Icebox Polar Storytelling: Tracked Snowcat, Solar Arrays, Server Racks, Snowbanks & Floodlight Masts!
    { kind: 'parked_vehicle', pos: { x: -11.5, y: 0, z: 21.6 }, rotY: 0.72, color: '#ea580c' },
    { kind: 'solar_array', pos: { x: 13.5, y: 0, z: 21.8 }, rotY: Math.PI },
    { kind: 'solar_array', pos: { x: -13.5, y: 0, z: -22.2 }, rotY: 0 },
    { kind: 'solar_array', pos: { x: 13.5, y: 0, z: -22.2 }, rotY: 0 },
    { kind: 'server_rack', pos: { x: -19.8, y: 4.2, z: -7.5 }, rotY: Math.PI / 2 },
    { kind: 'server_rack', pos: { x: -19.8, y: 4.2, z: -5.8 }, rotY: Math.PI / 2 },
    { kind: 'cargo_pallet', pos: { x: 19.6, y: 0, z: 14.5 }, rotY: -0.3, color: '#1d4ed8', secondaryColor: '#ea580c' },
    { kind: 'cargo_pallet', pos: { x: -11.8, y: 0, z: 14.8 }, rotY: 0.25, color: '#334155', secondaryColor: '#ea580c' },
    { kind: 'cargo_pallet', pos: { x: 19.8, y: 0, z: -16.8 }, rotY: 0.5, color: '#0369a1', secondaryColor: '#eab308' },
    { kind: 'snow_bank', pos: { x: -22.4, y: 0, z: 15.2 }, rotY: 0.4, scale: 1.2 },
    { kind: 'snow_bank', pos: { x: 22.4, y: 0, z: 12.2 }, rotY: -0.6, scale: 1.25 },
    { kind: 'snow_bank', pos: { x: -15.5, y: 0, z: -22.4 }, rotY: 0.2, scale: 1.3 },
    { kind: 'snow_bank', pos: { x: 8.5, y: 0, z: -22.4 }, rotY: -0.3, scale: 1.15 },
    { kind: 'street_lamp', pos: { x: -5.2, y: 0, z: 14.8 }, rotY: 0 },
    { kind: 'street_lamp', pos: { x: 5.2, y: 0, z: 14.8 }, rotY: Math.PI },
    { kind: 'street_lamp', pos: { x: -5.2, y: 0, z: -17.5 }, rotY: 0 },
    { kind: 'street_lamp', pos: { x: 15.2, y: 0, z: 4.5 }, rotY: -Math.PI / 2 },
    { kind: 'traffic_cone_set', pos: { x: -6.2, y: 0, z: 17.5 }, rotY: 0.2 },
    { kind: 'traffic_cone_set', pos: { x: 6.4, y: 0, z: 17.5 }, rotY: -0.3 },
    { kind: 'bollard_row', pos: { x: -2.8, y: 0, z: 12.8 } },
    { kind: 'bollard_row', pos: { x: 3.4, y: 0, z: 12.8 } },
    // Overhead Steel Cargo Crane, Power Cables & Polar Piping
    { kind: 'gantry_crane', pos: { x: 13.5, y: 6.4, z: -9.0 }, size: { x: 12.5, y: 1, z: 1 }, color: ARCTIC_ORANGE },
    { kind: 'power_cables', pos: { x: -14.5, y: 6.4, z: 13.5 }, endPos: { x: 14.5, y: 6.4, z: 13.5 } },
    { kind: 'power_cables', pos: { x: -12.0, y: 7.4, z: -12.0 }, endPos: { x: 14.0, y: 6.2, z: -12.0 } },
    { kind: 'pipe_cluster', pos: { x: -9.2, y: 3.1, z: 13.8 }, size: { x: 7.5, y: 1, z: 1 }, color: '#38bdf8' },
    { kind: 'pipe_cluster', pos: { x: 9.2, y: 3.1, z: 13.8 }, size: { x: 7.5, y: 1, z: 1 }, color: ARCTIC_ORANGE },
    { kind: 'vent_duct', pos: { x: -13.0, y: 7.35, z: -6.5 }, size: { x: 8.2, y: 0.55, z: 0.72 } },
    { kind: 'barrel_stack', pos: { x: -10.8, y: 0, z: 18.2 }, color: ARCTIC_ORANGE, secondaryColor: COBALT_TECH },
    { kind: 'barrel_stack', pos: { x: 11.2, y: 0, z: 18.2 }, color: COBALT_TECH, secondaryColor: ARCTIC_ORANGE },
    { kind: 'ac_unit', pos: { x: 8.5, y: 2.8, z: -1.0 }, rotY: Math.PI / 2 },
    // High-Contrast Arctic Sector Wayfinding Signs + Polar Emblem Mural
    { kind: 'wall_sign', pos: { x: -9.2, y: 1.08, z: 13.8 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: '◄ A RADAR', color: '#f97316' },
    { kind: 'wall_sign', pos: { x: 9.2, y: 1.08, z: 13.8 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: 'B CRYO ►', color: '#38bdf8' },
    { kind: 'wall_mural', pos: { x: 23.85, y: 1.35, z: 1.2 }, rotY: -Math.PI / 2, size: { x: 3.5, y: 1.45, z: 0.1 }, label: 'SVALBARD // OUTPOST 03', color: '#f97316', secondaryColor: '#38bdf8' },
    { kind: 'banner_flag', pos: { x: -5.0, y: 4.8, z: 13.3 }, endPos: { x: 5.0, y: 4.8, z: 13.3 }, color: ARCTIC_ORANGE, secondaryColor: '#38bdf8' },
    { kind: 'holo_beacon', pos: { x: -13.0, y: 4.2, z: -5.5 }, color: '#f97316', label: 'A' },
    { kind: 'holo_beacon', pos: { x: 12.2, y: 0, z: -9.8 }, color: '#38bdf8', label: 'B' },
  ];

  const attackSpawns = [
    { pos: { x: -4.0, y: 0, z: 21.5 }, yaw: 0 },
    { pos: { x: 0.0, y: 0, z: 21.8 }, yaw: 0 },
    { pos: { x: 4.0, y: 0, z: 21.5 }, yaw: 0 },
  ];
  const defenseSpawns = [
    { pos: { x: -5.5, y: 0, z: -21.5 }, yaw: Math.PI },
    { pos: { x: 0.0, y: 0, z: -21.8 }, yaw: Math.PI },
    { pos: { x: 5.5, y: 0, z: -21.5 }, yaw: Math.PI },
  ];

  const waypoints = buildWaypoints(
    [
      { id: 'atk_c', pos: { x: 0, y: 0, z: 20.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_w', pos: { x: -16.5, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_e', pos: { x: 16.5, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'mid_s', pos: { x: 0.3, y: 0, z: 11.5 }, floor: 0, tags: ['mid'] },
      { id: 'st_ms_mid', pos: { x: 0.3, y: 1.2, z: 7.9 }, floor: 0, tags: ['stairs', 'mid'] },
      { id: 'mid_top', pos: { x: 0.3, y: 2.4, z: 2.0 }, floor: 0, tags: ['mid'] },
      { id: 'st_mn_mid', pos: { x: 0.3, y: 1.2, z: -3.9 }, floor: 0, tags: ['stairs', 'mid'] },
      { id: 'mid_n', pos: { x: 3.6, y: 0, z: -7.5 }, floor: 0, tags: ['mid'] },
      // Site A Attack Stair
      { id: 'st_aa_bot', pos: { x: -17.3, y: 0, z: 11.8 }, floor: 0, tags: ['stairs'] },
      { id: 'st_aa_mid', pos: { x: -17.3, y: 2.1, z: 6.2 }, floor: 0, tags: ['stairs'] },
      { id: 'st_aa_top', pos: { x: -17.3, y: 4.2, z: 0.4 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Site A Defense X-Stair
      { id: 'st_ad_bot', pos: { x: 3.8, y: 0, z: -10.3 }, floor: 0, tags: ['stairs'] },
      { id: 'st_ad_mid', pos: { x: -1.8, y: 2.1, z: -10.3 }, floor: 0, tags: ['stairs'] },
      { id: 'st_ad_top', pos: { x: -7.2, y: 4.2, z: -11.8 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Site A Platform (clear of pil -13.2..-11.8,-7.5..-6.1 & crates)
      { id: 'site_a_s', pos: { x: -11.5, y: 4.2, z: -1.5 }, floor: 1, tags: ['site_a'] },
      { id: 'site_a_n', pos: { x: -18.2, y: 4.2, z: -12.0 }, floor: 1, tags: ['site_a'] },
      // East Lane -> Site B (around as_cont_b1 7.2..9.8,-4.5..2.5)
      { id: 'east_s', pos: { x: 14.5, y: 0, z: 9.5 }, floor: 0, tags: ['flank'] },
      { id: 'east_mid', pos: { x: 17.5, y: 0, z: -1.0 }, floor: 0, tags: ['flank'] },
      { id: 'site_b_e', pos: { x: 14.5, y: 0, z: -6.2 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_c', pos: { x: 13.8, y: 0, z: -14.6 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_w', pos: { x: 6.2, y: 0, z: -10.3 }, floor: 0, tags: ['site_b'] },
      // Defense Spawns
      { id: 'def_w', pos: { x: -6.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_c', pos: { x: 0, y: 0, z: -21.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_e', pos: { x: 6.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_conn', pos: { x: 5.8, y: 0, z: -16.2 }, floor: 0 },
      { id: 'west_low', pos: { x: -9.5, y: 0, z: 6.5 }, floor: 0 },
    ],
    [
      ['atk_c', 'atk_w'],
      ['atk_c', 'atk_e'],
      ['atk_c', 'mid_s'],
      ['atk_w', 'st_aa_bot'],
      ['atk_e', 'east_s'],
      ['mid_s', 'west_low'],
      ['west_low', 'st_aa_bot'],
      ['mid_s', 'st_ms_mid'],
      ['st_ms_mid', 'mid_top'],
      ['mid_top', 'st_mn_mid'],
      ['st_mn_mid', 'mid_n'],
      ['mid_n', 'st_ad_bot'],
      ['st_ad_bot', 'site_b_w'],
      // Site A
      ['st_aa_bot', 'st_aa_mid'],
      ['st_aa_mid', 'st_aa_top'],
      ['st_aa_top', 'site_a_s'],
      ['st_aa_top', 'site_a_n'],
      ['site_a_s', 'st_ad_top'],
      ['site_a_n', 'st_ad_top'],
      ['st_ad_top', 'st_ad_mid'],
      ['st_ad_mid', 'st_ad_bot'],
      // Site B
      ['east_s', 'east_mid'],
      ['east_mid', 'site_b_e'],
      ['site_b_e', 'site_b_c'],
      ['site_b_w', 'def_conn'],
      ['site_b_c', 'def_conn'],
      ['def_conn', 'def_e'],
      ['def_w', 'def_c'],
      ['def_c', 'def_e'],
    ]
  );

  return {
    id: 'alpine_spire',
    name: 'ALPINE SPIRE',
    subtitle: 'Arktische Gipfel-Forschungsstation · Radar-Hangar & Cryo-Containerdock',
    biomeLabel: 'ARKTIS-GIPFEL',
    theme,
    props,
    bounds: { minX: -24, maxX: 24, minZ: -24, maxZ: 24 },
    boxes,
    stairs,
    bombsites,
    callouts,
    lights,
    attackSpawns,
    defenseSpawns,
    waypoints,
  };
}

// =============================================================================
// MAP 4: SOLAR OASIS — Golden Desert Citadel & Emerald Pools (Valorant Bind/Lotus × Fortnite Oasis)
// =============================================================================
export function createSolarOasisMap(): MapDefinition {
  const boxes: MapBox[] = [];
  const stairs: StairSegment[] = [];

  const SANDSTONE = '#b59973';
  const SANDSTONE_RICH = '#9e825f';
  const DESERT_TILE = '#a88e6b';
  const ROYAL_GOLD = '#8c6b3f';
  const EMERALD_TEAL = '#3a5d5b';
  const LAPIS_BLUE = '#394b5e';
  const CEDAR_CRATE = '#6e5236';

  const theme: MapTheme = {
    skyZenith: '#56758f',
    skyHorizon: '#cfc0a5',
    skyGround: '#b5a282',
    sunColor: '#f5e1bc',
    sunDir: { x: -0.54, y: 0.62, z: 0.48 },
    sunIntensity: 2.8,
    hemiSky: '#a8b8c4',
    hemiGround: '#4a3d2d',
    hemiIntensity: 1.06,
    bounceColor: '#c2a374',
    bounceIntensity: 0.48,
    fogColor: '#c4b497',
    fogDensity: 0.0048,
    cloudColor: '#e3d9c5',
    cloudCoverage: 0.3,
    vista: 'desert_oasis',
    accentPrimary: ROYAL_GOLD,
    accentSecondary: EMERALD_TEAL,
    archStyle: 'desert_citadel',
    plinthColor: '#4a3a2b',
    trimColor: '#785d40',
    soffitColor: '#362a1f',
    shadowColor: '#302b33',
    wallSurface: 'desert_masonry',
    floorSurface: 'mosaic_tile',
  };

  boxes.push(box('so_floor', -24, -0.5, -24, 24, 0, 24, 'concrete', DESERT_TILE, 'floor'));
  addScenicPerimeter(boxes, 'so', 24, SANDSTONE_RICH, ROYAL_GOLD);

  // Flipped Tactical Handedness: Site A is EAST Sun-Temple Upper Sanctuary (1. OG, Y = 3.6..4.0)!
  boxes.push(box('so_f1_a_east', 6.5, 3.6, -10.5, 21.5, 4.0, 4.5, 'concrete', SANDSTONE, 'floor'));
  // West Bazaar Overlook Balcony above Site B (Y = 2.2..2.6)
  boxes.push(box('so_b_balc', -21.5, 2.2, -3.5, -15.5, 2.6, 5.0, 'concrete', SANDSTONE_RICH, 'floor'));

  // 4 Staircases
  // 1. Attack SE Temple Stair -> Site A (Z: 12.5 -> 4.5, Y: 0 -> 4.0)
  stairs.push({
    id: 'so_stair_as',
    axis: 'z',
    ascendDir: -1,
    minX: 15.8,
    maxX: 19.8,
    minZ: 4.5,
    maxZ: 12.5,
    yStart: 0,
    yEnd: 4.0,
    steps: 20,
    material: 'concrete',
    color: SANDSTONE_RICH,
  });
  // 2. Defense NE Temple Stair -> Site A (Z: -18.5 -> -10.5, Y: 0 -> 4.0)
  stairs.push({
    id: 'so_stair_an',
    axis: 'z',
    ascendDir: 1,
    minX: 15.8,
    maxX: 19.8,
    minZ: -18.5,
    maxZ: -10.5,
    yStart: 0,
    yEnd: 4.0,
    steps: 20,
    material: 'concrete',
    color: SANDSTONE_RICH,
  });
  // 3. Mid Obelisk X-Axis Stair -> Site A (X: -1.5 -> 6.5, Z: -3.6..0.2, Y: 0 -> 4.0)
  stairs.push({
    id: 'so_stair_am',
    axis: 'x',
    ascendDir: 1,
    minX: -1.5,
    maxX: 6.5,
    minZ: -3.6,
    maxZ: 0.2,
    yStart: 0,
    yEnd: 4.0,
    steps: 20,
    material: 'concrete',
    color: ROYAL_GOLD,
  });
  // 4. West Bazaar Stair -> B Overlook Balcony (Z: 10.2 -> 5.0, Y: 0 -> 2.6)
  stairs.push({
    id: 'so_stair_bw',
    axis: 'z',
    ascendDir: -1,
    minX: -20.2,
    maxX: -16.4,
    minZ: 5.0,
    maxZ: 10.2,
    yStart: 0,
    yEnd: 2.6,
    steps: 13,
    material: 'concrete',
    color: SANDSTONE_RICH,
  });

  // Railings
  boxes.push(box('so_ra_w1', 6.5, 4.0, -10.5, 6.8, 5.05, -3.9, 'concrete', ROYAL_GOLD, 'railing'));
  boxes.push(box('so_ra_w2', 6.5, 4.0, 0.5, 6.8, 5.05, 4.5, 'concrete', ROYAL_GOLD, 'railing'));
  boxes.push(box('so_ra_s', 6.5, 4.0, 4.2, 15.4, 5.05, 4.5, 'concrete', ROYAL_GOLD, 'railing'));
  boxes.push(box('so_ra_n', 6.5, 4.0, -10.5, 15.4, 5.05, -10.2, 'concrete', LAPIS_BLUE, 'railing'));
  boxes.push(box('so_rb_e', -15.8, 2.6, -3.5, -15.5, 3.65, 5.0, 'concrete', EMERALD_TEAL, 'railing'));

  // Temple Walls & Mid Obelisk
  boxes.push(box('so_wall_s1', -12.5, 0, 13.0, -4.5, 3.6, 13.7, 'concrete', SANDSTONE, 'wall'));
  boxes.push(box('so_wall_s2', 4.5, 0, 13.0, 12.5, 3.6, 13.7, 'concrete', SANDSTONE, 'wall'));
  boxes.push(box('so_mid_obelisk', -0.9, 0, 5.8, 0.9, 4.5, 7.6, 'concrete', ROYAL_GOLD, 'pillar'));
  boxes.push(box('so_wall_b_east', -5.6, 0, -12.5, -4.9, 3.6, -0.5, 'concrete', SANDSTONE, 'wall'));
  boxes.push(box('so_wall_n_mid', -2.5, 0, -16.5, 4.5, 3.5, -15.8, 'concrete', SANDSTONE, 'wall'));

  // Site A Temple Cover (East 1. OG)
  boxes.push(box('so_a_pil1', 12.4, 4.0, -4.2, 13.8, 7.4, -2.8, 'concrete', ROYAL_GOLD, 'pillar'));
  boxes.push(box('so_a_dome_trim', 10.2, 7.4, -6.5, 16.2, 7.8, -0.5, 'concrete', LAPIS_BLUE, 'trim'));
  boxes.push(box('so_a_crate1', 15.5, 4.0, -1.8, 17.3, 5.55, 0.0, 'wood', CEDAR_CRATE, 'crate', 0.62, true));
  boxes.push(box('so_a_crate2', 9.2, 4.0, -7.8, 11.0, 5.5, -6.0, 'wood', CEDAR_CRATE, 'crate', 0.62));

  // Site B Emerald Pool Atrium Cover (West EG, X: -20.5..-6.0, Z: -15.5..-3.5)
  boxes.push(box('so_b_pool_rim', -13.8, 0, -10.8, -10.4, 0.85, -7.4, 'concrete', EMERALD_TEAL, 'railing'));
  boxes.push(box('so_b_crate1', -8.8, 0, -7.2, -7.0, 1.6, -5.4, 'wood', CEDAR_CRATE, 'crate', 0.62, true));
  boxes.push(box('so_b_crate2', -17.8, 0, -13.8, -16.0, 1.65, -12.0, 'wood', CEDAR_CRATE, 'crate', 0.62));
  boxes.push(box('so_b_screen', -14.8, 0, -5.2, -12.0, 2.2, -4.95, 'wood', ROYAL_GOLD, 'drywall', 0.7));

  const bombsites: BombsiteZone[] = [
    {
      id: 'A',
      label: 'SITE A — Sonnen-Heiligtum (1. OG)',
      floor: 1,
      min: { x: 8.2, y: 3.9, z: -8.5 },
      max: { x: 18.5, y: 7.2, z: 2.5 },
      center: { x: 13.2, y: 4.0, z: -3.2 },
    },
    {
      id: 'B',
      label: 'SITE B — Smaragd-Atrium (EG)',
      floor: 0,
      min: { x: -19.0, y: -0.1, z: -14.8 },
      max: { x: -6.5, y: 3.5, z: -4.5 },
      center: { x: -12.2, y: 0, z: -12.2 },
    },
  ];

  const callouts: CalloutZone[] = [
    { name: 'Site A — Sonnen-Heiligtum', floor: 1, min: { x: 6.5, y: 3.4, z: -11 }, max: { x: 22, y: 9, z: 5 } },
    { name: 'Basar-Balkon (West)', floor: 0, min: { x: -22, y: 2.0, z: -4 }, max: { x: -15, y: 6, z: 5.5 } },
    { name: 'Site B — Smaragd-Atrium', floor: 0, min: { x: -21, y: 0, z: -16 }, max: { x: -5.5, y: 3.5, z: -3.5 } },
    { name: 'Obelisk-Plaza (Mid)', floor: 0, min: { x: -5.5, y: 0, z: -10 }, max: { x: 6.5, y: 3.8, z: 13 } },
    { name: 'Karawanen-Hof (Attack)', floor: 0, min: { x: -24, y: 0, z: 13.5 }, max: { x: 24, y: 8, z: 24 } },
    { name: 'Oasen-Nordtor (Defense)', floor: 0, min: { x: -24, y: 0, z: -24 }, max: { x: 24, y: 8, z: -16 } },
  ];

  const lights: MapLight[] = [
    { pos: { x: 13.2, y: 7.0, z: -3.2 }, color: '#fde68a', intensity: 24, distance: 22, kind: 'floodlight' },
    { pos: { x: -12.1, y: 5.2, z: -9.1 }, color: '#5eead4', intensity: 22, distance: 22, kind: 'fluorescent' },
  ];

  const props: MapProp[] = [
    // Oasis Palms & Desert Cypresses
    { kind: 'palm_tree', pos: { x: -21.5, y: 0, z: -19.5 }, scale: 1.28 },
    { kind: 'palm_tree', pos: { x: -21.5, y: 0, z: 19.2 }, scale: 1.18 },
    { kind: 'palm_tree', pos: { x: 21.5, y: 0, z: 19.2 }, scale: 1.24 },
    { kind: 'palm_tree', pos: { x: 21.5, y: 0, z: -20.2 }, scale: 1.14 },
    { kind: 'cypress_tree', pos: { x: -13.2, y: 0, z: 14.5 }, scale: 1.15 },
    { kind: 'cypress_tree', pos: { x: 13.2, y: 0, z: 14.5 }, scale: 1.15 },
    // Animated Shimmering GLSL Emerald Oasis Pool + Tiered Oasis Fountain Centerpiece!
    { kind: 'water_pool', pos: { x: -12.1, y: 0.86, z: -9.1 }, size: { x: 3.1, y: 0.08, z: 3.1 }, color: '#2dd4bf', secondaryColor: '#0f766e' },
    { kind: 'fountain_basin', pos: { x: -12.1, y: 0.45, z: -9.1 }, scale: 0.65, color: '#d4a36a', secondaryColor: '#2dd4bf' },
    // Grand Citadel Entrance Archway, Striped Bazaar Canopies & Spice Market Stalls!
    { kind: 'archway', pos: { x: 0, y: 0, z: 13.3 }, scale: 1.2, color: ROYAL_GOLD },
    { kind: 'awning', pos: { x: -15.4, y: 3.6, z: 0.5 }, rotY: Math.PI / 2, color: EMERALD_TEAL, secondaryColor: '#fef3c7' },
    { kind: 'awning', pos: { x: -8.5, y: 3.1, z: 12.8 }, rotY: Math.PI, color: ROYAL_GOLD, secondaryColor: '#fef3c7' },
    { kind: 'awning', pos: { x: 8.5, y: 3.1, z: 12.8 }, rotY: Math.PI, color: LAPIS_BLUE, secondaryColor: '#fef3c7' },
    { kind: 'market_stall', pos: { x: -11.5, y: 0, z: 22.3 }, rotY: Math.PI, color: EMERALD_TEAL, secondaryColor: '#fef3c7' },
    { kind: 'market_stall', pos: { x: 11.5, y: 0, z: 22.3 }, rotY: Math.PI, color: '#b45309', secondaryColor: '#fef3c7' },
    // v7 Valorant Bind Desert Bazaar Storytelling: Ceramic Amphorae, Sandbags, Oasis Lamps, Solar Arrays & Vines!
    { kind: 'ceramic_amphorae', pos: { x: -5.2, y: 0, z: 14.5 }, color: '#0f766e' },
    { kind: 'ceramic_amphorae', pos: { x: 5.2, y: 0, z: 14.5 }, color: '#1d4ed8' },
    { kind: 'ceramic_amphorae', pos: { x: -19.2, y: 0, z: -13.5 }, color: '#0f766e' },
    { kind: 'ceramic_amphorae', pos: { x: 10.2, y: 4.0, z: -6.8 }, color: '#0f766e' },
    { kind: 'sandbag_wall', pos: { x: -16.8, y: 0, z: 15.8 }, rotY: 0.35 },
    { kind: 'sandbag_wall', pos: { x: 15.2, y: 0, z: -22.2 }, rotY: -0.2 },
    { kind: 'sandbag_wall', pos: { x: -15.5, y: 0, z: -22.2 }, rotY: 0.2 },
    { kind: 'cafe_table', pos: { x: -9.8, y: 0, z: 17.0 }, color: EMERALD_TEAL, secondaryColor: '#fef3c7' },
    { kind: 'cafe_table', pos: { x: 9.8, y: 0, z: 17.0 }, color: ROYAL_GOLD, secondaryColor: '#fef3c7' },
    { kind: 'solar_array', pos: { x: 21.2, y: 0, z: -16.2 }, rotY: -Math.PI / 2 },
    { kind: 'cargo_pallet', pos: { x: 21.8, y: 0, z: 14.5 }, rotY: -0.4, color: '#92400e', secondaryColor: '#0f766e' },
    { kind: 'street_lamp', pos: { x: -4.2, y: 0, z: 14.4 } },
    { kind: 'street_lamp', pos: { x: 4.2, y: 0, z: 14.4 } },
    { kind: 'street_lamp', pos: { x: -5.8, y: 0, z: -18.0 } },
    { kind: 'street_lamp', pos: { x: 5.8, y: 0, z: -18.0 } },
    { kind: 'bollard_row', pos: { x: -2.6, y: 0, z: 15.2 } },
    { kind: 'bollard_row', pos: { x: 2.6, y: 0, z: 15.2 } },
    { kind: 'hanging_vines', pos: { x: 0, y: 4.9, z: 13.7 }, size: { x: 4.4, y: 1.6, z: 0.4 }, color: '#f59e0b' },
    { kind: 'hanging_vines', pos: { x: 6.4, y: 4.0, z: -3.5 }, rotY: -Math.PI / 2, size: { x: 3.6, y: 2.2, z: 0.4 }, color: '#14b8a6' },
    // Warm Overhead Bazaar String Lights, Cables & Festive Banners across Obelisk Plaza
    { kind: 'string_lights', pos: { x: -5.2, y: 4.5, z: -1.0 }, endPos: { x: 6.5, y: 5.1, z: 3.5 }, color: '#fde047', secondaryColor: '#f97316' },
    { kind: 'string_lights', pos: { x: -5.2, y: 4.5, z: -11.5 }, endPos: { x: 6.5, y: 5.1, z: -9.5 }, color: '#fde047', secondaryColor: '#5eead4' },
    { kind: 'power_cables', pos: { x: -16.0, y: 6.2, z: 14.2 }, endPos: { x: 16.0, y: 6.2, z: 14.2 } },
    { kind: 'banner_flag', pos: { x: -12.0, y: 4.6, z: 13.3 }, endPos: { x: 12.0, y: 4.6, z: 13.3 }, color: EMERALD_TEAL, secondaryColor: ROYAL_GOLD },
    { kind: 'banner_flag', pos: { x: 6.6, y: 6.6, z: -5.8 }, rotY: Math.PI / 2, color: LAPIS_BLUE, secondaryColor: '#fde047' },
    // Bold Valorant Oasis Wayfinding Signs + Sun-Temple Mosaic Wall Mural
    { kind: 'wall_sign', pos: { x: -8.5, y: 1.08, z: 13.8 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: '◄ B OASIS', color: '#14b8a6' },
    { kind: 'wall_sign', pos: { x: 8.5, y: 1.08, z: 13.8 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: 'A TEMPEL ►', color: '#f59e0b' },
    { kind: 'wall_sign', pos: { x: 1.0, y: 1.08, z: -16.6 }, size: { x: 2.6, y: 0.76, z: 0.1 }, rotY: Math.PI, label: '◄ A | B ►', color: '#fbbf24' },
    { kind: 'wall_mural', pos: { x: -23.85, y: 1.35, z: -6.5 }, rotY: Math.PI / 2, size: { x: 3.5, y: 1.45, z: 0.1 }, label: 'AL-ULA // OASIS', color: ROYAL_GOLD, secondaryColor: EMERALD_TEAL },
    { kind: 'holo_beacon', pos: { x: 13.2, y: 4.0, z: -3.2 }, color: '#f59e0b', label: 'A' },
    { kind: 'holo_beacon', pos: { x: -12.2, y: 0, z: -12.2 }, color: '#14b8a6', label: 'B' },
  ];

  const attackSpawns = [
    { pos: { x: -4.0, y: 0, z: 21.5 }, yaw: 0 },
    { pos: { x: 0.0, y: 0, z: 21.8 }, yaw: 0 },
    { pos: { x: 4.0, y: 0, z: 21.5 }, yaw: 0 },
  ];
  const defenseSpawns = [
    { pos: { x: -5.5, y: 0, z: -21.5 }, yaw: Math.PI },
    { pos: { x: 0.0, y: 0, z: -21.8 }, yaw: Math.PI },
    { pos: { x: 5.5, y: 0, z: -21.5 }, yaw: Math.PI },
  ];

  const waypoints = buildWaypoints(
    [
      { id: 'atk_c', pos: { x: 0, y: 0, z: 20.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_w', pos: { x: -15.0, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_e', pos: { x: 15.0, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'gate_c', pos: { x: 0, y: 0, z: 11.2 }, floor: 0, tags: ['mid'] },
      { id: 'mid_w', pos: { x: -3.2, y: 0, z: 6.5 }, floor: 0, tags: ['mid'] },
      { id: 'mid_e', pos: { x: 3.2, y: 0, z: 6.5 }, floor: 0, tags: ['mid'] },
      { id: 'mid_n', pos: { x: -2.8, y: 0, z: -1.7 }, floor: 0, tags: ['mid'] },
      // Site A East Stairs
      { id: 'st_as_bot', pos: { x: 17.8, y: 0, z: 13.8 }, floor: 0, tags: ['stairs'] },
      { id: 'st_as_mid', pos: { x: 17.8, y: 2.0, z: 8.5 }, floor: 0, tags: ['stairs'] },
      { id: 'st_as_top', pos: { x: 18.6, y: 4.0, z: 3.0 }, floor: 1, tags: ['stairs', 'site_a'] },
      { id: 'st_am_mid', pos: { x: 2.5, y: 2.0, z: -1.7 }, floor: 0, tags: ['stairs', 'mid'] },
      { id: 'st_am_top', pos: { x: 8.0, y: 4.0, z: -1.7 }, floor: 1, tags: ['stairs', 'site_a'] },
      { id: 'st_an_bot', pos: { x: 17.8, y: 0, z: -19.8 }, floor: 0, tags: ['stairs'] },
      { id: 'st_an_mid', pos: { x: 17.8, y: 2.0, z: -14.5 }, floor: 0, tags: ['stairs'] },
      { id: 'st_an_top', pos: { x: 17.8, y: 4.0, z: -9.0 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Site A Nodes (clear of pil1 12.4..13.8,-4.2..-2.8 & crates)
      { id: 'site_a_s', pos: { x: 11.2, y: 4.0, z: 2.0 }, floor: 1, tags: ['site_a'] },
      { id: 'site_a_n', pos: { x: 18.6, y: 4.0, z: -7.2 }, floor: 1, tags: ['site_a'] },
      // West Lane & Site B (around pool_rim -13.8..-10.4,-10.8..-7.4 & screen -14.8..-12.0,-5.2)
      { id: 'west_s', pos: { x: -13.5, y: 0, z: 11.5 }, floor: 0 },
      { id: 'st_bw_bot', pos: { x: -18.3, y: 0, z: 11.5 }, floor: 0, tags: ['stairs'] },
      { id: 'st_bw_mid', pos: { x: -18.3, y: 1.3, z: 7.6 }, floor: 0, tags: ['stairs'] },
      { id: 'st_bw_top', pos: { x: -18.3, y: 2.6, z: 1.5 }, floor: 0, tags: ['stairs'] },
      { id: 'b_entry_s', pos: { x: -6.3, y: 0, z: 0.4 }, floor: 0 },
      { id: 'site_b_e', pos: { x: -6.3, y: 0, z: -9.2 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_c', pos: { x: -12.2, y: 0, z: -12.8 }, floor: 0, tags: ['site_b'] },
      // Defense North
      { id: 'def_w', pos: { x: -9.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_c', pos: { x: 0, y: 0, z: -21.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_e', pos: { x: 9.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_mid_gap', pos: { x: -4.0, y: 0, z: -14.5 }, floor: 0 },
    ],
    [
      ['atk_c', 'atk_w'],
      ['atk_c', 'atk_e'],
      ['atk_c', 'gate_c'],
      ['atk_w', 'west_s'],
      ['atk_w', 'st_bw_bot'],
      ['atk_e', 'st_as_bot'],
      ['gate_c', 'mid_w'],
      ['gate_c', 'mid_e'],
      ['mid_w', 'mid_n'],
      ['mid_e', 'mid_n'],
      ['mid_w', 'b_entry_s'],
      ['west_s', 'b_entry_s'],
      // Site A
      ['st_as_bot', 'st_as_mid'],
      ['st_as_mid', 'st_as_top'],
      ['st_as_top', 'site_a_s'],
      ['st_as_top', 'site_a_n'],
      ['mid_n', 'st_am_mid'],
      ['st_am_mid', 'st_am_top'],
      ['st_am_top', 'site_a_s'],
      ['site_a_n', 'st_an_top'],
      ['st_an_top', 'st_an_mid'],
      ['st_an_mid', 'st_an_bot'],
      ['st_an_bot', 'def_e'],
      // Site B
      ['st_bw_bot', 'st_bw_mid'],
      ['st_bw_mid', 'st_bw_top'],
      ['b_entry_s', 'site_b_e'],
      ['site_b_e', 'site_b_c'],
      ['site_b_c', 'def_w'],
      ['site_b_c', 'def_mid_gap'],
      ['mid_n', 'def_mid_gap'],
      ['def_mid_gap', 'def_w'],
      ['def_w', 'def_c'],
      ['def_c', 'def_e'],
    ]
  );

  return {
    id: 'solar_oasis',
    name: 'SOLAR OASIS',
    subtitle: 'Goldene Wüsten-Zitadelle · Sonnen-Heiligtum & Smaragd-Pool-Atrium',
    biomeLabel: 'WÜSTEN-ZITADELLE',
    theme,
    props,
    bounds: { minX: -24, maxX: 24, minZ: -24, maxZ: 24 },
    boxes,
    stairs,
    bombsites,
    callouts,
    lights,
    attackSpawns,
    defenseSpawns,
    waypoints,
  };
}

// =============================================================================
// MAP 5: SKYLINE ZENITH — High-Rise Penthouse & Helipad Above the Clouds (Valorant Ascent × Fortnite Skybase)
// =============================================================================
export function createSkylineZenithMap(): MapDefinition {
  const boxes: MapBox[] = [];
  const stairs: StairSegment[] = [];

  const WHITE_MARBLE = '#9aa1a8';
  const MARBLE_TILE = '#858d96';
  const CHAMPAGNE_GOLD = '#8c7546';
  const ZEN_TURF = '#3c523b';
  const SKY_GLASS = '#364d61';
  const TEAK_WOOD = '#694e36';
  const HELI_SLATE = '#313840';

  const theme: MapTheme = {
    skyZenith: '#384859',
    skyHorizon: '#919eab',
    skyGround: '#6c7782',
    sunColor: '#ebe5d8',
    sunDir: { x: 0.48, y: 0.58, z: 0.5 },
    sunIntensity: 2.55,
    hemiSky: '#8c9dab',
    hemiGround: '#323942',
    hemiIntensity: 1.05,
    bounceColor: '#9ca8b5',
    bounceIntensity: 0.42,
    fogColor: '#8b98a6',
    fogDensity: 0.0044,
    cloudColor: '#cfd6de',
    cloudCoverage: 0.64,
    vista: 'skyline',
    accentPrimary: CHAMPAGNE_GOLD,
    accentSecondary: '#4d6652',
    archStyle: 'luxury_penthouse',
    plinthColor: '#21262e',
    trimColor: '#3c434d',
    soffitColor: '#1b2026',
    shadowColor: '#232c38',
    wallSurface: 'veined_marble',
    floorSurface: 'veined_marble',
  };

  boxes.push(box('sz_floor_marble', -24, -0.5, -24, 24, 0, 24, 'concrete', MARBLE_TILE, 'floor'));
  // Lush Zen Garden Turf Courtyard on Site B (West EG)
  boxes.push(box('sz_turf_b', -20.5, -0.48, -15.5, -6.5, 0.01, -3.5, 'gravel', ZEN_TURF, 'floor'));
  addScenicPerimeter(boxes, 'sz', 24, WHITE_MARBLE, CHAMPAGNE_GOLD);

  // Site A Elevated Helipad Deck (East 1. OG, Y = 4.0..4.4) + Executive Sky-Lounge Bridge
  boxes.push(box('sz_f1_helipad', 5.5, 4.0, -14.0, 21.8, 4.4, 3.5, 'concrete', HELI_SLATE, 'floor'));
  boxes.push(box('sz_f1_lounge', -4.5, 4.0, -8.5, 5.5, 4.4, -2.5, 'concrete', WHITE_MARBLE, 'floor'));
  // West VIP Mezzanine Deck (Y = 2.0..2.4)
  boxes.push(box('sz_vip_deck', -21.5, 2.0, 0.5, -15.0, 2.4, 7.5, 'concrete', WHITE_MARBLE, 'floor'));

  // 4 Staircases
  // 1. East Grand Escalator Stair -> Helipad Site A (Z: 12.3 -> 3.5, Y: 0 -> 4.4)
  stairs.push({
    id: 'sz_stair_east',
    axis: 'z',
    ascendDir: -1,
    minX: 15.6,
    maxX: 19.6,
    minZ: 3.5,
    maxZ: 12.3,
    yStart: 0,
    yEnd: 4.4,
    steps: 22,
    material: 'steel_stairs',
    color: CHAMPAGNE_GOLD,
  });
  // 2. Central Atrium Grand Stair -> Sky-Lounge / Helipad A (Z: 6.3 -> -2.5, Y: 0 -> 4.4)
  stairs.push({
    id: 'sz_stair_mid',
    axis: 'z',
    ascendDir: -1,
    minX: -2.8,
    maxX: 1.2,
    minZ: -2.5,
    maxZ: 6.3,
    yStart: 0,
    yEnd: 4.4,
    steps: 22,
    material: 'concrete',
    color: WHITE_MARBLE,
  });
  // 3. Defense North X-Axis Stair -> Helipad Site A (X: -3.3 -> 5.5, Z: -13.4..-9.6, Y: 0 -> 4.4)
  stairs.push({
    id: 'sz_stair_def_a',
    axis: 'x',
    ascendDir: 1,
    minX: -3.3,
    maxX: 5.5,
    minZ: -13.4,
    maxZ: -9.6,
    yStart: 0,
    yEnd: 4.4,
    steps: 22,
    material: 'steel_stairs',
    color: SKY_GLASS,
  });
  // 4. West VIP Stair -> VIP Mezzanine (Z: 12.5 -> 7.5, Y: 0 -> 2.4)
  stairs.push({
    id: 'sz_stair_vip',
    axis: 'z',
    ascendDir: -1,
    minX: -19.8,
    maxX: -16.0,
    minZ: 7.5,
    maxZ: 12.5,
    yStart: 0,
    yEnd: 2.4,
    steps: 12,
    material: 'concrete',
    color: CHAMPAGNE_GOLD,
  });

  // Glass & Gold Railings
  boxes.push(box('sz_rl_s', 5.5, 4.4, 3.2, 15.2, 5.45, 3.5, 'metal', SKY_GLASS, 'railing'));
  boxes.push(box('sz_rl_n', 5.5, 4.4, -14.0, 21.8, 5.45, -13.7, 'metal', CHAMPAGNE_GOLD, 'railing'));
  boxes.push(box('sz_rl_lounge_n', -4.5, 4.4, -8.5, 5.5, 5.45, -8.2, 'metal', SKY_GLASS, 'railing'));
  boxes.push(box('sz_rl_vip_e', -15.3, 2.4, 0.5, -15.0, 3.45, 7.5, 'metal', SKY_GLASS, 'railing'));

  // Penthouse Walls & Sculptural Cover
  boxes.push(box('sz_wall_s1', -12.5, 0, 13.5, -4.2, 3.6, 14.2, 'concrete', WHITE_MARBLE, 'wall'));
  boxes.push(box('sz_wall_s2', 4.2, 0, 13.5, 12.5, 3.6, 14.2, 'concrete', WHITE_MARBLE, 'wall'));
  boxes.push(box('sz_wall_b_div', -5.8, 0, -13.0, -5.1, 3.6, -1.5, 'concrete', WHITE_MARBLE, 'wall'));
  boxes.push(box('sz_def_screen', -2.5, 0, -18.5, 3.5, 2.6, -17.9, 'concrete', CHAMPAGNE_GOLD, 'wall'));

  // Helipad Site A Cover (1. OG, Y = 4.4..)
  boxes.push(box('sz_a_crate1', 10.5, 4.4, -3.5, 12.3, 5.95, -1.7, 'wood', TEAK_WOOD, 'crate', 0.62, true));
  boxes.push(box('sz_a_crate2', 16.5, 4.4, -9.8, 18.3, 5.95, -8.0, 'wood', TEAK_WOOD, 'crate', 0.62));
  boxes.push(box('sz_a_monolith', 13.2, 4.4, -7.2, 14.6, 7.4, -5.8, 'concrete', CHAMPAGNE_GOLD, 'pillar'));

  // Zen Garden Site B Cover (West EG)
  boxes.push(box('sz_b_monolith', -13.6, 0, -10.5, -12.0, 3.4, -8.9, 'concrete', WHITE_MARBLE, 'pillar'));
  boxes.push(box('sz_b_crate1', -9.4, 0, -7.4, -7.6, 1.6, -5.6, 'wood', TEAK_WOOD, 'crate', 0.62, true));
  boxes.push(box('sz_b_crate2', -17.8, 0, -13.6, -16.0, 1.65, -11.8, 'wood', TEAK_WOOD, 'crate', 0.62));
  boxes.push(box('sz_b_teak_wall', -16.2, 0, -6.0, -13.4, 2.2, -5.75, 'wood', TEAK_WOOD, 'drywall', 0.68));

  const bombsites: BombsiteZone[] = [
    {
      id: 'A',
      label: 'SITE A — Helipad-Deck (1. OG)',
      floor: 1,
      min: { x: 8.5, y: 4.3, z: -12.0 },
      max: { x: 20.0, y: 7.6, z: 1.0 },
      center: { x: 14.2, y: 4.4, z: -5.5 },
    },
    {
      id: 'B',
      label: 'SITE B — Zen-Marmor-Garten (EG)',
      floor: 0,
      min: { x: -19.5, y: -0.1, z: -14.8 },
      max: { x: -6.8, y: 3.5, z: -4.2 },
      center: { x: -12.8, y: 0, z: -12.2 },
    },
  ];

  const callouts: CalloutZone[] = [
    { name: 'Site A — Helipad-Deck', floor: 1, min: { x: 5.5, y: 3.8, z: -14.5 }, max: { x: 22.5, y: 9, z: 4 } },
    { name: 'Executive Sky-Lounge (1. OG)', floor: 1, min: { x: -5, y: 3.8, z: -9 }, max: { x: 5.5, y: 9, z: -2 } },
    { name: 'Site B — Zen-Garten', floor: 0, min: { x: -21, y: 0, z: -16 }, max: { x: -5.8, y: 3.8, z: -3 } },
    { name: 'Glas-Atrium (Mid)', floor: 0, min: { x: -5, y: 0, z: -14 }, max: { x: 14, y: 3.8, z: 13 } },
    { name: 'Süd-Terrasse (Attack)', floor: 0, min: { x: -24, y: 0, z: 14 }, max: { x: 24, y: 8, z: 24 } },
    { name: 'Penthouse-Nord (Defense)', floor: 0, min: { x: -24, y: 0, z: -24 }, max: { x: 24, y: 8, z: -16 } },
  ];

  const lights: MapLight[] = [
    { pos: { x: 14.2, y: 7.4, z: -5.5 }, color: '#fef08a', intensity: 22, distance: 24, kind: 'floodlight' },
    { pos: { x: -12.8, y: 5.8, z: -9.5 }, color: '#bbf7d0', intensity: 22, distance: 22, kind: 'fluorescent' },
  ];

  const props: MapProp[] = [
    // Illuminated Executive Helipad + Perimeter Aviation LED Beacons
    { kind: 'helipad', pos: { x: 14.2, y: 4.43, z: -5.5 }, scale: 1.02, color: '#eab308' },
    // Lush Penthouse Palms & Sculpted Marble Planters
    { kind: 'palm_tree', pos: { x: -19.2, y: 0, z: -5.2 }, scale: 1.1 },
    { kind: 'palm_tree', pos: { x: -19.2, y: 0, z: -14.8 }, scale: 1.15 },
    { kind: 'palm_tree', pos: { x: 21.8, y: 0, z: 18.8 }, scale: 1.18 },
    { kind: 'palm_tree', pos: { x: -21.8, y: 0, z: 18.8 }, scale: 1.15 },
    { kind: 'marble_planter', pos: { x: -10.5, y: 0, z: 22.0 } },
    { kind: 'marble_planter', pos: { x: 10.5, y: 0, z: 22.0 } },
    { kind: 'marble_planter', pos: { x: -10.5, y: 0, z: -22.0 } },
    { kind: 'marble_planter', pos: { x: 10.5, y: 0, z: -22.0 } },
    { kind: 'marble_planter', pos: { x: -19.8, y: 0, z: -10.0 } },
    // v7 Valorant Luxury Penthouse Storytelling: Rooftop Lounge Cabanas, Café Tables, Brass Lamps, Server Racks & Vines!
    { kind: 'lounge_cabana', pos: { x: -14.8, y: 0, z: 22.0 }, rotY: Math.PI },
    { kind: 'lounge_cabana', pos: { x: 14.8, y: 0, z: 22.0 }, rotY: Math.PI },
    { kind: 'lounge_cabana', pos: { x: -18.2, y: 2.4, z: 4.0 }, rotY: Math.PI / 2, scale: 0.9 },
    { kind: 'cafe_table', pos: { x: -10.5, y: 0, z: 16.5 }, color: '#0f766e', secondaryColor: '#f8fafc' },
    { kind: 'cafe_table', pos: { x: 10.5, y: 0, z: 16.5 }, color: '#eab308', secondaryColor: '#f8fafc' },
    { kind: 'cafe_table', pos: { x: -15.5, y: 0, z: -21.8 }, color: '#22c55e', secondaryColor: '#f8fafc' },
    { kind: 'fountain_basin', pos: { x: -13.2, y: 0, z: -8.6 }, scale: 0.85, color: '#e6ecf2', secondaryColor: '#38bdf8' },
    { kind: 'server_rack', pos: { x: 21.0, y: 4.4, z: -12.2 }, rotY: -Math.PI / 2 },
    { kind: 'server_rack', pos: { x: 21.0, y: 4.4, z: -10.8 }, rotY: -Math.PI / 2 },
    { kind: 'street_lamp', pos: { x: -4.4, y: 0, z: 15.0 } },
    { kind: 'street_lamp', pos: { x: 4.4, y: 0, z: 15.0 } },
    { kind: 'street_lamp', pos: { x: -5.5, y: 0, z: -18.5 } },
    { kind: 'street_lamp', pos: { x: 5.5, y: 0, z: -18.5 } },
    { kind: 'bollard_row', pos: { x: -2.8, y: 0, z: 15.2 } },
    { kind: 'bollard_row', pos: { x: 2.8, y: 0, z: 15.2 } },
    { kind: 'hanging_vines', pos: { x: 0.5, y: 4.4, z: -2.6 }, size: { x: 6.2, y: 1.8, z: 0.4 }, color: '#eab308' },
    { kind: 'hanging_vines', pos: { x: -14.8, y: 2.4, z: 4.0 }, rotY: Math.PI / 2, size: { x: 4.2, y: 1.6, z: 0.4 }, color: '#22c55e' },
    // Champagne-Gold & Tinted-Glass Penthouse Shade Pergolas!
    { kind: 'glass_pergola', pos: { x: 0.5, y: 4.4, z: -5.5 }, size: { x: 7.5, y: 3.3, z: 4.5 }, color: '#eab308' },
    { kind: 'glass_pergola', pos: { x: -18.2, y: 2.4, z: 4.0 }, size: { x: 5.4, y: 3.0, z: 5.5 }, color: '#eab308' },
    // Warm Overhead Lounge Café String Lights over Zen Garden & Atrium
    { kind: 'string_lights', pos: { x: -19.5, y: 4.2, z: -4.2 }, endPos: { x: -5.8, y: 4.0, z: -12.5 }, color: '#fde047', secondaryColor: '#fef9c3' },
    { kind: 'string_lights', pos: { x: -12.0, y: 4.4, z: 13.8 }, endPos: { x: 12.0, y: 4.4, z: 13.8 }, color: '#fde047', secondaryColor: '#38bdf8' },
    // Reflecting Sky-Water Decorative Strip in Defense Terrace
    { kind: 'water_pool', pos: { x: 12.0, y: 0.04, z: -21.8 }, size: { x: 6.5, y: 0.06, z: 2.2 }, color: '#38bdf8', secondaryColor: '#0369a1' },
    // Grand Penthouse Gold Archway, Art-Deco Wall Mural & Executive Wayfinding Signage
    { kind: 'archway', pos: { x: 0, y: 0, z: 13.8 }, scale: 1.15, color: CHAMPAGNE_GOLD },
    { kind: 'wall_sign', pos: { x: -8.2, y: 1.08, z: 14.3 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: '◄ B ZEN', color: '#22c55e' },
    { kind: 'wall_sign', pos: { x: 8.2, y: 1.08, z: 14.3 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: 'A HELIPAD ►', color: '#eab308' },
    { kind: 'wall_sign', pos: { x: 0.5, y: 1.08, z: -18.6 }, size: { x: 2.8, y: 0.76, z: 0.1 }, rotY: Math.PI, label: 'ZENITH // 420M', color: '#eab308' },
    { kind: 'wall_mural', pos: { x: -23.85, y: 1.35, z: -9.5 }, rotY: Math.PI / 2, size: { x: 3.6, y: 1.45, z: 0.1 }, label: 'ZENITH SKY CLUB', color: '#eab308', secondaryColor: '#22c55e' },
    { kind: 'holo_beacon', pos: { x: 14.2, y: 4.4, z: -5.5 }, color: '#eab308', label: 'A' },
    { kind: 'holo_beacon', pos: { x: -12.8, y: 0, z: -12.2 }, color: '#22c55e', label: 'B' },
  ];

  const attackSpawns = [
    { pos: { x: -4.0, y: 0, z: 21.5 }, yaw: 0 },
    { pos: { x: 0.0, y: 0, z: 21.8 }, yaw: 0 },
    { pos: { x: 4.0, y: 0, z: 21.5 }, yaw: 0 },
  ];
  const defenseSpawns = [
    { pos: { x: -5.5, y: 0, z: -21.5 }, yaw: Math.PI },
    { pos: { x: 0.0, y: 0, z: -21.8 }, yaw: Math.PI },
    { pos: { x: 5.5, y: 0, z: -21.5 }, yaw: Math.PI },
  ];

  const waypoints = buildWaypoints(
    [
      { id: 'atk_c', pos: { x: 0, y: 0, z: 20.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_w', pos: { x: -15.5, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'atk_e', pos: { x: 15.5, y: 0, z: 19.5 }, floor: 0, tags: ['attack_spawn'] },
      { id: 'mid_s', pos: { x: -0.8, y: 0, z: 10.5 }, floor: 0, tags: ['mid'] },
      // Mid Grand Stair -> Sky Lounge -> Helipad A
      { id: 'st_mid_mid', pos: { x: -0.8, y: 2.2, z: 1.9 }, floor: 0, tags: ['stairs', 'mid'] },
      { id: 'lounge_top', pos: { x: -0.8, y: 4.4, z: -5.2 }, floor: 1, tags: ['stairs', 'mid'] },
      // East Escalator Stair -> Helipad A
      { id: 'st_e_bot', pos: { x: 17.6, y: 0, z: 13.8 }, floor: 0, tags: ['stairs'] },
      { id: 'st_e_mid', pos: { x: 17.6, y: 2.2, z: 7.9 }, floor: 0, tags: ['stairs'] },
      { id: 'st_e_top', pos: { x: 17.6, y: 4.4, z: 1.8 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Defense North X-Stair -> Helipad A
      { id: 'st_da_bot', pos: { x: -4.4, y: 0, z: -11.5 }, floor: 0, tags: ['stairs'] },
      { id: 'st_da_mid', pos: { x: 1.1, y: 2.2, z: -11.5 }, floor: 0, tags: ['stairs'] },
      { id: 'st_da_top', pos: { x: 7.2, y: 4.4, z: -11.5 }, floor: 1, tags: ['stairs', 'site_a'] },
      // Site A Helipad Nodes (clear of monolith 13.2..14.6,-7.2..-5.8 & crates)
      { id: 'site_a_w', pos: { x: 8.2, y: 4.4, z: -5.2 }, floor: 1, tags: ['site_a'] },
      { id: 'site_a_e', pos: { x: 19.2, y: 4.4, z: -5.2 }, floor: 1, tags: ['site_a'] },
      // West VIP & Site B Zen Garden
      { id: 'st_vip_bot', pos: { x: -17.9, y: 0, z: 13.8 }, floor: 0, tags: ['stairs'] },
      { id: 'st_vip_mid', pos: { x: -17.9, y: 1.2, z: 10.0 }, floor: 0, tags: ['stairs'] },
      { id: 'st_vip_top', pos: { x: -17.9, y: 2.4, z: 4.0 }, floor: 0, tags: ['stairs'] },
      { id: 'west_lane', pos: { x: -11.5, y: 0, z: 7.5 }, floor: 0 },
      { id: 'b_entry_s', pos: { x: -6.6, y: 0, z: -0.6 }, floor: 0 },
      { id: 'site_b_e', pos: { x: -6.6, y: 0, z: -11.5 }, floor: 0, tags: ['site_b'] },
      { id: 'site_b_c', pos: { x: -12.8, y: 0, z: -13.2 }, floor: 0, tags: ['site_b'] },
      // Defense Spawns (around sz_def_screen -2.5..3.5,-18.5..-17.9)
      { id: 'def_w', pos: { x: -7.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_c', pos: { x: 0, y: 0, z: -21.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_e', pos: { x: 7.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
      { id: 'def_gap_w', pos: { x: -4.4, y: 0, z: -15.5 }, floor: 0 },
    ],
    [
      ['atk_c', 'atk_w'],
      ['atk_c', 'atk_e'],
      ['atk_c', 'mid_s'],
      ['atk_w', 'st_vip_bot'],
      ['atk_w', 'west_lane'],
      ['atk_e', 'st_e_bot'],
      ['mid_s', 'west_lane'],
      ['west_lane', 'b_entry_s'],
      // Site A
      ['mid_s', 'st_mid_mid'],
      ['st_mid_mid', 'lounge_top'],
      ['lounge_top', 'site_a_w'],
      ['site_a_w', 'st_da_top'],
      ['site_a_w', 'site_a_e'],
      ['st_e_bot', 'st_e_mid'],
      ['st_e_mid', 'st_e_top'],
      ['st_e_top', 'site_a_e'],
      ['st_da_top', 'st_da_mid'],
      ['st_da_mid', 'st_da_bot'],
      ['st_da_bot', 'def_gap_w'],
      // Site B
      ['st_vip_bot', 'st_vip_mid'],
      ['st_vip_mid', 'st_vip_top'],
      ['b_entry_s', 'site_b_e'],
      ['site_b_e', 'site_b_c'],
      ['site_b_c', 'def_w'],
      ['def_gap_w', 'def_w'],
      ['def_w', 'def_c'],
      ['def_c', 'def_e'],
    ]
  );

  return {
    id: 'skyline_zenith',
    name: 'SKYLINE ZENITH',
    subtitle: 'Wolkenkratzer-Penthouse · Helipad-Deck über den Wolken & Zen-Marmor-Atrium',
    biomeLabel: 'PENTHOUSE ÜBER WOLKEN',
    theme,
    props,
    bounds: { minX: -24, maxX: 24, minZ: -24, maxZ: 24 },
    boxes,
    stairs,
    bombsites,
    callouts,
    lights,
    attackSpawns,
    defenseSpawns,
    waypoints,
  };
}
