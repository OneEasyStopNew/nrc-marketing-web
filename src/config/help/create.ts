import type { Term, TourStep } from './types';

/** Words on the create page, shown behind its info icons. */
export const CREATE_TERMS = {
  approvedFacts: { term: 'Approved facts', meaning: 'The study details approved for Marketing, shown as they were approved. You cannot edit them, and the post is checked against them.' },
  brief: { term: 'Brief', meaning: 'Describe the post and the picture you want: the image is generated from this brief. It is checked against the study facts and rules before anything is generated.' },
  imageText: { term: 'Text on the image', meaning: 'Words the image model draws into the picture. They are saved with each version and checked along with the brief and caption.' },
} satisfies Record<string, Term>;

/** The create page tour, in order. */
export const CREATE_TOUR: TourStep[] = [
  { target: 'create-entry', optional: true, title: 'Two ways to start', text: 'Create with AI to write a brief and generate a post, or check a post the client already made.' },
  { target: 'create-study', title: 'Choose the study', text: 'Pick the recruiting study the post is for. Its approved facts show below; read them before you write.' },
  { target: 'create-format', optional: true, title: 'Format and language', text: 'Choose where the post goes and in which language. You set these once, when you create the draft.' },
  { target: 'create-brief', title: 'Write the brief', text: 'Describe the image and message you want. Words that checks flag are underlined here. The caption box sits below it.' },
  { target: 'create-image-text', optional: true, title: 'Words on the image', text: 'Choose No text or With words. Your answer decides which image models you can pick later.' },
  { target: 'create-draft', title: 'Create the draft', text: 'Nothing is saved until you click this. After that your changes save by themselves as new versions.' },
  // The preview panel slides in once the draft exists ("Create post flow", 3 Dec 2026), so a new post has no preview yet.
  { target: 'create-preview', optional: true, title: 'Live preview', text: 'See how the post will look as you type, with the save status beside it.' },
];
