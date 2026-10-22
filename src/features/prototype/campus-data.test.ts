import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { dataChoice, loadLpuData, sampleData } from './campus-data';

describe('campus data', () => {
  it('?data=sample picks the sample campus; anything else the real LPU (OpenStreetMap) data', () => {
    expect(dataChoice('?data=sample')).toBe('sample');
    expect(dataChoice('')).toBe('lpu');
    expect(dataChoice('?theme=dark')).toBe('lpu');
    expect(dataChoice('?data=whatever')).toBe('lpu');
  });

  it('the sample campus has a sample start point; it says it is sample data', () => {
    const d = sampleData();
    expect(d.kind).toBe('sample');
    expect(d.start).not.toBeNull();
    expect(d.pack.campus.name).toMatch(/sample/i);
  });

  it('loads the LPU pack from our own site, checks it, and has no start point (no GPS yet)', async () => {
    const body = readFileSync('public/data/lpu-osm.pack.json', 'utf8');
    const fetchMock = vi.fn(async () => new Response(body, { status: 200 }));
    const d = await loadLpuData(fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledWith('/data/lpu-osm.pack.json');
    expect(d.kind).toBe('osm');
    expect(d.start).toBeNull();
    expect(d.pack.attribution).toMatch(/OpenStreetMap/);
    expect(d.pack.buildings.every((b) => b.verificationStatus === 'unverified')).toBe(true);
  });

  it('refuses a pack that is not valid instead of showing broken data', async () => {
    const fetchMock = vi.fn(async () => new Response('{"schemaVersion":1}', { status: 200 }));
    await expect(loadLpuData(fetchMock as unknown as typeof fetch)).rejects.toThrow();
  });
});
