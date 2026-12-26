import { assert, assertEquals, assertMatch } from "https://deno.land/std@0.224.0/assert/mod.ts";
import bcrypt from "npm:bcryptjs@2.4.3";
import {
  assignNewUserSixDigitPin,
  candidateIsTaken,
  hashSixDigitPin,
  isValidSixDigitPin,
  pickFreeSixDigitPin,
  randomSixDigitPin,
  sixDigitPinMatchesHash,
} from "./newUserSixDigitPin.ts";

// Fake PINs only (never real users' PINs).
const NEW = "aaaaaaaa-0000-4000-8000-000000000001";
const OTHER = "aaaaaaaa-0000-4000-8000-000000000002";
const INACTIVE = "aaaaaaaa-0000-4000-8000-000000000003";
const ELSEWHERE = "aaaaaaaa-0000-4000-8000-000000000004";
const INVITER = "bbbbbbbb-0000-4000-8000-000000000001";
const STORE_A = "cccccccc-0000-4000-8000-00000000000a";
const STORE_B = "cccccccc-0000-4000-8000-00000000000b";

type Row = Record<string, any>;
interface Db { profiles: Row[]; user_locations: Row[]; punch_clock_devices: Row[]; writes: Row[] }

function mockAdmin(db: Db, failTable?: string) {
  return {
    from(table: keyof Db) {
      const filters: ((r: Row) => boolean)[] = [];
      let mode: "select" | "update" = "select";
      let patch: Row = {};
      let lim: number | null = null;
      const run = () => {
        if (failTable === table) return { data: null, error: { message: "boom" } };
        const rows = (db[table] as Row[]).filter((r) => filters.every((f) => f(r)));
        if (mode === "update") {
          for (const r of rows) Object.assign(r, patch);
          db.writes.push({ table, patch: { ...patch }, ids: rows.map((r) => r.id) });
          return { data: rows.map((r) => ({ id: r.id })), error: null };
        }
        return { data: lim === null ? rows : rows.slice(0, lim), error: null };
      };
      const q: any = {
        select: () => q,
        update: (p: Row) => { mode = "update"; patch = p; return q; },
        eq: (c: string, v: any) => { filters.push((r) => r[c] === v); return q; },
        neq: (c: string, v: any) => { filters.push((r) => r[c] !== v); return q; },
        is: (c: string, v: any) => { filters.push((r) => (r[c] ?? null) === v); return q; },
        not: (c: string, op: string, v: any) => { if (op === "is" && v === null) filters.push((r) => (r[c] ?? null) !== null); return q; },
        in: (c: string, vs: any[]) => { filters.push((r) => vs.includes(r[c])); return q; },
        order: () => q,
        range: () => q,
        limit: (n: number) => { lim = n; return q; },
        maybeSingle: async () => { const r = run(); return { data: r.error ? null : (r.data[0] ?? null), error: r.error }; },
        then: (res: any, rej: any) => Promise.resolve().then(run).then(res, rej),
      };
      return q;
    },
  };
}

function baseDb(): Db {
  return {
    profiles: [
      { id: NEW, pin_pending: null, pin_pending_plaintext: null, deleted_at: null, is_active: true },
      { id: OTHER, pin_pending: hashSixDigitPin("482913"), pin_pending_plaintext: "482913", deleted_at: null, is_active: true },
      { id: INACTIVE, pin_pending: hashSixDigitPin("735190"), pin_pending_plaintext: null, deleted_at: null, is_active: false },
      { id: ELSEWHERE, pin_pending: hashSixDigitPin("260481"), pin_pending_plaintext: "260481", deleted_at: null, is_active: true },
    ],
    user_locations: [
      { user_id: NEW, location_id: STORE_A },
      { user_id: OTHER, location_id: STORE_A },
      { user_id: INACTIVE, location_id: STORE_A },
      { user_id: ELSEWHERE, location_id: STORE_B },
    ],
    punch_clock_devices: [],
    writes: [],
  };
}

function sequence(values: string[]): () => string {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

Deno.test("generator always produces a 6-digit string", () => {
  for (let i = 0; i < 2000; i++) assertMatch(randomSixDigitPin(), /^\d{6}$/);
});

Deno.test("validator matches validate_6_digit_pin (6 digits, easy-guess list blocked)", () => {
  assert(isValidSixDigitPin("482913"));
  assert(isValidSixDigitPin("000001"));
  for (const weak of ["123456", "000000", "654321", "112233"]) assert(!isValidSixDigitPin(weak));
  for (const bad of ["12345", "1234567", "12a456", ""]) assert(!isValidSixDigitPin(bad));
});

Deno.test("bcrypt hash is $2a$ cost 10 and verifies", () => {
  const h = hashSixDigitPin("482913");
  assert(h.startsWith("$2a$10$"));
  assertEquals(h.length, 60);
  assert(sixDigitPinMatchesHash("482913", h));
  assert(!sixDigitPinMatchesHash("482914", h));
});

Deno.test("collision on first candidate: retries and picks a different PIN (plaintext and hash-only holders)", () => {
  const holders = [
    { id: OTHER, pin_pending: bcrypt.hashSync("482913", 4), pin_pending_plaintext: "482913" },
    { id: INACTIVE, pin_pending: bcrypt.hashSync("735190", 4), pin_pending_plaintext: null },
  ];
  const picked = pickFreeSixDigitPin(holders, { generate: sequence(["482913", "735190", "123456", "918273"]) });
  assertEquals(picked?.pin, "918273");
  assertEquals(picked?.attempts, 4);
  assert(!candidateIsTaken("918273", holders));
});

Deno.test("fails cleanly (null) when max retries are exhausted", () => {
  const holders = [{ id: OTHER, pin_pending: null, pin_pending_plaintext: "482913" }];
  assertEquals(pickFreeSixDigitPin(holders, { maxAttempts: 25, generate: () => "482913" }), null);
});

Deno.test("assigns: bcrypt hash in pin_pending, readable copy in pin_pending_plaintext, set_at and set_by written", async () => {
  const db = baseDb();
  const out = await assignNewUserSixDigitPin(mockAdmin(db), {
    userId: NEW, actorId: INVITER, generate: sequence(["482913", "735190", "555555", "640287"]),
  });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") {
    assertEquals(out.pin, "640287"); // skipped OTHER's readable PIN, INACTIVE's hash-only PIN, and a weak PIN
    assertEquals(out.scope, "database");
  }
  const me = db.profiles.find((p) => p.id === NEW)!;
  assert(typeof me.pin_pending === "string" && me.pin_pending.startsWith("$2a$10$"));
  assert(bcrypt.compareSync("640287", me.pin_pending));
  assertEquals(me.pin_pending_plaintext, "640287"); // matches admin_save_six_digit_pin storage
  assert(typeof me.pin_pending_set_at === "string");
  assertEquals(me.pin_pending_set_by, INVITER);
  assertEquals(db.writes.length, 1);
  assertEquals(db.writes[0].patch.pin_pending_plaintext, "640287");
  assert(bcrypt.compareSync(db.writes[0].patch.pin_pending_plaintext, db.writes[0].patch.pin_pending));
});

Deno.test("DB-wide: a collision with an ACTIVE user at ANOTHER store triggers retry", async () => {
  const db = baseDb(); // ELSEWHERE (active, readable copy "260481") is only at STORE_B; NEW is at STORE_A
  const out = await assignNewUserSixDigitPin(mockAdmin(db), {
    userId: NEW, actorId: INVITER, generate: sequence(["260481", "371950"]),
  });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") { assertEquals(out.pin, "371950"); assertEquals(out.attempts, 2); }
});

Deno.test("DB-wide: a collision with an INACTIVE user at the same store triggers retry (hash-only)", async () => {
  const db = baseDb(); // INACTIVE (is_active false, hash-only "735190") is at STORE_A with NEW
  const out = await assignNewUserSixDigitPin(mockAdmin(db), {
    userId: NEW, actorId: INVITER, generate: sequence(["735190", "371950"]),
  });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") assertEquals(out.pin, "371950");
});

Deno.test("DB-wide: a collision with an INACTIVE user at a DIFFERENT store triggers retry", async () => {
  const db = baseDb();
  db.profiles.push({ id: "aaaaaaaa-0000-4000-8000-000000000005", pin_pending: hashSixDigitPin("593028"), pin_pending_plaintext: "593028", deleted_at: null, is_active: false });
  db.user_locations.push({ user_id: "aaaaaaaa-0000-4000-8000-000000000005", location_id: STORE_B });
  const out = await assignNewUserSixDigitPin(mockAdmin(db), {
    userId: NEW, actorId: INVITER, generate: sequence(["593028", "371950"]),
  });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") assertEquals(out.pin, "371950");
});

Deno.test("DB-wide: a collision with a hash-only row (pin_pending_plaintext IS NULL) at another store triggers retry", async () => {
  const db = baseDb();
  db.profiles.push({ id: "aaaaaaaa-0000-4000-8000-000000000006", pin_pending: hashSixDigitPin("814620"), pin_pending_plaintext: null, deleted_at: null, is_active: true });
  db.user_locations.push({ user_id: "aaaaaaaa-0000-4000-8000-000000000006", location_id: STORE_B });
  const out = await assignNewUserSixDigitPin(mockAdmin(db), {
    userId: NEW, actorId: INVITER, generate: sequence(["814620", "371950"]),
  });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") assertEquals(out.pin, "371950");
});

Deno.test("DB-wide: a holder with no store assignment still counts", async () => {
  const db = baseDb();
  db.profiles.push({ id: "aaaaaaaa-0000-4000-8000-000000000007", pin_pending: hashSixDigitPin("460273"), pin_pending_plaintext: "460273", deleted_at: null, is_active: true });
  const out = await assignNewUserSixDigitPin(mockAdmin(db), {
    userId: NEW, actorId: INVITER, generate: sequence(["460273", "371950"]),
  });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") assertEquals(out.pin, "371950");
});

Deno.test("DB-wide: a DELETED person's PIN is not counted (same as pin6_is_taken)", async () => {
  const db = baseDb();
  db.profiles.push({ id: "aaaaaaaa-0000-4000-8000-000000000008", pin_pending: hashSixDigitPin("460273"), pin_pending_plaintext: "460273", deleted_at: "2026-12-01T00:00:00Z", is_active: false });
  const out = await assignNewUserSixDigitPin(mockAdmin(db), { userId: NEW, actorId: INVITER, generate: () => "460273" });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") assertEquals(out.pin, "460273");
});

Deno.test("no store yet: still checks database-wide", async () => {
  const db = baseDb();
  db.user_locations = db.user_locations.filter((r) => r.user_id !== NEW);
  const out = await assignNewUserSixDigitPin(mockAdmin(db), {
    userId: NEW, actorId: INVITER, generate: sequence(["260481", "371950"]),
  });
  assertEquals(out.status, "assigned");
  if (out.status === "assigned") { assertEquals(out.pin, "371950"); assertEquals(out.scope, "database"); }
});

Deno.test("exhausted retries: nothing written", async () => {
  const db = baseDb();
  const out = await assignNewUserSixDigitPin(mockAdmin(db), { userId: NEW, actorId: INVITER, maxAttempts: 5, generate: () => "482913" });
  assertEquals(out, { status: "failed", reason: "exhausted" });
  assertEquals(db.writes.length, 0);
  assertEquals(db.profiles.find((p) => p.id === NEW)!.pin_pending, null);
});

Deno.test("skips when the user already has pin_pending", async () => {
  const db = baseDb();
  const existing = hashSixDigitPin("918273");
  db.profiles[0].pin_pending = existing;
  const out = await assignNewUserSixDigitPin(mockAdmin(db), { userId: NEW, actorId: INVITER });
  assertEquals(out, { status: "skipped", reason: "already_set" });
  assertEquals(db.profiles[0].pin_pending, existing);
  assertEquals(db.writes.length, 0);
});

Deno.test("skips punch-device accounts (metadata flag, device row, or no profile)", async () => {
  const db1 = baseDb();
  assertEquals(
    await assignNewUserSixDigitPin(mockAdmin(db1), { userId: NEW, actorId: INVITER, userMetadata: { is_punch_device: true } }),
    { status: "skipped", reason: "punch_device" },
  );
  assertEquals(db1.writes.length, 0);

  const db2 = baseDb();
  db2.punch_clock_devices.push({ id: "d1", auth_user_id: NEW });
  assertEquals(await assignNewUserSixDigitPin(mockAdmin(db2), { userId: NEW, actorId: INVITER }), { status: "skipped", reason: "punch_device" });
  assertEquals(db2.writes.length, 0);

  const db3 = baseDb();
  db3.profiles = db3.profiles.filter((p) => p.id !== NEW);
  assertEquals(await assignNewUserSixDigitPin(mockAdmin(db3), { userId: NEW, actorId: INVITER }), { status: "skipped", reason: "no_profile" });
  assertEquals(db3.writes.length, 0);
});

Deno.test("read error: fails without writing and without throwing", async () => {
  const db = baseDb();
  const admin = mockAdmin(db);
  const origFrom = admin.from;
  let profileReads = 0;
  admin.from = (t: any) => (t === "profiles" && ++profileReads > 1 ? mockAdmin(db, "profiles").from(t) : origFrom(t));
  const out = await assignNewUserSixDigitPin(admin, { userId: NEW, actorId: INVITER });
  assertEquals(out, { status: "failed", reason: "read_error" });
  assertEquals(db.writes.length, 0);
});
