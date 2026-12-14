import { describe, expect, it } from 'vitest';
import { postTitle, shorten, UNTITLED_POST } from './postTitle';

describe('postTitle', () => {
  it('uses the brief, then the study, then the caption', () => {
    expect(postTitle({ prompt: '\n Invite adults with asthma \nmore', study_title: 'Asthma', caption: 'Hi' })).toBe('Invite adults with asthma');
    expect(postTitle({ prompt: '  ', study_title: 'Asthma study', caption: 'Hi' })).toBe('Asthma study');
    expect(postTitle({ caption: 'Join us' })).toBe('Join us');
    expect(postTitle({})).toBe(UNTITLED_POST);
  });

  it('cuts a long title at a word and marks the cut', () => {
    expect(shorten('Adults with high blood pressure may join a paid research study near you', 40)).toBe('Adults with high blood pressure may join…');
    expect(shorten('short', 40)).toBe('short');
  });
});
