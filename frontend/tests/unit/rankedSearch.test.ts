import { describe, expect, it, vi } from 'vitest';
import { appendSearchPage, canExpandSearch, expandedSearchSuffix, highlightSearchText, matchesSearchIdentity } from '../../src/features/search/rankedSearch';
import { LocalLocationRepository } from '../../src/api/LocalLocationRepository';
import { PublicMapMatchesRepository } from '../../src/api/PublicMapMatchesRepository';

const identity = { releaseId: 'synthetic-search', manifestSha256: 'a'.repeat(64), suppressionGeneration: 3 };
const row = { facility_id: '550e8400-e29b-41d4-a716-446655440000', canonical_name: 'Synthetic Northbank', city: 'Sample city', country_code: 'DK', category: 'processing_and_preparation', source_type: 'official', publication_profile: 'official', factual_review_status: 'reviewed', privacy_screening_status: 'passed', project_approval: 'approved', reviewer_role: null, publication_warning: null, display_precision: 'unmapped', latitude: null, longitude: null, first_observed_at: null, last_observed_at: '2026-01-01T00:00:00Z', observation_count: 1, lifecycle_status: 'active_observed', provenance_source_id: 'synthetic-source', provenance_source: null, provenance_source_name: 'Synthetic register', provenance_source_url: 'https://example.test/source', provenance_retrieved_at: '2026-01-01T00:00:00Z', source_rights_status: 'cleared', release_id: identity.releaseId, release_ruleset_version: 'synthetic-rules', search_match: 'words' };
const meta = { profile: 'official', release_id: identity.releaseId, ruleset_version: 'synthetic-rules', next_cursor: 'ranked-opaque-next', coverage_note: 'Synthetic search check.', search_mode: 'words', count_state: 'deferred', manifest_sha256: identity.manifestSha256, suppression_generation: identity.suppressionGeneration };
const response = (data: unknown) => new Response(JSON.stringify(data));

describe('ranked search stages', () => {
  it('appends the expanded suffix without moving the strong cohort', () => {
    const strong = [{ id: 'strong-a' }, { id: 'strong-b' }];
    const expanded = [...strong, { id: 'similar-a' }];
    expect(expandedSearchSuffix(strong, expanded)).toEqual([{ id: 'similar-a' }]);
    expect(appendSearchPage(expanded, [{ id: 'similar-a' }, { id: 'similar-b' }])).toEqual([...expanded, { id: 'similar-b' }]);
  });
  it('rejects reordered, truncated, changed and duplicate expanded snapshots', () => {
    const strong = [{ id: 'a' }, { id: 'b' }];
    for (const expanded of [[{ id: 'b' }, { id: 'a' }], [{ id: 'a' }], [{ id: 'a' }, { id: 'c' }], [...strong, { id: 'b' }]]) {
      expect(() => expandedSearchSuffix(strong, expanded)).toThrow();
    }
  });
  it('binds expansion to both manifest and suppression generation', () => {
    const snapshot = { mode: 'words' as const, countState: 'deferred' as const, ...identity };
    expect(matchesSearchIdentity(snapshot, identity)).toBe(true);
    expect(matchesSearchIdentity({ ...snapshot, suppressionGeneration: 2 }, identity)).toBe(false);
    expect(matchesSearchIdentity({ ...snapshot, manifestSha256: 'b'.repeat(64) }, identity)).toBe(false);
  });
  it('keeps identifiers and short queries out of automatic typo expansion', () => {
    for (const query of ['M12345', 'FR-12345', 'farm 23', '550e8400-e29b-41d4-a716-446655440000', 'farm', '农场']) expect(canExpandSearch(query)).toBe(false);
    expect(canExpandSearch('northbnak poultry')).toBe(true);
  });
});

describe('safe source-text highlighting', () => {
  it('matches accents, case and overlapping terms while preserving original text', () => {
    const source = 'São Paulo Poultry';
    const parts = highlightSearchText(source, 'SAO paul paulo');
    expect(parts.filter(part => part.matched).map(part => part.text)).toEqual(['São', 'Paulo']);
    expect(parts.map(part => part.text).join('')).toBe(source);
    expect(highlightSearchText('Łódź Straße', 'lodz strasse').filter(part => part.matched).map(part => part.text)).toEqual(['Łódź', 'Straße']);
  });
  it('preserves combining marks, punctuation, astral characters and HTML-looking source text', () => {
    for (const source of ['Cafe\u0301 🐔 <script> & Poultry', 'A [poultry] + farm']) {
      const parts = highlightSearchText(source, 'cafe poultry script');
      expect(parts.map(part => part.text).join('')).toBe(source);
      expect(parts.every(part => typeof part.text === 'string')).toBe(true);
    }
    expect(highlightSearchText('Cafe\u0301', 'cafe')).toEqual([{ text: 'Cafe\u0301', matched: true }]);
  });
});

describe('ranked response protocol', () => {
  it('requests a deferred first page, preserves an opaque cursor, and carries match metadata', async () => {
    const fetcher = vi.fn(async () => response({ api_version: 'v2', data: [row], meta }));
    const page = await new LocalLocationRepository(fetcher).list('official', { q: 'northbank', search_mode: 'words', include_total: false, limit: 20 }, undefined, identity.releaseId);
    const url = new URL(String(fetcher.mock.calls[0]![0]), 'https://example.test');
    expect(url.searchParams.get('include_total')).toBe('false');
    expect(url.searchParams.get('search_mode')).toBe('words');
    expect(page.totalCount).toBeUndefined();
    expect(page.nextCursor).toBe('ranked-opaque-next');
    expect(page.search).toEqual({ mode: 'words', countState: 'deferred', manifestSha256: identity.manifestSha256, suppressionGeneration: 3 });
    expect(page.locations[0]?.searchMatch).toBe('words');
  });
  it('rejects missing identity, contradictory totals and unexpected ranked modes', async () => {
    for (const malformed of [{ ...meta, manifest_sha256: undefined }, { ...meta, total_count: 1 }, { ...meta, search_mode: 'fuzzy' }, { ...meta, count_state: 'exact' }]) {
      const repository = new LocalLocationRepository(async () => response({ api_version: 'v2', data: [row], meta: malformed }));
      await expect(repository.list('official', { search_mode: 'words', include_total: false }, undefined, identity.releaseId)).rejects.toMatchObject({ kind: 'invalid-contract' });
    }
  });
  it('retains the compatible deferred-total argument for non-ranked integrations', async () => {
    let request = '';
    const repository = new LocalLocationRepository(async input => {
      request = String(input);
      return response({ api_version: 'v2', data: [{ ...row, search_match: undefined }], meta: { profile: 'official', release_id: identity.releaseId, ruleset_version: 'synthetic-rules', coverage_note: 'Synthetic deferred fixture.', next_cursor: null } });
    });
    const result = await repository.list('official', {}, undefined, identity.releaseId, false, true);
    expect(request).toContain('defer_total=true');
    expect(result.totalCount).toBeUndefined();
    expect(result.search).toBeUndefined();
  });
  it('matches the complete map/count response to the resolved mode and excludes response controls', async () => {
    let url = '';
    const body = { api_version: 'v2', data: { facility_ids: [] }, meta: { profile: 'official', release_id: identity.releaseId, manifest_sha256: identity.manifestSha256, suppression_generation: 3, total_count: 5, mapped_count: 0, search_mode: 'fuzzy' } };
    const repository = new PublicMapMatchesRepository(async input => { url = String(input); return response(body); });
    expect(await repository.get({ q: 'northbnak', search_mode: 'fuzzy', include_total: false, defer_total: true, cursor: 'opaque', limit: 20 }, identity)).toEqual({ facilityIds: [], totalCount: 5, mappedCount: 0 });
    expect(url).toContain('search_mode=fuzzy'); expect(url).not.toContain('include_total'); expect(url).not.toContain('defer_total'); expect(url).not.toContain('cursor');
    await expect(repository.get({ search_mode: 'words' }, identity)).rejects.toThrow('different release');
  });
});
