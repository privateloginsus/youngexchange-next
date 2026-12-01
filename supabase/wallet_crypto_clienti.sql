-- ============================================================================
-- Wallet crypto assegnati dall'amministratore ai clienti — schema sicuro (RLS)
-- Eseguire UNA VOLTA nel Supabase SQL Editor.
--
-- Crea public.client_crypto_wallets con le colonne:
--   id, client_id, asset (BTC|ETH|USDT), network (BTC|ETH|ERC20|TRC20|BEP20),
--   address, memo, note, active, created_at, updated_at
--
-- Decisioni (stesse convenzioni di client_ibans_secure.sql):
--   * Il ruolo admin è riconosciuto dalla funzione esistente
--     public.is_youngexchange_admin() (usata da app.js via RPC).
--   * client_id è l'UUID di Supabase Auth (auth.users.id), lo stesso che
--     app.js usa come session.user.id.
--   * Il cliente legge SOLO le proprie righe attive (RLS su auth.uid());
--     nessun ID viene mai passato dal browser.
--   * Nessuna cancellazione fisica: i wallet sostituiti restano come storico
--     (active = false). Nessuna policy di DELETE.
--   * Un nuovo indirizzo per la stessa (cliente, valuta, rete) disattiva
--     automaticamente il precedente (trigger).
-- ============================================================================

begin;

-- 0) Prerequisito: deve esistere il meccanismo admin già usato dal sito.
do $$
begin
  if to_regprocedure('public.is_youngexchange_admin()') is null then
    raise exception using message =
      'Funzione public.is_youngexchange_admin() non trovata: adattare questo script al meccanismo admin esistente prima di eseguirlo.';
  end if;
end $$;

-- 1) Tabella principale.
--    I formati degli indirizzi sono replicati identici nell'interfaccia:
--      BTC                : bc1... (bech32) oppure 1... / 3... (base58, 25-34 car.)
--      ETH, ERC20, BEP20  : 0x + 40 caratteri esadecimali
--      TRC20              : T + 33 caratteri base58
create table if not exists public.client_crypto_wallets (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users(id) on delete cascade,
  asset text not null check (asset in ('BTC','ETH','USDT')),
  network text not null check (network in ('BTC','ETH','ERC20','TRC20','BEP20')),
  address text not null,
  memo text,
  note text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Coerenza valuta/rete: BTC→BTC, ETH→ETH, USDT→ERC20|TRC20|BEP20.
  constraint client_crypto_wallets_asset_network check (
    (asset = 'BTC'  and network = 'BTC') or
    (asset = 'ETH'  and network = 'ETH') or
    (asset = 'USDT' and network in ('ERC20','TRC20','BEP20'))
  ),
  -- Formato dell'indirizzo in base alla rete (niente spazi: l'interfaccia li rimuove).
  constraint client_crypto_wallets_address_format check (
    (network = 'BTC'
       and address ~ '^(bc1[a-z0-9]{20,74}|[13][a-km-zA-HJ-NP-Z1-9]{24,33})$') or
    (network in ('ETH','ERC20','BEP20')
       and address ~ '^0x[0-9a-fA-F]{40}$') or
    (network = 'TRC20'
       and address ~ '^T[1-9A-HJ-NP-Za-km-z]{33}$')
  )
);

-- Un solo wallet attivo per (cliente, valuta, rete).
create unique index if not exists client_crypto_wallets_one_active
  on public.client_crypto_wallets(client_id, asset, network) where active;

create index if not exists client_crypto_wallets_client_id_idx
  on public.client_crypto_wallets(client_id);

-- 2) Trigger di inserimento:
--    * rifiuta un indirizzo già assegnato a un ALTRO cliente (messaggio chiaro);
--    * disattiva il wallet attivo precedente della stessa (cliente, valuta, rete).
--    Security definer: la disattivazione avviene come owner, ma solo gli admin
--    possono arrivare qui (policy di insert sotto).
create or replace function public.client_crypto_wallets_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.address := trim(new.address);
  if exists (
    select 1 from public.client_crypto_wallets w
    where w.address = new.address and w.client_id <> new.client_id
  ) then
    raise exception using message = 'Questo indirizzo è già assegnato a un altro cliente.';
  end if;
  update public.client_crypto_wallets
     set active = false, updated_at = now()
   where client_id = new.client_id and asset = new.asset
     and network = new.network and active;
  return new;
end $$;

drop trigger if exists client_crypto_wallets_insert on public.client_crypto_wallets;
create trigger client_crypto_wallets_insert
  before insert on public.client_crypto_wallets
  for each row execute function public.client_crypto_wallets_before_insert();

-- Aggiorna updated_at a ogni modifica.
create or replace function public.client_crypto_wallets_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists client_crypto_wallets_update on public.client_crypto_wallets;
create trigger client_crypto_wallets_update
  before update on public.client_crypto_wallets
  for each row execute function public.client_crypto_wallets_touch();

-- 3) Row Level Security: il controllo vero sta qui, non nell'interfaccia.
alter table public.client_crypto_wallets enable row level security;

drop policy if exists "cliente legge i propri wallet" on public.client_crypto_wallets;
create policy "cliente legge i propri wallet" on public.client_crypto_wallets
  for select using (client_id = auth.uid() and active);

drop policy if exists "admin legge tutto" on public.client_crypto_wallets;
create policy "admin legge tutto" on public.client_crypto_wallets
  for select using (public.is_youngexchange_admin());

drop policy if exists "admin inserisce" on public.client_crypto_wallets;
create policy "admin inserisce" on public.client_crypto_wallets
  for insert with check (public.is_youngexchange_admin());

drop policy if exists "admin modifica" on public.client_crypto_wallets;
create policy "admin modifica" on public.client_crypto_wallets
  for update using (public.is_youngexchange_admin())
  with check (public.is_youngexchange_admin());

-- Nessuna policy di DELETE: nessuna cancellazione fisica, nemmeno dall'admin.

revoke all on public.client_crypto_wallets from anon;
grant select, insert, update on public.client_crypto_wallets to authenticated;

commit;
