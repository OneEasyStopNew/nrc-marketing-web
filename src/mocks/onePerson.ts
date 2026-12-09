import type { Capability } from '@/api/session';
import type { DummyUser } from './types';

/** NRC-65 (API PR #89): a login acts alone when the tenant is in one-person mode and it holds every capability. */
const EVERY_CAPABILITY: readonly Capability[] = ['creative:read', 'creative:write', 'validation:run', 'generation:run', 'approval:decide', 'policy:manage', 'policy:approve', 'policy:activate', 'publication:manage', 'membership:manage', 'analytics:read', 'spend:read', 'media:archive'];

export const onePerson = (g: { capabilities: Capability[]; one_person_mode?: boolean }): { one_person_mode: boolean; acts_alone: boolean } => ({
  one_person_mode: !!g.one_person_mode,
  acts_alone: !!g.one_person_mode && EVERY_CAPABILITY.every((c) => g.capabilities.includes(c)),
});

/** Whether this login may approve, activate and resume its own work in this tenant. */
export const actsAlone = (req: { user: DummyUser; tenantId: string | null }): boolean => {
  const g = req.tenantId ? req.user.grants[req.tenantId] : undefined;
  return !!g && onePerson(g).acts_alone;
};
