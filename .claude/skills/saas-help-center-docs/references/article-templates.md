# Article templates

Eight article types cover a full help center. Pick the type from the reader's question,
then follow its skeleton. The skeletons are the patterns the model help center uses
consistently, which is what makes hundreds of articles feel like one voice.

All templates use the docs-folder Markdown format: title and description live in front
matter, body sections start at `##`.

## Contents
1. Choosing the type
2. Tutorial
3. Feature overview
4. Pillar article
5. Concept or metric
6. Error or issue reference
7. Troubleshooting
8. FAQ or policy answer
9. Best practice
10. Front matter reference

## 1. Choosing the type

| The reader is asking | Type | Typical length | Screenshots |
| --- | --- | --- | --- |
| "How do I do X?" | tutorial | 150-600 words | One per step that changes the screen |
| "What is this feature and how does it work?" | overview | 500-1,200 words | One per sub-feature |
| "What is this whole product area?" | pillar | 1,000-2,500 words | 10-25 |
| "What does this number or term mean?" | concept | 100-400 words | 0-2 |
| "What does this error mean?" | reference | 60-150 words | Usually none |
| "Why is X happening?" | troubleshooting | 80-300 words | One per cause |
| "Can I / do you / what happens if?" | faq | 40-250 words | 0-1 |
| "What is the right way to set X up?" | best-practice | 300-900 words | As needed |

## 2. Tutorial

The workhorse. One task, start to finish.

```markdown
---
title: How to <verb> <object>
description: <One sentence: the outcome, in the user's terms.>
type: tutorial
---

<Intro: 1-3 sentences. What this lets you do and when you would want it. No "In this
article we will".>

## 1. <Imperative step title>

<1-3 sentences telling the reader what to do and where. The last sentence before a
screenshot ends with a colon:>

![<what the screenshot shows and what is marked>](../../images/<area>-<what>.png)

## 2. <Imperative step title>

<Instruction ending with a colon:>

![...](...)

<One sentence stating the result the reader should now see.>

> [!NOTE]
> <A limit, prerequisite or exception that affects this step.>

## <Optional: what the result includes / what happens next>
```

Rules:

- Number the step headings ("1. Filter the list", "2. Open the Export menu") when order
  matters. For a long tutorial covering several areas, group steps under plain `##`
  headings per area and number `###` steps inside each group.
- One action per step. If a step says "and then", consider splitting it.
- Start each step with the location, then the action: "In **Settings > Team**, click
  **Invite member**."
- State the expected result after the last step so readers know they are done.
- If there are several ways to do the task, open with a short list of the options
  ("You can verify ownership with any of these four methods:") and give each option its
  own `##` section with the same internal shape.
- Put use-case inspiration in a short list introduced by "Some examples of what you can
  use this for:".

## 3. Feature overview

Explains one feature completely: what, how, parts, setup, caveats.

```markdown
---
title: How <Feature> works
description: <What the feature lets you do and what this article explains.>
type: overview
---

## What is <Feature>?
<2-4 sentences: what it does and the situation it is for. Use a plain comparison if it
helps ("Think of it as a quick, temporary fix").>

## What you can do with <Feature>
<What it covers today. Say plainly what it does not cover yet.>

## How to use <Feature>
<Entry point, then the core flow, with screenshots.>

## <Sub-feature or state, e.g. Statuses>
<Explain each state or part. A composite screenshot of all states works well here.>

## <Sub-feature: a dedicated report, panel or page>

## Setting up <Feature>
### <Option A>
### <Option B>

## Important points
- **<Constraint in a few words>:** <One or two sentences on what it means for the reader.>
- **<Permission or plan requirement>:** ...
```

The closing "Important points" list is where plan requirements, permissions, side effects
and irreversible consequences go. Each item starts with a bold summary.

## 4. Pillar article

The single article that introduces a whole product area. It links out to everything else.

```markdown
## What is <Area>?            definition, who it is for, link to a video course if one exists
## What data it shows         or "What it tracks": lists with bold term + dash + explanation
## Why use <Area>             3-6 short benefit sections, one or two sentences each
## How to use <Area>
### Quickstart                the fastest path to a first result
### <Core task 1> ...         each with a lead-in sentence and a screenshot
### Using filters / Sorting / Saving
## Where the data comes from
## How fresh is the data      a table: item | update frequency
## Plans and limits           tables: feature | required plan
## Frequently asked questions each question is a ### heading with a 1-3 sentence answer
```

Use tables for anything with two or more attributes per row (limits, frequencies, plan
requirements, pricing tiers). End sections with "Learn more about ..." links to the
detailed articles rather than explaining everything inline.

## 5. Concept or metric

```markdown
---
title: What is <Metric> and how is it calculated?
description: <The one-sentence definition.>
type: concept
---

<The definition in one sentence. This is the first line of the article.>

<If the metric has ranges or levels, list them:>

- **<Level>:** <range>

## How is <Metric> calculated?
<The formula in words: "We take ..., divide it by ..., and multiply by 100.">

<What counts and what does not.>

**Example:** <Real numbers worked through to the result.>

> [!NOTE]
> <How to exclude something, or the most common misunderstanding.>
```

Always include at least one worked example with numbers; two contrasting examples are
better when the metric is counter-intuitive. If understanding the metric needs another
concept first, define that concept in its own short section before the calculation.

## 6. Error or issue reference

Short, uniform and searchable. Three fixed headings, in this order, every time.

```markdown
---
title: '"<Exact message>" error in <Area>'
description: What the "<message>" error means and how to clear it.
type: reference
---

## What triggers this error?
<1-2 sentences: the condition that produces the message.>

## Why is it important?
<1-2 sentences: the consequence of leaving it.>

## How to fix it?
<1-3 sentences or a short list: the action to take.>
```

For warnings or notices use "issue" or "warning" instead of "error" in all three places.
Do not add screenshots unless the fix involves finding a control that is hard to locate.

## 7. Troubleshooting

```markdown
---
title: Why <symptom>?
description: The usual reasons <symptom>, and how to fix each one.
type: troubleshooting
---

There are <N> main reasons why <symptom>.

## 1. <Cause, stated as a fact about the user's setup>
<Why this cause produces the symptom, then how to check and fix it:>

![...](...)

## 2. <Next most likely cause>
...

<Closing line: "This should resolve the issue." plus what to send support if it does not.>
```

Order causes from most to least likely. State the count up front so readers know how far
to read. Each cause gets its own fix; do not collect fixes at the end.

## 8. FAQ or policy answer

```markdown
---
title: Can I <do X>?
description: <The answer in one sentence.>
type: faq
---

<Yes or no, and the one-sentence answer.>

<Conditions, limits or the steps to do it. A table if there are tiers.>

<Where to go in the product: **Account settings > Billing > Subscription**.>
```

Answer in the first sentence. Never open with background.

## 9. Best practice

```markdown
---
title: How should I <configure X>?
description: Recommended settings for <X> and when to change them.
type: best-practice
---

<Who this is for and the outcome of following it.>

## <Recommendation 1 as an instruction>
<What to set, why, and when the default is wrong for you.>

## <Recommendation 2>
...
```

Give a reason with every recommendation. A best practice without a "why" is just a
preference.

## 10. Front matter reference

```yaml
---
title: How to export your shipments          # required; quote it if it contains a colon or starts with a quote
description: Download the shipments you see on screen as a CSV or Excel file.   # one sentence, under 180 characters
type: tutorial                               # tutorial | overview | pillar | concept | reference | troubleshooting | faq | best-practice | policy
updated: December 15, 2026                   # shown under the title
related: [slug-one, slug-two, slug-three]    # 3-5 article slugs
---
```

The file name is the slug: lowercase letters, digits and hyphens only
(`how-to-export-shipments.md`).
