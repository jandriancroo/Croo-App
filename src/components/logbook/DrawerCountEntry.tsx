import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";
import { Eye, ShieldCheck } from "lucide-react";
import { COIN_ROLLS, rollCountFor } from "@/lib/coinRolls";
import { formatInStoreTimezone } from "@/utils/timezoneUtils";

interface DrawerCountData {
  counts: Record<string, number>;
  /** Coin rolls by coin name. Missing on counts saved before rolls existed. Untrusted: sanitized on read. */
  rolls?: Record<string, number>;
  expectedDeposit: number;
  totalDrawer: number;
  actualDeposit: number;
  variance: number;
  removalSuggestions: { denomination: string; count: number; value: number }[];
  priorPullsTotal?: number;
  priorPulls?: { amount: number; time: string; createdBy?: string }[];
  /** No expected cash figure was available — variance is not meaningful. */
  expectedUnavailable?: boolean;
  expectedSource?: "pos_live" | "pos_cache" | "manual" | "none";
  /** Set when the deposit for this day was audited during Bank Deposit. */
  audit?: {
    countedAmount: number;
    variance: number;
    auditedAt: string;
    auditedByName?: string;
  };
  /** Audited amount becomes the authoritative deposit for reporting. */
  auditedDeposit?: number;
  auditedVariance?: number;
}

interface DrawerCountEntryProps {
  /** Duo: 'inline' = details only (no Details button), 'tags' = compact summary for list rows. */
  mode?: 'card' | 'inline' | 'tags';
  data: DrawerCountData;
  createdAt: string;
  drawerBank?: number;
  createdByName?: string;
  /** Store timezone (location_settings.timezone). Missing → viewer's zone. */
  timezone?: string | null;
}

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(value);
};

export function DrawerCountEntry({ data, createdAt, drawerBank = 200, createdByName, mode = 'card', timezone }: DrawerCountEntryProps) {
  const [open, setOpen] = useState(false);

  const audit = data.audit;
  // Once audited, the counted amount is the number of record.
  const effectiveDeposit = audit ? audit.countedAmount : data.actualDeposit;
  const effectiveVariance = audit
    ? (data.auditedVariance ?? data.variance + (audit.countedAmount - data.actualDeposit))
    : data.variance;

  // An expected figure of 0 means the POS never reported one. Reporting the whole
  // drawer as OVER in that case is wrong, so show it as not calculated.
  const expectedKnown = !data.expectedUnavailable && (data.expectedDeposit ?? 0) > 0;

  const varianceColor = effectiveVariance > 0
    ? 'text-green-600'
    : effectiveVariance < 0
      ? 'text-red-600'
      : 'text-muted-foreground';

  const varianceLabel = effectiveVariance > 0
    ? 'OVER'
    : effectiveVariance < 0
      ? 'UNDER'
      : 'EXACT';


  const hasPriorPulls = (data.priorPullsTotal ?? 0) > 0;
  const countTime = formatInStoreTimezone(createdAt, 'h:mm a', timezone);

  const details = (<>
            
            <div className="space-y-4">
              <div className="text-sm text-muted-foreground">
                Entered at {formatInStoreTimezone(createdAt, 'h:mm a', timezone)} on {formatInStoreTimezone(createdAt, 'MMM d, yyyy', timezone)}
              </div>
              
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="font-medium">Denomination</div>
                <div className="font-medium text-right">Count</div>
                {Object.entries(data.counts || {}).map(([denom, count]) => (
                  count > 0 && (
                    <>
                      <div key={`${denom}-label`} className="text-muted-foreground">{denom}</div>
                      <div key={`${denom}-count`} className="text-right">{count}</div>
                    </>
                  )
                ))}
              </div>

              {/* Coin rolls - only shown when at least one roll is above zero (old counts have none) */}
              {COIN_ROLLS.some((coin) => rollCountFor(data.rolls, coin.name) > 0) && (
                <div className="space-y-2">
                  <div className="font-medium text-sm">Coin Rolls</div>
                  <div className="grid grid-cols-2 gap-1 text-sm">
                    {COIN_ROLLS.map((coin) => {
                      const rollCount = rollCountFor(data.rolls, coin.name);
                      return rollCount > 0 && (
                        <div key={`roll-${coin.name}`} className="contents">
                          <div className="text-muted-foreground">{coin.name} Rolls</div>
                          <div className="text-right">{rollCount}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              
              <div className="border-t pt-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Drawer:</span>
                  <span className="font-medium">{formatCurrency(data.totalDrawer)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Drawer Bank:</span>
                  <span className="font-medium">{formatCurrency(drawerBank)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Actual Deposit:</span>
                  <span className="font-medium">{formatCurrency(data.actualDeposit)}</span>
                </div>
              </div>
              
              {data.removalSuggestions && data.removalSuggestions.length > 0 && (
                <div className="border-t pt-3">
                  <div className="font-medium mb-2">Remove from Drawer:</div>
                  <div className="space-y-1 text-sm">
                    {data.removalSuggestions.map((suggestion, idx) => (
                      <div key={idx} className="flex justify-between text-muted-foreground">
                        <span>{suggestion.count}x {suggestion.denomination}</span>
                        <span>{formatCurrency(suggestion.value)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {(data.priorPullsTotal != null && data.priorPullsTotal > 0) && (() => {
                const pulls = [
                  ...((data.priorPulls && data.priorPulls.length > 0
                    ? data.priorPulls
                    : [{ amount: data.priorPullsTotal, time: "", createdBy: undefined }]) as {
                    amount: number; time: string; createdBy?: string;
                  }[]),
                  { amount: data.actualDeposit, time: createdAt, createdBy: createdByName, isCurrent: true } as any,
                ];
                return (
                  <div className="border-t pt-3">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                      Cash Handled Today
                    </div>
                    <div className="rounded-lg border bg-muted/40 divide-y">
                      {pulls.map((pull, idx) => (
                        <div key={idx} className="flex items-start justify-between gap-3 px-3 py-2">
                          <div className="min-w-0">
                            <div className="text-sm font-medium">
                              Pull #{idx + 1}
                              {pull.isCurrent && (
                                <span className="ml-1.5 text-[10px] uppercase tracking-wide text-primary">this count</span>
                              )}
                            </div>
                            <div className="text-xs text-muted-foreground truncate">
                              {pull.time ? formatInStoreTimezone(pull.time, 'h:mm a', timezone) : 'Earlier today'}
                              {pull.createdBy ? ` · ${pull.createdBy}` : ''}
                            </div>
                          </div>
                          <span className="text-sm font-semibold tabular-nums shrink-0">
                            {idx > 0 && '+ '}{formatCurrency(pull.amount)}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between px-3 py-2.5 bg-muted/70">
                        <span className="text-sm font-semibold">Total Cash Handled</span>
                        <span className="text-base font-bold tabular-nums">
                          {formatCurrency(data.actualDeposit + data.priorPullsTotal)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}



              {audit && (
                <div className="border-t pt-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-destructive mb-2 flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5" /> Audit Details
                  </div>
                  <div className="rounded-lg border border-destructive/30 bg-destructive/5 divide-y divide-destructive/20 text-sm">
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Original count</span>
                      <span className="line-through tabular-nums">{formatCurrency(data.actualDeposit)}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Audited amount</span>
                      <span className="font-semibold text-destructive tabular-nums">{formatCurrency(audit.countedAmount)}</span>
                    </div>
                    <div className="flex justify-between px-3 py-2">
                      <span className="text-muted-foreground">Difference</span>
                      <span className="font-semibold tabular-nums">
                        {audit.variance > 0 ? '+' : ''}{formatCurrency(audit.variance)}
                      </span>
                    </div>
                    <div className="flex justify-between px-3 py-2 text-xs text-muted-foreground">
                      <span>{audit.auditedByName || 'Auditor'}</span>
                      <span>{formatInStoreTimezone(audit.auditedAt, 'MMM d, h:mm a', timezone)}</span>
                    </div>
                  </div>
                </div>
              )}

              <div className="border-t pt-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground text-sm">Expected (from POS):</span>
                  <span className="font-medium">
                    {expectedKnown ? formatCurrency(data.expectedDeposit) : 'Not reported'}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Variance{audit ? ' (audited)' : ''}:</span>
                  {expectedKnown ? (
                    <span className={`font-bold ${varianceColor}`}>
                      {varianceLabel} {formatCurrency(Math.abs(effectiveVariance))}
                    </span>
                  ) : (
                    <span className="font-medium text-muted-foreground">Not calculated</span>
                  )}
                </div>
                {!expectedKnown && (
                  <p className="text-xs text-muted-foreground">
                    The POS didn't report expected cash for this count, so no over/short was
                    calculated. Reopen the count to enter the expected amount.
                  </p>
                )}
              </div>
            </div>
          </>);
  if (mode === 'inline') return <div className="space-y-4">{details}</div>;
  if (mode === 'tags') return (
    <div className="flex items-center gap-2 flex-wrap text-xs">
      {audit && <span className="font-medium text-destructive">Audited</span>}
      <span className="font-semibold">{formatCurrency(hasPriorPulls ? effectiveDeposit + (data.priorPullsTotal || 0) : effectiveDeposit)}</span>
      {expectedKnown ? <span className={`font-semibold ${varianceColor}`}>{varianceLabel} {formatCurrency(Math.abs(effectiveVariance))}</span> : <span className="text-muted-foreground">Not calculated</span>}
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Time label */}
      <div className="text-xs text-muted-foreground">{countTime}</div>
      {audit && (
        <div className="flex items-center gap-1.5 rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1 text-[11px] font-medium text-destructive">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>
            Audited at deposit · {formatCurrency(audit.countedAmount)}
            {audit.variance !== 0 && ` (${audit.variance > 0 ? '+' : ''}${formatCurrency(audit.variance)})`}
            {audit.auditedByName ? ` · ${audit.auditedByName}` : ''}
          </span>
        </div>
      )}
      {/* Mobile: Stack vertically, Desktop: inline */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm flex-1">
          <div className="flex justify-between sm:block">
            <span className="text-muted-foreground">Expected:</span>
            <span className="font-medium ml-2 sm:ml-1">
              {expectedKnown ? formatCurrency(data.expectedDeposit) : 'Not reported'}
            </span>
          </div>
          <div className="flex justify-between sm:block">
            <span className="text-muted-foreground">{hasPriorPulls ? 'Total Handled:' : 'Actual:'}</span>
            <span className="font-medium ml-2 sm:ml-1">
              {audit && (
                <span className="line-through text-muted-foreground mr-1.5">
                  {formatCurrency(hasPriorPulls ? data.actualDeposit + (data.priorPullsTotal || 0) : data.actualDeposit)}
                </span>
              )}
              <span className={audit ? 'text-destructive font-semibold' : ''}>
                {formatCurrency(hasPriorPulls ? effectiveDeposit + (data.priorPullsTotal || 0) : effectiveDeposit)}
              </span>
            </span>
          </div>
          <div className="flex justify-between sm:block">
            <span className="text-muted-foreground">Variance:</span>
            {expectedKnown ? (
              <span className={`font-semibold ml-2 sm:ml-1 ${varianceColor}`}>
                {varianceLabel} {formatCurrency(Math.abs(effectiveVariance))}
              </span>
            ) : (
              <span className="font-medium ml-2 sm:ml-1 text-muted-foreground">
                Not calculated
              </span>
            )}
          </div>
        </div>
        
        {mode === 'card' && <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm" className="w-full sm:w-auto">
              <Eye className="h-4 w-4 mr-1" />
              Details
            </Button>
          </DialogTrigger>
          <AppDialogContent className="max-w-md">
            <AppDialogHeader>
              <DialogTitle>Drawer Count Details</DialogTitle>
            </AppDialogHeader>
            <AppDialogBody>
            {details}
            </AppDialogBody>
          </AppDialogContent>
        </Dialog>}
      </div>
    </div>
  );
}

export function parseDrawerCountData(valueText: string): DrawerCountData | null {
  try {
    return JSON.parse(valueText);
  } catch {
    return null;
  }
}
