import type { ReactElement } from 'react';
import { Link } from '@astryxdesign/core/Link';
import { HoverText } from '@/components/ui/HoverText';
import { postTitle } from '@/lib/postTitle';

/** A post's title as a link. When the title is a shortened brief, pointing at it shows the full brief. */
export function PostTitleLink({ post, version, href }: {
  post: { prompt?: string | null; study_title?: string | null; caption?: string | null };
  version: number;
  href: string;
}): ReactElement {
  const title = postTitle(post);
  const link = <Link href={href}>{title} · version {version}</Link>;
  const brief = post.prompt?.trim();
  return brief && title.endsWith('…') ? <HoverText label="Full brief" full={brief}>{link}</HoverText> : link;
}
