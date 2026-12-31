import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useQueryClient } from '@tanstack/react-query';
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Checkbox } from '@/components/ui/checkbox';
import { Loader2 } from 'lucide-react';
import { salaryRpc } from '@/lib/salaryRpc';
import { useToast } from '@/hooks/use-toast';
import { useEmployeeSalary } from '@/hooks/useEmployeeSalary';
import { salaryFormError, shiftDate, yearlyFromWeekly } from '@/lib/salaryLabor';
import { evenSplit, fromServerSplits, splitError, toRpcSplits, type SplitRow } from '@/lib/salarySplit';
import { SalarySplitEditor } from './SalarySplitEditor';

type PayType = 'hourly' | 'salary';

export interface EditWageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: { id: string; full_name: string | null } | null;
  /** Today (yyyy-mm-dd) — salary start and the switch back to hourly are today forward only. */
  today: string;
  /** Stores the viewer can see ({ id, name }); filtered to the person's own stores for "Book to store". */
  locations: { id: string; name: string }[];
  defaultLocationId?: string | null;
  hourly: {
    wage: string; setWage: (v: string) => void;
    effectiveDate: string; setEffectiveDate: (v: string) => void;
    notes: string; setNotes: (v: string) => void;
    /** Existing hourly save (wage_history + profile). Closes the dialog itself on success. */
    onSave: () => void | Promise<void>;
  };
  onCancel: () => void;
  /** Called after a salary save so lists refresh. */
  onSaved?: () => void;
}

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/**
 * Team -> Edit Wage. Hourly (unchanged) or Salary (RC-123): weekly salary, start date (today forward only),
 * and the store it books to -- or "Split between stores" (v2) with shares that total exactly 100%.
 * A raise or split change starts on its start date; earlier days keep what was booked (server: one dated period
 * per change). All salary labor math is on the server (public._salary_labor_for_date).
 */
export function EditWageDialog({ open, onOpenChange, user, today, locations, defaultLocationId, hourly, onCancel, onSaved }: EditWageDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: salaryInfo, isLoading } = useEmployeeSalary(user?.id, today, open);
  const current = salaryInfo?.current ?? null;
  const stores = useMemo(() => {
    const ids = new Set(salaryInfo?.storeIds ?? []);
    return locations.filter((l) => ids.has(l.id));
  }, [locations, salaryInfo?.storeIds]);

  const [payType, setPayType] = useState<PayType>('hourly');
  const [weekly, setWeekly] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [splitOn, setSplitOn] = useState(false);
  const [splitRows, setSplitRows] = useState<SplitRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // #10: earliest start the server allows for the stores this salary books to. A first-time salary may
  // start on the first day of the current pay period while that period is open; otherwise today.
  const boundsStores = (splitOn ? splitRows.map((r) => r.location_id) : [locationId]).filter((id): id is string => !!id);
  const boundsKey = [...boundsStores].sort().join(',');
  const { data: bounds } = useQuery({
    queryKey: ['salary-start-bounds', user?.id ?? null, boundsKey, today],
    enabled: open && !!user?.id && boundsStores.length > 0,
    staleTime: 30 * 1000,
    queryFn: async () => {
      const { data, error: rpcError } = await salaryRpc('salary_start_bounds', { _user_id: user!.id, _location_ids: boundsStores });
      if (rpcError || !data) return null;
      return data as { earliest: string | null; first_time: boolean; period_open: boolean; today: string | null };
    },
  });
  const earliestStart = bounds?.earliest && bounds.earliest < today ? bounds.earliest : today;
  const canBackdate = earliestStart < today;
  const earliestLabel = new Date(`${earliestStart}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

  // Reset whenever the dialog opens for someone (or their salary finishes loading).
  useEffect(() => {
    if (!open) return;
    setPayType(current ? 'salary' : 'hourly');
    setWeekly(current ? String(current.weekly_salary) : '');
    setStartDate(current && current.effective_from > today ? current.effective_from : today);
    const multi = !!current && current.splits.length > 1;
    setSplitOn(multi);
    setSplitRows(multi ? fromServerSplits(current!.splits) : []);
    setError(null);
  }, [open, user?.id, current?.id, today]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const pick = current?.location_id
      ?? (defaultLocationId && stores.some((s) => s.id === defaultLocationId) ? defaultLocationId : null)
      ?? stores[0]?.id ?? null;
    setLocationId(pick);
  }, [open, current?.location_id, defaultLocationId, stores]);

  const weeklyNum = Number(weekly);
  const wantedSplits = splitOn ? splitRows : (locationId ? [{ location_id: locationId, percentage: '100' }] : []);
  const sameSplit = !!current && JSON.stringify(fromServerSplits(current.splits).map((s) => [s.location_id, s.percentage]).sort())
    === JSON.stringify(wantedSplits.map((s) => [s.location_id, s.percentage]).sort());
  const unchangedSalary = !!current && Number(current.weekly_salary) === weeklyNum && sameSplit
    && startDate <= (current.effective_from > today ? current.effective_from : today);

  const toggleSplit = (on: boolean) => {
    setSplitOn(on);
    setError(null);
    if (on) setSplitRows(evenSplit(stores.map((s) => s.id))); // default: even across every store they work at
  };

  const saveSalary = async () => {
    if (!user) return;
    const msg = salaryFormError({ weekly, startDate, today, locationId: splitOn ? 'split' : locationId, earliestStart })
      ?? (splitOn ? splitError(splitRows) : null);
    if (msg) { setError(msg); return; }
    if (unchangedSalary) { onOpenChange(false); return; }
    setSaving(true); setError(null);
    const { error: rpcError } = await salaryRpc('save_employee_salary', {
      _user_id: user.id, _weekly_salary: Math.round(weeklyNum * 100) / 100, _effective_from: startDate,
      _splits: toRpcSplits(wantedSplits),
    });
    setSaving(false);
    if (rpcError) { setError(rpcError.message || 'Could not save the salary'); return; }
    toast({ title: 'Salary saved', description: `${money(weeklyNum)}/week from ${startDate}` });
    queryClient.invalidateQueries({ queryKey: ['employee-salary'] });
    queryClient.invalidateQueries({ queryKey: ['salary-labor'] });
    onSaved?.();
    onOpenChange(false);
  };

  const saveHourly = async () => {
    if (!user) return;
    if (current) {
      // Back to hourly: salary stops the day before the hourly start (today forward only).
      if (!hourly.effectiveDate || hourly.effectiveDate < today) {
        setError('Hourly start date must be today or later when switching from salary');
        return;
      }
      setSaving(true); setError(null);
      const { error: endError } = await salaryRpc('end_employee_salary', {
        _user_id: user.id, _last_day: shiftDate(hourly.effectiveDate, -1),
      });
      setSaving(false);
      if (endError) { setError(endError.message || 'Could not end the salary'); return; }
      queryClient.invalidateQueries({ queryKey: ['employee-salary'] });
      queryClient.invalidateQueries({ queryKey: ['salary-labor'] });
    }
    await hourly.onSave();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <AppDialogContent>
        <AppDialogHeader>
          <DialogTitle>{payType === 'salary' ? 'Update Salary' : 'Update Hourly Wage'}</DialogTitle>
          <DialogDescription>
            {payType === 'salary'
              ? `Set a weekly salary for ${user?.full_name ?? 'this person'}. It counts as labor every day the store is open.`
              : `Set a new hourly wage with an effective date for ${user?.full_name ?? 'this person'}`}
          </DialogDescription>
        </AppDialogHeader>
        <AppDialogBody>
        <div className="space-y-4 py-4">
          <SegmentedControl<PayType>
            aria-label="Pay type"
            fullWidth
            value={payType}
            onValueChange={(v) => { setPayType(v); setError(null); }}
            options={[{ value: 'hourly', label: 'Hourly' }, { value: 'salary', label: 'Salary' }]}
          />
          {isLoading && (
            <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading pay…</div>
          )}

          {payType === 'hourly' ? (
            <>
              {current && (
                <p className="text-sm text-muted-foreground" data-testid="salary-ends-note">
                  Currently on salary ({money(Number(current.weekly_salary))}/week). Saving hourly ends the salary the day before the effective date.
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor="wage-input">Hourly Wage ($)</Label>
                <Input id="wage-input" type="number" step="0.01" min="0" value={hourly.wage} onChange={(e) => hourly.setWage(e.target.value)} placeholder="15.00" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wage-date">Effective Date</Label>
                <Input id="wage-date" type="date" min={current ? today : undefined} value={hourly.effectiveDate} onChange={(e) => hourly.setEffectiveDate(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="wage-notes">Internal Notes (Optional)</Label>
                <Textarea id="wage-notes" placeholder="Reason for wage change (admin/manager only)..." value={hourly.notes} onChange={(e) => hourly.setNotes(e.target.value)} className="min-h-[80px]" />
                <p className="text-xs text-muted-foreground">Only visible to admins and managers</p>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="salary-weekly">Weekly Salary ($)</Label>
                <Input id="salary-weekly" type="number" inputMode="decimal" step="0.01" min="0" value={weekly} onChange={(e) => setWeekly(e.target.value)} placeholder="1057.69" />
                {weeklyNum > 0 && (
                  <p className="text-xs text-muted-foreground" data-testid="salary-yearly">About {money(yearlyFromWeekly(weeklyNum))}/year</p>
                )}
              </div>
              <div className="space-y-2">
                <Label htmlFor="salary-start">Start Date</Label>
                <Input id="salary-start" type="date" min={earliestStart} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                {canBackdate ? (
                  <p className="text-xs text-muted-foreground" data-testid="salary-earliest">
                    Earliest allowed date: {earliestLabel} (start of the current open pay period). Earlier days' labor updates when you save.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground" data-testid="salary-earliest">
                    Earliest allowed date: {earliestLabel} (today). Past labor never changes.
                  </p>
                )}
              </div>
              {stores.length > 1 && (
                <label htmlFor="salary-split-toggle" className="flex items-center gap-2 min-h-11 text-sm text-foreground cursor-pointer">
                  <Checkbox id="salary-split-toggle" checked={splitOn} onCheckedChange={(c) => toggleSplit(!!c)} />
                  <span>Split between stores<span className="block text-xs text-muted-foreground">Shares must add up to exactly 100%.</span></span>
                </label>
              )}
              {splitOn ? (
                <SalarySplitEditor stores={stores} rows={splitRows} onChange={(r) => { setSplitRows(r); setError(null); }} weekly={weeklyNum} />
              ) : (
                <div className="space-y-2">
                  <Label htmlFor="salary-store">Book to store</Label>
                  {stores.length === 0 && !isLoading ? (
                    <p className="text-sm text-muted-foreground">Assign this person to a store first.</p>
                  ) : (
                    <Select value={locationId ?? ''} onValueChange={setLocationId}>
                      <SelectTrigger id="salary-store" aria-label="Book to store"><SelectValue placeholder="Pick a store" /></SelectTrigger>
                      <SelectContent>
                        {stores.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  )}
                  {stores.length > 1 && <p className="text-xs text-muted-foreground">100% of the salary books to this store.</p>}
                </div>
              )}
              {current && <p className="text-xs text-muted-foreground">Changes start on the start date; earlier days keep what was booked.</p>}
            </>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        </AppDialogBody>
        <AppDialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={saving}>Cancel</Button>
          {payType === 'salary'
            ? <Button onClick={saveSalary} disabled={saving || isLoading}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Save Salary</Button>
            : <Button onClick={saveHourly} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Save Wage</Button>}
        </AppDialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
