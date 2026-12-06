-- Maintainer-approved extension for all retained pre-launch submissions.
-- Erased payloads, revoked receipts and explicit removals remain erased/revoked.
UPDATE uec.community_submission_contacts c SET expires_at=s.created_at+interval '180 days'
 FROM uec.community_submissions s WHERE s.submission_id=c.submission_id
 AND s.status NOT IN ('removed','restricted') AND s.claim<>'{}'::jsonb;
UPDATE uec.community_submissions SET receipt_expires_at=created_at+interval '180 days'
 WHERE receipt_secret_sha256 IS NOT NULL AND status NOT IN ('removed','restricted') AND claim<>'{}'::jsonb;
