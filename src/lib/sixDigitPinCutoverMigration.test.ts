// @vitest-environment node
// 0169 six-digit PIN cutover: runs the previous live functions (undo file), then 0169, then the undo.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const up = readFileSync('supabase/migrations/0169_six_digit_pin_cutover.sql', 'utf8');
const down = readFileSync('SHARED_WORKSPACE/undo/0169_six_digit_pin_cutover.down.sql', 'utf8');

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORE = id(1), OTHER = id(2), DEV = id(3);
const TABLET = id(10), ANA = id(11), BO = id(12), HASHONLY = id(13), OFF = id(14), ELSEWHERE = id(15), DUP1 = id(16), DUP2 = id(17);

// Live wrappers (unchanged by 0169); both call _punch_pin_lookup.
const wrappers = "CREATE OR REPLACE FUNCTION public.punch_clock_device_lookup_pin(_pin text)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public', 'pg_temp'\nAS $function$\nDECLARE\n  r jsonb := public._punch_pin_lookup(_pin, true);\n  v_user uuid;\n  v_dev uuid;\n  v_loc uuid;\n  v_tok text;\nBEGIN\n  IF coalesce(r->>'status', '') <> 'ok' THEN\n    RETURN r;\n  END IF;\n  v_user := (r->>'id')::uuid;\n  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_user AND p.pin_pending IS NULL) THEN\n    RETURN r || jsonb_build_object('needs_six_digit', false);\n  END IF;\n\n  SELECT d.id, d.location_id INTO v_dev, v_loc\n  FROM public.punch_clock_devices d\n  WHERE d.auth_user_id = auth.uid() AND d.revoked_at IS NULL\n  ORDER BY d.paired_at DESC NULLS LAST\n  LIMIT 1;\n\n  DELETE FROM public.punch_pin_upgrade_tokens WHERE expires_at < now() - interval '1 day';\n  -- Only the newest token works; older unused ones expire (rows stay for the hourly cap).\n  UPDATE public.punch_pin_upgrade_tokens\n     SET expires_at = least(expires_at, clock_timestamp())\n   WHERE user_id = v_user AND used_at IS NULL;\n\n  -- Prompt still shows (punch stays blocked); the save just can't start until the hour passes.\n  IF (SELECT count(*) FROM public.punch_pin_upgrade_tokens t\n       WHERE t.user_id = v_user AND t.created_at > now() - interval '1 hour') >= 3 THEN\n    RETURN r || jsonb_build_object('needs_six_digit', true, 'upgrade_token', NULL);\n  END IF;\n\n  v_tok := encode(extensions.gen_random_bytes(24), 'hex');\n  INSERT INTO public.punch_pin_upgrade_tokens (token_hash, user_id, device_id, location_id, expires_at)\n  VALUES (encode(extensions.digest(v_tok, 'sha256'), 'hex'), v_user, v_dev, v_loc, clock_timestamp() + interval '10 minutes');\n\n  RETURN r || jsonb_build_object('needs_six_digit', true, 'upgrade_token', v_tok);\nEND;\n$function$;\n\nCREATE OR REPLACE FUNCTION public.punch_clock_lookup_pin(_pin text, _location_id uuid)\n RETURNS TABLE(id uuid, full_name text, profile_photo_url text)\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public', 'pg_temp'\nAS $function$\nDECLARE\n  r jsonb := public._punch_pin_lookup(_pin, false);\nBEGIN\n  IF r->>'status' = 'ok' THEN\n    id := (r->>'id')::uuid;\n    full_name := r->>'full_name';\n    profile_photo_url := r->>'profile_photo_url';\n    RETURN NEXT;\n  END IF;\n  RETURN;\nEND;\n$function$;\n\n";

async function setup() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; CREATE SCHEMA extensions; CREATE EXTENSION pgcrypto SCHEMA extensions;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
    CREATE TABLE profiles (id uuid PRIMARY KEY, full_name text, profile_photo_url text, employee_pin text, is_active boolean DEFAULT true,
      deleted_at timestamptz, pin_pending text, pin_pending_plaintext text);
    CREATE TABLE user_locations (user_id uuid, location_id uuid);
    CREATE TABLE punch_clock_devices (id uuid PRIMARY KEY, auth_user_id uuid, location_id uuid, revoked_at timestamptz, paired_at timestamptz DEFAULT now());
    CREATE TABLE punch_pin_lockouts (scope text, scope_id uuid, window_start timestamptz, miss_count int DEFAULT 0, locked_until timestamptz, updated_at timestamptz, PRIMARY KEY (scope, scope_id));
    CREATE TABLE punch_clock_attempts (id serial PRIMARY KEY, location_id uuid, pin_entered text, success boolean, matched_user_id uuid,
      guessed_user_ids uuid[], guessed_user_names text[], attempt_time timestamptz);
    CREATE TABLE location_settings (location_id uuid PRIMARY KEY, timezone text, tablet_mode_enabled boolean DEFAULT false, tablet_mode_min_pin_length int DEFAULT 4);
    CREATE TABLE schedules (id uuid PRIMARY KEY, location_id uuid);
    CREATE TABLE scheduled_shifts (id uuid PRIMARY KEY, schedule_id uuid, user_id uuid, shift_date date, start_time time);
    CREATE TABLE tablet_session_attempts (id serial PRIMARY KEY, device_id uuid, location_id uuid, attempted_at timestamptz, outcome text, matched_user_id uuid);
    CREATE TABLE tablet_session_lockouts (device_id uuid, location_id uuid, window_start timestamptz, miss_count int DEFAULT 0, locked_until timestamptz, updated_at timestamptz, PRIMARY KEY (device_id, location_id));
    CREATE TABLE time_punches (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, location_id uuid, punch_type text, punch_time timestamptz);
    CREATE TABLE punch_pin_upgrade_tokens (token_hash text, user_id uuid, device_id uuid, location_id uuid, expires_at timestamptz, used_at timestamptz, created_at timestamptz DEFAULT now());
  `);
  const pin6 = async (pin: string) => (await db.query<{ h: string }>(`SELECT extensions.crypt($1, extensions.gen_salt('bf', 6)) h`, [pin])).rows[0].h;
  const people: [string, string, string, string | null, boolean, string][] = [
    // id, name, 4-digit, 6-digit (null = none), active, store
    [ANA, 'Ana', '4821', '739204', true, STORE],
    [BO, 'Bo', '5150', '860417', true, STORE],
    [HASHONLY, 'Hash Only', '6060', '295738', true, STORE],
    [OFF, 'Off', '7070', '481926', false, STORE],
    [ELSEWHERE, 'Elsewhere', '8080', '617305', true, OTHER],
  ];
  for (const [pid, name, p4, p6, active, store] of people) {
    await db.query(`INSERT INTO profiles (id, full_name, employee_pin, is_active, pin_pending, pin_pending_plaintext) VALUES ($1,$2,$3,$4,$5,$6)`,
      [pid, name, p4, active, p6 ? await pin6(p6) : null, pid === HASHONLY ? null : p6]);
    await db.query(`INSERT INTO user_locations VALUES ($1,$2)`, [pid, store]);
  }
  await db.query(`INSERT INTO punch_clock_devices (id, auth_user_id, location_id) VALUES ($1,$2,$3)`, [DEV, TABLET, STORE]);
  await db.query(`INSERT INTO location_settings (location_id, tablet_mode_enabled) VALUES ($1, true)`, [STORE]);
  await db.query(`INSERT INTO time_punches (user_id, location_id, punch_type, punch_time) VALUES ($1,$2,'clock_in', now() - interval '1 hour')`, [ANA, STORE]);
  await db.exec(wrappers);
  await db.exec(down); // previous live definitions
  return db;
}

const lookup = async (db: PGlite, pin: string) => {
  await db.exec(`SELECT set_config('test.uid', '${TABLET}', false); DELETE FROM punch_pin_lockouts;`);
  return (await db.query<{ r: any }>(`SELECT public.punch_clock_device_lookup_pin($1) r`, [pin])).rows[0].r;
};
const tablet = async (db: PGlite, code: string) => {
  await db.exec(`DELETE FROM tablet_session_lockouts;`);
  return (await db.query<{ r: any }>(`SELECT public.tablet_session_check_code($1, $2) r`, [DEV, code])).rows[0].r;
};
const snapshot = async (db: PGlite) => (await db.query(`SELECT id, employee_pin, pin_pending, pin_pending_plaintext FROM profiles ORDER BY id`)).rows;
const defs = async (db: PGlite) => (await db.query<{ d: string }>(`SELECT pg_get_functiondef(p.oid) d FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('_punch_pin_lookup','tablet_session_check_code') ORDER BY p.proname`)).rows.map(r => r.d);

describe('0169 six-digit PIN cutover', () => {
  it('before: 4-digit PINs match on employee_pin', async () => {
    const db = await setup();
    expect((await lookup(db, '4821')).id).toBe(ANA);
    expect((await lookup(db, '739204')).status).toBe('miss');
  }, 60000);

  it('after: only the 6-digit PIN works, at the punch clock and for Tablet mode Open app', async () => {
    const db = await setup();
    const before = await snapshot(db);
    await db.exec(up);
    const ana = await lookup(db, '739204');
    expect(ana).toMatchObject({ status: 'ok', id: ANA, needs_six_digit: false });
    expect((await lookup(db, '295738')).id).toBe(HASHONLY); // hash-only 6-digit PIN still matches
    for (const bad of ['4821', '5150', '73920', '7392041', '000000', '481926', '617305', 'abcdef']) {
      expect((await lookup(db, bad)).status, bad).toBe('miss');
    }
    expect((await tablet(db, '739204'))).toMatchObject({ status: 'ok', user_id: ANA });
    expect((await tablet(db, '4821')).status).toBe('miss');
    // Old 4-digit column and the 6-digit PIN data are untouched.
    expect(await snapshot(db)).toEqual(before);
  }, 60000);

  it('after: a 6-digit PIN shared by two active people at one store matches nobody', async () => {
    const db = await setup();
    const h = (await db.query<{ h: string }>(`SELECT extensions.crypt('135790', extensions.gen_salt('bf', 6)) h`)).rows[0].h;
    for (const d of [DUP1, DUP2]) {
      await db.query(`INSERT INTO profiles (id, full_name, employee_pin, pin_pending) VALUES ($1,'Dup','1111',$2)`, [d, h]);
      await db.query(`INSERT INTO user_locations VALUES ($1,$2)`, [d, STORE]);
    }
    await db.exec(up);
    expect((await lookup(db, '135790')).status).toBe('miss');
  }, 60000);

  it('undo restores the previous functions exactly and 4-digit PINs work again', async () => {
    const db = await setup();
    const original = await defs(db);
    const before = await snapshot(db);
    await db.exec(up);
    expect(await defs(db)).not.toEqual(original);
    await db.exec(down);
    expect(await defs(db)).toEqual(original);
    expect((await lookup(db, '4821')).id).toBe(ANA);
    expect((await tablet(db, '4821')).status).toBe('ok');
    expect(await snapshot(db)).toEqual(before);
  }, 60000);

  it('migration never writes PIN data or calls the plaintext wipe', () => {
    const body = up.replace(/--.*$/gm, '');
    expect(body).not.toMatch(/\b(UPDATE|DELETE\s+FROM|INSERT\s+INTO|ALTER\s+TABLE|DROP)\s+(public\.)?profiles\b/i);
    expect(body).not.toMatch(/clear_all_pending_pin_plaintext/i);
    expect(body).not.toMatch(/employee_pin\s*=/i);
  });
});
