import { describe, expect, it } from 'vitest';
import en from './locales/en.json';

function leaves(obj: object, prefix = ''): [string, unknown][] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v !== null && typeof v === 'object' ? leaves(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]],
  );
}

describe('English strings', () => {
  it('has no empty or placeholder strings', () => {
    for (const [key, value] of leaves(en)) {
      expect(typeof value, key).toBe('string');
      expect((value as string).trim(), key).not.toBe('');
      expect(value as string, key).not.toMatch(/lorem|todo|tbd/i);
    }
  });
});
