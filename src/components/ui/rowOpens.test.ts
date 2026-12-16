// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { BodyRowRenderProps } from '@astryxdesign/core/Table';
import { rowOpens } from './rowOpens';

/** A table row that opens its item: a click anywhere on it, or Enter or Space when it has focus. */

interface Item extends Record<string, unknown> { id: string }
const ITEM: Item = { id: 'cr-1' };
const base = (htmlProps: BodyRowRenderProps['htmlProps'] = {}): BodyRowRenderProps => ({ htmlProps, xstyle: [], children: null });

const setup = (htmlProps?: BodyRowRenderProps['htmlProps']) => {
  const opened: string[] = [];
  const plugin = rowOpens<Item>((item) => opened.push(item.id));
  // The plugin always defines the row transform.
  const row = plugin.transformBodyRow!(base(htmlProps), ITEM, 0).htmlProps;
  return { opened, plugin, row };
};

const ROW = {} as HTMLTableRowElement;
const key = (k: string, target: EventTarget = ROW) => {
  const preventDefault = vi.fn();
  return { preventDefault, event: { key: k, target, currentTarget: ROW, preventDefault } as unknown as KeyboardEvent<HTMLTableRowElement> };
};

describe('rowOpens', () => {
  it('opens the row\'s item on a click anywhere in the row', () => {
    const { opened, row } = setup();
    row.onClick?.({} as MouseEvent<HTMLTableRowElement>);
    expect(opened).toEqual(['cr-1']);
  });

  it('leaves a click on a link or button in the row to that control', () => {
    const { opened, row } = setup();
    const tr = document.createElement('tr');
    tr.innerHTML = '<td><a href="/x"><span>Name</span></a> words</td>';
    row.onClick?.({ target: tr.querySelector('span'), currentTarget: tr } as unknown as MouseEvent<HTMLTableRowElement>);
    expect(opened).toEqual([]);
    row.onClick?.({ target: tr.querySelector('td'), currentTarget: tr } as unknown as MouseEvent<HTMLTableRowElement>);
    expect(opened).toEqual(['cr-1']);
  });

  it('adds no second keyboard stop when the row already holds a link', () => {
    expect(rowOpens<Item>(() => undefined, { hasLink: true }).transformBodyRow!(base(), ITEM, 0).htmlProps.tabIndex).toBeUndefined();
  });

  it('puts the row in keyboard order', () => {
    expect(setup().row.tabIndex).toBe(0);
  });

  it('opens on Enter', () => {
    const { opened, row } = setup();
    row.onKeyDown?.(key('Enter').event);
    expect(opened).toEqual(['cr-1']);
  });

  it('opens on Space without scrolling the page', () => {
    const { opened, row } = setup();
    const { event, preventDefault } = key(' ');
    row.onKeyDown?.(event);
    expect(opened).toEqual(['cr-1']);
    expect(preventDefault).toHaveBeenCalled();
  });

  it('leaves every other key alone', () => {
    const { opened, row } = setup();
    const { event, preventDefault } = key('Tab');
    row.onKeyDown?.(event);
    expect(opened).toEqual([]);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('ignores a key pressed inside a control in the row', () => {
    const { opened, row } = setup();
    row.onKeyDown?.(key('Enter', {} as HTMLButtonElement).event);
    expect(opened).toEqual([]);
  });

  it('keeps what the table and other plugins already set on the row', () => {
    const { row } = setup({ id: 'row-1', 'aria-rowindex': 2 });
    expect(row.id).toBe('row-1');
    expect(row['aria-rowindex']).toBe(2);
  });

  it('still runs a click handler that was already on the row', () => {
    const earlier = vi.fn();
    const { opened, row } = setup({ onClick: earlier });
    row.onClick?.({} as MouseEvent<HTMLTableRowElement>);
    expect(earlier).toHaveBeenCalledOnce();
    expect(opened).toEqual(['cr-1']);
  });

  it('keeps one row per item, so the table stays a plain list of rows', () => {
    expect(setup().plugin.rowModel).toBe('flat');
  });
});
