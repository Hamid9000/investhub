
begin;
create table public.investhub_strategy_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot smallint not null check (slot between 1 and 10),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  total_capital numeric(16,2) not null default 1000000 check (total_capital >= 0),
  lot_size numeric(16,2) not null default 5000 check (lot_size > 0),
  alert_percent numeric(7,2) not null default 25 check (alert_percent > 0 and alert_percent <= 10000),
  primary key(user_id, slot)
);
create table public.investhub_weekly_positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  exchange text not null default 'NSE' check (exchange in ('NSE','BSE')),
  symbol text not null check (symbol ~ '^[A-Z0-9][A-Z0-9&._-]{0,24}$'),
  company text not null default '' check (char_length(company) <= 200),
  buy_at timestamptz,
  buy_price numeric(14,4) check (buy_price > 0),
  qty integer check (qty > 0),
  current_price numeric(14,4) check (current_price > 0),
  quote_at timestamptz,
  quote_source text check (quote_source in ('manual','import','market')),
  sell_at timestamptz,
  sell_price numeric(14,4) check (sell_price > 0),
  created_at timestamptz not null default now(),
  check ((buy_at is null and buy_price is null and qty is null) or
         (buy_at is not null and buy_price is not null and qty is not null)),
  check ((current_price is null and quote_at is null and quote_source is null) or
         (current_price is not null and quote_at is not null and quote_source is not null)),
  check ((sell_at is null and sell_price is null) or
         (sell_at is not null and sell_price is not null and buy_at is not null and sell_at >= buy_at))
);
create index investhub_weekly_owner_date on public.investhub_weekly_positions(user_id, buy_at);
create unique index investhub_weekly_one_pending_symbol on public.investhub_weekly_positions(user_id,exchange,symbol) where buy_at is null;
alter table public.investhub_strategy_settings enable row level security;
alter table public.investhub_weekly_positions enable row level security;
revoke all on table public.investhub_strategy_settings, public.investhub_weekly_positions from anon, public;
grant select,insert,update on table public.investhub_strategy_settings, public.investhub_weekly_positions to authenticated;
create policy settings_read on public.investhub_strategy_settings for select to authenticated using ((select auth.uid()) = user_id);
create policy settings_create on public.investhub_strategy_settings for insert to authenticated with check ((select auth.uid()) = user_id);
create policy settings_update on public.investhub_strategy_settings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy positions_read on public.investhub_weekly_positions for select to authenticated using ((select auth.uid()) = user_id);
create policy positions_create on public.investhub_weekly_positions for insert to authenticated with check ((select auth.uid()) = user_id);
create policy positions_update on public.investhub_weekly_positions for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
commit;