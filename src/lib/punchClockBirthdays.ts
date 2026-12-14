// Punch clock Happy Birthday list (theme wiring fix 1).
// Paired tablets read names + birth month/day through the narrow punch_clock_store_birthdays RPC
// (own store only). Signed-in, unpaired screens keep the old user_locations -> profiles read.
// Display only: nothing here touches punches, PINs or clock rules.

export interface StoreBirthdayRow {
  id: string;
  display_name: string | null;
  birth_month: number;
  birth_day: number;
}

/** What the Happy Birthday panel renders (it shows full_name, same as before). */
export interface BirthdayPerson {
  id: string;
  full_name: string | null;
}

// Minimal client surface so tests can pass a fake.
export interface BirthdayClient {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  from: (table: string) => any;
}

/** YYYY-MM-DD birthday -> month/day; null for anything unparseable. */
export function birthdayMonthDay(birthday: string | null | undefined): { month: number; day: number } | null {
  if (!birthday) return null;
  const [, m, d] = birthday.split('-').map(Number);
  if (!m || !d) return null;
  return { month: m, day: d };
}

/** People whose birthday month/day equals todayStr (YYYY-MM-DD in the store's time zone). */
export function birthdaysOn(rows: StoreBirthdayRow[], todayStr: string): BirthdayPerson[] {
  const [, mStr, dStr] = todayStr.split('-');
  const month = parseInt(mStr, 10);
  const day = parseInt(dStr, 10);
  return rows
    .filter((r) => r.birth_month === month && r.birth_day === day)
    .map((r) => ({ id: r.id, full_name: r.display_name }));
}

async function fetchViaDirectRead(client: BirthdayClient, locationId: string): Promise<StoreBirthdayRow[]> {
  const { data: locationUsers, error: luError } = await client
    .from('user_locations')
    .select('user_id')
    .eq('location_id', locationId);
  if (luError) throw luError;
  const userIds = ((locationUsers as { user_id: string }[]) || []).map((u) => u.user_id);
  if (userIds.length === 0) return [];

  const { data, error } = await client
    .from('profiles')
    .select('id, full_name, birthday')
    .eq('is_active', true)
    .not('birthday', 'is', null)
    .in('id', userIds);
  if (error) throw error;

  const out: StoreBirthdayRow[] = [];
  for (const p of (data as { id: string; full_name: string | null; birthday: string | null }[]) || []) {
    const md = birthdayMonthDay(p.birthday);
    if (md) out.push({ id: p.id, display_name: p.full_name, birth_month: md.month, birth_day: md.day });
  }
  return out;
}

/**
 * Everyone at the store with a birthday (month/day only). Throws on failure so the caller can
 * keep whatever it showed before (same as the old behavior on a read error).
 *  - paired tablet: punch_clock_store_birthdays RPC. If the RPC is missing or errors (e.g. the
 *    migration is not applied yet) falls back to the old direct read.
 *  - not paired: the old direct read.
 */
export async function fetchStoreBirthdayRows(
  client: BirthdayClient,
  locationId: string,
  paired: boolean,
): Promise<StoreBirthdayRow[]> {
  if (paired) {
    const { data, error } = await client.rpc('punch_clock_store_birthdays', { _location_id: locationId });
    if (!error && Array.isArray(data)) {
      return (data as StoreBirthdayRow[]).filter((r) => r && r.birth_month && r.birth_day);
    }
    console.warn('[PunchClock] punch_clock_store_birthdays unavailable, using the direct read', error);
  }
  return fetchViaDirectRead(client, locationId);
}
