import { useEffect, useMemo, useState } from 'react';
import { Loader2, RotateCcw, Sparkles, Radio, CheckCircle2, PencilLine } from 'lucide-react';
import { DateTime } from 'luxon';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Separator } from '@/components/ui/separator';
import { useUserRole } from '@/hooks/useUserRole';
import { useLocationTimezone } from '@/hooks/useLocationTimezone';
import { canEditDailyGoal } from '@/lib/goalResolver';
import { ProjectionTag } from '@/components/ui/projection-tag';
import { projectionGoalValue, resolveProjection } from '@/hooks/useResolvedProjection';
import { finishedSameWeekdayHistory, finishedSameWeekdayHistoryDisplay } from '../../../supabase/functions/_shared/finishedSameWeekdayHistory';
import { fetchStoreClosures } from '@/hooks/useStoreClosures';
import { isDateClosed, NO_CLOSURES, type StoreClosures } from '@/lib/storeClosures';
import { ensureFutureWeekLiving } from '@/lib/ensureFutureWeekLiving';

interface SalesProjectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  locationId?: string;
  /** yyyy-MM-dd business date for the column that was tapped */
  dateStr: string;
  /** Business "today" in the store's timezone (yyyy-MM-dd) */
  todayStr: string;
  /** Value currently displayed in the grid */
  currentValue: number;
  currentSource?: 'manual' | 'historical' | 'ai' | 'override' | 'living' | 'planning' | 'none';
  canEdit: boolean;
  onSaveOverride: (value: number, excludedDates?: string[]) => Promise<void> | void;
  onResetToProjection: () => Promise<void> | void;
}

interface CacheRow {
  net_sales: number | null;
  initial_projection: number | null;
  living_projection: number | null;
  override_projection: number | null;
  override_at: string | null;
  override_excluded_dates: string[] | null;
}

interface NearbyEvent {
  id: string;
  date: string;
  name: string;
  kind: 'holiday' | 'event';
}

const BUSINESS_ZONE = 'America/Los_Angeles';
const fromBusinessDate = (date: string) => DateTime.fromFormat(date, 'yyyy-MM-dd', { zone: BUSINESS_ZONE });
const displayDate = (date: string, format = 'MMM d, yyyy') => fromBusinessDate(date).toFormat(format);

const nthWeekday = (year: number, month: number, weekday: number, occurrence: number) => {
  const first = DateTime.fromObject({ year, month, day: 1 }, { zone: BUSINESS_ZONE });
  const offset = (weekday - first.weekday + 7) % 7;
  return first.plus({ days: offset + (occurrence - 1) * 7 });
};

const lastWeekday = (year: number, month: number, weekday: number) => {
  const last = DateTime.fromObject({ year, month, day: 1 }, { zone: BUSINESS_ZONE }).endOf('month').startOf('day');
  return last.minus({ days: (last.weekday - weekday + 7) % 7 });
};

const standardUSSalesEvents = (years: number[]): NearbyEvent[] => years.flatMap(year => [
  { id: `new-year-${year}`, date: `${year}-01-01`, name: "New Year's Day", kind: 'holiday' as const },
  { id: `mlk-${year}`, date: nthWeekday(year, 1, 1, 3).toFormat('yyyy-MM-dd'), name: 'Martin Luther King Jr. Day', kind: 'holiday' as const },
  { id: `presidents-${year}`, date: nthWeekday(year, 2, 1, 3).toFormat('yyyy-MM-dd'), name: "Presidents' Day", kind: 'holiday' as const },
  { id: `memorial-${year}`, date: lastWeekday(year, 5, 1).toFormat('yyyy-MM-dd'), name: 'Memorial Day', kind: 'holiday' as const },
  { id: `juneteenth-${year}`, date: `${year}-06-19`, name: 'Juneteenth', kind: 'holiday' as const },
  { id: `independence-${year}`, date: `${year}-07-04`, name: 'Independence Day', kind: 'holiday' as const },
  { id: `labor-${year}`, date: nthWeekday(year, 9, 1, 1).toFormat('yyyy-MM-dd'), name: 'Labor Day', kind: 'holiday' as const },
  { id: `thanksgiving-${year}`, date: nthWeekday(year, 11, 4, 4).toFormat('yyyy-MM-dd'), name: 'Thanksgiving', kind: 'holiday' as const },
  { id: `christmas-${year}`, date: `${year}-12-25`, name: 'Christmas Day', kind: 'holiday' as const },
]);

const money = (n: number) => `$${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

export function SalesProjectionDialog({
  open,
  onOpenChange,
  locationId,
  dateStr,
  todayStr,
  currentValue,
  currentSource,
  canEdit: requestedEdit,
  onSaveOverride,
  onResetToProjection,
}: SalesProjectionDialogProps) {
  const { role } = useUserRole();
  const { timezone } = useLocationTimezone();
  const canEdit = requestedEdit && canEditDailyGoal(role, dateStr, DateTime.now().setZone(timezone).toFormat('yyyy-MM-dd'));
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [row, setRow] = useState<CacheRow | null>(null);
  const [history, setHistory] = useState<{ date: string; net_sales: number | null; closed: boolean; standIn: number; goalRow: boolean }[]>([]);
  const [lastYear, setLastYear] = useState<{ date: string; net_sales: number | null } | null>(null);
  const [includedDates, setIncludedDates] = useState<Set<string>>(new Set());
  const [nearbyEvents, setNearbyEvents] = useState<NearbyEvent[]>([]);
  const [draft, setDraft] = useState('');

  const isPast = dateStr < todayStr;
  const isToday = dateStr === todayStr;

  // Same weekday history, plus the same weekday one year back (-364d).
  // todayStr is the store's local today from the caller (store timezone).
  // Future viewed days count back from the viewed day; today/future rows use saved goals.
  // Marked store closures stay out of the average and still show as Closed.
  const [closures, setClosures] = useState<StoreClosures>(NO_CLOSURES);
  useEffect(() => {
    if (!open || !locationId) return;
    let cancelled = false;
    fetchStoreClosures(locationId)
      .then(result => { if (!cancelled) setClosures({ oneOff: result.oneOff, holidayKeys: result.holidayKeys }); })
      .catch(() => { if (!cancelled) setClosures(NO_CLOSURES); });
    return () => { cancelled = true; };
  }, [open, locationId]);
  const isClosedDay = useMemo(() => (date: string) => isDateClosed(date, closures), [closures]);
  const historyDates = useMemo(
    () => finishedSameWeekdayHistory(dateStr, todayStr, 4, isClosedDay),
    [dateStr, todayStr, isClosedDay]
  );
  const historyDisplay = useMemo(
    () => finishedSameWeekdayHistoryDisplay(dateStr, todayStr, 4, isClosedDay),
    [dateStr, todayStr, isClosedDay]
  );
  const lastYearDate = useMemo(() => fromBusinessDate(dateStr).minus({ days: 364 }).toFormat('yyyy-MM-dd'), [dateStr]);

  useEffect(() => {
    if (!open || !locationId) return;
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      if (dateStr >= todayStr) {
        const weekStart = fromBusinessDate(dateStr).startOf('week').toFormat('yyyy-MM-dd');
        await ensureFutureWeekLiving(locationId, weekStart, todayStr, []).catch(() => {});
        if (cancelled) return;
      }
      const annotationStart = fromBusinessDate(historyDisplay[historyDisplay.length - 1]?.date ?? dateStr).minus({ days: 3 }).toFormat('yyyy-MM-dd');
      const annotationEnd = fromBusinessDate(historyDisplay[0]?.date ?? dateStr).plus({ days: 3 }).toFormat('yyyy-MM-dd');
      const annotationYears = Array.from(new Set([fromBusinessDate(annotationStart).year, fromBusinessDate(annotationEnd).year]));
      const [rowRes, histRes, holidayRes, eventRes] = await Promise.all([
        supabase
          .from('sales_cache')
          .select('net_sales, initial_projection, living_projection, override_projection, override_at, override_excluded_dates')
          .eq('location_id', locationId)
          .eq('sale_date', dateStr)
          .maybeSingle(),
        supabase
          .from('sales_cache')
          .select('sale_date, net_sales, initial_projection, living_projection, override_projection')
          .eq('location_id', locationId)
          .in('sale_date', [...historyDisplay.map(row => row.date), lastYearDate]),
        supabase
          .from('holidays')
          .select('id, holiday_date, holiday_name, holiday_type, is_recurring')
          .or(`location_id.eq.${locationId},location_id.is.null`)
          .neq('holiday_type', 'birthday')
          .gte('holiday_date', annotationStart)
          .lte('holiday_date', annotationEnd),
        supabase
          .from('schedule_events')
          .select('id, event_date, event_name')
          .eq('location_id', locationId)
          .eq('is_daily_task', false)
          .not('event_date', 'is', null)
          .gte('event_date', annotationStart)
          .lte('event_date', annotationEnd),
      ]);
      if (cancelled) return;
      setRow((rowRes.data as unknown as CacheRow) || null);
      const rows = histRes.data || [];
      const nextHistory = historyDisplay.map(row => {
          const match = rows.find(r => r.sale_date === row.date);
          const goalRow = row.date >= todayStr;
          const standIn = row.closed ? 0 : goalRow ? (resolveProjection(match).value ?? 0) : (match?.net_sales ?? 0);
          return {
            date: row.date,
            net_sales: match?.net_sales ?? null,
            closed: row.closed,
            standIn,
            goalRow,
          };
        });
      setHistory(nextHistory);
      const savedExcluded = new Set<string>(
        Array.isArray(rowRes.data?.override_excluded_dates)
          ? (rowRes.data.override_excluded_dates as string[])
          : []
      );
      setIncludedDates(
        new Set(
          nextHistory
            .filter(item => historyDates.includes(item.date) && item.standIn > 0 && !savedExcluded.has(item.date))
            .map(item => item.date)
        )
      );
      const loadedEvents: NearbyEvent[] = [
        ...standardUSSalesEvents(annotationYears),
        ...((holidayRes.data || []).map(holiday => ({
          id: holiday.id,
          date: holiday.holiday_date,
          name: holiday.holiday_name,
          kind: 'holiday' as const,
        }))),
        ...((eventRes.data || []).flatMap(event => event.event_date ? [{
          id: event.id,
          date: event.event_date,
          name: event.event_name,
          kind: 'event' as const,
        }] : [])),
      ];
      setNearbyEvents(Array.from(new Map(loadedEvents.map(event => [`${event.date}:${event.name.toLowerCase()}`, event])).values()));
      const ly = rows.find(r => r.sale_date === lastYearDate);
      setLastYear(ly ? { date: lastYearDate, net_sales: ly.net_sales } : { date: lastYearDate, net_sales: null });
      const goal = projectionGoalValue(rowRes.data, currentValue, dateStr <= todayStr || currentSource === 'historical');
      setDraft(goal != null ? String(Math.round(goal)) : '');
      setLoading(false);
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [open, locationId, dateStr, historyDates, historyDisplay, lastYearDate, currentValue, currentSource, todayStr]);

  const usableHistory = history.filter(h => historyDates.includes(h.date) && h.standIn > 0 && includedDates.has(h.date));
  const fourWeekAvg = usableHistory.length
    ? usableHistory.reduce((s, h) => s + h.standIn, 0) / usableHistory.length
    : 0;

  const resolved = resolveProjection(row || undefined);
  const goalValue = projectionGoalValue(row, currentValue, dateStr <= todayStr || currentSource === 'historical');
  const hasOverride = (row?.override_projection ?? 0) > 0;

  const annotationsFor = (historyDate: string) => nearbyEvents
    .map(event => ({
      ...event,
      offset: Math.round(fromBusinessDate(event.date).diff(fromBusinessDate(historyDate), 'days').days),
    }))
    .filter(event => Math.abs(event.offset) <= 3)
    .sort((a, b) => Math.abs(a.offset) - Math.abs(b.offset));

  const toggleHistoryDate = (historyDate: string, checked: boolean) => {
    if (history.find(item => item.date === historyDate)?.closed) return;
    const next = new Set(includedDates);
    if (checked) next.add(historyDate);
    else next.delete(historyDate);
    setIncludedDates(next);
    const included = history.filter(item => historyDates.includes(item.date) && item.standIn > 0 && next.has(item.date));
    const average = included.length
      ? included.reduce((sum, item) => sum + item.standIn, 0) / included.length
      : 0;
    setDraft(average > 0 ? String(Math.round(average)) : '');
  };

  const sourceBadge = <ProjectionTag source={resolved.source} locationId={locationId} dateStr={dateStr} timezone={timezone} planningValue={row?.initial_projection} />;

  const handleSave = async () => {
    const value = parseFloat(draft);
    if (!canEdit || !(value > 0)) return;
    setSaving(true);
    try {
      const excludedDates = history
        .filter(item => historyDates.includes(item.date) && item.standIn > 0 && !includedDates.has(item.date))
        .map(item => item.date);
      await onSaveOverride(Math.round(value), excludedDates);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!canEdit) return;
    setSaving(true);
    try {
      await onResetToProjection();
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <AppDialogContent className="sm:max-w-md">
        <AppDialogHeader>
          <DialogTitle className="flex items-center gap-2">
             {displayDate(dateStr, 'EEEE, MMM d')}
            {sourceBadge}
          </DialogTitle>
          <DialogDescription>
            {isPast
              ? 'Completed day — this is what the store actually rang up.'
              : isToday
                ? 'In progress today — actual sales so far, tracking against the goal.'
                : 'Upcoming day — here is how the goal was built.'}
          </DialogDescription>
        </AppDialogHeader>
        <AppDialogBody>

        {loading ? (
          <div className="flex items-center justify-center py-8">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex items-baseline justify-between rounded-md bg-muted/50 px-3 py-2">
              <span className="text-muted-foreground">{!isPast ? 'Goal' : 'Showing'}</span>
              <span className="text-lg font-bold">
                {isPast ? money(currentValue) : canEdit && draft !== '' && !isNaN(parseFloat(draft)) ? money(parseFloat(draft)) : goalValue != null ? money(goalValue) : '—'}
              </span>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Same weekday history
              </p>
               {history.map(h => {
                 const usable = h.standIn > 0;
                 const annotations = annotationsFor(h.date);
                 const annotation = annotations[0];
                 return (
                   <div key={h.date} className="flex items-center gap-2 rounded-md px-1 py-1.5" data-closed-history={h.closed ? 'true' : undefined} data-goal-history={h.goalRow && !h.closed ? 'true' : undefined}>
                     {canEdit && !isPast && (
                       <Checkbox
                         checked={!h.closed && includedDates.has(h.date)}
                         disabled={h.closed || !usable}
                         onCheckedChange={checked => toggleHistoryDate(h.date, checked === true)}
                         aria-label={h.closed ? `${displayDate(h.date)} closed` : `${includedDates.has(h.date) ? 'Exclude' : 'Include'} ${displayDate(h.date)} in goal math`}
                       />
                     )}
                     <span className={`min-w-0 shrink-0 text-muted-foreground ${h.closed ? 'line-through' : ''}`}>{displayDate(h.date)}</span>
                     {h.goalRow && !h.closed && (
                       <Badge variant="outline" className="shrink-0 px-1.5 font-normal">Goal</Badge>
                     )}
                     {annotation && (
                       <Badge variant="secondary" className="min-w-0 max-w-[45%] flex-1 justify-start whitespace-nowrap px-1.5 font-normal">
                         <span className="truncate">{annotation.offset < 0 && `${Math.abs(annotation.offset)}d ← `}{annotation.name}{annotation.offset > 0 && ` → ${annotation.offset}d`}</span>
                       </Badge>
                     )}
                     <span className={`min-w-0 ml-auto shrink-0 ${h.closed || !(usable && includedDates.has(h.date)) ? 'text-muted-foreground line-through' : ''}`}>
                       {h.closed ? 'Closed' : usable ? money(h.standIn) : h.goalRow ? 'no goal' : 'no sales'}
                     </span>
                   </div>
                 );
               })}
              <Separator className="my-1" />
              <div className="flex items-center justify-between font-medium">
                <span>{usableHistory.length}-week average</span>
                <span>{fourWeekAvg > 0 ? money(fourWeekAvg) : '—'}</span>
              </div>
              {lastYear && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                     Same weekday last year ({displayDate(lastYear.date)})
                  </span>
                  <span className={(lastYear.net_sales ?? 0) > 0 ? '' : 'text-muted-foreground'}>
                    {(lastYear.net_sales ?? 0) > 0 ? money(lastYear.net_sales as number) : '—'}
                  </span>
                </div>
              )}
            </div>

            <Separator />

            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Saved numbers for this day
              </p>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Actual sales</span>
                <span>{(row?.net_sales ?? 0) > 0 ? money(row?.net_sales as number) : '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Original goal</span>
                <span>{(row?.initial_projection ?? 0) > 0 ? money(row?.initial_projection as number) : '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Latest goal</span>
                <span>{(row?.living_projection ?? 0) > 0 ? money(row?.living_projection as number) : '—'}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Manager override</span>
                <span className={hasOverride ? 'text-amber-600 font-medium' : 'text-muted-foreground'}>
                  {hasOverride ? money(row?.override_projection as number) : 'none'}
                </span>
              </div>
              {hasOverride && row?.override_at && (
                <p className="text-xs text-muted-foreground">
                   Set {DateTime.fromISO(row.override_at, { setZone: true }).setZone(timezone).toFormat('MMM d, yyyy h:mm a')}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                Order used: manager override, then latest goal, then original goal
                {resolved.source ? ` — currently ${resolved.source}.` : '.'}
              </p>
            </div>

            {canEdit && !isPast && (
              <>
                <Separator />
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Set your own number
                  </p>
                  <Input
                    type="number"
                    step="1"
                    min="1"
                    value={draft}
                    onChange={e => setDraft(e.target.value)}
                    placeholder="$0"
                    className="h-9"
                  />
                </div>
              </>
            )}
          </div>
        )}
        </AppDialogBody>
        <AppDialogFooter className="gap-2 sm:justify-between">
          {canEdit && !isPast ? (
            <>
              <Button variant="outline" onClick={handleReset} disabled={saving} className="gap-1.5">
                <RotateCcw className="h-3.5 w-3.5" />
                Use goal
              </Button>
              <Button onClick={handleSave} disabled={saving || draft === ''}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save number'}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
          )}
        </AppDialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
