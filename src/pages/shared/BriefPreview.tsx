import { useState, type ReactElement } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@astryxdesign/core/Link';
import { creativesApi } from '@/api/creatives';
import { useT } from '@/context/LanguageContext';
import { useSession } from '@/auth/AuthProvider';
import { HoverText } from '@/components/ui/HoverText';
import { SkeletonRows } from '@/components/ui/Misc';
import { shortBrief } from '@/lib/postTitle';

/**
 * A draft's brief in a list. Lists carry only its first 80 characters, so a longer one ends with
 * "…" at a whole word, and the full brief is fetched when someone points at it: one request for
 * the brief they want to read, none for the rest of the list.
 */
export function BriefPreview({ id, preview, href }: { id: string; preview: string; href?: string }): ReactElement {
  const { context } = useSession();
  const t = useT();
  const [asked, setAsked] = useState(false);
  const words = shortBrief(preview);
  const cut = words !== preview;
  const full = useQuery({
    queryKey: ['creative-for-validation', context.tenant.tenant_id, id],
    queryFn: ({ signal }) => creativesApi.get(id, signal),
    enabled: asked && cut,
    staleTime: 60_000,
  });
  const shown = href ? <Link href={href}>{words}</Link> : <span>{words}</span>;
  if (!cut) return shown;
  return (
    <HoverText label={t('Full brief')} onOpen={() => setAsked(true)}
      full={full.data?.creative.current_prompt ?? (full.isError ? t('The full brief could not be loaded. Open the draft to read it.') : <SkeletonRows rows={3} />)}>
      {shown}
    </HoverText>
  );
}
