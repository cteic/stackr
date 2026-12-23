-- Two limits on what a signed-in user can store for the alerts Worker.
--
-- 1. push_subscriptions.endpoint must be an https URL on a browser vendor's
--    push service. The Worker POSTs to this URL when an alert fires, so any
--    other value would make it a relay to a host the user chose. The Worker
--    holds the same list (apps/alerts/src/webpush/endpoint.ts) and checks it
--    again before every delivery. Change both together.
--
--    The host is matched as lowercase labels ending in a known suffix, then a
--    slash: no credentials, no port, no other host with the suffix inside it.
--    Existing rows remain in place, as in 0004. PostgreSQL enforces the check
--    on new writes, and the Worker never delivers to a row that fails it.
alter table public.push_subscriptions
  add constraint push_subscriptions_endpoint_push_service
  check (
    octet_length(endpoint) <= 2048
    and endpoint collate "C" ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)/[^[:space:]]*$'
  ) not valid;

-- 2. Row caps per user. RLS lets a user write any number of their own rows,
--    and each one costs the sweep a read or a delivery. The caps sit well
--    above what the app writes: one row per watched wallet, one subscription
--    per wallet and protocol, one push row per browser.
--
--    The trigger runs after the insert, so an upsert that only updates an
--    existing row never fires it and a user at the cap can still save a row
--    they already have. The advisory lock makes inserts for one user and one
--    table take turns, so two cannot both pass at one below the cap.
create function public.enforce_user_row_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap integer := tg_argv[0]::integer;
  held integer;
begin
  perform pg_advisory_xact_lock(
    hashtextextended(tg_table_name || ':' || new.user_id::text, 0)
  );
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name)
    into held
    using new.user_id;
  if held > cap then
    raise exception '% is limited to % rows per user', tg_table_name, cap
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

revoke all on function public.enforce_user_row_cap() from public, anon, authenticated;

create trigger watched_wallets_row_cap
  after insert on public.watched_wallets
  for each row execute function public.enforce_user_row_cap('100');

create trigger alert_subscriptions_row_cap
  after insert on public.alert_subscriptions
  for each row execute function public.enforce_user_row_cap('600');

create trigger push_subscriptions_row_cap
  after insert on public.push_subscriptions
  for each row execute function public.enforce_user_row_cap('10');
