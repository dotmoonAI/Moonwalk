-- How much each person has used this week. Only the server can change it.
create table public.usage (
  user_id uuid not null references auth.users on delete cascade,
  week date not null,
  used integer not null default 0 check (used >= 0),
  primary key (user_id, week)
);
alter table public.usage enable row level security;
revoke all on public.usage from anon, authenticated;
grant select on public.usage to authenticated;
create policy "People can see their own usage" on public.usage
  for select to authenticated using ((select auth.uid()) = user_id);

-- Adds to this week's total in one step, so two requests at once can't slip past the limit.
-- Returns the new total, or null if that would go over.
create function public.spend(person uuid, amount integer, ceiling integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare total integer;
begin
  if amount < 0 then raise exception 'amount must not be negative'; end if;
  insert into public.usage as u (user_id, week, used)
  values (person, date_trunc('week', now() at time zone 'utc')::date, amount)
  on conflict (user_id, week) do update set used = u.used + excluded.used
    where u.used + excluded.used <= ceiling
  returning u.used into total;
  return total;
end $$;
revoke all on function public.spend from public, anon, authenticated;
grant execute on function public.spend to service_role;
grant select on public.usage to service_role;
