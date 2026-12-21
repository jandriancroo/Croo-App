import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { splitAfterStoreChange, splitError, type SplitRow } from '@/lib/salarySplit';
import type { EmployeeSalaryRow } from '@/hooks/useEmployeeSalary';
import { SalarySplitEditor } from './SalarySplitEditor';

export type SalaryStoreDecision = { kind: 'keep' } | { kind: 'split'; rows: SplitRow[] } | { kind: 'end' };

export interface SalaryStoreChangeDialogProps {
  open: boolean;
  personName: string;
  salary: EmployeeSalaryRow;
  /** Store ids being added to / removed from the profile in this save. */
  added: string[];
  removed: string[];
  /** Stores the person will be assigned to after the save ({ id, name }). */
  keptStores: { id: string; name: string }[];
  storeName: (id: string) => string;
  /** First day the change applies (store "today", or the salary's start if it hasn't started yet). */
  changeDate: string;
  /** Viewer may change salary (admin / org admin on the wage ladder). Otherwise this is an FYI. */
  canManage: boolean;
  busy?: boolean;
  onCancel: () => void;
  onDecide: (decision: SalaryStoreDecision) => void;
}

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const list = (names: string[]) => names.join(', ');

/**
 * Profile save with a store added or removed while the person is salaried (RC-123 v2):
 * add the new store to the split? / re-divide what's left after a removal (or end the salary).
 * The change starts on changeDate; earlier days keep what was booked (server: a new dated salary period).
 */
export function SalaryStoreChangeDialog(props: SalaryStoreChangeDialogProps) {
  const { open, personName, salary, added, removed, keptStores, storeName, changeDate, canManage, busy, onCancel, onDecide } = props;
  const splitIds = useMemo(() => salary.splits.map((s) => s.location_id), [salary.splits]);
  const removedFromSplit = removed.filter((id) => splitIds.includes(id));
  const mustRedivide = removedFromSplit.length > 0;
  const [rows, setRows] = useState<SplitRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRows(splitAfterStoreChange(splitIds, added, removed, keptStores.map((s) => s.id)));
    setError(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    const msg = splitError(rows);
    if (msg) { setError(msg); return; }
    onDecide({ kind: 'split', rows });
  };

  const title = mustRedivide ? 'Update salary split' : `Add ${list(added.map(storeName))} to the salary split?`;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onCancel(); }}>
      <AppDialogContent>
        <AppDialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {personName} is on salary ({money(Number(salary.weekly_salary))}/week).{' '}
            {mustRedivide
              ? `${list(removedFromSplit.map(storeName))} ${removedFromSplit.length === 1 ? 'is' : 'are'} coming off their profile, so ${removedFromSplit.length === 1 ? 'its' : 'their'} share ends from ${changeDate}.`
              : `${list(added.map(storeName))} ${added.length === 1 ? 'is' : 'are'} being added to their profile.`}
            {' '}Days before {changeDate} keep what was booked.
          </DialogDescription>
        </AppDialogHeader>
        <AppDialogBody>
        {canManage ? (
          <div className="py-2 space-y-2">
            {keptStores.length === 0 ? (
              <p className="text-sm text-muted-foreground">They have no stores left, so the salary can only end.</p>
            ) : (
              <SalarySplitEditor stores={keptStores} rows={rows} onChange={(r) => { setRows(r); setError(null); }} weekly={Number(salary.weekly_salary)} disabled={busy} />
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          </div>
        ) : (
          <p className="py-2 text-sm text-muted-foreground" data-testid="salary-admin-needed">
            An admin needs to update the salary split. Until then the salary keeps booking the way it does now.
          </p>
        )}
        </AppDialogBody>
        <AppDialogFooter className="gap-2">
          <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
          {!canManage ? (
            <Button onClick={() => onDecide({ kind: 'keep' })} disabled={busy}>Save profile</Button>
          ) : (
            <>
              {mustRedivide
                ? <Button variant="outline" onClick={() => onDecide({ kind: 'end' })} disabled={busy}>End salary</Button>
                : <Button variant="outline" onClick={() => onDecide({ kind: 'keep' })} disabled={busy}>Keep current split</Button>}
              {keptStores.length > 0 && (
                <Button onClick={save} disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Save split</Button>
              )}
            </>
          )}
        </AppDialogFooter>
      </AppDialogContent>
    </Dialog>
  );
}
