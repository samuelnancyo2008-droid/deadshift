import * as THREE from 'three';
import type { MapProp, MapTheme, VistaStyle } from '@deadshift/shared';
import type { MaterialLibrary } from './materials.js';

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

  // Double neon/painted border frame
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
  // Subtle fabric fold shadow along bottom hem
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
  // Illuminated drink display rows
  const colors = ['#38bdf8', '#f472b6', '#4ade80', '#fbbf24', '#fb7185', '#a78bfa'];
  for (let r = 0; r < 4; r++) {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(14, 52 + r * 34, 132, 26);
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = colors[(r * 2 + i) % colors.length];
      ctx.fillRect(20 + i * 20, 56 + r * 34, 12, 18);
    }
  }
  // Dispenser slot
  ctx.fillStyle = '#020617';
  ctx.fillRect(24, 196, 112, 42);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 196, 112, 42);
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

/**
 * Builds all 26 rich Valorant/Fortnite Stylized-PBR 3D Biome Props,
 * Wayfinding Murals, Overhead String Lights & Landmark Installations.
 */
export function buildDetailedMapProp(
  prop: MapProp,
  theme: MapTheme,
  ctx: PropBuildContext
): THREE.Object3D {
  const g = new THREE.Group();
  const sc = prop.scale ?? 1;
  g.position.set(prop.pos.x, prop.pos.y, prop.pos.z);
  if (prop.rotY) g.rotation.y = prop.rotY;
  g.scale.setScalar(sc);

  const darkSteel = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.42,
    metalness: 0.72,
  });

  // ---------------------------------------------------------------------------
  // 1. BOTANICAL PROPS (PALM, SAKURA, PINE, CYPRESS, MARBLE PLANTER)
  // ---------------------------------------------------------------------------
  if (prop.kind === 'palm_tree') {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7c4d2b, roughness: 0.88 });
    const leafDark = new THREE.MeshStandardMaterial({
      color: 0x15803d,
      roughness: 0.62,
      side: THREE.DoubleSide,
    });
    const leafBright = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      roughness: 0.58,
      side: THREE.DoubleSide,
    });
    // Stone planter base ring
    const baseRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.72, 0.34, 10),
      new THREE.MeshStandardMaterial({ color: 0x5c4738, roughness: 0.85 })
    );
    baseRing.position.y = 0.17;
    g.add(baseRing);

    let topX = 0;
    for (let i = 0; i < 7; i++) {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18 - i * 0.014, 0.24 - i * 0.015, 0.72, 8),
        trunkMat
      );
      topX = Math.sin(i * 0.22) * 0.32;
      seg.position.set(topX, 0.48 + i * 0.65, 0);
      seg.rotation.z = -0.055 * i;
      seg.castShadow = true;
      g.add(seg);
    }
    const topY = 4.95;
    // Cluster of coconuts
    const cocoMat = new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.85 });
    for (let c = 0; c < 4; c++) {
      const ca = (c / 4) * Math.PI * 2;
      const coco = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), cocoMat);
      coco.position.set(topX + Math.cos(ca) * 0.2, topY - 0.15, Math.sin(ca) * 0.2);
      g.add(coco);
    }
    // 10 layered arched fronds (inner sunlit + outer deep emerald!)
    for (let f = 0; f < 10; f++) {
      const a = (f / 10) * Math.PI * 2 + (f % 2) * 0.18;
      const inner = f % 2 === 0;
      const pivot = new THREE.Group();
      pivot.position.set(topX, topY, 0);
      pivot.rotation.y = a;
      const frond1 = new THREE.Mesh(
        new THREE.ConeGeometry(0.46, 1.85, 5),
        inner ? leafBright : leafDark
      );
      frond1.scale.set(1.0, 1.0, 0.18);
      frond1.position.set(0.85, inner ? 0.18 : -0.05, 0);
      frond1.rotation.z = inner ? -1.12 : -1.36;
      frond1.castShadow = true;
      pivot.add(frond1);
      g.add(pivot);
    }
  } else if (prop.kind === 'sakura_tree') {
    const barkMat = new THREE.MeshStandardMaterial({ color: 0x3b261d, roughness: 0.9 });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.34, 2.5, 9), barkMat);
    trunk.position.y = 1.25;
    trunk.castShadow = true;
    g.add(trunk);
    // Sculpted dark branching limbs
    for (const [bx, bz, rz, rx] of [
      [-0.45, 0.18, 0.55, 0.2],
      [0.48, -0.15, -0.52, -0.18],
      [0.05, 0.42, 0.12, -0.48],
    ]) {
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 1.35, 7), barkMat);
      limb.position.set(bx, 2.45, bz);
      limb.rotation.set(rx, 0, rz);
      g.add(limb);
    }
    // Layered multi-tone Sakura blossom clouds (deep rose shadow underside + bright pink crown!)
    const pinkLight = new THREE.MeshStandardMaterial({ color: 0xfbcfe8, roughness: 0.72 });
    const pinkMid = new THREE.MeshStandardMaterial({ color: 0xf472b6, roughness: 0.75 });
    const pinkDeep = new THREE.MeshStandardMaterial({ color: 0xdb2777, roughness: 0.78 });
    for (const [bx, by, bz, br, mat] of [
      [0, 3.45, 0, 1.45, pinkLight],
      [-1.05, 2.95, 0.45, 1.08, pinkMid],
      [1.05, 3.05, -0.4, 1.12, pinkMid],
      [0.25, 3.85, 0.7, 0.98, pinkLight],
      [-0.5, 2.65, -0.75, 0.88, pinkDeep],
      [0.75, 2.65, 0.65, 0.86, pinkDeep],
    ] as Array<[number, number, number, number, THREE.Material]>) {
      const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(br, 1), mat);
      crown.position.set(bx, by, bz);
      crown.scale.set(1.18, 0.76, 1.15);
      crown.castShadow = true;
      g.add(crown);
    }
    // Hanging glowing Japanese paper lantern under branch!
    const lantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffb703 })
    );
    lantern.scale.set(0.85, 1.25, 0.85);
    lantern.position.set(0.82, 2.25, 0.35);
    g.add(lantern);
  } else if (prop.kind === 'pine_tree') {
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.28, 1.8, 8),
      new THREE.MeshStandardMaterial({ color: 0x452c1a, roughness: 0.92 })
    );
    trunk.position.y = 0.9;
    g.add(trunk);
    const pineDark = new THREE.MeshStandardMaterial({ color: 0x0f4c45, roughness: 0.84 });
    const snowCap = new THREE.MeshStandardMaterial({ color: 0xe6f2fa, roughness: 0.72 });
    for (let i = 0; i < 4; i++) {
      const r = 1.65 - i * 0.32;
      const y = 1.85 + i * 1.05;
      const bough = new THREE.Mesh(new THREE.ConeGeometry(r, 1.75, 8), pineDark);
      bough.position.y = y;
      bough.castShadow = true;
      const snow = new THREE.Mesh(new THREE.ConeGeometry(r * 0.78, 0.95, 8), snowCap);
      snow.position.y = y + 0.48;
      g.add(bough, snow);
    }
  } else if (prop.kind === 'cypress_tree') {
    const pot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.46, 0.36, 0.65, 10),
      new THREE.MeshStandardMaterial({ color: 0xb4532a, roughness: 0.78 })
    );
    pot.position.y = 0.325;
    pot.castShadow = true;
    const foli1 = new THREE.Mesh(
      new THREE.ConeGeometry(0.56, 3.8, 9),
      new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.76 })
    );
    foli1.position.y = 2.45;
    foli1.castShadow = true;
    const foli2 = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 2.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.72 })
    );
    foli2.position.y = 3.65;
    g.add(pot, foli1, foli2);
  } else if (prop.kind === 'marble_planter') {
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.75, 0.78, 1.75),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.25, metalness: 0.08 })
    );
    box.position.y = 0.39;
    box.castShadow = true;
    box.receiveShadow = true;
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(1.88, 0.1, 1.88),
      new THREE.MeshStandardMaterial({ color: 0xca8a04, roughness: 0.28, metalness: 0.82 })
    );
    rim.position.y = 0.78;
    const soil = new THREE.Mesh(
      new THREE.BoxGeometry(1.58, 0.06, 1.58),
      new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.95 })
    );
    soil.position.y = 0.76;
    g.add(box, rim, soil);
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const blade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.25, 4), leafMat);
      blade.scale.set(1, 1, 0.18);
      blade.position.set(Math.cos(a) * 0.34, 1.25, Math.sin(a) * 0.34);
      blade.rotation.y = -a;
      blade.rotation.z = -0.58;
      g.add(blade);
    }
  }

  // ---------------------------------------------------------------------------
  // 2. OVERHEAD ENVIRONMENTAL STORYTELLING (LIGHTS, LANTERNS, BANNERS, CRANES!)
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
    const wire = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 18, 0.024, 5, false),
      darkSteel
    );
    g.add(wire);

    const isLantern = prop.kind === 'lantern_string';
    const bulbCount = Math.max(5, Math.min(12, Math.floor(dist / (isLantern ? 1.55 : 1.05))));
    const c1 = new THREE.Color(prop.color ?? (isLantern ? '#f43f5e' : '#fde047'));
    const c2 = new THREE.Color(prop.secondaryColor ?? (isLantern ? '#fbbf24' : '#ffedd5'));
    const mat1 = new THREE.MeshBasicMaterial({ color: c1 });
    const mat2 = new THREE.MeshBasicMaterial({ color: c2 });

    for (let i = 1; i < bulbCount; i++) {
      const f = i / bulbCount;
      const bp = curve.getPoint(f);
      if (isLantern) {
        const lan = new THREE.Mesh(
          new THREE.SphereGeometry(0.21, 10, 8),
          i % 2 === 0 ? mat1 : mat2
        );
        lan.scale.set(0.85, 1.32, 0.85);
        lan.position.set(bp.x, bp.y - 0.28, bp.z);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 8), darkSteel);
        cap.position.set(bp.x, bp.y - 0.05, bp.z);
        g.add(lan, cap);
      } else {
        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.09, 8, 6),
          i % 2 === 0 ? mat1 : mat2
        );
        bulb.position.set(bp.x, bp.y - 0.11, bp.z);
        g.add(bulb);
      }
    }
  } else if (prop.kind === 'banner_flag') {
    const col1 = new THREE.Color(prop.color ?? theme.accentPrimary);
    const col2 = new THREE.Color(prop.secondaryColor ?? theme.accentSecondary);
    if (prop.endPos) {
      // Overhead triangular festive pennant garland across street!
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
      const m1 = new THREE.MeshStandardMaterial({ color: col1, roughness: 0.72, side: THREE.DoubleSide });
      const m2 = new THREE.MeshStandardMaterial({ color: col2, roughness: 0.72, side: THREE.DoubleSide });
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
      // Vertical hanging architectural wall banner tapestry
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 8), darkSteel);
      bar.rotation.z = Math.PI / 2;
      const cloth = new THREE.Mesh(
        new THREE.BoxGeometry(1.05, 2.35, 0.04),
        new THREE.MeshStandardMaterial({ color: col1, roughness: 0.78 })
      );
      cloth.position.y = -1.2;
      cloth.castShadow = true;
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(1.07, 0.28, 0.055),
        new THREE.MeshStandardMaterial({ color: col2, roughness: 0.5 })
      );
      stripe.position.y = -1.78;
      g.add(bar, cloth, stripe);
    }
  } else if (prop.kind === 'gantry_crane') {
    const span = prop.size?.x ?? 18;
    const craneYellow = new THREE.MeshStandardMaterial({
      color: new THREE.Color(prop.color ?? '#eab308'),
      roughness: 0.42,
      metalness: 0.55,
    });
    for (const gz of [-0.55, 0.55]) {
      const girder = new THREE.Mesh(new THREE.BoxGeometry(span, 0.72, 0.32), craneYellow);
      girder.position.z = gz;
      girder.castShadow = true;
      g.add(girder);
    }
    // Trolley winch & hanging steel hook
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.65, 1.55), darkSteel);
    trolley.position.set(span * 0.12, -0.35, 0);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 6), darkSteel);
    cable.position.set(span * 0.12, -1.65, 0);
    const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 0.34), craneYellow);
    hookBlock.position.set(span * 0.12, -2.75, 0);
    g.add(trolley, cable, hookBlock);
  } else if (prop.kind === 'vent_duct') {
    const sz = prop.size ?? { x: 8, y: 0.65, z: 0.8 };
    const ductMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.36,
      metalness: 0.78,
    });
    const duct = new THREE.Mesh(new THREE.BoxGeometry(sz.x, sz.y, sz.z), ductMat);
    duct.castShadow = true;
    g.add(duct);
    const ribs = Math.max(2, Math.floor(Math.max(sz.x, sz.z) / 2.2));
    const alongX = sz.x >= sz.z;
    for (let i = 0; i <= ribs; i++) {
      const off = ((i / ribs) - 0.5) * (alongX ? sz.x : sz.z);
      const flange = new THREE.Mesh(
        new THREE.BoxGeometry(alongX ? 0.12 : sz.x + 0.1, sz.y + 0.1, alongX ? sz.z + 0.1 : 0.12),
        darkSteel
      );
      flange.position.set(alongX ? off : 0, 0, alongX ? 0 : off);
      g.add(flange);
    }
  } else if (prop.kind === 'pipe_cluster') {
    const len = prop.size?.x ?? 6;
    const pCol = new THREE.Color(prop.color ?? '#ea580c');
    const pMat = new THREE.MeshStandardMaterial({ color: pCol, roughness: 0.42, metalness: 0.68 });
    for (const [py, r] of [[-0.22, 0.1], [0, 0.13], [0.24, 0.09]]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10), pMat);
      pipe.rotation.z = Math.PI / 2;
      pipe.position.y = py;
      g.add(pipe);
    }
  } else if (prop.kind === 'glass_pergola') {
    const sz = prop.size ?? { x: 6.5, y: 3.4, z: 4.0 };
    const goldMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(prop.color ?? '#ca8a04'),
      roughness: 0.25,
      metalness: 0.85,
    });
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
    const mainCol = new THREE.Color(prop.color ?? theme.accentPrimary);
    const stoneMat = new THREE.MeshStandardMaterial({ color: mainCol, roughness: 0.55, metalness: 0.18 });
    const trimMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(theme.plinthColor ?? '#2b3648'),
      roughness: 0.65,
      metalness: 0.25,
    });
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
    const keystone = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.85, 1.05),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.accentSecondary), roughness: 0.4 })
    );
    keystone.position.y = 4.58;
    g.add(lintel, cornice, keystone);
  } else if (prop.kind === 'awning') {
    const tex = makeStripedCanopyTexture(
      prop.color ?? theme.accentPrimary,
      prop.secondaryColor ?? '#f8fafc'
    );
    const w = prop.size?.x ?? 3.8;
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.1, 1.65),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.74 })
    );
    canopy.rotation.x = 0.28;
    canopy.castShadow = true;
    // Decorative scalloped valance front edge
    const valance = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.28, 0.06),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.74 })
    );
    valance.position.set(0, -0.34, 0.78);
    // Wrought-iron side support brackets
    for (const bx of [-w * 0.46, w * 0.46]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.65), darkSteel);
      strut.position.set(bx, -0.25, 0);
      g.add(strut);
    }
    g.add(canopy, valance);
  } else if (prop.kind === 'market_stall') {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.82 });
    const tex = makeStripedCanopyTexture(
      prop.color ?? '#c2522d',
      prop.secondaryColor ?? '#fef3c7'
    );
    const counter = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.95, 1.25), woodMat);
    counter.position.y = 0.475;
    counter.castShadow = true;
    g.add(counter);
    for (const px of [-1.45, 1.45]) {
      for (const pz of [-0.55, 0.55]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.55, 0.1), woodMat);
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
    // Vibrant spice baskets / produce crates on counter
    for (const [cx, col] of [[-0.9, 0xd97706], [0, 0xdc2626], [0.9, 0x0d9488]] as Array<[number, number]>) {
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.24, 0.26, 10),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.65 })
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
    const w = prop.size?.x ?? 2.8;
    const h = prop.size?.y ?? 0.88;
    const backing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.07), darkSteel);
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex })
    );
    face.position.z = 0.042;
    g.add(backing, face);
  } else if (prop.kind === 'vending_machine') {
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.15, 0.78),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(prop.color ?? '#1e293b'),
        roughness: 0.32,
        metalness: 0.65,
      })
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
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(1.35, 0.86, 0.68),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.52, metalness: 0.55 })
    );
    box.position.y = 0.43;
    box.castShadow = true;
    const grille = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.08, 14),
      darkSteel
    );
    grille.rotation.x = Math.PI / 2;
    grille.position.set(-0.22, 0.44, 0.34);
    g.add(box, grille);
  } else if (prop.kind === 'cryo_tank') {
    const col = new THREE.Color(prop.color ?? '#38bdf8');
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.38, 1.45), darkSteel);
    pedestal.position.y = 0.19;
    const glassTank = new THREE.Mesh(
      new THREE.CylinderGeometry(0.56, 0.56, 2.35, 16),
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.75,
        roughness: 0.16,
        metalness: 0.25,
      })
    );
    glassTank.position.y = 1.55;
    glassTank.castShadow = true;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.24, 16), darkSteel);
    capTop.position.y = 2.78;
    const collarMid = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.06, 8, 20), darkSteel);
    collarMid.rotation.x = Math.PI / 2;
    collarMid.position.y = 1.55;
    g.add(pedestal, glassTank, capTop, collarMid);
  } else if (prop.kind === 'barrel_stack') {
    const c1 = new THREE.MeshStandardMaterial({
      color: new THREE.Color(prop.color ?? '#b45309'),
      roughness: 0.45,
      metalness: 0.65,
    });
    const c2 = new THREE.MeshStandardMaterial({
      color: new THREE.Color(prop.secondaryColor ?? '#1d4ed8'),
      roughness: 0.45,
      metalness: 0.65,
    });
    for (const [bx, bz, m] of [[-0.38, 0, c1], [0.38, 0.12, c2], [0, -0.58, c1]] as Array<[number, number, THREE.Material]>) {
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
    g.add(surf);
  } else if (prop.kind === 'holo_beacon') {
    const col = new THREE.Color(prop.color ?? theme.accentPrimary);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.08, 0.08, 24), darkSteel);
    pad.position.y = 0.04;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.18, 1.36, 32),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;

    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.75, 0.035, 8, 28),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.78 })
    );
    orbitRing.position.y = 2.6;

    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(0.95, 4.4, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    beam.position.y = 2.25;

    const badgeTex = makeCrispSignTexture(`SITE ${prop.label ?? 'A'}`, prop.color ?? theme.accentPrimary);
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(1.85, 0.58),
      new THREE.MeshBasicMaterial({ map: badgeTex, transparent: true, side: THREE.DoubleSide })
    );
    badge.position.y = 3.55;

    ctx.animated.push({
      update: (t) => {
        orbitRing.rotation.y = t * 1.1;
        orbitRing.rotation.x = Math.sin(t * 0.9) * 0.35;
        badge.rotation.y = t * 0.45;
      },
    });
    g.add(pad, ring, orbitRing, beam, badge);
  } else if (prop.kind === 'helipad') {
    const tex = makeHelipadTexture(prop.color ?? '#eab308');
    const pad = new THREE.Mesh(
      new THREE.CircleGeometry(4.6, 36),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.92, depthWrite: false })
    );
    pad.rotation.x = -Math.PI / 2;
    g.add(pad);
    // 8 perimeter aviation LED beacons
    const ledMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const led = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), ledMat);
      led.position.set(Math.cos(a) * 4.5, 0.08, Math.sin(a) * 4.5);
      g.add(led);
    }
  } else if (prop.kind === 'radar_dish') {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.48, 2.2, 8), darkSteel);
    mast.position.y = 1.1;
    const pivot = new THREE.Group();
    pivot.position.y = 2.2;
    const dish = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(prop.color ?? '#e2e8f0'),
        roughness: 0.35,
        metalness: 0.45,
        side: THREE.DoubleSide,
      })
    );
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

  return g;
}

/**
 * Builds epic multi-layered 360° Valorant Horizon Dioramas for all 6 Biomes!
 * Zero primitive lone cones — sculpted peaks, glowing megacities, coastal villages & cloud seas!
 */
export function buildEpicHorizonVista(
  vista: VistaStyle,
  theme: MapTheme,
  ctx: PropBuildContext
): THREE.Group {
  const g = new THREE.Group();

  if (vista === 'coast') {
    // Shimmering animated GLSL Aegean Sea
    const seaMat = ctx.mats.createWaterMaterial('#0ea5e9', '#0369a1', 0.14);
    ctx.waterMats.push(seaMat);
    const sea = new THREE.Mesh(new THREE.RingGeometry(24, 190, 48), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -1.8;
    g.add(sea);

    // Tiered Mediterranean limestone cliffs + hillside Amalfi stucco villas with terracotta roofs!
    const cliffRock = new THREE.MeshStandardMaterial({ color: 0x9b8c78, roughness: 0.9, flatShading: true });
    const hillGreen = new THREE.MeshStandardMaterial({ color: 0x2f7a4d, roughness: 0.85, flatShading: true });
    const villaWall = new THREE.MeshStandardMaterial({ color: 0xe6d5bc, roughness: 0.78 });
    const roofTerra = new THREE.MeshStandardMaterial({ color: 0xc2522d, roughness: 0.72 });

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.18;
      const dist = 58 + (i % 3) * 18;
      const cx = Math.cos(a) * dist;
      const cz = Math.sin(a) * dist;
      const h = 16 + (i % 4) * 7;

      const cliff = new THREE.Mesh(new THREE.DodecahedronGeometry(12 + (i % 3) * 4, 1), cliffRock);
      cliff.scale.set(1.3, h / 12, 1.1);
      cliff.position.set(cx, h * 0.25 - 3, cz);
      g.add(cliff);

      const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(9 + (i % 2) * 3, 1), hillGreen);
      cap.scale.set(1.2, 0.55, 1.2);
      cap.position.set(cx, h * 0.56 - 1.5, cz);
      g.add(cap);

      // Hillside villas clustered on every second cliff!
      if (i % 2 === 0) {
        for (let v = 0; v < 3; v++) {
          const vx = cx + (v - 1) * 4.2;
          const vz = cz + (v % 2) * 2.8;
          const vy = h * 0.62 - 0.8 + v * 1.4;
          const house = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.8, 3.2), villaWall);
          house.position.set(vx, vy, vz);
          const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.4, 4), roofTerra);
          roof.rotation.y = Math.PI / 4;
          roof.position.set(vx, vy + 2.1, vz);
          g.add(house, roof);
        }
      }
    }

    // Iconic red-and-white coastal lighthouse on north headland
    const lhX = 28;
    const lhZ = -58;
    const lhBase = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.8, 15, 12), villaWall);
    lhBase.position.set(lhX, 7.5, lhZ);
    const lhBand = new THREE.Mesh(new THREE.CylinderGeometry(2.38, 2.52, 4.2, 12), roofTerra);
    lhBand.position.set(lhX, 8.2, lhZ);
    const lhLamp = new THREE.Mesh(
      new THREE.SphereGeometry(1.3, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    lhLamp.position.set(lhX, 16.0, lhZ);
    g.add(lhBase, lhBand, lhLamp);

    // Distant white Mediterranean sailboats gliding on the sea
    const sailMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6, side: THREE.DoubleSide });
    const hullMat = new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.5 });
    for (const [bx, bz, rot] of [[-38, -42, 0.5], [44, 34, -0.8], [-46, 36, 1.2]]) {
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
  } else if (vista === 'cyber_city') {
    // 3-Ring Dense Cyberpunk Shinjuku Skyline (54 Towers with Illuminated Window Grids + Flying Traffic!)
    const winTex1 = makeSkyscraperWindowTexture('#111827', '#38bdf8', '#f472b6');
    const winTex2 = makeSkyscraperWindowTexture('#161b2e', '#fbbf24', '#22d3ee');
    const towerMat1 = new THREE.MeshStandardMaterial({
      map: winTex1,
      emissiveMap: winTex1,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.52,
      roughness: 0.28,
      metalness: 0.7,
    });
    const towerMat2 = new THREE.MeshStandardMaterial({
      map: winTex2,
      emissiveMap: winTex2,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.48,
      roughness: 0.3,
      metalness: 0.65,
    });
    const cyanNeon = new THREE.MeshBasicMaterial({ color: 0x22d3ee });
    const pinkNeon = new THREE.MeshBasicMaterial({ color: 0xf472b6 });
    const redBeacon = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    for (let ring = 0; ring < 2; ring++) {
      const count = ring === 0 ? 26 : 28;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + ring * 0.14;
        const dist = ring === 0 ? 40 + (i % 3) * 8 : 74 + (i % 4) * 14;
        const h = (ring === 0 ? 28 : 48) + ((i * 7) % 6) * 10;
        const w = 7 + (i % 3) * 3.5;
        const d = 7 + ((i + 1) % 3) * 3.5;
        const tx = Math.cos(a) * dist;
        const tz = Math.sin(a) * dist;

        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(w, h, d),
          i % 2 === 0 ? towerMat1 : towerMat2
        );
        tower.position.set(tx, h * 0.38 - 8, tz);
        g.add(tower);

        // Stepped upper crown + glowing neon skyline band + antenna spire!
        const topY = tower.position.y + h * 0.5;
        const crown = new THREE.Mesh(
          new THREE.BoxGeometry(w * 0.68, 4.5, d * 0.68),
          i % 2 === 0 ? towerMat2 : towerMat1
        );
        crown.position.set(tx, topY + 2.2, tz);
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(w + 0.35, 0.85, d + 0.35),
          i % 2 === 0 ? cyanNeon : pinkNeon
        );
        strip.position.set(tx, topY - 1.2, tz);
        g.add(crown, strip);

        if (i % 3 === 0) {
          const spire = new THREE.Mesh(
            new THREE.CylinderGeometry(0.12, 0.25, 11, 6),
            new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8 })
          );
          spire.position.set(tx, topY + 9.5, tz);
          const blink = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 6), redBeacon);
          blink.position.set(tx, topY + 15.1, tz);
          g.add(spire, blink);
        }
      }
    }

    // Animated circling futuristic sky-traffic light trails!
    const trafficGroup = new THREE.Group();
    const carMeshes: Array<{ mesh: THREE.Mesh; radius: number; y: number; speed: number; phase: number }> = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.45, 0.28, 3.6),
        i % 2 === 0 ? cyanNeon : pinkNeon
      );
      trafficGroup.add(m);
      carMeshes.push({
        mesh: m,
        radius: 33 + (i % 4) * 7,
        y: 11 + (i % 5) * 4.5,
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

    // Sculpted 2-ring wide Alpine glacier massifs (broad granite ridges + jagged snow shoulders, never narrow cones!)
    const graniteMat = new THREE.MeshStandardMaterial({ color: 0x3b4d63, roughness: 0.86, flatShading: true });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xe6f1fa, roughness: 0.72, flatShading: true });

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
        // Secondary rocky shoulder spur for natural alpine silhouette
        const spur = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.58, h * 0.68, 7), graniteMat);
        spur.position.set(mx + Math.cos(a + 1.2) * rad * 0.42, h * 0.26 - 2, mz + Math.sin(a + 1.2) * rad * 0.42);
        g.add(base, cap, spur);
      }
    }

    // Animated rotating Arctic Wind Turbines on nearby ridges!
    const turbWhite = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.3 });
    const orangeTip = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45 });
    for (const [wx, wz] of [[-38, -36], [42, -32], [36, 40]]) {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.72, 18, 8), turbWhite);
      tower.position.set(wx, 8.5, wz);
      const rotor = new THREE.Group();
      rotor.position.set(wx, 17.5, wz + 0.6);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.38, 6.2, 0.14), b === 0 ? orangeTip : turbWhite);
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

    // Sweeping stepped sandstone Canyon Mesas
    const mesaMat = new THREE.MeshStandardMaterial({ color: 0xb0753f, roughness: 0.86, flatShading: true });
    const mesaCap = new THREE.MeshStandardMaterial({ color: 0xd6a060, roughness: 0.82, flatShading: true });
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

    // Majestic Distant Domed Oasis Citadel + Ancient Aqueduct Arches!
    const domeTeal = new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.28, metalness: 0.42 });
    const goldSpire = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.25, metalness: 0.85 });
    const citX = 36;
    const citZ = -62;
    const citBase = new THREE.Mesh(new THREE.BoxGeometry(22, 16, 16), mesaCap);
    citBase.position.set(citX, 7, citZ);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(7.2, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), domeTeal);
    dome.position.set(citX, 15, citZ);
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.6, 4.5, 6), goldSpire);
    finial.position.set(citX, 23.5, citZ);
    g.add(citBase, dome, finial);

    // Ancient stone aqueduct piers running along west desert horizon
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
    // 2-Layer Sunlit Volumetric Cloud Sea below the 420m Penthouse!
    const cloudBright = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.92 });
    const cloudShadow = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.94 });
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

    // 360° Singapore / Dubai Glass-and-Gold Megatowers piercing the cloud sea!
    const luxTex = makeSkyscraperWindowTexture('#1e293b', '#fef08a', '#bae6fd');
    const luxMat = new THREE.MeshStandardMaterial({
      map: luxTex,
      roughness: 0.16,
      metalness: 0.85,
      envMapIntensity: 1.4,
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.88 });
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
    // GOLDEN-HOUR RUHR INDUSTRIAL HORIZON (WERK 04 + TESTBAHN 04)
    const ground = new THREE.Mesh(
      new THREE.RingGeometry(24, 195, 40),
      new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.hemiGround), roughness: 0.92 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.8;
    g.add(ground);

    const steelDark = new THREE.MeshStandardMaterial({ color: 0x262f3b, roughness: 0.68, metalness: 0.6 });
    const concreteInd = new THREE.MeshStandardMaterial({ color: 0x525d6b, roughness: 0.88 });
    const craneAmber = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.48, metalness: 0.45 });
    const redLight = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    // Hyperbolic Cooling Towers & Smokestacks
    for (const [cx, cz, h] of [[-52, -48, 28], [-34, -58, 24], [48, -52, 30]]) {
      const cool = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 8.8, h, 14), concreteInd);
      cool.position.set(cx, h * 0.48, cz);
      g.add(cool);
    }
    for (const [sx, sz, h] of [[38, 42, 36], [-48, 34, 32], [58, -12, 38]]) {
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 2.2, h, 10), steelDark);
      stack.position.set(sx, h * 0.5, sz);
      const warn = new THREE.Mesh(new THREE.SphereGeometry(0.45, 6, 6), redLight);
      warn.position.set(sx, h + 0.4, sz);
      g.add(stack, warn);
    }
    // Harbor / Factory Gantry Crane silhouettes
    for (const [gx, gz, rot] of [[42, -8, 0.3], [-46, -8, -0.4]]) {
      const mast = new THREE.Mesh(new THREE.BoxGeometry(2.2, 22, 2.2), craneAmber);
      mast.position.set(gx, 11, gz);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(24, 1.8, 1.8), craneAmber);
      boom.position.set(gx, 21.5, gz);
      boom.rotation.y = rot;
      g.add(mast, boom);
    }
  }

  return g;
}
