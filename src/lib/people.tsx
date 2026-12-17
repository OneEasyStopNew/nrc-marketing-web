import { useEffect, useSyncExternalStore, type ReactElement } from 'react';
import { useSession, type ReadySession } from '@/auth/AuthProvider';
import { MAX_LOOKUP_IDS, membersApi } from '@/api/members';
import { useT } from '@/context/LanguageContext';

/**
 * Names for the user ids the API returns in "who did it" fields. Each id is looked up once per
 * tenant and kept for the session; ids asked for within the same moment go out as one request
 * (POST /members/lookup). An API without the lookup, or an id with no name set, leaves the id
 * as it is, so nothing breaks while the names are filled in. Works outside the signed-in shell
 * too (it then looks nothing up), so shared parts can use it anywhere.
 */

/** Values that are no person: imports and fixtures that the scripts record as the approver. */
const SYSTEM_ACTORS: ReadonlySet<string> = new Set(['synthetic-fixture', 'fixture', 'script', 'system', 'seed', 'import']);
export const SYSTEM_NAME = 'System';

/** "System" for an import or fixture, null for anything that may be a person. */
export function systemName(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return SYSTEM_NAME;
  return SYSTEM_ACTORS.has(value.trim().toLowerCase()) ? SYSTEM_NAME : null;
}

/**
 * The session when there is one. Outside the signed-in shell (and in tests that render a part
 * alone) useSession throws; names are then not looked up. useSession calls the same hooks
 * whether it throws or not, so the hook order stays the same.
 */
interface Viewer { tenant: string | null; me: string | null; myName: string | null }
function useViewer(): Viewer {
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- useSession runs its one useContext before it can throw, so the order never changes.
    const s: Partial<ReadySession> = useSession();
    return { tenant: s.context?.tenant.tenant_id ?? null, me: s.me?.user_id ?? null, myName: s.me?.display_name ?? null };
  } catch {
    return { tenant: null, me: null, myName: null };
  }
}

// A user id from Cognito (a UUID); anything else (an email, a name typed in a form) is shown as it is.
const SUB = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** tenant|sub → the name (null: asked, no name). Missing: not asked yet. */
const known = new Map<string, string | null>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
const key = (tenant: string, sub: string): string => `${tenant}|${sub}`;
const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = (): number => version;
const changed = (): void => { version += 1; listeners.forEach((l) => { l(); }); };

let queue: { tenant: string; subs: string[] } | null = null;

function ask(tenant: string, subs: readonly string[]): void {
  for (const sub of subs) {
    const k = key(tenant, sub);
    if (asked.has(k)) continue;
    asked.add(k);
    if (queue?.tenant !== tenant || queue.subs.length >= MAX_LOOKUP_IDS) {
      const batch = { tenant, subs: [] as string[] };
      queue = batch;
      setTimeout(() => {
        if (queue === batch) queue = null;
        membersApi.lookup(batch.subs).then(
          (items) => {
            const names = new Map(items.map((m) => [m.user_sub, m.display_name] as const));
            batch.subs.forEach((s) => known.set(key(tenant, s), names.get(s) ?? null));
            changed();
          },
          () => { batch.subs.forEach((s) => known.set(key(tenant, s), null)); changed(); },
        );
      }, 10);
    }
    queue.subs.push(sub);
  }
}

/** The names of these ids that have one, by id. */
export function useNames(ids: readonly (string | null | undefined)[]): ReadonlyMap<string, string> {
  const { tenant } = useViewer();
  const subs = [...new Set(ids.filter((x): x is string => !!x && SUB.test(x)))];
  const wanted = subs.join(',');
  useEffect(() => { if (tenant && wanted) ask(tenant, wanted.split(',')); }, [tenant, wanted]);
  useSyncExternalStore(subscribe, snapshot, snapshot);
  const names = new Map<string, string>();
  if (tenant) subs.forEach((sub) => { const name = known.get(key(tenant, sub)); if (name) names.set(sub, name); });
  return names;
}

/**
 * Who someone is, in words: "System" for an import, the member's name, or the value itself when
 * there is no name yet. The viewer is named like anyone else, never "You" (client review, 16 Dec
 * 2026); until their name is looked up it is the one they signed in with.
 */
export function useWho(): (value: string | null | undefined, names?: ReadonlyMap<string, string>) => string {
  const { me, myName } = useViewer();
  const t = useT();
  return (value, names) => {
    const system = systemName(value);
    if (system) return t(system);
    const v = value ?? '';
    return names?.get(v) ?? (me && v === me ? myName : null) ?? v;
  };
}

/**
 * One person's name, looked up from their id. `name` is the name the response already carries
 * (a `*_name` field); it is used as it is, without a lookup.
 */
export function Person({ id, name }: { id: string | null | undefined; name?: string | null }): ReactElement {
  return <>{usePersonName(id, name)}</>;
}

/** A person's name in plain text, for strings such as "changed … by X". */
export function usePersonName(id: string | null | undefined, name?: string | null): string {
  const names = useNames([name ? null : id]);
  const who = useWho();
  const t = useT();
  if (name) { const system = systemName(name); return system ? t(system) : name; }
  return who(id, names);
}
