// Cross-store flag on the desktop schedule grid (Ryan, Dec 15 2026, Jordan's mockup).
// Same hatched-cell look as time off. Two taps like time off: 1st tap = details card,
// 2nd tap = Smart Tap shift-template menu (schedule anyway). Clicks inside the card never
// reach the cell / Smart Tap trigger (same guard as quick approve).

import { createContext, useContext } from "react";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { MapPin } from "lucide-react";
import { timeOffHatch } from "./availabilityVisuals";
import { flagLabel, shortClock, type CrossLocationFlag } from "@/hooks/useCrossLocationFlags";

export const CrossLocationFlagsContext = createContext<CrossLocationFlag[]>([]);
export const useCrossLocationFlagsContext = () => useContext(CrossLocationFlagsContext);

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
const STOP_CELL_TAP = { onClick: stop, onPointerDown: stop, onMouseDown: stop, onTouchStart: stop, onTouchEnd: stop };

export function CrossLocationFlagBox({
  flag, index, compact, open, smartTapOpen, setOpen, setSmartTapOpen, canSmartTap,
}: {
  flag: CrossLocationFlag;
  index: number;
  compact: boolean;
  open: boolean;
  smartTapOpen: boolean;
  setOpen: (open: boolean) => void;
  setSmartTapOpen: (open: boolean) => void;
  canSmartTap: boolean;
}) {
  const pending = !flag.is_published;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          data-crossloc-box
          data-crossloc-index={index}
          onClick={(e) => {
            e.stopPropagation();
            if (smartTapOpen) {
              setSmartTapOpen(false);
              setOpen(true);
            } else if (!open) {
              setOpen(true);
            } else {
              setOpen(false);
              if (canSmartTap) setSmartTapOpen(true);
            }
          }}
          className={`${compact ? "min-h-[22px] rounded-none" : "min-h-[34px] rounded"} w-full px-1 py-0.5 flex flex-col justify-center items-center bg-muted/50 relative text-[10px] cursor-pointer hover:bg-muted/70 transition-colors`}
          style={{ background: timeOffHatch(compact) }}
        >
          <div className="text-[10px] text-muted-foreground font-medium text-center leading-tight">
            {flagLabel(flag)}
            {pending && compact && <span className="text-amber-600 dark:text-amber-500 font-semibold"> · PENDING</span>}
          </div>
          {!compact && pending && (
            <div className="text-[9px] font-semibold text-amber-600 dark:text-amber-500 uppercase tracking-wide">PENDING</div>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent
        className="w-64 p-3"
        side="top"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => {
          const t = e.target as HTMLElement;
          if (t.closest?.("[data-crossloc-box]")) e.preventDefault();
        }}
        {...STOP_CELL_TAP}
      >
        <div className="space-y-2" data-crossloc-card>
          <div className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm font-medium">{flag.location_name}</span>
            {pending ? (
              <span className="ml-auto text-xs font-medium px-2 py-0.5 rounded-full bg-[hsl(var(--warning-soft))] text-[hsl(var(--warning))]">Pending</span>
            ) : (
              <span className="ml-auto text-xs font-medium px-2 py-0.5 rounded-full bg-[hsl(var(--success-soft))] text-[hsl(var(--success))]">Published</span>
            )}
          </div>
          <div className="text-sm text-muted-foreground">
            Shift {shortClock(flag.start_time)} – {shortClock(flag.end_time)}
          </div>
          {canSmartTap && <div className="pt-2 border-t border-border text-[11px] text-muted-foreground">Tap again to schedule anyway</div>}
        </div>
      </PopoverContent>
    </Popover>
  );
}
