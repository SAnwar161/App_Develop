-- ============================================================
-- Migration 006: Free Trial Starter Credit Cap (Unit Economics)
-- Caps new Free Trial signups at 1,200 credits (~$0.30 max raw AI cost)
-- without reducing existing users' balances.
-- Run in Supabase Dashboard -> SQL Editor.
-- ============================================================

alter table public.profiles
  alter column credit_balance set default 1200;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, plan, credit_balance)
  values (new.id, coalesce(new.email, ''), 'free', 1200)
  on conflict (id) do nothing;
  return new;
end;
$$;
