-- Keep scheduling state out of the client-writable subscription tables.
create schema alert_scheduler;
revoke all on schema alert_scheduler from public, anon, authenticated;

create table alert_scheduler.cursor (
  singleton boolean primary key default true check (singleton),
  last_user uuid,
  generation bigint not null default 0
);

insert into alert_scheduler.cursor default values;

create table alert_scheduler.attempts (
  subscription_id uuid primary key references public.alert_subscriptions (id) on delete cascade,
  generation bigint not null
);

create function public.claim_alert_sweep(max_positions integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cursor_user uuid;
  claim_generation bigint;
  batch jsonb;
begin
  if max_positions is null or max_positions < 1 then
    raise exception 'max_positions must be positive';
  end if;

  -- Serialize claims and reserve the work before any adapter or push calls.
  -- A failed read (or interrupted worker) cannot pin the head of the queue.
  update alert_scheduler.cursor
  set generation = generation + 1
  returning last_user, generation into cursor_user, claim_generation;

  with subscriptions as materialized (
    select s.id, s.user_id, s.protocol, s.warn_threshold, s.critical_threshold,
      s.cooldown_seconds, s.last_band, s.last_alerted_at, w.chain, w.address, w.label,
      case when w.chain <> 'stx' then true
        else octet_length(w.address) between 26 and 41
          and w.address collate "C" ~ '^S[PT][0-9A-TV-Z]{24,39}$'
      end as address_is_valid
    from public.alert_subscriptions s
    join public.watched_wallets w on w.id = s.wallet_id and w.user_id = s.user_id
    where w.address <> ''
  ), per_user as (
    select s.*,
      row_number() over (
        partition by s.user_id order by a.generation nulls first, s.id
      ) as user_slot
    from subscriptions s
    left join alert_scheduler.attempts a on a.subscription_id = s.id
    where s.address_is_valid
  ), ranked as (
    select p.*, row_number() over (
      order by p.user_slot, p.user_id <= cursor_user, p.user_id
    ) as priority
    from per_user p
  ), distinct_positions as (
    select distinct on (protocol, chain, address) protocol, chain, address, user_id, priority
    from ranked
    order by protocol, chain, address, priority
  ), chosen as (
    select * from distinct_positions order by priority limit max_positions
  ), matched as materialized (
    -- Preserve sharing: one position read serves every subscription on it.
    select s.*
    from subscriptions s
    join chosen c using (protocol, chain, address)
    join public.alert_subscriptions live on live.id = s.id
    for key share of live
  ), marked as (
    insert into alert_scheduler.attempts (subscription_id, generation)
    select id, claim_generation from matched
    on conflict (subscription_id) do update set generation = excluded.generation
  ), advanced as (
    update alert_scheduler.cursor
    set last_user = (select user_id from chosen order by priority desc limit 1)
    where exists (select 1 from chosen)
  )
  select jsonb_build_object(
    'total', (select count(*) from subscriptions),
    'invalid_subscriptions', (select count(*) from subscriptions where not address_is_valid),
    'subscriptions', coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'user_id', user_id, 'protocol', protocol,
      'warn_threshold', warn_threshold, 'critical_threshold', critical_threshold,
      'cooldown_seconds', cooldown_seconds, 'last_band', last_band,
      'last_alerted_at', last_alerted_at,
      'watched_wallets', jsonb_build_object('chain', chain, 'address', address, 'label', label)
    )), '[]'::jsonb)
  ) into batch
  from matched;

  return batch;
end;
$$;

revoke execute on function public.claim_alert_sweep(integer) from public, anon, authenticated;
grant execute on function public.claim_alert_sweep(integer) to service_role;
