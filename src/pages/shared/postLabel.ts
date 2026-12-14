/**
 * A short, readable name for a post in breadcrumbs (NRC-57): the first eight
 * characters of its id, never the whole UUID, plus the version when known.
 * The full id stays on the page's own details for support.
 */
export function postLabel(id: string, version?: number): string {
  const short = id.slice(0, 8);
  return version ? `Post ${short}, version ${version}` : `Post ${short}`;
}

/**
 * The name of a post in a list (Praneeth, 15 Dec 2026: a list never shows a post's long id): its
 * study and version, "Knee study · version 3". The id is a last resort, shortened, when the
 * study has no title. The full id stays on the post's own page for support.
 */
export function postName(studyTitle: string | null | undefined, id: string, version: number): string {
  const study = (studyTitle ?? '').trim();
  return study ? `${study} · version ${version}` : postLabel(id, version);
}
