// @ts-nocheck
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { renderEmailHeader, resolveEmailLogo } from "../_shared/emailHeader.ts";
import { normalizeEmail, validateEmail } from "../_shared/emailValidation.ts";
import { setUserRole } from "../_shared/userRoleWrite.ts";
import { assignNewUserSixDigitPin } from "../_shared/newUserSixDigitPin.ts";
import { runDeleteAuthUser, runPermDelete } from "./permDelete.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// ============================================================================
// EMAIL BRANDING (matches hiring-email-service styles)
// ============================================================================

const primaryColor = "#0a7a8a";
const accentColor = "#f58220";
const backgroundColor = "#f0ebe1";
const textColor = "#0f1215";
const systemFontStack = "'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function wrapEmail(content: string): string {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet"></head><body style="margin:0;padding:0;background-color:${backgroundColor};font-family:${systemFontStack};"><table style="width:100%;border-collapse:collapse;"><tr><td style="padding:30px 20px;"><table style="width:100%;max-width:720px;margin:0 auto;background-color:#ffffff;border-radius:24px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.06);">${content}</table></td></tr></table></body></html>`;
}

function getEmailFooter(): string {
  return `<tr><td style="background-color:#f0ebe1;padding:30px 40px;border-top:1px solid #e8e5df;"><table role="presentation" style="width:100%;"><tr><td style="text-align:center;padding-bottom:12px;"><div style="display:inline-flex;align-items:center;gap:10px;justify-content:center;"><span style="color:#3a5f7d;font-size:16px;font-weight:400;letter-spacing:-0.2px;">Powered by</span><img src="https://lmodeiyrpwvgyqcvjkjr.supabase.co/storage/v1/object/public/email-assets/croo-logo-transparent.webp" alt="CrooHQ" style="height:44px;" /></div></td></tr><tr><td style="text-align:center;"><p style="color:#999;font-size:12px;margin:0;">&copy; 2026 Croo. All rights reserved.</p></td></tr></table></td></tr>`;
}

async function queueEmailDirect(supabaseAdmin: any, opts: { from: string; to: string[]; subject: string; html: string; source: string; dedupKey?: string }) {
  const { error } = await supabaseAdmin.from('email_queue').insert({
    from_address: opts.from,
    to_addresses: opts.to,
    subject: opts.subject,
    html: opts.html,
    source: opts.source,
    dedup_key: opts.dedupKey || null,
    metadata: {},
  });
  if (error) {
    console.error(`[user-service] Queue insert failed for "${opts.subject}":`, error);
    throw error;
  }
  console.log(`[user-service] Queued email: "${opts.subject}" → ${opts.to.join(', ')}`);
}

async function getOrgBranding(supabaseAdmin: any, locationId?: string) {
  let orgName = "your new team", locName = "", brandName = "";
  if (locationId) {
    const { data: loc } = await supabaseAdmin.from('locations').select('name, organization_id').eq('id', locationId).single();
    if (loc) {
      locName = loc.name;
      if (loc.organization_id) {
        const { data: org } = await supabaseAdmin.from('organizations').select('name, brand_name').eq('id', loc.organization_id).single();
        if (org) { orgName = org.name; brandName = org.brand_name || org.name; }
      }
    }
  }
  const logo = await resolveEmailLogo(supabaseAdmin, { locationId });
  return { orgName, locName, logo, displayName: brandName || orgName };
}

// ============================================================================
// TYPES
// ============================================================================

interface InviteUserPayload {
  email: string;
  fullName: string;
  role: InviteRole;
  profilePhotoUrl?: string;
  locationId?: string;
  phoneNumber?: string;
  hourlyWage?: number;
  birthday?: string;
  requestId?: string;
  allowTypoDomain?: boolean;
}

interface ResendInvitePayload {
  userId: string;
  newEmail?: string;
  requestId?: string;
  allowTypoDomain?: boolean;
  confirmEmailChange?: { from?: string; to?: string };
}

interface DeleteUserPayload {
  userId: string;
}

interface ToggleStatusPayload {
  userId: string;
  isActive: boolean;
}

interface SetPasswordPayload {
  userId: string;
  password: string;
}

// ============================================================================
// SHARED UTILITIES
// ============================================================================

async function getRequestingUserId(supabaseAdmin: any, authHeader: string | null): Promise<string> {
  if (!authHeader) {
    throw new Error("Missing authorization header");
  }

  const token = authHeader.replace('Bearer ', '').trim();
  if (!token) {
    throw new Error("Invalid token");
  }

  // Verify the JWT signature server-side — never trust the decoded payload.
  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user?.id) {
    throw new Error("Unauthorized");
  }

  return data.user.id as string;
}


async function verifyAdminRole(supabaseAdmin: any, userId: string): Promise<void> {
  const { data: roleData, error: roleError } = await supabaseAdmin
    .rpc('has_role', { _user_id: userId, _role: 'admin' });

  if (roleError || !roleData) {
    throw new Error("Only admins can perform this action");
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// One generic answer for every "you can't manage this person/store" denial.
const forbidden = () => jsonResponse({ error: 'Not allowed' }, 403);
const alreadySent = () => jsonResponse({ success: true, alreadySent: true });

async function isSuperAdmin(supabaseAdmin: any, userId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.rpc('is_super_admin', { _user_id: userId });
  return data === true;
}

async function canManageLocation(supabaseAdmin: any, callerId: string, locationId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.rpc('has_location_access', { _user_id: callerId, _location_id: locationId });
  return data === true;
}

// Caller may manage the target if super admin or with access to one of the target's stores.
async function canManageTarget(supabaseAdmin: any, callerId: string, targetUserId: string): Promise<boolean> {
  if (await isSuperAdmin(supabaseAdmin, callerId)) return true;
  const { data: locs } = await supabaseAdmin.from('user_locations').select('location_id').eq('user_id', targetUserId);
  for (const l of locs || []) {
    if (await canManageLocation(supabaseAdmin, callerId, l.location_id)) return true;
  }
  return false;
}

// Format + typo-domain gate shared with the browser. Returns an error Response or the clean email.
function checkEmail(raw: unknown, allowTypoDomain: unknown): { email: string } | { error: Response } {
  const check = validateEmail(raw);
  if (!check.valid) return { error: jsonResponse({ error: 'Please enter a valid email address.' }, 400) };
  if (check.typoSuggestion && allowTypoDomain !== true) {
    return { error: jsonResponse({ error: `Did you mean ${check.typoSuggestion}?`, typoSuggestion: check.typoSuggestion }, 400) };
  }
  return { email: check.email };
}

// Records one invite/resend before any link is made. 'duplicate' = same request, or the
// same person got one in the last 15 seconds — the caller then sends nothing.
async function recordInviteRequest(
  supabaseAdmin: any,
  row: { requestId: string; userId: string; actorId: string; kind: 'invite' | 'resend'; email: string },
): Promise<'ok' | 'duplicate'> {
  const since = new Date(Date.now() - 15_000).toISOString();
  const { data: recent } = await supabaseAdmin
    .from('invite_requests').select('id')
    .eq('user_id', row.userId).in('kind', ['invite', 'resend']).gt('created_at', since).limit(1);
  if (recent && recent.length > 0) return 'duplicate';
  const { error } = await supabaseAdmin.from('invite_requests').insert({
    request_id: row.requestId, user_id: row.userId, actor_id: row.actorId, kind: row.kind, to_email: row.email,
  });
  if (error) {
    if (error.code === '23505') return 'duplicate';
    throw error;
  }
  return 'ok';
}

async function requestIdSeen(supabaseAdmin: any, requestId: string): Promise<boolean> {
  const { data } = await supabaseAdmin.from('invite_requests').select('id').eq('request_id', requestId).limit(1);
  return !!(data && data.length > 0);
}

// Always send invite/reset links to the production app so users don't land on
// the Lovable preview gate. Allow croohq.com subdomains (e.g. kiosk.croohq.com)
// to keep their own origin, but ignore *.lovable.app / *.lovableproject.com /
// localhost which would otherwise expire or be inaccessible to new hires.
const PRODUCTION_APP_URL = 'https://croohq.com';

// Link straight to our page with the token; it is only redeemed when the person
// submits a new password, so email link-scanners can't burn it by pre-clicking.
function buildSafeSetPasswordLink(redirectTo: string, props: any): string | null {
  const hash = props?.hashed_token;
  if (!hash) return null;
  return `${redirectTo}?token_hash=${encodeURIComponent(hash)}&type=recovery`;
}

function getRedirectUrl(req: Request, _supabaseUrl: string): string {
  const origin =
    req.headers.get('origin') ||
    req.headers.get('referer')?.split('/').slice(0, 3).join('/') ||
    '';

  try {
    const host = new URL(origin).hostname;
    // Only honor the request origin if it's the production app or a croohq subdomain
    if (host === 'croohq.com' || host.endsWith('.croohq.com')) {
      return `${origin}/reset-password`;
    }
  } catch {
    // fall through to production default
  }

  return `${PRODUCTION_APP_URL}/reset-password`;
}

// ============================================================================
// ACTION: invite
// ============================================================================

const INVITE_ROLES = ['team_member', 'shift_manager_in_training', 'scheduling_manager', 'shift_manager', 'manager', 'admin', 'org_admin'] as const;
type InviteRole = typeof INVITE_ROLES[number];

// Inviter may assign only roles at or below their own (has_role_or_higher).
// super_admin is never invitable. has_role_or_higher has no scheduling_manager
// entry, so that role requires the inviter to be manager or higher.
async function canAssignRole(supabaseAdmin: any, callerId: string, role: unknown): Promise<boolean> {
  if (typeof role !== 'string' || !(INVITE_ROLES as readonly string[]).includes(role)) return false;
  const minimum = role === 'scheduling_manager' ? 'manager' : role;
  const { data, error } = await supabaseAdmin.rpc('has_role_or_higher', { _user_id: callerId, _minimum_role: minimum });
  if (error) { console.error('has_role_or_higher failed'); return false; }
  return data === true;
}

async function isDemoLocation(supabaseAdmin: any, locationId?: string | null): Promise<boolean> {
  if (!locationId) return false;
  try {
    const { data } = await supabaseAdmin
      .from('locations')
      .select('organizations(slug)')
      .eq('id', locationId)
      .maybeSingle();
    const slug = (data as any)?.organizations?.slug;
    return typeof slug === 'string' && slug.toLowerCase().startsWith('demo-');
  } catch (_) {
    return false;
  }
}

async function handleInvite(payload: InviteUserPayload, req: Request, supabaseAdmin: any, requestingUserId: string): Promise<Response> {
  await verifyAdminRole(supabaseAdmin, requestingUserId);
  
  const { fullName, role, profilePhotoUrl, locationId, phoneNumber, hourlyWage, birthday } = payload;

  if (!(await isSuperAdmin(supabaseAdmin, requestingUserId))) {
    if (!locationId || !(await canManageLocation(supabaseAdmin, requestingUserId, locationId))) return forbidden();
  }

  if (!payload.email || !fullName || !role) {
    throw new Error("Missing required fields: email, fullName, role");
  }
  if (!(await canAssignRole(supabaseAdmin, requestingUserId, role))) return forbidden();
  const checked = checkEmail(payload.email, payload.allowTypoDomain);
  if ('error' in checked) return checked.error;
  const email = checked.email;
  const requestId = typeof payload.requestId === 'string' && UUID_RE.test(payload.requestId) ? payload.requestId : crypto.randomUUID();
  if (await requestIdSeen(supabaseAdmin, requestId)) return alreadySent();

  // Create user with temporary password
  const temporaryPassword = crypto.randomUUID();
  
  const { data: newUser, error: createError } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: {
      full_name: fullName,
      profile_photo_url: profilePhotoUrl,
    },
    // Service-role-only metadata (users cannot edit app_metadata): handle_new_user_role (drizzle 0152) seeds
    // this already-checked role as the person's ONE role instead of team_member. Older DB: ignored.
    app_metadata: { invite_role: role },
  });

  if (createError) {
    if (createError.message.includes('already been registered')) {
      // A double-click racing the first request lands here; treat it as already sent.
      if (await requestIdSeen(supabaseAdmin, requestId)) return alreadySent();
      throw new Error('This email is already registered. Use "Re-invite" for existing users.');
    }
    throw createError;
  }

  if (!newUser.user) {
    throw new Error("Failed to create user");
  }

  const userId = newUser.user.id;

  // Create/update profile
  await supabaseAdmin.from('profiles').upsert({
    id: userId,
    email,
    full_name: fullName,
    profile_photo_url: profilePhotoUrl || null,
    phone_number: phoneNumber || null,
    hourly_wage: hourlyWage || null,
    birthday: birthday || null,
  });

  // Add wage history if provided
  if (hourlyWage) {
    const today = new Date().toISOString().split('T')[0];
    await supabaseAdmin.from('wage_history').upsert({
      user_id: userId,
      hourly_wage: hourlyWage,
      effective_date: today,
    });
  }

  // One person = one role. The signup trigger already seeded a row (the invited role with drizzle 0152,
  // team_member before it): setUserRole updates that ONE row in place (no-op when it already matches),
  // inserts if there is none, and collapses any extra rows. Works before and after the one-role index.
  await setUserRole(supabaseAdmin, userId, role);

  // Assign location if provided
  if (locationId) {
    await supabaseAdmin
      .from('user_locations')
      .upsert({ user_id: userId, location_id: locationId }, { onConflict: 'user_id,location_id' });

    // If role is org_admin, auto-add to organization_members so they see the org in the picker
    if (role === 'org_admin') {
      const { data: locData } = await supabaseAdmin
        .from('locations')
        .select('organization_id')
        .eq('id', locationId)
        .single();
      
      if (locData?.organization_id) {
        await supabaseAdmin
          .from('organization_members')
          .upsert(
            { user_id: userId, organization_id: locData.organization_id, org_role: 'admin' },
            { onConflict: 'user_id,organization_id' }
          );
      }
    }
  }

  // New users get a 6-digit punch PIN automatically (Jordan, Dec 25 2026). Runs after user_locations
  // is written. Uniqueness is database-wide (all stores, active and inactive), like admin_save_six_digit_pin.
  // Stores the bcrypt hash in pin_pending and the
  // readable copy in pin_pending_plaintext, same as admin_save_six_digit_pin. Never blocks the invite,
  // never emails the PIN, never logs it.
  let assignedPunchPin: string | null = null;
  try {
    const pinResult = await assignNewUserSixDigitPin(supabaseAdmin, {
      userId,
      actorId: requestingUserId,
      userMetadata: newUser.user.user_metadata ?? null,
    });
    if (pinResult.status === 'assigned') assignedPunchPin = pinResult.pin;
    console.log(`[user-service] New-user 6-digit PIN: ${pinResult.status}${'reason' in pinResult ? ` (${pinResult.reason})` : ''}`);
  } catch (_pinError) {
    console.error('[user-service] New-user 6-digit PIN assignment failed');
  }

  if ((await recordInviteRequest(supabaseAdmin, { requestId, userId, actorId: requestingUserId, kind: 'invite', email })) === 'duplicate') {
    return alreadySent();
  }

  // Generate password reset link
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const redirectTo = getRedirectUrl(req, supabaseUrl);
  
  const { data: resetData, error: resetError } = await supabaseAdmin.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: { redirectTo },
  });

  if (resetError) {
    console.error("Password reset link generation failed:", resetError);
  }

  const resetLink = buildSafeSetPasswordLink(redirectTo, resetData?.properties) ?? resetData?.properties?.action_link ?? null;

  const demoOrg = await isDemoLocation(supabaseAdmin, locationId);

  // Send branded invite email directly via email_queue (stubbed for demo orgs)
  if (resetLink && !demoOrg) {
    try {
      const branding = await getOrgBranding(supabaseAdmin, locationId);

      await queueEmailDirect(supabaseAdmin, {
        from: "CrooHQ Hiring <hiring@croohq.email>",
        to: [email],
        subject: `Welcome to ${branding.displayName}${branding.locName ? ` - ${branding.locName}` : ''}!`,
        html: wrapEmail(`
          ${renderEmailHeader({ title: "Welcome to the Team!", logoUrl: branding.logo.logoUrl, alt: branding.logo.alt, line1: branding.displayName, line2: branding.locName })}
          <tr><td style="padding:28px 32px;">
            <div style="text-align:center;margin-bottom:24px;font-size:48px;">🎉</div>
            <p style="color:${textColor};font-size:18px;margin:0 0 20px;">Hey ${fullName}!</p>
            <p style="color:${textColor};font-size:15px;line-height:1.7;margin:0 0 24px;"><strong>Congratulations!</strong> You've been invited to join <strong style="color:${primaryColor};">${branding.displayName}</strong>${branding.locName ? ` at the <strong>${branding.locName}</strong> location` : ''}.</p>
            <div style="background:#fafaf8;border-radius:16px;padding:24px;margin-bottom:24px;">
              <p style="color:${primaryColor};font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1px;margin:0 0 12px;">Next Steps</p>
              <p style="color:${textColor};font-size:14px;line-height:1.6;margin:0;">Click the button below to set your password and get started. Once you're in, your manager will add you to the schedule.</p>
            </div>
            <div style="text-align:center;margin:28px 0;"><a href="${resetLink}" style="display:inline-block;background:${accentColor};color:#fff;text-decoration:none;padding:14px 36px;border-radius:10px;font-weight:600;font-size:15px;">Set Your Password</a></div>
            <p style="color:#999;font-size:12px;text-align:center;">This link expires in 24 hours.</p>
          </td></tr>
          ${getEmailFooter()}`),
        source: 'invite',
        dedupKey: `invite_${userId}_${requestId}`,
      });
    } catch (emailError) {
      console.error("Failed to queue invite email:", emailError);
    }
  }

  if (demoOrg) {
    console.log(`[demo] Stubbed invite email for ${email} (location ${locationId})`);
  }

  return new Response(JSON.stringify({
    success: true,
    userId,
    message: "User invited successfully",
    demoStubbed: demoOrg || undefined,
    resetLink,
    // The PIN just assigned (null if skipped or failed); admins can also reveal it later with the eye button.
    punchPin: assignedPunchPin,
    punchPinAssigned: assignedPunchPin !== null,
  }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// ACTION: resend-invite
// ============================================================================

async function handleResendInvite(req: Request, supabaseAdmin: any, requestingUserId: string): Promise<Response> {
  await verifyAdminRole(supabaseAdmin, requestingUserId);
  
  const { userId, newEmail: rawNewEmail, requestId: rawRequestId, allowTypoDomain, confirmEmailChange }: ResendInvitePayload = await req.json();

  if (!userId) {
    throw new Error("User ID is required");
  }
  if (!(await canManageTarget(supabaseAdmin, requestingUserId, userId))) return forbidden();
  const requestId = typeof rawRequestId === 'string' && UUID_RE.test(rawRequestId) ? rawRequestId : crypto.randomUUID();

  // Get current profile
  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('email, full_name')
    .eq('id', userId)
    .single();

  if (profileError || !profile) {
    throw new Error("User not found");
  }

  const currentEmail = normalizeEmail(profile.email);
  let newEmail: string | null = null;
  if (rawNewEmail !== undefined && rawNewEmail !== null && rawNewEmail !== '') {
    const checked = checkEmail(rawNewEmail, allowTypoDomain);
    if ('error' in checked) return checked.error;
    if (checked.email !== currentEmail) newEmail = checked.email;
  }
  if (newEmail) {
    if (normalizeEmail(confirmEmailChange?.from) !== currentEmail || normalizeEmail(confirmEmailChange?.to) !== newEmail) {
      return jsonResponse({ error: 'Email changed since you opened this, refresh' }, 409);
    }
  }
  const emailToUse = newEmail || profile.email;

  if ((await recordInviteRequest(supabaseAdmin, { requestId, userId, actorId: requestingUserId, kind: 'resend', email: emailToUse })) === 'duplicate') {
    return alreadySent();
  }

  // Login email change: auth first, then profile; roll auth back if the profile fails.
  if (newEmail) {
    const { error: updateEmailError } = await supabaseAdmin.auth.admin.updateUserById(userId, { email: newEmail });
    if (updateEmailError) throw updateEmailError;

    const { error: profileUpdateError } = await supabaseAdmin.from('profiles').update({ email: newEmail }).eq('id', userId);
    if (profileUpdateError) {
      await supabaseAdmin.auth.admin.updateUserById(userId, { email: profile.email });
      throw new Error('Could not update the email. Nothing was changed.');
    }
    await supabaseAdmin.from('invite_requests').insert({
      request_id: crypto.randomUUID(), user_id: userId, actor_id: requestingUserId,
      kind: 'email_change', from_email: profile.email, to_email: newEmail,
    });
  }

  // Generate reset link
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const redirectTo = getRedirectUrl(req, supabaseUrl);
  
  const { data: resetData, error: resetError } = await supabaseAdmin.auth.admin.generateLink({
    type: 'recovery',
    email: emailToUse,
    options: { redirectTo },
  });

  if (resetError) throw resetError;

  const resetLink = buildSafeSetPasswordLink(redirectTo, resetData?.properties) ?? resetData.properties.action_link;

  // Get user's location for branding
  let locationId: string | null = null;
  try {
    const { data: userLoc } = await supabaseAdmin
      .from('user_locations')
      .select('location_id')
      .eq('user_id', userId)
      .limit(1)
      .single();
    locationId = userLoc?.location_id || null;
  } catch (_) {}

  const demoOrg = await isDemoLocation(supabaseAdmin, locationId);

  // Send resend email directly via email_queue (stubbed for demo orgs)
  if (demoOrg) {
    console.log(`[demo] Stubbed resend-invite email for ${emailToUse} (location ${locationId})`);
  } else try {
    const branding = await getOrgBranding(supabaseAdmin, locationId);
    const fullNameForEmail = (profile.full_name || '').trim() || 'there';

    await queueEmailDirect(supabaseAdmin, {
      from: "CrooHQ <hiring@croohq.email>",
      to: [emailToUse],
      subject: `Your CrooHQ Invite - ${branding.displayName}`,
      html: wrapEmail(`
        ${renderEmailHeader({ title: "Set Your Password", logoUrl: branding.logo.logoUrl, alt: branding.logo.alt, line1: branding.displayName, line2: branding.locName })}
        <tr><td style="padding:28px 32px;">
          <p style="color:${textColor};font-size:18px;margin:0 0 20px;">Hey ${fullNameForEmail}!</p>
          <p style="color:${textColor};font-size:15px;line-height:1.7;margin:0 0 24px;">Your manager has re-sent your invite to <strong style="color:${primaryColor};">${branding.displayName}</strong>. Click below to set your password and get started.</p>
          <div style="text-align:center;margin:28px 0;"><a href="${resetLink}" style="display:inline-block;background:${accentColor};color:#fff;text-decoration:none;padding:14px 36px;border-radius:10px;font-weight:600;font-size:15px;">Set Your Password</a></div>
          <p style="color:#999;font-size:12px;text-align:center;">This link expires in 24 hours.</p>
        </td></tr>
        ${getEmailFooter()}`),
      source: 'resend_invite',
      dedupKey: `resend_invite_${userId}_${requestId}`,
    });
  } catch (emailError) {
    console.error("Failed to queue resend email:", emailError);
  }

  return new Response(JSON.stringify({
    success: true,
    message: newEmail ? 'Invitation sent to new email' : 'Invitation resent',
    demoStubbed: demoOrg || undefined,
    resetLink,
  }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// ACTION: delete
// ============================================================================

async function handleDelete(req: Request, supabaseAdmin: any, requestingUserId: string): Promise<Response> {
  let body: unknown = null;
  try { body = await req.json(); } catch { body = null; }
  const result = await runPermDelete(supabaseAdmin, requestingUserId, body, Deno.env.get('SUPABASE_URL') ?? '');
  return jsonResponse(result.body, result.status);
}

// ============================================================================
// ACTION: toggle-status
// ============================================================================

async function handleToggleStatus(req: Request, supabaseAdmin: any, requestingUserId: string): Promise<Response> {
  await verifyAdminRole(supabaseAdmin, requestingUserId);
  
  const { userId, isActive }: ToggleStatusPayload = await req.json();

  if (!userId) {
    throw new Error("User ID is required");
  }

  const { error: updateError } = await supabaseAdmin
    .from('profiles')
    .update({ is_active: isActive })
    .eq('id', userId);

  if (updateError) throw updateError;

  console.log(`[user-service] User ${userId} ${isActive ? 'activated' : 'deactivated'}`);

  return new Response(JSON.stringify({
    success: true,
    message: `User ${isActive ? 'activated' : 'deactivated'} successfully`,
  }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// ACTION: set-password
// ============================================================================

async function handleSetPassword(req: Request, supabaseAdmin: any, requestingUserId: string): Promise<Response> {
  await verifyAdminRole(supabaseAdmin, requestingUserId);
  
  const { userId, password }: SetPasswordPayload = await req.json();

  if (!userId || !password) {
    throw new Error("userId and password are required");
  }

  if (password.length < 10) {
    throw new Error("Password must be at least 10 characters");
  }

  const weak = [
    /^(.)\1+$/,                    // all same character
    /^(?:0123|1234|2345|3456|4567|5678|6789|abcd|qwer)/i,
  ];
  const commonWords = /(password|croohq|welcome|letmein|qwerty|123456)/i;
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;

  if (classes < 3) {
    throw new Error("Password must include at least three of: lowercase, uppercase, number, symbol");
  }
  if (commonWords.test(password) || weak.some((r) => r.test(password))) {
    throw new Error("Password is too easily guessable — choose something less predictable");
  }


  const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, { password });

  if (error) throw error;

  console.log(`[user-service] Password updated for user ${userId}`);

  return new Response(JSON.stringify({
    success: true,
    message: "Password updated successfully",
  }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// MAIN ROUTER
// ============================================================================

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Parse body once - action can come from query string OR body
    const url = new URL(req.url);
    const queryAction = url.searchParams.get('action');
    
    // Clone request so body can be read by handlers too
    const bodyText = await req.text();
    let body: any = {};
    try { body = bodyText ? JSON.parse(bodyText) : {}; } catch { body = {}; }
    const action = queryAction || body.action || 'invite';
    
    // Create a new request with the same body for handlers that call req.json()
    const clonedReq = new Request(req.url, {
      method: req.method,
      headers: req.headers,
      body: bodyText,
    });

    // Public, allowlisted: the reset page asks if its link is still good. Never redeems
    // the token and never returns who it belongs to.
    if (action === 'check-recovery-token') {
      if (req.method !== 'POST') return jsonResponse({ valid: false });
      const th = body?.tokenHash;
      if (typeof th !== 'string' || th.length === 0 || th.length > 200) return jsonResponse({ valid: false });
      const { data, error } = await supabaseAdmin.rpc('check_recovery_token', { _token_hash: th });
      if (error) return jsonResponse({ error: 'unavailable' }, 503);
      return jsonResponse({ valid: data === true });
    }

    const authHeader = req.headers.get("Authorization");
    const requestingUserId = await getRequestingUserId(supabaseAdmin, authHeader);

    console.log(`[user-service] Action: ${action}, RequestedBy: ${requestingUserId}`);

    switch (action) {
      case 'invite':
        return await handleInvite(body as InviteUserPayload, clonedReq, supabaseAdmin, requestingUserId);
      
      case 'resend-invite':
        return await handleResendInvite(clonedReq, supabaseAdmin, requestingUserId);
      
      case 'delete':
        return await handleDelete(clonedReq, supabaseAdmin, requestingUserId);
      
      case 'toggle-status':
        return await handleToggleStatus(clonedReq, supabaseAdmin, requestingUserId);
      
      case 'set-password':
        return await handleSetPassword(clonedReq, supabaseAdmin, requestingUserId);
      
      case 'delete-auth-user': {
        const result = await runDeleteAuthUser(supabaseAdmin, requestingUserId, body);
        return jsonResponse(result.body, result.status);
      }

      default:
        return new Response(JSON.stringify({ error: `Unknown action: ${action}` }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
    }
  } catch (error: unknown) {
    console.error('[user-service v2] Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    // Auth failures must surface as 401/403 so smoke checks and callers can
    // distinguish "not allowed" from "bad request".
    const authFailures = ['Missing authorization header', 'Invalid token', 'Unauthorized'];
    const forbidden = errorMessage.toLowerCase().includes('admin');
    const status = authFailures.includes(errorMessage) ? 401 : forbidden ? 403 : 400;
    return new Response(JSON.stringify({ error: errorMessage }), {
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

});
