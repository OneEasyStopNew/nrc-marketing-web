import type { ReactElement } from 'react';
import { Link } from '@astryxdesign/core/Link';
import { HoverText } from '@/components/ui/HoverText';
import { postTitle, UNTITLED_POST } from '@/lib/postTitle';
import { useT } from '@/context/LanguageContext';

/** A post's title as a link. When the title is a shortened brief, pointing at it shows the full brief. */
export function PostTitleLink({ post, version, href }: {
  post: { prompt?: string | null; study_title?: string | null; caption?: string | null };
  version: number;
  href: string;
}): ReactElement {
  const t = useT();
  const found = postTitle(post);
  const title = found === UNTITLED_POST ? t(found) : found;
  const link = <Link href={href}>{title} · {t('version {n}', { n: version })}</Link>;
  const brief = post.prompt?.trim();
  return brief && title.endsWith('…') ? <HoverText label={t('Full brief')} full={brief}>{link}</HoverText> : link;
}
