// @ts-nocheck
// Shared tablet mode "Open app" sessions. Logic + checks live in ./logic.ts (unit-tested).
// verify_jwt = false in config.toml: this function verifies the bearer itself (device JWT for
// begin, the employee's tablet JWT for end), like punch-device-service.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { runBegin, runEnd } from "./logic.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Never log request bodies here: begin carries the employee's punch code.
const log = (event: string, fields: Record<string, unknown>) => console.log('[tablet-session-service]', event, JSON.stringify(fields));

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ status: 'error' }, 405);

  let payload: Record<string, unknown> | null = null;
  try { payload = await req.json(); } catch { return json({ status: 'error' }, 400); }
  const action = payload?.action;

  const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');

  const getCaller = async () => {
    if (!token) return null;
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data?.user?.id) return null;
    return { userId: data.user.id, isPunchDevice: data.user.user_metadata?.is_punch_device === true };
  };

  try {
    if (action === 'begin') {
      const r = await runBegin(payload, {
        getCaller,
        getDevice: async (deviceId) => {
          const { data } = await sb.from('punch_clock_devices')
            .select('id, auth_user_id, location_id, revoked_at, device_secret_hash').eq('id', deviceId).maybeSingle();
          return data ?? null;
        },
        sha256Hex,
        checkCode: async (deviceId, code) => {
          const { data, error } = await sb.rpc('tablet_session_check_code', { _device_id: deviceId, _code: code });
          if (error) { log('check_error', { deviceId }); return null; }
          return data;
        },
        getUserEmail: async (userId) => {
          const { data } = await sb.auth.admin.getUserById(userId);
          return data?.user?.email ?? null;
        },
        mintSession: async (email) => {
          const { data: link, error } = await sb.auth.admin.generateLink({ type: 'magiclink', email });
          const tokenHash = link?.properties?.hashed_token;
          if (error || !tokenHash) { log('mint_link_error', { message: error?.message ?? 'no token' }); return null; }
          const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
          let v = await anon.auth.verifyOtp({ token_hash: tokenHash, type: 'magiclink' });
          if (v.error || !v.data?.session) {
            // Newer auth servers name it 'email'. A token can only be used once, so mint a fresh one.
            const again = await sb.auth.admin.generateLink({ type: 'magiclink', email });
            const h2 = again.data?.properties?.hashed_token;
            if (!h2) return null;
            v = await anon.auth.verifyOtp({ token_hash: h2, type: 'email' });
          }
          if (v.error || !v.data?.session) { log('mint_verify_error', { message: v.error?.message ?? 'no session' }); return null; }
          const s = v.data.session;
          return { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? null };
        },
        recordSession: async ({ deviceId, userId, locationId, authSessionId, ttlSeconds }) => {
          const { data, error } = await sb.rpc('tablet_session_record', {
            _device_id: deviceId, _user_id: userId, _location_id: locationId, _auth_session_id: authSessionId, _ttl_seconds: ttlSeconds,
          });
          if (error) { log('record_error', { deviceId, message: error.message }); return null; }
          return data;
        },
        revokeMinted: async (accessToken) => { await sb.auth.admin.signOut(accessToken, 'local'); },
        logAttempt: async ({ deviceId, locationId, outcome }) => {
          await sb.from('tablet_session_attempts').insert({ device_id: deviceId, location_id: locationId, outcome });
        },
        log,
      });
      return json(r.body, r.status);
    }

    if (action === 'end') {
      const r = await runEnd(payload, {
        getCaller,
        endSession: async (id, userId, reason) => {
          const { data, error } = await sb.rpc('tablet_session_end', { _tablet_session_id: id, _user_id: userId, _reason: reason });
          if (error) { log('end_error', { id, message: error.message }); return false; }
          return data === true;
        },
        signOutCaller: async () => { if (token) await sb.auth.admin.signOut(token, 'local'); },
        log,
      });
      return json(r.body, r.status);
    }

    return json({ status: 'error' }, 400);
  } catch (e) {
    log('unhandled', { action, message: (e as Error)?.message ?? 'error' });
    return json({ status: 'error', message: "Couldn't open the app. Try again." }, 500);
  }
});
