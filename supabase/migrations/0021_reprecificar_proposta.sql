-- Ajuste manual da taxa e do prazo na proposta, durante a análise.
--
-- O time liga, entende o caso e monta a condição. Se o cliente já tinha
-- aceitado, o aceite anterior deixa de valer: mudou a taxa, mudou o contrato
-- que ele assinou. A proposta volta para "enviada" e precisa de novo aceite.
-- O aceite antigo não é apagado em silêncio — vai inteiro para a auditoria.

create or replace function public.wc_reprice_proposal(
  p_proposal uuid,
  p_monthly_rate numeric,
  p_term_months int,
  p_snapshot jsonb,
  p_actor uuid,
  p_note text default null,
  p_expires_hours int default 72
) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare p public.proposals; v_antes jsonb;
begin
  perform set_config('wc.actor', p_actor::text, true);
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin' and active) then
    raise exception 'somente admin' using errcode = '42501';
  end if;

  select * into p from public.proposals where id = p_proposal for update;
  if p.id is null then raise exception 'proposta não encontrada'; end if;
  if p.status not in ('sent', 'accepted') then
    raise exception 'proposta % não pode ser reprecificada', p.status;
  end if;
  if p_monthly_rate < 0 or p_monthly_rate > 1 then
    raise exception 'taxa fora do intervalo aceito (0 a 100%% ao mês)';
  end if;
  if p_term_months < 1 or p_term_months > 120 then
    raise exception 'prazo fora do intervalo aceito';
  end if;

  v_antes := jsonb_build_object(
    'monthly_rate', p.monthly_rate, 'term_months', p.term_months, 'status', p.status,
    'accepted_at', p.accepted_at, 'acceptance_evidence', p.acceptance_evidence
  );

  update public.proposals set
    monthly_rate = p_monthly_rate,
    term_months = p_term_months,
    schedule_snapshot = p_snapshot,
    -- muda a condição, cai o aceite: o cliente precisa concordar de novo
    status = 'sent',
    accepted_at = null,
    acceptance_evidence = null,
    sent_at = now(),
    expires_at = now() + make_interval(hours => p_expires_hours),
    updated_at = now()
  where id = p_proposal;

  perform public.wc_audit('proposal.reprice', 'proposals', p_proposal::text, v_antes,
    jsonb_build_object('monthly_rate', p_monthly_rate, 'term_months', p_term_months,
                       'note', p_note, 'aceite_invalidado', p.accepted_at is not null));

  return jsonb_build_object('outcome', 'repriced', 'aceite_invalidado', p.accepted_at is not null);
end $function$;

revoke all on function public.wc_reprice_proposal(uuid, numeric, int, jsonb, uuid, text, int) from public, anon;
grant execute on function public.wc_reprice_proposal(uuid, numeric, int, jsonb, uuid, text, int) to authenticated;
