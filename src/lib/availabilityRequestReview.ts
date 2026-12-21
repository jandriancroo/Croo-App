// Quick approve / deny of a pending time-off or availability request (Ryan, Dec 14 2026).
// This is the SAME write the Availability page's status dropdown makes (moved here out of
// useAvailabilityData so the schedule pop-up cards reuse it instead of adding a second write path).
// The database guard from migration 0155 (trg_zz_availability_review_chain) stays the final check.
//
// RC-147 (Dec 15 2026): approve / deny go through decide_time_off_request (0163) so the audit row records
// the store the manager decided from. The database checks the manager can access that store; the client
// value is never trusted for anything else. Before 0163 is applied the function is missing and this falls
// back to the original direct update (the audit then records the submitted store, as 0162 does on its own).

import { supabase } from "@/integrations/supabase/client";
import { isMissingDbFunction } from "@/lib/multiStoreTimeOff";

export type ReviewDecision = "approved" | "denied";

export interface ReviewOptions {
  /** Store the manager is in right now (useLocation().currentLocation.id). */
  decisionLocationId?: string | null;
  /** Deny only. undefined = leave the saved reason alone on the fallback path. */
  denialReason?: string | null;
}

/** Returns the id of the signed-in reviewer (written to reviewed_by). */
export async function reviewAvailabilityRequest(requestId: string, status: ReviewDecision, options: ReviewOptions = {}): Promise<string> {
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) throw new Error("Not authenticated");

  if (status === "approved" || status === "denied") {
    const { error } = await (supabase.rpc as any)("decide_time_off_request", {
      _request_id: requestId,
      _status: status,
      _decision_location_id: options.decisionLocationId ?? null,
      _denial_reason: status === "denied" ? options.denialReason ?? null : null,
    });
    if (!error) return authUser.id;
    if (!isMissingDbFunction(error)) throw error;
  }

  // Original write (also used for any other status, e.g. back to "pending").
  const payload: Record<string, unknown> = {
    status,
    reviewed_by: authUser.id,
    reviewed_at: new Date().toISOString(),
  };
  if (status === "denied" && options.denialReason !== undefined) payload.denial_reason = options.denialReason || null;
  const { error } = await supabase
    .from("availability_requests")
    .update(payload as any)
    .eq("id", requestId);

  if (error) throw error;
  return authUser.id;
}
