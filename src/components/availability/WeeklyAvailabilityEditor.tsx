import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  DAY_KEYS,
  type DayAvailability,
  type DayKey,
  type UnavailableBlock,
  type WeeklyAvailability,
} from "@/types/availability";
import { DAY_LABELS, dayOf } from "@/lib/weeklyAvailabilityEditing";

/**
 * The per-weekday "can't work" grid, shared by weekly availability (profile preferences dialog) and
 * temporary availability blocks. One component, one data model (WeeklyAvailability from
 * @/types/availability): a day is either off all day (available: false) or available with zero or more
 * UNAVAILABLE windows ("Can't work"). Controlled: the parent owns the value.
 * Validation/cleaning helpers live in @/lib/weeklyAvailabilityEditing.
 */
interface WeeklyAvailabilityEditorProps {
  value: WeeklyAvailability;
  onChange: (next: WeeklyAvailability) => void;
}

export function WeeklyAvailabilityEditor({ value, onChange }: WeeklyAvailabilityEditorProps) {
  const setDay = (day: DayKey, next: DayAvailability) => onChange({ ...value, [day]: next });

  const handleDayToggle = (day: DayKey) => {
    const current = dayOf(value, day);
    setDay(day, current.available ? { available: false, blocks: [] } : { available: true, blocks: [] });
  };

  const setBlocks = (day: DayKey, blocks: UnavailableBlock[]) => setDay(day, { available: true, blocks });

  const addBlock = (day: DayKey) => {
    const blocks = [...(dayOf(value, day).blocks ?? [])];
    blocks.push({ start: "", end: "" });
    setBlocks(day, blocks);
  };

  const removeBlock = (day: DayKey, index: number) => {
    const blocks = [...(dayOf(value, day).blocks ?? [])];
    blocks.splice(index, 1);
    setBlocks(day, blocks);
  };

  const updateBlock = (day: DayKey, index: number, field: "start" | "end", fieldValue: string) => {
    const blocks = [...(dayOf(value, day).blocks ?? [])];
    blocks[index] = { ...blocks[index], [field]: fieldValue };
    setBlocks(day, blocks);
  };

  return (
    <div className="space-y-2">
      {DAY_KEYS.map((key) => {
        const dayAvail = dayOf(value, key);
        const blocks = dayAvail.blocks ?? [];
        return (
          <div
            key={key}
            className={`rounded-lg border p-3 space-y-2 transition-colors ${
              dayAvail.available
                ? "bg-primary/5 border-primary/20"
                : "bg-muted/30 border-border"
            }`}
          >
            <div className="flex items-center gap-3">
              <Switch
                checked={dayAvail.available}
                onCheckedChange={() => handleDayToggle(key)}
              />
              <span
                className={`w-10 font-medium text-sm ${
                  !dayAvail.available ? "text-muted-foreground" : ""
                }`}
              >
                {DAY_LABELS[key]}
              </span>

              {dayAvail.available ? (
                <div className="flex-1 flex items-center justify-between gap-2">
                  <span className="text-xs text-muted-foreground">
                    {blocks.length === 0
                      ? "Available all day"
                      : `${blocks.length} unavailable ${blocks.length === 1 ? "block" : "blocks"}`}
                  </span>
                  <Button size="xs"
                    type="button"
                    variant="ghost"
                    className="px-2 text-xs"
                    onClick={() => addBlock(key)}
                  >
                    <Plus className="h-3.5 w-3.5 mr-1" />
                    Can't work
                  </Button>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground italic">
                  Unavailable all day
                </span>
              )}
            </div>

            {dayAvail.available && blocks.length > 0 && (
              <div className="space-y-2 pl-[3.25rem]">
                {blocks.map((block, index) => (
                  <div key={index} className="flex items-center gap-2">
                    <Input
                      type="time"
                      value={block.start ?? ""}
                      onChange={(e) => updateBlock(key, index, "start", e.target.value)}
                      className="h-8 text-xs flex-1"
                      aria-label={`${DAY_LABELS[key]} unavailable start`}
                    />
                    <span className="text-muted-foreground text-xs">to</span>
                    <Input
                      type="time"
                      value={block.end ?? ""}
                      onChange={(e) => updateBlock(key, index, "end", e.target.value)}
                      className="h-8 text-xs flex-1"
                      aria-label={`${DAY_LABELS[key]} unavailable end`}
                    />
                    <Button size="icon-sm"
                      type="button"
                      variant="ghost"
                      className="flex-shrink-0 text-muted-foreground"
                      onClick={() => removeBlock(key, index)}
                      aria-label="Remove block"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
