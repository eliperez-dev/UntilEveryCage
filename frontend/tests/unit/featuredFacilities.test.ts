import { describe, expect, it } from 'vitest';
import selection from '../../../src/landing_facilities.json';
import { editorialContext } from '../../src/app/featuredFacilities';

describe('featured editorial identity', () => {
  it('never assigns a real story to an unknown record or a category name', () => {
    expect(editorialContext('550e8400-e29b-41d4-a716-446655440012', 'en')).toBeNull();
    expect(editorialContext('slaughter', 'en')).toBeNull();
    expect(editorialContext('processing_and_preparation', 'en')).toBeNull();
  });

  it('keeps distinct evidence for selected facilities sharing a category', () => {
    const processing = selection.filter(record => record.category === 'processing_and_preparation');
    expect(processing).toHaveLength(2);
    const contexts = processing.map(record => editorialContext(record.id, 'en'));
    expect(contexts.every(context => context?.corroboration)).toBe(true);
    expect(new Set(contexts.map(context => context?.href)).size).toBe(processing.length);
    expect(new Set(contexts.map(context => context?.text)).size).toBe(processing.length);
  });

  it('has linked editorial evidence for every selected identity', () => {
    for (const record of selection) {
      const context = editorialContext(record.id, 'en');
      expect(context).not.toBeNull();
      expect(new URL(context!.href).protocol).toBe('https:');
      expect(new URL(context!.corroboration!.href).protocol).toBe('https:');
    }
  });
});
