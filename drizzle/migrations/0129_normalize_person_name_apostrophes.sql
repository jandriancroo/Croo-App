-- 0129: Function-only correction for PostgreSQL 17 apostrophe capitalization.
-- No data changes, cleanup, trigger changes, or grant expansion. Lowercase support remains Ryan's addition.
-- Name columns only; no auth/Toast/audit/snapshot/PIN/punch-clock/Time Tracking writes.
CREATE OR REPLACE FUNCTION public.normalize_person_name(input text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  trimmed text;
  tokens text[];
  word text;
  mc text[];
  i integer;
  j integer;
  collapsed text;
  cased text := '';
  letter text;
  capitalize_next boolean := true;
BEGIN
  IF input IS NULL THEN RETURN input; END IF;
  trimmed := regexp_replace(input, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  IF trimmed = '' OR trimmed !~ '[[:alpha:]]' THEN RETURN input; END IF;
  IF trimmed <> upper(trimmed) AND trimmed <> lower(trimmed) THEN RETURN input; END IF;
  -- Explicit boundaries avoid environment-dependent built-in title casing.
  collapsed := lower(regexp_replace(trimmed, '[[:space:]]+', ' ', 'g'));
  FOR j IN 1..char_length(collapsed) LOOP
    letter := substr(collapsed, j, 1);
    IF capitalize_next AND letter ~ '[[:alpha:]]' THEN
      cased := cased || upper(letter);
      capitalize_next := false;
    ELSE
      cased := cased || letter;
    END IF;
    IF letter = ANY (ARRAY[' ', '-', chr(39), chr(8217)]) THEN
      capitalize_next := true;
    END IF;
  END LOOP;
  tokens := string_to_array(cased, ' ');
  FOR i IN 1..array_length(tokens, 1) LOOP
    word := tokens[i];
    -- Mc plus at least two more letters; never invent an apostrophe or special-case Mac.
    FOR mc IN SELECT regexp_matches(word, '\m(Mc[[:alpha:]]{2,})\M', 'g') LOOP
      word := replace(word, mc[1], 'Mc' || upper(substr(mc[1], 3, 1)) || substr(mc[1], 4));
    END LOOP;
    IF i > 1 AND lower(word) = ANY (ARRAY['de','del','della','der','den','van','von','da','di','du','la','le']) THEN
      word := lower(word);
    END IF;
    tokens[i] := word;
  END LOOP;
  RETURN array_to_string(tokens, ' ');
END;
$$;
REVOKE EXECUTE ON FUNCTION public.normalize_person_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalize_person_name(text) TO authenticated, service_role;
-- Required exception: job_applications permits anon INSERT. This pure string function
-- has no table access; invoker triggers need anon EXECUTE to preserve public applications.
GRANT EXECUTE ON FUNCTION public.normalize_person_name(text) TO anon;

-- Constant-only live SELECT regression checks. No application-table reads or writes.
DO $$
DECLARE all_correct boolean;
BEGIN
  SELECT bool_and(public.normalize_person_name(input) IS NOT DISTINCT FROM expected)
  INTO all_correct
  FROM (VALUES
    ('O''BRIEN', 'O''Brien'), ('o''brien', 'O''Brien'), ('D''ANGELO', 'D''Angelo'),
    ('O’BRIEN', 'O’Brien'), ('d’angelo', 'D’Angelo'),
    ('SMITH-JONES', 'Smith-Jones'), ('MCDONALD', 'McDonald'),
    ('MACDONALD', 'Macdonald'), ('MacArthur', 'MacArthur'), ('DeShawn', 'DeShawn'),
    ('VAN DER BERG', 'Van der Berg'), ('jayden de la vega', 'Jayden de la Vega'),
    ('SADIE VANCULIN', 'Sadie Vanculin'), ('JOSE', 'Jose'),
    ('OBRIEN', 'Obrien'), ('   ', '   '), (NULL::text, NULL::text)
  ) cases(input, expected);
  IF NOT all_correct THEN RAISE EXCEPTION 'Person-name capitalization regression'; END IF;
END;
$$;
