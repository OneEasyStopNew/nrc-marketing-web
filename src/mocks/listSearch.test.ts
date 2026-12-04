import { describe, expect, it } from 'vitest';
import { searchList } from './listSearch';

const rows = [
  { id: 'a', tabs: ['upcoming'] },
  { id: 'b', tabs: ['upcoming', 'attention'] },
  { id: 'c', tabs: ['history'] },
] as const;
const query = { sort: 'id', direction: 'asc', page: 1, page_size: 20 } as const;
const run = (show: string[]) => searchList(rows, query, {
  id: (r) => r.id, text: (r) => r.id, group: { of: (r) => r.tabs, show }, sortValue: (r) => r.id,
});

describe('searchList groups', () => {
  it('counts a row in every tab it belongs to', () => {
    expect(run([]).counts).toEqual({ upcoming: 2, attention: 1, history: 1 });
  });
  it('shows a row under each of its tabs', () => {
    expect(run(['attention']).items.map((r) => r.id)).toEqual(['b']);
    expect(run(['upcoming']).items.map((r) => r.id)).toEqual(['a', 'b']);
  });
});
