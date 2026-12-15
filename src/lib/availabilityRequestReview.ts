// Quick approve / deny of a pending time-off or availability request (Ryan, Dec 14 2026).
// This is the SAME write the Availability page's status dropdown makes (moved here out of
// useAvailabilityData so the schedule pop-up cards reuse it instead of adding a second write path).
// The database guard from migration 0155 (trg_zz_availability_review_chain) stays the final check.

import { supabase } from "@/integrations/supabase/client";

export type ReviewDecision = "approved" | "denied";

/** Returns the id of the signed-in reviewer (written to reviewed_by). */
export async function reviewAvailabilityRequest(requestId: string, status: ReviewDecision): Promise<string> {
  const { data: { user: authUser } } = await supabase.auth.getUser();
  if (!authUser) throw new Error("Not authenticated");

  const { error } = await supabase
    .from("availability_requests")
    .update({
      status,
      reviewed_by: authUser.id,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", requestId);

  if (error) throw error;
  return authUser.id;
}
