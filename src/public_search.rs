//! Opt-in ranked discovery. The legacy API keeps its literal matching and UUID
//! cursors. No search terms or result sets are persisted by this module.
use serde_json::Value;
use sha2::{Digest, Sha256};
use uuid::Uuid;

pub fn matches_cte(parameter: &str, fuzzy: bool) -> String {
    let assignment = "uec.public_search_assignment_text(a.leaf_label,a.source_code,a.source_label,a.source_code_reference,a.source_label_reference)";
    format!(r#"
      query_terms AS MATERIALIZED (
        SELECT term FROM unnest(uec.public_search_terms({parameter})) term
      ), token_hits AS MATERIALIZED (
        SELECT stored.facility_id, stored.observation_id, terms.term
        FROM query_terms terms
        JOIN uec.public_discovery_read_model_rows stored
          ON stored.release_id=$1
         AND ($2::text IS NULL OR stored.country_code=ANY(string_to_array($2, ',')))
         AND (stored.search_document LIKE '%' || terms.term || '%'
           OR ({fuzzy} AND length(terms.term)>=5 AND terms.term !~ '[[:digit:]]'
               AND uec.public_search_similar(stored.search_document, terms.term)))
        UNION ALL
        SELECT stored.facility_id, stored.observation_id, terms.term
        FROM query_terms terms
        JOIN uec.observation_taxonomy_assignments a
          ON ({assignment} LIKE '%' || terms.term || '%'
            OR ({fuzzy} AND length(terms.term)>=5 AND terms.term !~ '[[:digit:]]'
                AND uec.public_search_similar({assignment}, terms.term)))
        JOIN uec.observation_taxonomy_assignment_sets sets USING(assignment_set_id)
        JOIN uec.public_discovery_read_model_rows stored ON stored.observation_id=sets.observation_id
          AND stored.release_id=$1
          AND ($2::text IS NULL OR stored.country_code=ANY(string_to_array($2, ',')))
        WHERE sets.taxonomy_version='uec-taxonomy-v1'
          AND NOT EXISTS (SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
            WHERE newer.observation_id=sets.observation_id AND newer.taxonomy_version=sets.taxonomy_version
              AND (newer.created_at,newer.assignment_set_id)>(sets.created_at,sets.assignment_set_id))
      ), complete_matches AS (
        SELECT facility_id, observation_id FROM token_hits GROUP BY facility_id, observation_id
        HAVING count(DISTINCT term)=(SELECT count(*) FROM query_terms)
      ), search_matches AS MATERIALIZED (
        SELECT stored.facility_id, stored.observation_id,
          uec.public_search_rank(stored.search_name, stored.search_document || ' ' || coalesce(taxonomy.document,''), {parameter}, {fuzzy}) AS search_rank
        FROM complete_matches matches
        JOIN uec.public_discovery_read_model_rows stored
          ON stored.release_id=$1 AND stored.facility_id=matches.facility_id AND stored.observation_id=matches.observation_id
        LEFT JOIN LATERAL (
          SELECT string_agg({assignment}, ' ') AS document
          FROM uec.observation_taxonomy_assignment_sets sets
          JOIN uec.observation_taxonomy_assignments a USING(assignment_set_id)
          WHERE sets.observation_id=stored.observation_id AND sets.taxonomy_version='uec-taxonomy-v1'
            AND NOT EXISTS (SELECT 1 FROM uec.observation_taxonomy_assignment_sets newer
              WHERE newer.observation_id=sets.observation_id AND newer.taxonomy_version=sets.taxonomy_version
                AND (newer.created_at,newer.assignment_set_id)>(sets.created_at,sets.assignment_set_id))
        ) taxonomy ON TRUE
      )"#)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cursor { pub rank: i32, pub facility_id: Uuid }

pub fn fingerprint(identity_and_filters: &Value) -> String {
    format!("{:x}", Sha256::digest(identity_and_filters.to_string().as_bytes()))
}

pub fn cursor_text(cursor: Cursor, fingerprint: &str) -> String {
    format!("s1.{}.{}.{}", cursor.rank, cursor.facility_id, fingerprint)
}

pub fn parse_cursor(value: &str, fingerprint: &str) -> Option<Cursor> {
    if value.len() > 120 { return None; }
    let mut parts = value.split('.');
    if parts.next()? != "s1" { return None; }
    let rank = parts.next()?.parse::<i32>().ok()?;
    let facility_id = Uuid::parse_str(parts.next()?).ok()?;
    if !(1000..=5000).contains(&rank) || parts.next()? != fingerprint || parts.next().is_some() { return None; }
    Some(Cursor { rank, facility_id })
}

pub fn match_kind(rank: i32) -> &'static str {
    match rank { 5000.. => "exact", 3000.. => "words", 2000.. => "partial", _ => "similar" }
}

// Score only the public fields of the live-eligible page. Never expose the
// aggregated search document or use it as display text.
pub const MATCH_DETAIL_JOIN: &str = r#"
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object('kind', fields.kind, 'value', left(fields.value, 160)) AS detail
      FROM uec.public_discovery_read_model_rows stored
      CROSS JOIN LATERAL (
        SELECT * FROM (VALUES
          (1, 'name', history.canonical_name),
          (2, 'location', concat_ws(', ', history.city, history.country_code)),
          (3, 'category', replace(history.classification_category, '_', ' ')),
          (4, 'establishment_id', stored.public_detail->>'establishment_number'),
          (4, 'establishment_id', stored.public_detail->>'establishment_id'),
          (6, 'source_classification', stored.public_detail->>'native_activity_label'),
          (6, 'source_classification', stored.public_detail->>'native_activity_code'),
          (7, 'source', history.provenance_source_name)
        ) AS field(priority,kind,value)
        UNION ALL
        SELECT 5, 'alternate_name', alias
        FROM jsonb_array_elements_text(coalesce(stored.public_detail->'alternate_names','[]'::jsonb)) alias
        UNION ALL
        SELECT 6, 'source_classification', codes.value
        FROM jsonb_array_elements(coalesce(taxonomy.assignments,'[]'::jsonb)) AS entries(entry)
        CROSS JOIN LATERAL (VALUES (entry->>'source_label'), (entry->>'source_code')) codes(value)
      ) fields
      CROSS JOIN LATERAL (
        SELECT uec.public_search_normalize(fields.value) AS value
      ) normalized
      CROSS JOIN LATERAL (
        SELECT COALESCE(NULLIF(uec.public_search_rank(normalized.value, normalized.value, $8, false), 0),
          (SELECT 1000 + count(*)::integer FROM unnest(uec.public_search_terms($8)) term
           WHERE length(term)>=2 AND strpos(normalized.value, term)>0 HAVING count(*)>0), 0) AS score
      ) rating
      WHERE stored.release_id=history.release_id AND stored.facility_id=history.facility_id
        AND stored.observation_id=history.observation_id AND fields.value IS NOT NULL
        AND rating.score>0 AND (fields.kind <> 'establishment_id' OR rating.score=5000)
      ORDER BY rating.score DESC, fields.priority, fields.value
      LIMIT 1
    ) match_detail ON TRUE
"#;

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn ranked_cursor_is_bound_to_filters_mode_and_public_identity() {
        let first = fingerprint(&json!({"release":"synthetic","generation":1,"mode":"words","q":"sample"}));
        let other = fingerprint(&json!({"release":"synthetic","generation":2,"mode":"words","q":"sample"}));
        let cursor = Cursor { rank: 4000, facility_id: Uuid::from_u128(1) };
        let text = cursor_text(cursor, &first);
        assert_eq!(parse_cursor(&text, &first), Some(cursor));
        assert_eq!(parse_cursor(&text, &other), None);
        assert_eq!(parse_cursor(&format!("{text}.extra"), &first), None);
        assert_eq!(parse_cursor("s1.9000.invalid.invalid", &first), None);
        assert_eq!(parse_cursor(&Uuid::from_u128(1).to_string(), &first), None);
    }
    #[test]
    fn integer_match_tiers_are_ordered_and_labeled() {
        assert_eq!(match_kind(5000), "exact");
        assert_eq!(match_kind(4000), "words");
        assert_eq!(match_kind(3000), "words");
        assert_eq!(match_kind(2000), "partial");
        assert_eq!(match_kind(1500), "similar");
    }
}
