begin;

alter table public.pins add column admin_cleared_at timestamptz;

create or replace function public.set_admin_report_cleared(p_pin_id uuid, p_cleared boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.pins
    set status = case when p_cleared then 'cleared'::public.pin_status else 'active'::public.pin_status end,
        admin_cleared_at = case when p_cleared then coalesce(admin_cleared_at, clock_timestamp()) end
    where id = p_pin_id and p_cleared is not null and category <> 'cleared'
      and status in ('active', 'cleared') and expires_at > clock_timestamp();
  return found;
end;
$$;

commit;
