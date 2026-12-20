-- The alerts page subscribes a wallet to every protocol with a health adapter,
-- in one upsert. A protocol missing here rejects the whole upsert, so this list
-- must cover every value of `ProtocolSchema` in @stackr/models.
alter table public.alert_subscriptions
  drop constraint if exists alert_subscriptions_protocol_check;

alter table public.alert_subscriptions
  add constraint alert_subscriptions_protocol_check
  check (protocol in ('aave-v3', 'kamino', 'zest', 'granite', 'arkadiko', 'hyperliquid'));
