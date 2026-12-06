import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The current Vitest config intentionally does not compile Svelte components;
// these checks pin the safety and disclosure contract of this shared surface.
const component = readFileSync(resolve(process.cwd(), 'src/app/RecordDetail.svelte'), 'utf8');

describe('private preview record detail surface', () => {
  it('renders a gated identity as not shown and keeps optional fields conditional', () => {
    expect(component).toContain('Name not shown, privacy review pending');
    expect(component).toContain("? 'Name not shown'");
    expect(component).toContain('{#if evidence}');
    expect(component).toContain('{#if retrieved}');
    expect(component).toContain('{#if observed}');
    expect(component).not.toContain('PRIVATE DEVELOPMENT PREVIEW');
    expect(component).not.toContain('Facility candidate');
    expect(component).toContain('Activities and classification');
    expect(component).not.toContain('assignment.taxonomyVersion');
    expect(component).not.toContain('taxonomy.taxonomyVersion');
    expect(component).not.toContain('Primary categories');
  });

  it('labels exact, approximate, and unmapped placement distinctly without exposing internal review fields', () => {
    expect(component).toContain('Source coordinate · review status shown below');
    expect(component).toContain("return 'Approximate location'");
    expect(component).toContain('Source-provided coordinates');
    expect(component).toContain('Unmapped · no map location supplied');
    expect(component).toContain('Coordinate review');
    expect(component).not.toContain('Factual review');
    expect(component).not.toContain('Privacy screening');
    expect(component).not.toContain('Project approval');
    expect(component).toContain("raw.replace(/[_-]+/g, ' ')");
    expect(component).toContain('displayGeneratedValue(coordinateStatus)');
    expect(component).toContain('displayGeneratedValue(record.coordinatePrecision)');
  });

  it('accepts only HTTPS source links and offers a stable record URL copy action', () => {
    expect(component).toContain("url.protocol === 'https:'");
    expect(component).toContain('rel="noopener noreferrer"');
    expect(component).toContain("serializeRoute({ kind: 'record', facilityId: id");
    expect(component).toContain('Copy facility link');
    expect(component).not.toContain('Copy record ID');
    expect(component).toContain("'sourceRecordId' in record ? record.sourceRecordId : null");
  });
});
