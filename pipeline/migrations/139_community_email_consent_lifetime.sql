-- Existing permissions retain their original deadline. Only a new, explicit
-- consent version can authorize keeping an address until opt-out.
ALTER TABLE uec.community_submission_contacts
    ADD COLUMN consent_version TEXT NOT NULL DEFAULT 'legacy-180-day-v1'
        CHECK (consent_version IN ('legacy-180-day-v1','until-opt-out-v1')),
    ALTER COLUMN expires_at DROP NOT NULL,
    ADD CONSTRAINT community_contact_lifetime CHECK (
        expires_at IS NOT NULL OR (email_updates AND consent_version='until-opt-out-v1')
    );
ALTER TABLE uec.community_thread_subscriptions
    ADD COLUMN consent_version TEXT NOT NULL DEFAULT 'legacy-180-day-v1'
        CHECK (consent_version IN ('legacy-180-day-v1','until-opt-out-v1')),
    ALTER COLUMN expires_at DROP NOT NULL,
    ADD CONSTRAINT community_subscription_lifetime CHECK (
        expires_at IS NOT NULL OR (confirmed_at IS NOT NULL AND consent_version='until-opt-out-v1')
    );
COMMENT ON COLUMN uec.community_submission_contacts.consent_version IS
    'Private email permission: legacy deadlines are unchanged; new until-opt-out consent permits a null deadline. Independent of public-reply follows and private payload retention.';
COMMENT ON TABLE uec.community_thread_subscriptions IS
    'Private explicit consent; pending confirmation expires after 24h. New until-opt-out consent lasts until unsubscribe, erasure, or suppression; legacy deadlines remain unchanged. Never enroll legacy contacts.';
