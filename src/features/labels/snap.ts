/** Puts a tapped entrance on the building's outline. Pure. */
import { distanceM, type LngLat } from '../../core/geo/distance';

/** Taps further than this from the outline are ignored (not this building's door). */
export const SNAP_MAX_M = 25;

export function snapToEdge(
  tap: LngLat,
  ring: readonly LngLat[],
): { point: LngLat; distanceM: number } | null {
  // Work in local metres around the tap (accurate enough at building scale).
  const kx = 111_320 * Math.cos((tap[1] * Math.PI) / 180);
  const ky = 110_540;
  const toXY = (p: LngLat) => [(p[0] - tap[0]) * kx, (p[1] - tap[1]) * ky] as const;
  let best: { point: LngLat; d: number } | null = null;
  for (let i = 0; i + 1 < ring.length; i++) {
    const a = ring[i];
    const b = ring[i + 1];
    if (!a || !b) continue;
    const [ax, ay] = toXY(a);
    const [bx, by] = toXY(b);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    const px = ax + t * dx;
    const py = ay + t * dy;
    const d = Math.hypot(px, py);
    if (!best || d < best.d) best = { point: [tap[0] + px / kx, tap[1] + py / ky], d };
  }
  if (!best || best.d > SNAP_MAX_M) return null;
  return { point: best.point, distanceM: distanceM(best.point, tap) };
}
