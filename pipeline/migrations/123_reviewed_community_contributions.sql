-- Public contributions are explicit moderator-approved versions, never raw intake.
CREATE TABLE uec.community_contributions (
    contribution_id UUID PRIMARY KEY,
    submission_id UUID NOT NULL UNIQUE REFERENCES uec.community_submissions(submission_id),
    target_facility_id UUID NOT NULL,
    target_source_record_id UUID NOT NULL,
    target_release_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('published', 'withdrawn')),
    current_version INTEGER NOT NULL CHECK (current_version > 0),
    published_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE uec.community_contribution_versions (
    contribution_id UUID NOT NULL REFERENCES uec.community_contributions(contribution_id),
    version INTEGER NOT NULL CHECK (version > 0),
    title TEXT NOT NULL CHECK (octet_length(title) BETWEEN 1 AND 160),
    body TEXT NOT NULL CHECK (octet_length(body) BETWEEN 1 AND 8000),
    source_urls JSONB NOT NULL CHECK (jsonb_typeof(source_urls) = 'array' AND jsonb_array_length(source_urls) <= 8),
    observed_on DATE,
    review_outcome TEXT NOT NULL CHECK (review_outcome IN ('corroborated', 'inconclusive', 'disputed')),
    review_summary TEXT NOT NULL CHECK (octet_length(review_summary) BETWEEN 1 AND 2000),
    reviewer_role TEXT NOT NULL DEFAULT 'project_reviewer' CHECK (reviewer_role = 'project_reviewer'),
    reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (contribution_id, version)
);
CREATE INDEX community_contributions_feed_idx ON uec.community_contributions(published_at DESC, contribution_id DESC) WHERE state = 'published';
CREATE INDEX community_contributions_target_idx ON uec.community_contributions(target_facility_id) WHERE state = 'published';

-- Withdrawal is also enforced for older intake disposition/expiry paths.
-- Approved public versions outlive routine private-intake expiry; explicit
-- restriction/removal erases every version so history cannot bypass removal.
CREATE FUNCTION uec.revoke_community_contribution() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.status IN ('restricted', 'removed') AND OLD.status IS DISTINCT FROM NEW.status THEN
        UPDATE uec.community_contributions SET state = 'withdrawn' WHERE submission_id = NEW.submission_id;
        DELETE FROM uec.community_contribution_versions v USING uec.community_contributions c
            WHERE c.submission_id = NEW.submission_id AND v.contribution_id = c.contribution_id;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER revoke_community_contribution AFTER UPDATE OF status ON uec.community_submissions
    FOR EACH ROW EXECUTE FUNCTION uec.revoke_community_contribution();

ALTER TABLE uec.community_submission_events DROP CONSTRAINT community_submission_events_action_check;
ALTER TABLE uec.community_submission_events ADD CONSTRAINT community_submission_events_action_check
    CHECK (action IN ('received','hold','screen','reject','restrict','remove','link_community','expire','publish_contribution','withdraw_contribution'));

COMMENT ON TABLE uec.community_contributions IS 'Stable contribution identity and facility/source anchor. Future moderated replies can reference this identity independently of content versions. No public write access.';
