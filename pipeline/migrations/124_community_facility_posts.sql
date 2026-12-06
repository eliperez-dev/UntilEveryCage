-- New-facility posts can be approved before a curated facility record exists.
ALTER TABLE uec.community_contributions
    ADD COLUMN post_kind TEXT NOT NULL DEFAULT 'evidence' CHECK (post_kind IN ('evidence','facility')),
    ALTER COLUMN target_facility_id DROP NOT NULL,
    ALTER COLUMN target_source_record_id DROP NOT NULL,
    ALTER COLUMN target_release_id DROP NOT NULL;
ALTER TABLE uec.community_contributions ADD CONSTRAINT community_contribution_anchor_check CHECK (
    (post_kind = 'evidence' AND target_facility_id IS NOT NULL AND target_source_record_id IS NOT NULL AND target_release_id IS NOT NULL)
    OR (post_kind = 'facility' AND target_facility_id IS NULL AND target_source_record_id IS NULL AND target_release_id IS NULL)
);
-- Only moderator-previewed public metadata, never raw location/contact fields.
ALTER TABLE uec.community_contribution_versions
    ADD COLUMN facility_name TEXT CHECK (octet_length(facility_name) BETWEEN 1 AND 160),
    ADD COLUMN country_code TEXT CHECK (country_code ~ '^[A-Z]{2}$'),
    ADD COLUMN locality TEXT CHECK (octet_length(locality) BETWEEN 1 AND 160);
COMMENT ON TABLE uec.community_contributions IS 'Moderator-approved evidence or new-facility posts. Evidence retains a live public source anchor; facility posts do not create dataset records. Stable identity supports future moderated replies.';
