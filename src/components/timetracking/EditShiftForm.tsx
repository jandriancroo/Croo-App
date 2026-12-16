import { useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Trash2 } from 'lucide-react';
import { ShiftCardFields } from '@/components/timecard/ShiftCardFields';
import {
  formatDateTimeInTimezone,
  parseDateStringInTimezone,
} from '@/utils/timezoneUtils';
import { recheckSnapshot, friendlyPunchError, STALE_SHIFT_MESSAGE } from '@/lib/punchEditGuard';
import { validateShiftBreaks } from '@/lib/timeTracking/punchBreaks';
import { buildEditShifts, sortPunches, formatPunchHHmm } from './editShiftModel';
import { applyBreakPatch, duplicateCount, type EditBreakEntry } from './editShiftBreaks';
import { fetchStoreBreakLengths } from '@/lib/fetchStoreBreakLengths';
import { buildShiftSavePlan, planIsEmpty, indexPunches, resolveIso, rollDate, shiftBaseDate, type ShiftEditState } from './editShiftSavePlan';

// Edit Shift Form Component - Full shift editing with clock in/out and breaks
export function EditShiftForm({ 
  dayPunches, 
  userId,
  locationId,
  shiftDate,
  timezone,
  onSave, 
  onCancel,
  onDelete,
  onStale,
}: { 
  dayPunches: any[]; 
  userId: string;
  locationId: string;
  shiftDate: string;
  timezone: string;
  onSave: () => void; 
  onCancel: () => void;
  onDelete: () => void;
  /** Called with the latest punches when someone else changed this shift while the form was open. */
  onStale?: (freshPunches: any[]) => void;
}) {
  const sortedPunches = sortPunches(dayPunches);

  // Support multiple breaks
  type BreakEntry = EditBreakEntry;

  const formatTimeForEdit = (punch: any): string => formatPunchHHmm(punch, timezone);

  const initialShifts = buildEditShifts(dayPunches, timezone);
  const pairedIds = new Set(initialShifts.flatMap(s => s.punchIds));
  const unpairedPunches = sortedPunches.filter((p: any) => !pairedIds.has(p.id));
  const PUNCH_LABEL: Record<string, string> = {
    clock_in: 'Clock in', clock_out: 'Clock out', break_start: 'Break start', break_end: 'Break end',
  };

  const [shiftStates, setShiftStates] = useState<ShiftEditState[]>(
    initialShifts.map(s => ({
      clockInTime: formatTimeForEdit(s.clockIn) || '',
      clockOutTime: formatTimeForEdit(s.clockOut) || '',
      breaks: s.breaks,
      clockInId: s.clockIn?.id,
      clockOutId: s.clockOut?.id,
      shiftId: s.clockIn?.shift_id || s.clockOut?.shift_id || undefined,
      punchIds: s.punchIds,
    }))
  );
  const [saving, setSaving] = useState(false);
  // Break lines the manager removed: the ONLY break punches Save may delete.
  const [removedBreaks, setRemovedBreaks] = useState<EditBreakEntry[]>([]);
  const [deletingShiftIdx, setDeletingShiftIdx] = useState<number | null>(null);

  const updateShift = (idx: number, update: Partial<ShiftEditState>) => {
    setShiftStates(prev => prev.map((s, i) => i === idx ? { ...s, ...update } : s));
  };

  const handleRemovePunch = async (id: string) => {
    setSaving(true);
    try {
      const { error } = await supabase.functions.invoke('delete-time-punches', {
        body: { location_id: locationId, punch_ids: [id] },
      });
      if (error) { toast.error('Failed to remove punch'); return; }
      toast.success('Punch removed');
      onSave();
    } catch {
      toast.error('Failed to remove punch');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSingleShift = async (idx: number) => {
    const target = shiftStates[idx];
    if (target.punchIds.length === 0) {
      setShiftStates(prev => prev.filter((_, i) => i !== idx));
      setDeletingShiftIdx(null);
      return;
    }
    setSaving(true);
    try {
      const shift = shiftStates[idx];
      console.log('[EditShiftForm] Deleting shift:', { idx, punchIds: shift.punchIds, locationId });
      const { data, error } = await supabase.functions.invoke('delete-time-punches', {
        body: {
          location_id: locationId,
          punch_ids: shift.punchIds,
        },
      });
      console.log('[EditShiftForm] Delete response:', { data, error });
      if (error) {
        console.error('[EditShiftForm] Delete error:', error);
        toast.error('Failed to delete shift');
        return;
      }
      toast.success(`Shift #${idx + 1} deleted`);
      if (shiftStates.length === 1) {
        onSave();
      } else {
        setShiftStates(prev => prev.filter((_, i) => i !== idx));
        setDeletingShiftIdx(null);
      }
    } catch (err: any) {
      console.error('[EditShiftForm] Delete exception:', err);
      toast.error('Failed to delete shift');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const currentUserId = user?.id || null;
      const now = new Date().toISOString();
      const nowMs = Date.now();
      const byId = indexPunches(dayPunches);
      // Untouched fields resolve to the ORIGINAL tapped instant; edited ones to HH:mm on the shift's date.
      const at = (id: string | undefined, hhmm: string, date: string) => resolveIso(id, hhmm, date, byId, timezone);

      // Validate every shift before writing anything
      const ranges: { start: number; end: number; n: number }[] = [];
      for (let i = 0; i < shiftStates.length; i++) {
        const sh = shiftStates[i];
        if (!sh.clockInTime) continue;
        const base = shiftBaseDate(sh, byId, shiftDate, timezone);
        const inMs = new Date(at(sh.clockInId, sh.clockInTime, base)).getTime();
        let outMs = Infinity;
        if (sh.clockOutTime) {
          outMs = new Date(at(sh.clockOutId, sh.clockOutTime, rollDate(sh.clockOutTime, sh.clockInTime, base))).getTime();
          if (outMs <= inMs) {
            toast.error(`Shift #${i + 1}: clock out must be after clock in`);
            setSaving(false);
            return;
          }
        }
        ranges.push({ start: inMs, end: outMs, n: i + 1 });

        // Breaks must sit inside clock-in/out, end after they start, and be shorter than the shift.
        const breakProblem = validateShiftBreaks(
          {
            inMs,
            outMs: Number.isFinite(outMs) ? outMs : null,
            breaks: sh.breaks
              .filter((b) => b.startTime)
              .map((b) => ({
                startMs: new Date(at(b.id, b.startTime, rollDate(b.startTime, sh.clockInTime, base))).getTime(),
                endMs: b.endTime ? new Date(at(b.endId, b.endTime, rollDate(b.endTime, sh.clockInTime, base))).getTime() : null,
              })),
          },
          `Shift ${i + 1}`,
          timezone,
        );
        if (breakProblem) {
          toast.error(breakProblem, { duration: 8000 });
          setSaving(false);
          return;
        }
      }
      for (let i = 0; i < ranges.length; i++) {
        for (let j = i + 1; j < ranges.length; j++) {
          if (ranges[i].start < ranges[j].end && ranges[j].start < ranges[i].end) {
            toast.error(`Shift #${ranges[i].n} and Shift #${ranges[j].n} overlap`);
            setSaving(false);
            return;
          }
        }
      }

      // Only the punches the manager actually changed, added or removed.
      const breakRules = await fetchStoreBreakLengths(locationId); // this store's meal/rest lengths for new/changed break notes
      const plan = buildShiftSavePlan({ dayPunches, shiftStates, removedBreaks, shiftDate, timezone, locationId, breakRules });
      const LABEL: Record<string, string> = { clock_in: 'Clock in', clock_out: 'Clock out', break_start: 'Break start', break_end: 'Break end' };
      const tooLate = [...plan.inserts.map((i) => ({ t: i.punch_time, k: i.punch_type })),
        ...plan.updates.filter((u) => u.punch_time).map((u) => ({ t: u.punch_time!, k: byId.get(u.id)?.punch_type }))]
        .find((x) => new Date(x.t).getTime() > nowMs + 60_000); // 1 min buffer; UTC compare is timezone-safe
      if (tooLate) {
        toast.error(`${LABEL[tooLate.k] || 'Punch'} cannot be set in the future`);
        setSaving(false);
        return;
      }
      if (planIsEmpty(plan)) {
        toast.success('No changes to save');
        onSave();
        return;
      }

      // One database call: the "did this shift change?" check and every insert, update and
      // delete run in one transaction — a tablet tap during the save aborts it (STALE_SHIFT).
      const { error: saveError } = await supabase.rpc('save_shift_edits', {
        p_location_id: locationId,
        p_user_id: userId,
        p_expected: plan.expected as unknown as Json,
        p_window_from: plan.windowFrom as unknown as string,
        p_window_to: plan.windowTo as unknown as string,
        p_inserts: plan.inserts as unknown as Json,
        p_updates: plan.updates as unknown as Json,
        p_delete_ids: plan.deleteIds,
      });
      if (saveError) {
        if (String(saveError.message || '').includes('STALE_SHIFT') && dayPunches.length > 0) {
          // Someone (or the tablet) changed this shift: nothing was written. Reload and tell the manager.
          const { fresh } = await recheckSnapshot(userId, locationId, dayPunches);
          toast.error(STALE_SHIFT_MESSAGE, { duration: 8000 });
          onStale?.(fresh);
          return;
        }
        throw saveError;
      }

      toast.success('Shift updated');
      onSave();
    } catch (error) {
      console.error('[EditShiftForm] save failed', error);
      // Nothing was saved (the save is all-or-nothing): keep the dialog open with the manager's edits.
      toast.error(friendlyPunchError(error), { duration: 8000 });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col min-h-0 flex-1">
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain px-6 py-4 space-y-4">
      <div className="text-sm text-muted-foreground mb-2">
        {formatDateTimeInTimezone(parseDateStringInTimezone(shiftDate, timezone), timezone, {
          weekday: 'long', month: 'long', day: 'numeric', year: 'numeric',
        })}
      </div>
      {shiftStates.map((shift, idx) => (
        <ShiftCardFields
          key={idx}
          title={`Shift ${idx + 1}`}
          clockIn={shift.clockInTime}
          clockOut={shift.clockOutTime}
          onClockIn={(v) => updateShift(idx, { clockInTime: v })}
          onClockOut={(v) => updateShift(idx, { clockOutTime: v })}
          breaks={shift.breaks.map((b, i) => ({ key: `${b.id || 'new'}-${i}`, ...b, note: duplicateCount(b) > 0 ? `${duplicateCount(b)} duplicate break row${duplicateCount(b) === 1 ? '' : 's'}` : undefined }))}
          onBreakChange={(bIdx, patch) => updateShift(idx, { breaks: applyBreakPatch(shift.breaks, bIdx, patch) })}
          onBreakRemove={(bIdx) => {
            const gone = shift.breaks[bIdx];
            if (gone && (gone.id || gone.endId || duplicateCount(gone) > 0)) setRemovedBreaks((prev) => [...prev, gone]);
            updateShift(idx, { breaks: shift.breaks.filter((_, i) => i !== bIdx) });
          }}
          onAddBreak={() => updateShift(idx, { breaks: [...shift.breaks, { startTime: '', endTime: '', type: 'unpaid' }] })}
          addBreakDisabled={!shift.clockInTime}
          headerAction={
            <Button size="xs"
              type="button"
              variant="ghost"
              className="text-destructive hover:text-destructive px-2 text-xs"
              onClick={() => setDeletingShiftIdx(idx)}
              disabled={saving}
            >
              <Trash2 className="h-3.5 w-3.5 mr-1" />
              Delete
            </Button>
          }
        />
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={saving}
        onClick={() => setShiftStates(prev => [...prev, { clockInTime: '', clockOutTime: '', breaks: [], punchIds: [] }])}
      >
        Add shift
      </Button>

      {unpairedPunches.length > 0 && (
        <div className="p-3 border rounded-lg space-y-2">
          <div className="text-sm font-medium">Other punches this day (not part of a shift above)</div>
          {unpairedPunches.map((p: any) => (
            <div key={p.id} className="flex items-center justify-between gap-2 text-sm">
              <span>
                {PUNCH_LABEL[p.punch_type] || p.punch_type}{' '}
                <span className="tabular-nums text-muted-foreground">{formatTimeForEdit(p)}</span>
              </span>
              <Button size="xs"
                type="button"
                variant="ghost"
                className="text-destructive hover:text-destructive px-2 text-xs"
                onClick={() => handleRemovePunch(p.id)}
                disabled={saving}
              >
                Remove
              </Button>
            </div>
          ))}
        </div>
      )}

      {/* Delete single shift confirmation */}
      {deletingShiftIdx !== null && (
        <div className="p-3 border border-destructive/30 rounded-lg bg-destructive/5 space-y-2">
          <p className="text-sm font-medium text-destructive">Delete Shift #{deletingShiftIdx + 1}?</p>
          <p className="text-xs text-muted-foreground">This will remove all punch records for this shift only.</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setDeletingShiftIdx(null)} disabled={saving}>Cancel</Button>
            <Button size="sm" variant="destructive" onClick={() => handleDeleteSingleShift(deletingShiftIdx)} disabled={saving}>
              {saving ? 'Deleting...' : 'Delete'}
            </Button>
          </div>
        </div>
      )}

      </div>
      <div className="shrink-0 border-t px-6 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex justify-end gap-2">
        <Button variant="destructive" size="icon" onClick={onDelete} disabled={saving} className="shrink-0 mr-auto" aria-label="Delete All" title="Delete All">
          <Trash2 className="h-4 w-4" />
        </Button>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </div>
    </div>
  );
}
