# Physical Inventory Count

How to do a hard count of the parts inventory and reconcile it against the books.

The count is **blind**: the sheet you carry has an empty box, never the expected
quantity. A sheet that prints "7" makes a counter find 7, which turns a count
into a confirmation exercise and hides exactly the small discrepancies you are
counting to find. The expected numbers live in a snapshot file you never print.

## The four commands

Run these from `backend/`. Every script prints the database it is connected to
before doing anything; `--db <name>` overrides the `.env` default.

```bash
# 0. one time only - adds the count_adjustment transaction type
npm run migrate

# 1. generate the sheets
node scripts/inventory-count/generate-count-sheets.js

# 2. ... count the shop floor, then type your numbers into the CSV ...

# 3. see the variances (writes nothing)
node scripts/inventory-count/reconcile-count.js --ref 20261206

# 4. post the adjustments
node scripts/inventory-count/post-count-adjustments.js --ref 20261206 --confirm
```

## What step 1 produces

In `backend/count-sheets/`:

| File | What it is |
|---|---|
| `count-sheet-<ref>.pdf` | Print and carry. Ordered into a walking path, one empty box per part. |
| `count-sheet-<ref>.csv` | Type your counts into the `counted_qty` column. Same order as the PDF. |
| `snapshot-<ref>.json` | The expected quantities frozen at generation. Do not print, do not edit. |

The PDF has three parts: the **walk** through the cabinets in shelf order, then
the parts in free-text locations, then a **hunt list** of parts with no location
on record (a search, not a walk).

## Filling in the CSV

Only touch the `counted_qty` column.

- **A number** means you counted that many.
- **`0`** means you counted and the bin was empty.
- **Blank** means you did not get to it. The quantity is left alone.

Blank and `0` are not the same thing, and conflating them would zero out every
part you never reached.

Do not sort, delete, or reorder rows. You do not have to be careful about this
beyond the obvious: every row is matched on `part_id` and re-checked against the
part number that was printed, so a row that has moved is rejected and reported
rather than posted onto the wrong part.

## Reading the reconciliation

`reconcile-count.js` sorts every line into one of five buckets:

| Bucket | Meaning |
|---|---|
| agreed | Counted, matches the books. Nothing to do. |
| variances | Counted, disagrees. These are what get posted. |
| not counted | Left blank. Quantity untouched. |
| quarantined | The system quantity changed *after* the sheet was printed. |
| rejected | The row can't be trusted - fix it in the CSV and re-run. |

**Quarantined** is the one that needs judgement. It means someone transacted that
part while your sheet was out, so your counted number is already stale. Posting
it as an absolute quantity would erase their real transaction. Decide each by
hand, usually by recounting that bin.

Variances are listed biggest dollar impact first. Note that only about a quarter
of active parts have a `unit_cost` on record, so the dollar ranking is partial -
a large variance on a part with no cost shows as `$0.00` and sorts last. Read the
unit variances too.

## Posting

`post-count-adjustments.js` is the only script here that writes. Without
`--confirm` it is a dry run.

It re-runs the reconciliation from the snapshot and the CSV rather than trusting
any intermediate file, then writes everything in one database transaction. Each
part's row is locked and re-checked against the snapshot before being written, so
a part that moved between reconciling and posting is skipped and reported instead
of overwritten.

Each adjustment becomes a `count_adjustment` transaction carrying the **signed**
variance (negative = short of the books, positive = more on the shelf than the
books knew). Other transaction types store a positive magnitude and rely on the
type for direction, but one count posts corrections both ways, so the sign has to
live on the row.

All rows from one count share `reference_number = COUNT-<ref>`, so the batch is
reviewable and reversible:

```sql
SELECT * FROM transactions WHERE reference_number = 'COUNT-20261206';
```

Overrides, deliberately separate so neither disarms the other:

| Flag | Effect |
|---|---|
| `--exclude 123,456` | Skip these part ids. |
| `--allow-rejected` | Post the good rows, leave the unusable ones. |
| `--repost` | The only way past the "already posted" guard. |

## Why count_adjustment is its own type

Posting count corrections as `usage` or `restock` would fold them into real
consumption history. That history feeds the analytics and KPI dashboards, so a
count that found three parts missing would read as three parts consumed and
reorder forecasting would learn from it.

## Dry run first

The whole flow works against the dev database, which is what `.env` points at in
the dev folder. Nothing stops you running all four steps end to end there before
pointing at prod with `--db fiservinventory`.
