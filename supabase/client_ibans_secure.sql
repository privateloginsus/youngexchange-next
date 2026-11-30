-- ============================================================================
-- IBAN assegnato dall'amministratore al cliente — schema sicuro (RLS)
-- Eseguire UNA VOLTA nel Supabase SQL Editor.
--
-- Sostituisce e rimuove i vecchi esperimenti insicuri:
--   * public.client_iban_open  (tabella senza RLS, leggibile/scrivibile da tutti)
--   * public.client_iban_data  (tabella senza RLS)
--   * la vecchia public.client_ibans con colonna user_id
--   * la policy aperta "Allow IBAN insert" su public.operation_requests
--
-- Decisioni di adattamento (verificate nel codice del sito):
--   * Il ruolo admin è riconosciuto dalla funzione esistente
--     public.is_youngexchange_admin() (usata da app.js via RPC).
--   * L'"ID cliente" del sito è l'UUID di Supabase Auth (auth.users.id):
--     è ciò che app.js usa come session.user.id e ciò che l'amministrazione
--     mostra come "ID Utente". La colonna si chiama client_id.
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

-- 1) Se esiste la vecchia client_ibans (schema con user_id), la rinominiamo
--    per poterne migrare i dati nella nuova tabella.
do $$
begin
  if to_regclass('public.client_ibans') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'client_ibans'
         and column_name = 'user_id'
     ) then
    alter table public.client_ibans rename to client_ibans_legacy;
  end if;
end $$;

-- 2) Tabella principale.
create table if not exists public.client_ibans (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users(id) on delete cascade,
  iban text not null check (iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
  intestatario text not null,
  banca text,
  causale text,
  active boolean not null default true,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Un solo IBAN attivo per cliente.
create unique index if not exists client_ibans_one_active
  on public.client_ibans(client_id) where active;

create index if not exists client_ibans_client_id_idx
  on public.client_ibans(client_id);

-- 3) Row Level Security: il controllo vero sta qui, non nell'interfaccia.
alter table public.client_ibans enable row level security;

drop policy if exists "cliente legge il proprio iban" on public.client_ibans;
create policy "cliente legge il proprio iban" on public.client_ibans
  for select using (client_id = auth.uid() and active);

drop policy if exists "admin legge tutto" on public.client_ibans;
create policy "admin legge tutto" on public.client_ibans
  for select using (public.is_youngexchange_admin());

drop policy if exists "admin inserisce" on public.client_ibans;
create policy "admin inserisce" on public.client_ibans
  for insert with check (public.is_youngexchange_admin());

drop policy if exists "admin modifica" on public.client_ibans;
create policy "admin modifica" on public.client_ibans
  for update using (public.is_youngexchange_admin())
  with check (public.is_youngexchange_admin());

drop policy if exists "admin elimina" on public.client_ibans;
create policy "admin elimina" on public.client_ibans
  for delete using (public.is_youngexchange_admin());

revoke all on public.client_ibans from anon;
grant select, insert, update, delete on public.client_ibans to authenticated;

-- 4) Registro modifiche (chi, quando, valore precedente).
create table if not exists public.client_iban_log (
  id bigint generated always as identity primary key,
  client_id uuid,
  azione text,
  iban_prima text,
  iban_dopo text,
  eseguito_da uuid default auth.uid(),
  eseguito_il timestamptz default now()
);

alter table public.client_iban_log enable row level security;

drop policy if exists "admin legge log" on public.client_iban_log;
create policy "admin legge log" on public.client_iban_log
  for select using (public.is_youngexchange_admin());

revoke all on public.client_iban_log from anon;
grant select on public.client_iban_log to authenticated;

-- Il trigger scrive nel log come owner (security definer): nessun insert
-- diretto è concesso ai client.
create or replace function public.log_client_iban() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.client_iban_log(client_id, azione, iban_prima, iban_dopo)
  values (coalesce(new.client_id, old.client_id), tg_op, old.iban, new.iban);
  if tg_op <> 'DELETE' then
    new.updated_at := now();
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists client_ibans_log on public.client_ibans;
create trigger client_ibans_log
  before insert or update or delete on public.client_ibans
  for each row execute function public.log_client_iban();

-- 5) Migrazione dei dati dai vecchi esperimenti (solo IBAN sintatticamente
--    plausibili; quelli non validi vanno reinseriti a mano dall'admin).
do $$
begin
  if to_regclass('public.client_ibans_legacy') is not null then
    insert into public.client_ibans (client_id, iban, intestatario, banca, causale)
    select l.user_id,
           upper(regexp_replace(l.iban, '\s', '', 'g')),
           coalesce(nullif(trim(l.account_holder), ''), 'Da confermare'),
           nullif(trim(l.bank_name), ''),
           nullif(trim(l.notes), '')
    from public.client_ibans_legacy l
    join auth.users u on u.id = l.user_id
    where upper(regexp_replace(coalesce(l.iban, ''), '\s', '', 'g')) ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'
      and not exists (select 1 from public.client_ibans c where c.client_id = l.user_id and c.active);
  end if;

  if to_regclass('public.client_iban_open') is not null then
    insert into public.client_ibans (client_id, iban, intestatario, banca, causale)
    select o.user_id,
           upper(regexp_replace(o.iban, '\s', '', 'g')),
           coalesce(nullif(trim(o.account_holder), ''), 'Da confermare'),
           nullif(trim(o.bank_name), ''),
           nullif(trim(o.notes), '')
    from public.client_iban_open o
    join auth.users u on u.id = o.user_id
    where upper(regexp_replace(coalesce(o.iban, ''), '\s', '', 'g')) ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'
      and not exists (select 1 from public.client_ibans c where c.client_id = o.user_id and c.active);
  end if;

  if to_regclass('public.client_iban_data') is not null then
    insert into public.client_ibans (client_id, iban, intestatario, banca, causale)
    select d.user_id,
           upper(regexp_replace(d.iban, '\s', '', 'g')),
           coalesce(nullif(trim(d.account_holder), ''), 'Da confermare'),
           nullif(trim(d.bank_name), ''),
           nullif(trim(d.notes), '')
    from public.client_iban_data d
    join auth.users u on u.id = d.user_id
    where upper(regexp_replace(coalesce(d.iban, ''), '\s', '', 'g')) ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'
      and not exists (select 1 from public.client_ibans c where c.client_id = d.user_id and c.active);
  end if;
end $$;

-- 6) Rimozione degli artefatti insicuri.
drop table if exists public.client_ibans_legacy;
drop table if exists public.client_iban_open;
drop table if exists public.client_iban_data;

-- Policy aperta aggiunta da un vecchio tentativo: i clienti creano richieste
-- tramite le RPC dedicate (ye_client_create_request), non con insert diretti.
drop policy if exists "Allow IBAN insert" on public.operation_requests;

commit;

-- 7) Pulizia facoltativa (eseguire a mano solo dopo aver verificato che
--    nessun altro processo usi queste colonne aggiunte da un vecchio hack):
-- alter table public.profiles
--   drop column if exists iban,
--   drop column if exists bank_name,
--   drop column if exists account_holder,
--   drop column if exists iban_notes;
