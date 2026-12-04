-- O recebido de um cliente não começa no contrato vigente: começa na primeira
-- etapa. Antes a carteira somava só o contrato vivo e perdia o histórico das
-- renegociações — R$ 67.801,13 de juros recebido sumiam do painel, e a comissão
-- saía R$ 57.485,97 em vez dos R$ 73.079,64 reais.
--
-- Agora o dinheiro (recebido, juros, amortização) sobe pela cadeia inteira de
-- replaces_contract_id até o contrato vigente, enquanto a contagem de parcelas e
-- o atraso continuam só do contrato vivo: "10 de 15 parcelas" tem de falar do
-- acordo atual, não somar as parcelas de um acordo que já foi substituído.

create or replace view public.portfolio_overview with (security_invoker = true) as
with recursive cadeia as (
  -- raiz: o contrato que ninguém substituiu, ou seja o vigente
  select c.id as vigente_id, c.id as etapa_id
    from public.contracts c
   where not exists (select 1 from public.contracts n where n.replaces_contract_id = c.id)
  union all
  -- sobe uma etapa de cada vez pela corrente de renegociações
  select ca.vigente_id, anterior.id
    from cadeia ca
    join public.contracts atual on atual.id = ca.etapa_id
    join public.contracts anterior on anterior.id = atual.replaces_contract_id
),
-- dinheiro: a cadeia inteira
historico as (
  select
    ca.vigente_id                                                            as contract_id,
    coalesce(sum(i.paid_cents), 0)                                           as recebido_cents,
    coalesce(sum((i.interest_cents * i.paid_cents) / nullif(i.amount_cents, 0)), 0) as juros_recebido_cents
  from cadeia ca
  join public.installments i on i.contract_id = ca.etapa_id
  group by ca.vigente_id
),
-- parcelas e atraso: só o contrato vigente
vivo as (
  select
    contract_id,
    count(*)                                                                 as parcelas,
    count(*) filter (where status = 'paid')                                  as pagas,
    count(*) filter (where status in ('open', 'partial')
                       and due_date < public.sp_today())                     as atrasadas,
    coalesce(sum(amount_cents - paid_cents)
             filter (where status in ('open', 'partial')
                      and due_date < public.sp_today()), 0)                  as atraso_cents,
    count(*) filter (where status in ('open', 'partial')
                       and due_date >= public.sp_today())                    as a_vencer,
    coalesce(sum(amount_cents - paid_cents)
             filter (where status in ('open', 'partial')), 0)                as aberto_cents,
    min(due_date) filter (where status in ('open', 'partial'))               as proximo_venc
  from public.installments
  group by contract_id
)
select
  c.id,
  c.number,
  c.kind,
  c.status,
  c.origin,
  c.responsible_name,
  c.partner_split,
  c.monthly_rate,
  c.principal_cents,
  coalesce(c.outstanding_cents, 0)              as saldo_devedor_cents,
  cu.id                                         as customer_id,
  coalesce(cu.nickname, cu.full_name)           as cliente,
  cu.phone,
  cu.cpf,
  coalesce(v.parcelas, 0)                       as parcelas,
  coalesce(v.pagas, 0)                          as pagas,
  coalesce(v.atrasadas, 0)                      as atrasadas,
  coalesce(v.atraso_cents, 0)                   as atraso_cents,
  coalesce(v.a_vencer, 0)                       as a_vencer,
  coalesce(v.aberto_cents, 0)                   as aberto_cents,
  coalesce(h.recebido_cents, 0)                 as recebido_cents,
  coalesce(h.juros_recebido_cents, 0)::bigint   as juros_recebido_cents,
  v.proximo_venc,
  case
    when c.status = 'settled'           then 'quitado'
    when coalesce(v.atrasadas, 0) > 0   then 'atrasado'
    when v.proximo_venc is not null     then 'em dia'
    else 'sem cobranca'
  end                                           as situacao
from public.contracts c
join public.customers cu on cu.id = c.customer_id
left join vivo v on v.contract_id = c.id
left join historico h on h.contract_id = c.id
-- etapa superada por uma renegociação sai da carteira viva; o dinheiro dela já
-- subiu para o contrato vigente pela CTE cadeia
where not exists (select 1 from public.contracts n where n.replaces_contract_id = c.id);

comment on view public.portfolio_overview is
  'Carteira por contrato vigente. Saldo, atraso e parcelas são do contrato vivo; recebido e juros somam a cadeia inteira de renegociações.';

grant select on public.portfolio_overview to authenticated;
