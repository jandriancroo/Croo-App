-- Customer review approval notice uses the reviewed restaurant brand when exactly one brand matches.
-- Recipient stays only jordan@croohq.com. Lookup failures keep the CrooHQ logo.
-- Do not apply until Jordan approves a deploy.
-- Undo: SHARED_WORKSPACE/undo/customer_review_notice_store_brand.down.sql

create or replace function public.customer_reviews_notify_pending()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  _match_name text;
  _score text;
  _heads_up text := '';
  _logo text := 'https://lmodeiyrpwvgyqcvjkjr.supabase.co/storage/v1/object/public/email-assets/croo-logo-white.webp';
  _logo_alt text := 'CrooHQ';
  _logo_attrs text := 'class="croo-fallback-logo" width="96" style="display:block;width:96px;max-width:100%;height:auto;"';
  _location text := '';
  _brand_hits int := 0;
begin
  if new.near_match is true and new.near_match_review_id is not null then
    select r.name into _match_name
    from public.customer_reviews r
    where r.id = new.near_match_review_id;
    _score := trim(to_char(coalesce(new.near_match_score, 0)::numeric, 'FM0.00'));
    if _match_name is not null and btrim(_match_name) <> '' then
      _heads_up :=
        '<p style="margin:0 0 16px;padding:12px 16px;border-left:4px solid #b45309;background:#fff7ed">'
        || '<b>Heads up: this reads very close to '
        || public.customer_review_html_escape(_match_name)
        || '''s review (score '
        || public.customer_review_html_escape(_score)
        || ')</b></p>';
    else
      _heads_up :=
        '<p style="margin:0 0 16px;padding:12px 16px;border-left:4px solid #b45309;background:#fff7ed">'
        || '<b>Heads up: this reads very close to an earlier review (score '
        || public.customer_review_html_escape(_score)
        || ')</b></p>';
    end if;
  end if;

  begin
    -- Brand the notice with the reviewed restaurant when exactly one brand matches.
    -- A lookup failure leaves the CrooHQ logo and does not block the notice.
    begin
      select count(distinct brand_id) into _brand_hits
      from (
        select coalesce(l.brand_id, o.brand_id) as brand_id
        from public.locations l
        left join public.organizations o on o.id = l.organization_id
        where length(btrim(l.name)) >= 4
          and position(lower(l.name) in lower(coalesce(new.restaurant, ''))) > 0
          and coalesce(l.brand_id, o.brand_id) is not null
        union
        select b.id
        from public.brands b
        where position(lower(b.name) in lower(coalesce(new.restaurant, ''))) > 0
      ) matched;
      if _brand_hits = 1 then
        select b.logo_url, b.name into _logo, _logo_alt
        from public.brands b
        where b.id in (
          select coalesce(l.brand_id, o.brand_id)
          from public.locations l
          left join public.organizations o on o.id = l.organization_id
          where length(btrim(l.name)) >= 4
            and position(lower(l.name) in lower(coalesce(new.restaurant, ''))) > 0
            and coalesce(l.brand_id, o.brand_id) is not null
          union
          select b2.id
          from public.brands b2
          where position(lower(b2.name) in lower(coalesce(new.restaurant, ''))) > 0
        )
          and b.logo_url like 'https://%'
        limit 1;
        if _logo is null or _logo not like 'https://%' then
          _logo := 'https://lmodeiyrpwvgyqcvjkjr.supabase.co/storage/v1/object/public/email-assets/croo-logo-white.webp';
          _logo_alt := 'CrooHQ';
        else
          _logo_attrs := 'width="48" height="48" style="display:block;width:48px;height:48px;max-width:100%;border-radius:10px;object-fit:contain;"';
          _location := coalesce(new.restaurant, '');
        end if;
      end if;
    exception when others then
      _logo := 'https://lmodeiyrpwvgyqcvjkjr.supabase.co/storage/v1/object/public/email-assets/croo-logo-white.webp';
      _logo_alt := 'CrooHQ';
      _logo_attrs := 'class="croo-fallback-logo" width="96" style="display:block;width:96px;max-width:100%;height:auto;"';
      _location := '';
    end;

    insert into public.email_queue (from_address, to_addresses, subject, html, source, dedup_key, metadata)
    values (
      'CrooHQ <hello@croohq.email>',
      array['jordan@croohq.com'],
      'New customer review waiting for approval',
      $croo$<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><meta name="color-scheme" content="light"><link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>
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
</style></head><body style="margin:0;padding:0;background-color:#f0ebe1;font-family:'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;color:#0f1215;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;background-color:#f0ebe1;"><tr><td class="croo-outer" align="center" style="padding:30px 20px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;max-width:720px;margin:0 auto;background-color:#ffffff;border-radius:16px;overflow:hidden;border-collapse:separate;"><tr><td class="croo-header" style="background-color:#3a8c9b;border-radius:16px 16px 0 0;padding:22px 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;table-layout:fixed;border-collapse:collapse;"><tr>
<td class="croo-side" width="27%" align="left" style="width:27%;vertical-align:middle;text-align:left;">$croo$ || '<img ' || _logo_attrs || ' src="' || public.customer_review_html_escape(_logo) || '" alt="' || public.customer_review_html_escape(_logo_alt) || '"/>' || $croo$</td>
<td class="croo-middle" width="46%" align="center" style="width:46%;vertical-align:middle;text-align:center;padding:0 4px;"><h1 class="croo-email-title" style="color:#fff;font-size:24px;line-height:30px;font-weight:700;margin:0;letter-spacing:0.3px;text-align:center;font-family:'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;overflow-wrap:break-word;word-break:normal;">Customer Review</h1></td>
$croo$ || '<td class="croo-side" width="27%" align="right" style="width:27%;vertical-align:middle;text-align:right;">' || case when coalesce(_location, '') <> '' then '<p style="color:#fff;font-size:14px;line-height:19px;font-weight:600;margin:0;text-align:right;font-family:Manrope, Arial, sans-serif;">' || public.customer_review_html_escape(_location) || '</p>' else '' end || '</td>' || $croo$
$croo$</tr></table></td></tr><tr><td class="croo-content" style="padding:30px 32px;font-size:15px;line-height:23px;color:#0f1215;">$croo$
        || _heads_up
        || '<p>A new customer review is waiting for approval.</p>'
        || '<blockquote style="margin:16px 0;padding:12px 16px;border-left:4px solid #f15a24;background:#f7f7f7">'
        || public.customer_review_html_escape(new.final_text)
        || '</blockquote>'
        || '<p><b>Attribution:</b> ' || public.customer_review_html_escape(new.display_attribution) || '</p>'
        || '<p><b>Review id:</b> ' || public.customer_review_html_escape(new.id::text) || '</p>'
        || '<p>Reply to Ryan to approve.</p>'
        || $croo$</td></tr><tr><td align="center" style="background:#f0ebe1;padding:14px 20px;border-top:1px solid #e8e5df;border-radius:0 0 16px 16px;text-align:center;font-family:'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
<table role="presentation" align="center" cellpadding="0" cellspacing="0" style="margin:0 auto;border-collapse:collapse;"><tr>
<td style="vertical-align:middle;color:#3a5f7d;font-size:13px;padding-right:8px;font-family:'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">Powered by</td>
<td style="vertical-align:middle;"><img src="https://lmodeiyrpwvgyqcvjkjr.supabase.co/storage/v1/object/public/email-assets/croo-logo-transparent.webp" width="98" alt="CrooHQ" style="display:block;width:98px;height:auto;"/></td>
</tr></table>
<p style="margin:6px 0 0;color:#777777;font-size:12px;line-height:18px;font-family:'Manrope', -apple-system, BlinkMacSystemFont, 'SF Pro', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">&copy; 2026 Croo of Six LLC. All rights reserved.</p>
</td></tr></table></td></tr></table></body></html>$croo$,
      'customer_review_pending',
      'customer_review_pending_' || new.id::text,
      jsonb_build_object(
        'customer_review_id', new.id,
        'near_match', coalesce(new.near_match, false)
      )
    );
  exception when others then
    -- Never lose a customer's review because the notice failed.
    raise warning 'customer review notice failed for %: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
