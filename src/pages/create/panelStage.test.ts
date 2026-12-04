import { describe, expect, it } from 'vitest';
import { panelCards, panelStage, textPassed } from './panelStage';
import type { CheckView } from './useDraftChecks';

const check = (kind: CheckView['kind'], variant: CheckView['variant']): CheckView => ({ kind, label: kind, variant, text: '', inProgress: false });
const stage = (s: Partial<Parameters<typeof panelStage>[0]>) => panelStage({ hasDraft: false, creating: false, textPassed: false, previewOpen: false, ...s });

describe('panelStage', () => {
  it('has no panel before a draft', () => expect(stage({})).toBe('none'));
  it('shows the saving panel while the draft is created', () => expect(stage({ creating: true })).toBe('saving'));
  it('is a draft until the text passes', () => expect(stage({ hasDraft: true })).toBe('draft'));
  it('passes once the text passed', () => expect(stage({ hasDraft: true, textPassed: true })).toBe('passed'));
  it('opens the preview whatever the text state', () => expect(stage({ hasDraft: true, previewOpen: true })).toBe('preview'));
});

describe('panelCards', () => {
  it('none and saving have no cards', () => {
    expect(panelCards('none')).toEqual([]);
    expect(panelCards('saving')).toEqual([]);
  });
  it('draft', () => expect(panelCards('draft')).toEqual(['checks', 'versions']));
  it('passed adds the cost last', () => expect(panelCards('passed')).toEqual(['checks', 'versions', 'cost']));
  it('preview first, then cost', () => expect(panelCards('preview')).toEqual(['preview', 'cost', 'checks', 'versions']));
});

describe('textPassed', () => {
  const none = { caption: null, image_text: null };
  it('needs the brief passed', () => expect(textPassed([check('brief', 'blocked')], none, false)).toBe(false));
  it('brief alone is enough when there is no caption or words', () => expect(textPassed([check('brief', 'done')], none, false)).toBe(true));
  it('a caption must pass too', () => expect(textPassed([check('brief', 'done'), check('text', 'neutral')], { caption: 'x', image_text: null }, false)).toBe(false));
  it('words on the image must pass too', () =>
    expect(textPassed([check('brief', 'done'), check('text', 'done'), check('image_text', 'waiting')], { caption: 'x', image_text: 'y' }, false)).toBe(false));
  it('all given parts passed', () =>
    expect(textPassed([check('brief', 'done'), check('text', 'done'), check('image_text', 'done')], { caption: 'x', image_text: 'y' }, false)).toBe(true));
  it('never while editing', () => expect(textPassed([check('brief', 'done')], none, true)).toBe(false));
});
