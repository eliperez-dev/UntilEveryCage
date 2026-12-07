-- Keep the compatibility path for immutable rows without search text cheap,
-- including when a release has no such rows. The trigram index cannot find
-- empty strings without scanning the heap.
CREATE INDEX public_discovery_read_model_legacy_search_idx
    ON uec.public_discovery_read_model_rows (release_id, country_code, facility_id, observation_id)
    WHERE public_search_text = '';

-- Viewport bounds use planar longitude/latitude geometry. The existing
-- geography index serves radius queries, not this geometry expression.
CREATE INDEX public_discovery_read_model_bbox_gix
    ON uec.public_discovery_read_model_rows USING GIST ((display_location::geometry));
