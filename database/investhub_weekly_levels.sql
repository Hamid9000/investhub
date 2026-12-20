
begin;
alter table public.investhub_weekly_positions
add column if not exists round2_alert_price numeric,
add column if not exists round2_alert_at timestamptz,
add column if not exists round2_buy_price numeric,
add column if not exists round2_buy_at timestamptz,
add column if not exists round2_qty integer,
add column if not exists round3_alert_price numeric,
add column if not exists round3_alert_at timestamptz,
add column if not exists round3_buy_price numeric,
add column if not exists round3_buy_at timestamptz,
add column if not exists round3_qty integer;
alter table public.investhub_weekly_positions add constraint investhub_round2_valid check (
 ((round2_alert_price is null and round2_alert_at is null) or (round2_alert_price is not null and round2_alert_price > 0 and round2_alert_at is not null))
 and ((round2_buy_price is null and round2_buy_at is null and round2_qty is null) or
 (round2_buy_price is not null and round2_buy_price > 0 and round2_buy_price < 10000000000 and round2_buy_at is not null and round2_qty is not null and round2_qty > 0 and round2_alert_at is not null and round2_buy_at >= round2_alert_at)));
alter table public.investhub_weekly_positions add constraint investhub_round3_valid check (
 ((round3_alert_price is null and round3_alert_at is null) or (round3_alert_price is not null and round3_alert_price > 0 and round3_alert_at is not null))
 and ((round3_buy_price is null and round3_buy_at is null and round3_qty is null) or
 (round3_buy_price is not null and round3_buy_price > 0 and round3_buy_price < 10000000000 and round3_buy_at is not null and round3_qty is not null and round3_qty > 0 and round3_alert_at is not null and round3_buy_at >= round3_alert_at)));
create or replace function investhub_internal.capture_weekly_levels()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if TG_OP='INSERT' then
 new.round2_alert_price:=null;new.round2_alert_at:=null;new.round2_buy_price:=null;new.round2_buy_at:=null;new.round2_qty:=null;
new.round3_alert_price:=null;new.round3_alert_at:=null;new.round3_buy_price:=null;new.round3_buy_at:=null;new.round3_qty:=null;
 return new;
 end if;
 new.round2_alert_price:=old.round2_alert_price;new.round2_alert_at:=old.round2_alert_at;
new.round3_alert_price:=old.round3_alert_price;new.round3_alert_at:=old.round3_alert_at;
 if old.buy_at is not null and old.sell_at is null and new.sell_at is null and new.current_price is not null
 and new.quote_at>=old.buy_at and new.quote_at<=now()+interval '1 minute'
 and (old.quote_at is null or new.quote_at>=old.quote_at)
 and (new.current_price is distinct from old.current_price or new.quote_at is distinct from old.quote_at)
 and new.quote_source in ('manual','market') then
 if old.round2_alert_at is null and new.current_price >= old.buy_price * 1.25 then
   new.round2_alert_price:=new.current_price;new.round2_alert_at:=new.quote_at;
 end if;
if old.round3_alert_at is null and new.current_price >= old.buy_price * 1.50 then
   new.round3_alert_price:=new.current_price;new.round3_alert_at:=new.quote_at;
 end if;
 end if;
 if row(new.round2_buy_at,new.round2_buy_price,new.round2_qty) is distinct from row(old.round2_buy_at,old.round2_buy_price,old.round2_qty) then
 if (select auth.uid()) is distinct from new.user_id or old.round2_buy_at is not null or old.round2_alert_at is null or old.sell_at is not null or new.sell_at is not null or new.round2_buy_at is null or new.round2_buy_at>now()+interval '1 minute' or new.round2_buy_at<old.round2_alert_at or new.round2_buy_price is null or new.round2_qty is null then
 raise exception 'Round 2 purchase requires an existing alert and a valid date; recorded purchases cannot be overwritten.';
 end if;
 end if;
if row(new.round3_buy_at,new.round3_buy_price,new.round3_qty) is distinct from row(old.round3_buy_at,old.round3_buy_price,old.round3_qty) then
 if (select auth.uid()) is distinct from new.user_id or old.round3_buy_at is not null or old.round3_alert_at is null or old.sell_at is not null or new.sell_at is not null or new.round3_buy_at is null or new.round3_buy_at>now()+interval '1 minute' or new.round3_buy_at<old.round3_alert_at or new.round3_buy_price is null or new.round3_qty is null then
 raise exception 'Round 3 purchase requires an existing alert and a valid date; recorded purchases cannot be overwritten.';
 end if;
 end if;
 return new;
end; $$;
revoke all on function investhub_internal.capture_weekly_levels() from public,anon,authenticated;
create trigger investhub_capture_weekly_levels before insert or update on public.investhub_weekly_positions
for each row execute function investhub_internal.capture_weekly_levels();
alter table public.investhub_telegram_outbox drop constraint investhub_telegram_outbox_kind_check;
alter table public.investhub_telegram_outbox add constraint investhub_telegram_outbox_kind_check check(kind in ('BUY','SELL','ALERT25','ALERT50','BUY25','BUY50'));
create or replace function investhub_internal.queue_telegram_transaction()
returns trigger language plpgsql security definer set search_path='' as $$
declare strategy_name text; common jsonb; total_qty bigint; avg_price numeric;
begin
 if (select auth.uid()) is distinct from new.user_id then return new; end if;
 if not exists(select 1 from public.investhub_telegram_chats where user_id=new.user_id) then return new; end if;
 select name into strategy_name from public.investhub_strategy_settings where user_id=new.user_id and slot=1;
 common:=jsonb_build_object('strategy',coalesce(strategy_name,'Chart of the Week'),'company',new.company,'symbol',new.symbol,'exchange',new.exchange,'quote_at',new.quote_at,'quote_source',new.quote_source);
 if old.buy_at is null and new.buy_at is not null then
 insert into public.investhub_telegram_outbox(user_id,position_id,kind,payload)
 values(new.user_id,new.id,'BUY',common||jsonb_build_object('qty',new.qty,'buy_price',new.buy_price,'at',new.buy_at)) on conflict(position_id,kind) do nothing;
 elsif old.sell_at is null and new.sell_at is not null then
 total_qty:=new.qty::bigint+coalesce(new.round2_qty,0)+coalesce(new.round3_qty,0);
 avg_price:=(new.qty*new.buy_price+coalesce(new.round2_qty*new.round2_buy_price,0)+coalesce(new.round3_qty*new.round3_buy_price,0))/total_qty;
 insert into public.investhub_telegram_outbox(user_id,position_id,kind,payload)
 values(new.user_id,new.id,'SELL',common||jsonb_build_object('qty',total_qty,'buy_price',avg_price,'sell_price',new.sell_price,'at',new.sell_at)) on conflict(position_id,kind) do nothing;
 end if;
 if old.round2_alert_at is null and new.round2_alert_at is not null then
 insert into public.investhub_telegram_outbox(user_id,position_id,kind,payload)
 values(new.user_id,new.id,'ALERT25',common||jsonb_build_object('base_price',new.buy_price,'target_price',new.buy_price*1.25,'alert_price',new.round2_alert_price,'at',new.round2_alert_at,'level',25,'round',2)) on conflict(position_id,kind) do nothing;
 end if;
 if old.round2_buy_at is null and new.round2_buy_at is not null then
 insert into public.investhub_telegram_outbox(user_id,position_id,kind,payload)
 values(new.user_id,new.id,'BUY25',common||jsonb_build_object('qty',new.round2_qty,'buy_price',new.round2_buy_price,'at',new.round2_buy_at,'round',2,'level',25,'quote_source','user-confirmed purchase')) on conflict(position_id,kind) do nothing;
 end if;
if old.round3_alert_at is null and new.round3_alert_at is not null then
 insert into public.investhub_telegram_outbox(user_id,position_id,kind,payload)
 values(new.user_id,new.id,'ALERT50',common||jsonb_build_object('base_price',new.buy_price,'target_price',new.buy_price*1.50,'alert_price',new.round3_alert_price,'at',new.round3_alert_at,'level',50,'round',3)) on conflict(position_id,kind) do nothing;
 end if;
 if old.round3_buy_at is null and new.round3_buy_at is not null then
 insert into public.investhub_telegram_outbox(user_id,position_id,kind,payload)
 values(new.user_id,new.id,'BUY50',common||jsonb_build_object('qty',new.round3_qty,'buy_price',new.round3_buy_price,'at',new.round3_buy_at,'round',3,'level',50,'quote_source','user-confirmed purchase')) on conflict(position_id,kind) do nothing;
 end if;
 return new;
end; $$;
revoke all on function investhub_internal.queue_telegram_transaction() from public,anon,authenticated;
commit;