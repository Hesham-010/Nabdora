-- Run once on each database, before the first list that supports search.
SET client_encoding = 'UTF8'; -- psql on Windows would otherwise misread the Arabic letters
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Makes search ignore hamza forms, ى/ي, ة/ه, diacritics and Arabic digits.
CREATE OR REPLACE FUNCTION search_normalize(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT translate(lower(value), 'أإآٱىةؤئ٠١٢٣٤٥٦٧٨٩ًٌٍَُِّْـ', 'اااايهوي0123456789')
$$;
