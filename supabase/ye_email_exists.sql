-- ============================================================================
-- Verifica dell'esistenza di un'email per l'accesso a passi
-- Eseguire UNA VOLTA nel Supabase SQL Editor. Il sito funziona anche senza:
-- se la funzione manca, il passo email prosegue sempre e l'eventuale errore
-- resta generico dopo la password (nessuna informazione in più per terzi).
--
-- Crea:
--  * public.ye_email_check_hits — contatori per il limite di richieste
--    (finestra di 60 secondi, massimo 10 richieste per IP e per email).
--  * public.ye_email_exists(p_email text) — risponde SOLO vero/falso.
--    - SECURITY DEFINER: legge auth.users senza esporre la tabella al client.
--    - Risposta ritardata uniforme (pg_sleep 0.35 s) per non rivelare nulla
--      dai tempi di risposta.
--    - Oltre il limite solleva un errore: il client lo tratta come "non so"
--      e prosegue al passo password (nessuna enumerazione massiva possibile).
--
-- NOTA DI RISERVATEZZA: per sua natura questa funzione conferma se un'email
-- è registrata (scelta richiesta dal flusso a passi). L'alternativa più
-- riservata è non installarla: il sito mostra allora solo l'errore generico
-- "Email o password non corretti." dopo il passo password.
-- ============================================================================

begin;

create table if not exists public.ye_email_check_hits (
  bucket text primary key,
  hits integer not null default 0,
  window_start timestamptz not null default now()
);
alter table public.ye_email_check_hits enable row level security;
-- Nessuna policy: la tabella è usata solo dalla funzione SECURITY DEFINER.

create or replace function public.ye_email_exists(p_email text)
returns boolean
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_email text := lower(trim(coalesce(p_email,'')));
  v_ip text;
  v_key text;
  v_hits integer;
  v_found boolean;
begin
  -- pulizia pigra dei contatori vecchi
  delete from public.ye_email_check_hits where window_start < now() - interval '1 hour';

  -- IP del chiamante dalle intestazioni di PostgREST
  begin
    v_ip := split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for','?'), ',', 1);
  exception when others then
    v_ip := '?';
  end;

  -- limite: 10 richieste al minuto per IP e per email
  foreach v_key in array array['ip:'||v_ip, 'em:'||v_email] loop
    insert into public.ye_email_check_hits as h (bucket, hits, window_start)
    values (v_key, 1, now())
    on conflict (bucket) do update set
      hits = case when h.window_start < now() - interval '60 seconds' then 1 else h.hits + 1 end,
      window_start = case when h.window_start < now() - interval '60 seconds' then now() else h.window_start end
    returning hits into v_hits;
    if v_hits > 10 then
      raise exception 'troppe richieste, riprova tra poco' using errcode = 'P0001';
    end if;
  end loop;

  if v_email = '' or position('@' in v_email) = 0 then
    v_found := false;
  else
    select exists(
      select 1 from auth.users u
      where lower(u.email) = v_email and u.deleted_at is null
    ) into v_found;
  end if;

  -- ritardo uniforme: stesso tempo di risposta per email registrate e non
  perform pg_sleep(0.35);
  return v_found;
end;
$$;

revoke all on function public.ye_email_exists(text) from public;
grant execute on function public.ye_email_exists(text) to anon, authenticated;

commit;
