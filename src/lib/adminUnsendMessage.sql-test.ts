// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, afterAll, it, expect } from 'vitest';

const admin='00000000-0000-0000-0000-000000000001';
const sender='00000000-0000-0000-0000-000000000002';
const other='00000000-0000-0000-0000-000000000003';
const chat='10000000-0000-0000-0000-000000000001';
const loc='20000000-0000-0000-0000-000000000001';
const msg='30000000-0000-0000-0000-000000000001';
let db:PGlite;
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT current_setting('test.uid')::uuid $$;
    CREATE TABLE user_roles(user_id uuid,role text);
    CREATE TABLE locations(id uuid,organization_id uuid);
    CREATE TABLE chats(id uuid,location_id uuid,is_announcement boolean);
    CREATE TABLE chat_members(user_id uuid,chat_id uuid);
    CREATE TABLE access(user_id uuid,location_id uuid);
    CREATE TABLE messages(id uuid,chat_id uuid,sender_id uuid,is_deleted_for_everyone boolean,deleted_at timestamptz,deleted_by uuid,content text,attachment_url text,attachment_type text);
    CREATE FUNCTION has_role_or_higher(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM user_roles WHERE user_id=$1 AND role IN('admin','org_admin','super_admin')) $$;
    CREATE FUNCTION is_chat_member(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM chat_members WHERE user_id=$1 AND chat_id=$2) $$;
    CREATE FUNCTION has_location_access(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS(SELECT 1 FROM access WHERE user_id=$1 AND location_id=$2) $$;
    CREATE FUNCTION is_org_admin(uuid,uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;`);
  await db.exec(readFileSync('drizzle/migrations/0117_admin_unsend_message.sql','utf8'));
},20000);
beforeEach(async()=>{
  await db.exec(`RESET ROLE; DELETE FROM user_roles; DELETE FROM chats; DELETE FROM chat_members; DELETE FROM access; DELETE FROM messages;
    INSERT INTO user_roles VALUES('${admin}','admin'),('${sender}','team_member'),('${other}','admin');
    INSERT INTO chats VALUES('${chat}','${loc}',false);
    INSERT INTO chat_members VALUES('${admin}','${chat}'),('${other}','${chat}');
    INSERT INTO access VALUES('${admin}','${loc}');
    INSERT INTO messages VALUES('${msg}','${chat}','${sender}',false,NULL,NULL,'Original','https://image','image/png');
    SET test.uid='${admin}'; SET ROLE authenticated;`);
});
afterAll(async()=>{await db.close();});
const call=()=>db.query(`SELECT admin_unsend_message('${msg}')`);
it('same-store admin clears exactly the unsend fields',async()=>{
  await call(); await db.exec('RESET ROLE');
  expect((await db.query(`SELECT is_deleted_for_everyone,deleted_by,deleted_at IS NOT NULL AS stamped,content,attachment_url,attachment_type FROM messages`)).rows[0]).toEqual({is_deleted_for_everyone:true,deleted_by:admin,stamped:true,content:null,attachment_url:null,attachment_type:null});
});
it('crew is refused',async()=>{await db.exec(`SET test.uid='${sender}'`);await expect(call()).rejects.toMatchObject({code:'42501'});});
it('another-store admin is refused even as a chat member',async()=>{await db.exec(`SET test.uid='${other}'`);await expect(call()).rejects.toMatchObject({code:'42501'});});
it.each(['admin','org_admin','super_admin'])('sender with %s anywhere is protected',async role=>{
  await db.exec(`RESET ROLE; INSERT INTO user_roles VALUES('${sender}','${role}'); SET ROLE authenticated`);
  await expect(call()).rejects.toMatchObject({code:'42501'});
});
it('nonmembers are refused',async()=>{await db.exec(`RESET ROLE; DELETE FROM chat_members WHERE user_id='${admin}'; SET ROLE authenticated`);await expect(call()).rejects.toMatchObject({code:'42501'});});
it('announcements are refused',async()=>{await db.exec(`RESET ROLE; UPDATE chats SET is_announcement=true; SET ROLE authenticated`);await expect(call()).rejects.toMatchObject({code:'42501'});});
it('own-message moderation is refused',async()=>{await db.exec(`RESET ROLE; UPDATE messages SET sender_id='${admin}'; SET ROLE authenticated`);await expect(call()).rejects.toMatchObject({code:'42501'});});
it('already deleted and missing messages use the generic refusal',async()=>{await call();await expect(call()).rejects.toMatchObject({code:'42501',message:'Not allowed'});await expect(db.query(`SELECT admin_unsend_message('30000000-0000-0000-0000-000000000099')`)).rejects.toMatchObject({code:'42501',message:'Not allowed'});});