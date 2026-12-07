-- Private, explicitly confirmed thread following. No public-role access.
CREATE TABLE uec.community_thread_subscriptions (
    id UUID PRIMARY KEY,
    origin_submission_id UUID NOT NULL UNIQUE REFERENCES uec.community_submissions ON DELETE CASCADE,
    thread_id UUID REFERENCES uec.community_contributions ON DELETE CASCADE,
    email TEXT NOT NULL CHECK (octet_length(email) BETWEEN 3 AND 254),
    locale TEXT NOT NULL CHECK (locale IN ('en','es','fr','de','it','nl','pl','da','pt','pt-PT','zh-Hans')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmed_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '24 hours',
    last_event_seq BIGINT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX community_thread_subscription_recipient_idx
    ON uec.community_thread_subscriptions(thread_id,lower(email)) WHERE confirmed_at IS NOT NULL AND thread_id IS NOT NULL;
CREATE INDEX community_thread_subscription_expiry_idx ON uec.community_thread_subscriptions(expires_at);
CREATE INDEX community_thread_subscription_email_idx ON uec.community_thread_subscriptions(lower(email),created_at);

CREATE TABLE uec.community_thread_events (
    seq BIGSERIAL PRIMARY KEY,
    reply_id UUID NOT NULL UNIQUE REFERENCES uec.community_contributions ON DELETE CASCADE,
    thread_id UUID NOT NULL REFERENCES uec.community_contributions ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX community_thread_event_thread_idx ON uec.community_thread_events(thread_id,seq);

CREATE TABLE uec.community_thread_mail (
    id UUID PRIMARY KEY,
    subscription_id UUID NOT NULL REFERENCES uec.community_thread_subscriptions ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('confirmation','digest')),
    after_seq BIGINT NOT NULL DEFAULT 0,
    through_seq BIGINT NOT NULL DEFAULT 0,
    message JSONB CHECK (octet_length(message::text)<=8192),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '24 hours',
    finished_at TIMESTAMPTZ,
    outcome TEXT CHECK(outcome IN ('accepted','failed','cancelled')),
    UNIQUE(subscription_id,kind,through_seq)
);
CREATE INDEX community_thread_mail_pending_idx ON uec.community_thread_mail(next_attempt_at) WHERE finished_at IS NULL;
CREATE UNIQUE INDEX community_thread_mail_one_digest_idx ON uec.community_thread_mail(subscription_id) WHERE kind='digest' AND finished_at IS NULL;
CREATE TABLE uec.community_thread_webhooks (
    event_id TEXT PRIMARY KEY CHECK(octet_length(event_id) BETWEEN 1 AND 128),
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION uec.erase_thread_subscription_data() RETURNS trigger LANGUAGE plpgsql
SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
    IF NEW.status IN ('restricted','removed') THEN
        DELETE FROM uec.community_thread_subscriptions
        WHERE origin_submission_id=NEW.submission_id OR thread_id IN (
            SELECT contribution_id FROM uec.community_contributions WHERE submission_id=NEW.submission_id
        );
        DELETE FROM uec.community_thread_events WHERE reply_id IN (
            SELECT contribution_id FROM uec.community_contributions WHERE submission_id=NEW.submission_id
        ) OR thread_id IN (
            SELECT contribution_id FROM uec.community_contributions WHERE submission_id=NEW.submission_id
        );
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER community_thread_subscription_erasure AFTER UPDATE OF status ON uec.community_submissions
    FOR EACH ROW EXECUTE FUNCTION uec.erase_thread_subscription_data();
REVOKE ALL ON FUNCTION uec.erase_thread_subscription_data() FROM PUBLIC;

REVOKE ALL ON uec.community_thread_subscriptions,uec.community_thread_events,uec.community_thread_mail,uec.community_thread_webhooks FROM PUBLIC;
REVOKE ALL ON SEQUENCE uec.community_thread_events_seq_seq FROM PUBLIC;
COMMENT ON TABLE uec.community_thread_subscriptions IS 'Private explicit consent; pending confirmation expires after 24h, confirmed follows after 180 days. Never enroll legacy contacts.';
