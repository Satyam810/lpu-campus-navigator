/**
 * The colour tokens, measured: every text and UI pair in every theme meets
 * WCAG contrast (spec §16; sunlight theme for outdoor use is held to AAA for
 * text). Also keeps the theme copies in tokens.css identical.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast';
import { parseTokenBlocks, resolveThemes, THEMES, type ThemeName } from './theme-tokens';

const css = readFileSync('src/ui/tokens.css', 'utf8');
const themes = resolveThemes(css);

/** [foreground, background, minimum ratio (normal text 4.5, UI parts and large text 3)] */
const TEXT_PAIRS: [string, string][] = [
  ['--color-text', '--color-bg'],
  ['--color-text', '--color-surface'],
  ['--color-text', '--color-surface-muted'],
  ['--color-text-muted', '--color-surface'],
  ['--color-text-muted', '--color-surface-muted'],
  ['--color-on-action', '--color-action'],
  ['--color-on-plate', '--color-plate'],
  ['--color-verified', '--color-surface'],
  ['--color-danger', '--color-surface'],
  ['--color-text', '--color-map-ground'],
];
const UI_PAIRS: [string, string][] = [
  ['--color-line-uncertain', '--color-surface'],
  ['--color-control-border', '--color-surface'],
  ['--color-focus', '--color-bg'],
  ['--color-focus', '--color-map-ground'],
  ['--color-route', '--color-route-casing'],
  ['--color-position', '--color-map-ground'],
  ['--color-plate', '--color-surface'],
];

describe('colour tokens', () => {
  it('defines light, dark and sunlight themes', () => {
    expect(Object.keys(themes).sort()).toEqual([...THEMES].sort());
  });

  it('the automatic (media query) copies match the chosen-theme copies exactly', () => {
    const blocks = parseTokenBlocks(css);
    expect(blocks.mediaDark).toEqual(blocks.attrDark);
    expect(blocks.mediaSunlight).toEqual(blocks.attrSunlight);
    expect(Object.keys(blocks.attrDark).length).toBeGreaterThan(10);
  });

  it.each(THEMES.flatMap((t) => TEXT_PAIRS.map(([fg, bg]) => [t, fg, bg] as const)))(
    '%s: text %s on %s is readable',
    (theme: ThemeName, fg, bg) => {
      const min = theme === 'sunlight' ? 7 : 4.5;
      expect(contrastRatio(themes[theme][fg]!, themes[theme][bg]!)).toBeGreaterThanOrEqual(min);
    },
  );

  it.each(THEMES.flatMap((t) => UI_PAIRS.map(([fg, bg]) => [t, fg, bg] as const)))(
    '%s: %s stands out from %s',
    (theme: ThemeName, fg, bg) => {
      const min = theme === 'sunlight' ? 4.5 : 3;
      expect(contrastRatio(themes[theme][fg]!, themes[theme][bg]!)).toBeGreaterThanOrEqual(min);
    },
  );

  it.each(THEMES)('%s: the route line stands out from the map ground', (theme) => {
    // Light ground is pale, so the navy casing carries the edge; on dark ground the yellow does.
    const t = themes[theme];
    const edge = Math.max(
      contrastRatio(t['--color-route']!, t['--color-map-ground']!),
      contrastRatio(t['--color-route-casing']!, t['--color-map-ground']!),
    );
    expect(edge).toBeGreaterThanOrEqual(3);
  });

  it.each(THEMES)(
    '%s: entrance markers stand out from the ground, roofs and the highlighted building',
    (theme) => {
      const t = themes[theme];
      for (const bg of ['--color-map-ground', '--color-map-building', '--color-map-selected']) {
        // A marker is a filled dot with a ring: one of the two must contrast with what is behind it.
        const edge = Math.max(
          contrastRatio(t['--color-map-entrance']!, t[bg]!),
          contrastRatio(t['--color-map-entrance-ring']!, t[bg]!),
        );
        expect(edge, `${theme} entrance on ${bg}`).toBeGreaterThanOrEqual(3);
      }
    },
  );

  it('sarson yellow is used for the route only', () => {
    const uses = [...css.matchAll(/var\(--sarson\)/g)].length;
    const routeUses = [...css.matchAll(/--color-route:\s*var\(--sarson\)/g)].length;
    expect(uses).toBe(routeUses);
  });
});
