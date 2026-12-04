-- Run on a clean local database after applying the migrations.
begin;

insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002');

insert into public.watched_wallets (id, user_id, chain, address) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', 'stx', 'SP000000000000000000002Q6VF78'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'stx', 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7'),
  ('20000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000001', 'stx', 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG'),
  ('20000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002', 'stx', 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG');

insert into public.alert_subscriptions (id, user_id, wallet_id, protocol)
select replace(id::text, '20000000-', '30000000-')::uuid, user_id, id, 'zest'
from public.watched_wallets where address in ('SP000000000000000000002Q6VF78', 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7', 'ST2CY5V39NHDPWSXMW9QDT3HC3GD6Q6XX4CFRK9AG');

do $$
begin
  if has_function_privilege('anon', 'public.claim_alert_sweep(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.claim_alert_sweep(integer)', 'execute')
     or has_schema_privilege('authenticated', 'alert_scheduler', 'usage') then
    raise exception 'scheduler must be inaccessible to clients';
  end if;
end;
$$;

do $$
begin
  begin
    insert into public.watched_wallets (user_id, chain, address)
    values ('10000000-0000-4000-8000-000000000001', 'stx', 'malformed-test-address');
    raise exception 'expected new invalid Stacks address to be rejected';
  exception when check_violation then
    null;
  end;
end;
$$;

set local role service_role;
do $$
declare
  batch jsonb;
begin
  batch := public.claim_alert_sweep(1);
  if batch->>'total' <> '4' or batch->>'invalid_subscriptions' <> '0'
     or jsonb_array_length(batch->'subscriptions') <> 1
     or batch#>>'{subscriptions,0,watched_wallets,address}' <> 'SP000000000000000000002Q6VF78' then
    raise exception 'expected one position in the first claim: %', batch;
  end if;

  -- No notification state was written (as with a safe, missing or failed read).
  batch := public.claim_alert_sweep(1);
  if jsonb_array_length(batch->'subscriptions') <> 2
     or not (batch->'subscriptions' @> '[{"id":"30000000-0000-4000-8000-000000000004"}]'
         and batch->'subscriptions' @> '[{"id":"30000000-0000-4000-8000-000000000003"}]') then
    raise exception 'expected the second user and all subscriptions on the shared position: %', batch;
  end if;

  batch := public.claim_alert_sweep(1);
  if jsonb_array_length(batch->'subscriptions') <> 1
     or batch#>>'{subscriptions,0,watched_wallets,address}' <> 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7' then
    raise exception 'expected to resume the first user at the next unchecked position: %', batch;
  end if;
end;
$$;
reset role;

do $$
begin
  if exists (select from public.alert_subscriptions where last_band <> 'ok' or last_alerted_at is not null) then
    raise exception 'claims must not change notification state';
  end if;
end;
$$;

rollback;
