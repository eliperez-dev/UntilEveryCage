-- Intake and serving may be separate logical databases. This predicate only
-- checks private moderation/parent state. HTTP reads and approvals additionally
-- recheck live public anchors through the separately configured serving pool.
-- The original source-aware predicate remains intact for older consumers.
CREATE FUNCTION uec.community_contribution_retained(candidate UUID) RETURNS BOOLEAN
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
            p.parent_contribution_id IS NULL AND p.post_kind IN ('facility','evidence')
            AND p.state='published' AND ps.status='published' AND pv.contribution_id IS NOT NULL
            AND c.target_facility_id IS NOT DISTINCT FROM p.target_facility_id
            AND c.target_source_record_id IS NOT DISTINCT FROM p.target_source_record_id
        ))
    );
$$;
COMMENT ON FUNCTION uec.community_contribution_retained(UUID) IS
    'Private moderation-state predicate only; not a public source/privacy eligibility decision. Serving-pool checks are mandatory before public reads, replies, reports or approval.';
