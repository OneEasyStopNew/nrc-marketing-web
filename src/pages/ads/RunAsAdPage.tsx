import { useMemo, useRef, useState, type ReactElement } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DateInput } from '@astryxdesign/core/DateInput';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { Table, pixel, proportional, type TableColumn } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { adsApi, type CampaignDraft, type EligiblePost, type RuleCheck } from '@/api/ads';
import { isApiError } from '@/api/errors';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardFoot, CardHead } from '@/components/ui/Card';
import { Input, Select } from '@/components/ui/Form';
import { Icon } from '@/components/ui/Icon';
import { Alert, EmptyState, ListPager, PageHeader, Seg, SkeletonRows } from '@/components/ui/Misc';
import { useToast } from '@/components/ui/Toast';
import { DEFAULT_PAGE_SIZE } from '@/lib/listState';
import { fmtDateTime } from '@/lib/utils';
import { QueryState } from '@/pages/shared/ui';
import { ADS_PATH, LANGUAGE_LABEL, NextReleaseNote, ViolationList, campaignHref, violationsOf } from './parts';
import { useAdAccount, useAdsMutation, useEligiblePosts, useSitePresets } from './useAds';

/** A YYYY-MM-DD date, as the Astryx DateInput reads and writes it. */
type ISODateString = `${number}${number}${number}${number}-${number}${number}-${number}${number}`;
const AGE = /^\d{1,3}$/;
const MONEY = /^\d+(\.\d{1,2})?$/;
const today = (): ISODateString => new Date().toISOString().slice(0, 10) as ISODateString;

/**
 * "Run as ad" (NRC-55 on NRC-52/53): pick a published, approved Facebook post,
 * then the audience, budget and dates. The campaign is created paused; a
 * second person activates it on the campaign page.
 */
export default function RunAsAdPage(): ReactElement {
  const [post, setPost] = useState<EligiblePost | null>(null);
  // Opened from a publication ("Run as ad" in Publications): that post, if it may run as an ad.
  const [params, setParams] = useSearchParams();
  const fromPublication = params.get('post');
  const linked = useEligiblePosts({ publication_id: fromPublication ?? undefined, page: 1, page_size: 1 }, !!fromPublication && !post);
  const linkedPost = fromPublication ? linked.data?.items[0] : undefined;
  const chosen = post ?? linkedPost ?? null;
  const backToList = () => { setPost(null); if (fromPublication) setParams({}, { replace: true }); };
  const account = useAdAccount();
  const blocked = account.data && (account.data.state !== 'CONNECTED' || account.data.emergency_stop);

  return (
    <VStack gap={8}>
      <PageHeader crumbs={[{ label: 'Ads', to: ADS_PATH }, { label: 'Run a post as an ad' }]} title="Run a post as an ad"
        description="Only Facebook posts that were approved and published can run as an ad. The campaign starts paused until a second person activates it." />
      <NextReleaseNote />
      {blocked && (
        <Alert tone="blocked" title="No campaign can be created now">
          {account.data?.emergency_stop ? 'The emergency stop is on. It must be lifted first.' : 'The ad account is not connected. An administrator connects it first.'}
        </Alert>
      )}
      {fromPublication && !post && linked.isPending && <SkeletonRows rows={4} />}
      {fromPublication && !post && linked.isSuccess && !linkedPost && (
        <Alert tone="waiting" title="This post cannot run as an ad">
          Only a post that was approved and published on the Facebook Page can run as an ad. Choose another post below.
        </Alert>
      )}
      {chosen
        ? <AdForm key={chosen.publication_id} post={chosen} onBack={backToList} />
        : !(fromPublication && linked.isPending) && <ChoosePost onChoose={setPost} />}
    </VStack>
  );
}

/* ---------- Step 1: the post ---------- */

function ChoosePost({ onChoose }: { onChoose: (p: EligiblePost) => void }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const q = useEligiblePosts({ q: search.trim() || undefined, page, page_size: pageSize });
  const columns = useMemo(() => postColumns(onChoose), [onChoose]);
  return (
    <Card data-tour="ads-choose-post">
      <CardHead title="1. Choose the post" icon="send" />
      <CardBody>
        <VStack gap={4}>
          <TextInput label="Search posts" type="search" placeholder="Study, caption or post id" value={search}
            onChange={(v) => { setSearch(v); setPage(1); }} hasClear startIcon={<Icon name="search" />} />
          <QueryState query={q} what="posts that can run as an ad">
            {(p) => (p.items.length
              ? (
                <VStack gap={4}>
                  <Table<EligiblePost> data={p.items} columns={columns} idKey="publication_id" density="balanced" dividers="rows" hasHover />
                  <ListPager page={p.page} pageSize={p.page_size} total={p.total} what="posts" onPage={setPage} onPageSize={(s) => { setPageSize(s); setPage(1); }} />
                </VStack>
              )
              : <EmptyState icon="send" title="No post can run as an ad" description="A post must be approved and published on the Facebook Page first." />)}
          </QueryState>
        </VStack>
      </CardBody>
    </Card>
  );
}

function postColumns(onChoose: (p: EligiblePost) => void): TableColumn<EligiblePost>[] {
  return [
    {
      key: 'caption', header: 'Post', width: proportional(3, { minWidth: 260 }),
      renderCell: (p) => (
        <VStack gap={0.5}>
          <Text type="body" wordBreak="break-word" maxLines={2}>{p.caption}</Text>
          <Text type="supporting" color="secondary">{p.creative_id} · version {p.creative_version} · {LANGUAGE_LABEL[p.language]}</Text>
        </VStack>
      ),
    },
    {
      key: 'study_title', header: 'Study', width: proportional(2, { minWidth: 180 }),
      renderCell: (p) => (
        <VStack gap={0.5}>
          <Text type="body">{p.study_title}</Text>
          <Text type="supporting" color="secondary">{p.irb_number ? `IRB ${p.irb_number}` : 'No IRB number: blocked'}</Text>
        </VStack>
      ),
    },
    {
      key: 'published_at', header: 'Published', width: pixel(170),
      renderCell: (p) => (
        <VStack gap={0.5}>
          <Text type="body" hasTabularNumbers>{fmtDateTime(p.published_at)}</Text>
          <Text type="supporting" color="secondary">{p.campaigns ? `${p.campaigns} campaigns already` : 'No campaign yet'}</Text>
        </VStack>
      ),
    },
    {
      key: 'choose', header: '', width: pixel(110),
      renderCell: (p) => <Button size="sm" variant="secondary" onClick={() => onChoose(p)}>Choose</Button>,
    },
  ];
}

/* ---------- Step 2: audience, budget, dates ---------- */

function AdForm({ post, onBack }: { post: EligiblePost; onBack: () => void }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const sites = useSitePresets();
  const [site, setSite] = useState('');
  const [ageMin, setAgeMin] = useState(String(Math.max(18, post.study_min_age ?? 18)));
  const [ageMax, setAgeMax] = useState(String(post.study_max_age ?? 65));
  const [language, setLanguage] = useState<'en' | 'es'>(post.language);
  const [budgetType, setBudgetType] = useState<'DAILY' | 'LIFETIME'>('DAILY');
  const [amount, setAmount] = useState('');
  const [start, setStart] = useState<ISODateString | undefined>(today());
  const [end, setEnd] = useState<ISODateString | undefined>(undefined);
  const [check, setCheck] = useState<RuleCheck | null>(null);
  // One key per intended campaign: a retried click never creates a second one (NRC-52).
  const idempotencyKey = useRef(crypto.randomUUID());
  const checking = useAdsMutation(adsApi.check);
  const create = useAdsMutation(adsApi.create);
  const siteId = site || sites.data?.[0]?.preset_id || '';

  const draft: CampaignDraft = {
    publication_id: post.publication_id, site_preset_id: siteId, age_min: Number(ageMin) || 0, age_max: Number(ageMax) || 0,
    language, budget: { type: budgetType, amount: amount.trim() || '0' }, start_date: start ?? today(), end_date: end ?? null,
  };
  const ready = !!siteId && MONEY.test(amount.trim()) && AGE.test(ageMin) && AGE.test(ageMax) && !!start;
  const changed = () => { setCheck(null); idempotencyKey.current = crypto.randomUUID(); };

  const runCheck = () => checking.mutate([draft], {
    onSuccess: setCheck,
    onError: (e) => toast('The rules could not be checked', 'blocked', isApiError(e) ? e.message : 'Try again in a moment.'),
  });
  const submit = () => create.mutate([draft, idempotencyKey.current], {
    onSuccess: (c) => {
      toast('Campaign created, paused', 'done', 'A second person must activate it before it spends anything.');
      void navigate(campaignHref(c.campaign_id));
    },
    onError: (e) => {
      const v = violationsOf(e);
      if (v.length) setCheck({ allowed: false, violations: v });
      else toast('The campaign was not created', 'blocked', isApiError(e) ? e.message : 'Try again in a moment.');
    },
  });

  return (
    <VStack gap={6}>
      <Card>
        <CardHead title="1. The post" icon="send" />
        <CardBody>
          <VStack gap={3}>
            <Text type="body" wordBreak="break-word">{post.caption}</Text>
            <MetadataList aria-label="Chosen post">
              <MetadataListItem label="Study">{post.study_title}</MetadataListItem>
              <MetadataListItem label="IRB number">{post.irb_number ?? 'Missing: the rules will block this ad'}</MetadataListItem>
              <MetadataListItem label="Study ages">{post.study_min_age ?? 'any'}–{post.study_max_age ?? 'any'}</MetadataListItem>
              <MetadataListItem label="Facebook Page">{post.page_name}</MetadataListItem>
              <MetadataListItem label="Published">{fmtDateTime(post.published_at)}</MetadataListItem>
              <MetadataListItem label="Language">{LANGUAGE_LABEL[post.language]}</MetadataListItem>
            </MetadataList>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <Button size="sm" variant="secondary" icon="chev-left" onClick={onBack}>Choose another post</Button>
              {post.permalink && <Link href={post.permalink} target="_blank">Open the post on Facebook</Link>}
            </HStack>
          </VStack>
        </CardBody>
      </Card>

      <Card data-tour="ads-form">
        <CardHead title="2. Audience, budget and dates" icon="sliders" />
        <CardBody>
          <VStack gap={5}>
            <Text type="supporting" color="secondary">
              Ads reach people by place, age and language only. Targeting by health condition or interests that suggest one is never allowed.
            </Text>
            <Grid columns={{ minWidth: 200 }} gap={4}>
              <Select label="Site" required value={siteId} onChange={(e) => { setSite(e.target.value); changed(); }}
                help="The area around the study site where the ad is shown.">
                {(sites.data ?? []).map((s) => <option key={s.preset_id} value={s.preset_id}>{s.label} · {s.radius_mi} mi</option>)}
              </Select>
              <Input label="Youngest age" required value={ageMin} onChange={(e) => { setAgeMin(e.target.value); changed(); }} help="18 or over, inside the study's ages."
                error={AGE.test(ageMin) ? undefined : 'Enter a whole number.'} />
              <Input label="Oldest age" required value={ageMax} onChange={(e) => { setAgeMax(e.target.value); changed(); }}
                error={AGE.test(ageMax) ? undefined : 'Enter a whole number.'} />
              <Select label="Audience language" value={language} onChange={(e) => { setLanguage(e.target.value as 'en' | 'es'); changed(); }}
                help="Use the language the post is written in.">
                <option value="en">English</option>
                <option value="es">Spanish</option>
              </Select>
            </Grid>
            <Grid columns={{ minWidth: 200 }} gap={4}>
              <VStack gap={1}>
                <Text type="label">Budget type</Text>
                <Seg label="Budget type" value={budgetType} onChange={(v) => { setBudgetType(v); changed(); }}
                  options={[{ id: 'DAILY', label: 'Daily' }, { id: 'LIFETIME', label: 'Total' }]} />
              </VStack>
              <Input label={budgetType === 'DAILY' ? 'Budget a day (USD)' : 'Total budget (USD)'} required value={amount}
                placeholder="0.00" onChange={(e) => { setAmount(e.target.value); changed(); }} help="Refused if over the study's monthly ad cap."
                error={!amount.trim() || MONEY.test(amount.trim()) ? undefined : 'Enter an amount like 25 or 25.50.'} />
              <DateInput label="Start date" value={start} min={today()} onChange={(v) => { setStart(v ?? undefined); changed(); }} width="100%" />
              <DateInput label="End date (optional)" value={end} min={start} onChange={(v) => { setEnd(v ?? undefined); changed(); }} width="100%" />
            </Grid>
            {check && !check.allowed && <ViolationList violations={check.violations} />}
            {check?.allowed && (
              <Alert tone="done" title="The ad passes every rule">
                Audience, ad text, study and budget were checked. Creating it does not start spending; it waits for a second person.
              </Alert>
            )}
          </VStack>
        </CardBody>
        <CardFoot>
          <HStack gap={2} hAlign="end" wrap="wrap">
            <Button variant="secondary" icon="shield" disabled={!ready} loading={checking.isPending} onClick={runCheck}
              tip="Runs the audience and ad text rules. Nothing is created.">Check rules</Button>
            <Button variant="primary" icon="mega" disabled={!ready || check?.allowed === false} loading={create.isPending} onClick={submit}
              tip="Creates the campaign paused in Meta. It runs only after a second person activates it.">Create paused campaign</Button>
          </HStack>
        </CardFoot>
      </Card>
    </VStack>
  );
}
