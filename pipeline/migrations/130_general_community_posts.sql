-- General discussions share moderation, publication, replies and removal.
ALTER TABLE uec.community_submissions DROP CONSTRAINT community_submissions_kind_check;
ALTER TABLE uec.community_submissions ADD CONSTRAINT community_submissions_kind_check
 CHECK(kind IN ('facility','evidence','general','correction','duplicate','privacy_removal','bug','reply','report'));
ALTER TABLE uec.community_contributions DROP CONSTRAINT community_contributions_post_kind_check;
ALTER TABLE uec.community_contributions ADD CONSTRAINT community_contributions_post_kind_check
 CHECK(post_kind IN ('facility','evidence','general','reply'));
ALTER TABLE uec.community_contributions DROP CONSTRAINT community_contribution_anchor_check;
ALTER TABLE uec.community_contributions ADD CONSTRAINT community_contribution_anchor_check CHECK (
 (post_kind='evidence' AND parent_contribution_id IS NULL AND target_facility_id IS NOT NULL AND target_source_record_id IS NOT NULL AND target_release_id IS NOT NULL)
 OR (post_kind IN ('facility','general') AND parent_contribution_id IS NULL AND target_facility_id IS NULL AND target_source_record_id IS NULL AND target_release_id IS NULL)
 OR (post_kind='reply' AND parent_contribution_id IS NOT NULL AND parent_contribution_id<>contribution_id
 AND ((target_facility_id IS NULL AND target_source_record_id IS NULL AND target_release_id IS NULL)
 OR (target_facility_id IS NOT NULL AND target_source_record_id IS NOT NULL AND target_release_id IS NOT NULL)))
);
ALTER TABLE uec.community_contribution_versions DROP CONSTRAINT community_contribution_versions_review_outcome_check;
ALTER TABLE uec.community_contribution_versions ADD CONSTRAINT community_contribution_versions_review_outcome_check
 CHECK(review_outcome IN ('corroborated','inconclusive','disputed','not_applicable'));
CREATE OR REPLACE FUNCTION uec.community_contribution_visible(candidate UUID) RETURNS BOOLEAN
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
            p.parent_contribution_id IS NULL AND p.post_kind IN ('facility','evidence','general')
            AND p.state='published' AND ps.status='published' AND pv.contribution_id IS NOT NULL
            AND c.target_facility_id IS NOT DISTINCT FROM p.target_facility_id
            AND c.target_source_record_id IS NOT DISTINCT FROM p.target_source_record_id
        ))
    );
$$;

CREATE OR REPLACE FUNCTION uec.community_contribution_retained(candidate UUID) RETURNS BOOLEAN
LANGUAGE SQL STABLE AS $$
    SELECT EXISTS (
        SELECT 1 FROM uec.community_contributions c
        JOIN uec.community_submissions s ON s.submission_id=c.submission_id
        JOIN uec.community_contribution_versions v ON v.contribution_id=c.contribution_id AND v.version=c.current_version
        LEFT JOIN uec.community_contributions p ON p.contribution_id=c.parent_contribution_id
        LEFT JOIN uec.community_submissions ps ON ps.submission_id=p.submission_id
        LEFT JOIN uec.community_contribution_versions pv ON pv.contribution_id=p.contribution_id AND pv.version=p.current_version
        WHERE c.contribution_id=candidate AND c.state='published' AND s.status='published'
        AND (c.parent_contribution_id IS NULL OR (
            p.parent_contribution_id IS NULL AND p.post_kind IN ('facility','evidence','general')
            AND p.state='published' AND ps.status='published' AND pv.contribution_id IS NOT NULL
            AND c.target_facility_id IS NOT DISTINCT FROM p.target_facility_id
            AND c.target_source_record_id IS NOT DISTINCT FROM p.target_source_record_id
        ))
    );
$$;
COMMENT ON FUNCTION uec.community_contribution_retained(UUID) IS
    'Private moderation-state predicate only; not a public source/privacy eligibility decision. Serving-pool checks are mandatory before public reads, replies, reports or approval.';
