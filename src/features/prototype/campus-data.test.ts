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
    const fetchMock = vi.fn(async (url: string) =>
      url === '/data/lpu-osm.pack.json'
        ? new Response(body, { status: 200 })
        : new Response('Not configured', { status: 503 }),
    );
    const d = await loadLpuData(fetchMock as unknown as typeof fetch);
    expect(fetchMock).toHaveBeenCalledWith('/data/lpu-osm.pack.json');
    expect(d.kind).toBe('osm');
    expect(d.start).toBeNull();
    expect(d.pack.attribution).toMatch(/OpenStreetMap/);
    expect(d.pack.buildings.every((b) => b.verificationStatus === 'unverified')).toBe(true);
  });

  it('lays admin labels over the map: block 34 becomes searchable, still approximate', async () => {
    const body = readFileSync('public/data/lpu-osm.pack.json', 'utf8');
    const osmId = (
      JSON.parse(body) as { buildings: { osmId: string; name: string }[] }
    ).buildings.find((b) => b.name === 'Unnamed building')!.osmId;
    const labels = {
      buildings: [
        {
          osmId,
          blockNo: '34',
          name: null,
          category: 'academic',
          aliases: [],
          status: 'approximate',
          source: 'admin_memory',
          updatedAt: '2026-10-22T10:00:00Z',
        },
        {
          osmId: 'way/2',
          blockNo: '1',
          name: null,
          category: 'academic',
          aliases: [],
          status: 'verified',
          source: 'admin_memory',
          updatedAt: '2026-10-22T10:00:00Z',
        },
      ],
      entrances: [],
    };
    const fetchMock = vi.fn(
      async (url: string) =>
        new Response(url === '/data/lpu-osm.pack.json' ? body : JSON.stringify(labels), {
          status: 200,
        }),
    );
    const d = await loadLpuData(fetchMock as unknown as typeof fetch);
    const b = d.pack.buildings.find((x) => x.osmId === osmId)!;
    expect(b).toMatchObject({
      blockNo: '34',
      verificationStatus: 'unverified',
      dataSource: 'manual',
    });
    expect(d.index.search('34').results[0]?.target.id).toBe(b.id);
    expect(d.labels?.buildings).toHaveLength(1); // the one claiming "verified" was dropped
  });

  it('refuses a pack that is not valid instead of showing broken data', async () => {
    const fetchMock = vi.fn(async () => new Response('{"schemaVersion":1}', { status: 200 }));
    // (the label request gets the same broken body and is ignored)
    await expect(loadLpuData(fetchMock as unknown as typeof fetch)).rejects.toThrow();
  });
});
