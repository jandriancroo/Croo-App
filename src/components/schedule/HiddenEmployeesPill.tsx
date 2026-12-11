import { useState } from "react";
import { Eye } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface HiddenEmployeeEntry {
  id: string;
  name: string;
}

interface HiddenEmployeesPillProps {
  employees: HiddenEmployeeEntry[];
  onShow: (employeeId: string) => void;
  onShowAll: () => void;
}

/**
 * RC-115: compact "{count} hidden" pill on the Schedule toolbar. Only rendered when at least one
 * employee is hidden for the current store + week. Opens a list to show one or all of them again.
 */
export function HiddenEmployeesPill({ employees, onShow, onShowAll }: HiddenEmployeesPillProps) {
  const [open, setOpen] = useState(false);
  if (employees.length === 0) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground whitespace-nowrap flex-shrink-0"
          aria-label={`${employees.length} hidden this week. Show hidden employees`}
          title="Employees hidden from your view this week"
          data-testid="hidden-employees-pill"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden />
          {employees.length} hidden
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 p-2" data-testid="hidden-employees-list">
        <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Hidden this week (only you)
        </div>
        <ul className="max-h-64 overflow-y-auto">
          {employees.map((e) => (
            <li key={e.id} className="flex items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-muted/50">
              <span className="text-sm truncate">{e.name}</span>
              <button
                type="button"
                onClick={() => {
                  onShow(e.id);
                  if (employees.length <= 1) setOpen(false);
                }}
                className="text-xs font-semibold text-[#2f8b9d] hover:underline underline-offset-2"
                aria-label={`Show ${e.name}`}
                data-testid={`show-hidden-${e.id}`}
              >
                Show
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-1 border-t pt-1.5 px-2 flex justify-end">
          <button
            type="button"
            onClick={() => {
              onShowAll();
              setOpen(false);
            }}
            className="text-xs font-semibold text-[#2f8b9d] hover:underline underline-offset-2"
            data-testid="show-all-hidden"
          >
            Show all
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
