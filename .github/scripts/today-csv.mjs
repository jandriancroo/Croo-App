// today-csv.mjs — tiny "peace of mind" CSV for Coop's (Hayward).
// One fixed file that only ever holds TODAY (store-local business date).
// Rewritten (temp file + rename) after each good poll, so the first poll of a
// new day starts it fresh. Built only from data the runner already has
// (SalesSummary hourly + the punches it already reads). No extra Toast calls.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CSV_NAME = process.env.TODAY_CSV_NAME || 'Coops-Hayward-today.csv';
export const CSV_DIR = process.env.TODAY_CSV_DIR ||
  path.join(os.homedir(), 'Library/Mobile Documents/com~apple~CloudDocs', 'CrooHQ ', 'Clients', 'Customers', "Coop's Pizzeria");
const FALLBACK_DIR = path.dirname(fileURLToPath(import.meta.url)); // runner folder
const HOUR = 3600e3;
const two = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

function localParts(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', timeZoneName: 'short',
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: parseInt(p.hour, 10) % 24, stamp: `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute} ${p.timeZoneName}` };
}

export function buildTodayCsv({ tz, date, out, shifts = [], now = Date.now() }) {
  const rows = new Map(); // local hour 0-23 -> totals
  const row = (h) => { if (!rows.has(h)) rows.set(h, { sales: 0, checks: 0, cost: 0, hours: 0, staff: new Set() }); return rows.get(h); };
  for (const h of out?.hourly || []) {
    const hh = parseInt(String(h.hour), 10);
    if (!Number.isFinite(hh) || (!Number(h.sales) && !Number(h.checksCount))) continue;
    const r = row(hh); r.sales += Number(h.sales) || 0; r.checks += Number(h.checksCount) || 0;
  }
  // Labor: spread each punch over the hours it covers (US zones have whole-hour
  // offsets, so UTC hour edges = local hour edges). Unpaid breaks are spread
  // evenly via Toast's payable hours, so TOTAL labor_hours ≈ Toast payable hours.
  // Cost is an estimate: hours × the wage the runner already knows (0 if none).
  shifts.forEach((sh, i) => {
    const start = Date.parse(sh.inTime); const end = sh.outTime ? Date.parse(sh.outTime) : now;
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return;
    const pay = Number(sh.payableSeconds) || 0;
    const f = pay > 0 ? Math.min(1, pay / ((end - start) / 1000)) : (sh.outTime ? 0 : 1);
    for (let t = start; t < end;) {
      const edge = Math.min(end, Math.floor(t / HOUR) * HOUR + HOUR);
      const lp = localParts(tz, t);
      if (lp.date === date) {
        const h = ((edge - t) / HOUR) * f; const r = row(lp.hour);
        r.hours += h; r.cost += h * (Number(sh.hourlyWage) || 0); r.staff.add(sh.id ?? i);
      }
      t = edge;
    }
  });
  const stamp = localParts(tz, now).stamp;
  const lines = ['hour,net_sales,checks,labor_cost_est,labor_hours,on_clock,last_updated'];
  let sales = 0, checks = 0, cost = 0, hours = 0;
  for (const h of [...rows.keys()].sort((a, b) => a - b)) {
    const r = rows.get(h); sales += r.sales; checks += r.checks; cost += r.cost; hours += r.hours;
    lines.push([`${String(h).padStart(2, '0')}:00`, two(r.sales), r.checks, two(r.cost), two(r.hours), r.staff.size, stamp].join(','));
  }
  // TOTAL: Toast's day totals for sales/checks; on_clock = punches today.
  lines.push(['TOTAL', two(out?.netSales ?? sales), out?.checkCount ?? checks, two(cost), two(hours), shifts.length, stamp].join(','));
  return lines.join('\n') + '\n';
}

function atomicWrite(dir, text) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, CSV_NAME);
  const tmp = path.join(dir, `.${CSV_NAME}.${process.pid}.tmp`);
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, file); }
  catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
  return file;
}

// Returns { file, fallback?, error? }. Throws only if both locations fail.
export function writeTodayCsv(args) {
  const text = buildTodayCsv(args);
  try { return { file: atomicWrite(CSV_DIR, text) }; }
  catch (e) { return { file: atomicWrite(FALLBACK_DIR, text), fallback: true, error: `${e.code || ''} ${e.message}`.trim() }; }
}
