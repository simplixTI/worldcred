-- Apaga os dados de negócio que NÃO vieram das planilhas, deixando só a carteira real.
-- Para rodar no editor SQL do Supabase: cola tudo e executa. O editor já envolve o
-- lote na própria transação, então ou tudo entra ou nada entra — não há begin/commit
-- aqui de propósito, nem blocos DO, que o editor às vezes separa errado.
--
-- A ORDEM VEM DO GRAFO DE CHAVES ESTRANGEIRAS (pg_constraint), não do olho:
--   reconciliation_items -> payments -> pix_charges e provider_events
--   portal_links, pix_charges, payments e payment_claims -> installments
--   installments, disbursements e collection_cases -> contracts
--   contracts -> proposals e customers
--
-- PRESERVA: logins e profiles, credor (lenders), catálogo (products/product_versions),
-- configurações (settings) e o audit_log — trilha de auditoria não se apaga.
-- APAGA: todo cliente, contrato, parcela, proposta, cobrança e pagamento de teste.
--
-- Backup já gravado em scripts/migracao/backup-pre-limpeza-*.json

-- pix_charges referencia a si mesma (superseded_by); solta o elo antes do delete
update public.pix_charges set superseded_by = null where superseded_by is not null;

delete from public.reconciliation_items;
delete from public.payments;

delete from public.portal_links
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.pix_charges;
delete from public.payment_claims;

delete from public.message_queue
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.collection_cases
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.installments
 where contract_id not in (select id from public.contracts where origin = 'planilha');

delete from public.disbursements
 where contract_id not in (select id from public.contracts where origin = 'planilha');

delete from public.contracts where origin <> 'planilha';

-- Toda proposta era de teste: a carteira importada entrou sem proposta (proposal_id nulo)
delete from public.proposals;

delete from public.leads;
delete from public.card_operations;

delete from public.agent_customers
 where customer_id not in (select id from public.customers where origin = 'planilha');

-- user_id tem on delete set null para auth.users: apagar o cliente não mexe no login
delete from public.customers where origin <> 'planilha';

delete from public.provider_events;
delete from public.mock_pix_state;

-- ---------------------------------------------------------------- conferência
-- As quatro primeiras colunas têm que vir zero.
select
  (select count(*) from public.contracts where origin <> 'planilha') as contratos_fora,
  (select count(*) from public.customers where origin <> 'planilha') as clientes_fora,
  (select count(*) from public.proposals)                            as propostas,
  (select count(*) from public.payments)                             as pagamentos,
  (select count(*) from public.customers)                            as clientes_total,
  (select count(*) from public.contracts)                            as contratos_total,
  (select count(*) from public.installments)                         as parcelas_total;
