-- ============================================================
-- Prompt-to-App Studio — Migration 002: 1 Vercel Project per User
-- Run this in Supabase Dashboard -> SQL Editor
-- ============================================================

-- 1. Track a single Vercel Project & trial expiry per user on profiles
alter table public.profiles
  add column if not exists vercel_project_id text,
  add column if not exists vercel_project_name text,
  add column if not exists trial_ends_at timestamptz default (now() + interval '7 days');

create index if not exists idx_profiles_vercel_project_id
  on public.profiles(vercel_project_id)
  where vercel_project_id is not null;

create index if not exists idx_profiles_trial_cleanup
  on public.profiles(plan, trial_ends_at)
  where plan = 'free' and vercel_project_id is not null;

-- 2. Track individual Vercel Deployment & custom alias per app on projects
alter table public.projects
  add column if not exists vercel_deployment_id text,
  add column if not exists deploy_alias text;

create index if not exists idx_projects_vercel_deployment_id
  on public.projects(vercel_deployment_id)
  where vercel_deployment_id is not null;
