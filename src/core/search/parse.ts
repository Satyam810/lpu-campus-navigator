/**
 * Reads block and room numbers out of a normalized query (spec §9).
 *   block: "34", "block 34", "b34", "blk-34"
 *   room:  any room template from the pack, e.g. "34-201", "34201", "b34-201"
 */
import {
  matchRoomNumber,
  parseRoomTemplate,
  type RoomMatch,
  type TemplatePart,
} from '../pack/room-format';

export interface ParsedQuery {
  /** Query with any "block"/"blk"/"b" prefix removed. */
  rest: string;
  block?: string;
  room?: RoomMatch;
}

/** "block", "blk" or "b" in front of a number. */
const BLOCK_PREFIX = /^(?:block|blk|b)\s*[-.]?\s*(?=\d)/;
const BLOCK_NUMBER = /^\d{1,4}$/;

const templateCache = new Map<string, TemplatePart[] | null>();
function templateParts(template: string): TemplatePart[] | null {
  let parts = templateCache.get(template);
  if (parts === undefined) {
    const parsed = parseRoomTemplate(template);
    parts = parsed.ok ? parsed.parts : null; // invalid templates are skipped (validation reports them)
    templateCache.set(template, parts);
  }
  return parts;
}

export function matchAnyRoomFormat(
  text: string,
  formats: readonly { template: string }[],
): RoomMatch | undefined {
  for (const format of formats) {
    const parts = templateParts(format.template);
    const match = parts && matchRoomNumber(text, parts);
    if (match) return match;
  }
  return undefined;
}

export function parseQuery(
  query: string,
  roomFormats: readonly { template: string }[],
): ParsedQuery {
  const rest = query.replace(BLOCK_PREFIX, '');
  // Templates may contain their own letters (e.g. "BH{block}-..."), so try the full query too.
  const room = matchAnyRoomFormat(rest, roomFormats) ?? matchAnyRoomFormat(query, roomFormats);
  if (room) return { rest, room };
  if (BLOCK_NUMBER.test(rest)) return { rest, block: rest };
  return { rest };
}
