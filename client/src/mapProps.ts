import * as THREE from 'three';
import type { MapArchStyle, MapProp, MapTheme, VistaStyle } from '@deadshift/shared';
import type { MaterialLibrary } from './materials.js';
import { StaticBatchBuilder } from './meshBatcher.js';

export interface AnimatedMapElement {
  update: (t: number, dt: number) => void;
}

export interface PropBuildContext {
  mats: MaterialLibrary;
  waterMats: THREE.ShaderMaterial[];
  animated: AnimatedMapElement[];
}

function makeCrispSignTexture(
  text: string,
  accentColor: string,
  bgColor = '#0c1320',
  subtitle?: string,
  vertical = false
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = vertical ? 160 : 512;
  c.height = vertical ? 512 : 160;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, c.width - 40, c.height - 40);

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (vertical) {
    ctx.fillStyle = accentColor;
    ctx.font = '900 48px "Inter", "Segoe UI", sans-serif';
    const chars = Array.from(text);
    const step = (c.height - 80) / Math.max(1, chars.length);
    for (let i = 0; i < chars.length; i++) {
      ctx.fillText(chars[i], c.width / 2, 56 + i * step + step * 0.38);
    }
  } else {
    ctx.fillStyle = accentColor;
    ctx.fillRect(20, 20, 14, c.height - 40);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 50px "Inter", "Segoe UI", sans-serif';
    ctx.fillText(text, c.width / 2 + 10, subtitle ? 64 : 82, c.width - 84);
    if (subtitle) {
      ctx.fillStyle = accentColor;
      ctx.font = '800 24px monospace';
      ctx.fillText(subtitle, c.width / 2 + 10, 118, c.width - 84);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Grounded Military / Industrial Weathered Concrete Stencil Sign (replaces cartoon murals) */
function makeWallMuralTexture(
  _arch: MapArchStyle,
  _c1: string,
  _c2: string,
  title?: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#23282e';
  ctx.fillRect(0, 0, 512, 256);

  // Weathered industrial diagonal caution stripe strip at top & bottom
  ctx.fillStyle = '#8c6930';
  for (let x = -40; x < 540; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + 20, 0);
    ctx.lineTo(x + 6, 26);
    ctx.lineTo(x - 14, 26);
    ctx.closePath();
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(186, 192, 198, 0.55)';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 36, 480, 202);

  ctx.fillStyle = '#c8cfd6';
  ctx.font = '900 40px "Consolas", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title ?? 'RESTRICTED ZONE', 256, 122, 440);

  ctx.fillStyle = '#8a949e';
  ctx.font = '700 20px monospace';
  ctx.fillText('AUTHORIZED TACTICAL PERSONNEL ONLY // SEC-04', 256, 184, 440);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeStripedCanopyTexture(c1: string, c2: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const stripes = 8;
  const sw = c.width / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? c1 : c2;
    ctx.fillRect(i * sw, 0, sw, c.height);
  }
  const grad = ctx.createLinearGradient(0, 0, 0, c.height);
  grad.addColorStop(0, 'rgba(0,0,0,0.18)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.06)');
  grad.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, c.height);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSkyscraperWindowTexture(
  baseHex: string,
  lit1: string,
  lit2: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 512);

  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed & 0xffffff) / 0x1000000;
  };

  for (let row = 0; row < 32; row++) {
    for (let col = 0; col < 12; col++) {
      const r = rand();
      const x = 10 + col * 20;
      const y = 8 + row * 15.5;
      if (r < 0.24) {
        ctx.fillStyle = lit1;
      } else if (r < 0.36) {
        ctx.fillStyle = lit2;
      } else if (r < 0.55) {
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
      } else {
        ctx.fillStyle = 'rgba(0,0,0,0.36)';
      }
      ctx.fillRect(x, y, 13, 9);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeVendingFrontTexture(accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 160, 256);
  ctx.fillStyle = accent;
  ctx.fillRect(8, 8, 144, 34);
  ctx.fillStyle = '#090f19';
  ctx.font = '900 18px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CYBER-DRINK', 80, 31);
  const colors = ['#38bdf8', '#f472b6', '#4ade80', '#fbbf24', '#fb7185', '#a78bfa'];
  for (let r = 0; r < 4; r++) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(14, 52 + r * 34, 132, 26);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = colors[(r * 2 + i) % colors.length];
      ctx.fillRect(20 + i * 20, 56 + r * 34, 12, 18);
    }
  }
  ctx.fillStyle = '#020617';
  ctx.fillRect(24, 196, 112, 42);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 196, 112, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMetroMapTexture(accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0b1322';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(6, 6, 244, 148);
  // Stylized glowing metro lines
  const lines: Array<[string, number, number, number, number]> = [
    ['#22d3ee', 22, 46, 234, 46],
    ['#ec4899', 22, 92, 234, 112],
    ['#facc15', 60, 24, 196, 136],
  ];
  for (const [col, x1, y1, x2, y2] of lines) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  for (const [sx, sy] of [[56, 46], [128, 46], [198, 46], [102, 100], [168, 108]]) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 16px monospace';
  ctx.fillText('SHIBUYA SKYLINE METRO', 22, 26);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeHelipadTexture(accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.beginPath();
  ctx.arc(256, 256, 240, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 6;
  ctx.setLineDash([28, 18]);
  ctx.beginPath();
  ctx.arc(256, 256, 186, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = accent;
  ctx.font = '900 220px "Inter", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 256, 268);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Shared material cache per Prop Batch so repeated props merge into single GPU draw calls! */
interface SharedPropMaterials {
  darkSteel: THREE.MeshStandardMaterial;
  galvSteel: THREE.MeshStandardMaterial;
  woodWarm: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  marbleWhite: THREE.MeshStandardMaterial;
  goldMetal: THREE.MeshStandardMaterial;
  foliageDark: THREE.MeshStandardMaterial;
  foliageBright: THREE.MeshStandardMaterial;
  bougainvillea: THREE.MeshStandardMaterial;
  sakuraLight: THREE.MeshStandardMaterial;
  sakuraMid: THREE.MeshStandardMaterial;
  sakuraDeep: THREE.MeshStandardMaterial;
  snowMat: THREE.MeshStandardMaterial;
  sandbagMat: THREE.MeshStandardMaterial;
  glassCyan: THREE.MeshStandardMaterial;
  warmLampGlow: THREE.MeshBasicMaterial;
  cyanGlow: THREE.MeshBasicMaterial;
  pinkGlow: THREE.MeshBasicMaterial;
  orangeSafety: THREE.MeshStandardMaterial;
  whiteReflect: THREE.MeshStandardMaterial;
  accent1: THREE.MeshStandardMaterial;
  accent2: THREE.MeshStandardMaterial;
  byColor: Map<string, THREE.MeshStandardMaterial>;
  getColored: (hex: string, roughness?: number, metalness?: number) => THREE.MeshStandardMaterial;
}

function createSharedPropMaterials(theme: MapTheme): SharedPropMaterials {
  const byColor = new Map<string, THREE.MeshStandardMaterial>();
  const getColored = (hex: string, roughness = 0.65, metalness = 0.15) => {
    const k = `${hex}|${roughness.toFixed(2)}|${metalness.toFixed(2)}`;
    let m = byColor.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color: new THREE.Color(hex),
        roughness,
        metalness,
      });
      byColor.set(k, m);
    }
    return m;
  };
  return {
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x1a2026, roughness: 0.48, metalness: 0.76 }),
    galvSteel: new THREE.MeshStandardMaterial({ color: 0x525b63, roughness: 0.44, metalness: 0.74 }),
    woodWarm: new THREE.MeshStandardMaterial({ color: 0x5c432d, roughness: 0.88 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x362417, roughness: 0.92 }),
    terracotta: new THREE.MeshStandardMaterial({ color: 0x7d4430, roughness: 0.86 }),
    marbleWhite: new THREE.MeshStandardMaterial({ color: 0x99a0a6, roughness: 0.46, metalness: 0.08 }),
    goldMetal: new THREE.MeshStandardMaterial({ color: 0x8a703b, roughness: 0.36, metalness: 0.82 }),
    foliageDark: new THREE.MeshStandardMaterial({ color: 0x24331f, roughness: 0.94, side: THREE.DoubleSide }),
    foliageBright: new THREE.MeshStandardMaterial({ color: 0x34472c, roughness: 0.91, side: THREE.DoubleSide }),
    bougainvillea: new THREE.MeshStandardMaterial({ color: 0x732e3c, roughness: 0.86 }),
    sakuraLight: new THREE.MeshStandardMaterial({ color: 0xc29fa8, roughness: 0.85 }),
    sakuraMid: new THREE.MeshStandardMaterial({ color: 0x9c727f, roughness: 0.88 }),
    sakuraDeep: new THREE.MeshStandardMaterial({ color: 0x754c5a, roughness: 0.9 }),
    snowMat: new THREE.MeshStandardMaterial({ color: 0xbac4cc, roughness: 0.84 }),
    sandbagMat: new THREE.MeshStandardMaterial({ color: 0x695d48, roughness: 0.96 }),
    glassCyan: new THREE.MeshStandardMaterial({ color: 0x1c2b38, roughness: 0.14, metalness: 0.82 }),
    warmLampGlow: new THREE.MeshBasicMaterial({ color: 0xebd19c }),
    cyanGlow: new THREE.MeshBasicMaterial({ color: 0x6b9bb5 }),
    pinkGlow: new THREE.MeshBasicMaterial({ color: 0xb06378 }),
    orangeSafety: new THREE.MeshStandardMaterial({ color: 0x995226, roughness: 0.68, metalness: 0.14 }),
    whiteReflect: new THREE.MeshStandardMaterial({ color: 0xbec5cc, roughness: 0.55 }),
    accent1: new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.accentPrimary), roughness: 0.45, metalness: 0.25 }),
    accent2: new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.accentSecondary), roughness: 0.45, metalness: 0.25 }),
    byColor,
    getColored,
  };
}

/**
 * Batches ALL static map props on a map into ~20-30 GPU draw calls while preserving
 * animated landmarks (radar dishes, holo beacons, animated GLSL water pools) live!
 */
export function buildAllMapPropsBatched(
  props: MapProp[],
  theme: MapTheme,
  ctx: PropBuildContext
): THREE.Group {
  const shared = createSharedPropMaterials(theme);
  const batch = new StaticBatchBuilder();

  for (const prop of props) {
    const obj = buildDetailedMapProp(prop, theme, ctx, shared);
    batch.absorbStaticTree(obj);
  }

  return batch.build('MapPropsBatched');
}

/**
 * Builds all 44 rich Valorant/Fortnite Stylized-PBR 3D Biome Props,
 * Street Furniture, Overhead Cables, Murals, Vehicles & Landmark Installations.
 */
export function buildDetailedMapProp(
  prop: MapProp,
  theme: MapTheme,
  ctx: PropBuildContext,
  shared?: SharedPropMaterials
): THREE.Object3D {
  const sm = shared ?? createSharedPropMaterials(theme);
  const g = new THREE.Group();
  const sc = prop.scale ?? 1;
  g.position.set(prop.pos.x, prop.pos.y, prop.pos.z);
  if (prop.rotY) g.rotation.y = prop.rotY;
  g.scale.setScalar(sc);

  const arch: MapArchStyle = theme.archStyle ?? 'industrial_ruhr';
  const darkSteel = sm.darkSteel;

  // ---------------------------------------------------------------------------
  // 1. BOTANICAL PROPS (PALM, SAKURA, PINE, CYPRESS, MARBLE PLANTER, HANGING VINES)
  // ---------------------------------------------------------------------------
  if (prop.kind === 'palm_tree') {
    const baseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.72, 0.34, 10),
      sm.woodDark
    );
    baseRing.position.y = 0.17;
    g.add(baseRing);

    let topX = 0;
    for (let i = 0; i < 7; i++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18 - i * 0.014, 0.24 - i * 0.015, 0.72, 8),
        sm.woodWarm
      );
      topX = Math.sin(i * 0.22) * 0.32;
      seg.position.set(topX, 0.48 + i * 0.65, 0);
      seg.rotation.z = -0.055 * i;
      seg.castShadow = true;
      g.add(seg);
    }
    const topY = 4.95;
    for (let c = 0; c < 4; c++) {
      const ca = (c / 4) * Math.PI * 2;
      const coco = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), sm.woodDark);
      coco.position.set(topX + Math.cos(ca) * 0.2, topY - 0.15, Math.sin(ca) * 0.2);
      g.add(coco);
    }
    for (let f = 0; f < 10; f++) {
      const a = (f / 10) * Math.PI * 2 + (f % 2) * 0.18;
      const inner = f % 2 === 0;
      const pivot = new THREE.Group();
      pivot.position.set(topX, topY, 0);
      pivot.rotation.y = a;
      const frond1 = new THREE.Mesh(
        new THREE.ConeGeometry(0.46, 1.85, 5),
        inner ? sm.foliageBright : sm.foliageDark
      );
      frond1.scale.set(1.0, 1.0, 0.18);
      frond1.position.set(0.85, inner ? 0.18 : -0.05, 0);
      frond1.rotation.z = inner ? -1.12 : -1.36;
      frond1.castShadow = true;
      pivot.add(frond1);
      g.add(pivot);
    }
  } else if (prop.kind === 'sakura_tree') {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.34, 2.5, 9), sm.woodDark);
    trunk.position.y = 1.25;
    trunk.castShadow = true;
    g.add(trunk);
    for (const [bx, bz, rz, rx] of [
      [-0.45, 0.18, 0.55, 0.2],
      [0.48, -0.15, -0.52, -0.18],
      [0.05, 0.42, 0.12, -0.48],
    ]) {
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.35, 7), sm.woodDark);
      limb.position.set(bx, 2.45, bz);
      limb.rotation.set(rx, 0, rz);
      g.add(limb);
    }
    for (const [bx, by, bz, br, mat] of [
      [0, 3.45, 0, 1.45, sm.sakuraLight],
      [-1.05, 2.95, 0.45, 1.08, sm.sakuraMid],
      [1.05, 3.05, -0.4, 1.12, sm.sakuraMid],
      [0.25, 3.85, 0.7, 0.98, sm.sakuraLight],
      [-0.5, 2.65, -0.75, 0.88, sm.sakuraDeep],
      [0.75, 2.65, 0.65, 0.86, sm.sakuraDeep],
    ] as Array<[number, number, number, number, THREE.Material]>) {
      const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 1), mat);
      crown.position.set(bx, by, bz);
      crown.scale.set(1.18, 0.76, 1.15);
      crown.castShadow = true;
      g.add(crown);
    }
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), sm.warmLampGlow);
    lantern.scale.set(0.85, 1.25, 0.85);
    lantern.position.set(0.82, 2.25, 0.35);
    g.add(lantern);
  } else if (prop.kind === 'pine_tree') {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.28, 1.8, 8), sm.woodDark);
    trunk.position.y = 0.9;
    g.add(trunk);
    const pineDark = sm.getColored('#0f4c45', 0.84, 0.04);
    for (let i = 0; i < 4; i++) {
      const r = 1.65 - i * 0.32;
      const y = 1.85 + i * 1.05;
      const bough = new THREE.Mesh(new THREE.ConeGeometry(r, 1.75, 8), pineDark);
      bough.position.y = y;
      bough.castShadow = true;
      const snow = new THREE.Mesh(new THREE.ConeGeometry(r * 0.78, 0.95, 8), sm.snowMat);
      snow.position.y = y + 0.48;
      g.add(bough, snow);
    }
  } else if (prop.kind === 'cypress_tree') {
    // Organic Multi-Clustered Mediterranean Cypress in Weathered Clay Planter (ZERO smooth cartoon cones!)
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.36, 0.64, 12), sm.terracotta);
    pot.position.y = 0.32;
    pot.castShadow = true;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.4, 7), sm.woodDark);
    trunk.position.y = 1.1;
    g.add(pot, trunk);
    for (let i = 0; i < 11; i++) {
      const f = i / 10;
      const rad = 0.52 * (1 - f * 0.62) + ((i % 2) * 0.06);
      const tuft = new THREE.Mesh(
        new THREE.DodecahedronGeometry(rad, 1),
        i % 3 === 0 ? sm.foliageBright : sm.foliageDark
      );
      const ang = i * 2.15;
      tuft.position.set(Math.cos(ang) * 0.1 * (1 - f), 1.15 + f * 3.15, Math.sin(ang) * 0.1 * (1 - f));
      tuft.scale.set(0.95, 1.32, 0.95);
      tuft.rotation.set(i * 0.4, ang, i * 0.25);
      tuft.castShadow = true;
      g.add(tuft);
    }
  } else if (prop.kind === 'marble_planter') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.78, 1.75), sm.marbleWhite);
    box.position.y = 0.39;
    box.castShadow = true;
    box.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.1, 1.88), sm.goldMetal);
    rim.position.y = 0.78;
    const soil = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.06, 1.58), sm.woodDark);
    soil.position.y = 0.76;
    g.add(box, rim, soil);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.25, 4), i % 2 === 0 ? sm.foliageBright : sm.foliageDark);
      blade.scale.set(1, 1, 0.18);
      blade.position.set(Math.cos(a) * 0.34, 1.25, Math.sin(a) * 0.34);
      blade.rotation.y = -a;
      blade.rotation.z = -0.58;
      g.add(blade);
    }
  } else if (prop.kind === 'hanging_vines') {
    // Organic lush cascading ivy & bougainvillea curtain draping down cornices & arches!
    const w = prop.size?.x ?? 2.8;
    const drop = prop.size?.y ?? 2.1;
    const flowerMat = prop.color ? sm.getColored(prop.color, 0.62, 0.04) : sm.bougainvillea;
    const strands = 5;
    for (let s = 0; s < strands; s++) {
      const fx = -w * 0.45 + (s / (strands - 1)) * (w * 0.9);
      const len = drop * (0.58 + ((s * 7) % 3) * 0.21);
      const nodes = 5;
      for (let n = 0; n < nodes; n++) {
        const t = n / (nodes - 1);
        const rad = 0.24 - t * 0.11;
        const leaf = new THREE.Mesh(
          new THREE.DodecahedronGeometry(rad, 0),
          (s + n) % 2 === 0 ? sm.foliageDark : sm.foliageBright
        );
        leaf.position.set(fx + Math.sin(n * 1.4 + s) * 0.12, -t * len, Math.cos(n * 1.1) * 0.08);
        leaf.scale.set(1.2, 1.35, 0.65);
        g.add(leaf);
        if ((s + n) % 3 === 1) {
          const bloom = new THREE.Mesh(new THREE.DodecahedronGeometry(rad * 0.68, 0), flowerMat);
          bloom.position.set(fx + 0.11, -t * len + 0.06, 0.14);
          g.add(bloom);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 2. OVERHEAD ENVIRONMENTAL STORYTELLING (LIGHTS, LANTERNS, BANNERS, CABLES, CRANES!)
  // ---------------------------------------------------------------------------
  else if (prop.kind === 'string_lights' || prop.kind === 'lantern_string') {
    const start = new THREE.Vector3(0, 0, 0);
    const end = prop.endPos
      ? new THREE.Vector3(
          prop.endPos.x - prop.pos.x,
          prop.endPos.y - prop.pos.y,
          prop.endPos.z - prop.pos.z
        )
      : new THREE.Vector3(8, 0, 0);
    const dist = start.distanceTo(end);
    const sag = Math.min(1.15, dist * 0.11);
    const segs = 12;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const f = i / segs;
      const p = start.clone().lerp(end, f);
      p.y -= Math.sin(f * Math.PI) * sag;
      pts.push(p);
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const wire = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.024, 5, false), darkSteel);
    g.add(wire);

    const isLantern = prop.kind === 'lantern_string';
    const bulbCount = Math.max(5, Math.min(12, Math.floor(dist / (isLantern ? 1.55 : 1.05))));
    const mat1 = new THREE.MeshBasicMaterial({
      color: new THREE.Color(prop.color ?? (isLantern ? '#f43f5e' : '#fde047')),
    });
    const mat2 = new THREE.MeshBasicMaterial({
      color: new THREE.Color(prop.secondaryColor ?? (isLantern ? '#fbbf24' : '#ffedd5')),
    });

    for (let i = 1; i < bulbCount; i++) {
      const f = i / bulbCount;
      const bp = curve.getPoint(f);
      if (isLantern) {
        const lan = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), i % 2 === 0 ? mat1 : mat2);
        lan.scale.set(0.85, 1.32, 0.85);
        lan.position.set(bp.x, bp.y - 0.28, bp.z);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 8), darkSteel);
        cap.position.set(bp.x, bp.y - 0.05, bp.z);
        g.add(lan, cap);
      } else {
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), i % 2 === 0 ? mat1 : mat2);
        bulb.position.set(bp.x, bp.y - 0.11, bp.z);
        g.add(bulb);
      }
    }
  } else if (prop.kind === 'power_cables') {
    // 3-strand catenary overhead Valorant street power-cable bundle with ceramic insulators!
    const end = prop.endPos
      ? new THREE.Vector3(
          prop.endPos.x - prop.pos.x,
          prop.endPos.y - prop.pos.y,
          prop.endPos.z - prop.pos.z
        )
      : new THREE.Vector3(12, 0, 0);
    const dist = end.length();
    const perp = new THREE.Vector3(-end.z, 0, end.x).normalize();

    for (let s = -1; s <= 1; s++) {
      const sag = Math.min(1.35, dist * (0.075 + Math.abs(s) * 0.02));
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const f = i / 10;
        const p = end.clone().multiplyScalar(f);
        p.x += perp.x * s * 0.24;
        p.z += perp.z * s * 0.24;
        p.y += s * 0.14 - Math.sin(f * Math.PI) * sag;
        pts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.022, 5, false), darkSteel));
    }
    // End tension brackets + white ceramic insulators
    for (const anchor of [new THREE.Vector3(0, 0, 0), end]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.56, 0.72), darkSteel);
      bar.position.copy(anchor);
      bar.rotation.y = Math.atan2(end.x, end.z);
      g.add(bar);
      for (const s of [-0.24, 0, 0.24]) {
        const ins = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 6), sm.whiteReflect);
        ins.position.set(anchor.x + perp.x * s, anchor.y + s * 0.5, anchor.z + perp.z * s);
        g.add(ins);
      }
    }
  } else if (prop.kind === 'banner_flag') {
    const m1 = prop.color ? sm.getColored(prop.color, 0.72, 0.05) : sm.accent1;
    const m2 = prop.secondaryColor ? sm.getColored(prop.secondaryColor, 0.72, 0.05) : sm.accent2;
    if (prop.endPos) {
      const end = new THREE.Vector3(
        prop.endPos.x - prop.pos.x,
        prop.endPos.y - prop.pos.y,
        prop.endPos.z - prop.pos.z
      );
      const dist = end.length();
      const sag = Math.min(0.9, dist * 0.09);
      const count = Math.max(6, Math.min(14, Math.floor(dist / 0.85)));
      const dir = end.clone().normalize();
      const yaw = Math.atan2(dir.x, dir.z);
      for (let i = 1; i < count; i++) {
        const f = i / count;
        const p = end.clone().multiplyScalar(f);
        p.y -= Math.sin(f * Math.PI) * sag;
        const flag = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.56, 3), i % 2 === 0 ? m1 : m2);
        flag.scale.set(0.25, 1, 1);
        flag.rotation.set(Math.PI, yaw, 0);
        flag.position.set(p.x, p.y - 0.28, p.z);
        g.add(flag);
      }
    } else {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 8), darkSteel);
      bar.rotation.z = Math.PI / 2;
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.35, 0.04), m1);
      cloth.position.y = -1.2;
      cloth.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.07, 0.28, 0.055), m2);
      stripe.position.y = -1.78;
      g.add(bar, cloth, stripe);
    }
  } else if (prop.kind === 'gantry_crane') {
    const span = prop.size?.x ?? 18;
    const craneYellow = sm.getColored(prop.color ?? '#eab308', 0.42, 0.55);
    for (const gz of [-0.55, 0.55]) {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(span, 0.72, 0.32), craneYellow);
      girder.position.z = gz;
      girder.castShadow = true;
      g.add(girder);
    }
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.65, 1.55), darkSteel);
    trolley.position.set(span * 0.12, -0.35, 0);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6), darkSteel);
    cable.position.set(span * 0.12, -1.65, 0);
    const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 0.34), craneYellow);
    hookBlock.position.set(span * 0.12, -2.75, 0);
    g.add(trolley, cable, hookBlock);
  } else if (prop.kind === 'vent_duct') {
    const sz = prop.size ?? { x: 8, y: 0.65, z: 0.8 };
    const duct = new THREE.Mesh(new THREE.BoxGeometry(sz.x, sz.y, sz.z), sm.galvSteel);
    duct.castShadow = true;
    g.add(duct);
    const ribs = Math.max(2, Math.floor(Math.max(sz.x, sz.z) / 2.2));
    const alongX = sz.x >= sz.z;
    for (let i = 0; i <= ribs; i++) {
      const off = i / ribs - 0.5;
      const posOff = off * (alongX ? sz.x : sz.z);
      const flange = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? 0.12 : sz.x + 0.1, sz.y + 0.1, alongX ? sz.z + 0.1 : 0.12),
        darkSteel
      );
      flange.position.set(alongX ? posOff : 0, 0, alongX ? 0 : posOff);
      g.add(flange);
    }
  } else if (prop.kind === 'pipe_cluster') {
    const len = prop.size?.x ?? 6;
    const pMat = sm.getColored(prop.color ?? '#ea580c', 0.42, 0.68);
    for (const [py, r] of [
      [-0.22, 0.1],
      [0, 0.13],
      [0.24, 0.09],
    ]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), pMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.y = py;
      g.add(pipe);
    }
  } else if (prop.kind === 'glass_pergola') {
    const sz = prop.size ?? { x: 6.5, y: 3.4, z: 4.0 };
    const goldMat = prop.color ? sm.getColored(prop.color, 0.25, 0.85) : sm.goldMetal;
    for (const px of [-sz.x * 0.48, sz.x * 0.48]) {
      for (const pz of [-sz.z * 0.48, sz.z * 0.48]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.18, sz.y, 0.18), goldMat);
        col.position.set(px, sz.y * 0.5, pz);
        col.castShadow = true;
        g.add(col);
      }
    }
    const slats = 7;
    for (let i = 0; i < slats; i++) {
      const f = i / (slats - 1) - 0.5;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(sz.x, 0.12, 0.18), goldMat);
      beam.position.set(0, sz.y, f * sz.z);
      beam.castShadow = true;
      g.add(beam);
    }
    const glass = new THREE.Mesh(
      new THREE.BoxGeometry(sz.x - 0.1, 0.05, sz.z - 0.1),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.26,
        roughness: 0.08,
        metalness: 0.4,
      })
    );
    glass.position.y = sz.y + 0.08;
    g.add(glass);
  }

  // ---------------------------------------------------------------------------
  // 3. ARCHITECTURAL LANDMARKS, SIGNS & STREET SET-DRESSING
  // ---------------------------------------------------------------------------
  else if (prop.kind === 'archway') {
    const stoneMat = prop.color ? sm.getColored(prop.color, 0.55, 0.18) : sm.accent1;
    const trimMat = sm.getColored(theme.plinthColor ?? '#2b3648', 0.65, 0.25);
    for (const px of [-2.35, 2.35]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.65, 0.95), trimMat);
      base.position.set(px, 0.325, 0);
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.72, 3.6, 0.72), stoneMat);
      col.position.set(px, 2.35, 0);
      col.castShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.28, 0.98), trimMat);
      cap.position.set(px, 4.18, 0);
      g.add(base, col, cap);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.62, 0.92), stoneMat);
    lintel.position.y = 4.55;
    lintel.castShadow = true;
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(6.35, 0.22, 1.15), trimMat);
    cornice.position.y = 4.96;
    cornice.castShadow = true;
    const keystone = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.85, 1.05), sm.accent2);
    keystone.position.y = 4.58;
    g.add(lintel, cornice, keystone);
  } else if (prop.kind === 'awning') {
    const tex = makeStripedCanopyTexture(
      prop.color ?? theme.accentPrimary,
      prop.secondaryColor ?? '#f8fafc'
    );
    const awMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.74 });
    const w = prop.size?.x ?? 3.8;
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, 1.65), awMat);
    canopy.rotation.x = 0.28;
    canopy.castShadow = true;
    const valance = new THREE.Mesh(new THREE.BoxGeometry(w, 0.28, 0.06), awMat);
    valance.position.set(0, -0.34, 0.78);
    for (const bx of [-w * 0.46, w * 0.46]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.65), darkSteel);
      strut.position.set(bx, -0.25, 0);
      g.add(strut);
    }
    g.add(canopy, valance);
  } else if (prop.kind === 'market_stall') {
    const tex = makeStripedCanopyTexture(
      prop.color ?? '#c2522d',
      prop.secondaryColor ?? '#fef3c7'
    );
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.95, 1.25), sm.woodWarm);
    counter.position.y = 0.475;
    counter.castShadow = true;
    g.add(counter);
    for (const px of [-1.45, 1.45]) {
      for (const pz of [-0.55, 0.55]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.55, 0.1), sm.woodDark);
        post.position.set(px, 1.28, pz);
        g.add(post);
      }
    }
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(3.45, 0.12, 1.75),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 })
    );
    roof.position.y = 2.6;
    roof.rotation.x = 0.18;
    roof.castShadow = true;
    g.add(roof);
    for (const [cx, col] of [
      [-0.9, '#d97706'],
      [0, '#dc2626'],
      [0.9, '#0d9488'],
    ] as Array<[number, string]>) {
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.24, 0.26, 10),
        sm.getColored(col, 0.65, 0.05)
      );
      bowl.position.set(cx, 1.08, 0);
      g.add(bowl);
    }
  } else if (prop.kind === 'neon_billboard' || prop.kind === 'neon_vertical') {
    const isVert = prop.kind === 'neon_vertical';
    const c1 = prop.color ?? '#06b6d4';
    const tex = makeCrispSignTexture(
      prop.label ?? (isVert ? '渋谷電脳' : 'NEO // SHIBUYA'),
      c1,
      '#090e1a',
      isVert ? undefined : 'SECTOR 04 · CYBER DISTRICT',
      isVert
    );
    const fw = isVert ? 1.35 : 5.4;
    const fh = isVert ? 4.4 : 1.75;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(fw + 0.18, fh + 0.18, 0.22), darkSteel);
    frame.castShadow = true;
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(fw, fh),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
    );
    face.position.z = 0.125;
    const glowEdge = new THREE.Mesh(
      new THREE.BoxGeometry(fw + 0.28, 0.08, 0.26),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(c1) })
    );
    glowEdge.position.y = fh * 0.5 + 0.1;
    g.add(frame, face, glowEdge);
  } else if (prop.kind === 'wall_sign') {
    const tex = makeCrispSignTexture(
      prop.label ?? '◄ A SITE',
      prop.color ?? theme.accentPrimary,
      prop.secondaryColor ?? '#0d1522'
    );
    const w = prop.size?.x ?? 2.6;
    const h = prop.size?.y ?? 0.76;
    const backing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.07), darkSteel);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
    face.position.z = 0.042;
    g.add(backing, face);
  } else if (prop.kind === 'wall_mural') {
    // Large hand-styled Valorant street-art / geometric fresco mural canvas!
    const w = prop.size?.x ?? 3.6;
    const h = prop.size?.y ?? 1.85;
    const tex = makeWallMuralTexture(
      arch,
      prop.color ?? theme.accentPrimary,
      prop.secondaryColor ?? theme.accentSecondary,
      prop.label
    );
    const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, h + 0.14, 0.06), darkSteel);
    const canvasMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex })
    );
    canvasMesh.position.z = 0.036;
    g.add(frame, canvasMesh);
  } else if (prop.kind === 'vending_machine') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.15, 0.78),
      sm.getColored(prop.color ?? '#1e293b', 0.32, 0.65)
    );
    body.position.y = 1.075;
    body.castShadow = true;
    const frontTex = makeVendingFrontTexture(prop.secondaryColor ?? '#06b6d4');
    const front = new THREE.Mesh(
      new THREE.PlaneGeometry(1.04, 1.98),
      new THREE.MeshBasicMaterial({ map: frontTex })
    );
    front.position.set(0, 1.08, 0.405);
    g.add(body, front);
  } else if (prop.kind === 'ac_unit') {
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.86, 0.68), sm.galvSteel);
    box.position.y = 0.43;
    box.castShadow = true;
    const grille = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 14), darkSteel);
    grille.rotation.x = Math.PI / 2;
    grille.position.set(-0.22, 0.44, 0.34);
    g.add(box, grille);
  } else if (prop.kind === 'cryo_tank') {
    // Grounded Industrial Pressurized Steel Storage Tank (no arcade neon glow!)
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.38, 1.45), darkSteel);
    pedestal.position.y = 0.19;
    const steelTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.56, 2.35, 16),
      sm.getColored('#56616d', 0.44, 0.72)
    );
    steelTank.position.y = 1.55;
    steelTank.castShadow = true;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.57, 0.57, 0.24, 16),
      sm.getColored('#8f542e', 0.58, 0.35)
    );
    band.position.y = 2.05;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.22, 16), darkSteel);
    capTop.position.y = 2.78;
    const collarMid = new THREE.Mesh(new THREE.TorusGeometry(0.59, 0.055, 8, 20), darkSteel);
    collarMid.rotation.x = Math.PI / 2;
    collarMid.position.y = 1.55;
    g.add(pedestal, steelTank, band, capTop, collarMid);
  } else if (prop.kind === 'barrel_stack') {
    const c1 = sm.getColored(prop.color ?? '#b45309', 0.45, 0.65);
    const c2 = sm.getColored(prop.secondaryColor ?? '#1d4ed8', 0.45, 0.65);
    for (const [bx, bz, m] of [
      [-0.38, 0, c1],
      [0.38, 0.12, c2],
      [0, -0.58, c1],
    ] as Array<[number, number, THREE.Material]>) {
      const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.96, 12), m);
      drum.position.set(bx, 0.48, bz);
      drum.castShadow = true;
      g.add(drum);
      for (const ry of [0.28, 0.68]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.025, 6, 14), darkSteel);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(bx, ry, bz);
        g.add(ring);
      }
    }
  } else if (prop.kind === 'water_pool') {
    const sz = prop.size ?? { x: 3.5, y: 0.08, z: 3.5 };
    const shallow = prop.color ?? '#22d3ee';
    const deep = prop.secondaryColor ?? '#0369a1';
    const wMat = ctx.mats.createWaterMaterial(shallow, deep, 1.4);
    ctx.waterMats.push(wMat);
    const surf = new THREE.Mesh(new THREE.PlaneGeometry(sz.x, sz.z), wMat);
    surf.rotation.x = -Math.PI / 2;
    surf.position.y = sz.y * 0.5;
    surf.userData.noBatch = true;
    g.add(surf);
  } else if (prop.kind === 'holo_beacon') {
    // DEADSHIFT v9 — Grounded Military Tactical Comms / Transponder Tripod (replaces cartoon holo cones!)
    const pelCase = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.34, 0.52),
      sm.getColored('#3b4235', 0.72, 0.22)
    );
    pelCase.position.set(0.28, 0.17, 0.12);
    pelCase.castShadow = true;
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.45, 8), darkSteel);
    mast.position.y = 1.225;
    mast.castShadow = true;
    for (let l = 0; l < 3; l++) {
      const a = (l / 3) * Math.PI * 2;
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.92, 6), darkSteel);
      leg.position.set(Math.cos(a) * 0.28, 0.4, Math.sin(a) * 0.28);
      leg.rotation.z = -Math.cos(a) * 0.42;
      leg.rotation.x = Math.sin(a) * 0.42;
      g.add(leg);
    }
    const relayBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.24), darkSteel);
    relayBox.position.y = 1.65;
    const strobeMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), strobeMat);
    strobe.position.y = 2.48;
    strobe.userData.noBatch = true;
    ctx.animated.push({
      update: (t) => {
        strobe.visible = Math.sin(t * 5.2) > 0.35;
      },
    });
    g.add(pelCase, mast, relayBox, strobe);
  } else if (prop.kind === 'helipad') {
    const tex = makeHelipadTexture(prop.color ?? '#eab308');
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(4.6, 36),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, depthWrite: false })
    );
    pad.rotation.x = -Math.PI / 2;
    g.add(pad);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), sm.cyanGlow);
      led.position.set(Math.cos(a) * 4.5, 0.08, Math.sin(a) * 4.5);
      g.add(led);
    }
  } else if (prop.kind === 'radar_dish') {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 2.2, 8), darkSteel);
    mast.position.y = 1.1;
    const pivot = new THREE.Group();
    pivot.position.y = 2.2;
    pivot.userData.dynamic = true;
    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      sm.getColored(prop.color ?? '#e2e8f0', 0.35, 0.45)
    );
    dish.material.side = THREE.DoubleSide;
    dish.rotation.x = -0.68;
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.45, 6), darkSteel);
    feed.position.set(0, 0.45, 0.52);
    feed.rotation.x = 0.88;
    const redBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xef4444 })
    );
    redBeacon.position.set(0, 0.95, 1.05);
    pivot.add(dish, feed, redBeacon);
    ctx.animated.push({
      update: (t) => {
        pivot.rotation.y = Math.sin(t * 0.42) * 0.85;
      },
    });
    g.add(mast, pivot);
  }

  // ---------------------------------------------------------------------------
  // 4. DEADSHIFT v7 — 18 NEW SIGNATURE VALORANT SET-DRESSING PROPS!
  // ---------------------------------------------------------------------------
  else if (prop.kind === 'cafe_table') {
    // Mediterranean / Penthouse bistro table + espresso cups + 2 chairs + striped umbrella!
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.24, 0.78, 10), darkSteel);
    ped.position.y = 0.39;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.06, 16), sm.marbleWhite);
    top.position.y = 0.79;
    top.castShadow = true;
    // Two little espresso cups on the table!
    for (const [ex, ez] of [[-0.18, 0.12], [0.2, -0.1]]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.07, 8), sm.whiteReflect);
      cup.position.set(ex, 0.855, ez);
      g.add(cup);
    }
    // 2 Wrought-iron bistro chairs
    for (const side of [-1, 1]) {
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 10), sm.terracotta);
      seat.position.set(side * 0.72, 0.46, 0);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.4), darkSteel);
      back.position.set(side * 0.92, 0.68, 0);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.14, 0.46, 6), darkSteel);
      leg.position.set(side * 0.72, 0.23, 0);
      g.add(seat, back, leg);
    }
    // Tall sun umbrella with striped fabric canopy
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 2.45, 8), sm.woodWarm);
    pole.position.y = 1.24;
    const umbTex = makeStripedCanopyTexture(
      prop.color ?? theme.accentPrimary,
      prop.secondaryColor ?? '#f8fafc'
    );
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(1.38, 0.48, 10),
      new THREE.MeshStandardMaterial({ map: umbTex, roughness: 0.72, side: THREE.DoubleSide })
    );
    canopy.position.y = 2.42;
    canopy.castShadow = true;
    g.add(ped, top, pole, canopy);
  } else if (prop.kind === 'street_lamp') {
    // Biome-adapted architectural street lamp with warm/cyan glowing lantern & halo!
    const h = 4.2;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.65, 8), darkSteel);
    base.position.y = 0.325;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.11, h, 8), darkSteel);
    pole.position.y = h * 0.5 + 0.2;
    pole.castShadow = true;
    g.add(base, pole);

    if (arch === 'cyber_tokyo' || arch === 'arctic_tech') {
      // Sleek cantilevered twin-head street/floodlight arm
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.09, 0.12), darkSteel);
      arm.position.set(0.55, h + 0.15, 0);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.28), darkSteel);
      head.position.set(1.05, h + 0.12, 0);
      const glow = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.05, 0.22),
        arch === 'cyber_tokyo' ? sm.cyanGlow : sm.warmLampGlow
      );
      glow.position.set(1.05, h + 0.04, 0);
      g.add(arm, head, glow);
    } else {
      // Classic ornate double-arm Mediterranean / Arabian / Luxury lantern lamppost!
      const cross = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.07, 0.07), darkSteel);
      cross.position.y = h + 0.05;
      g.add(cross);
      for (const sx of [-0.52, 0.52]) {
        const globe = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), sm.warmLampGlow);
        globe.position.set(sx, h + 0.24, 0);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.16, 6), darkSteel);
        cap.position.set(sx, h + 0.42, 0);
        g.add(globe, cap);
      }
    }
  } else if (prop.kind === 'ramen_stall') {
    // Iconic Valorant Split Cyber-Tokyo Ramen Booth with Noren curtains, lanterns & counter!
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.0, 1.15), sm.woodWarm);
    counter.position.y = 0.5;
    counter.castShadow = true;
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.75, 0.14), sm.woodDark);
    backWall.position.set(0, 1.38, -0.58);
    g.add(counter, backWall);
    for (const px of [-1.52, 1.52]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.75, 0.12), sm.woodDark);
      post.position.set(px, 1.38, 0.52);
      g.add(post);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.55, 0.16, 1.65), darkSteel);
    roof.position.set(0, 2.76, 0.05);
    roof.rotation.x = 0.15;
    roof.castShadow = true;
    g.add(roof);
    // 5 iconic hanging crimson/indigo Japanese Noren cloth curtains!
    const norenMat = sm.getColored(prop.color ?? '#be123c', 0.78, 0.05);
    for (let n = 0; n < 5; n++) {
      const nx = -1.2 + n * 0.6;
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.68, 0.03), norenMat);
      cloth.position.set(nx, 2.24, 0.56);
      g.add(cloth);
    }
    // Glowing neon kanji sign on roof edge + 2 hanging warm red Chochin lanterns!
    const signTex = makeCrispSignTexture(prop.label ?? '極上ラーメン', prop.secondaryColor ?? '#22d3ee', '#100c1e');
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 0.68),
      new THREE.MeshBasicMaterial({ map: signTex })
    );
    sign.position.set(0, 3.12, 0.68);
    g.add(sign);
    for (const lx of [-1.35, 1.35]) {
      const lan = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), sm.warmLampGlow);
      lan.scale.set(0.85, 1.35, 0.85);
      lan.position.set(lx, 2.22, 0.72);
      g.add(lan);
    }
    // 3 wooden ramen stools + ceramic bowls on counter
    for (const sx of [-0.9, 0, 0.9]) {
      const stool = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.62, 10), sm.woodDark);
      stool.position.set(sx, 0.31, 0.92);
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.09, 0.1, 10), sm.whiteReflect);
      bowl.position.set(sx, 1.05, 0.18);
      g.add(stool, bowl);
    }
  } else if (prop.kind === 'metro_shelter') {
    // Illuminated Cyber-Tokyo Glass Transit Shelter with holographic route map & steel bench!
    const back = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.45, 0.08), sm.glassCyan);
    back.position.set(0, 1.35, -0.58);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.14, 1.55), darkSteel);
    roof.position.set(0, 2.65, 0.05);
    roof.castShadow = true;
    const neonLip = new THREE.Mesh(new THREE.BoxGeometry(3.72, 0.05, 0.08), sm.cyanGlow);
    neonLip.position.set(0, 2.65, 0.82);
    for (const px of [-1.62, 1.62]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, 2.65, 0.11), darkSteel);
      post.position.set(px, 1.32, -0.55);
      g.add(post);
    }
    const bench = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.09, 0.45), sm.galvSteel);
    bench.position.set(-0.35, 0.52, -0.22);
    const mapTex = makeMetroMapTexture(prop.color ?? '#22d3ee');
    const mapBox = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.85, 0.12), darkSteel);
    mapBox.position.set(0.95, 1.45, -0.48);
    const mapFace = new THREE.Mesh(
      new THREE.PlaneGeometry(1.06, 0.72),
      new THREE.MeshBasicMaterial({ map: mapTex })
    );
    mapFace.position.set(0.95, 1.45, -0.41);
    g.add(back, roof, neonLip, bench, mapBox, mapFace);
  } else if (prop.kind === 'cargo_pallet') {
    // Stacked wooden Europallet + tied crates + folded tarp & safety cone!
    const palletBase = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 1.2), sm.woodWarm);
    palletBase.position.y = 0.07;
    const c1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.68, 0.96),
      sm.getColored(prop.color ?? '#334155', 0.62, 0.25)
    );
    c1.position.set(-0.28, 0.48, 0);
    c1.castShadow = true;
    const c2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.52, 0.78),
      sm.getColored(prop.secondaryColor ?? '#b45309', 0.68, 0.15)
    );
    c2.position.set(0.4, 0.4, -0.05);
    c2.castShadow = true;
    const c3 = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.64), sm.woodDark);
    c3.position.set(-0.08, 1.02, 0.02);
    c3.rotation.y = 0.18;
    // Black strapping bands
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.79, 0.71, 0.06), darkSteel);
    strap.position.set(-0.28, 0.48, 0);
    g.add(palletBase, c1, c2, c3, strap);
  } else if (prop.kind === 'parked_vehicle') {
    // Biome-specific Iconic Scenic Vehicle Prop (Snowcat / Forklift / Vespa / Cyber Kei-Van!)
    if (arch === 'arctic_tech') {
      // Tracked Orange-and-Black Polar Snowcat!
      const bodyMat = sm.getColored(prop.color ?? '#ea580c', 0.38, 0.42);
      for (const tx of [-0.92, 0.92]) {
        const track = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 2.95), darkSteel);
        track.position.set(tx, 0.28, 0);
        track.castShadow = true;
        g.add(track);
      }
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.72, 2.85), bodyMat);
      chassis.position.set(0, 0.76, 0);
      chassis.castShadow = true;
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.84, 1.45), bodyMat);
      cab.position.set(0, 1.52, 0.42);
      cab.castShadow = true;
      const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.56, 0.12), sm.glassCyan);
      windshield.position.set(0, 1.56, 1.15);
      windshield.rotation.x = -0.22;
      const roofBar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.12, 0.18), sm.warmLampGlow);
      roofBar.position.set(0, 2.0, 0.85);
      g.add(chassis, cab, windshield, roofBar);
    } else if (arch === 'industrial_ruhr') {
      // Classic Yellow Factory Forklift with Mast & Twin Steel Forks!
      const yMat = sm.getColored(prop.color ?? '#eab308', 0.4, 0.45);
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.88, 1.95), yMat);
      body.position.set(0, 0.62, -0.2);
      body.castShadow = true;
      const counterWt = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.76, 0.52), darkSteel);
      counterWt.position.set(0, 0.6, -1.25);
      // Roll cage pillars + roof
      for (const px of [-0.54, 0.54]) {
        for (const pz of [-0.95, 0.45]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.25, 0.08), darkSteel);
          post.position.set(px, 1.55, pz);
          g.add(post);
        }
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 1.48), darkSteel);
      roof.position.set(0, 2.18, -0.25);
      // Tall front hydraulic mast + twin forks
      for (const mx of [-0.36, 0.36]) {
        const mast = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.35, 0.12), darkSteel);
        mast.position.set(mx, 1.32, 0.92);
        const fork = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 1.18), sm.galvSteel);
        fork.position.set(mx, 0.18, 1.48);
        g.add(mast, fork);
      }
      // 4 rubber wheels
      for (const wx of [-0.66, 0.66]) {
        for (const wz of [-0.85, 0.45]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 12), darkSteel);
          wh.rotation.z = Math.PI / 2;
          wh.position.set(wx, 0.28, wz);
          g.add(wh);
        }
      }
      g.add(body, counterWt, roof);
    } else if (arch === 'cyber_tokyo' || arch === 'luxury_penthouse') {
      // Sleek Futuristic Cyber Kei-Van / Utility Pod with Neon Lightbar!
      const hullMat = sm.getColored(prop.color ?? '#334155', 0.26, 0.72);
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.95, 3.15), hullMat);
      hull.position.y = 0.72;
      hull.castShadow = true;
      const topCab = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.66, 2.25), sm.glassCyan);
      topCab.position.set(0, 1.48, -0.1);
      const headBar = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.1, 0.08), sm.cyanGlow);
      headBar.position.set(0, 0.88, 1.59);
      const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.1, 0.08), sm.pinkGlow);
      tailBar.position.set(0, 0.88, -1.59);
      for (const wx of [-0.76, 0.76]) {
        for (const wz of [-0.95, 0.95]) {
          const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12), darkSteel);
          wh.rotation.z = Math.PI / 2;
          wh.position.set(wx, 0.32, wz);
          g.add(wh);
        }
      }
      g.add(hull, topCab, headBar, tailBar);
    } else {
      // Classic Mediterranean Vintage Vespa Scooter + Wooden Delivery Crate!
      const paint = sm.getColored(prop.color ?? '#1d4ed8', 0.3, 0.45);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.48, 1.25), paint);
      body.position.set(0, 0.56, -0.1);
      body.castShadow = true;
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.76, 0.16), paint);
      shield.position.set(0, 0.72, 0.52);
      shield.rotation.x = -0.18;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.74, 8), sm.galvSteel);
      handle.rotation.z = Math.PI / 2;
      handle.position.set(0, 1.12, 0.52);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), sm.warmLampGlow);
      lamp.position.set(0, 1.12, 0.62);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.66), sm.woodDark);
      seat.position.set(0, 0.86, -0.18);
      for (const wz of [-0.58, 0.58]) {
        const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 12), darkSteel);
        wh.rotation.z = Math.PI / 2;
        wh.position.set(0, 0.24, wz);
        g.add(wh);
      }
      g.add(body, shield, handle, lamp, seat);
    }
  } else if (prop.kind === 'fountain_basin') {
    // Sculpted 2-Tier Mediterranean / Arabian Stone Fountain with Animated GLSL Water!
    const stone = sm.getColored(prop.color ?? '#d6c4a8', 0.72, 0.08);
    const outerRim = new THREE.Mesh(new THREE.CylinderGeometry(1.68, 1.82, 0.56, 10), stone);
    outerRim.position.y = 0.28;
    outerRim.castShadow = true;
    outerRim.receiveShadow = true;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 1.45, 10), stone);
    ped.position.y = 0.92;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.42, 0.28, 10), stone);
    bowl.position.y = 1.65;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), sm.goldMetal);
    finial.position.y = 1.98;
    const wMat = ctx.mats.createWaterMaterial(prop.secondaryColor ?? '#22d3ee', '#0369a1', 2.2);
    ctx.waterMats.push(wMat);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1.52, 16), wMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.58;
    pool.userData.noBatch = true;
    g.add(outerRim, ped, bowl, finial, pool);
  } else if (prop.kind === 'solar_array') {
    // Tilted Photovoltaic Collector Panels on Steel Frame!
    const cellMat = sm.getColored('#0c2d5c', 0.14, 0.72);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 1.55), sm.galvSteel);
    frame.position.y = 1.15;
    frame.rotation.x = 0.46;
    frame.castShadow = true;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.12, 1.4), cellMat);
    panel.position.y = 1.17;
    panel.rotation.x = 0.46;
    for (const lx of [-0.95, 0.95]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, 0.1), darkSteel);
      leg.position.set(lx, 0.57, -0.2);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.95), darkSteel);
      foot.position.set(lx, 0.07, 0);
      g.add(leg, foot);
    }
    g.add(frame, panel);
  } else if (prop.kind === 'server_rack') {
    // Tactical Glowing Server/Comms Cabinet with LED Bars!
    const cab = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.25, 0.85), darkSteel);
    cab.position.y = 1.125;
    cab.castShadow = true;
    g.add(cab);
    for (let r = 0; r < 6; r++) {
      const ry = 0.42 + r * 0.3;
      const tray = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.18, 0.05), sm.galvSteel);
      tray.position.set(0, ry, 0.43);
      const led = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.04, 0.06),
        r % 3 === 0 ? sm.cyanGlow : r % 3 === 1 ? sm.warmLampGlow : sm.pinkGlow
      );
      led.position.set(-0.2, ry, 0.44);
      g.add(tray, led);
    }
  } else if (prop.kind === 'sandbag_wall') {
    // 3-Course Staggered Woven Tactical Sandbag Cluster!
    for (let row = 0; row < 3; row++) {
      const count = 4 - (row === 2 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const bag = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 1), sm.sandbagMat);
        bag.scale.set(1.55, 0.62, 0.95);
        bag.position.set((i - (count - 1) * 0.5) * 0.64, 0.16 + row * 0.28, (row % 2) * 0.06);
        bag.rotation.y = ((i + row) % 3 - 1) * 0.08;
        bag.castShadow = true;
        g.add(bag);
      }
    }
  } else if (prop.kind === 'ceramic_amphorae') {
    // Hand-painted Mediterranean / Arabian Terracotta & Turquoise Amphorae Cluster!
    const v1 = sm.terracotta;
    const v2 = sm.getColored(prop.color ?? '#0f766e', 0.45, 0.18);
    for (const [ax, az, h, r, m] of [
      [-0.28, 0, 0.88, 0.25, v1],
      [0.26, 0.16, 0.68, 0.2, v2],
      [0.05, -0.34, 0.54, 0.18, v1],
    ] as Array<[number, number, number, number, THREE.Material]>) {
      const belly = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m);
      belly.scale.set(1, 1.35, 1);
      belly.position.set(ax, h * 0.45, az);
      belly.castShadow = true;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.48, r * 0.34, h * 0.36, 8), m);
      neck.position.set(ax, h * 0.86, az);
      g.add(belly, neck);
    }
  } else if (prop.kind === 'lounge_cabana') {
    // Luxury Penthouse Rooftop White-Linen Sofa, Marble Coffee Table & Brass Lamp!
    const sofa = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.44, 0.92), sm.marbleWhite);
    sofa.position.set(0, 0.22, -0.35);
    sofa.castShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.52, 0.22), sm.marbleWhite);
    back.position.set(0, 0.64, -0.72);
    const pillow1 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.16), sm.accent1);
    pillow1.position.set(-0.72, 0.6, -0.52);
    const pillow2 = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.36, 0.16), sm.accent2);
    pillow2.position.set(0.72, 0.6, -0.52);
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.34, 0.72), sm.marbleWhite);
    table.position.set(0, 0.17, 0.72);
    const tableTrim = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.05, 0.75), sm.goldMetal);
    tableTrim.position.set(0, 0.34, 0.72);
    const lampStem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.14, 1.55, 8), sm.goldMetal);
    lampStem.position.set(1.48, 0.78, -0.35);
    const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.34, 12), sm.warmLampGlow);
    lampShade.position.set(1.48, 1.62, -0.35);
    g.add(sofa, back, pillow1, pillow2, table, tableTrim, lampStem, lampShade);
  } else if (prop.kind === 'snow_bank') {
    // Sculpted Organic Multi-Lobe Alpine Snowdrift Mound!
    for (const [sx, sy, sz, r] of [
      [0, 0.14, 0, 0.85],
      [-0.65, 0.08, 0.15, 0.6],
      [0.68, 0.09, -0.1, 0.56],
    ]) {
      const mound = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 1), sm.snowMat);
      mound.scale.set(1.45, 0.52, 1.05);
      mound.position.set(sx, sy, sz);
      mound.receiveShadow = true;
      g.add(mound);
    }
  } else if (prop.kind === 'bollard_row') {
    // Row of 3 Protective Street Bollards with Reflective Accent Bands!
    const count = 3;
    const matBody = arch === 'mediterranean' || arch === 'desert_citadel' ? sm.marbleWhite : darkSteel;
    const ringMat = arch === 'cyber_tokyo' ? sm.cyanGlow : sm.orangeSafety;
    for (let i = 0; i < count; i++) {
      const bx = (i - 1) * 1.15;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.86, 10), matBody);
      post.position.set(bx, 0.43, 0);
      post.castShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.118, 0.12, 10), ringMat);
      band.position.set(bx, 0.72, 0);
      g.add(post, band);
    }
  } else if (prop.kind === 'jersey_barrier') {
    // Authentic Weathered Concrete Military Checkpoint Jersey Barrier!
    const concMat = sm.getColored('#7d8287', 0.88, 0.06);
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.28, 0.66), concMat);
    base.position.y = 0.14;
    base.castShadow = true;
    base.receiveShadow = true;
    const mid = new THREE.Mesh(new THREE.BoxGeometry(2.38, 0.42, 0.4), concMat);
    mid.position.y = 0.48;
    mid.castShadow = true;
    const top = new THREE.Mesh(new THREE.BoxGeometry(2.36, 0.26, 0.24), concMat);
    top.position.y = 0.82;
    top.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.26), ctx.mats.hazardMat);
    stripe.position.set(-0.75, 0.82, 0);
    const stripe2 = stripe.clone();
    stripe2.position.x = 0.75;
    g.add(base, mid, top, stripe, stripe2);
  } else if (prop.kind === 'hesco_barrier') {
    // Wire-Mesh Military HESCO Bastion Filled with Compacted Earth & Sandbags!
    const earthMat = sm.getColored('#7d6f5a', 0.94, 0.02);
    const cageMat = sm.getColored('#4b5259', 0.56, 0.68);
    for (const bx of [-0.62, 0.62]) {
      const fill = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.32, 1.05), earthMat);
      fill.position.set(bx, 0.66, 0);
      fill.castShadow = true;
      fill.receiveShadow = true;
      g.add(fill);
      for (const cy of [0.22, 0.66, 1.1]) {
        const wire = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.035, 1.09), cageMat);
        wire.position.set(bx, cy, 0);
        g.add(wire);
      }
    }
  } else if (prop.kind === 'debris_pile') {
    // Gritty Concrete Rubble, Broken Wood & Rusted Rebar Clutter!
    const rubMat = sm.getColored('#6b6e72', 0.92, 0.04);
    for (const [dx, dy, dz, sx, sy, sz, ry] of [
      [0, 0.14, 0, 0.75, 0.28, 0.58, 0.4],
      [-0.45, 0.09, 0.28, 0.48, 0.18, 0.42, 1.1],
      [0.48, 0.1, -0.22, 0.52, 0.2, 0.36, -0.6],
      [0.12, 0.26, -0.05, 0.36, 0.16, 0.28, 0.9],
    ]) {
      const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(0.5, 0), rubMat);
      chunk.scale.set(sx, sy, sz);
      chunk.position.set(dx, dy, dz);
      chunk.rotation.y = ry;
      chunk.castShadow = true;
      chunk.receiveShadow = true;
      g.add(chunk);
    }
    const plank = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.045, 0.18), sm.woodDark);
    plank.position.set(-0.1, 0.22, 0.22);
    plank.rotation.set(0.22, 0.65, -0.18);
    g.add(plank);
  } else if (prop.kind === 'floodlight_tower') {
    // Portable Military Work Floodlight Mast!
    const gen = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.52, 0.56), sm.getColored('#3b4235', 0.72, 0.35));
    gen.position.y = 0.26;
    gen.castShadow = true;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 3.8, 8), darkSteel);
    pole.position.y = 2.1;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.08, 0.08), darkSteel);
    bar.position.y = 3.95;
    g.add(gen, pole, bar);
    for (const lx of [-0.36, 0.36]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.18), darkSteel);
      housing.position.set(lx, 4.02, 0.06);
      housing.rotation.x = 0.32;
      const bulb = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.18), sm.warmLampGlow);
      bulb.position.set(lx, 3.99, 0.16);
      bulb.rotation.x = 0.32;
      g.add(housing, bulb);
    }
  } else if (prop.kind === 'traffic_cone_set') {
    // 3 High-Contrast Safety Cones + Striped Sawhorse Barrier!
    for (const [cx, cz] of [[-0.85, 0.1], [0.85, -0.15], [1.35, 0.35]]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), darkSteel);
      base.position.set(cx, 0.025, cz);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.56, 8), sm.orangeSafety);
      cone.position.set(cx, 0.31, cz);
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.12, 8), sm.whiteReflect);
      stripe.position.set(cx, 0.36, cz);
      g.add(base, cone, stripe);
    }
    const barBoard = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.24, 0.08), sm.orangeSafety);
    barBoard.position.set(0, 0.72, -0.2);
    const stripeCenter = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.25, 0.09), sm.whiteReflect);
    stripeCenter.position.set(0, 0.72, -0.2);
    for (const lx of [-0.62, 0.62]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.88, 0.07), darkSteel);
      leg.position.set(lx, 0.44, -0.2);
      g.add(leg);
    }
    g.add(barBoard, stripeCenter);
  }

  return g;
}

/**
 * DEADSHIFT v7 — Dense Mid-Ground World Shell (25m-44m) + Multi-Layer 360° Far Horizon Dioramas!
 * Eliminates the "floating arena" gap completely with close-in Amalfi villages & Campanile,
 * Neo Shibuya shophouses & animated Neon Metro Train, Polar Icebreaker ship & radomes,
 * Arabian Kasbah & minarets, neighboring 420m Penthouse wings & Ruhr blast-furnace pipe bridges!
 */
export function buildEpicHorizonVista(
  vista: VistaStyle,
  theme: MapTheme,
  ctx: PropBuildContext
): THREE.Group {
  const g = new THREE.Group();
  const batch = new StaticBatchBuilder();

  if (vista === 'coast') {
    const seaMat = ctx.mats.createWaterMaterial('#244352', '#0d1e29', 0.14);
    ctx.waterMats.push(seaMat);
    const sea = new THREE.Mesh(new THREE.RingGeometry(24, 195, 48), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -1.8;
    sea.userData.noBatch = true;
    g.add(sea);

    const cliffRock = new THREE.MeshStandardMaterial({ color: 0x6b6458, roughness: 0.94, flatShading: true });
    const hillGreen = new THREE.MeshStandardMaterial({ color: 0x354732, roughness: 0.92, flatShading: true });
    const villaCream = ctx.mats.createSurfaceMaterial('concrete', '#9c9282', 2, 2, false, 'ashlar_stone');
    const villaOchre = ctx.mats.createSurfaceMaterial('concrete', '#8c7a64', 2, 2, false, 'ashlar_stone');
    const villaRose = ctx.mats.createSurfaceMaterial('concrete', '#87766c', 2, 2, false, 'ashlar_stone');
    const roofTerra = new THREE.MeshStandardMaterial({ color: 0x6e3b2a, roughness: 0.86 });
    const winBlue = new THREE.MeshStandardMaterial({ color: 0x1b242e, roughness: 0.45 });
    const stoneWall = new THREE.MeshStandardMaterial({ color: 0x57524a, roughness: 0.92 });

    // --- NEW v7 MID-GROUND ARCHITECTURAL RING (27m-41m): Terraced Amalfi Coastal Village & Campanile! ---
    const houseMats = [villaCream, villaOchre, villaRose];
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2 + 0.08;
      // Leave scenic sea corridor open on south-east & north-west
      if (i === 3 || i === 12 || i === 13) continue;
      const dist = 30.5 + (i % 3) * 4.5;
      const hx = Math.cos(a) * dist;
      const hz = Math.sin(a) * dist;
      const w = 5.2 + (i % 3) * 1.8;
      const d = 4.6 + ((i + 1) % 2) * 1.6;
      const h = 6.2 + (i % 4) * 2.6;

      // Terraced cliff plinth
      const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 1.4, 3.2, d + 1.4), stoneWall);
      plinth.position.set(hx, -0.8, hz);
      plinth.rotation.y = -a;
      // Multi-story stucco house + pitched terracotta roof + dark shuttered windows
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), houseMats[i % 3]);
      body.position.set(hx, h * 0.5 + 0.5, hz);
      body.rotation.y = -a;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.76, 2.6, 4), roofTerra);
      roof.position.set(hx, h + 1.8, hz);
      roof.rotation.y = -a + Math.PI / 4;
      const win = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 1.1, d * 0.45), winBlue);
      win.position.set(hx, h * 0.65 + 0.6, hz);
      win.rotation.y = -a;
      g.add(plinth, body, roof, win);
    }

    // Iconic Italian Bell Tower (Campanile) rising right outside NW plaza!
    const campX = -31;
    const campZ = -22;
    const campShaft = new THREE.Mesh(new THREE.BoxGeometry(4.6, 18.5, 4.6), villaCream);
    campShaft.position.set(campX, 8.8, campZ);
    const campArch = new THREE.Mesh(new THREE.BoxGeometry(4.85, 2.8, 2.1), winBlue);
    campArch.position.set(campX, 15.6, campZ);
    const campArch2 = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.8, 4.85), winBlue);
    campArch2.position.set(campX, 15.6, campZ);
    const campSpire = new THREE.Mesh(new THREE.ConeGeometry(3.7, 5.2, 4), roofTerra);
    campSpire.rotation.y = Math.PI / 4;
    campSpire.position.set(campX, 20.6, campZ);
    g.add(campShaft, campArch, campArch2, campSpire);

    // Far Mediterranean Terraced Coastal Headlands & Olive Hillsides + Lighthouse + Sailboats
    const oliveHill = new THREE.MeshStandardMaterial({ color: 0x4d7c4f, roughness: 0.88, flatShading: true });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.18;
      const dist = 76 + (i % 3) * 18;
      const cx = Math.cos(a) * dist;
      const cz = Math.sin(a) * dist;
      const h = 11 + (i % 4) * 4.5;

      // Broad, low-profile terraced limestone coastal headland (never tall vertical eggs!)
      const cliff = new THREE.Mesh(new THREE.ConeGeometry(22 + (i % 3) * 6, h, 7), cliffRock);
      cliff.scale.set(1.55, 0.9, 1.15);
      cliff.position.set(cx, h * 0.28 - 2.2, cz);
      cliff.rotation.y = a + 0.4;
      const slope = new THREE.Mesh(new THREE.ConeGeometry(18 + (i % 2) * 5, h * 0.78, 7), i % 2 === 0 ? hillGreen : oliveHill);
      slope.scale.set(1.45, 0.72, 1.12);
      slope.position.set(cx + Math.cos(a + 0.9) * 8, h * 0.34 - 1.6, cz + Math.sin(a + 0.9) * 8);
      slope.rotation.y = a;
      g.add(cliff, slope);
    }

    const lhX = 28;
    const lhZ = -58;
    const lhBase = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.8, 15, 12), villaCream);
    lhBase.position.set(lhX, 7.5, lhZ);
    const lhBand = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.52, 4.2, 12), roofTerra);
    lhBand.position.set(lhX, 8.2, lhZ);
    const lhLamp = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    lhLamp.position.set(lhX, 16.0, lhZ);
    g.add(lhBase, lhBand, lhLamp);

    const sailMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6, side: THREE.DoubleSide });
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.5 });
    for (const [bx, bz, rot] of [
      [-38, -42, 0.5],
      [44, 34, -0.8],
      [-46, 36, 1.2],
      [33, 22, 0.4],
    ]) {
      const boat = new THREE.Group();
      boat.position.set(bx, -1.4, bz);
      boat.rotation.y = rot;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.65, 4.4), hullMat);
      const sail = new THREE.Mesh(new THREE.ConeGeometry(1.9, 5.2, 3), sailMat);
      sail.scale.set(0.1, 1, 1);
      sail.position.y = 3.0;
      boat.add(hull, sail);
      g.add(boat);
    }

    // Animated Circling Coastal Seagulls high in the Mediterranean sky!
    const birdsGroup = new THREE.Group();
    birdsGroup.userData.dynamic = true;
    const gullMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });
    const gulls: Array<{ pivot: THREE.Group; lw: THREE.Mesh; rw: THREE.Mesh; radius: number; y: number; speed: number; phase: number }> = [];
    for (let b = 0; b < 7; b++) {
      const p = new THREE.Group();
      const lw = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 0.22), gullMat);
      lw.position.x = -0.32;
      const rw = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.04, 0.22), gullMat);
      rw.position.x = 0.32;
      p.add(lw, rw);
      birdsGroup.add(p);
      gulls.push({
        pivot: p,
        lw,
        rw,
        radius: 16 + (b % 4) * 7,
        y: 13 + (b % 3) * 3.5,
        speed: 0.22 + (b % 3) * 0.06,
        phase: (b / 7) * Math.PI * 2,
      });
    }
    ctx.animated.push({
      update: (t) => {
        for (const gb of gulls) {
          const ang = gb.phase + t * gb.speed;
          gb.pivot.position.set(Math.cos(ang) * gb.radius, gb.y + Math.sin(t * 1.4 + gb.phase) * 0.6, Math.sin(ang) * gb.radius);
          gb.pivot.rotation.y = -ang;
          const flap = Math.sin(t * 6.5 + gb.phase) * 0.42;
          gb.lw.rotation.z = flap;
          gb.rw.rotation.z = -flap;
        }
      },
    });
    g.add(birdsGroup);
  } else if (vista === 'cyber_city') {
    const winTex1 = makeSkyscraperWindowTexture('#111827', '#38bdf8', '#f472b6');
    const winTex2 = makeSkyscraperWindowTexture('#161b2e', '#fbbf24', '#22d3ee');
    const towerMat1 = new THREE.MeshStandardMaterial({
      map: winTex1,
      emissiveMap: winTex1,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.54,
      roughness: 0.28,
      metalness: 0.7,
    });
    const towerMat2 = new THREE.MeshStandardMaterial({
      map: winTex2,
      emissiveMap: winTex2,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.5,
      roughness: 0.3,
      metalness: 0.65,
    });
    const cyanNeon = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const pinkNeon = new THREE.MeshBasicMaterial({ color: 0xf472b6 });
    const redBeacon = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    const steelViaduct = new THREE.MeshStandardMaterial({ color: 0x263142, roughness: 0.48, metalness: 0.7 });

    // --- NEW v7 MID-GROUND RING (28m-37m): Close-In Tokyo Shophouses + Elevated Metro Viaduct & Passing Neon Train! ---
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.1;
      const dist = 30.5 + (i % 2) * 4.5;
      const h = 11 + (i % 4) * 4.5;
      const w = 6.2 + (i % 2) * 2.2;
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist;
      const shop = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), i % 2 === 0 ? towerMat1 : towerMat2);
      shop.position.set(tx, h * 0.45 - 1.5, tz);
      const roofTank = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 2.2, 8), steelViaduct);
      roofTank.position.set(tx, shop.position.y + h * 0.5 + 1.1, tz);
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.38, w + 0.3), i % 2 === 0 ? cyanNeon : pinkNeon);
      rim.position.set(tx, shop.position.y + h * 0.5 - 0.25, tz);
      g.add(shop, roofTank, rim);
    }

    // Elevated Steel Metro Viaduct along North horizon (z = -31) + Animated Passing Shinkansen Neon Train!
    const viaductTrack = new THREE.Mesh(new THREE.BoxGeometry(115, 1.35, 3.6), steelViaduct);
    viaductTrack.position.set(0, 7.2, -31.5);
    const trackGlow = new THREE.Mesh(new THREE.BoxGeometry(115, 0.18, 3.78), cyanNeon);
    trackGlow.position.set(0, 7.9, -31.5);
    g.add(viaductTrack, trackGlow);
    for (let p = -48; p <= 48; p += 16) {
      const pier = new THREE.Mesh(new THREE.BoxGeometry(1.6, 12, 2.4), steelViaduct);
      pier.position.set(p, 1.2, -31.5);
      g.add(pier);
    }
    const trainGroup = new THREE.Group();
    trainGroup.userData.dynamic = true;
    trainGroup.position.set(-45, 9.2, -31.5);
    for (let car = 0; car < 4; car++) {
      const body = new THREE.Mesh(new THREE.BoxGeometry(8.5, 2.4, 2.6), steelViaduct);
      body.position.x = car * 9.1;
      const winBand = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.65, 2.68), cyanNeon);
      winBand.position.set(car * 9.1, 0.3, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.22, 2.7), pinkNeon);
      stripe.position.set(car * 9.1, -0.55, 0);
      trainGroup.add(body, winBand, stripe);
    }
    ctx.animated.push({
      update: (t) => {
        const span = 140;
        trainGroup.position.x = ((t * 19) % span) - span * 0.5 - 12;
      },
    });
    g.add(trainGroup);

    // 2-Ring Far Cyberpunk Shinjuku Skyline (54 Towers)
    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 26 : 28;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring * 0.14;
        const dist = ring === 0 ? 44 + (i % 3) * 8 : 76 + (i % 4) * 14;
        const h = (ring === 0 ? 30 : 50) + ((i * 7) % 6) * 10;
        const w = 7 + (i % 3) * 3.5;
        const d = 7 + ((i + 1) % 3) * 3.5;
        const tx = Math.cos(a) * dist;
        const tz = Math.sin(a) * dist;

        const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), i % 2 === 0 ? towerMat1 : towerMat2);
        tower.position.set(tx, h * 0.38 - 8, tz);
        const topY = tower.position.y + h * 0.5;
        const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 4.5, d * 0.68), i % 2 === 0 ? towerMat2 : towerMat1);
        crown.position.set(tx, topY + 2.2, tz);
        const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.85, d + 0.35), i % 2 === 0 ? cyanNeon : pinkNeon);
        strip.position.set(tx, topY - 1.2, tz);
        g.add(tower, crown, strip);

        if (i % 3 === 0) {
          const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, 11, 6), steelViaduct);
          spire.position.set(tx, topY + 9.5, tz);
          const blink = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 6), redBeacon);
          blink.position.set(tx, topY + 15.1, tz);
          g.add(spire, blink);
        }
      }
    }

    // Animated Circling Sky-Traffic Light Trails
    const trafficGroup = new THREE.Group();
    trafficGroup.userData.dynamic = true;
    const carMeshes: Array<{ mesh: THREE.Mesh; radius: number; y: number; speed: number; phase: number }> = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.28, 3.6), i % 2 === 0 ? cyanNeon : pinkNeon);
      trafficGroup.add(m);
      carMeshes.push({
        mesh: m,
        radius: 33 + (i % 4) * 7,
        y: 12 + (i % 5) * 4.5,
        speed: (i % 2 === 0 ? 1 : -1) * (0.14 + (i % 3) * 0.05),
        phase: (i / 14) * Math.PI * 2,
      });
    }
    ctx.animated.push({
      update: (t) => {
        for (const c of carMeshes) {
          const ang = c.phase + t * c.speed;
          c.mesh.position.set(Math.cos(ang) * c.radius, c.y, Math.sin(ang) * c.radius);
          c.mesh.rotation.y = -ang + (c.speed > 0 ? 0 : Math.PI);
        }
      },
    });
    g.add(trafficGroup);
  } else if (vista === 'alpine') {
    const snowGround = new THREE.Mesh(
      new THREE.RingGeometry(24, 195, 48),
      new THREE.MeshStandardMaterial({ color: 0xcbe0f2, roughness: 0.86 })
    );
    snowGround.rotation.x = -Math.PI / 2;
    snowGround.position.y = -1.4;
    g.add(snowGround);

    const graniteMat = new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.86, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xe6f1fa, roughness: 0.72, flatShading: true });
    const polarRed = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45, metalness: 0.42 });
    const polarWhite = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.3 });
    const darkHull = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.65 });
    const orangeTip = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 });

    // --- NEW v7 MID-GROUND ARCTIC SHELL (27m-42m): Polar Icebreaker Ship, Geodesic Radomes & Supply Hangars! ---
    // Iconic Red-and-White Arctic Icebreaker moored at East Dock (x = +35, z = 0)!
    const shipHull = new THREE.Mesh(new THREE.BoxGeometry(8.5, 6.2, 34), polarRed);
    shipHull.position.set(36, 1.8, -2);
    const shipDeck = new THREE.Mesh(new THREE.BoxGeometry(8.8, 0.8, 34.4), darkHull);
    shipDeck.position.set(36, 5.1, -2);
    const shipBridge = new THREE.Mesh(new THREE.BoxGeometry(6.8, 7.2, 10.5), polarWhite);
    shipBridge.position.set(36, 8.8, -6);
    const shipGlass = new THREE.Mesh(new THREE.BoxGeometry(7.0, 1.8, 8.2), darkHull);
    shipGlass.position.set(36, 10.4, -5.2);
    const shipFunnel = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 4.6, 10), orangeTip);
    shipFunnel.position.set(36, 13.8, -8.5);
    g.add(shipHull, shipDeck, shipBridge, shipGlass, shipFunnel);

    // Geodesic Polar Radar Domes & Hangar Quonset huts on West & North ridge!
    for (const [rx, rz, rr] of [
      [-33, -18, 4.6],
      [-36, 14, 3.8],
      [-14, -33, 5.2],
      [16, -34, 4.1],
    ]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(rr * 0.92, rr, 3.5, 12), darkHull);
      base.position.set(rx, 0.8, rz);
      const dome = new THREE.Mesh(new THREE.IcosahedronGeometry(rr, 1), polarWhite);
      dome.position.set(rx, 4.2, rz);
      g.add(base, dome);
    }

    // Far 2-Ring Sculpted Wide Alpine Massifs
    for (let ring = 0; ring < 2; ring++) {
      const cnt = ring === 0 ? 14 : 18;
      for (let i = 0; i < cnt; i++) {
        const a = (i / cnt) * Math.PI * 2 + ring * 0.22;
        const dist = ring === 0 ? 64 + (i % 3) * 14 : 108 + (i % 3) * 18;
        const h = (ring === 0 ? 22 : 36) + ((i * 5) % 4) * 7;
        const rad = (ring === 0 ? 26 : 36) + (i % 3) * 7;
        const mx = Math.cos(a) * dist;
        const mz = Math.sin(a) * dist;

        const base = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 8), graniteMat);
        base.scale.set(1.25, 1.0, 0.88);
        base.position.set(mx, h * 0.34 - 2.5, mz);
        base.rotation.y = a + 0.5;
        const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.62, h * 0.48, 8), snowMat);
        cap.scale.set(1.22, 1.0, 0.86);
        cap.position.set(mx, h * 0.58 - 1.5, mz);
        cap.rotation.y = a + 0.5;
        const spur = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.58, h * 0.68, 7), graniteMat);
        spur.position.set(
          mx + Math.cos(a + 1.2) * rad * 0.42,
          h * 0.26 - 2,
          mz + Math.sin(a + 1.2) * rad * 0.42
        );
        g.add(base, cap, spur);
      }
    }

    // Animated Rotating Arctic Wind Turbines
    for (const [wx, wz] of [
      [-38, -36],
      [42, -32],
      [36, 40],
    ]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.72, 18, 8), polarWhite);
      tower.position.set(wx, 8.5, wz);
      const rotor = new THREE.Group();
      rotor.position.set(wx, 17.5, wz + 0.6);
      rotor.userData.dynamic = true;
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(
          new THREE.BoxGeometry(0.38, 6.2, 0.14),
          b === 0 ? orangeTip : polarWhite
        );
        blade.position.y = 3.1;
        const holder = new THREE.Group();
        holder.rotation.z = (b / 3) * Math.PI * 2;
        holder.add(blade);
        rotor.add(holder);
      }
      ctx.animated.push({
        update: (_t, dt) => {
          rotor.rotation.z += dt * 1.15;
        },
      });
      g.add(tower, rotor);
    }
  } else if (vista === 'desert_oasis') {
    const dunes = new THREE.Mesh(
      new THREE.RingGeometry(24, 195, 48),
      new THREE.MeshStandardMaterial({ color: 0xc99654, roughness: 0.9 })
    );
    dunes.rotation.x = -Math.PI / 2;
    dunes.position.y = -1.2;
    g.add(dunes);

    const mesaMat = new THREE.MeshStandardMaterial({ color: 0xb0753f, roughness: 0.86, flatShading: true });
    const mesaCap = new THREE.MeshStandardMaterial({ color: 0xd6a060, roughness: 0.82, flatShading: true });
    const domeTeal = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.28, metalness: 0.42 });
    const goldSpire = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.85 });
    const darkArch = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.9 });

    // --- NEW v7 MID-GROUND KASBAH SHELL (28m-40m): Sandstone Bazaar Houses & Twin Turquoise Minarets! ---
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + 0.12;
      const dist = 31 + (i % 3) * 4;
      const hx = Math.cos(a) * dist;
      const hz = Math.sin(a) * dist;
      const h = 6.8 + (i % 4) * 2.5;
      const w = 6.2 + (i % 2) * 2.4;
      const kasbah = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), i % 2 === 0 ? mesaCap : mesaMat);
      kasbah.position.set(hx, h * 0.5 - 0.5, hz);
      kasbah.rotation.y = -a;
      const win = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 1.6, 1.8), darkArch);
      win.position.set(hx, h * 0.65, hz);
      win.rotation.y = -a;
      g.add(kasbah, win);
      if (i % 4 === 0) {
        const miniDome = new THREE.Mesh(
          new THREE.SphereGeometry(w * 0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
          domeTeal
        );
        miniDome.position.set(hx, h - 0.5, hz);
        g.add(miniDome);
      }
    }
    // Twin Soaring Oasis Minarets right beyond north courtyard!
    for (const [mx, mz] of [[-24, -34], [24, -34]]) {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.3, 19, 10), mesaCap);
      shaft.position.set(mx, 9, mz);
      const balc = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.2, 1.2, 10), domeTeal);
      balc.position.set(mx, 16.2, mz);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(2.1, 4.5, 10), domeTeal);
      cap.position.set(mx, 20.6, mz);
      const fin = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 2.5, 6), goldSpire);
      fin.position.set(mx, 23.6, mz);
      g.add(shaft, balc, cap, fin);
    }

    // Far Canyon Mesas + Distant Domed Citadel + Ancient Aqueduct
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.15;
      const dist = 62 + (i % 3) * 20;
      const h = 16 + (i % 4) * 7;
      const mesa = new THREE.Mesh(new THREE.CylinderGeometry(11 + (i % 3) * 3, 18 + (i % 3) * 4, h, 7), mesaMat);
      mesa.position.set(Math.cos(a) * dist, h * 0.42 - 1.5, Math.sin(a) * dist);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(10.5 + (i % 3) * 3, 11.4 + (i % 3) * 3, 2.2, 7), mesaCap);
      cap.position.set(mesa.position.x, mesa.position.y + h * 0.5, mesa.position.z);
      g.add(mesa, cap);
    }

    const citX = 36;
    const citZ = -62;
    const citBase = new THREE.Mesh(new THREE.BoxGeometry(22, 16, 16), mesaCap);
    citBase.position.set(citX, 7, citZ);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(7.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), domeTeal);
    dome.position.set(citX, 15, citZ);
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.6, 4.5, 6), goldSpire);
    finial.position.set(citX, 23.5, citZ);
    g.add(citBase, dome, finial);

    for (let p = 0; p < 8; p++) {
      const pz = -42 + p * 11;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 14, 2.6), mesaMat);
      pier.position.set(-54, 6, pz);
      g.add(pier);
    }
    const aqTop = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.6, 86), mesaCap);
    aqTop.position.set(-54, 13.5, -3.5);
    g.add(aqTop);
  } else if (vista === 'skyline') {
    const cloudBright = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92 });
    const cloudShadow = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.94 });
    const luxTex = makeSkyscraperWindowTexture('#1e293b', '#fef08a', '#bae6fd');
    const luxMat = new THREE.MeshStandardMaterial({
      map: luxTex,
      roughness: 0.16,
      metalness: 0.85,
      envMapIntensity: 1.4,
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.88 });
    const marbleMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.1 });

    // --- NEW v7 MID-GROUND 420m PENTHOUSE WINGS & HELIPAD CONTROL TOWER (28m-40m)! ---
    for (const [wx, wz, h] of [
      [-34, -18, 18],
      [34, -18, 22],
      [-34, 18, 16],
      [34, 18, 19],
    ]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(10, h, 14), luxMat);
      wing.position.set(wx, h * 0.25 - 4, wz);
      const terrace = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.85, 15.2), marbleMat);
      terrace.position.set(wx, wing.position.y + h * 0.5, wz);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.25, 15.5), goldMat);
      trim.position.set(wx, wing.position.y + h * 0.5 + 0.5, wz);
      g.add(wing, terrace, trim);
    }

    for (let i = 0; i < 42; i++) {
      const a = (i / 42) * Math.PI * 2;
      const dist = 34 + (i % 5) * 16;
      const puff = new THREE.Mesh(
        new THREE.DodecahedronGeometry(9 + (i % 4) * 3.5, 1),
        i % 3 === 0 ? cloudShadow : cloudBright
      );
      puff.scale.set(1.75, 0.42, 1.55);
      puff.position.set(Math.cos(a) * dist, -5.2 - (i % 3) * 2.2, Math.sin(a) * dist);
      g.add(puff);
    }

    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + 0.15;
      const dist = 56 + (i % 3) * 16;
      const h = 44 + (i % 5) * 14;
      const w = 9 + (i % 3) * 3;
      const tx = Math.cos(a) * dist;
      const tz = Math.sin(a) * dist;
      const spire = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), luxMat);
      spire.position.set(tx, h * 0.24 - 14, tz);
      const crown = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 1.2, w + 0.4), goldMat);
      crown.position.set(tx, spire.position.y + h * 0.5 - 0.6, tz);
      const needle = new THREE.Mesh(new THREE.ConeGeometry(1.2, 12, 6), goldMat);
      needle.position.set(tx, spire.position.y + h * 0.5 + 6, tz);
      g.add(spire, crown, needle);
    }
  } else {
    // GOLDEN-HOUR RUHR INDUSTRIAL SHELL (WERK 04 + TESTBAHN 04)
    const ground = new THREE.Mesh(
      new THREE.RingGeometry(24, 195, 40),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.hemiGround), roughness: 0.92 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.8;
    g.add(ground);

    const steelDark = new THREE.MeshStandardMaterial({ color: 0x262f3b, roughness: 0.68, metalness: 0.6 });
    const concreteInd = new THREE.MeshStandardMaterial({ color: 0x525d6b, roughness: 0.88 });
    const brickHall = new THREE.MeshStandardMaterial({ color: 0x8b3e2b, roughness: 0.84 });
    const craneAmber = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.48, metalness: 0.45 });
    const redLight = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    // --- NEW v7 MID-GROUND FACTORY HALLS & BLAST-FURNACE PIPE BRIDGES (28m-40m)! ---
    for (const [hx, hz, w, d, h] of [
      [-34, -14, 12, 22, 11],
      [34, -14, 12, 24, 12],
      [-34, 18, 11, 16, 9],
      [34, 18, 11, 16, 10],
    ]) {
      const hall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), brickHall);
      hall.position.set(hx, h * 0.5 - 0.5, hz);
      const roofBeam = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 1.4, d + 0.6), steelDark);
      roofBeam.position.set(hx, h + 0.2, hz);
      g.add(hall, roofBeam);
    }
    // Overhead Steel Blast-Furnace Pipe Bridge spanning north perimeter (z = -31)!
    const pipeBridge = new THREE.Mesh(new THREE.BoxGeometry(74, 2.2, 2.4), steelDark);
    pipeBridge.position.set(0, 12.5, -31);
    const bigPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 74, 10), craneAmber);
    bigPipe.rotation.z = Math.PI / 2;
    bigPipe.position.set(0, 14.2, -31);
    g.add(pipeBridge, bigPipe);

    for (const [cx, cz, h] of [
      [-52, -48, 28],
      [-34, -58, 24],
      [48, -52, 30],
    ]) {
      const cool = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 8.8, h, 14), concreteInd);
      cool.position.set(cx, h * 0.48, cz);
      g.add(cool);
    }
    for (const [sx, sz, h] of [
      [38, 42, 36],
      [-48, 34, 32],
      [58, -12, 38],
    ]) {
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, h, 10), steelDark);
      stack.position.set(sx, h * 0.5, sz);
      const warn = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 6), redLight);
      warn.position.set(sx, h + 0.4, sz);
      g.add(stack, warn);
    }
    for (const [gx, gz, rot] of [
      [42, -8, 0.3],
      [-46, -8, -0.4],
    ]) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(2.2, 22, 2.2), craneAmber);
      mast.position.set(gx, 11, gz);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(24, 1.8, 1.8), craneAmber);
      boom.position.set(gx, 21.5, gz);
      boom.rotation.y = rot;
      g.add(mast, boom);
    }
  }

  batch.absorbStaticTree(g);
  return batch.build(`HorizonVista_${vista}`);
}
