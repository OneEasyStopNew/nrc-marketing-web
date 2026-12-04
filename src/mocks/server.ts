import type { ApprovalRead } from '@/api/approvals';
import type { PublicationRead, PublishingControlsRead } from '@/api/publications';
import type { MockAiFix, MockClientCheck, MockClientMedia, MockClientPost, MockCreative, MockJob, MockTextSet, MockValidationRun, MockWorkspace } from './types';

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

  /** Client posts, their uploaded files and their checks (NRC-41), kept across reloads. */
  client(): ClientStore {
    if (!client) {
      let stored: SavedClientStore | null = null;
      // Written only by saveClient() in this tab (simulation, development only).
      try { stored = JSON.parse(sessionStorage.getItem(CLIENT_KEY) ?? 'null') as SavedClientStore | null; } catch { /* start empty */ }
      client = {
        posts: new Map((stored?.posts ?? []).map((p) => [p.id, p])),
        media: new Map((stored?.media ?? []).map((m) => [m.asset_id, m])),
        checks: new Map((stored?.checks ?? []).map((c) => [c.final.check_id, c])),
        fixes: new Map((stored?.fixes ?? []).map((x) => [x.fix_id, x])),
      };
    }
    return client;
  },
  saveClient(): void {
    if (!client) return;
    const saved: SavedClientStore = { posts: [...client.posts.values()], media: [...client.media.values()], checks: [...client.checks.values()], fixes: [...client.fixes.values()] };
    try { sessionStorage.setItem(CLIENT_KEY, JSON.stringify(saved)); } catch { /* storage blocked */ }
  },
};

const CLIENT_KEY = 'nrc.sim.client-posts';
interface ClientStore {
  posts: Map<string, MockClientPost>;
  media: Map<string, MockClientMedia>;
  checks: Map<string, MockClientCheck>;
  fixes: Map<string, MockAiFix>;
}
interface SavedClientStore { posts: MockClientPost[]; media: MockClientMedia[]; checks: MockClientCheck[]; fixes?: MockAiFix[] }
let client: ClientStore | null = null;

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
  try { sessionStorage.setItem(WORKSPACE_KEY, JSON.stringify(workspaces)); } catch { /* storage blocked */ }
}

let workspaces: Record<string, MockWorkspace> | null = null;
let creatives: Map<string, MockCreative> | null = null;
let runs: Map<string, MockValidationRun> | null = null;
let jobs: Map<string, MockJob> | null = null;
let textSets: Map<string, MockTextSet> | null = null;
const TEXT_SETS_KEY = 'nrc.sim.text-sets';
