import { afterEach, describe, expect, it, vi } from 'vitest';
import { configureHttp } from './http';
import { clientFileProblem, isUploadMoving, mediaFileProblem, RELEASE_REF, typeWords, uploadLimitWords, uploadsApi, type Upload, type UploadLimits } from './uploads';

const LIMITS: UploadLimits = { image_types: ['image/png', 'image/jpeg'], image_max_bytes: 20_971_520, upload_url_ttl_seconds: 600 };

/** An UploadRead as the backend sends it. */
const uploadBody = (patch: Partial<Upload> = {}): Upload => ({
  asset_id: '7a1e2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b',
  study_id: 'aaaaaaaa-1111-4111-8111-111111111111',
  creative_id: null,
  purpose: 'creative_media',
  status: 'PENDING_UPLOAD',
  reason: null,
  name: 'clinic.png',
  mime_type: 'image/png',
  size_bytes: 1024,
  checksum_sha256: 'a'.repeat(64),
  width_px: null,
  height_px: null,
  scan: null,
  authorization: { identifiable_person: 'no', usage_authorization_ref: null, permitted_channels: [], expires_at: null, status: 'NO_PERSON_DECLARED' },
  created_by: 'user-1',
  created_at: '2026-11-27T09:00:00Z',
  completed_at: null,
  upload: { url: 'https://storage.example/one-time', method: 'PUT', headers: { 'Content-Type': 'image/png' }, expires_at: '2026-11-27T09:10:00Z' },
  ...patch,
});

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('clientFileProblem', () => {
  const WITH_VIDEO: UploadLimits = { ...LIMITS, video_types: ['video/mp4'], video_max_bytes: 104_857_600 };

  it('takes images and, where the server allows them, videos', () => {
    expect(clientFileProblem({ type: 'image/png', size: 1024 }, WITH_VIDEO)).toBeNull();
    expect(clientFileProblem({ type: 'video/mp4', size: 1024 }, WITH_VIDEO)).toBeNull();
    expect(clientFileProblem({ type: 'video/quicktime', size: 1024 }, WITH_VIDEO)).toBe('This video type is not accepted. Export it as an MP4 and upload that file.');
    expect(clientFileProblem({ type: 'video/mp4', size: 104_857_601 }, WITH_VIDEO)).toBe('The video is larger than 100 MB.');
    expect(clientFileProblem({ type: 'image/gif', size: 1024 }, WITH_VIDEO)).toBe('Choose a PNG or JPEG image, or an MP4 video.');
    expect(clientFileProblem({ type: 'image/png', size: 0 }, WITH_VIDEO)).toBe('The file is empty.');
  });

  it('says only images when the server takes no video', () => {
    expect(clientFileProblem({ type: 'video/mp4', size: 1024 }, LIMITS)).toBe('Choose a PNG or JPEG image. Videos cannot be uploaded here yet.');
  });
});

describe('mediaFileProblem', () => {
  it('checks the file against the server limits before anything is sent', () => {
    expect(mediaFileProblem({ type: 'image/png', size: 1024 }, LIMITS)).toBeNull();
    expect(mediaFileProblem({ type: 'image/png', size: 0 }, LIMITS)).toBe('The file is empty.');
    expect(mediaFileProblem({ type: 'image/gif', size: 1024 }, LIMITS)).toBe('Choose a PNG or JPEG image.');
    expect(mediaFileProblem({ type: 'video/mp4', size: 1024 }, LIMITS)).toBe('Choose a PNG or JPEG image.');
    expect(mediaFileProblem({ type: 'image/jpeg', size: 20_971_521 }, LIMITS)).toBe('The file is larger than 20 MB.');
  });

  it('names the accepted types in plain words', () => {
    expect(typeWords(['image/png'])).toBe('PNG');
    expect(typeWords(['image/png', 'image/jpeg', 'image/webp'])).toBe('PNG, JPEG or WEBP');
  });
});

describe('upload states and release references', () => {
  it('follows only uploads the server is still checking', () => {
    expect(isUploadMoving('QUARANTINED')).toBe(true);
    expect(isUploadMoving('SCANNING')).toBe(true);
    for (const s of ['PENDING_UPLOAD', 'READY', 'REJECTED', 'EXPIRED'] as const) expect(isUploadMoving(s)).toBe(false);
  });

  it('accepts a release record id and nothing that is not one', () => {
    expect(RELEASE_REF.test('RELEASE-2026-0142')).toBe(true);
    expect(RELEASE_REF.test('lic:agency/42.b')).toBe(true);
    expect(RELEASE_REF.test('-starts-with-dash')).toBe(false);
    expect(RELEASE_REF.test('has space')).toBe(false);
  });
});

describe('uploadsApi', () => {
  afterEach(() => {
    configureHttp({ fetch: (...args) => fetch(...args) });
    vi.restoreAllMocks();
  });

  it('starts an upload with its Idempotency-Key and the declared file', async () => {
    const fetchSpy = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(json(201, uploadBody())));
    configureHttp({ fetch: fetchSpy });
    const body = {
      study_id: 'aaaaaaaa-1111-4111-8111-111111111111', name: 'clinic.png', mime_type: 'image/png', size_bytes: 1024, checksum_sha256: 'a'.repeat(64),
      authorization: { identifiable_person: 'no' as const, usage_authorization_ref: null, permitted_channels: [], expires_at: null },
    };
    const u = await uploadsApi.start(body, 'upload_abc12345');
    expect(u.status).toBe('PENDING_UPLOAD');
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toEqual(expect.stringMatching(/\/assets\/uploads$/));
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['Idempotency-Key']).toBe('upload_abc12345');
    expect(JSON.parse(init?.body as string)).toEqual(body);
  });

  it('lists the newest uploads a page at a time', async () => {
    const fetchSpy = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve(json(200, { items: [uploadBody({ status: 'SCANNING', upload: null })], next_cursor: null })));
    configureHttp({ fetch: fetchSpy });
    const page = await uploadsApi.list();
    expect(page.items[0].status).toBe('SCANNING');
    expect(fetchSpy.mock.calls[0][0]).toEqual(expect.stringMatching(/\/assets\/uploads\?limit=20$/));
  });

  it('refuses an upload whose status this build does not know', async () => {
    configureHttp({ fetch: () => Promise.resolve(json(200, { ...uploadBody(), status: 'TELEPORTED' })) });
    await expect(uploadsApi.get('7a1e2b3c-4d5e-4f60-8a7b-9c0d1e2f3a4b')).rejects.toMatchObject({ kind: 'contract' });
  });
});

describe('uploadLimitWords', () => {
  const lim = { image_types: ['image/png', 'image/jpeg'], image_max_bytes: 20_971_520, video_types: ['video/mp4'], video_max_bytes: 104_857_600, video_max_seconds: 90 } as UploadLimits;
  it('says the image limit, and the video limit when videos are taken', () => {
    expect(uploadLimitWords(lim, false)).toBe('PNG or JPEG up to 20 MB.');
    expect(uploadLimitWords(lim, true)).toBe('PNG or JPEG up to 20 MB, or MP4 up to 100 MB and 90 seconds.');
    expect(uploadLimitWords({ ...lim, video_types: [] }, true)).toBe('PNG or JPEG up to 20 MB.');
  });
});
