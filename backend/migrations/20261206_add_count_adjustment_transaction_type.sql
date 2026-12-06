-- Adds 'count_adjustment' as a transaction type for physical inventory counts.
--
-- Count corrections need their own type. Posting them as 'usage' or 'restock'
-- would fold a counting correction into real consumption history, which feeds
-- the analytics and KPI dashboards - a count that found 3 missing parts would
-- read as 3 parts consumed, and reorder forecasting would learn from it.

ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_type_check;

ALTER TABLE transactions ADD CONSTRAINT transactions_type_check CHECK (
  type::text = ANY (ARRAY[
    'usage'::character varying,
    'restock'::character varying,
    'checkout'::character varying,
    'return_unused'::character varying,
    'purchase_order_receipt'::character varying,
    'purchase_order_adjustment'::character varying,
    'return'::character varying,
    'count_adjustment'::character varying
  ]::text[])
);

-- Every adjustment from one count shares a reference_number (COUNT-YYYYMMDD),
-- so a whole count can be reviewed or backed out as one batch.
CREATE INDEX IF NOT EXISTS idx_transactions_count_adjustment
  ON transactions (reference_number)
  WHERE type = 'count_adjustment';
