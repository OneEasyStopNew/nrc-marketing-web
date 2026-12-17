import type { StudyFileRejected, StudyImportRow, StudySnapshotFull, StudySnapshotWrite, Wording } from '@/api/studies';
import { SAFE_REF } from '@/api/studies';
import type { BadgeVariant } from '@/components/ui/Badge';
import { plainTx, type Tx } from '@/pages/create/tx';

/**
 * Pure rules for adding, editing and importing studies (NRC-73) on Dinesh's API PR #94 (NRC-72).
 * The form keeps text as typed; `toWrite` checks it the way #94 does and builds the request body,
 * so a mistake is shown next to its field before anything is sent.
 */

/** One approved claim or required disclosure row. `key` stays the same across versions; new rows get one. */
export interface WordingRow { key: string; text: string }

export interface StudyForm {
  /** Only when adding: the study reference, the key the import matches on. Empty: the API gives one. */
  externalRef: string;
  title: string;
  protocolNumber: string;
  sponsor: string;
  condition: string;
  eligibility: string;
  minAge: string;
  maxAge: string;
  /** One site per line. */
  sites: string;
  recruitmentStatus: 'recruiting' | 'closed';
  /** YYYY-MM-DD or empty. */
  startsOn: string;
  endsOn: string;
  compensation: string;
  contactUrl: string;
  claims: WordingRow[];
  disclosures: WordingRow[];
  approvedBy: string;
  /** YYYY-MM-DD. */
  approvedOn: string;
}

export type FormErrors = Partial<Record<keyof StudyForm | `claims.${number}` | `disclosures.${number}`, string>>;

export const LIMITS = { eligibility: 1000, sites: 50, claims: 50, disclosures: 20, minAge: 0, maxAge: 120 } as const;

export function emptyForm(today: string): StudyForm {
  return {
    externalRef: '', title: '', protocolNumber: '', sponsor: '', condition: '', eligibility: '', minAge: '', maxAge: '',
    sites: '', recruitmentStatus: 'recruiting', startsOn: '', endsOn: '', compensation: '', contactUrl: '',
    claims: [{ key: 'claim-1', text: '' }], disclosures: [], approvedBy: '', approvedOn: today,
  };
}

const dayOf = (iso: string | null | undefined): string => (iso ? iso.slice(0, 10) : '');

/** The edit form, filled from the latest version. Claim and disclosure keys are kept so their approval history carries on. */
export function formFrom(s: StudySnapshotFull, today: string): StudyForm {
  const f = s.facts;
  const rows = (records: { key: string; text: string }[], texts: string[], prefix: string): WordingRow[] =>
    records.length ? records.map((r) => ({ key: r.key, text: r.text })) : texts.map((text, i) => ({ key: `${prefix}-${i + 1}`, text }));
  return {
    externalRef: s.study_external_ref ?? '',
    title: s.study_title,
    protocolNumber: f.protocol_number ?? '',
    sponsor: f.sponsor ?? '',
    condition: f.condition,
    eligibility: f.eligibility_summary,
    minAge: f.min_age == null ? '' : String(f.min_age),
    maxAge: f.max_age == null ? '' : String(f.max_age),
    sites: f.sites.join('\n'),
    recruitmentStatus: s.recruitment_status,
    startsOn: dayOf(s.recruitment_starts_at),
    endsOn: dayOf(s.recruitment_ends_at),
    compensation: f.compensation_statement ?? '',
    contactUrl: f.contact_url ?? '',
    claims: rows(f.approved_claim_records, f.approved_claims, 'claim'),
    disclosures: rows(f.required_disclosure_records, f.required_disclosures, 'disclosure'),
    // A new version is a new approval: who approved it and when are asked again.
    approvedBy: '',
    approvedOn: today,
  };
}

/** A key for a new row that no other row uses: claim-3, disclosure-2. */
export function nextKey(rows: WordingRow[], prefix: 'claim' | 'disclosure'): string {
  const used = new Set(rows.map((r) => r.key));
  let n = rows.length + 1;
  while (used.has(`${prefix}-${n}`)) n += 1;
  return `${prefix}-${n}`;
}

const sitesOf = (text: string): string[] => text.split(/\r?\n|;/).map((x) => x.trim()).filter(Boolean);
const midnight = (day: string): string => `${day}T00:00:00Z`;

/**
 * The approval time sent for an approval day: midnight UTC of that day, or now when that midnight is
 * still ahead. A day picked in India before 05:30 IST is "today" on screen but tomorrow in UTC, and
 * the API refuses an approved_at in the future (15 Dec 2026, adding a study at 05:20 IST).
 */
export function approvedAtOf(day: string, now: Date = new Date()): string {
  const at = midnight(day);
  return Date.parse(at) > now.getTime() ? now.toISOString() : at;
}
const optional = (v: string): string | null => (v.trim() ? v.trim() : null);

function age(v: string): number | null | 'bad' {
  if (!v.trim()) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= LIMITS.minAge && n <= LIMITS.maxAge ? n : 'bad';
}

/**
 * The request body for a new study or a new version, or the fields to fix. `today` is the viewer's
 * YYYY-MM-DD; an approval date after it is refused, as #94 refuses one in the future.
 */
export function toWrite(f: StudyForm, today: string, t: Tx = plainTx): { body: StudySnapshotWrite & { external_ref?: string | null }; errors: null } | { body: null; errors: FormErrors } {
  const e: FormErrors = {};
  if (f.externalRef.trim() && !SAFE_REF.test(f.externalRef.trim())) e.externalRef = t('Use letters, digits and . _ : / @ - only, starting with a letter or digit.');
  if (!f.title.trim()) e.title = t('Enter the study title.');
  else if (f.title.trim().startsWith('[SYNTHETIC]')) e.title = t('A study added here is a real study: remove [SYNTHETIC].');
  if (!f.condition.trim()) e.condition = t('Enter the condition the study is about.');
  if (!f.eligibility.trim()) e.eligibility = t('Enter the eligibility summary.');
  else if (f.eligibility.trim().length > LIMITS.eligibility) e.eligibility = t('Keep it to {n} characters.', { n: LIMITS.eligibility });
  const min = age(f.minAge);
  const max = age(f.maxAge);
  if (min === 'bad') e.minAge = t('Enter a whole number from 0 to 120.');
  if (max === 'bad') e.maxAge = t('Enter a whole number from 0 to 120.');
  if (typeof min === 'number' && typeof max === 'number' && min > max) e.maxAge = t('The maximum age must not be below the minimum.');
  const sites = sitesOf(f.sites);
  if (!sites.length) e.sites = t('Enter at least one site.');
  else if (sites.length > LIMITS.sites) e.sites = t('At most {n} sites.', { n: LIMITS.sites });
  if (f.startsOn && f.endsOn && f.endsOn <= f.startsOn) e.endsOn = t('The end must be after the start.');
  if (f.contactUrl.trim() && !/^https:\/\/\S+$/.test(f.contactUrl.trim())) e.contactUrl = t('Use a full https:// address.');
  const claims = f.claims.map((r) => ({ ...r, text: r.text.trim() }));
  const disclosures = f.disclosures.map((r) => ({ ...r, text: r.text.trim() }));
  claims.forEach((r, i) => { if (!r.text) e[`claims.${i}`] = t('Enter the claim, or remove the row.'); });
  disclosures.forEach((r, i) => { if (!r.text) e[`disclosures.${i}`] = t('Enter the disclosure, or remove the row.'); });
  if (!claims.length) e.claims = t('Add at least one approved claim.');
  else if (claims.length > LIMITS.claims) e.claims = t('At most {n} claims.', { n: LIMITS.claims });
  if (disclosures.length > LIMITS.disclosures) e.disclosures = t('At most {n} disclosures.', { n: LIMITS.disclosures });
  if (!f.approvedBy.trim()) e.approvedBy = t('Enter who approved these facts: an e-mail address or a record id.');
  else if (!SAFE_REF.test(f.approvedBy.trim())) e.approvedBy = t('Use an e-mail address or a record id, without spaces.');
  if (!f.approvedOn) e.approvedOn = t('Enter the approval date.');
  else if (f.approvedOn > today) e.approvedOn = t('The approval date cannot be in the future.');
  if (Object.keys(e).length) return { body: null, errors: e };
  const wording = (rows: WordingRow[]): Wording[] => rows.map((r) => ({ key: r.key, text: r.text }));
  return {
    errors: null,
    body: {
      ...(f.externalRef.trim() ? { external_ref: f.externalRef.trim() } : {}),
      title: f.title.trim(),
      recruitment_status: f.recruitmentStatus,
      recruitment_starts_at: f.startsOn ? midnight(f.startsOn) : null,
      recruitment_ends_at: f.endsOn ? midnight(f.endsOn) : null,
      language: 'en',
      facts: {
        condition: f.condition.trim(),
        eligibility_summary: f.eligibility.trim(),
        min_age: min as number | null,
        max_age: max as number | null,
        sites,
        approved_claims: wording(claims),
        required_disclosures: wording(disclosures),
        compensation_statement: optional(f.compensation),
        contact_url: optional(f.contactUrl),
        protocol_number: optional(f.protocolNumber),
        sponsor: optional(f.sponsor),
      },
      approved_by: f.approvedBy.trim(),
      approved_at: approvedAtOf(f.approvedOn),
    },
  };
}

/** What a save did, in words. */
export function savedText(r: { result: 'created' | 'new_version' | 'unchanged'; version: number }, title: string, t: Tx = plainTx): string {
  if (r.result === 'created') return t('{title} added as version 1. Creators can pick it on Create post.', { title });
  if (r.result === 'new_version') return t('{title} saved as version {n}. Drafts already made keep the version they were made with.', { title, n: r.version });
  return t('Nothing changed: these are the facts of version {n}, so no new version was saved.', { n: r.version });
}

/** Each row of an import check as a word and a colour. */
export const IMPORT_RESULT: Record<StudyImportRow['result'], { word: string; variant: BadgeVariant }> = {
  created: { word: 'New study', variant: 'done' },
  new_version: { word: 'New version', variant: 'done' },
  unchanged: { word: 'Unchanged', variant: 'neutral' },
  refused: { word: 'Refused', variant: 'blocked' },
};

/** A file refused before any row was checked: which columns, in plain words. */
export function fileRejectedLines(d: StudyFileRejected, t: Tx = plainTx): string[] {
  const out: string[] = [];
  if (d.patient_data_columns.length) out.push(t('Looks like patient data, remove: {cols}.', { cols: d.patient_data_columns.join(', ') }));
  if (d.missing_columns.length) out.push(t('Missing: {cols}.', { cols: d.missing_columns.join(', ') }));
  if (d.unknown_columns.length) out.push(t('Not a study column, remove: {cols}.', { cols: d.unknown_columns.join(', ') }));
  if (d.duplicate_columns.length) out.push(t('Given twice: {cols}.', { cols: d.duplicate_columns.join(', ') }));
  return out;
}

/** The columns an exported studies file may have (docs/studies-from-the-app.md in API #94). */
export const IMPORT_COLUMNS = {
  required: ['external_ref', 'title', 'recruitment_status', 'condition', 'eligibility_summary', 'sites', 'approved_claims'],
  optional: ['required_disclosures', 'language', 'recruitment_starts_at', 'recruitment_ends_at', 'min_age', 'max_age',
    'compensation_statement', 'contact_url', 'protocol_number', 'sponsor', 'source_ref'],
} as const;
