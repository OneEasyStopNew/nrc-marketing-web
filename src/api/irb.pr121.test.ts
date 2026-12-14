import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as S from './schemas.gen';
import { ApprovalSchema, HistorySchema, ManifestSchema } from './approvals';
import { TextSetRead } from './textSets';
import { ContextWireSchema, MeWireSchema } from './session';
import approvals from './__fixtures__/pr121.approvals.json';
import d1 from './__fixtures__/pr121.d1.json';
import nrc7 from './__fixtures__/pr121.nrc7.json';
import textSets from './__fixtures__/pr121.nrc7-text-sets.json';
import nrc8 from './__fixtures__/pr121.nrc8.json';
import studiesSearch from './__fixtures__/pr121.studies_search.json';

/**
 * "Needs IRB" (NRC-66) against Firoz's API #121 (NRC-67, head 0dc4306): its own example files,
 * copied unchanged from contracts/examples. Every sample this app has a schema for must still read.
 */
interface Example { schema: string; body: unknown }
const samples = (file: Record<string, unknown>): [string, Example][] =>
  Object.entries(file).filter((e): e is [string, Example] => typeof e[1] === 'object' && e[1] !== null && 'schema' in e[1]);
/** Where the app reads a response through its own reader (defaults for older APIs), the test does too. */
const APP_READERS: Record<string, z.ZodTypeAny> = { TextSetRead, ApprovalManifestRead: ManifestSchema, ApprovalRead: ApprovalSchema, ApprovalHistory: HistorySchema, MeRead: MeWireSchema, ContextRead: ContextWireSchema };
/**
 * has_image comes with API #95 (NRC-14 text posts); #121's samples were written before it, so a
 * post format without it is given the answer #95 would send: a text post has no image.
 */
const withHasImage = (body: unknown): unknown => {
  const b = body as { post_formats?: { post_format: string; has_image?: boolean }[] };
  return Array.isArray(b?.post_formats) ? { ...b, post_formats: b.post_formats.map((f) => ({ has_image: f.post_format !== 'text', ...f })) } : body;
};
const schemaOf = (name: string): z.ZodTypeAny | undefined => (S as unknown as Record<string, z.ZodTypeAny>)[name];

describe('API #121 examples (NRC-67)', () => {
  const files = { approvals, d1, nrc7, 'nrc7-text-sets': textSets, nrc8, studies_search: studiesSearch };
  for (const [file, data] of Object.entries(files)) {
    it(`reads every ${file}.json sample this app has a schema for`, () => {
      const read = samples(data).filter(([, e]) => schemaOf(e.schema));
      for (const [key, e] of read) {
        const schema = APP_READERS[e.schema] ?? schemaOf(e.schema)!;
        const r = schema.safeParse(e.schema === 'PlatformCapabilities' ? withHasImage(e.body) : e.body);
        expect(r.success, `${file}.${key} (${e.schema}): ${r.success ? '' : JSON.stringify(r.error.issues.slice(0, 2))}`).toBe(true);
      }
    });
  }

  it('reads the flagged text run: Needs IRB, with the words, the rule and where they are', () => {
    const run = S.ValidationRunRead.parse(nrc7.validation_run_pass_irb_flag.body);
    expect(run.outcome).toBe('PASS');
    expect(run.irb_flag).toEqual({
      needed: true, reasons: ['TERM_FOUND'],
      terms: [{ text: 'Zorvelex', span: { start: 14, end: 22 }, source: 'BUNDLE_RULE', rule_id: 'IRB-01', rule_version: 1 }],
    });
  });

  it('keeps a null flag as "not checked", on runs, text sets and the manifest', () => {
    const runs = samples(nrc7).filter(([, e]) => e.schema === 'ValidationRunRead').map(([, e]) => S.ValidationRunRead.parse(e.body));
    expect(runs.some((r) => r.irb_flag === null)).toBe(true);
    const sets = samples(textSets).filter(([, e]) => e.schema === 'TextSetRead').map(([, e]) => TextSetRead.parse(e.body));
    expect(sets.length).toBeGreaterThan(0);
    for (const s of sets) expect(s.irb_needed).toBeNull();
    const manifests = samples(approvals).filter(([, e]) => e.schema === 'ApprovalManifestRead').map(([, e]) => ManifestSchema.parse(e.body));
    expect(manifests.length).toBe(4);
    for (const m of manifests) { expect(m.irb_needed).toBeNull(); expect(m.irb_flags).toEqual([]); }
  });

  it('still reads responses from today\'s API, which sends none of the new fields', () => {
    const { irb_flag: _f, ...oldRun } = nrc7.validation_run_pass_irb_flag.body;
    expect(S.ValidationRunRead.parse(oldRun).irb_flag).toBeUndefined();
    const manifest = samples(approvals).find(([, e]) => e.schema === 'ApprovalManifestRead')![1].body as Record<string, unknown>;
    const { irb_needed: _n, irb_flags: _l, ...oldManifest } = manifest;
    expect(ManifestSchema.parse(oldManifest).irb_needed).toBeUndefined();
  });

  it('reads the study settings that raise the flag (sponsor, its own terms, every post)', () => {
    const facts = S.StudyFacts.partial().parse({ sponsor: 'Acme Pharma, Inc.', irb_terms: ['Zorvelex'], irb_review_every_post: true });
    expect(facts).toMatchObject({ sponsor: 'Acme Pharma, Inc.', irb_terms: ['Zorvelex'], irb_review_every_post: true });
  });
});
