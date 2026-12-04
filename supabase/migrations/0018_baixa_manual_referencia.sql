-- A referência da baixa manual era 'MANUAL-<aaaammddhhmmss>-<8 do id da parcela>'.
-- Duas baixas na mesma parcela dentro do mesmo segundo geravam a mesma string e
-- batiam na unique (provider, external_payment_id): o admin via um erro cru do
-- Postgres ao registrar duas parciais seguidas.
--
-- Agora a referência leva milissegundos e um sufixo aleatório. Continua legível
-- no extrato e deixa de depender da velocidade de digitação de quem opera.

create or replace function public.wc_manual_settle(
  p_installment uuid,
  p_amount_cents bigint,
  p_actor uuid,
  p_note text,
  p_paid_at timestamptz default now()
) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare i public.installments; pay public.payments; v_remaining bigint; v_ref text;
begin
  perform set_config('wc.actor', p_actor::text, true);
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin' and active) then
    raise exception 'somente admin' using errcode = '42501';
  end if;

  select * into i from public.installments where id = p_installment for update;
  if i.id is null then raise exception 'parcela não encontrada'; end if;
  if i.status = 'paid' then return jsonb_build_object('outcome', 'already_paid'); end if;

  v_remaining := i.amount_cents - i.paid_cents;
  if p_amount_cents <= 0 or p_amount_cents > v_remaining then
    raise exception 'valor inválido (saldo: % centavos)', v_remaining;
  end if;

  v_ref := 'MANUAL-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
           || '-' || substr(md5(random()::text || p_installment::text), 1, 6);

  insert into public.payments (installment_id, provider, external_payment_id, reference, amount_cents,
                               applied_cents, kind, status, paid_at, note, created_by)
  values (i.id, 'manual', v_ref, v_ref, p_amount_cents, p_amount_cents, 'manual', 'applied',
          p_paid_at, p_note, p_actor)
  returning * into pay;

  perform public.wc__credit_installment(i.id, p_amount_cents, p_paid_at);
  perform public.wc_audit('payment.manual_settle', 'payments', pay.id::text, null,
    jsonb_build_object('installment_id', i.id, 'amount_cents', p_amount_cents, 'note', p_note));

  return jsonb_build_object('outcome', 'settled', 'payment_id', pay.id,
                            'remaining_cents', v_remaining - p_amount_cents);
end $function$;
