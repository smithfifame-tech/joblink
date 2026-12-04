-- =============================================================================
-- Paiements : e-mails de reçu (une seule fois par paiement) et rattrapage planifié
--
-- * receipt_emailed_at : marqueur atomique. Le webhook, le retour du client et la tâche
--   planifiée peuvent tous constater le succès d'un même paiement ; seul le premier qui
--   « réserve » l'envoi reçoit les données et envoie les e-mails.
-- * srv_stale_payments : paiements restés « en cours » (webhook perdu, client parti sans
--   revenir sur le site) que la tâche planifiée revérifie auprès du prestataire.
-- =============================================================================

alter table public.payments add column if not exists receipt_emailed_at timestamptz;

-- Les paiements déjà réussis avant cette migration ne déclenchent pas d'e-mail rétroactif.
update public.payments set receipt_emailed_at = coalesce(paid_at, now())
 where status = 'succeeded' and receipt_emailed_at is null;

create or replace function public.srv_claim_payment_email(p_key text, p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.payments; r jsonb;
begin
  perform server_api._check(p_key);
  update public.payments set receipt_emailed_at = now()
   where id = p_payment_id and status = 'succeeded' and receipt_emailed_at is null
  returning * into p;
  if not found then return null; end if;

  select jsonb_build_object(
    'payment_id', p.id,
    'receipt_number', p.receipt_number,
    'amount', p.amount,
    'commission_amount', p.commission_amount,
    'provider_fee_amount', p.provider_fee_amount,
    'net_amount', p.net_amount,
    'currency', p.currency,
    'provider', p.provider,
    'paid_at', p.paid_at,
    'job_title', j.title,
    'payer', jsonb_build_object('first_name', pa.first_name, 'email', pa.email),
    'payee', jsonb_build_object('first_name', pe.first_name, 'last_name', pe.last_name, 'email', pe.email)
  ) into r
    from public.jobs j, public.profiles pa, public.profiles pe
   where j.id = p.job_id and pa.id = p.payer_id and pe.id = p.payee_id;
  return r;
end $$;

create or replace function public.srv_stale_payments(p_key text, p_older_minutes integer default 15, p_limit integer default 25)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform server_api._check(p_key);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'provider', s.provider))
      from (
        select p.id, p.provider
          from public.payments p
         where p.status = 'processing'
           and p.provider_reference is not null
           and p.updated_at < now() - make_interval(mins => greatest(p_older_minutes, 5))
         order by p.updated_at
         limit least(greatest(p_limit, 1), 100)
      ) s
  ), '[]'::jsonb);
end $$;

revoke all on function
  public.srv_claim_payment_email(text, uuid),
  public.srv_stale_payments(text, integer, integer)
from public;
grant execute on function
  public.srv_claim_payment_email(text, uuid),
  public.srv_stale_payments(text, integer, integer)
to anon, authenticated;
