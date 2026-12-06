-- Approval retry metadata follows the approved version's existing retention and
-- exceptional-erasure lifecycle. No raw request, contact or credential is kept.
ALTER TABLE uec.community_contribution_versions
    ADD COLUMN approval_request_id UUID,
    ADD COLUMN approval_request_sha256 CHAR(64),
    ADD COLUMN approval_operator_key TEXT,
    ADD CONSTRAINT community_approval_request_metadata CHECK (
        (approval_request_id IS NULL AND approval_request_sha256 IS NULL AND approval_operator_key IS NULL)
        OR (approval_request_id IS NOT NULL AND approval_request_sha256 ~ '^[0-9a-f]{64}$'
            AND approval_request_sha256 IS NOT NULL AND approval_operator_key IS NOT NULL
            AND char_length(approval_operator_key) BETWEEN 1 AND 80)
    );
CREATE UNIQUE INDEX community_approval_request_once_idx
    ON uec.community_contribution_versions(contribution_id,approval_request_id)
    WHERE approval_request_id IS NOT NULL;
COMMENT ON COLUMN uec.community_contribution_versions.approval_operator_key IS
    'Private configured operator identity (legacy credentials share legacy identity), never bearer-token material.';
