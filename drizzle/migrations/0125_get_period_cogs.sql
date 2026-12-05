-- get_period_cogs: single source of truth for period COGS (Brand + Lite). Additive only.
create or replace function public.get_period_cogs(
  p_location_id uuid,
  p_start       date,
  p_end         date,
  p_count_id    uuid default null
)
returns table (
  count_id uuid, period_type text, period_start date, period_end date, sales_end date,
  begin_count_id uuid, beginning numeric, purchases numeric, transfers_in numeric, transfers_out numeric,
  ending numeric, cogs numeric, net_sales numeric, cogs_pct numeric, order_count int, has_beginning boolean
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $fn$
#variable_conflict use_column
declare
  v_uid  uuid := auth.uid();
  v_mode text;
begin
  if v_uid is null
     or p_location_id is null
     or not public.has_location_access(v_uid, p_location_id)
     or not (public.is_super_admin(v_uid)
             or exists (select 1 from public.user_locations ul where ul.user_id = v_uid and ul.location_id = p_location_id))
     or not public.has_role_or_higher(v_uid, 'shift_manager')
  then
    raise exception 'permission denied' using errcode = '42501';
  end if;

  if p_start is null or p_end is null or p_end < p_start or (p_end - p_start) > 370 then
    raise exception 'invalid input' using errcode = '22023';
  end if;

  select l.inventory_mode into v_mode from public.locations l where l.id = p_location_id;

  if v_mode = 'lite' then
    return query
      with lv as (
        select c.id cid, sum(case when i.count_mode_at_count='case_and_unit'
               then coalesce(i.case_quantity,0)*coalesce(i.unit_value_at_count,0)+coalesce(i.inner_quantity,0)*coalesce(i.cost_per_inner_unit_at_count,0)
               else coalesce(i.quantity,0)*coalesce(i.unit_value_at_count,0) end) v
        from public.lite_inventory_counts c join public.lite_inventory_count_items i on i.count_id=c.id
        where c.location_id=p_location_id and c.status='submitted' group by 1),
      per as (
        select c.id, c.period_start, c.period_end,
          (select p.id from public.lite_inventory_counts p where p.location_id=c.location_id and p.status='submitted'
             and p.period_end < c.period_start order by p.period_end desc limit 1) bid
        from public.lite_inventory_counts c
        where c.location_id=p_location_id and c.status='submitted'
          and (c.id = p_count_id or (p_count_id is null and c.period_end between p_start and p_end)))
      select x.id, x.pt, x.ps, x.pe, x.pe, x.bid, x.beg, x.pur, 0::numeric, 0::numeric, x.endv, x.cogs, x.ns,
             case when coalesce(x.ns,0) > 0 then round(x.cogs / x.ns * 100, 2) end, 0, x.bid is not null
      from (
        select per.id, 'lite'::text pt, per.period_start ps, per.period_end pe, per.bid,
          round(coalesce(bv.v,0),2) beg,
          round(coalesce((select sum(v.total_amount) from public.lite_vendor_invoices v where v.location_id=p_location_id and coalesce(v.delivery_date,v.invoice_date) between per.period_start and per.period_end),0),2) pur,
          round(coalesce(ev.v,0),2) endv,
          round(coalesce(bv.v,0)+coalesce((select sum(v.total_amount) from public.lite_vendor_invoices v where v.location_id=p_location_id and coalesce(v.delivery_date,v.invoice_date) between per.period_start and per.period_end),0)-coalesce(ev.v,0),2) cogs,
          (select round(sum(s.net_sales),2) from public.sales_cache s where s.location_id=p_location_id and s.sale_date between per.period_start and per.period_end) ns
        from per left join lv ev on ev.cid=per.id left join lv bv on bv.cid=per.bid
      ) x
      order by x.pe;
    return;
  end if;

  return query
with tz as (
  select coalesce((select timezone from location_settings where location_id=p_location_id),'America/Los_Angeles') tz
),
cc0 as (
  select c.id, c.location_id, c.period_type, c.period_end_date, c.counted_at, c.is_late_close, c.sales_start_override, c.sales_end_override,
         (c.counted_at at time zone tz.tz) lts
  from inventory_counts c, tz
  where c.location_id=p_location_id and c.status='completed' and not c.is_sandbox and c.period_end_date is not null
),
cc as (
  select c.*,
    case when c.counted_at is null then null when extract(hour from c.lts)<10 then c.lts::date-1 else c.lts::date end b,
    -- monthly roll-over safeguard
    case when c.period_type='monthly' and c.counted_at is not null and extract(day from c.lts)<=2
              and (case when extract(hour from c.lts)<10 then c.lts::date-1 else c.lts::date end) < c.period_end_date
         then (case when extract(hour from c.lts)<10 then c.lts::date-1 else c.lts::date end)
         else c.period_end_date end eff_end
  from cc0 c
),
cc2 as (
  select c.*,
    coalesce(c.sales_end_override,
      case when c.counted_at is not null then (case when c.is_late_close then c.b when c.b > c.period_end_date then c.period_end_date else c.b end)
           else c.period_end_date end) pee,
    coalesce(c.sales_end_override,
      case when c.counted_at is not null then (case when c.is_late_close then c.b else least(c.b, c.eff_end) end) else c.eff_end end) sales_end,
    case c.period_type when 'weekly' then c.eff_end-6 when 'monthly' then date_trunc('month', c.eff_end)::date end std_start
  from cc c
),
per as (
  select c.id, c.period_type, c.period_end_date, c.eff_end, c.sales_end,
    case when c.sales_start_override is not null then c.sales_start_override
         when p.id is null then c.std_start
         when p.period_type=c.period_type and p.pee >= p.period_end_date and p.pee+1 > c.std_start then p.pee+1
         when p.period_type<>c.period_type and p.pee+1 < c.std_start then p.pee+1
         else c.std_start end start_d
  from cc2 c
  left join lateral (
     select * from (select x.*, row_number() over (order by x.period_end_date desc) rn from cc2 x where x.period_end_date < c.period_end_date) y
     where rn<=5 order by (y.period_type=c.period_type) desc, rn limit 1) p on true
  where c.period_type in ('weekly','monthly') and (c.id = p_count_id or (p_count_id is null and c.period_end_date between p_start and p_end))
),
per_b as (
  select p.*, (select x.id from cc x where x.period_end_date < p.start_d order by x.period_end_date desc limit 1) begin_id from per p
),
cnts as (
  select c.id count_id, c.location_id from inventory_counts c
  where c.id in (select id from per_b union select begin_id from per_b where begin_id is not null)
),
modes as (select 'r1'::text mode),
locf as (
  select l.id, l.legs_enabled, l.lens_enabled,
         coalesce(l.brand_id,(select o.brand_id from organizations o where o.id=l.organization_id)) brand_id
  from locations l
),
conv as (
  select distinct on (brand_id, brand_template_id) brand_id, brand_template_id, outer_qty, canonical_qty_per_inner
  from item_conversions where effective_to is null order by brand_id, brand_template_id, version desc
),
cfg as (
  select lps.location_id, lps.brand_template_id, lps.is_default, bpc.id pack_config_id, bpc.label, bpc.count_units_per_case
  from location_pack_selections lps join brand_pack_configs bpc on bpc.id=lps.active_pack_config_id
  where coalesce(bpc.status,'approved')='approved'
),
cfgn as (
  select location_id, brand_template_id, count(*) n,
         (array_agg(count_units_per_case order by (not is_default), label))[1] default_units
  from cfg group by 1,2
),
legn as (
  select count_item_id, count(*) n from inventory_count_item_legs group by 1
),
base as (
  select m.mode, ci.id ci_id, ci.count_id, c.location_id,
    ci.quantity, ci.cost_at_count cac, ci.pack_quantity_at_count pqs, ci.inner_pack_quantity_at_count innersnap,
    ci.entered_cases ec, ci.entered_units eu, ci.entered_inner_packs ei,
    i.id item_id, coalesce(i.is_recipe,false) is_recipe, i.cost_per_unit, i.pack_quantity, i.inner_pack_quantity,
    i.unit, i.recipe_yield_qty, i.recipe_yield_unit, i.brand_item_id, i.is_active,
    lf.legs_enabled, lf.lens_enabled,
    cv.outer_qty * coalesce(cv.canonical_qty_per_inner,1) p1,
    case when m.mode='r1' and lf.lens_enabled and not coalesce(i.is_recipe,false) then vl.count_units_per_case end lens_units,
    case when m.mode='r1' and lf.lens_enabled and not coalesce(i.is_recipe,false) then vl.cost_per_common_unit end lens_cpcu,
    case when m.mode='r1' and lf.legs_enabled and not coalesce(i.is_recipe,false)
              and coalesce(ln.n,0)>=2 and coalesce(cn.n,0)>=2 and coalesce(i.cost_per_unit,0)>0 and coalesce(cn.default_units,0)>0
         then i.cost_per_unit/cn.default_units end leg_cuc
  from cnts c
  join inventory_count_items ci on ci.count_id=c.count_id
  cross join modes m
  left join inventory_items i on i.id=ci.item_id
  left join locf lf on lf.id=c.location_id
  left join conv cv on cv.brand_id=lf.brand_id and cv.brand_template_id=i.brand_item_id
  left join v_store_pack_lens vl on vl.location_id=c.location_id and vl.brand_template_id=i.brand_item_id
  left join legn ln on ln.count_item_id=ci.id
  left join cfgn cn on cn.location_id=c.location_id and cn.brand_template_id=i.brand_item_id
),
step1 as (
  select b.*,
    (b.pqs is not null or b.cac is not null) has_snap,
    coalesce(b.cost_per_unit,0) local_case,
    case when coalesce(b.lens_cpcu,0)>0 and coalesce(b.lens_units,0)>0 then b.lens_cpcu*b.lens_units else 0 end lens_case,
    (coalesce(b.lens_units,0)>0) lens_valid
  from base b
),
step2 as (
  select s.*,
    (not s.has_snap and not s.is_recipe and s.lens_valid) use_lens,
    case when s.cac is not null then coalesce(s.cac,0) else (case when s.local_case>0 then s.local_case else s.lens_case end) end cost_case
  from step1 s
),
step3 as (
  select s.*,
    case when s.pqs>0 then s.pqs
         when s.use_lens then s.lens_units
         when coalesce(s.pack_quantity,1)>0 then coalesce(s.pack_quantity,1) else 1 end pack0
  from step2 s
),
step4 as (
  select s.*,
    case when not s.use_lens and s.pack0=1 and coalesce(s.p1,0)>0 and coalesce(s.pqs,0)=0 and coalesce(s.pack_quantity,0)=0 then s.p1 else s.pack0 end pack_qty,
    case when coalesce(s.innersnap, s.inner_pack_quantity)>0 then coalesce(s.innersnap, s.inner_pack_quantity) else 0 end safe_inner
  from step3 s
),
step5 as (
  select s.*,
    case when s.use_lens then 0 else s.safe_inner end eff_inner
  from step4 s
),
step6 as (
  select s.*,
    case when s.eff_inner>0 then s.pack_qty*s.eff_inner else s.pack_qty end case_units,
    (s.ec is not null or s.eu is not null or s.ei is not null) has_entered,
    coalesce(s.quantity,0) q
  from step5 s
),
-- inline port of src/utils/unitConversion.ts (normalizeUnit / expandEmbeddedUnit / convertUnits)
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
uraw as (
  select distinct u from (
    select unit u from step6 union select recipe_yield_unit from step6
    union select (regexp_match(lower(regexp_replace(unit,'\s+','','g')),'\(([\d.]+)([a-z-]+)\)'))[2] from step6
    union select (regexp_match(lower(regexp_replace(recipe_yield_unit,'\s+','','g')),'\(([\d.]+)([a-z-]+)\)'))[2] from step6
  ) z where u is not null and u <> ''),
unorm as (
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
uexp as (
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
val as (
  select s.*,
    case
      when s.cost_case=0 then 0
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
      when s.has_entered then
        coalesce(s.ec,0)*s.cost_case +
        ( case when s.q>0 and (s.q - coalesce(s.ec,0)*s.case_units) >= (coalesce(s.eu,0)+coalesce(s.ei,0)*s.safe_inner)
               then s.q - coalesce(s.ec,0)*s.case_units
               else coalesce(s.eu,0)+coalesce(s.ei,0)*s.safe_inner end ) * s.cost_case / s.case_units
      else s.q*(s.cost_case/s.case_units)
    end parent_val
  from step7 s
),
legval as (
  select v.ci_id, v.mode,
    sum(
      case
        when lcost is null or lcost=0 then 0
        else coalesce(g.entered_cases,0)*lcost +
             ( case when coalesce(g.quantity_common,0)>0 and (coalesce(g.quantity_common,0) - coalesce(g.entered_cases,0)*lcase) >= 0
                    then coalesce(g.quantity_common,0) - coalesce(g.entered_cases,0)*lcase else 0 end ) * lcost / lcase
      end) leg_total
  from val v
  join inventory_count_item_legs g on g.count_item_id=v.ci_id
  left join cfg cf on cf.location_id=v.location_id and cf.brand_template_id=v.brand_item_id and cf.pack_config_id=g.pack_config_id
  cross join lateral (select case when g.pack_quantity_at_count is not null then g.pack_quantity_at_count when coalesce(cf.count_units_per_case,0)>0 then cf.count_units_per_case end lpq) a
  cross join lateral (select case when g.cost_at_count is not null then g.cost_at_count when a.lpq>0 then a.lpq*v.leg_cuc end lcost) b
  cross join lateral (select case when coalesce(a.lpq,0)>0 then a.lpq else coalesce(v.pack_quantity,1) end *
                             (case when coalesce(v.inner_pack_quantity,0)>0 then v.inner_pack_quantity else 1 end) lcase) c
  where v.leg_cuc is not null
  group by 1,2
),
cval as (
  select v.count_id, sum(case when v.leg_cuc is not null then coalesce(lv.leg_total,0) else coalesce(v.parent_val,0) end) value
  from val v left join legval lv on lv.ci_id=v.ci_id and lv.mode=v.mode group by 1
),
tgt as (
  select p.id count_id, a.source_type, a.source_row_id
  from per_b p join inventory_order_assignments a on a.location_id=p_location_id and a.period_type=p.period_type and a.count_id=p.id
  union
  select p.id, a.source_type, a.source_row_id
  from per_b p
  join inventory_counts wk on p.period_type='monthly' and wk.location_id=p_location_id and wk.period_type='weekly' and not wk.is_sandbox
       and wk.period_end_date between p.start_d and p.eff_end
  join inventory_order_assignments a on a.location_id=p_location_id and a.period_type='weekly' and a.count_id=wk.id
  where not exists (select 1 from inventory_order_exclusions x where x.location_id=p_location_id and x.period_type=p.period_type and x.count_id=p.id and x.source_type=a.source_type and x.source_row_id=a.source_row_id)
    and not exists (select 1 from inventory_order_assignments s where s.location_id=p_location_id and s.period_type=p.period_type and s.source_type=a.source_type and s.source_row_id=a.source_row_id and s.count_id<>p.id)
),
purch as (
  select t.count_id, count(*) n_orders,
    sum(coalesce(case t.source_type when 'pfg' then pf.total_amount when 'pa' then pa.total_amount else vi.total_amount end,0)) purchases
  from tgt t
  left join pfg_orders pf on t.source_type='pfg' and pf.id=t.source_row_id
  left join pa_orders pa on t.source_type='pa' and pa.id=t.source_row_id
  left join vendor_invoices vi on t.source_type not in ('pfg','pa') and vi.id=t.source_row_id
  group by 1
),
sales as (
  select p.id count_id, (select sum(s.net_sales) from sales_cache s where s.location_id=p_location_id and s.sale_date between p.start_d and p.sales_end) net_sales
  from per_b p
),
xfer as (
  select p.id count_id,
    sum(case when t.to_location_id=p_location_id then tv.v else 0 end) t_in,
    sum(case when t.from_location_id=p_location_id then tv.v else 0 end) t_out
  from per_b p
  join inventory_transfers t on t.status='received' and (t.to_location_id=p_location_id or t.from_location_id=p_location_id) and t.transfer_date between p.start_d and p.eff_end
  join inventory_transfer_items ti on ti.transfer_id=t.id
  left join inventory_items it on it.id=ti.item_id
  cross join lateral (select case when ti.unit_type='case' then ti.quantity*coalesce(ti.cost_per_unit,0)
                                  else ti.quantity*coalesce(ti.cost_per_unit,0)/greatest(coalesce(nullif(it.pack_quantity,0),1),1) end v) tv
  group by 1
)
select p.id count_id, p.period_type, p.start_d, p.eff_end period_end, p.sales_end, p.begin_id,
  round(coalesce(bv.value,0)::numeric,2) beginning, round(coalesce(pu.purchases,0)::numeric,2) purchases,
  round(coalesce(x.t_in,0)::numeric,2) transfers_in, round(coalesce(x.t_out,0)::numeric,2) transfers_out,
  round(coalesce(ev.value,0)::numeric,2) ending,
  round((coalesce(bv.value,0)+coalesce(pu.purchases,0)+coalesce(x.t_in,0)-coalesce(x.t_out,0)-coalesce(ev.value,0))::numeric,2) cogs,
  round(coalesce(s.net_sales,0)::numeric,2) net_sales,
  case when coalesce(s.net_sales,0)>0 then round(((coalesce(bv.value,0)+coalesce(pu.purchases,0)+coalesce(x.t_in,0)-coalesce(x.t_out,0)-coalesce(ev.value,0))/s.net_sales*100)::numeric,2) end cogs_pct,
  coalesce(pu.n_orders,0)::int n_orders,
  (p.begin_id is not null) has_beginning
from per_b p
left join cval ev on ev.count_id=p.id
left join cval bv on bv.count_id=p.begin_id
left join purch pu on pu.count_id=p.id
left join sales s on s.count_id=p.id
left join xfer x on x.count_id=p.id
order by p.period_end_date, p.period_type
  ;
end
$fn$;

revoke all on function public.get_period_cogs(uuid, date, date, uuid) from public, anon;
grant execute on function public.get_period_cogs(uuid, date, date, uuid) to authenticated;

create index if not exists idx_sales_cache_loc_date_net on public.sales_cache (location_id, sale_date) include (net_sales);