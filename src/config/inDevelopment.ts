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
   * The approvals queue (NRC-23): live on POST /approvals/search (NRC-12, in API main). A row
   * opens the post's review page, where the decision is recorded (POST /approvals).
   */
  approvals: false,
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
   * and caption (Create post design, 2 Dec 2026). Saving them is Dinesh's NRC-2
   * (#32, #35); checking them is API #56 (NRC-7) and generating with them on
   * Ideogram is API #59 (NRC-10). Live from NRC-60 (7 Dec 2026).
   */
  imageTextValidation: false,
  /**
   * A draft goes into the reviewer queue by itself once every check of its current version
   * passed (NRC-12's next action REVIEW, NRC-23's reviewer queue), and the draft shows where
   * its review stands. Needs a backend list of the drafts ready for review, which Dinesh's
   * NRC-12 does not have yet. While true, real builds keep "Draft for review"; the
   * simulation runs the queue. Set to false when the list endpoint is live.
   */
  reviewQueue: true,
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
