/**
 * Built features that are not in the current delivery plan, checked against
 * the NRC Jira tickets on 11 Nov 2026. Each one shows the in-development
 * screen (pages/shared/ui InDevelopment) where it would appear; its own code
 * stays in place. Set an entry to false when the feature is planned.
 */
export const IN_DEVELOPMENT = {
  /** Role dashboards and recent activity on Home: in no ticket. */
  dashboards: true,
  /** Team page, inviting people and changing roles: in no ticket. */
  team: true,
  /**
   * The approvals queue and reviewer decisions (NRC-23 full scope): "Formal
   * approvals" are outside the 13 Nov demo, and the backend has no /approvals
   * endpoints yet.
   */
  approvals: true,
  /** Publications (NRC-24): outside the demo. */
  publications: true,
  /** Connected accounts (NRC-24): outside the demo. */
  accounts: true,
  /**
   * Removing a file from the media library (NRC-18). Uploading is live (Firoz's NRC-3,
   * POST /assets/uploads), but the backend has no remove or archive endpoint yet. Set to false
   * when it has one: the Remove dialog in MediaPage.tsx then runs again, and the
   * IN_DEVELOPMENT.mediaRemove branch in e2e/workspace.spec.ts needs updating.
   */
  mediaRemove: true,
  /** Video in the media library (NRC-18): "video remains later". */
  mediaVideo: true,
  /**
   * The list of drafts (`GET /creatives`): not in the backend's API or its
   * documentation (only POST /creatives exists; GET answers 405). While true
   * the app does not call it. Used by "Your drafts" on Create post and the
   * Validation start page.
   */
  draftList: true,
  /**
   * Checking a client's existing post without generating (NRC-41). The
   * endpoints are a frontend proposal (api/clientPosts.ts) until Dinesh's
   * NRC-40 and Firoz's uploads (NRC-3) and validators (NRC-8/9) exist. While
   * true, real builds hide the entry; the simulation shows it so the screens
   * can be built and reviewed. Set to false when the backend endpoints are live.
   */
  validationOnly: true,
  /**
   * The optional, paid AI fix of a flagged client image (NRC-41). Needs the
   * generation service (Firoz, NRC-5) and the proposed /client-posts/{id}/ai-fixes
   * endpoints (Dinesh, NRC-40). While true, real builds do not offer it; the
   * simulation does. Set to false when those endpoints are live.
   */
  clientAiFix: true,
  /**
   * Usage and balance (NRC-44). The endpoints are a frontend proposal
   * (api/usage.ts) until Firoz's NRC-42/NRC-43 exist. Set to false when they are live.
   */
  usage: true,
  /**
   * Dashboards (NRC-46). The analytics endpoint is a frontend proposal
   * (api/analytics.ts) until Dinesh's NRC-45 exists. Set to false when it is live.
   */
  analytics: true,
  /**
   * Choosing the image model and "Text in image" (NRC-21). Needs Firoz's
   * GET /generation-models and Dinesh's image_text. Set to false when both are live.
   */
  modelChoice: true,
  /**
   * One "Validate version" button that checks the brief, caption and image
   * together, with a tabbed results page (NRC-7). Needs Firoz's
   * POST/GET /validations/text-sets (feature/NRC-7-one-click-validation, not
   * merged). While true, real builds keep the separate Validate, Check caption
   * and Check image buttons. Set to false when it is merged.
   */
  oneClickValidation: true,
  /**
   * The words on the image saved with each version and checked with the brief
   * and caption (Create post design, 2 Dec 2026). Saving them needs Dinesh's
   * NRC-2 image_text (pull requests #32 and #35, not merged); checking them
   * needs Firoz's text sets to accept an image_text field, which no backend
   * branch does yet. While true, real builds show neither; the simulation does.
   * Set to false when both are live.
   */
  imageTextValidation: true,
  /**
   * A draft goes into the reviewer queue by itself once every check of its current version
   * passed (NRC-12's next action REVIEW, NRC-23's reviewer queue), and the draft shows where
   * its review stands. Needs a backend list of the drafts ready for review, which Dinesh's
   * NRC-12 does not have yet. While true, real builds keep "Draft for review"; the
   * simulation runs the queue. Set to false when the list endpoint is live.
   */
  reviewQueue: true,
  /**
   * Meta ads (NRC-55): run an approved, published Facebook post as an ad, the
   * second-person approval, the emergency stop and spend per campaign. The
   * endpoints are a frontend proposal (api/ads.ts) until NRC-51/52/53/54 exist.
   * While true, real builds show the in-development screen; the simulation
   * shows the screens with sample data, labelled as the next release. Set to
   * false when the endpoints are live.
   */
  ads: true,
} as const;
