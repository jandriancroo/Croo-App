import { supabase } from "@/integrations/supabase/client";

export type UndoKind = "event" | "task" | "catering";

/**
 * Undo a completion that is still crossed out on today's Dash.
 * The database function checks who may undo and that it is still today in the store's time zone,
 * and returns true only when a row really changed (RLS-style silent no-ops come back as false).
 */
export async function undoDashQuickTask(kind: UndoKind, id: string): Promise<boolean> {
  const { data, error } = await (supabase.rpc as unknown as (
    fn: string,
    args: { _kind: UndoKind; _id: string },
  ) => Promise<{ data: unknown; error: unknown }>)("undo_dash_quick_task", { _kind: kind, _id: id });
  if (error) {
    console.error("Error undoing completion:", error);
    return false;
  }
  return data === true;
}

/** Regular quick tasks that undo must never reopen: signatures, schedule approvals, audits, alarms. */
export function canUndoRegularTask(task: { write_up_id?: string | null; schedule_id?: string | null; audit_id?: string | null; task_style?: string | null } | null | undefined): boolean {
  if (!task) return false;
  return !task.write_up_id && !task.schedule_id && !task.audit_id && task.task_style !== "alarm";
}

export const UNDO_OK_MESSAGE = "Marked not done";
export const UNDO_FAIL_MESSAGE = "Couldn't undo this. Only the person who checked it, or a shift manager or above at this store, can undo it today.";
