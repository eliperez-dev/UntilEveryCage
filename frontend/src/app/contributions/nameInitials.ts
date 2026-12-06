/** Display initials only; a public name is not an authenticated identity. */
export function nameInitials(name: string | null | undefined, locale = 'en'): string {
  const words = name?.trim().split(/\s+/u).filter(Boolean).slice(0, 3) ?? [];
  if (!words.length) return '?';
  const segments = new Intl.Segmenter(locale, { granularity: 'grapheme' });
  const first = (value: string) => segments.segment(value)[Symbol.iterator]().next().value?.segment ?? '';
  // Some letters expand when uppercased; retain one grapheme per word.
  return words.map(word => first(first(word).toLocaleUpperCase(locale))).join('');
}
