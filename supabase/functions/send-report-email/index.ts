// @ts-nocheck
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4";
import { requireCaller } from "../_shared/callerAuth.ts";
import { escapeEmailHtml as escapeHtml, renderEmailHeader, renderEmailDateLine, renderEmailFooter, resolveEmailLogo, wrapEmail } from "../_shared/emailHeader.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const auth = await requireCaller(req, corsHeaders);
  if ("response" in auth) return auth.response;

  try {
    const { recipients, reportTitle, period, author, pdfBase64, fileName, path: providedPath, location_id } = await req.json();

    if (!Array.isArray(recipients) || recipients.length === 0 || (!pdfBase64 && !providedPath)) {
      return new Response(JSON.stringify({ error: "recipients and (path or pdfBase64) required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    let path = providedPath as string | undefined;
    if (!path) {
      // Legacy base64 fallback (small PDFs only)
      const safeName = (fileName || `report_${Date.now()}.pdf`).replace(/[^a-zA-Z0-9._-]/g, "_");
      path = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}_${safeName}`;
      const bytes = Uint8Array.from(atob(pdfBase64), c => c.charCodeAt(0));
      const { error: upErr } = await supabase.storage.from("reports").upload(path, bytes, {
        contentType: "application/pdf",
        upsert: false,
      });
      if (upErr) throw upErr;
    }

    const { data: signed, error: signErr } = await supabase.storage
      .from("reports")
      .createSignedUrl(path, 60 * 60 * 24 * 14); // 14-day link
    if (signErr) throw signErr;

    const downloadUrl = signed.signedUrl;

    const logo = typeof location_id === "string" && /^[0-9a-f-]{36}$/i.test(location_id)
      ? await resolveEmailLogo(supabase, { locationId: location_id })
      : await resolveEmailLogo(null, {});
    const reportLocationName = typeof location_id === "string" && /^[0-9a-f-]{36}$/i.test(location_id)
      ? ((await supabase.from("locations").select("name").eq("id", location_id).maybeSingle()).data?.name ?? "")
      : "";
    const html = wrapEmail(`
${renderEmailHeader({ title: reportTitle || "Report", logoUrl: logo.logoUrl, alt: logo.alt, location: reportLocationName })}
  <tr><td class="croo-content" style="padding:30px 40px;">
    ${renderEmailDateLine(period || "")}
    <p style="font-size:15px;color:#0f1215;margin:0 0 18px;">Your CrooHQ report is ready.</p>
    ${author ? `<p style="font-size:13px;color:#666;margin:0 0 24px;">Prepared by ${escapeHtml(author)}</p>` : ""}
    <div style="text-align:center;margin:28px 0;">
      <a href="${escapeHtml(downloadUrl)}" style="display:inline-block;background:#f58220;color:#fff;text-decoration:none;padding:14px 32px;border-radius:10px;font-weight:600;">Download PDF</a>
    </div>
    <p style="font-size:12px;color:#999;margin:24px 0 0;">Link expires in 14 days.</p>
  </td></tr>
  ${renderEmailFooter()}
`);

    const { error: queueErr } = await supabase.from("email_queue").insert({
      from_address: "CrooHQ Reports <hello@croohq.email>",
      to_addresses: recipients,
      subject: `${reportTitle || "Report"} — ${period || ""}`.trim(),
      html,
      source: "report_export",
      metadata: { report_title: reportTitle, period, file_path: path },
    });
    if (queueErr) throw queueErr;

    return new Response(JSON.stringify({ success: true, downloadUrl, path }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[send-report-email]", err);
    return new Response(JSON.stringify({ error: String(err?.message || err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
