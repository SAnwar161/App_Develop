-- ============================================================
-- Prompt-to-App Studio — Migration 003: Billing & Atomic Credits
-- Run this in Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. Stripe billing columns on profiles
alter table public.profiles
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text,
  add column if not exists subscription_status text default 'inactive';

create index if not exists idx_profiles_stripe_customer_id
  on public.profiles(stripe_customer_id)
  where stripe_customer_id is not null;

-- 2. Track whether a deployed app has a persistent production database
alter table public.projects
  add column if not exists has_prod_db boolean not null default false;

-- 3. Atomic credit deduction & ledger recording RPC
create or replace function public.deduct_user_credits(
  p_user_id uuid,
  p_project_id uuid,
  p_provider text,
  p_model text,
  p_input_tokens integer,
  p_output_tokens integer,
  p_credits integer
)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_new_balance integer;
begin
  update public.profiles
  set
    credit_balance = greatest(0, credit_balance - greatest(0, p_credits)),
    updated_at = now()
  where id = p_user_id
  returning credit_balance into v_new_balance;

  insert into public.credit_ledger (
    user_id,
    project_id,
    provider,
    model,
    input_tokens,
    output_tokens,
    credits_delta
  ) values (
    p_user_id,
    p_project_id,
    p_provider,
    p_model,
    greatest(0, p_input_tokens),
    greatest(0, p_output_tokens),
    -greatest(0, p_credits)
  );

  return coalesce(v_new_balance, 0);
end;
$$;

-- 4. Atomic credit top-up RPC (for Stripe Pro upgrades / renewals)
create or replace function public.grant_user_credits(
  p_user_id uuid,
  p_credits integer,
  p_reason text default 'stripe_pro_plan'
)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  v_new_balance integer;
begin
  update public.profiles
  set
    credit_balance = credit_balance + greatest(0, p_credits),
    updated_at = now()
  where id = p_user_id
  returning credit_balance into v_new_balance;

  insert into public.credit_ledger (
    user_id,
    project_id,
    provider,
    model,
    input_tokens,
    output_tokens,
    credits_delta
  ) values (
    p_user_id,
    null,
    'billing',
    p_reason,
    0,
    0,
    greatest(0, p_credits)
  );

  return coalesce(v_new_balance, 0);
end;
$$;
