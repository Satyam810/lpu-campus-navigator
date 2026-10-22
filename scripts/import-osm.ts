/**
 * OSM import for the LPU campus (spec §7). Map data © OpenStreetMap contributors (ODbL).
 *
 *   npm run osm:boundary            Find the LPU campus outline in OSM and save it
 *                                   to data/lpu/boundary.json for review (unconfirmed).
 *   npm run osm:import              DRY RUN: fetch OSM data inside the boundary and print
 *                                   what would be imported. With DATABASE_URL set, also
 *                                   compares against the database. Writes nothing.
 *   npm run osm:import -- --apply   Import into the database at DATABASE_URL. Refuses
 *                                   unless the boundary is confirmed ("confirmed": true).
 *   npm run osm:pack                Fetch OSM data inside data/lpu/boundary.geojson and write
 *                                   the campus pack the prototype shows (public/data/
 *                                   lpu-osm.pack.json, everything unverified) plus the list of
 *                                   what OSM does not have (docs/lpu-osm-missing.md). No database.
 *
 * DATABASE_URL is a secret: set it only in your shell for one command, never in a file.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';
import {
  applyImportPlan,
  readExistingRecords,
  type SqlClient,
} from '../src/server/import-osm/apply';
import {
  boundaryFromGeoJson,
  boundaryFromOsm,
  type Boundary,
} from '../src/server/import-osm/boundary';
import { convertOsm, type OsmData } from '../src/server/import-osm/convert';
import { planImport } from '../src/server/import-osm/plan';
import { missingFromOsm, osmToPack, UNNAMED_BUILDING } from '../src/server/import-osm/to-pack';
import { campusPackSchema } from '../src/core/pack/schema';

const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
const USER_AGENT = 'lpu-campus-navigator (independent student project) osm-import';
const BOUNDARY_FILE = 'data/lpu/boundary.json';

interface SavedBoundary extends Omit<Boundary, 'osmId'> {
  osmId?: string;
  source: string;
  fetchedAt: string;
  confirmed: boolean;
  confirmedNote?: string;
}

/** Overpass is a shared free service: on rate limits or overload, wait and retry (5 s, 10 s, 20 s). */
async function overpass(query: string): Promise<OsmData> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(OVERPASS_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': USER_AGENT },
      body: `data=${encodeURIComponent(query)}`,
    });
    if (res.ok) return (await res.json()) as OsmData;
    if ((res.status === 429 || res.status === 504) && attempt < 3) {
      const wait = 5000 * 2 ** attempt;
      console.log(`Overpass is busy (${res.status}); retrying in ${wait / 1000} s...`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    throw new Error(`Overpass answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
}

async function findBoundary() {
  const osm = await overpass(`[out:json][timeout:60];
(
  way["amenity"="university"]["name"~"Lovely Professional University",i];
  relation["amenity"="university"]["name"~"Lovely Professional University",i];
);
out body; >; out skel qt;`);
  const boundary = boundaryFromOsm(osm);
  if (!boundary) {
    console.error(
      'No closed campus outline named "Lovely Professional University" was found in OSM.',
    );
    process.exit(1);
  }
  const saved: SavedBoundary = {
    ...boundary,
    source: `OpenStreetMap ${boundary.osmId} (© OpenStreetMap contributors, ODbL)`,
    fetchedAt: new Date().toISOString(),
    confirmed: false,
    confirmedNote: 'Awaiting Satyam: compare with the real campus before any import.',
  };
  mkdirSync('data/lpu', { recursive: true });
  writeFileSync(BOUNDARY_FILE, `${JSON.stringify(saved, null, 2)}\n`);
  console.log(`Found ${boundary.name} (${boundary.osmId})`);
  console.log(`  area  ≈ ${(boundary.areaM2 / 1_000_000).toFixed(2)} km²`);
  console.log(`  bbox  = ${boundary.bbox.map((n) => n.toFixed(5)).join(', ')}`);
  console.log(`  view  = https://www.openstreetmap.org/${boundary.osmId}`);
  console.log(`Saved to ${BOUNDARY_FILE} (unconfirmed).`);
}

function loadBoundary(): SavedBoundary {
  return JSON.parse(readFileSync(BOUNDARY_FILE, 'utf8')) as SavedBoundary;
}

async function runImport(apply: boolean) {
  const boundary = loadBoundary();
  if (apply && !boundary.confirmed) {
    console.error(
      `Refusing to import: ${BOUNDARY_FILE} is not confirmed. Review the boundary first.`,
    );
    process.exit(1);
  }
  const osm = await fetchInside(boundary.ring);
  mkdirSync('data/osm', { recursive: true });
  const rawFile = `data/osm/lpu-${new Date().toISOString().slice(0, 10)}.json`;
  writeFileSync(rawFile, JSON.stringify(osm));
  await reportImport(boundary, osm, rawFile, apply);
}

/**
 * Everything inside the campus outline. Overpass first; if it cannot be reached
 * (some networks block it), the official OSM API's map call for the outline's
 * bounding box (it returns more, and convertOsm keeps only what is inside).
 */
async function fetchInside(ring: [number, number][]): Promise<OsmData> {
  try {
    return await overpassInside(ring);
  } catch (error) {
    console.log(`Overpass not reachable (${(error as Error).message}); using the OSM API instead.`);
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    const bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].join(',');
    const res = await fetch(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${bbox}`, {
      headers: { 'user-agent': USER_AGENT },
    });
    if (!res.ok)
      throw new Error(`OSM API answered ${res.status}: ${(await res.text()).slice(0, 200)}`, {
        cause: error,
      });
    return (await res.json()) as OsmData;
  }
}

function overpassInside(ring: [number, number][]): Promise<OsmData> {
  const poly = ring.map(([lng, lat]) => `${lat} ${lng}`).join(' ');
  const area = `(poly:"${poly}")`;
  return overpass(`[out:json][timeout:180];
(
  way["building"]${area};
  way["highway"]${area};
  node["entrance"]${area};
  node["barrier"~"^(gate|entrance)$"]${area};
  node["amenity"]${area};
  node["shop"]${area};
  node["office"]${area};
  node["healthcare"]${area};
  node["leisure"]${area};
  node["tourism"]${area};
);
out body; >; out skel qt;`);
}

async function reportImport(
  boundary: SavedBoundary,
  osm: OsmData,
  rawFile: string,
  apply: boolean,
) {
  const features = convertOsm(osm, { boundary: boundary.ring });
  const r = features.report;
  console.log(`OSM data inside ${boundary.name} (saved raw to ${rawFile}):`);
  console.log(`  buildings ${r.buildings} (without a name: ${r.buildingsWithoutName})`);
  console.log(
    `  walkway points ${r.walkwayNodes}, walkway segments ${r.walkwayEdges} (merged duplicates: ${r.mergedNodes})`,
  );
  console.log(
    `  entrances and gates ${r.entrances} (not on a walkway, skipped: ${r.entrancesNotOnWalkway})`,
  );
  console.log(
    `  named places ${r.places} (unnamed skipped: ${r.unnamedPlaces}; too far from a walkway: ${r.placesWithoutWalkway})`,
  );
  const categories = new Map<string, number>();
  for (const p of features.places)
    categories.set(p.category, (categories.get(p.category) ?? 0) + 1);
  console.log(
    `  place categories: ${
      [...categories]
        .sort((a, b) => b[1] - a[1])
        .map(([c, n]) => `${c} ${n}`)
        .join(', ') || 'none'
    }`,
  );
  console.log(
    `  sample building names: ${features.buildings
      .slice(0, 12)
      .map((b) => b.name)
      .join(' | ')}`,
  );
  console.log(
    `  buildings with an OSM block number (ref): ${features.buildings.filter((b) => b.blockNo).length}`,
  );

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log('No DATABASE_URL: dry run only, nothing compared or written.');
    return;
  }
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await sql.begin(async (tx) => {
      const client: SqlClient = {
        query: async (text, params) => ({
          rows: (await tx.unsafe(text, (params ?? []) as never[])) as never[],
        }),
      };
      const plan = planImport(features, await readExistingRecords(client));
      console.log('Compared with the database:', JSON.stringify(plan.report, null, 2));
      if (apply) {
        await applyImportPlan(client, plan);
        console.log('Imported.');
      } else {
        console.log('Dry run: nothing written. Add -- --apply to import.');
      }
    });
  } finally {
    await sql.end();
  }
}

/** Uses a boundary drawn by hand on satellite imagery (GeoJSON) instead of the OSM outline. */
function manualBoundary(file: string) {
  const result = boundaryFromGeoJson(JSON.parse(readFileSync(file, 'utf8')), 'manual (Satyam)');
  if (!result.ok) {
    console.error(`${file}: ${result.error}`);
    process.exit(1);
  }
  const b = result.boundary;
  const saved: SavedBoundary = {
    ...b,
    fetchedAt: new Date().toISOString(),
    confirmed: false,
    confirmedNote: `Drawn by Satyam (${file}). Awaiting confirmation before any import.`,
  };
  mkdirSync('data/lpu', { recursive: true });
  writeFileSync(
    BOUNDARY_FILE,
    `${JSON.stringify(saved, null, 2)}
`,
  );
  console.log(`Manual boundary from ${file}: ${b.ring.length - 1} corners`);
  console.log(
    `  area  ≈ ${(b.areaM2 / 1_000_000).toFixed(2)} km² (${(b.areaM2 / 4046.86).toFixed(0)} acres)`,
  );
  console.log(`  bbox  = ${b.bbox.map((n) => n.toFixed(5)).join(', ')}`);
  console.log(`Saved to ${BOUNDARY_FILE} (source: manual (Satyam), unconfirmed).`);
}

/** OSM → the campus pack the prototype shows. Reads the outline from data/lpu/boundary.geojson. */
async function buildPack() {
  const geo = JSON.parse(readFileSync('data/lpu/boundary.geojson', 'utf8')) as unknown;
  const source = 'data/lpu/boundary.geojson';
  const b = boundaryFromGeoJson(geo, source);
  if (!b.ok) throw new Error(`${source}: ${b.error}`);
  const ring = b.boundary.ring as [number, number][];
  const fetchedAt = new Date().toISOString();
  const osm = await fetchInside(ring);
  mkdirSync('data/osm', { recursive: true });
  const rawFile = `data/osm/lpu-${fetchedAt.slice(0, 10)}.json`;
  writeFileSync(rawFile, JSON.stringify(osm));
  const features = convertOsm(osm, { boundary: ring });
  const roomFile = JSON.parse(readFileSync('data/lpu/room-formats.json', 'utf8')) as {
    roomFormats: { id: string; template: string; description: string; example: string }[];
  };
  const pack = osmToPack(features, {
    boundary: ring,
    fetchedAt,
    roomFormats: roomFile.roomFormats.map(({ id, template, description, example }) => ({
      id,
      template,
      description,
      example,
    })),
  });
  const check = campusPackSchema.safeParse(pack);
  if (!check.success) throw new Error(`Pack is not valid: ${check.error.message.slice(0, 500)}`);
  mkdirSync('public/data', { recursive: true });
  const NL = String.fromCharCode(10);
  writeFileSync('public/data/lpu-osm.pack.json', JSON.stringify(pack) + NL);

  const missing = missingFromOsm(pack);
  const named = pack.buildings.filter((x) => x.name !== UNNAMED_BUILDING);
  const lines = [
    '# LPU in OpenStreetMap: what is there and what is missing',
    '',
    `Generated by \`npm run osm:pack\` on ${fetchedAt.slice(0, 10)} from OSM data inside \`${source}\``,
    `(${(b.boundary.areaM2 / 1_000_000).toFixed(2)} km²). Map data © OpenStreetMap contributors (ODbL).`,
    'Nothing here is checked on the ground: the app shows all of it as approximate.',
    '',
    '## What OSM has',
    '',
    `- ${pack.buildings.length} building outlines, ${pack.pathEdges.length} walkway segments, ${pack.pathNodes.length} walkway points`,
    `- ${pack.entrances.length} entrances or gates, ${pack.places.length} places`,
    ...named.map(
      (x) =>
        `- Named building: **${x.name}**${x.blockNo ? ` (block ${x.blockNo})` : ''} (OSM ${x.osmId})`,
    ),
    ...pack.places.map((p) => `- Place: **${p.name}** (${p.category}, OSM ${p.osmId})`),
    '',
    '## Missing: to check on campus',
    '',
    ...missing.map((m) => `- ${m}`),
    '',
  ];
  writeFileSync('docs/lpu-osm-missing.md', lines.join(NL));
  console.log(
    `Pack: public/data/lpu-osm.pack.json (${Math.round(JSON.stringify(pack).length / 1024)} KB)`,
  );
  console.log(`Raw OSM: ${rawFile}`);
  console.log(lines.join(NL));
}

const [command, ...flags] = process.argv.slice(2);
const fromIndex = flags.indexOf('--from');
if (command === 'boundary' && fromIndex !== -1) {
  const file = flags[fromIndex + 1];
  if (!file) throw new Error('Usage: npm run osm:boundary -- --from lpu-boundary-manual.geojson');
  manualBoundary(file);
} else if (command === 'boundary') await findBoundary();
else if (command === 'import') await runImport(flags.includes('--apply'));
else if (command === 'pack') await buildPack();
else {
  console.error('Usage: tsx scripts/import-osm.ts boundary | import [--apply] | pack');
  process.exit(1);
}
