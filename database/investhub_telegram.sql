
begin;
create schema if not exists investhub_internal;
revoke all on schema investhub_internal from public, anon, authenticated;
create table public.investhub_telegram_chats (
 user_id uuid primary key references auth.users(id) on delete cascade,
 chat_id text not null unique check (chat_id ~ '^[0-9]{1,20}$'),
 linked_at timestamptz not null default now()
);
create table public.investhub_telegram_links (
 user_id uuid primary key references auth.users(id) on delete cascade,
 token_hash text not null unique check (token_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null
);
create table public.investhub_telegram_outbox (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 position_id uuid not null references public.investhub_weekly_positions(id) on delete cascade,
 kind text not null check (kind in ('BUY','SELL')),
 payload jsonb not null,
 created_at timestamptz not null default now(),
 next_attempt timestamptz not null default now(),
 attempts int not null default 0 check (attempts between 0 and 5),
 delivered_at timestamptz,
 last_error text,
 unique(position_id,kind)
);
create index investhub_telegram_outbox_owner on public.investhub_telegram_outbox(user_id,next_attempt) where delivered_at is null;
alter table public.investhub_telegram_chats enable row level security;
alter table public.investhub_telegram_links enable row level security;
alter table public.investhub_telegram_outbox enable row level security;
revoke all on public.investhub_telegram_chats,public.investhub_telegram_links,public.investhub_telegram_outbox from public, anon, authenticated;
grant select, insert, update, delete on public.investhub_telegram_chats, public.investhub_telegram_links, public.investhub_telegram_outbox to service_role;

create function public.investhub_telegram_use_link(p_hash text,p_chat text)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare owner_id uuid;
begin
 if p_chat !~ '^[0-9]{1,20}$' then return false; end if;
 delete from public.investhub_telegram_links where token_hash=p_hash and expires_at>now()
 returning user_id into owner_id;
 if owner_id is null then return false; end if;
 if exists(select 1 from public.investhub_telegram_chats where chat_id=p_chat and user_id<>owner_id) then return false; end if;
 insert into public.investhub_telegram_chats(user_id,chat_id)
 values(owner_id,p_chat) on conflict(user_id) do update set chat_id=excluded.chat_id,linked_at=now();
 return true;
exception when unique_violation then return false;
end;
$$;
revoke all on function public.investhub_telegram_use_link(text,text) from public,anon,authenticated;
grant execute on function public.investhub_telegram_use_link(text,text) to service_role;

create function public.investhub_telegram_claim(p_user uuid)
returns table(id uuid,kind text,payload jsonb,attempts integer)
language sql security invoker set search_path = ''
as $$
 with candidates as (
 select q.id from public.investhub_telegram_outbox q
 join public.investhub_telegram_chats c on c.user_id=q.user_id and q.created_at>=c.linked_at
 where q.user_id=p_user and q.delivered_at is null and q.attempts<5 and q.next_attempt<=now()
 order by q.created_at limit 5 for update of q skip locked
 )
 update public.investhub_telegram_outbox q
 set attempts=q.attempts+1,next_attempt=now()+interval '2 minutes'
 from candidates x where q.id=x.id
 returning q.id,q.kind,q.payload,q.attempts;
$$;
revoke all on function public.investhub_telegram_claim(uuid) from public,anon,authenticated;
grant execute on function public.investhub_telegram_claim(uuid) to service_role;

create function investhub_internal.queue_telegram_transaction()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare action_kind text; event_at timestamptz; strategy_name text;
begin
 if (select auth.uid()) is distinct from new.user_id then return new; end if;
 if not exists(select 1 from public.investhub_telegram_chats where user_id = new.user_id) then return new; end if;
 if old.buy_at is null and new.buy_at is not null then
   action_kind:='BUY';event_at:=new.buy_at;
 elsif old.sell_at is null and new.sell_at is not null then
   action_kind:='SELL';event_at:=new.sell_at;
 else return new; end if;
 select name into strategy_name from public.investhub_strategy_settings where user_id=new.user_id and slot=1;
 insert into public.investhub_telegram_outbox(user_id,position_id,kind,payload)
 values(new.user_id,new.id,action_kind,jsonb_build_object(
 'strategy',coalesce(strategy_name,'Chart of the Week'),'company',new.company,'symbol',new.symbol,'exchange',new.exchange,
 'qty',new.qty,'buy_price',new.buy_price,'sell_price',new.sell_price,'at',event_at,'quote_at',new.quote_at,'quote_source',new.quote_source
 )) on conflict(position_id,kind) do nothing;
 return new;
end;
$$;
revoke all on function investhub_internal.queue_telegram_transaction() from public, anon, authenticated;
create trigger investhub_telegram_transaction after update on public.investhub_weekly_positions for each row execute function investhub_internal.queue_telegram_transaction();
commit;
