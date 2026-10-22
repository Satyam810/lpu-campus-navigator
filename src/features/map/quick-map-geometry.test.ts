import { describe, expect, it } from 'vitest';
import { sampleCampus } from '../prototype/sample-campus';
import { makeProjector, openingCamera, quickBuildings } from './quick-map-geometry';

const pack = sampleCampus();
const cam = openingCamera(pack, 400);

describe('opening camera', () => {
  it('fits the campus to the screen: the sample campus opens as before (zoom ≈ 16.4)', () => {
    expect(openingCamera(pack, 412).zoom).toBeCloseTo(16.4, 1);
  });

  it('a campus three times as wide opens about 1.6 zoom levels further out', () => {
    const big = structuredClone(pack);
    const [w, s, e, n] = big.campus.bounds;
    big.campus.bounds = [w, s, w + (e - w) * 3, s + (n - s) * 3];
    expect(openingCamera(pack, 412).zoom - openingCamera(big, 412).zoom).toBeCloseTo(
      Math.log2(3),
      1,
    );
  });
});

describe('quick map geometry', () => {
  it('puts the camera centre in the middle of the screen', () => {
    const p = makeProjector(cam, 400, 800)(cam.center);
    expect(p.x).toBeCloseTo(200, 6);
    expect(p.y).toBeCloseTo(400, 6);
  });

  it('roofs sit above their footprints (taller = higher on screen)', () => {
    const project = makeProjector(cam, 400, 800);
    const ground = project(cam.center, 0);
    const roof = project(cam.center, 20);
    expect(roof.y).toBeLessThan(ground.y);
  });

  it('draws every building once, far ones first', () => {
    const bs = quickBuildings(pack, cam, 400, 800);
    expect(bs.map((b) => b.id).sort()).toEqual(pack.buildings.map((b) => b.id).sort());
    for (let i = 1; i < bs.length; i++)
      expect(bs[i - 1]!.depth).toBeGreaterThanOrEqual(bs[i]!.depth);
  });

  it('nearer things are drawn larger (perspective, like the full map)', () => {
    const project = makeProjector(cam, 400, 800);
    const [lng, lat] = cam.center;
    const near = [project([lng, lat - 0.001]), project([lng + 0.0005, lat - 0.001])];
    const far = [project([lng, lat + 0.001]), project([lng + 0.0005, lat + 0.001])];
    const len = (a: { x: number; y: number }[]) => Math.hypot(a[1]!.x - a[0]!.x, a[1]!.y - a[0]!.y);
    expect(len(near)).toBeGreaterThan(len(far));
  });
});
