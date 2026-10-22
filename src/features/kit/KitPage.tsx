/**
 * Design kit review page (/kit). Internal: for reviewing the component kit on
 * a phone in each theme before screens are built. Copy here is sample text,
 * not campus data. Not linked from the app; marked noindex.
 */
import { useEffect, useId, useState, type ReactNode } from 'react';
import { CertaintyBadge, OpenStatus } from '../../ui/Badge/Badge';
import { BlockPlate } from '../../ui/BlockPlate/BlockPlate';
import { BottomSheet, BottomSheetHost, type Snap } from '../../ui/BottomSheet/BottomSheet';
import { Button, IconButton } from '../../ui/Button/Button';
import { Chip } from '../../ui/Chip/Chip';
import { FingerpostBlade } from '../../ui/FingerpostBlade/FingerpostBlade';
import { contrastRatio, wcagLevel } from '../../ui/contrast';
import { LineSample } from '../../ui/LineSample/LineSample';
import { ResultRow } from '../../ui/ResultRow/ResultRow';
import { SearchField } from '../../ui/SearchField/SearchField';
import { SegmentedControl } from '../../ui/SegmentedControl/SegmentedControl';
import { Skeleton } from '../../ui/Skeleton/Skeleton';
import { Toast } from '../../ui/Toast/Toast';
import { TrustNotice } from '../../ui/TrustNotice/TrustNotice';
import styles from './KitPage.module.css';

type ThemeChoice = 'auto' | 'light' | 'dark' | 'sunlight';
const THEME_CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'sunlight', label: 'Sunlight' },
];

function initialTheme(): ThemeChoice {
  const q = new URLSearchParams(window.location.search).get('theme');
  const choice = THEME_CHOICES.some((c) => c.value === q) ? (q as ThemeChoice) : 'auto';
  applyTheme(choice);
  return choice;
}

/** Sets <html data-theme> and the ?theme= link, synchronously so measurements see it. */
function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  if (choice === 'auto') delete root.dataset.theme;
  else root.dataset.theme = choice;
  const url = new URL(window.location.href);
  if (choice === 'auto') url.searchParams.delete('theme');
  else url.searchParams.set('theme', choice);
  window.history.replaceState(null, '', url);
}

/** [label, foreground token, background token, minimum ratio] */
const PAIRS: [string, string, string, number][] = [
  ['Text', '--color-text', '--color-surface', 4.5],
  ['Secondary text', '--color-text-muted', '--color-surface', 4.5],
  ['Text on tinted rows', '--color-text-muted', '--color-surface-muted', 4.5],
  ['Main button', '--color-on-action', '--color-action', 4.5],
  ['Block plate', '--color-on-plate', '--color-plate', 4.5],
  ['Verified', '--color-verified', '--color-surface', 4.5],
  ['Closed / error', '--color-danger', '--color-surface', 4.5],
  ['Map label on ground', '--color-text', '--color-map-ground', 4.5],
  ['Input border', '--color-control-border', '--color-surface', 3],
  ['Dashed line', '--color-line-uncertain', '--color-surface', 3],
  ['Focus ring', '--color-focus', '--color-bg', 3],
  ['You-are-here dot', '--color-position', '--color-map-ground', 3],
];

function ContrastTable({ theme }: { theme: ThemeChoice }) {
  // The theme attribute is applied before this renders (applyTheme), so these are the live values.
  const style = getComputedStyle(document.documentElement);
  const rows = PAIRS.map(([label, fgVar, bgVar, min]) => {
    const fg = style.getPropertyValue(fgVar).trim();
    const bg = style.getPropertyValue(bgVar).trim();
    return { label, fg, bg, ratio: contrastRatio(fg, bg), min };
  });
  return (
    <table className={styles.contrast} data-theme-shown={theme}>
      <caption>Measured on this screen, in the theme shown now. WCAG minimum in brackets.</caption>
      <thead>
        <tr>
          <th scope="col">Pair</th>
          <th scope="col">Ratio</th>
          <th scope="col">Level</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} data-pass={r.ratio >= r.min}>
            <th scope="row">
              <span
                className={styles.swatch}
                style={{ background: r.bg, color: r.fg }}
                data-kind={r.min === 3 ? 'ui' : 'text'}
                aria-hidden="true"
              >
                {r.min === 3 ? <span className={styles.swatchBar} /> : 'Aa'}
              </span>
              {r.label}
            </th>
            <td>
              {r.ratio.toFixed(1)}:1 <span className={styles.min}>({r.min})</span>
            </td>
            <td>
              {r.min === 3
                ? r.ratio >= 4.5
                  ? 'AA'
                  : r.ratio >= 3
                    ? 'AA (UI)'
                    : 'fail'
                : wcagLevel(r.ratio)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id}>
      <h2 id={id} className={styles.h2}>
        {title}
      </h2>
      {note && <p className={styles.note}>{note}</p>}
      {children}
    </section>
  );
}

/** A schematic of campus ground with a few blocks and a route, drawn with the map tokens. */
function MapSketch() {
  return (
    <svg
      className={styles.sketch}
      viewBox="0 0 360 520"
      aria-hidden="true"
      preserveAspectRatio="xMidYMin slice"
    >
      <rect width="360" height="520" className={styles.ground} />
      {/* Walkways (the dashed one is not checked yet) */}
      <path className={styles.walk} d="M0 196 H360" />
      <path className={styles.walk} d="M128 196 V30" />
      <path className={styles.walk} d="M128 156 H290 V300" strokeDasharray="4 4" />
      {/* Blocks; the one on top right is the destination */}
      <rect x="22" y="60" width="80" height="110" className={styles.building} />
      <rect x="160" y="64" width="104" height="72" className={styles.building} />
      <rect x="160" y="250" width="120" height="80" className={styles.building} />
      <rect x="20" y="256" width="96" height="70" className={styles.building} />
      {/* Route: solid on verified paths, dashed on the last, unchecked stretch */}
      <path className={styles.routeCasing} d="M62 196 H128 V156 H212 V136" />
      <path className={styles.route} d="M62 196 H128 V156 H176" />
      <path className={styles.route} d="M176 156 H212 V136" strokeDasharray="9 6" />
      {/* Entrance and you-are-here */}
      <rect x="203" y="131" width="18" height="6" className={styles.entrance} />
      <circle cx="62" cy="196" r="26" className={styles.accuracy} />
      <circle cx="62" cy="196" r="7" className={styles.dot} />
    </svg>
  );
}

export default function KitPage() {
  const [theme, setThemeState] = useState<ThemeChoice>(initialTheme);
  const setTheme = (choice: ThemeChoice) => {
    applyTheme(choice);
    setThemeState(choice);
  };
  const [query, setQuery] = useState('34-201');
  const [chips, setChips] = useState<Record<string, boolean>>({ Food: true });
  const [three, setThree] = useState(true);
  const [snap, setSnap] = useState<Snap>('half');

  useEffect(() => {
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.append(meta);
    document.title = 'Design kit | LPU Campus Navigator';
    return () => meta.remove();
  }, []);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.signRow}>
          <BlockPlate number="34" certainty="verified" size="lg" decorative />
          <div>
            <h1 className={styles.h1}>Design kit</h1>
            <p className={styles.lede}>
              Every building block of the app, for review on a phone. Sample text, not campus data.
            </p>
          </div>
        </div>
        <SegmentedControl label="Theme" options={THEME_CHOICES} value={theme} onChange={setTheme} />
      </header>

      <Section
        title="Block plates"
        note="The app's signature, taken from the painted signs on campus blocks. Solid keyline: location verified. Dashed: approximate."
      >
        <div className={styles.row}>
          <BlockPlate number="34" certainty="verified" size="lg" />
          <BlockPlate number="34" certainty="approximate" size="lg" />
          <BlockPlate number="7" certainty="verified" />
          <BlockPlate number="BH1" certainty="approximate" />
          <BlockPlate number="56" certainty="verified" size="sm" />
        </div>
      </Section>

      <Section
        title="Contrast"
        note="Sunlight theme: no grey text, heavier type, thicker lines. Text there is held to 7:1."
      >
        <ContrastTable theme={theme} />
      </Section>

      <Section
        title="Type"
        note="Anek Latin. Narrow widths for plates and labels, normal width for reading."
      >
        <div className={styles.typeScale}>
          <p className={styles.tPlate}>34-201</p>
          <p className={styles.tXl}>Block 34 main entrance</p>
          <p className={styles.tLg}>Room 201 is on floor 2</p>
          <p className={styles.tMd}>
            Walk past the fountain and keep the hostel blocks on your left. The entrance faces the
            main road.
          </p>
          <p className={styles.tSm}>6 min walk, about 450 m</p>
        </div>
      </Section>

      <Section title="Search">
        <SearchField
          label="Search blocks, rooms and places"
          placeholder="Block, room or place"
          value={query}
          onChange={setQuery}
        />
        <div className={styles.chips} role="group" aria-label="Filter by type">
          {['Food', 'Hostels', 'Academic', 'Offices', 'Sports'].map((c) => (
            <Chip key={c} selected={!!chips[c]} onChange={(on) => setChips({ ...chips, [c]: on })}>
              {c}
            </Chip>
          ))}
        </div>
        <div className={styles.results}>
          <ResultRow
            block="34"
            title="Room 34-201"
            detail="Block 34, floor 2"
            endsAt="Directions go to the Block 34 main entrance"
            certainty="approximate"
            onSelect={() => {}}
          />
          <ResultRow
            block="7"
            title="Block 7"
            detail="Academic"
            endsAt="Directions go to the east entrance"
            certainty="verified"
            onSelect={() => {}}
          />
          <ResultRow
            icon="door"
            title="Central library"
            detail="Library"
            endsAt="Directions go to the front door"
            certainty="verified"
            onSelect={() => {}}
          />
        </div>
      </Section>

      <Section title="Buttons">
        <div className={styles.stack}>
          <Button icon="directions" wide>
            Directions
          </Button>
          <div className={styles.row}>
            <Button variant="secondary" icon="locate">
              Choose start
            </Button>
            <Button variant="quiet">Report a problem</Button>
          </div>
          <Button disabled wide>
            Directions (unavailable)
          </Button>
        </div>
      </Section>

      <Section
        title="States"
        note="Every control: pressed (press and hold), keyboard focus (Tab), disabled, and loading (skeleton, ignores taps)."
      >
        <div className={styles.stack}>
          <div className={styles.row}>
            <Button icon="directions">Directions</Button>
            <Button icon="directions" disabled>
              Directions
            </Button>
            <Button icon="directions" loading>
              Directions
            </Button>
          </div>
          <div className={styles.row}>
            <IconButton icon="cube" label="3D buildings (on)" pressed />
            <IconButton icon="cube" label="3D buildings (off)" pressed={false} />
            <IconButton icon="locate" label="Show where I am (unavailable)" disabled />
          </div>
          <FingerpostBlade
            name="Main entrance"
            detail="South side"
            minutes={3}
            certainty="verified"
            best
            onPick={() => {}}
          />
          <FingerpostBlade
            name="East entrance"
            minutes={5}
            certainty="approximate"
            onPick={() => {}}
          />
          <FingerpostBlade name="Main entrance" certainty="verified" loading onPick={() => {}} />
        </div>
      </Section>

      <Section title="Status">
        <div className={styles.stack}>
          <div className={styles.row}>
            <CertaintyBadge certainty="verified" />
            <CertaintyBadge certainty="approximate" />
          </div>
          <OpenStatus state="open">Open until 20:00</OpenStatus>
          <OpenStatus state="closes-soon">Closes at 17:00, in 25 min</OpenStatus>
          <OpenStatus state="closed">Closed, opens 09:00 tomorrow</OpenStatus>
          <OpenStatus state="unknown">Hours not checked yet</OpenStatus>
        </div>
      </Section>

      <Section
        title="Map lines"
        note="Sarson yellow is kept for the route alone, so it is never confused with anything else."
      >
        <dl className={styles.legend}>
          <div>
            <dt>
              <LineSample kind="route" label="Route" />
            </dt>
            <dd>Route on verified paths</dd>
          </div>
          <div>
            <dt>
              <LineSample kind="route-approx" label="Route, approximate stretch" />
            </dt>
            <dd>Route on a path not checked yet</dd>
          </div>
          <div>
            <dt>
              <LineSample kind="path" label="Walkway" />
            </dt>
            <dd>Walkway</dd>
          </div>
          <div>
            <dt>
              <LineSample kind="path-approx" label="Walkway, approximate" />
            </dt>
            <dd>Walkway, approximate</dd>
          </div>
        </dl>
      </Section>

      <Section title="Messages">
        <div className={styles.stack}>
          <Toast
            message="No internet. Showing the saved campus map."
            actionLabel="Retry"
            onAction={() => {}}
          />
          <div className={styles.card}>
            <Skeleton lines={3} />
          </div>
        </div>
      </Section>

      <Section
        title="On the map"
        note="Drag or tap the sheet's top edge. Map controls float top right."
      >
        <div className={styles.phone}>
          <BottomSheetHost>
            <MapSketch />
            <div className={styles.controls}>
              <IconButton
                icon="cube"
                label="3D buildings"
                pressed={three}
                onClick={() => setThree(!three)}
              />
              <IconButton icon="locate" label="Show my location" />
            </div>
            <BottomSheet label="Place details" snap={snap} onSnapChange={setSnap}>
              <div className={styles.placeHead}>
                <BlockPlate number="34" certainty="approximate" size="lg" decorative />
                <div>
                  <h3 className={styles.placeTitle}>Block 34</h3>
                  <OpenStatus state="open">Open until 20:00</OpenStatus>
                </div>
              </div>
              <p className={styles.placeEnds}>
                Directions go to the main entrance. Room numbers start with the floor: 34-201 is on
                floor 2.
              </p>
              <Button icon="directions" wide>
                Directions
              </Button>
            </BottomSheet>
          </BottomSheetHost>
        </div>
      </Section>

      <Section title="Trust notice">
        <TrustNotice />
      </Section>
    </main>
  );
}
