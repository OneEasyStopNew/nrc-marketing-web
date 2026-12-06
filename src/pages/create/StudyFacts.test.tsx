// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { StudySnapshot } from '@/api/session';
import { StudyFacts } from './parts';

/** The approved facts on Create post start closed; only "Show facts" opens them (Praneeth, 3 Dec 2026). */

afterEach(cleanup);

const study = {
  study_id: 'st-a', study_title: 'Study A (test)', snapshot_id: 'snap', version: 1, recruitment_status: 'recruiting',
  approved_by: 'tester', approved_at: '2026-12-01T10:00:00Z', is_synthetic: false,
  facts: {
    condition: '[Condition placeholder]', eligibility_summary: '[Eligibility placeholder]', min_age: 18, max_age: 65,
    sites: ['Site 1 (test)'], compensation_statement: null, approved_claims: [], required_disclosures: [], contact_url: null,
  },
} as unknown as StudySnapshot;

describe('StudyFacts', () => {
  it('starts closed', () => {
    render(<StudyFacts study={study} />);
    expect(screen.getByRole('button', { name: 'Show facts' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByText('[Condition placeholder]')).toBeNull();
  });

  it('opens only when asked', () => {
    render(<StudyFacts study={study} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show facts' }));
    expect(screen.getByText('[Condition placeholder]')).toBeTruthy();
  });
});
