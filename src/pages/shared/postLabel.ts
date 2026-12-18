import { plainTx, type Tx } from '@/pages/create/tx';

/**
 * A short, readable name for a post in breadcrumbs (NRC-57): the first eight
 * characters of its id, never the whole UUID, plus the version when known.
 * The full id stays on the page's own details for support.
 */
export function postLabel(id: string, version?: number, t: Tx = plainTx): string {
  const short = id.slice(0, 8);
  return version ? t('Post {short}, version {version}', { short, version }) : t('Post {short}', { short });
}
