-- Keep match tiers and memberships unchanged while avoiding repeated splitting
-- and sorting of every candidate's complete name and search document.
CREATE OR REPLACE FUNCTION uec.public_search_rank(name text, document text, query text, allow_fuzzy boolean)
RETURNS integer LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  terms text[] := uec.public_search_terms(query);
  term text;
  boundary text;
  whole_document boolean;
  all_name boolean := true;
  all_whole boolean := true;
  approximate boolean := false;
  quality real := 1;
  similarity_score real;
BEGIN
  IF cardinality(terms) = 0 THEN RETURN 0; END IF;
  FOREACH term IN ARRAY terms LOOP
    -- Terms contain only alphanumeric characters. Treat underscores and all
    -- other separators exactly as public_search_terms does, rather than using
    -- regex word boundaries (which consider underscores part of a word).
    boundary := '(^|[^[:alnum:]])' || term || '([^[:alnum:]]|$)';
    all_name := all_name AND coalesce(name, '') ~ boundary;
    whole_document := coalesce(document, '') ~ boundary;
    all_whole := all_whole AND whole_document;
    IF term ~ '[[:digit:]]' AND NOT whole_document THEN RETURN 0; END IF;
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
