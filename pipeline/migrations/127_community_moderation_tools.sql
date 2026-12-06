-- Private reports reuse the existing bounded intake, tracking and retention.
ALTER TABLE uec.community_submissions DROP CONSTRAINT community_submissions_kind_check;
ALTER TABLE uec.community_submissions ADD CONSTRAINT community_submissions_kind_check
    CHECK (kind IN ('facility','evidence','correction','duplicate','privacy_removal','bug','reply','report'));
ALTER TABLE uec.community_submissions DROP CONSTRAINT community_submissions_status_check;
ALTER TABLE uec.community_submissions ADD CONSTRAINT community_submissions_status_check
    CHECK (status IN ('received','held','screened','rejected','restricted','removed','published','resolved'));
ALTER TABLE uec.community_submissions ADD CONSTRAINT community_report_state_check
    CHECK ((status <> 'resolved' OR kind='report') AND (kind <> 'report' OR status NOT IN ('screened','published')));
ALTER TABLE uec.community_submission_events DROP CONSTRAINT community_submission_events_action_check;
ALTER TABLE uec.community_submission_events ADD CONSTRAINT community_submission_events_action_check
    CHECK (action IN ('received','hold','screen','reject','restrict','remove','link_community','expire',
                     'publish_contribution','withdraw_contribution','email_reply','resolve','reopen','close_thread','reopen_thread'));

-- Closure prevents new reply intake; it does not affect visibility or approvals.
ALTER TABLE uec.community_contributions ADD COLUMN replies_closed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE uec.community_contributions ADD CONSTRAINT community_root_closure_check
    CHECK (parent_contribution_id IS NULL OR NOT replies_closed);

-- These aggregate timestamps prove completed work only, never scheduler health.
CREATE TABLE uec.community_maintenance_state (
    singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
    last_completed_at TIMESTAMPTZ,
    last_intake_cleanup_at TIMESTAMPTZ,
    contacts_expired BIGINT NOT NULL DEFAULT 0 CHECK (contacts_expired>=0),
    receipts_expired BIGINT NOT NULL DEFAULT 0 CHECK (receipts_expired>=0),
    submissions_expired BIGINT NOT NULL DEFAULT 0 CHECK (submissions_expired>=0)
);
REVOKE ALL ON uec.community_maintenance_state FROM PUBLIC;

-- Old completed deliveries have an unknown outcome; do not infer success.
ALTER TABLE uec.community_email_outbox
    ADD COLUMN created_at TIMESTAMPTZ,
    ADD COLUMN delivery_outcome TEXT CHECK (delivery_outcome IN ('accepted','failed'));
ALTER TABLE uec.community_email_outbox ALTER COLUMN created_at SET DEFAULT now();
COMMENT ON COLUMN uec.community_email_outbox.delivery_outcome IS
    'Provider acceptance or terminal failure, not proof of inbox delivery. NULL historical finished jobs are unknown.';
COMMENT ON TABLE uec.community_maintenance_state IS
    'Private aggregate completed cleanup metadata, without submission/contact payloads. Explicit and intake cleanup are separate.';
