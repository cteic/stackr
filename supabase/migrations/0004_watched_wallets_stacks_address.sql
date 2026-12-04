-- Match the app's SP/ST wallet format, including the c32 aliases I, L and O.
-- Existing rows remain in place; the Worker rejects invalid addresses when
-- reading positions. PostgreSQL enforces this check on new writes.
alter table public.watched_wallets
  add constraint watched_wallets_stacks_address_format
  check (
    chain <> 'stx'
    or (octet_length(address) between 26 and 41 and address collate "C" ~ '^S[PT][0-9A-TV-Z]{24,39}$')
  ) not valid;
