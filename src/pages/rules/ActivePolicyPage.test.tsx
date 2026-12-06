// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { ActiveRule, PolicyBundle } from '@/api/policy';
import { PolicyView } from './ActivePolicyPage';

/**
 * The Rules page layout ("Policy strip, tidy rule cards" design): the policy
 * card carries its own "Active policy" label and the "new runs use this
 * version" note, the synthetic warning is one short line, and a rule whose
 * requirement repeats its title shows that sentence once.
 */

const rule = (over: Partial<ActiveRule> = {}): ActiveRule => ({
  rule_id: 'TEST-RULE-1', rule_version: 1,
  title: 'Placeholder rule title (test).', requirement: 'Placeholder rule title (test).',
  gate: 'completeness', severity: 'major', mandatory: true, applies_to: ['brief'],
  source: { source_id: 'test-policy-bundle', clause: 'Test 1.1', excerpt: '[Placeholder clause text (test)]' },
  ...over,
});

const policy = (over: Partial<PolicyBundle> = {}): PolicyBundle => ({
  policy_bundle_id: 'test-bundle', version: 1, name: 'Placeholder rules (test)', source_ref: 'test',
  is_synthetic: true, approved_by: 'test', approved_at: '2026-11-01T00:00:00Z', rules: [rule()],
  ...over,
});

const show = (p: PolicyBundle): void => {
  render(<MemoryRouter><PolicyView policy={p} /></MemoryRouter>);
};

afterEach(cleanup);

describe('Active policy card', () => {
  it('carries the "Active policy" label and the new-runs note inside the card', () => {
    show(policy());
    const card = screen.getByLabelText('Active policy', { exact: true });
    expect(within(card).getByText('Active policy', { exact: true })).toBeTruthy();
    expect(within(card).getByText('New validation runs use this version.')).toBeTruthy();
  });

  it('shows the synthetic warning as one short line', () => {
    show(policy());
    const card = screen.getByLabelText('Active policy', { exact: true });
    expect(within(card).getByText('Synthetic staging rules.')).toBeTruthy();
    expect(within(card).getByText('Not the approved IPB rules. Do not rely on them for real content.')).toBeTruthy();
  });

  it('has no synthetic warning for approved rules', () => {
    show(policy({ is_synthetic: false }));
    expect(screen.queryByText('Synthetic staging rules.')).toBeNull();
  });
});

describe('Rule card', () => {
  it('shows the sentence once when the requirement repeats the title', () => {
    show(policy());
    const card = screen.getByLabelText('Rule TEST-RULE-1', { exact: true });
    expect(within(card).getAllByText('Placeholder rule title (test).')).toHaveLength(1);
  });

  it('shows both when the requirement says more than the title', () => {
    show(policy({ rules: [rule({ requirement: 'Placeholder longer requirement (test).' })] }));
    const card = screen.getByLabelText('Rule TEST-RULE-1', { exact: true });
    expect(within(card).getByText('Placeholder rule title (test).')).toBeTruthy();
    expect(within(card).getByText('Placeholder longer requirement (test).')).toBeTruthy();
  });
});
