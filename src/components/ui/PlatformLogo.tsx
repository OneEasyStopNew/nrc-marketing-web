import { useId, type SVGProps, type ReactElement } from 'react';
import { siFacebook, siInstagram, siMeta, siPinterest, siSnapchat, siThreads, siTiktok, siX, siYoutube, type SimpleIcon } from 'simple-icons';
import { GlobeAltIcon } from '@heroicons/react/24/outline';
import { Icon as AxIcon, type IconType } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Layout';
import { Link } from '@astryxdesign/core/Link';
import { Text } from '@/components/ui/Text';

export type Platform = 'facebook' | 'instagram' | 'threads' | 'tiktok' | 'linkedin' | 'youtube' | 'pinterest' | 'snapchat' | 'x';

/** The networks' own names, as they write them. */
export const PLATFORM_NAME: Record<Platform, string> = {
  facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', tiktok: 'TikTok',
  linkedin: 'LinkedIn', youtube: 'YouTube', pinterest: 'Pinterest', snapchat: 'Snapchat', x: 'X',
};

/** A channel's own name; one this web does not know yet (the API grows the list) is shown as it is. */
export const platformName = (channel: string): string => PLATFORM_NAME[channel as Platform] ?? channel;

/**
 * The official platform marks (paths from Simple Icons, CC0), unaltered:
 * each in its brand colour; the black marks (Threads, TikTok, X) follow the text
 * colour so they stay visible in dark mode, as their brand rules allow.
 * Never recolour, stretch or redraw them. Simple Icons has no LinkedIn mark, so LinkedIn's comes
 * from Tabler Icons (MIT, the `brand-linkedin-filled` icon of @iconify-json/tabler, already a
 * dependency), in LinkedIn blue.
 */
const simple = (icon: SimpleIcon): IconType => function Mark(props: SVGProps<SVGSVGElement>) {
  return <svg {...props} viewBox="0 0 24 24"><path d={icon.path} fill={icon.hex === '000000' ? 'currentColor' : `#${icon.hex}`} /></svg>;
};

function LinkedInMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...props} viewBox="0 0 24 24">
      <path fill="#0A66C2" d="M17 2a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zm-9 8a1 1 0 0 0-1 1v5a1 1 0 0 0 2 0v-5a1 1 0 0 0-1-1m6 0a3 3 0 0 0-1.168.236l-.125.057A1 1 0 0 0 11 11v5a1 1 0 0 0 2 0v-3a1 1 0 0 1 2 0v3a1 1 0 0 0 2 0v-3a3 3 0 0 0-3-3M8 7a1 1 0 0 0-.993.883L7 8.01a1 1 0 0 0 1.993.117L9 8a1 1 0 0 0-1-1" />
    </svg>
  );
}

function InstagramMark(props: SVGProps<SVGSVGElement>) {
  const id = useId();
  return (
    <svg {...props} viewBox="0 0 24 24">
      <defs>
        <linearGradient id={id} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#FFD600" />
          <stop offset="0.25" stopColor="#FF7A00" />
          <stop offset="0.5" stopColor="#FF0069" />
          <stop offset="0.75" stopColor="#D300C5" />
          <stop offset="1" stopColor="#7638FA" />
        </linearGradient>
      </defs>
      <path d={siInstagram.path} fill={`url(#${id})`} />
    </svg>
  );
}

const MARK: Record<Platform, IconType> = {
  facebook: simple(siFacebook), instagram: InstagramMark, threads: simple(siThreads), tiktok: simple(siTiktok),
  linkedin: LinkedInMark, youtube: simple(siYoutube), pinterest: simple(siPinterest), snapchat: simple(siSnapchat), x: simple(siX),
};

/**
 * Meta's own mark (Simple Icons, unaltered, in Meta blue), for what belongs to Meta itself and
 * not to one of its networks: the Meta ad account and the Meta ads login. Meta is not a place
 * posts go to, so it is not in `Platform`.
 */
const MetaMark = simple(siMeta);
export function MetaLogo({ size = 24, decorative }: { size?: 16 | 20 | 24; decorative?: boolean }): ReactElement {
  return <AxIcon icon={MetaMark} size={({ 16: 'sm', 20: 'md', 24: 'lg' } as const)[size]} label={decorative ? undefined : 'Meta'} />;
}

/** A platform's mark as an Astryx icon type, for menu rows that take an icon. */
export const platformMark = (platform: Platform): IconType => MARK[platform] ?? GlobeAltIcon;

/** Which platform a label such as "Facebook · Feed image (1:1)" names, if any. */
export function platformOf(text: string | null | undefined): Platform | null {
  const t = (text ?? '').toLowerCase();
  // The whole word only, so a label that merely starts with an x is not taken for X.
  return (Object.keys(PLATFORM_NAME) as Platform[]).find((p) => t.startsWith(p) && !/[a-z]/.test(t.charAt(p.length))) ?? null;
}

/**
 * A platform's logo at an Astryx icon size. Pass `decorative` when the
 * platform's name is written right next to it, so it is not read twice. A channel this web does not
 * know yet gets a neutral icon and its own text.
 */
export function PlatformLogo({ platform, size = 20, decorative }: { platform: Platform; size?: 16 | 20 | 24; decorative?: boolean }): ReactElement {
  return <AxIcon icon={MARK[platform] ?? GlobeAltIcon} size={({ 16: 'sm', 20: 'md', 24: 'lg' } as const)[size]} label={decorative ? undefined : platformName(platform)} />;
}

/** A platform's logo with its name beside it (Praneeth, 14 Dec 2026: a network is never shown as a bare word). */
export function PlatformName({ platform, supporting }: { platform: Platform; supporting?: boolean }): ReactElement {
  return (
    <HStack gap={1.5} vAlign="center">
      <PlatformLogo platform={platform} size={16} decorative />
      <Text type={supporting ? 'supporting' : 'body'} color={supporting ? 'secondary' : 'primary'}>{platformName(platform)}</Text>
    </HStack>
  );
}

/** A link out to a post, with the logo of the network it opens on. */
export function PlatformLink({ platform, href, children }: { platform: Platform; href: string; children: string }): ReactElement {
  return (
    <HStack gap={1.5} vAlign="center">
      <PlatformLogo platform={platform} size={16} decorative />
      <Link href={href} target="_blank">{children}</Link>
    </HStack>
  );
}

/** "Facebook · Feed image (1:1)" with the Facebook logo in front; plain text when no platform is named. */
export function ChannelLabel({ text, supporting }: { text: string; supporting?: boolean }): ReactElement {
  const platform = platformOf(text);
  const label = <Text type={supporting ? 'supporting' : 'body'} color={supporting ? 'secondary' : 'primary'} wordBreak="break-word">{text}</Text>;
  if (!platform) return label;
  return (
    <HStack gap={2} vAlign="center">
      <PlatformLogo platform={platform} size={16} decorative />
      {label}
    </HStack>
  );
}
