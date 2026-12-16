import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import type { TablePlugin } from '@astryxdesign/core/Table';

const CONTROL = 'a, button, input, select, textarea, label, [role="button"], [role="link"], [role="combobox"]';
/** The click was on a control inside the row, not on the row itself. */
const onControl = (target: EventTarget | undefined, row: HTMLElement): boolean => {
  const control = (target as Element | undefined)?.closest?.(CONTROL);
  return !!control && control !== row;
};

/**
 * Makes every body row of an Astryx Table open its item: a click anywhere on
 * the row, or Enter or Space while the row has keyboard focus. The row joins
 * the keyboard order so the action does not depend on a pointer. Clicks and keys
 * on a control in the row (a link, a button) stay with that control.
 * `hasLink`: the row already holds a link to the same place, which is its keyboard
 * stop, so the row itself does not add a second one.
 */
export function rowOpens<T extends Record<string, unknown>>(onOpen: (item: T) => void, { hasLink }: { hasLink?: boolean } = {}): TablePlugin<T> {
  return {
    // One row per item, as the table already has.
    rowModel: 'flat',
    transformBodyRow: (props, item) => ({
      ...props,
      htmlProps: {
        ...props.htmlProps,
        ...(hasLink ? {} : { tabIndex: 0 }),
        style: { ...props.htmlProps.style, cursor: 'pointer' },
        onClick: (e) => {
          props.htmlProps.onClick?.(e);
          if (onControl(e.target, e.currentTarget)) return;
          onOpen(item);
        },
        onKeyDown: (e) => {
          props.htmlProps.onKeyDown?.(e);
          if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
          // Space would otherwise scroll the page.
          e.preventDefault();
          onOpen(item);
        },
      },
    }),
  };
}

/** `rowOpens` for a table whose rows each hold a link: the whole row goes where that link goes. `href` must be a stable function. */
export function useRowLink<T extends Record<string, unknown>>(href: (item: T) => string): TablePlugin<T> {
  const navigate = useNavigate();
  return useMemo(() => rowOpens<T>((item) => { void navigate(href(item)); }, { hasLink: true }), [navigate, href]);
}
