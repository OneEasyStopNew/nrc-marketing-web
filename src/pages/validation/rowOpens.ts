import type { TablePlugin } from '@astryxdesign/core/Table';

/**
 * Makes every body row of an Astryx Table open its item: a click anywhere on
 * the row, or Enter or Space while the row has keyboard focus. The row joins
 * the keyboard order so the action does not depend on a pointer. Keys pressed
 * inside a control in the row stay with that control.
 */
export function rowOpens<T extends Record<string, unknown>>(onOpen: (item: T) => void): TablePlugin<T> {
  return {
    // One row per item, as the table already has.
    rowModel: 'flat',
    transformBodyRow: (props, item) => ({
      ...props,
      htmlProps: {
        ...props.htmlProps,
        tabIndex: 0,
        onClick: (e) => {
          props.htmlProps.onClick?.(e);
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
