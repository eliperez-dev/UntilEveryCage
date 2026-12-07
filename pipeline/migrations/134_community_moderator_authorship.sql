-- Only authenticated, explicitly posting-enabled operators create staff drafts.
-- Existing visitor submissions retain community authorship after approval.
ALTER TABLE uec.community_submissions
    ADD COLUMN moderator_operator_id TEXT,
    ADD COLUMN moderator_request_sha256 CHAR(64),
    ADD CONSTRAINT community_moderator_authorship CHECK (
        (moderator_operator_id IS NULL AND moderator_request_sha256 IS NULL)
        OR (moderator_operator_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$'
            AND moderator_operator_id IS NOT NULL
            AND (moderator_request_sha256 IS NULL OR moderator_request_sha256 ~ '^[0-9a-f]{64}$'))
    );

CREATE FUNCTION uec.protect_community_authorship() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.moderator_operator_id IS DISTINCT FROM OLD.moderator_operator_id THEN
        RAISE EXCEPTION 'Contribution authorship is immutable';
    END IF;
    IF NEW.status IN ('restricted','removed') OR NEW.claim='{}'::jsonb THEN
        NEW.moderator_request_sha256 := NULL;
    ELSIF NEW.moderator_request_sha256 IS DISTINCT FROM OLD.moderator_request_sha256 THEN
        RAISE EXCEPTION 'Contribution request fingerprint is immutable';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER community_authorship_immutable BEFORE UPDATE ON uec.community_submissions
FOR EACH ROW EXECUTE FUNCTION uec.protect_community_authorship();
COMMENT ON COLUMN uec.community_submissions.moderator_operator_id IS
    'Private stable operator alias establishing staff authorship at intake; never a bearer credential or public identity field.';
COMMENT ON COLUMN uec.community_submissions.moderator_request_sha256 IS
    'Private retry fingerprint without contact address or credentials; erased with restricted or expired intake. A contact, when supplied, is compared separately for retries.';
