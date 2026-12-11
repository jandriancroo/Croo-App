import { useState } from 'react';
import { format, parseISO } from 'date-fns';
import { CalendarIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { supabase } from '@/integrations/supabase/client';
import { useInvalidateStoreClosures, useStoreClosures } from '@/hooks/useStoreClosures';
import { HOLIDAY_KEYS, holidayDate, holidayLabel, holidayRule, type HolidayKey } from '@/lib/storeClosures';

/**
 * Store Settings → Closures (RC-110). Separate from Blackout Dates (blackout = no time off;
 * closure = store closed). Saves each change right away (own tables from migration 0143).
 * Before 0143 is applied it shows a short note and no controls.
 */
export function StoreClosuresSection({ locationId }: { locationId: string }) {
  const { closures, isLoading } = useStoreClosures(locationId);
  const invalidate = useInvalidateStoreClosures();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const db = supabase as any;
  const year = new Date().getFullYear();

  const run = async (fn: () => Promise<{ error: any }>, ok: string) => {
    setBusy(true);
    try {
      const { error } = await fn();
      if (error) throw error;
      toast.success(ok);
    } catch (e: any) {
      toast.error(e?.message ? `Couldn't save: ${e.message}` : "Couldn't save closure");
    } finally {
      setBusy(false);
      invalidate(locationId);
    }
  };

  const toggleHoliday = (key: HolidayKey, on: boolean) =>
    run(
      () => on
        ? db.from('location_holiday_closures').insert({ location_id: locationId, holiday_key: key })
        : db.from('location_holiday_closures').delete().eq('location_id', locationId).eq('holiday_key', key),
      on ? `${holidayLabel(key)} marked closed` : `${holidayLabel(key)} removed`,
    );

  const addDate = (d: Date | undefined) => {
    if (!d) return;
    setPickerOpen(false);
    const closure_date = format(d, 'yyyy-MM-dd');
    if (closures.oneOff.some((c) => c.closure_date === closure_date)) {
      toast.info('That date is already a closure');
      return;
    }
    const label = note.trim().slice(0, 60) || null;
    void run(
      () => db.from('location_closures').insert({ location_id: locationId, closure_date, label }),
      `Closed ${format(d, 'MMM d, yyyy')}`,
    ).then(() => setNote(''));
  };

  const removeDate = (closure_date: string) =>
    run(
      () => db.from('location_closures').delete().eq('location_id', locationId).eq('closure_date', closure_date),
      'Closure removed',
    );

  return (
    <div className="border-t pt-6 space-y-3" data-testid="store-closures-section">
      <Label className="text-base font-semibold">Closures</Label>
      <p className="text-sm text-muted-foreground">
        Full-day store closures. Closed days are grayed out on the schedule (managers can still add shifts or punches) and skipped by salaried labor. Not the same as Blackout Dates, which only block time-off requests.
      </p>

      {closures.tableMissing ? (
        <p className="text-sm text-muted-foreground italic">Closures aren't turned on yet for this app version.</p>
      ) : (
        <>
          <div className="space-y-2">
            <Label className="text-sm font-medium">Repeating holidays</Label>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {HOLIDAY_KEYS.map((key) => {
                const checked = closures.holidayKeys.includes(key);
                const id = `closure-holiday-${key}`;
                return (
                  <label key={key} htmlFor={id} className="flex items-start gap-2 rounded-lg bg-muted/30 p-2 cursor-pointer">
                    <Checkbox
                      id={id}
                      checked={checked}
                      disabled={busy || isLoading}
                      onCheckedChange={(v) => toggleHoliday(key, v === true)}
                      className="mt-0.5"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium">{holidayLabel(key)}</span>
                      <span className="block text-xs text-muted-foreground">
                        {holidayRule(key)} · {format(parseISO(holidayDate(key, year)), 'MMM d, yyyy')} · {format(parseISO(holidayDate(key, year + 1)), 'MMM d, yyyy')}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-sm font-medium">One-off closure dates</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={note}
                maxLength={60}
                placeholder="Note (optional), e.g. Remodel"
                onChange={(e) => setNote(e.target.value)}
                className="sm:flex-1"
              />
              <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
                <PopoverTrigger asChild>
                  <Button variant="outline" disabled={busy || isLoading} className="justify-start">
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    Add Closure Date
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar mode="single" onSelect={addDate} />
                </PopoverContent>
              </Popover>
            </div>
            {closures.oneOff.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {closures.oneOff.map((c) => (
                  <div key={c.closure_date} className="flex items-center gap-1 bg-muted px-3 py-1 rounded-md">
                    <span className="text-sm">
                      {format(parseISO(c.closure_date), 'MMM d, yyyy')}
                      {c.label ? <span className="text-muted-foreground"> · {c.label}</span> : null}
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove closure ${c.closure_date}`}
                      disabled={busy}
                      onClick={() => removeDate(c.closure_date)}
                      className="[&_svg]:size-auto"
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
