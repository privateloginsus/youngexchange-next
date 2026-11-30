-- ============================================================================
-- YOUNGEXCHANGE — MIGRAZIONE IBAN CLIENTI (script unico, rieseguibile)
-- Incollare TUTTO il contenuto nel Supabase SQL Editor ed eseguire.
-- Può essere rilanciato più volte senza danni: ogni passo controlla lo stato.
--
-- Basato sullo schema reale verificato in produzione:
--   * admin riconosciuto dalla funzione esistente public.is_youngexchange_admin()
--     (tabella autoritativa: public.admin_users);
--   * vecchia public.client_ibans: id, user_id, iban, bank_name,
--     account_holder, notes, created_at, updated_at;
--   * public.client_iban_open (SENZA RLS, pubblica): user_id, iban, bank_name,
--     account_holder, notes, updated_at;
--   * il sito (app.js) legge/scrive: client_id, iban, intestatario, banca,
--     causale, active, created_at, updated_at (i vecchi "notes" → causale).
-- ============================================================================

begin;

-- Report dell'esecuzione (mostrato dalla SELECT finale).
drop table if exists _ye_report;
create temp table _ye_report(ordine int, voce text);

-- ----------------------------------------------------------------------------
-- 0) Riconoscimento admin: usa la funzione già esistente; se mancasse, la crea
--    dalla tabella reale degli admin (admin_users). Non la sovrascrive mai.
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regprocedure('public.is_youngexchange_admin()') is null then
    if exists (select 1 from information_schema.columns
               where table_schema='public' and table_name='admin_users'
                 and column_name='user_id') then
      create function public.is_youngexchange_admin() returns boolean
        language sql stable security definer set search_path = public
        as 'select exists (select 1 from public.admin_users au where au.user_id = auth.uid())';
      revoke all on function public.is_youngexchange_admin() from public, anon;
      grant execute on function public.is_youngexchange_admin() to authenticated;
      insert into _ye_report values (10, 'Creata is_youngexchange_admin() basata su admin_users.');
    else
      raise exception 'is_youngexchange_admin() assente e admin_users non riconosciuta: interrotto senza modifiche.';
    end if;
  else
    insert into _ye_report values (10, 'is_youngexchange_admin(): già presente, riusata.');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 1) BACKUP con data nel nome, PRIMA di qualsiasi modifica. I backup vengono
--    creati una sola volta e resi NON leggibili da client anonimi/autenticati.
-- ----------------------------------------------------------------------------
do $$
declare t text; b text; n bigint; creati int := 0;
begin
  foreach t in array array['client_ibans','client_iban_open','client_iban_data'] loop
    b := t || '_backup_20261130';
    if to_regclass('public.'||t) is not null and to_regclass('public.'||b) is null then
      execute format('create table public.%I as table public.%I', b, t);
      execute format('alter table public.%I enable row level security', b);
      execute format('revoke all on public.%I from anon, authenticated', b);
      execute format('select count(*) from public.%I', b) into n;
      insert into _ye_report values (20, 'Backup creato: public.'||b||' ('||n||' righe)');
      creati := creati + 1;
    end if;
  end loop;
  if creati = 0 then
    insert into _ye_report values (20, 'Backup: già presenti da una esecuzione precedente, nessun nuovo backup.');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2) Se client_ibans ha ancora il VECCHIO schema (colonna user_id), viene
--    messa da parte per la migrazione dei dati.
-- ----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.client_ibans') is not null
     and exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='client_ibans'
                   and column_name='user_id') then
    alter table public.client_ibans rename to client_ibans_da_migrare;
    insert into _ye_report values (25, 'Vecchia client_ibans (schema user_id) messa da parte per la migrazione.');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3) Tabella definitiva: nomi di colonna esattamente come li usa il sito.
--    (il campo note del vecchio schema confluisce in "causale")
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 4) Row Level Security: il controllo sta nel database, non nell'interfaccia.
--    Cliente: legge SOLO la propria riga attiva (auth.uid(), mai ID dal browser).
--    Admin: unico a inserire, modificare, disattivare (verifica lato server).
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 5) Registro modifiche (chi, quando, IBAN prima/dopo), leggibile solo admin.
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 6) Migrazione dei dati dalle tabelle vecchie (colonne reali:
--    user_id, iban, bank_name, account_holder, notes).
--    Salta: utenti inesistenti, IBAN con formato non valido, clienti che
--    hanno già un IBAN attivo. Riporta quante righe migrate/saltate.
-- ----------------------------------------------------------------------------
do $$
declare src text; tot int; invalide int; ins int; gia int;
begin
  foreach src in array array['client_ibans_da_migrare','client_iban_open','client_iban_data'] loop
    if to_regclass('public.'||src) is null then continue; end if;

    execute format('select count(*) from public.%I', src) into tot;

    execute format($q$
      select count(*) from public.%I o
      left join auth.users u on u.id = o.user_id
      where u.id is null
         or upper(regexp_replace(coalesce(o.iban,''), '\s', '', 'g'))
            !~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'
    $q$, src) into invalide;

    execute format($q$
      insert into public.client_ibans (client_id, iban, intestatario, banca, causale)
      select o.user_id,
             upper(regexp_replace(o.iban, '\s', '', 'g')),
             coalesce(nullif(trim(o.account_holder), ''), 'Da confermare'),
             nullif(trim(o.bank_name), ''),
             nullif(trim(o.notes), '')
      from public.%I o
      join auth.users u on u.id = o.user_id
      where upper(regexp_replace(coalesce(o.iban,''), '\s', '', 'g'))
            ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'
        and not exists (select 1 from public.client_ibans c
                        where c.client_id = o.user_id and c.active)
    $q$, src);
    get diagnostics ins = row_count;
    gia := tot - invalide - ins;

    insert into _ye_report values
      (30, 'Migrazione da '||src||': totali '||tot||', MIGRATE '||ins||
           ', saltate non valide '||invalide||', saltate (IBAN attivo già presente) '||gia);
  end loop;
  if not exists (select 1 from _ye_report where ordine=30) then
    insert into _ye_report values (30, 'Migrazione: nessuna tabella vecchia da migrare (già fatto in una esecuzione precedente).');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 7) Eliminazione delle SOLE tabelle IBAN insicure/obsolete.
--    Non tocca profiles, wallets, operation_requests o altro.
--    (I backup *_backup_20261130 restano, protetti da RLS.)
-- ----------------------------------------------------------------------------
drop table if exists public.client_ibans_da_migrare;
drop table if exists public.client_iban_open;
drop table if exists public.client_iban_data;

commit;

-- ============================================================================
-- 8) CONTROLLI FINALI — questa è l'unica tabella di risultati che vedrai:
--    deve dire "SCRIPT COMPLETATO" e mostrare colonne, policy e conteggi.
-- ============================================================================
select voce as esito from (
  select 0 as ordine, 'SCRIPT COMPLETATO alle '||now()::text as voce
  union all select ordine, voce from _ye_report
  union all
  select 100 + ordinal_position::int,
         'colonna client_ibans: '||column_name||' ('||data_type||')'
  from information_schema.columns
  where table_schema='public' and table_name='client_ibans'
  union all
  select 200, 'policy su '||tablename||': "'||policyname||'" ('||cmd||')'
  from pg_policies
  where schemaname='public' and tablename in ('client_ibans','client_iban_log')
  union all
  select 300, 'righe in client_ibans: '||count(*)||' (di cui attive: '||count(*) filter (where active)||')'
  from public.client_ibans
  union all
  select 310, 'tabella insicura client_iban_open ancora presente: '||coalesce((to_regclass('public.client_iban_open') is not null)::text,'false')
  union all
  select 311, 'registro client_iban_log presente: '||coalesce((to_regclass('public.client_iban_log') is not null)::text,'false')
  union all
  select 320, 'anteprima: '||client_id::text||' | attivo='||active::text||' | '||left(iban,6)||'… | '||coalesce(intestatario,'—')
  from public.client_ibans
) r order by ordine, voce;
