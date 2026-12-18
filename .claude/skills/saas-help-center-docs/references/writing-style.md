# Writing style

The voice of a good SaaS help center: a knowledgeable colleague answering one question,
quickly, without ceremony. Read this before writing or editing article bodies.

## Contents
1. Principles
2. Openings and endings
3. Sentences and paragraphs
4. Naming things on screen
5. Formatting elements
6. Callouts
7. Lists, tables and examples
8. Words to prefer and avoid
9. Before and after

## 1. Principles

- **Answer first.** The first sentence of the article gives the definition, the answer,
  or what the reader is about to be able to do. Background comes after, if at all.
- **One question per article.** Anything that answers a different question becomes a link.
- **Show, then tell less.** If a screenshot shows where a control is, the text does not
  also describe its colour and position at length.
- **Say what is true today.** Limits, plan requirements and things that are not supported
  yet are stated plainly, where the reader will hit them.
- **Never invent.** Every label, path, number and behaviour comes from the product or a
  source the user gave. Unknowns are marked `[VERIFY: ...]` and raised, not guessed.

## 2. Openings and endings

Open with substance:

| Article type | First sentence |
| --- | --- |
| Tutorial | What you can do and why it is useful: "You can export any view of the Shipments page as a CSV or Excel file." |
| Concept | The definition: "On-time rate shows the percentage of delivered shipments that arrived on or before their first ETA." |
| Troubleshooting | The count of causes: "There are two main reasons why a shipment doesn't appear on the Shipments page." |
| FAQ | The answer: "Yes. You can pause your subscription for up to three months." |
| Overview | What the feature does: "Scheduled exports send a fresh copy of any saved view to your inbox every week." |

Do not open with "In this article", "Welcome", "This guide will walk you through", a
restated title, or a paragraph about why the topic matters.

End when the content ends. No summary, no "We hope this helps", no "Happy shipping!".
The last thing in the body is the final step's result, a note, or a "learn more" link.
A troubleshooting article may close with "This should resolve the issue." and what to
send support if it does not.

## 3. Sentences and paragraphs

- Second person and present tense: "Click **Export**", "The file downloads right away".
- "We" is the company ("We check ownership before each crawl"); "you" is the reader.
- Contractions are fine: don't, you'll, it's.
- Paragraphs are one to three sentences, roughly 10-60 words. A paragraph over about
  80 words is split or turned into a list.
- One idea per sentence. Put the condition first, then the action: "If your list is
  longer than 10,000 rows, narrow the date range."
- Use the same word for the same thing every time. If the product says "workspace",
  never write "account", "organisation" or "team" for it.
- Plain words: use, not utilise; so, not therefore; about, not approximately.
- Explain a term the first time it appears, or link to its Terminology article.

## 4. Naming things on screen

| What | How to write it | Example |
| --- | --- | --- |
| Buttons, tabs, menu items, fields, page names | Bold, exact capitalisation from the UI | Click **Export**, open the **What's new** tab |
| Navigation paths | Bold, joined with > | Go to **Account settings > Billing > Subscription** |
| Messages, statuses, values the reader sees | Double quotes | the "Address not verified" error, set status to "On hold" |
| Text the reader types, code, file names, record values | Code formatting | add a `TXT` record, upload `verify.html` |
| Keys | Plain, with + | Ctrl+F (Cmd+F on Mac) |
| Product and feature names | Capitalised as in the product, no bold after first use | Scheduled exports |

Use the verb that matches the control: click a button, select an option, turn on a
toggle, check a box, enter text, open a menu, hover over a chart.

Bold is for things on screen and for the one constraint a reader must not miss
("must remain on your site", "up to 48 hours"). If more than one phrase per paragraph is
bold for emphasis, none of them stands out.

## 5. Formatting elements

- **Headings.** `##` for main sections, `###` for sub-sections, never deeper than `####`.
  Headings are questions ("How is On-time rate calculated?") or task phrases
  ("Setting up scheduled exports"). Sentence case, no trailing colon.
- **Lead-in sentence.** Every screenshot, list and table is introduced by a sentence,
  and that sentence usually ends with a colon: "Click **Export** in the top right of
  the page:".
- **Links.** Link the words that describe the destination ("Learn more about
  [what actions use credits](...)"), never "click here" or a bare URL.
- **Numbers.** Digits for everything a reader might scan for: 3 steps, 10,000 rows,
  48 hours. Give units and currency.

## 6. Callouts

Tinted boxes that sit outside the flow. In the docs folder they are written as GitHub
alerts; the builder renders them as soft tinted panels.

| Kind | Syntax | Use for |
| --- | --- | --- |
| Note (blue) | `> [!NOTE]` | Limits, prerequisites, exceptions, who this applies to, "Learn more" pointers |
| Tip (green) | `> [!TIP]` | A shortcut or a better way that is optional |
| Warning (amber) | `> [!WARNING]` | Data loss, charges, things visible to customers, actions that cannot be undone |

Rules:

- One or two sentences. A callout with three paragraphs is a section.
- At most one callout per section, and usually no more than three per article.
- Put an applicability note at the very top when the article only applies to some
  plans or roles: "This article applies to Starter and Lite plans only."
- Do not start the text with "Note:" or "Tip:"; the box already says so.

## 7. Lists, tables and examples

- **Numbered lists** for sequences inside a step; **bullets** for options, examples
  and things with no order.
- **Definition lists** as bullets with a bold term and a dash:
  "**Filter bar** — narrow the list by status or date range."
- **Numbered legends** under an annotated screenshot use the same numbers as the badges
  in the image, in the same order.
- **Tables** when each item has two or more attributes: plan limits, update frequency,
  column meanings, roles and permissions. Two to four columns; header row in plain words.
- **Worked examples** for every formula or rule: "**Example:** 200 shipments were
  delivered and 184 arrived on time. On-time rate = (184 / 200) x 100 = 92%."
- **Use-case lists** to make a feature concrete: "Some examples of what you can use this
  for:" followed by three bullets.

## 8. Words to prefer and avoid

| Avoid | Prefer |
| --- | --- |
| simply, just, easily, obviously | (delete; if it were obvious they would not be reading) |
| please note that, it is important to note | (delete, or use a callout) |
| in order to | to |
| click on | click |
| navigate to | go to, open |
| leverage, utilise | use |
| allows you to, enables you to | lets you, or "you can" |
| powerful, seamless, robust, intuitive | (delete; describe what it does) |
| we are excited to | (delete) |
| should now be able to | can |

Help articles are not marketing. Describe what the feature does and let the reader judge.

## 9. Before and after

Before:

> In this article, we will walk you through the process of exporting your shipment data.
> Exporting is a powerful feature that allows you to easily leverage your data in other
> tools. To get started, simply navigate to the Shipments page and click on the Export
> button which is located in the top right-hand corner of the screen, and then you will
> see a dropdown where you can choose the format that you would like.

After:

> You can export any view of the **Shipments** page as a CSV or Excel file. The export
> contains exactly the rows you see.
>
> ## 1. Open the Export menu
>
> Click **Export** in the top right of the page:
>
> [screenshot with the Export button highlighted]
>
> ## 2. Choose a file format
>
> Select **Export as CSV** or **Export as Excel (.xlsx)**. The file downloads right away.
