/**
 * Admin label mode (/admin/label). Not linked from the public app; marked
 * noindex. Signing in and every write go through our own /api/sb, and the
 * database enforces everything (only admins may write; labels are always
 * approximate, "admin, from memory"; production refuses writes for now).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import type { LngLat } from '../../core/geo/distance';
import type { CampusPack } from '../../core/pack/schema';
import { isUnnamed } from '../../core/pack/names';
import { BottomSheet, BottomSheetHost, type Snap } from '../../ui/BottomSheet/BottomSheet';
import { Button, IconButton } from '../../ui/Button/Button';
import { Chip } from '../../ui/Chip/Chip';
import { Toast } from '../../ui/Toast/Toast';
import type { CampusMap } from '../map/campus-map';
import { LPU_PACK_URL } from '../prototype/campus-data';
import { MapView } from '../prototype/MapView';
import { campusPackSchema } from '../../core/pack/schema';
import {
  applyLabels,
  LABEL_CATEGORIES,
  labelProgress,
  type BuildingLabel,
  type CampusLabels,
  type EntranceLabel,
  type LabelCategory,
} from './apply-labels';
import { createLabelsApi, type LabelInput, type Session } from './labels-api';
import { snapToEdge } from './snap';
import styles from './LabelMode.module.css';

/** The OSM pack has no lawns; one constant so the map is not rebuilt on each render. */
const NO_LAWNS: never[] = [];

type UndoStep =
  | { kind: 'save'; osmId: string; before: BuildingLabel | null }
  | { kind: 'remove'; before: BuildingLabel; entrances: EntranceLabel[] }
  | { kind: 'addEntrance'; id: string }
  | { kind: 'removeEntrance'; entrance: EntranceLabel };

const toInput = (l: BuildingLabel): LabelInput => ({
  osmId: l.osmId,
  blockNo: l.blockNo,
  name: l.name,
  category: l.category,
  aliases: l.aliases,
});

export default function LabelModePage() {
  const { t } = useTranslation();
  const api = useMemo(() => createLabelsApi(), []);
  const [session, setSession] = useState<Session | null>(() => api.session());

  useEffect(() => {
    document.title = `${t('labels.title')} | ${t('app.name')}`;
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.append(meta);
    return () => meta.remove();
  }, [t]);

  if (!session) return <SignIn api={api} onSignedIn={setSession} />;
  if (!session.isAdmin)
    return (
      <main className={styles.centre}>
        <p role="alert">{t('labels.notAdmin')}</p>
        <Button
          variant="secondary"
          onClick={() => {
            void api.signOut();
            setSession(null);
          }}
        >
          {t('labels.signOut')}
        </Button>
      </main>
    );
  return (
    <Labeller
      api={api}
      onSignOut={() => {
        void api.signOut();
        setSession(null);
      }}
    />
  );
}

function SignIn({
  api,
  onSignedIn,
}: {
  api: ReturnType<typeof createLabelsApi>;
  onSignedIn: (s: Session) => void;
}) {
  const { t } = useTranslation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <main className={styles.centre}>
      <form
        className={styles.signIn}
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          api
            .signIn(email.trim(), password)
            .then(onSignedIn)
            .catch((err: Error) => setError(err.message))
            .finally(() => setBusy(false));
        }}
      >
        <h1 className={styles.h1}>{t('labels.signIn.heading')}</h1>
        <p className={styles.muted}>{t('labels.signIn.help')}</p>
        <label className={styles.field}>
          <span>{t('labels.signIn.email')}</span>
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className={styles.field}>
          <span>{t('labels.signIn.password')}</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <Button type="submit" wide loading={busy}>
          {busy ? t('labels.signIn.busy') : t('labels.signIn.submit')}
        </Button>
      </form>
    </main>
  );
}

function Labeller({
  api,
  onSignOut,
}: {
  api: ReturnType<typeof createLabelsApi>;
  onSignOut: () => void;
}) {
  const { t } = useTranslation();
  const [osmPack, setOsmPack] = useState<CampusPack | null>(null);
  const [labels, setLabels] = useState<CampusLabels>({ buildings: [], entrances: [] });
  const [selected, setSelected] = useState<string | null>(null); // building id in the pack
  const [snap, setSnap] = useState<Snap>('half');
  const [marking, setMarking] = useState(false);
  const [undo, setUndo] = useState<UndoStep[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [map, setMap] = useState<CampusMap | null>(null);
  const [sheetHeights, setSheetHeights] = useState<Record<Snap, number> | null>(null);
  const barRef = useRef<HTMLElement>(null);

  const reload = useCallback(() => api.fetchLabels().then(setLabels), [api]);
  useEffect(() => {
    let live = true;
    fetch(LPU_PACK_URL)
      .then((r) => r.json())
      .then((j: unknown) => live && setOsmPack(campusPackSchema.parse(j)))
      .catch(() => live && setToast(t('proto.osm.failed')));
    void reload();
    return () => {
      live = false;
    };
  }, [reload, t]);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(id);
  }, [toast]);

  const pack = useMemo(() => (osmPack ? applyLabels(osmPack, labels) : null), [osmPack, labels]);
  const building = pack?.buildings.find((b) => b.id === selected);
  const osmId = building?.osmId;
  const label = labels.buildings.find((l) => l.osmId === osmId) ?? null;
  const entrances = labels.entrances.filter((e) => e.buildingOsmId === osmId);
  const progress = osmPack ? labelProgress(osmPack, labels) : { labelled: 0, total: 0 };

  // Camera: the chosen building, fitted between the header and the sheet, so its
  // edges can be tapped (as on /prototype). Not refitted at full height.
  useEffect(() => {
    if (!map || !selected || snap === 'full') return;
    const H = window.innerHeight;
    const fallback = { peek: 220, half: Math.round(H * 0.56), full: H - 64 };
    map.flyToBuilding(selected, {
      top: barRef.current?.getBoundingClientRect().bottom ?? 120,
      bottom: (sheetHeights ?? fallback)[snap] + 8,
    });
  }, [map, selected, snap, sheetHeights]);

  const run = async (step: () => Promise<UndoStep | null>, done: string) => {
    setBusy(true);
    try {
      const u = await step();
      if (u) setUndo((s) => [...s.slice(-19), u]);
      await reload();
      setToast(done);
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const undoLast = () => {
    const last = undo.at(-1);
    if (!last) return;
    setUndo((s) => s.slice(0, -1));
    void run(async () => {
      if (last.kind === 'save')
        await (last.before ? api.saveLabel(toInput(last.before)) : api.deleteLabel(last.osmId));
      if (last.kind === 'remove') {
        await api.saveLabel(toInput(last.before));
        for (const e of last.entrances) await api.addEntrance(e.buildingOsmId, e.point);
      }
      if (last.kind === 'addEntrance') await api.deleteEntrance(last.id);
      if (last.kind === 'removeEntrance')
        await api.addEntrance(last.entrance.buildingOsmId, last.entrance.point);
      return null;
    }, t('labels.undone'));
  };

  const onMapTap = (p: LngLat) => {
    if (!marking || !building || !osmId) return;
    if (!label) {
      setToast(t('labels.entrances.saveFirst'));
      return;
    }
    const snapped = snapToEdge(p, (building.footprint[0] ?? []) as LngLat[]);
    if (!snapped) {
      setToast(t('labels.entrances.tooFar'));
      return;
    }
    void run(async () => {
      const id = await api.addEntrance(osmId, snapped.point);
      return { kind: 'addEntrance', id };
    }, t('labels.entrances.added'));
  };

  return (
    <main className={styles.root}>
      {pack && (
        <MapView
          pack={pack}
          lawns={NO_LAWNS}
          start={null}
          onReady={(m) => {
            setMap(m);
            // For the end-to-end tests: the live camera (as on /prototype).
            (window as unknown as { __campusMap?: unknown }).__campusMap = m;
          }}
          selectedId={selected}
          onBuildingTap={(id) => {
            if (marking) return; // taps place entrances while marking
            setSelected(id);
            setSnap('half');
          }}
          onMapTap={onMapTap}
        />
      )}
      <header className={styles.bar} ref={barRef}>
        <div className={styles.barRow}>
          <h1 className={styles.title}>{t('labels.title')}</h1>
          <Button
            variant="secondary"
            icon="close"
            disabled={!undo.length || busy}
            onClick={undoLast}
          >
            {t('labels.undo')}
          </Button>
          <Button variant="quiet" onClick={onSignOut}>
            {t('labels.signOut')}
          </Button>
        </div>
        <p className={styles.progress} aria-live="polite">
          <span
            className={styles.meter}
            style={
              { '--done': progress.total ? progress.labelled / progress.total : 0 } as CSSProperties
            }
            aria-hidden="true"
          />
          {t('labels.progress', progress)}
        </p>
        <p className={styles.muted}>{t('labels.notPublic')}</p>
        {!building && pack && <p className={styles.hint}>{t('labels.tapHint')}</p>}
        {!pack && <p role="status">{t('labels.loading')}</p>}
      </header>

      {building && osmId && (
        <BottomSheetHost>
          <BottomSheet
            label={t('labels.form.heading')}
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
              <div className={styles.sheetHead}>
                <div>
                  <h2 className={styles.h2}>
                    {label?.blockNo
                      ? t('ui.plate.label', { number: label.blockNo })
                      : !isUnnamed(building.name)
                        ? building.name
                        : t('proto.place.unnamed')}
                  </h2>
                  <p className={styles.muted}>{t('labels.form.osm', { id: osmId })}</p>
                </div>
                <IconButton
                  icon="close"
                  label={t('labels.form.close')}
                  onClick={() => {
                    setSelected(null);
                    setMarking(false);
                  }}
                />
              </div>
            }
          >
            <LabelForm
              key={`${osmId}:${label?.updatedAt ?? 'new'}`}
              osmId={osmId}
              label={label}
              busy={busy}
              onSave={(input) =>
                run(async () => {
                  await api.saveLabel(input);
                  return { kind: 'save', osmId, before: label };
                }, t('labels.form.saved'))
              }
              onRemove={() =>
                label &&
                run(async () => {
                  await api.deleteLabel(osmId);
                  setMarking(false);
                  return { kind: 'remove', before: label, entrances };
                }, t('labels.form.removed'))
              }
            />
            <section
              className={styles.entrances}
              aria-label={t('labels.entrances.heading', { count: entrances.length })}
            >
              <h3 className={styles.h3}>
                {t('labels.entrances.heading', { count: entrances.length })}
              </h3>
              <Button
                variant="secondary"
                icon="door"
                aria-pressed={marking}
                disabled={!label || busy}
                onClick={() => setMarking(!marking)}
              >
                {t('labels.entrances.mark')}
              </Button>
              <p className={styles.muted}>
                {!label
                  ? t('labels.entrances.saveFirst')
                  : marking
                    ? t('labels.entrances.marking')
                    : entrances.length === 0
                      ? t('labels.entrances.none')
                      : ''}
              </p>
              <ul className={styles.entranceList}>
                {entrances.map((e, i) => (
                  <li key={e.id}>
                    <span>{t('labels.entrances.item', { n: i + 1 })}</span>
                    <IconButton
                      icon="close"
                      label={t('labels.entrances.remove', { n: i + 1 })}
                      disabled={busy}
                      onClick={() =>
                        run(async () => {
                          await api.deleteEntrance(e.id);
                          return { kind: 'removeEntrance', entrance: e };
                        }, t('labels.undone'))
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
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

function LabelForm({
  osmId,
  label,
  busy,
  onSave,
  onRemove,
}: {
  osmId: string;
  label: BuildingLabel | null;
  busy: boolean;
  onSave: (input: LabelInput) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const [blockNo, setBlockNo] = useState(label?.blockNo ?? '');
  const [name, setName] = useState(label?.name ?? '');
  const [category, setCategory] = useState<LabelCategory>(label?.category ?? 'academic');
  const [aliases, setAliases] = useState((label?.aliases ?? []).join(', '));
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        const b = blockNo.trim();
        const n = name.trim();
        if (!b && !n) {
          setProblem(t('labels.form.needOne'));
          return;
        }
        setProblem(null);
        onSave({
          osmId,
          blockNo: b || null,
          name: n || null,
          category,
          aliases: aliases
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean)
            .slice(0, 10),
        });
      }}
    >
      <label className={styles.field}>
        <span>{t('labels.form.blockNo')}</span>
        <input
          value={blockNo}
          maxLength={16}
          autoCapitalize="characters"
          inputMode="text"
          placeholder={t('labels.form.blockHint')}
          onChange={(e) => setBlockNo(e.target.value)}
        />
      </label>
      <label className={styles.field}>
        <span>{t('labels.form.name')}</span>
        <input
          value={name}
          maxLength={120}
          placeholder={t('labels.form.nameHint')}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <fieldset className={styles.fieldset}>
        <legend>{t('labels.form.category')}</legend>
        <div className={styles.chips}>
          {LABEL_CATEGORIES.map((c) => (
            <Chip key={c} selected={category === c} onChange={() => setCategory(c)}>
              {t(`labels.category.${c}`)}
            </Chip>
          ))}
        </div>
      </fieldset>
      <label className={styles.field}>
        <span>{t('labels.form.aliases')}</span>
        <input
          value={aliases}
          placeholder={t('labels.form.aliasesHint')}
          onChange={(e) => setAliases(e.target.value)}
        />
      </label>
      {problem && (
        <p role="alert" className={styles.error}>
          {problem}
        </p>
      )}
      <div className={styles.actions}>
        <Button type="submit" loading={busy}>
          {busy ? t('labels.form.saving') : t('labels.form.save')}
        </Button>
        {label && (
          <Button variant="secondary" disabled={busy} onClick={onRemove}>
            {t('labels.form.remove')}
          </Button>
        )}
      </div>
    </form>
  );
}
