/**
 * The campus map (MapLibre, WebGL). Everything is drawn from the campus pack:
 * no third-party tiles, fonts or requests. Colours come from the design
 * tokens, so light, dark and sunlight themes repaint the map too.
 *
 * Labels are small HTML elements (no glyph server needed): block plates when
 * zoomed out, "Block 33" names when zoomed in, and a tall plate on a post for
 * the chosen building.
 */
import {
  setWorkerUrl,
  Map as MlMap,
  Marker,
  type GeoJSONSource,
  type JumpToOptions,
  type LngLatBoundsLike,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// The map's background worker, bundled by Vite and served from our own origin.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';
import type { RouteResult } from '../../core/routing/route';
import {
  buildingsGeoJson,
  lawnsGeoJson,
  pointsGeoJson,
  routeGeoJson,
  treesGeoJson,
  walkwaysGeoJson,
} from './map-data';
import styles from './campus-map.module.css';

type RouteOk = Extract<RouteResult, { ok: true }>;

/** Zoom at which nearby blocks switch from plates to written names. */
export const NAME_ZOOM = 17.7;

export interface CampusMapOptions {
  container: HTMLElement;
  pack: CampusPack;
  lawns: LngLat[][];
  start: LngLat;
  /** Called when someone taps a building on the map. */
  onBuildingTap?: (buildingId: string) => void;
  labels: { block: (no: string) => string; name: (buildingId: string) => string };
  reducedMotion: () => boolean;
}

export interface CampusMap {
  ready: Promise<void>;
  select(buildingId: string | null, entranceIds?: { id: string; chosen: boolean }[]): void;
  flyToBuilding(buildingId: string, bottomPaddingPx: number): void;
  flyToPoint(point: LngLat, bottomPaddingPx: number): void;
  showRoute(route: RouteOk | null, bottomPaddingPx?: number): void;
  setPitched(pitched: boolean): void;
  recentre(bottomPaddingPx: number): void;
  repaint(): void;
  destroy(): void;
  /** For tests: the live camera. */
  camera(): { center: LngLat; zoom: number; pitch: number };
}

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888888';

function colours() {
  return {
    ground: token('--color-map-ground'),
    lawn: token('--color-map-lawn'),
    tree: token('--color-map-tree'),
    roof1: token('--color-map-building'),
    roof2: token('--color-map-roof-2'),
    roof3: token('--color-map-roof-3'),
    selected: token('--color-map-selected'),
    pavement: token('--color-map-pavement'),
    pavementEdge: token('--color-map-pavement-edge'),
    shadow: token('--color-map-shadow'),
    dash: token('--color-line-uncertain'),
    route: token('--color-route'),
    casing: token('--color-route-casing'),
    position: token('--color-position'),
    surface: token('--color-surface'),
    text: token('--color-text'),
  };
}

function centroid(ring: LngLat[]): LngLat {
  const pts = ring.slice(0, -1);
  return [
    pts.reduce((s, p) => s + p[0], 0) / pts.length,
    pts.reduce((s, p) => s + p[1], 0) / pts.length,
  ];
}

function boundsOf(points: LngLat[]): LngLatBoundsLike {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** Metres to screen pixels at this zoom (near the equator, where the sample campus sits). */
const pxPerMetre = (zoom: number, lat: number) =>
  (512 * 2 ** zoom) / (40_075_016 * Math.cos((lat * Math.PI) / 180));

setWorkerUrl(workerUrl);

export function createCampusMap(o: CampusMapOptions): CampusMap {
  const c = colours();
  const buildings = buildingsGeoJson(o.pack);
  const featureId = new Map(buildings.features.map((f) => [f.properties.id, f.id as number]));
  const [w, s, e, n] = o.pack.campus.bounds;
  const empty = { type: 'FeatureCollection', features: [] } as const;

  const style: StyleSpecification = {
    version: 8,
    // Sun from the north-west, so walls facing the viewer get a soft shade.
    light: { anchor: 'map', position: [1.3, 225, 30], intensity: 0.28, color: '#ffffff' },
    sources: {
      lawns: { type: 'geojson', data: lawnsGeoJson(o.lawns) as never },
      trees: { type: 'geojson', data: treesGeoJson(o.lawns) as never },
      walkways: { type: 'geojson', data: walkwaysGeoJson(o.pack) as never },
      buildings: { type: 'geojson', data: buildings as never },
      route: { type: 'geojson', data: empty as never },
      entrances: { type: 'geojson', data: empty as never },
      you: {
        type: 'geojson',
        data: pointsGeoJson([{ point: o.start, properties: {} }]) as never,
      },
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      { id: 'lawns', type: 'fill', source: 'lawns', paint: { 'fill-color': c.lawn } },
      {
        id: 'pavement-edge',
        type: 'line',
        source: 'walkways',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': c.pavementEdge,
          'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 3, 19, 30],
        },
      },
      {
        id: 'pavement',
        type: 'line',
        source: 'walkways',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': c.pavement,
          'line-width': ['interpolate', ['exponential', 2], ['zoom'], 15, 2, 19, 26],
        },
      },
      {
        id: 'walk-unverified',
        type: 'line',
        source: 'walkways',
        filter: ['==', ['get', 'verified'], false],
        paint: {
          'line-color': c.dash,
          'line-width': 1.5,
          'line-dasharray': [3, 3],
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 16, 0, 17, 0.9],
        },
      },
      {
        id: 'shadows',
        type: 'fill',
        source: 'buildings',
        paint: {
          'fill-color': c.shadow,
          'fill-opacity': 0.1,
          'fill-translate': [7, 5],
          'fill-translate-anchor': 'map',
        },
      },
      {
        id: 'route-casing',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': c.casing,
          'line-width': ['interpolate', ['linear'], ['zoom'], 15, 6, 19, 16],
        },
      },
      {
        id: 'route-solid',
        type: 'line',
        source: 'route',
        filter: ['==', ['get', 'verified'], true],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': c.route,
          'line-width': ['interpolate', ['linear'], ['zoom'], 15, 3, 19, 9],
        },
      },
      {
        id: 'route-dashed',
        type: 'line',
        source: 'route',
        filter: ['==', ['get', 'verified'], false],
        layout: { 'line-join': 'round' },
        paint: {
          'line-color': c.route,
          'line-width': ['interpolate', ['linear'], ['zoom'], 15, 3, 19, 9],
          'line-dasharray': [1.4, 1],
        },
      },
      {
        id: 'trees',
        type: 'fill-extrusion',
        source: 'trees',
        paint: {
          'fill-extrusion-color': c.tree,
          'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-opacity': 0.95,
        },
      },
      {
        id: 'buildings',
        type: 'fill-extrusion',
        source: 'buildings',
        paint: {
          'fill-extrusion-color': [
            'case',
            ['boolean', ['feature-state', 'selected'], false],
            c.selected,
            ['match', ['get', 'tone'], 0, c.roof1, 1, c.roof2, c.roof3],
          ],
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': 0,
          'fill-extrusion-vertical-gradient': true,
          'fill-extrusion-opacity': 1,
        },
      },
      {
        id: 'entrances',
        type: 'circle',
        source: 'entrances',
        paint: {
          'circle-radius': ['case', ['get', 'chosen'], 8, 5.5],
          'circle-color': ['case', ['get', 'chosen'], c.casing, c.surface],
          'circle-stroke-color': c.casing,
          'circle-stroke-width': 2.5,
        },
      },
      {
        id: 'you-accuracy',
        type: 'circle',
        source: 'you',
        paint: {
          'circle-radius': ['interpolate', ['exponential', 2], ['zoom'], 15, 4, 19, 60],
          'circle-color': c.position,
          'circle-opacity': 0.14,
          'circle-stroke-color': c.position,
          'circle-stroke-width': 1.5,
          'circle-pitch-alignment': 'map',
        },
      },
      {
        id: 'you',
        type: 'circle',
        source: 'you',
        paint: {
          'circle-radius': 7.5,
          'circle-color': c.position,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 3,
        },
      },
    ],
  };

  const map = new MlMap({
    container: o.container,
    style,
    // Campus centre, close enough that blocks read as buildings, not dots.
    center: [(w + e) / 2, (s + n) / 2 - (n - s) * 0.06],
    zoom: 16.4,
    pitch: 50,
    bearing: -18,
    maxPitch: 60,
    minZoom: 15.5,
    maxZoom: 19.6,
    maxBounds: [w - 0.004, s - 0.004, e + 0.004, n + 0.004],
    attributionControl: false,
    dragRotate: true,
    pitchWithRotate: true,
    fadeDuration: 0,
    canvasContextAttributes: { antialias: true },
  });

  // ---------- HTML labels ----------
  const labelEls = new Map<string, { marker: Marker; el: HTMLElement; height: number }>();
  for (const b of o.pack.buildings) {
    const el = document.createElement('div');
    el.className = styles.label ?? '';
    el.dataset.certainty = b.verificationStatus === 'field_verified' ? 'verified' : 'approximate';
    const plate = document.createElement('span');
    plate.className = styles.plate ?? '';
    plate.textContent = b.blockNo ?? '';
    const name = document.createElement('span');
    name.className = styles.name ?? '';
    name.textContent = o.labels.name(b.id);
    el.append(plate, name);
    el.setAttribute('aria-hidden', 'true');
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      o.onBuildingTap?.(b.id);
    });
    const marker = new Marker({ element: el, anchor: 'bottom' })
      .setLngLat(centroid(b.footprint[0] as LngLat[]))
      .addTo(map);
    labelEls.set(b.id, { marker, el, height: b.heightM ?? 10 });
  }
  let selectedId: string | null = null;
  const placeLabels = () => {
    const zoom = map.getZoom();
    const lift = pxPerMetre(zoom, map.getCenter().lat) * Math.sin((map.getPitch() * Math.PI) / 180);
    o.container.dataset.labels = zoom >= NAME_ZOOM ? 'names' : 'plates';
    for (const [id, { marker, height }] of labelEls) {
      marker.setOffset([0, -(height * lift) - (id === selectedId ? 4 : 2)]);
    }
  };
  map.on('move', placeLabels);

  map.on('click', 'buildings', (ev) => {
    const id = ev.features?.[0]?.properties?.id;
    if (typeof id === 'string') o.onBuildingTap?.(id);
  });
  map.on('mouseenter', 'buildings', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'buildings', () => (map.getCanvas().style.cursor = ''));

  const ready = new Promise<void>((resolve) =>
    map.once('load', () => {
      placeLabels();
      resolve();
    }),
  );

  const ease = (opts: JumpToOptions) => {
    if (o.reducedMotion()) map.jumpTo(opts);
    else map.flyTo({ ...opts, duration: 850, curve: 1.3, essential: false });
  };
  const buildingCentre = (id: string) => {
    const b = o.pack.buildings.find((x) => x.id === id);
    return b ? centroid(b.footprint[0] as LngLat[]) : undefined;
  };

  return {
    ready,
    select(buildingId, entrances = []) {
      const previous = selectedId ? featureId.get(selectedId) : undefined;
      if (previous !== undefined)
        map.setFeatureState({ source: 'buildings', id: previous }, { selected: false });
      for (const { el } of labelEls.values()) delete el.dataset.selected;
      selectedId = buildingId;
      const next = buildingId ? featureId.get(buildingId) : undefined;
      if (buildingId && next !== undefined) {
        map.setFeatureState({ source: 'buildings', id: next }, { selected: true });
        const lab = labelEls.get(buildingId);
        if (lab) lab.el.dataset.selected = 'true';
      }
      const src = map.getSource('entrances') as GeoJSONSource | undefined;
      src?.setData(
        pointsGeoJson(
          entrances.flatMap(({ id, chosen }) => {
            const en = o.pack.entrances.find((x) => x.id === id);
            return en ? [{ point: en.point, properties: { chosen } }] : [];
          }),
        ) as never,
      );
      placeLabels();
    },
    flyToBuilding(buildingId, bottom) {
      const centre = buildingCentre(buildingId);
      if (centre)
        ease({
          center: centre,
          zoom: 17.35,
          pitch: 52,
          padding: { top: 90, bottom, left: 0, right: 0 },
        });
    },
    flyToPoint(point, bottom) {
      ease({
        center: point,
        zoom: 17.45,
        pitch: 52,
        padding: { top: 90, bottom, left: 0, right: 0 },
      });
    },
    showRoute(route, bottom = 0) {
      const src = map.getSource('route') as GeoJSONSource | undefined;
      src?.setData((route ? routeGeoJson(o.pack, route) : empty) as never);
      if (route) {
        // Padding from the last fly-to is kept by the map and would add to this one.
        map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
        map.fitBounds(boundsOf(route.path), {
          padding: { top: 110, bottom: bottom + 28, left: 44, right: 44 },
          pitch: 42,
          bearing: map.getBearing(),
          maxZoom: 18.6,
          duration: o.reducedMotion() ? 0 : 800,
        });
      }
    },
    setPitched(pitched) {
      const opts = { pitch: pitched ? 50 : 0 };
      if (o.reducedMotion()) map.jumpTo(opts);
      else map.easeTo({ ...opts, duration: 240 });
      map.setPaintProperty('buildings', 'fill-extrusion-height', pitched ? ['get', 'height'] : 0.5);
      map.setPaintProperty('trees', 'fill-extrusion-height', pitched ? ['get', 'height'] : 0);
    },
    recentre(bottom) {
      ease({
        center: o.start,
        zoom: 17.6,
        pitch: 50,
        padding: { top: 90, bottom, left: 0, right: 0 },
      });
    },
    repaint() {
      const k = colours();
      const set = (layer: string, prop: string, value: unknown) =>
        map.setPaintProperty(layer, prop as never, value as never);
      set('ground', 'background-color', k.ground);
      set('lawns', 'fill-color', k.lawn);
      set('trees', 'fill-extrusion-color', k.tree);
      set('pavement', 'line-color', k.pavement);
      set('pavement-edge', 'line-color', k.pavementEdge);
      set('walk-unverified', 'line-color', k.dash);
      set('shadows', 'fill-color', k.shadow);
      set('route-casing', 'line-color', k.casing);
      set('route-solid', 'line-color', k.route);
      set('route-dashed', 'line-color', k.route);
      set('entrances', 'circle-stroke-color', k.casing);
      set('entrances', 'circle-color', ['case', ['get', 'chosen'], k.casing, k.surface]);
      set('you', 'circle-color', k.position);
      set('you-accuracy', 'circle-color', k.position);
      set('you-accuracy', 'circle-stroke-color', k.position);
      set('buildings', 'fill-extrusion-color', [
        'case',
        ['boolean', ['feature-state', 'selected'], false],
        k.selected,
        ['match', ['get', 'tone'], 0, k.roof1, 1, k.roof2, k.roof3],
      ]);
    },
    destroy() {
      map.remove();
    },
    camera() {
      const ct = map.getCenter();
      return { center: [ct.lng, ct.lat], zoom: map.getZoom(), pitch: map.getPitch() };
    },
  };
}

/** True when this device can draw the WebGL map. */
export function canDrawMap(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
}
