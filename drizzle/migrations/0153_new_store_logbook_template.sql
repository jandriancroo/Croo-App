-- 0153_new_store_logbook_template
-- New-store logbook template (Jordan approved, Dec 14 2026).
--
-- Why: CrooHQ never had a logbook template. On a new store the only automatic categories were
-- Read & Sign (trigger_auto_create_read_and_sign) and Weekly Summary (maintenance-service, next Monday);
-- older stores got their full list by a manual copy. Sewell + Mullica Hill (created Dec 3) came up empty.
--
-- What: ONE server-side source of truth. Two small template tables seeded from Sewell's live list
-- (location 5762c0fe-6cc3-4b48-b972-e2895e71a8a0, read Dec 14 2026): the 12 categories + their fields.
-- 86/68 Menu Items is NOT in the template. An AFTER INSERT trigger on locations copies the template to
-- each NEW store, skipping any category name the store already has (case-insensitive).
--
-- Read & Sign reconciled: trigger names fire alphabetically, so trg_locations_seed_logbook_template runs BEFORE
-- the old trigger_auto_create_read_and_sign. The template adds Read & Sign (with Sewell's settings); the old
-- function is changed ONLY to skip when the store already has a "Read & Sign" category, so exactly one exists.
-- If the template ever drops Read & Sign, the old trigger still adds it (it inserts only when missing).
--
-- New stores only: no backfill of existing stores.
-- Security (Andy): trigger function SECURITY DEFINER, search_path = public, pg_temp, EXECUTE revoked from
-- PUBLIC, anon, authenticated. Every seeded category gets location_id = NEW.id; every seeded field points at
-- the category just created for that store. Template tables: RLS on, SELECT for authenticated, no writes
-- for anon / authenticated.
--
-- Undo: SHARED_WORKSPACE/undo/0153_new_store_logbook_template.down.sql

CREATE TABLE IF NOT EXISTS public.logbook_template_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  alert_enabled boolean NOT NULL DEFAULT false,
  push_notification_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS logbook_template_categories_name_lower_key
  ON public.logbook_template_categories (lower(name));

CREATE TABLE IF NOT EXISTS public.logbook_template_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_category_id uuid NOT NULL REFERENCES public.logbook_template_categories(id) ON DELETE CASCADE,
  field_name text NOT NULL,
  field_type text NOT NULL,
  is_required boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  options jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS logbook_template_fields_category_idx
  ON public.logbook_template_fields (template_category_id);

ALTER TABLE public.logbook_template_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.logbook_template_fields ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.logbook_template_categories FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.logbook_template_fields FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.logbook_template_categories TO authenticated;
GRANT SELECT ON public.logbook_template_fields TO authenticated;

DROP POLICY IF EXISTS "Signed-in users can read the logbook template categories" ON public.logbook_template_categories;
CREATE POLICY "Signed-in users can read the logbook template categories"
  ON public.logbook_template_categories FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Signed-in users can read the logbook template fields" ON public.logbook_template_fields;
CREATE POLICY "Signed-in users can read the logbook template fields"
  ON public.logbook_template_fields FOR SELECT TO authenticated USING (true);

-- Seed from Sewell's live rows (idempotent: only names not already in the template).
INSERT INTO public.logbook_template_categories (name, display_order, is_active, alert_enabled, push_notification_enabled)
SELECT v.name, v.display_order, v.is_active, v.alert_enabled, v.push_notification_enabled
FROM (VALUES
  ('Guest Remakes',       0, true, false, true),
  ('Online Refunds',      1, true, false, true),
  ('Incidents',           3, true, false, true),
  ('Maintenance',         3, true, false, true),
  ('Drawer Count',        5, true, true,  true),
  ('Safe Count',          6, true, true,  true),
  ('Bank Deposit',        7, true, false, true),
  ('Corrective Action',   8, true, false, true),
  ('Waste Log',          11, true, false, true),
  ('Performance Review', 99, true, false, false),
  ('Weekly Summary',    999, true, false, false),
  ('Read & Sign',      1000, true, false, false)
) AS v(name, display_order, is_active, alert_enabled, push_notification_enabled)
WHERE NOT EXISTS (
  SELECT 1 FROM public.logbook_template_categories t WHERE lower(t.name) = lower(v.name)
);

INSERT INTO public.logbook_template_fields (template_category_id, field_name, field_type, is_required, display_order, options)
SELECT t.id, v.field_name, v.field_type, v.is_required, v.display_order, NULL
FROM (VALUES
  ('Guest Remakes',  'Name',                           'text',     true,  0),
  ('Guest Remakes',  'Reason',                         'textarea', true,  1),
  ('Online Refunds', 'Customer Name',                  'text',     true,  0),
  ('Online Refunds', 'Date',                           'date',     true,  1),
  ('Online Refunds', 'Last 4 of CC',                   'text',     true,  2),
  ('Online Refunds', 'Reason',                         'textarea', true,  3),
  ('Incidents',      'Customer Name',                  'text',     true,  0),
  ('Incidents',      'Phone #',                        'text',     true,  1),
  ('Incidents',      'Describe the Incident in Detail','textarea', true,  2),
  ('Maintenance',    'Maintenance Issue',              'text',     true,  0),
  ('Drawer Count',   'drawer_data',                    'text',     false, 0),
  ('Safe Count',     'safe_data',                      'text',     false, 0),
  ('Bank Deposit',   'bank_deposit_data',              'text',     false, 0),
  ('Waste Log',      'Details',                        'text',     false, 1),
  ('Weekly Summary', 'summary_data',                   'text',     false, 0)
) AS v(category_name, field_name, field_type, is_required, display_order)
JOIN public.logbook_template_categories t ON lower(t.name) = lower(v.category_name)
WHERE NOT EXISTS (
  SELECT 1 FROM public.logbook_template_fields f
  WHERE f.template_category_id = t.id AND f.field_name = v.field_name
);
-- Corrective Action, Performance Review and Read & Sign have no fields at Sewell (normal).

CREATE OR REPLACE FUNCTION public.seed_logbook_template_for_new_location()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  tmpl record;
  v_category_id uuid;
BEGIN
  IF NEW.id IS NULL THEN
    RETURN NEW;
  END IF;

  FOR tmpl IN
    SELECT t.id, t.name, t.display_order, t.is_active, t.alert_enabled, t.push_notification_enabled
    FROM public.logbook_template_categories t
    ORDER BY t.display_order, t.name
  LOOP
    -- Skip any name this store already has (e.g. Read & Sign from the older trigger).
    IF EXISTS (
      SELECT 1 FROM public.logbook_categories lc
      WHERE lc.location_id = NEW.id
        AND lower(btrim(lc.name)) = lower(btrim(tmpl.name))
    ) THEN
      CONTINUE;
    END IF;

    INSERT INTO public.logbook_categories
      (name, location_id, display_order, is_active, alert_enabled, push_notification_enabled)
    VALUES
      (tmpl.name, NEW.id, tmpl.display_order, tmpl.is_active, tmpl.alert_enabled, tmpl.push_notification_enabled)
    RETURNING id INTO v_category_id;

    INSERT INTO public.logbook_fields
      (category_id, field_name, field_type, is_required, display_order, options)
    SELECT v_category_id, f.field_name, f.field_type, f.is_required, f.display_order, f.options
    FROM public.logbook_template_fields f
    WHERE f.template_category_id = tmpl.id
    ORDER BY f.display_order;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.seed_logbook_template_for_new_location() FROM PUBLIC, anon, authenticated;

-- Name sorts before trigger_auto_create_read_and_sign, but order doesn't matter: the skip is by name.
DROP TRIGGER IF EXISTS trg_locations_seed_logbook_template ON public.locations;
CREATE TRIGGER trg_locations_seed_logbook_template
  AFTER INSERT ON public.locations
  FOR EACH ROW
  EXECUTE FUNCTION public.seed_logbook_template_for_new_location();

-- Old Read & Sign trigger: same insert as before, now skipped if the store already has Read & Sign.
-- Trigger itself unchanged. Undo restores the exact previous body.
CREATE OR REPLACE FUNCTION public.auto_create_read_and_sign_category()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.logbook_categories lc
    WHERE lc.location_id = NEW.id
      AND lower(btrim(lc.name)) = 'read & sign'
  ) THEN
    INSERT INTO public.logbook_categories (name, location_id, display_order, is_active, alert_enabled, push_notification_enabled)
    VALUES ('Read & Sign', NEW.id, 1000, true, false, false);
  END IF;
  RETURN NEW;
END;
$$;
