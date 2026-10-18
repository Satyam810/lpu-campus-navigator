import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { matchRoomNumber, parseRoomTemplate } from '../../src/core/pack/room-format';
import { roomFormatSchema } from '../../src/core/pack/schema';

const data = JSON.parse(readFileSync('data/lpu/room-formats.json', 'utf8')) as {
  roomFormats: (Record<string, unknown> & { template: string; example: string })[];
};

describe('real LPU room formats (data/lpu/room-formats.json)', () => {
  it.each(data.roomFormats)('$id is a valid pack room format whose example matches', (format) => {
    const packFields = Object.fromEntries(Object.entries(format).filter(([k]) => k !== 'source'));
    expect(roomFormatSchema.safeParse(packFields).success).toBe(true);
    const parsed = parseRoomTemplate(format.template);
    expect(parsed.ok).toBe(true);
    expect(parsed.ok && matchRoomNumber(format.example, parsed.parts)).toBeTruthy();
  });

  it.each(['34-201', '34201', '34 201', ' 34 - 201 '])(
    'reads %j the way people type it as Block 34, floor 2, room 01',
    (typed) => {
      const parsed = parseRoomTemplate('{block}-{floor:1}{room:2}');
      expect(parsed.ok && matchRoomNumber(typed, parsed.parts)).toEqual({
        block: '34',
        floor: 2,
        room: '01',
      });
    },
  );

  it('the confirmed format is present', () => {
    expect(data.roomFormats.map((f) => f.template)).toContain('{block}-{floor:1}{room:2}');
  });
});
