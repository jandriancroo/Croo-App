import { useState } from "react";
import { format } from "date-fns";
import { Building2, Eye, Image as ImageIcon, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";
import { getBankVerificationUrl } from "./BankVerificationPhoto";

export type { BankDepositData } from "./BankDepositForm";
import type { BankDepositData, BankDepositDayAudit } from "./BankDepositForm";
import { formatInStoreTimezone } from "@/utils/timezoneUtils";

function VerificationPhotoLink({ path, label }: { path: string; label: string }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState<string | null>(null);

  const handleOpen = async (next: boolean) => {
    setOpen(next);
    if (next && !url) setUrl(await getBankVerificationUrl(path));
  };

  return (
    <Dialog open={open} onOpenChange={handleOpen}>
      <DialogTrigger asChild>
        <Button size="icon-sm" variant="ghost" className="" aria-label={label}>
          <ImageIcon className="h-3.5 w-3.5 text-teal-600" />
        </Button>
      </DialogTrigger>
      <AppDialogContent className="max-w-lg">
        <AppDialogHeader>
          <DialogTitle>{label}</DialogTitle>
        </AppDialogHeader>
        <AppDialogBody>
        {url ? <img src={url} alt={label} className="w-full rounded-lg" /> : null}
        </AppDialogBody>
      </AppDialogContent>
    </Dialog>
  );
}


export function parseBankDepositData(valueText: string): BankDepositData | null {
  try {
    const data = JSON.parse(valueText);
    // Check if this is bank deposit data by checking for required fields
    if (data.startDate && data.endDate && data.totalAmount !== undefined) {
      return data as BankDepositData;
    }
    return null;
  } catch {
    return null;
  }
}

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(value);
};

interface BankDepositEntryProps {
  /** Duo: 'inline' = details only (no Details button), 'tags' = compact summary for list rows. */
  mode?: 'card' | 'inline' | 'tags';
  data: BankDepositData;
  createdAt: string;
  /** Store timezone (location_settings.timezone). Missing → viewer's zone. */
  timezone?: string | null;
}

export function BankDepositEntry({ data, createdAt, mode = 'card', timezone }: BankDepositEntryProps) {
  const [open, setOpen] = useState(false);

  // Prefer day-level data (slip + audit apply once per day). Fall back to the
  // legacy one-item-per-day entries[] shape for deposits saved before 2026-09-23.
  const dayRows: Array<{
    key: string;
    entryDate: string;
    amount: number;
    slipPath?: string;
    audit?: BankDepositDayAudit;
    pulls?: number;
  }> = data.days?.length
    ? data.days.map((d) => ({
        key: d.entryDate,
        entryDate: d.entryDate,
        amount: d.depositAmount,
        slipPath: d.slipPath,
        audit: d.audit,
        pulls: d.entryIds?.length,
      }))
    : (data.entries || []).map((e, idx) => ({
        key: e.entryId || String(idx),
        entryDate: e.entryDate,
        amount: e.depositAmount,
        slipPath: e.slipPath,
        audit: e.audit,
      }));


  const details = (<>
            
            <div className="space-y-4">
              <div className="text-sm text-muted-foreground">
                Entered at {formatInStoreTimezone(createdAt, 'h:mm a', timezone)} on {formatInStoreTimezone(createdAt, 'MMM d, yyyy', timezone)}
              </div>
              
              {/* Date range */}
              <div className="bg-muted/50 rounded-lg p-3">
                <div className="text-sm font-medium mb-1">Deposit Period</div>
                <div className="text-sm text-muted-foreground">
                  {format(new Date(data.startDate + 'T12:00:00'), 'EEEE, MMM d')} – {format(new Date(data.endDate + 'T12:00:00'), 'EEEE, MMM d, yyyy')}
                </div>
              </div>
              
              {/* Individual days breakdown */}
              <div className="space-y-2">
                <div className="font-medium text-sm">Daily Breakdown</div>
                <div className="space-y-1">
                  {dayRows.map((row) => (
                    <div key={row.key} className="space-y-0.5">
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-muted-foreground flex items-center gap-1">
                          {format(new Date(row.entryDate + 'T12:00:00'), 'EEE, MMM d')}
                          {row.pulls && row.pulls > 1 ? (
                            <span className="text-[11px]">({row.pulls} pulls)</span>
                          ) : null}
                          {row.slipPath && (
                            <VerificationPhotoLink
                              path={row.slipPath}
                              label={`Deposit slip — ${format(new Date(row.entryDate + 'T12:00:00'), 'MMM d')}`}
                            />
                          )}
                        </span>
                        <span className="font-medium tabular-nums">{formatCurrency(row.amount)}</span>
                      </div>
                      {row.audit && (
                        <div className={`flex items-center gap-1 text-[11px] ${row.audit.variance === 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          <ShieldCheck className="h-3 w-3" />
                          <span>
                            Audited {formatCurrency(row.audit.countedAmount)}
                            {row.audit.variance !== 0 && ` · ${row.audit.variance > 0 ? '+' : ''}${formatCurrency(row.audit.variance)}`}
                            {row.audit.auditedByName ? ` · ${row.audit.auditedByName}` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              
              {/* Totals */}
              <div className="border-t pt-3 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Bills:</span>
                  <span className="font-medium">{formatCurrency(data.totalDollars)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Coins:</span>
                  <span className="font-medium">{formatCurrency(data.totalChange)}</span>
                </div>
                <div className="flex justify-between items-center pt-2 border-t">
                  <span className="font-medium flex items-center gap-1">
                    Total Deposit:
                    {data.receiptPath && (
                      <VerificationPhotoLink path={data.receiptPath} label="Bank receipt" />
                    )}
                  </span>
                  <span className="font-bold text-teal-600 dark:text-teal-400 text-lg">
                    {formatCurrency(data.totalAmount)}
                  </span>
                </div>
              </div>

              
              {/* Notes */}
              {data.notes && (
                <div className="border-t pt-3">
                  <div className="font-medium text-sm mb-1">Notes</div>
                  <p className="text-sm text-muted-foreground italic">{data.notes}</p>
                </div>
              )}
            </div>
          </>);
  if (mode === 'inline') return <div className="space-y-4">{details}</div>;

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-sm">
            <Building2 className="h-4 w-4 text-teal-500" />
            <span className="font-medium text-teal-600 dark:text-teal-400">
              {formatCurrency(data.totalAmount)}
            </span>
          </div>
          <Badge variant="secondary" className="text-xs">
            {data.daysIncluded} day{data.daysIncluded !== 1 ? 's' : ''}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {format(new Date(data.startDate + 'T12:00:00'), 'MMM d')} - {format(new Date(data.endDate + 'T12:00:00'), 'MMM d')}
          </span>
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
              <DialogTitle className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-teal-500" />
                Bank Deposit Details
              </DialogTitle>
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
