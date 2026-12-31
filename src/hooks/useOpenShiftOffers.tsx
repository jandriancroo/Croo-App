import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useLocation as useAppLocation } from '@/hooks/useLocation';
import { OPEN_SHIFT_OFFERS_KEY, isManagerPlus } from '@/lib/shiftMarketplace';
import { useUserRole } from '@/hooks/useUserRole';
import { canSeeShiftOffer } from '@/lib/directShiftOffer';

export interface OpenShiftOffer {
  id: string;
  shift_id: string;
  status: string;
  created_at: string;
  shift_date: string | null;
  /** Shift has begun (store time); the server refuses claim/approve/assign after start. */
  started: boolean;
  /** Store the shift is at. */
  location_id?: string;
  /** 'direct' = offered to one person (migration 0174). Missing/pool = today's pool offer. */
  offer_target?: string | null;
  offered_to_user_id?: string | null;
  offered_by_user_id?: string | null;
  direct_state?: string | null;
}

/** "YYYY-MM-DD HH:MM" for now in the store's timezone. */
export function storeNowKey(timezone: string, now: Date = new Date()): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
}
/** Pure: true while the shift's start (store-local) is still ahead of nowKey. */
export function shiftNotStarted(shiftDate: string, startTime: string | null, nowKey: string): boolean {
  return `${shiftDate} ${(startTime || '00:00').slice(0, 5)}` > nowKey;
}

/** "YYYY-MM-DD HH:MM" store-local moment the shift ends; overnight (end <= start) rolls to the next day. */
export function shiftEndKey(shiftDate: string, startTime: string | null, endTime: string | null): string | null {
  if (!endTime) return null;
  const end = endTime.slice(0, 5);
  const start = (startTime || '00:00').slice(0, 5);
  let date = shiftDate;
  if (end <= start) {
    const [y, m, d] = shiftDate.split('-').map(Number);
    const next = new Date(Date.UTC(y, m - 1, d + 1));
    date = next.toISOString().slice(0, 10);
  }
  return `${date} ${end}`;
}
/** Feed rule: open (available / claimed-awaiting-approval) offers stay until the shift ends. Approved offers are hidden. */
export function offerVisibleInFeed(status: string, shiftDate: string | null, startTime: string | null, endTime: string | null, nowKey: string): boolean {
  if (status !== 'available' && status !== 'claimed') return false;
  if (!shiftDate) return true;
  const endKey = shiftEndKey(shiftDate, startTime, endTime);
  // No end time: visible through 23:59:59 on the shift date (store time), never cut at start.
  return (endKey ?? `${shiftDate} 24:00`) > nowKey;
}

const KEY = (locationId: string | null) => [OPEN_SHIFT_OFFERS_KEY, locationId];

/**
 * Open/active shift offers scoped to the current location, joined through
 * scheduled_shifts → schedules to resolve location. Used to render shift
 * swap requests as pinned feed posts (rendered by src/components/feed/OpenShiftCard.tsx).
 */
export function useOpenShiftOffers(storeIds?: string[]) {
  const { currentLocation } = useAppLocation();
  const locationId = currentLocation?.id ?? null;
  const readIds = storeIds?.length ? storeIds : locationId ? [locationId] : [];
  const readKey = readIds.join(',');
  const queryClient = useQueryClient();
  const { role, isManager } = useUserRole();
  const viewerIsManagerPlus = isManager || isManagerPlus(role as string | null);

  const query = useQuery({
    queryKey: [...KEY(locationId), viewerIsManagerPlus, readKey],
    enabled: !!locationId,
    queryFn: async (): Promise<OpenShiftOffer[]> => {
      // Grab active offers first (small set), then filter by location via shift → schedule.
      const { data: offers, error } = await supabase
        .from('shift_offers')
        .select('*')
        .in('status', ['available', 'claimed'])
        .order('created_at', { ascending: false })
        .limit(50);
      if (error) throw error;
      if (!offers?.length) return [];

      const shiftIds = Array.from(new Set(offers.map(o => o.shift_id).filter(Boolean)));
      if (!shiftIds.length) return [];

      const { data: shifts } = await supabase
        .from('scheduled_shifts')
        .select('id, schedule_id, shift_date, start_time, end_time')
        .in('id', shiftIds);
      if (!shifts?.length) return [];

      const scheduleIds = Array.from(new Set(shifts.map((s: any) => s.schedule_id).filter(Boolean)));
      const { data: schedules } = await supabase
        .from('schedules')
        .select('id, location_id')
        .in('id', scheduleIds);

      const scheduleLocMap = new Map<string, string>();
      (schedules ?? []).forEach((s: any) => scheduleLocMap.set(s.id, s.location_id));

      const shiftMap = new Map<string, { schedule_id: string; shift_date: string | null; start_time: string | null; end_time: string | null }>();
      shifts.forEach((s: any) => shiftMap.set(s.id, { schedule_id: s.schedule_id, shift_date: s.shift_date, start_time: s.start_time, end_time: s.end_time }));

      // Store-local "now" (YYYY-MM-DD HH:MM). Past offers stay in the table as history; the feed just hides them.
      const { data: ls } = await supabase.from('location_settings').select('location_id, timezone').in('location_id', readIds);
      const zones = new Map<string, string>((ls ?? []).map((r: any) => [r.location_id, r.timezone]));

      const { data: auth } = await supabase.auth.getUser();
      const viewerId = auth?.user?.id ?? null;

      return offers
        .map(o => {
          const shift = shiftMap.get(o.shift_id);
          if (!shift) return null;
          const locId = scheduleLocMap.get(shift.schedule_id);
          if (!locId || !readIds.includes(locId)) return null;
          const nowLocal = storeNowKey(zones.get(locId) || 'America/Los_Angeles');
          // Visible until claimed+approved or the shift END passes (store time). Starting doesn't hide it.
          if (!offerVisibleInFeed(o.status, shift.shift_date, shift.start_time, shift.end_time, nowLocal)) return null;
          // Locked rule 1: a direct offer is only listed for the recipient, the offerer, and managers (RLS backs this up).
          const d = o as any;
          if (!canSeeShiftOffer(d, viewerId, viewerIsManagerPlus, d.offered_by_user_id)) return null;
          return { location_id: locId, id: o.id, shift_id: o.shift_id, status: o.status, created_at: o.created_at, shift_date: shift.shift_date, started: !!shift.shift_date && !shiftNotStarted(shift.shift_date, shift.start_time, nowLocal),
            offer_target: d.offer_target ?? 'pool', offered_to_user_id: d.offered_to_user_id ?? null, offered_by_user_id: d.offered_by_user_id ?? null, direct_state: d.direct_state ?? null };
        })
        .filter(Boolean) as OpenShiftOffer[];
    },
  });

  useEffect(() => {
    if (!locationId) return;
    const ch = supabase
      .channel(`open-shift-offers-${locationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_offers' }, () => {
        queryClient.invalidateQueries({ queryKey: KEY(locationId) });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_offer_claims' }, () => {
        queryClient.invalidateQueries({ queryKey: KEY(locationId) });
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [locationId, queryClient]);

  return {
    offers: query.data ?? [],
    isLoading: query.isLoading,
  };
}
