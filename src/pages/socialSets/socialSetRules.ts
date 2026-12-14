import { isApiError } from '@/api/errors';
import type { AccessEventRead, SetPermission, SocialLimitsRead } from '@/api/socialAccess';

/** What a social set or access group form says is wrong, by field. */
export type NameErrors = Partial<Record<'name' | 'description', string>>;

/** The contract's limits on a name (1 to 120) and a description (up to 500). */
export function checkName(name: string, description: string): NameErrors {
  if (!name.trim()) return { name: 'Enter a name.' };
  if (name.trim().length > 120) return { name: 'Keep the name to 120 characters.' };
  if (description.length > 500) return { description: 'Keep the description to 500 characters.' };
  return {};
}

export interface AccessProblem { message: string; reference?: string; field?: 'name' }

const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const detailsOf = (details: unknown): Record<string, unknown> => (details && typeof details === 'object' ? (details as Record<string, unknown>) : {});

/** What to tell the person when the API refuses a change. A 403 is shown, never a sign-out. */
export function accessProblem(e: unknown): AccessProblem {
  if (!isApiError(e)) return { message: 'That did not work and nothing was changed. Try again.' };
  const reference = e.requestId;
  const d = detailsOf(e.details);
  if (e.code === 'NAME_TAKEN') return { field: 'name', message: `"${text(d.name)}" is already used. Choose another name.` };
  if (e.code === 'SOCIAL_LIMIT_REACHED' && d.limit === 'max_accounts_per_set') {
    return { message: `This set already holds ${text(d.used)} of its ${text(d.configured)} accounts. ${text(d.remedy)}`.trim(), reference };
  }
  if (e.code === 'SOCIAL_LIMIT_REACHED') return { message: `${e.message} ${text(d.remedy)}`.trim(), reference };
  if (e.status === 403) return { message: 'Your role cannot do this. Ask an administrator who manages members.', reference };
  return { message: e.message, reference };
}

/** The line shown after an account is put in a set; an account is in one set only, so it may have moved. */
export function movedNote(accountName: string, fromSetName: string | null): string {
  return fromSetName ? `${accountName} was moved here from ${fromSetName}.` : `${accountName} was added to this set.`;
}

export const PERMISSION_LABEL: Record<SetPermission, string> = { view: 'Can view', publish: 'Can publish' };

/** Names the screen already has, by id; null when the item is not on the pages it loaded. */
export interface EventNames {
  set: (id: string) => string | null;
  group: (id: string) => string | null;
  account: (id: string) => string | null;
  /** A person's name by user id (POST /members/lookup); optional, the id stays when absent. */
  person?: (sub: string) => string | null;
}

const lower = (p: unknown): string => (p === 'view' || p === 'publish' ? PERMISSION_LABEL[p].toLowerCase() : text(p));

/** One history entry in plain words. Names the screen does not have are said generically, never guessed. */
export function eventText(e: AccessEventRead, names: EventNames): string {
  const d = detailsOf(e.details);
  const set = (e.social_set_id && names.set(e.social_set_id)) || 'a social set';
  const group = (e.group_id && names.group(e.group_id)) || 'an access group';
  const accountName = e.account_id ? names.account(e.account_id) : null;
  const account = accountName ?? 'an account';
  const Account = accountName ?? 'An account';
  const person = (e.subject_sub && (names.person?.(e.subject_sub) ?? e.subject_sub)) || 'A person';
  switch (e.action) {
    case 'SET_CREATED': return `Social set ${text(d.name) || set} made`;
    case 'SET_UPDATED': return `Social set ${set} changed`;
    case 'ACCOUNT_ADDED': return `${Account} added to ${set}`;
    case 'ACCOUNT_MOVED': {
      const from = typeof d.from_social_set_id === 'string' ? names.set(d.from_social_set_id) : null;
      return `${Account} moved to ${set}${from ? ` from ${from}` : ''}`;
    }
    case 'ACCOUNT_REMOVED': return `${Account} taken out of ${set}`;
    case 'GROUP_CREATED': return `Access group ${text(d.name) || group} made`;
    case 'GROUP_UPDATED': return `Access group ${group} changed`;
    case 'MEMBER_ADDED': return `${person} added to ${group}`;
    case 'MEMBER_REMOVED': return `${person} taken out of ${group}`;
    case 'GRANT_SET': return `${group}: ${lower(d.permission)} on ${set}${d.previous ? ` (was ${lower(d.previous)})` : ''}`;
    case 'GRANT_REMOVED': return `${group} no longer reaches ${set}`;
    case 'ACCOUNT_CONNECTED': return `${Account} connected`;
    case 'ACCOUNT_RECONNECTED': return `${Account} reconnected`;
    case 'ACCOUNT_STATE_CHANGED': return `${Account} changed state${d.state ? ` to ${text(d.state)}` : ''}`;
    case 'ACCOUNT_DISCONNECTED': return `${Account} disconnected`;
    case 'ACCOUNT_DATA_DELETED': return `${Account}: its data was deleted at the network's request`;
    case 'AD_ACCOUNT_BOUND': return `Ad account linked to ${set}`;
    case 'AD_ACCOUNT_UNBOUND': return `Ad account unlinked from ${set}`;
    case 'AD_ACCOUNT_STATE_CHANGED': return `Ad account of ${set} changed state`;
    case 'AD_PACING_ALERT': return `Ad spend alert on ${set}`;
    case 'AD_PACING_CLEARED': return `Ad spend alert cleared on ${set}`;
    case 'DISPATCH_ALLOWED': return `Publishing to ${account} allowed`;
    case 'DISPATCH_BLOCKED': return `Publishing to ${account} refused${d.reason ? ` (${text(d.reason)})` : ''}`;
    // An entry the API added after this web was built: its own word, in plain case.
    default: { const w = String(e.action).replace(/_/g, ' ').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); }
  }
}

/** Usage against each configured limit; a null limit means none is set for this organisation. */
export function limitsLine(l: SocialLimitsRead): string[] {
  const { limits, usage } = l;
  return [
    limits.max_connected_accounts == null ? `${usage.connected_accounts} connected accounts (no limit)` : `${usage.connected_accounts} of ${limits.max_connected_accounts} connected accounts`,
    limits.max_social_sets == null ? `${usage.social_sets} social sets (no limit)` : `${usage.social_sets} of ${limits.max_social_sets} social sets`,
    limits.max_accounts_per_set == null ? 'No limit on accounts in a set' : `Up to ${limits.max_accounts_per_set} accounts in each set`,
  ];
}
