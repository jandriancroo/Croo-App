CREATE OR REPLACE FUNCTION public._guard_announcement_comment_gif_media()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item jsonb;
  v_url text;
BEGIN
  IF NEW.media IS NULL OR NEW.media = 'null'::jsonb THEN
    RETURN NEW;
  END IF;
  IF jsonb_typeof(NEW.media) <> 'array' THEN
    RAISE EXCEPTION 'Invalid GIF media' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN SELECT value FROM jsonb_array_elements(NEW.media)
  LOOP
    v_url := v_item->>'url';
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'object'
       OR jsonb_typeof(v_item->'url') IS DISTINCT FROM 'string'
       OR v_item->>'type' IS DISTINCT FROM 'image/gif'
       OR v_url IS NULL
       OR v_url ~ '[[:space:]]'
       OR position(chr(92) IN v_url) > 0
       OR v_url !~* '^https://(i|media[0-9]*)\.giphy\.com(:443)?([/?#]|$)'
    THEN
      RAISE EXCEPTION 'Invalid GIF media' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public._guard_announcement_comment_gif_media() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._guard_announcement_comment_gif_media() TO authenticated;

CREATE TRIGGER trg_guard_announcement_comment_gif_media
BEFORE INSERT OR UPDATE OF media ON public.announcement_comments
FOR EACH ROW EXECUTE FUNCTION public._guard_announcement_comment_gif_media();