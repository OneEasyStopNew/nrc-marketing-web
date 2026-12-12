/**
 * A short, readable name for a post in breadcrumbs (NRC-57): the first eight
 * characters of its id, never the whole UUID, plus the version when known.
 * The full id stays on the page's own details for support.
 */
export function postLabel(id: string, version?: number): string {
  const short = id.slice(0, 8);
  return version ? `Post ${short}, version ${version}` : `Post ${short}`;
}
