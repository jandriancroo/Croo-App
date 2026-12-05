import type { TheoActions } from "../_shared/theoActions.ts";

// Background / orb calls can look things up, but never preview or change them.
// The grants come from theoActionsAt, so this list cannot exceed the caller's app access.
export function offeredActionReadTools(granted: TheoActions): string[] {
  const readsOn = granted.create_task || granted.cover_shift || granted.add_shift ||
    granted.delete_shift || granted.swap_shift || granted.change_shift ||
    granted.create_event || granted.send_message || granted.clock_punch ||
    granted.quick_nudge || granted.post_announcement;
  if (!readsOn) return [];

  const tools = ["find_crew"];
  if (granted.send_message) tools.push("query_my_chats", "find_chats", "read_chat");
  if (granted.cover_shift || granted.delete_shift || granted.swap_shift || granted.change_shift) {
    tools.push("find_shifts");
  }
  if (granted.cover_shift) tools.push("cover_candidates");
  return tools;
}
