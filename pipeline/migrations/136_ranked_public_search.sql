-- Derived, allowlisted search fields. Publication remains enforced by the live
-- public read model; these indexes never authorize a candidate for disclosure.
CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public;

-- Older databases installed pg_trgm into different schemas. Bind to the
-- actual extension namespace rather than relying on a connection search_path.
DO $$
DECLARE extension_schema text;
BEGIN
  SELECT namespace.nspname INTO STRICT extension_schema
    FROM pg_extension extension JOIN pg_namespace namespace ON namespace.oid=extension.extnamespace
    WHERE extension.extname='pg_trgm';
  EXECUTE format('CREATE FUNCTION uec.public_search_word_similarity(text,text) RETURNS real LANGUAGE sql IMMUTABLE PARALLEL SAFE AS %L',
    format('SELECT %I.word_similarity($1,$2)', extension_schema));
  EXECUTE format('CREATE FUNCTION uec.public_search_similar(text,text) RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE AS %L',
    format('SELECT $1 OPERATOR(%I.%%>) $2', extension_schema));
END;
$$;

CREATE FUNCTION uec.public_search_normalize(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN lower(regexp_replace(public.unaccent('public.unaccent'::regdictionary, coalesce(value, '')), '[[:space:]]+', ' ', 'g'));

CREATE FUNCTION uec.public_search_terms(value text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN ARRAY(SELECT DISTINCT term
             FROM regexp_split_to_table(uec.public_search_normalize(value), '[^[:alnum:]]+') AS term
             WHERE term <> '' ORDER BY term);

CREATE FUNCTION uec.public_search_assignment_text(leaf text, code text, label text, code_ref text, label_ref text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN uec.public_search_normalize(coalesce(leaf,'') || ' ' || coalesce(code,'') || ' ' || coalesce(label,'') || ' ' || coalesce(code_ref,'') || ' ' || coalesce(label_ref,''));

ALTER TABLE uec.public_discovery_read_model_rows
    ADD COLUMN search_name text GENERATED ALWAYS AS (uec.public_search_normalize(canonical_name)) STORED,
    ADD COLUMN search_document text GENERATED ALWAYS AS (
      uec.public_search_normalize(CASE WHEN public_search_text <> '' THEN public_search_text
        ELSE coalesce(canonical_name,'') || ' ' || coalesce(city,'') || ' ' || country_code::text
          || ' ' || classification_category || ' ' || provenance_source_name END)
    ) STORED;

DO $$
DECLARE extension_schema text;
BEGIN
  SELECT namespace.nspname INTO STRICT extension_schema
    FROM pg_extension extension JOIN pg_namespace namespace ON namespace.oid=extension.extnamespace
    WHERE extension.extname='pg_trgm';
  EXECUTE format('CREATE INDEX public_discovery_normalized_search_idx ON uec.public_discovery_read_model_rows USING GIN (search_document %I.gin_trgm_ops)', extension_schema);
  EXECUTE format('CREATE INDEX public_assignment_normalized_search_idx ON uec.observation_taxonomy_assignments USING GIN (uec.public_search_assignment_text(leaf_label,source_code,source_label,source_code_reference,source_label_reference) %I.gin_trgm_ops)', extension_schema);
END;
$$;

-- Integer tiers are stable across pages. A numeric token must match a complete
-- token: establishment identifiers must not acquire prefix/typo matches.
CREATE FUNCTION uec.public_search_rank(name text, document text, query text, allow_fuzzy boolean)
RETURNS integer LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  terms text[] := uec.public_search_terms(query);
  name_words text[] := uec.public_search_terms(name);
  document_words text[] := uec.public_search_terms(document);
  term text;
  all_name boolean := true;
  all_whole boolean := true;
  approximate boolean := false;
  quality real := 1;
  similarity_score real;
BEGIN
  IF cardinality(terms) = 0 THEN RETURN 0; END IF;
  FOREACH term IN ARRAY terms LOOP
    all_name := all_name AND term = ANY(name_words);
    all_whole := all_whole AND term = ANY(document_words);
    IF term ~ '[[:digit:]]' AND NOT term = ANY(document_words) THEN RETURN 0; END IF;
    IF strpos(document, term) = 0 THEN
      IF NOT allow_fuzzy OR length(term) < 5 OR term ~ '[[:digit:]]' THEN RETURN 0; END IF;
      similarity_score := uec.public_search_word_similarity(term, document);
      IF similarity_score < 0.5 THEN RETURN 0; END IF;
      quality := least(quality, similarity_score);
      approximate := true;
    END IF;
  END LOOP;
  IF approximate THEN RETURN 1000 + floor(quality * 900)::integer; END IF;
  IF btrim(name) = btrim(uec.public_search_normalize(query)) THEN RETURN 5000; END IF;
  IF all_name THEN RETURN 4000; END IF;
  IF all_whole THEN RETURN 3000; END IF;
  RETURN 2000;
END;
$$;

COMMENT ON COLUMN uec.public_discovery_read_model_rows.search_document IS
  'Accent-folded derivative of allowlisted search fields. Latest taxonomy is joined at query time; live eligibility is always rechecked.';
