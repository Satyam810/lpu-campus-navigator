/**
 * Reads the theme blocks out of tokens.css so tests and the kit page measure
 * the real values. Pure; no DOM.
 */
export const THEMES = ['light', 'dark', 'sunlight'] as const;
export type ThemeName = (typeof THEMES)[number];
type Declarations = Record<string, string>;

export interface TokenBlocks {
  light: Declarations;
  attrDark: Declarations;
  mediaDark: Declarations;
  attrSunlight: Declarations;
  mediaSunlight: Declarations;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/"/g, "'").trim();

function declarations(body: string): Declarations {
  const out: Declarations = {};
  for (const m of body.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    out[m[1] as string] = (m[2] as string).trim();
  }
  return out;
}

/** Splits CSS into rule blocks, remembering the enclosing @media (one level deep). */
function blocks(css: string): { media: string; selector: string; body: string }[] {
  const out: { media: string; selector: string; body: string }[] = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let i = 0;
  const stack: string[] = [];
  let start = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '{') {
      stack.push(norm(text.slice(start, i)));
      start = i + 1;
    } else if (ch === '}') {
      const selector = stack.pop() ?? '';
      if (!selector.startsWith('@')) {
        const media = stack.find((s) => s.startsWith('@media')) ?? '';
        out.push({ media, selector, body: text.slice(start, i) });
      }
      start = i + 1;
    } else if (ch === ';' && stack.length === 0) {
      start = i + 1;
    }
    i++;
  }
  return out;
}

export function parseTokenBlocks(css: string): TokenBlocks {
  const found: TokenBlocks = {
    light: {},
    attrDark: {},
    mediaDark: {},
    attrSunlight: {},
    mediaSunlight: {},
  };
  for (const b of blocks(css)) {
    const d = declarations(b.body);
    if (b.media === '' && b.selector === ':root') Object.assign(found.light, d);
    else if (b.selector === ":root[data-theme='dark']") Object.assign(found.attrDark, d);
    else if (b.selector === ":root[data-theme='sunlight']") Object.assign(found.attrSunlight, d);
    else if (b.media.includes('prefers-color-scheme: dark')) Object.assign(found.mediaDark, d);
    else if (b.media.includes('prefers-contrast: more')) Object.assign(found.mediaSunlight, d);
  }
  return found;
}

function resolve(decls: Declarations): Declarations {
  const out: Declarations = {};
  const get = (name: string, depth = 0): string => {
    const v = decls[name];
    if (v === undefined || depth > 10) return '';
    return v.replace(/var\((--[\w-]+)\)/g, (_, ref: string) => get(ref, depth + 1));
  };
  for (const name of Object.keys(decls)) out[name] = get(name);
  return out;
}

/** Each theme's final token values (light is the base; the others override it). */
export function resolveThemes(css: string): Record<ThemeName, Declarations> {
  const b = parseTokenBlocks(css);
  return {
    light: resolve(b.light),
    dark: resolve({ ...b.light, ...b.attrDark }),
    sunlight: resolve({ ...b.light, ...b.attrSunlight }),
  };
}
