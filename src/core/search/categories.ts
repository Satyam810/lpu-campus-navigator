/**
 * Everyday words people use for common categories (spec §16 quick chips).
 * These are general language, not LPU data: which places belong to a category
 * always comes from the pack. Campus-specific words (nicknames, Hinglish) go in
 * the pack's search dictionary instead.
 */
export const CATEGORY_WORDS: Readonly<Record<string, readonly string[]>> = {
  food: ['food', 'canteen', 'cafe', 'cafeteria', 'restaurant', 'eat', 'khana'],
  atm: ['atm', 'cash', 'cash machine'],
  washroom: ['washroom', 'toilet', 'toilets', 'restroom', 'bathroom', 'wc', 'loo'],
  library: ['library', 'books'],
  admissions: ['admission', 'admissions', 'admission office'],
  medical: ['medical', 'hospital', 'clinic', 'doctor', 'pharmacy'],
};

const WORD_TO_CATEGORY = new Map(
  Object.entries(CATEGORY_WORDS).flatMap(([category, words]) =>
    words.map((w) => [w, category] as const),
  ),
);

/** The category a whole query names, if any ("toilet" -> "washroom"). */
export function categoryForWord(query: string): string | undefined {
  return WORD_TO_CATEGORY.get(query) ?? WORD_TO_CATEGORY.get(query.replace(/s$/, ''));
}
