// @vitest-environment node
// PGlite regression tests for 0153 new-store logbook template (Jordan approved Dec 14 2026; Andy's security hygiene).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

const sql0153 = readFileSync('drizzle/migrations/0153_new_store_logbook_template.sql', 'utf8');
const undo0153 = readFileSync('SHARED_WORKSPACE/undo/0153_new_store_logbook_template.down.sql', 'utf8');

// Sewell's live list (read Dec 14 2026): name -> [display_order, alert, push, fields[name,type,required,order]]
type F = [string, string, boolean, number];
const SEWELL: Record<string, [number, boolean, boolean, F[]]> = {
  'Guest Remakes': [0, false, true, [['Name', 'text', true, 0], ['Reason', 'textarea', true, 1]]],
  'Online Refunds': [1, false, true, [['Customer Name', 'text', true, 0], ['Date', 'date', true, 1], ['Last 4 of CC', 'text', true, 2], ['Reason', 'textarea', true, 3]]],
  'Incidents': [3, false, true, [['Customer Name', 'text', true, 0], ['Phone #', 'text', true, 1], ['Describe the Incident in Detail', 'textarea', true, 2]]],
  'Maintenance': [3, false, true, [['Maintenance Issue', 'text', true, 0]]],
  'Drawer Count': [5, true, true, [['drawer_data', 'text', false, 0]]],
  'Safe Count': [6, true, true, [['safe_data', 'text', false, 0]]],
  'Bank Deposit': [7, false, true, [['bank_deposit_data', 'text', false, 0]]],
  'Corrective Action': [8, false, true, []],
  'Waste Log': [11, false, true, [['Details', 'text', false, 1]]],
  'Performance Review': [99, false, false, []],
  'Weekly Summary': [999, false, false, [['summary_data', 'text', false, 0]]],
  'Read & Sign': [1000, false, false, []],
};

// Minimal live shape: locations + the two logbook tables + the live Read & Sign trigger (Feb 2026 body).
const BASE = `
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE public.locations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL);
CREATE TABLE public.logbook_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, display_order integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), alert_enabled boolean NOT NULL DEFAULT false,
  location_id uuid REFERENCES public.locations(id), push_notification_enabled boolean NOT NULL DEFAULT false);
CREATE TABLE public.logbook_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), category_id uuid NOT NULL REFERENCES public.logbook_categories(id) ON DELETE CASCADE,
  field_name text NOT NULL, field_type text NOT NULL, is_required boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), options jsonb);
GRANT SELECT, INSERT ON public.locations TO authenticated;
CREATE OR REPLACE FUNCTION public.auto_create_read_and_sign_category()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.logbook_categories (name, location_id, display_order, is_active, alert_enabled, push_notification_enabled)
  VALUES ('Read & Sign', NEW.id, 1000, true, false, false);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;
CREATE TRIGGER trigger_auto_create_read_and_sign AFTER INSERT ON public.locations
  FOR EACH ROW EXECUTE FUNCTION public.auto_create_read_and_sign_category();
`;

let db: PGlite;
const rows = async <T = any>(q: string, p: any[] = []) => (await db.query<T>(q, p)).rows;
const one = async <T = any>(q: string, p: any[] = []) => (await rows<T>(q, p))[0];

async function newStore(name: string): Promise<string> {
  return (await one<{ id: string }>('INSERT INTO public.locations(name) VALUES ($1) RETURNING id', [name])).id;
}

async function storeList(id: string) {
  const cats = await rows<any>(`SELECT id, name, display_order, is_active, alert_enabled, push_notification_enabled, location_id
    FROM public.logbook_categories WHERE location_id = $1 ORDER BY display_order, name`, [id]);
  const out: Record<string, any> = {};
  for (const c of cats) {
    const f = await rows<any>('SELECT field_name, field_type, is_required, display_order FROM public.logbook_fields WHERE category_id=$1 ORDER BY display_order, field_name', [c.id]);
    (out[c.name] ||= []).push({ ...c, fields: f.map((x) => [x.field_name, x.field_type, x.is_required, x.display_order]) });
  }
  return { cats, out };
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  // An existing store from before 0153: only Read & Sign.
  await newStore('Old Store');
  await db.exec(sql0153);
});

describe('0153 new-store logbook template', () => {
  it('template holds exactly Sewell\'s 12 categories with Sewell\'s fields (no 86/68)', async () => {
    const cats = await rows<any>('SELECT name FROM public.logbook_template_categories');
    expect(cats.map((c) => c.name).sort()).toEqual(Object.keys(SEWELL).sort());
    expect(cats.some((c) => /86/.test(c.name))).toBe(false);
    expect((await one('SELECT count(*)::int n FROM public.logbook_template_fields')).n).toBe(15);
  });

  it('a new store gets the 12 categories with fields, flags and display_order exactly like Sewell', async () => {
    const id = await newStore('New Store A');
    const { cats, out } = await storeList(id);
    expect(cats).toHaveLength(12);
    for (const [name, [order, alert, push, fields]] of Object.entries(SEWELL)) {
      expect(out[name], name).toHaveLength(1);
      const c = out[name][0];
      expect([c.display_order, c.alert_enabled, c.push_notification_enabled, c.is_active]).toEqual([order, alert, push, true]);
      expect(c.fields).toEqual(fields);
    }
  });

  it('no duplicates: exactly one Read & Sign even though the old Read & Sign trigger still runs', async () => {
    const id = await newStore('New Store B');
    expect((await one('SELECT count(*)::int n FROM public.logbook_categories WHERE location_id=$1 AND lower(name)=\'read & sign\'', [id])).n).toBe(1);
    const dup = await rows('SELECT lower(name) n FROM public.logbook_categories WHERE location_id=$1 GROUP BY 1 HAVING count(*)>1', [id]);
    expect(dup).toEqual([]);
  });

  it('a store that already has "Read & Sign" (or a same-name category in other casing) gets no duplicate; existing rows are left as they are', async () => {
    // Fire the template trigger on a scratch table so it runs against a store that already has categories.
    const id = await newStore('Pre-filled');
    await db.query('DELETE FROM public.logbook_categories WHERE location_id=$1', [id]);
    await db.query("INSERT INTO public.logbook_categories(name, location_id, display_order, alert_enabled) VALUES ('waste log', $1, 42, true), ('READ & SIGN', $1, 7, true)", [id]);
    await db.exec(`CREATE TEMP TABLE helper (id uuid);
      CREATE TRIGGER helper_seed AFTER INSERT ON helper FOR EACH ROW EXECUTE FUNCTION public.seed_logbook_template_for_new_location();`);
    await db.query('INSERT INTO helper VALUES ($1)', [id]);
    await db.exec('DROP TABLE helper');
    const { out } = await storeList(id);
    expect(out['waste log']).toHaveLength(1);
    expect(out['waste log'][0].display_order).toBe(42);
    expect(out['Waste Log']).toBeUndefined();
    expect(out['READ & SIGN']).toHaveLength(1);
    expect(out['READ & SIGN'][0].display_order).toBe(7);
    expect(Object.keys(out)).toHaveLength(12);
  });

  it('still no duplicate if the trigger order were reversed (old Read & Sign trigger first)', async () => {
    await db.exec(`ALTER TRIGGER trg_locations_seed_logbook_template ON public.locations RENAME TO zz_locations_seed_logbook_template;`);
    const id = await newStore('Reversed order');
    await db.exec(`ALTER TRIGGER zz_locations_seed_logbook_template ON public.locations RENAME TO trg_locations_seed_logbook_template;`);
    const { cats } = await storeList(id);
    expect(cats).toHaveLength(12);
    expect(cats.filter((c) => c.name.toLowerCase() === 'read & sign')).toHaveLength(1);
  });

  it('no seeded row has a NULL location_id: every seeded category has location_id = the new store; every seeded field points at that store own category', async () => {
    const nullBefore = (await one('SELECT count(*)::int n FROM public.logbook_categories WHERE location_id IS NULL')).n;
    const id = await newStore('New Store C');
    const id2 = await newStore('New Store D');
    expect((await one('SELECT count(*)::int n FROM public.logbook_categories WHERE location_id IS NULL')).n).toBe(nullBefore);
    for (const st of [id, id2]) {
      const seeded = await rows<any>('SELECT id, location_id FROM public.logbook_categories WHERE location_id = $1', [st]);
      expect(seeded).toHaveLength(12);
      expect(seeded.every((r) => r.location_id === st && r.location_id !== null)).toBe(true);
      const fields = await rows<any>(`SELECT f.category_id, c.location_id FROM public.logbook_fields f
        JOIN public.logbook_categories c ON c.id = f.category_id WHERE c.location_id = $1`, [st]);
      expect(fields).toHaveLength(15);
      expect(fields.every((f) => f.location_id === st)).toBe(true);
    }
    expect((await one(`SELECT count(*)::int n FROM public.logbook_fields f JOIN public.logbook_categories c ON c.id=f.category_id WHERE c.location_id IS NULL`)).n).toBe(0);
    const ids1 = (await rows<any>('SELECT id FROM public.logbook_categories WHERE location_id=$1', [id])).map((r) => r.id);
    const ids2 = (await rows<any>('SELECT id FROM public.logbook_categories WHERE location_id=$1', [id2])).map((r) => r.id);
    expect(ids1.filter((x) => ids2.includes(x))).toEqual([]);
  });

  it('existing stores are not backfilled', async () => {
    const old = await one<{ id: string }>("SELECT id FROM public.locations WHERE name='Old Store'");
    const { cats } = await storeList(old.id);
    expect(cats.map((c) => c.name)).toEqual(['Read & Sign']);
  });

  it('security: SECURITY DEFINER, search_path pinned, no EXECUTE for PUBLIC / anon / authenticated; template tables RLS on, read-only for signed-in users, nothing for anon', async () => {
    const fn = await one<any>(`SELECT prosecdef, proconfig FROM pg_proc WHERE proname='seed_logbook_template_for_new_location'`);
    expect(fn.prosecdef).toBe(true);
    expect(fn.proconfig).toContain('search_path=public, pg_temp');
    for (const role of ['anon', 'authenticated']) {
      expect((await one('SELECT has_function_privilege($1, \'public.seed_logbook_template_for_new_location()\', \'EXECUTE\') ok', [role])).ok).toBe(false);
    }
    expect((await one(`SELECT count(*)::int n FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
      WHERE p.proname='seed_logbook_template_for_new_location' AND a.grantee = 0`)).n).toBe(0);
    for (const t of ['logbook_template_categories', 'logbook_template_fields']) {
      expect((await one('SELECT relrowsecurity r FROM pg_class WHERE oid = $1::regclass', ['public.' + t])).r).toBe(true);
      for (const priv of ['INSERT', 'UPDATE', 'DELETE']) {
        expect((await one('SELECT has_table_privilege(\'authenticated\', $1, $2) ok', ['public.' + t, priv])).ok).toBe(false);
        expect((await one('SELECT has_table_privilege(\'anon\', $1, $2) ok', ['public.' + t, priv])).ok).toBe(false);
      }
      expect((await one('SELECT has_table_privilege(\'anon\', $1, \'SELECT\') ok', ['public.' + t])).ok).toBe(false);
    }
    await db.exec('SET ROLE authenticated');
    expect((await one('SELECT count(*)::int n FROM public.logbook_template_categories')).n).toBe(12);
    await expect(db.exec("INSERT INTO public.logbook_template_categories(name) VALUES ('Evil')")).rejects.toThrow(/permission denied|row-level security/);
    // A signed-in user creating a store still gets the template (trigger runs as definer).
    const id = (await one<{ id: string }>("INSERT INTO public.locations(name) VALUES ('By user') RETURNING id")).id;
    await db.exec('RESET ROLE');
    expect((await storeList(id)).cats).toHaveLength(12);
    await db.exec('SET ROLE anon');
    await expect(db.query('SELECT * FROM public.logbook_template_categories')).rejects.toThrow(/permission denied/);
    await db.exec('RESET ROLE');
  });

  it('migration re-runs cleanly (idempotent seed), and the undo removes the template and restores the old Read & Sign behavior', async () => {
    await db.exec(sql0153);
    expect((await one('SELECT count(*)::int n FROM public.logbook_template_categories')).n).toBe(12);
    expect((await one('SELECT count(*)::int n FROM public.logbook_template_fields')).n).toBe(15);
    const before = await one<{ id: string }>("SELECT id FROM public.locations WHERE name='New Store A'");
    expect((await storeList(before.id)).cats).toHaveLength(12);

    await db.exec(undo0153);
    expect((await one("SELECT count(*)::int n FROM pg_trigger WHERE tgname='trg_locations_seed_logbook_template'")).n).toBe(0);
    expect((await one("SELECT count(*)::int n FROM pg_proc WHERE proname='seed_logbook_template_for_new_location'")).n).toBe(0);
    expect((await one("SELECT count(*)::int n FROM information_schema.tables WHERE table_name LIKE 'logbook_template_%'")).n).toBe(0);
    // Seeded stores keep their categories.
    expect((await storeList(before.id)).cats).toHaveLength(12);
    const id = await newStore('After undo');
    expect((await storeList(id)).cats.map((c) => c.name)).toEqual(['Read & Sign']);
    await db.exec(sql0153);
  });
});
