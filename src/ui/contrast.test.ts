import { describe, expect, it } from 'vitest';
import { contrastRatio, parseHex, wcagLevel } from './contrast';

describe('contrast (WCAG 2.x)', () => {
  it('parses 3- and 6-digit hex colours', () => {
    expect(parseHex('#fff')).toEqual([255, 255, 255]);
    expect(parseHex('#1B2A4A')).toEqual([27, 42, 74]);
    expect(() => parseHex('navy')).toThrow(/hex/);
  });

  it('black on white is 21:1, a colour on itself is 1:1, order does not matter', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#1b2a4a', '#1b2a4a')).toBeCloseTo(1, 5);
    expect(contrastRatio('#ffffff', '#767676')).toBeCloseTo(contrastRatio('#767676', '#ffffff'), 9);
  });

  it('matches known reference values', () => {
    // #767676 on white is the classic "just passes AA" grey: 4.54:1.
    expect(contrastRatio('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  it('names the level a ratio reaches for normal text', () => {
    expect(wcagLevel(7.2)).toBe('AAA');
    expect(wcagLevel(4.6)).toBe('AA');
    expect(wcagLevel(3.1)).toBe('AA large');
    expect(wcagLevel(2.2)).toBe('fail');
  });
});
