-- =============================================================================
-- Retraits par le travailleur
--
-- Dès qu'une mission est payée, le montant net est « disponible ». Le travailleur choisit
-- (ou ajoute) un numéro Mobile Money et demande le retrait :
--  * request_withdrawal réserve tous ses montants disponibles vers ce numéro ;
--  * si les versements automatiques SasPay sont actifs, le serveur JOBLINK envoie aussitôt
--    le transfert et l'enregistre (srv_record_payout) ;
--  * sinon la demande apparaît dans le tableau de bord propriétaire avec le numéro choisi.
-- Un montant bloqué par un litige ouvert n'est jamais retirable.
-- =============================================================================

-- Numéros Mobile Money enregistrés par l'utilisateur
create table if not exists public.payout_methods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  phone text not null check (phone ~ '^\+22901[0-9]{8}$'),
  network text not null check (network in ('mtn_bj', 'moov_bj', 'celtiis_bj')),
  label text check (char_length(label) <= 40),
  is_default boolean not null default false,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, phone)
);
create index if not exists payout_methods_user_idx on public.payout_methods (user_id);
alter table public.payout_methods enable row level security;
drop policy if exists payout_methods_select_own on public.payout_methods;
create policy payout_methods_select_own on public.payout_methods for select to authenticated using (user_id = auth.uid());
drop policy if exists payout_methods_delete_own on public.payout_methods;
create policy payout_methods_delete_own on public.payout_methods for delete to authenticated using (user_id = auth.uid());
revoke all on public.payout_methods from anon;
grant select, delete on public.payout_methods to authenticated;

-- Destination choisie pour chaque montant
alter table public.payments add column if not exists payout_phone text;
alter table public.payments add column if not exists payout_network text;
alter table public.payments add column if not exists payout_requested_at timestamptz;

-- Montants disponibles d'un travailleur (payés, non versés, non déjà demandés, hors litige ouvert)
create or replace function public._withdrawable_payments(p_user uuid)
returns setof public.payments language sql stable security definer set search_path = '' as $$
  select p.* from public.payments p
   where p.payee_id = p_user
     and p.status = 'succeeded'
     and p.payout_status in ('not_started', 'pending', 'failed')
     and not (p.payout_status = 'pending' and p.payout_requested_at is not null) -- déjà demandé, en cours
     and not exists (
       select 1 from public.disputes d
        where d.contract_id = p.contract_id and d.status in ('open', 'under_review')
     );
$$;
revoke all on function public._withdrawable_payments(uuid) from public, anon, authenticated;

create or replace function public.request_withdrawal(p_phone text, p_network text, p_label text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := public._require_active();
  v_ids uuid[];
  v_total bigint;
begin
  if p_phone is null or p_phone !~ '^\+22901[0-9]{8}$' then raise exception 'INVALID_PHONE'; end if;
  if p_network not in ('mtn_bj', 'moov_bj', 'celtiis_bj') then raise exception 'INVALID_NETWORK'; end if;

  select array_agg(w.id), coalesce(sum(w.net_amount), 0) into v_ids, v_total
    from public._withdrawable_payments(uid) w;
  if v_ids is null or v_total <= 0 then raise exception 'NOTHING_TO_WITHDRAW'; end if;

  -- Verrouillage puis réservation vers le numéro choisi
  perform 1 from public.payments where id = any (v_ids) for update;
  update public.payments
     set payout_phone = p_phone, payout_network = p_network, payout_requested_at = now(), payout_status = 'pending'
   where id = any (v_ids) and payout_status <> 'completed';

  insert into public.payout_methods (user_id, phone, network, label, is_default, last_used_at)
  values (uid, p_phone, p_network, nullif(btrim(coalesce(p_label, '')), ''), true, now())
  on conflict (user_id, phone) do update
     set network = excluded.network, last_used_at = now(), is_default = true,
         label = coalesce(excluded.label, public.payout_methods.label);
  update public.payout_methods set is_default = false where user_id = uid and phone <> p_phone;

  perform public._audit('payment.withdrawal_requested', 'profile', uid::text,
    jsonb_build_object('amount', v_total, 'payments', cardinality(v_ids), 'network', p_network,
                       'phone_end', right(p_phone, 4)));
  perform public._notify(uid, 'withdrawal_requested', 'Retrait demandé',
    'Retrait de ' || v_total || ' FCFA vers le ' || p_phone || ' en cours de traitement.', '/worker/earnings',
    jsonb_build_object('amount', v_total));
  return jsonb_build_object('amount', v_total, 'payment_ids', to_jsonb(v_ids), 'phone', p_phone, 'network', p_network);
end $$;
revoke all on function public.request_withdrawal(text, text, text) from public, anon;
grant execute on function public.request_withdrawal(text, text, text) to authenticated;

-- Enregistrement d'un versement effectué par l'API (serveur JOBLINK, clé interne)
create or replace function public.srv_record_payout(p_key text, p_payment_id uuid, p_success boolean, p_reference text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform server_api._check(p_key);
  perform public.record_payout(p_payment_id, p_success, left(p_reference, 120));
end $$;
revoke all on function public.srv_record_payout(text, uuid, boolean, text) from public;
grant execute on function public.srv_record_payout(text, uuid, boolean, text) to anon, authenticated;

-- Tableau de bord propriétaire : le numéro affiché est celui choisi par le travailleur
create or replace function public.owner_panel_payments(
  p_server_key text, p_token text, p_filter text default null, p_limit int default 25, p_offset int default 0
)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform owner_panel._require_session(p_server_key, p_token);
  return (
    with f as (
      select py.* from public.payments py
       where case coalesce(p_filter, '')
         when 'pending' then py.status in ('pending', 'processing')
         when 'payout' then py.status = 'succeeded' and py.payout_status <> 'completed'
         when 'succeeded' then py.status = 'succeeded'
         when 'failed' then py.status in ('failed', 'cancelled')
         when 'refunded' then py.status = 'refunded'
         else true end
    )
    select jsonb_build_object(
      'total', (select count(*) from f),
      'summary', jsonb_build_object(
        'all', (select count(*) from public.payments),
        'pending', (select count(*) from public.payments where status in ('pending', 'processing')),
        'payout', (select count(*) from public.payments where status = 'succeeded' and payout_status <> 'completed'),
        'payout_amount', (select coalesce(sum(net_amount), 0) from public.payments where status = 'succeeded' and payout_status <> 'completed'),
        'succeeded', (select count(*) from public.payments where status = 'succeeded'),
        'failed', (select count(*) from public.payments where status in ('failed', 'cancelled')),
        'refunded', (select count(*) from public.payments where status = 'refunded'),
        'volume', (select coalesce(sum(amount), 0) from public.payments where status = 'succeeded'),
        'commissions', (select coalesce(sum(commission_amount), 0) from public.payments where status = 'succeeded')
      ),
      'items', (
        select coalesce(jsonb_agg(x order by x.withdrawal_first, x.created_at desc), '[]'::jsonb) from (
          select f.id, f.amount, f.commission_amount, f.provider_fee_amount, f.net_amount, f.status, f.payout_status,
                 f.payout_reference, f.payout_at, f.provider, f.provider_reference, f.receipt_number, f.failure_reason,
                 f.created_at, f.paid_at, f.job_id, j.title as job_title,
                 (pa.first_name || ' ' || pa.last_name) as payer_name,
                 (pe.first_name || ' ' || pe.last_name) as payee_name,
                 coalesce(f.payout_phone, pe.phone) as payee_phone, f.payout_phone, f.payout_network, f.payout_requested_at,
                 f.payee_id, f.payer_id,
                 (f.payout_requested_at is null or f.payout_status = 'completed') as withdrawal_first
            from f
            join public.jobs j on j.id = f.job_id
            join public.profiles pa on pa.id = f.payer_id
            join public.profiles pe on pe.id = f.payee_id
           order by f.created_at desc
           limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
        ) x
      )
    )
  );
end $$;

-- Montant que le travailleur connecté peut retirer maintenant
create or replace function public.my_withdrawable_amount()
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(w.net_amount), 0)::bigint from public._withdrawable_payments(auth.uid()) w;
$$;
revoke all on function public.my_withdrawable_amount() from public, anon;
grant execute on function public.my_withdrawable_amount() to authenticated;
