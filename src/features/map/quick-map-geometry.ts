/**
 * Geometry for the quick map: the campus drawn as 3D-looking blocks with the
 * same camera as the full map's opening view (MapLibre's perspective camera:
 * 36.87° field of view, given zoom, pitch and bearing), so the hand-over to
 * the full map does not jump. Pure: no DOM.
 */
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';

export interface QuickCamera {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
}

/** The full map's opening view (campus-map.ts uses the same numbers). */
export function openingCamera(pack: CampusPack): QuickCamera {
  const [w, s, e, n] = pack.campus.bounds;
  return {
    center: [(w + e) / 2, (s + n) / 2 - (n - s) * 0.06],
    zoom: 16.4,
    pitch: 50,
    bearing: -18,
  };
}

export type Pt = [number, number];
export interface QuickBuilding {
  id: string;
  blockNo: string;
  certainty: 'verified' | 'approximate';
  /** Back to front. */
  depth: number;
  walls: { points: Pt[]; shade: number; depth: number }[];
  roof: Pt[];
  label: Pt;
}

const FOV = (36.87 * Math.PI) / 180;

export function makeProjector(cam: QuickCamera, width: number, height: number) {
  const lat0 = (cam.center[1] * Math.PI) / 180;
  const pxPerM = (512 * 2 ** cam.zoom) / (40_075_016 * Math.cos(lat0));
  const p = (cam.pitch * Math.PI) / 180;
  const b = (cam.bearing * Math.PI) / 180;
  const D = height / 2 / Math.tan(FOV / 2);
  return (point: LngLat, zMetres = 0): { x: number; y: number; depth: number } => {
    // Metres east / south of the centre, then turned by the bearing.
    const ex = (point[0] - cam.center[0]) * 111_320 * Math.cos(lat0);
    const sy = (cam.center[1] - point[1]) * 110_540;
    const x = (ex * Math.cos(b) + sy * Math.sin(b)) * pxPerM;
    const y = (-ex * Math.sin(b) + sy * Math.cos(b)) * pxPerM;
    const z = zMetres * pxPerM;
    const depth = D - y * Math.sin(p) - z * Math.cos(p);
    const k = D / Math.max(depth, 1);
    return { x: width / 2 + x * k, y: height / 2 + (y * Math.cos(p) - z * Math.sin(p)) * k, depth };
  };
}

export function quickBuildings(
  pack: CampusPack,
  cam: QuickCamera,
  width: number,
  height: number,
): QuickBuilding[] {
  const project = makeProjector(cam, width, height);
  const out: QuickBuilding[] = [];
  for (const b of pack.buildings) {
    const ring = (b.footprint[0] ?? []) as LngLat[];
    if (ring.length < 4) continue;
    const h = b.heightM ?? (b.floors ?? 3) * 3.5;
    const base = ring.map((pt) => project(pt));
    const top = ring.map((pt) => project(pt, h));
    const walls: QuickBuilding['walls'] = [];
    for (let i = 0; i + 1 < ring.length; i++) {
      const a0 = base[i],
        a1 = base[i + 1],
        t0 = top[i],
        t1 = top[i + 1];
      if (!a0 || !a1 || !t0 || !t1) continue;
      // Soft shading by which way the wall faces on screen (light from the upper left).
      const angle = Math.atan2(a1.y - a0.y, a1.x - a0.x);
      walls.push({
        points: [
          [a0.x, a0.y],
          [a1.x, a1.y],
          [t1.x, t1.y],
          [t0.x, t0.y],
        ],
        shade: 0.1 + (0.12 * (1 + Math.cos(angle))) / 2,
        depth: (a0.depth + a1.depth) / 2,
      });
    }
    walls.sort((m, n) => n.depth - m.depth);
    const cx = top.reduce((s, q) => s + q.x, 0) / top.length;
    const cy = top.reduce((s, q) => s + q.y, 0) / top.length;
    out.push({
      id: b.id,
      blockNo: b.blockNo ?? '',
      certainty: b.verificationStatus === 'field_verified' ? 'verified' : 'approximate',
      depth: Math.max(...base.map((q) => q.depth)),
      walls,
      roof: top.map((q) => [q.x, q.y]),
      label: [cx, cy],
    });
  }
  return out.sort((m, n) => n.depth - m.depth);
}
