import { describe, expect, it } from 'vitest';
import { textLimitsOf } from './capabilities';
import { CAPTION_MAX, IMAGE_TEXT_MAX, PROMPT_MAX } from './creatives';

const limits = {
  prompt_max_chars: 3000, caption_max_chars: 1800, image_text_max_chars: 300, image_text_max_lines: 2,
  headline_max_chars: 40, audience_max_chars: 200, visual_instructions_max_chars: 500, destination_url_max_chars: 2048,
  generation_text_max_chars: 5000,
};

describe('textLimitsOf', () => {
  it('uses the built-in limits until the backend answers', () => {
    expect(textLimitsOf(undefined)).toEqual({ prompt: PROMPT_MAX, caption: CAPTION_MAX, imageText: IMAGE_TEXT_MAX });
  });

  it('takes the brief and caption limits from the backend', () => {
    const l = textLimitsOf(limits);
    expect(l.prompt).toBe(3000);
    expect(l.caption).toBe(1800);
  });

  it('keeps the words on the image to one short line even when the backend allows more', () => {
    expect(textLimitsOf(limits).imageText).toBe(IMAGE_TEXT_MAX);
    expect(textLimitsOf({ ...limits, image_text_max_chars: 40 }).imageText).toBe(40);
  });
});
