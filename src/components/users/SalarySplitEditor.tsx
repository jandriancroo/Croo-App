import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { autoFillSplit, evenSplit, fromTenths, splitError, splitTotalTenths, type SplitRow } from '@/lib/salarySplit';

export interface SalarySplitEditorProps {
  /** Every store the person is assigned to (in display order). */
  stores: { id: string; name: string }[];
  rows: SplitRow[];
  onChange: (rows: SplitRow[]) => void;
  disabled?: boolean;
  /** Optional weekly salary, to show each store's dollars per week. */
  weekly?: number;
}

const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/**
 * "Split between stores" editor (Edit Wage + the store-change prompt). Tick the stores the salary books to,
 * type a share on one and the others fill in so the total stays exactly 100%. Math: src/lib/salarySplit.ts.
 */
export function SalarySplitEditor({ stores, rows, onChange, disabled, weekly }: SalarySplitEditorProps) {
  const byId = new Map(rows.map((r) => [r.location_id, r]));
  const total = splitTotalTenths(rows);
  const problem = splitError(rows);

  const toggle = (id: string, on: boolean) => {
    const ids = stores.map((s) => s.id).filter((sid) => (sid === id ? on : byId.has(sid)));
    onChange(evenSplit(ids));
  };

  return (
    <div className="space-y-1" data-testid="salary-split-editor">
      {stores.map((store) => {
        const row = byId.get(store.id);
        const pct = row ? Number(row.percentage) : 0;
        return (
          <div key={store.id} className="flex items-center justify-between gap-2 min-h-11">
            <label htmlFor={`split-${store.id}`} className="flex flex-1 items-center gap-2 min-h-11 text-sm text-foreground cursor-pointer">
              <Checkbox id={`split-${store.id}`} aria-label={`Split salary to ${store.name}`} checked={!!row} disabled={disabled}
                onCheckedChange={(checked) => toggle(store.id, !!checked)} />
              <span>
                {store.name}
                {row && weekly && weekly > 0 && Number.isFinite(pct) && (
                  <span className="block text-xs text-muted-foreground">{money(Math.round(weekly * pct) / 100)}/week</span>
                )}
              </span>
            </label>
            <div className={cn('flex items-center gap-1', !row && 'opacity-50')}>
              <Input aria-label={`${store.name} share (%)`} inputMode="decimal" className="w-20 text-right" disabled={disabled || !row}
                value={row?.percentage ?? ''} placeholder="0"
                onChange={(e) => onChange(autoFillSplit(rows, store.id, e.target.value.replace(',', '.')))} />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
          </div>
        );
      })}
      <div className="flex items-center justify-between border-t pt-2 text-sm">
        <span className="text-muted-foreground">Total</span>
        <span data-testid="salary-split-total" className={cn('font-medium', problem ? 'text-destructive' : 'text-foreground')}>
          {total == null ? '—' : `${fromTenths(total)}%`}
        </span>
      </div>
      {problem && rows.length > 0 && <p className="text-xs text-destructive" data-testid="salary-split-error">{problem}</p>}
    </div>
  );
}
