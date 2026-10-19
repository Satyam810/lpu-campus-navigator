import { describe, expect, it } from 'vitest';
import { fixtureCampus } from '../../../tests/fixtures/campus/fixture-campus';
import { checkSchemaVersion, SUPPORTED_SCHEMA_VERSIONS } from './compat';
import { campusPackSchema, packManifestSchema } from './schema';

const parse = (input: unknown) => campusPackSchema.safeParse(input);

describe('campus pack schema (spec §6)', () => {
  it('accepts the fixture campus', () => {
    const result = parse(fixtureCampus());
    expect(result.error?.issues ?? []).toEqual([]);
  });

  it('rejects input that is not a pack', () => {
    for (const bad of [null, 42, 'pack', [], {}, '<!doctype html><html></html>']) {
      expect(parse(bad).success).toBe(false);
    }
  });

  it('rejects coordinates outside valid longitude/latitude', () => {
    const pack = fixtureCampus();
    pack.pathNodes[0]!.point = [200, 0];
    expect(parse(pack).success).toBe(false);
  });

  it('rejects non-finite numbers', () => {
    const pack = fixtureCampus();
    pack.pathEdges[0]!.lengthM = Number.NaN;
    expect(parse(pack).success).toBe(false);
  });

  it('requires verifiedAt on field_verified records', () => {
    const pack = fixtureCampus();
    delete pack.buildings[0]!.verifiedAt;
    expect(parse(pack).success).toBe(false);
  });

  it('never allows indoor navigation in R1 (spec §9)', () => {
    const pack = fixtureCampus() as unknown as { places: { indoorNavigable: boolean }[] };
    pack.places[0]!.indoorNavigable = true;
    expect(parse(pack).success).toBe(false);
  });

  it('rejects an unclosed building footprint', () => {
    const pack = fixtureCampus();
    pack.buildings[0]!.footprint[0]!.pop();
    expect(parse(pack).success).toBe(false);
  });

  it('rejects unknown fields, so volunteer identities (verifiedBy) can never leak into a public pack', () => {
    const pack = fixtureCampus() as unknown as { buildings: Record<string, unknown>[] };
    pack.buildings[0]!.verifiedBy = 'some-user-id';
    expect(parse(pack).success).toBe(false);
  });

  it('rejects malformed opening hours', () => {
    for (const bad of ['9:00', '25:00', '12:60', 'noon']) {
      const pack = fixtureCampus();
      pack.schedules[0]!.weekly.mon = [[bad, '17:00']];
      expect(parse(pack).success, bad).toBe(false);
    }
  });

  it('accepts 24:00 as an end time (open until midnight)', () => {
    const pack = fixtureCampus();
    pack.schedules[0]!.weekly.mon = [['00:00', '24:00']];
    expect(parse(pack).success).toBe(true);
  });

  it('rejects malformed QR codes and dates', () => {
    const qr = fixtureCampus();
    qr.qrPoints[0]!.id = 'has space';
    expect(parse(qr).success).toBe(false);

    const date = fixtureCampus();
    date.scheduleExceptions[0]!.dateFrom = '2026-13-01';
    expect(parse(date).success).toBe(false);
  });

  it('only accepts the Asia/Kolkata timezone (LPU only)', () => {
    const pack = fixtureCampus() as unknown as { campus: { timezone: string } };
    pack.campus.timezone = 'Europe/London';
    expect(parse(pack).success).toBe(false);
  });

  it('gates carry a name and who may pass (vehicles: none / allowed / only)', () => {
    const pack = fixtureCampus();
    Object.assign(pack.entrances[0]!, { name: 'Fixture Gate 1', vehicleAccess: 'allowed' });
    expect(parse(pack).success).toBe(true);
    (pack.entrances[0] as unknown as Record<string, unknown>).vehicleAccess = 'trucks';
    expect(parse(pack).success).toBe(false);
  });

  it('main gates are a short list (at most 3)', () => {
    const pack = fixtureCampus();
    pack.mainGates = ['a1', 'a2', 'a3', 'a4'];
    expect(parse(pack).success).toBe(false);
  });

  it('room formats are templates, never regular expressions', () => {
    const pack = fixtureCampus();
    pack.roomFormats[0]!.template = String.raw`^(\d+)-(\d)(\d{2})$`;
    expect(parse(pack).success).toBe(false);
  });

  it('limits text lengths, so a broken pack cannot exhaust memory', () => {
    const pack = fixtureCampus();
    pack.buildings[0]!.name = 'x'.repeat(10_000);
    expect(parse(pack).success).toBe(false);
  });
});

describe('pack manifest schema', () => {
  const manifest = {
    schemaVersion: 1,
    version: 3,
    file: 'campus-pack-v3.json.gz',
    sha256: 'a'.repeat(64),
    sizeBytes: 1234,
    publishedAt: '2026-10-18T10:00:00Z',
  };

  it('accepts a valid manifest', () => {
    expect(packManifestSchema.safeParse(manifest).success).toBe(true);
  });

  it('rejects a file name that does not match the version', () => {
    expect(
      packManifestSchema.safeParse({ ...manifest, file: 'campus-pack-v2.json.gz' }).success,
    ).toBe(false);
  });

  it('rejects path tricks in the file name', () => {
    expect(packManifestSchema.safeParse({ ...manifest, file: '../evil.json.gz' }).success).toBe(
      false,
    );
  });

  it('rejects a bad checksum', () => {
    expect(packManifestSchema.safeParse({ ...manifest, sha256: 'xyz' }).success).toBe(false);
  });
});

describe('schema compatibility (spec §12)', () => {
  it('accepts versions in the supported range', () => {
    expect(checkSchemaVersion(SUPPORTED_SCHEMA_VERSIONS.max)).toBe('ok');
  });

  it('flags a newer schema as needing an app update', () => {
    expect(checkSchemaVersion(SUPPORTED_SCHEMA_VERSIONS.max + 1)).toBe('too_new');
  });

  it('flags an older, unsupported schema', () => {
    expect(checkSchemaVersion(SUPPORTED_SCHEMA_VERSIONS.min - 1)).toBe('too_old');
  });
});
