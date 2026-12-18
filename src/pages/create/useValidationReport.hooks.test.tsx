// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http as mock, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { configureHttp } from '@/api/http';
import { validationReportFileName } from '@/pages/validation/report';
import { ValidationRunRead } from '@/api/schemas.gen';
import { useValidationReport, type ReportPreview } from './useValidationReport';

/**
 * The report download against a fake API (MSW): stale-preview refusals, the
 * error notices, the double-click guard, leaving the page mid-request, and the
 * file that is saved. The HTML itself is covered in report.test.ts.
 */

const BASE = 'http://api.test/v1/marketing';
const CREATIVE_ID = 'cccccccc-0000-4000-8000-000000000001';
const STUDY_ID = 'ssssssss-0000-4000-8000-000000000001';
const RUN_ID = 'rrrrrrrr-0000-4000-8000-000000000001';
const OTHER_RUN_ID = 'rrrrrrrr-0000-4000-8000-000000000002';
const ASSET_ID = 'aaaaaaaa-0000-4000-8000-000000000001';
const VERSION = 3;

const h = vi.hoisted(() => ({ toast: vi.fn<(title: string, tone: string, detail?: string) => void>(), mode: { value: 'cognito' } }));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ toast: h.toast, apiError: vi.fn() }) }));
vi.mock('@/auth/AuthProvider', () => ({
  useAuth: () => ({ mode: h.mode.value }),
  useSession: () => ({
    context: {
      tenant: { tenant_id: 'tenant-1', name: 'Synthetic Org' },
      studies: [{ study_id: STUDY_ID, study_title: 'Synthetic study title' }],
    },
  }),
}));

const summary = (patch: Record<string, unknown> = {}) => ({
  validation_run_id: RUN_ID,
  input_kind: 'text',
  creative_version: VERSION,
  state: 'SUCCEEDED',
  outcome: 'FAIL',
  is_current: true,
  evaluated_at: '2026-11-12T10:15:42Z',
  ...patch,
});

const creativeBody = (patch: Record<string, unknown> = {}) => ({
  id: CREATIVE_ID,
  study_id: STUDY_ID,
  version: VERSION,
  original_prompt: 'Synthetic prompt',
  current_prompt: 'Synthetic prompt',
  caption: null,
  headline: null, call_to_action: null, destination_url: null, site: null, audience: null, visual_instructions: null, image_text: null,
  language: 'en',
  channel: 'facebook',
  post_format: 'feed_image',
  study_snapshot_id: 'snap-0001',
  study_snapshot_version: 2,
  asset_id: ASSET_ID,
  created_by: 'user-1',
  created_at: '2026-11-12T09:00:00Z',
  updated_at: '2026-11-12T09:30:00Z',
  validation_runs: [summary()],
  ...patch,
});

const runBody = (patch: Record<string, unknown> = {}) => ({
  validation_run_id: RUN_ID,
  input_kind: 'text',
  creative_version: VERSION,
  state: 'SUCCEEDED',
  outcome: 'FAIL',
  is_current: true,
  evaluated_at: '2026-11-12T10:15:42Z',
  job_id: 'job-0001',
  input_hash: 'hash-0001',
  asset_id: null,
  study_snapshot_version: 2,
  policy_bundle_version: 1,
  gates: [{ gate: 'policy', outcome: 'FAIL' }],
  rule_results: [{ rule_id: 'RULE-A', rule_version: 1, mandatory: true, result: 'FAIL', reason: 'Synthetic reason A' }],
  findings: [
    {
      rule_id: 'RULE-A',
      rule_version: 1,
      severity: 'critical',
      explanation: 'Synthetic finding explanation',
      source: { source_id: 'SRC-1', clause: 'Clause 4.2' },
      needs_human_decision: true,
    },
  ],
  coverage_gaps: [{ rule_id: null, reason: 'Synthetic coverage gap reason' }],
  ...patch,
});

const PREVIEW: ReportPreview = {
  creativeId: CREATIVE_ID,
  version: VERSION,
  runId: RUN_ID,
  asset: { id: ASSET_ID, checksumSha256: null },
  partRunIds: [],
};

let creativeReads = 0;
let runReads = 0;
const blobs: Blob[] = [];
const fileNames: string[] = [];
const server = setupServer();

/** Same idea as useGeneration.hooks.test.tsx: keep jsdom's AbortSignal out of Node's fetch. */
/** jsdom gives the abort reason as a DOMException; anything else becomes one, so rejections are always Errors. */
const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError');

const fetchHonouringJsdomSignal: typeof fetch = (input, init) => {
  const { signal, ...rest } = init ?? {};
  return new Promise<Response>((resolve, reject) => {
    if (signal?.aborted) return reject(abortReason(signal));
    signal?.addEventListener('abort', () => reject(abortReason(signal)));
    fetch(input, rest).then(resolve, reject);
  });
};

function readBlob(blob: Blob): Promise<string> {
  return blob.text();
}

/** Answers the two reads the download makes. */
function api(opts: { creative?: () => Response | Promise<Response>; run?: () => Response | Promise<Response> } = {}) {
  server.use(
    mock.get(`${BASE}/creatives/:id`, () => {
      creativeReads += 1;
      return opts.creative ? opts.creative() : HttpResponse.json(creativeBody(), { headers: { ETag: `"${VERSION}"` } });
    }),
    mock.get(`${BASE}/validations/:id`, () => {
      runReads += 1;
      return opts.run ? opts.run() : HttpResponse.json(runBody());
    }),
  );
}
const refuse = (status: number) => () => HttpResponse.json({ code: 'X', message: 'Synthetic server message' }, { status });

function setup(preview: ReportPreview = PREVIEW) {
  return renderHook(() => useValidationReport(preview));
}
const run = (r: ReturnType<typeof setup>) => act(() => r.result.current.download());

const STALE_ARGS = ['The draft changed while the report was prepared', 'waiting', 'Refresh the preview and download the report again.'];

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
  configureHttp({ baseUrl: BASE, fetch: fetchHonouringJsdomSignal });
});
beforeEach(() => {
  creativeReads = 0;
  runReads = 0;
  blobs.length = 0;
  fileNames.length = 0;
  h.toast.mockReset();
  h.mode.value = 'cognito';
  // jsdom has no object URLs.
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: vi.fn((b: Blob) => {
      blobs.push(b);
      return 'blob:synthetic';
    }),
  });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, writable: true, value: vi.fn() });
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    fileNames.push(this.download);
  });
});
afterEach(() => {
  server.resetHandlers();
  vi.restoreAllMocks();
});
afterAll(() => server.close());

describe('useValidationReport', () => {
  it('downloads the current result once and says so', async () => {
    api();
    const r = setup();
    await run(r);
    expect(blobs).toHaveLength(1);
    expect(blobs[0].type).toBe('text/html;charset=utf-8');
    const text = await readBlob(blobs[0]);
    for (const expected of [
      'FAIL',
      'Synthetic finding explanation',
      'Synthetic coverage gap reason',
      'Synthetic Org',
      'Synthetic study title',
    ]) {
      expect(text).toContain(expected);
    }
    expect(text).not.toContain('Historical result');
    expect(fileNames).toEqual([
      validationReportFileName({
        creative: { id: CREATIVE_ID, version: VERSION, studySnapshotVersion: 2 },
        run: { ...ValidationRunRead.parse(runBody()), input_kind: 'text' },
      }),
    ]);
    expect(h.toast).toHaveBeenCalledOnce();
    expect(h.toast).toHaveBeenCalledWith(
      `Validation report for version ${VERSION} downloaded`,
      'done',
      'It is a draft for review, not an approval.',
    );
    expect(r.result.current.downloading).toBe(false);
  });

  it('labels a result that is not current as historical', async () => {
    api({
      creative: () => HttpResponse.json(creativeBody({ validation_runs: [summary({ is_current: false })] })),
      run: () => HttpResponse.json(runBody({ is_current: false })),
    });
    const r = setup();
    await run(r);
    expect(blobs).toHaveLength(1);
    expect(await readBlob(blobs[0])).toContain('Historical result');
    expect(h.toast).toHaveBeenCalledWith(
      `Historical validation report for version ${VERSION} downloaded`,
      'waiting',
      'It is not the current result. Validate again for the current version.',
    );
  });

  it('adds the simulation label in a simulation build', async () => {
    h.mode.value = 'simulation';
    api();
    await run(setup());
    expect(await readBlob(blobs[0])).toContain('Simulation: synthetic data');
  });

  describe('refuses when the preview is out of date', () => {
    it('creative version changed: no run is read', async () => {
      api({ creative: () => HttpResponse.json(creativeBody({ version: VERSION + 1 })) });
      await run(setup());
      expect(runReads).toBe(0);
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    it('an image check of another image', async () => {
      api({ run: () => HttpResponse.json(runBody({ input_kind: 'image', asset_id: 'aaaaaaaa-0000-4000-8000-000000000002' })) });
      await run(setup());
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    it('the draft now lists a different latest run', async () => {
      api({ creative: () => HttpResponse.json(creativeBody({ validation_runs: [summary({ validation_run_id: OTHER_RUN_ID })] })) });
      await run(setup());
      expect(runReads).toBe(0);
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    it('image differs from the preview', async () => {
      api({ creative: () => HttpResponse.json(creativeBody({ asset_id: 'aaaaaaaa-0000-4000-8000-000000000002' })) });
      await run(setup());
      expect(runReads).toBe(0);
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    it('creative answers 412', async () => {
      api({ creative: refuse(412) });
      await run(setup());
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });
  });

  it('uses the run and image the preview found when the draft lists neither (review package or this tab)', async () => {
    api({ creative: () => HttpResponse.json(creativeBody({ validation_runs: [], asset_id: null })) });
    const r = setup();
    await run(r);
    expect(runReads).toBe(1);
    expect(blobs).toHaveLength(1);
    expect(h.toast).toHaveBeenCalledWith(
      `Validation report for version ${VERSION} downloaded`,
      'done',
      'It is a draft for review, not an approval.',
    );
  });

  // Staging, 17 Dec 2026 (draft 30acc8b8 v1): the preview's run was the passed brief and the
  // caption had failed; the report said PASS. Every current part is read and put in the file.
  describe('a version checked in several parts', () => {
    const CAPTION_RUN_ID = OTHER_RUN_ID;
    const IMAGE_RUN_ID = 'rrrrrrrr-0000-4000-8000-000000000003';
    const passedRun = { outcome: 'PASS', gates: [], rule_results: [], findings: [], coverage_gaps: [] };
    const runsById: Record<string, Record<string, unknown>> = {
      [RUN_ID]: runBody({ ...passedRun, input_kind: 'brief' }),
      [CAPTION_RUN_ID]: runBody({ validation_run_id: CAPTION_RUN_ID, input_kind: 'text' }),
      [IMAGE_RUN_ID]: runBody({ ...passedRun, validation_run_id: IMAGE_RUN_ID, input_kind: 'image', asset_id: ASSET_ID }),
    };
    const CAPTION_B_RUN_ID = 'rrrrrrrr-0000-4000-8000-000000000004';
    const parts = [
      summary({ input_kind: 'brief', outcome: 'PASS' }),
      summary({ validation_run_id: CAPTION_RUN_ID, input_kind: 'text', outcome: 'FAIL' }),
      summary({ validation_run_id: IMAGE_RUN_ID, input_kind: 'image', outcome: 'PASS' }),
    ];
    // The preview shows the brief as its run, and the caption and image as the other parts.
    const PARTS_PREVIEW: ReportPreview = { ...PREVIEW, partRunIds: [CAPTION_RUN_ID, IMAGE_RUN_ID] };
    const partsSetup = (preview: ReportPreview = PARTS_PREVIEW) => setup(preview);

    function partsApi(
      patchRun: (id: string, body: Record<string, unknown>) => Record<string, unknown> = (_, b) => b,
      draftParts: Record<string, unknown>[] = parts,
    ) {
      server.use(
        mock.get(`${BASE}/creatives/:id`, () => {
          creativeReads += 1;
          return HttpResponse.json(creativeBody({ validation_runs: draftParts }));
        }),
        mock.get(`${BASE}/validations/:id`, ({ params }) => {
          runReads += 1;
          const id = String(params.id);
          return HttpResponse.json(patchRun(id, runsById[id]));
        }),
      );
    }

    /** Like partsApi, but the caption read waits until `release` is called. */
    function heldCaptionApi() {
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      server.use(
        mock.get(`${BASE}/creatives/:id`, () => {
          creativeReads += 1;
          return HttpResponse.json(creativeBody({ validation_runs: parts }));
        }),
        mock.get(`${BASE}/validations/:id`, async ({ params }) => {
          runReads += 1;
          const id = String(params.id);
          if (id === CAPTION_RUN_ID) await gate;
          return HttpResponse.json(runsById[id]);
        }),
      );
      return () => release();
    }

    /** Starts a download that waits on the caption read, re-renders with `next`, then lets the caption answer. */
    async function changeWhileCaptionPending(next: ReportPreview) {
      const release = heldCaptionApi();
      const r = renderHook((p: ReportPreview) => useValidationReport(p), { initialProps: PARTS_PREVIEW });
      let pending: Promise<void> = Promise.resolve();
      act(() => {
        pending = r.result.current.download();
      });
      await waitFor(() => expect(runReads).toBe(3));
      r.rerender(next);
      release();
      await act(async () => {
        await pending;
      });
      return r;
    }

    it('a failed caption makes the report FAIL and keeps its findings, even when the preview run passed', async () => {
      partsApi();
      await run(partsSetup());
      expect(runReads).toBe(3);
      expect(blobs).toHaveLength(1);
      const text = await readBlob(blobs[0]);
      expect(text).toContain('<p class="outcome"><strong>FAIL</strong> Failed</p>');
      for (const part of ['Part: Brief', 'Part: Caption', 'Part: Image']) expect(text).toContain(part);
      expect(text.slice(text.indexOf('Part: Caption'))).toContain('Synthetic finding explanation');
    });

    it('waits while another part is still running', async () => {
      partsApi((id, body) => (id === IMAGE_RUN_ID ? { ...body, state: 'RUNNING', outcome: null, evaluated_at: null } : body));
      await run(partsSetup());
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith('The validation is still running', 'waiting', 'Download the report once it has finished.');
    });

    it('refuses when another part is no longer current', async () => {
      partsApi((id, body) => (id === CAPTION_RUN_ID ? { ...body, is_current: false } : body));
      await run(partsSetup());
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    it('refuses when the image part checked another image', async () => {
      partsApi((id, body) => (id === IMAGE_RUN_ID ? { ...body, asset_id: 'aaaaaaaa-0000-4000-8000-000000000002' } : body));
      await run(partsSetup());
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    it('refuses when a part answers with another run than the one asked for', async () => {
      partsApi((id, body) => (id === CAPTION_RUN_ID ? { ...body, validation_run_id: 'rrrrrrrr-0000-4000-8000-000000000009' } : body));
      await run(partsSetup());
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    // The draft on the server no longer names the parts the preview shows: refused before any part is read.
    it.each([
      ['a part was replaced (caption A is now caption B)', [parts[0], summary({ validation_run_id: CAPTION_B_RUN_ID, input_kind: 'text' }), parts[2]]],
      ['a part was added (text on the image)', [...parts, summary({ validation_run_id: 'rrrrrrrr-0000-4000-8000-000000000005', input_kind: 'image_text' })]],
      ['a part was dropped (the image check)', parts.slice(0, 2)],
    ])('refuses when %s since the preview read the draft', async (_, draftParts) => {
      partsApi(undefined, draftParts);
      await run(partsSetup());
      expect(runReads).toBe(1);
      expect(blobs).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
    });

    // Vishnu, PR #69 (two reviews): the preview changed on the same page while the caption read was pending.
    // Every field of what the preview shows is covered, the replaced caption with brief, version and image kept.
    it.each<[string, ReportPreview]>([
      ['the caption is replaced on the same version (A passes, B fails)', { ...PARTS_PREVIEW, partRunIds: [CAPTION_B_RUN_ID, IMAGE_RUN_ID] }],
      ['a part is added', { ...PARTS_PREVIEW, partRunIds: [CAPTION_RUN_ID, IMAGE_RUN_ID, 'rrrrrrrr-0000-4000-8000-000000000005'] }],
      ['a part is dropped', { ...PARTS_PREVIEW, partRunIds: [CAPTION_RUN_ID] }],
      ['the version changes', { ...PARTS_PREVIEW, version: VERSION + 1 }],
      ['the main run changes', { ...PARTS_PREVIEW, runId: 'rrrrrrrr-0000-4000-8000-000000000006' }],
      ['the image changes', { ...PARTS_PREVIEW, asset: { id: 'aaaaaaaa-0000-4000-8000-000000000002', checksumSha256: null } }],
      ['the draft changes', { ...PARTS_PREVIEW, creativeId: 'cccccccc-0000-4000-8000-000000000002' }],
    ])('when %s while a part is pending: the refresh notice, no file, and the button is free', async (_, next) => {
      const r = await changeWhileCaptionPending(next);
      expect(blobs).toHaveLength(0);
      expect(fileNames).toHaveLength(0);
      expect(h.toast).toHaveBeenCalledOnce();
      expect(h.toast).toHaveBeenCalledWith(...STALE_ARGS);
      expect(r.result.current.downloading).toBe(false);
    });

    it('a re-render that shows the same thing (the image checksum arrives) is not a change', async () => {
      const r = await changeWhileCaptionPending({ ...PARTS_PREVIEW, asset: { id: ASSET_ID, checksumSha256: 'synthetic-sha' } });
      expect(blobs).toHaveLength(1);
      expect(h.toast).toHaveBeenCalledWith(`Validation report for version ${VERSION} downloaded`, 'done', 'It is a draft for review, not an approval.');
      expect(r.result.current.downloading).toBe(false);
    });

    it('after the refresh notice, a new download for what the preview now shows works', async () => {
      const r = await changeWhileCaptionPending({ ...PARTS_PREVIEW, partRunIds: [CAPTION_B_RUN_ID, IMAGE_RUN_ID] });
      expect(blobs).toHaveLength(0);
      h.toast.mockReset();
      // The preview is back on what the server names (caption A), and the reads answer at once.
      partsApi();
      r.rerender(PARTS_PREVIEW);
      await act(() => r.result.current.download());
      expect(blobs).toHaveLength(1);
      expect(h.toast).toHaveBeenCalledWith(`Validation report for version ${VERSION} downloaded`, 'done', 'It is a draft for review, not an approval.');
    });

    it('a historical report stays about its own run: newer parts are not read', async () => {
      server.use(
        mock.get(`${BASE}/creatives/:id`, () => HttpResponse.json(creativeBody({ validation_runs: [summary({ is_current: false }), ...parts.slice(1)] }))),
        mock.get(`${BASE}/validations/:id`, () => {
          runReads += 1;
          return HttpResponse.json(runBody({ is_current: false }));
        }),
      );
      await run(setup());
      expect(runReads).toBe(1);
      expect(await readBlob(blobs[0])).not.toContain('Parts checked');
    });
  });

  it('waits for a run that is still running', async () => {
    api({
      creative: () => HttpResponse.json(creativeBody({ validation_runs: [summary({ state: 'RUNNING', outcome: null })] })),
      run: () => HttpResponse.json(runBody({ state: 'RUNNING', outcome: null, evaluated_at: null })),
    });
    await run(setup());
    expect(blobs).toHaveLength(0);
    expect(h.toast).toHaveBeenCalledWith('The validation is still running', 'waiting', 'Download the report once it has finished.');
  });

  it('says so when the draft has no validation', async () => {
    api({ creative: () => HttpResponse.json(creativeBody({ validation_runs: [] })) });
    await run(setup({ ...PREVIEW, runId: undefined }));
    expect(creativeReads).toBe(0);
    expect(runReads).toBe(0);
    expect(blobs).toHaveLength(0);
    expect(h.toast).toHaveBeenCalledWith('There is no validation result to report', 'waiting', 'Validate the draft first.');
  });

  describe('errors', () => {
    it('501 means not built yet', async () => {
      api({ run: refuse(501) });
      await run(setup());
      expect(h.toast).toHaveBeenCalledWith(
        'The validation report is not available yet',
        'waiting',
        'Validation results are not connected in this build.',
      );
      expect(blobs).toHaveLength(0);
    });

    it.each([403, 404])('%i means not available to this user', async (status) => {
      api({ run: refuse(status) });
      await run(setup());
      expect(h.toast).toHaveBeenCalledWith(
        'This validation result is not available to you',
        'blocked',
        'It does not exist, or it is not available to you in this organisation.',
      );
      expect(blobs).toHaveLength(0);
    });

    it('a lost connection asks to try again', async () => {
      api({ run: () => HttpResponse.error() });
      const r = setup();
      await run(r);
      expect(h.toast).toHaveBeenCalledWith('The validation report could not be downloaded', 'blocked', 'Try again in a moment.');
      expect(blobs).toHaveLength(0);
      expect(r.result.current.downloading).toBe(false);
    });

    it('a draft read that times out asks to try again and frees the button', async () => {
      // AbortSignal.timeout is not driven by fake timers, so the timeout is made to have fired already.
      const timeout = vi
        .spyOn(AbortSignal, 'timeout')
        .mockImplementation(() => AbortSignal.abort(new DOMException('Synthetic timeout', 'TimeoutError')));
      api();
      const r = setup();
      await run(r);
      expect(h.toast).toHaveBeenCalledWith('The validation report could not be downloaded', 'blocked', 'Try again in a moment.');
      expect(runReads).toBe(0);
      expect(blobs).toHaveLength(0);
      expect(r.result.current.downloading).toBe(false);
      // A second click is not swallowed by a stuck in-flight guard.
      timeout.mockRestore();
      await run(r);
      expect(blobs).toHaveLength(1);
    });

    it('an unexpected failure shows a message and does not reject', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {
        throw new TypeError('Synthetic failure');
      });
      api();
      const r = setup();
      let rejected = false;
      try {
        await run(r);
      } catch {
        rejected = true;
      }
      expect(rejected).toBe(false);
      expect(h.toast).toHaveBeenCalledWith('The validation report could not be downloaded', 'blocked', 'Try again in a moment.');
      expect(r.result.current.downloading).toBe(false);
    });

    it('an unreadable result shows a generic message, never the body', async () => {
      api({ run: () => HttpResponse.json(runBody({ outcome: 'PASS_SECRET_BODY_TEXT' })) });
      await run(setup());
      expect(h.toast).toHaveBeenCalledOnce();
      const [title, tone, detail] = h.toast.mock.calls[0];
      expect(title).toBe('The validation report could not be downloaded');
      expect(tone).toBe('blocked');
      expect(String(detail)).not.toContain('PASS_SECRET_BODY_TEXT');
      expect(blobs).toHaveLength(0);
    });
  });

  it('reads once for a double click', async () => {
    api();
    const r = setup();
    await act(async () => {
      await Promise.all([r.result.current.download(), r.result.current.download()]);
    });
    expect(creativeReads).toBe(1);
    expect(blobs).toHaveLength(1);
    expect(h.toast).toHaveBeenCalledOnce();
  });

  it('stays silent when the page is left mid-request', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    api({
      run: async () => {
        await gate;
        return HttpResponse.json(runBody());
      },
    });
    const r = setup();
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = r.result.current.download();
    });
    await waitFor(() => expect(runReads).toBe(1));
    r.unmount();
    release();
    await pending;
    expect(h.toast).not.toHaveBeenCalled();
    expect(blobs).toHaveLength(0);
    expect(fileNames).toHaveLength(0);
    expect(consoleError).not.toHaveBeenCalled();
  });
});
