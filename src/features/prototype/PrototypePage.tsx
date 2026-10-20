/**
 * Clickable prototype (/prototype): the M5a flow on a real MapLibre map with
 * made-up sample data. Search → result → camera flies there → place card in a
 * bottom sheet (peek / half / full) → pick a way in → route preview.
 * Everything runs on the real core code (search, hours, routing).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { HoursStatus } from '../../core/hours/hours';
import { buildRoutingGraph } from '../../core/routing/graph';
import type { RouteResult } from '../../core/routing/route';
import { createSearchIndex, type SearchResult } from '../../core/search/search';
import { CertaintyBadge, OpenStatus, type OpenState } from '../../ui/Badge/Badge';
import { BlockPlate } from '../../ui/BlockPlate/BlockPlate';
import { BottomSheet, BottomSheetHost, type Snap } from '../../ui/BottomSheet/BottomSheet';
import { Button, IconButton } from '../../ui/Button/Button';
import type { Certainty } from '../../ui/certainty';
import { Chip } from '../../ui/Chip/Chip';
import { FingerpostBlade } from '../../ui/FingerpostBlade/FingerpostBlade';
import { Icon } from '../../ui/Icon/Icon';
import { ResultRow } from '../../ui/ResultRow/ResultRow';
import { SearchField } from '../../ui/SearchField/SearchField';
import { SegmentedControl } from '../../ui/SegmentedControl/SegmentedControl';
import { Toast } from '../../ui/Toast/Toast';
import { TrustNotice } from '../../ui/TrustNotice/TrustNotice';
import type { CampusMap } from '../map/campus-map';
import { MapView } from './MapView';
import { placeModel, routeTo, type PlaceModel, type Target } from './place-model';
import styles from './Prototype.module.css';
import { SAMPLE_LAWNS, SAMPLE_START, sampleCampus, sampleToLngLat } from './sample-campus';

// Built once: the map must not be recreated on every render.
const PACK = sampleCampus();
const LAWNS = SAMPLE_LAWNS.map((ring) => ring.map(sampleToLngLat));
const GRAPH = buildRoutingGraph(PACK);
const INDEX = createSearchIndex(PACK);
const SUGGESTED = ['34', '34-201', 'library', 'food'];
const RECENT_KEY = 'proto.recent';

type ThemeChoice = 'auto' | 'light' | 'dark' | 'sunlight';
interface ChipResult {
  key: string;
  block?: string;
  title: string;
  detail: string;
  target: Target;
  certainty: Certainty;
}
const CHIP_CATEGORIES: Record<string, string[]> = {
  blocks: ['academic'],
  food: ['food'],
  hostels: ['hostel'],
  offices: ['office', 'admissions'],
};
const certaintyOf = (r: { verificationStatus: string }): Certainty =>
  r.verificationStatus === 'field_verified' ? 'verified' : 'approximate';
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

export default function PrototypePage() {
  const { t } = useTranslation();
  const hoursText = useHoursText();
  const [theme, setThemeState] = useState<ThemeChoice>(initialTheme);
  const [map, setMap] = useState<CampusMap | null | undefined>(undefined);
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [chip, setChip] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [roomNote, setRoomNote] = useState<{ room: string; floor: number } | null>(null);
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
    () => (target ? placeModel(PACK, GRAPH, target, SAMPLE_START, now) : undefined),
    [target, now],
  );

  const sheetPx = (s: Snap) => {
    const H = rootRef.current?.clientHeight ?? window.innerHeight;
    return s === 'peek' ? 220 : s === 'half' ? Math.round(H * 0.56) : H - 64;
  };

  const open = useCallback(
    (
      next: Target,
      opts: { room?: { room: string; floor: number } | null; label?: string | undefined } = {},
    ) => {
      setSearching(false);
      setChip(null);
      setTarget(next);
      setRoute(null);
      setRouteFailure(null);
      setChosenWayIn(null);
      setRoomNote(opts.room ?? null);
      setSnap('half');
      if (opts.label) {
        const list = [opts.label, ...readRecent().filter((r) => r !== opts.label)];
        saveRecent(list);
        setRecent(list.slice(0, 4));
      }
      const model = placeModel(PACK, GRAPH, next, SAMPLE_START, now);
      if (!map || !model) return;
      const bottom = Math.round((rootRef.current?.clientHeight ?? window.innerHeight) * 0.56);
      map.showRoute(null);
      if (model.buildingId) {
        map.select(
          model.buildingId,
          model.waysIn.map((w) => ({ id: w.id, chosen: false })),
        );
        map.flyToBuilding(model.buildingId, bottom);
      } else {
        map.select(null);
        map.flyToPoint(model.point, bottom);
      }
    },
    [map, now],
  );

  const close = () => {
    setTarget(null);
    setRoute(null);
    setChosenWayIn(null);
    map?.select(null);
    map?.showRoute(null);
  };

  const startRoute = (entranceId?: string) => {
    if (!place) return;
    const r = routeTo(GRAPH, place.target, SAMPLE_START, now, entranceId);
    if (!r.ok) {
      setRouteFailure(r.reason);
      setRoute(null);
      return;
    }
    setRouteFailure(null);
    setRoute(r);
    setChosenWayIn(r.entranceId ?? null);
    setSnap('peek');
    if (map) {
      if (place.buildingId)
        map.select(
          place.buildingId,
          place.waysIn.map((w) => ({ id: w.id, chosen: w.id === r.entranceId })),
        );
      map.showRoute(r, sheetPx('peek'));
    }
  };

  const endRoute = () => {
    setRoute(null);
    setChosenWayIn(null);
    setSnap('half');
    if (map && place?.buildingId) {
      map.showRoute(null);
      map.select(
        place.buildingId,
        place.waysIn.map((w) => ({ id: w.id, chosen: false })),
      );
      map.flyToBuilding(place.buildingId, sheetPx('half'));
    }
  };

  // ---------- search ----------
  const response = useMemo(
    () => (query.trim() ? INDEX.search(query, { limit: 8 }) : undefined),
    [query],
  );
  const chipResults = useMemo((): ChipResult[] => {
    if (!chip) return [];
    if (chip === 'gates')
      return PACK.entrances
        .filter((e) => e.kind === 'gate')
        .map((g) => ({
          key: g.id,
          title: g.name ?? g.id,
          detail: t('proto.place.gateAccess'),
          target: { type: 'gate', id: g.id },
          certainty: certaintyOf(g),
        }));
    const wanted = CHIP_CATEGORIES[chip] ?? [];
    return [
      ...PACK.buildings
        .filter((b) => wanted.includes(b.category))
        .map((b) => ({
          key: b.id,
          ...(b.blockNo !== undefined && { block: b.blockNo }),
          title: b.name,
          detail: t(`proto.category.${b.category}`),
          target: { type: 'building', id: b.id } as Target,
          certainty: certaintyOf(b),
        })),
      ...PACK.places
        .filter((p) => wanted.includes(p.category))
        .map((p) => ({
          key: p.id,
          title: p.name,
          detail: t(`proto.category.${p.category}`),
          target: { type: 'place', id: p.id } as Target,
          certainty: certaintyOf(p),
        })),
    ];
  }, [chip, t]);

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
    const room =
      r.endsAt.kind === 'entrance' && r.endsAt.room?.label && r.endsAt.room.floor !== undefined
        ? { room: r.endsAt.room.label, floor: r.endsAt.room.floor }
        : null;
    open(
      r.target.type === 'landmark'
        ? { type: 'place', id: r.target.id }
        : { type: r.target.type, id: r.target.id },
      {
        room,
        label: room ? room.room : (r.blockNo ?? r.name),
      },
    );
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
        start={SAMPLE_START}
        onReady={setMap}
        onBuildingTap={(id) => {
          const b = PACK.buildings.find((x) => x.id === id);
          open({ type: 'building', id }, { label: b?.blockNo ?? b?.name });
        }}
      />

      {/* ---------- top: search, chips, sample tag, map controls ---------- */}
      <div className={styles.top}>
        <button type="button" className={styles.searchButton} onClick={() => setSearching(true)}>
          <Icon name="search" />
          <span>{t('proto.search.placeholder')}</span>
        </button>
        <div className={styles.chips} role="group" aria-label={t('proto.chips.label')}>
          {(['blocks', 'food', 'hostels', 'gates', 'offices'] as const).map((c) => (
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
          {t('proto.sample')}
        </button>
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
        <div className={styles.info} role="dialog" aria-label={t('proto.sample')}>
          <p>{t('proto.sampleNote')}</p>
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
                    {SUGGESTED.map((s) => (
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
              <ul className={styles.results} aria-label={t(`proto.chips.${chip}`)}>
                {chipResults.map((r) => (
                  <li key={r.key}>
                    <ResultRow
                      {...(r.block !== undefined && { block: r.block })}
                      icon={chip === 'gates' ? 'directions' : 'door'}
                      title={r.title}
                      detail={r.detail}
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
                  <p>{t('proto.search.none', { query })}</p>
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
            label={route ? t('proto.route.label') : place.title}
            snap={snap}
            onSnapChange={setSnap}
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
                      <h1 className={styles.placeTitle}>{place.title}</h1>
                      <p className={styles.placeSub}>
                        {place.target.type === 'place' && place.buildingName
                          ? place.floor
                            ? t('proto.place.inBuilding', {
                                building: place.buildingName,
                                floor: place.floor,
                              })
                            : t('proto.place.inBuildingGround', { building: place.buildingName })
                          : t(`proto.category.${place.category}`, { defaultValue: place.category })}
                      </p>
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
                  ) : null}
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
                {roomNote ? (
                  <p className={styles.ends}>
                    <span className={styles.routeTick} aria-hidden="true" />
                    {t('proto.place.room', { room: roomNote.room, floor: roomNote.floor })}
                  </p>
                ) : place.buildingId ? (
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
                        : t('proto.place.unverified')}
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
