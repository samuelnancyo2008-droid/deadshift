import type {
  BombsiteZone,
  CalloutZone,
  MapBox,
  MapDefinition,
  MapLight,
  ShootingTarget,
  StairSegment,
  SurfaceMaterial,
  Vec3,
  WaypointNode,
} from './types.js';
import {
  createAlpineSpireMap,
  createHavenCoastMap,
  createNeoShibuyaMap,
  createSkylineZenithMap,
  createSolarOasisMap,
} from './mapCatalog.js';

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
  penetrationMultiplier?: number
): MapBox {
  return {
    id,
    min: { x: minX, y: minY, z: minZ },
    max: { x: maxX, y: maxY, z: maxZ },
    material,
    color,
    tag,
    penetrationMultiplier,
  };
}

const CONCRETE_WALL = '#5e656d';
const CONCRETE_DARK = '#3d434a';
const CONCRETE_FLOOR = '#525860';
const CONCRETE_SLAB = '#697078';
const CONCRETE_PILLAR = '#707780';
const GRAVEL_YARD = '#4a4f54';
const WOOD_CRATE = '#6e563b';
const METAL_PLATE = '#4d5863';
const DRYWALL_PANEL = '#80878f';
const CONTAINER_RUST = '#7c432f';
const CONTAINER_NAVY = '#2d3f52';

/**
 * WERK 04 — Abandoned multi-story concrete building on a deserted industrial complex.
 * - Dark atmospheric evening/night lighting with high tactical visibility
 * - ZERO doors (open concrete doorways, columns, broken frames)
 * - 4 staircases (West Double-Flight + Mezzanine, Central Atrium Concrete, East Exterior Steel, North Defender Concrete)
 * - 2 vertically offset Bombsites: Site A (1st Floor Concrete Gallery, Y=4.4), Site B (Ground Floor Warehouse, Y=0.0)
 */
export function createWerk04Map(): MapDefinition {
  const boxes: MapBox[] = [];
  const stairs: StairSegment[] = [];

  // ---------------------------------------------------------------------------
  // 1. GROUND FLOORS & EXTERIOR COURTYARD (Y = -0.5 .. 0.0)
  // ---------------------------------------------------------------------------
  // Interior concrete slab
  boxes.push(box('g_floor_int', -22, -0.5, -17, 14, 0, 13, 'concrete', CONCRETE_FLOOR, 'floor'));
  // Exterior gravel courtyard (South, East, North)
  boxes.push(box('g_yard_south', -22, -0.5, 13, 24, 0, 24, 'gravel', GRAVEL_YARD, 'floor'));
  boxes.push(box('g_yard_east', 14, -0.5, -17, 24, 0, 13, 'gravel', GRAVEL_YARD, 'floor'));
  boxes.push(box('g_yard_north', -22, -0.5, -24, 24, 0, -17, 'concrete', '#3d4248', 'floor'));

  // ---------------------------------------------------------------------------
  // 2. COMPOUND PERIMETER WALLS (Solid concrete, Y = 0..9.2)
  // ---------------------------------------------------------------------------
  boxes.push(box('perim_west', -22.6, 0, -24.6, -22, 9.2, 24.6, 'concrete', CONCRETE_DARK, 'wall'));
  boxes.push(box('perim_east', 24, 0, -24.6, 24.6, 9.2, 24.6, 'concrete', CONCRETE_DARK, 'wall'));
  boxes.push(box('perim_south', -22.6, 0, 24, 24.6, 9.2, 24.6, 'concrete', CONCRETE_DARK, 'wall'));
  boxes.push(box('perim_north', -22.6, 0, -24.6, 24.6, 9.2, -24, 'concrete', CONCRETE_DARK, 'wall'));

  // ---------------------------------------------------------------------------
  // 3. BUILDING SHELL WALLS (ZERO DOORS — wide open concrete bays >= 3.5m)
  // ---------------------------------------------------------------------------
  // South Facade (Z = 12.6..13.2) — Ground floor openings:
  //   West Entry (-19..-14.5), Center Atrium (-4.5..+4.5), East Connector (+9..+13.5)
  boxes.push(box('sf_g_1', -22, 0, 12.6, -19, 4.0, 13.2, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sf_g_2', -14.5, 0, 12.6, -4.5, 4.0, 13.2, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sf_g_3', 4.5, 0, 12.6, 9.0, 4.0, 13.2, 'concrete', CONCRETE_WALL, 'wall'));
  // South Facade 1st Floor (Y = 4.4..8.6) — Open broken window bays + knee parapet
  boxes.push(box('sf_1_parapet', -22, 4.4, 12.6, 14, 5.55, 13.2, 'concrete', CONCRETE_WALL, 'railing'));
  boxes.push(box('sf_1_p1', -22, 5.55, 12.6, -18, 8.6, 13.2, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sf_1_p2', -12, 5.55, 12.6, -8, 8.6, 13.2, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sf_1_p3', -2, 5.55, 12.6, 2, 8.6, 13.2, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sf_1_p4', 8, 5.55, 12.6, 14, 8.6, 13.2, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sf_1_header', -22, 7.8, 12.6, 14, 8.8, 13.2, 'concrete', CONCRETE_DARK, 'trim'));

  // North Facade (Z = -17.4..-16.8) — Ground floor openings:
  //   West Defender Corridor (-19..-14.5), North Stair Entry (-12..-8.5), Site B North Entry (+4..+11.5)
  boxes.push(box('nf_g_1', -22, 0, -17.4, -19, 4.0, -16.8, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('nf_g_2', -14.5, 0, -17.4, -12.3, 4.0, -16.8, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('nf_g_3', -8.2, 0, -17.4, 4.0, 4.0, -16.8, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('nf_g_4', 11.5, 0, -17.4, 14.0, 4.0, -16.8, 'concrete', CONCRETE_WALL, 'wall'));
  // North Facade 1st Floor (Y = 4.4..8.8)
  boxes.push(box('nf_1_full', -22, 4.4, -17.4, 14, 8.8, -16.8, 'concrete', CONCRETE_WALL, 'wall'));

  // East Building Wall (X = 13.6..14.2) — Ground floor openings:
  //   Site B East Loading Bay (Z: -14.5..-8.5), Mid East Archway (Z: +2.5..+7.5)
  boxes.push(box('ef_g_1', 13.6, 0, -17, 14.2, 4.0, -14.5, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('ef_g_2', 13.6, 0, -8.5, 14.2, 4.0, 2.5, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('ef_g_3', 13.6, 0, 7.5, 14.2, 4.0, 13.0, 'concrete', CONCRETE_WALL, 'wall'));
  // East Building Wall 1st Floor (Y = 4.4..8.8) — Open wide archway onto Exterior Steel Catwalk (Z: -10..-4.2)
  boxes.push(box('ef_1_1', 13.6, 4.4, -17, 14.2, 8.8, -10.2, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('ef_1_2', 13.6, 4.4, -4.0, 14.2, 8.8, 3.0, 'concrete', CONCRETE_WALL, 'wall'));
  // Open broken window overlooking East Courtyard at Z: 3..9
  boxes.push(box('ef_1_parapet', 13.6, 4.4, 3.0, 14.2, 5.55, 9.0, 'concrete', CONCRETE_WALL, 'railing'));
  boxes.push(box('ef_1_3', 13.6, 4.4, 9.0, 14.2, 8.8, 13.0, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('ef_1_head', 13.6, 7.8, -10.2, 14.2, 8.8, 9.0, 'concrete', CONCRETE_DARK, 'trim'));

  // Partial Roof Beams & Slabs (Y = 8.6..9.1) leaving dramatic industrial skylight gap over Atrium
  boxes.push(box('roof_west', -22.2, 8.6, -17.4, -5.5, 9.1, 13.2, 'concrete', CONCRETE_DARK, 'floor'));
  boxes.push(box('roof_east', 5.5, 8.6, -17.4, 14.2, 9.1, 13.2, 'concrete', CONCRETE_DARK, 'floor'));
  boxes.push(box('roof_north', -5.5, 8.6, -17.4, 5.5, 9.1, -6.5, 'concrete', CONCRETE_DARK, 'floor'));
  boxes.push(box('roof_south', -5.5, 8.6, 6.5, 5.5, 9.1, 13.2, 'concrete', CONCRETE_DARK, 'floor'));
  // Exposed steel skylight girders
  boxes.push(box('beam_1', -5.5, 8.65, -3.0, 5.5, 9.0, -2.5, 'metal', '#434b54', 'trim'));
  boxes.push(box('beam_2', -5.5, 8.65, 2.0, 5.5, 9.0, 2.5, 'metal', '#434b54', 'trim'));

  // ---------------------------------------------------------------------------
  // 4. FIRST FLOOR SLABS (Y = 4.0..4.4) — Clean cutouts for all 4 staircases & Atrium
  // ---------------------------------------------------------------------------
  // South Upper Gallery & Balcony (connects West Stair top Z=8 across to East Catwalk)
  boxes.push(box('f1_south', -22, 4.0, 8.0, 14, 4.4, 13.0, 'concrete', CONCRETE_SLAB, 'floor'));
  // Site A Main Concrete Gallery (clean stairwell cutout X=-13.85 alongside West Stair 1B so head never clips ceiling!)
  boxes.push(box('f1_site_a', -13.85, 4.0, -8.5, -5.5, 4.4, 8.0, 'concrete', CONCRETE_SLAB, 'floor'));
  // Site A West-North Back Deck (behind West Stair & beside North Stair)
  boxes.push(box('f1_nw_deck', -22, 4.0, -17.0, -12.5, 4.4, -3.5, 'concrete', CONCRETE_SLAB, 'floor'));
  // Upper Central & East Bridge (receives Central Atrium Stair at Z=-4.0, clean clearance X=-7.8 beside North Stair!)
  boxes.push(box('f1_mid_bridge', -7.8, 4.0, -11.0, 14.0, 4.4, -4.0, 'concrete', CONCRETE_SLAB, 'floor'));
  // East Interior Catwalk (links f1_mid_bridge Z=-4 to f1_south Z=+8)
  boxes.push(box('f1_east_catwalk', 5.5, 4.0, -4.0, 14.0, 4.4, 8.0, 'concrete', CONCRETE_SLAB, 'floor'));
  // Exterior Steel Landing at top of East Steel Stairs
  boxes.push(box('f1_ext_steel', 14.0, 4.15, -10.5, 19.2, 4.4, -4.0, 'steel_stairs', '#4c5864', 'floor'));

  // Safety Parapets / Waist-High Railings on 1st Floor edges (crouch behind, lean/peek over!)
  // West Stairwell Gallery Guardrail (prevents falling from Site A into West Stairwell while keeping full headroom on stair!)
  boxes.push(box('rail_west_stair_a', -13.85, 4.4, -3.5, -13.55, 5.45, 7.5, 'concrete', CONCRETE_PILLAR, 'railing'));
  // North Stairwell East Cheek Wall (keeps climbers cleanly inside North Stairwell without drifting under f1_mid_bridge!)
  boxes.push(box('wall_north_stair_e', -8.25, 0.0, -16.8, -7.95, 4.0, -11.0, 'concrete', CONCRETE_WALL, 'wall'));
  // Atrium West Parapet (on Site A edge, open gap at Z: 2.5..5.5 for drop/vault)
  boxes.push(box('rail_a_east1', -5.8, 4.4, -4.0, -5.5, 5.45, 2.5, 'concrete', CONCRETE_PILLAR, 'railing'));
  // Atrium East Parapet (overlooking Atrium from East Catwalk)
  boxes.push(box('rail_e_west1', 5.5, 4.4, -4.0, 5.8, 5.45, 8.0, 'concrete', CONCRETE_PILLAR, 'railing'));
  // Atrium South & North Bridge Parapets (waist-high cover around Atrium pit, open at Central Stair X: -2.45..2.45!)
  boxes.push(box('rail_atrium_s', -5.5, 4.4, 8.0, 5.5, 5.45, 8.3, 'concrete', CONCRETE_PILLAR, 'railing'));
  boxes.push(box('rail_bridge_sw', -5.5, 4.4, -4.3, -2.45, 5.45, -4.0, 'concrete', CONCRETE_PILLAR, 'railing'));
  boxes.push(box('rail_bridge_se', 2.45, 4.4, -4.3, 5.5, 5.45, -4.0, 'concrete', CONCRETE_PILLAR, 'railing'));
  // North Bridge Parapet overlooking Site B below (Z = -11.0, gap at X: 5.5..8.5 for tactical drop into B!)
  boxes.push(box('rail_b_over1', -5.5, 4.4, -11.0, 5.5, 5.45, -10.7, 'concrete', CONCRETE_PILLAR, 'railing'));
  boxes.push(box('rail_b_over2', 8.5, 4.4, -11.0, 13.6, 5.45, -10.7, 'concrete', CONCRETE_PILLAR, 'railing'));
  // Exterior Steel Catwalk Railings
  boxes.push(box('rail_ext_e', 18.9, 4.4, -10.5, 19.2, 5.5, -4.0, 'metal', '#576470', 'railing'));
  boxes.push(box('rail_ext_n', 14.0, 4.4, -10.5, 19.2, 5.5, -10.2, 'metal', '#576470', 'railing'));
  // West Stair Mezzanine Landing (Y = 1.9..2.2) + North Safety Railing
  boxes.push(box('st_west_mezz', -22.0, 1.9, -3.5, -14.2, 2.2, 1.0, 'concrete', CONCRETE_SLAB, 'floor'));
  boxes.push(box('rail_mezz_n', -22.0, 2.2, -3.5, -14.2, 3.25, -3.2, 'concrete', CONCRETE_PILLAR, 'railing'));
  // Divider wall between West Stair Flights 1A & 1B (gives awesome stair-peeking cover!)
  boxes.push(box('st_west_div', -18.5, 0, 1.0, -17.6, 5.4, 8.0, 'concrete', CONCRETE_WALL, 'wall'));

  // ---------------------------------------------------------------------------
  // 5. FOUR STAIRCASES ("viele Treppen" — multi-level vertical combat!)
  // ---------------------------------------------------------------------------
  // Stair 1A: West Stairwell Lower Flight (Y: 0 -> 2.2, ascending North Z: 8 -> 1)
  stairs.push({
    id: 'stair_west_1a',
    axis: 'z',
    ascendDir: -1,
    minX: -21.8,
    maxX: -18.5,
    minZ: 1.0,
    maxZ: 8.0,
    yStart: 0.0,
    yEnd: 2.2,
    steps: 12,
    material: 'concrete',
    color: '#575e66',
  });
  // Stair 1B: West Stairwell Upper Flight (Y: 2.2 -> 4.4, ascending South Z: 1 -> 8)
  stairs.push({
    id: 'stair_west_1b',
    axis: 'z',
    ascendDir: 1,
    minX: -17.6,
    maxX: -14.3,
    minZ: 1.0,
    maxZ: 8.0,
    yStart: 2.2,
    yEnd: 4.4,
    steps: 12,
    material: 'concrete',
    color: '#575e66',
  });
  // Stair 2: Central Atrium Grand Concrete Staircase (Y: 0 -> 4.4, ascending North Z: 5.5 -> -4.0)
  stairs.push({
    id: 'stair_atrium_center',
    axis: 'z',
    ascendDir: -1,
    minX: -2.4,
    maxX: 2.4,
    minZ: -4.0,
    maxZ: 5.5,
    yStart: 0.0,
    yEnd: 4.4,
    steps: 22,
    material: 'concrete',
    color: '#5b636b',
  });
  // Stair 3: Exterior East Industrial Steel Staircase (Y: 0 -> 4.4, ascending North Z: 5.5 -> -4.0)
  stairs.push({
    id: 'stair_east_steel',
    axis: 'z',
    ascendDir: -1,
    minX: 15.0,
    maxX: 18.6,
    minZ: -4.0,
    maxZ: 5.5,
    yStart: 0.0,
    yEnd: 4.4,
    steps: 22,
    material: 'steel_stairs',
    color: '#505e6b',
  });
  // Stair 4: North Defender Concrete Staircase (Y: 0 -> 4.4, ascending South Z: -16.8 -> -8.5)
  stairs.push({
    id: 'stair_north_def',
    axis: 'z',
    ascendDir: 1,
    minX: -12.2,
    maxX: -8.3,
    minZ: -16.8,
    maxZ: -8.5,
    yStart: 0.0,
    yEnd: 4.4,
    steps: 20,
    material: 'concrete',
    color: '#555d65',
  });

  // ---------------------------------------------------------------------------
  // 6. INTERIOR PARTITION WALLS, PILLARS & TACTICAL WALLBANG COVER
  // ---------------------------------------------------------------------------
  // Ground Floor: Separate West Hallway from Central Atrium (wide open arches, ZERO doors)
  boxes.push(box('g_int_w1', -14.2, 0, -17.0, -13.7, 4.0, -11.0, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('g_int_w2', -14.2, 0, -6.5, -13.7, 4.0, 8.0, 'concrete', CONCRETE_WALL, 'wall'));
  // Ground Floor: Partial concrete wall framing Site B (West side of B at X = 2.5, wide openings North & South)
  boxes.push(box('g_int_b1', 2.4, 0, -12.5, 3.0, 4.0, -6.5, 'concrete', CONCRETE_WALL, 'wall'));
  // Structural concrete pillars in Atrium & Site B
  boxes.push(box('pil_at_sw', -6.8, 0, 4.5, -5.6, 4.0, 5.7, 'concrete', CONCRETE_PILLAR, 'pillar'));
  boxes.push(box('pil_at_se', 5.6, 0, 4.5, 6.8, 4.0, 5.7, 'concrete', CONCRETE_PILLAR, 'pillar'));
  boxes.push(box('pil_b_c', 7.2, 0, -11.5, 8.4, 4.0, -10.3, 'concrete', CONCRETE_PILLAR, 'pillar'));
  boxes.push(box('pil_w_mid', -18.5, 0, -9.5, -17.3, 4.0, -8.3, 'concrete', CONCRETE_PILLAR, 'pillar'));

  // Site B Wallbang Cover (Wood Crates & Sheet Metal — penetrable!)
  boxes.push(box('cov_b_crate1', 5.0, 0, -13.5, 6.6, 1.55, -11.9, 'wood', WOOD_CRATE, 'crate', 0.62));
  boxes.push(box('cov_b_crate2', 9.6, 0, -9.2, 11.4, 1.65, -7.6, 'wood', WOOD_CRATE, 'crate', 0.62));
  boxes.push(box('cov_b_metal', 4.4, 0, -7.5, 6.4, 1.45, -7.25, 'metal', METAL_PLATE, 'metal_plate', 0.5));
  // Atrium Ground Wallbang Crates & Drywall
  boxes.push(box('cov_at_crate', -9.2, 0, 7.6, -7.4, 1.45, 9.2, 'wood', WOOD_CRATE, 'crate', 0.62));
  boxes.push(box('cov_at_drywall', 6.5, 0, -2.5, 11.5, 2.6, -2.25, 'drywall', DRYWALL_PANEL, 'drywall', 0.72));

  // 1st Floor: Site A Structural Pillars & Wallbang Cover (Y = 4.4..)
  boxes.push(box('pil_a_1', -11.4, 4.4, -3.2, -10.2, 8.6, -2.0, 'concrete', CONCRETE_PILLAR, 'pillar'));
  boxes.push(box('pil_a_2', -8.0, 4.4, 2.4, -6.8, 8.6, 3.6, 'concrete', CONCRETE_PILLAR, 'pillar'));
  // Site A Wallbang Cover (Crates + Drywall Office Partition)
  boxes.push(box('cov_a_crate1', -12.6, 4.4, -1.2, -11.0, 5.95, 0.4, 'wood', WOOD_CRATE, 'crate', 0.62));
  boxes.push(box('cov_a_crate2', -8.8, 4.4, -6.4, -7.2, 5.85, -4.8, 'wood', WOOD_CRATE, 'crate', 0.62));
  boxes.push(box('cov_a_drywall', -13.45, 4.4, 3.6, -10.2, 7.0, 3.85, 'drywall', DRYWALL_PANEL, 'drywall', 0.72));
  // 1st Floor East Catwalk Cover
  boxes.push(box('cov_cat_metal', 8.5, 4.4, 1.0, 10.6, 5.8, 1.25, 'metal', METAL_PLATE, 'metal_plate', 0.5));
  boxes.push(box('cov_cat_crate', 1.5, 4.4, -9.8, 3.2, 5.85, -8.2, 'wood', WOOD_CRATE, 'crate', 0.62));

  // ---------------------------------------------------------------------------
  // 7. COURTYARD INDUSTRIAL COVER (Shipping Containers, Jersey Barriers, Crates)
  // ---------------------------------------------------------------------------
  // South Courtyard (prevents spawn sniping from 1st floor windows)
  boxes.push(box('cont_s1', -12.5, 0, 16.5, -5.5, 2.75, 19.1, 'concrete', CONTAINER_RUST, 'container'));
  boxes.push(box('cont_s2', 4.0, 0, 16.2, 11.2, 2.75, 18.8, 'concrete', CONTAINER_NAVY, 'container'));
  boxes.push(box('barr_s_mid', -2.2, 0, 15.6, 1.8, 1.25, 16.4, 'concrete', CONCRETE_PILLAR, 'railing'));
  boxes.push(box('crate_s_west', -18.5, 0, 16.2, -16.8, 1.5, 17.8, 'wood', WOOD_CRATE, 'crate', 0.62));
  // East Industrial Alley Cover
  boxes.push(box('cont_e1', 19.6, 0, 7.5, 22.2, 2.75, 14.5, 'concrete', CONTAINER_RUST, 'container'));
  boxes.push(box('barr_e1', 17.4, 0, 8.8, 19.5, 1.25, 9.5, 'concrete', CONCRETE_PILLAR, 'railing'));
  boxes.push(box('crate_e_north', 19.6, 0, -13.5, 21.6, 1.7, -11.5, 'wood', WOOD_CRATE, 'crate', 0.62));
  boxes.push(box('metal_e_mid', 20.0, 0, -2.5, 20.3, 1.55, 0.5, 'metal', METAL_PLATE, 'metal_plate', 0.5));
  // North Defender Yard Cover
  boxes.push(box('barr_n1', -4.5, 0, -20.2, 1.5, 1.35, -19.5, 'concrete', CONCRETE_PILLAR, 'railing'));
  boxes.push(box('crate_n_e', 14.8, 0, -21.2, 17.0, 1.65, -19.4, 'wood', WOOD_CRATE, 'crate', 0.62));

  // ---------------------------------------------------------------------------
  // 8. BOMBSITES (Site A = 1st Floor, Site B = Ground Floor)
  // ---------------------------------------------------------------------------
  const bombsites: BombsiteZone[] = [
    {
      id: 'A',
      label: 'SITE A — Beton-Galerie (1. OG)',
      floor: 1,
      min: { x: -13.8, y: 4.3, z: -7.8 },
      max: { x: -5.8, y: 7.5, z: 2.8 },
      center: { x: -9.6, y: 4.4, z: -2.2 },
    },
    {
      id: 'B',
      label: 'SITE B — Lagerhalle (EG)',
      floor: 0,
      min: { x: 3.4, y: -0.1, z: -16.0 },
      max: { x: 13.0, y: 3.5, z: -6.5 },
      center: { x: 8.2, y: 0.0, z: -11.2 },
    },
  ];

  // ---------------------------------------------------------------------------
  // 9. TACTICAL CALLOUT ZONES
  // ---------------------------------------------------------------------------
  const callouts: CalloutZone[] = [
    { name: 'Site A — Galerie (1. OG)', floor: 1, min: { x: -14.5, y: 3.8, z: -9 }, max: { x: -5.5, y: 9, z: 4 } },
    { name: 'Nord-Deck A (1. OG)', floor: 1, min: { x: -22, y: 3.8, z: -17 }, max: { x: -12.5, y: 9, z: -3.5 } },
    { name: 'Obere Brücke / Mid (1. OG)', floor: 1, min: { x: -8, y: 3.8, z: -11.5 }, max: { x: 14, y: 9, z: -3.8 } },
    { name: 'Ost-Catwalk (1. OG)', floor: 1, min: { x: 5.5, y: 3.8, z: -4 }, max: { x: 19.5, y: 9, z: 8 } },
    { name: 'Süd-Balkon (1. OG)', floor: 1, min: { x: -22, y: 3.8, z: 8 }, max: { x: 14, y: 9, z: 13.5 } },
    { name: 'Treppenhaus West', floor: 0, min: { x: -22, y: 0, z: -3.5 }, max: { x: -14, y: 4.3, z: 8.5 } },
    { name: 'Atrium-Haupttreppe', floor: 0, min: { x: -4.5, y: 0, z: -4.5 }, max: { x: 4.5, y: 4.3, z: 6.5 } },
    { name: 'Stahltreppe Ost', floor: 0, min: { x: 14.5, y: 0, z: -4.5 }, max: { x: 19.2, y: 4.3, z: 6.5 } },
    { name: 'Nord-Treppe', floor: 0, min: { x: -12.8, y: 0, z: -17 }, max: { x: -8, y: 4.3, z: -8 } },
    { name: 'Site B — Lagerhalle (EG)', floor: 0, min: { x: 2.8, y: 0, z: -17 }, max: { x: 13.8, y: 3.9, z: -5.5 } },
    { name: 'Zentrales Atrium (EG)', floor: 0, min: { x: -13.5, y: 0, z: -6 }, max: { x: 13.5, y: 3.9, z: 12.8 } },
    { name: 'West-Korridor (EG)', floor: 0, min: { x: -22, y: 0, z: -17 }, max: { x: -13.8, y: 3.9, z: -3.5 } },
    { name: 'Werkhof Süd (Attack)', floor: 0, min: { x: -22, y: 0, z: 13 }, max: { x: 24, y: 9, z: 24 } },
    { name: 'Container-Gasse Ost', floor: 0, min: { x: 14, y: 0, z: -17 }, max: { x: 24, y: 9, z: 13 } },
    { name: 'Laderampe Nord (Defense)', floor: 0, min: { x: -22, y: 0, z: -24 }, max: { x: 24, y: 9, z: -17 } },
  ];

  // ---------------------------------------------------------------------------
  // 10. LIGHTING (Dark abandoned concrete atmosphere + crisp tactical visibility)
  // ---------------------------------------------------------------------------
  const lights: MapLight[] = [
    // Site A bright warm construction floodlights (1st Floor)
    { pos: { x: -10.0, y: 7.8, z: -2.0 }, color: '#ffcf8c', intensity: 36, distance: 26, kind: 'floodlight' },
    { pos: { x: -15.5, y: 7.5, z: -9.0 }, color: '#b7d4ec', intensity: 22, distance: 20, kind: 'fluorescent' },
    // Site B bright warm industrial floodlights (Ground Floor)
    { pos: { x: 8.5, y: 3.6, z: -11.5 }, color: '#ffd296', intensity: 34, distance: 24, kind: 'floodlight' },
    { pos: { x: 8.0, y: 7.6, z: -13.0 }, color: '#c4def5', intensity: 24, distance: 22, kind: 'fluorescent' },
    // Central Atrium skylight & stairwell cool lamps
    { pos: { x: 0.0, y: 8.0, z: 1.0 }, color: '#bcd6f0', intensity: 34, distance: 28, kind: 'moon' },
    { pos: { x: 0.0, y: 3.5, z: 9.0 }, color: '#cfe0f0', intensity: 22, distance: 20, kind: 'fluorescent' },
    // Stairwell safety lights (high readability on stairs!)
    { pos: { x: -18.0, y: 5.0, z: -1.0 }, color: '#ffaa5e', intensity: 24, distance: 18, kind: 'emergency' },
    { pos: { x: -10.2, y: 5.5, z: -12.5 }, color: '#c8ddf0', intensity: 22, distance: 18, kind: 'fluorescent' },
    { pos: { x: 16.8, y: 5.8, z: -1.0 }, color: '#ffd08f', intensity: 28, distance: 22, kind: 'floodlight' },
    // Upper East Catwalk & South Balcony
    { pos: { x: 9.5, y: 7.8, z: 2.0 }, color: '#c8def2', intensity: 24, distance: 22, kind: 'fluorescent' },
    { pos: { x: -6.0, y: 7.6, z: 10.5 }, color: '#c4daf0', intensity: 22, distance: 20, kind: 'fluorescent' },
    // Exterior Courtyard Floodlights (Moonlit + Yard Poles)
    { pos: { x: 0.0, y: 8.5, z: 19.5 }, color: '#c8dcf2', intensity: 36, distance: 32, kind: 'moon' },
    { pos: { x: 19.5, y: 7.5, z: -12.0 }, color: '#cfe0f4', intensity: 30, distance: 26, kind: 'floodlight' },
    { pos: { x: 0.0, y: 7.8, z: -20.5 }, color: '#c8dcf2', intensity: 32, distance: 28, kind: 'moon' },
    { pos: { x: -18.0, y: 3.5, z: -11.5 }, color: '#e89048', intensity: 18, distance: 16, kind: 'emergency', flicker: true },
    { pos: { x: 8.2, y: 3.6, z: -11.2 }, color: '#cdd8e3', intensity: 20, distance: 18, kind: 'fluorescent', flicker: true },
  ];

  // ---------------------------------------------------------------------------
  // 11. SPAWN POINTS (3v3)
  // ---------------------------------------------------------------------------
  const attackSpawns = [
    { pos: { x: -4.0, y: 0, z: 21.8 }, yaw: 0 },
    { pos: { x: 0.0, y: 0, z: 22.0 }, yaw: 0 },
    { pos: { x: 4.0, y: 0, z: 21.8 }, yaw: 0 },
  ];
  const defenseSpawns = [
    { pos: { x: -4.5, y: 0, z: -21.6 }, yaw: Math.PI },
    { pos: { x: 0.5, y: 0, z: -21.8 }, yaw: Math.PI },
    { pos: { x: 5.5, y: 0, z: -21.6 }, yaw: Math.PI },
  ];

  // ---------------------------------------------------------------------------
  // 12. 3D WAYPOINT GRAPH FOR TACTICAL BOT NAVIGATION (All 4 stairs + 2 floors, 100% obstacle-free edges!)
  // ---------------------------------------------------------------------------
  const rawNodes: Array<Omit<WaypointNode, 'neighbors'>> = [
    // South Courtyard (Attack) — clean lanes around barr_s_mid & crate_s_west
    { id: 'atk_mid', pos: { x: 0, y: 0, z: 20.5 }, floor: 0, tags: ['attack_spawn'] },
    { id: 'atk_mid_w', pos: { x: -3.6, y: 0, z: 16.0 }, floor: 0, tags: ['mid'] },
    { id: 'atk_mid_e', pos: { x: 2.9, y: 0, z: 16.0 }, floor: 0, tags: ['mid'] },
    { id: 'atk_west', pos: { x: -15.6, y: 0, z: 20.0 }, floor: 0, tags: ['attack_spawn'] },
    { id: 'atk_east', pos: { x: 15.6, y: 0, z: 20.0 }, floor: 0, tags: ['attack_spawn'] },
    { id: 'south_w_entry', pos: { x: -15.8, y: 0, z: 11.8 }, floor: 0 },
    { id: 'south_c_entry', pos: { x: 0, y: 0, z: 11.5 }, floor: 0, tags: ['mid'] },
    { id: 'south_e_entry', pos: { x: 11.2, y: 0, z: 11.5 }, floor: 0 },
    // Ground Interior Atrium & Corridors
    { id: 'atrium_s', pos: { x: 0, y: 0, z: 7.2 }, floor: 0, tags: ['mid'] },
    { id: 'atrium_w', pos: { x: -10.6, y: 0, z: 6.5 }, floor: 0 },
    { id: 'atrium_e', pos: { x: 12.4, y: 0, z: 5.0 }, floor: 0 },
    { id: 'atrium_e_n', pos: { x: 12.4, y: 0, z: -5.3 }, floor: 0 },
    { id: 'atrium_ne', pos: { x: 3.7, y: 0, z: -5.3 }, floor: 0 },
    { id: 'atrium_nw', pos: { x: -5.5, y: 0, z: -5.5 }, floor: 0 },
    { id: 'west_arch', pos: { x: -15.5, y: 0, z: -8.8 }, floor: 0, tags: ['flank'] },
    // West Stairwell (Ground -> Mezzanine -> 1st Floor)
    { id: 'st_w_bot', pos: { x: -20.1, y: 0, z: 8.8 }, floor: 0, tags: ['stairs'] },
    { id: 'st_w_mid1', pos: { x: -20.1, y: 1.1, z: 4.5 }, floor: 0, tags: ['stairs'] },
    { id: 'st_w_mezz1', pos: { x: -20.0, y: 2.2, z: -1.0 }, floor: 0, tags: ['stairs'] },
    { id: 'st_w_mezz2', pos: { x: -16.0, y: 2.2, z: -1.0 }, floor: 0, tags: ['stairs'] },
    { id: 'st_w_mid2', pos: { x: -16.0, y: 3.3, z: 4.5 }, floor: 1, tags: ['stairs'] },
    { id: 'st_w_top', pos: { x: -16.0, y: 4.4, z: 9.5 }, floor: 1, tags: ['stairs'] },
    // Central Atrium Stairs (Ground -> 1st Floor)
    { id: 'st_c_bot', pos: { x: 0, y: 0, z: 6.0 }, floor: 0, tags: ['stairs', 'mid'] },
    { id: 'st_c_mid', pos: { x: 0, y: 2.2, z: 0.75 }, floor: 0, tags: ['stairs', 'mid'] },
    { id: 'st_c_top', pos: { x: 0, y: 4.4, z: -5.2 }, floor: 1, tags: ['stairs', 'mid'] },
    // East Alley & Exterior Steel Stairs
    { id: 'yard_e_s', pos: { x: 15.8, y: 0, z: 12.0 }, floor: 0, tags: ['flank'] },
    { id: 'yard_e_mid', pos: { x: 15.8, y: 0, z: 6.2 }, floor: 0, tags: ['flank'] },
    { id: 'yard_e_lane', pos: { x: 21.8, y: 0, z: 1.5 }, floor: 0, tags: ['flank'] },
    { id: 'yard_e_n', pos: { x: 18.0, y: 0, z: -11.5 }, floor: 0, tags: ['flank'] },
    { id: 'st_e_mid', pos: { x: 16.8, y: 2.2, z: 0.75 }, floor: 0, tags: ['stairs'] },
    { id: 'st_e_top', pos: { x: 16.8, y: 4.4, z: -6.8 }, floor: 1, tags: ['stairs'] },
    // Ground West Hallway & North Defender Spawn (clean lane around barr_n1)
    { id: 'west_hall_n', pos: { x: -16.5, y: 0, z: -13.5 }, floor: 0, tags: ['flank'] },
    { id: 'def_west', pos: { x: -16.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
    { id: 'def_n_gap', pos: { x: -5.8, y: 0, z: -21.2 }, floor: 0, tags: ['defense_spawn'] },
    { id: 'def_mid', pos: { x: 0, y: 0, z: -21.2 }, floor: 0, tags: ['defense_spawn'] },
    { id: 'def_east', pos: { x: 8.5, y: 0, z: -20.5 }, floor: 0, tags: ['defense_spawn'] },
    { id: 'def_ne_corner', pos: { x: 18.0, y: 0, z: -18.3 }, floor: 0, tags: ['flank'] },
    // North Defender Stairs (Ground -> Site A)
    { id: 'st_n_bot', pos: { x: -10.2, y: 0, z: -18.0 }, floor: 0, tags: ['stairs'] },
    { id: 'st_n_mid', pos: { x: -10.2, y: 2.2, z: -12.6 }, floor: 0, tags: ['stairs'] },
    { id: 'st_n_top', pos: { x: -9.6, y: 4.4, z: -7.4 }, floor: 1, tags: ['stairs', 'site_a'] },
    // Site B (Ground Floor)
    { id: 'site_b_s', pos: { x: 3.7, y: 0, z: -10.2 }, floor: 0, tags: ['site_b'] },
    { id: 'site_b_w', pos: { x: 4.0, y: 0, z: -14.8 }, floor: 0, tags: ['site_b', 'cover'] },
    { id: 'site_b_c', pos: { x: 8.5, y: 0, z: -14.8 }, floor: 0, tags: ['site_b'] },
    { id: 'site_b_e', pos: { x: 12.4, y: 0, z: -11.5 }, floor: 0, tags: ['site_b'] },
    // 1st Floor: Site A, Upper Bridge, East Catwalk, South Balcony
    { id: 'balc_sw', pos: { x: -9.5, y: 4.4, z: 10.2 }, floor: 1 },
    { id: 'balc_sc', pos: { x: 0, y: 4.4, z: 10.2 }, floor: 1 },
    { id: 'balc_se', pos: { x: 11.4, y: 4.4, z: 10.2 }, floor: 1 },
    { id: 'site_a_s', pos: { x: -9.4, y: 4.4, z: 5.5 }, floor: 1, tags: ['site_a'] },
    { id: 'site_a_c', pos: { x: -9.4, y: 4.4, z: -1.8 }, floor: 1, tags: ['site_a'] },
    { id: 'site_a_nw', pos: { x: -16.5, y: 4.4, z: -7.4 }, floor: 1, tags: ['site_a', 'cover'] },
    { id: 'bridge_w', pos: { x: -6.0, y: 4.4, z: -7.2 }, floor: 1, tags: ['site_a', 'mid'] },
    { id: 'bridge_e', pos: { x: 11.4, y: 4.4, z: -6.8 }, floor: 1, tags: ['mid'] },
    { id: 'catwalk_mid', pos: { x: 11.8, y: 4.4, z: 1.2 }, floor: 1, tags: ['cover'] },
  ];

  const edges: Array<[string, string]> = [
    // South Courtyard
    ['atk_mid', 'atk_west'],
    ['atk_mid', 'atk_east'],
    ['atk_mid', 'atk_mid_w'],
    ['atk_mid', 'atk_mid_e'],
    ['atk_mid_w', 'south_c_entry'],
    ['atk_mid_e', 'south_c_entry'],
    ['atk_west', 'south_w_entry'],
    ['atk_east', 'yard_e_s'],
    ['atk_east', 'south_e_entry'],
    ['south_c_entry', 'atrium_s'],
    ['south_c_entry', 'south_e_entry'],
    ['south_e_entry', 'atrium_e'],
    ['south_w_entry', 'st_w_bot'],
    // West Stairwell Climb
    ['st_w_bot', 'st_w_mid1'],
    ['st_w_mid1', 'st_w_mezz1'],
    ['st_w_mezz1', 'st_w_mezz2'],
    ['st_w_mezz2', 'st_w_mid2'],
    ['st_w_mid2', 'st_w_top'],
    ['st_w_top', 'balc_sw'],
    // Atrium Ground
    ['atrium_s', 'st_c_bot'],
    ['atrium_s', 'atrium_w'],
    ['atrium_s', 'atrium_e'],
    ['atrium_w', 'atrium_nw'],
    ['atrium_nw', 'west_arch'],
    ['west_arch', 'west_hall_n'],
    ['atrium_nw', 'atrium_ne'],
    ['atrium_ne', 'atrium_e_n'],
    ['atrium_e', 'atrium_e_n'],
    ['atrium_e', 'yard_e_mid'],
    ['atrium_ne', 'site_b_s'],
    ['site_b_s', 'site_b_w'],
    ['atrium_e_n', 'site_b_e'],
    // Central Stair Climb
    ['st_c_bot', 'st_c_mid'],
    ['st_c_mid', 'st_c_top'],
    ['st_c_top', 'bridge_w'],
    ['st_c_top', 'bridge_e'],
    // East Alley & Steel Stairs
    ['yard_e_s', 'yard_e_mid'],
    ['yard_e_mid', 'st_e_mid'],
    ['yard_e_mid', 'yard_e_lane'],
    ['yard_e_lane', 'yard_e_n'],
    ['yard_e_n', 'site_b_e'],
    ['yard_e_n', 'def_ne_corner'],
    ['def_ne_corner', 'def_east'],
    ['st_e_mid', 'st_e_top'],
    ['st_e_top', 'bridge_e'],
    // Site B & North Defender Spawn
    ['site_b_w', 'site_b_c'],
    ['site_b_c', 'site_b_e'],
    ['site_b_c', 'def_east'],
    ['def_east', 'def_mid'],
    ['def_mid', 'def_n_gap'],
    ['def_n_gap', 'st_n_bot'],
    ['def_n_gap', 'def_west'],
    ['def_west', 'west_hall_n'],
    ['def_west', 'st_n_bot'],
    // North Defender Stairs Climb -> Site A
    ['st_n_bot', 'st_n_mid'],
    ['st_n_mid', 'st_n_top'],
    ['st_n_top', 'site_a_c'],
    ['st_n_top', 'bridge_w'],
    ['st_n_top', 'site_a_nw'],
    // 1st Floor Interconnects
    ['balc_sw', 'site_a_s'],
    ['balc_sw', 'balc_sc'],
    ['balc_sc', 'balc_se'],
    ['balc_se', 'catwalk_mid'],
    ['catwalk_mid', 'bridge_e'],
    ['site_a_s', 'site_a_c'],
  ];

  const neighborMap = new Map<string, Set<string>>();
  for (const n of rawNodes) neighborMap.set(n.id, new Set());
  for (const [a, b] of edges) {
    neighborMap.get(a)?.add(b);
    neighborMap.get(b)?.add(a);
  }

  const waypoints: WaypointNode[] = rawNodes.map((n) => ({
    ...n,
    neighbors: Array.from(neighborMap.get(n.id) ?? []),
  }));

  return {
    id: 'werk_04',
    name: 'WERK 04',
    subtitle: 'Golden-Hour Industriekomplex · 2 Etagen · 4 Treppen · Offenes Atrium',
    biomeLabel: 'GOLDEN-HOUR INDUSTRIE',
    theme: {
      skyZenith: '#2c3a4a',
      skyHorizon: '#947762',
      skyGround: '#615247',
      sunColor: '#e8cfb2',
      sunDir: { x: 0.62, y: 0.44, z: 0.58 },
      sunIntensity: 2.55,
      hemiSky: '#7d8fa1',
      hemiGround: '#2f2b27',
      hemiIntensity: 1.0,
      bounceColor: '#a68262',
      bounceIntensity: 0.42,
      fogColor: '#7a6f67',
      fogDensity: 0.005,
      cloudColor: '#b8b0a8',
      cloudCoverage: 0.58,
      vista: 'golden_industrial',
      accentPrimary: '#9e5c2e',
      accentSecondary: '#476175',
      archStyle: 'industrial_ruhr',
      plinthColor: '#23282e',
      trimColor: '#3a414a',
      soffitColor: '#1b2026',
      shadowColor: '#1d242e',
      wallSurface: 'industrial_formwork',
      floorSurface: 'concrete_floor',
    },
    props: [
      { kind: 'holo_beacon', pos: { x: -9.6, y: 4.4, z: -2.2 }, color: '#f97316', label: 'A' },
      { kind: 'holo_beacon', pos: { x: 8.2, y: 0, z: -11.2 }, color: '#38bdf8', label: 'B' },
      // Overhead industrial bridge crane spanning the open concrete Atrium!
      { kind: 'gantry_crane', pos: { x: 0, y: 8.15, z: -0.5 }, size: { x: 11.4, y: 1, z: 1 }, color: '#eab308' },
      // Industrial overhead HVAC ducts, power cables & color-coded steam pipe clusters
      { kind: 'vent_duct', pos: { x: -9.5, y: 8.1, z: -6.0 }, size: { x: 7.5, y: 0.65, z: 0.85 } },
      { kind: 'vent_duct', pos: { x: 9.0, y: 3.55, z: -11.0 }, size: { x: 0.85, y: 0.55, z: 9.0 } },
      { kind: 'pipe_cluster', pos: { x: 0, y: 3.65, z: 12.1 }, size: { x: 9.0, y: 1, z: 1 }, color: '#ea580c' },
      { kind: 'pipe_cluster', pos: { x: 13.1, y: 3.55, z: -3.0 }, rotY: Math.PI / 2, size: { x: 9.5, y: 1, z: 1 }, color: '#0284c7' },
      { kind: 'power_cables', pos: { x: -16.5, y: 7.4, z: 14.2 }, endPos: { x: 14.5, y: 7.4, z: 14.2 } },
      { kind: 'power_cables', pos: { x: -14.5, y: 7.2, z: -18.5 }, endPos: { x: 15.5, y: 7.2, z: -18.5 } },
      // v7 Valorant Industrial Storytelling: Yellow Forklift, Pallets, Sandbags, Traffic Cones, Lamps & Server Racks!
      { kind: 'parked_vehicle', pos: { x: -11.5, y: 0, z: 21.8 }, rotY: 0.6, color: '#eab308' },
      { kind: 'cargo_pallet', pos: { x: 11.2, y: 0, z: 22.0 }, rotY: -0.3, color: '#475569', secondaryColor: '#ea580c' },
      { kind: 'cargo_pallet', pos: { x: -20.5, y: 0, z: -18.5 }, rotY: 0.4, color: '#334155', secondaryColor: '#eab308' },
      { kind: 'cargo_pallet', pos: { x: 22.0, y: 0, z: -13.5 }, rotY: -0.2, color: '#1e293b', secondaryColor: '#0284c7' },
      { kind: 'sandbag_wall', pos: { x: 14.2, y: 0, z: -22.8 }, rotY: -0.2 },
      { kind: 'sandbag_wall', pos: { x: -11.8, y: 0, z: -22.8 }, rotY: 0.2 },
      { kind: 'traffic_cone_set', pos: { x: -5.5, y: 0, z: 15.5 }, rotY: 0.25 },
      { kind: 'traffic_cone_set', pos: { x: 5.5, y: 0, z: 15.5 }, rotY: -0.35 },
      { kind: 'street_lamp', pos: { x: -7.5, y: 0, z: 17.2 } },
      { kind: 'street_lamp', pos: { x: 7.5, y: 0, z: 17.2 }, rotY: Math.PI },
      { kind: 'street_lamp', pos: { x: -7.8, y: 0, z: -19.2 } },
      { kind: 'street_lamp', pos: { x: 12.2, y: 0, z: -19.2 }, rotY: Math.PI },
      { kind: 'bollard_row', pos: { x: -3.0, y: 0, z: 13.8 } },
      { kind: 'bollard_row', pos: { x: 3.0, y: 0, z: 13.8 } },
      { kind: 'server_rack', pos: { x: -17.8, y: 4.4, z: -2.2 }, rotY: Math.PI / 2 },
      { kind: 'server_rack', pos: { x: -17.8, y: 4.4, z: -0.8 }, rotY: Math.PI / 2 },
      // Industrial barrel stacks & wall-mounted AC units in outer courtyards
      { kind: 'barrel_stack', pos: { x: -20.6, y: 0, z: 19.8 }, color: '#c85a32', secondaryColor: '#1d4ed8' },
      { kind: 'barrel_stack', pos: { x: 22.4, y: 0, z: 17.5 }, color: '#eab308', secondaryColor: '#334155' },
      { kind: 'barrel_stack', pos: { x: 22.2, y: 0, z: -19.5 }, color: '#1d4ed8', secondaryColor: '#c85a32' },
      { kind: 'ac_unit', pos: { x: -9.5, y: 0, z: 13.7 }, rotY: 0 },
      { kind: 'ac_unit', pos: { x: 14.7, y: 0, z: 1.5 }, rotY: Math.PI / 2 },
      // Crisp Valorant Industrial Wayfinding Wall Murals + Foundry Sector Emblem
      { kind: 'wall_sign', pos: { x: -9.5, y: 1.08, z: 13.3 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: '◄ SEKTOR A', color: '#f97316' },
      { kind: 'wall_sign', pos: { x: 6.8, y: 1.08, z: 13.3 }, size: { x: 2.6, y: 0.76, z: 0.1 }, label: 'SEKTOR B ►', color: '#38bdf8' },
      { kind: 'wall_sign', pos: { x: -2.0, y: 1.08, z: -17.5 }, size: { x: 2.8, y: 0.76, z: 0.1 }, rotY: Math.PI, label: 'WERK 04 // NORD', color: '#fbbf24' },
      { kind: 'wall_mural', pos: { x: 24.3, y: 1.4, z: -3.0 }, rotY: -Math.PI / 2, size: { x: 3.6, y: 1.45, z: 0.1 }, label: 'RUHRWERK // SEKTOR 04', color: '#9e5c2e', secondaryColor: '#476175' },
      { kind: 'banner_flag', pos: { x: -16.8, y: 7.4, z: 12.5 }, color: '#8f4f28', secondaryColor: '#1e293b' },
      { kind: 'banner_flag', pos: { x: 11.2, y: 7.4, z: 12.5 }, color: '#3b5469', secondaryColor: '#1e293b' },
      { kind: 'jersey_barrier', pos: { x: -4.2, y: 0, z: 17.5 }, rotY: 0.12 },
      { kind: 'jersey_barrier', pos: { x: 4.2, y: 0, z: 17.5 }, rotY: -0.12 },
      { kind: 'hesco_barrier', pos: { x: 18.8, y: 0, z: 15.2 }, rotY: -0.45 },
      { kind: 'debris_pile', pos: { x: -13.2, y: 0, z: 15.6 }, rotY: 1.1 },
      { kind: 'floodlight_tower', pos: { x: -19.5, y: 0, z: 21.8 }, rotY: 0.5 },
    ],
    bounds: { minX: -22.5, maxX: 24.5, minZ: -24.5, maxZ: 24.5 },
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

/**
 * TESTBAHN 04 — Compact abandoned concrete shooting range on the same complex.
 * - Live weapon & 4-slot attachment testing anytime (B)
 * - Reactive targets at 10m, 25m, 45m
 * - Dedicated Material Wallbang Station (Concrete vs Wood vs Metal vs Drywall)
 * - Side stairs + grenade practice pit
 */
export function createShootingRangeMap(): MapDefinition {
  const boxes: MapBox[] = [];
  const stairs: StairSegment[] = [];

  // Concrete floor
  boxes.push(box('sr_floor', -15, -0.5, -50, 15, 0, 10, 'concrete', CONCRETE_FLOOR, 'floor'));
  // Scenic chest-high side & downrange range walls (2.4m so sunlit sky & distant coastal mountains gleam above!)
  boxes.push(box('sr_w', -15.6, 0, -50.6, -15, 3.2, 10.6, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sr_e', 15, 0, -50.6, 15.6, 4.6, 10.6, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sr_n', -15.6, 0, -50.6, 15.6, 3.4, -50, 'concrete', CONCRETE_WALL, 'wall'));
  boxes.push(box('sr_s', -15.6, 0, 10, 15.6, 5.2, 10.6, 'concrete', CONCRETE_WALL, 'wall'));

  // Overhead firing-bay canopy roof
  boxes.push(box('sr_roof_s', -15.2, 5.2, -3, 15.2, 5.6, 10.2, 'concrete', CONCRETE_DARK, 'floor'));
  // Firing line counter / leaning concrete pillar for testing Q/E lean!
  boxes.push(box('sr_lean_pillar', -3.6, 0, -1.6, -2.6, 3.6, -0.6, 'concrete', CONCRETE_PILLAR, 'pillar'));
  boxes.push(box('sr_bench_l', -11.5, 0, -1.2, -5.0, 0.95, -0.4, 'concrete', CONCRETE_SLAB, 'railing'));
  boxes.push(box('sr_bench_r', 2.0, 0, -1.2, 9.0, 0.95, -0.4, 'concrete', CONCRETE_SLAB, 'railing'));

  // WALLBANG TEST STATION at Z = -14 (side-by-side materials with targets behind them!)
  boxes.push(box('wb_concrete', -12.8, 0, -14.2, -10.6, 2.3, -13.7, 'concrete', CONCRETE_PILLAR, 'wall'));
  boxes.push(box('wb_wood', -10.0, 0, -14.2, -7.8, 2.1, -13.7, 'wood', WOOD_CRATE, 'crate', 0.62));
  boxes.push(box('wb_metal', -7.2, 0, -14.2, -5.0, 2.1, -13.95, 'metal', METAL_PLATE, 'metal_plate', 0.5));
  boxes.push(box('wb_drywall', -4.4, 0, -14.2, -2.2, 2.3, -13.95, 'drywall', DRYWALL_PANEL, 'drywall', 0.72));

  // Right-side Elevated Concrete Observation Platform + Steel Staircase (for testing vertical shots & grenades!)
  boxes.push(box('sr_plat', 10.2, 2.2, -16, 15.0, 2.5, -8, 'concrete', CONCRETE_SLAB, 'floor'));
  boxes.push(box('sr_plat_rail', 10.2, 2.5, -16, 10.5, 3.55, -8, 'concrete', CONCRETE_PILLAR, 'railing'));
  stairs.push({
    id: 'sr_stair',
    axis: 'z',
    ascendDir: -1,
    minX: 11.2,
    maxX: 14.5,
    minZ: -8.0,
    maxZ: -2.0,
    yStart: 0.0,
    yEnd: 2.5,
    steps: 12,
    material: 'steel_stairs',
    color: '#505e6b',
  });

  // Backstop concrete pillars
  boxes.push(box('sr_p_1', -1.0, 0, -22, 0.0, 4.5, -21, 'concrete', CONCRETE_PILLAR, 'pillar'));
  boxes.push(box('sr_p_2', 7.5, 0, -32, 8.5, 4.5, -31, 'concrete', CONCRETE_PILLAR, 'pillar'));

  const targets: ShootingTarget[] = [
    // Distance lane targets (10m, 25m, 45m)
    {
      id: 'tgt_10m',
      label: 'ZIEL 10m',
      distanceLabel: '10 m',
      pos: { x: 2.2, y: 0, z: -10.0 },
      hp: 100,
      maxHp: 100,
      lastHitDamage: 0,
      lastHitZone: null,
      lastWallbang: false,
      hitFlashTimer: 0,
      respawnTimer: 0,
    },
    {
      id: 'tgt_25m',
      label: 'ZIEL 25m',
      distanceLabel: '25 m',
      pos: { x: 4.8, y: 0, z: -25.0 },
      hp: 100,
      maxHp: 100,
      lastHitDamage: 0,
      lastHitZone: null,
      lastWallbang: false,
      hitFlashTimer: 0,
      respawnTimer: 0,
    },
    {
      id: 'tgt_45m',
      label: 'ZIEL 45m',
      distanceLabel: '45 m',
      pos: { x: 1.5, y: 0, z: -45.0 },
      hp: 100,
      maxHp: 100,
      lastHitDamage: 0,
      lastHitZone: null,
      lastWallbang: false,
      hitFlashTimer: 0,
      respawnTimer: 0,
    },
    // Wallbang test targets (positioned directly behind Wood, Metal, Drywall & Concrete panels!)
    {
      id: 'tgt_wb_concrete',
      label: 'HINTER BETON (0%)',
      distanceLabel: '16 m',
      pos: { x: -11.7, y: 0, z: -16.2 },
      hp: 100,
      maxHp: 100,
      lastHitDamage: 0,
      lastHitZone: null,
      lastWallbang: false,
      hitFlashTimer: 0,
      respawnTimer: 0,
      behindCover: 'BETON',
    },
    {
      id: 'tgt_wb_wood',
      label: 'HINTER HOLZ (62%)',
      distanceLabel: '16 m',
      pos: { x: -8.9, y: 0, z: -16.2 },
      hp: 100,
      maxHp: 100,
      lastHitDamage: 0,
      lastHitZone: null,
      lastWallbang: false,
      hitFlashTimer: 0,
      respawnTimer: 0,
      behindCover: 'HOLZ',
    },
    {
      id: 'tgt_wb_metal',
      label: 'HINTER BLECH (50%)',
      distanceLabel: '16 m',
      pos: { x: -6.1, y: 0, z: -16.2 },
      hp: 100,
      maxHp: 100,
      lastHitDamage: 0,
      lastHitZone: null,
      lastWallbang: false,
      hitFlashTimer: 0,
      respawnTimer: 0,
      behindCover: 'BLECH',
    },
    {
      id: 'tgt_wb_drywall',
      label: 'HINTER TROCKENBAU (72%)',
      distanceLabel: '16 m',
      pos: { x: -3.3, y: 0, z: -16.2 },
      hp: 100,
      maxHp: 100,
      lastHitDamage: 0,
      lastHitZone: null,
      lastWallbang: false,
      hitFlashTimer: 0,
      respawnTimer: 0,
      behindCover: 'TROCKENBAU',
    },
  ];

  const lights: MapLight[] = [
    { pos: { x: 0, y: 4.8, z: 3 }, color: '#d4e2f2', intensity: 30, distance: 26, kind: 'fluorescent' },
    { pos: { x: -7, y: 5.5, z: -14 }, color: '#ffd08f', intensity: 32, distance: 24, kind: 'floodlight' },
    { pos: { x: 4, y: 6.0, z: -15 }, color: '#cfe0f4', intensity: 30, distance: 26, kind: 'floodlight' },
    { pos: { x: 3, y: 6.5, z: -34 }, color: '#ffd08f', intensity: 34, distance: 32, kind: 'floodlight' },
  ];

  return {
    id: 'shooting_range',
    name: 'TESTBAHN 04',
    subtitle: 'Sonniger Taktik-Schießstand · Live-Gunsmith · Wallbang-Station (10m / 25m / 45m)',
    biomeLabel: 'TAKTIK-ARENA',
    theme: {
      skyZenith: '#0369a1',
      skyHorizon: '#7dd3fc',
      skyGround: '#bae6fd',
      sunColor: '#fff5e0',
      sunDir: { x: 0.48, y: 0.74, z: 0.46 },
      sunIntensity: 3.05,
      hemiSky: '#93c5fd',
      hemiGround: '#475569',
      hemiIntensity: 1.35,
      bounceColor: '#fcd34d',
      bounceIntensity: 0.62,
      fogColor: '#9ddafb',
      fogDensity: 0.0018,
      cloudColor: '#ffffff',
      cloudCoverage: 0.42,
      vista: 'coast',
      accentPrimary: '#f59e0b',
      accentSecondary: '#38bdf8',
      archStyle: 'tactical_range',
      plinthColor: '#25303f',
      trimColor: '#475569',
      soffitColor: '#1e293b',
      shadowColor: '#2b3e58',
      wallSurface: 'industrial_formwork',
      floorSurface: 'concrete_floor',
    },
    props: [
      { kind: 'wall_sign', pos: { x: 3.5, y: 4.3, z: -3.2 }, label: 'TESTBAHN 04 // LIVE', color: '#f59e0b' },
      { kind: 'wall_sign', pos: { x: -7.5, y: 4.3, z: -3.2 }, label: 'WALLBANG-STATION', color: '#38bdf8' },
      { kind: 'gantry_crane', pos: { x: 0, y: 4.7, z: -10.5 }, size: { x: 29.0, y: 0.8, z: 0.8 }, color: '#f59e0b' },
      { kind: 'barrel_stack', pos: { x: -13.6, y: 0, z: 4.2 }, color: '#ea580c', secondaryColor: '#1d4ed8' },
      { kind: 'ac_unit', pos: { x: 13.8, y: 0, z: 6.2 }, rotY: -Math.PI / 2 },
      { kind: 'cypress_tree', pos: { x: -17.5, y: 0, z: -22 }, scale: 1.3 },
      { kind: 'cypress_tree', pos: { x: 17.5, y: 0, z: -28 }, scale: 1.4 },
    ],
    bounds: { minX: -15.5, maxX: 15.5, minZ: -50.5, maxZ: 10.5 },
    boxes,
    stairs,
    bombsites: [],
    callouts: [
      { name: 'Schützenstand', floor: 0, min: { x: -15, y: 0, z: -2 }, max: { x: 15, y: 6, z: 10 } },
      { name: 'Wallbang-Teststation', floor: 0, min: { x: -15, y: 0, z: -20 }, max: { x: -1, y: 6, z: -2 } },
      { name: 'Schießbahn (10m – 45m)', floor: 0, min: { x: -1, y: 0, z: -50 }, max: { x: 15, y: 6, z: -2 } },
    ],
    lights,
    attackSpawns: [{ pos: { x: 0, y: 0, z: 3.5 }, yaw: 0 }],
    defenseSpawns: [{ pos: { x: 0, y: 0, z: 3.5 }, yaw: 0 }],
    waypoints: [],
    targets,
  };
}

export function getMapById(mapId: string): MapDefinition {
  switch (mapId) {
    case 'shooting_range':
      return createShootingRangeMap();
    case 'haven_coast':
      return createHavenCoastMap();
    case 'neo_shibuya':
      return createNeoShibuyaMap();
    case 'alpine_spire':
      return createAlpineSpireMap();
    case 'solar_oasis':
      return createSolarOasisMap();
    case 'skyline_zenith':
      return createSkylineZenithMap();
    case 'werk_04':
    default:
      return createWerk04Map();
  }
}

export function getCalloutAt(map: MapDefinition, pos: Vec3): string {
  for (const c of map.callouts) {
    if (
      pos.x >= c.min.x &&
      pos.x <= c.max.x &&
      pos.y >= c.min.y - 0.5 &&
      pos.y <= c.max.y &&
      pos.z >= c.min.z &&
      pos.z <= c.max.z
    ) {
      return c.name;
    }
  }
  return pos.y >= 3.2 ? `1. OG — ${map.name}` : `Erdgeschoss — ${map.name}`;
}
