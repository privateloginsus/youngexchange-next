-- ============================================================================
-- Verifica dell'esistenza di un'email per l'accesso a passi (email -> password)
-- Eseguire UNA VOLTA nel Supabase SQL Editor (rieseguibile senza danni).
-- Il sito funziona anche senza: se la funzione manca o rifiuta la richiesta,
-- il passo email prosegue e l'eventuale errore resta generico dopo la password.
--
-- Crea:
--  * public.ye_email_check_hits  contatori per il limite di richieste
--    (finestra di 60 secondi). Contiene solo hash, mai email in chiaro.
--  * public.ye_email_exists(p_email text)  risponde SOLO vero/falso.
--
-- Limiti (per finestra di 60 secondi; oltre il limite la funzione dà errore e il
-- sito prosegue come "non so", senza rivelare nulla):
--  * 10 richieste per IP
--  *  5 richieste per la stessa email
--  * 120 richieste in totale per tutto il sito: impedisce le chiamate in massa
--    anche a chi falsifica o fa ruotare l'IP.
--
-- NOTA DI RISERVATEZZA: per sua natura questa funzione conferma se un'email
-- è registrata (scelta richiesta dal flusso a passi). L'alternativa più
-- riservata è non installarla.
-- ============================================================================

begin;

create table if not exists public.ye_email_check_hits (
  bucket text primary key,
  hits integer not null default 0,
  window_start timestamptz not null default now()
);
alter table public.ye_email_check_hits enable row level security;
-- Nessuna policy e nessun privilegio: la tabella è usata solo dalla funzione.
revoke all on table public.ye_email_check_hits from public, anon, authenticated;

create or replace function public.ye_email_exists(p_email text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_headers json;
  v_ip text;
  v_hits integer;
  v_limit integer;
  v_key text;
  v_found boolean := false;
  v_buckets text[];
  v_limits integer[];
begin
  -- Ritardo uniforme PRIMA di toccare i contatori: stesso tempo di risposta per
  -- email registrate e non, senza tenere bloccate le righe durante l'attesa.
  perform pg_catalog.pg_sleep(0.35);

  -- Pulizia occasionale dei contatori scaduti.
  if pg_catalog.random() < 0.05 then
    delete from public.ye_email_check_hits where window_start < now() - interval '10 minutes';
  end if;

  -- IP del chiamante: prima le intestazioni impostate dal proxy (non falsificabili
  -- dal browser), poi il primo valore di x-forwarded-for.
  begin
    v_headers := pg_catalog.current_setting('request.headers', true)::json;
  exception when others then
    v_headers := null;
  end;
  v_ip := coalesce(
    nullif(trim(v_headers->>'cf-connecting-ip'), ''),
    nullif(trim(v_headers->>'x-real-ip'), ''),
    nullif(trim(split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1)), ''),
    'sconosciuto');

  -- Ordine fisso dei contatori (IP, email, totale): niente deadlock; il contatore
  -- totale è l'ultimo, così il suo blocco dura il meno possibile.
  v_buckets := array[
    'ip:' || md5(left(v_ip, 100)),
    'em:' || md5(left(v_email, 320)),
    'all'];
  v_limits := array[10, 5, 120];

  for i in 1 .. 3 loop
    v_key := v_buckets[i];
    v_limit := v_limits[i];
    insert into public.ye_email_check_hits as h (bucket, hits, window_start)
    values (v_key, 1, now())
    on conflict (bucket) do update set
      hits = case when h.window_start < now() - interval '60 seconds' then 1 else h.hits + 1 end,
      window_start = case when h.window_start < now() - interval '60 seconds' then now() else h.window_start end
    returning hits into v_hits;
    if v_hits > v_limit then
      raise exception 'troppe richieste, riprova tra poco' using errcode = 'P0001';
    end if;
  end loop;

  if length(v_email) between 3 and 320 and position('@' in v_email) > 1 then
    select exists(
      select 1 from auth.users u
      where lower(u.email) = v_email and u.deleted_at is null
    ) into v_found;
  end if;

  return coalesce(v_found, false);
end;
$$;

revoke all on function public.ye_email_exists(text) from public;
grant execute on function public.ye_email_exists(text) to anon, authenticated;

commit;
