-- ============================================================================
-- Note interne sui clienti (pagina Amministrazione → scheda cliente → Note)
-- Eseguire UNA VOLTA nel Supabase SQL Editor (progetto di produzione).
--
-- * Tabella nuova: non modifica tabelle, funzioni o policy esistenti.
-- * Solo gli amministratori (public.is_youngexchange_admin()) leggono e scrivono.
--   I clienti non vedono queste note.
-- * Le note sono immutabili: nessuna policy di modifica o cancellazione.
-- * Autore e data sono imposti dal database, non dal browser.
-- * Contiene anche il motivo inserito dall'amministratore quando approva o
--   rifiuta una richiesta (kind = 'review'), collegato alla richiesta.
-- ============================================================================

begin;

do $$
begin
  if to_regprocedure('public.is_youngexchange_admin()') is null then
    raise exception using message =
      'Funzione public.is_youngexchange_admin() non trovata: script non applicabile.';
  end if;
end $$;

create table if not exists public.ye_admin_client_notes (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  kind text not null default 'note' check (kind in ('note', 'review')),
  ref_source text check (ref_source is null or ref_source in ('operation_requests', 'ye_client_requests')),
  ref_id text check (ref_id is null or char_length(ref_id) <= 80),
  decision text check (decision is null or decision in ('approved', 'rejected')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((kind = 'note' and decision is null) or (kind = 'review' and decision is not null))
);

create index if not exists ye_admin_client_notes_client_idx
  on public.ye_admin_client_notes (client_id, created_at desc);

-- Autore e data non falsificabili dal client.
create or replace function public.ye_admin_client_notes_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.created_by := auth.uid();
  new.created_at := now();
  return new;
end $$;

drop trigger if exists ye_admin_client_notes_stamp on public.ye_admin_client_notes;
create trigger ye_admin_client_notes_stamp
  before insert on public.ye_admin_client_notes
  for each row execute function public.ye_admin_client_notes_stamp();

alter table public.ye_admin_client_notes enable row level security;

drop policy if exists "admin legge note clienti" on public.ye_admin_client_notes;
create policy "admin legge note clienti" on public.ye_admin_client_notes
  for select to authenticated using (public.is_youngexchange_admin());

drop policy if exists "admin scrive note clienti" on public.ye_admin_client_notes;
create policy "admin scrive note clienti" on public.ye_admin_client_notes
  for insert to authenticated with check (public.is_youngexchange_admin());

revoke all on public.ye_admin_client_notes from anon;
revoke all on public.ye_admin_client_notes from authenticated;
grant select, insert on public.ye_admin_client_notes to authenticated;

commit;

-- Verifica (facoltativa, sola lettura):
-- select relrowsecurity from pg_class where oid = 'public.ye_admin_client_notes'::regclass;
-- select policyname, cmd from pg_policies where tablename = 'ye_admin_client_notes';
