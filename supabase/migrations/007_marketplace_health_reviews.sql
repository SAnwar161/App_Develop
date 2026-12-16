-- ============================================================
-- AppForge Studio — Migration 007: Marketplace Health, Views,
-- Star Ratings, Reviews & Comments
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

-- 1. Add Health Check & View Counter columns to marketplace_listings
alter table public.marketplace_listings
  add column if not exists views_count integer not null default 0,
  add column if not exists health_status text not null default 'unknown'
    check (health_status in ('healthy', 'degraded', 'unhealthy', 'unknown')),
  add column if not exists health_score integer not null default 0
    check (health_score >= 0 and health_score <= 100),
  add column if not exists health_report_json jsonb,
  add column if not exists last_health_check_at timestamptz;

-- 2. Reviews & Comments Table
-- rating 1..5 = Star Review (1 per user per listing, editable)
-- rating NULL = General Comment / Question (multiple allowed per user)
create table if not exists public.marketplace_reviews (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint check (rating is null or (rating >= 1 and rating <= 5)),
  title text not null default '',
  body text not null check (char_length(trim(body)) >= 2 and char_length(body) <= 2000),
  is_verified_buyer boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_marketplace_reviews_listing_created
  on public.marketplace_reviews (listing_id, created_at desc);

create unique index if not exists idx_marketplace_one_star_review_per_user
  on public.marketplace_reviews (listing_id, user_id)
  where rating is not null;

-- 3. Row-Level Security
alter table public.marketplace_reviews enable row level security;

drop policy if exists "Anyone can view reviews on published listings"
  on public.marketplace_reviews;
create policy "Anyone can view reviews on published listings"
  on public.marketplace_reviews
  for select
  using (
    exists (
      select 1 from public.marketplace_listings ml
      where ml.id = listing_id and (ml.status = 'published' or ml.seller_id = auth.uid())
    )
  );

drop policy if exists "Authenticated users can create own reviews"
  on public.marketplace_reviews;
create policy "Authenticated users can create own reviews"
  on public.marketplace_reviews
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own reviews"
  on public.marketplace_reviews;
create policy "Users can update own reviews"
  on public.marketplace_reviews
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own reviews"
  on public.marketplace_reviews;
create policy "Users can delete own reviews"
  on public.marketplace_reviews
  for delete
  using (auth.uid() = user_id);

-- 4. Atomic view counter RPC (safe for concurrent visitors)
create or replace function public.increment_listing_views(p_listing_id uuid)
returns integer
language plpgsql
security definer set search_path = public
as $$
declare
  next_views integer;
begin
  update public.marketplace_listings
  set views_count = coalesce(views_count, 0) + 1
  where id = p_listing_id and status = 'published'
  returning views_count into next_views;
  return coalesce(next_views, 0);
end;
$$;
