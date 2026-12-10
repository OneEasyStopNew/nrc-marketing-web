# Workspace endpoints: proposed contracts

**Status: proposal from the web app, not in `contracts/openapi.json`.** The
Media, Rules, Approvals, Publications, Connected accounts and Team pages, plus
the role dashboards, call these endpoints. The real API answers 404/405/501
today, and each page then shows "Not available yet" instead of failing. In
simulation (`VITE_AUTH_MODE=simulation`) the mock server in `src/mocks/api.ts`
implements them, including the rules below.

Types are in `src/api/workspace.ts`. Field names follow the existing
contracts: snake_case, ISO 8601 UTC timestamps, and errors as
`application/problem+json` with `code`, `request_id` and `errors[]`
(`loc`/`msg`/`type`), the same as `/creatives`.

Common to every endpoint:

- `Authorization: Bearer …` and `X-Tenant-Id`, as today. Every list is scoped
  to the tenant.
- A missing capability returns **403** `FORBIDDEN`. The page then shows the
  "not available with your role" state.
- `POST` that creates something takes an `Idempotency-Key`. A repeat with the
  same key returns the first result.
- Every list is paged, filtered and sorted **on the server** (see the next
  section). A tenant will have thousands of drafts, posts, checks, approvals
  and files; the browser never loads a whole list.

## Paging, filters and sort (every list)

The screens show page numbers ("Showing 21–40 of 1,284", pages 1 2 3 … 65),
so each list returns its **total**, not only a next-page cursor.

Request fields (in the body of a `POST …/search`, see below):

| Field | Type | Meaning |
|---|---|---|
| `page` | integer ≥ 1 | Which page. A page past the end returns the last page. |
| `page_size` | 10, 20, 30 or 50 | Rows a page. Anything else is 422. |
| `sort` | column name | Each list names the columns it can sort by. |
| `direction` | `asc` or `desc` | |
| `q` | string, optional | Search words. Case does not matter. |
| list filters | see each list | Arrays mean "any of these". Dates are `YYYY-MM-DD`, both ends included, in the tenant's time zone. |

Response:

```json
{ "items": [ … ], "total": 1284, "page": 2, "page_size": 20, "counts": { … } }
```

- `total` is the number of rows that match every filter.
- `page` is the page actually returned (it may be lower than asked).
- `counts` is optional per list, for the tab and summary numbers (below).
- Ties in the sort are broken by `id`, so a row never shows on two pages.

**Why `POST …/search` and not `GET` with query parameters:** the search
words can hold words of a prompt, and a `GET` puts them in the web address,
in proxy logs and in server access logs. OR-102 forbids prompts in URLs.
`POST …/search` is read-only and needs no `Idempotency-Key`.

### Drafts: `POST /creatives/search` (`creative:read`)

| Filter | Type |
|---|---|
| `validation` | array of `NOT_RUN`, `RUNNING`, `PASS`, `FAIL`, `NEEDS_REVIEW`, `STALE` |
| `review` | array of `NOT_SUBMITTED`, `PENDING`, `APPROVED`, `CHANGES_REQUESTED`, `REJECTED`, `STALE` |
| `study_id` | string |
| `created_by` | string (user id) |
| `updated_from`, `updated_to`, `created_from`, `created_to` | `YYYY-MM-DD` |
| `q` | words in the brief, the study title or the person's name |

Sort by `updated_at` (default, `desc`), `created_at` or `prompt_preview`.

`counts` holds how many drafts match **every filter except `validation`**,
per check result, for example `{ "PASS": 900, "FAIL": 120, "NOT_RUN": 450 }`.
The Validation page builds its tab numbers (Needs attention, Passed, All
drafts) and its summary tiles from it, so it needs one call, not four.

Each item is a `DraftSummary` (below), now with `created_at` as well.

### Approvals: `POST /approvals/search` (`approval:decide` or `creative:read`)

| Filter | Type |
|---|---|
| `state` | array of `PENDING`, `APPROVED`, `CHANGES_REQUESTED`, `REJECTED`, `STALE` |
| `validation` | array of `PASS`, `FAIL`, `NEEDS_REVIEW`, `STALE` (the check of the version under review; `STALE` when it is for an older version) |
| `submitted_from`, `submitted_to` | `YYYY-MM-DD` |
| `exclude_own` | boolean: leave out requests the caller submitted (Home, "Waiting for you") |
| `due_before` | ISO date and time: only requests due before it (Home, "Past due") |
| `decided_from` | `YYYY-MM-DD`: only requests decided on or after it (Home, "Decided this week") |
| `q` | words in the post id, the caption, the study title or the submitter |

Sort by `submitted_at`, `due_at` (default for Waiting, `asc`) or `creative_id`.
`counts` holds how many requests match every filter except `state`, per
state: the tab numbers (Waiting, Decided, Out of date). Each item keeps
`is_own`.

### Publications: `POST /publications/search` (`publication:manage`)

| Filter | Type |
|---|---|
| `view` | `upcoming` (`SCHEDULED`, `QUEUED`, `PROCESSING`), `attention` (`FAILED`, `PARTIAL`, `UNKNOWN`, `BLOCKED`, `MANUAL`, or any account handed off to post by hand) or `history` (`PUBLISHED`, `CANCELLED`); left out: every view. A hand-off post is in `attention` as well as its own view, so the counts can add up to more than the total. |
| `state` | array of publication states |
| `channel` | array of networks: posts that go to at least one account on one of them |
| `publish_from`, `publish_to` | `YYYY-MM-DD` of the local wall time |
| `q` | words in the post id, the caption, the study title or an account name |

Sort by `publish_at` (default: `asc` for upcoming, `desc` otherwise),
`created_at` or `creative_id`. A post sent as soon as possible has no
`publish_at`: it sorts as the moment it was queued. Two extra response fields:

- `counts`: how many posts match every filter except `view`, per view (the tab numbers).
- `by_day`: `{ "2026-12-04": 3, … }`, how many matching posts fall on each day. The calendar marks a month with one call (`page_size` 20, `publish_from`/`publish_to` = the month) and lists one day a page at a time.

The schedule dialog finds an approved version with `POST /approvals/search`
(`state: ["APPROVED"]`, `q`), so it never loads every approval.

### Activity: `POST /activity/search` (`creative:read`)

Proposed 3 Dec 2026, so Home's Recent activity lists the history in pages instead of the last 50.

| Filter | Type |
|---|---|
| `from`, `to` | `YYYY-MM-DD`: when the change happened |
| `q` | words in the person, the action or the item |

Sort by `at` (default `desc`). No `counts`. Each item is an `ActivityItem`
(`id`, `at`, `actor`, `action`, `target`, `href`).

### Studies: `POST /studies/search` (every member)

Proposed 8 Dec 2026, so the Studies page can search and filter every study, not only the page on
screen. `GET /studies` takes only `cursor` and `limit` today. The web app has this built against
the simulation (`src/api/studies.ts` `StudySearchQuery`, `src/mocks/studies.ts`); a real build
keeps the plain list until the endpoint exists (`config/inDevelopment.ts` `studySearch`).

| Filter | Type |
|---|---|
| `availability` | array of `recruiting`, `not_yet_recruiting`, `recruitment_ended`, `closed`, `no_approved_snapshot` |
| `approved_from`, `approved_to` | `YYYY-MM-DD`: when the latest facts were approved |
| `q` | words in the study title or its external reference |

Sort by `title` (default, `asc`) or `approved_at` (the latest snapshot's). No `counts`. Each item
is a `StudyRead`, as `GET /studies` gives it.

### Lists that page with a cursor today

These endpoints exist and page with `next_cursor`, without a total. The
screens step a page at a time ("Showing 21–40 files · page 2", Previous and
Next) and cannot jump to page 9 or say "of 1,284". Each needs `total` (or a
`page` and `page_size` mode) for numbered pages, and the filters listed:

| Endpoint | Screen | Needed |
|---|---|---|
| `GET /media` | Media | `total`; server search (`q`: file name, draft, person) and filters (kind, status, created dates). The page search only searches the page on screen today. |
| `GET /policy-bundles` | Rules › Rulebooks | `total` and counts per status. The status filter already goes to the server. |
| `GET /policy-sources` | Rules › Policy files | `total`; search on the file name. |
| `GET /usage/attempts` | Usage | a `limit` the client chooses (10, 20, 30, 50). `totals.attempts` already gives the count. |

### Lists the client still cuts into pages

These are small today and come back whole, so the screen filters, sorts and
pages them itself. Each needs the search contract above before a tenant has
thousands of rows:

| Endpoint | Screen | Filters the screen offers |
|---|---|---|
| `GET /members` | Team | status tab, role, search name or email; sort by name or last active |
| `GET /accounts`, `GET /social-sets` | Connected accounts | social set, network, status, search name or handle; pages of 5 sets |
| `GET /policies/active` | Rules | severity, mandatory, search; the rules of one policy, 20 a page |

## Dashboards

| Method | Path | Capability | Returns |
|---|---|---|---|
| GET | `/creatives` | `creative:read` | `DraftSummary[]`, newest first |
| GET | `/activity` | `creative:read` | `ActivityItem[]`, newest first, last 50 (Home now uses `POST /activity/search`) |

`DraftSummary` extends today's `CreativeSummary` (id, study_id, version,
prompt_preview, updated_at) with `study_title`, `created_at`, `created_by`,
`validation`, `review` and `has_image`. Existing callers keep working.
`GET /creatives` stays for small pickers; lists use `POST /creatives/search`.

- `validation` is one of `NOT_RUN | RUNNING | PASS | FAIL | NEEDS_REVIEW | STALE`.
- `STALE` means the latest run is for an older version.

## Media (NRC-18)

| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/media` | `creative:read` | `MediaAsset[]` |
| POST | `/media` | `creative:write` | Body `MediaUpload`; returns `MediaAsset` with status `PENDING_CHECK` |
| DELETE | `/media/{id}` | `creative:write` | 409 `IN_USE` while a draft uses it |

Rules the server must enforce:

1. `people_shown: true` requires `consent_on_file: true`. Otherwise return 422 on `consent_on_file`.
2. `source` and `licence` are required.
3. `preview_url` is short-lived and never stored by the client.

Upload of the bytes themselves is out of scope here. We expect a signed
upload URL step; please propose the shape.

## Rules (NRC-20)

| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/rules` | `creative:read` | `PolicyRule[]`, all statuses |
| POST | `/rules` | `policy:manage` | Body `RuleDraft`; creates status `DRAFT`, version 1 |
| PATCH | `/rules/{id}` | `policy:manage` | `If-Match: "<version>"`; body is part of `RuleDraft` and/or `status` |

Rules the server must enforce:

- A changed active rule becomes a new version. Earlier validation runs keep the version they used.
- A missing `If-Match` returns 428. A stale one returns 412 `VERSION_CONFLICT` with `current_version`.
- `source.clause` is required. Every rule must trace to a clause.
- Allowed status changes: `DRAFT → ACTIVE` and `ACTIVE → RETIRED`. Anything else returns 409.

## Approvals

| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/approvals` | `approval:decide` or `creative:read` | `ApprovalRequest[]` |
| GET | `/approvals/{id}` | same | one request |
| POST | `/approvals/{id}/decision` | `approval:decide` | Body `{ decision, reason, creative_version }` |

Rules the server must enforce. The UI already blocks these cases, but it cannot be trusted to.

- **403 `SELF_APPROVAL`:** the decider submitted the post. `is_own` tells the UI in advance.
- **409 `NOT_PENDING`:** already decided, or `STALE`.
- **409 `VERSION_CONFLICT`:** `creative_version` is not the version under review.
- **409 `NOT_ELIGIBLE`:** `APPROVE` when validation for that version is not a current `PASS`.
- **422 on `reason`:** `REQUEST_CHANGES` or `REJECT` sent without a reason.
- A new draft version makes open requests `STALE`.

## Connected accounts (NRC-13)

| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/accounts` | `creative:read` | `SocialAccount[]` |
| POST | `/accounts` | `publication:manage` | Starts Meta OAuth; see below |
| POST | `/accounts/{id}/reconnect` | `publication:manage` | Same OAuth flow for an existing account |
| DELETE | `/accounts/{id}` | `publication:manage` | 409 `HAS_SCHEDULED` while posts are scheduled to it |

- Access tokens never reach the browser.
- In production, `POST /accounts` should return a redirect URL to Meta's consent screen. The callback is handled server-side, then returns to `/marketing/integrations`.
- The simulation skips this and creates a `TEST_ONLY` account.
- `state` tells the UI what the person must fix: `PERMISSION_MISSING`, `EXPIRED`, `REVOKED` or `PENDING_APP_REVIEW`. Put the human sentence in `state_reason`.

## Publications (NRC-14, NRC-15)

| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/publications` | `publication:manage` | `Publication[]` |
| POST | `/publications` | `publication:manage` | Body `PublicationRequest`; `Idempotency-Key` required |
| POST | `/publications/{id}/cancel` | `publication:manage` | 409 `NOT_CANCELLABLE` unless `SCHEDULED` or `QUEUED` |

Rules the server must enforce:

- Only an `APPROVED` version can be scheduled. Anything else returns 409 `NOT_APPROVED`.
- Every account must be `CONNECTED` or `TEST_ONLY`. Otherwise return 422 on `account_ids`.
- `publish_at: null` means as soon as possible. The response state is then `QUEUED`, never `PUBLISHED`. `PUBLISHED` is set only after the provider confirms.
- If the provider does not answer, the state is `UNKNOWN`. Do not auto-retry, because that risks a double post.
- If the draft changes after scheduling, the publication is `CANCELLED` with a reason before sending.
- `publish_at` is local wall time (`YYYY-MM-DDTHH:mm`) in `timezone` (IANA name). The server resolves it, including DST.

## Team

| Method | Path | Capability | Notes |
|---|---|---|---|
| GET | `/members` | `membership:manage` | `Member[]` |
| POST | `/members` | `membership:manage` | Body `{ name, email, roles }`; returns status `INVITED` |
| PATCH | `/members/{id}` | `membership:manage` | Body `{ roles }` |

Rules the server must enforce:

- At least one role is required (422 on `roles`).
- A duplicate email returns 422 on `email`.
- You cannot remove your own `admin` role: 409 `LAST_ADMIN`.
- Roles here map to the capabilities the session endpoint returns. Sign-in itself stays with the identity provider.

## Open questions for the backend

1. Does the approval queue live in this service or in a separate workflow service?
2. What is the signed-upload flow for media bytes?
3. What do we return to the browser for the Meta OAuth start (a redirect URL, or a 303)?
4. What is the retention for `/activity`, and should it be the audit log itself or a view of it?
