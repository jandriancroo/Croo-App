import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BellRing, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { whenInviteAllowed } from '@/lib/startupSequence';
import { useNotificationInbox, formatInboxStamp } from '@/hooks/useNotificationInbox';
import { useMyDnd } from '@/hooks/useMyDnd';
import { useLocation } from '@/hooks/useLocation';
import { useUserRole } from '@/hooks/useUserRole';
import { supabase } from '@/integrations/supabase/client';
import { isClockedInFromPunches, whileYouWereGoneAlerts } from '@/lib/whileYouWereGone';

const dismissedKey = (uid: string) => `croo-wygg-dismissed:${uid}`;
const readDismissed = (uid: string): string[] => {
  try { const raw = sessionStorage.getItem(dismissedKey(uid)); return raw ? JSON.parse(raw) : []; } catch { return []; }
};

/**
 * "While you were gone": a floating pop-up card in the same style as announcements.
 * Shows the newest few unseen held alerts (headline + date/time). "See all" opens My Alerts,
 * "Got it" marks them seen, and the X just closes it for this visit. It never sits on the dashboard.
 */
export function WhileYouWereGoneCard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const uid = user?.id ?? 'anon';
  const { unseen, items, markSeen } = useNotificationInbox(50);
  // #4: only held alerts, only for people whose role has do-not-disturb on at this store's organization,
  // and only after they clock in. Read-only checks; nothing about punches is written.
  const dndOnAnywhere = useMyDnd();
  const { currentLocation } = useLocation();
  const { role } = useUserRole();
  const orgId = (currentLocation as { organization_id?: string | null } | null)?.organization_id ?? null;
  const [dndOrgIds, setDndOrgIds] = useState<Set<string>>(new Set());
  const [orgByLocation, setOrgByLocation] = useState<Map<string, string | null>>(new Map());
  const [clockedIn, setClockedIn] = useState(false);
  const locationIds = [...new Set(items.map((i) => (i as { location_id?: string | null }).location_id).filter((x): x is string => !!x))].sort().join(',');

  useEffect(() => {
    let live = true;
    if (!user?.id || !dndOnAnywhere || !role) { setDndOrgIds(new Set()); return; }
    (supabase as any).from('role_dnd_settings').select('organization_id').eq('role', role).eq('enabled', true)
      .then(({ data }: { data: Array<{ organization_id: string }> | null }) => {
        if (live) setDndOrgIds(new Set((data ?? []).map((r) => r.organization_id)));
      });
    return () => { live = false; };
  }, [user?.id, dndOnAnywhere, role]);

  useEffect(() => {
    let live = true;
    const ids = locationIds ? locationIds.split(',') : [];
    if (ids.length === 0) { setOrgByLocation(new Map()); return; }
    supabase.from('locations').select('id, organization_id').in('id', ids)
      .then(({ data }) => {
        if (live) setOrgByLocation(new Map(((data ?? []) as Array<{ id: string; organization_id: string | null }>).map((l) => [l.id, l.organization_id])));
      });
    return () => { live = false; };
  }, [locationIds]);

  useEffect(() => {
    let live = true;
    if (!user?.id || !dndOnAnywhere) { setClockedIn(false); return; }
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    (async () => {
      const [{ data: punches }, { data: toast }] = await Promise.all([
        supabase.from('time_punches').select('punch_type, punch_time, location_id').eq('user_id', user.id).gte('punch_time', since).order('punch_time'),
        (supabase as any).from('toast_shifts').select('in_time, out_time').eq('croo_user_id', user.id).is('out_time', null).gte('in_time', since),
      ]);
      if (!live) return;
      const byLoc = new Map<string, Array<{ punch_type: string; punch_time: string }>>();
      for (const p of (punches ?? []) as Array<{ punch_type: string; punch_time: string; location_id: string }>) {
        byLoc.set(p.location_id, [...(byLoc.get(p.location_id) ?? []), p]);
      }
      const onPunch = [...byLoc.values()].some((ps) => isClockedInFromPunches(ps));
      const onToast = ((toast ?? []) as Array<{ in_time: string | null }>).some((t) => !!t.in_time && new Date(t.in_time).getTime() <= Date.now());
      setClockedIn(onPunch || onToast);
    })().catch(() => { if (live) setClockedIn(false); });
    return () => { live = false; };
  }, [user?.id, dndOnAnywhere, unseen.length]);

  const dndOnHere = dndOnAnywhere && !!orgId && dndOrgIds.has(orgId);
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string[]>(() => readDismissed(uid));

  useEffect(() => { setOpen(false); setDismissed(readDismissed(uid)); }, [uid]);

  const fresh = whileYouWereGoneAlerts(unseen, { dndOnHere, clockedIn, dndOrgIds, orgByLocation }).filter(i => !dismissed.includes(i.id));
  const shown = fresh.slice(0, 4);
  const hasFresh = fresh.length > 0;

  useEffect(() => {
    if (!hasFresh) { setOpen(false); return; }
    return whenInviteAllowed(() => setOpen(true));
  }, [hasFresh]);

  const closeForNow = () => {
    const next = [...new Set([...dismissed, ...fresh.map(i => i.id)])];
    try { sessionStorage.setItem(dismissedKey(uid), JSON.stringify(next)); } catch { /* storage unavailable */ }
    setDismissed(next);
    setOpen(false);
  };
  const gotIt = () => { void markSeen(fresh.map(i => i.id)); setOpen(false); };
  const seeAll = () => { void markSeen(fresh.map(i => i.id)); setOpen(false); navigate('/my-alerts'); };

  if (!hasFresh) return null;
  return (
    <Dialog open={open} onOpenChange={o => { if (!o) closeForNow(); }}>
      <DialogContent
        data-testid="while-you-were-gone"
        className="duo-popup flex max-h-[90dvh] max-w-md flex-col gap-0 overflow-hidden rounded-lg bg-card p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] [&>button.absolute]:hidden"
        onPointerDownOutside={e => e.preventDefault()}
        onInteractOutside={e => e.preventDefault()}
      >
        <DialogHeader className="shrink-0 space-y-0 bg-primary px-5 pt-4 pb-4 text-left text-primary-foreground">
          <div className="flex items-center justify-between">
            <button type="button" aria-label="Close" onClick={closeForNow} className="grid h-11 w-11 place-items-center rounded-full bg-primary-foreground/15 text-primary-foreground">
              <X className="h-4 w-4" />
            </button>
            <span className="rounded-full bg-primary-foreground/15 px-2.5 py-0.5 text-xs font-semibold">
              {fresh.length} new
            </span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-primary-foreground/90">
            <BellRing className="h-3.5 w-3.5" /> Alerts
          </div>
          <DialogTitle className="mt-1 text-[21px] leading-tight font-extrabold [text-wrap:balance] text-primary-foreground">While you were gone</DialogTitle>
          <DialogDescription className="sr-only">Alerts held while you were off the clock</DialogDescription>
        </DialogHeader>
        <ul className="flex-1 min-h-0 overflow-y-auto space-y-3 bg-card px-5 py-4">
          {shown.map(i => (
            <li key={i.id} className="text-sm">
              {i.link_url ? (
                <Link to={i.link_url} onClick={() => { void markSeen([i.id]); setOpen(false); }} className="font-semibold underline-offset-2 hover:underline">{i.headline}</Link>
              ) : (
                <span className="font-semibold">{i.headline}</span>
              )}
              <div className="text-xs text-muted-foreground">{formatInboxStamp(i.created_at)}</div>
            </li>
          ))}
        </ul>
        <div className="flex shrink-0 gap-2 border-t border-border bg-card px-5 py-3">
          <Button className="flex-1" variant="outline" onClick={seeAll}>
            See all{fresh.length > shown.length ? ` (${fresh.length})` : ''}
          </Button>
          <Button className="flex-1" onClick={gotIt}>Got it</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
