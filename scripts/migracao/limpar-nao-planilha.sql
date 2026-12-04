-- Apaga os dados de negócio que NÃO vieram das planilhas, deixando só a carteira real.
-- Equivalente SQL do scripts/migracao/limpar-nao-planilha.mjs, para rodar no editor
-- do Supabase. Roda inteiro numa transação: se qualquer passo falhar, nada é aplicado.
--
-- PRESERVA: logins e profiles, credor (lenders), catálogo (products/product_versions),
-- configurações (settings) e o audit_log — trilha de auditoria não se apaga.
-- APAGA: todo cliente, contrato, parcela, proposta, cobrança e pagamento de teste.
--
-- Backup já gravado em scripts/migracao/backup-pre-limpeza-*.json

begin;

-- Confere que a carteira do Excel está no banco antes de apagar qualquer coisa.
do $$
declare n int;
begin
  select count(*) into n from public.contracts where origin = 'planilha';
  if n = 0 then
    raise exception 'nenhum contrato com origin=planilha; rode o importar.mjs antes';
  end if;
  raise notice 'carteira do Excel: % contratos', n;
end $$;

-- pix_charges referencia a si mesma (superseded_by); solta o elo antes do delete
update public.pix_charges set superseded_by = null where superseded_by is not null;

-- ---------------------------------------------------------------- folhas
delete from public.payments;
delete from public.payment_claims;
delete from public.reconciliation_items;

delete from public.message_queue
 where customer_id is null
    or customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.collection_cases
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.pix_charges;
delete from public.card_operations;

delete from public.disbursements
 where contract_id not in (select id from public.contracts where origin = 'planilha');

-- ---------------------------------------------------------------- parcelas e contratos
delete from public.installments
 where contract_id not in (select id from public.contracts where origin = 'planilha');

delete from public.contracts where origin <> 'planilha';

-- Toda proposta era de teste: a carteira importada entrou sem proposta (proposal_id nulo)
delete from public.proposals;

-- ---------------------------------------------------------------- clientes
delete from public.portal_links
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.agent_customers
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.provider_events;
delete from public.mock_pix_state;
delete from public.leads;

-- user_id tem on delete set null para auth.users: apagar o cliente não mexe no login
delete from public.customers where origin <> 'planilha';

-- ---------------------------------------------------------------- conferência
do $$
declare fora int; cli int; ctr int; par int;
begin
  select count(*) into fora from public.contracts where origin <> 'planilha';
  select count(*) into cli  from public.customers;
  select count(*) into ctr  from public.contracts;
  select count(*) into par  from public.installments;
  if fora > 0 then
    raise exception 'sobraram % contratos fora da planilha', fora;
  end if;
  raise notice 'sobrou: % clientes, % contratos, % parcelas', cli, ctr, par;
end $$;

commit;

-- Depois do commit, confira o resultado:
select origin, count(*) as contratos, sum(outstanding_cents) / 100.0 as saldo_devedor
  from public.contracts group by origin;

select situacao, count(*) as contratos,
       sum(saldo_devedor_cents) / 100.0 as saldo,
       sum(atraso_cents) / 100.0 as atraso
  from public.portfolio_overview group by situacao order by 2 desc;

select responsible_name,
       count(*) as parcelas,
       sum(interest_received_cents) / 100.0 as juros_recebido,
       sum(commission_cents) / 100.0 as comissao_23pct
  from public.commission_ledger group by responsible_name order by 4 desc;
