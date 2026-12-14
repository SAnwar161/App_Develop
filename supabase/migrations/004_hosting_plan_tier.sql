-- ============================================================
-- Prompt-to-App Studio — Migration 004: Hosting Plan Tier ($9/mo)
-- Run this in Supabase Dashboard -> SQL Editor
-- ============================================================

-- Allow 'hosting' ($9/mo Keep Apps Live) alongside 'free' and 'pro' on public.profiles
alter table public.profiles
  drop constraint if exists profiles_plan_check;

alter table public.profiles
  add constraint profiles_plan_check
  check (plan in ('free', 'hosting', 'pro'));
