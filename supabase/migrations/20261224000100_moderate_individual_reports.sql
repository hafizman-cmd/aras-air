alter table public.pins
  add column if not exists status_before_admin_removal public.pin_status;

create or replace function public.set_admin_report_removed(p_pin_id uuid, p_removed boolean)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  pin_row public.pins%rowtype;
begin
  select * into pin_row from public.pins where id = p_pin_id for update;
  if not found or (pin_row.status = 'hidden' and pin_row.status_before_admin_removal is null) then
    return false;
  end if;

  if p_removed and pin_row.status_before_admin_removal is null then
    update public.pins
    set status_before_admin_removal = status, status = 'hidden', updated_at = now()
    where id = p_pin_id;
  elsif not p_removed and pin_row.status_before_admin_removal is not null then
    update public.pins
    set status = status_before_admin_removal, status_before_admin_removal = null, updated_at = now()
    where id = p_pin_id;
  end if;
  return true;
end;
$$;

revoke execute on function public.set_admin_report_removed(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_admin_report_removed(uuid, boolean) to service_role;
