// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Actual migration, isolated PostgreSQL only: no live users, credentials or tables.
const db = new PGlite();
const migration = readFileSync(process.env.NAME_FIX_SQL ?? 'drizzle/migrations/0128_normalize_person_names.sql', 'utf8');
const apostropheMigration = readFileSync(process.env.NAME_FIX_APOSTROPHE_SQL ?? 'drizzle/migrations/0129_normalize_person_name_apostrophes.sql', 'utf8');
let beforeApostropheFix: unknown[];
let afterApostropheFix: unknown[];
beforeAll(async () => {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE profiles(id int PRIMARY KEY,full_name text,nickname text,other_value text,updated_at timestamptz DEFAULT '2026-01-01 UTC');
    CREATE TABLE job_applications(id int PRIMARY KEY,full_name text,other_value text,updated_at timestamptz DEFAULT '2026-01-01 UTC');
    CREATE FUNCTION fixture_stamp() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at:=now(); RETURN NEW; END $$;
    CREATE TRIGGER update_profiles_updated_at BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION fixture_stamp();
    CREATE TRIGGER update_job_applications_updated_at BEFORE UPDATE ON job_applications FOR EACH ROW EXECUTE FUNCTION fixture_stamp();
    INSERT INTO profiles(id,full_name,nickname,other_value) VALUES (1,'SAMANTHA BIEBEL',NULL,'untouched'),(2,'McDonald','griffin','untouched'),(3,'DeShawn',NULL,'untouched');
    INSERT INTO job_applications(id,full_name,other_value) VALUES (1,'DEMARKUS RIDGLE','untouched'),(2,'jayden de la vega','untouched'),(3,'MacArthur','untouched');
    GRANT SELECT,INSERT,UPDATE ON profiles TO authenticated;
    GRANT SELECT,INSERT,UPDATE ON job_applications TO anon,authenticated;
    ALTER TABLE job_applications ENABLE ROW LEVEL SECURITY;
    CREATE POLICY fixture_apply ON job_applications FOR INSERT TO anon,authenticated WITH CHECK(true);
    CREATE POLICY fixture_read ON job_applications FOR SELECT TO anon,authenticated USING(true);
    CREATE POLICY fixture_update ON job_applications FOR UPDATE TO anon,authenticated USING(true) WITH CHECK(true);
    BEGIN;`);
  await db.exec(migration);
  beforeApostropheFix = (await db.query('SELECT row_to_json(p) AS value FROM profiles p UNION ALL SELECT row_to_json(a) FROM job_applications a')).rows;
  // Poison the isolated database's built-in: the corrected function must never call it.
  // This catches dependence on initcap even where its apostrophe behavior differs live.
  await db.exec(`CREATE OR REPLACE FUNCTION pg_catalog.initcap(text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $$ BEGIN RAISE EXCEPTION 'initcap must not be called'; END $$;`);
  await db.exec(apostropheMigration);
  afterApostropheFix = (await db.query('SELECT row_to_json(p) AS value FROM profiles p UNION ALL SELECT row_to_json(a) FROM job_applications a')).rows;
  await db.exec('COMMIT');
}, 30000);
afterAll(async () => { await db.close(); });

describe('server person-name normalization', () => {
  it.each([
    ['SAMANTHA BIEBEL','Samantha Biebel'],['gennesy ramirez','Gennesy Ramirez'],
    ['McDonald','McDonald'],['DeShawn','DeShawn'],['MacArthur','MacArthur'],
    ['SMITH-JONES','Smith-Jones'],['smith-jones','Smith-Jones'],
    ["O'BRIEN","O'Brien"],["o'brien","O'Brien"],['OBRIEN','Obrien'],
    ["D'ANGELO","D'Angelo"],["d'angelo","D'Angelo"],['O’BRIEN','O’Brien'],['d’angelo','D’Angelo'],
    ['SADIE VANCULIN','Sadie Vanculin'],['JOSE','Jose'],["  D'Angelo  ","  D'Angelo  "],
    ['MCDONALD','McDonald'],['mcdonald','McDonald'],['MC','Mc'],['MCA','Mca'],
    ['MCDONALD-SMITH','McDonald-Smith'],['MACDONALD','Macdonald'],
    ['jayden de la vega','Jayden de la Vega'],['VAN DER BERG','Van der Berg'],
    ['VANCULIN','Vanculin'],['DE LA CRUZ','De la Cruz'],
    ['A DEL DELLA DER DEN VAN VON DA DI DU LA LE Z','A del della der den van von da di du la le Z'],
    ['  EMMA   MILLER  ','Emma Miller'],['\tgriffin\n pounds\t','Griffin Pounds'],
    ['  McDonald   DeShawn  ','  McDonald   DeShawn  '],
    ['',''],['   ','   '],['\t\n','\t\n'],[null,null],['123 --','123 --'],
  ])('%j → %j', async (input, expected) => {
    expect((await db.query('SELECT normalize_person_name($1) AS value',[input])).rows).toEqual([{value:expected}]);
  });
  it('function-only apostrophe migration leaves all existing fixture data unchanged', () => {
    expect(afterApostropheFix).toEqual(beforeApostropheFix);
  });
  it('backs up eligible rows and preserves every non-name value during cleanup', async () => {
    expect((await db.query('SELECT id,full_name,nickname FROM name_fix_backup_profiles_20261207 ORDER BY id')).rows).toEqual([
      {id:1,full_name:'SAMANTHA BIEBEL',nickname:null},{id:2,full_name:'McDonald',nickname:'griffin'}]);
    expect((await db.query('SELECT id,full_name FROM name_fix_backup_applications_20261207 ORDER BY id')).rows).toEqual([
      {id:1,full_name:'DEMARKUS RIDGLE'},{id:2,full_name:'jayden de la vega'}]);
    expect((await db.query('SELECT full_name,nickname FROM profiles ORDER BY id')).rows).toEqual([
      {full_name:'Samantha Biebel',nickname:null},{full_name:'McDonald',nickname:'Griffin'},{full_name:'DeShawn',nickname:null}]);
    expect((await db.query(`SELECT count(*)::int AS changed FROM (SELECT other_value,updated_at FROM profiles UNION ALL SELECT other_value,updated_at FROM job_applications)x WHERE other_value<>'untouched' OR updated_at<>'2026-01-01 UTC'`)).rows).toEqual([{changed:0}]);
  });
  it('anonymous insert works with anon denied trigger-helper EXECUTE', async () => {
    await db.exec('BEGIN; SET LOCAL ROLE anon');
    try {
      await db.exec("INSERT INTO job_applications(id,full_name,other_value) VALUES(10,'jasmine buck','preserved')");
      expect((await db.query('SELECT full_name,other_value FROM job_applications WHERE id=10')).rows).toEqual([{full_name:'Jasmine Buck',other_value:'preserved'}]);
      expect((await db.query("SELECT has_function_privilege('anon','normalize_application_person_name()','EXECUTE') AS allowed")).rows).toEqual([{allowed:false}]);
    } finally { await db.exec('ROLLBACK'); }
  });
  it('authenticated inserts and combined updates normalize only name text', async () => {
    await db.exec('BEGIN; SET LOCAL ROLE authenticated');
    try {
      await db.exec("INSERT INTO profiles(id,full_name,nickname,other_value) VALUES(10,'EMMA MILLER','sam','first'); UPDATE profiles SET full_name='griffin pounds',other_value='second' WHERE id=10; UPDATE profiles SET nickname='JAY' WHERE id=10");
      expect((await db.query('SELECT full_name,nickname,other_value FROM profiles WHERE id=10')).rows).toEqual([{full_name:'Griffin Pounds',nickname:'Jay',other_value:'second'}]);
    } finally { await db.exec('ROLLBACK'); }
  });
  it('unrelated-column-only updates never fire the name triggers', async () => {
    await db.exec(`BEGIN; ALTER TABLE profiles DISABLE TRIGGER trg_normalize_profile_person_names;
      INSERT INTO profiles(id,full_name) VALUES(11,'KEEP CAPS'); ALTER TABLE profiles ENABLE TRIGGER trg_normalize_profile_person_names;
      UPDATE profiles SET other_value='changed' WHERE id=11;
      ALTER TABLE job_applications DISABLE TRIGGER trg_normalize_application_person_name;
      INSERT INTO job_applications(id,full_name) VALUES(11,'KEEP CAPS'); ALTER TABLE job_applications ENABLE TRIGGER trg_normalize_application_person_name;
      UPDATE job_applications SET other_value='changed' WHERE id=11;`);
    try {
      expect((await db.query('SELECT full_name FROM profiles WHERE id=11 UNION ALL SELECT full_name FROM job_applications WHERE id=11')).rows).toEqual([{full_name:'KEEP CAPS'},{full_name:'KEEP CAPS'}]);
    } finally { await db.exec('ROLLBACK'); }
  });
  it('backups have RLS, no policies, and no API-user privileges', async () => {
    for (const table of ['name_fix_backup_profiles_20261207','name_fix_backup_applications_20261207']) {
      expect((await db.query('SELECT relrowsecurity AS rls FROM pg_class WHERE oid=$1::regclass',[table])).rows).toEqual([{rls:true}]);
      expect((await db.query('SELECT policyname FROM pg_policies WHERE tablename=$1',[table])).rows).toEqual([]);
      for (const role of ['anon','authenticated']) {
        expect((await db.query("SELECT has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') AS access",[role,table])).rows).toEqual([{access:false}]);
      }
    }
  });
  it('uses invoker security, immutable normalization and correct grants', async () => {
    expect((await db.query("SELECT proname,prosecdef,provolatile,proconfig FROM pg_proc WHERE proname LIKE 'normalize_%' ORDER BY proname")).rows).toEqual([
      {proname:'normalize_application_person_name',prosecdef:false,provolatile:'v',proconfig:['search_path=public, pg_temp']},
      {proname:'normalize_person_name',prosecdef:false,provolatile:'i',proconfig:['search_path=public, pg_temp']},
      {proname:'normalize_profile_person_names',prosecdef:false,provolatile:'v',proconfig:['search_path=public, pg_temp']}]);
    for (const role of ['anon','authenticated','service_role']) {
      expect((await db.query("SELECT has_function_privilege($1,'normalize_person_name(text)','EXECUTE') AS allowed",[role])).rows).toEqual([{allowed:true}]);
    }
  });
  it('documented undo restores originals with triggers reenabled and timestamps preserved', async () => {
    const undo = migration.split('-- FAST UNDO')[1].split('-- This restores ALL')[0];
    const sql = undo.slice(undo.indexOf('-- BEGIN;')).split('\n').map(line=>line.replace(/^-- ?/,'')).join('\n');
    await db.exec(sql.replace('COMMIT;',''));
    try {
      expect((await db.query('SELECT full_name FROM profiles WHERE id=1')).rows).toEqual([{full_name:'SAMANTHA BIEBEL'}]);
      expect((await db.query('SELECT full_name FROM job_applications WHERE id=2')).rows).toEqual([{full_name:'jayden de la vega'}]);
      expect((await db.query("SELECT count(*)::int AS disabled FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='D'")).rows).toEqual([{disabled:0}]);
      expect((await db.query("SELECT updated_at='2026-01-01 UTC'::timestamptz AS preserved FROM profiles WHERE id=1")).rows).toEqual([{preserved:true}]);
    } finally { await db.exec('ROLLBACK'); }
  });
});
