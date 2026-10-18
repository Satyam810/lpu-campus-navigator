/**
 * Query clean-up (spec §9: messy input never breaks search).
 * Keeps letters (any script, including Devanagari with its vowel signs),
 * digits and the separators used in room numbers; drops emoji, symbols and
 * control characters; folds case, full-width characters and Latin accents.
 */
export const MAX_QUERY_LENGTH = 100;
/** Work is bounded even for a huge paste: only this much raw input is looked at. */
const MAX_RAW_LENGTH = 1000;

export function normalizeText(text: string): string {
  return text
    .slice(0, MAX_RAW_LENGTH)
    .normalize('NFKC')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // Latin accents only; Devanagari signs are untouched
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}\-./ ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeQuery(raw: string): string {
  return normalizeText(raw).slice(0, MAX_QUERY_LENGTH).trim();
}

/** "Block-34 " -> "block34": for comparing block numbers however they are typed. */
export const compact = (text: string) => normalizeText(text).replace(/[\s\-./]+/g, '');
