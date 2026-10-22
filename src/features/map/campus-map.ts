/**
 * The campus map (MapLibre, WebGL). Everything is drawn from the campus pack:
 * no third-party tiles, fonts or requests. Colours come from the design
 * tokens, so light, dark and sunlight themes repaint the map too.
 *
 * Labels are small HTML elements (no glyph server needed): block plates when
 * zoomed out, "Block 33" names when zoomed in, and a tall plate on a post for
 * the chosen building.
 */
import type {
  GeoJSONSource,
  JumpToOptions,
  LngLatBoundsLike,
  Marker as MlMarker,
  StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { loadMapLibre } from './maplibre-loader';
import { openingCamera } from './quick-map-geometry';
import { isUnnamed } from '../../core/pack/names';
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

/** Screen space covered by things over the map: the search bar on top, the sheet below. */
export interface ViewInsets {
  top: number;
  bottom: number;
}

export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Room around the target so it is seen in its surroundings (metres). */
const SURROUNDINGS_M = 30;

function expand(points: LngLat[], metres: number): LngLat[] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const lat = (Math.min(...ys) + Math.max(...ys)) / 2;
  const dx = metres / (111_320 * Math.cos((lat * Math.PI) / 180));
  const dy = metres / 110_540;
  return [
    [Math.min(...xs) - dx, Math.min(...ys) - dy],
    [Math.max(...xs) + dx, Math.max(...ys) + dy],
  ];
}

export interface CampusMapOptions {
  container: HTMLElement;
  pack: CampusPack;
  lawns: LngLat[][];
  /** Where "you" are; null when not known (no dot, no route). */
  start: LngLat | null;
  /** Called when someone taps a building on the map. */
  onBuildingTap?: (buildingId: string) => void;
  /** Any tap on the map, with where it was (label mode marks entrances this way). */
  onMapTap?: (point: LngLat) => void;
  labels: { block: (no: string) => string; name: (buildingId: string) => string };
  reducedMotion: () => boolean;
}

export interface CampusMap {
  ready: Promise<void>;
  select(buildingId: string | null, entranceIds?: { id: string; chosen: boolean }[]): void;
  /** Fit the whole building plus some surroundings into the visible part of the screen. */
  flyToBuilding(buildingId: string, view: ViewInsets): void;
  flyToPoint(point: LngLat, view: ViewInsets): void;
  /** Draw a route (or clear it) and fit it, the start point and the building into view. */
  showRoute(route: RouteOk | null, view?: ViewInsets, buildingId?: string): void;
  /** For tests: where these points are on screen right now. */
  screenBox(points: LngLat[]): ScreenBox;
  /** For tests: the building on screen, roof included. */
  buildingScreenBox(buildingId: string): ScreenBox | undefined;
  /** For tests: the start point on screen. */
  startScreenBox(): ScreenBox;
  resize(): void;
  /** Replace the campus data in place (e.g. after an admin label is saved). */
  setPack(pack: CampusPack): void;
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
    entrance: token('--color-map-entrance'),
    entranceRing: token('--color-map-entrance-ring'),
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

// MapLibre itself (served unbundled from our origin; see maplibre-loader.ts).
const { Map: MlMap, Marker } = await loadMapLibre();

export function createCampusMap(o: CampusMapOptions): CampusMap {
  const c = colours();
  let pack = o.pack;
  const buildings = buildingsGeoJson(pack);
  let featureId = new Map(buildings.features.map((f) => [f.properties.id, f.id as number]));
  const [w, s, e, n] = pack.campus.bounds;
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
        data: pointsGeoJson(o.start ? [{ point: o.start, properties: {} }] : []) as never,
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
          // A light dot with a dark ring (dark dot, light ring in dark mode): visible on the
          // ground, on roofs and on the highlighted building (tokens.test.ts checks it).
          'circle-radius': ['case', ['get', 'chosen'], 9, 6.5],
          'circle-color': ['case', ['get', 'chosen'], c.entranceRing, c.entrance],
          'circle-stroke-color': ['case', ['get', 'chosen'], c.entrance, c.entranceRing],
          'circle-stroke-width': 3,
          'circle-pitch-alignment': 'viewport',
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

  // The campus fitted to the screen (the quick map uses the same view).
  const opening = openingCamera(pack, o.container.clientWidth || window.innerWidth);
  const map = new MlMap({
    container: o.container,
    style,
    center: opening.center,
    zoom: opening.zoom,
    pitch: opening.pitch,
    bearing: opening.bearing,
    maxPitch: 60,
    minZoom: opening.zoom - 1.2,
    maxZoom: 19.6,
    maxBounds: [w - 0.004, s - 0.004, e + 0.004, n + 0.004],
    attributionControl: false,
    dragRotate: true,
    pitchWithRotate: true,
    fadeDuration: 0,
    canvasContextAttributes: { antialias: true },
  });

  // ---------- HTML labels ----------
  const labelEls = new Map<string, { marker: MlMarker; el: HTMLElement; height: number }>();
  const buildLabels = () => {
    for (const { marker } of labelEls.values()) marker.remove();
    labelEls.clear();
    for (const b of pack.buildings) {
      // No label for a building with neither a block number nor a real name.
      if (!b.blockNo && isUnnamed(b.name)) continue;
      const el = document.createElement('div');
      el.className = styles.label ?? '';
      if (!b.blockNo) el.dataset.nameOnly = 'true';
      el.dataset.certainty = b.verificationStatus === 'field_verified' ? 'verified' : 'approximate';
      const plate = document.createElement('span');
      plate.className = styles.plate ?? '';
      plate.textContent = b.blockNo ?? '';
      const name = document.createElement('span');
      name.className = styles.name ?? '';
      name.textContent = b.name;
      el.append(plate, name);
      el.setAttribute('aria-hidden', 'true');
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        // A tap on the plate is a tap on the map there too (label mode marks doors so).
        const r = map.getCanvas().getBoundingClientRect();
        const at = map.unproject([ev.clientX - r.left, ev.clientY - r.top]);
        o.onMapTap?.([at.lng, at.lat]);
        o.onBuildingTap?.(b.id);
      });
      const marker = new Marker({ element: el, anchor: 'bottom' })
        .setLngLat(centroid(b.footprint[0] as LngLat[]))
        .addTo(map);
      labelEls.set(b.id, { marker, el, height: b.heightM ?? 10 });
    }
  };
  buildLabels();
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

  map.on('click', (ev) => o.onMapTap?.([ev.lngLat.lng, ev.lngLat.lat]));
  map.on('click', 'buildings', (ev) => {
    const id = ev.features?.[0]?.properties?.id;
    if (typeof id === 'string') o.onBuildingTap?.(id);
  });
  map.on('mouseenter', 'buildings', () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', 'buildings', () => (map.getCanvas().style.cursor = ''));

  // Keep the canvas the size of its box: rotation, the browser bar showing or
  // hiding, or the layout settling after load (window resize alone misses some).
  const resizeObserver =
    typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => map.resize());
  resizeObserver?.observe(o.container);
  const onOrientation = () => map.resize();
  window.addEventListener('orientationchange', onOrientation);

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
  /**
   * Fits an area into the part of the screen that is not covered: below the
   * search bar, above the sheet, with a margin at the sides. Padding is never
   * left on the map (MapLibre would add it to the next fit).
   */
  const fit = (area: LngLat[], view: ViewInsets, pitch: number, maxZoom: number) => {
    map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
    const canvas = map.getContainer();
    const h = canvas.clientHeight;
    const top = Math.min(view.top + 16, h * 0.45);
    const bottom = Math.min(view.bottom + 16, h - top - 80);
    map.fitBounds(boundsOf(area), {
      padding: { top, bottom, left: 28, right: 28 },
      pitch,
      bearing: map.getBearing(),
      maxZoom,
      duration: o.reducedMotion() ? 0 : 800,
      essential: false,
    });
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
            const en = pack.entrances.find((x) => x.id === id);
            return en ? [{ point: en.point, properties: { chosen } }] : [];
          }),
        ) as never,
      );
      placeLabels();
    },
    flyToBuilding(buildingId, view) {
      const b = pack.buildings.find((x) => x.id === buildingId);
      if (b) fit(expand(b.footprint[0] as LngLat[], SURROUNDINGS_M), view, 52, 18.4);
    },
    flyToPoint(point, view) {
      fit(expand([point], SURROUNDINGS_M * 2), view, 50, 18.2);
    },
    showRoute(route, view = { top: 0, bottom: 0 }, buildingId) {
      const src = map.getSource('route') as GeoJSONSource | undefined;
      src?.setData((route ? routeGeoJson(pack, route) : empty) as never);
      if (!route) return;
      const b = buildingId ? pack.buildings.find((x) => x.id === buildingId) : undefined;
      const points = [...route.path, ...((b?.footprint[0] as LngLat[] | undefined) ?? [])];
      fit(expand(points, SURROUNDINGS_M / 2), view, 42, 18.6);
    },
    screenBox(points) {
      const ps = points.map((p) => map.project(p));
      return {
        left: Math.min(...ps.map((p) => p.x)),
        top: Math.min(...ps.map((p) => p.y)),
        right: Math.max(...ps.map((p) => p.x)),
        bottom: Math.max(...ps.map((p) => p.y)),
      };
    },
    buildingScreenBox(buildingId) {
      const b = pack.buildings.find((x) => x.id === buildingId);
      if (!b) return undefined;
      const box = this.screenBox(b.footprint[0] as LngLat[]);
      const lift =
        (b.heightM ?? 10) *
        pxPerMetre(map.getZoom(), map.getCenter().lat) *
        Math.sin((map.getPitch() * Math.PI) / 180);
      return { ...box, top: box.top - lift };
    },
    startScreenBox() {
      return this.screenBox([o.start ?? opening.center]);
    },
    resize() {
      map.resize();
    },
    setPack(next) {
      pack = next;
      const fc = buildingsGeoJson(pack);
      featureId = new Map(fc.features.map((f) => [f.properties.id, f.id as number]));
      (map.getSource('buildings') as GeoJSONSource | undefined)?.setData(fc as never);
      (map.getSource('walkways') as GeoJSONSource | undefined)?.setData(
        walkwaysGeoJson(pack) as never,
      );
      buildLabels();
      if (selectedId) {
        const id = featureId.get(selectedId);
        if (id !== undefined) map.setFeatureState({ source: 'buildings', id }, { selected: true });
        const lab = labelEls.get(selectedId);
        if (lab) lab.el.dataset.selected = 'true';
      }
      placeLabels();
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
        center: o.start ?? opening.center,
        zoom: o.start ? 17.6 : opening.zoom,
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
      set('entrances', 'circle-color', ['case', ['get', 'chosen'], k.entranceRing, k.entrance]);
      set('entrances', 'circle-stroke-color', [
        'case',
        ['get', 'chosen'],
        k.entrance,
        k.entranceRing,
      ]);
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
      resizeObserver?.disconnect();
      window.removeEventListener('orientationchange', onOrientation);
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
