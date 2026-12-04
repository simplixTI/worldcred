-- Apaga os dados de negócio que NÃO vieram das planilhas, deixando só a carteira real.
-- Para rodar no editor SQL do Supabase: cola tudo e executa. O editor já envolve o
-- lote numa transação, então ou tudo entra ou nada entra — não há begin/commit aqui
-- de propósito, nem blocos DO, que o editor às vezes separa errado.
--
-- PRESERVA: logins e profiles, credor (lenders), catálogo (products/product_versions),
-- configurações (settings) e o audit_log — trilha de auditoria não se apaga.
-- APAGA: todo cliente, contrato, parcela, proposta, cobrança e pagamento de teste.
--
-- Backup já gravado em scripts/migracao/backup-pre-limpeza-*.json

-- pix_charges referencia a si mesma (superseded_by); solta o elo antes do delete
update public.pix_charges set superseded_by = null where superseded_by is not null;

delete from public.payments;
delete from public.payment_claims;
delete from public.reconciliation_items;
delete from public.pix_charges;
delete from public.card_operations;
delete from public.provider_events;
delete from public.mock_pix_state;
delete from public.leads;

delete from public.message_queue
 where customer_id is null
    or customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.collection_cases
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.disbursements
 where contract_id not in (select id from public.contracts where origin = 'planilha');

delete from public.installments
 where contract_id not in (select id from public.contracts where origin = 'planilha');

delete from public.contracts where origin <> 'planilha';

-- Toda proposta era de teste: a carteira importada entrou sem proposta (proposal_id nulo)
delete from public.proposals;

delete from public.portal_links
 where customer_id not in (select id from public.customers where origin = 'planilha');

delete from public.agent_customers
 where customer_id not in (select id from public.customers where origin = 'planilha');

-- user_id tem on delete set null para auth.users: apagar o cliente não mexe no login
delete from public.customers where origin <> 'planilha';

-- ---------------------------------------------------------------- conferência
-- Tem que vir tudo zero na coluna "fora_da_planilha".
select
  (select count(*) from public.contracts where origin <> 'planilha') as contratos_fora,
  (select count(*) from public.customers where origin <> 'planilha') as clientes_fora,
  (select count(*) from public.proposals)                            as propostas,
  (select count(*) from public.payments)                             as pagamentos,
  (select count(*) from public.customers)                            as clientes_total,
  (select count(*) from public.contracts)                            as contratos_total,
  (select count(*) from public.installments)                         as parcelas_total;
