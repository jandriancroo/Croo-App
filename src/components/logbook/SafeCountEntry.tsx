import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogHeader } from "@/components/ui/app-dialog";
import { Badge } from "@/components/ui/badge";
import { Eye, Sun, Moon, CheckCircle2, Banknote } from "lucide-react";
import { cn } from "@/lib/utils";
import { SafeCountData } from "@/components/logbook/SafeCountForm";
import { formatInStoreTimezone } from "@/utils/timezoneUtils";

export type { SafeCountData };

interface SafeCountEntryProps {
  /** Duo: 'inline' = details only (no Details button), 'tags' = compact summary for list rows. */
  mode?: 'card' | 'inline' | 'tags';
  data: SafeCountData;
  createdAt: string;
  bankRunCompleted?: boolean;
  safeTarget?: number;
  /** Store timezone (location_settings.timezone). Missing → viewer's zone. */
  timezone?: string | null;
}

const formatCurrency = (value: number) => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(value);
};

// Helper to get $1 bill count (handles both "$1" and "$1 Bill" keys)
function getOnesBillCount(data: SafeCountData): number {
  return data.counts?.['$1 Bill'] || data.counts?.['$1'] || 0;
}

// Helper to check if a safe count needs a bank run (< $30 in $1 bills)
export function checkNeedsBankRun(data: SafeCountData): boolean {
  const onesCount = getOnesBillCount(data);
  return onesCount < 30;
}

// Helper to check if AM safe count shows bank run was completed (> $100 in $1 bills)
// This is only meaningful when previous night's PM had needsBankRun
export function checkBankRunCompleted(data: SafeCountData): boolean {
  const onesCount = getOnesBillCount(data);
  return onesCount > 100;
}

export function SafeCountEntry({ data, createdAt, bankRunCompleted, safeTarget = 300, mode = 'card', timezone }: SafeCountEntryProps) {
  const [open, setOpen] = useState(false);
  
  // Check if safe count needs bank run (< $30 in $1 bills)
  const needsBankRun = checkNeedsBankRun(data);

  const details = (<>
            
            <div className="space-y-4">
              <div className="text-sm text-muted-foreground">
                Entered at {formatInStoreTimezone(createdAt, 'h:mm a', timezone)} on {formatInStoreTimezone(createdAt, 'MMM d, yyyy', timezone)}
              </div>
              
              {/* Loose counts */}
              <div className="space-y-2">
                <div className="font-medium text-sm">Loose Count</div>
                <div className="grid grid-cols-2 gap-1 text-sm">
                  {Object.entries(data.counts || {}).map(([denom, count]) => (
                    count > 0 && (
                      <div key={denom} className="contents">
                        <div className="text-muted-foreground">{denom}</div>
                        <div className="text-right">{count}</div>
                      </div>
                    )
                  ))}
                </div>
              </div>

              {/* Rolls - only show if there are any */}
              {data.rolls && Object.values(data.rolls).some(v => v > 0) && (
                <div className="space-y-2">
                  <div className="font-medium text-sm">Coin Rolls</div>
                  <div className="grid grid-cols-2 gap-1 text-sm">
                    {Object.entries(data.rolls).map(([denom, count]) => (
                      count > 0 && (
                        <div key={`roll-${denom}`} className="contents">
                          <div className="text-muted-foreground">{denom} Rolls</div>
                          <div className="text-right">{count}</div>
                        </div>
                      )
                    ))}
                  </div>
                </div>
              )}
              
              <div className="border-t pt-3 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Safe Total:</span>
                  <span className="font-semibold text-green-600 flex items-center gap-1">
                    <CheckCircle2 className="h-4 w-4" />
                    {formatCurrency(data.totalSafe)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Target:</span>
                  <span className="font-medium">{formatCurrency(safeTarget)}</span>
                </div>
              </div>
            </div>
          </>);
  if (mode === 'inline') return <div className="space-y-4">{details}</div>;

  return (
    <div className="space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Badge 
            className={cn(
              "text-xs",
              data.shift === 'AM' 
                ? "bg-amber-100 text-amber-900 border-amber-300" 
                : "bg-indigo-900 text-indigo-100 border-indigo-700"
            )}
          >
            {data.shift === 'AM' ? <Sun className="h-3 w-3 mr-1" /> : <Moon className="h-3 w-3 mr-1" />}
            {data.shift}
          </Badge>
          <div className="flex items-center gap-1 text-sm">
            <CheckCircle2 className="h-4 w-4 text-green-600" />
            <span className="font-medium">{formatCurrency(data.totalSafe)}</span>
          </div>
          {/* Bank Run Completed - only shows on AM when previous night PM needed run AND current AM has > $100 */}
          {data.shift === 'AM' && bankRunCompleted && (
            <Badge className="text-xs bg-green-100 text-green-800 border-green-300">
              <Banknote className="h-3 w-3 mr-1" />
              Bank Run Completed
            </Badge>
          )}
          {/* Bank Run Needed - shows on ANY shift (AM or PM) when < $30 in $1 bills, but not on AM if completed */}
          {needsBankRun && !(data.shift === 'AM' && bankRunCompleted) && (
            <Badge variant="destructive" className="text-xs">
              Bank Run Needed
            </Badge>
          )}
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
                Safe Count Details
                <Badge 
                  className={cn(
                    "text-xs",
                    data.shift === 'AM' 
                      ? "bg-amber-100 text-amber-900 border-amber-300" 
                      : "bg-indigo-900 text-indigo-100 border-indigo-700"
                  )}
                >
                  {data.shift === 'AM' ? <Sun className="h-3 w-3 mr-1" /> : <Moon className="h-3 w-3 mr-1" />}
                  {data.shift}
                </Badge>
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

export function parseSafeCountData(valueText: string): SafeCountData | null {
  try {
    const data = JSON.parse(valueText);
    // Check if it's safe count data by looking for the shift field
    if (data && data.shift && (data.shift === 'AM' || data.shift === 'PM')) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}
