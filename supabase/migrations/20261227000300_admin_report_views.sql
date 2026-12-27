begin;

-- Keep view totals private and separate from report updates and freshness timestamps.
create table public.pin_report_views (
  pin_id uuid primary key references public.pins(id) on delete cascade,
  view_count bigint not null check (view_count > 0)
);

alter table public.pin_report_views enable row level security;
revoke all on table public.pin_report_views from public, anon, authenticated;
grant select, insert, update on table public.pin_report_views to service_role;

create function public.record_pin_view(p_pin_id uuid)
returns boolean
language sql
set search_path = ''
as $$
  with recorded as (
    insert into public.pin_report_views as totals (pin_id, view_count)
    select pin.id, 1
    from public.pins pin
    where pin.id = p_pin_id
      and pin.status_before_admin_removal is null
      and (
        (pin.status in ('active', 'cleared') and pin.expires_at > statement_timestamp())
        or (pin.status in ('active', 'expired') and pin.category <> 'cleared'
          and pin.expires_at <= statement_timestamp()
          and pin.expires_at > statement_timestamp() - interval '24 hours')
      )
      and (pin.zone_id is null or exists (
        select 1 from public.zones zone where zone.id = pin.zone_id and zone.is_published
      ))
    on conflict (pin_id) do update set view_count = totals.view_count + 1
    returning pin_id
  )
  select exists (select 1 from recorded);
$$;

revoke execute on function public.record_pin_view(uuid) from public, anon, authenticated;
grant execute on function public.record_pin_view(uuid) to service_role;

commit;
