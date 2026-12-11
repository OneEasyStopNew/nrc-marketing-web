import type { ApprovalRead } from '@/api/approvals';
import type { PublicationRead, PublishingControlsRead } from '@/api/publications';
import type { MockCreative, MockJob, MockTextSet, MockValidationRun, MockWorkspace } from './types';

/**
 * In-memory state of the pretend authorization server and API, shared by the
 * simulation identity provider (auth/simulation.ts) and the fake API
 * (mocks/api.ts).
 *
 * Tokens live only as long as the page. Drafts are kept in sessionStorage so a
 * reload restores them, as the real API would; they are dummy data only.
 */
const DRAFTS_KEY = 'nrc.sim.creatives';
const RUNS_KEY = 'nrc.sim.validations';
const WORKSPACE_KEY = 'nrc.sim.workspace';
const JOBS_KEY = 'nrc.sim.jobs';

export const mockServer = {
  /** Issued access token â†’ dummy user id. */
  tokens: new Map<string, string>(),
  /** False after "End session": the next refresh is refused. */
  refreshAllowed: true,
  /** Set by the simulation tools: the next draft write fails with a retryable 503. */
  failNextWrite: false,
  /** Set by the simulation tools: how the next validation run fails. */
  nextValidationFailure: null as null | 'timeout' | 'extraction',
  /** The next image check reads some words with low OCR confidence: NEEDS_REVIEW with one gap a reviewer acknowledges. */
  nextImageLowOcr: false,
  /** The next image check points to two areas of the picture (one read by OCR, one a model estimate), for the boxes over the image. */
  nextImageRegions: false,
  /** NRC-58: GET /channel-accounts lists no account while this is on, so the empty Channel account dropdown can be seen. */
  hideChannelAccounts: false,
  /** NRC-62 (API PR 84): the payment state every ad account read reports; null = the API before PR 84 (no payment field). */
  adAccountPayment: null as null | 'OK' | 'NEAR_CAP' | 'PAYMENT_FAILED',
  /** Set by the simulation tools: how the next image requests are answered, one entry per request. */
  nextImageLinks: [] as ('expired' | 'unavailable' | 'other-organisation')[],
  /** Create requests already handled: `${tenant}:${Idempotency-Key}` â†’ payload and the draft it made. */
  idempotency: new Map<string, { payload: string; id: string }>(),
  /** Post review decisions (NRC-12) by `${tenant}:${creative}`, oldest first; each keeps its Idempotency-Key and payload so a retry replays it. */
  decisions: new Map<string, { key: string; payload: string; approval: ApprovalRead }[]>(),
  /** Approvals seeded from PUBLISH_SIM, so each is made once per tenant and post. */
  seededApprovals: new Set<string>(),
  /** Publications (NRC-14) by tenant, newest first; each keeps the Idempotency-Key and payload that made it so a retry replays it. */
  publications: new Map<string, { key: string | null; payload: string | null; pub: PublicationRead }[]>(),
  /** Publication batches (NRC-68, API PR #93) by `${tenant}:${batch_id}`; each keeps its Idempotency-Key and payload so a retry replays it. */
  /** The image lists of multi-image posts (NRC-32, API PR #100) by `${tenant}:${creative_id}:${version}`. */
  mediaItems: new Map<string, { creative_id: string; creative_version: number; revision: number; asset_ids: string[]; set_by: string | null; set_at: string | null }>(),
  batches: new Map<string, { key: string; payload: string; batch_id: string; creative_id: string; creative_version: number; approval_id: string; created_by: string; created_at: string; accounts: string[] }>(),
  /** The tenant's publishing pause by tenant. */
  publishingPause: new Map<string, Pick<PublishingControlsRead, 'tenant_paused' | 'reason' | 'changed_by' | 'changed_at'>>(),

  issueToken(userId: string): string {
    const token = `sim.${crypto.randomUUID()}`;
    this.tokens.set(token, userId);
    return token;
  },
  revokeToken(token: string | null): void {
    if (token) this.tokens.delete(token);
  },
  userFor(token: string): string | undefined {
    return this.tokens.get(token);
  },

  /** All stored drafts, seeded from data.ts on first use in this tab. */
  creatives(seed: MockCreative[]): Map<string, MockCreative> {
    if (!creatives) {
      let stored: MockCreative[] | null = null;
      // Written only by saveCreatives() in this tab (simulation, development only).
      try { stored = JSON.parse(sessionStorage.getItem(DRAFTS_KEY) ?? 'null') as MockCreative[] | null; } catch { /* start from the seed */ }
      creatives = new Map((stored ?? structuredClone(seed)).map((c) => [c.id, c]));
    }
    return creatives;
  },
  saveCreatives(): void {
    if (!creatives) return;
    try { sessionStorage.setItem(DRAFTS_KEY, JSON.stringify([...creatives.values()])); } catch { /* storage blocked */ }
  },

  /** Validation runs by id, seeded from data.ts; kept across reloads like drafts. */
  runs(seed: MockValidationRun[]): Map<string, MockValidationRun> {
    if (!runs) {
      let stored: MockValidationRun[] | null = null;
      // Written only by saveRuns() in this tab (simulation, development only).
      try { stored = JSON.parse(sessionStorage.getItem(RUNS_KEY) ?? 'null') as MockValidationRun[] | null; } catch { /* start from the seed */ }
      runs = new Map((stored ?? structuredClone(seed)).map((r) => [r.final.validation_run_id, r]));
    }
    return runs;
  },
  saveRuns(): void {
    if (!runs) return;
    try { sessionStorage.setItem(RUNS_KEY, JSON.stringify([...runs.values()])); } catch { /* storage blocked */ }
  },

  /** One-click text checks by id (NRC-7 text sets), kept across reloads like runs. */
  textSets(): Map<string, MockTextSet> {
    if (!textSets) {
      let stored: MockTextSet[] | null = null;
      // Written only by saveTextSets() in this tab (simulation, development only).
      try { stored = JSON.parse(sessionStorage.getItem(TEXT_SETS_KEY) ?? 'null') as MockTextSet[] | null; } catch { /* start empty */ }
      textSets = new Map((stored ?? []).map((t) => [t.text_set_id, t]));
    }
    return textSets;
  },
  saveTextSets(): void {
    if (!textSets) return;
    try { sessionStorage.setItem(TEXT_SETS_KEY, JSON.stringify([...textSets.values()])); } catch { /* storage blocked */ }
  },

  /** Generation jobs by id, kept across reloads so a reload follows the same job. */
  jobs(): Map<string, MockJob> {
    if (!jobs) {
      let stored: MockJob[] | null = null;
      // Written only by saveJobs() in this tab (simulation, development only).
      try { stored = JSON.parse(sessionStorage.getItem(JOBS_KEY) ?? 'null') as MockJob[] | null; } catch { /* start empty */ }
      jobs = new Map((stored ?? []).map((j) => [j.job_id, j]));
    }
    return jobs;
  },
  saveJobs(): void {
    if (!jobs) return;
    try { sessionStorage.setItem(JOBS_KEY, JSON.stringify([...jobs.values()])); } catch { /* storage blocked */ }
  },
};


/** Media, rules, approvals, accounts, publications and team per tenant, seeded from data.ts. */
export function workspaceFor(tenantId: string, seed: Record<string, MockWorkspace>): MockWorkspace {
  if (!workspaces) {
    // Written only by this module in this tab (simulation, development only).
    try { workspaces = JSON.parse(sessionStorage.getItem(WORKSPACE_KEY) ?? 'null') as Record<string, MockWorkspace> | null; } catch { /* start from the seed */ }
    workspaces ??= {};
  }
  workspaces[tenantId] ??= structuredClone(seed[tenantId] ?? { media: [], rules: [], approvals: [], accounts: [], publications: [], members: [], activity: [] });
  return workspaces[tenantId];
}
export function saveWorkspaces(): void {
  if (!workspaces) return;
  const text = JSON.stringify(workspaces);
  try { sessionStorage.setItem(WORKSPACE_KEY, text); } catch { /* storage blocked */ }
  workspaceTabs?.postMessage(text);
}

/**
 * The other tabs of this browser see a change made here, as two people would on one server, so
 * two tabs can show a post going stale under the other (PR #34). Simulation, development only;
 * the message is this module's own JSON, read only by this module.
 */
const workspaceTabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(WORKSPACE_KEY);
workspaceTabs?.addEventListener('message', (e: MessageEvent<string>) => {
  try {
    workspaces = JSON.parse(e.data) as Record<string, MockWorkspace>;
    sessionStorage.setItem(WORKSPACE_KEY, e.data);
  } catch { /* keep this tab's copy */ }
});
// Under Node (unit tests) an open channel would keep the run alive.
(workspaceTabs as { unref?: () => void } | null)?.unref?.();

let workspaces: Record<string, MockWorkspace> | null = null;
let creatives: Map<string, MockCreative> | null = null;
let runs: Map<string, MockValidationRun> | null = null;
let jobs: Map<string, MockJob> | null = null;
let textSets: Map<string, MockTextSet> | null = null;
const TEXT_SETS_KEY = 'nrc.sim.text-sets';
