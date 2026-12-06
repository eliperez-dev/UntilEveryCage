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

const component = readFileSync(resolve(process.cwd(), 'src/app/RecordConnections.svelte'), 'utf8');
const aphisReports = readFileSync(resolve(process.cwd(), 'src/app/AphisReports.svelte'), 'utf8');
const publicRecord = readFileSync(resolve(process.cwd(), 'src/app/PublicRecord.svelte'), 'utf8');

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
    expect(component).toContain("kind: 'record', facilityId: id, profile, releaseId");
  });

  it('uses only the API-approved organization display name', () => {
    expect(component).toContain("if (endpoint.entity_type === 'organization') return endpoint.display_name ?? tr('Organization', $language)");
    expect(component).not.toContain('source_identifier');
  });

  it('presents exact and inferred semantics with expandable source and method details', () => {
    expect(component).toContain('Exact source');
    expect(component).toContain("${tr('Inferred', $language)} · ${tr(humanize(edge.confidence_band), $language)} ${tr('confidence', $language)}");
    expect(component).not.toContain('Exact · source-supported');
    expect(component).toContain('Method and evidence');
    expect(component).toContain('edge.provenance.source_ids');
    expect(component).toContain('Object.keys(edge.signals)');
    expect(component).not.toContain('edge.disclaimer');
    expect(component).toContain('<p class="empty">{tr(\'None\', $language)}</p>');
  });

  it('keeps relevance-gated APHIS reports independent of connections', () => {
    expect(publicRecord).toContain("import AphisReports from './AphisReports.svelte'");
    expect(component).not.toContain('<AphisReports');
    expect(aphisReports).toContain('isAphisRelevant(sourceId, sourceFacts)');
    expect(aphisReports).toContain("tr('Loading reports…', $language)");
    expect(aphisReports).toContain("tr('Reports could not be loaded.', $language)");
    expect(aphisReports).toContain('Open APHIS source page');
    expect(aphisReports).not.toContain('publication gates');
    expect(aphisReports).not.toContain('No APHIS evidence references are approved');
  });

  it('loads both report lists automatically and aborts obsolete lookups', () => {
    expect(aphisReports).toContain('return () => { active.abort(); }');
    expect(aphisReports).toContain('if (active.signal.aborted) return;');
    expect(aphisReports).not.toContain('Fetch annual reports');
    expect(aphisReports).not.toContain('Fetch inspection reports');
  });
});
