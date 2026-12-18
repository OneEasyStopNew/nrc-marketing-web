---
title: What is On-time rate and how is it calculated?
description: On-time rate is the share of delivered shipments that arrived on or before their first ETA.
type: concept
updated: December 15, 2026
related: [what-is-acme-ship, how-to-export-shipments]
---

On-time rate shows the percentage of your delivered shipments that arrived on or before the ETA they were first given.

The ranges for On-time rate are:

- **Needs attention:** 0–79%
- **Good:** 80–94%
- **Excellent:** 95–100%

## How is On-time rate calculated?

We take the number of shipments delivered on or before their first ETA, divide it by the total number of delivered shipments, and multiply by 100.

Only **Delivered** shipments count. Shipments that are still in transit don't affect the score.

**Example:** 200 shipments were delivered this month and 184 of them arrived on time. On-time rate = (184 / 200) × 100 = 92%.

> [!NOTE]
> Changing an ETA after a shipment is created doesn't change the calculation. The first ETA is always used.
