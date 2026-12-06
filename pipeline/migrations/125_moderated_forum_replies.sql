ALTER TABLE uec.community_submissions DROP CONSTRAINT community_submissions_kind_check;
ALTER TABLE uec.community_submissions ADD CONSTRAINT community_submissions_kind_check
    CHECK (kind IN ('facility','evidence','correction','duplicate','privacy_removal','bug','reply'));
ALTER TABLE uec.community_contributions
    ADD COLUMN parent_contribution_id UUID REFERENCES uec.community_contributions(contribution_id),
    DROP CONSTRAINT community_contributions_post_kind_check,
    DROP CONSTRAINT community_contribution_anchor_check;
ALTER TABLE uec.community_contributions ADD CONSTRAINT community_contributions_post_kind_check
    CHECK (post_kind IN ('facility','evidence','reply'));
ALTER TABLE uec.community_contributions ADD CONSTRAINT community_contribution_anchor_check CHECK (
    (post_kind='evidence' AND parent_contribution_id IS NULL AND target_facility_id IS NOT NULL AND target_source_record_id IS NOT NULL AND target_release_id IS NOT NULL)
    OR (post_kind='facility' AND parent_contribution_id IS NULL AND target_facility_id IS NULL AND target_source_record_id IS NULL AND target_release_id IS NULL)
    OR (post_kind='reply' AND parent_contribution_id IS NOT NULL AND parent_contribution_id<>contribution_id
        AND ((target_facility_id IS NULL AND target_source_record_id IS NULL AND target_release_id IS NULL)
          OR (target_facility_id IS NOT NULL AND target_source_record_id IS NOT NULL AND target_release_id IS NOT NULL)))
);
ALTER TABLE uec.community_contribution_versions ADD COLUMN public_username TEXT
    CHECK (char_length(public_username) BETWEEN 1 AND 40 AND octet_length(public_username)<=160);
CREATE INDEX community_contributions_replies_idx
    ON uec.community_contributions(parent_contribution_id,published_at,contribution_id) WHERE state='published';

-- SECURITY INVOKER: callers still require the private community table grants.
-- Reused by public reads, counts, tracking and parent validation.
CREATE FUNCTION uec.community_contribution_visible(candidate UUID) RETURNS BOOLEAN
LANGUAGE SQL STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM uec.community_contributions c
        JOIN uec.community_submissions s ON s.submission_id=c.submission_id
        JOIN uec.community_contribution_versions v ON v.contribution_id=c.contribution_id AND v.version=c.current_version
        LEFT JOIN uec.community_contributions p ON p.contribution_id=c.parent_contribution_id
        LEFT JOIN uec.community_submissions ps ON ps.submission_id=p.submission_id
        LEFT JOIN uec.community_contribution_versions pv ON pv.contribution_id=p.contribution_id AND pv.version=p.current_version
        WHERE c.contribution_id=candidate AND c.state='published' AND s.status='published'
        AND (c.target_source_record_id IS NULL OR EXISTS (
            SELECT 1 FROM uec.map_facilities_public_discovery_read_model f JOIN uec.releases r USING(release_id)
            WHERE f.facility_id=c.target_facility_id AND f.source_record_id=c.target_source_record_id AND r.profile='official'
        ))
        AND (c.parent_contribution_id IS NULL OR (
            p.parent_contribution_id IS NULL AND p.post_kind IN ('facility','evidence')
            AND p.state='published' AND ps.status='published' AND pv.contribution_id IS NOT NULL
            AND c.target_facility_id IS NOT DISTINCT FROM p.target_facility_id
            AND c.target_source_record_id IS NOT DISTINCT FROM p.target_source_record_id
        ))
    );
$$;

-- Withdrawing a topic erases approved reply versions and private reply payloads,
-- including pending replies, so quotations cannot bypass an exceptional removal.
CREATE OR REPLACE FUNCTION uec.revoke_community_contribution() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE roots UUID[]; children UUID[];
BEGIN
    IF NEW.status IN ('restricted','removed') AND OLD.status IS DISTINCT FROM NEW.status THEN
        SELECT coalesce(array_agg(contribution_id),ARRAY[]::UUID[]) INTO roots
            FROM uec.community_contributions WHERE submission_id=NEW.submission_id;
        -- Serialize with reply submission/publication before collecting children.
        UPDATE uec.community_contributions SET state='withdrawn'
            WHERE contribution_id=ANY(roots) OR parent_contribution_id=ANY(roots);
        SELECT coalesce(array_agg(s.submission_id),ARRAY[]::UUID[]) INTO children
            FROM uec.community_submissions s WHERE s.kind='reply' AND (
                s.claim->>'parent_contribution_id'=ANY(roots::TEXT[])
                OR EXISTS(SELECT 1 FROM uec.community_contributions c WHERE c.submission_id=s.submission_id AND c.parent_contribution_id=ANY(roots))
            );
        DELETE FROM uec.community_contribution_versions v USING uec.community_contributions c
            WHERE v.contribution_id=c.contribution_id AND (c.contribution_id=ANY(roots) OR c.parent_contribution_id=ANY(roots));
        DELETE FROM uec.community_submission_contacts WHERE submission_id=ANY(children);
        UPDATE uec.community_submissions SET status=NEW.status,claim='{}'::jsonb,receipt_secret_sha256=NULL,
            linked_source_record_id=NULL,linked_release_id=NULL,updated_at=now() WHERE submission_id=ANY(children);
        INSERT INTO uec.community_submission_events(submission_id,action,reason_code,actor_role)
            SELECT child,CASE WHEN NEW.status='restricted' THEN 'restrict' ELSE 'remove' END,'other','system' FROM unnest(children) child;
    END IF;
    RETURN NEW;
END;
$$;
COMMENT ON COLUMN uec.community_contribution_versions.public_username IS 'Optional moderator-approved display name; not an authenticated identity or account.';
