/**
 * Renders the campus boundary (OSM outline or Satyam's manual one) with the buildings and paths inside it, for
 * Satyam to compare with Google Maps before any real import. Also writes the
 * outline as GeoJSON (drag it onto https://geojson.io and switch to satellite).
 * Map data © OpenStreetMap contributors (ODbL).
 *   npm run osm:map   (after npm run osm:boundary and npm run osm:import)
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { convertOsm, type OsmData } from '../src/server/import-osm/convert';

const boundary = JSON.parse(readFileSync('data/lpu/boundary.json', 'utf8')) as {
  source: string;
  confirmed: boolean;
  name: string;
  ring: [number, number][];
  areaM2: number;
  bbox: [number, number, number, number];
};
const rawFile = readdirSync('data/osm')
  .filter((f) => f.endsWith('.json'))
  .sort()
  .at(-1);
if (!rawFile) throw new Error('Run npm run osm:import first (dry run) to download the OSM data.');
const osm = JSON.parse(readFileSync(`data/osm/${rawFile}`, 'utf8')) as OsmData;
const features = convertOsm(osm, { boundary: boundary.ring });

// Equirectangular projection fitted to a 1000 px wide image.
const [minLng, minLat, maxLng, maxLat] = boundary.bbox;
const pad = 0.0015;
const lat0 = ((minLat + maxLat) / 2) * (Math.PI / 180);
const sx = Math.cos(lat0);
const W = 1000;
const scale = W / ((maxLng - minLng + 2 * pad) * sx);
const H = Math.round((maxLat - minLat + 2 * pad) * scale);
const x = (lng: number) => ((lng - (minLng - pad)) * sx * scale).toFixed(1);
const y = (lat: number) => ((maxLat + pad - lat) * scale).toFixed(1);
const pts = (ring: [number, number][]) => ring.map(([lng, lat]) => `${x(lng)},${y(lat)}`).join(' ');

const nodes = new Map(features.nodes.map((n) => [n.osmId, n.point]));
const paths = features.edges
  .map((e) => {
    const a = nodes.get(e.from);
    const b = nodes.get(e.to);
    if (!a || !b) return '';
    const colour =
      e.access === 'restricted' ? '#b3261e' : e.kind === 'road' ? '#8a94a6' : '#2b6cb0';
    return `<line x1="${x(a[0])}" y1="${y(a[1])}" x2="${x(b[0])}" y2="${y(b[1])}" stroke="${colour}" stroke-width="1.6"/>`;
  })
  .join('');
const buildings = features.buildings
  .map(
    (b) =>
      `<polygon points="${pts(b.footprint[0] as [number, number][])}" fill="#1b2a4a" fill-opacity="0.55" stroke="#1b2a4a" stroke-width="0.8"/>`,
  )
  .join('');
const r = features.report;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H + 120}" width="${W}" height="${H + 120}" font-family="system-ui, sans-serif">
<rect width="100%" height="100%" fill="#ffffff"/>
<rect width="${W}" height="${H}" fill="#e4eae6"/>
<polygon points="${pts(boundary.ring)}" fill="#f4c20d" fill-opacity="0.12" stroke="#d97706" stroke-width="3" stroke-dasharray="10 6"/>
${paths}${buildings}
<text x="16" y="${H + 30}" font-size="18" fill="#1b2a4a" font-weight="600">${boundary.name}: boundary from ${boundary.source} (dashed orange), ${boundary.confirmed ? 'confirmed' : 'unconfirmed'}</text>
<text x="16" y="${H + 56}" font-size="14" fill="#3e4757">Area ≈ ${(boundary.areaM2 / 1e6).toFixed(2)} km² (${(boundary.areaM2 / 4046.86).toFixed(0)} acres) · ${r.buildings} buildings (dark) · ${r.walkwayEdges} path segments (blue = footway, grey = road, red = private) · ${r.entrances} entrances · ${r.places} named places</text>
<text x="16" y="${H + 80}" font-size="14" fill="#3e4757">North is up. Compare with Google Maps around 31.2533, 75.7032 before any import.</text>
<text x="16" y="${H + 104}" font-size="12" fill="#5b6577">Map data © OpenStreetMap contributors (ODbL). Rendered by the LPU Campus Navigator import tool.</text>
</svg>`;
mkdirSync('docs/maps', { recursive: true });
writeFileSync('docs/maps/lpu-boundary.svg', svg);
writeFileSync(
  'data/lpu/boundary.geojson',
  `${JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          name: boundary.name,
          source: boundary.source,
          status: boundary.confirmed ? 'confirmed' : 'unconfirmed',
        },
        geometry: { type: 'Polygon', coordinates: [boundary.ring] },
      },
    ],
  })}\n`,
);
console.log(`Wrote docs/maps/lpu-boundary.svg (${W}×${H + 120}) and data/lpu/boundary.geojson`);
