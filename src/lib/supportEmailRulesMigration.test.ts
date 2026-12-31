// @vitest-environment node
// Support email rules: which ticket changes ask support-email-service for an email,
// the maintenance-ticket relabel, the nightly schedule, and undo.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const db = new PGlite();
const migration = readFileSync('supabase/migrations/20261229063000_support_email_rules.sql', 'utf8');
const undo = readFileSync('SHARED_WORKSPACE/undo/support_email_rules.down.sql', 'utf8');

beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TYPE public.support_ticket_status AS ENUM ('open','in_progress','resolved');
    CREATE TABLE public.support_tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, category text, description text,
      occurrence_time timestamptz, status public.support_ticket_status NOT NULL DEFAULT 'open', is_system boolean NOT NULL DEFAULT false);
    CREATE TABLE public.user_roles(user_id uuid, role text);
    CREATE TABLE public.locations(id uuid PRIMARY KEY, name text);
    CREATE FUNCTION public.cron_edge_headers() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"Authorization":"Bearer x"}'::jsonb $$;
    CREATE SCHEMA net; CREATE TABLE net.calls(id serial, url text, body jsonb);
    CREATE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls(url, body) VALUES (url, body) RETURNING id $$;
    CREATE SCHEMA cron; CREATE TABLE cron.job(jobname text PRIMARY KEY, schedule text, command text);
    CREATE FUNCTION cron.schedule(n text, s text, c text) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO cron.job VALUES (n, s, c) ON CONFLICT (jobname) DO UPDATE SET schedule = EXCLUDED.schedule, command = EXCLUDED.command RETURNING 1 $$;
    CREATE FUNCTION cron.unschedule(n text) RETURNS boolean LANGUAGE sql AS $$ DELETE FROM cron.job WHERE jobname = n RETURNING true $$;
    INSERT INTO public.support_tickets(description, is_system) VALUES
      ('Hemet — System Alert: nightly maintenance task "x" failed', false),
      ('My schedule will not load', false);`);
  await db.exec(migration);
}, 30000);
afterAll(() => db.close());
beforeEach(async () => { await db.exec('TRUNCATE net.calls'); });

const calls = async () => (await db.query<{ body: any }>('SELECT body FROM net.calls ORDER BY id')).rows.map(r => r.body);

it('relabels old maintenance failure tickets as system tickets, and only those', async () => {
  const rows = (await db.query<{ description: string; is_system: boolean }>('SELECT description, is_system FROM public.support_tickets ORDER BY description')).rows;
  expect(rows).toEqual([
    { description: 'Hemet — System Alert: nightly maintenance task "x" failed', is_system: true },
    { description: 'My schedule will not load', is_system: false },
  ]);
});

it('a ticket from a person asks for one new-ticket email; a system ticket asks for none', async () => {
  const id = (await db.query<{ id: string }>(`INSERT INTO public.support_tickets(description) VALUES ('Login broken') RETURNING id`)).rows[0].id;
  await db.exec(`INSERT INTO public.support_tickets(description, is_system) VALUES ('Hayward — System Alert: y', true)`);
  const c = await calls();
  expect(c).toHaveLength(1);
  expect(c[0]).toEqual({ action: 'support_ticket', payload: { ticket_id: id, event_type: 'new_ticket' } });
});

it('each status change on a person ticket asks for its own email; other edits and system tickets do not', async () => {
  const id = (await db.query<{ id: string }>(`INSERT INTO public.support_tickets(description) VALUES ('Printer') RETURNING id`)).rows[0].id;
  await db.exec('TRUNCATE net.calls');
  await db.exec(`UPDATE public.support_tickets SET status = 'in_progress' WHERE id = '${id}'`);
  await db.exec(`UPDATE public.support_tickets SET description = 'Printer jam' WHERE id = '${id}'`);
  await db.exec(`UPDATE public.support_tickets SET status = 'in_progress' WHERE id = '${id}'`);
  await db.exec(`UPDATE public.support_tickets SET status = 'resolved' WHERE id = '${id}'`);
  await db.exec(`UPDATE public.support_tickets SET status = 'resolved' WHERE is_system`);
  const c = await calls();
  expect(c.map(x => [x.payload.event_type, x.payload.old_status, x.payload.new_status])).toEqual([
    ['status_changed', 'open', 'in_progress'],
    ['status_changed', 'in_progress', 'resolved'],
  ]);
  expect(c[0].payload.change_key).not.toEqual(c[1].payload.change_key);
});

it('a failed email call never blocks saving a ticket', async () => {
  await db.exec(`CREATE OR REPLACE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'network down'; END $$`);
  await db.exec(`INSERT INTO public.support_tickets(description) VALUES ('Still saves')`);
  expect((await db.query(`SELECT 1 FROM public.support_tickets WHERE description = 'Still saves'`)).rows).toHaveLength(1);
  await db.exec(`CREATE OR REPLACE FUNCTION net.http_post(url text, headers jsonb, body jsonb) RETURNS bigint LANGUAGE sql AS $$ INSERT INTO net.calls(url, body) VALUES (url, body) RETURNING id $$`);
});

it('schedules the overnight summary once, re-runnable, and undo removes everything', async () => {
  await db.exec(migration);
  const jobs = (await db.query<{ jobname: string; schedule: string; command: string }>('SELECT * FROM cron.job')).rows;
  expect(jobs).toHaveLength(1);
  expect(jobs[0].schedule).toBe('0 8 * * *');
  expect(jobs[0].command).toContain('send_support_summary');
  await db.exec(undo);
  expect((await db.query('SELECT 1 FROM cron.job')).rows).toHaveLength(0);
  await db.exec('TRUNCATE net.calls');
  await db.exec(`INSERT INTO public.support_tickets(description) VALUES ('After undo')`);
  expect(await calls()).toHaveLength(0);
});
