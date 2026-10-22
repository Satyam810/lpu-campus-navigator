/**
 * Clickable prototype (/prototype): the M5a flow on a real MapLibre map with
 * made-up sample data. Search → result → camera flies there → place card in a
 * bottom sheet (peek / half / full) → pick a way in → route preview.
 * Everything runs on the real core code (search, hours, routing).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { HoursStatus } from '../../core/hours/hours';
import type { RouteResult } from '../../core/routing/route';
import type { SearchResult } from '../../core/search/search';
import { CertaintyBadge, OpenStatus, type OpenState } from '../../ui/Badge/Badge';
import { BlockPlate } from '../../ui/BlockPlate/BlockPlate';
import { BottomSheet, BottomSheetHost, type Snap } from '../../ui/BottomSheet/BottomSheet';
import { Button, IconButton } from '../../ui/Button/Button';
import { Chip } from '../../ui/Chip/Chip';
import { FingerpostBlade } from '../../ui/FingerpostBlade/FingerpostBlade';
import { Icon } from '../../ui/Icon/Icon';
import { ResultRow } from '../../ui/ResultRow/ResultRow';
import { SearchField } from '../../ui/SearchField/SearchField';
import { SegmentedControl } from '../../ui/SegmentedControl/SegmentedControl';
import { Toast } from '../../ui/Toast/Toast';
import { TrustNotice } from '../../ui/TrustNotice/TrustNotice';
import type { CampusMap } from '../map/campus-map';
import { CHIPS, chipTargets, type ChipName } from './chips';
import { MapView } from './MapView';
import { searchHints } from './search-hints';
import { placeModel, routeTo, type PlaceModel, type Target } from './place-model';
import styles from './Prototype.module.css';
import { dataChoice, loadLpuData, sampleData, type CampusData } from './campus-data';
import { isUnnamed } from '../../core/pack/names';

performance.mark('proto:module');
const RECENT_KEY = 'proto.recent';

type ThemeChoice = 'auto' | 'light' | 'dark' | 'sunlight';
type RouteOk = Extract<RouteResult, { ok: true }>;

const timeFmt = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const dayFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' });
const dateFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});

function readRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 4) : [];
  } catch {
    return [];
  }
}
function saveRecent(list: string[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 4)));
  } catch {
    /* private mode: recents are a convenience only */
  }
}

function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'auto') delete root.dataset.theme;
  else root.dataset.theme = choice;
}
function initialTheme(): ThemeChoice {
  const q = new URLSearchParams(window.location.search).get('theme');
  const choice = (['light', 'dark', 'sunlight'] as const).find((c) => c === q) ?? 'auto';
  applyTheme(choice);
  return choice;
}

function useHoursText() {
  const { t } = useTranslation();
  return (h: HoursStatus | undefined, now: Date): { state: OpenState; text: string } => {
    if (!h || h.state === 'unknown') return { state: 'unknown', text: t('proto.hours.unknown') };
    if (h.verification !== 'verified')
      return { state: 'unknown', text: t('proto.hours.unverified') };
    const when = (d: Date) => {
      const sameDay = dayFmt.format(d) === dayFmt.format(now);
      return `${sameDay ? '' : `${dayFmt.format(d)} `}${timeFmt.format(d)}`;
    };
    if (h.state === 'open') {
      if (!h.nextChange) return { state: 'open', text: t('proto.hours.always') };
      const soon = h.nextChange.getTime() - now.getTime() < 30 * 60_000;
      return {
        state: soon ? 'closes-soon' : 'open',
        text: t('proto.hours.openUntil', { time: when(h.nextChange) }),
      };
    }
    return h.nextChange
      ? { state: 'closed', text: t('proto.hours.closedOpens', { time: when(h.nextChange) }) }
      : { state: 'closed', text: t('proto.hours.closed') };
  };
}

/**
 * Picks the campus: the real LPU from OpenStreetMap (default) or the sample
 * campus (?data=sample). The real one is loaded from our own site and checked.
 */
export default function PrototypePage() {
  const { t } = useTranslation();
  const choice = dataChoice(window.location.search);
  const [data, setData] = useState<CampusData | null>(() =>
    choice === 'sample' ? sampleData() : null,
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (choice === 'sample') return;
    let live = true;
    loadLpuData()
      .then((d) => {
        if (!live) return;
        performance.mark('proto:data');
        setData(d);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [choice]);
  if (!data)
    return (
      <main className={styles.root}>
        <p role="status" className={styles.placeholderText}>
          {failed ? t('proto.osm.failed') : t('proto.osm.loading')}
        </p>
      </main>
    );
  return <PrototypeScreen data={data} />;
}

function PrototypeScreen({ data }: { data: CampusData }) {
  const { pack: PACK, lawns: LAWNS, graph: GRAPH, index: INDEX, start: START } = data;
  // Suggestions and hints from this campus's own data (no "try 34" without a block 34).
  const hints = useMemo(() => searchHints(PACK), [PACK]);
  const { t } = useTranslation();
  const hoursText = useHoursText();
  const [theme, setThemeState] = useState<ThemeChoice>(initialTheme);
  const [map, setMap] = useState<CampusMap | null | undefined>(undefined);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [chip, setChip] = useState<ChipName | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [snap, setSnap] = useState<Snap>('half');
  const [route, setRoute] = useState<RouteOk | null>(null);
  const [routeFailure, setRouteFailure] = useState<string | null>(null);
  const [chosenWayIn, setChosenWayIn] = useState<string | null>(null);
  const [pitched, setPitched] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [now] = useState(() => new Date());
  const rootRef = useRef<HTMLElement>(null);

  const setTheme = (c: ThemeChoice) => {
    applyTheme(c);
    setThemeState(c);
  };

  useEffect(() => {
    document.title = `${t('proto.title')} | ${t('app.name')}`;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.append(meta);
    return () => meta.remove();
  }, [t]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Expose the live camera for the end-to-end tests (prototype only).
  useEffect(() => {
    (window as unknown as { __campusMap?: CampusMap | null }).__campusMap = map ?? null;
  }, [map]);

  const place: PlaceModel | undefined = useMemo(
    () => (target ? placeModel(PACK, GRAPH, target, START, now) : undefined),
    [PACK, GRAPH, START, target, now],
  );

  // ---------- map follows the screen ----------
  // Measured sheet heights (reported by the sheet) and the search bar's bottom edge
  // tell the camera which part of the screen is really visible.
  const [sheetHeights, setSheetHeights] = useState<Record<Snap, number> | null>(null);
  const searchRef = useRef<HTMLButtonElement>(null);
  const view = useCallback(
    (s: Snap) => {
      const H = rootRef.current?.clientHeight ?? window.innerHeight;
      const fallback = { peek: 220, half: Math.round(H * 0.56), full: H - 64 };
      return {
        top: searchRef.current?.getBoundingClientRect().bottom ?? 76,
        bottom: (sheetHeights ?? fallback)[s] + 8, // the floating sheet sits 8 px above the edge
      };
    },
    [sheetHeights],
  );

  // Highlight: the chosen building and its ways in (the chosen one stands out).
  useEffect(() => {
    if (!map) return;
    if (!place?.buildingId) {
      map.select(null);
      return;
    }
    map.select(
      place.buildingId,
      place.waysIn.map((w) => ({ id: w.id, chosen: w.id === chosenWayIn })),
    );
  }, [map, place, chosenWayIn]);

  // Camera: the place (whole building and surroundings), or the whole route with its
  // start, fitted between the search bar and the sheet. Not refitted at full height.
  useEffect(() => {
    if (!map) return;
    if (!place) {
      map.showRoute(null);
      return;
    }
    if (snap === 'full') return;
    const v = view(snap);
    if (route) map.showRoute(route, v, place.buildingId);
    else {
      map.showRoute(null);
      if (place.buildingId) map.flyToBuilding(place.buildingId, v);
      else map.flyToPoint(place.point, v);
    }
  }, [map, place, route, snap, view]);

  const sheetPx = (s: Snap) => view(s).bottom;

  const open = useCallback((next: Target, opts: { label?: string | undefined } = {}) => {
    setSearching(false);
    setChip(null);
    setTarget(next);
    setRoute(null);
    setRouteFailure(null);
    setChosenWayIn(null);
    setSnap('half');
    if (opts.label) {
      const list = [opts.label, ...readRecent().filter((r) => r !== opts.label)];
      saveRecent(list);
      setRecent(list.slice(0, 4));
    }
  }, []);

  const close = () => {
    setTarget(null);
    setRoute(null);
    setChosenWayIn(null);
  };

  const startRoute = (entranceId?: string) => {
    if (!place) return;
    const r = routeTo(GRAPH, place.target, START, now, entranceId);
    if (!r.ok) {
      setRouteFailure(r.reason);
      setRoute(null);
      return;
    }
    setRouteFailure(null);
    setRoute(r);
    setChosenWayIn(r.entranceId ?? null);
    setSnap('peek');
  };

  const endRoute = () => {
    setRoute(null);
    setChosenWayIn(null);
    setSnap('half');
  };

  // ---------- search ----------
  // Unnamed buildings are never offered in search: they have no name to find them by.
  const rawResponse = useMemo(
    () => (query.trim() ? INDEX.search(query, { limit: 12 }) : undefined),
    [query, INDEX],
  );
  const response = useMemo(
    () =>
      rawResponse && {
        ...rawResponse,
        results: rawResponse.results.filter((r) => !isUnnamed(r.name)).slice(0, 8),
      },
    [rawResponse],
  );
  const chipResults = useMemo(() => (chip ? chipTargets(PACK, chip) : []), [PACK, chip]);

  const endsText = (r: SearchResult) => {
    const e = r.endsAt;
    if (e.kind === 'entrance') {
      const b = PACK.buildings.find((x) => x.id === e.buildingId);
      if (e.room?.label && e.room.floor !== undefined)
        return t('proto.place.room', { room: e.room.label, floor: e.room.floor });
      return t(e.entrance === 'main' ? 'proto.search.endsMain' : 'proto.search.endsOther', {
        building: b?.name ?? '',
      });
    }
    return t('proto.place.endsPlace');
  };

  const resultTitle = (r: SearchResult) =>
    r.matchedBy === 'room' && r.endsAt.kind === 'entrance' && r.endsAt.room?.label
      ? t('proto.search.room', { room: r.endsAt.room.label })
      : r.name;

  const pick = (r: SearchResult) => {
    const e = r.endsAt;
    if (
      e.kind === 'entrance' &&
      r.matchedBy === 'room' &&
      e.room?.label &&
      e.room.floor !== undefined
    ) {
      // A room gets its own card; directions still end at its block's entrance.
      open(
        { type: 'room', id: e.buildingId, room: e.room.label, floor: e.room.floor },
        { label: e.room.label },
      );
      return;
    }
    open(
      r.target.type === 'landmark'
        ? { type: 'place', id: r.target.id }
        : { type: r.target.type, id: r.target.id },
      { label: r.blockNo ?? r.name },
    );
  };

  /** Card title and subline: "Room 34-201" / "Floor 2 · Block 34" for rooms. */
  const cardTitle = (p: PlaceModel) =>
    p.room
      ? t('proto.place.roomTitle', { room: p.room.label })
      : isUnnamed(p.title)
        ? t('proto.place.unnamed')
        : p.title;
  const cardSub = (p: PlaceModel) => {
    if (p.room && p.buildingName)
      return p.room.floor
        ? t('proto.place.roomFloor', { floor: p.room.floor, building: p.buildingName })
        : t('proto.place.roomGround', { building: p.buildingName });
    if (p.target.type === 'place' && p.buildingName)
      return p.floor
        ? t('proto.place.inBuilding', { building: p.buildingName, floor: p.floor })
        : t('proto.place.inBuildingGround', { building: p.buildingName });
    return t(`proto.category.${p.category}`, { defaultValue: p.category });
  };

  const hours = place ? hoursText(place.hours, now) : undefined;
  const best = place?.waysIn.find((w) => w.id === place.bestWayIn);
  const chosen = route && place?.waysIn.find((w) => w.id === route.entranceId);
  const routeHasDashes = route
    ? route.edgeIds.some(
        (id) => PACK.pathEdges.find((e) => e.id === id)?.verificationStatus !== 'field_verified',
      )
    : false;

  return (
    <main
      ref={rootRef}
      className={styles.root}
      data-place={target ? 'open' : undefined}
      data-snap={target ? snap : undefined}
      data-route={route ? 'on' : undefined}
    >
      <MapView
        pack={PACK}
        lawns={LAWNS}
        start={START}
        onReady={setMap}
        selectedId={place?.buildingId ?? null}
        onBuildingTap={(id) => {
          const b = PACK.buildings.find((x) => x.id === id);
          open({ type: 'building', id }, { label: b?.blockNo ?? b?.name });
        }}
      />

      {/* ---------- top: search, chips, sample tag, map controls ---------- */}
      <div className={styles.top}>
        <button
          ref={searchRef}
          type="button"
          className={styles.searchButton}
          onClick={() => setSearching(true)}
        >
          <Icon name="search" />
          <span>{t('proto.search.placeholder')}</span>
        </button>
        <div className={styles.chips} role="group" aria-label={t('proto.chips.label')}>
          {CHIPS.map((c) => (
            <Chip
              key={c}
              selected={chip === c}
              onChange={(on) => {
                setChip(on ? c : null);
                if (on) {
                  setQuery('');
                  setSearching(true);
                }
              }}
            >
              {t(`proto.chips.${c}`)}
            </Chip>
          ))}
        </div>
      </div>
      <div className={styles.side}>
        <button
          type="button"
          className={styles.sampleTag}
          aria-expanded={infoOpen}
          onClick={() => setInfoOpen(!infoOpen)}
        >
          <Icon name="info" size={16} />
          {data.kind === 'osm' ? t('proto.osm.tag') : t('proto.sample')}
        </button>
        {/* OpenStreetMap data must be credited on the map (ODbL); here the sheet never covers it. */}
        {data.kind === 'osm' && <p className={styles.attribution}>{t('proto.osm.attribution')}</p>}
        <div className={styles.controls}>
          <IconButton
            icon="cube"
            label={t('proto.controls.pitch3d')}
            pressed={pitched}
            disabled={!map}
            onClick={() => {
              setPitched(!pitched);
              map?.setPitched(!pitched);
            }}
          />
          <IconButton
            icon="locate"
            label={t('proto.controls.recentre')}
            disabled={!map}
            onClick={() => map?.recentre(target ? sheetPx(snap) : 0)}
          />
        </div>
      </div>
      {infoOpen && (
        <div
          className={styles.info}
          role="dialog"
          aria-label={data.kind === 'osm' ? t('proto.osm.tag') : t('proto.sample')}
        >
          <p>{data.kind === 'osm' ? t('proto.osm.note') : t('proto.sampleNote')}</p>
          {data.kind === 'osm' && <p>{t('proto.osm.attribution')}</p>}
          <SegmentedControl
            label={t('proto.theme.label')}
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'auto', label: t('proto.theme.auto') },
              { value: 'light', label: t('proto.theme.light') },
              { value: 'dark', label: t('proto.theme.dark') },
              { value: 'sunlight', label: t('proto.theme.sunlight') },
            ]}
          />
          <TrustNotice />
        </div>
      )}

      {/* ---------- search panel ---------- */}
      {searching && (
        <div className={styles.searchPanel} role="dialog" aria-label={t('proto.search.label')}>
          <div className={styles.searchHead}>
            <IconButton
              icon="close"
              label={t('proto.search.back')}
              onClick={() => {
                setSearching(false);
                setChip(null);
              }}
            />
            <div className={styles.searchField}>
              <SearchField
                label={t('proto.search.label')}
                placeholder={t('proto.search.placeholder')}
                value={query}
                onChange={(v) => {
                  setQuery(v);
                  if (v) setChip(null);
                }}
                autoFocus
                {...(chip && {
                  filter: { label: t(`proto.chips.${chip}`), onRemove: () => setChip(null) },
                })}
              />
            </div>
          </div>
          <div className={styles.searchBody}>
            {!query.trim() && !chip && (
              <>
                {recent.length > 0 && (
                  <section className={styles.suggest} aria-label={t('proto.search.recent')}>
                    <h2>{t('proto.search.recent')}</h2>
                    <div className={styles.suggestRow}>
                      {recent.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className={styles.suggestChip}
                          onClick={() => setQuery(r)}
                        >
                          <Icon name="clock" size={16} />
                          {r}
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                <section className={styles.suggest} aria-label={t('proto.search.suggested')}>
                  <h2>{t('proto.search.suggested')}</h2>
                  <div className={styles.suggestRow}>
                    {hints.suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={styles.suggestChip}
                        onClick={() => setQuery(s)}
                      >
                        <Icon name="search" size={16} />
                        {s}
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}
            {chip && !query.trim() && (
              <ul
                className={styles.results}
                aria-label={t('proto.search.filter', { name: t(`proto.chips.${chip}`) })}
              >
                {chipResults.length === 0 && (
                  <li className={styles.none}>
                    <p>{t('proto.chips.none', { name: t(`proto.chips.${chip}`).toLowerCase() })}</p>
                  </li>
                )}
                {chipResults.map((r) => (
                  <li key={r.key}>
                    <ResultRow
                      {...(r.block !== undefined && { block: r.block })}
                      icon={chip === 'gates' ? 'directions' : 'door'}
                      title={r.title}
                      detail={t(r.categoryKey, { defaultValue: '' })}
                      certainty={r.certainty}
                      onSelect={() => open(r.target, { label: r.title })}
                    />
                  </li>
                ))}
              </ul>
            )}
            {response &&
              (response.results.length > 0 ? (
                <ul className={styles.results} aria-label={t('proto.search.results')}>
                  {response.results.map((r) => (
                    <li key={`${r.target.type}:${r.target.id}`}>
                      <ResultRow
                        {...(r.blockNo !== undefined && { block: r.blockNo })}
                        icon={r.target.type === 'place' ? 'door' : 'info'}
                        title={resultTitle(r)}
                        {...(r.category !== undefined && {
                          detail: t(`proto.category.${r.category}`, { defaultValue: r.category }),
                        })}
                        endsAt={endsText(r)}
                        certainty={r.navigability === 'full' ? 'verified' : 'approximate'}
                        onSelect={() => pick(r)}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <div className={styles.none}>
                  <p>
                    {hints.exampleBlock
                      ? t('proto.search.none', { query, block: hints.exampleBlock })
                      : t('proto.search.noneNoBlocks', { query })}
                  </p>
                  {response.suggestions.length > 0 && (
                    <div className={styles.suggestRow}>
                      {response.suggestions.map((s) => (
                        <button
                          key={s}
                          type="button"
                          className={styles.suggestChip}
                          onClick={() => setQuery(s)}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ---------- place card / route preview ---------- */}
      {place && (
        <BottomSheetHost>
          <BottomSheet
            label={route ? t('proto.route.label') : cardTitle(place)}
            snap={snap}
            onSnapChange={setSnap}
            onHeights={(h) =>
              setSheetHeights((old) =>
                old && Math.abs(old.peek - h.peek) < 2 && Math.abs(old.half - h.half) < 2
                  ? old
                  : { ...h },
              )
            }
            header={
              route ? (
                <div className={styles.routeHead}>
                  <div className={styles.routeFigures}>
                    <span className={styles.routeMinutes}>
                      {t('proto.route.minutes', { count: route.minutes })}
                    </span>
                    <span className={styles.routeDistance}>
                      {t('proto.route.distance', { metres: Math.round(route.distanceM / 10) * 10 })}
                    </span>
                    <span className={styles.spacer} />
                    <IconButton icon="close" label={t('proto.place.close')} onClick={endRoute} />
                  </div>
                  <p className={styles.routeEnds}>
                    <span className={styles.routeTick} aria-hidden="true" />
                    {place.buildingName && chosen
                      ? t('proto.route.endsAt', {
                          building: place.buildingName,
                          entrance: chosen.name.toLowerCase(),
                        })
                      : t('proto.route.endsAtPlace', { place: place.title })}
                  </p>
                  <p className={styles.routeFrom}>{t('proto.route.from')}</p>
                </div>
              ) : (
                <div className={styles.placeHead}>
                  <div className={styles.placeTop}>
                    {place.blockNo ? (
                      <BlockPlate
                        number={place.blockNo}
                        certainty={place.certainty}
                        size="lg"
                        decorative
                      />
                    ) : (
                      <span
                        className={styles.placeGlyph}
                        data-certainty={place.certainty}
                        aria-hidden="true"
                      >
                        <Icon name={place.category === 'gate' ? 'directions' : 'door'} />
                      </span>
                    )}
                    <div className={styles.placeTitles}>
                      <h1 className={styles.placeTitle}>{cardTitle(place)}</h1>
                      <p className={styles.placeSub}>{cardSub(place)}</p>
                    </div>
                    <IconButton icon="close" label={t('proto.place.close')} onClick={close} />
                  </div>
                  <div className={styles.placeFacts}>
                    {hours && <OpenStatus state={hours.state}>{hours.text}</OpenStatus>}
                    {best?.minutes !== undefined && (
                      <span className={styles.fact}>
                        <Icon name="walk" size={16} />
                        {t('ui.blade.minutes', { count: best.minutes })}
                      </span>
                    )}
                    {place.certainty === 'approximate' && (
                      <CertaintyBadge certainty="approximate" />
                    )}
                  </div>
                  {place.canRoute ? (
                    <Button icon="directions" wide onClick={() => startRoute()}>
                      {t('proto.place.directions')}
                    </Button>
                  ) : place.category === 'gate' ? (
                    <p className={styles.placeNote}>{t('proto.place.gateAccess')}</p>
                  ) : (
                    <p className={styles.placeNote}>
                      {!START ? t('proto.place.noLocation') : t('proto.place.noRoute')}
                    </p>
                  )}
                </div>
              )
            }
          >
            {route ? (
              <div className={styles.body}>
                {routeHasDashes && <p className={styles.note}>{t('proto.route.dashed')}</p>}
                {route.warnings.some((w) => w.kind === 'hours_unverified') && (
                  <p className={styles.note}>{t('proto.route.hoursUnverified')}</p>
                )}
                {route.warnings.some((w) => w.kind === 'may_be_closed') && (
                  <p className={styles.note}>{t('proto.route.mayBeClosed')}</p>
                )}
                {place.waysIn.length > 1 && (
                  <section aria-label={t('proto.route.otherWay')}>
                    <h2 className={styles.h2}>{t('proto.route.otherWay')}</h2>
                    <div className={styles.blades}>
                      {place.waysIn.map((w) => (
                        <FingerpostBlade
                          key={w.id}
                          name={w.name}
                          {...(w.minutes !== undefined && { minutes: w.minutes })}
                          certainty={w.certainty}
                          best={w.id === place.bestWayIn}
                          chosen={w.id === chosenWayIn}
                          onPick={() => startRoute(w.id)}
                        />
                      ))}
                    </div>
                  </section>
                )}
                <p className={styles.later}>{t('proto.route.stepsLater')}</p>
                <Button variant="secondary" wide onClick={endRoute}>
                  {t('proto.route.done')}
                </Button>
              </div>
            ) : (
              <div className={styles.body}>
                {routeFailure && (
                  <p className={styles.note} role="alert">
                    {t(`proto.route.failed.${routeFailure}`, { reason: '' })}
                  </p>
                )}
                {place.waysIn.length > 0 ? (
                  <section aria-label={t('proto.place.waysIn')}>
                    <h2 className={styles.h2}>{t('proto.place.waysIn')}</h2>
                    <p className={styles.hint}>{t('proto.place.pickHint')}</p>
                    <div className={styles.blades}>
                      {place.waysIn.map((w) => (
                        <FingerpostBlade
                          key={w.id}
                          name={w.name}
                          {...(w.minutes !== undefined && { minutes: w.minutes })}
                          certainty={w.certainty}
                          best={w.id === place.bestWayIn}
                          onPick={() => startRoute(w.id)}
                        />
                      ))}
                    </div>
                  </section>
                ) : place.buildingId ? (
                  <p className={styles.note}>{t('proto.place.noWaysIn')}</p>
                ) : null}
                {place.room && place.buildingName ? (
                  <p className={styles.ends}>
                    <span className={styles.routeTick} aria-hidden="true" />
                    {t('proto.place.roomEnds', {
                      building: place.buildingName,
                      room: place.room.label,
                      floor: place.room.floor,
                    })}
                  </p>
                ) : place.buildingId && place.waysIn.length > 0 ? (
                  <p className={styles.ends}>
                    <span className={styles.routeTick} aria-hidden="true" />
                    {t('proto.place.endsEntrance')}
                  </p>
                ) : null}
                <dl className={styles.details}>
                  {place.floors !== undefined && (
                    <div>
                      <dt>
                        <Icon name="cube" size={18} />
                      </dt>
                      <dd>{t('proto.place.floors', { count: place.floors })}</dd>
                    </div>
                  )}
                  <div>
                    <dt>
                      <Icon name="info" size={18} />
                    </dt>
                    <dd>
                      {place.certainty === 'verified' && place.verifiedAt
                        ? t('proto.place.verified', {
                            date: dateFmt.format(new Date(place.verifiedAt)),
                          })
                        : place.source.dataSource === 'manual'
                          ? t('proto.labels.fromMemory')
                          : t('proto.place.unverified')}
                      {place.source.osmId && (
                        <>
                          {' '}
                          {place.source.dataSource === 'manual'
                            ? t('proto.labels.shapeFromOsm', { id: place.source.osmId })
                            : t('proto.osm.source', { id: place.source.osmId })}
                        </>
                      )}
                    </dd>
                  </div>
                </dl>
                <div className={styles.actions}>
                  <Button
                    variant="secondary"
                    icon="share"
                    onClick={() => {
                      const url = window.location.href;
                      if (navigator.share)
                        void navigator.share({ title: place.title, url }).catch(() => {});
                      else
                        void navigator.clipboard?.writeText(url).then(
                          () => setToast(t('proto.toast.copied')),
                          () => {},
                        );
                    }}
                  >
                    {t('proto.place.share')}
                  </Button>
                  <Button
                    variant="secondary"
                    icon="flag"
                    onClick={() => setToast(t('proto.toast.report'))}
                  >
                    {t('proto.place.report')}
                  </Button>
                </div>
              </div>
            )}
          </BottomSheet>
        </BottomSheetHost>
      )}

      {toast && (
        <div className={styles.toast}>
          <Toast message={toast} />
        </div>
      )}
    </main>
  );
}
