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
  /**
   * The publishing planner at /marketing/publications/planner (NRC-24, NRC-39): the calendar and
   * scheduling to several networks, on sample data. Outside the demo; the next release. The
   * Publications list itself runs on the backend's GET /publications (API main e51d4a8) and is
   * not behind this flag.
   */
  publishingPlanner: true,
  /** Connected accounts (NRC-13, in API main): the Meta connect flow is live. */
  accounts: false,
  /**
   * Removing a file from the media library (NRC-18): POST /assets/{id}/archive and
   * /restore are in API main (Firoz's NRC-3, #48), so the Remove dialog in MediaPage.tsx runs.
   */
  mediaRemove: false,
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
   * Choosing the image model and "Text in image" (NRC-21): GET /generation-models
   * (Firoz, NRC-10 #24) and image_text on the creative (Dinesh, NRC-2 #32/#35) are in API main.
   */
  modelChoice: false,
  /**
   * One "Validate version" button that checks the brief, caption and image
   * together, with a tabbed results page (NRC-7): POST/GET /validations/text-sets
   * are in API main (Firoz, #31).
   */
  oneClickValidation: false,
  /**
   * The words on the image saved with each version and checked with the brief
   * and caption (Create post design, 2 Dec 2026). Saving them is in API main
   * (Dinesh's NRC-2 image_text, #32 and #35), but checking them is not: main's
   * ValidationInputKind is only brief, text and image (checked 4 Dec 2026). While
   * true, real builds show neither; the simulation does. Set to false when the
   * text sets check image_text.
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
   * Run as ad and campaigns (NRC-55): run an approved, published Facebook post as an ad, the
   * second-person approval, the emergency stop and spend per campaign. The endpoints are a
   * frontend proposal (api/ads.ts) until NRC-52/53/54 exist. While true, real builds label these
   * "Available Dec 15" on the Ads page and never call /ads/*; the simulation shows the screens
   * with sample data. The ad account itself (NRC-51, API PR #55, api/adAccounts.ts) is live and
   * not behind this flag. Set to false when the campaign endpoints are live.
   */
  adCampaigns: true,
} as const;

export type InDevelopmentFeature = keyof typeof IN_DEVELOPMENT;

/**
 * Whether a feature is hidden as in development: real builds follow IN_DEVELOPMENT, the
 * simulation shows every built feature. The hook useInDevelopment (pages/shared/ui) reads the
 * simulation from the sign-in; the menu uses this directly.
 */
export function inDevelopmentNow(feature: InDevelopmentFeature, simulation: boolean): boolean {
  return IN_DEVELOPMENT[feature] && !simulation;
}
