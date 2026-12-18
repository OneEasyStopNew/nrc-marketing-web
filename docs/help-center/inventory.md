# Feature inventory: NRC Connect Marketing (staging)

Verified on https://staging.nationalresearchcenters.com/marketing on 15 Dec 2026 (00:30 to 06:40 IST),
signed in as a user with every role, with the Knee Osteoarthritis Pain Study (KOA-2027). Labels were read
from the page text, not from pixels. "Code" means checked in `nrc-marketing-web` or `nrc-marketing-api` main.

| Screen or capability | Primary actions | Secondary actions, states and messages | Verified | Articles |
| --- | --- | --- | --- | --- |
| Home | Manage team, Create post, Open the queue | Organisation overview tiles; Team members and Work in progress charts (chart/table, download); Your drafts tiles and chart (Curves/Tiles); Continue where you left off; Review queue | Staging | how-to-read-your-home-page |
| Account menu | Sign out | Light, Dark, System; roles (Read more) | Staging | how-to-read-your-home-page |
| Help menu | Page guide, Help center | Page guide only on pages with a tour | Code + unit tests (ships with NRC-81) | how-to-get-help-in-marketing |
| Page frame | Collapse, Expand sidebar | Folded side menu (icons, group panel); Version in the footer with the build on hover | Code | what-is-nrc-connect-marketing |
| Create post > Create with AI | Create draft | Study (Show facts / Hide facts), Post format, Language, Media Image/Video, Brief, Will the image show text? (No text / With words), Text on the image, Caption, Required wording, Your drafts list | Staging | how-to-create-a-post-with-ai |
| Draft page | Validate version N, Generate image, Generate again, Open final preview | Where it goes (fixed), Generation cost, Validation and generation (Open review page, Copy review link, View/Caption/Image results), Versions (Filter by, Search versions, Compare with now), Saved label | Staging | how-to-generate-the-image, how-to-see-a-drafts-versions-and-checks, how-to-see-what-a-draft-cost |
| Draft page > video step | Generate video, Generate again, Stop, Validate the video | Video model (default), Length, Shape, Resolution, Sound On/Off, Estimated cost and per-clip limit, the clip with its length and sound, Video check (Video results) | Staging | how-to-generate-a-video |
| Results page | Go back and generate image | Brief / Caption / Text on the image / Image cards; Checks; Findings; Policy evidence; Passed checks, Failed, Needs review, Not assessed | Staging (round 1) | how-to-read-your-check-results, what-to-do-when-a-check-needs-review |
| Final preview | Download validation report, Download review draft | Back to the draft | Staging | how-to-preview-and-download-a-draft |
| Create post > Check a post I already have | Save and check | Study, Post format, Language, People in the files (No/Yes/Not sure), Caption, Images or video | Staging | how-to-check-a-post-you-already-have |
| Content > Posts | Open full results, Edit brief / Open this version, Check now / Check again | Number cards; tabs Needs attention / Passed / All drafts; Search briefs; Check result, Review, Study, Updated, Created; one row per post named by its caption; row opens "Versions of this post" (Version, What changed, Caption, Brief, Image, Review, Saved; Read more; Checked or reviewed / All N); a version opens the "Version N" side panel; page numbers under the rows | Code (17 Dec, branch feature/NRC-ui-feedback-16-dec); screenshots pending | how-to-find-a-post |
| Content > Media | Upload, Remove from library | All / Images / Videos; Search this page; Grid / Table; file panel (Origin, Type, Made, From); Upload media (File, Study, Can a person be identified in it?, Release reference) | Staging | how-to-browse-the-media-library, how-to-upload-to-the-media-library, what-does-release-mean |
| Publishing > Needs approval | Open a post | Waiting for review / Decided / Out of date; Search the queue, Decision, Check result, Submitted | Staging | how-to-find-posts-waiting-for-approval |
| Review page | Approve, Request changes, Reject | Accounts, gap note for an image that needs review | Staging (round 1) | how-to-approve-a-post, how-to-approve-an-image-that-needs-your-eyes |
| Publishing > Scheduled and published | Publish now, Schedule post, Pause publishing | Approved, ready to publish; When (Now / At a set time, date, time, Time zone) | Staging | how-to-publish-an-approved-post, how-to-schedule-a-post-for-a-set-time, how-to-pause-publishing |
| Publication page | Reschedule, Cancel publication, Run as ad | Queued, Scheduled, Published; Details (Meta post id, Open the post on Facebook); Attempts | Staging | how-to-publish-an-approved-post, what-do-publication-statuses-mean |
| Publishing > Calendar (planner) | Schedule a post, Reschedule (Move the post), Cancel schedule | Upcoming / Calendar (Day/Week/Month, network filter) / Needs attention / History; "Next release · preview" note | Staging | how-to-use-the-publishing-planner, how-to-reschedule-or-cancel-a-scheduled-post |
| Error: publishing blocked by social set | | "Blocked: none of your access groups may publish to this account's social set" | Staging (round 1) | blocked-none-of-your-access-groups-may-publish |
| Ads | Run a post as an ad, Ad accounts, Emergency stop | Ad runs (Status, Study); Spend and results (Days, Sync now) | Staging (no ad run yet) | how-to-run-a-post-as-an-ad, how-to-read-ad-spend-and-results, what-is-the-emergency-stop |
| Run a post as an ad | Choose, Create paused ad | Study site, Radius (miles) 1-50, Youngest/Oldest age 18-64, Daily/Total, budget, Start/End date; errors "Enter 18 to 64.", "This site is not one of the study's sites." | Staging up to the refusal | how-to-run-a-post-as-an-ad, this-site-is-not-one-of-the-studys-sites |
| Settings > Ad accounts | Check now, Connect another ad account, Disconnect, Save settings | Meta ad account card; Study ad settings (IRB number, Monthly ad cap) | Staging | how-to-check-your-meta-ad-account, how-to-set-a-studys-ad-limits |
| Analytics | Download CSV | From, To, Study; Content generation / Compliance checks / Social posts; Chart / Table | Staging | 3 analytics articles |
| Settings > Studies | Import CSV, Add study, Open, Edit | Search studies, Availability, Facts approved, Order; study panel with Versions of the facts; Import (CSV file, Approved by, Approved on, Check file) | Staging | how-to-find-and-open-a-study, how-to-add-a-study, how-to-import-studies-from-a-csv, what-are-approved-facts-claims-and-disclosures |
| Settings > Rulebook | Rulebooks, Details | Search rules, Severity, Mandatory; versions Draft / In review / Active / Retired | Staging | how-to-read-the-rulebook, how-a-rulebook-version-becomes-active |
| Settings > Connected accounts | Connect an account, What it can publish, Check, Reconnect, Disconnect | What each network supports; Test only | Staging | how-to-connect-a-facebook-page-or-instagram-account, what-does-test-only-mean-in-connected-accounts |
| Settings > Social sets | New social set, New access group, Add, Take out, Save | Social sets / Access groups / History | Staging | how-to-give-people-publish-access |
| Settings > Billing and usage | Record balance (Console balance / Funds added), Monthly allocation, Download CSV | Balance, Reserved, Can be spent now; Cost calculator; Generation attempts | Staging | how-to-see-what-ai-generation-cost, how-to-record-the-provider-balance |
| Settings > Billing alerts | | Search alerts, State, Kind, Order; No billing alerts | Staging | how-to-use-billing-alerts |

## Text checked against the code on 17 Dec 2026

All 49 articles were checked against `src/` after the 16 and 17 Dec UI changes; 33 were corrected. The screenshots
that no longer match are listed in `shot-list.md` and must be retaken on staging.

## Open questions

- Activating an ad (second person) and the ad run page: not seen on staging. No ad exists until the API site presets (NRC-83) are deployed, and the ad stays paused until Prabhu sets a budget. Recapture `run-ad-*` and add an "activate an ad" article then.
- Rulebook: staging shows a placeholder rulebook; screenshots crop or pixelate its source line. Recapture once NRC's rulebook is active.
- Video: Media > Videos and Create post > Video need a video model enabled on staging.
- Team page (Manage team): hidden until `GET /members` exists.
- Screens that change with NRC-82: the Choose the post list (names instead of ids) and the planner time (no seconds). Recapture after the deploy.
