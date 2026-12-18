import { isApiError } from '@/api/errors';
import type { AccessEventRead, SetPermission, SocialLimitsRead } from '@/api/socialAccess';
import { plainTx, type Tx } from '@/pages/create/tx';

/** What a social set or access group form says is wrong, by field. */
export type NameErrors = Partial<Record<'name' | 'description', string>>;

/** The contract's limits on a name (1 to 120) and a description (up to 500). */
export function checkName(name: string, description: string, t: Tx = plainTx): NameErrors {
  if (!name.trim()) return { name: t('Enter a name.') };
  if (name.trim().length > 120) return { name: t('Keep the name to 120 characters.') };
  if (description.length > 500) return { description: t('Keep the description to 500 characters.') };
  return {};
}

export interface AccessProblem { message: string; reference?: string; field?: 'name' }

const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const detailsOf = (details: unknown): Record<string, unknown> => (details && typeof details === 'object' ? (details as Record<string, unknown>) : {});

/** What to tell the person when the API refuses a change. A 403 is shown, never a sign-out. */
export function accessProblem(e: unknown, t: Tx = plainTx): AccessProblem {
  if (!isApiError(e)) return { message: t('That did not work and nothing was changed. Try again.') };
  const reference = e.requestId;
  const d = detailsOf(e.details);
  if (e.code === 'NAME_TAKEN') return { field: 'name', message: t('"{name}" is already used. Choose another name.', { name: text(d.name) }) };
  if (e.code === 'SOCIAL_LIMIT_REACHED' && d.limit === 'max_accounts_per_set') {
    return { message: t('This set already holds {used} of its {configured} accounts. {remedy}', { used: text(d.used), configured: text(d.configured), remedy: text(d.remedy) }).trim(), reference };
  }
  if (e.code === 'SOCIAL_LIMIT_REACHED') return { message: `${e.message} ${text(d.remedy)}`.trim(), reference };
  if (e.status === 403) return { message: t('Your role cannot do this. Ask an administrator who manages members.'), reference };
  return { message: e.message, reference };
}

/** The line shown after an account is put in a set; an account is in one set only, so it may have moved. */
export function movedNote(accountName: string, fromSetName: string | null, t: Tx = plainTx): string {
  return fromSetName ? t('{name} was moved here from {from}.', { name: accountName, from: fromSetName }) : t('{name} was added to this set.', { name: accountName });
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
export function eventText(e: AccessEventRead, names: EventNames, t: Tx = plainTx): string {
  const d = detailsOf(e.details);
  const setName = e.social_set_id ? names.set(e.social_set_id) : null;
  const groupName = e.group_id ? names.group(e.group_id) : null;
  const set = setName || t('a social set');
  const group = groupName || t('an access group');
  const accountName = e.account_id ? names.account(e.account_id) : null;
  const account = accountName ?? t('an account');
  const Account = accountName ?? t('An account');
  const person = (e.subject_sub && (names.person?.(e.subject_sub) ?? e.subject_sub)) || t('A person');
  const said = (p: unknown): string => t(lower(p));
  switch (e.action) {
    case 'SET_CREATED': { const n = text(d.name) || setName; return n ? t('Social set {name} made', { name: n }) : t('Social set a social set made'); }
    case 'SET_UPDATED': return setName ? t('Social set {set} changed', { set: setName }) : t('Social set a social set changed');
    case 'ACCOUNT_ADDED': return t('{account} added to {set}', { account: Account, set });
    case 'ACCOUNT_MOVED': {
      const from = typeof d.from_social_set_id === 'string' ? names.set(d.from_social_set_id) : null;
      return from ? t('{account} moved to {set} from {from}', { account: Account, set, from }) : t('{account} moved to {set}', { account: Account, set });
    }
    case 'ACCOUNT_REMOVED': return t('{account} taken out of {set}', { account: Account, set });
    case 'GROUP_CREATED': { const n = text(d.name) || groupName; return n ? t('Access group {name} made', { name: n }) : t('Access group an access group made'); }
    case 'GROUP_UPDATED': return groupName ? t('Access group {group} changed', { group: groupName }) : t('Access group an access group changed');
    case 'MEMBER_ADDED': return t('{person} added to {group}', { person, group });
    case 'MEMBER_REMOVED': return t('{person} taken out of {group}', { person, group });
    case 'GRANT_SET': return d.previous
      ? t('{group}: {permission} on {set} (was {previous})', { group, permission: said(d.permission), set, previous: said(d.previous) })
      : t('{group}: {permission} on {set}', { group, permission: said(d.permission), set });
    case 'GRANT_REMOVED': return t('{group} no longer reaches {set}', { group, set });
    case 'ACCOUNT_CONNECTED': return t('{account} connected', { account: Account });
    case 'ACCOUNT_RECONNECTED': return t('{account} reconnected', { account: Account });
    case 'ACCOUNT_STATE_CHANGED': return d.state ? t('{account} changed state to {state}', { account: Account, state: text(d.state) }) : t('{account} changed state', { account: Account });
    case 'ACCOUNT_DISCONNECTED': return t('{account} disconnected', { account: Account });
    case 'ACCOUNT_DATA_DELETED': return t("{account}: its data was deleted at the network's request", { account: Account });
    case 'AD_ACCOUNT_BOUND': return t('Ad account linked to {set}', { set });
    case 'AD_ACCOUNT_UNBOUND': return t('Ad account unlinked from {set}', { set });
    case 'AD_ACCOUNT_STATE_CHANGED': return t('Ad account of {set} changed state', { set });
    case 'AD_PACING_ALERT': return t('Ad spend alert on {set}', { set });
    case 'AD_PACING_CLEARED': return t('Ad spend alert cleared on {set}', { set });
    case 'DISPATCH_ALLOWED': return t('Publishing to {account} allowed', { account });
    case 'DISPATCH_BLOCKED': return d.reason ? t('Publishing to {account} refused ({reason})', { account, reason: text(d.reason) }) : t('Publishing to {account} refused', { account });
    // An entry the API added after this web was built: its own word, in plain case.
    default: { const w = String(e.action).replace(/_/g, ' ').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); }
  }
}

/** Usage against each configured limit; a null limit means none is set for this organisation. */
export function limitsLine(l: SocialLimitsRead, t: Tx = plainTx): string[] {
  const { limits, usage } = l;
  return [
    limits.max_connected_accounts == null ? t('{used} connected accounts (no limit)', { used: usage.connected_accounts }) : t('{used} of {max} connected accounts', { used: usage.connected_accounts, max: limits.max_connected_accounts }),
    limits.max_social_sets == null ? t('{used} social sets (no limit)', { used: usage.social_sets }) : t('{used} of {max} social sets', { used: usage.social_sets, max: limits.max_social_sets }),
    limits.max_accounts_per_set == null ? t('No limit on accounts in a set') : t('Up to {max} accounts in each set', { max: limits.max_accounts_per_set }),
  ];
}
