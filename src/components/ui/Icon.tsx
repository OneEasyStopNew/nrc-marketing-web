import type { ComponentProps, ReactElement } from 'react';
import { Icon as AxIcon, type IconType } from '@astryxdesign/core/Icon';
import {
  ArrowUpCircleIcon, ChartPieIcon, ComputerDesktopIcon, MoonIcon, SunIcon, ViewColumnsIcon,
  ArrowDownTrayIcon, ArrowPathIcon, ArrowRightStartOnRectangleIcon, ArrowUpTrayIcon, ArrowsUpDownIcon, AdjustmentsHorizontalIcon,
  Bars3Icon, BellIcon, CalendarIcon, ChartBarIcon, ChatBubbleLeftIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon,
  ClockIcon, CodeBracketIcon, Cog6ToothIcon, CurrencyDollarIcon, DocumentDuplicateIcon, DocumentTextIcon, EllipsisHorizontalCircleIcon, EllipsisHorizontalIcon, EnvelopeIcon, MinusCircleIcon,
  ExclamationTriangleIcon, EyeIcon, FlagIcon, FunnelIcon, GlobeAltIcon, HomeIcon, InformationCircleIcon, KeyIcon, LinkIcon, LockClosedIcon,
  MagnifyingGlassIcon, MapPinIcon, MegaphoneIcon, PaperAirplaneIcon, PaperClipIcon, PencilIcon, PhoneIcon, PhotoIcon, PlayIcon, PlusIcon, RectangleGroupIcon,
  CheckCircleIcon, ClipboardDocumentListIcon, ExclamationCircleIcon, PencilSquareIcon, XCircleIcon, ShieldCheckIcon, SparklesIcon, StarIcon, StopIcon, TrashIcon, UserIcon, UsersIcon, VideoCameraIcon, XMarkIcon, SpeakerWaveIcon, SpeakerXMarkIcon, FilmIcon,
  BookOpenIcon, CursorArrowRaysIcon, QuestionMarkCircleIcon,
} from '@heroicons/react/24/outline';
import {
  ChartBarIcon as ChartBarSolid, CheckIcon as CheckSolid, CurrencyDollarIcon as CurrencyDollarSolid, DocumentTextIcon as DocumentTextSolid,
  GlobeAltIcon as GlobeAltSolid, BellIcon as BellSolid, HomeIcon as HomeSolid, MegaphoneIcon as MegaphoneSolid, PaperAirplaneIcon as PaperAirplaneSolid, PencilIcon as PencilSolid, PhotoIcon as PhotoSolid,
  RectangleGroupIcon as RectangleGroupSolid,
  ClipboardDocumentListIcon as ClipboardDocumentListSolid,
  ShieldCheckIcon as ShieldCheckSolid, UsersIcon as UsersSolid, Cog6ToothIcon as CogSolid,
  ViewColumnsIcon as ViewColumnsSolid, ChartPieIcon as ChartPieSolid, Bars3Icon as Bars3Solid, SunIcon as SunSolid, MoonIcon as MoonSolid,
  ComputerDesktopIcon as ComputerDesktopSolid, ArrowUpCircleIcon as ArrowUpCircleSolid,
} from '@heroicons/react/24/solid';

/**
 * Icons: Heroicons (the set the Astryx templates use), drawn by the Astryx
 * Icon component. Code keeps the short names the app already uses.
 */
const ICONS = {
  check: CheckIcon, x: XMarkIcon, chev: ChevronDownIcon, 'chev-right': ChevronRightIcon, 'chev-left': ChevronLeftIcon, 'chev-up': ChevronUpIcon,
  plus: PlusIcon, search: MagnifyingGlassIcon, info: InformationCircleIcon, warn: ExclamationTriangleIcon, shield: ShieldCheckIcon, lock: LockClosedIcon,
  bell: BellIcon, cal: CalendarIcon, user: UserIcon, users: UsersIcon, home: HomeIcon, chart: ChartBarIcon, mega: MegaphoneIcon, dollar: CurrencyDollarIcon,
  clip: PaperClipIcon, gear: Cog6ToothIcon, more: EllipsisHorizontalIcon, dl: ArrowDownTrayIcon, up: ArrowUpTrayIcon, mail: EnvelopeIcon, phone: PhoneIcon,
  msg: ChatBubbleLeftIcon, eye: EyeIcon, edit: PencilIcon, trash: TrashIcon, clock: ClockIcon, spark: SparklesIcon, img: PhotoIcon, code: CodeBracketIcon,
  video: VideoCameraIcon, film: FilmIcon, sound: SpeakerWaveIcon, muted: SpeakerXMarkIcon, play: PlayIcon, pin: MapPinIcon, flag: FlagIcon, send: PaperAirplaneIcon, copy: DocumentDuplicateIcon, filter: FunnelIcon,
  sort: ArrowsUpDownIcon, refresh: ArrowPathIcon, globe: GlobeAltIcon, key: KeyIcon, sliders: AdjustmentsHorizontalIcon, wand: SparklesIcon,
  doc: DocumentTextIcon, menu: Bars3Icon, star: StarIcon, link: LinkIcon, logout: ArrowRightStartOnRectangleIcon, stop: StopIcon,
  study: ClipboardDocumentListIcon, write: PencilSquareIcon, sets: RectangleGroupIcon,
  // Inside switches: layout, theme and the two kinds of balance entry (14 Dec 2026).
  columns: ViewColumnsIcon, pie: ChartPieIcon, 'up-circle': ArrowUpCircleIcon, sun: SunIcon, moon: MoonIcon, screen: ComputerDesktopIcon,
  'check-circle': CheckCircleIcon, 'x-circle': XCircleIcon, 'alert-circle': ExclamationCircleIcon,
  // Not assessed, and a check that is running (the results page marks each state with a round icon).
  'minus-circle': MinusCircleIcon, 'dots-circle': EllipsisHorizontalCircleIcon,
  // The Help menu in the top bar (15 Dec 2026): the menu, the page guide and the help center.
  help: QuestionMarkCircleIcon, cursor: CursorArrowRaysIcon, book: BookOpenIcon,
} satisfies Record<string, IconType>;

export type IconName = keyof typeof ICONS;

/** Filled versions of the menu icons: the item you are on shows filled, the others outline (Astryx SideNav guidance). */
const FILLED: Partial<Record<IconName, IconType>> = {
  home: HomeSolid, edit: PencilSolid, shield: ShieldCheckSolid, img: PhotoSolid, doc: DocumentTextSolid, check: CheckSolid,
  send: PaperAirplaneSolid, mega: MegaphoneSolid, globe: GlobeAltSolid, chart: ChartBarSolid, dollar: CurrencyDollarSolid, users: UsersSolid, gear: CogSolid,
  sets: RectangleGroupSolid, study: ClipboardDocumentListSolid, bell: BellSolid,
  columns: ViewColumnsSolid, pie: ChartPieSolid, menu: Bars3Solid, 'up-circle': ArrowUpCircleSolid, sun: SunSolid, moon: MoonSolid, screen: ComputerDesktopSolid,
};
export type IconColor = ComponentProps<typeof AxIcon>['color'];

const SIZE = { 16: 'sm', 20: 'md', 22: 'md', 24: 'lg' } as const;

export function Icon({ name, size = 16, color, title }: { name: IconName; size?: 16 | 20 | 22 | 24; color?: IconColor; title?: string }): ReactElement {
  return <AxIcon icon={ICONS[name]} size={SIZE[size]} color={color} label={title} />;
}

/** The icon component itself, for Astryx slots that take one (SideNavItem, DropdownMenuItem). */
export function iconComponent(name: IconName): IconType {
  return ICONS[name];
}

/**
 * The icon for the selected menu item or tab: the filled version in the brand blue (accent),
 * so it is clear which page you are on (agreed 3 Dec 2026). Falls back to the outline icon.
 */
export function selectedIcon(name: IconName): ReactElement {
  return <AxIcon icon={FILLED[name] ?? ICONS[name]} size="sm" color="accent" />;
}
