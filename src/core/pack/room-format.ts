/**
 * Room-number formats (spec §9), as safe templates instead of regular
 * expressions. The pack never supplies code or patterns that run on phones.
 *
 * Template language:
 *   {block} {floor} {room}  digit fields; {block} is required, each at most once
 *   {field:N}               exactly N digits (1–4); otherwise block 1–3, floor 1–2, room 1–3
 *   A–Z letters             literal text, matched without caring about case
 *   - . / and space         separators; in a query any run of - . / or spaces matches
 *
 * Example: "{block}-{floor:1}{room:2}" reads "34-201" as block 34, floor 2, room 01.
 * Fields placed side by side must be unambiguous: at most one of them may have
 * a variable width.
 */

export const MAX_TEMPLATE_LENGTH = 40;
/** Room queries longer than this are not room numbers; they are never matched. */
export const MAX_ROOM_INPUT_LENGTH = 24;

export type RoomField = 'block' | 'floor' | 'room';

export type TemplatePart =
  | { kind: 'field'; field: RoomField; min: number; max: number }
  | { kind: 'letter'; char: string }
  /** `optional`: may be left out in a query, because the digits around it still split one way only. */
  | { kind: 'separator'; optional: boolean };

export type ParseResult = { ok: true; parts: TemplatePart[] } | { ok: false; error: string };

const DEFAULT_WIDTH: Record<RoomField, [number, number]> = {
  block: [1, 3],
  floor: [1, 2],
  room: [1, 3],
};
const FIELDS = new Set<string>(['block', 'floor', 'room']);
const SEPARATORS = new Set(['-', '.', '/', ' ']);

export function parseRoomTemplate(template: string): ParseResult {
  if (template.length === 0) return { ok: false, error: 'Template is empty.' };
  if (template.length > MAX_TEMPLATE_LENGTH) {
    return { ok: false, error: `Template is longer than ${MAX_TEMPLATE_LENGTH} characters.` };
  }
  const parts: TemplatePart[] = [];
  const used = new Set<RoomField>();
  let i = 0;
  while (i < template.length) {
    const ch = template.charAt(i);
    if (ch === '{') {
      const close = template.indexOf('}', i);
      if (close === -1) return { ok: false, error: 'A "{" has no matching "}".' };
      const [name = '', width, ...extra] = template.slice(i + 1, close).split(':');
      if (!FIELDS.has(name) || extra.length > 0) {
        return {
          ok: false,
          error: `Unknown field "{${template.slice(i + 1, close)}}". Use {block}, {floor} or {room}.`,
        };
      }
      const field = name as RoomField;
      if (used.has(field)) return { ok: false, error: `{${field}} is used more than once.` };
      used.add(field);
      let [min, max] = DEFAULT_WIDTH[field];
      if (width !== undefined) {
        if (!/^[1-4]$/.test(width))
          return { ok: false, error: `Width in {${field}:${width}} must be 1–4.` };
        min = max = Number(width);
      }
      parts.push({ kind: 'field', field, min, max });
      i = close + 1;
    } else if (ch === '}') {
      return { ok: false, error: 'A "}" has no matching "{".' };
    } else if (SEPARATORS.has(ch)) {
      if (parts[parts.length - 1]?.kind !== 'separator')
        parts.push({ kind: 'separator', optional: false });
      i++;
    } else if (/^[A-Za-z]$/.test(ch)) {
      parts.push({ kind: 'letter', char: ch.toLowerCase() });
      i++;
    } else {
      return {
        ok: false,
        error: `"${ch}" is not allowed. Use fields, letters, or - . / and space.`,
      };
    }
  }
  if (!used.has('block')) return { ok: false, error: 'Template must contain {block}.' };

  // Fields side by side: at most one variable width, otherwise "34201" is ambiguous.
  let variableInRun = 0;
  for (const part of parts) {
    if (part.kind !== 'field') variableInRun = 0;
    else if (part.min !== part.max && ++variableInRun > 1) {
      return { ok: false, error: 'Fields side by side need fixed widths, e.g. {floor:1}{room:2}.' };
    }
  }
  markOptionalSeparators(parts);
  return { ok: true, parts };
}

/**
 * A separator between fields may be skipped ("34201" for "34-201") when the
 * whole run of fields it joins has at most one variable-width field, so the
 * digits can still only be split one way. Separators next to letters stay required.
 */
function markOptionalSeparators(parts: TemplatePart[]) {
  let i = 0;
  while (i < parts.length) {
    if (parts[i]?.kind !== 'field') {
      i++;
      continue;
    }
    // A run: field (separator? field)*
    let end = i;
    while (parts[end + 1]?.kind === 'separator' && parts[end + 2]?.kind === 'field') end += 2;
    const run = parts.slice(i, end + 1);
    const variable = run.filter((p) => p.kind === 'field' && p.min !== p.max).length;
    if (variable <= 1) {
      for (const p of run) if (p.kind === 'separator') p.optional = true;
    }
    i = end + 1;
  }
}

export interface RoomMatch {
  block: string;
  floor?: number;
  room?: string;
}

const isDigit = (c: string) => c >= '0' && c <= '9';
const isSeparator = (c: string) => c === '-' || c === '.' || c === '/' || c === ' ';

/**
 * Reads a room number using a parsed template. Returns undefined when the
 * input does not fit. Work is bounded: input is capped at MAX_ROOM_INPUT_LENGTH
 * and each field tries at most 3 widths.
 */
export function matchRoomNumber(
  input: string,
  parts: readonly TemplatePart[],
): RoomMatch | undefined {
  const text = input.trim().toLowerCase();
  if (text.length === 0 || text.length > MAX_ROOM_INPUT_LENGTH) return undefined;
  const values = new Map<RoomField, string>();

  function match(partIndex: number, pos: number): boolean {
    const part = parts[partIndex];
    if (part === undefined) return pos === text.length;
    if (part.kind === 'letter')
      return text.charAt(pos) === part.char && match(partIndex + 1, pos + 1);
    if (part.kind === 'separator') {
      let end = pos;
      while (end < text.length && isSeparator(text.charAt(end))) end++;
      return (
        (end > pos && match(partIndex + 1, end)) || (part.optional && match(partIndex + 1, pos))
      );
    }
    // Optional spaces are not allowed inside numbers; digits only.
    let digits = 0;
    while (digits < part.max && isDigit(text.charAt(pos + digits))) digits++;
    for (let width = digits; width >= part.min; width--) {
      values.set(part.field, text.slice(pos, pos + width));
      if (match(partIndex + 1, pos + width)) return true;
    }
    values.delete(part.field);
    return false;
  }

  if (!match(0, 0)) return undefined;
  const block = values.get('block');
  if (block === undefined) return undefined;
  const floor = values.get('floor');
  const room = values.get('room');
  return {
    block,
    ...(floor !== undefined && { floor: Number(floor) }),
    ...(room !== undefined && { room }),
  };
}
