// @ts-nocheck
// ---------------------------------------------------------------------------
// One shared email template for every CrooHQ system email (Jordan approved Dec 26, 2026).
//
// resolveEmailLogo: brand logo (location.brand_id or organization.brand_id)
//   → organization logo → CrooHQ logo.
// renderEmailHeader: the one header row. Brand logo left, email title centered
//   across the whole header, location right; all vertically centered. Long
//   location names wrap onto more lines and stay vertically centered.
// renderEmailDateLine: the date line at the top of the body, divider below.
// renderEmailFooter: "Powered by" + CrooHQ logo, © 2026 Croo of Six LLC.
// wrapEmail: the full document (beige page, rounded white card).
// All values escaped; logo must be https.
// ---------------------------------------------------------------------------

export const CROO_EMAIL_LOGO =
  "https://lmodeiyrpwvgyqcvjkjr.supabase.co/storage/v1/object/public/email-assets/croo-logo-white.webp";

const HEADER_BG = "#3a8c9b";
const HEADER_FONT =
  "'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function escapeEmailHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Returns the URL only when it parses as https; otherwise "". */
export function safeHttpsUrl(v: unknown): string {
  try {
    const u = new URL(String(v ?? ""));
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

export interface EmailLogo {
  logoUrl: string;
  alt: string;
  source: "brand" | "organization" | "croo";
}

/** Pure resolution order, exported for tests. */
export function pickEmailLogo(input: {
  brandLogo?: string | null;
  brandName?: string | null;
  orgLogo?: string | null;
  orgName?: string | null;
}): EmailLogo {
  const brand = safeHttpsUrl(input.brandLogo);
  if (brand) return { logoUrl: brand, alt: input.brandName || input.orgName || "Logo", source: "brand" };
  const org = safeHttpsUrl(input.orgLogo);
  if (org) return { logoUrl: org, alt: input.orgName || input.brandName || "Logo", source: "organization" };
  return { logoUrl: CROO_EMAIL_LOGO, alt: "CrooHQ", source: "croo" };
}

export async function resolveEmailLogo(
  supabase: any,
  ids: { brandId?: string | null; organizationId?: string | null; locationId?: string | null },
): Promise<EmailLogo> {
  let brandId = ids.brandId ?? null;
  let organizationId = ids.organizationId ?? null;
  try {
    if (ids.locationId && (!brandId || !organizationId)) {
      const { data: loc } = await supabase
        .from("locations").select("brand_id, organization_id").eq("id", ids.locationId).maybeSingle();
      brandId = brandId || loc?.brand_id || null;
      organizationId = organizationId || loc?.organization_id || null;
    }
    let org: any = null;
    if (organizationId) {
      const { data } = await supabase
        .from("organizations").select("name, brand_name, logo_url, brand_id").eq("id", organizationId).maybeSingle();
      org = data;
      brandId = brandId || org?.brand_id || null;
    }
    let brand: any = null;
    if (brandId) {
      const { data } = await supabase.from("brands").select("name, logo_url").eq("id", brandId).maybeSingle();
      brand = data;
    }
    return pickEmailLogo({
      brandLogo: brand?.logo_url,
      brandName: brand?.name,
      orgLogo: org?.logo_url,
      orgName: org?.brand_name || org?.name,
    });
  } catch (e) {
    console.error("[emailHeader] logo lookup failed:", e);
    return pickEmailLogo({});
  }
}

export const EMAIL_PAGE_BG = "#f0ebe1";
export const EMAIL_COPYRIGHT = "&copy; 2026 Croo of Six LLC. All rights reserved.";
const CROO_FOOTER_LOGO =
  "https://lmodeiyrpwvgyqcvjkjr.supabase.co/storage/v1/object/public/email-assets/croo-logo-transparent.webp";

/**
 * The one header row (<tr>…</tr>) placed inside an email's main table.
 *
 * Layout: three columns (27% / 46% / 27%) so the title sits in so the title sits in
 * the exact center of the header on desktop and phone. The location is on the
 * right, never under the logo. `line1` is kept as the old name for the
 * right-hand label (location). `line2` (an old date / second line) is no
 * longer drawn in the header; callers put dates in renderEmailDateLine.
 */
export function renderEmailHeader(opts: {
  title: string;
  logoUrl?: string | null;
  alt?: string | null;
  location?: string | null;
  line1?: string | null;
  line2?: string | null;
  background?: string;
}): string {
  const logo = safeHttpsUrl(opts.logoUrl) || CROO_EMAIL_LOGO;
  // The CrooHQ fallback is a wide wordmark. A 48px square shrinks it until it is hard to read.
  const logoImg = logo === CROO_EMAIL_LOGO
    ? `<img class="croo-fallback-logo" src="${escapeEmailHtml(logo)}" alt="${escapeEmailHtml(opts.alt || "CrooHQ")}" width="96" style="display:block;width:96px;max-width:100%;height:auto;"/>`
    : `<img src="${escapeEmailHtml(logo)}" alt="${escapeEmailHtml(opts.alt || "Logo")}" width="48" height="48" style="display:block;width:48px;height:48px;max-width:100%;border-radius:10px;object-fit:contain;"/>`;
  const bg = /^#[0-9a-fA-F]{3,8}$/.test(opts.background || "") ? opts.background : HEADER_BG;
  const rightLabel = String(opts.location ?? opts.line1 ?? "").trim();
  const right = rightLabel
    ? `<p style="color:#fff;font-size:14px;line-height:19px;font-weight:600;margin:0;text-align:right;font-family:${HEADER_FONT};overflow-wrap:break-word;word-break:normal;">${escapeEmailHtml(rightLabel)}</p>`
    : "";
  return `<tr><td class="croo-header" style="background-color:${bg};border-radius:16px 16px 0 0;padding:22px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-collapse:collapse;"><tr>
<td class="croo-side" width="27%" align="left" style="width:27%;vertical-align:middle;text-align:left;">${logoImg}</td>
<td class="croo-middle" width="46%" align="center" style="width:46%;vertical-align:middle;text-align:center;padding:0 4px;"><h1 class="croo-email-title" style="color:#fff;font-size:24px;line-height:30px;font-weight:700;margin:0;letter-spacing:0.3px;text-align:center;font-family:${HEADER_FONT};overflow-wrap:break-word;word-break:normal;">${escapeEmailHtml(opts.title)}</h1></td>
<td class="croo-side" width="27%" align="right" style="width:27%;vertical-align:middle;text-align:right;">${right}</td>
</tr></table></td></tr>`;
}

/** Date line at the top of the email body, directly above the first data, divider below. */
export function renderEmailDateLine(date: unknown): string {
  const text = String(date ?? "").trim();
  if (!text) return "";
  return `<p class="croo-date" style="margin:0 0 20px;padding:0 0 12px;border-bottom:1px solid #e8e5df;color:#0f1215;font-size:14px;line-height:20px;font-weight:600;text-align:left;font-family:${HEADER_FONT};">${escapeEmailHtml(text)}</p>`;
}

/** Shared footer row. Optional small note (e.g. manage-notifications link) sits above the copyright. */
export function renderEmailFooter(opts: { note?: string | null } = {}): string {
  const note = opts.note
    ? `<p style="margin:8px 0 0;color:#777777;font-size:12px;line-height:18px;font-family:${HEADER_FONT};">${opts.note}</p>`
    : "";
  return `<tr><td align="center" style="background:#f0ebe1;padding:14px 20px;border-top:1px solid #e8e5df;border-radius:0 0 16px 16px;text-align:center;font-family:${HEADER_FONT};">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto;border-collapse:collapse;"><tr>
<td style="vertical-align:middle;color:#3a5f7d;font-size:13px;padding-right:8px;font-family:${HEADER_FONT};">Powered by</td>
<td style="vertical-align:middle;"><img src="${CROO_FOOTER_LOGO}" width="98" alt="CrooHQ" style="display:block;width:98px;height:auto;"/></td>
</tr></table>${note}
<p style="margin:6px 0 0;color:#777777;font-size:12px;line-height:18px;font-family:${HEADER_FONT};">${EMAIL_COPYRIGHT}</p>
</td></tr>`;
}

/** Full email document around header + body + footer rows. */
export function wrapEmail(content: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta name="color-scheme" content="light"><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>
body{margin:0;padding:0;width:100%;}
table{border-collapse:collapse;}
img{border:0;}
@media only screen and (max-width:600px){
.croo-outer{padding:12px 8px !important;}
.croo-header{padding:18px 20px !important;}
.croo-content{padding:22px 20px !important;}
.croo-email-title{font-size:17px !important;line-height:22px !important;}
.croo-side p{font-size:12px !important;line-height:16px !important;}
.croo-side img{width:44px !important;height:44px !important;}
.croo-side img.croo-fallback-logo{width:88px !important;height:auto !important;}
}
@media only screen and (max-width:360px){
.croo-side img.croo-fallback-logo{width:72px !important;height:auto !important;}
.croo-header{padding:16px 12px !important;}
.croo-content{padding:20px 14px !important;}
.croo-email-title{font-size:15px !important;line-height:20px !important;}
}
</style></head><body style="margin:0;padding:0;background-color:${EMAIL_PAGE_BG};font-family:${HEADER_FONT};color:#0f1215;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background-color:${EMAIL_PAGE_BG};"><tr><td class="croo-outer" align="center" style="padding:30px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:720px;margin:0 auto;background-color:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate;">${content}</table></td></tr></table></body></html>`;
}

/** Escaped plain text → HTML with line breaks kept (for announcement bodies etc.). */
export function escapeEmailTextWithBreaks(v: unknown): string {
  return escapeEmailHtml(v).replace(/\r\n|\r|\n/g, "<br>");
}

export interface EmailBrand {
  logoUrl: string;
  alt: string;
  location: string;
  source: "brand" | "organization" | "croo";
}

const CROO_BRAND: EmailBrand = { logoUrl: CROO_EMAIL_LOGO, alt: "CrooHQ", location: "", source: "croo" };

/**
 * Brand for an account-level email.
 * One store brand across the person's stores → that brand.
 * More than one brand → CrooHQ, because no single store brand applies.
 * Lookup errors return CrooHQ and never throw.
 */
export async function resolveEmailBrandForUser(
  supabase: any,
  who: { userId?: string | null; email?: string | null },
): Promise<EmailBrand> {
  try {
    let userId = who.userId ?? null;
    if (!userId && who.email) {
      const { data: profile } = await supabase
        .from("profiles")
        .select("id")
        .ilike("email", String(who.email).trim().replace(/[\\%_]/g, "\\$&"))
        .limit(2);
      const rows = Array.isArray(profile) ? profile : profile ? [profile] : [];
      if (rows.length !== 1) return { ...CROO_BRAND };
      userId = rows[0].id;
    }
    if (!userId) return { ...CROO_BRAND };
    const { data: links } = await supabase.from("user_locations").select("location_id").eq("user_id", userId);
    const locationIds = [...new Set((links ?? []).map((r: any) => r.location_id).filter(Boolean))];
    if (locationIds.length === 0) return { ...CROO_BRAND };
    const { data: locs } = await supabase
      .from("locations")
      .select("id, name, brand_id, organization_id")
      .in("id", locationIds);
    const locations = locs ?? [];
    if (locations.length === 0) return { ...CROO_BRAND };
    const orgIds = [...new Set(locations.map((l: any) => l.organization_id).filter(Boolean))];
    const orgBrand = new Map<string, string | null>();
    if (orgIds.length) {
      const { data: orgs } = await supabase.from("organizations").select("id, brand_id").in("id", orgIds);
      for (const o of orgs ?? []) orgBrand.set(o.id, o.brand_id ?? null);
    }
    const keys = new Set<string>();
    for (const loc of locations) {
      const brandId = loc.brand_id || (loc.organization_id ? orgBrand.get(loc.organization_id) : null);
      keys.add(brandId ? `brand:${brandId}` : loc.organization_id ? `org:${loc.organization_id}` : `loc:${loc.id}`);
    }
    if (keys.size !== 1) return { ...CROO_BRAND };
    const chosen = locations.slice().sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)))[0];
    const logo = await resolveEmailLogo(supabase, { locationId: chosen.id });
    const location = locations.length === 1 ? (chosen.name || "") : "";
    return { logoUrl: logo.logoUrl, alt: logo.alt, location, source: logo.source };
  } catch (e) {
    console.error("[emailHeader] user brand lookup failed:", e);
    return { ...CROO_BRAND };
  }
}

/** Store-local date for the shared date line. Falls back to Pacific time. Never throws. */
export async function formatEmailDateForLocation(supabase: any, locationId?: string | null, at: Date = new Date()): Promise<string> {
  let zone = "America/Los_Angeles";
  try {
    if (locationId && supabase) {
      const { data } = await supabase.from("location_settings").select("timezone").eq("location_id", locationId).maybeSingle();
      if (data?.timezone) zone = data.timezone;
    }
  } catch (e) {
    console.error("[emailHeader] timezone lookup failed:", e);
  }
  try {
    return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: zone }).format(at);
  } catch {
    return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }).format(at);
  }
}
