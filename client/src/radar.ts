import type { MapDefinition, PlayerState, WorldSnapshot } from '@deadshift/shared';

/**
 * Tactically Reduced Hardcore Floor-Aware Radar:
 * - Rotates with local player yaw
 * - Shows map walls/stairs footprint + Site A / B markers
 * - Shows ONLY Teammates (with ↑ / ↓ elevation arrows if on another floor!) & known Bomb position
 * - NEVER reveals enemy dots or enemy gunshot pings!
 */
export class TacticalRadar {
  private ctx: CanvasRenderingContext2D;
  private size: number;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Radar 2D context unavailable');
    this.ctx = ctx;
    this.size = canvas.width;
  }

  public render(
    map: MapDefinition,
    snap: WorldSnapshot,
    viewer: PlayerState | null
  ): void {
    const ctx = this.ctx;
    const w = this.size;
    const h = this.size;
    const cx = w / 2;
    const cy = h / 2;
    const scale = 3.2; // pixels per meter

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0c1218';
    ctx.fillRect(0, 0, w, h);

    if (!viewer) return;

    const viewerFloor = viewer.pos.y >= 3.0 ? 1 : 0;

    ctx.save();
    ctx.translate(cx, cy);
    // Rotate map so viewer's forward (-Z when yaw=0) points UP on radar
    ctx.rotate(viewer.yaw);

    const toRadar = (wx: number, wz: number) => ({
      x: (wx - viewer.pos.x) * scale,
      y: (wz - viewer.pos.z) * scale,
    });

    // 1. Draw structural walls & cover matching viewer's current floor
    for (const b of map.boxes) {
      if (b.visualOnly || b.tag === 'floor' || b.tag === 'trim') continue;
      const boxFloor = b.min.y >= 3.8 ? 1 : 0;
      const spansBoth = b.min.y < 1 && b.max.y > 5;
      if (!spansBoth && boxFloor !== viewerFloor) continue;

      const p0 = toRadar(b.min.x, b.min.z);
      const bw = (b.max.x - b.min.x) * scale;
      const bh = (b.max.z - b.min.z) * scale;
      ctx.fillStyle =
        b.tag === 'wall' || b.tag === 'pillar'
          ? '#3b4754'
          : b.tag === 'railing'
            ? '#526273'
            : '#6c5a46';
      ctx.fillRect(p0.x, p0.y, Math.max(1.5, bw), Math.max(1.5, bh));
    }

    // 2. Draw all staircases cleanly as striped tactical ramps
    for (const s of map.stairs) {
      const p0 = toRadar(s.minX, s.minZ);
      const sw = (s.maxX - s.minX) * scale;
      const sh = (s.maxZ - s.minZ) * scale;
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.fillRect(p0.x, p0.y, sw, sh);
      ctx.strokeStyle = 'rgba(203, 213, 225, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(p0.x, p0.y, sw, sh);
    }

    // 3. Draw Bombsite A & B zones
    for (const site of map.bombsites) {
      const p0 = toRadar(site.min.x, site.min.z);
      const sw = (site.max.x - site.min.x) * scale;
      const sh = (site.max.z - site.min.z) * scale;
      ctx.fillStyle =
        site.floor === viewerFloor
          ? 'rgba(245, 158, 11, 0.22)'
          : 'rgba(245, 158, 11, 0.08)';
      ctx.fillRect(p0.x, p0.y, sw, sh);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.7)';
      ctx.lineWidth = 1;
      ctx.strokeRect(p0.x, p0.y, sw, sh);

      const c = toRadar(site.center.x, site.center.z);
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(-viewer.yaw);
      ctx.fillStyle = '#fbbf24';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const arrow = site.floor > viewerFloor ? '↑' : site.floor < viewerFloor ? '↓' : '';
      ctx.fillText(`${site.id}${arrow}`, 0, 0);
      ctx.restore();
    }

    // 4. Draw Known Bomb (planted = known to all; carried/dropped = known to Attackers)
    const bombKnown =
      snap.mode === 'bomb_defuse' &&
      (snap.bomb.status === 'planted' ||
        (viewer.team === 'attack' &&
          (snap.bomb.status === 'dropped' || snap.bomb.status === 'carried')));
    if (bombKnown) {
      const bp = toRadar(snap.bomb.pos.x, snap.bomb.pos.z);
      const bFloor = snap.bomb.pos.y >= 3.0 ? 1 : 0;
      ctx.save();
      ctx.translate(bp.x, bp.y);
      ctx.rotate(-viewer.yaw);
      ctx.fillStyle = snap.bomb.status === 'planted' ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
      if (bFloor !== viewerFloor) {
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(bFloor > viewerFloor ? '↑' : '↓', 6, -4);
      }
      ctx.restore();
    }

    // 5. Draw ONLY Teammates (with ↑ / ↓ elevation arrows; NEVER enemies!)
    for (const p of snap.players) {
      if (!p.alive || p.id === viewer.id || p.team !== viewer.team) continue;
      const tp = toRadar(p.pos.x, p.pos.z);
      const pFloor = p.pos.y >= 3.0 ? 1 : 0;

      ctx.save();
      ctx.translate(tp.x, tp.y);
      ctx.rotate(-viewer.yaw);
      ctx.fillStyle = p.team === 'attack' ? '#fbbf24' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#090d12';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      if (pFloor !== viewerFloor) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 10px monospace';
        ctx.fillText(pFloor > viewerFloor ? '↑' : '↓', 5, -3);
      }
      ctx.restore();
    }

    ctx.restore();

    // 6. Center Local Player Arrow + Subtle View Cone
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(74, 222, 128, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 34, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#4ade80';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 5);
    ctx.lineTo(0, 2.5);
    ctx.lineTo(-4.5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Floor indicator badge in corner of radar
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(w - 42, 4, 38, 16);
    ctx.fillStyle = viewerFloor === 1 ? '#fbbf24' : '#38bdf8';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(viewerFloor === 1 ? '1. OG' : 'EG', w - 23, 15);
  }
}
