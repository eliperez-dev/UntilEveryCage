import { describe, expect, it } from 'vitest';
import { nameInitials } from '../../src/app/contributions/nameInitials';

describe('public display-name initials', () => {
  it('uses the first three words and ignores extra whitespace', () => {
    expect(nameInitials('Until Every Cage Moderator')).toBe('UEC');
    expect(nameInitials('  Julia\t Turner \n ')).toBe('JT');
    expect(nameInitials('Fieldnotes')).toBe('F');
  });
  it('keeps Unicode graphemes and caps uppercase expansions', () => {
    expect(nameInitials('e\u0301lodie Ångström')).toBe('E\u0301Å');
    expect(nameInitials('İpek 田中 李', 'tr')).toBe('İ田李');
    expect(nameInitials('ßara Beta Gamma Delta')).toBe('SBG');
    expect(nameInitials('👩‍🔬 Science Reader')).toBe('👩‍🔬SR');
  });
  it('uses the anonymous icon only when the name is blank', () => {
    expect(nameInitials(null)).toBe('?');
    expect(nameInitials('  ')).toBe('?');
    expect(nameInitials('Anonymous')).toBe('A');
  });
});
