-- ============================================================
-- Prompt-to-App Studio — Supabase Initial Schema (Phase 1)
-- Run this in Supabase Dashboard -> SQL Editor
-- ============================================================

create extension if not exists "pgcrypto";

-- 1. User Profiles & Credit Balance
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  plan text not null default 'free' check (plan in ('free', 'pro')),
  credit_balance integer not null default 5000,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Projects
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  initial_prompt text not null,
  spec_json jsonb,
  sandbox_id text,
  preview_url text,
  snapshot_key text,
  deploy_url text,
  status text not null default 'draft' check (status in ('draft', 'interviewing', 'building', 'ready', 'deployed', 'error')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_projects_user_id on public.projects(user_id);

-- 3. Chat Messages & Tool Trace
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'system')),
  content text not null,
  provider_used text,
  model_used text,
  tool_calls_json jsonb,
  git_commit text,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_project_id on public.messages(project_id, created_at);

-- 4. Credit Ledger (for Phase 4 Billing & Metering)
create table if not exists public.credit_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  provider text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  credits_delta integer not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_credit_ledger_user_id on public.credit_ledger(user_id, created_at desc);

-- ============================================================
-- Auto-create Profile on Signup
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, plan, credit_balance)
  values (new.id, coalesce(new.email, ''), 'free', 5000)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ============================================================
-- Row Level Security (RLS)
-- ============================================================
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.messages enable row level security;
alter table public.credit_ledger enable row level security;

create policy "Users can view own profile"
  on public.profiles for select
  using (auth.uid() = id);

create policy "Users can update own profile"
  on public.profiles for update
  using (auth.uid() = id);

create policy "Users can CRUD own projects"
  on public.projects for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can CRUD own messages"
  on public.messages for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can view own credit ledger"
  on public.credit_ledger for select
  using (auth.uid() = user_id);

-- ============================================================
-- Storage Bucket for Phase 3 Sandbox Snapshots
-- ============================================================
insert into storage.buckets (id, name, public)
values ('project-snapshots', 'project-snapshots', false)
on conflict (id) do nothing;
