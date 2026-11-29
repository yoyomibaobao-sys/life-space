-- PayPal capture gate for the formal database.
-- The formal database does not install the separate trial-cleanup subsystem;
-- keep this gate limited to the PayPal membership payment row.
begin;

alter table public.membership_payments
  add column if not exists capture_requested_at timestamptz;

comment on column public.membership_payments.capture_requested_at is
  'First time the server authorized a PayPal capture attempt for this payment order.';

create or replace function public.begin_paypal_membership_capture(p_payment_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $function$
declare
  v_payment public.membership_payments%rowtype;
begin
  if p_payment_id is null then
    return jsonb_build_object('ok', false, 'error_message', 'missing_paypal_capture');
  end if;

  select mp.*
  into v_payment
  from public.membership_payments as mp
  where mp.id = p_payment_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'error_message', 'payment_not_found');
  end if;

  if not (
    v_payment.payment_method = 'paypal'
    and v_payment.currency = 'USD'
    and v_payment.amount = 8.00
    and v_payment.order_number is not null
    and v_payment.provider_order_id is not null
  ) then
    return jsonb_build_object('ok', false, 'error_message', 'invalid_paypal_order');
  end if;

  if v_payment.status = 'confirmed' then
    return jsonb_build_object(
      'ok', true,
      'already_confirmed', true,
      'payment_id', v_payment.id
    );
  end if;

  if v_payment.status = 'refunded'
     or v_payment.status not in ('pending_payment', 'canceled', 'expired') then
    return jsonb_build_object('ok', false, 'error_message', 'payment_not_capturable');
  end if;

  update public.membership_payments as mp
  set
    capture_requested_at = coalesce(mp.capture_requested_at, pg_catalog.clock_timestamp()),
    updated_at = pg_catalog.now()
  where mp.id = v_payment.id;

  return jsonb_build_object(
    'ok', true,
    'already_confirmed', false,
    'payment_id', v_payment.id
  );
end;
$function$;

revoke all on function public.begin_paypal_membership_capture(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.begin_paypal_membership_capture(uuid)
  to service_role;

comment on function public.begin_paypal_membership_capture(uuid) is
  'Validates a bound US$8 PayPal membership order and records the first capture attempt. Service-role only; deliberately independent of the uninstalled trial-cleanup subsystem.';

commit;
