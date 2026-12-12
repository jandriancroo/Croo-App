// Toast live robot — Homemade Toast integration, live fetcher.
//
// Signs into Toast Web ONCE (Auth0 + TOTP from the saved setup key), then
// polls during store hours every POLL_SECONDS (default 90 s), pulling each
// store's Sales Summary via the report-generator API using the browser's own
// session, normalizing it, and posting the SAME day payload as the nightly
// export robot to `toast-sync` (data_source='live').
//
// Punches (labor pairing) are intentionally NOT ingested yet — read-only
// recon captured the shape; writing labor needs explicit owner sign-off.
//
// Env (GitHub secrets):
//   SUPABASE_URL, SUPABASE_ANON_KEY, CRON_SECRET and/or TOAST_RUNNER_SECRET
//   TOAST_LOGIN_EMAIL, TOAST_LOGIN_PASSWORD, TOAST_TOTP_SECRET
//   POLL_SECONDS (default 90), MAX_RUN_MINUTES (default 320), ONESHOT=1 (test)
//   POLL_START_LOCAL / POLL_END_LOCAL (default 09:00 / 23:00 store-local)
//   RUN_NOW=1 + optional BUSINESS_DATE=YYYY-MM-DD (session-only one-shot)
//   SESSION_PROBE=1 (5:00 AM PT session-only yesterday sales check; never a password login)
//   TEST_FULL_LOGIN=1 (fresh browser password+TOTP; counts toward 4/day)

import { chromium } from 'playwright';
import crypto from 'node:crypto';

const { SUPABASE_URL, SUPABASE_ANON_KEY, CRON_SECRET, TOAST_RUNNER_SECRET } = process.env;
const POLL_SECONDS = parseInt(process.env.POLL_SECONDS || '90', 10);
const MAX_RUN_MINUTES = parseFloat(process.env.MAX_RUN_MINUTES || '320');
const ONESHOT = process.env.ONESHOT === '1';

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !(CRON_SECRET || TOAST_RUNNER_SECRET)) {
  console.error('❌ Missing SUPABASE_URL / SUPABASE_ANON_KEY / (CRON_SECRET or TOAST_RUNNER_SECRET)');
  process.exit(1);
}

function authHeaders() {
  const h = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
  };
  if (CRON_SECRET) h['x-cron-secret'] = CRON_SECRET;
  if (TOAST_RUNNER_SECRET) h['x-toast-runner-secret'] = TOAST_RUNNER_SECRET;
  return h;
}
// Email, password, and TOTP are only used if the saved session is rejected.
// Checked inside signInOnce. A present session file does not need them.
const TOAST_TOTP_SECRET = process.env.TOAST_TOTP_SECRET;

// ── TOTP (RFC 6238, 6 digits / 30 s — same as Google Authenticator) ──
function b32decode(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of s.replace(/=+$/, '')) { const v = A.indexOf(ch.toUpperCase()); if (v >= 0) bits += v.toString(2).padStart(5, '0'); }
  const out = []; for (let i = 0; i + 8 <= bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(out);
}
function totp(secret, at = Date.now()) {
  const s = secret.replace(/\s+/g, '').toUpperCase();
  const key = b32decode(s);
  const counter = Math.floor(at / 30000);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const h = crypto.createHmac('sha1', key).update(buf).digest();
  const off = h[h.length - 1] & 0x0f;
  const code = ((h[off] & 0x7f) << 24 | h[off + 1] << 16 | h[off + 2] << 8 | h[off + 3]) % 1e6;
  return String(code).padStart(6, '0');
}

async function callService(action, body = {}) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/toast-service`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ action, ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`toast-service ${action} failed: ${JSON.stringify(j)}`);
  return j;
}

function postToSync(days) {
  return fetch(`${SUPABASE_URL}/functions/v1/toast-sync`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ action: 'ingest', days }),
  });
}

// Store-local wall clock helpers (POS stores can be in any tz; Coop's = Central).
function localParts(tz, at = new Date()) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  const h = parseInt(p.hour === '24' ? '00' : p.hour, 10);
  return { date: `${p.year}-${p.month}-${p.day}`, hour: h, minute: parseInt(p.minute, 10), dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}

const toMin = (t) => parseInt(t.slice(0, 2), 10) * 60 + parseInt(t.slice(3, 5), 10);

// Fixed local poll window in the store's own timezone (not store open hours).
// Defaults cover 9 AM–11 PM local so late labor still lands. Override with
// POLL_START_LOCAL / POLL_END_LOCAL as HH:MM. FORCE_WINDOW=1 always allows.
function parseHm(v, fallback) {
  const s = String(v || fallback);
  const m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return toMin(fallback);
  return Math.min(23 * 60 + 59, Math.max(0, parseInt(m[1], 10) * 60 + parseInt(m[2], 10)));
}
const POLL_START_MIN = parseHm(process.env.POLL_START_LOCAL, '09:00');
const POLL_END_MIN = parseHm(process.env.POLL_END_LOCAL, '23:00');

function inWindow(store) {
  if (process.env.FORCE_WINDOW === '1' || process.env.RUN_NOW === '1') return true;
  const { hour, minute } = localParts(store.timezone);
  const nowMin = hour * 60 + minute;
  if (POLL_START_MIN <= POLL_END_MIN) return nowMin >= POLL_START_MIN && nowMin <= POLL_END_MIN;
  // Overnight window (e.g. 22:00–06:00)
  return nowMin >= POLL_START_MIN || nowMin <= POLL_END_MIN;
}

async function signInOnce(browser) {
  for (const k of ['TOAST_LOGIN_EMAIL', 'TOAST_LOGIN_PASSWORD', 'TOAST_TOTP_SECRET']) {
    if (!process.env[k]) throw new Error(`Missing ${k}. Saved Toast sign-in was rejected, and a fresh login needs it.`);
  }
  const email = String(process.env.TOAST_LOGIN_EMAIL || '').trim();
  const password = String(process.env.TOAST_LOGIN_PASSWORD || '');
  if (!email.includes('@')) throw new Error('TOAST_LOGIN_EMAIL does not look like an email after parsing (no @).');

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(`
    Object.defineProperty(navigator,'webdriver',{get:()=>undefined});
    Object.defineProperty(navigator,'languages',{get:()=>['en-US','en']});
    Object.defineProperty(navigator,'plugins',{get:()=>[1,2,3,4,5]});
    window.chrome = window.chrome || {runtime:{}};
  `);
  const page = await ctx.newPage();
  const shot = async (name) => {
    try {
      await page.screenshot({ path: `shots/login_${name}.png`, fullPage: true });
      console.log(`📸 shots/login_${name}.png · ${page.url().slice(0, 120)}`);
    } catch (e) {
      console.warn(`📸 ${name} failed: ${e.message}`);
    }
  };
  const assertNoHuman = async (where) => {
    const c = (await page.content().catch(() => '')).toLowerCase();
    if (c.includes('verify you are human') || c.includes('checking your browser')) {
      await shot(`human_check_${where}`);
      throw new Error(`Stuck at Toast human check at ${where}. Not clicking through.`);
    }
  };
  const headingText = async () => {
    const t = (await page.innerText('body').catch(() => '')).replace(/\s+/g, ' ').trim();
    return t.slice(0, 220);
  };
  const failHere = async (step, extra = '') => {
    await shot(`fail_${step}`);
    const visible = await headingText();
    throw new Error(`Login failed at step "${step}" (url=${page.url()}). ${extra} Visible: ${visible || '(empty)'}`);
  };
  const clickContinue = async () => {
    const candidates = [
      'button[type=submit][name=action]',
      'button[type=submit]',
      'button:has-text("Continue")',
      'button:has-text("Log in")',
      'button:has-text("Verify")',
      'button:has-text("Submit")',
    ];
    for (const sel of candidates) {
      const loc = page.locator(sel).first();
      if (await loc.count().catch(() => 0)) {
        try {
          await loc.click({ timeout: 5000 });
          return sel;
        } catch {}
      }
    }
    throw new Error('No Continue/submit button found');
  };
  const fillFirst = async (selectors, value, label) => {
    for (const sel of selectors) {
      const loc = page.locator(sel).first();
      try {
        await loc.waitFor({ state: 'visible', timeout: 8000 });
        await loc.click({ timeout: 3000 });
        await loc.fill('');
        await loc.type(value, { delay: 25 });
        const got = await loc.inputValue().catch(() => '');
        if (got && got.length === value.length) {
          console.log(`✏️ filled ${label} via ${sel} (len=${got.length})`);
          return sel;
        }
        // React-controlled: try fill() again
        await loc.fill(value);
        const got2 = await loc.inputValue().catch(() => '');
        if (got2 && got2.length === value.length) {
          console.log(`✏️ filled ${label} via ${sel} fill() (len=${got2.length})`);
          return sel;
        }
        console.warn(`✏️ ${sel} visible but value len=${got2.length} expected=${value.length}`);
      } catch {}
    }
    return null;
  };

  // ── Step 1: open login / identifier ──
  console.log('Login step 1: open Toast login');
  await page.goto('https://www.toasttab.com/login', { waitUntil: 'domcontentloaded', timeout: 90000 });
  for (let i = 0; i < 90; i++) {
    const c = (await page.content().catch(() => 'just a moment')).toLowerCase();
    if (!c.includes('just a moment') && !c.includes('security verification') && !c.includes('checking your browser')) break;
    await page.waitForTimeout(1000);
  }
  await assertNoHuman('after_goto');
  // Wait until Auth0 identifier or username field is present
  try {
    await page.waitForSelector(
      'input#username, input[name=username], input[type=email], input[inputmode=email]',
      { timeout: 90000 },
    );
  } catch {
    await failHere('1_identifier_missing');
  }
  await shot('01_identifier');

  // ── Step 2: type email + Continue ──
  console.log('Login step 2: type email + Continue');
  const emailSel = await fillFirst(
    ['input#username', 'input[name=username]', 'input[type=email]', 'input[inputmode=email]', 'input[autocomplete=username]'],
    email,
    'email',
  );
  if (!emailSel) await failHere('2_email_fill');
  // Confirm field actually holds something with @ before submitting
  {
    const v = await page.locator(emailSel).inputValue().catch(() => '');
    if (!v.includes('@')) await failHere('2_email_empty_after_fill', `inputValue_len=${v.length}.`);
  }
  await shot('02_email_typed');
  try { await clickContinue(); } catch (e) { await failHere('2_email_continue', e.message); }
  await page.waitForTimeout(1500);
  await assertNoHuman('after_email');

  // ── Step 3: password page ──
  console.log('Login step 3: password');
  try {
    await page.waitForSelector('input#password, input[name=password], input[type=password]', { timeout: 60000 });
  } catch {
    // Maybe still on identifier — try Continue once more if email still there
    try {
      const still = await page.locator('input#username, input[name=username]').first().inputValue().catch(() => '');
      if (still) await clickContinue();
      await page.waitForSelector('input#password, input[name=password], input[type=password]', { timeout: 30000 });
    } catch {
      await failHere('3_password_missing');
    }
  }
  await shot('03_password');
  const pwSel = await fillFirst(
    ['input#password', 'input[name=password]', 'input[type=password]'],
    password,
    'password',
  );
  if (!pwSel) await failHere('3_password_fill');
  await shot('04_password_typed');
  try { await clickContinue(); } catch (e) { await failHere('3_password_continue', e.message); }
  await page.waitForTimeout(2500);
  await assertNoHuman('after_password');

  // ── Step 4: MFA / TOTP ──
  console.log('Login step 4: MFA / TOTP');
  const totpAttempts = process.env.TEST_FULL_LOGIN === '1' ? 2 : 3;
  let landed = false;
  for (let a = 0; a < totpAttempts; a++) {
    // Already signed in?
    if (/toasttab\.com\/restaurants/i.test(page.url())) { landed = true; break; }
    const codeSel = await page.waitForSelector(
      'input#code, input[name=code], input[inputmode=numeric], input[autocomplete=one-time-code]',
      { timeout: 20000 },
    ).catch(() => null);
    if (!codeSel) {
      // Maybe password error bounced us back, or already past MFA
      if (/toasttab\.com\/restaurants/i.test(page.url())) { landed = true; break; }
      if (/login\/identifier|login\/password/i.test(page.url())) {
        await failHere('4_bounced_before_mfa');
      }
      break;
    }
    await shot(a === 0 ? '05_mfa' : `05_mfa_retry${a}`);
    // Remember this device if offered
    try {
      const remember = page.locator('input[type=checkbox]#rememberBrowser, input[type=checkbox][name=rememberBrowser], label:has-text("Remember") input[type=checkbox], input[type=checkbox]').first();
      if (await remember.count()) {
        const checked = await remember.isChecked().catch(() => false);
        if (!checked) await remember.check({ force: true }).catch(() => {});
        console.log('☑️ remember-this-device checked if present');
      }
    } catch {}
    // Wait for a fresh TOTP window if near the end of the period (2nd try always waits)
    {
      const r = Math.floor(Date.now() / 1000) % 30;
      const waitSec = (a === 0 && r < 22) ? 0 : (31 - r);
      if (waitSec > 0) {
        console.log(`⏳ waiting ${waitSec}s for fresh TOTP window`);
        await page.waitForTimeout(waitSec * 1000);
      }
    }
    const code = totp(TOTP_TOTP_SECRET_V);
    const filled = await fillFirst(
      ['input#code', 'input[name=code]', 'input[inputmode=numeric]', 'input[autocomplete=one-time-code]'],
      code,
      'totp',
    );
    if (!filled) await failHere('4_totp_fill');
    await shot(a === 0 ? '06_mfa_typed' : `06_mfa_typed_retry${a}`);
    try { await clickContinue(); } catch (e) { await failHere('4_totp_continue', e.message); }
    await page.waitForTimeout(3000);
    await assertNoHuman('after_totp');
    try {
      await page.waitForURL(/toasttab\.com\/restaurants/, { timeout: 25000 });
    } catch {}
    if (/toasttab\.com\/restaurants/i.test(page.url())) { landed = true; break; }
  }

  if (!landed && !/toasttab\.com\/restaurants/i.test(page.url())) {
    try {
      await page.goto('https://www.toasttab.com/restaurants/admin/home', { waitUntil: 'domcontentloaded', timeout: 30000 });
    } catch {}
  }
  if (!/toasttab\.com\/restaurants/i.test(page.url())) {
    await failHere('5_admin_landing');
  }
  await shot('07_admin');
  try { await page.locator("[aria-label='Close']").first().click({ timeout: 3000 }); } catch {}
  try { await page.locator("button:has-text('Reject Non-Necessary')").click({ timeout: 4000 }); } catch {}
  console.log('✅ Toast sign-in OK');
  return { ctx, page };
}
let TOTP_TOTP_SECRET_V;

// Fetch inside the signed-in browser session (cookies + bot checks apply).
async function pageFetch(page, url, body) {
  return await page.evaluate(async ({ url, body }) => {
    const r = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
    });
    let json = null;
    try { json = await r.json(); } catch {}
    return { status: r.status, json };
  }, { url, body });
}

function reportBody(restaurantGuid, date /* yyyy-MM-dd */) {
  return {
    reportName: 'sales/SalesSummary',
    locations: [[{ locationGuid: restaurantGuid, locationType: 'RESTAURANT' }]],
    dateRanges: { customDateRanges: [{ startDateYYYYMMDD: date.replaceAll('-', ''), endDateYYYYMMDD: date.replaceAll('-', '') }] },
    parameters: {
      filterDiningOptions: false, filterDaysOfWeek: false, filterEmployees: false,
      filterServices: false, filterSources: false, filterServiceAreas: false,
      filterRevenueCenters: false, filterHourOfDay: false, filterHoursAndMinutes: false,
    },
    renderer: 'JSON',
    dispatcher: { type: 'LIVE' },
  };
}

// Normalize the SalesSummary results JSON into the shared toast-sync Day payload.
function normalize(results) {
  const net = Number(results?.netSales?.[0]?.netSales ?? 0);
  const dayRow = results?.trendsByDate?.[0] ?? {};
  const hourly = (results?.trendsByHour ?? []).map((h) => ({
    hour: `${String(h.hourOfDay).padStart(2, '0')}:00`,
    sales: Number(h.netSales ?? 0),
    checksCount: Number(h.orderCount ?? 0),
  }));
  // Only subtype-less rows — subtype rows are breakdowns of the same total.
  const tenders = (results?.paymentTypesSummary ?? [])
    .filter((p) => p.paymentSubtype == null)
    .map((p) => ({
      label: String(p.paymentType ?? 'UNKNOWN'),
      count: Number(p.paymentCount ?? 0),
      amount: Number(p.paymentAmount ?? 0),
      tips: Number(p.tipAmount ?? 0),
    }));
  const tips = Number(results?.employeeTips?.[0]?.tipsCollected ?? 0);
  return {
    netSales: Math.round(net * 100) / 100,
    guestCount: Number(dayRow.guestCount ?? 0),
    checkCount: Number(dayRow.orderCount ?? 0),
    hourly,
    payments: { tenders, total_tips: tips },
    raw: { diningOptions: results?.diningOptions, revenueCenters: results?.revenueCenters, services: results?.services, discounts: results?.discounts, netSales: results?.netSales, employeeTips: results?.employeeTips, paymentTypesSummary: results?.paymentTypesSummary, taxSummary: results?.taxSummary },
  };
}

async function pollOnce(page, store, date) {
  const { status: s1, json: j1 } = await pageFetch(page, 'https://www.toasttab.com/api/service/report-generator/v1/reportRequest', reportBody(store.restaurantGuid, date));
  if (s1 !== 200 || !j1?.reportRequestGuid) return { error: `reportRequest status ${s1}` };
  for (let t = 0; t < 20; t++) {
    const { status: s2, json: j2 } = await pageFetch(page, `https://www.toasttab.com/api/service/report-generator/v1/reportRequest/${j1.reportRequestGuid}/results`);
    if (s2 === 200 && j2 && !('status' in j2)) {
      const out = normalize(j2);
      const items = await fetchItems(page, date).catch((e) => { console.warn(`🍕 ${date}: items error ${e.message}`); return null; });
      if (Array.isArray(items) && items.length) out.items = items;
      return out;
    }
    if (s2 !== 200 && s2 !== 404) return { error: `results status ${s2}` };
    if (j2?.status === 'FAILED') return { error: `report FAILED: ${j2?.errorMessage ?? ''}` };
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { error: 'report did not complete' };
}

// ── Punches (read-only) ─────────────────────────────────────────────────────
// Replay the GetShiftsV2 GraphQL request captured from the Time Entry page
// (toast-shifts-request.json, written from the one-time capture). Dates in the
// template are rewritten to the target business date, so the same template
// works for any day. No template on disk → punch polling is skipped silently
// (sales keep flowing; labor pairing just idles).

import fs from 'node:fs';

function loadTemplate(name) {
  try {
    const p = new URL(`./${name}`, import.meta.url);
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch { return null; }
}
let SHIFTS_TPL = null;
let EMPLOYEES_TPL = null;
let LABOR_TPL = null; // captured Time Entries request (toast-labor-request.json), past dates only

function replay(tpl, target /* yyyy-MM-dd */) {
  let url = tpl.url;
  let body = tpl.body ?? null;
  const dates = (tpl.dates || []).map((d) => {
    const us = String(d).replace(/%2F/gi, '/').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    return {
      raw: d,
      compact: /^\d{8}$/.test(d),
      us: us ? (/%2F/i.test(d) ? 'enc' : 'plain') : null,
      iso: us ? `${us[3]}-${us[1]}-${us[2]}` : /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d,
    };
  });
  // The last captured date is the reference; earlier dates keep their offset
  // so a captured date-range replays as the same span around the target day.
  const end = dates.length ? dates[dates.length - 1].iso : null;
  const offsets = dates.map((d) => {
    const delta = end ? daysBetweenIso(d.iso, end) : 0;
    const to = shiftDate(target, delta);
    const usTo = `${to.slice(5, 7)}/${to.slice(8, 10)}/${to.slice(0, 4)}`;
    return { from: d.raw, to: d.us === 'enc' ? encodeURIComponent(usTo) : d.us ? usTo : d.compact ? to.replaceAll('-', '') : to };
  });
  const sub = (s) => {
    let out = s;
    for (const o of offsets) out = out.split(o.from).join(o.to);
    return out;
  };
  url = sub(url);
  if (body) body = sub(body);
  return { url, body };
}

function daysBetweenIso(a, b) {
  a = String(a).replaceAll('-', ''); b = String(b).replaceAll('-', ''); // replay passes yyyy-MM-dd
  return Math.round((Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6, 8)) -
    Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6, 8))) / 86400000);
}
function shiftDate(date, delta) {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function findShiftArrays(node, out = []) {
  if (Array.isArray(node)) {
    if (node.length && node.every((x) => x && typeof x === 'object' && ('timeClock' in x || ('inTime' in x && 'id' in x)))) out.push(node);
    else node.forEach((n) => findShiftArrays(n, out));
    return out;
  }
  if (node && typeof node === 'object') {
    Object.values(node).forEach((n) => findShiftArrays(n, out));
  }
  return out;
}

function findEmployeeRows(node, out = []) {
  if (Array.isArray(node)) {
    if (node.length && node.every((x) => x && typeof x === 'object' && ('displayFullName' in x || 'fullName' in x))) out.push(node);
    else node.forEach((n) => findEmployeeRows(n, out));
    return out;
  }
  if (node && typeof node === 'object') {
    Object.values(node).forEach((n) => findEmployeeRows(n, out));
  }
  return out;
}

function normalizeShift(shift, employees /* Map<string, name> */) {
  const tc = shift.timeClock || {};
  const dur = shift.estimatedDurationBreakdown || {};
  const emp = shift.employee || {};
  const keys = [
    emp.user ?? emp.userId, emp.restaurantUser ?? emp.restaurantUserId,
    emp.externalEmployeeId, shift.restaurantUserId,
  ].filter((k) => k != null).map(String);
  const name = keys.map((k) => employees.get(k)).find(Boolean)
    || emp.displayName || emp.name
    || (keys[0] ? `Employee ${keys[0]}` : 'Unknown');
  const tipsObj = shift.tips || {};
  const breaks = (shift.takenBreaks || []).map((b) => ({
    start: b.startDateTime || b.startTime || b.start || null,
    end: b.endDateTime || b.endTime || b.end || null,
  }));
  return {
    id: String(shift.id ?? shift.shiftId ?? crypto.randomUUID()),
    employeeName: String(name).slice(0, 160),
    toastUserId: String(emp.user ?? emp.userId ?? shift.restaurantUserId ?? keys[0] ?? ''),
    restaurantUserId: emp.restaurantUser != null ? String(emp.restaurantUser) : null,
    externalEmployeeId: emp.externalEmployeeId != null ? String(emp.externalEmployeeId) : null,
    status: String(shift.status ?? 'UNKNOWN').slice(0, 40),
    inTime: String(tc.inTime ?? shift.inTime ?? ''),
    outTime: tc.outTime ?? shift.outTime ?? null,
    jobTitle: shift.job?.title ?? shift.jobTitle ?? null,
    isTipped: Boolean(shift.isTipped),
    tips: Math.round(Number(tipsObj.totalTips ?? (Number(tipsObj.cashGratuity ?? 0) + Number(tipsObj.nonCashGratuity ?? 0))) * 100) / 100,
    payableSeconds: Number(dur.payableTime ?? 0),
    overtimeSeconds: Number(dur.overtimeDuration ?? 0),
    unpaidBreakSeconds: Number(dur.unpaidBreakTime ?? 0),
    takenBreaks: breaks,
    missedBreaks: Array.isArray(shift.missedBreaks) ? shift.missedBreaks : [],
    anomalyCount: Array.isArray(shift.shiftAnomalies) ? shift.shiftAnomalies.length : 0,
  };
}

async function fetchShifts(page, restaurantGuid, date, tpl = SHIFTS_TPL) {
  if (!tpl) return null;
  const req = replay(tpl, date);
  const { status, json } = await pageFetch(page, req.url, req.body);
  if (status !== 200) return { error: `GetShiftsV2 status ${status}` };
  const arrays = findShiftArrays(json);
  if (!arrays.length) return { error: 'no shift arrays in response' };
  const shifts = arrays.flatMap((a) => a);

  const employees = new Map();
  if (EMPLOYEES_TPL) {
    const er = replay(EMPLOYEES_TPL, date);
    const er2 = await pageFetch(page, er.url, er.body).catch(() => null);
    if (er2?.status === 200 && er2.json) {
      findEmployeeRows(er2.json).flat().forEach((e) => {
        const uid = e.user?.id ?? e.userId;
        const ruid = e.restaurantUsers?.[0]?.id ?? e.restaurantUserId ?? e.restaurantUser;
        if (uid != null) employees.set(String(uid), e.displayFullName || e.fullName || '');
        if (ruid != null) employees.set(String(ruid), e.displayFullName || e.fullName || '');
      });
    }
  }
  return shifts.map((s) => normalizeShift(s, employees));
}


// Local "9/28/26 8:21 AM" in store tz → UTC ISO.
function localToIso(txt, tz) {
  const m = String(txt || '').trim().match(/^(\d+)\/(\d+)\/(\d+)\s+(\d+):(\d+)\s*(AM|PM)$/i);
  if (!m) return null;
  let [, mo, d, y, h, mi, ap] = m; y = +y < 100 ? 2000 + +y : +y; h = +h % 12 + (ap.toUpperCase() === 'PM' ? 12 : 0);
  const guess = Date.UTC(y, +mo - 1, +d, h, +mi);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  const asLocal = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess - (asLocal - guess)).toISOString();
}
// Toast pay rates + full roster: one request to /api/restaurants/employees/users, cached 1h.
// Rate = wage override if set, else that job's default wage (cents → dollars). Salaries (>$500) skipped.
const normName = (n) => String(n || '').toLowerCase().replace(/[^a-z]/g, '');
let __wageCache = { at: 0, map: null };
async function fetchWageMap(page, locationId) {
  if (__wageCache.map && Date.now() - __wageCache.at < 3600e3) return __wageCache.map;
  try {
    const res = await page.evaluate(async (rid) => {
      const r = await fetch('/api/restaurants/employees/users', { credentials: 'include', headers: { Accept: '*/*', 'x-requested-with': 'XMLHttpRequest', 'toast-restaurant-external-id': rid, 'toast-management-set-guid': '16c17ca1-699a-43da-852a-3004d18fa63d', 'toast-restaurant-set-guid': '5ca95934-2724-44aa-a474-4a0bd7a5b9e1' } });
      return { status: r.status, body: r.ok ? await r.json() : null, err: r.ok ? '' : (await r.text()).slice(0, 300) };
    }, 'c93b197b-bbc8-4d94-a8b3-cc24cddc8c06');
    if (!res.body) { console.log('💵 wages status', res.status, res.err); return __wageCache.map; }
    const map = new Map();
    const roster = [];
    for (const u of res.body.users || []) {
      const byJob = new Map();
      for (const j of u.jobs || []) {
        const c = j.wageOverride?.fAmount ?? j.wage?.fAmount;
        if (c != null && c > 0 && c / 100 <= 500) byJob.set(String(j.name || '').toLowerCase().trim(), c / 100);
      }
      const e = { byJob };
      map.set(normName(`${u.firstName} ${u.lastName}`), e);
      if (u.chosenName) map.set(normName(`${u.chosenName} ${u.lastName}`), e);
      // Roster for the CrooHQ pairing screens. Key must match the punch report's
      // employee column (`name:Last, First`) so shifts auto-pair later.
      const ln = String(u.lastName || '').trim();
      const fn = String(u.firstName || '').trim();
      const cn = String(u.chosenName || '').trim();
      if (!ln && !fn && !cn) continue;
      const lastFirst = ln && (fn || cn) ? `${ln}, ${fn || cn}` : (fn || cn || ln);
      const first = (fn || cn).trim();
      const single = (u.jobs || []).length === 1 ? (u.jobs[0].wageOverride?.fAmount ?? u.jobs[0].wage?.fAmount) : null;
      roster.push({
        toastUserId: `name:${lastFirst}`.slice(0, 80),
        toastGuid: String(u.guid || '').slice(0, 80) || null,
        toastName: (first && ln ? `${first} ${ln}` : lastFirst).slice(0, 160),
        jobTitle: String(u.jobs?.[0]?.name || '').slice(0, 120) || null,
        hourlyWage: single && single / 100 > 0 && single / 100 <= 500 ? Math.round((single / 100) * 100) / 100 : null,
      });
    }
    console.log(`💵 wages loaded for ${map.size} names (${roster.length} roster)`);
    __wageCache = { at: Date.now(), map };
    if (locationId && roster.length > 0) {
      postEmployees(locationId, roster).then((r) => console.log(`👥 roster → toast-sync ${r.status}`)).catch((e) => console.log('👥 roster push failed:', e.message));
    }
    return map;
  } catch (e) { console.log('💵 wages error', e.message); return __wageCache.map; }
}
// Point Time Entries at a specific business date. Toast legacy UI varies.
async function selectLaborBusinessDate(page, date /* yyyy-MM-dd */) {
  // Nov 2026: Toast's legacy labor page takes a custom range through its own
  // reportDateStart/reportDateEnd fields (mm-dd-yyyy) plus the Update button.
  try {
    const mdY = `${date.slice(5, 7)}-${date.slice(8, 10)}-${date.slice(0, 4)}`;
    const ok = await page.evaluate((v) => {
      const s = document.querySelector('[name="reportDateStart"]'), e = document.querySelector('[name="reportDateEnd"]');
      if (!s || !e) return false;
      // Only the date-range menu's Custom item. Never the "Custom reports" nav link.
      const custom = document.querySelector('a[data-value="custom"]');
      if (custom) custom.click();
      s.value = v; e.value = v;
      [s, e].forEach((x) => { x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); });
      const btn = [...document.querySelectorAll('button, input[type=submit], a.btn')].find((x) => /update/i.test(x.innerText || x.value || ''));
      if (!btn) return false;
      btn.click();
      return true;
    }, mdY);
    if (ok) {
      console.log(`🧾 labor date select (${date}): custom_range`);
      await page.waitForTimeout(12000);
      const dbg = await page.evaluate(() => [...document.querySelectorAll('table')].filter((x) => /In Date/i.test(x.textContent)).map((t) => `${t.id}:${t.querySelectorAll('thead th').length}th/${t.querySelectorAll('tbody tr').length}tr ${(t.querySelector('tbody tr')?.textContent || '').replace(/\s+/g, ' ').slice(0, 50)}`).join(' || ')).catch((e) => 'ERR ' + e.message);
      console.log(`🧾 after custom range: closed=${page.isClosed()} url=${page.url().slice(0, 90)} ${dbg}`);
      return 1;
    }
  } catch (e) { console.warn(`🧾 custom range: ${e.message}`); }
  const mmddyyyy = `${date.slice(5, 7)}/${date.slice(8, 10)}/${date.slice(0, 4)}`;
  const yyyymmdd = date.replaceAll('-', '');
  const notes = [];
  // URL variants some Toast legacy reports honor
  const urlTries = [
    `https://www.toasttab.com/restaurants/admin/legacyReports/labor?startDate=${encodeURIComponent(mmddyyyy)}&endDate=${encodeURIComponent(mmddyyyy)}#labor-time-entries`,
    `https://www.toasttab.com/restaurants/admin/legacyReports/labor?businessDate=${date}#labor-time-entries`,
    `https://www.toasttab.com/restaurants/admin/legacyReports/labor?date=${yyyymmdd}#labor-time-entries`,
  ];
  for (const u of urlTries.slice(0, 1)) {
    await page.goto(u, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    notes.push('url_nav');
  }
  await page.waitForTimeout(1500);
  // Fill visible date-ish inputs via Playwright (more reliable than raw DOM value sets)
  const candidates = page.locator('input[type="date"], input[type="text"], input:not([type])');
  const n = await candidates.count().catch(() => 0);
  let filled = 0;
  for (let i = 0; i < Math.min(n, 12); i++) {
    const el = candidates.nth(i);
    const meta = await el.evaluate((node) => ({
      id: node.id || '', name: node.name || '', ph: node.placeholder || '',
      aria: node.getAttribute('aria-label') || '', cls: String(node.className || ''),
      type: node.type || '', visible: !!(node.offsetWidth || node.offsetHeight),
    })).catch(() => null);
    if (!meta || !meta.visible) continue;
    const blob = `${meta.id} ${meta.name} ${meta.ph} ${meta.aria} ${meta.cls}`.toLowerCase();
    if (!/date|start|end|from|to|range|business/.test(blob) && meta.type !== 'date') continue;
    const val = meta.type === 'date' ? date : mmddyyyy;
    try {
      await el.click({ timeout: 1000 });
      await el.fill('');
      await el.type(val, { delay: 20 });
      await el.press('Tab');
      filled++;
    } catch {}
  }
  notes.push(`filled=${filled}`);
  // Click Update / Apply if present
  const apply = page.locator("button:has-text('Update'), button:has-text('Apply'), button:has-text('Go'), button:has-text('Run'), a:has-text('Update')").first();
  if (filled > 0 && await apply.count().catch(() => 0)) {
    await apply.click().catch(() => {});
    notes.push('clicked_apply');
  }
  console.log(`🧾 labor date select (${date}): ${notes.join(',')}`);
  await page.waitForTimeout(2500);
  return filled;
}

// ── Labor request capture ───────────────────────────────────────────────────
// The Time Entries page loads its punches through its own request. We record
// that request (url, body, the dates in it) the first time the page loads, save
// it as toast-labor-request.json (no cookies or auth headers are saved), and
// replay it with the date rewritten, same as the sales report. That's the only
// way to read a past day: the page's date picker can't be driven reliably.
const DATE_RX = /\d{4}-\d{2}-\d{2}|\d{2}(?:\/|%2F)\d{2}(?:\/|%2F)\d{4}|(?<!\d)20\d{6}(?!\d)/gi;
function watchLaborRequests(p) {
  const seen = { urls: [], hit: null };
  p.on('response', async (res) => {
    try {
      const req = res.request();
      if (!['xhr', 'fetch'].includes(req.resourceType()) || seen.hit) return;
      const url = req.url();
      if (!/toasttab\.com/i.test(url)) return;
      if (seen.urls.length < 40) seen.urls.push(`${req.method()} ${url.split('?')[0].slice(0, 140)}`);
      const text = await res.text().catch(() => '');
      const isTE = /\/reports\/labor\/timeentries/i.test(url) && res.status() === 200;
      let kind = null;
      let json = null; try { json = JSON.parse(text); } catch {}
      if (json && findShiftArrays(json).length) kind = 'json';
      else if (isTE && json) kind = 'tejson';
      else if (/In Date/i.test(text) && /<table/i.test(text) && /Employee/i.test(text)) kind = 'html';
      if (!kind) return;
      if (kind === 'tejson') seen.sample = timeEntryRows(json, 'UTC').length;
      const body = req.postData() || null;
      const dates = [...new Set(`${url} ${body || ''}`.match(DATE_RX) || [])];
      seen.hit = { kind, url, body, dates };
      console.log(`🧾 labor request seen: ${req.method()} ${url.slice(0, 300)} (${kind}${kind === 'tejson' ? `, ${seen.sample} rows` : ''})`);
    } catch {}
  });
  return seen;
}
function saveShiftsTemplate(hit) {
  try {
    fs.writeFileSync(new URL('./toast-labor-request.json', import.meta.url), JSON.stringify(hit, null, 2));
    console.log(`🧾 captured Toast labor request (${hit.kind}, dates: ${hit.dates.join(' ') || 'none'}) → toast-labor-request.json`);
  } catch (e) { console.warn(`🧾 could not save labor request: ${e.message}`); }
}
// Find the row array in a Time Entries JSON response and turn each row into the
// table's shape: lower-case spaced keys and "M/D/YY h:mm AM" local times, so the
// existing row → punch mapping (wages, hours, ids) handles it unchanged.
function timeEntryRows(json, tz) {
  const isRow = (x) => x && typeof x === 'object' && !Array.isArray(x) &&
    Object.keys(x).some((k) => /employee|^name$/i.test(k)) && Object.keys(x).some((k) => /^in.?date$|^in.?time$|clock.?in/i.test(k));
  let rows = null;
  (function walk(n) {
    if (rows) return;
    if (Array.isArray(n)) { if (n.length && n.every(isRow)) { rows = n; return; } n.forEach(walk); }
    else if (n && typeof n === 'object') Object.values(n).forEach(walk);
  })(json);
  if (!rows) return [];
  const local = (v) => {
    if (v == null || v === '') return '';
    if (typeof v === 'string' && /^\d+\/\d+\/\d+\s/.test(v)) return v; // already table text
    const d = new Date(typeof v === 'number' || /^\d{10,13}$/.test(String(v)) ? Number(v) * (String(v).length === 10 ? 1000 : 1) : v);
    if (isNaN(d)) return String(v);
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: '2-digit', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.month}/${p.day}/${p.year} ${p.hour}:${p.minute} ${p.dayPeriod}`;
  };
  const name = (v) => typeof v === 'object' && v ? (v.lastName && v.firstName ? `${v.lastName}, ${v.firstName}` : v.name || v.displayName || '') : String(v ?? '');
  return rows.map((r) => {
    const o = {};
    for (const [k, v] of Object.entries(r)) {
      const key = k.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().trim();
      o[key] = v && typeof v === 'object' && !/employee/.test(key) ? JSON.stringify(v) : v;
    }
    const pick = (rx) => Object.keys(o).find((k) => rx.test(k));
    const out = {};
    out['employee'] = name(o[pick(/^employee( name)?$/) ?? pick(/employee|^name$/)]);
    out['job title'] = String(o[pick(/^job( title| name)?$/)] ?? '');
    out['in date'] = local(o[pick(/^in (date|time)$|clock in/)]);
    out['out date'] = local(o[pick(/^out (date|time)$|clock out/)]);
    for (const [k, rx] of [['payable hours', /^payable hours$/], ['unpaid break time', /^unpaid break/], ['regular pay', /^regular pay$/], ['regular hours', /^regular hours$/], ['wage', /^(wage|hourly wage|wage rate|pay rate)$/]]) {
      const kk = pick(rx); if (kk) out[k] = String(o[kk] ?? '');
    }
    if (!out['payable hours']) { const t = pick(/^total hours$|^hours$/); if (t) out['payable hours'] = String(o[t] ?? ''); }
    return out;
  });
}
// Replay the captured Time Entries request for one date and return table-shaped rows.
async function replayTimeEntries(page, tpl, date, tz) {
  let req = replay(tpl, date);
  if (!tpl.dates?.length) { // no dates in the captured URL: ask for the day explicitly
    const us = encodeURIComponent(`${date.slice(5, 7)}/${date.slice(8, 10)}/${date.slice(0, 4)}`);
    const u = new URL(req.url); u.searchParams.delete('startDate'); u.searchParams.delete('endDate');
    req = { ...req, url: `${u.toString()}${u.search ? '&' : '?'}startDate=${us}&endDate=${us}` };
  }
  if (tpl.kind === 'html') return await fetchTableRows(page, req);
  const { status, json } = await pageFetch(page, req.url, req.body);
  if (status !== 200) return { error: `timeentries status ${status}` };
  return timeEntryRows(json, tz);
}
function storeToday(tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// Read-only punches from Toast's Time Entries report table (no GraphQL template needed).
// Read the Time Entries rows from a document (live page or a replayed HTML response).
const TABLE_ROWS_FN = (root) => {
  const t = [...root.querySelectorAll('table')].find((x) => /In Date/i.test(x.textContent) && /Employee/i.test(x.textContent));
  if (!t) return null;
  const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent.replace(/\s+/g, ' ').trim().toLowerCase());
  return [...t.querySelectorAll('tbody tr')].map((tr) => {
    const c = [...tr.querySelectorAll('td')].map((td) => td.textContent.replace(/\s+/g, ' ').trim());
    const o = {}; heads.forEach((h, i) => { o[h] = c[i] ?? ''; }); return o;
  });
};
async function fetchTableRows(page, req) {
  return await page.evaluate(async ({ url, body, fn }) => {
    const r = await fetch(url, { method: body ? 'POST' : 'GET', body: body || undefined, headers: body ? { 'Content-Type': 'application/x-www-form-urlencoded' } : undefined });
    if (!r.ok) return { error: `labor table status ${r.status}` };
    const doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    return (0, eval)(`(${fn})`)(doc) || { error: 'no time entries table in response' };
  }, { url: req.url, body: req.body, fn: TABLE_ROWS_FN.toString() });
}

async function fetchShiftsTable(ctx, tz, locationId, date /* yyyy-MM-dd optional */) {
  const p = await ctx.newPage();
  const watch = watchLaborRequests(p);
  try {
    // Human check stop — never click through.
    await p.goto('https://www.toasttab.com/restaurants/admin/legacyReports/labor#labor-time-entries', { waitUntil: 'domcontentloaded', timeout: 60000 });
    {
      const c = (await p.content().catch(() => '')).toLowerCase();
      if (c.includes('verify you are human')) throw new Error('Stuck at Toast human check on labor page. Not clicking through.');
      if (/login|auth\.toasttab/.test(p.url())) throw new Error('Saved Toast sign-in was rejected on labor page. Not starting a password login.');
    }
    await p.waitForFunction(() => [...document.querySelectorAll('table')].some((t) => /In Date/i.test(t.innerText) && /Employee/i.test(t.innerText)), null, { timeout: 45000 });
    const isPastDay = date && date !== storeToday(tz);
    if (!LABOR_TPL && isPastDay) {
      // The Time Entries request fires late and not on every load: wait up to 20s, reload once.
      for (let i = 0; i < 2 && !watch.hit; i++) {
        for (let t = 0; t < 20 && !watch.hit; t++) await p.waitForTimeout(1000);
        if (!watch.hit && i === 0) await p.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
      }
    } else await p.waitForTimeout(1500);
    if (watch.hit && !LABOR_TPL) { LABOR_TPL = watch.hit; saveShiftsTemplate(watch.hit); }
    // Dec 12 2026: Toast keeps the 7 AM custom range (yesterday) on the labor page,
    // so the default view no longer shows today. Select today explicitly.
    if (date && !isPastDay) {
      let filledToday = 0;
      try { filledToday = await selectLaborBusinessDate(p, date); } catch (e) { console.warn('🧾 today date select: ' + e.message); }
      if (!filledToday) console.warn('🧾 ' + date + ': could not select today on the Toast labor page');
    }
    const isPast = isPastDay;
    let replayed = null;
    if (isPast) {
      if (LABOR_TPL?.kind === 'json') {
        const r = await fetchShifts(p, null, date, LABOR_TPL);
        if (Array.isArray(r)) return r; // GraphQL shifts: already normalized
        return { error: r?.error || 'labor replay failed' };
      } else if (LABOR_TPL) {
        replayed = await replayTimeEntries(p, LABOR_TPL, date, tz);
        if (!Array.isArray(replayed)) return { error: replayed?.error || 'labor replay failed' };
        console.log(`🧾 ${date}: replayed Time Entries → ${replayed.length} rows`);
      } else {
        // Last resort: the date picker. If nothing was typed, the table still shows
        // today, so return an error rather than a "blank" read of the wrong day.
        let filled = 0;
        try { filled = await selectLaborBusinessDate(p, date); } catch (e) { console.warn(`🧾 date picker: ${e.message}`); }
        if (!filled) {
          await p.screenshot({ path: `shots/labor_${date}.png`, fullPage: true }).catch(() => {});
          console.warn(`🧾 ${date}: no labor request captured; requests seen: ${watch.urls.join(' | ') || 'none'}`);
          return { error: `can't select ${date} on the Toast labor page (no captured request, date picker not found) · see shots/labor_${date}.png` };
        }
      }
    }
    // The table header paints before the rows arrive — a fixed 1.5s wait caused
    // "blank" reads (about half of checks). Wait up to 20s for real rows.
    await p.waitForFunction(() => {
      const t = [...document.querySelectorAll('table')].find((x) => /In Date/i.test(x.innerText) && /Employee/i.test(x.innerText));
      return t && [...t.querySelectorAll('tbody tr')].some((tr) => tr.querySelectorAll('td').length > 3);
    }, null, { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(1000);
    const rows = replayed || await p.evaluate((fn) => (0, eval)(`(${fn})`)(document) || [], TABLE_ROWS_FN.toString());
    if (!globalThis.__loggedHeads && rows[0]) { console.log('🧾 columns:', Object.keys(rows[0]).join(' | ')); globalThis.__loggedHeads = true; }
    const wages = await fetchWageMap(p, locationId);
    const money = (v) => { const n = parseFloat(String(v || '').replace(/[$,]/g, '')); return Number.isFinite(n) ? n : null; };
    let out = rows.filter((r) => r['employee'] && r['in date']).map((r) => {
      const wKey = Object.keys(r).find((k) => /^(wage|hourly wage|wage rate|pay rate|rate)$/.test(k));
      let hourlyWage = wKey ? money(r[wKey]) : null;
      if (!hourlyWage) { const rp = money(r['regular pay']); const rh = parseFloat(r['regular hours'] || '0'); if (rp && rh > 0) hourlyWage = Math.round((rp / rh) * 100) / 100; }
      const name = r['employee'].split(',').map((x) => x.trim()).reverse().join(' ');
      if (!hourlyWage && wages) { const e = wages.get(normName(name)); if (e) { const j = (r['job title'] || '').toLowerCase().trim(); hourlyWage = e.byJob.get(j) ?? (e.byJob.size === 1 ? [...e.byJob.values()][0] : null); } }
      const inTime = localToIso(r['in date'], tz);
      const outTime = localToIso(r['out date'], tz);
      const payH = parseFloat(r['payable hours'] || '0') || 0;
      const unpaidH = parseFloat(r['unpaid break time'] || '0') || 0;
      const id = crypto.createHash('sha1').update(`${r['employee']}|${r['in date']}`).digest('hex').slice(0, 24);
      return {
        id, employeeName: name.slice(0, 160), toastUserId: `name:${r['employee']}`.slice(0, 80),
        status: outTime ? 'FINISHED' : 'IN_PROGRESS', inTime, outTime,
        jobTitle: r['job title'] || null, payableSeconds: Math.round(payH * 3600), unpaidBreakSeconds: Math.round(unpaidH * 3600),
        hourlyWage: hourlyWage && hourlyWage > 0 ? hourlyWage : null,
      };
    }).filter((x) => x.inTime);
    if (date) {
      const before = out.length;
      out = out.filter((x) => {
        try {
          const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
            timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
          }).formatToParts(new Date(x.inTime)).map((p) => [p.type, p.value]));
          return `${parts.year}-${parts.month}-${parts.day}` === date;
        } catch { return true; }
      });
      console.log(`🧾 filtered punches to ${date}: ${out.length}/${before}`);
      if (replayed && before > 0 && out.length === 0) return { error: `Time Entries replay for ${date} returned ${before} punches from other days (date not applied)` };
      if (!replayed && before > 0 && out.length === 0) return { error: `labor page showed ${before} punches from other days, none on ${date} (date not applied)` };
    }
    return out;
  } finally { await p.close().catch(() => {}); }
}

// ── Peace-of-mind CSV (today only; see today-csv.mjs). Never throws/blocks polling.
let __todayCsv = null; let __todayCsvLogged = '';
const __csvShifts = new Map(); // locationId -> { date, shifts } last good punch read
async function writeTodayCsvSafe(store, date, out, shifts) {
  try {
    if (Array.isArray(shifts) && shifts.length) __csvShifts.set(store.locationId, { date, shifts });
    const c = __csvShifts.get(store.locationId);
    __todayCsv ??= await import('./today-csv.mjs');
    const r = __todayCsv.writeTodayCsv({ tz: store.timezone || 'America/Chicago', date, out, shifts: c && c.date === date ? c.shifts : [] });
    const msg = r.fallback ? `📄 today CSV: iCloud write failed (${r.error}) — wrote ${r.file}` : `📄 today CSV → ${r.file}`;
    if (r.fallback || __todayCsvLogged !== date) { console.log(msg.slice(0, 400)); __todayCsvLogged = r.fallback ? '' : date; }
  } catch (e) { console.warn(`📄 today CSV not written: ${e?.code || ''} ${e?.message || e}`.slice(0, 400)); }
}

// ── Item-level sales (product mix) ─────────────────────────────────────────
// Same capture-once pattern as punches: toast-items-request.json is the Toast
// Web request behind the Item/Product Mix report (captured from the browser,
// dates rewritten by replay()). No template on disk → items are skipped and
// toast-sync keeps whatever product_mix it already has.
let ITEMS_TPL = null;
function loadTemplates() {
  SHIFTS_TPL = loadTemplate('toast-shifts-request.json');
  EMPLOYEES_TPL = loadTemplate('toast-employees-request.json');
  ITEMS_TPL = loadTemplate('toast-items-request.json');
  LABOR_TPL = loadTemplate('toast-labor-request.json');
  if (ITEMS_TPL) console.log('🍕 items template loaded — product mix active');
}
function findItemRows(node, out = []) {
  if (Array.isArray(node)) {
    if (node.length && node.every((x) => x && typeof x === 'object' && ('itemName' in x || 'menuItemName' in x || 'menuItem' in x) && ('quantity' in x || 'itemQuantity' in x || 'qty' in x))) out.push(node);
    else node.forEach((n) => findItemRows(n, out));
    return out;
  }
  if (node && typeof node === 'object') Object.values(node).forEach((n) => findItemRows(n, out));
  return out;
}
async function fetchItems(page, date) {
  if (!ITEMS_TPL) return null;
  const req = replay(ITEMS_TPL, date);
  const { status, json } = await pageFetch(page, req.url, req.body);
  if (status !== 200) return { error: `items status ${status}` };
  const rows = findItemRows(json).flat();
  const byKey = new Map();
  for (const r of rows) {
    const itemName = String(r.itemName ?? r.menuItemName ?? (typeof r.menuItem === 'string' ? r.menuItem : r.menuItem?.name) ?? '').trim().slice(0, 200);
    if (!itemName || /^totals?$/i.test(itemName)) continue;
    const category = String(r.salesCategory ?? r.menuGroup ?? r.menuGroupName ?? r.category ?? '').trim().slice(0, 120);
    const quantity = Number(r.quantity ?? r.itemQuantity ?? r.qty ?? 0) || 0;
    const netSales = Number(r.netSales ?? r.netAmount ?? r.amount ?? 0) || 0;
    const k = `${category}\u0000${itemName}`;
    const prev = byKey.get(k);
    if (prev) { prev.quantity += quantity; prev.netSales = Math.round((prev.netSales + netSales) * 100) / 100; }
    else byKey.set(k, { itemName, category, quantity: Math.max(0, quantity), netSales: Math.round(netSales * 100) / 100 });
  }
  return [...byKey.values()].slice(0, 1500);
}

// Pull Toast punches for one business date and post them. Used by the live
// loop, RUN_NOW, BACKFILL_DAYS and the morning re-post, so labor always
// travels with sales.
async function pullLabor(session, store, date) {
  const tz = store.timezone || 'America/Chicago';
  const shifts = SHIFTS_TPL ? await fetchShifts(session.page, store.restaurantGuid, date) : await fetchShiftsTable(session.ctx, tz, store.locationId, date);
  // raw: the punch read as fetched, for the today-CSV (writeTodayCsvSafe keeps only non-empty arrays).
  if (shifts?.error) return { error: shifts.error, raw: shifts };
  if (!Array.isArray(shifts)) return { error: 'no labor data', raw: shifts };
  if (shifts.length === 0) return { blank: true, shifts: 0, raw: shifts };
  const lr = await postLabor(store.locationId, date, shifts);
  const lj = await lr.json().catch(() => ({}));
  return { ok: lr.ok, status: lr.status, shifts: shifts.length, body: lj, raw: shifts };
}

// Morning re-post: CrooHQ (toast-service schedule_list → repostDates) lists the
// past dates that were never read after close, are missing labor, or still
// have open shifts. Re-pull sales (with items) + labor for each.
async function repostPass(session, stores) {
  for (const store of stores) {
    const _floor = new Date(Date.now() - (parseInt(process.env.REPOST_MAX_DAYS || '7', 10)) * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
    const dates = (Array.isArray(store.repostDates) ? store.repostDates : []).filter((d) => d >= _floor);
    if (!dates.length) continue;
    console.log(`🌅 re-post ${store.locationId}: ${dates.join(', ')}`);
    for (const date of dates) {
      const out = await pollOnce(session.page, store, date).catch((e) => ({ error: e.message }));
      if (out?.error) console.warn(`🌅 ${date} sales: ${out.error}`);
      else {
        const r = await postToSync([{ locationId: store.locationId, date, source: 'live', ...out }]);
        console.log(`🌅 ${date} sales $${out.netSales}${out.items ? ` · ${out.items.length} items` : ''} → ${r.status}`);
      }
      const lab = await pullLabor(session, store, date).catch((e) => ({ error: e.message }));
      console.log(`🌅 ${date} labor → ${lab.error ? `ERROR ${lab.error}` : lab.blank ? 'blank read (kept existing)' : `${lab.shifts} shifts HTTP ${lab.status}`}`);
      await new Promise((r) => setTimeout(r, 1500 + Math.floor(Math.random() * 1500)));
    }
  }
}

function postLabor(locationId, date, shifts) {
  return fetch(`${SUPABASE_URL}/functions/v1/toast-sync`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ action: 'ingest-labor', locationId, date, shifts }),
  });
}

function postEmployees(locationId, employees) {
  return fetch(`${SUPABASE_URL}/functions/v1/toast-sync`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ action: 'ingest-employees', locationId, employees }),
  });
}

async function backfill(days) {
  const { stores } = await callService('schedule_list');
  const browser = await chromium.launch({ headless: process.env.HEADFUL === '0', executablePath: process.env.CHROME_EXECUTABLE || undefined });
  loadTemplates();
  let session;
  try {
    session = await signInOnce(browser);
    for (const store of stores.filter((s) => s.restaurantGuid)) {
      const { date: today } = localParts(store.timezone);
      let batch = [];
      for (let i = 1; i <= days; i++) {
        const d = new Date(today + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - i);
        const date = d.toISOString().slice(0, 10);
        let out = await pollOnce(session.page, store, date).catch((e) => ({ error: e.message }));
        if (out?.error) {
          console.warn(`⚠️ ${date}: ${out.error} — re-signing in`);
          try { await session.ctx.close(); session = await signInOnce(browser); out = await pollOnce(session.page, store, date); }
          catch (e) { out = { error: e.message }; }
          if (out?.error) { console.warn(`⚠️ skip ${date}`); continue; }
        }
        if (i > 7 && process.env.HOURLY_ALL !== '1') out.hourly = []; // hourly detail only for the last week (HOURLY_ALL=1 keeps every day)
        batch.push({ locationId: store.locationId, date, source: 'api', ...out });
        console.log(`📅 ${date}: $${out.netSales} (${out.checkCount} checks)${out.items ? ` · ${out.items.length} items` : ''}`);
        // Labor travels with sales on every backfilled day.
        const lab = await pullLabor(session, store, date).catch((e) => ({ error: e.message }));
        console.log(`🧾 ${date}: ${lab.error ? `labor ERROR ${lab.error}` : lab.blank ? 'blank punch read' : `${lab.shifts} shifts → ${lab.status}`}`);
        if (batch.length >= 7 || i === days) {
          const r = await postToSync(batch); console.log(`→ ingest ${batch.length} days: ${r.status}`); batch = [];
        }
        await new Promise((r) => setTimeout(r, 1200 + Math.floor(Math.random() * 1500)));
      }
      if (batch.length) await postToSync(batch);
    }
  } finally { await browser.close(); }
}

// Check-ins so CrooHQ's watchdog knows exactly what the robot is doing.
// Never throws — a failed check-in must not stop the robot.
const RUN_ID = process.env.GITHUB_RUN_ID ? `gh-${process.env.GITHUB_RUN_ID}` : `local-${process.pid}`;
let HB_IDS = [];
function sessionStampPath(stateFile) {
  // .toast-session.json → .toast-session-saved-at
  return String(stateFile).replace(/\.json$/i, '-saved-at');
}
function readSessionSavedAt(stateFile) {
  try {
    const raw = fs.readFileSync(sessionStampPath(stateFile), 'utf8').trim();
    if (!raw) return null;
    const t = Date.parse(raw);
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  } catch { return null; }
}
function writeSessionSavedAt(stateFile, when = new Date()) {
  try {
    const iso = new Date(when).toISOString();
    fs.writeFileSync(sessionStampPath(stateFile), iso + '\n', { mode: 0o600 });
    try { fs.chmodSync(sessionStampPath(stateFile), 0o600); } catch {}
    return iso;
  } catch (e) {
    console.warn('session stamp write failed:', e.message);
    return null;
  }
}
function sessionAgeMessage(stateFile) {
  const iso = readSessionSavedAt(stateFile);
  if (!iso) return 'session age unknown';
  const hrs = (Date.now() - Date.parse(iso)) / 3600000;
  const h = hrs < 10 ? hrs.toFixed(1) : String(Math.round(hrs));
  return `session age ${h}h`;
}

async function hb(state, message, fullLogin = false) {
  if (!HB_IDS.length) return { allowed: true };
  try {
    return await callService('heartbeat', { locationIds: HB_IDS, state, message: message ? String(message).slice(0, 480) : undefined, runId: RUN_ID, fullLogin });
  } catch (e) { console.warn(`💓 check-in failed: ${e.message}`); return { allowed: true }; }
}

function moneyFmt(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 'n/a';
  return `$${v.toFixed(2)}`;
}

async function sessionOnly(browser, stateFile) {
  if (!fs.existsSync(stateFile)) {
    throw new Error('No saved Toast sign-in (.toast-session.json). RUN_NOW will not start a password login.');
  }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 1800 }, storageState: stateFile });
  const page = await ctx.newPage();
  await page.goto('https://www.toasttab.com/restaurants/admin/home', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(4000);
  {
    const c = (await page.content().catch(() => '')).toLowerCase();
    if (c.includes('verify you are human')) {
      await ctx.close().catch(() => {});
      throw new Error('Stuck at Toast human check. Not clicking through.');
    }
  }
  if (/login|auth\.toasttab/.test(page.url())) {
    await ctx.close().catch(() => {});
    throw new Error('Saved Toast sign-in was rejected. Not starting a password login.');
  }
  console.log('🔑 reused saved Toast sign-in (session-only — no password login)');
  return { ctx, page };
}

// One-shot proof / backfill for a single business date. Ignores the poll window.
// Uses ONLY the saved session. Never email/password login. Never click human checks.
async function runNow() {
  const businessDate = process.env.BUSINESS_DATE || null;
  const { stores } = await callService('schedule_list');
  const targets = stores.filter((s) => s.restaurantGuid);
  if (!targets.length) {
    console.log('No active Toast stores from schedule_list.');
    return;
  }
  console.log('══════════════════════════════════════════════════');
  console.log('TOAST RUN NOW — one-shot proof');
  console.log(`Stores: ${targets.map((s) => s.name || s.locationName || s.locationId).join(', ')}`);
  console.log(`Business date env: ${businessDate || '(default = today in store tz)'}`);
  console.log('══════════════════════════════════════════════════');

  const STATE_FILE = process.env.TOAST_STATE_FILE || new URL('./.toast-session.json', import.meta.url).pathname;
  const browser = await chromium.launch({
    headless: process.env.HEADFUL === '0',
    executablePath: process.env.CHROME_EXECUTABLE || undefined,
  });
  loadTemplates();
  let session;
  try {
    session = await sessionOnly(browser, STATE_FILE);
    if (process.env.REPOST !== '0' && !businessDate) await repostPass(session, targets);
    for (const store of targets) {
      const tz = store.timezone || 'America/Chicago';
      const { date: todayLocal } = localParts(tz);
      const date = businessDate || todayLocal;
      const label = store.name || store.locationName || store.locationId;
      console.log(`\n── ${label} · ${date} (${tz}) ──`);

      let out;
      try {
        out = await pollOnce(session.page, store, date);
      } catch (e) {
        if (/human check|rejected|login/i.test(e.message)) throw e;
        out = { error: e.message };
      }
      if (out?.error) {
        console.log(`❌ Sales pull failed: ${out.error}`);
        console.log('Stopping this store (no password re-login in RUN_NOW).');
        continue;
      }

      console.log(`Net sales:     ${moneyFmt(out.netSales)}`);
      console.log(`Orders/checks: ${out.checkCount}`);
      console.log(`Guests:        ${out.guestCount}`);
      console.log('Hourly breakdown:');
      const hourly = Array.isArray(out.hourly) ? out.hourly : [];
      if (!hourly.length) console.log('  (none)');
      for (const h of hourly) {
        if (!h.sales && !h.checksCount) continue;
        console.log(`  ${h.hour}  ${moneyFmt(h.sales)}  (${h.checksCount || 0} orders)`);
      }

      const day = { locationId: store.locationId, date, source: 'live', ...out };
      const r = await postToSync([day]);
      const rj = await r.json().catch(() => ({}));
      console.log(`toast-sync ingest: HTTP ${r.status}`);
      console.log(`toast-sync body: ${JSON.stringify(rj).slice(0, 800)}`);

      // Labor (read-only)
      let shifts;
      try {
        shifts = SHIFTS_TPL
          ? await fetchShifts(session.page, store.restaurantGuid, date)
          : await fetchShiftsTable(session.ctx, tz, store.locationId, date);
      } catch (e) {
        if (/human check|rejected|login/i.test(e.message)) throw e;
        console.warn(`🧾 labor error: ${e.message}`);
        shifts = { error: e.message };
      }
      if (shifts?.error) {
        console.log(`Labor: FAILED — ${shifts.error}`);
      } else if (!Array.isArray(shifts)) {
        console.log('Labor: no data');
      } else if (shifts.length === 0) {
        console.log('Labor: 0 punches for this date (table may still be on another day)');
      } else {
        const hours = shifts.reduce((a, sh) => a + (sh.payableSeconds || 0) / 3600, 0);
        const cost = shifts.reduce((a, sh) => {
          const h = (sh.payableSeconds || 0) / 3600;
          return a + (sh.hourlyWage ? h * sh.hourlyWage : 0);
        }, 0);
        const withWage = shifts.filter((sh) => sh.hourlyWage).length;
        console.log(`Labor: ${shifts.length} punches · ${hours.toFixed(2)} payable hrs · ~${moneyFmt(cost)} (wage on ${withWage}/${shifts.length})`);
        for (const sh of shifts.slice(0, 40)) {
          const h = ((sh.payableSeconds || 0) / 3600).toFixed(2);
          console.log(`  - ${sh.employeeName} · ${sh.jobTitle || '?'} · ${h}h · ${sh.hourlyWage != null ? moneyFmt(sh.hourlyWage) + '/hr' : 'no wage'} · ${sh.status}`);
        }
        if (shifts.length > 40) console.log(`  … +${shifts.length - 40} more`);
        const lr = await postLabor(store.locationId, date, shifts);
        const lj = await lr.json().catch(() => ({}));
        console.log(`toast-sync ingest-labor: HTTP ${lr.status}`);
        console.log(`toast-sync labor body: ${JSON.stringify(lj).slice(0, 800)}`);
      }
    }
    console.log('\n══════════════════════════════════════════════════');
    console.log('RUN NOW finished. Leave this window open to read the numbers.');
    console.log('══════════════════════════════════════════════════');
  } finally {
    await browser.close().catch(() => {});
  }
}

async function visiblePageError(page) {
  try {
    const t = (await page.innerText('body')).replace(/\s+/g, ' ').trim();
    return t.slice(0, 400) || '(empty page text)';
  } catch {
    return '(could not read page text)';
  }
}

// Full robot password+TOTP login proof. Fresh browser (no storageState).
// Counts against the 4/day full-login cap via heartbeat(fullLogin:true).
async function testFullLogin() {
  const STATE_FILE = process.env.TOAST_STATE_FILE || new URL('./.toast-session.json', import.meta.url).pathname;
  const BACKUP = STATE_FILE.replace(/\.json$/, '.old.json');
  const businessDate = process.env.BUSINESS_DATE || '2026-10-04';

  console.log('══════════════════════════════════════════════════');
  console.log('TEST FULL SIGN-IN — robot password + TOTP');
  console.log('Fresh browser (ignores saved session). Headed.');
  console.log(`Then pull business date ${businessDate} to prove the session.`);
  console.log('══════════════════════════════════════════════════');

  for (const k of ['TOAST_LOGIN_EMAIL', 'TOAST_LOGIN_PASSWORD', 'TOAST_TOTP_SECRET']) {
    if (!process.env[k]) throw new Error(`Missing ${k} in .env`);
  }

  const { stores } = await callService('schedule_list');
  const targets = stores.filter((s) => s.restaurantGuid);
  HB_IDS = targets.map((s) => s.locationId);
  if (!HB_IDS.length) throw new Error('No Toast stores from schedule_list');

  // Honest 4/day accounting BEFORE attempting login.
  // FORCE_ONE_LOGIN=1 (Test Sign In.command only): still heartbeats fullLogin:true
  // for the record, but skips the allowed=false stop for this one proof attempt.
  // Start Toast / normal runner never set FORCE_ONE_LOGIN.
  const gate = await hb('signing_in', 'TEST_FULL_LOGIN robot password+TOTP', true);
  const forceOne = process.env.FORCE_ONE_LOGIN === '1';
  console.log(`heartbeat fullLogin gate: allowed=${gate?.allowed !== false} fullLoginsToday=${gate?.fullLoginsToday ?? '?'} max=${gate?.maxFullLogins ?? 4}${forceOne ? ' FORCE_ONE_LOGIN=1' : ''}`);
  if (gate && gate.allowed === false && !forceOne) {
    throw Object.assign(
      new Error('Daily Toast sign-in limit reached (4) — stopping so the account is not locked'),
      { code: 'LOGIN_CAPPED' },
    );
  }
  if (gate && gate.allowed === false && forceOne) {
    console.log('FORCE_ONE_LOGIN: bypassing allowed=false for this one Test Sign In only (cap unchanged on server / Start Toast).');
  }

  // Backup current session so a failed login cannot leave us with a bad overwrite.
  let hadBackup = false;
  try {
    if (fs.existsSync(STATE_FILE)) {
      fs.copyFileSync(STATE_FILE, BACKUP);
      fs.chmodSync(BACKUP, 0o600);
      hadBackup = true;
      console.log('Backed up current session → .toast-session.old.json');
    }
  } catch (e) {
    console.warn('Backup warning:', e.message);
  }

  const browser = await chromium.launch({
    headless: process.env.HEADFUL === '0',
    executablePath: process.env.CHROME_EXECUTABLE || undefined,
  });
  let session;
  let savedOk = false;
  try {
    TOTP_TOTP_SECRET_V = String(process.env.TOAST_TOTP_SECRET || '').replace(/\s+/g, '').toUpperCase();
    try {
      session = await signInOnce(browser);
    } catch (e) {
      // Restore previous session if we never successfully saved a new one.
      try {
        if (hadBackup && fs.existsSync(BACKUP)) {
          fs.copyFileSync(BACKUP, STATE_FILE);
          fs.chmodSync(STATE_FILE, 0o600);
          console.log('Restored previous .toast-session.json from backup after failed login.');
        }
      } catch {}
      await hb(e?.code === 'LOGIN_CAPPED' ? 'login_capped' : (/human check/i.test(e.message) ? 'human_check' : 'error'), e.message);
      throw e;
    }

    await session.ctx.storageState({ path: STATE_FILE });
    try { fs.chmodSync(STATE_FILE, 0o600); } catch {}
    writeSessionSavedAt(STATE_FILE);
    savedOk = true;
    console.log('ROBOT SIGN-IN OK');
    console.log(`Saved new session → ${STATE_FILE}`);
    await hb('signed_in', `TEST_FULL_LOGIN ok (${gate?.fullLoginsToday != null ? Number(gate.fullLoginsToday) + 1 : '?'} of ${gate?.maxFullLogins ?? 4} today)`);

    // Quick proof pull for the known Oct 4 numbers.
    for (const store of targets) {
      const tz = store.timezone || 'America/Chicago';
      const label = store.name || store.locationName || store.locationId;
      console.log(`\n── proof pull ${label} · ${businessDate} (${tz}) ──`);
      let out;
      try {
        out = await pollOnce(session.page, store, businessDate);
      } catch (e) {
        out = { error: e.message };
      }
      if (out?.error) {
        console.log(`❌ Sales pull failed: ${out.error}`);
        continue;
      }
      console.log(`Net sales:     $${Number(out.netSales).toFixed(2)}`);
      console.log(`Orders/checks: ${out.checkCount}`);
      console.log(`Guests:        ${out.guestCount}`);
      const day = { locationId: store.locationId, date: businessDate, source: 'live', ...out };
      const r = await postToSync([day]);
      const rj = await r.json().catch(() => ({}));
      console.log(`toast-sync ingest: HTTP ${r.status}`);
      console.log(`toast-sync body: ${JSON.stringify(rj).slice(0, 400)}`);
    }
    console.log('\n══════════════════════════════════════════════════');
    console.log('TEST FULL SIGN-IN finished.');
    console.log('══════════════════════════════════════════════════');
  } finally {
    await browser.close().catch(() => {});
    if (!savedOk && hadBackup && fs.existsSync(BACKUP)) {
      try {
        fs.copyFileSync(BACKUP, STATE_FILE);
        fs.chmodSync(STATE_FILE, 0o600);
      } catch {}
    }
  }
}


// 5:00 AM PT session-only probe (LaunchAgent com.croo.toast-session-check).
// Uses the saved sign-in to fetch yesterday's sales. Never types a password
// or retries a password login. Does not change POLL_START / POLL_END.
async function runSessionProbe() {
  const STATE_FILE = process.env.TOAST_STATE_FILE || new URL('./.toast-session.json', import.meta.url).pathname;
  const { stores } = await callService('schedule_list');
  const targets = stores.filter((s) => s.restaurantGuid);
  HB_IDS = targets.map((s) => s.locationId);
  const tz = (targets[0] && (targets[0].timezone || targets[0].tz)) || 'America/Chicago';
  const today = localParts(tz).date;
  const y = new Date(today + 'T12:00:00Z');
  y.setUTCDate(y.getUTCDate() - 1);
  const yesterday = y.toISOString().slice(0, 10);
  console.log('SESSION PROBE — session-only previous-day sales (' + yesterday + '), no password login');
  await hb('starting', 'session_probe starting ' + yesterday);
  if (!targets.length) {
    await hb('error', 'session_probe:no_data no active Toast stores');
    throw new Error('session_probe: no active Toast stores');
  }
  const browser = await chromium.launch({
    headless: process.env.HEADFUL === '0',
    executablePath: process.env.CHROME_EXECUTABLE || undefined,
  });
  try {
    let session;
    try {
      session = await sessionOnly(browser, STATE_FILE);
    } catch (e) {
      const msg = 'SESSION_EXPIRED ' + (e.message || e) + ' · ' + sessionAgeMessage(STATE_FILE) + '. Sign in by hand (Sign In Once.command).';
      await hb('error', msg.slice(0, 480));
      const err = new Error(msg);
      err.code = 'SESSION_EXPIRED';
      throw err;
    }
    console.log('🔑 reused saved Toast sign-in (session-only — no password login)');
    let posted = 0;
    for (const store of targets) {
      let out;
      try {
        out = await pollOnce(session.page, store, yesterday);
      } catch (e) {
        if (/human check|rejected|login|SESSION_EXPIRED/i.test(e.message || '')) {
          const msg = 'SESSION_EXPIRED ' + e.message + ' · ' + sessionAgeMessage(STATE_FILE) + '. Sign in by hand (Sign In Once.command).';
          await hb('error', msg.slice(0, 480));
          const err = new Error(msg);
          err.code = 'SESSION_EXPIRED';
          throw err;
        }
        out = { error: e.message };
      }
      if (out?.error) {
        console.log('❌ session probe sales failed: ' + out.error);
        continue;
      }
      console.log('📊 session probe ' + yesterday + ' ' + store.locationId + ': net $' + out.netSales + ' (' + out.checkCount + ' checks)');
      const day = { locationId: store.locationId, date: yesterday, source: 'live', ...out };
      const r = await postToSync([day]);
      console.log('toast-sync ingest: HTTP ' + r.status);
      if (r.ok) posted++;
    }
    if (!posted) {
      await hb('error', 'session_probe:no_data');
      throw new Error('session_probe: no data');
    }
    await hb('stopped', 'session_probe:ok ' + yesterday);
    console.log('SESSION PROBE finished ok');
  } finally {
    await browser.close().catch(() => {});
  }
}

async function main() {
  TOTP_TOTP_SECRET_V = String(TOAST_TOTP_SECRET || '').replace(/\s+/g, '').toUpperCase();
  if (process.env.TEST_FULL_LOGIN === '1') return testFullLogin();
  if (process.env.SESSION_PROBE === '1') return runSessionProbe();
  if (process.env.RUN_NOW === '1') return runNow();
  if (process.env.BACKFILL_DAYS) return backfill(parseInt(process.env.BACKFILL_DAYS, 10));
  const { stores } = await callService('schedule_list');
  const REPOST_ONLY = process.env.REPOST_ONLY === '1';
  const needsRepost = stores.filter((s) => s.restaurantGuid && Array.isArray(s.repostDates) && s.repostDates.length);
  const active = REPOST_ONLY ? [] : stores.filter((s) => s.restaurantGuid && (process.env.PROBE_DATES === '1' || inWindow(s)));
  console.log(`Poll window (store-local): ${String(process.env.POLL_START_LOCAL || '09:00')}–${String(process.env.POLL_END_LOCAL || '23:00')}`);
  console.log(`Active Toast stores in polling window: ${active.map((s) => s.locationId).join(', ') || 'none'}`);
  if (active.length === 0 && needsRepost.length === 0) { if (REPOST_ONLY) console.log('🌅 nothing to re-post'); return; }
  HB_IDS = (active.length ? active : needsRepost).map((s) => s.locationId);
  await hb('starting', `run ${RUN_ID}`);

  // Stay-signed-in strategy:
  //  1. Saved sign-in (cookies) on disk → reused on every restart/re-login, so no
  //     password + 2FA code unless Toast truly expired it.
  //  2. If Chrome itself crashes, relaunch Chrome (old code reused a dead browser
  //     forever, which looked like "logged out").
  //  3. Backoff between full sign-ins so we never hammer Toast's login, and a
  //     hard cap of 4 full sign-ins per day (enforced by CrooHQ, across runs).
  const STATE_FILE = process.env.TOAST_STATE_FILE || new URL('./.toast-session.json', import.meta.url).pathname;
  const launch = () => chromium.launch({ headless: process.env.HEADFUL === '0', executablePath: process.env.CHROME_EXECUTABLE || undefined });
  let browser = await launch();
  let lastFullLogin = 0;
  const saveState = async (ctx) => { try { await ctx.storageState({ path: STATE_FILE }); writeSessionSavedAt(STATE_FILE); } catch {} };
  const trySaved = async () => {
    if (!fs.existsSync(STATE_FILE)) return null;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1800 }, storageState: STATE_FILE });
    const page = await ctx.newPage();
    await page.goto('https://www.toasttab.com/restaurants/admin/home', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await page.waitForTimeout(4000);
    {
      const c = (await page.content().catch(() => '')).toLowerCase();
      if (c.includes('verify you are human')) {
        await ctx.close();
        const err = new Error('Stuck at Toast human check while reusing saved session. Not clicking through.');
        err.code = 'HUMAN_CHECK';
        throw err;
      }
    }
    if (/login|auth\.toasttab/.test(page.url())) { await ctx.close(); return null; }
    console.log('🔑 reused saved Toast sign-in');
    return { ctx, page };
  };
  // Session-only: never password-login from the normal runner (reCAPTCHA on email step).
  // Password path remains only behind TEST_FULL_LOGIN=1.
  const getSession = async () => {
    if (!browser.isConnected()) { console.warn('🔁 Chrome died — relaunching'); browser = await launch(); }
    let saved = null;
    try { saved = await trySaved(); }
    catch (e) {
      if (e?.code === 'HUMAN_CHECK') {
        await hb('human_check', `${e.message} · ${sessionAgeMessage(STATE_FILE)}`);
        throw e;
      }
      throw e;
    }
    if (saved) {
      await hb('signed_in', `reused saved sign-in · ${sessionAgeMessage(STATE_FILE)}`);
      return saved;
    }
    const msg = `SESSION_EXPIRED saved Toast sign-in was rejected or missing · ${sessionAgeMessage(STATE_FILE)}. Sign in by hand (Sign In Once.command). Robot password login disabled (reCAPTCHA).`;
    await hb('error', msg.slice(0, 480));
    const err = new Error(msg);
    err.code = 'SESSION_EXPIRED';
    throw err;
  };
  let session;
  loadTemplates();
  if (SHIFTS_TPL) console.log('🧾 punch template loaded — labor polling active');
  try {
    session = await getSession();
    // Morning re-post first (yesterday + any day missing labor / open shifts).
    if (needsRepost.length && process.env.REPOST !== '0') {
      await repostPass(session, needsRepost);
      await hb('stopped', `re-posted ${needsRepost.map((s) => s.repostDates.length).reduce((a, b) => a + b, 0)} day(s)`);
    }
    if (active.length === 0) return;
    if (process.env.PROBE_DATES === '1') {
      const p = await session.ctx.newPage();
      const seen = [];
      p.on('request', (rq) => { if (/report|labor|time/i.test(rq.url()) && rq.resourceType() !== 'image') seen.push(`${rq.method()} ${rq.url().slice(0, 200)} ${String(rq.postData() || '').slice(0, 300)}`); });
      await p.goto('https://www.toasttab.com/restaurants/admin/legacyReports/labor#labor-time-entries', { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p.waitForTimeout(12000);
      const ctl = await p.evaluate(() => [...document.querySelectorAll('input,select,button,a[data-range],[class*=date i],[id*=date i]')].slice(0, 80).map((e) => `${e.tagName}#${e.id}.${String(e.className).slice(0, 60)} name=${e.getAttribute('name')} val=${e.value ?? ''} txt=${(e.innerText || '').slice(0, 40).replace(/\s+/g, ' ')}`));
      console.log('CONTROLS\n' + ctl.join('\n'));
      console.log('REQUESTS\n' + seen.join('\n'));
      await p.screenshot({ path: '/tmp/toast-run/probe.png' });
      await saveState(session.ctx);
      return;
    }
    const start = Date.now();
    let loopN = -1;
    let handoffSent = false;
    let capped = false;
    while (true) {
      loopN++;
      const ranMin = (Date.now() - start) / 60000;
      if (ranMin > MAX_RUN_MINUTES) { console.log('⏱ run budget reached'); break; }
      // 15 min before the budget ends, ask the watchdog to queue the next run.
      // GitHub holds it until this run exits, so there's never two sign-ins.
      if (!handoffSent && ranMin > MAX_RUN_MINUTES - 15) { handoffSent = true; await hb('handoff', 'run budget almost used — next run please'); }
      if (!browser.isConnected()) { try { session = await getSession(); } catch (e) { console.warn(`⚠️ relaunch failed: ${e.message}`); if (e.code === 'LOGIN_CAPPED') { capped = true; break; } } }
      let polledOk = 0;
      let lastMsg = '';
      for (const store of active) {
        const { date } = localParts(store.timezone);
        if (!inWindow(store)) continue;
        let out;
        try { out = await pollOnce(session.page, store, date); }
        catch (e) {
          console.warn(`⚠️ ${store.locationId} poll failed: ${e.message}`);
          try {
            await session.ctx.close().catch(() => {});
            session = await getSession();
            out = await pollOnce(session.page, store, date);
          } catch (e2) {
            console.warn(`⚠️ re-sign-in failed: ${e2.message}`);
            if (e2.code === 'LOGIN_CAPPED') capped = true;
            out = { error: e2.message };
          }
        }
        if (capped) break;
        if (!out?.error && loopN % 10 === 0) await saveState(session.ctx);
        if (out?.error) { console.warn(`⚠️ ${store.locationId}: ${out.error}`); lastMsg = out.error; continue; }
        const day = { locationId: store.locationId, date, source: 'live', ...out };
        const r = await postToSync([day]);
        await r.json().catch(() => ({}));
        console.log(`📊 ${date} ${store.locationId}: net $${out.netSales} (${out.checkCount} checks) → ${r.ok ? 'ingested' : `ERROR ${r.status}`}`);
        if (r.ok) { polledOk++; lastMsg = `$${out.netSales} (${out.checkCount} checks)`; }
        let csvShifts = null;
        // Read-only punch pull for the same day (Toast owns punches).
        // Punches every loop (90s) so late clock-outs are never missed.
        {
          try {
            const lab = await pullLabor(session, store, date);
            csvShifts = lab.raw;
            if (lab.error) { console.warn(`🧾 ${date}: ${lab.error}`); lastMsg += ' · punch error'; }
            else if (lab.blank) { console.warn(`🧾 ${date}: blank punch read — keeping last good labor`); lastMsg += ' · blank punch page'; }
            else {
              console.log(`🧾 ${date}: ${lab.shifts} shifts → ${lab.ok ? `ingested (${lab.body?.updated ?? lab.body?.shifts ?? ''})` : `ERROR ${lab.status}`}`);
              lastMsg += ` · ${lab.shifts} punches`;
            }
          } catch (e) { console.warn(`🧾 ${date}: ${e.message}`); }
        }
        if (store === active[0]) await writeTodayCsvSafe(store, date, out, csvShifts);
      }
      if (capped) { await hb('login_capped', 'Daily Toast sign-in limit reached — needs a person'); break; }
      if (!handoffSent) await hb(polledOk > 0 ? 'polling' : 'error', `${lastMsg || 'no data this cycle'} · ${sessionAgeMessage(STATE_FILE)}`.slice(0, 480));
      if (ONESHOT) { console.log('ONESHOT — exiting after one poll'); break; }
      const stillOpen = active.some((s) => inWindow(s));
      if (!stillOpen) { console.log('🌙 all stores closed'); await hb('stopped', 'store closed for the day'); break; }
      await new Promise((r) => setTimeout(r, POLL_SECONDS * 1000 + Math.floor(Math.random() * 8000)));
    }
  } finally {
    await browser.close();
  }
}

main().catch(async (e) => {
  console.error('❌', e);
  await hb(e?.code === 'LOGIN_CAPPED' ? 'login_capped' : (e?.code === 'HUMAN_CHECK' ? 'human_check' : 'error'), e?.message || String(e));
  process.exit(1);
});
