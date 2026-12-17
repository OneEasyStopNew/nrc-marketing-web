# Information architecture

How a world-class SaaS help center is organised, modelled on the Ahrefs Help Center
(help.ahrefs.com) and the conventions it shares with other Intercom-style help centers.
Read this before planning collections, sections and article titles.

## Contents
1. The three levels
2. The home page
3. Collections
4. Sections inside a collection
5. Article titles
6. The article page frame
7. Cross-linking
8. Sizing a help center
9. Content plan format

## 1. The three levels

```
Home  ->  Collection (one product area)  ->  Section (one kind of article)  ->  Article (one question)
```

Readers arrive with a question, not a wish to read a manual. Every level exists to get them
to a single article that answers one question. That is why there are no long "chapters":
an article that answers two questions is split into two articles and cross-linked.

## 2. The home page

Top to bottom:

1. **Header band** in the brand colour: help center name, a few outbound links
   (pricing, academy, contact), and one line of tagline: "Advice and answers from the
   <Product> team".
2. **Search field**, full width, placeholder "Search for articles...". Search is the
   primary navigation; titles and descriptions must contain the words users type.
3. **F.A.Q. block**: 6-8 hand-picked articles in two columns. Choose the questions
   support hears most (pricing limits, a headline metric, account access, "what is
   <feature>"), not the articles the team is proudest of.
4. **Collection cards** in a two-column grid: icon, title, one-line description,
   article count.

## 3. Collections

One collection per top-level area of the product, named exactly as the area is named in
the product navigation, plus a few cross-cutting collections.

| Collection | Holds | Order |
| --- | --- | --- |
| Getting Started with <Product> | What the product is, core concepts, plans and pricing questions | Always first |
| Account Access and Billing | Login, users and roles, security, subscription, payments, invoices | Always second |
| One per product area (Dashboard, Reports, Shipments...) | Everything about that area | In product navigation order |
| Other Tools | Small features that do not justify their own collection | After the main areas |
| API / Integrations | Keys, limits, connectors, common API questions | Near the end |
| Best Practices | Cross-feature workflows and playbooks | Near the end |

Description formulas (keep to one line, no full stop needed):

- Feature area: "Tutorials, FAQs and best practices with our <Area> tool"
- Getting started: "New to <Product> or feeling a little lost? Start here"
- Account: "Managing your account; upgrading, downgrading and cancellations; payment methods and invoices"
- Small or new area: "Articles and resources about <Area>"

A collection needs at least one article to exist. A new feature can launch with a single
pillar article in its own collection and grow from there.

## 4. Sections inside a collection

Feature collections are split **by kind of article**, in this order. Use only the sections
that have articles.

| Section | Contains | Typical title shape |
| --- | --- | --- |
| Tutorials | Task walkthroughs with screenshots | How to ... |
| Terminology | One metric, status, field or concept each | What is ... / What does "..." mean? |
| Issues / Errors | One article per error, warning or validation message | "<Exact message>" error in <Area> |
| FAQs and Troubleshooting | Why-questions and unexpected behaviour | Why ...? / How do I ...? |
| Best Practices | Recommended ways to configure or use the area | How to resolve ... / How should I ...? |

Cross-cutting collections are split **by topic** instead:

- Getting Started: "<Product> Explained", "Plans and Pricing"
- Account Access and Billing: "Your Account", "Your Subscription", "Payments", "Invoicing"

Small collections (under about six articles) need no sections; list the articles directly.

## 5. Article titles

The title is the search result. Write it in the words the user would type or would see on
screen, and make the article type recognisable from the title alone.

| Type | Pattern | Example |
| --- | --- | --- |
| Tutorial | How to <verb> <object> [in <Area>] | How to export your shipments |
| Feature overview | How <Feature> works / About <Feature> | How Scheduled exports work |
| Pillar (whole area) | What is <Area>, and how to use it? | What is Acme Ship, and how to use it? |
| Concept / metric | What is <Metric> and how is it calculated? | What is On-time rate and how is it calculated? |
| Term or status | What does "<label>" mean in <Area>? | What does "On hold" mean in Shipments? |
| Error reference | "<Exact message>" error in <Area> | "Address not verified" error in Shipments |
| Troubleshooting | Why <symptom>? / I've <done X>. Why <symptom>? | Why is a shipment missing from my list? |
| FAQ / policy | A plain question in the user's voice | Can I pause or suspend my subscription? |
| Best practice | How should I <configure X>? / How to resolve <situation> | How should I set up carrier rules? |

Rules:

- Quote error and UI text exactly as the product shows it, in double quotes.
- First-person questions are welcome in FAQ titles ("How do I change my password?");
  that is how people search.
- Sentence case. No "Guide to", "Introduction to", "Understanding" or "Everything about".
- Add "in <Area>" when the same word exists in more than one area.
- Keep titles under about 75 characters.

## 6. The article page frame

Every article page has the same frame, in this order:

1. Breadcrumb: All Collections > Collection > Section > Article
2. Title (the only H1)
3. One-sentence description: what the reader will learn or be able to do
4. Updated date (and author if the team wants bylines)
5. Collapsed "Table of contents" (shown when the article has three or more headings)
6. Body
7. "Related Articles": 3-5 links

The description is not the first sentence of the body repeated. It summarises the article
for search results: "Download the shipments you see on screen as a CSV or Excel file."

## 7. Cross-linking

- **Related articles**: 3-5 per article. Pick the next task, the concept behind this
  task, and the most likely problem. Do not just list siblings in the same section.
- **Inline links**: the first mention of another feature or concept links to its article.
- **"Learn more" lines**: end a section with a one-line pointer when a deeper article
  exists ("Learn more about how exports are scheduled").
- An article never re-explains what another article covers. Link instead; duplicated
  explanations go stale in different ways.

## 8. Sizing a help center

Rough targets for full coverage of one product area:

| Kind | How many |
| --- | --- |
| Pillar or overview | 1 |
| Tutorials | One per user task (every primary button, menu action and settings group) |
| Terminology | One per metric, status, plan limit or non-obvious field |
| Error reference | One per user-facing error or warning message |
| FAQ / troubleshooting | 5-15, taken from support tickets when available |
| Best practices | 1-5 |

Reference-style sections can be large (one area of the model help center has over fifty
error articles of about a hundred words each). That is by design: each one is a perfect
search hit for the exact message a user pastes into the search field.

## 9. Content plan format

Before writing, produce the plan as a table and keep it as `content-plan.md` in the docs
folder. One row per article:

| Collection | Section | Title | Type | Slug | Screens needed | Source of truth |
| --- | --- | --- | --- | --- | --- | --- |
| Shipments | Tutorials | How to export your shipments | tutorial | how-to-export-shipments | Shipments list; Export menu | Live app, Shipments page |

"Source of truth" records where each fact was verified (a screen, a file in the repo, a
spec, a person). Articles with no source of truth are not written; they are listed as
open questions for the user.
