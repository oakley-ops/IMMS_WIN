-- Who checked a part out or returned it: the badge-identified technician and the badge used.
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS technician_id INTEGER REFERENCES technicians(technician_id) ON DELETE SET NULL;
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS badge_id VARCHAR(100);
CREATE INDEX IF NOT EXISTS idx_transactions_technician_created ON transactions (technician_id, created_at);
