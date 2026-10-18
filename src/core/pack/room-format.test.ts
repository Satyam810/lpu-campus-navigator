import { describe, expect, it } from 'vitest';
import { MAX_ROOM_INPUT_LENGTH, matchRoomNumber, parseRoomTemplate } from './room-format';

function parts(template: string) {
  const parsed = parseRoomTemplate(template);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.parts;
}

describe('parseRoomTemplate', () => {
  it.each([
    '{block}-{floor:1}{room:2}',
    '{block}{floor:1}{room:2}',
    'BH{block}-{room}',
    '{block}.{room:3}',
  ])('accepts %s', (template) => {
    expect(parseRoomTemplate(template).ok).toBe(true);
  });

  it.each([
    ['', 'empty'],
    ['{floor}-{room}', 'no {block}'],
    ['{block}-{wing}', 'unknown field'],
    ['{block}-{block}', 'field used twice'],
    ['{block-{room}', 'unclosed brace'],
    ['{block}}', 'stray brace'],
    ['{block}-{room:0}', 'width 0'],
    ['{block}-{room:5}', 'width over 4'],
    ['{block}-{room:x}', 'width not a number'],
    ['{block}{room}', 'two variable-width fields side by side (ambiguous)'],
    ['{block}-1{room}', 'digits as literal text'],
    ['{block}*{room}', 'symbol that is not a separator'],
    [`{block}-${'x'.repeat(40)}`, 'too long'],
  ])('rejects %j (%s)', (template) => {
    expect(parseRoomTemplate(template).ok).toBe(false);
  });

  it('explains what is wrong', () => {
    const result = parseRoomTemplate('{block}-{wing}');
    expect(result.ok === false && result.error).toContain('wing');
  });
});

describe('matchRoomNumber', () => {
  const standard = parts('{block}-{floor:1}{room:2}');

  it('reads block, floor and room from "34-201"', () => {
    expect(matchRoomNumber('34-201', standard)).toEqual({ block: '34', floor: 2, room: '01' });
  });

  it.each(['34 201', '34/201', '34.201', ' 34 - 201 ', '34--201'])(
    'accepts any separator: %j',
    (input) => {
      expect(matchRoomNumber(input, standard)).toEqual({ block: '34', floor: 2, room: '01' });
    },
  );

  it.each(['34-2011', '34-20', '342', 'abc', '', '-201', '34-'])('does not match %j', (input) => {
    expect(matchRoomNumber(input, standard)).toBeUndefined();
  });

  it('a separator may be left out when the digits still split one way only ("34201")', () => {
    expect(matchRoomNumber('34201', standard)).toEqual({ block: '34', floor: 2, room: '01' });
    expect(matchRoomNumber('1201', standard)).toEqual({ block: '1', floor: 2, room: '01' });
  });

  it('a separator is required when leaving it out would be ambiguous', () => {
    const loose = parts('{block}-{room}');
    expect(matchRoomNumber('34-201', loose)).toEqual({ block: '34', room: '201' });
    expect(matchRoomNumber('34201', loose)).toBeUndefined();
  });

  it('a separator next to letters is required', () => {
    expect(matchRoomNumber('bh1101', parts('BH{block}-{room:3}'))).toEqual({
      block: '1',
      room: '101',
    });
    expect(matchRoomNumber('34201', parts('{block}-X{room:3}'))).toBeUndefined();
  });

  it('letters in a template match without caring about case', () => {
    expect(matchRoomNumber('bh1-101', parts('BH{block}-{room}'))).toEqual({
      block: '1',
      room: '101',
    });
    expect(matchRoomNumber('BH12-7', parts('BH{block}-{room}'))).toEqual({
      block: '12',
      room: '7',
    });
  });

  it('templates without separators split by fixed widths', () => {
    const compact = parts('{block}{floor:1}{room:2}');
    expect(matchRoomNumber('34201', compact)).toEqual({ block: '34', floor: 2, room: '01' });
    expect(matchRoomNumber('1201', compact)).toEqual({ block: '1', floor: 2, room: '01' });
  });

  it('ignores input longer than the limit, without doing any work', () => {
    expect(matchRoomNumber(`34-${'2'.repeat(MAX_ROOM_INPUT_LENGTH)}`, standard)).toBeUndefined();
  });

  it('stays fast on hostile input', () => {
    const start = performance.now();
    for (let i = 0; i < 10_000; i++) {
      matchRoomNumber('1'.repeat(30), standard);
      matchRoomNumber('1-1-1-1-1-1-1-1-1-1-1-1-1-1-1', standard);
      matchRoomNumber('१२-३०१ 😀', standard);
    }
    expect(performance.now() - start).toBeLessThan(500);
  });
});
