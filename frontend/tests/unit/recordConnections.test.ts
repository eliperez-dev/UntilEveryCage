import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { loadConnectionsPage } from '../../src/app/recordConnectionsData';

const { neighborhood, detail } = vi.hoisted(() => ({ neighborhood: vi.fn(), detail: vi.fn() }));
vi.mock('../../src/api/PublicGraphRepository', () => ({
  PublicGraphRepository: class { neighborhood = neighborhood; },
}));
vi.mock('../../src/api/LocalLocationRepository', () => ({
  LocalLocationRepository: class { detail = detail; },
}));

const aphisReports = readFileSync(resolve(process.cwd(), 'src/app/AphisReports.svelte'), 'utf8');

describe('public record connections', () => {
  it('pins graph and related facility lookups to the release and skips organization lookups', async () => {
    const facility = { entity_type: 'facility', entity_id: 'synthetic-record' };
    const related = { entity_type: 'facility', entity_id: 'related-record' };
    const organization = { entity_type: 'organization', entity_id: 'synthetic-organization' };
    const edges = [{ from: facility, to: related }, { from: organization, to: facility }];
    const { signal } = new AbortController();
    neighborhood.mockResolvedValue({ data: edges, nextCursor: 'later' });
    detail.mockResolvedValue({ location: { name: 'Related facility' } });

    const page = await loadConnectionsPage(facility.entity_id, 'synthetic-release', 'official', signal, 'cursor');

    expect(neighborhood).toHaveBeenCalledWith(facility.entity_id, 'official', {
      release_id: 'synthetic-release', limit: 20, cursor: 'cursor',
    }, signal);
    expect(detail).toHaveBeenCalledTimes(1);
    expect(detail).toHaveBeenCalledWith(related.entity_id, 'official', signal, 'synthetic-release');
    expect(page).toEqual({ rows: edges, names: { 'related-record': 'Related facility' }, nextCursor: 'later' });
  });

  it('aborts obsolete report lookups', () => {
    expect(aphisReports).toContain('return () => { active.abort(); }');
    expect(aphisReports).toContain('if (active.signal.aborted) return;');
  });
});
