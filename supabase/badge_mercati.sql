-- ============================================================================
-- Riquadro messaggi del pannello Mercati — impostazioni e utenti attivi
-- Eseguire UNA VOLTA nel Supabase SQL Editor. Il sito funziona anche senza:
-- i messaggi che dipendono da questi oggetti semplicemente non compaiono.
--
-- Crea:
--  * public.site_badge_settings  — riga unica con testo del messaggio fisso,
--    interruttori dei messaggi e dati societari (compilati dall'admin:
--    nessun valore precompilato).
--  * public.ye_active_users_tier() — restituisce SOLO la soglia arrotondata
--    degli utenti registrati (1000, 10000, 100000, …: la più grande potenza
--    di 10 non superiore al conteggio), oppure NULL sotto i 1000.
--    Il numero esatto non lascia mai il database.
-- ============================================================================

begin;

do $$
begin
  if to_regprocedure('public.is_youngexchange_admin()') is null then
    raise exception using message =
      'Funzione public.is_youngexchange_admin() non trovata: adattare questo script al meccanismo admin esistente prima di eseguirlo.';
  end if;
end $$;

create table if not exists public.site_badge_settings (
  id smallint primary key default 1 check (id = 1),
  fixed_enabled boolean not null default true,
  fixed_text text not null default 'Servizio disponibile in tutta Italia',
  coins_enabled boolean not null default true,
  deposits_enabled boolean not null default true,
  phone_enabled boolean not null default true,
  support_enabled boolean not null default true,
  users_enabled boolean not null default true,
  company_enabled boolean not null default true,
  company_name text,
  company_vat text,
  company_seat text,
  company_reg text,
  updated_at timestamptz not null default now()
);

insert into public.site_badge_settings (id) values (1) on conflict (id) do nothing;

create or replace function public.site_badge_settings_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists site_badge_settings_update on public.site_badge_settings;
create trigger site_badge_settings_update
  before update on public.site_badge_settings
  for each row execute function public.site_badge_settings_touch();

alter table public.site_badge_settings enable row level security;

drop policy if exists "clienti leggono le impostazioni del riquadro" on public.site_badge_settings;
create policy "clienti leggono le impostazioni del riquadro" on public.site_badge_settings
  for select using (auth.uid() is not null);

drop policy if exists "solo admin modifica il riquadro" on public.site_badge_settings;
create policy "solo admin modifica il riquadro" on public.site_badge_settings
  for update using (public.is_youngexchange_admin())
  with check (public.is_youngexchange_admin());

revoke all on public.site_badge_settings from anon;
grant select, update on public.site_badge_settings to authenticated;

-- Soglia arrotondata degli utenti registrati: 1200 -> 1000, 12000 -> 10000,
-- 800 -> NULL. Mai il conteggio esatto.
create or replace function public.ye_active_users_tier() returns bigint
language sql stable security definer set search_path = public as $$
  select case when t.c >= 1000 then power(10, floor(log(10, t.c)))::bigint end
  from (select count(*)::numeric as c from auth.users) t
$$;

revoke all on function public.ye_active_users_tier() from public, anon;
grant execute on function public.ye_active_users_tier() to authenticated;

commit;
