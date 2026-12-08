-- =====================================================================
-- YoungExchange - Trasferimenti interni migliorati
-- Richiede gia eseguiti: automazione_conversioni_prelievi_depositi.sql e swap_tutti_gli_asset.sql
-- Rieseguibile senza danni. Non tocca ye_client_transfer (resta com'e).
-- =====================================================================

-- 1) I trasferimenti accettano tutti gli asset del registro
do $$ declare c record; begin
  for c in select conname from pg_constraint
           where conrelid='public.ye_admin_transfers'::regclass and contype='c'
             and pg_get_constraintdef(oid) ilike '%currency%' loop
    execute format('alter table public.ye_admin_transfers drop constraint %I',c.conname);
  end loop;
  if not exists(select 1 from pg_constraint where conname='ye_admin_transfers_asset_fk') then
    alter table public.ye_admin_transfers add constraint ye_admin_transfers_asset_fk
      foreign key (currency) references public.ye_assets(code);
  end if;
end $$;

-- 2) Notifiche per l'utente (destinatario di un trasferimento, ecc.)
create table if not exists public.ye_notifications(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null,
  title text not null,
  body text,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz);
create index if not exists ye_notifications_user on public.ye_notifications(user_id,created_at desc);
alter table public.ye_notifications enable row level security;
drop policy if exists ye_notif_own on public.ye_notifications;
create policy ye_notif_own on public.ye_notifications for select to authenticated using (user_id=(select auth.uid()));

create or replace function public.ye_mark_notifications_read()
returns void language sql security definer set search_path='' as $$
  update public.ye_notifications set read_at=now() where user_id=auth.uid() and read_at is null;
$$;

-- 3) Ricerca destinatario per email (solo conti verificati; limite 20 ricerche/ora)
create or replace function public.ye_mask_email(p text) returns text language sql immutable as $$
  select case when position('@' in p)>1 then left(p,1)||repeat('*',greatest(length(split_part(p,'@',1))-1,2))||'@'||split_part(p,'@',2) else '***' end;
$$;

create or replace function public.ye_find_recipient(p_email text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_id uuid; v_n int; v_mail text:=lower(trim(coalesce(p_email,'')));
begin
  if v_uid is null or not exists(select 1 from auth.users where id=v_uid and email_confirmed_at is not null) then
    raise exception 'Email verificata richiesta'; end if;
  if v_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_mail)>200 then raise exception 'Email non valida'; end if;
  select count(*) into v_n from public.audit_log where actor_id=v_uid and action='recipient_lookup' and created_at>now()-interval '1 hour';
  if v_n>=20 then raise exception 'Troppe ricerche, riprova piu tardi'; end if;
  insert into public.audit_log(actor_id,action,details) values(v_uid,'recipient_lookup','{}'::jsonb);
  select id into v_id from auth.users where lower(email)=v_mail and email_confirmed_at is not null and id<>v_uid;
  if v_id is null then return jsonb_build_object('found',false); end if;
  return jsonb_build_object('found',true,'id',v_id,'masked',public.ye_mask_email(v_mail));
end $$;

-- 4) Trasferimento migliorato: crea il wallet del destinatario se manca, scrive registro e notifica
create or replace function public.ye_transfer(p_to uuid,p_currency text,p_amount numeric,p_reference text,p_key uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_id uuid; v_av numeric; v_from_mail text; v_wf uuid; v_wt uuid; v_op uuid; v_dec int;
begin
  if v_uid is null or not exists(select 1 from auth.users where id=v_uid and email_confirmed_at is not null) then
    raise exception 'Email verificata richiesta'; end if;
  if p_to is null or p_to=v_uid or not exists(select 1 from auth.users where id=p_to and email_confirmed_at is not null) then
    raise exception 'Destinatario non valido o non verificato'; end if;
  select decimals into v_dec from public.ye_assets where code=p_currency and enabled;
  if v_dec is null or p_amount is null or p_amount<=0 or p_amount>1000000000 or p_amount<>trunc(p_amount,8) then
    raise exception 'Importo o valuta non validi'; end if;
  if p_key is null then raise exception 'Idempotenza obbligatoria'; end if;
  if length(coalesce(p_reference,''))>140 then raise exception 'Riferimento troppo lungo'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text||p_key::text,0));
  select id into v_id from public.ye_admin_transfers where idempotency_key=p_key and from_user_id=v_uid;
  if found then return jsonb_build_object('id',v_id,'duplicate',true); end if;
  insert into public.wallets(user_id,currency,balance,locked_balance) values(p_to,p_currency,0,0) on conflict (user_id,currency) do nothing;
  perform 1 from public.wallets where currency=p_currency and user_id in (v_uid,p_to) order by user_id for update;
  select id,balance-coalesce(locked_balance,0) into v_wf,v_av from public.wallets where user_id=v_uid and currency=p_currency;
  if v_wf is null then raise exception 'Wallet di origine assente'; end if;
  if v_av<p_amount then raise exception 'Saldo disponibile insufficiente'; end if;
  select id into v_wt from public.wallets where user_id=p_to and currency=p_currency;
  update public.wallets set balance=balance-p_amount where id=v_wf;
  update public.wallets set balance=balance+p_amount where id=v_wt;
  insert into public.ye_admin_transfers(idempotency_key,actor_id,from_user_id,to_user_id,currency,amount,reason)
    values(p_key,v_uid,v_uid,p_to,p_currency,p_amount,left('Trasferimento cliente: '||coalesce(nullif(trim(p_reference),''),'-'),500)) returning id into v_id;
  insert into public.ledger_entries(user_id,wallet_id,operation_type,amount,reference_id) values
    (v_uid,v_wf,'transfer_out',-p_amount,v_id),(p_to,v_wt,'transfer_in',p_amount,v_id);
  select email into v_from_mail from auth.users where id=v_uid;
  insert into public.ye_notifications(user_id,kind,title,body,data) values
    (p_to,'transfer_in','Hai ricevuto un trasferimento',
     format('%s %s da %s',p_amount,p_currency,public.ye_mask_email(v_from_mail)),
     jsonb_build_object('transfer_id',v_id,'currency',p_currency,'amount',p_amount,'reference',nullif(trim(p_reference),'')));
  insert into public.audit_log(actor_id,action,details) values(v_uid,'client_transfer',
    jsonb_build_object('transfer_id',v_id,'to',p_to,'currency',p_currency,'amount',p_amount));
  return jsonb_build_object('id',v_id,'duplicate',false,'currency',p_currency,'amount',p_amount);
end $$;

-- 5) Elenco dei miei trasferimenti (inviati e ricevuti) con controparte mascherata
create or replace function public.ye_my_transfers()
returns table(id uuid,direction text,counterparty text,currency text,amount numeric,reference text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
  select t.id, case when t.from_user_id=auth.uid() then 'out' else 'in' end,
         public.ye_mask_email(u.email), t.currency, t.amount,
         nullif(regexp_replace(t.reason,'^Trasferimento cliente: ?',''),'-'), t.created_at
  from public.ye_admin_transfers t
  join auth.users u on u.id = case when t.from_user_id=auth.uid() then t.to_user_id else t.from_user_id end
  where auth.uid() is not null and auth.uid() in (t.from_user_id,t.to_user_id)
    and t.actor_id=t.from_user_id
  order by t.created_at desc limit 50;
$$;

-- 6) Ultimi destinatari (per i chip rapidi)
create or replace function public.ye_recent_recipients()
returns table(id uuid,masked text) language sql stable security definer set search_path='' as $$
  select r.to_user_id, public.ye_mask_email(u.email)
  from (select to_user_id, max(created_at) m from public.ye_admin_transfers
        where from_user_id=auth.uid() and actor_id=from_user_id group by to_user_id order by m desc limit 5) r
  join auth.users u on u.id=r.to_user_id where auth.uid() is not null order by r.m desc;
$$;

-- 7) Realtime per le notifiche
do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    begin alter publication supabase_realtime add table public.ye_notifications; exception when duplicate_object then null; end;
  end if;
end $$;

revoke all on function public.ye_mark_notifications_read(), public.ye_find_recipient(text),
  public.ye_transfer(uuid,text,numeric,text,uuid), public.ye_my_transfers(), public.ye_recent_recipients() from public, anon;
grant execute on function public.ye_mark_notifications_read(), public.ye_find_recipient(text),
  public.ye_transfer(uuid,text,numeric,text,uuid), public.ye_my_transfers(), public.ye_recent_recipients() to authenticated;
