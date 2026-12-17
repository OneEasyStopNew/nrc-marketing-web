import type { ReactNode, Ref, ReactElement } from 'react';
import { Card as AxCard } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Heading } from '@/components/ui/Text';
import { Icon, type IconName } from './Icon';
import { InfoTip } from './InfoTip';
import { useTr } from '@/context/LanguageContext';

/**
 * Card, the way the Astryx templates compose it: an Astryx Card with one
 * padding, and inside it a heading row, the content, and (optionally) a
 * divider and an actions row. One thing per card; never a card in a card.
 */
export interface CardProps {
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  'aria-label'?: string;
  /** The name a page tour step uses to light up this card (config/help). */
  'data-tour'?: string;
  /** Kept so older call sites compile; styling comes from the library. */
  className?: string;
  /** A blue line around it ([data-marked] in src/index.css): the card a link from another page points to. */
  selected?: boolean;
  padding?: 'body' | 'none';
}

export function Card({ children, ref, 'aria-label': ariaLabel, 'data-tour': tour, selected }: CardProps): ReactElement {
  const tr = useTr();
  return (
    <AxCard ref={ref} data-card="" data-tour={tour} aria-label={tr(ariaLabel)} padding={6} elevation="low" {...(selected ? { 'data-marked': '' } : {})}>
      <VStack gap={4}>{children}</VStack>
    </AxCard>
  );
}

export function CardHead({ title, icon, lead, regulatory, badge, children, info }: {
  title: ReactNode; icon?: IconName;
  /** Shown before the title in place of `icon`, e.g. a platform logo. */
  lead?: ReactNode; iconColor?: string; regulatory?: boolean; badge?: ReactNode; children?: ReactNode; className?: string;
  /** "What is this?" behind an info icon after the title. */
  info?: string;
}): ReactElement {
  const tr = useTr();
  return (
    <HStack gap={3} vAlign="center">
      {lead ?? (icon && <Icon name={icon} size={20} color={regulatory ? 'purple' : 'secondary'} />)}
      <StackItem size="fill">
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Heading level={3}>{tr(title)}</Heading>
          {info && <InfoTip text={info} label={typeof title === 'string' ? title : undefined} />}
          {badge}
        </HStack>
      </StackItem>
      {children}
    </HStack>
  );
}

export function CardBody({ children }: { children?: ReactNode; className?: string; style?: React.CSSProperties }): ReactElement {
  return <VStack gap={4}>{children}</VStack>;
}

export function CardFoot({ children }: { children?: ReactNode; className?: string; style?: React.CSSProperties }): ReactElement {
  return (
    <>
      <Divider />
      <HStack gap={2} vAlign="center" wrap="wrap">{children}</HStack>
    </>
  );
}
