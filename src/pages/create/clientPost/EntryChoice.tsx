import type { ReactElement } from 'react';
import { useNavigate } from 'react-router-dom';
import { Seg } from '@/components/ui/Misc';

export type Entry = 'create' | 'check';

/**
 * The two ways into Create post (NRC-41): write a brief and generate with AI,
 * or check a post the client already has (POST /client-creatives, NRC-40).
 */
export function EntryChoice({ value }: { value: Entry }): ReactElement {
  const navigate = useNavigate();
  return (
    <Seg<Entry> data-tour="create-entry" label="How do you want to start?" value={value}
      onChange={(v) => void navigate(v === 'check' ? '/marketing/create/check' : '/marketing/create')}
      options={[{ id: 'create', label: 'Create with AI' }, { id: 'check', label: 'Check an existing post' }]} />
  );
}
