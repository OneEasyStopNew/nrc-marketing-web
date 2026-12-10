import { describe, expect, it } from 'vitest';
import { applicabilityLines, CHECK_TYPE_WORD, sourceLine } from './ruleDetail';

const open = {
  input_kinds: [], channels: [], post_formats: [], languages: [], audiences: [], jurisdictions: [],
  study_specific: false, effective_from: null, effective_to: null,
};

describe('applicabilityLines', () => {
  it('says a rule with no limits applies everywhere', () => {
    expect(applicabilityLines(open, (s) => s)).toEqual(['Every post: no limits on where or when it applies.']);
  });

  it('lists each limit the policy sets, in its own tags', () => {
    const lines = applicabilityLines({
      ...open, input_kinds: ['caption'], channels: ['instagram', 'tiktok'], languages: ['es'], study_specific: true,
      effective_from: '2026-11-01T00:00:00Z', effective_to: null,
    }, (s) => s.slice(0, 10));
    expect(lines).toEqual([
      'Checks: caption',
      'Networks: instagram, tiktok',
      'Languages: es',
      'Named studies only',
      'From 2026-11-01',
    ]);
  });
});

describe('sourceLine', () => {
  it('names the document, clause, section and page that are given', () => {
    expect(sourceLine({ source_title: 'Ad guide', clause_ref: '4.1', section: 'Claims', page: 12, language: 'en', excerpt: '' })).toBe('Ad guide · clause 4.1 · Claims · page 12');
    expect(sourceLine({ source_title: 'Ad guide', clause_ref: '4.1', section: null, page: null, language: 'es', excerpt: '' })).toBe('Ad guide · clause 4.1 · Spanish');
  });
});

describe('CHECK_TYPE_WORD', () => {
  it('says what makes the final decision', () => {
    expect(CHECK_TYPE_WORD.deterministic).toMatch(/fixed check/);
    expect(CHECK_TYPE_WORD.manual_attestation).toMatch(/person confirms/);
  });
});
