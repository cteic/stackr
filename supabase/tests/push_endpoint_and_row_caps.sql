-- Run on a clean local database after applying the migrations.
begin;

insert into auth.users (id) values
  ('10000000-0000-4000-8000-000000000001'),
  ('10000000-0000-4000-8000-000000000002');

-- Endpoints on a browser push service are accepted.
insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth_key) values
  ('10000000-0000-4000-8000-000000000001', 'web', 'https://fcm.googleapis.com/fcm/send/abc:def', 'k', 'a'),
  ('10000000-0000-4000-8000-000000000001', 'web', 'https://updates.push.services.mozilla.com/wpush/v2/gAAAA', 'k', 'a'),
  ('10000000-0000-4000-8000-000000000001', 'web', 'https://wns2-db5p.notify.windows.com/w/?token=abc', 'k', 'a'),
  ('10000000-0000-4000-8000-000000000001', 'web', 'https://web.push.apple.com/QGuQyavXutnMH', 'k', 'a');

-- Any other endpoint is refused.
do $$
declare
  bad text;
begin
  foreach bad in array array[
    'http://fcm.googleapis.com/fcm/send/abc',
    'https://push.example.net/send/abc',
    'https://169.254.169.254/latest/meta-data',
    'https://fcm.googleapis.com.evil.example/fcm/send/abc',
    'https://evilfcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com@evil.example/send',
    'https://user:pass@fcm.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc',
    'https://FCM.googleapis.com/fcm/send/abc',
    'https://fcm.googleapis.com',
    E'https://fcm.googleapis.com/fcm/send/abc\nhttps://evil.example/',
    'https://fcm.googleapis.com/' || repeat('a', 2048)
  ] loop
    begin
      insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth_key)
      values ('10000000-0000-4000-8000-000000000001', 'web', bad, 'k', 'a');
      raise exception 'expected endpoint to be refused: %', bad;
    exception when check_violation then
      null;
    end;
  end loop;
end;
$$;

-- push_subscriptions: ten rows per user, counted per user.
insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth_key)
select '10000000-0000-4000-8000-000000000001', 'web',
       'https://fcm.googleapis.com/fcm/send/fill-' || n, 'k', 'a'
from generate_series(1, 6) as n;

do $$
begin
  if (select count(*) from public.push_subscriptions
      where user_id = '10000000-0000-4000-8000-000000000001') <> 10 then
    raise exception 'expected ten push rows at the cap';
  end if;

  begin
    insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth_key)
    values ('10000000-0000-4000-8000-000000000001', 'web',
            'https://fcm.googleapis.com/fcm/send/one-too-many', 'k', 'a');
    raise exception 'expected the eleventh push row to be refused';
  exception when check_violation then
    null;
  end;

  -- At the cap, saving a row the user already has still works.
  insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth_key)
  values ('10000000-0000-4000-8000-000000000001', 'web',
          'https://fcm.googleapis.com/fcm/send/fill-1', 'k2', 'a2')
  on conflict (user_id, endpoint) do update set p256dh = excluded.p256dh;
  if (select p256dh from public.push_subscriptions
      where endpoint = 'https://fcm.googleapis.com/fcm/send/fill-1') <> 'k2' then
    raise exception 'expected the upsert at the cap to update the row';
  end if;

  -- Another user is not affected by the first user being at the cap.
  insert into public.push_subscriptions (user_id, platform, endpoint, p256dh, auth_key)
  values ('10000000-0000-4000-8000-000000000002', 'web',
          'https://fcm.googleapis.com/fcm/send/other-user', 'k', 'a');
end;
$$;

-- watched_wallets: one hundred rows per user.
insert into public.watched_wallets (user_id, chain, address)
select '10000000-0000-4000-8000-000000000001', 'eth', '0x' || lpad(to_hex(n), 40, '0')
from generate_series(1, 100) as n;

do $$
begin
  begin
    insert into public.watched_wallets (user_id, chain, address)
    values ('10000000-0000-4000-8000-000000000001', 'eth', '0x' || repeat('f', 40));
    raise exception 'expected wallet 101 to be refused';
  exception when check_violation then
    null;
  end;

  -- One statement cannot carry a user past the cap either.
  begin
    insert into public.watched_wallets (user_id, chain, address)
    select '10000000-0000-4000-8000-000000000002', 'eth', '0x' || lpad(to_hex(n), 40, 'a')
    from generate_series(1, 101) as n;
    raise exception 'expected a 101-row insert to be refused';
  exception when check_violation then
    null;
  end;
  if exists (select from public.watched_wallets
             where user_id = '10000000-0000-4000-8000-000000000002') then
    raise exception 'a refused insert must leave no rows behind';
  end if;

  insert into public.watched_wallets (user_id, chain, address, label)
  values ('10000000-0000-4000-8000-000000000001', 'eth', '0x' || lpad(to_hex(1), 40, '0'), 'renamed')
  on conflict (user_id, chain, address) do update set label = excluded.label;
end;
$$;

-- alert_subscriptions: six hundred rows per user (100 wallets x 6 protocols).
insert into public.alert_subscriptions (user_id, wallet_id, protocol)
select w.user_id, w.id, p.protocol
from public.watched_wallets w
cross join (values ('aave-v3'), ('kamino'), ('zest'), ('granite'), ('arkadiko'), ('hyperliquid')) as p(protocol)
where w.user_id = '10000000-0000-4000-8000-000000000001';

do $$
begin
  if (select count(*) from public.alert_subscriptions
      where user_id = '10000000-0000-4000-8000-000000000001') <> 600 then
    raise exception 'expected six hundred subscriptions at the cap';
  end if;
end;
$$;

-- Clients cannot call the cap function directly.
do $$
begin
  if has_function_privilege('anon', 'public.enforce_user_row_cap()', 'execute')
     or has_function_privilege('authenticated', 'public.enforce_user_row_cap()', 'execute') then
    raise exception 'the row cap function must not be callable by clients';
  end if;
end;
$$;

rollback;
