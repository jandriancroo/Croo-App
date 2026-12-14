// One row of the merged Themes list on Punch clock settings (mock-up v4).
// Picture left, name + details line, per-theme timing (Always Active / Scheduled), Active indicator,
// edit and delete. Saving is done by the page; this component only reports what the admin picked.
import { useState } from "react";
import { format } from "date-fns";
import { Calendar as CalendarIcon, Check, Edit, Image as ImageIcon, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  draftFromTheme,
  endFromDuration,
  shortDate,
  themeDetailsLabel,
  themeTiming,
  type ScheduleDraft,
  type ScheduleDuration,
} from "@/lib/punchClockSettings";

export interface ThemeRowTheme {
  id: string;
  name: string;
  background_urls: string[];
  start_at: string | null;
  end_at: string | null;
}

interface Props {
  theme: ThemeRowTheme;
  active: boolean;
  timezone: string;
  busy?: boolean;
  onSelect: () => void;
  onAlways: () => void;
  /** Called when the admin taps Scheduled; return false to keep the picker closed. */
  canSchedule: () => boolean;
  /** Save the schedule; resolve true when it saved (closes the picker). */
  onSaveSchedule: (draft: ScheduleDraft) => Promise<boolean>;
  onEdit: () => void;
  onDelete: () => void;
}

const ymd = (d: Date) => format(d, "yyyy-MM-dd");
const fromYmd = (s: string): Date | undefined => {
  const [y, m, d] = s.split("-").map(Number);
  return y && m && d ? new Date(y, m - 1, d) : undefined;
};

export function PunchClockThemeRow({ theme, active, timezone, busy, onSelect, onAlways, canSchedule, onSaveSchedule, onEdit, onDelete }: Props) {
  const timing = themeTiming(theme);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ScheduleDraft>(() => draftFromTheme(theme, timezone));
  const [duration, setDuration] = useState<ScheduleDuration>("custom");
  const [saving, setSaving] = useState(false);
  const slides = theme.background_urls.filter(Boolean).length;

  const openPicker = (next: boolean) => {
    if (next) {
      if (!canSchedule()) return;
      setDraft(draftFromTheme(theme, timezone));
      setDuration("custom");
    }
    setOpen(next);
  };

  const applyDuration = (d: ScheduleDuration, base: ScheduleDraft) => {
    const end = endFromDuration(base.startDate, base.startTime, d);
    return end ? { ...base, endDate: end.date, endTime: end.time } : base;
  };

  const save = async () => {
    setSaving(true);
    try {
      if (await onSaveSchedule(draft)) setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={active}
      data-testid={`theme-row-${theme.id}`}
      onClick={() => !busy && onSelect()}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          if (!busy) onSelect();
        }
      }}
      className={cn(
        "flex flex-wrap items-center gap-3 p-3 rounded-lg border-2 bg-card cursor-pointer transition-colors",
        active ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/50",
      )}
    >
      {/* Picture + name/details */}
      <div className="flex items-center gap-3 flex-1 min-w-[12rem]">
        {theme.background_urls[0] ? (
          <div className="w-20 h-12 rounded bg-cover bg-center flex-shrink-0" style={{ backgroundImage: `url(${theme.background_urls[0]})` }} />
        ) : (
          <div className="w-20 h-12 rounded bg-muted flex items-center justify-center flex-shrink-0">
            <ImageIcon className="h-4 w-4 text-muted-foreground" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium truncate">{theme.name}</span>
            {active && (
              <span data-testid="active-badge" className="text-xs px-2 py-0.5 rounded-full text-white bg-green-500 inline-flex items-center gap-1">
                <Check className="h-3 w-3" />
                Active
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground" data-testid="theme-details">
            {themeDetailsLabel(theme, timezone)}
            {slides > 1 ? ` · ${slides} slides` : ""}
          </p>
        </div>
      </div>

      {/* Timing + actions */}
      <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end" onClick={stop}>
        <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label={`Timing for ${theme.name}`}>
          <button
            type="button"
            disabled={busy}
            aria-pressed={timing === "always"}
            onClick={() => timing !== "always" && onAlways()}
            className={cn(
              "px-3 py-1.5 rounded-md text-xs font-semibold transition-colors",
              timing === "always" ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-background/60",
            )}
          >
            Always Active
          </button>
          <Popover open={open} onOpenChange={openPicker}>
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={busy}
                aria-pressed={timing === "scheduled"}
                className={cn(
                  "px-3 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors",
                  timing === "scheduled" ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-background/60",
                )}
              >
                <CalendarIcon className="h-3.5 w-3.5" />
                Scheduled
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-auto p-0" onClick={stop} onKeyDown={stop} data-testid="schedule-popover">
              <div className="p-3 pb-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Start date</p>
                {draft.startDate && (
                  <p className="text-sm font-medium inline-flex items-center gap-1.5 mt-1" data-testid="schedule-start-label">
                    <CalendarIcon className="h-4 w-4" />
                    {shortDate(draft.startDate)}
                  </p>
                )}
              </div>
              <Calendar
                mode="single"
                selected={fromYmd(draft.startDate)}
                defaultMonth={fromYmd(draft.startDate)}
                onSelect={(d) => {
                  if (!d) return;
                  setDraft((prev) => applyDuration(duration, { ...prev, startDate: ymd(d) }));
                }}
                initialFocus
              />
              <div className="px-3 pb-3 space-y-3 w-[18rem]">
                <div className="space-y-1">
                  <Label className="text-xs" htmlFor={`start-time-${theme.id}`}>Start time</Label>
                  <Input
                    id={`start-time-${theme.id}`}
                    type="time"
                    value={draft.startTime}
                    onChange={(e) => setDraft((prev) => applyDuration(duration, { ...prev, startTime: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Ends</Label>
                  <Select
                    value={duration}
                    onValueChange={(v) => {
                      const d = v as ScheduleDuration;
                      setDuration(d);
                      setDraft((prev) => applyDuration(d, prev));
                    }}
                  >
                    <SelectTrigger aria-label="Schedule length"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="24h">Next 24 hours</SelectItem>
                      <SelectItem value="3d">Next 3 days</SelectItem>
                      <SelectItem value="5d">Next 5 days</SelectItem>
                      <SelectItem value="custom">Custom end date</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs" htmlFor={`end-date-${theme.id}`}>End date</Label>
                    <Input
                      id={`end-date-${theme.id}`}
                      type="date"
                      value={draft.endDate}
                      onChange={(e) => { setDuration("custom"); setDraft((prev) => ({ ...prev, endDate: e.target.value })); }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs" htmlFor={`end-time-${theme.id}`}>End time</Label>
                    <Input
                      id={`end-time-${theme.id}`}
                      type="time"
                      value={draft.endTime}
                      onChange={(e) => { setDuration("custom"); setDraft((prev) => ({ ...prev, endTime: e.target.value })); }}
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
                  <Button size="sm" onClick={save} disabled={saving || !draft.startDate || !draft.endDate}>
                    {saving ? "Saving..." : "Save schedule"}
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex gap-1">
          <Button size="icon-sm" variant="ghost" aria-label={`Edit ${theme.name}`} onClick={onEdit}>
            <Edit className="h-4 w-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" aria-label={`Delete ${theme.name}`} onClick={onDelete}>
            <Trash2 className="h-4 w-4 text-destructive" />
          </Button>
        </div>
      </div>
    </div>
  );
}
