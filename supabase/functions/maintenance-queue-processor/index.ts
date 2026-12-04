// @ts-nocheck
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireInternalCaller } from "../_shared/callerAuth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const BATCH_SIZE = 5;
const MAX_RETRIES = 3;
// Stop pulling new work before the edge runtime kills the worker, so the tick
// ends cleanly and the rest of the queue rolls over to the next cron run.
const TIME_BUDGET_MS = 100_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Cron / service-to-service only.
  const denied = requireInternalCaller(req, corsHeaders);
  if (denied) return denied;



  // Acknowledge the cron tick immediately; drain the queue in the background.
  // Doing the drain inline made long batches exceed the wall-clock limit, which
  // the edge surfaced as a 502 on every scheduled invocation.
  const work = drainQueue();
  // @ts-ignore — EdgeRuntime.waitUntil is available in the Supabase edge runtime
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
    // @ts-ignore
    EdgeRuntime.waitUntil(work);
  }

  return new Response(JSON.stringify({ accepted: true }), {
    status: 202,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});

async function drainQueue() {
  const startedAt = Date.now();
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, supabaseKey);

  try {
    // Sweeper: un-stick timed-out POS sales year loads and requeue stalled ones from their cursor.
    const { error: sweepError } = await supabase.rpc("sweep_pos_sales_backfills");
    if (sweepError) console.error("[QUEUE] sales backfill sweeper failed");

    // Grab pending or retryable tasks (oldest first), skipping ones still in retry backoff
    const { data: tasks, error: fetchError } = await supabase
      .from("maintenance_queue")
      .select("*")
      .in("status", ["pending", "error"])
      .lt("retry_count", MAX_RETRIES)
      .or(`not_before.is.null,not_before.lte.${new Date().toISOString()}`)
      .order("created_at", { ascending: true })
      .limit(BATCH_SIZE);

    if (fetchError) throw fetchError;

    if (!tasks || tasks.length === 0) {
      return;
    }

    console.log(`[QUEUE] Processing ${tasks.length} tasks`);
    const results: { id: string; task_type: string; status: string; error?: string }[] = [];

    for (const task of tasks) {
      if (Date.now() - startedAt > TIME_BUDGET_MS) {
        console.log(`[QUEUE] Time budget reached — deferring ${tasks.length - results.length} task(s) to next tick`);
        break;
      }

      // Mark as processing
      await supabase
        .from("maintenance_queue")
        .update({ status: "processing", started_at: new Date().toISOString() })
        .eq("id", task.id);

      try {
        await processTask(supabase, supabaseUrl, supabaseKey, task);

        await supabase
          .from("maintenance_queue")
          .update({ status: "done", completed_at: new Date().toISOString() })
          .eq("id", task.id);

        results.push({ id: task.id, task_type: task.task_type, status: "done" });
        console.log(`[QUEUE] ✓ ${task.task_type} for location ${task.location_id}`);
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        const waitingOnStage = errorMsg.includes("waiting on predecessor");
        // A gated vendor stage isn't a failure — requeue it without burning a
        // retry, and send it to the BACK of the line. Otherwise the oldest gated
        // tasks win every FIFO batch and starve the stage they're waiting on.
        const newRetry = waitingOnStage ? (task.retry_count || 0) : (task.retry_count || 0) + 1;

        await supabase
          .from("maintenance_queue")
          .update({
            status: newRetry >= MAX_RETRIES ? "error" : "pending",
            error_message: errorMsg,
            retry_count: newRetry,
            started_at: null,
            // Backoff for POS sales year loads: 2, 4 minutes before the next try.
            ...((SALES_BACKFILL_TYPES.includes(task.task_type) || task.task_type === REBUILD_TASK) && !waitingOnStage
              ? { not_before: new Date(Date.now() + 2 ** newRetry * 60_000).toISOString() }
              : {}),
            ...(waitingOnStage ? { created_at: new Date().toISOString() } : {}),
          })
          .eq("id", task.id);



        results.push({ id: task.id, task_type: task.task_type, status: "error", error: errorMsg });
        console.error(`[QUEUE] ✗ ${task.task_type} for location ${task.location_id}: ${errorMsg}`);

        if (SALES_BACKFILL_TYPES.includes(task.task_type) && newRetry >= MAX_RETRIES) {
          await markSalesBackfillFailed(supabase, task, errorMsg);
        }
        if (task.task_type === REBUILD_TASK && newRetry >= MAX_RETRIES) {
          await markRebuildFailed(supabase, task);
        }

        // If PFG token refresh permanently failed, auto-create a support ticket
        if (task.task_type === "refresh_pfg_token" && newRetry >= MAX_RETRIES) {
          await createSystemSupportTicket(supabase, supabaseUrl, supabaseKey, task.location_id, errorMsg);
        }
      }
    }

    console.log(`[QUEUE] Done: processed ${results.length}`);
  } catch (error) {
    console.error("[QUEUE] Fatal error:", error);
  }
}

// ============================================================================
// TASK ROUTER
// ============================================================================
async function processTask(
  supabase: ReturnType<typeof createClient>,
  supabaseUrl: string,
  supabaseKey: string,
  task: any
) {
  switch (task.task_type) {
    case "daily_summary":
      return await processDailySummary(supabaseUrl, supabaseKey, task);
    case "backfill_labor":
      return await processBackfillLabor(supabaseUrl, supabaseKey, task);
    case "weekly_summary":
      return await processWeeklySummary(supabaseUrl, supabaseKey, task);
    case "refresh_pfg_token":
      return await processRefreshPfgToken(supabaseUrl, supabaseKey, task);
    case "sync_pfg_orders":
      return await processSyncPfgOrders(supabaseUrl, supabaseKey, task);
    case "sync_pfg_invoices":
      return await processSyncPfgInvoices(supabaseUrl, supabaseKey, task);
    case "labor_intelligence":
      return await processLaborIntelligence(supabaseUrl, supabaseKey, task);
    case "backfill_sales":
    case "backfill_clover_sales":
    case "backfill_aloha_sales":
      return await processSalesBackfill(supabase, supabaseUrl, supabaseKey, task);
    case "rebuild_derived_sales":
      return await processRebuildDerivedSales(supabase, supabaseUrl, supabaseKey, task);
    case "opus_bulk_extract":
      return await processOpusBulkExtract(supabaseUrl, supabaseKey, task);
    default:
      // Vendor sync pipeline — one task per stage per location.
      if (task.task_type.startsWith("vendor_")) {
        return await processVendorSyncStage(supabaseUrl, supabaseKey, task);
      }
      throw new Error(`Unknown task type: ${task.task_type}`);
  }
}

// ============================================================================
// VENDOR SYNC PIPELINE — vendor_<stage> → vendor-sync-nightly
// A stage that is still waiting on its predecessor throws, so the queue's
// normal retry is what enforces the ordering.
// ============================================================================
async function processVendorSyncStage(supabaseUrl: string, supabaseKey: string, task: any) {
  const stage = task.task_type.replace(/^vendor_/, "");
  const response = await fetch(`${supabaseUrl}/functions/v1/vendor-sync-nightly?action=stage`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({
      action: "stage",
      stage,
      locationId: task.location_id,
      runDate: task.target_date,
    }),
  });

  const text = await response.text();
  if (!response.ok) throw new Error(`vendor_${stage} HTTP ${response.status}: ${text.slice(0, 300)}`);
  const result = JSON.parse(text || "{}");
  if (result.error) throw new Error(result.error);
  return result;
}



// ============================================================================
// DAILY SUMMARY — calls support-email-service
// ============================================================================
async function processDailySummary(supabaseUrl: string, supabaseKey: string, task: any) {
  const response = await fetch(`${supabaseUrl}/functions/v1/support-email-service`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({
      action: "send_daily_logbook_summary",
      payload: { location_id: task.location_id, entry_date: task.target_date },
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  const result = await response.json();
  if (result.error) throw new Error(result.error);
  return result;
}

// ============================================================================
// BACKFILL LABOR — calls labor-service
// ============================================================================

async function processBackfillLabor(supabaseUrl: string, supabaseKey: string, task: any) {
  // 7-day lookback ending at target_date, clamped to the new-rule cutoff.
  const svc = createClient(supabaseUrl, supabaseKey);
  const { data: srcData, error: srcErr } = await svc.rpc("labor_source_for", { _location_id: task.location_id });
  if (srcErr) throw new Error(`labor_source_for failed: ${srcErr.message}`);
  if (srcData !== "punch_clock") {
    return { success: true, skipped: "register labor store" };
  }
  const { data: cutoffData, error: cutoffErr } = await svc.rpc("labor_new_rule_start");
  if (cutoffErr || !cutoffData) throw new Error(`labor_new_rule_start failed: ${cutoffErr?.message}`);
  const cutoff = String(cutoffData);
  const end = String(task.target_date);
  const d = new Date(end + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 7);
  let start = d.toISOString().slice(0, 10);
  if (start < cutoff) start = cutoff;
  if (end < cutoff) return { success: true, skipped: "before cutoff" };

  const response = await fetch(`${supabaseUrl}/functions/v1/labor-service?action=backfill`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({
      locationId: task.location_id,
      startDate: start,
      endDate: end,
      forceRefresh: true,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  return await response.json();
}

// ============================================================================
// WEEKLY SUMMARY — calls maintenance-service generate-weekly-summary
// ============================================================================
async function processWeeklySummary(supabaseUrl: string, supabaseKey: string, task: any) {
  // target_date is Sunday (yesterday when queued on Monday) = week_end.
  // week_start is the Monday 6 days earlier — same window the weekly email uses.
  const weekEnd = new Date(task.target_date + "T12:00:00");
  const weekStart = new Date(weekEnd);
  weekStart.setDate(weekStart.getDate() - 6);

  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const weekStartStr = fmt(weekStart);
  const weekEndStr = fmt(weekEnd);


  const response = await fetch(`${supabaseUrl}/functions/v1/maintenance-service`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({
      action: "generate-weekly-summary",
      payload: {
        location_id: task.location_id,
        week_start: weekStartStr,
        week_end: weekEndStr,
      },
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  return await response.json();
}

// ============================================================================
// REFRESH PFG TOKEN — calls pfg-service keep-alive
// ============================================================================
async function processRefreshPfgToken(supabaseUrl: string, supabaseKey: string, task: any) {
  const response = await fetch(`${supabaseUrl}/functions/v1/pfg-service?action=refresh_keep_alive`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({ locationId: task.location_id }),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  let result;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON response: ${text.slice(0, 200)}`);
  }

  // Check response body for silent failures
  if (result.success === false || (result.failed && result.failed > 0)) {
    const detail = result.error || result.message || JSON.stringify(result).slice(0, 300);
    console.error(`[QUEUE] PFG refresh returned success:false for location ${task.location_id}: ${detail}`);
    throw new Error(`PFG refresh failed (response body): ${detail}`);
  }

  console.log(`[QUEUE] PFG refresh OK for location ${task.location_id}:`, 
    result.grantIssued ? `grant issued=${result.grantIssued}, expires=${result.grantExpiration}` : 'token refreshed');

  return result;
}

// ============================================================================
// SYNC PFG ORDERS — calls pfg-service action=sync_orders for one location.
// Same handler the manual sync button uses; writes cost_per_unit back to
// inventory_items inside the vendor-gap-detection block (pfg-service:~2689).
// ============================================================================
async function processSyncPfgOrders(supabaseUrl: string, supabaseKey: string, task: any) {
  const response = await fetch(`${supabaseUrl}/functions/v1/pfg-service?action=sync_orders`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({ locationId: task.location_id, daysBack: 14 }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
  let result;
  try { result = JSON.parse(text); } catch { throw new Error(`Invalid JSON: ${text.slice(0, 200)}`); }
  const locResult = (result.results ?? []).find((r: any) => r.locationId === task.location_id);
  if (locResult && locResult.success === false) {
    throw new Error(`sync_orders failed: ${locResult.error || 'unknown'}`);
  }
  console.log(`[QUEUE] PFG sync_orders OK for ${task.location_id}: imported=${locResult?.ordersImported ?? 0}`);
  return result;
}

// ============================================================================
// SYNC PFG INVOICES — calls pfg-service action=sync_invoices for one location.
// Reads pfg_orders.raw_data.Invoices[] (no GetDeliveries call), fetches
// GetInvoiceDetails per invoice, upserts pfg_invoices with novelty diff.
// Depends on sync_pfg_orders having run first (FIFO via created_at offset).
// ============================================================================
async function processSyncPfgInvoices(supabaseUrl: string, supabaseKey: string, task: any) {
  const response = await fetch(`${supabaseUrl}/functions/v1/pfg-service?action=sync_invoices`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({ locationId: task.location_id, days: 3 }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
  let result;
  try { result = JSON.parse(text); } catch { throw new Error(`Invalid JSON: ${text.slice(0, 200)}`); }
  const locResult = (result.results ?? []).find((r: any) => r.locationId === task.location_id);
  if (locResult && locResult.success === false) {
    throw new Error(`sync_invoices failed: ${locResult.error || 'unknown'}`);
  }
  console.log(
    `[QUEUE] PFG sync_invoices OK for ${task.location_id}: processed=${locResult?.invoicesProcessed ?? 0}, upserted=${locResult?.invoicesUpserted ?? 0}, novel=${locResult?.novelInvoices ?? 0}`,
  );
  return result;
}

// ============================================================================
// LABOR INTELLIGENCE — calls labor-intelligence edge function
// ============================================================================
async function processLaborIntelligence(supabaseUrl: string, supabaseKey: string, task: any) {
  const response = await fetch(`${supabaseUrl}/functions/v1/labor-intelligence`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({
      action: "analyze",
      location_id: task.location_id,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  const result = await response.json();
  if (result.error) throw new Error(result.error);
  return result;
}

// ============================================================================
// AUTO-CREATE SUPPORT TICKET ON PERMANENT PFG FAILURE
// ============================================================================
async function createSystemSupportTicket(
  supabase: ReturnType<typeof createClient>,
  supabaseUrl: string,
  supabaseKey: string,
  locationId: string,
  errorMsg: string
) {
  try {
    // Get location name
    const { data: location } = await supabase
      .from("locations")
      .select("name")
      .eq("id", locationId)
      .single();

    const locationName = location?.name || "Unknown";

    // Find the super_admin to assign the ticket to
    const { data: superAdmin } = await supabase
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin")
      .limit(1)
      .single();

    if (!superAdmin?.user_id) {
      console.error(`[QUEUE] Cannot create support ticket - no super_admin found`);
      return;
    }

    const { data: ticket, error: ticketError } = await supabase
      .from("support_tickets")
      .insert({
        user_id: superAdmin.user_id,
        category: "data_sync_issues",
        description: `${locationName} - System Alert: PFG integration token has expired and could not be refreshed after ${MAX_RETRIES} attempts. A manager needs to re-authenticate PFG in Settings → Integrations.\n\nError: ${errorMsg}`,
        occurrence_time: new Date().toISOString(),
        is_system: true,
      })
      .select("id, ticket_number")
      .single();

    if (ticketError) {
      console.error(`[QUEUE] Failed to create support ticket:`, ticketError.message);
    } else {
      console.log(`[QUEUE] ⚠️ Auto-created support ticket #SUP-${String(ticket.ticket_number).padStart(3, "0")} for PFG failure at ${locationName}`);

      // Send email notification about the new ticket
      try {
        await fetch(`${supabaseUrl}/functions/v1/support-email-service`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
          body: JSON.stringify({
            action: "support_ticket",
            payload: { ticket_id: ticket.id, event_type: "new_ticket" },
          }),
        });
      } catch (emailErr) {
        console.error(`[QUEUE] Failed to send ticket email notification:`, emailErr);
      }
    }
  } catch (err) {
    console.error(`[QUEUE] Error creating support ticket:`, err);
  }
}

// ============================================================================
// OPUS BULK EXTRACT — calls opus-service bulk_extract
// ============================================================================
async function processOpusBulkExtract(supabaseUrl: string, supabaseKey: string, task: any) {
  const response = await fetch(`${supabaseUrl}/functions/v1/opus-service`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
    body: JSON.stringify({
      action: "bulk_extract",
      location_id: task.location_id,
      batch_size: 5,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  const result = await response.json();
  
  // If there are still remaining items, queue another batch
  if (result.remaining > 0) {
    const supabase = createClient(supabaseUrl, supabaseKey);
    await supabase.from("maintenance_queue").insert({
      task_type: "opus_bulk_extract",
      location_id: task.location_id,
      status: "pending",
    });
    console.log(`[QUEUE] Queued next opus_bulk_extract batch for ${task.location_id}, ${result.remaining} remaining`);
  }

  if (result.error) throw new Error(result.error);
  return result;
}

// ============================================================================
// POS SALES YEAR LOAD — one path for QuBeyond / Clover / Aloha.
// target_date = END date of this batch; each batch walks 7 days backward.
// Progress + resume cursor live on location_integrations (backfill_* columns),
// so a retry or the stalled-job sweeper resumes from the last loaded day.
// Upserts in the POS sync paths make a re-run of any day safe.
// ============================================================================
const BACKFILL_BATCH_DAYS = 7;
export const BACKFILL_TOTAL_DAYS = 366;
const SALES_BACKFILL_TYPES = ["backfill_sales", "backfill_clover_sales", "backfill_aloha_sales"];
const SALES_BACKFILL_INTEGRATION: Record<string, string> = {
  backfill_sales: "qubeyond",
  backfill_clover_sales: "clover",
  backfill_aloha_sales: "aloha",
};

function addDaysIso(iso: string, n: number): string {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysBetween(newer: string, older: string): number {
  return Math.round((new Date(newer + "T12:00:00Z").getTime() - new Date(older + "T12:00:00Z").getTime()) / 86_400_000);
}

/** Plain-language error for the POS card. Never includes vendor payloads. */
export function plainBackfillError(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("timed out") || m.includes("timeout") || m.includes("http 504") || m.includes("http 546")) {
    return "The POS took too long to answer several times. Press Re-run to continue.";
  }
  if (m.includes("http 401") || m.includes("http 403") || m.includes("auth")) {
    return "The POS login was refused. Check the POS connection, then press Re-run.";
  }
  return "The POS did not send sales for some days. Press Re-run to try again.";
}

async function processSalesBackfill(
  supabase: ReturnType<typeof createClient>,
  supabaseUrl: string,
  supabaseKey: string,
  task: any,
) {
  const locationId = task.location_id;
  const integrationType = SALES_BACKFILL_INTEGRATION[task.task_type];
  const { data: integ } = await supabase
    .from("location_integrations")
    .select("id, backfill_anchor_date")
    .eq("location_id", locationId)
    .eq("integration_type", integrationType)
    .maybeSingle();
  const anchor: string | null = integ?.backfill_anchor_date ?? null;
  // Legacy rows queued before the cursor existed: anchor on yesterday (UTC).
  const effectiveAnchor = anchor ?? addDaysIso(new Date().toISOString().slice(0, 10), -1);
  const lastDay = addDaysIso(effectiveAnchor, -(BACKFILL_TOTAL_DAYS - 1));

  const dates: string[] = [];
  for (let i = 0; i < BACKFILL_BATCH_DAYS; i++) {
    const d = addDaysIso(task.target_date, -i);
    if (d < lastDay) break;
    dates.push(d);
  }
  if (dates.length === 0) dates.push(task.target_date);

  let url: string;
  let init: RequestInit;
  const headers = { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` };
  if (task.task_type === "backfill_sales") {
    url = `${supabaseUrl}/functions/v1/sales-service?action=sync-dates`;
    init = { method: "POST", headers, body: JSON.stringify({ locationId, dates, skipTips: true }) };
  } else {
    const fn = task.task_type === "backfill_clover_sales" ? "clover-sync" : "aloha-sync";
    url = `${supabaseUrl}/functions/v1/${fn}`;
    init = { method: "POST", headers, body: JSON.stringify({ action: "sync_dates", locationId, dates, skipTips: true }) };
  }

  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(90_000) }).catch((e) => {
    throw new Error(e?.name === "TimeoutError" ? "timed out" : "request failed");
  });
  // Never keep vendor payloads: status code only.
  if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
  const result = await response.json().catch(() => ({}));
  const synced = task.task_type === "backfill_sales"
    ? (result?.synced || 0)
    : (Array.isArray(result?.results) ? result.results.filter((r: any) => !r.error).length : 0);
  console.log(`[QUEUE] ${task.task_type}: ${locationId} batch ending ${task.target_date}, ${synced}/${dates.length} days`);

  const oldest = dates[dates.length - 1];
  const daysCovered = Math.min(BACKFILL_TOTAL_DAYS, daysBetween(effectiveAnchor, oldest) + 1);
  const done = daysCovered >= BACKFILL_TOTAL_DAYS;
  const nextEnd = addDaysIso(oldest, -1);

  if (anchor && integ?.id) {
    const now = new Date().toISOString();
    await supabase.from("location_integrations").update({
      backfill_days_completed: daysCovered,
      backfill_resume_date: done ? null : nextEnd,
      backfill_last_progress_at: now,
      backfill_error: null,
      // Sales done → derived rebuild runs next; the year is Done only after it.
      ...(done
        ? { backfill_status: "rebuilding", rebuild_stage: REBUILD_STAGES[0], rebuild_error: null, rebuild_completed_at: null }
        : { backfill_status: "in_progress" }),
    }).eq("id", integ.id);
    if (done) {
      const { error: rbError } = await supabase.from("maintenance_queue").insert({
        task_type: REBUILD_TASK, location_id: locationId, target_date: anchor, status: "pending",
      });
      if (rbError) console.error("[QUEUE] Failed to queue rebuild (sweeper will retry)");
    }
  }

  if (!done) {
    const { error: queueError } = await supabase.from("maintenance_queue").insert({
      task_type: task.task_type, location_id: locationId, target_date: nextEnd, status: "pending",
    });
    if (queueError) console.error(`[QUEUE] Failed to queue next ${task.task_type} batch (sweeper will retry)`);
  } else {
    console.log(`[QUEUE] ✓ ${task.task_type} complete for ${locationId}`);
  }
  return { synced, total: dates.length };
}

async function markSalesBackfillFailed(supabase: ReturnType<typeof createClient>, task: any, errorMsg: string) {
  await supabase.from("location_integrations")
    .update({ backfill_status: "failed", backfill_error: plainBackfillError(errorMsg) })
    .eq("location_id", task.location_id)
    .eq("integration_type", SALES_BACKFILL_INTEGRATION[task.task_type])
    .not("backfill_anchor_date", "is", null);
}

// ============================================================================
// POST-BACKFILL REBUILD — one resumable task per location after the sales year
// finishes. Each stage calls an existing builder; no math lives here. Cursor is
// location_integrations.rebuild_stage (the next unfinished stage). Tips are
// never rebuilt (past tips were already paid out).
// Inventoried and skipped (see SHARED_WORKSPACE ticket): projections/pace (inside
// the goal engine run), SDLY/SWLY (read live from sales_cache, no cache),
// hourly/daypart (written by the POS sync itself), gross (sales_cache trigger),
// theo_day_insights / croo_ai_briefings (AI, built on demand / today only),
// dow_sales_profile + usage rates (locked inventory system), Smart Close
// outcomes/scorecard (own nightly learning path), reviews (Google, not sales).
// ============================================================================
const REBUILD_TASK = "rebuild_derived_sales";
export const REBUILD_STAGES = ["goals"] as const;

async function runRebuildStage(stage: string, supabaseUrl: string, supabaseKey: string, locationId: string) {
  if (stage === "goals") {
    // Shared goal engine: Planning for the coming week (NULL-only, so a locked
    // week is never overwritten) + Living through month-end. Overrides untouched.
    const res = await fetch(`${supabaseUrl}/functions/v1/goal-engine`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${supabaseKey}` },
      body: JSON.stringify({ action: "run_location", locationId, writePlanning: true }),
      signal: AbortSignal.timeout(90_000),
    }).catch((e) => { throw new Error(e?.name === "TimeoutError" ? "timed out" : "request failed"); });
    await res.body?.cancel();
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return;
  }
  throw new Error("unknown rebuild stage");
}

async function processRebuildDerivedSales(
  supabase: ReturnType<typeof createClient>, supabaseUrl: string, supabaseKey: string, task: any,
) {
  const { data: integ } = await supabase.from("location_integrations")
    .select("id, rebuild_stage, backfill_status")
    .eq("location_id", task.location_id).eq("is_active", true)
    .in("integration_type", Object.values(SALES_BACKFILL_INTEGRATION))
    .not("backfill_anchor_date", "is", null)
    .order("updated_at", { ascending: false }).limit(1).maybeSingle();
  if (!integ || integ.rebuild_stage === "done") return { skipped: true };
  let idx = Math.max(0, REBUILD_STAGES.indexOf((integ.rebuild_stage ?? REBUILD_STAGES[0]) as any));
  for (; idx < REBUILD_STAGES.length; idx++) {
    const stage = REBUILD_STAGES[idx];
    await runRebuildStage(stage, supabaseUrl, supabaseKey, task.location_id);
    const next = REBUILD_STAGES[idx + 1] ?? "done";
    const now = new Date().toISOString();
    await supabase.from("location_integrations").update({
      rebuild_stage: next, rebuild_error: null, backfill_last_progress_at: now,
      ...(next === "done"
        ? { backfill_status: "completed", backfill_completed_at: now, rebuild_completed_at: now, backfill_error: null }
        : {}),
    }).eq("id", integ.id);
  }
  return { done: true };
}

async function markRebuildFailed(supabase: ReturnType<typeof createClient>, task: any) {
  await supabase.from("location_integrations")
    .update({ backfill_status: "failed", rebuild_error: "Sales loaded, but goals could not be rebuilt. Press Re-run to try again." })
    .eq("location_id", task.location_id).eq("backfill_status", "rebuilding");
}
