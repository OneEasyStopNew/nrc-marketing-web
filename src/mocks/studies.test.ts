// @vitest-environment jsdom
import { assert, describe, expect, it } from 'vitest';
import { API_PREFIX } from '@/config/env';
import { TENANT_HEADER } from '@/api/http';
import * as S from '@/api/schemas.gen';
import { mockFetch } from './api';
import { mockServer } from './server';
import { loadMockData } from './load';
import { availabilityOf } from './studies';
import { StudySearchPage } from '@/api/studies';
import type { StudySnapshot } from '@/api/session';

/** The fake studies and draft limits must answer like API main (app/services/studies.py). */

const data = await loadMockData();
const withData = describe.skipIf(!data?.STUDIES);

const tokens: Record<string, string> = {};
const call = async (as: string, path: string) => {
  const token = tokens[as] ?? (tokens[as] = mockServer.issueToken(as));
  const res = await mockFetch(`http://localhost${API_PREFIX}${path}`, { method: 'GET', headers: { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc' } });
  return { status: res.status, body: (await res.json()) as unknown };
};

describe('availabilityOf', () => {
  const base = { recruitment_status: 'recruiting', recruitment_starts_at: null, recruitment_ends_at: null } as unknown as StudySnapshot;
  const at = new Date('2026-12-01T00:00:00Z');
  it('an explicit close wins over any dates', () => {
    expect(availabilityOf({ ...base, recruitment_status: 'closed', recruitment_starts_at: '2026-11-01T00:00:00Z' }, at)).toBe('closed');
  });
  it('reads the half-open recruitment window', () => {
    expect(availabilityOf({ ...base, recruitment_starts_at: '2026-12-02T00:00:00Z' }, at)).toBe('not_yet_recruiting');
    expect(availabilityOf({ ...base, recruitment_starts_at: '2026-12-01T00:00:00Z' }, at)).toBe('recruiting');
    expect(availabilityOf({ ...base, recruitment_ends_at: '2026-12-01T00:00:00Z' }, at)).toBe('recruitment_ended');
    expect(availabilityOf(base, at)).toBe('recruiting');
  });
});

withData('fake studies', () => {
  it('lists studies by title, closed ones included, one page at a time', async () => {
    const all = S.StudyPage.parse((await call('creator', '/studies?limit=100')).body);
    const titles = all.items.map((s) => s.title);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
    expect(all.items.some((s) => s.availability === 'closed')).toBe(true);
    const first = S.StudyPage.parse((await call('creator', '/studies?limit=1')).body);
    expect(first.items).toHaveLength(1);
    if (all.items.length > 1) {
      assert(first.next_cursor);
      const second = S.StudyPage.parse((await call('creator', `/studies?limit=1&cursor=${first.next_cursor}`)).body);
      expect(second.items[0].study_id).toBe(all.items[1].study_id);
    }
  });

  it('refuses a page size over 100', async () => {
    expect((await call('creator', '/studies?limit=101')).status).toBe(422);
  });

  it('reads one study, and says 404 for one that does not exist', async () => {
    const all = S.StudyPage.parse((await call('creator', '/studies')).body);
    const one = S.StudyRead.parse((await call('creator', `/studies/${all.items[0].study_id}`)).body);
    expect(one.study_id).toBe(all.items[0].study_id);
    expect((await call('creator', '/studies/sim-no-such-study')).status).toBe(404);
  });

  it('pages the snapshot history newest first, by version', async () => {
    const all = S.StudyPage.parse((await call('creator', '/studies?limit=100')).body);
    const study = all.items.reduce((a, b) => ((b.latest_snapshot?.version ?? 0) > (a.latest_snapshot?.version ?? 0) ? b : a));
    const latest = study.latest_snapshot;
    assert(latest);
    const first = S.StudySnapshotPage.parse((await call('creator', `/studies/${study.study_id}/snapshots?limit=1`)).body);
    expect(first.items[0].version).toBe(latest.version);
    if (latest.version > 1) {
      assert(first.next_cursor !== null);
      const next = S.StudySnapshotPage.parse((await call('creator', `/studies/${study.study_id}/snapshots?limit=50&cursor=${first.next_cursor}`)).body);
      expect(next.items.map((s) => s.version)).toEqual(Array.from({ length: latest.version - 1 }, (_, i) => latest.version - 1 - i));
      expect(next.next_cursor).toBeNull();
    }
  });

  describe('studies search (a frontend proposal, POST /studies/search)', () => {
    const post = async (body: unknown) => {
      const token = tokens.creator ?? (tokens.creator = mockServer.issueToken('creator'));
      const res = await mockFetch(`http://localhost${API_PREFIX}/studies/search`, {
        method: 'POST', body: JSON.stringify(body),
        headers: { Authorization: `Bearer ${token}`, [TENANT_HEADER]: 'sim-nrc', 'Content-Type': 'application/json' },
      });
      return { status: res.status, body: (await res.json()) as unknown };
    };
    const page = (body: unknown) => post(body).then((r) => StudySearchPage.parse(r.body));
    const base = { sort: 'title', direction: 'asc', page: 1, page_size: 10 };

    it('gives one page with the total of every match', async () => {
      const all = S.StudyPage.parse((await call('creator', '/studies?limit=100')).body);
      const first = await page({ ...base, page_size: 10 });
      expect(first.total).toBe(all.items.length);
      expect(first.items.map((s) => s.study_id)).toEqual(all.items.slice(0, 10).map((s) => s.study_id));
      if (all.items.length > 1) {
        const one = await page({ ...base, page: 2, page_size: 10 });
        expect(one.total).toBe(all.items.length);
      }
    });

    it('finds studies by words of the title, ignoring case', async () => {
      const found = await page({ ...base, q: 'study a' });
      expect(found.items.length).toBeGreaterThan(0);
      expect(found.items.every((s) => s.title.toLowerCase().includes('study a'))).toBe(true);
      expect(found.total).toBe(found.items.length);
      expect((await page({ ...base, q: 'no study has these words' })).total).toBe(0);
    });

    it('keeps only the availability asked for', async () => {
      const closed = await page({ ...base, availability: ['closed'] });
      expect(closed.items.length).toBeGreaterThan(0);
      expect(closed.items.every((s) => s.availability === 'closed')).toBe(true);
    });

    it('orders by title or by when the facts were approved, either way', async () => {
      const za = (await page({ ...base, direction: 'desc' })).items.map((s) => s.title);
      expect(za).toEqual([...za].sort((a, b) => b.localeCompare(a)));
      const newest = (await page({ ...base, sort: 'approved_at', direction: 'desc' })).items.map((s) => s.latest_snapshot?.approved_at ?? '');
      expect(newest).toEqual([...newest].sort((a, b) => b.localeCompare(a)));
    });

    it('refuses a page size it does not offer', async () => {
      expect((await post({ ...base, page_size: 7 })).status).toBe(422);
    });
  });

  it('gives the draft limits of API main', async () => {
    const caps = S.PlatformCapabilities.parse((await call('creator', '/capabilities')).body);
    expect(caps.text_limits.prompt_max_chars).toBe(4000);
    expect(caps.text_limits.caption_max_chars).toBe(2200);
    expect(caps.post_formats.length).toBeGreaterThan(0);
  });
});
