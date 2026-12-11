import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { displayEmployeeName } from '@/utils/displayName';
import {
  buildEditLines,
  PUNCH_HISTORY_NOTE,
  type HistoryRow,
} from '@/lib/timeTracking/editedBy';

/**
 * Body of the popover that opens from the "Edited by" badge. Read only: it SELECTs time_punch_history
 * (managers read it for their stores) and profiles for names. If the history read is denied or empty it
 * falls back to what the punches themselves carry (who edited, when, created vs saved time).
 */
export function EditHistoryPanel({
  dayPunches,
  timezone,
  userId,
  locationId,
}: {
  dayPunches: any[];
  timezone: string;
  userId: string;
  locationId: string;
}) {
  const punchIds = (dayPunches || []).map((p) => p.id).filter(Boolean) as string[];
  const times = (dayPunches || []).map((p) => new Date(p.punch_time).getTime()).filter((t) => !isNaN(t));
  const lo = times.length ? new Date(Math.min(...times) - 18 * 3600_000).toISOString() : null;
  const hi = times.length ? new Date(Math.max(...times) + 18 * 3600_000).toISOString() : null;

  const { data, isLoading } = useQuery({
    queryKey: ['punch-edit-history', userId, locationId, punchIds.join(','), lo, hi],
    staleTime: 30_000,
    queryFn: async () => {
      let history: HistoryRow[] = [];
      try {
        // Edits to this day's punches, plus punches deleted from this day (their ids no longer exist).
        const filters = [
          punchIds.length ? `punch_id.in.(${punchIds.join(',')})` : null,
          lo && hi ? `and(action.eq.delete,old_punch_time.gte.${lo},old_punch_time.lte.${hi})` : null,
        ].filter(Boolean).join(',');
        if (filters) {
          const { data: rows, error } = await (supabase as any)
            .from('time_punch_history')
            .select('id,event_at,action,actor_id,actor_source,punch_id,old_punch_type,old_punch_time,old_notes,new_punch_type,new_punch_time,new_notes')
            .eq('user_id', userId)
            .eq('location_id', locationId)
            .or(filters)
            .order('event_at', { ascending: true })
            .limit(200);
          if (!error && rows) history = rows as HistoryRow[];
        }
      } catch {
        history = []; // denied or unavailable: the punches' own edit stamps still show below
      }
      const ids = [...new Set([
        ...history.map((h) => h.actor_id),
        ...(dayPunches || []).map((p) => p.edited_by),
      ].filter(Boolean))] as string[];
      const names = new Map<string, string>();
      if (ids.length) {
        const { data: profs } = await supabase.from('profiles').select('id, full_name, deleted_at, former_name').in('id', ids);
        (profs || []).forEach((p: any) => names.set(p.id, displayEmployeeName(p)));
      }
      return { history, names };
    },
  });

  if (isLoading) return <div className="text-xs text-muted-foreground">Loading edits…</div>;

  const names = data?.names ?? new Map<string, string>();
  const { lines, hasLegacy } = buildEditLines(dayPunches, data?.history, timezone, (id) => (id ? names.get(id) ?? null : null));

  if (lines.length === 0) {
    return <div className="text-xs text-muted-foreground">No edit details found for this day.</div>;
  }

  return (
    <div className="space-y-2" data-testid="edit-history-panel">
      <div className="text-sm font-semibold">Edits to this shift</div>
      <ul className="space-y-2">
        {lines.map((l) => (
          <li key={l.key} className="text-xs leading-snug">
            <div className="font-medium">{l.text}</div>
            <div className="text-muted-foreground">
              {l.editor ? `by ${l.editor}` : 'by unknown'}
              {l.when ? ` · ${l.when}` : ''}
              {l.kind === 'legacy' && l.createdAt ? ` · first created ${l.createdAt}` : ''}
            </div>
          </li>
        ))}
      </ul>
      {hasLegacy && <div className="text-[11px] text-muted-foreground border-t pt-2">{PUNCH_HISTORY_NOTE}</div>}
    </div>
  );
}
