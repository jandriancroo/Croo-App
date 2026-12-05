# Server COGS function (get_period_cogs) behind USE_SERVER_COGS (off)

## Blockers to clear before go-ahead
1. Locked feature: the Inventory system is on the permanent lock list. PeriodDetailPanel, COGSReport, LiteCogsPanel / liteCogs and the Inventory COGS pill are inventory screens. Code edits there (even gated off) need Jordan's explicit "unlock please" for this ship. Without it I will ship only the migration, the flag, the shared helper and its tests, and leave those four screens untouched.
2. Protected cache: the index is on sales_cache. It is additive (no data, columns or writers change). Please confirm "proceed" for the sales_cache index.

## Confirmed current state (read this turn)
- has_location_access(uuid, uuid), is_super_admin(uuid), has_role_or_higher(uuid, text) exist; user_locations(user_id, location_id) and locations.inventory_mode exist.
- get_period_cogs and idx_sales_cache_loc_date_net do not exist yet.
- FEATURE_FLAGS in src/config/featureFlags.ts holds KDS_ENABLED / OPUS_ENABLED.
- countItemValue.ts recipe rule: count=ea → qty*yield; yield=ea → qty*(cost/yield); else convertUnits; if conversion is null, falls back to qty*cost_per_case (your draft returns NULL → 0 there; the port fixes that too).

## Migration (one file via the migration tool)
Exactly: CREATE OR REPLACE FUNCTION public.get_period_cogs, REVOKE/GRANT, one index. Your SQL is used verbatim (security block, date check after auth, Lite branch, Brand CTEs, REVOKE ALL FROM public, anon / GRANT EXECUTE TO authenticated, CREATE INDEX IF NOT EXISTS ... INCLUDE (net_sales)) with only two edits inside the Brand branch:

### Edit A — replace the `step7` CTE with these CTEs (inline port of normalizeUnit / expandEmbeddedUnit / convertUnits, no helper functions)
```sql
ualias(k,v) as (values ('oz-wt','oz'),('oz-fl','oz'),('fl-oz','oz'),('floz','oz'),
  ('gram','g'),('grams','g'),('kilogram','kg'),('kilograms','kg'),('kgs','kg'),
  ('lbs','lb'),('pound','lb'),('pounds','lb'),('teaspoon','tsp'),('teaspoons','tsp'),('t','tsp'),
  ('tablespoon','tbsp'),('tablespoons','tbsp'),('cup','cups'),('pint','pt'),('pints','pt'),
  ('quart','qt'),('quarts','qt'),('gallon','gal'),('gallons','gal'),('liter','l'),('liters','l'),
  ('litre','l'),('litres','l'),('centiliter','cl'),('centiliters','cl'),('milliliter','ml'),
  ('milliliters','ml'),('each','ea'),('count','ea'),('ct','ea'),('case','cs'),('cases','cs'),
  ('can','cn'),('cans','cn')),
utooz(k,f) as (values ('oz',1::numeric),('lb',16),('tsp',0.1667),('tbsp',0.5),('cup',8),('cups',8),
  ('pt',16),('qt',32),('gal',128),('g',0.03527),('kg',35.274),('ml',0.033814),('cl',0.33814),
  ('l',33.814),('ea',1),('cn',1),('rl',1)),
uhash(k,oz) as (values ('1',11::numeric),('2',20),('2.5',29),('3',33),('5',56),('10',104)),
uraw as (  -- every raw unit string, plus the inner unit of "bottle(20oz-fl)" style strings
  select distinct u from (
    select unit u from step6 union select recipe_yield_unit from step6
    union select (regexp_match(lower(regexp_replace(unit,'\s+','','g')),'\(([\d.]+)([a-z-]+)\)'))[2] from step6
    union select (regexp_match(lower(regexp_replace(recipe_yield_unit,'\s+','','g')),'\(([\d.]+)([a-z-]+)\)'))[2] from step6
  ) z where u is not null and u <> ''),
unorm as (  -- normalizeUnit
  select r.u, coalesce((select a.v from ualias a where a.k=c.cl),
    case when exists (select 1 from utooz t where t.k=c.cl) then c.cl
         when (c.cl like 'case%' or c.cl like 'pack%') and strpos(c.cl,'(')=0 then 'cs'
         when c.cl like '%gallon%' then 'gal'
         when c.cl like '%liter%' or c.cl like '%litre%' then 'l'
         when c.cl like '%oz%' and strpos(c.cl,'(')=0 then 'oz'
         when c.cl like '%gram%' then 'g'
         when (c.cl like '%lb%' or c.cl like '%pound%') and strpos(c.cl,'(')=0 then 'lb'
         when c.cl like '%tablespoon%' then 'tbsp'
         when c.cl like '%teaspoon%' then 'tsp'
         else c.cl end) n
  from uraw r cross join lateral (select replace(lower(regexp_replace(btrim(r.u),'\s+','','g')),'_','-') cl) c),
uexp as (  -- expandEmbeddedUnit(1, u) -> multiplier + canonical unit
  select r.u,
    case when h.oz is not null then h.oz
         when em.amt is not null and ti.f is not null then em.amt else 1 end mult,
    case when h.oz is not null then 'oz'
         when em.amt is not null and ti.f is not null then inn.n else un.n end eu
  from uraw r
  join unorm un on un.u=r.u
  cross join lateral (select lower(regexp_replace(r.u,'\s+','','g')) ce) c
  left join uhash h on h.k=(regexp_match(c.ce,'^#(\d+(?:\.\d+)?)can$'))[1]
  cross join lateral (select m[1] num, m[2] iu from (select regexp_match(c.ce,'\(([\d.]+)([a-z-]+)\)') m) q) mm
  cross join lateral (select case when mm.num ~ '^\d*\.?\d+' then substring(mm.num from '^\d*\.?\d+')::numeric end amt) em
  left join unorm inn on inn.u=mm.iu
  left join utooz ti on ti.k=inn.n),
step7 as (
  select s.*, coalesce(nc.n,'') n_count, coalesce(ny.n,'') n_yield,
    case when ec.eu = ey.eu then ec.mult/nullif(ey.mult,0)
         when fc.f is not null and fy.f is not null then (ec.mult*fc.f)/nullif(ey.mult*fy.f,0) end conv_factor
  from step6 s
  left join unorm nc on nc.u=s.unit       left join unorm ny on ny.u=s.recipe_yield_unit
  left join uexp ec on ec.u=s.unit        left join uexp ey on ey.u=s.recipe_yield_unit
  left join utooz fc on fc.k=ec.eu        left join utooz fy on fy.k=ey.eu
),
```
(conv_factor is linear, so convertUnits(qty, a, b) = qty * conv_factor.)

### Edit B — recipe branch of `val` (oz-bridge + null fallback like the app)
```sql
      when s.is_recipe then
        case
          when coalesce(s.recipe_yield_qty,0)>0 then
            case
              when s.n_count<>'' and s.n_yield<>'' and s.n_count<>s.n_yield then
                case when s.n_count='ea' then (coalesce(s.quantity, coalesce(s.ec,0)+coalesce(s.eu,0)+coalesce(s.ei,0))*s.recipe_yield_qty) * (s.cost_case/s.recipe_yield_qty)
                     when s.n_yield='ea' then coalesce(s.quantity, coalesce(s.ec,0)+coalesce(s.eu,0)+coalesce(s.ei,0)) * (s.cost_case/s.recipe_yield_qty)
                     when s.conv_factor is not null then coalesce(s.quantity, coalesce(s.ec,0)+coalesce(s.eu,0)+coalesce(s.ei,0)) * s.conv_factor * (s.cost_case/s.recipe_yield_qty)
                     else coalesce(s.quantity, coalesce(s.ec,0)+coalesce(s.eu,0)+coalesce(s.ei,0)) * s.cost_case end
              else coalesce(s.quantity, coalesce(s.ec,0)+coalesce(s.eu,0)+coalesce(s.ei,0)) * (s.cost_case/s.recipe_yield_qty)
            end
          else coalesce(s.quantity, coalesce(s.ec,0)+coalesce(s.eu,0)+coalesce(s.ei,0)) * s.cost_case
        end
```
Nothing else in the SQL changes. Before applying, I run the finished body read-only (as a SELECT with the location hard-wired, no writes) to re-check Hemet Oct 2026 = 28.60%, Palm Springs Nov = 20.88%, Palm Desert Nov = 25.53%.

## Front end (all gated by FEATURE_FLAGS.USE_SERVER_COGS; off = today's code runs unchanged)
- src/config/featureFlags.ts: add `USE_SERVER_COGS: false`.
- New src/lib/periodCogs.ts: `PeriodCogsRow` type, `fetchPeriodCogs({locationId,start,end,countId?})` (the only rpc call), optional dev-only `shadowCompareCogs` console.debug for diffs > $1.
- Subject to the lock unlock above: PeriodDetailPanel.tsx (completed counts only), COGSReport.tsx (actual block only; theoretical stays), LiteCogsPanel / liteCogs.ts (totals only; CSV/format helpers kept).
- src/hooks/useReportData.ts: inventory/COGS totals block only; per-category table and all labor/punch/payroll code untouched.
- Inventory list COGS pill and ai-assistant calculate_cogs: not switched in this ship (pill is locked inventory UI; ai-assistant would need a gated deploy). Listed as follow-ups.

## Tests (no DB writes)
- src/lib/periodCogs.test.ts: rpc args/row mapping/error passthrough (mocked client).
- Switch-off tests for PeriodDetailPanel (if unlocked) and useReportData: rpc never called, old path used.
- Full vitest with --maxWorkers=2, then production build; report totals, commit SHA, migration path, files.

## Risks
- Lock: inventory screens need "unlock please"; otherwise reduced scope above.
- Index build on sales_cache takes a brief lock on a busy table (non-concurrent, since the tool runs in a transaction); table size is small enough to expect seconds.
- Reports alignment: when the switch is turned on later, Reporting COGS will follow period-card rules and may differ from today's Reporting numbers — intended.
- Unit port parity: edge units (e.g. "1.2.3oz") parse slightly differently from parseFloat; no such rows expected.
- SECURITY DEFINER bypasses RLS on counts/orders/invoices; access rests entirely on the auth block (kept exactly as given).
