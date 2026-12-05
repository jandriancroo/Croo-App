import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { actionsFor, NO_ACTIONS, type TheoActions } from "../_shared/theoActions.ts";
import { offeredActionReadTools } from "./actionReadTools.ts";

const only = (grants: Partial<TheoActions>): TheoActions => ({ ...NO_ACTIONS, ...grants });

Deno.test("no store access keeps the no-actions baseline", () => {
  assertEquals(offeredActionReadTools(actionsFor("manager", false)), []);
  assertEquals(offeredActionReadTools(NO_ACTIONS), []);
});

Deno.test("manager reads include schedule coverage and chats", () => {
  const tools = offeredActionReadTools(actionsFor("manager", true));
  for (const name of ["find_crew", "find_shifts", "cover_candidates", "query_my_chats", "find_chats", "read_chat"]) {
    assertEquals(tools.includes(name), true, name);
  }
});

Deno.test("cover only includes coverage lookups and no chats", () => {
  assertEquals(
    offeredActionReadTools(only({ cover_shift: true })),
    ["find_crew", "find_shifts", "cover_candidates"],
  );
});

Deno.test("messages only include chat reads and crew lookup", () => {
  assertEquals(
    offeredActionReadTools(only({ send_message: true })),
    ["find_crew", "query_my_chats", "find_chats", "read_chat"],
  );
});

Deno.test("create task only includes crew lookup", () => {
  assertEquals(offeredActionReadTools(only({ create_task: true })), ["find_crew"]);
});

Deno.test("read tools never include proposals or cancellation", () => {
  const tools = offeredActionReadTools(actionsFor("super_admin", true));
  for (const name of [
    "propose_action",
    "propose_message",
    "propose_punch",
    "propose_nudge",
    "propose_announcement",
    "cancel_pending_action",
  ]) {
    assertEquals(tools.includes(name), false, name);
  }
});
