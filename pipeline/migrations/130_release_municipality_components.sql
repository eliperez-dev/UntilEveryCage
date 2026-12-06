-- Optional reviewed administrative-display supplements for an existing release.
-- Base manifests and record/facility geometry remain immutable. Private payloads
-- contain municipality geometry and current-public member bindings, not raw rows.
CREATE TABLE uec.release_municipality_artifacts (
    release_id TEXT NOT NULL REFERENCES uec.releases(release_id),
    artifact_sha256 TEXT NOT NULL CHECK (artifact_sha256 ~ '^[a-f0-9]{64}$'),
    descriptor JSONB NOT NULL CHECK (jsonb_typeof(descriptor)='object'),
    payload BYTEA NOT NULL CHECK (octet_length(payload) BETWEEN 1 AND 33554432),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (release_id,artifact_sha256),
    CHECK ((descriptor->>'release_id'=release_id) IS TRUE),
    CHECK ((descriptor->>'artifact_sha256'=artifact_sha256) IS TRUE),
    CHECK ((descriptor->>'profile'='official') IS TRUE),
    CHECK ((descriptor->>'source_id'='br.sif.registered') IS TRUE)
);
CREATE TABLE uec.release_municipality_events (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    release_id TEXT NOT NULL,
    artifact_sha256 TEXT NOT NULL,
    base_manifest_sha256 TEXT NOT NULL CHECK (base_manifest_sha256 ~ '^[a-f0-9]{64}$'),
    decision TEXT NOT NULL CHECK (decision IN ('activate','withdraw')),
    decision_actor TEXT NOT NULL CHECK (length(btrim(decision_actor)) BETWEEN 1 AND 160),
    decision_reference TEXT NOT NULL CHECK (length(btrim(decision_reference)) BETWEEN 1 AND 500),
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (release_id,artifact_sha256) REFERENCES uec.release_municipality_artifacts(release_id,artifact_sha256)
);
CREATE INDEX release_municipality_latest ON uec.release_municipality_events(release_id,created_at DESC,event_id DESC);
CREATE TRIGGER release_municipality_artifacts_append_only BEFORE UPDATE OR DELETE ON uec.release_municipality_artifacts
    FOR EACH ROW EXECUTE FUNCTION uec.reject_evidence_mutation();
CREATE TRIGGER release_municipality_events_append_only BEFORE UPDATE OR DELETE ON uec.release_municipality_events
    FOR EACH ROW EXECUTE FUNCTION uec.reject_evidence_mutation();
-- This display-only ledger must not advance the restriction generation: that
-- would invalidate unchanged graph projections and frozen map artifacts.
-- The reference endpoint is no-store and is fetched anew on map hydration.

-- The serving role receives only this bounded, release-bound view. Each HTTP
-- read additionally validates bytes/review and current public member eligibility.
CREATE VIEW uec.public_municipality_reference_components AS
SELECT event.release_id,event.event_id,event.decision,event.base_manifest_sha256,
       artifact.artifact_sha256,artifact.descriptor,artifact.payload
FROM (
    SELECT DISTINCT ON (release_id) * FROM uec.release_municipality_events
    ORDER BY release_id,created_at DESC,event_id DESC
) event
JOIN uec.release_municipality_artifacts artifact USING(release_id,artifact_sha256)
JOIN uec.release_manifests manifest ON manifest.release_id=event.release_id
    AND manifest.manifest_sha256=event.base_manifest_sha256;

REVOKE ALL ON uec.release_municipality_artifacts,uec.release_municipality_events FROM PUBLIC;
COMMENT ON TABLE uec.release_municipality_events IS
    'Append-only reviewed display-supplement activation/withdrawal; does not replace an immutable release manifest or grant record eligibility.';
