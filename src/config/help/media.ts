import type { Role, Term, TourStep } from './types';

/** Words on the media page, shown behind its info icons. */
export const MEDIA_TERMS = {
  uploads: { term: 'Uploads in progress', meaning: 'Files the server is still receiving or checking. A file joins the library only after the checks pass. Files it refused are listed under Uploads not added.' },
  release: { term: 'Release', meaning: 'Written permission from a person shown in a file to use their picture. Here it is what the uploader declared; the app does not check the release itself.' },
  releaseStatus: { term: 'Release status', meaning: 'Whether a release is on record for this file. A missing or expired release stops a post that uses the file from being approved or published.' },
} satisfies Record<string, Term>;

/** Creators and administrators can upload and remove files. */
const WRITE: Role[] = ['creator', 'admin'];

/** The media page tour, in order. */
export const MEDIA_TOUR: TourStep[] = [
  { target: 'upload-media', for: WRITE, title: 'Upload a picture', text: 'Add an image from your computer. You choose the study and say whether a person can be seen in it.' },
  { target: 'media-filters', title: 'Find a file', text: 'Show all files, only images or only videos, search by draft, file or person, and switch between grid and table.' },
  { target: 'media-files', title: 'Your media library', text: 'Generated images and checked uploads, newest first. Click one to see its details, its release and the draft it came from.' },
  { target: 'uploads-progress', optional: true, title: 'Files being checked', text: 'Uploads the server is still checking, or refused, wait here with the reason. They reach the library once the checks pass.' },
];
