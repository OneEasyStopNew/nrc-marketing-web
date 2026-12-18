/**
 * Built features that are not in the current delivery plan, checked against
 * the NRC Jira tickets on 11 Nov 2026. Each one shows the in-development
 * screen (pages/shared/ui InDevelopment) where it would appear; its own code
 * stays in place. Set an entry to false when the feature is planned.
 */
export const IN_DEVELOPMENT = {
  /**
   * Role dashboards and recent activity on Home. Live: GET /members and POST /activity/search
   * (API PR "members lookup/list, activity search", 15 Dec 2026), and the accounts from
   * GET /channel-accounts (api/workspace.ts connectedAccounts).
   */
  dashboards: false,
  /**
   * The Team page. Shown in real builds from 15 Dec 2026 (Praneeth) as a list to read: GET /members
   * (API #142) gives each person's name, roles and whether they are active.
   */
  team: false,
  /**
   * Inviting a person and changing roles on the Team page: POST /members and PATCH /members/{id}.
   * Neither is in the API (#142 has the list and the name lookup only), so real builds show the
   * list without them. Set to false when both are live.
   */
  teamManage: true,
  /**
   * The approvals queue (NRC-23): live on POST /approvals/search (NRC-12, in API main). A row
   * opens the post's review page, where the decision is recorded (POST /approvals).
   * Safe before API #70 (gap acknowledgements) ships: the page asks for gap notes only when the
   * manifest lists gap_acknowledgements_required, which only #70 sends. Without #70 a coverage gap
   * is a VALIDATION_INCOMPLETE blocker, so Approve stays off and the API refuses the approval
   * (tests in pages/approvals/PostReview.test.tsx, "on an API without PR 70").
   */
  approvals: false,
  /**
   * The publishing planner at /marketing/publications/planner (NRC-24, NRC-39): the calendar and
   * scheduling to several networks, on sample data. Outside the demo; the next release. The
   * Publications list itself runs on the backend's GET /publications (API main e51d4a8) and is
   * not behind this flag.
   */
  // Shown in real builds from 15 Dec 2026 (Praneeth: every built change has to show on staging).
  publishingPlanner: false,
  /** Connected accounts (NRC-13, in API main): the Meta connect flow is live. */
  accounts: false,
  /**
   * Connecting an X account on Connected accounts (NRC-71): start, confirm, check and reconnect on
   * /integrations/x/... from Dinesh's API PR #97. While true, real builds hide X in the Connect menu
   * and the Check and Reconnect buttons of X accounts (the API answers 404 before #97); listed X
   * accounts and their Disconnect still show. Set to false when #97 is in API main.
   */
  xConnect: true,
  /**
   * Removing a file from the media library (NRC-18): POST /assets/{id}/archive and
   * /restore are in API main (Firoz's NRC-3, #48), so the Remove dialog in MediaPage.tsx runs.
   */
  mediaRemove: false,
  /**
   * Video in the media library (NRC-18): upload, the Videos filter and the player (GET /assets/upload-limits
   * video_types, VideoInfo). Needs the media worker that processes video (NRC-69, API #118): without
   * it an accepted MP4 would stay processing forever (Vishnu's review of web PR #28). Shown from
   * 15 Dec 2026: #118 is in API main and the staging chart runs the worker at 1 replica
   * (values-staging.yaml mediaWorker). Still to confirm on staging with this build: a real MP4
   * reaches READY and a bad video is rejected. Set back to true if an MP4 stays processing.
   */
  mediaVideo: false,
  /**
   * The list of drafts: POST /creatives/search (API #62, body DraftQuery; there
   * is no GET /creatives, which answers 405). Used by "Your drafts" on Create
   * post and the Validation start page.
   */
  draftList: false,
  /**
   * Usage and balance (NRC-44) on Firoz's NRC-42/NRC-43 (API #83 and #122). Live: both are in
   * API main and on staging (batches 3b and 3c, 14 Dec).
   */
  usage: false,
  /**
   * Dashboards (NRC-46). Live on Dinesh's analytics API (NRC-45): /analytics/generation,
   * /validation and /social (api/analytics.ts).
   */
  analytics: false,
  /**
   * Export on Dashboards (NRC-46): one file of all three reports, built in the background, on
   * Dinesh's API PR #114 (NRC-45, not merged): POST /analytics/exports, GET /{id}, GET /{id}/download
   * (api/analyticsExports.ts). Set to false when #114 is in API main.
   */
  analyticsExport: true,
  /**
   * The figures Dinesh's API PR #101 (NRC-45, not merged) adds to Dashboards: approved and
   * published counts and Meta engagement per network, day and post on Social posts, image checks
   * on Validation, and the cost per usable image on Image generation. The page reads #101's
   * shapes either way (api/analytics.ts), so an API with #101 never breaks it; while true, real
   * builds keep today's view. #101 is in API main (batch 2b, #130) and on staging from 12 Dec.
   */
  engagement: false,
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
  /**
   * Search, availability and date filters, order and a total on the Studies page (8 Dec 2026).
   * Needs POST /studies/search (a frontend proposal in api/studies.ts) from Dinesh: GET /studies
   * takes only cursor and limit. While true, real builds keep the plain paged list; the
   * simulation runs the filters. Set to false when the endpoint is live.
   */
  // Shown in real builds from 15 Dec 2026 (Praneeth: every built change has to show on staging).
  studySearch: false,
  /**
   * Adding, editing and importing studies (NRC-73) on Dinesh's API PR #94 (NRC-72):
   * POST /studies, /studies/{id}/snapshots, /studies/import and GET /studies/imports, admins only
   * (membership:manage). Live: the Studies page is the admins' page, as NRC-73 says ("a creator or
   * reviewer login does not see the Studies page"); everyone still picks studies on Create post.
   * #94 is in API #133 (batch 3b), going to staging on 14 Dec.
   */
  studyAdmin: false,
  /**
   * "Check a video" in the video step and the video results (NRC-19 on Firoz's NRC-9, API PR #110,
   * in API main since 14 Dec). An API without #110 refuses input_kind video (422). Set to false in
   * the deploy that puts #110 on staging. API #110 is on staging (14 Dec), and the video rules (API #136,
   * #138) since 15 Dec, so shown.
   */
  videoValidation: false,
  /**
   * Video generation in Create post (NRC-10 on Firoz's API PR #108, in API main since 12 Dec): step 3
   * asks Image or Video, and for a video step 4 offers model, length, sound and shape from GET
   * /video-models. An API without #108 has no /video-models and refuses kind video_generation. Set to
   * false in the deploy that puts #108 on staging. API #108 is on staging (14 Dec), and the video
   * rules (API #136, #138) since 15 Dec, so shown.
   */
  videoGeneration: false,
  /**
   * Approve and publish a checked client post (NRC-40 "Check an existing post", Dinesh's API #99):
   * GET /client-creatives/{id}/approval-manifest and /approvals, and creative_kind client_creative
   * on POST /approvals and POST /publications. #99 is in API #133 (batch 3b), going to staging on 14 Dec.
   */
  clientApproval: false,
  /**
   * One post to several accounts (NRC-68): one approval for up to 10 accounts and one publish that
   * makes a publication per account (Dinesh's API PR #93). #93 is on staging (14 Dec), so real
   * builds now offer several accounts.
   */
  multiAccount: false,
  /**
   * Several images in one post (NRC-32 Instagram carousel and Facebook multi-photo, Dinesh's API
   * PR #100; NRC-34/36 Threads and LinkedIn, #106): the draft lists its images in order
   * (PUT /creatives/{id}/media-items), the review shows each image with its own check and blockers,
   * and the post is published as multi_image. Neither PR is merged; until they ship, real builds keep
   * one image per post. Set to false in the deploy that ships API #100.
   */
  multiImage: true,
  /**
   * The "Needs IRB" notice (NRC-66) on a check result and on the approval review page. Reads
   * irb_flag on a validation run and irb_needed / irb_flags on the approval manifest, from
   * Firoz's API #121 (NRC-67, open). Every field is optional, so today's API still loads.
   * #121 is on API main and staging (batch 1, #128, 12 Dec).
   */
  needsIrb: false,
  /**
   * "Post for ad?" and the IRB details on the review page (NRC-12): Dinesh's API #81. The API
   * refuses fields it does not know (422), so until #81 ships, real builds do not ask. Set to false
   * in the deploy that ships API #81 with this web build (Vishnu's review of web PR #23).
   */
  postForAd: true,
  /**
   * The study's apply page on Ads, where an ad sends people, and the ad's results (NRC-55 on
   * Dinesh's NRC-63, API PR #86, not merged). Vishnu (9 Dec): stays hidden until the matched build
   * passes the link, no-link and rejected-host checks on staging. Set to false then.
   */
  applyLink: true,
  /**
   * The IRB number as optional in Study ad settings (NRC-65, Dinesh's API #90). An API before #90
   * refuses a cap saved without an IRB number, so until #90 ships, real builds keep it required
   * and never send it blank (Vishnu's review of web PR #27). Set to false in the deploy that
   * ships API #90 with this web build.
   */
  optionalIrb: true,
  /**
   * The Language choice (English or Español) in the account menu. Turned on 15 Dec 2026
   * (Praneeth: "apply the Spanish and English selection switch in the profile"). The Spanish is a
   * draft by the web team that NRC has not checked yet. Hidden again on 17 Dec 2026: the Spanish
   * work continues under NRC-102 (saved choice, dates, reports, tests); until then a real build is
   * English only. Development and simulation builds still show the choice.
   */
  spanish: true,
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
