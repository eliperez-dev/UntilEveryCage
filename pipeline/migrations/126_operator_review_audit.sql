-- Private moderator attribution only. Historical decisions stay unattributed;
-- never infer an operator from a token, current configuration or public name.
ALTER TABLE uec.community_submission_events
    ADD COLUMN operator_id TEXT,
    ADD COLUMN operator_label TEXT,
    ADD CONSTRAINT community_event_operator_identity CHECK (
        (operator_id IS NULL AND operator_label IS NULL) OR
        (actor_role = 'operator' AND operator_id IS NOT NULL AND operator_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'
         AND operator_label IS NOT NULL AND char_length(operator_label) BETWEEN 1 AND 80)
    );
ALTER TABLE uec.community_submission_events DROP CONSTRAINT community_submission_events_action_check;
ALTER TABLE uec.community_submission_events ADD CONSTRAINT community_submission_events_action_check
    CHECK (action IN ('received','hold','screen','reject','restrict','remove','link_community','expire',
                     'publish_contribution','withdraw_contribution','email_reply'));
CREATE INDEX community_review_queue_order_idx ON uec.community_submissions(status, created_at, submission_id);
CREATE INDEX community_review_history_order_idx ON uec.community_submission_events(submission_id, occurred_at DESC, event_id DESC);
COMMENT ON COLUMN uec.community_submission_events.operator_id IS
    'Private configured moderator identifier, never a token or credential hash. NULL means system or historically unattributed.';
COMMENT ON COLUMN uec.community_submission_events.operator_label IS
    'Private display label at decision time; retained without submitted payload or token material.';
