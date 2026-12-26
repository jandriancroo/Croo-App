-- Restore the previous plain customer review approval notice.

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
    insert into public.email_queue (from_address, to_addresses, subject, html, source, dedup_key, metadata)
    values (
      'CrooHQ <hello@croohq.email>',
      array['jordan@croohq.com'],
      'New customer review waiting for approval',
      '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111">'
        || _heads_up
        || '<p>A new customer review is waiting for approval.</p>'
        || '<blockquote style="margin:16px 0;padding:12px 16px;border-left:4px solid #f15a24;background:#f7f7f7">'
        || public.customer_review_html_escape(new.final_text)
        || '</blockquote>'
        || '<p><b>Attribution:</b> ' || public.customer_review_html_escape(new.display_attribution) || '</p>'
        || '<p><b>Review id:</b> ' || public.customer_review_html_escape(new.id::text) || '</p>'
        || '<p>Reply to Ryan to approve.</p>'
        || '</div>',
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
