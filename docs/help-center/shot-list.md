# Shot list: screenshots to retake (17 Dec 2026)

The article text was checked against the code on 17 Dec 2026. These images no longer match the app. Retake each on
staging (real data, no personal data in view), keep the same file name unless a new one is given, then run
`npm run help:build`.

## Must retake (the picture shows something that is gone or different)

| Image | Article | What is wrong now |
| --- | --- | --- |
| s-posts-tabs-filters.png | how-to-find-a-post | Old list with a Brief column; now number cards and a Post column with the versions line. Article has a placeholder |
| s-posts-filter-open.png | how-to-find-a-post | Old list behind the filter. Article has a placeholder |
| s-posts-panel.png | how-to-find-a-post | Shows the removed Compliance check panel; needs the Version N side panel |
| s-posts-versions.png (new) | how-to-find-a-post | A post row opened with Versions of this post |
| publications-ready.png | how-to-pause-publishing | Pause publishing is now at the top right of the page. Article has a placeholder |
| s-home-top.png | how-to-read-your-home-page | Four tiles; Home has five (Failed posts). Top bar says Guide, now Help |
| s-home-drafts.png, s-home-team-charts.png, s-home-drafts-chart.png, s-home-continue.png, s-home-review-queue.png | how-to-read-your-home-page | Old Home layout: cards without pictures, Continue is now a table, charts have a period button |
| s-account-menu.png | how-to-read-your-home-page | No Language choice |
| home-anatomy.png | what-is-nrc-connect-marketing | Old Home: four tiles, Guide, Rings/List switch |
| validation-results.png | how-to-read-your-check-results, how-to-generate-the-image | Shows Not given cards that no longer exist |
| s-media-upload.png, s-media-upload-yes.png | how-to-upload-to-the-media-library | Upload window changed (Release reference, The release covers Facebook, Release ends) |
| s-media-file-details.png | how-to-browse-the-media-library | Panel now has File, Study and Release sections |
| s-studies-list.png | how-to-find-and-open-a-study | Old table with an Open link; the row opens the study now |
| s-socialsets-list.png, s-socialsets-groups.png, s-socialset-dialog.png | how-to-give-people-publish-access | Open link on rows is gone |
| s-group-add-typed.png, s-group-added.png | how-to-give-people-publish-access | Field is now Add a person, Search by name |
| s-rulebook-rule.png | how-to-read-the-rulebook | Mandatory is now Must pass; Grid / List switch missing |
| s-rulebooks-versions.png | how-a-rulebook-version-becomes-active | Needs the Active rulebook card and the status filter |
| s-ads-scrolled.png | how-to-read-ad-spend-and-results | Spend and results is now boxes, a Day table and a Campaigns table |
| s-run-ad-choose.png, s-run-ad-post.png | how-to-run-a-post-as-an-ad | Posts show as ids; now name, version and caption |
| s-run-ad-site-error.png | this-site-is-not-one-of-the-studys-sites | Refusal shown as a corner note; now a message on the form |
| s-analytics-generation-top.png, s-analytics-generation-cost.png, s-analytics-compliance.png, s-analytics-social.png, s-analytics-chart.png, s-analytics-table.png | 3 analytics articles | Old page with tabs and the Can still change badge (now Still counting); cards without pictures |
| s-billing-top.png, s-billing-calculator.png, s-billing-attempts.png, s-billing-attempts-list.png | how-to-see-what-ai-generation-cost | New tile labels, the calculator is a table of models, five total boxes, five list columns |

## Retake when convenient (content right, small details old)

- s-publications-ready-2.png, s-publication-queued.png, s-publication-published.png, s-publication-scheduled.png, s-publish-when.png, publish-blocked.png: Pause publishing still in the page body; breadcrumb shows an id.
- s-planner-upcoming.png, s-planner-attention.png, s-planner-history.png, s-planner-calendar-month.png: header reads Accounts, now Account.
- s-accounts-cards.png, s-accounts-check.png, accounts-test-only.png, review-accounts.png: no platform logo beside the name.
- s-run-ad-filled.png, s-create-menu.png, s-check-files.png, studies-add-form.png.
- Every older capture shows Guide in the top bar (now Help) and the old footer.

## No longer used

- s-studies-list-right.png (the Open column is gone), s-media-videos-empty.png (video is live).

## Not confirmed from the code (check on staging while capturing)

- "An approval stays valid for 24 hours"; "Your own posts are not counted for you"; "Posts that already used the file are not changed".
- The label inside the CSV import file box; the Soul 2 price of $0.006 per image; "Video models are priced per second".

## State after the retake of 17 Dec 2026

46 pictures were retaken from staging with the all-roles account. These ten still show the older screen, because staging had no matching data or the picture needs an action that changes staging:

| Picture | Why it was not retaken |
| --- | --- |
| `s-publications-ready-2.png` | No approved post is waiting on staging, so there is no row with Publish |
| `s-publication-queued.png` | No queued publication exists on staging |
| `s-publication-scheduled.png` | No scheduled publication exists on staging |
| `s-publish-when.png` | The publish dialog needs an approved post |
| `publish-blocked.png` | The Publish post page needs an approved post |
| `s-planner-upcoming.png` | Upcoming is empty on staging |
| `s-accounts-check.png` | Needs a click on Check |
| `s-group-added.png` | Needs a click on Add |
| `s-run-ad-site-error.png` | Needs a submit |
| `s-account-menu.png` | The language choice was hidden on 17 Dec (NRC-102). Retake on staging once that build is deployed; the article shows a placeholder until then |

Text still to confirm against the screen: the Billing calculator when the balance is old ("Not known"), the "Why jobs failed" card on Content generation, the status words of Other versions in the rulebook list, and the Social sets article naming only one set.
