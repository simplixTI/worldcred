-- Amortização de principal com o excedente de um pagamento.
--
-- O cliente paga mais do que a parcela: a sobra abate o saldo devedor e o que
-- ainda não venceu é refeito com juros sobre um saldo menor. O cálculo da nova
-- Price fica no TypeScript, que já tem o motor testado e o arredondamento em
-- centavos; aqui entra a parte que precisa ser atômica — registrar o pagamento,
-- trocar as parcelas futuras e mexer no saldo, tudo ou nada.

create or replace function public.wc_amortize_contract(
  p_contract uuid,
  p_amount_cents bigint,
  p_mode text,
  p_rows jsonb,
  p_from_number int,
  p_actor uuid,
  p_note text,
  p_paid_at timestamptz default now()
) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  c public.contracts;
  pay public.payments;
  v_ref text;
  v_saldo bigint;
  v_ultimo_pago int;
  v_trocadas int;
  v_novas int;
  r jsonb;
begin
  perform set_config('wc.actor', p_actor::text, true);
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin' and active) then
    raise exception 'somente admin' using errcode = '42501';
  end if;
  if p_mode not in ('encurtar', 'reduzir') then
    raise exception 'modo inválido: %', p_mode;
  end if;

  select * into c from public.contracts where id = p_contract for update;
  if c.id is null then raise exception 'contrato não encontrado'; end if;

  v_saldo := coalesce(c.outstanding_cents, 0);
  if p_amount_cents <= 0 then raise exception 'valor inválido'; end if;
  if p_amount_cents > v_saldo then
    raise exception 'amortização de % maior que o saldo devedor de %', p_amount_cents, v_saldo;
  end if;

  -- A fronteira vem de fora, não de "qual foi a última paga": quem chama sabe
  -- qual parcela originou o pagamento, e ela precisa sobreviver à troca mesmo
  -- que a baixa ainda não tenha sido registrada. Inferir isso aqui apagaria a
  -- própria parcela em qualquer ordem de chamada diferente da esperada.
  v_ultimo_pago := greatest(
    coalesce(p_from_number, 0),
    coalesce((select max(number) from public.installments
               where contract_id = p_contract and status in ('paid', 'partial')), 0)
  );

  v_ref := 'AMORT-' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
           || '-' || substr(md5(random()::text || p_contract::text), 1, 6);

  insert into public.payments (installment_id, provider, external_payment_id, reference, amount_cents,
                               applied_cents, kind, status, paid_at, note, created_by)
  values (null, 'manual', v_ref, v_ref, p_amount_cents, p_amount_cents, 'manual', 'applied',
          p_paid_at, coalesce(p_note, 'amortização de principal'), p_actor)
  returning * into pay;

  -- Fora as já pagas, o futuro é substituído inteiro pelo cronograma novo.
  with removidas as (
    delete from public.installments
     where contract_id = p_contract
       and status in ('open', 'partial')
       and number > v_ultimo_pago
    returning 1
  ) select count(*) into v_trocadas from removidas;

  v_novas := 0;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    v_novas := v_novas + 1;
    insert into public.installments (contract_id, number, due_date, amount_cents,
                                     principal_cents, interest_cents, status)
    values (p_contract,
            v_ultimo_pago + v_novas,
            (r ->> 'due_date')::date,
            (r ->> 'amount_cents')::bigint,
            (r ->> 'principal_cents')::bigint,
            (r ->> 'interest_cents')::bigint,
            'open');
  end loop;

  update public.contracts set
    outstanding_cents = v_saldo - p_amount_cents,
    term_months = case when kind = 'juros' then term_months else v_ultimo_pago + v_novas end,
    total_cents = coalesce((select sum(amount_cents) from public.installments where contract_id = p_contract), 0),
    status = case when v_novas = 0 and v_saldo - p_amount_cents = 0 then 'settled' else status end,
    settled_at = case when v_novas = 0 and v_saldo - p_amount_cents = 0 then p_paid_at else settled_at end,
    updated_at = now()
  where id = p_contract;

  perform public.wc_audit('contract.amortize', 'contracts', p_contract::text, null,
    jsonb_build_object('payment_id', pay.id, 'amount_cents', p_amount_cents, 'mode', p_mode,
                       'saldo_antes', v_saldo, 'saldo_depois', v_saldo - p_amount_cents,
                       'parcelas_removidas', v_trocadas, 'parcelas_novas', v_novas, 'note', p_note));

  return jsonb_build_object('outcome', 'amortized', 'payment_id', pay.id,
                            'saldo_cents', v_saldo - p_amount_cents,
                            'parcelas_removidas', v_trocadas, 'parcelas_novas', v_novas);
end $function$;

revoke all on function public.wc_amortize_contract(uuid, bigint, text, jsonb, int, uuid, text, timestamptz) from public, anon;
grant execute on function public.wc_amortize_contract(uuid, bigint, text, jsonb, int, uuid, text, timestamptz) to authenticated;

-- a primeira versão, sem a fronteira explícita, sai de cena
drop function if exists public.wc_amortize_contract(uuid, bigint, text, jsonb, uuid, text, timestamptz);
