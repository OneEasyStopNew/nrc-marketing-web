import type { ReactNode, ReactElement } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Drawer as AxDrawer, DrawerHeader } from '@astryxdesign/core/Drawer';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Icon, type IconName } from './Icon';

const SIZES = { md: 480, lg: 560, xl: 820 };

/**
 * Modal: an Astryx Dialog laid out the library's way (DialogHeader, content,
 * footer in a Layout). A regulatory dialog cannot be closed by Escape or the
 * backdrop.
 */
export function Modal({ open, onClose, title, subtitle, icon, regulatory, children, footer, size = 'md', readOnlyBody }: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; icon?: IconName; regulatory?: boolean; children: ReactNode; footer?: ReactNode; size?: keyof typeof SIZES;
  /** A long body with no button or link: keyboard users can focus it and scroll with the arrow keys (axe scrollable-region-focusable). */
  readOnlyBody?: boolean;
}): ReactElement {
  const close = (o: boolean) => { if (!o) onClose(); };
  return (
    <Dialog isOpen={open} onOpenChange={close} width={SIZES[size]} maxHeight="92dvh" purpose={regulatory ? 'required' : 'info'}>
      <Layout
        header={<DialogHeader title={title} subtitle={subtitle} startContent={icon || regulatory ? <Icon name={icon ?? 'shield'} color={regulatory ? 'purple' : undefined} /> : undefined} onOpenChange={close} />}
        content={<LayoutContent tabIndex={readOnlyBody ? 0 : undefined}>{children}</LayoutContent>}
        footer={footer ? <LayoutFooter hasDivider><HStack gap={2} hAlign="end" vAlign="center" wrap="wrap">{footer}</HStack></LayoutFooter> : undefined}
      />
    </Dialog>
  );
}

/** Side drawer (Astryx Drawer) for a record's details, with an optional footer. */
/** The side panel's width unless a caller sets another; a `media` image fills it edge to edge. */
export const DRAWER_WIDTH = 560;

export function Drawer({ open, onClose, title, subtitle, badge, children, footer, width, media }: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; badge?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number;
  /** An image shown edge to edge under the header, with no space around it (the Media panel, 8 Dec 2026). */
  media?: ReactNode;
}): ReactElement {
  const close = (o: boolean) => { if (!o) onClose(); };
  return (
    <AxDrawer isOpen={open} onOpenChange={close} label={typeof title === 'string' ? title : 'Details'} width={width ?? DRAWER_WIDTH}>
      <Layout
        header={<DrawerHeader title={title} subtitle={subtitle} endContent={badge} onOpenChange={close} hasDivider />}
        content={media
          ? <LayoutContent padding={0}><VStack>{media}<VStack padding={5}>{children}</VStack></VStack></LayoutContent>
          : <LayoutContent>{children}</LayoutContent>}
        footer={footer ? <LayoutFooter hasDivider><HStack gap={2} hAlign="end" vAlign="center" wrap="wrap">{footer}</HStack></LayoutFooter> : undefined}
      />
    </AxDrawer>
  );
}

export { Tooltip } from './Tooltip';
