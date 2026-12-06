-- Legacy jobs keep their original retry deadline. Only newly enqueued jobs
-- may wait across a budget reset before their first persisted send reservation.
ALTER TABLE uec.community_email_outbox ADD COLUMN budget_defer_allowed BOOLEAN NOT NULL DEFAULT false;
COMMENT ON COLUMN uec.community_email_outbox.budget_defer_allowed IS 'New-job budget deferral eligibility, never permission to extend a delivery retry after its first committed reservation.';
