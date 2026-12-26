// New-user automatic 6-digit punch PIN (Jordan, Dec 25 2026: every new user gets a 6-digit PIN at creation).
// Spec: /workspace/new-user-pin-rule/SPEC.md section 4 (admin-assigns-at-creation), section 6 and 13 (uniqueness),
// Jordan approved (Dec 25 2026) storing the readable copy too, matching admin_save_six_digit_pin,
// so the logged admin_reveal_six_digit_pin eye button works for new hires like existing users.
//
// Storage matches the existing 6-digit setters: profiles.pin_pending = bcrypt cost 10 hash
// (same $2a$ format Postgres writes with extensions.crypt(pin, extensions.gen_salt('bf', 10))),
// pin_pending_plaintext = the PIN (same as admin_save_six_digit_pin), pin_pending_set_at, pin_pending_set_by.
// Generation matches admin_generate_six_digit_pin (0135): crypto random 6 digits, zero-padded,
// must pass validate_6_digit_pin (same 17-item easy-guess list), up to 25 tries.
// Uniqueness matches pin6_is_taken (0135): every non-deleted person (active AND inactive) at the
// checked store(s); readable copies compare directly, hash-only rows compare with bcrypt.
// The PIN is never logged. Callers decide whether to show it once.

import bcrypt from "npm:bcryptjs@2.4.3";

export const MAX_PIN_ATTEMPTS = 25;
export const BCRYPT_COST = 10;

// Same list as public.validate_6_digit_pin.
export const WEAK_SIX_DIGIT_PINS: readonly string[] = [
  "000000", "111111", "222222", "333333", "444444", "555555",
  "666666", "777777", "888888", "999999",
  "123456", "654321", "012345", "543210",
  "121212", "123123", "112233",
];

export function isValidSixDigitPin(pin: string): boolean {
  return /^\d{6}$/.test(pin) && !WEAK_SIX_DIGIT_PINS.includes(pin);
}

/** One crypto-random 6-digit string, zero-padded (000000-999999), like the DB generator. */
export function randomSixDigitPin(): string {
  const buf = new Uint32Array(1);
  // Rejection sampling so every value 0..999999 is equally likely.
  const limit = Math.floor(0x100000000 / 1000000) * 1000000;
  let n: number;
  do {
    crypto.getRandomValues(buf);
    n = buf[0];
  } while (n >= limit);
  return String(n % 1000000).padStart(6, "0");
}

export function hashSixDigitPin(pin: string): string {
  return bcrypt.hashSync(pin, BCRYPT_COST);
}

export function sixDigitPinMatchesHash(pin: string, hash: string | null | undefined): boolean {
  if (!hash) return false;
  try {
    return bcrypt.compareSync(pin, hash);
  } catch (_) {
    return false;
  }
}

export interface PinHolder {
  id: string;
  pin_pending: string | null;
  pin_pending_plaintext: string | null;
}

/** True when candidate equals any holder's 6-digit PIN (plaintext copy if present, else bcrypt compare). */
export function candidateIsTaken(candidate: string, holders: PinHolder[]): boolean {
  for (const h of holders) {
    if (h.pin_pending_plaintext !== null && h.pin_pending_plaintext !== undefined) {
      if (h.pin_pending_plaintext === candidate) return true;
      continue;
    }
    if (h.pin_pending && sixDigitPinMatchesHash(candidate, h.pin_pending)) return true;
  }
  return false;
}

export interface PickedPin {
  pin: string;
  attempts: number;
}

/** Picks a valid, free PIN; null when every try (maxAttempts) was weak or taken. */
export function pickFreeSixDigitPin(
  holders: PinHolder[],
  opts: { maxAttempts?: number; generate?: () => string } = {},
): PickedPin | null {
  const max = opts.maxAttempts ?? MAX_PIN_ATTEMPTS;
  const gen = opts.generate ?? randomSixDigitPin;
  for (let i = 1; i <= max; i++) {
    const c = gen();
    if (!isValidSixDigitPin(c)) continue;
    if (candidateIsTaken(c, holders)) continue;
    return { pin: c, attempts: i };
  }
  return null;
}

export type AssignOutcome =
  | { status: "assigned"; pin: string; attempts: number; scope: "stores" | "database" }
  | { status: "skipped"; reason: "no_profile" | "punch_device" | "already_set" | "deleted" | "raced" }
  | { status: "failed"; reason: "exhausted" | "read_error" | "write_error" };

export interface AssignInput {
  userId: string;
  /** Who assigned it (the inviter). Stored in pin_pending_set_by. */
  actorId: string | null;
  /** From the new auth user's metadata; punch-device accounts are skipped. */
  userMetadata?: Record<string, unknown> | null;
  maxAttempts?: number;
  generate?: () => string;
}

const PAGE = 1000;

async function readAll(build: (from: number, to: number) => any): Promise<{ rows: any[]; error: any }> {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) return { rows, error };
    const page = data ?? [];
    rows.push(...page);
    if (page.length < PAGE) return { rows, error: null };
  }
}

/**
 * Assigns a fresh 6-digit PIN to a newly created user. Call AFTER user_locations are written.
 * Never throws; never logs the PIN. Does not send email and does not touch existing users.
 */
export async function assignNewUserSixDigitPin(admin: any, input: AssignInput): Promise<AssignOutcome> {
  const { userId, actorId } = input;
  if (input.userMetadata && (input.userMetadata as any).is_punch_device === true) {
    return { status: "skipped", reason: "punch_device" };
  }

  const { data: profile, error: pErr } = await admin
    .from("profiles")
    .select("id, pin_pending, deleted_at")
    .eq("id", userId)
    .maybeSingle();
  if (pErr) return { status: "failed", reason: "read_error" };
  if (!profile) return { status: "skipped", reason: "no_profile" }; // device accounts have no profile row
  if (profile.deleted_at) return { status: "skipped", reason: "deleted" };
  if (profile.pin_pending) return { status: "skipped", reason: "already_set" };

  const { data: dev } = await admin
    .from("punch_clock_devices")
    .select("id")
    .eq("auth_user_id", userId)
    .limit(1);
  if (Array.isArray(dev) && dev.length > 0) return { status: "skipped", reason: "punch_device" };

  // Stores the new user belongs to (written by handleInvite before this runs).
  const locs = await readAll((a, b) =>
    admin.from("user_locations").select("location_id").eq("user_id", userId).order("location_id").range(a, b));
  if (locs.error) return { status: "failed", reason: "read_error" };
  const locationIds = [...new Set(locs.rows.map((r: any) => r.location_id).filter(Boolean))] as string[];

  // Non-deleted PIN holders (active and inactive, per the Dec 8 lifecycle rule).
  // With stores: anyone at any of those stores. With no store yet: database-wide (stricter, safe).
  let scopeIds: string[] | null = null;
  if (locationIds.length > 0) {
    const members = await readAll((a, b) =>
      admin.from("user_locations").select("user_id").in("location_id", locationIds).order("user_id").range(a, b));
    if (members.error) return { status: "failed", reason: "read_error" };
    scopeIds = [...new Set(members.rows.map((r: any) => r.user_id).filter((id: any) => id && id !== userId))] as string[];
  }

  const holders: PinHolder[] = [];
  if (scopeIds === null) {
    const all = await readAll((a, b) =>
      admin.from("profiles").select("id, pin_pending, pin_pending_plaintext")
        .is("deleted_at", null).not("pin_pending", "is", null).neq("id", userId).order("id").range(a, b));
    if (all.error) return { status: "failed", reason: "read_error" };
    holders.push(...all.rows);
  } else {
    for (let i = 0; i < scopeIds.length; i += 200) {
      const chunk = scopeIds.slice(i, i + 200);
      const { data, error } = await admin.from("profiles").select("id, pin_pending, pin_pending_plaintext")
        .is("deleted_at", null).not("pin_pending", "is", null).in("id", chunk);
      if (error) return { status: "failed", reason: "read_error" };
      holders.push(...(data ?? []));
    }
  }

  const picked = pickFreeSixDigitPin(holders, { maxAttempts: input.maxAttempts, generate: input.generate });
  if (!picked) return { status: "failed", reason: "exhausted" };

  const hash = hashSixDigitPin(picked.pin);
  // Only fill an empty slot: never overwrite a PIN set meanwhile. Readable copy stored like admin_save_six_digit_pin.
  const { data: updated, error: uErr } = await admin
    .from("profiles")
    .update({
      pin_pending: hash,
      pin_pending_plaintext: picked.pin,
      pin_pending_set_at: new Date().toISOString(),
      pin_pending_set_by: actorId ?? null,
    })
    .eq("id", userId)
    .is("pin_pending", null)
    .select("id");
  if (uErr) return { status: "failed", reason: "write_error" };
  if (!Array.isArray(updated) || updated.length === 0) return { status: "skipped", reason: "raced" };

  return { status: "assigned", pin: picked.pin, attempts: picked.attempts, scope: scopeIds === null ? "database" : "stores" };
}
