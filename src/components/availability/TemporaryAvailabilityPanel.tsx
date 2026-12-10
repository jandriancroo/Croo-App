import { useState } from "react";
import { getTodayInPST } from "@/utils/dateUtils";
import { CalendarOff, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { WeeklyAvailabilityEditor } from "./WeeklyAvailabilityEditor";
import { DEFAULT_WEEKLY_AVAILABILITY } from "@/types/availability";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useTemporaryAvailabilityBlocks } from "@/hooks/useTemporaryAvailability";
import {
  TEMP_BLOCK_NAME_MAX,
  blockTiming,
  countActiveAndUpcoming,
  formatBlockRange,
  formatBlockWindows,
  normalizeBlockWindows,
  temporaryBlockSaveError,
  validateTemporaryBlock,
  type TemporaryAvailabilityBlock,
  type TemporaryBlockDraft,
} from "@/lib/temporaryAvailability";

/** Same "today" the schedule grid uses (Pacific). */
export const todayIso = () => getTodayInPST();

/** Badge number for the "Temporary availability" tab: active + upcoming blocks. */
export function useTemporaryAvailabilityCount(userId?: string | null, today: string = todayIso()) {
  const { blocks } = useTemporaryAvailabilityBlocks(userId);
  return countActiveAndUpcoming(blocks, today);
}

const EMPTY_DRAFT: TemporaryBlockDraft = { name: "", start_date: "", end_date: "", weekly_windows: null };
const freshWindows = () => structuredClone(DEFAULT_WEEKLY_AVAILABILITY);

const TIMING_LABEL = { active: "Now", upcoming: "Upcoming", past: "Past" } as const;
const TIMING_CLASS = {
  active: "bg-[hsl(var(--warning-soft))] text-[hsl(var(--warning))]",
  upcoming: "bg-primary/10 text-primary",
  past: "bg-muted text-muted-foreground",
} as const;

interface TemporaryAvailabilityPanelProps {
  userId: string;
  /** Show add / edit / delete. The database (RLS) still decides; this only hides controls. */
  canEdit: boolean;
  today?: string;
}

/**
 * Named, dated stretches when someone can't work (Spring Break, Summer Break...). Full dates with
 * the year, no overlaps. Saves straight away (separate from the weekly availability Save button).
 */
export function TemporaryAvailabilityPanel({ userId, canEdit, today = todayIso() }: TemporaryAvailabilityPanelProps) {
  const { blocks, unavailable, loading, saveBlock, deleteBlock, saving } = useTemporaryAvailabilityBlocks(userId);
  const [draft, setDraft] = useState<TemporaryBlockDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<TemporaryAvailabilityBlock | null>(null);

  const startAdd = () => { setDraft({ ...EMPTY_DRAFT }); setFormError(null); };
  const startEdit = (b: TemporaryAvailabilityBlock) => {
    setDraft({ id: b.id, name: b.name, start_date: b.start_date, end_date: b.end_date, weekly_windows: normalizeBlockWindows(b.weekly_windows) });
    setFormError(null);
  };
  const cancel = () => { setDraft(null); setFormError(null); };

  const submit = async () => {
    if (!draft) return;
    const problem = validateTemporaryBlock(draft, blocks);
    if (problem) { setFormError(problem); return; }
    try {
      await saveBlock(draft);
      toast.success(draft.id ? "Block updated" : "Block added");
      cancel();
    } catch (error) {
      setFormError(temporaryBlockSaveError(error as { code?: string; message?: string }));
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await deleteBlock(toDelete.id);
      toast.success("Block deleted");
    } catch (error) {
      toast.error(temporaryBlockSaveError(error as { code?: string; message?: string }));
    } finally {
      setToDelete(null);
    }
  };

  if (loading) {
    return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  }
  if (unavailable) {
    return <p className="text-sm text-muted-foreground py-4">Temporary availability isn't switched on yet.</p>;
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        Dates they <span className="font-medium">can't work</span>, like Spring Break. Shows on the schedule like time off.
        {canEdit && " Add days or hours if it's not every full day. Blocks save right away."}
      </p>

      {blocks.length === 0 && !draft && (
        <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">No temporary blocks</div>
      )}

      <ul className="space-y-2" aria-label="Temporary availability blocks">
        {blocks.map((b) => {
          const timing = blockTiming(b, today);
          if (draft?.id === b.id) return null;
          return (
            <li key={b.id} className="flex items-center gap-3 rounded-lg border p-3">
              <CalendarOff className="h-4 w-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{b.name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${TIMING_CLASS[timing]}`}>{TIMING_LABEL[timing]}</span>
                </div>
                <div className="text-xs text-muted-foreground">{formatBlockRange(b.start_date, b.end_date)}</div>
                {formatBlockWindows(b.weekly_windows) && (
                  <div className="text-xs text-muted-foreground" data-testid="temp-block-windows">{formatBlockWindows(b.weekly_windows)}</div>
                )}
              </div>
              {canEdit && (
                <div className="flex shrink-0 items-center">
                  <Button size="icon-sm" variant="ghost" type="button" aria-label={`Edit ${b.name}`} onClick={() => startEdit(b)} disabled={saving}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon-sm" variant="ghost" type="button" className="text-muted-foreground" aria-label={`Delete ${b.name}`} onClick={() => setToDelete(b)} disabled={saving}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {canEdit && draft && (
        <div className="space-y-3 rounded-lg border bg-primary/5 p-3" data-testid="temp-block-form">
          <div className="space-y-1.5">
            <Label htmlFor="temp-block-name" className="text-xs text-muted-foreground">Name</Label>
            <Input id="temp-block-name" value={draft.name} maxLength={TEMP_BLOCK_NAME_MAX} placeholder="Spring Break" className="h-9"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="temp-block-start" className="text-xs text-muted-foreground">Start date</Label>
              <Input id="temp-block-start" type="date" min="2000-01-01" max="2099-12-31" value={draft.start_date} className="h-9"
                onChange={(e) => setDraft({ ...draft, start_date: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="temp-block-end" className="text-xs text-muted-foreground">End date</Label>
              <Input id="temp-block-end" type="date" min={draft.start_date || "2000-01-01"} max="2099-12-31" value={draft.end_date} className="h-9"
                onChange={(e) => setDraft({ ...draft, end_date: e.target.value })} />
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Switch id="temp-block-partial" checked={!!draft.weekly_windows}
              onCheckedChange={(on) => setDraft({ ...draft, weekly_windows: on ? freshWindows() : null })} />
            <Label htmlFor="temp-block-partial" className="text-sm">Only certain days or hours</Label>
          </div>
          {draft.weekly_windows ? (
            <div className="space-y-2" data-testid="temp-block-windows-editor">
              <p className="text-xs text-muted-foreground">
                Within these dates: turn a day off if they can't work at all, or add the times they
                <span className="font-medium"> can't work</span>. Days left as available aren't blocked.
              </p>
              <WeeklyAvailabilityEditor value={draft.weekly_windows} onChange={(w) => setDraft({ ...draft, weekly_windows: w })} />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">Off: every full day from start to end is blocked.</p>
          )}
          {formError && <p role="alert" className="text-xs font-medium text-destructive">{formError}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="outline" type="button" onClick={cancel} disabled={saving}>Cancel</Button>
            <Button size="sm" type="button" onClick={submit} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}
              {draft.id ? "Save block" : "Add block"}
            </Button>
          </div>
        </div>
      )}

      {canEdit && !draft && (
        <Button size="sm" variant="outline" type="button" className="w-full" onClick={startAdd}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Add block
        </Button>
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {toDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && formatBlockRange(toDelete.start_date, toDelete.end_date)} will show as available on the schedule again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
