import type { PublicReleaseIdentity } from '../../api/PublicReleaseRepository';

export type SearchMode = 'words' | 'fuzzy';
export type SearchMatch = 'exact' | 'words' | 'partial' | 'similar';
export type SearchMatchDetail = Readonly<{
  kind: 'name' | 'location' | 'category' | 'establishment_id' | 'alternate_name' | 'source_classification' | 'source';
  value: string;
}>;
export type SearchSnapshot = Readonly<{
  mode: SearchMode; countState: 'exact' | 'deferred';
  manifestSha256: string; suppressionGeneration: number;
}>;

export function matchesSearchIdentity(snapshot: SearchSnapshot, expected: PublicReleaseIdentity): boolean {
  return snapshot.manifestSha256 === expected.manifestSha256 && snapshot.suppressionGeneration === expected.suppressionGeneration;
}

export function canExpandSearch(query: string): boolean {
  return !/\p{N}/u.test(query) && (query.match(/\p{L}+/gu) ?? []).some(word => [...word].length >= 5);
}

/** Expanded results must retain the complete strong cohort in its original order. */
export function expandedSearchSuffix<T extends { id: string }>(strong: readonly T[], expanded: readonly T[]): readonly T[] {
  if (expanded.length < strong.length || strong.some((record, index) => record.id !== expanded[index]?.id)
    || new Set(expanded.map(record => record.id)).size !== expanded.length) throw new Error('Search results changed. Try again.');
  return expanded.slice(strong.length);
}

export function appendSearchPage<T extends { id: string }>(existing: readonly T[], page: readonly T[]): T[] {
  const seen = new Set(existing.map(record => record.id));
  return [...existing, ...page.filter(record => { if (seen.has(record.id)) return false; seen.add(record.id); return true; })];
}

export type SearchTextPart = Readonly<{ text: string; matched: boolean }>;
const foldedLetters: Readonly<Record<string, string>> = { ł: 'l', ø: 'o', đ: 'd', ð: 'd', þ: 'th', æ: 'ae', œ: 'oe', ß: 'ss' };
const fold = (value: string) => value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[łøđðþæœß]/g, letter => foldedLetters[letter]!);
/** Text segments only: source spelling and markup characters remain untouched. */
export function highlightSearchText(text: string, query: string): readonly SearchTextPart[] {
  let normalized = '', offset = 0;
  const starts: number[] = [], ends: number[] = [];
  for (const character of text) {
    const folded = fold(character), end = offset + character.length;
    if (!folded && ends.length) ends[ends.length - 1] = end;
    for (let index = 0; index < folded.length; index++) { starts.push(offset); ends.push(end); }
    normalized += folded; offset = end;
  }
  const ranges: [number, number][] = [];
  for (const word of new Set((query.match(/[\p{L}\p{N}]+/gu) ?? []).map(fold).filter(word => word.length >= 2))) {
    let index = normalized.indexOf(word);
    while (index >= 0) {
      ranges.push([starts[index]!, ends[index + word.length - 1]!]);
      index = normalized.indexOf(word, index + word.length);
    }
  }
  const merged: [number, number][] = [];
  for (const range of ranges.sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && range[0] <= previous[1]) previous[1] = Math.max(previous[1], range[1]);
    else merged.push([...range]);
  }
  const parts: SearchTextPart[] = []; let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) parts.push({ text: text.slice(cursor, start), matched: false });
    parts.push({ text: text.slice(start, end), matched: true }); cursor = end;
  }
  if (cursor < text.length || !parts.length) parts.push({ text: text.slice(cursor), matched: false });
  return parts;
}
