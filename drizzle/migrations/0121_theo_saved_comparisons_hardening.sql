REVOKE ALL ON TABLE public.theo_saved_comparisons FROM PUBLIC, anon;
ALTER TABLE public.theo_saved_comparisons
  ADD CONSTRAINT theo_saved_title_max CHECK (char_length(title) <= 80),
  ADD CONSTRAINT theo_saved_prompt_max CHECK (char_length(prompt) <= 500);