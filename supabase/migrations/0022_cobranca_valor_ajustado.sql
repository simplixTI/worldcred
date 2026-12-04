-- QR com valor combinado com o cliente.
--
-- O admin acerta por telefone que o cliente vai pagar mais do que a parcela e
-- gera o QR com esse valor. Quando o Pix cai, o excedente precisa saber o que
-- fazer sozinho — senão para numa fila de conciliação esperando alguém decidir
-- algo que já foi decidido na hora de emitir a cobrança.
--
-- Por isso a intenção viaja na própria cobrança: quem emitiu e em que modo o
-- excedente deve amortizar.

alter table public.pix_charges
  add column if not exists excess_mode text;

comment on column public.pix_charges.excess_mode is
  'encurtar | reduzir — o que fazer com o que passar do saldo da parcela. Nulo manda para conciliação.';

do $$ begin
  alter table public.pix_charges
    add constraint pix_charges_excess_mode_chk
    check (excess_mode is null or excess_mode in ('encurtar', 'reduzir'));
exception when duplicate_object then null; end $$;

-- Resolve o item de conciliação que o excedente abriu, depois de amortizado.
create or replace function public.wc_resolve_excess(
  p_payment uuid,
  p_actor uuid,
  p_note text
) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare v_n int;
begin
  perform set_config('wc.actor', p_actor::text, true);
  update public.reconciliation_items
     set status = 'resolved', resolved_at = now(), resolved_by = p_actor,
         note = coalesce(note, '') || ' · ' || coalesce(p_note, 'excedente amortizado')
   where payment_id = p_payment and reason = 'overpayment' and status = 'open';
  get diagnostics v_n = row_count;
  return jsonb_build_object('resolvidos', v_n);
end $function$;

revoke all on function public.wc_resolve_excess(uuid, uuid, text) from public, anon;
grant execute on function public.wc_resolve_excess(uuid, uuid, text) to authenticated;
