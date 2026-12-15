-- ============================================================
-- AppForge Studio — Migration 005: Phase 1 Marketplace
-- Supports Free & One-Time Paid App Listings, Stripe Connect Express
-- seller payouts (15% platform commission), and Buyer Purchases.
-- Run this in Supabase Dashboard -> SQL Editor.
-- ============================================================

-- 1. Seller payout onboarding columns on public.profiles
alter table public.profiles
  add column if not exists stripe_connect_account_id text,
  add column if not exists stripe_connect_onboarded boolean not null default false;

-- 2. Marketplace Listings (1 listing per project)
create table if not exists public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  tagline text not null default '',
  description text not null default '',
  app_type text not null default 'web-app',
  listing_type text not null default 'one_time'
    check (listing_type in ('free', 'one_time')),
  price_cents integer not null default 0
    check (price_cents >= 0 and price_cents <= 99900),
  preview_url text,
  support_email text,
  tags text[] not null default '{}',
  sales_count integer not null default 0,
  status text not null default 'published'
    check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_marketplace_listings_status_updated
  on public.marketplace_listings (status, updated_at desc);

create index if not exists idx_marketplace_listings_seller
  on public.marketplace_listings (seller_id, updated_at desc);

-- 3. Marketplace Purchases (Buyer Library + Payout Audit)
create table if not exists public.marketplace_purchases (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  buyer_id uuid not null references public.profiles(id) on delete cascade,
  seller_id uuid not null references public.profiles(id) on delete cascade,
  amount_cents integer not null check (amount_cents >= 0),
  platform_fee_cents integer not null default 0 check (platform_fee_cents >= 0),
  seller_payout_cents integer not null default 0 check (seller_payout_cents >= 0),
  stripe_checkout_session_id text unique,
  cloned_project_id uuid references public.projects(id) on delete set null,
  status text not null default 'paid'
    check (status in ('pending', 'paid', 'refunded')),
  created_at timestamptz not null default now(),
  unique (listing_id, buyer_id)
);

create index if not exists idx_marketplace_purchases_buyer
  on public.marketplace_purchases (buyer_id, created_at desc);

create index if not exists idx_marketplace_purchases_seller
  on public.marketplace_purchases (seller_id, created_at desc);

-- 4. Row-Level Security
alter table public.marketplace_listings enable row level security;
alter table public.marketplace_purchases enable row level security;

drop policy if exists "Anyone can view published marketplace listings"
  on public.marketplace_listings;
create policy "Anyone can view published marketplace listings"
  on public.marketplace_listings
  for select
  using (status = 'published' or auth.uid() = seller_id);

drop policy if exists "Sellers can manage own marketplace listings"
  on public.marketplace_listings;
create policy "Sellers can manage own marketplace listings"
  on public.marketplace_listings
  for all
  using (auth.uid() = seller_id)
  with check (auth.uid() = seller_id);

drop policy if exists "Buyers and sellers can view their purchases"
  on public.marketplace_purchases;
create policy "Buyers and sellers can view their purchases"
  on public.marketplace_purchases
  for select
  using (auth.uid() = buyer_id or auth.uid() = seller_id);
